import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import React from 'react'
import {
  createMemoryStorage,
  createTestContext,
  DSH_LOCALES,
  installDomEnvironment,
  loadClientBundle,
} from '@miorin/dsh-plugin-test-kit'

const BUNDLE_URL = new URL('../client.js', import.meta.url)
const BUNDLE_ID = '@miorin/dsh-repo-atelier'

/** Load the generated bundle with real React and default or overridden primitives. */
function loadRealBundle(options = {}) {
  return loadClientBundle(BUNDLE_URL, { expectedId: BUNDLE_ID, ...options })
}

/** Create a fake JSON HTTP response for mocked `/api/vcs.*` routes. */
function jsonResponse(payload) {
  return {
    ok: true,
    status: 200,
    async json() { return payload },
    async text() { return JSON.stringify(payload) },
  }
}

const TEST_GIT_CAPABILITIES = {
  staging: true,
  workingCopy: 'index',
  branches: true,
  remotes: true,
  tags: true,
  stashes: true,
  sync: true,
  edit: true,
}

function makeTestReposAnswer(names, capabilities = TEST_GIT_CAPABILITIES) {
  return {
    repositories: names.map((name, index) => ({
      path: `/ws/${name}`,
      name,
      vcs: 'git',
      enclosing: index === 0,
      capabilities,
    })),
    cwd: '/ws',
    truncation: null,
    worktreesTruncated: false,
  }
}

function makeTestStatusAnswer(name, branchName = 'main') {
  return {
    branch: { name: branchName, detached: false, unborn: false, ahead: 0, behind: 0 },
    groups: {},
    total: 0,
    truncated: false,
    defaultNode: 'worktree',
    stageHistory: { undo: null, redo: null },
    repo: { path: `/ws/${name}`, name },
    vcs: 'git',
    capabilities: TEST_GIT_CAPABILITIES,
  }
}

