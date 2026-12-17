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
  readonly state?: 'idle' | 'loading' | 'error'
  readonly phase?: 'pending' | 'ready'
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
