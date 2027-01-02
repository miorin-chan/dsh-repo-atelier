import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {
  createMemoryStorage,
  createTestContext,
  installDomEnvironment,
  loadClientBundle,
} from '@miorin/dsh-plugin-test-kit'
import {
  createOpenInAppController,
  formatTerminalCdCommand,
  OPEN_IN_APP_CHOICE_KEY,
  readOpenInAppChoice,
  sameDirectoryPath,
  waitAndChangeTerminalDirectory,
  writeOpenInAppChoice,
} from '../lib/client/repo-actions.js'

const BUNDLE_URL = new URL('../client.js', import.meta.url)
const BUNDLE_ID = '@miorin/dsh-repo-atelier'

function jsonResponse(payload: unknown, ok = true, status = ok ? 200 : 502) {
  return {
    ok,
    status,
    async json() { return payload },
    async text() { return JSON.stringify(payload) },
  }
}

function createFakeStore(initial: { phase: string; writable: boolean; info?: { cwd: string; shell: { path: string } } }) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    store: {
      getSnapshot: () => state,
      subscribe(listener: () => void) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    set(next: typeof initial) {
      state = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount: () => listeners.size,
  }
}

test('formatTerminalCdCommand handles shell dialects and rejects unsafe paths', () => {
  assert.equal(formatTerminalCdCommand("/ws/it's a repo", '/bin/zsh'), "cd -- '/ws/it'\\''s a repo'\r")
  assert.equal(formatTerminalCdCommand('/ws/repo', '/opt/homebrew/bin/fish'), "cd -- '/ws/repo'\r")
  assert.equal(formatTerminalCdCommand('C:\\work\\my "repo"', 'cmd.exe'), 'cd /d "C:\\work\\my ""repo"""\r')
  assert.equal(formatTerminalCdCommand("C:\\work\\it's", 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'), "Set-Location -LiteralPath 'C:\\work\\it''s'\r")
  assert.equal(formatTerminalCdCommand("C:\\work\\a", 'powershell.exe'), "Set-Location -LiteralPath 'C:\\work\\a'\r")
  assert.equal(formatTerminalCdCommand('', '/bin/zsh'), null)
  assert.equal(formatTerminalCdCommand('/ws/a\nb', '/bin/zsh'), null)
  assert.equal(formatTerminalCdCommand('/ws/a\rb', '/bin/zsh'), null)
  assert.equal(formatTerminalCdCommand('/ws/a\0b', '/bin/zsh'), null)
  assert.equal(sameDirectoryPath('/ws/alpha/', '/ws/alpha'), true)
  assert.equal(sameDirectoryPath('/', '/'), true)
  assert.equal(sameDirectoryPath('C:\\Repo\\', 'c:/repo'), true)
  assert.equal(sameDirectoryPath('/ws/alpha', '/ws/beta'), false)
})

test('waitAndChangeTerminalDirectory sends cd once only when cwd differs and cleans up on failure/dispose', () => {
  // Different cwd: waits until connected + writable, then writes exactly once.
  const writes: string[] = []
  let settled = 0
  const pending = createFakeStore({ phase: 'creating', writable: false })
  waitAndChangeTerminalDirectory(
    { state: pending.store, write: data => { writes.push(data) } },
    '/ws/sub',
    { onSettled: () => { settled += 1 } },
  )
  assert.deepEqual(writes, [])
  pending.set({ phase: 'connected', writable: false, info: { cwd: '/ws', shell: { path: '/bin/zsh' } } })
  assert.deepEqual(writes, [])
  pending.set({ phase: 'connected', writable: true, info: { cwd: '/ws', shell: { path: '/bin/zsh' } } })
  assert.deepEqual(writes, ["cd -- '/ws/sub'\r"])
  assert.equal(settled, 1)
  assert.equal(pending.listenerCount(), 0)
  // Subsequent updates never resend.
  pending.set({ phase: 'connected', writable: true, info: { cwd: '/ws', shell: { path: '/bin/zsh' } } })
  assert.equal(writes.length, 1)

  // Equal cwd: settles immediately without writing.
  const sameWrites: string[] = []
  let sameSettled = 0
  const same = createFakeStore({
    phase: 'connected',
    writable: true,
    info: { cwd: '/ws/sub/', shell: { path: '/bin/zsh' } },
  })
  waitAndChangeTerminalDirectory(
    { state: same.store, write: data => { sameWrites.push(data) } },
    '/ws/sub',
    { onSettled: () => { sameSettled += 1 } },
  )
  assert.deepEqual(sameWrites, [])
  assert.equal(sameSettled, 1)
  assert.equal(same.listenerCount(), 0)

  // Failure or explicit cancel unsubscribes and writes nothing.
  const failed = createFakeStore({ phase: 'connecting', writable: false })
  waitAndChangeTerminalDirectory({ state: failed.store, write: () => assert.fail('must not write') }, '/ws/sub')
  failed.set({ phase: 'failed', writable: false })
  assert.equal(failed.listenerCount(), 0)

  const cancelled = createFakeStore({ phase: 'connecting', writable: false })
  const stop = waitAndChangeTerminalDirectory({ state: cancelled.store, write: () => assert.fail('must not write') }, '/ws/sub')
  stop()
  cancelled.set({ phase: 'connected', writable: true, info: { cwd: '/ws', shell: { path: '/bin/zsh' } } })
  assert.equal(cancelled.listenerCount(), 0)
})

test('open-in-app controller reads JSON choice, persists only on remembered success, and serializes busy launches', async () => {
  const storage = createMemoryStorage()
  storage.setItem(OPEN_IN_APP_CHOICE_KEY, JSON.stringify('vscode'))
  assert.equal(readOpenInAppChoice(storage), 'vscode')
  storage.setItem(OPEN_IN_APP_CHOICE_KEY, 'not-json')
  assert.equal(readOpenInAppChoice(storage), '')
  writeOpenInAppChoice('cursor', storage)
  assert.equal(storage.getItem(OPEN_IN_APP_CHOICE_KEY), '"cursor"')

  const calls: Array<{ url: string; body?: unknown }> = []
  let failOpen = false
  let gate: Promise<void> | null = null
  let releaseGate: (() => void) | null = null
  const controller = createOpenInAppController({
    storage,
    fetcher: async (url, init) => {
      const text = String(url)
      if (text === 'open-in-app/apps') {
        calls.push({ url: text })
        return jsonResponse({ apps: ['finder', 'unknown-app', 'vscode', 'cursor'] })
      }
      const body = JSON.parse(String(init?.body))
      calls.push({ url: text, body })
      if (gate !== null) await gate
      return jsonResponse(failOpen ? { code: 'launch-failed' } : { ok: true }, !failOpen)
    },
  })

  await controller.load()
  assert.deepEqual(controller.getSnapshot().apps, ['finder', 'vscode', 'cursor'])

  // Primary launch (remember=false) keeps existing choice.
  assert.deepEqual(await controller.launch('finder', '/ws/alpha', false), { kind: 'opened' })
  assert.equal(controller.getSnapshot().choice, 'cursor')

  // Remembered failure does not update choice and clears busy.
  failOpen = true
  assert.deepEqual(await controller.launch('vscode', '/ws/alpha', true), { kind: 'failed' })
  assert.equal(controller.getSnapshot().choice, 'cursor')
  assert.equal(controller.getSnapshot().busy, false)

  // Concurrent launch is skipped while in flight.
  failOpen = false
  gate = new Promise<void>(resolve => { releaseGate = resolve })
  const inflight = controller.launch('vscode', '/ws/alpha', true)
  assert.equal(controller.getSnapshot().busy, true)
  assert.deepEqual(await controller.launch('finder', '/ws/alpha', false), { kind: 'skipped' })
  releaseGate!()
  gate = null
  assert.deepEqual(await inflight, { kind: 'opened' })
  assert.equal(controller.getSnapshot().choice, 'vscode')
  assert.equal(storage.getItem(OPEN_IN_APP_CHOICE_KEY), '"vscode"')
  controller.dispose()
})

function setupUi(t: any, {
  apps = ['cursor', 'finder', 'vscode'],
  hasTerminalType = true,
  initialTerminalCwd = '/ws',
  postOk = true,
  names = ['alpha', 'beta'],
}: {
  apps?: string[]
  hasTerminalType?: boolean
  initialTerminalCwd?: string
  postOk?: boolean
  names?: string[]
} = {}) {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  dom.window.HTMLElement.prototype.scrollIntoView ??= () => {}
  const previousSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { value: createMemoryStorage(), configurable: true })

  const openRequests: Array<{ app: string; path: string }> = []
  let appsCalls = 0
  t.mock.method(globalThis, 'fetch', async (url: string | URL, init?: RequestInit) => {
    const raw = String(url)
    if (raw === 'open-in-app/apps') {
      appsCalls += 1
      return jsonResponse({ apps })
    }
    if (raw === 'open-in-app/open') {
      openRequests.push(JSON.parse(String(init?.body)))
      return jsonResponse(postOk ? { ok: true } : { code: 'launch-failed' }, postOk)
    }
    const { pathname } = new URL(raw, 'http://localhost')
    if (pathname === '/api/vcs.repositories') {
      return jsonResponse({
        repositories: names.map((name, index) => ({
          path: `/ws/${name}`,
          name,
          vcs: 'git',
          enclosing: index === 0,
          capabilities: { staging: true, workingCopy: 'index', branches: true, remotes: true, tags: true, stashes: true, sync: true, edit: true },
        })),
        cwd: '/ws',
        truncation: null,
        worktreesTruncated: false,
      })
    }
    if (pathname === '/api/vcs.status') {
      return jsonResponse({
        branch: { name: 'main', detached: false, unborn: false, ahead: 0, behind: 0 },
        groups: {}, total: 0, truncated: false, defaultNode: 'worktree',
        stageHistory: { undo: null, redo: null },
        repo: { path: '/ws/alpha', name: 'alpha' }, vcs: 'git',
        capabilities: { staging: true, workingCopy: 'index', branches: true, remotes: true, tags: true, stashes: true, sync: true, edit: true },
      })
    }
    if (pathname === '/api/vcs.log') return jsonResponse({ commits: [], hasMore: false })
    if (pathname === '/api/vcs.activity') return jsonResponse({ entries: [], next: null, failures: [] })
    return jsonResponse({})
  })

  const toasts: string[] = []
  const loaded = loadClientBundle(BUNDLE_URL, {
    expectedId: BUNDLE_ID,
    primitiveOverrides: {
      Tooltip: ({ children, label }: any) => React.createElement('span', { 'data-tooltip': label }, children),
      Toast: ({ text, onDone }: any) => {
        if (!toasts.includes(text)) toasts.push(text)
        return React.createElement('div', { role: 'alert', 'data-toast': text, onClick: onDone }, text)
      },
    },
  })
  const roots = loaded.createRootManager()
  const openedTabs: Array<{ id: string; kind: string; contentId: string; paneId?: string }> = []
  const terminalWrites: string[] = []
  const terminalStore = createFakeStore({ phase: 'creating', writable: false })
  const workspaces = {
    items: [{ workspaceId: 'w1', title: 'Workspace', path: '/ws', sessionIds: ['s1'] }],
    archivedSessionIds: [], phase: 'ready', state: 'idle',
  }
  const sessions = { byId: { s1: { id: 's1', cwd: '/ws', retainedBy: { mainView: 1 }, updatedAt: 1 } } }
  const source = (value: unknown) => ({ getSnapshot: () => value, subscribe: () => () => {} })
  const layout = { activePanelId: null }
  const ctx = createTestContext({
    activeLocale: 'zh',
    services: {
      uiConversation: { events: { register: () => () => {} } },
      sidebarRightTabs: {
        register: () => () => {},
        get: (kind: string) => (kind === 'terminal' && hasTerminalType ? { id: 'terminal', kind: 'terminal' } : undefined),
      },
      sidebarRight: {
        mounted: source('s1'),
        isExpanded: () => true,
        active: () => ({ id: 'repo', kind: 'vcs' }),
        tabsIn: () => openedTabs,
        openTabIn(_sessionId: string, kind: string, options?: { paneId?: string }) {
          const id = `tab-${openedTabs.length + 1}`
          openedTabs.push({ id, kind, contentId: `dsh-page://${kind}/${id}`, paneId: options?.paneId })
          return id
        },
        openTab() {},
        commandTarget: () => undefined,
      },
      webTerminals: {
        view() {
          return {
            state: terminalStore.store,
            write(data: string) { terminalWrites.push(data) },
          }
        },
      },
      sessions: { list: source(sessions) },
      workspaces: { list: source(workspaces) },
      layout: { panelInfo: source(layout), selectPanel(id: string | null) { (layout as any).activePanelId = id } },
      uiWorkspace: { openSession() { (layout as any).activePanelId = null } },
      shortcuts: { register: () => () => {} },
    },
  })
  t.after(async () => {
    try {
      await roots.unmountAllAsync()
      ctx.disposeSync()
      ctx.assertClean()
    } finally {
      if (previousSessionStorage) Object.defineProperty(globalThis, 'sessionStorage', previousSessionStorage)
      else Reflect.deleteProperty(globalThis, 'sessionStorage')
      dom.restore()
    }
  })

  loaded.plugin.apply(ctx)
  const useWorkspaces = (select: (v: unknown) => unknown) => select(workspaces)
  const mount = (slot: string, props: Record<string, unknown> = {}) => roots.mountSlotAsync(ctx.slots.require(slot), {
    locale: ctx.locale, ownerProps: { useWorkspaces, ...props },
  })
  const { signal } = new AbortController()
  const sidebar = () => mount('sidebar.right.pane.tab', {
    sessionId: 's1', useTabInfo: () => ({ tab: { visible: true, signal }, panel: { id: 'pane-1', isFloating: false } }),
  })
  const click = async (view: any, selector: string) => {
    const el = view.container.querySelector(selector)
    assert.ok(el, `Expected ${selector} in ${view.container.textContent}`)
    await roots.act(async () => el.click())
  }
  const connectTerminal = (cwd = initialTerminalCwd) => roots.act(async () => {
    terminalStore.set({ phase: 'connected', writable: true, info: { cwd, shell: { path: '/bin/zsh' } } })
  })
  return {
    dom, roots, mount, sidebar, click, openRequests, openedTabs, terminalWrites, connectTerminal, toasts,
    getAppsCalls: () => appsCalls,
  }
}

test('single-repo header renders native open-in-app and built-in terminal lazily and wires both to repository.path', async t => {
  const ui = setupUi(t)
  assert.equal(ui.getAppsCalls(), 0, 'apps catalog must not fetch during plugin startup')

  const view = await ui.sidebar()
  await ui.roots.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  assert.equal(ui.getAppsCalls(), 1)

  const trailing = view.container.querySelector('.vcs-column-title-row .vcs-title-trailing')
  assert.ok(trailing)
  const terminalBtn = trailing.querySelector('[data-repo-open-terminal]')
  const openIn = trailing.querySelector('[data-repo-open-in]')
  assert.ok(terminalBtn && openIn)
  assert.equal(trailing.nextElementSibling?.classList.contains('vcs-layout-wrap'), true)

  // Clicking primary button launches first app without saving choice.
  await ui.click(view, '[data-repo-open-in-main]')
  assert.deepEqual(ui.openRequests, [{ app: 'cursor', path: '/ws/alpha' }])
  assert.equal(ui.dom.localStorage.getItem(OPEN_IN_APP_CHOICE_KEY), null)

  // Picking another app from the dropdown launches it and persists choice.
  await ui.click(view, '[data-repo-open-in-more]')
  const items = [...view.container.querySelectorAll('.vcs-open-target-anchor [role="menuitem"]')]
  assert.equal(items.length, 3)
  await ui.roots.act(async () => { (items[2] as HTMLElement).click() })
  assert.deepEqual(ui.openRequests.at(-1), { app: 'vscode', path: '/ws/alpha' })
  assert.equal(ui.dom.localStorage.getItem(OPEN_IN_APP_CHOICE_KEY), '"vscode"')

  // Clicking built-in terminal opens a tab in the same pane and cds into /ws/alpha once writable.
  await ui.click(view, '[data-repo-open-terminal]')
  assert.equal(ui.openedTabs.length, 1)
  assert.equal(ui.openedTabs[0].kind, 'terminal')
  assert.equal(ui.openedTabs[0].paneId, 'pane-1')
  assert.deepEqual(ui.terminalWrites, [])
  await ui.connectTerminal('/ws')
  assert.deepEqual(ui.terminalWrites, ["cd -- '/ws/alpha'\r"])

  // All repositories hides both controls.
  await ui.click(view, '[data-all-repositories]')
  assert.ok(!view.container.querySelector('[data-repo-open-terminal]'))
  assert.ok(!view.container.querySelector('[data-repo-open-in]'))
})

test('global workbench omits built-in terminal and launch failure shows toast', async t => {
  const globalUi = setupUi(t, { postOk: false })
  const main = await globalUi.mount('main')
  await globalUi.roots.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  assert.ok(!main.container.querySelector('[data-repo-open-terminal]'), 'global workbench must omit built-in terminal')
  assert.ok(main.container.querySelector('[data-repo-open-in]'))
  await globalUi.click(main, '[data-repo-open-in-main]')
  await globalUi.roots.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  assert.deepEqual(globalUi.toasts, ['打开失败，请重试'])
})

test('empty apps hides open-in-app and unregistered terminal hides terminal button', async t => {
  const hiddenUi = setupUi(t, { apps: [], hasTerminalType: false })
  const sidebar = await hiddenUi.sidebar()
  await hiddenUi.roots.act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  assert.ok(!sidebar.container.querySelector('[data-repo-open-terminal]'))
  assert.ok(!sidebar.container.querySelector('[data-repo-open-in]'))
})