/** Run the packaged plugin, including the actual panel chunk and both registration layers. */
function setup(t, {
  names = ['alpha', 'beta'],
  summaries = {},
  sessionCwd = '/ws',
  activeLocale = 'zh',
  chunks,
  capabilities,
  statusOverrides,
  editAnswer,
  fileAnswer,
  diffAnswer,
} = {}) {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  dom.window.HTMLElement.prototype.scrollIntoView ??= () => {}
  const previousSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { value: createMemoryStorage(), configurable: true })
  const requests = []
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url, 'http://localhost')
    const scope = searchParams.get('scopeId')
    requests.push({ pathname, scope })
    if (pathname === '/api/vcs.turn') return jsonResponse(summaries[searchParams.get('turn')])
    if (pathname === '/api/vcs.repositories') {
      const cwd = scope === 's1' ? sessionCwd : '/ws'
      return jsonResponse({ ...makeTestReposAnswer(names, capabilities), cwd })
    }
    if (pathname === '/api/vcs.status') return jsonResponse({ ...makeTestStatusAnswer('alpha'), ...statusOverrides })
    if (pathname === '/api/vcs.edit' && editAnswer !== undefined) return jsonResponse(editAnswer)
    if (pathname === '/api/vcs.file' && fileAnswer !== undefined) return jsonResponse(fileAnswer)
    if (pathname === '/api/vcs.diff' && diffAnswer !== undefined) return jsonResponse(diffAnswer)
    if (pathname === '/api/vcs.log') return jsonResponse({ commits: [], hasMore: false })
    if (pathname === '/api/vcs.activity') return jsonResponse({ entries: [], next: null, failures: [] })
    return jsonResponse({})
  })
  const loaded = loadRealBundle({
    ...(chunks !== undefined ? { chunks } : {}),
    primitiveOverrides: {
      Tooltip: ({ children, label, side }) => React.createElement('span', { 'data-tooltip': label, 'data-side': side }, children),
    },
  })
  const roots = loaded.createRootManager()
  const commands = new Map()
  const definitions = []
  const tabTypes = []
  const opened = []
  const workspaces = {
    items: [{ workspaceId: 'w1', title: 'Workspace', path: '/ws', sessionIds: ['s1'] }],
    archivedSessionIds: [], phase: 'ready', state: 'idle',
  }
  const workspaceListeners = new Set()
  const removeWorkspace = () => {
    workspaces.items = []
    for (const notify of workspaceListeners) notify()
  }
  const sessions = { byId: { s1: { id: 's1', cwd: sessionCwd, retainedBy: { mainView: 1 }, updatedAt: 1 } } }
  const source = value => ({ getSnapshot: () => value, subscribe: () => () => {} })
  const layout = { activePanelId: null }
  const ctx = createTestContext({
    activeLocale,
    services: {
      uiConversation: { events: { register(value) { definitions.push(value); return () => {} } } },
      sidebarRightTabs: { register(value) { tabTypes.push(value); return () => {} } },
      sidebarRight: {
        mounted: source('s1'), isExpanded: () => true, active: () => ({ id: 'repo', kind: 'vcs' }),
        openTab(kind, options) { opened.push({ kind, options }) },
        commandTarget: () => undefined,
      },
      sessions: { list: source(sessions) },
      workspaces: { list: {
        getSnapshot: () => workspaces,
        subscribe(notify) { workspaceListeners.add(notify); return () => workspaceListeners.delete(notify) },
      } },
      layout: { panelInfo: source(layout), selectPanel(id) { layout.activePanelId = id } },
      uiWorkspace: { openSession(id) { assert.equal(id, 's1'); layout.activePanelId = null } },
      shortcuts: { register(command) { commands.set(command.id, command); return () => { commands.delete(command.id) } } },
    },
  })
  t.after(async () => {
    try {
      await roots.unmountAllAsync()
      ctx.disposeSync()
      ctx.assertClean()
      assert.ok(!dom.document.head.querySelector('style[data-plugin^="dsh-repo-atelier"]'))
    } finally {
      if (previousSessionStorage) Object.defineProperty(globalThis, 'sessionStorage', previousSessionStorage)
      else Reflect.deleteProperty(globalThis, 'sessionStorage')
      dom.restore()
    }
  })
  loaded.plugin.apply(ctx)
  const useWorkspaces = select => select(workspaces)
  const mount = (slot, props = {}) => roots.mountSlotAsync(ctx.slots.require(slot), {
    locale: ctx.locale, ownerProps: { useWorkspaces, ...props },
  })
  const { signal } = new AbortController()
  const sidebar = (tab = {}) => mount('sidebar.right.pane.tab', {
    sessionId: 's1', useTabInfo: () => ({ tab: { visible: true, signal, ...tab } }),
  })
  const click = async (view, selector) => {
    const button = view.container.querySelector(selector)
    assert.ok(button, `Expected ${selector} in ${view.container.textContent}`)
    await roots.act(async () => button.click())
  }
  return { ctx, loaded, dom, roots, mount, click, sidebar, layout, commands, opened, requests, definitions, tabTypes, removeWorkspace }
}

