/**
 * Pure state and resolution rules for the global VCS workbench.
 *
 * Kept free of React and DSH runtime imports so `scripts/build.mjs` mirrors it
 * under `lib/client/` for direct unit testing.
 */

/** Main-panel key and left-sidebar panel list id of the global workbench. */
export const WORKBENCH_PANEL_ID = 'dsh-repo-atelier-workbench'

/** Sits directly after DSH's built-in Code review entry (order 20). */
export const WORKBENCH_PANEL_ORDER = 21

/** Package name used as the `plugins.bundle.config` slot key. */
export const PACKAGE_NAME = '@miorin/dsh-repo-atelier'

/** Prefix distinguishing Workspace scopes from Session scopes; matches Host `dsh-host.ts`. */
export const WORKSPACE_SCOPE_PREFIX = 'ws:'

/** Browser storage key for the plugin detail toggle (defaults to enabled). */
export const WORKBENCH_ENABLED_STORAGE_KEY = 'dsh-repo-atelier.workbench.enabled'

/** Browser storage key remembering the last selected Workspace id in the workbench. */
export const WORKBENCH_WORKSPACE_STORAGE_KEY = 'dsh-repo-atelier.workbench.workspace'

/** Minimal Workspace projection consumed by the switcher. */
export interface WorkbenchWorkspaceItem {
  readonly workspaceId: string
  readonly title: string
  readonly path: string
  readonly sessionIds: readonly string[]
}

/** Minimal snapshot shape produced by DSH's `useWorkspaces` hook. */
export interface WorkspacesSnapshot {
  readonly items?: readonly WorkbenchWorkspaceItem[]
  readonly archivedSessionIds?: readonly string[]
  readonly state?: 'idle' | 'loading' | 'error'
  readonly phase?: 'pending' | 'ready'
}

/** Minimal Session summary read from DSH's client Session list for workbench -> session jumps. */
export interface WorkbenchSessionSummary {
  readonly id?: string
  readonly title?: string
  readonly displayTitle?: string
  readonly blank?: boolean
  readonly updatedAt?: number
  readonly retainedBy?: {
    readonly mainView?: number
  }
}

/** Destination resolved for jumping from the global workbench into a Session sidebar. */
export type WorkbenchSessionTarget =
  | { readonly kind: 'session'; readonly sessionId: string; readonly title: string | null; readonly current: boolean }
  | { readonly kind: 'workspace'; readonly workspaceId: string }

/** Subscribable store holding the active Workspace selection shared between workbench and handoff jumps. */
export interface WorkspaceSelectionStore {
  getSnapshot(): string | null
  subscribe(listener: () => void): () => void
  select(workspaceId: string): void
}

/** Minimal right-Sidebar controller surface used when scheduling a tab reveal after switching Sessions. */
export interface SidebarOpenSurface {
  readonly mounted?: {
    getSnapshot?(): string | undefined
    subscribe?(listener: () => void): () => void
  }
  openTab(kind: string): void
}

/** Options controlling bounded retries while waiting for a newly selected Session's right Sidebar to mount. */
export interface ScheduleSidebarOpenOptions {
  readonly maxAttempts?: number
  readonly schedule?: (fn: () => void) => () => void
}

/** Minimal Storage slice for reading/writing client preferences safely. */
export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Subscribable client preference controlling whether the global workbench entry is shown. */
export interface WorkbenchPreference {
  getSnapshot(): boolean
  subscribe(listener: () => void): () => void
  setEnabled(enabled: boolean): void
}

/** Encode one Workspace id as a Repo Atelier `scopeId`. */
export function workspaceScopeId(workspaceId: string): string {
  return `${WORKSPACE_SCOPE_PREFIX}${workspaceId}`
}

/** Safely read browser `localStorage`, returning null when unavailable. */
export function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/**
 * Create the client-side toggle store for the global workbench entry.
 * Enabled by default; only a stored literal `'false'` turns it off.
 */
export function createWorkbenchPreference(storage: StorageLike | null = defaultStorage()): WorkbenchPreference {
  const read = (): boolean => {
    if (storage === null) return true
    try {
      return storage.getItem(WORKBENCH_ENABLED_STORAGE_KEY) !== 'false'
    } catch {
      return true
    }
  }
  let current = read()
  const listeners = new Set<() => void>()

  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setEnabled(enabled) {
      const next = enabled === true
      if (next === current) return
      current = next
      if (storage !== null) {
        try {
          storage.setItem(WORKBENCH_ENABLED_STORAGE_KEY, next ? 'true' : 'false')
        } catch {
          // Storage quota or private-mode restriction: keep in-memory state.
        }
      }
      for (const listener of listeners) listener()
    },
  }
}

/** Load the previously selected Workspace id, or null when absent or unreadable. */
export function loadLastWorkspaceId(storage: StorageLike | null = defaultStorage()): string | null {
  if (storage === null) return null
  try {
    const raw = storage.getItem(WORKBENCH_WORKSPACE_STORAGE_KEY)
    return typeof raw === 'string' && raw !== '' ? raw : null
  } catch {
    return null
  }
}

