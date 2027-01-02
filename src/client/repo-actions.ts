/**
 * Host-independent logic for single-repository external-app opening and
 * built-in terminal directory handoff. Mirrored to `lib/client/` for Node tests.
 */

import { createLazyTransportFetch } from '@miorin/dsh-http-bridge/client'

/** Shared localStorage key persisted by DSH's native `dsh-client-ui-open-in-app` controller. */
export const OPEN_IN_APP_CHOICE_KEY = 'dsh.open-in-app.choice'
/** Relative route serving installed application IDs in host order. */
export const OPEN_IN_APP_APPS_ROUTE = 'open-in-app/apps'
/** Relative route prefix serving PNG icons for installed application IDs. */
export const OPEN_IN_APP_ICON_PREFIX_ROUTE = 'open-in-app/icon'
/** Relative route launching one application on an absolute host directory. */
export const OPEN_IN_APP_OPEN_ROUTE = 'open-in-app/open'

/** Ordered product names matching DSH's `open-in-app` catalog. */
export const OPEN_IN_APP_FALLBACK_NAMES: Readonly<Record<string, string>> = Object.freeze({
  finder: 'Finder',
  explorer: 'File Explorer',
  filemanager: 'Files',
  cursor: 'Cursor',
  vscode: 'VS Code',
  vscodeinsiders: 'VS Code Insiders',
  windsurf: 'Windsurf',
  zed: 'Zed',
  sublimetext: 'Sublime Text',
  xcode: 'Xcode',
  androidstudio: 'Android Studio',
  intellij: 'IntelliJ IDEA',
  pycharm: 'PyCharm',
  webstorm: 'WebStorm',
  phpstorm: 'PhpStorm',
  goland: 'GoLand',
  rider: 'Rider',
  rustrover: 'RustRover',
  fork: 'Fork',
  sourcetree: 'Sourcetree',
  github: 'GitHub Desktop',
  tower: 'Tower',
  gitkraken: 'GitKraken',
  smartgit: 'SmartGit',
  sublimemerge: 'Sublime Merge',
  ghostty: 'Ghostty',
  warp: 'Warp',
  iterm: 'iTerm2',
  kitty: 'kitty',
  terminal: 'Terminal',
  windowsterminal: 'Windows Terminal',
  gitbash: 'Git Bash',
  gnometerminal: 'GNOME Terminal',
  konsole: 'Konsole',
})

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export type OpenInAppOutcome =
  | { readonly kind: 'opened' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'skipped' }

export interface OpenInAppSnapshot {
  readonly apps: readonly string[] | null
  readonly choice: string
  readonly busy: boolean
}

export interface OpenInAppController {
  getSnapshot(): OpenInAppSnapshot
  subscribe(listener: () => void): () => void
  load(): Promise<void>
  syncChoice(): void
  launch(appId: string, path: string, remember: boolean): Promise<OpenInAppOutcome>
  dispose(): void
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>

function defaultLocalStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Read DSH's JSON-serialized `dsh.open-in-app.choice` preference safely. */
export function readOpenInAppChoice(storage: StorageLike | null = defaultLocalStorage()): string {
  if (storage === null) return ''
  try {
    const raw = storage.getItem(OPEN_IN_APP_CHOICE_KEY)
    if (raw === null) return ''
    const parsed: unknown = JSON.parse(raw)
    return typeof parsed === 'string' ? parsed : ''
  } catch {
    return ''
  }
}

/** Persist DSH's JSON-serialized `dsh.open-in-app.choice` preference safely. */
export function writeOpenInAppChoice(appId: string, storage: StorageLike | null = defaultLocalStorage()): void {
  if (storage === null) return
  try {
    storage.setItem(OPEN_IN_APP_CHOICE_KEY, JSON.stringify(appId))
  } catch {
    // Restricted storage or quota exhaustion leaves the in-memory choice usable.
  }
}

/** Keep only catalog app IDs in the order returned by the host. */
export function filterCatalogApps(apps: unknown): readonly string[] {
  if (!Array.isArray(apps)) return []
  return apps.filter((id): id is string => typeof id === 'string' && Object.hasOwn(OPEN_IN_APP_FALLBACK_NAMES, id))
}

/** Pick the remembered installed app, falling back to the first installed app. */
export function preferredOpenInApp(apps: readonly string[], choice: string): string | undefined {
  return apps.includes(choice) ? choice : apps[0]
}

/**
 * Create a per-plugin-instance controller matching DSH's native directory opener
 * contract. Availability is fetched lazily on first panel mount, never at startup.
 */
export function createOpenInAppController(options: {
  readonly fetcher?: FetchLike
  readonly storage?: StorageLike | null
} = {}): OpenInAppController {
  const fetcher: FetchLike = options.fetcher ?? createLazyTransportFetch()
  const getStorage = () => (options.storage === undefined ? defaultLocalStorage() : options.storage)
  let snapshot: OpenInAppSnapshot = {
    apps: null,
    choice: readOpenInAppChoice(getStorage()),
    busy: false,
  }
  let loading: Promise<void> | null = null
  let disposed = false
  const listeners = new Set<() => void>()

  const publish = (next: OpenInAppSnapshot): void => {
    if (disposed) return
    snapshot = next
    for (const listener of [...listeners]) listener()
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    syncChoice() {
      const nextChoice = readOpenInAppChoice(getStorage())
      if (nextChoice !== snapshot.choice) publish({ ...snapshot, choice: nextChoice })
    },
    load() {
      if (disposed) return Promise.resolve()
      if (loading !== null) return loading
      loading = (async () => {
        let apps: readonly string[] = []
        try {
          const response = await fetcher(OPEN_IN_APP_APPS_ROUTE, { headers: { accept: 'application/json' } })
          if (response.ok) {
            const payload: unknown = await response.json()
            if (typeof payload === 'object' && payload !== null && 'apps' in payload) {
              apps = filterCatalogApps((payload as { apps?: unknown }).apps)
            }
          }
        } catch {
          // Unreachable host or unreadable response hides the opener instead of breaking the header.
        }
        publish({ ...snapshot, apps })
      })()
      return loading
    },
    async launch(appId, path, remember) {
      if (disposed || snapshot.busy) return { kind: 'skipped' }
      publish({ ...snapshot, busy: true })
      try {
        const response = await fetcher(OPEN_IN_APP_OPEN_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ app: appId, path }),
        })
        if (!response.ok) {
          publish({ ...snapshot, busy: false })
          return { kind: 'failed' }
        }
        let nextChoice = snapshot.choice
        if (remember) {
          nextChoice = appId
          writeOpenInAppChoice(appId, getStorage())
        }
        publish({ ...snapshot, busy: false, choice: nextChoice })
        return { kind: 'opened' }
      } catch {
        publish({ ...snapshot, busy: false })
        return { kind: 'failed' }
      }
    },
    dispose() {
      disposed = true
      listeners.clear()
    },
  }
}