test('VCS keeps its page, guide, shortcuts, local preference and lazy panel resources', async t => {
  const { ctx, loaded, dom, commands, mount, click, definitions, tabTypes, requests } = setup(t, { names: [] })
  assert.equal(definitions[0].kind, 'vcs-changes')
  const [tab] = tabTypes
  assert.equal(tab.id, 'dsh-vcs-panel')
  assert.equal(tab.kind, 'vcs')
  assert.equal(tab.title(), '版本工作台')
  assert.equal(tab.guide[0].order, 15)
  assert.equal(tab.guide[0].commandId, 'vcs.view.toggle')
  assert.equal(tab.guide[0].description(), '工作改动、diff 与提交历史。')
  for (const slot of ['sidebar.right.pane.tab', 'sidebar.right.pane.tab.title']) {
    assert.equal(ctx.slots.require(slot).options.key, tab.id)
  }
  const nav = ctx.slots.require('sidebar.panellist')
  assert.equal(nav.options.id, 'dsh-repo-atelier-workbench')
  assert.equal(nav.options.label(), '版本工作台')
  assert.equal(nav.options.order, 21)
  assert.equal(ctx.slots.require('main').options.key, nav.options.id)
  assert.equal(ctx.slots.require('plugins.bundle.config').options.key, BUNDLE_ID)
  assert.equal(ctx.slots.has('sidebar.panellist.trailing'), false)
  const defaults = commands.get(tab.guide[0].commandId).defaults
  assert.deepEqual(Object.keys(defaults).sort(), ['desktop:linux', 'desktop:macos', 'desktop:windows', 'web:macos', 'web:windows'])
  for (const binding of Object.values(defaults)) assert.deepEqual(binding, { code: 'KeyG', modifiers: ['primary', 'shift'] })
  assert.deepEqual(commands.get('vcs.workbench.toggle').defaults, {})
  assert.equal(commands.get('vcs.workbench.closeTab').label(), '关闭版本工作台当前工作区标签页')
  assert.equal(commands.get('vcs.workbench.refresh').label(), '刷新版本工作台当前工作区标签页')
  assert.equal(commands.get('vcs.view.overview').label(), '切换版本工作台仓库栏')
  const settings = await mount('plugins.bundle.config', { view: 'page' })
  await click(settings, '[role="switch"]')
  assert.equal(dom.localStorage.getItem('dsh-repo-atelier.workbench.enabled'), 'false')
  assert.equal(ctx.slots.has('main'), false)
  await click(settings, '[role="switch"]')
  assert.ok(statSync(BUNDLE_URL).size < 155_000, 'client.js must stay within the shell budget')
  assert.deepEqual(loaded.loadedChunks, [])
  assert.equal(ctx.locale.hasNamespace('vcs.panel'), false)
  assert.deepEqual(requests, [])
  const global = await mount('main')
  assert.deepEqual(loaded.loadedChunks, ['client.panel.js'])
  assert.equal(requests[0].scope, 'ws:w1')
  assert.match(global.container.textContent, /这个工作区里没有找到仓库。/u)
  assert.match(global.container.textContent, /点上方的「＋」选择包含仓库的工作区。/u)
  assert.deepEqual(Object.keys(ctx.locale.getNamespace('vcs.panel')).sort(), ['en', 'zh'])
  const css = dom.document.head.querySelector('style[data-plugin="dsh-repo-atelier/panel"]').textContent
  assert.ok(css.includes('.vcs-diff-body') && css.lastIndexOf('--vcs-header-height: 38px;') > css.indexOf('.vcs-diff-body'))
  assert.doesNotMatch(css, /--atelier-/u)
})

test('both layout menus transfer the selected repository, leaving geometry in the receiving scope', async t => {
  const { dom, click, mount, sidebar, opened, layout, loaded, requests } = setup(t)
  sessionStorage.setItem('vcs:s1', JSON.stringify({ repo: '/ws/alpha', overviewWidth: 350, treeDirs: ['src/'] }))
  sessionStorage.setItem('vcs:ws:w1', JSON.stringify({ repo: '/ws/beta', overviewWidth: 420 }))
  const session = await sidebar()
  await click(session, '.vcs-layout-button')
  await click(session, '.vcs-view-jump[data-direction="up-left"]')
  assert.equal(layout.activePanelId, 'dsh-repo-atelier-workbench')
  assert.deepEqual(JSON.parse(dom.localStorage.getItem('dsh-repo-atelier.workbench.tabs')), ['w1'])
  const received = JSON.parse(sessionStorage.getItem('vcs:ws:w1'))
  assert.equal(received.repo, '/ws/alpha')
  assert.deepEqual(received.treeDirs, ['src/'])
  assert.equal(received.overviewWidth, 420)
  await session.unmountAsync()
  const global = await mount('main')
  assert.deepEqual(loaded.loadedChunks, ['client.panel.js'])
  assert.deepEqual(requests.filter(call => call.pathname === '/api/vcs.repositories').map(call => call.scope), ['s1'])
  sessionStorage.setItem('vcs:s1', JSON.stringify({ repo: '/ws/beta', overviewWidth: 350 }))
  await click(global, '.vcs-layout-button')
  await click(global, '.vcs-view-jump[data-direction="down-right"]')
  assert.equal(opened.at(-1)?.kind, 'vcs')
  const returned = JSON.parse(sessionStorage.getItem('vcs:s1'))
  assert.equal(returned.repo, '/ws/alpha')
  assert.equal(returned.overviewWidth, 350)
})

test('manual tab refresh reaches Repo Atelier, while a different session cwd cannot reuse this workspace listing', async t => {
  const { mount, sidebar, requests, roots } = setup(t, { sessionCwd: '/ws/child' })
  const main = await mount('main')
  await main.unmountAsync()
  let bound
  const session = await sidebar({ actions: { bindCommands(value) { bound = value; return () => { bound = undefined } } } })
  const scopes = () => requests.filter(call => call.pathname === '/api/vcs.repositories').map(call => call.scope)
  assert.deepEqual(scopes(), ['ws:w1', 's1'])
  await roots.act(async () => { bound.refresh() })
  assert.deepEqual(scopes(), ['ws:w1', 's1', 's1'])
  await session.unmountAsync()
  assert.equal(bound, undefined)
})