/** Persist the selected Workspace id for the next visit to the global workbench. */
export function saveLastWorkspaceId(workspaceId: string, storage: StorageLike | null = defaultStorage()): void {
  if (storage === null || workspaceId === '') return
  try {
    storage.setItem(WORKBENCH_WORKSPACE_STORAGE_KEY, workspaceId)
  } catch {
    // Ignore restricted storage.
  }
}

/**
 * Create a subscribable store for the workbench's selected Workspace id, backed
 * by `localStorage`. Sharing one store lets right-sidebar handoffs switch the
 * workbench cleanly whether `WorkbenchPage` mounts fresh or stays resident.
 */
export function createWorkspaceSelectionStore(storage: StorageLike | null = defaultStorage()): WorkspaceSelectionStore {
  let current = loadLastWorkspaceId(storage)
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => current,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    select(workspaceId) {
      if (workspaceId === '') return
      saveLastWorkspaceId(workspaceId, storage)
      if (workspaceId === current) return
      current = workspaceId
      for (const listener of listeners) listener()
    },
  }
}

/** Readable title for one Session summary, or null when only an opaque id is known. */
function sessionTitleOf(summary: WorkbenchSessionSummary | undefined): string | null {
  if (summary === undefined) return null
  const display = typeof summary.displayTitle === 'string' ? summary.displayTitle.trim() : ''
  if (display !== '' && display !== summary.id) return display
  const raw = typeof summary.title === 'string' ? summary.title.trim() : ''
  return raw !== '' ? raw : null
}

/**
 * Pick the Session a global-workbench jump should open for `workspace`:
 * 1. The currently active Session, when it belongs to this Workspace and is not archived;
 * 2. Otherwise the most recently updated non-archived Session in this Workspace
 *    (preferring non-blank Sessions over leftover blanks, breaking ties by Host order);
 * 3. Otherwise a Workspace-level open so the host connects or creates a blank Session.
 */
export function resolveWorkspaceTargetSession(
  workspace: Pick<WorkbenchWorkspaceItem, 'workspaceId' | 'sessionIds'>,
  options: {
    readonly archivedSessionIds?: readonly string[]
    readonly currentSessionId?: string | null
    readonly sessionsById?: Readonly<Record<string, WorkbenchSessionSummary | undefined>> | null
  } = {},
): WorkbenchSessionTarget {
  const archived = new Set(options.archivedSessionIds ?? [])
  const byId = options.sessionsById ?? null
  const hasCatalog = byId !== null && Object.keys(byId).length > 0
  const candidates = (workspace.sessionIds ?? []).filter(id => (
    typeof id === 'string'
    && id !== ''
    && !archived.has(id)
    && (!hasCatalog || Object.prototype.hasOwnProperty.call(byId, id))
  ))

  const currentId = typeof options.currentSessionId === 'string' && options.currentSessionId !== ''
    ? options.currentSessionId
    : null
  if (currentId !== null && candidates.includes(currentId)) {
    return {
      kind: 'session',
      sessionId: currentId,
      title: sessionTitleOf(byId?.[currentId]),
      current: true,
    }
  }

  if (candidates.length === 0) {
    return { kind: 'workspace', workspaceId: workspace.workspaceId }
  }

  const nonBlank = hasCatalog ? candidates.filter(id => byId[id]?.blank !== true) : candidates
  const pool = nonBlank.length > 0 ? nonBlank : candidates
  let best = pool[0]
  let bestTime = Number.NEGATIVE_INFINITY
  for (const id of pool) {
    const updatedAt = byId?.[id]?.updatedAt
    const score = typeof updatedAt === 'number' && Number.isFinite(updatedAt) ? updatedAt : Number.NEGATIVE_INFINITY
    if (score > bestTime) {
      best = id
      bestTime = score
    }
  }
  return {
    kind: 'session',
    sessionId: best,
    title: sessionTitleOf(byId?.[best]),
    current: false,
  }
}

/** Default per-frame scheduler used while waiting for a newly selected Session's right Sidebar to mount. */
function defaultFrameSchedule(fn: () => void): () => void {
  if (typeof requestAnimationFrame === 'function' && typeof cancelAnimationFrame === 'function') {
    const id = requestAnimationFrame(fn)
    return () => { cancelAnimationFrame(id) }
  }
  const id = setTimeout(fn, 16)
  return () => { clearTimeout(id) }
}

/**
 * Reveal `tabKind` in the right Sidebar for `targetSessionId` once that Session's
 * right-Sidebar store is mounted and adopted.
 *
 * For an already-retained Session this succeeds synchronously on attempt 0. For a
 * cold Session opened for the first time, `sidebarRight.mounted` flips before React
 * commits the Session's right-Sidebar seat, so `openTab` retries for a bounded
 * number of animation frames and aborts immediately if the user navigates elsewhere.
 */
