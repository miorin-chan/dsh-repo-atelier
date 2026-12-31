/**
 * The DSH side of the Repo Atelier host contract.
 *
 * DSH sessions become scopes, session events become agent activity, and the
 * turn tracker plus the `workspaceChanges` service become recorded turns. The
 * filesystem and subprocess services pass through with their semantics
 * unchanged.
 */

import { isAbsolute, join, resolve } from 'node:path'

import type { Context } from '@deepseek-ai/cordis'
import type { FsWriteIntent } from '@deepseek-ai/dsh-fs'
import type { Session, SessionEvent, SessionId } from '@deepseek-ai/dsh-session'

import type { AtelierActivityEvent, AtelierFileSystem, AtelierHost, AtelierTurns, AtelierWeb } from './repo-atelier.js'
import type { TurnTracker } from './turns.js'
import { isPtcMutation, isTurnNumber, MUTATION_TOOLS, workspaceChangesService } from './turns.js'

/** Prefix of every diagnostic line this plugin writes to the Host log. */
const LOG_PREFIX = 'dsh-repo-atelier: '

/** Prefix distinguishing durable Workspace scopes from Session scopes. */
export const WORKSPACE_SCOPE_PREFIX = 'ws:'

/** Encode one Workspace id as a Repo Atelier scope id. */
export function workspaceScopeId(workspaceId: string): string {
  return `${WORKSPACE_SCOPE_PREFIX}${workspaceId}`
}

/** Decode a Workspace scope id, or null when the id names a Session or is malformed. */
export function parseWorkspaceScopeId(scopeId: string): string | null {
  if (!scopeId.startsWith(WORKSPACE_SCOPE_PREFIX)) return null
  const id = scopeId.slice(WORKSPACE_SCOPE_PREFIX.length)
  if (id === '' || id.includes('\0')) return null
  return id
}

/** Session events that carry agent activity. */
const ACTIVITY_EVENTS = new Set(['tool/call', 'tool/result', 'workspace/changes', 'turn/end'])

/**
 * The session event fields read here. `workspace/changes` is appended by the
 * Host service this plugin observes but is declared outside the session
 * package's published event map. Internal shape, verified against DSH
 * 0.2.2-rc.5.
 */
interface ObservedEvent {
  type?: string
  seq?: number
  data?: {
    turn?: number
    name?: string
    callId?: string
    arguments?: string
    message?: { isError?: boolean, source?: { callId?: string } }
  }
}

/** Optional Host services inspected on the installed DSH runtime. */
interface OptionalHostServices {
  workingDirectory?: { get(session: Session): string }
  workspaceRegistry?: {
    get(id: string): { readonly defaultEnvironmentId?: unknown } | undefined
    readonly environments?: { mainDirectory(id: string): unknown }
  }
}

/** Read the optional Workspace registry service, when mounted in this profile. */
function workspaceRegistryService(ctx: Pick<Context, 'get'> & OptionalHostServices): OptionalHostServices['workspaceRegistry'] {
  return typeof ctx.get === 'function'
    ? ctx.get('workspaceRegistry') as OptionalHostServices['workspaceRegistry']
    : ctx.workspaceRegistry
}