test('workspace removal clears only the affected VCS scopes, including sessions in child directories', async t => {
  const { mount, sidebar, requests, removeWorkspace, roots } = setup(t, { sessionCwd: '/ws/child' })
  const session = await sidebar()
  await session.unmountAsync()
  const title = await mount('sidebar.right.pane.tab.title', { sessionId: 's1' })
  assert.equal(title.container.textContent, 'alpha')
  for (const scope of ['s1', 'ws:w1', 's2']) sessionStorage.setItem(`vcs:${scope}`, '{}')
  await roots.act(async () => removeWorkspace())
  assert.equal(title.container.textContent, '版本工作台')
  assert.equal(sessionStorage.getItem('vcs:ws:w1'), null)
  assert.equal(sessionStorage.getItem('vcs:s1'), null)
  assert.equal(sessionStorage.getItem('vcs:s2'), '{}')
  await sidebar()
  assert.equal(requests.filter(call => call.pathname === '/api/vcs.repositories').length, 2)
})

function turnProps(turn, sessionId = 's1') {
  return {
    sessionId,
    turn: { turn, data: { get: key => key === 'vcs-changes' ? { changed: true, seq: turn * 12 } : undefined } },
  }
}

test('PTC writes provide a single fallback banner per resolved turn', async t => {
  const summaries = { 3: { turn: 3, head: { kind: 'branch', name: 'feature' }, changed: null } }
  const { definitions, mount } = setup(t, { summaries })
  const event = {
    type: 'tool/ptc-dispatch', seq: 10,
    data: {
      rootCallId: 'code', parentCallId: 'code', subCallId: 'code:ptc:1', isError: false,
      name: 'edit', arguments: { file_path: 'src/app.ts', old_string: 'a', new_string: 'b' }, content: [],
    },
  }
  const def = definitions.find(def => def.match(event))
  assert.ok(def, 'successful PTC edits must reach a turn definition')
  for (const overrides of [
    { isError: true }, { name: 'read' }, { name: 'apply_patch', arguments: [] },
    { name: 'str_replace_editor', arguments: { command: 'view', path: 'a.ts' } },
  ]) assert.equal(def.match({ ...event, data: { ...event.data, ...overrides } }), null)
  const row = (location, previous, seq) => {
    const next = { ...event, seq, data: { ...event.data, rootCallId: `code-${seq}` } }
    const match = { ...def.match(next), event: next, location }
    return { state: def.start({}, match, { previous: () => previous }) }
  }
  const location = { kind: 'step', turn: { turn: 3 } }
  const first = row(location, undefined, 10)
  const value = def.buildLocationData(first, 'turn', null)
  assert.equal(value.turn, 3)
  assert.equal(def.buildLocationData(first, 'turn', value), value)
  assert.equal(def.buildLocationData(row(location, first, 11), 'turn', null), null)
  assert.equal(def.buildLocationData(row({ kind: 'unresolved' }, undefined, 12), 'turn', null), null)
  const following = row({ kind: 'turn', turn: { turn: 4 } }, first, 13)
  assert.equal(def.buildLocationData(following, 'turn', null).turn, 4)
  const view = await mount('conversation.chat.turnTail', {
    sessionId: 's1', turn: { turn: 3, data: new Map([[value.key, value.value]]) },
  })
  assert.match(view.container.textContent, /feature.*打开版本工作台/u)
})