export function scheduleSidebarVcsOpen(
  sidebar: SidebarOpenSurface,
  targetSessionId: string,
  tabKind: string,
  options: ScheduleSidebarOpenOptions = {},
): () => void {
  if (targetSessionId === '' || typeof sidebar.openTab !== 'function') return () => {}
  const maxAttempts = Math.max(1, options.maxAttempts ?? 30)
  const schedule = options.schedule ?? defaultFrameSchedule

  const tryOpen = (): 'opened' | 'aborted' | 'retry' => {
    const mounted = sidebar.mounted?.getSnapshot?.()
    if (mounted !== undefined && mounted !== targetSessionId) return 'aborted'
    if (mounted !== targetSessionId) return 'retry'
    try {
      sidebar.openTab(tabKind)
      return 'opened'
    } catch {
      return 'retry'
    }
  }

  const initial = tryOpen()
  if (initial === 'opened' || initial === 'aborted') return () => {}

  let cancelled = false
  let attempts = 1
  let cancelScheduled: (() => void) | undefined
  let unsubscribeMounted: (() => void) | undefined

  const cleanup = () => {
    cancelled = true
    cancelScheduled?.()
    cancelScheduled = undefined
    unsubscribeMounted?.()
    unsubscribeMounted = undefined
  }

  const step = () => {
    if (cancelled) return
    cancelScheduled = undefined
    const outcome = tryOpen()
    if (outcome === 'opened' || outcome === 'aborted' || attempts >= maxAttempts) {
      cleanup()
      return
    }
    attempts += 1
    cancelScheduled = schedule(step)
  }

  if (typeof sidebar.mounted?.subscribe === 'function') {
    unsubscribeMounted = sidebar.mounted.subscribe(() => {
      if (cancelled) return
      const mounted = sidebar.mounted?.getSnapshot?.()
      if (mounted !== undefined && mounted !== targetSessionId) {
        cleanup()
        return
      }
      if (mounted === targetSessionId && tryOpen() === 'opened') {
        cleanup()
      }
    })
  }
  cancelScheduled = schedule(step)
  return cleanup
}

/** Find the Workspace owning `sessionId`, or null when none matches. */
export function resolveSessionWorkspaceId(
  items: readonly WorkbenchWorkspaceItem[],
  sessionId: string | null | undefined,
): string | null {
  if (typeof sessionId !== 'string' || sessionId === '') return null
  for (const item of items) {
    if (Array.isArray(item.sessionIds) && item.sessionIds.includes(sessionId)) return item.workspaceId
  }
  return null
}

/**
 * Pick the active Workspace for the global workbench:
 * 1. Explicit / persisted `preferredId` if still present;
 * 2. Workspace owning the current active `sessionId`, if any;
 * 3. First registered Workspace, or null when none exist.
 */
export function resolveActiveWorkspace(
  items: readonly WorkbenchWorkspaceItem[],
  options: { readonly preferredId?: string | null; readonly sessionId?: string | null } = {},
): WorkbenchWorkspaceItem | null {
  if (items.length === 0) return null
  if (typeof options.preferredId === 'string' && options.preferredId !== '') {
    const preferred = items.find(item => item.workspaceId === options.preferredId)
    if (preferred !== undefined) return preferred
  }
  const fromSession = resolveSessionWorkspaceId(items, options.sessionId)
  if (fromSession !== null) {
    const matched = items.find(item => item.workspaceId === fromSession)
    if (matched !== undefined) return matched
  }
  return items[0] ?? null
}

/** User-visible label for one Workspace, falling back to its directory basename. */
export function workspaceDisplayName(item: Pick<WorkbenchWorkspaceItem, 'title' | 'path'>): string {
  const trimmed = item.title.trim()
  if (trimmed !== '') return trimmed
  const parts = item.path.split(/[\\/]+/u).filter(part => part !== '')
  return parts.at(-1) ?? item.path
}

/** Compact path line replacing standard home prefixes with `~` and middle-eliding deep trees. */
export function shortenWorkspacePath(path: string): string {
  if (path === '') return ''
  const homeNormalized = path
    .replace(/^\/Users\/[^/]+(?=\/|$)/u, '~')
    .replace(/^\/home\/[^/]+(?=\/|$)/u, '~')
    .replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/u, '~')
  const sep = homeNormalized.includes('\\') && !homeNormalized.includes('/') ? '\\' : '/'
  const parts = homeNormalized.split(sep).filter((part, index) => part !== '' || index === 0)
  if (parts.length <= 4) return homeNormalized
  return `${parts[0]}${sep}${parts[1]}${sep}…${sep}${parts.slice(-2).join(sep)}`
}

/** Filter Workspaces by case-insensitive substring match over title, display name, or path. */
export function filterWorkspaces(
  items: readonly WorkbenchWorkspaceItem[],
  query: string,
): readonly WorkbenchWorkspaceItem[] {
  const needle = query.trim().toLowerCase()
  if (needle === '') return items
  return items.filter(item => (
    item.title.toLowerCase().includes(needle)
    || workspaceDisplayName(item).toLowerCase().includes(needle)
    || item.path.toLowerCase().includes(needle)
  ))
}