/** Normalize a directory path for equality checks without resolving symlinks. */
export function normalizeDirectoryPath(path: string): string {
  const isWindows = /^[A-Za-z]:[\\/]/u.test(path) || path.startsWith('\\\\')
  let normalized = isWindows ? path.replaceAll('\\', '/') : path
  while (normalized.length > 1 && normalized.endsWith('/')) {
    if (isWindows && /^[A-Za-z]:\/$/u.test(normalized)) break
    normalized = normalized.slice(0, -1)
  }
  return isWindows ? normalized.toLowerCase() : normalized
}

/** Check whether two directory strings name the same path. */
export function sameDirectoryPath(left: string, right: string): boolean {
  return normalizeDirectoryPath(left) === normalizeDirectoryPath(right)
}

function shellKind(shellPath: string): string {
  const slash = Math.max(shellPath.lastIndexOf('/'), shellPath.lastIndexOf('\\'))
  return shellPath.slice(slash + 1).toLowerCase().replace(/\.exe$/u, '')
}

/**
 * Format a single `cd` command for the spawned shell, or null when the path is
 * unsafe to inject into a terminal input stream.
 */
export function formatTerminalCdCommand(targetPath: string, shellPath: string): string | null {
  if (targetPath === '' || /[\0\r\n]/u.test(targetPath)) return null
  const kind = shellKind(shellPath)
  if (kind === 'cmd') return `cd /d "${targetPath.replaceAll('"', '""')}"\r`
  if (kind === 'pwsh' || kind === 'powershell') return `Set-Location -LiteralPath '${targetPath.replaceAll("'", "''")}'\r`
  return `cd -- '${targetPath.replaceAll("'", "'\\''")}'\r`
}

/** Minimal observable terminal state consumed after opening a built-in terminal tab. */
export interface TerminalViewSnapshot {
  readonly phase: string
  readonly writable: boolean
  readonly info?: {
    readonly cwd: string
    readonly shell: { readonly path: string }
  } | undefined
}

export interface TerminalViewLike {
  readonly state: {
    getSnapshot(): TerminalViewSnapshot
    subscribe(listener: () => void): () => void
  }
  write(data: string, typed?: boolean): void
}

/** Default timeout waiting for a freshly opened built-in terminal to become writable. */
export const TERMINAL_HANDOFF_TIMEOUT_MS = 15_000

/**
 * Wait once for a newly created built-in terminal tab to connect and send one
 * shell-appropriate `cd` when its initial `cwd` differs from `targetPath`.
 */
export function waitAndChangeTerminalDirectory(
  view: TerminalViewLike,
  targetPath: string,
  options: { readonly timeoutMs?: number; readonly onSettled?: () => void } = {},
): () => void {
  const timeoutMs = options.timeoutMs ?? TERMINAL_HANDOFF_TIMEOUT_MS
  let done = false
  let unsubscribe = () => {}
  let timer: ReturnType<typeof setTimeout> | undefined

  const finish = (): void => {
    if (done) return
    done = true
    unsubscribe()
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    options.onSettled?.()
  }

  const check = (): void => {
    if (done) return
    const state = view.state.getSnapshot()
    if (state.phase === 'failed' || state.phase === 'closed' || state.phase === 'closing') {
      finish()
      return
    }
    if (state.phase === 'connected' && state.writable && state.info !== undefined) {
      finish()
      if (sameDirectoryPath(state.info.cwd, targetPath)) return
      const command = formatTerminalCdCommand(targetPath, state.info.shell.path)
      if (command !== null) view.write(command, false)
    }
  }

  timer = setTimeout(finish, timeoutMs)
  unsubscribe = view.state.subscribe(check)
  check()
  return finish
}