test('turn banners use the recorded head and route only the foreground turn to the sidebar graph', async t => {
  const graph = { path: '/ws/beta', name: 'beta', files: 2 }
  const summaries = {
    1: { turn: 1, head: { kind: 'branch', name: 'feature' }, changed: 2, added: 1234, deleted: 0, graphs: [graph] },
    2: { turn: 2, head: { kind: 'workingCopy', changeId: 'qpvuntsm9999' }, changed: 1, added: 5, deleted: 2 },
    3: { turn: 3, head: { kind: 'branch', name: 'main' }, changed: null, added: null, deleted: null },
    4: { turn: 4, head: null, changed: 0, added: 0, deleted: 0 },
    5: { turn: 5, head: null, changed: 4, added: 3, deleted: 1, graphs: [graph, { path: '/ws/alpha', name: 'alpha', files: 1 }] },
  }
  const { ctx, loaded, click, mount, opened, requests, sidebar } = setup(t, { summaries })
  const slot = 'conversation.chat.turnTail'
  const entry = ctx.slots.require(slot)
  assert.equal(entry.options.id, 'dsh-vcs-panel')
  assert.equal(entry.options.order, -10)
  const unchanged = await mount(slot, { sessionId: 's1', turn: { turn: 1, data: { get: () => undefined } } })
  assert.ok(!unchanged.container.firstChild)
  assert.deepEqual(requests, [])
  const feature = await mount(slot, turnProps(1))
  const button = feature.container.querySelector('.vcs-turn-banner')
  assert.match(button.getAttribute('aria-label'), /feature.*beta.*\+1,234 −0/u)
  assert.equal(button.closest('[data-tooltip]').dataset.side, 'top')
  assert.ok(!button.hasAttribute('title'))
  await click(feature, '.vcs-turn-banner')
  const params = { scopeId: 's1', graphs: [graph] }
  assert.deepEqual(opened, [{ kind: 'vcs', options: { params } }])
  await click(await mount(slot, turnProps(1, 'retained')), '.vcs-turn-banner')
  assert.equal(opened.length, 1, 'background transcripts do not navigate the main session')
  const jj = await mount(slot, turnProps(2))
  assert.match(jj.container.querySelector('button').getAttribute('aria-label'), /@ qpvuntsm.*\+5 −2/u)
  const head = await mount(slot, turnProps(3))
  assert.match(head.container.textContent, /main.*打开版本工作台/u)
  assert.ok(!head.container.querySelector('.vcs-turn-stat'))
  const empty = await mount(slot, turnProps(4))
  assert.ok(!empty.container.firstChild)
  const partial = await mount(slot, turnProps(5))
  assert.match(partial.container.textContent, /选择本轮改动的仓库提交图.*部分改动文件/u)
  assert.deepEqual(loaded.loadedChunks, [], 'the banner never loads the panel')
  const navigation = { revision: 6, params }
  const panel = await sidebar({ navigation })
  assert.equal(JSON.parse(sessionStorage.getItem('vcs:s1')).repo, '/ws/beta')
  await panel.unmountAsync()
  // DSH retains the same navigation revision while a tab is hidden. An explicit
  // handoff since then takes precedence when the user returns to this tab.
  sessionStorage.setItem('vcs:s1', JSON.stringify({ repo: '/ws/alpha' }))
  const restored = await sidebar({ navigation: { ...navigation } })
  assert.equal(JSON.parse(sessionStorage.getItem('vcs:s1')).repo, '/ws/alpha')
  await restored.unmountAsync()
  await sidebar({ navigation: { revision: 7, params } })
  assert.equal(JSON.parse(sessionStorage.getItem('vcs:s1')).repo, '/ws/beta')
})

