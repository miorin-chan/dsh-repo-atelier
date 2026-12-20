/**
 * Pure state and resolution rules for the global VCS workbench.
 *
 * Kept free of React and DSH runtime imports so `scripts/build.mjs` mirrors it
 * under `lib/client/` for direct unit testing.
 */

import type { SessionOrigin } from '@deepseek-ai/dsh-session/types'
import { hasSessionRow, isListedSession } from '@miorin/dsh-session-list/catalog'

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

/** Open Workspace ids in tab order, independent of the registry's sort order. */
export const WORKBENCH_TABS_STORAGE_KEY = 'dsh-repo-atelier.workbench.tabs'

/** Explicit workbench visits, most recent first, including closed tabs. */
export const WORKBENCH_RECENT_STORAGE_KEY = 'dsh-repo-atelier.workbench.recent'

/** Workspace metadata shared by the tab strip and its picker. */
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

/** Session metadata for ranking workspaces and returning to a Session sidebar. */
export interface WorkbenchSessionSummary {
  readonly id?: string
  readonly title?: string
  readonly displayTitle?: string
  readonly origin?: SessionOrigin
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

/** An empty tab strip has no active Workspace. */
export interface WorkspaceTabs {
  readonly ids: readonly string[]
  /** While choosing, keep the return workspace selected in durable state. */
  readonly activeId: string | null
  readonly choosing?: true
}

/** Shared by the workbench and right-sidebar handoffs, even before the workbench mounts. */
export interface WorkspaceSelectionStore {
  /** null needs a default. An empty list is the reader's explicit choice. */
  getSnapshot(): WorkspaceTabs | null
  getRecentIds(): readonly string[]
  subscribe(listener: () => void): () => void
  openChooser(): void
  cancelChooser(): void
  select(workspaceId: string): void
  close(workspaceId: string): void
  reconcile(items: readonly WorkbenchWorkspaceItem[], currentSessionId: string | null): void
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

function isWorkspaceId(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

/** Load the previously selected Workspace id, or null when absent or unreadable. */
export function loadLastWorkspaceId(storage: StorageLike | null = defaultStorage()): string | null {
  if (storage === null) return null
  try {
    const raw = storage.getItem(WORKBENCH_WORKSPACE_STORAGE_KEY)
    return isWorkspaceId(raw) ? raw : null
  } catch {
    return null
  }
}

/** A null selection clears the previous id when the Workspace registry becomes empty. */
export function saveLastWorkspaceId(workspaceId: string | null, storage: StorageLike | null = defaultStorage()): void {
  if (storage === null || (workspaceId !== null && !isWorkspaceId(workspaceId))) return
  try {
    storage.setItem(WORKBENCH_WORKSPACE_STORAGE_KEY, workspaceId ?? '')
  } catch {
    // Ignore restricted storage.
  }
}

function workspaceTabs(ids: readonly string[], activeId: string | null, choosing = false): WorkspaceTabs {
  const tabs = { ids: Object.freeze(ids), activeId }
  return Object.freeze(choosing && activeId !== null ? { ...tabs, choosing: true as const } : tabs)
}

/** Preserve an intentionally empty list, treating unusable data as missing. */
function loadWorkspaceIds(storage: StorageLike | null, key: string): string[] | null {
  try {
    const raw = storage?.getItem(key)
    const value: unknown = raw ? JSON.parse(raw) : null
    if (!Array.isArray(value)) return null
    const ids = [...new Set(value.filter(isWorkspaceId))]
    return ids.length || value.length === 0 ? ids : null
  } catch {
    return null
  }
}

function loadWorkspaceTabs(storage: StorageLike | null): WorkspaceTabs | null {
  const saved = loadLastWorkspaceId(storage)
  const ids = loadWorkspaceIds(storage, WORKBENCH_TABS_STORAGE_KEY) ?? (saved ? [saved] : null)
  if (ids === null) return null
  if (ids.length === 0) return workspaceTabs([], null)
  return workspaceTabs(ids, saved !== null && ids.includes(saved) ? saved : ids[0])
}

/** Keep the active tab or its first surviving right neighbor, then its last left neighbor. */
function retainWorkspaceTabs(tabs: WorkspaceTabs, keep: (id: string) => boolean): WorkspaceTabs {
  const ids = [...new Set(tabs.ids.filter(keep))]
  const activeIndex = tabs.activeId === null ? 0 : tabs.ids.indexOf(tabs.activeId)
  const activeId = tabs.ids.find((id, index) => index >= activeIndex && keep(id)) ?? ids.at(-1) ?? null
  return ids.length === tabs.ids.length && activeId === tabs.activeId ? tabs : workspaceTabs(ids, activeId, tabs.choosing)
}

/** Compute the first render without persisting a partial or pending registry. */
export function resolveWorkspaceTabs(
  tabs: WorkspaceTabs | null,
  items: readonly WorkbenchWorkspaceItem[],
  currentSessionId: string | null,
): WorkspaceTabs | null {
  if (tabs?.ids.length === 0) return tabs
  const available = items.filter(item => isWorkspaceId(item.workspaceId))
  if (tabs !== null) {
    const registered = new Set(available.map(item => item.workspaceId))
    const retained = retainWorkspaceTabs(tabs, id => registered.has(id))
    if (retained.ids.length > 0 || tabs.choosing) return retained
  }
  const fallback = resolveSessionWorkspaceId(available, currentSessionId) ?? available[0]?.workspaceId
  return fallback === undefined ? null : workspaceTabs([fallback], fallback)
}

/** Persist only after an explicit action or reconciliation with a ready registry. */
export function createWorkspaceSelectionStore(storage: StorageLike | null = defaultStorage()): WorkspaceSelectionStore {
  let current = loadWorkspaceTabs(storage)
  let recent = loadWorkspaceIds(storage, WORKBENCH_RECENT_STORAGE_KEY) ?? (current?.activeId ? [current.activeId] : [])
  let pendingRestore = true
  const listeners = new Set<() => void>()
  const update = (next: WorkspaceTabs | null, nextRecent = recent) => {
    const changed = next !== current
    const reordered = nextRecent !== recent
    if (reordered || (pendingRestore && next !== null)) {
      recent = nextRecent
      try {
        storage?.setItem(WORKBENCH_RECENT_STORAGE_KEY, JSON.stringify(recent))
      } catch {
        // Keep the in-memory order independent of tab persistence.
      }
    }
    // The initial selection may have come from the legacy single-id preference.
    if (!changed && (!pendingRestore || next === null)) return
    if (pendingRestore || current?.ids !== next?.ids || current?.activeId !== next?.activeId) {
      pendingRestore = false
      saveLastWorkspaceId(next?.activeId ?? null, storage)
      try {
        storage?.setItem(WORKBENCH_TABS_STORAGE_KEY, JSON.stringify(next?.ids ?? null))
      } catch {
        // Restricted storage or quota exhaustion leaves the in-memory tabs usable.
      }
    }
    current = next
    if (!changed) return
    for (const listener of listeners) listener()
  }
  return {
    getSnapshot: () => current,
    getRecentIds: () => recent,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    openChooser() {
      if (current?.activeId && !current.choosing) update(workspaceTabs(current.ids, current.activeId, true))
    },
    cancelChooser() {
      if (current?.choosing) update(workspaceTabs(current.ids, current.activeId))
    },
    select(workspaceId) {
      if (!isWorkspaceId(workspaceId)) return
      const visits = recent[0] === workspaceId ? recent : [workspaceId, ...recent.filter(id => id !== workspaceId)]
      if (workspaceId === current?.activeId && !current.choosing) return update(current, visits)
      const open = current?.ids ?? []
      const ids = open.includes(workspaceId) ? open : [...open, workspaceId]
      update(workspaceTabs(ids, workspaceId), visits)
    },
    close(workspaceId) {
      if (!current?.ids.includes(workspaceId)) return
      update(retainWorkspaceTabs(current, id => id !== workspaceId))
    },
    reconcile(items, currentSessionId) {
      const registered = new Set(items.map(item => item.workspaceId))
      const retained = recent.filter(id => registered.has(id))
      update(resolveWorkspaceTabs(current, items, currentSessionId), retained.length === recent.length ? recent : retained)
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
 * Only independent rows are jump targets once the Session catalog is available.
 * Until then, keep the Workspace's unarchived membership in Host order.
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
    && (!hasCatalog || (Object.prototype.hasOwnProperty.call(byId, id) && hasSessionRow(byId[id])))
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

  const nonBlank = hasCatalog ? candidates.filter(id => isListedSession(byId[id])) : candidates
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

/** User-visible label for one Workspace, falling back to its directory basename. */
export function workspaceDisplayName(item: Pick<WorkbenchWorkspaceItem, 'title' | 'path'>): string {
  const trimmed = item.title.trim()
  if (trimmed !== '') return trimmed
  const parts = item.path.split(/[\\/]+/u).filter(part => part !== '')
  return parts.at(-1) ?? item.path
}

/** Only add directory context when open workspaces share a display name. */
export function workspaceTabLabel(item: WorkbenchWorkspaceItem, tabs: readonly WorkbenchWorkspaceItem[]): string {
  const name = workspaceDisplayName(item)
  const others = tabs.filter(tab => tab.workspaceId !== item.workspaceId && workspaceDisplayName(tab) === name)
  if (others.length === 0) return name
  const directories = (path: string) => path.split(/[\\/]+/u).filter(Boolean).reverse()
  const peers = others.map(tab => directories(tab.path))
  const hint = directories(item.path).find((dir, depth) => peers.every(parts => parts[depth] !== dir))
  return `${name} · ${hint ?? shortenWorkspacePath(item.path)}`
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

/** Rank explicit visits first. For unvisited workspaces, use existing conversation activity. */
export function workspaceChoiceRanks(
  items: readonly WorkbenchWorkspaceItem[],
  recentIds: readonly string[],
  sessionsById: Readonly<Record<string, WorkbenchSessionSummary | undefined>> | null,
  archivedSessionIds: readonly string[],
): ReadonlyMap<string, number> {
  const ranks = new Map(recentIds.map((id, index) => [id, index]))
  const archived = new Set(archivedSessionIds)
  const activity: { id: string; time: number }[] = []
  for (const item of items) {
    if (ranks.has(item.workspaceId)) continue
    let time = -Infinity
    for (const id of item.sessionIds) {
      const session = sessionsById?.[id]
      if (archived.has(id) || !isListedSession(session) || typeof session?.updatedAt !== 'number') continue
      if (Number.isFinite(session.updatedAt)) time = Math.max(time, session.updatedAt)
    }
    if (time > -Infinity) activity.push({ id: item.workspaceId, time })
  }
  for (const { id } of activity.sort((a, b) => b.time - a.time)) ranks.set(id, ranks.size)
  return ranks
}

/** Latest known session activity timestamp belonging to a workspace (or standalone session). */
export function workspaceActivityAt(
  workspace: WorkbenchWorkspaceItem | null,
  sessionId: string | null,
  sessionsById: Readonly<Record<string, WorkbenchSessionSummary | undefined>> | null,
): number | null {
  if (sessionsById === null) return null
  let latest = -Infinity
  const check = (id: string) => {
    const time = sessionsById[id]?.updatedAt
    if (typeof time === 'number' && Number.isFinite(time) && time > 0) latest = Math.max(latest, time)
  }
  if (workspace !== null) {
    for (const id of workspace.sessionIds) check(id)
  }
  if (sessionId !== null && sessionId !== '') check(sessionId)
  return latest > -Infinity ? latest : null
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
