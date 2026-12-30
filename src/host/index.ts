/**
 * Host half of `dsh-repo-atelier`.
 *
 * Authenticated routes under `/api/vcs.*` expose one repository's
 * working changes, a single file's hunks and full text at one version, one version's directories and
 * path search, its history, each turn's recorded
 * head and change totals, its local branches, and its remotes, plus an
 * overview of every discovered repository's pointers. Repository
 * management reads and writes discovery rules and Git/Jujutsu backend choices
 * owned by the session directory. `GET /api/vcs.refs` reads local refs.
 * In a session, `/api/vcs.change`, `/api/vcs.snapshot`, `/api/vcs.revision`,
 * and `/api/vcs.name` expose Jujutsu change, colocated snapshot, revision,
 * and bookmark or tag actions respectively.
 * Each route previews the impact on GET and applies the confirmed action on POST.
 * `GET /api/vcs.operations` and `GET /api/vcs.operation` read Git and jj logs.
 * A session uses `POST /api/vcs.recovery` for both preview and confirmation.
 * `POST /api/vcs.remote-tags` is a cancellable read of one selected remote.
 * `POST /api/vcs.sync` brings a Git branch
 * level with its upstream by fetching and then either fast-forwarding or
 * pushing. `POST /api/vcs.switch` checks out an existing local branch.
 * `POST /api/vcs.branch` and `POST /api/vcs.tag` update individual refs, and
 * `POST /api/vcs.commit-op` tags, branches, checks out, cherry-picks, reverts,
 * drops, merges, rebases, or resets at one commit. `POST /api/vcs.stash`
 * saves, applies, retrieves on a new branch, or drops a stash. `POST /api/vcs.stage`
 * stages or unstages a file or selected lines. `POST /api/vcs.stage-history`
 * undoes or redoes those index changes. `POST /api/vcs.edit` saves a quick edit
 * of one working-tree file unless it changed since it was opened. Reset and drop
 * only follow an explicit dialog. The backend is chosen by the repository's
 * configured preference when its marker exists, else by marker precedence
 * (Jujutsu before Git), and runs through the injected subprocess service with fixed argv.
 */

import type { Context } from '@deepseek-ai/cordis'
import { registerFetchRoutes } from '@miorin/dsh-http-bridge/host'

import { createDshHost, dshTurns } from '../lib/dsh-host.js'
import { createTurnTracker } from '../lib/turns.js'
import { createAtelierRoutes, createBackends, createWatchHub } from '../lib/repo-atelier.js'

export {
  createDshHost,
  dshTurns,
  parseWorkspaceScopeId,
  WORKSPACE_SCOPE_PREFIX,
  workspaceScopeId,
} from '../lib/dsh-host.js'
export { createHandlers } from '../lib/repo-atelier.js'
export { createTurnTracker } from '../lib/turns.js'

/**
 * Services required: authenticated routes, session working directories,
 * backend execution, and filesystem containment.
 */
export const inject = ['connection', 'sessions', 'subprocess', 'fs'] satisfies (keyof Context)[]

type PluginContext = Pick<Context, (typeof inject)[number] | 'effect' | 'get' | 'logger' | 'on'>

/** The normalized row config. */
export interface VcsPanelConfig {
  readonly enabled: boolean
}

/**
 * Normalize the row config. Only a literal `enabled: false` turns the feature
 * off; a missing or unreadable config leaves the routes registered.
 */
export function normalizeConfig(raw: unknown): VcsPanelConfig {
  const enabled = !(raw !== null && typeof raw === 'object' && 'enabled' in raw && raw.enabled === false)
  return { enabled }
}

/**
 * Register the routes and per-turn head observer inside Connection's
 * authentication fence.
 */
export function apply(ctx: PluginContext, config: unknown): void {
  if (!normalizeConfig(config).enabled) return

  const lifetime = new AbortController()
  ctx.effect(() => () => lifetime.abort(), 'dsh-repo-atelier: lifetime')

  const base = createDshHost(ctx)
  const backends = createBackends(base)
  const turnTracker = createTurnTracker(ctx, base, { backends, signal: lifetime.signal })
  ctx.effect(() => turnTracker.attach(), 'dsh-repo-atelier: turn heads')
  const host = { ...base, turns: dshTurns(ctx, turnTracker) }

  const watchHub = createWatchHub(host, { signal: lifetime.signal })
  ctx.effect(() => watchHub.attach(), 'dsh-repo-atelier: refresh signals')

  registerFetchRoutes(
    ctx,
    createAtelierRoutes(host, { backends, watchHub, signal: lifetime.signal }).map(route => ({
      path: route.path,
      methods: route.methods,
      requestBody: 'buffered' as const,
      handle: request => route.fetch(request),
    })),
    { signal: lifetime.signal, description: 'dsh-repo-atelier: authenticated routes' },
  )
}