/** Native arguments arrive as JSON text and PTC arguments as decoded values. */
function callPath(raw: unknown, cwd: string): string | null {
  if (typeof raw === 'string') {
    if (raw.length > 131_072) return null
    try {
      raw = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (typeof raw !== 'object' || raw === null) return null
  const path = 'file_path' in raw ? raw.file_path : 'path' in raw ? raw.path : undefined
  return typeof path === 'string' && path !== '' && !path.includes('\0') ? resolve(cwd, path) : null
}

/** The agent activity one session event reports, if any. */
export function activityOf(session: Session, event: SessionEvent): AtelierActivityEvent | undefined {
  const { type, data, seq } = event as unknown as ObservedEvent
  const turn = data?.turn
  if (!ACTIVITY_EVENTS.has(type ?? '') || typeof session?.id !== 'string' || typeof session.header?.cwd !== 'string'
    || !isTurnNumber(turn)) return undefined
  const scope = session.id
  if (type === 'tool/call') {
    if (!MUTATION_TOOLS.has(data?.name ?? '') || data?.callId === undefined) return undefined
    return { kind: 'mutation-call', scope, turn, call: String(data.callId), path: callPath(data.arguments, session.header.cwd) }
  }
  if (type === 'tool/result') {
    const call = data?.message?.source?.callId
    return { kind: 'mutation-result', scope, turn, call: call === undefined ? undefined : String(call), failed: data?.message?.isError === true }
  }
  if (type === 'workspace/changes') return { kind: 'workspace-changed', scope, turn, seq }
  return { kind: 'turn-end', scope, turn }
}

/** DSH's filesystem service, with the write policy's scope carried as its session. */
function dshFileSystem(fs: Context['fs']): AtelierFileSystem {
  return {
    resolve: (path, opts) => fs.resolve(path, opts),
    processPath: target => fs.processPath(target as Parameters<typeof fs.processPath>[0]),
    ...(typeof fs.processPathFromHostPath === 'function'
      ? { processPathFromHostPath: (hostPath: string) => fs.processPathFromHostPath(hostPath) }
      : {}),
    contains: (parent, child) => fs.contains(parent as Parameters<typeof fs.contains>[0], child as Parameters<typeof fs.contains>[1]),
    stat: (target, signal) => fs.stat(target as Parameters<typeof fs.stat>[0], signal),
    lstat: (path, opts, signal) => fs.lstat(path, opts, signal),
    readBytes: (target, signal, maxBytes) => fs.readBytes(target as Parameters<typeof fs.readBytes>[0], signal, maxBytes),
    streamText: (target, signal) => fs.streamText(target as Parameters<typeof fs.streamText>[0], signal),
    listDir: (target, signal) => fs.listDir(target as Parameters<typeof fs.listDir>[0], signal),
    writeText: (target, content, expected, signal, { mode, workspaceRoot, scope }) => {
      const sessionId = scope === undefined || scope.startsWith(WORKSPACE_SCOPE_PREFIX)
        ? undefined
        : scope as SessionId
      return fs.writeText(
        target as Parameters<typeof fs.writeText>[0],
        content,
        { createMode: 0o644, ...(expected ? { expected: expected as FsWriteIntent } : {}) },
        signal,
        { mode, workspaceRoot, sessionId },
      )
    },
  }
}

/** Author pictures come from the web and are kept in DSH's home, beside the data of other plugins. */
function dshWeb(): AtelierWeb {
  const home = process.env.DSH_HOME
  return {
    fetch: (url, init) => globalThis.fetch(url, init),
    ...(home !== undefined && isAbsolute(home) ? { cacheDirectory: join(home, 'repo-atelier', 'author-pictures') } : {}),
  }
}

/** The Repo Atelier host one DSH plugin context provides, before turns are attached. */
export function createDshHost(
  ctx: Pick<Context, 'fs' | 'get' | 'logger' | 'on' | 'sessions' | 'subprocess'> & OptionalHostServices,
): AtelierHost {
  return {
    fs: dshFileSystem(ctx.fs),
    subprocess: ctx.subprocess,
    scopes: {
      get(id) {
        if (id.startsWith(WORKSPACE_SCOPE_PREFIX)) {
          const workspaceId = parseWorkspaceScopeId(id)
          if (workspaceId === null) return undefined
          const registry = workspaceRegistryService(ctx)
          if (registry === undefined || typeof registry.get !== 'function') return undefined
          const workspace = registry.get(workspaceId)
          if (workspace === undefined) return undefined
          const envId = workspace.defaultEnvironmentId
          if (typeof envId !== 'string' || envId === '' || typeof registry.environments?.mainDirectory !== 'function') {
            return undefined
          }
          let path: unknown
          try {
            path = registry.environments.mainDirectory(envId)
          } catch {
            return undefined
          }
          return { kind: 'workspace', cwd: typeof path === 'string' && path !== '' ? path : undefined }
        }
        const session = ctx.sessions.get(id as SessionId)
        if (session === undefined) return undefined
        const cwd: unknown = session?.header?.cwd
        return { kind: 'session', cwd: typeof cwd === 'string' ? cwd : undefined }
      },
      directories() {
        const workingDirectory = typeof ctx.get === 'function'
          ? ctx.get('workingDirectory') as OptionalHostServices['workingDirectory']
          : ctx.workingDirectory
        return [...new Set(ctx.sessions.list().flatMap(session => [session.header.cwd, workingDirectory?.get(session)]))]
          .filter(path => path !== undefined)
      },
    },
    ...(typeof ctx.on === 'function'
      ? {
          activity: {
            subscribe(listener: (event: AtelierActivityEvent) => void) {
              const activeTurns = new WeakMap<Session, number>()
              const offEvent = ctx.on('session/event', (session: Session, event: SessionEvent) => {
                if (event.type === 'turn/start' && isTurnNumber(event.data.turn)) {
                  activeTurns.set(session, event.data.turn)
                  return
                }
                if (event.type === 'turn/end') activeTurns.delete(session)
                if (event.type === 'tool/ptc-dispatch') {
                  const turn = activeTurns.get(session)
                  const cwd = session.header.cwd
                  if (turn === undefined || typeof cwd !== 'string' || !isPtcMutation(event.data)) return
                  // Feed the existing watch hub a complete pair for this subcall, independent of run_code's result.
                  const call = event.data.subCallId
                  listener({ kind: 'mutation-call', scope: session.id, turn, call, path: callPath(event.data.arguments, cwd) })
                  listener({ kind: 'mutation-result', scope: session.id, turn, call, failed: false })
                  return
                }
                const activity = activityOf(session, event)
                if (activity !== undefined) listener(activity)
              })
              const offSession = ctx.on('session/disposed', (session: Session) => {
                activeTurns.delete(session)
                listener({ kind: 'scope-disposed', scope: session.id })
              })
              return () => {
                offEvent()
                offSession()
              }
            },
          },
        }
      : {}),
    web: dshWeb(),
    logger: { warn: message => ctx.logger?.warn?.(`${LOG_PREFIX}${message}`) },
  }
}

/** Recorded turns: heads from the plugin's tracker, change summaries from DSH's recorder. */
export function dshTurns(ctx: Pick<Context, 'get'>, tracker?: TurnTracker): AtelierTurns {
  return {
    ...(tracker === undefined
      ? {}
      : {
          head: (scope: string, turn: number, signal?: AbortSignal) => (
            scope.startsWith(WORKSPACE_SCOPE_PREFIX) ? Promise.resolve(undefined) : tracker.read(scope, turn, signal)
          ),
        }),
    summary: (scope, seq) => (
      scope.startsWith(WORKSPACE_SCOPE_PREFIX) ? undefined : workspaceChangesService(ctx)?.summary(scope, seq)
    ),
  }
}