test('turn cards keep ignored and outside reviews separate and count only the remaining graph files', async t => {
  const summaries = {
    5: {
      turn: 5, head: null, changed: 5, added: 30, deleted: 9,
      graphs: [{ path: '/ws/alpha', name: 'alpha', files: 1 }],
      ignored: { files: [2, 3], added: 7, deleted: 3 },
      outside: { files: [1, 4], added: 20, deleted: 4 },
    },
    6: { turn: 6, head: null, changed: 1, added: 8, deleted: 0, outside: { files: [0], added: 8, deleted: 0 } },
    7: { turn: 7, head: null, changed: 1, added: 0, deleted: 3, ignored: { files: [0], added: 0, deleted: 3 } },
  }
  const { ctx, mount, click } = setup(t, { summaries })
  const slot = 'conversation.chat.turnTail'
  const whole = await mount(slot, turnProps(5))
  assert.match(whole.container.textContent, /\+30−9/u, 'no native card keeps the entire turn in the banner')
  const source = value => ({ getSnapshot: () => value, subscribe: () => () => {} })
  const summary = (...paths) => ({ files: paths.map(path => ({ path })) })
  const records = { 60: summary('a', '/out/b', 'c.local', 'd.local', '/out/e'), 72: summary('/out/f'), 84: summary('g.local') }
  const reviews = []
  const nativeCard = {
    options: { id: '@deepseek-ai/dsh-client-ui-deliverables' },
    inject: () => ({
      hooks: { changesSummary: source(records), changesDiff: source({}) },
      loadChangesDiff() {},
      openChangesReview(coordinates, index) { reviews.push([coordinates, index]) },
    }),
    component(props) {
      const { seq } = props.turn.data.get('deliverables').changes
      const { total, files } = props.useChangesSummary(state => state[seq])
      const title = total === 1
        ? props.t('changes.singleTitle', { name: files[0].path })
        : props.t('changes.title', { count: total })
      const coordinates = { sessionId: props.sessionId, seq, turn: props.turn.turn }
      const label = total === 1 ? props.t('changes.viewDiff', { name: files[0].path }) : props.t('changes.openReview')
      return React.createElement('div', { 'aria-label': label }, title, ...files.map((file, index) => React.createElement('button', {
        key: file.path, onClick: () => props.openChangesReview(coordinates, index),
      }, file.path)))
    },
  }
  const entries = ctx.slots.entriesOfSlot
  ctx.slots.entriesOfSlot = name => name === slot ? [nativeCard] : entries(name)
  const split = await mount(slot, turnProps(5))
  const banner = split.container.querySelector('.vcs-turn-banner')
  assert.match(banner.textContent, /alpha.*1.*\+3−2/u)
  assert.ok(!split.container.querySelector('.vcs-turn-coverage'))
  const cards = [...split.container.querySelectorAll('.vcs-turn-group')]
  assert.deepEqual(cards.map(card => card.textContent), ['版本控制之外的编辑（2 个文件）c.locald.local', '工作区之外的编辑（2 个文件）/out/b/out/e'])
  assert.match(cards[0].firstChild.getAttribute('aria-label'), /版本控制之外的编辑（2 个文件）/u)
  assert.match(cards[1].firstChild.getAttribute('aria-label'), /工作区之外的编辑（2 个文件）/u)
  await click(split, '[data-group="ignored"] button:last-child')
  await click(split, '[data-group="outside"] button:last-child')
  const coordinates = { sessionId: 's1', seq: 60, turn: 5 }
  assert.deepEqual(reviews, [[coordinates, 3], [coordinates, 4]])
  const onlyOutside = await mount(slot, turnProps(6))
  assert.ok(!onlyOutside.container.querySelector('.vcs-turn-banner'))
  assert.match(onlyOutside.container.textContent, /工作区之外的编辑 · \/out\/f/u)
  assert.match(onlyOutside.container.querySelector('[data-group="outside"] [aria-label]').getAttribute('aria-label'),
    /工作区之外的编辑 · changes[.]viewDiff/u)
  const onlyIgnored = await mount(slot, turnProps(7))
  assert.ok(!onlyIgnored.container.querySelector('.vcs-turn-banner'))
  assert.match(onlyIgnored.container.textContent, /版本控制之外的编辑 · g\.local/u)
  assert.match(onlyIgnored.container.querySelector('[data-group="ignored"] [aria-label]').getAttribute('aria-label'),
    /版本控制之外的编辑 · changes[.]viewDiff/u)
})

test('client.js registers the expected module id and exports apply/inject', () => {
  const loaded = loadRealBundle()
  assert.equal(loaded.id, '@miorin/dsh-repo-atelier')
  assert.deepEqual(loaded.plugin.inject, ['slots', 'locale', 'uiConversation', 'sidebarRight', 'sidebarRightTabs'])
  assert.equal(typeof loaded.plugin.apply, 'function')
})

test('Repo Atelier header heights account for the surrounding host chrome', () => {
  const css = readFileSync(new URL('../src/client/panel.css', import.meta.url), 'utf8')
  // Atelier names folded columns as text and gives the count the title when the workbench drops the scope name.
  assert.doesNotMatch(css, /\.vcs-crumb|\.vcs-column-subject/u)
  // Right-sidebar headers align to DSH's 76px conversation rule (38 + 38) with inset column rules;
  // the global workbench restores 44px headers with flush T-junction dividers beneath its tab bar.
  assert.match(css, /\.vcs-root \{[^}]*--vcs-header-height: 38px;[^}]*--vcs-divider-top: 6px;/u)
  assert.match(css, /\.vcs-ws-panel \.vcs-root \{[^}]*--vcs-header-height: 44px;[^}]*--vcs-divider-top: 0;/u)
})

test('the changed-files card stays hidden by style, never by unregistering the recorder', () => {
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(patch, /workspace-changes/u)
  const css = readFileSync(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\[data-turn-tail\] \[data-changed-files\]:not\(\.vcs-turn-group \[data-changed-files\]\) \{\s*display: none !important;/u)
  assert.match(css, /\.vcs-turn-group li button > span:first-child \{\s*direction: rtl;/u, 'long outside paths keep their file name')
  assert.match(css, /\.vcs-turn-banner:focus-visible \{[^}]*var\(--dsw-focus-ring-color, var\(--dsw-alias-state-business-primary\)\)/u)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.vcs-turn-banner,\s*\.vcs-turn-popout \{\s*transition: none;/u)
  assert.doesNotMatch(css, /--atelier-/u)
})

test('the VCS title follows repository, all-repositories and tiled views with localized tooltips', async t => {
  const { mount, sidebar, click, commands, roots } = setup(t)
  const title = await mount('sidebar.right.pane.tab.title', { sessionId: 's1' })
  const label = () => title.container.querySelector('.vcs-tab-label')
  assert.equal(label().textContent, '版本工作台')
  const view = await sidebar()
  assert.equal(title.container.querySelector('[data-tooltip]').dataset.tooltip, 'alpha · main')
  assert.equal(label().querySelector('[data-script="alphabetic"]').textContent, 'alpha')
  await click(view, '[data-all-repositories]')
  assert.equal(label().textContent, '全部仓库')
  assert.ok(!label().querySelector('[data-script]'))
  const tile = commands.get('vcs.view.tile')
  const toggle = () => roots.act(async () => tile.resolve({ modal: null, region: 'page', target: null }).run())
  await toggle()
  assert.equal(label().textContent, '平铺仓库')
  assert.ok(!label().querySelector('[data-script]'))
  await title.unmountAsync()
  await toggle()
})

test('split bundles stay within byte budgets and isolate heavy modules by source map', () => {
  const clientSize = statSync(BUNDLE_URL).size
  assert.ok(clientSize < 155_000, `client.js (${clientSize} B) must stay under 155_000 B`)
  const clientMap = JSON.parse(readFileSync(new URL('../client.js.map', import.meta.url), 'utf8'))
  const clientForbidden = clientMap.sources.filter(source => (
    /api\.(?:ts|js)$|RepoAtelier|codemirror|locales\/|repo-atelier\/dist\/react\/(?:format|primitives|stash|worktrees)\.js/u.test(source)
  ))
  assert.deepEqual(clientForbidden, [], 'client.js must contain only the lightweight shell')

  const panelUrl = new URL('../client.panel.js', import.meta.url)
  const panelSize = statSync(panelUrl).size
  assert.ok(panelSize < 960_000, `client.panel.js (${panelSize} B) must stay under 960_000 B`)
  const panelMap = JSON.parse(readFileSync(new URL('../client.panel.js.map', import.meta.url), 'utf8'))
  const panelForbidden = panelMap.sources.filter(source => (
    /codemirror|locales\/(?:ja|de|es|fr|pt|ru)/u.test(source)
  ))
  assert.deepEqual(panelForbidden, [], 'client.panel.js must exclude CodeMirror and non-baseline locales')

  const editorMap = JSON.parse(readFileSync(new URL('../client.editor.js.map', import.meta.url), 'utf8'))
  assert.ok(
    editorMap.sources.some(source => source.includes('editor/codemirror.js')),
    'client.editor.js must contain the CodeMirror adapter',
  )

  for (const lang of ['ja', 'de', 'es', 'fr', 'pt', 'ru']) {
    const map = JSON.parse(readFileSync(new URL(`../client.locale-${lang}.js.map`, import.meta.url), 'utf8'))
    assert.ok(
      map.sources.some(source => source.includes(`locales/own/${lang}.js`)),
      `client.locale-${lang}.js must include its own dictionary`,
    )
    const otherLocales = DSH_LOCALES.filter(other => other !== lang)
    const leaked = map.sources.filter(source => (
      otherLocales.some(other => source.includes(`locales/own/${other}.js`) || source.includes(`workbench-locales/${other}.ts`))
    ))
    assert.deepEqual(leaked, [], `client.locale-${lang}.js must not include other locales`)
  }
})

async function flushMicrotasks(turns = 12) {
  for (let index = 0; index < turns; index += 1) await Promise.resolve()
}

test('extra panel locales load on demand, survive failed loads, and skip registration after disposal', async t => {
  const warnings = []
  t.mock.method(console, 'warn', (...args) => { warnings.push(args) })
  const missingDe = new URL('../client.locale-de.missing.js', import.meta.url)
  const { ctx, loaded, mount, roots } = setup(t, {
    names: [],
    chunks: { './client.locale-de.js': missingDe },
  })
  await mount('main')
  assert.deepEqual(loaded.loadedChunks, ['client.panel.js'])
  assert.deepEqual(Object.keys(ctx.locale.getNamespace('vcs.panel')).sort(), ['en', 'zh'])

  // Normalized base tag (`ja-JP` -> `ja`) loads once and registers Japanese.
  await roots.act(async () => {
    ctx.locale.setLocale('ja-JP')
    await flushMicrotasks()
  })
  assert.deepEqual(loaded.loadedChunks, ['client.panel.js', 'client.locale-ja.js'])
  assert.deepEqual(Object.keys(ctx.locale.getNamespace('vcs.panel')).sort(), ['en', 'ja', 'zh'])
  await roots.act(async () => {
    ctx.locale.setLocale('zh')
    ctx.locale.setLocale('ja')
    await flushMicrotasks()
  })
  assert.deepEqual(loaded.loadedChunks, ['client.panel.js', 'client.locale-ja.js'])

  // A failing locale chunk logs a warning without crashing and can retry later.
  await roots.act(async () => {
    ctx.locale.setLocale('de')
    await flushMicrotasks()
  })
  assert.equal(warnings.length, 1)
  assert.deepEqual(Object.keys(ctx.locale.getNamespace('vcs.panel')).sort(), ['en', 'ja', 'zh'])
  await roots.act(async () => {
    ctx.locale.setLocale('zh')
    ctx.locale.setLocale('de')
    await flushMicrotasks()
  })
  assert.equal(warnings.length, 2)

  // Switching immediately before disposal skips registration after the async load resolves.
  await roots.act(async () => {
    ctx.locale.setLocale('fr')
  })
  await roots.unmountAllAsync()
  ctx.disposeSync()
  await flushMicrotasks()
  assert.equal(ctx.locale.hasNamespace('vcs.panel'), false)
})

test('opening a file loads client.editor.js on demand through the Panel loadEditor prop', async t => {
  const capabilities = { ...TEST_GIT_CAPABILITIES, browse: true, contentRead: true }
  const { loaded, sidebar, click, roots } = setup(t, {
    names: ['alpha'],
    capabilities,
    statusOverrides: {
      capabilities,
      groups: { unstaged: [{ path: 'notes.txt', status: 'M', added: 1, deleted: 0 }] },
      total: 1,
    },
    editAnswer: {
      path: 'notes.txt',
      text: 'hello world\n',
      lineEnding: 'lf',
      version: 'v1',
    },
    diffAnswer: {
      hunks: [],
      binary: false,
      truncated: false,
      empty: false,
    },
  })
  const view = await sidebar()
  assert.deepEqual(loaded.loadedChunks, ['client.panel.js'])
  await click(view, '.vcs-tree-file-head')
  await click(view, '.vcs-card-open')
  await roots.act(async () => {
    await flushMicrotasks(30)
  })
  assert.ok(
    loaded.loadedChunks.includes('client.editor.js'),
    `Expected client.editor.js in ${JSON.stringify(loaded.loadedChunks)}`,
  )
})

test('client.js injects the renderer and loads with or without DSH primitives', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-renderer'))

  // The built client bundle loads cleanly both when DSH seeds ui-primitives and when require throws.
  const throwingModules = {}
  Object.defineProperty(throwingModules, '@deepseek-ai/dsh-client-ui-primitives', {
    enumerable: true,
    get() { throw new Error('missing ui-primitives') },
  })
  const withoutPrimitives = loadRealBundle({ modules: throwingModules })
  assert.equal(typeof withoutPrimitives.plugin.apply, 'function')
  const withPrimitives = loadRealBundle({
    primitives: {
      Button: ({ children, ...rest }) => React.createElement('button', rest, children),
      languageForPath: path => (path.endsWith('.ts') ? 'typescript' : undefined),
    },
  })
  assert.equal(typeof withPrimitives.plugin.apply, 'function')
  const bundleText = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.match(bundleText, /@deepseek-ai\/dsh-client-ui-primitives/u)
})
