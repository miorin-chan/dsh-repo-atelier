import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import {
  createMemoryStorage,
  createTestContext,
  DSH_LOCALES,
  installDomEnvironment,
  loadClientBundle,
} from '@miorin/dsh-plugin-test-kit'

const BUNDLE_URL = new URL('../client.js', import.meta.url)
const BUNDLE_ID = '@miorin/dsh-repo-atelier'
const requireFromTest = createRequire(import.meta.url)
const React = requireFromTest('react')

/** Load the generated bundle with real React and default or overridden primitives. */
function loadRealBundle(options = {}) {
  return loadClientBundle(BUNDLE_URL, { expectedId: BUNDLE_ID, ...options })
}

/** Load the generated bundle with stateless VDOM stand-ins for pure element inspection. */
function loadBundle({ onEffect, reactOverrides, primitives, modules } = {}) {
  const react = {
    Component: class { constructor(props) { this.props = props } },
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    cloneElement: (element, extraProps, ...children) => ({
      ...element,
      props: {
        ...element.props,
        ...(extraProps ?? {}),
        ...(children.length === 1 ? { children: children[0] } : children.length > 1 ? { children } : {}),
      },
    }),
    Fragment: Symbol('Fragment'),
    forwardRef: fn => Object.assign((props, ref) => fn(props, ref), { $$typeof: Symbol('forwardRef'), render: fn }),
    useCallback: fn => fn,
    useEffect: fn => onEffect?.(fn),
    useId: () => 'workbench-panel',
    useLayoutEffect: fn => fn(),
    useMemo: fn => fn(),
    memo: component => component,
    useRef: value => ({ current: value }),
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => undefined],
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
    ...reactOverrides,
  }
  const jsxRuntime = {
    Fragment: Symbol('Fragment'),
    jsx: (type, props) => ({ type, props: props ?? {}, children: [] }),
    jsxs: (type, props) => ({ type, props: props ?? {}, children: [] }),
  }
  const resolvedModules = primitives === undefined && modules === undefined
    ? Object.defineProperty({}, '@deepseek-ai/dsh-client-ui-primitives', {
      enumerable: true,
      get() { throw new Error('unexpected require(@deepseek-ai/dsh-client-ui-primitives)') },
    })
    : modules
  const loaded = loadClientBundle(BUNDLE_URL, {
    expectedId: BUNDLE_ID,
    react,
    jsxRuntime,
    primitives,
    modules: resolvedModules,
  })
  return { plugin: loaded.plugin, registered: { id: loaded.id }, loaded }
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

function makeTestReposAnswer(names) {
  return {
    repositories: names.map((name, index) => ({
      path: `/ws/${name}`,
      name,
      vcs: 'git',
      enclosing: index === 0,
      capabilities: TEST_GIT_CAPABILITIES,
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

/** Render a page as it looks once `client.panel.js` has loaded, which only the first call waits for. */
async function showPanel(page) {
  const { part } = page.props
  part.load()
  while (part.getSnapshot().status === 'loading') await new Promise(resolve => { setImmediate(resolve) })
  assert.equal(part.getSnapshot().status, 'ready')
  return page.type(page.props)
}

/** Unwrap a single outer `Tooltip` wrapper in shallow element tests. */
function renderTooltip(node) {
  return typeof node?.type === 'function' ? node.type(node.props) : node
}

/** Inspect the persistent workspace strip separately from the one mounted Repo Atelier panel. */
function renderWorkbench(tree) {
  const page = tree.type(tree.props)
  const [bar, body] = page.props.children
  const [strip, addTooltip] = bar.type(bar.props).props.children
  const tabs = strip.props.children.map(tab => {
    const [label, close] = tab.props.children
    return { button: label.props.children, close: close?.props.children }
  })
  const choices = body.props.children[2]
  const rows = choices?.type(choices.props).props.children[1].props.children
  return { page, tabs, strip, add: addTooltip.props.children, rows, body, panel: body.props.children.props?.children }
}

test('client.js registers the expected module id and exports apply/inject', () => {
  const loaded = loadRealBundle()
  assert.equal(loaded.id, '@miorin/dsh-repo-atelier')
  assert.deepEqual(loaded.plugin.inject, ['slots', 'locale', 'uiConversation', 'sidebarRight', 'sidebarRightTabs'])
  assert.equal(typeof loaded.plugin.apply, 'function')
})

test('the packaged workbench module loads without local dependencies', async () => {
  // A data URL cannot resolve packages from the local node_modules directory.
  const source = readFileSync(new URL('../lib/client/workbench.js', import.meta.url)).toString('base64')
  const workbench = await import(`data:text/javascript;base64,${source}`)
  assert.equal(typeof workbench.resolveWorkspaceTargetSession, 'function')
})

test('apply registers the dictionaries, stylesheet, Sidebar page, Turn fold, and Turn-tail entry', async () => {
  const pendingEffects = []
  let capturingEffects = false
  const { plugin, loaded } = loadBundle({
    onEffect: fn => {
      if (capturingEffects) pendingEffects.push(fn)
    },
  })
  const effects = []
  const optionalInjections = []
  const commands = []
  const registrations = []
  const definitions = []
  const styles = []
  const fetchCalls = []
  const sidebarOpened = []
  const tabDefinitions = []
  let turnTailEntries = []
  let sessionSnapshot = { byId: { s1: { id: 's1', retainedBy: { mainView: 1 } } } }
  const document = {
    visibilityState: 'visible',
    documentElement: { style: {} },
    head: {
      appendChild(element) { styles.push(element) },
    },
    createElement() {
      return {
        dataset: {},
        textContent: '',
        remove() { this.removed = true },
      }
    },
  }
  const previousDocument = globalThis.document
  const previousFetch = globalThis.fetch
  globalThis.document = document
  globalThis.fetch = async url => {
    fetchCalls.push(url)
    const params = new URL(url, 'http://127.0.0.1').searchParams
    const turnNumber = Number(params.get('turn'))
    const payloads = {
      1: { turn: 1, head: { kind: 'branch', name: 'feat/turn-1' }, changed: 2, added: 1234, deleted: 0,
        graphs: [{ path: '/workspace/alpha', name: 'alpha', files: 2 }] },
      2: { turn: 2, head: { kind: 'workingCopy', changeId: 'qpvuntsm9999' }, changed: 1, added: 5, deleted: 2 },
      3: { turn: 3, head: { kind: 'branch', name: 'main' }, changed: null, added: null, deleted: null },
      4: { turn: 4, head: { kind: 'branch', name: 'main' }, changed: 0, added: 0, deleted: 0 },
      5: { turn: 5, head: { kind: 'branch', name: 'main' }, changed: 5, added: 30, deleted: 9,
        outside: { files: [1, 4], added: 20, deleted: 4 },
        graphs: [{ path: '/workspace/alpha', name: 'alpha', files: 3 }] },
      6: { turn: 6, head: { kind: 'branch', name: 'main' }, changed: 1, added: 8, deleted: 0,
        outside: { files: [0], added: 8, deleted: 0 } },
    }
    return jsonResponse(payloads[turnNumber])
  }
  const ctx = createTestContext({
    activeLocale: 'zh',
    services: {
      uiConversation: {
        events: {
          register(definition) {
            definitions.push(definition)
            return () => undefined
          },
        },
      },
      sidebarRight: {
        mounted: { getSnapshot: () => 'session-1' },
        isExpanded: () => false,
        active: () => undefined,
        openTab(kind, options) { sidebarOpened.push(options === undefined ? kind : [kind, options]) },
      },
      sidebarRightTabs: {
        register(definition) {
          tabDefinitions.push(definition)
          return () => undefined
        },
      },
      shortcuts: { register(command) { commands.push(command); return () => undefined } },
      sessions: { list: { getSnapshot: () => sessionSnapshot } },
    },
  })
  const origInject = ctx.inject
  ctx.inject = (deps, callback) => {
    optionalInjections.push(deps)
    return origInject(deps, callback)
  }
  const origEffect = ctx.effect
  ctx.effect = (fn, label) => {
    const disposer = origEffect(fn, label)
    effects.push({ label, disposer })
    return disposer
  }
  const origRegister = ctx.slots.register
  ctx.slots.register = (options, component) => {
    registrations.push({ options, component })
    return origRegister(options, component)
  }
  const origEntriesOfSlot = ctx.slots.entriesOfSlot
  ctx.slots.entriesOfSlot = name => (name === 'conversation.chat.turnTail' ? turnTailEntries : origEntriesOfSlot(name))
  try {
    plugin.apply(ctx)

    assert.equal(ctx.locale.hasNamespace('vcs'), true)
    assert.equal(ctx.locale.namespaceCount, 1)
    const dictionary = ctx.locale.getNamespace('vcs')
    assert.deepEqual(Object.keys(dictionary).sort(), [...DSH_LOCALES].sort())
    for (const entries of Object.values(dictionary)) {
      assert.equal(typeof entries['view.label'], 'string')
      assert.equal('diff.loading' in entries, false, 'panel copy waits for the panel')
      assert.equal(typeof entries['turn.openHint'], 'string')
      assert.equal(typeof entries['turn.openSummary'], 'string')
      assert.equal(typeof entries['turn.filesChanged.other'], 'string')
      assert.equal(typeof entries['sidebar.guide'], 'string')
      assert.equal('surface.openSidebar' in entries, false)
      assert.equal('surface.unavailable' in entries, false)
    }
    assert.equal(typeof dictionary.en['turn.filesChanged.one'], 'string')
    assert.equal(typeof dictionary.ru['turn.filesChanged.few'], 'string')
    assert.equal(typeof dictionary.ru['turn.filesChanged.many'], 'string')
    assert.deepEqual(optionalInjections, [['shortcuts', 'sessions'], ['shortcuts', 'layout']])
    // The overview and tiled-layout commands start unbound; layout was absent on the stub scope.
    assert.deepEqual(commands.map(command => command.id), ['vcs.view.toggle', 'vcs.view.overview', 'vcs.view.tile'])
    assert.deepEqual(commands.slice(1).map(command => command.defaults), [{}, {}])
    assert.deepEqual(commands.slice(1).map(command => command.label()), ['切换版本工作台仓库栏', '切换版本工作台平铺'])

    assert.equal(styles.length, 1)
    assert.doesNotMatch(styles[0].textContent, /\.vcs-(?:root|diff-body|graph|ws-bar)\b/u, 'panel styles wait for the panel')
    assert.match(styles[0].textContent, /\[data-turn-tail\] \[data-changed-files\]:not\(\.vcs-turn-outside \[data-changed-files\]\) \{\s*display: none !important;/u)
    assert.match(styles[0].textContent, /\.vcs-turn-banner/)
    assert.match(styles[0].textContent, /\.vcs-turn-stat/)
    assert.match(styles[0].textContent, /\.vcs-turn-popout/)
    assert.match(styles[0].textContent, /\.vcs-tab-title/)
    assert.match(styles[0].textContent, /\.vcs-tab-icon/)
    assert.match(styles[0].textContent, /\[data-script='alphabetic'\]:lang\(zh\)/)
    for (const shared of ['working-badge', 'add', 'del']) {
      assert.match(styles[0].textContent, new RegExp(`\\.vcs-${shared} \\{`, 'u'), 'the turn banner shows before the panel loads')
    }
    assert.doesNotMatch(styles[0].textContent, /data-surface|--atelier-/u)

    // The fold that publishes "this Turn changed files" has no view target.
    assert.equal(definitions.length, 1)
    assert.equal(definitions[0].kind, 'vcs-changes')
    assert.equal(definitions[0].target, undefined)

    // The page type carries one guide card, and the card draws the Turn
    // banner's branch glyph at the host's icon size.
    assert.equal(tabDefinitions.length, 1)
    const definition = tabDefinitions[0]
    assert.equal(definition.id, 'dsh-vcs-panel')
    assert.equal(definition.kind, 'vcs')
    assert.equal(definition.title(), '版本工作台')
    assert.equal(definition.guide.length, 1)
    const guide = definition.guide[0]
    assert.equal(guide.id, 'vcs')
    assert.equal(guide.order, 15, 'the card sits right after Files (10) and before Terminal (20)')
    assert.equal(guide.commandId, 'vcs.view.toggle')
    assert.equal(guide.title(), '版本工作台')
    assert.equal(guide.description(), '工作改动、diff 与提交历史。')
    assert.equal(typeof guide.icon, 'function')
    const drawnGuideIcon = guide.icon({ size: 22 })
    assert.equal(drawnGuideIcon.props.width, 22)
    assert.equal(drawnGuideIcon.props.height, 22)
    assert.equal(drawnGuideIcon.props.className, undefined)

    assert.deepEqual(
      registrations.map(entry => entry.options.name),
      [
        'sidebar.right.pane.tab',
        'sidebar.right.pane.tab.title',
        'conversation.chat.turnTail',
        'plugins.bundle.config',
        'main',
        'sidebar.panellist',
      ],
    )
    const body = registrations[0]
    assert.equal(body.options.key, 'dsh-vcs-panel')
    assert.equal(body.options.locale, 'vcs.panel')
    assert.equal(typeof body.component, 'function')
    const title = registrations[1]
    assert.equal(title.options.key, 'dsh-vcs-panel')
    assert.equal(title.options.locale, 'vcs')
    assert.equal(typeof title.component, 'function')
    const fallbackTitle = renderTooltip(title.component())
    assert.equal(fallbackTitle.type, 'span')
    assert.equal(fallbackTitle.props.className, 'vcs-tab-title')
    assert.equal(fallbackTitle.props.title, '版本工作台')
    const [fallbackIcon, fallbackLabel] = fallbackTitle.props.children
    assert.equal(fallbackIcon.type, guide.icon)
    assert.equal(fallbackIcon.props.size, 16)
    assert.equal(fallbackIcon.props.className, 'vcs-tab-icon')
    assert.equal(fallbackLabel.props.className, 'vcs-tab-label')
    assert.equal(fallbackLabel.props.children, '版本工作台')
    // The first page to show the panel loads it, with its copy and styles.
    const { size } = statSync(BUNDLE_URL)
    assert.ok(size < 256 * 1024, `client.js should hold only the entry (<256 KiB), got ${size} bytes`)
    assert.deepEqual(loaded.loadedChunks, [])
    const bodyTree = await showPanel(body.component({
      sessionId: 'session-1',
      useTabInfo: () => ({ tab: { visible: false, navigation: { revision: 0 } } }),
    }))
    assert.deepEqual(loaded.loadedChunks, ['client.panel.js'])
    const panelDictionary = ctx.locale.getNamespace('vcs.panel')
    assert.deepEqual(Object.keys(panelDictionary).sort(), [...DSH_LOCALES].sort())
    for (const entries of Object.values(panelDictionary)) {
      assert.equal(typeof entries['diff.loading'], 'string')
      assert.equal(typeof entries['workbench.openInWorkbench'], 'string')
    }
    assert.equal(styles.length, 2)
    const panelStyles = styles[1].textContent
    assert.match(panelStyles, /\.vcs-diff-body[\s\S]*\.vcs-ws-bar/u, "the workbench's rules follow the panel's own")
    assert.match(panelStyles, /\.vcs-graph/u)
    assert.ok(panelStyles.lastIndexOf('--vcs-header-height: 38px;') > panelStyles.indexOf('.vcs-diff-body'))
    assert.doesNotMatch(panelStyles, /--atelier-/u)

    // The body follows the active language and passes the one-shot focus
    // request through to the panel.
    assert.equal(bodyTree.props.children.props.locale, 'zh')
    assert.equal(bodyTree.props.children.props.focusRequest, 0)
    assert.equal(typeof bodyTree.props.children.props.onTitleChange, 'function')

    // Publishing a snapshot updates subsequent tab-title renders; disposing the
    // tab-titles effect clears the cached snapshots on unload.
    bodyTree.props.children.props.onTitleChange({
      mode: 'repository',
      repositoryCount: 1,
      repoName: 'dsh-vcs-panel',
      head: { kind: 'branch', name: 'main' },
      checkoutCount: 1,
      commitBased: false,
      changedCount: 2,
      ahead: 1,
      behind: 0,
    })
    const liveTitle = renderTooltip(title.component({ sessionId: 'session-1' }))
    assert.equal(liveTitle.props.title, 'dsh-vcs-panel · main · 2 个改动 · ↑1')
    const [, liveLabel] = liveTitle.props.children
    assert.equal(liveLabel.props.children.length, 1)
    assert.equal(liveLabel.props.children[0].props['data-script'], 'alphabetic')
    assert.equal(liveLabel.props.children[0].props.children, 'main')
    const slotTranslatedTitle = renderTooltip(title.component({
      sessionId: 'session-1',
      t: (key, vars) => (vars && 'count' in vars ? `vcs:${key}:${vars.count}` : `vcs:${key}`),
    }))
    assert.equal(slotTranslatedTitle.props.title, 'dsh-vcs-panel · main · vcs:timeline.changes.other:2 · ↑1')

    const previousStorage = globalThis.sessionStorage
    globalThis.sessionStorage = createMemoryStorage({
      'vcs:session-saved': JSON.stringify({ repo: '/ws/saved-repo' }),
    })
    try {
      const recoveredTitle = renderTooltip(title.component({ sessionId: 'session-saved' }))
      assert.equal(recoveredTitle.props.title, 'saved-repo')
      assert.equal(recoveredTitle.props.children[1].props.children[0].props.children, 'saved-repo')
    } finally {
      globalThis.sessionStorage = previousStorage
    }
    const tail = registrations[2]
    assert.equal(tail.options.id, 'dsh-vcs-panel')
    assert.equal(tail.options.order, -10)
    assert.equal(tail.options.locale, 'vcs')
    assert.equal('store' in tail.options, false)

    const makeTurn = (turnNumber, seq) => ({
      turn: turnNumber,
      data: {
        get: key => (key === 'vcs-changes'
          ? (seq === undefined ? { changed: true } : { changed: true, seq })
          : undefined),
      },
    })
    const renderBanner = bannerProps => {
      const active = tail.component(bannerProps)
      assert.equal(typeof active.type, 'function')
      const banner = active.type(active.props)
      assert.equal(typeof banner.type, 'function')
      return banner.type(banner.props)
    }
    const flushEffects = async () => {
      const disposers = []
      while (pendingEffects.length > 0) {
        const dispose = pendingEffects.shift()()
        if (typeof dispose === 'function') disposers.push(dispose)
      }
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
      return () => { for (const dispose of disposers) dispose() }
    }

    const props = {
      turn: makeTurn(1, 12),
      sessionId: 'session-1',
      t: (key, vars) => {
        if (vars === undefined) return `vcs:${key}`
        if ('count' in vars) return `vcs:${key}:${vars.count}`
        if ('name' in vars) return `vcs:${key}:${vars.name}`
        return `vcs:${key}:${vars.added}:${vars.deleted}`
      },
    }
    capturingEffects = true
    const rendered = renderBanner(props)
    assert.equal(rendered.props.className, 'vcs-turn-tail')
    const button = renderTooltip(rendered.props.children)
    assert.equal(button.type, 'button')
    assert.equal(button.props.className, 'vcs-turn-banner')
    assert.equal(button.props['aria-label'], 'vcs:turn.openHint')
    assert.equal(button.props.title, 'vcs:turn.openHint')
    const [initialLeft, initialRight] = button.props.children
    assert.equal(initialLeft.props.className, 'vcs-turn-left')
    assert.equal(initialLeft.props.children[0].type, guide.icon, 'the guide reuses the banner branch glyph')
    assert.equal(initialLeft.props.children[2].props.children, 'vcs:turn.openHint')
    assert.equal(initialRight.props.className, 'vcs-turn-right')
    assert.equal(initialRight.props.children[0], null, 'no line counts before turn summary resolves')
    const initialPopout = initialRight.props.children[1].type()
    assert.equal(initialPopout.props.className, 'vcs-turn-popout')
    button.props.onClick()
    assert.deepEqual(sidebarOpened, ['vcs'], 'the banner opens the Sidebar page')

    // Flush the turn-1 effect and mount turn 2 in the same Session: each turn
    // keeps its own recorded branch / `@` and line-diff counts.
    const cleanupTurn1 = await flushEffects()
    renderBanner({ ...props, turn: makeTurn(2, 24) })
    const cleanupTurn2 = await flushEffects()
    assert.deepEqual(fetchCalls, [
      '/api/vcs.turn?scopeId=session-1&turn=1&seq=12',
      '/api/vcs.turn?scopeId=session-1&turn=2&seq=24',
    ])

    const withCounts = renderTooltip(renderBanner(props).props.children)
    assert.equal(withCounts.props.title, 'vcs:turn.openGraph:alpha')
    assert.equal(withCounts.props['aria-label'], 'feat/turn-1 · vcs:turn.filesChanged.other:2 · vcs:turn.openGraph:alpha (+1,234 −0)')
    withCounts.props.onClick()
    const graph = { path: '/workspace/alpha', name: 'alpha', files: 2 }
    assert.deepEqual(sidebarOpened[1], ['vcs', { params: { scopeId: 'session-1', graphs: [graph] } }])
    renderTooltip(renderBanner({ ...props, sessionId: 'background' }).props.children).props.onClick()
    assert.equal(sidebarOpened.length, 2, 'a retained transcript cannot navigate the visible session')
    const navigated = await showPanel(body.component({
      sessionId: 'session-1',
      useTabInfo: () => ({ tab: { visible: true, navigation: { revision: 6, params: { scopeId: 'session-1', graphs: [graph] } } } }),
    }))
    assert.deepEqual(navigated.props.children.props.turnGraph, { scopeId: 'session-1', revision: 6, graphs: [graph] })
    const [, right] = withCounts.props.children
    const [stat, popout] = right.props.children
    assert.equal(stat.props.className, 'vcs-turn-stat')
    const [addedSpan, deletedSpan] = stat.props.children
    assert.equal(addedSpan.props.className, 'vcs-add')
    assert.deepEqual(addedSpan.props.children, ['+', '1,234'])
    assert.equal(deletedSpan.props.className, 'vcs-del')
    assert.deepEqual(deletedSpan.props.children, ['−', '0'])
    assert.equal(popout.type().props.className, 'vcs-turn-popout')

    const turnTailComponent = tail.component(props).type(props).type
    const partial = turnTailComponent({ ...props, summary: {
      head: null, changed: 4, added: 3, deleted: 1,
      graphs: [graph, { path: '/workspace/beta', name: 'beta', files: 1 }],
    }, onOpen() {} })
    const [chooseWrapped, coverage] = partial.props.children.props.children
    const chooseButton = renderTooltip(chooseWrapped)
    assert.match(chooseButton.props['aria-label'], /vcs:all.count.other:2.*vcs:turn.chooseGraph/u)
    assert.equal(coverage.props.children, 'vcs:turn.graphPartial')

    const jjBanner = renderTooltip(renderBanner({ ...props, turn: makeTurn(2, 24) }).props.children)
    assert.equal(jjBanner.props['aria-label'], '@ qpvuntsm · vcs:turn.filesChanged.other:1 · vcs:turn.openSummary:5:2')

    // A turn with recorded branch but no line counts shows branch + Open VCS.
    renderBanner({ ...props, turn: makeTurn(3) })
    const cleanupTurn3 = await flushEffects()
    const headOnly = renderTooltip(renderBanner({ ...props, turn: makeTurn(3) }).props.children)
    assert.equal(headOnly.props['aria-label'], 'main · vcs:turn.openHint')
    assert.equal(headOnly.props.children[1].props.children[0], null)

    // A superseded turn whose net changed-file count is 0 hides the banner.
    renderBanner({ ...props, turn: makeTurn(4, 48) })
    const cleanupTurn4 = await flushEffects()
    assert.equal(renderBanner({ ...props, turn: makeTurn(4, 48) }), null)

    // Without DSH's card to list them, outside changes stay in the banner's totals.
    renderBanner({ ...props, turn: makeTurn(5, 60) })
    renderBanner({ ...props, turn: makeTurn(6, 72) })
    const cleanupOutside = await flushEffects()
    const wholeTurn = renderBanner({ ...props, turn: makeTurn(5, 60) })
    assert.match(renderTooltip(wholeTurn.props.children.props.children[0]).props['aria-label'], /filesChanged\.other:5 .*\(\+30 −9\)/u)

    // With it, the banner counts the workspace and the card lists the rest in the same frame.
    ctx.effect(() => ctx.locale.register('deliverables', { zh: { 'changes.all': 'deliverables:changes.all' } }), 'test: deliverables locale')
    const source = value => ({ getSnapshot: () => value, subscribe: () => () => undefined })
    const files = ['a', '/out/b', 'c', 'd', '/out/e'].map(path => ({ path, display: path, added: 1, deleted: 0 }))
    const reviews = []
    const nativeCard = () => null
    const nativeFace = {
      hooks: {
        changesSummary: source({ summary: { turn: 5, cwd: '/workspace', files, total: 5, added: 30, deleted: 9 } }),
        changesDiff: source({}),
        showCodeDiff: source(false),
      },
      loadChangesDiff() {},
      openChangesReview: (...args) => { reviews.push(args) },
    }
    turnTailEntries = [{
      component: nativeCard, options: { id: '@deepseek-ai/dsh-client-ui-deliverables' }, locale: 'deliverables', inject: () => nativeFace,
    }]
    const renderSplit = splitProps => {
      const active = tail.component(splitProps)
      const boundary = active.type(active.props)
      const banner = boundary.props.children
      return { boundary, frame: banner.type(banner.props).props.children }
    }
    const split = renderSplit({ ...props, turn: makeTurn(5, 60) })
    assert.equal(split.frame.props.className, 'vcs-turn-frame')
    const [inside, outsideList] = split.frame.props.children
    assert.match(renderTooltip(inside).props['aria-label'], /filesChanged\.other:3 .*\(\+10 −5\)/u)
    const wrapper = outsideList.type(outsideList.props)
    assert.equal(wrapper.props.className, 'vcs-turn-outside')
    const card = wrapper.props.children
    assert.equal(card.type, nativeCard, "DSH's own component draws the list")
    assert.deepEqual(card.props.useChangesSummary(value => value.summary).files.map(item => item.path), ['/out/b', '/out/e'])
    assert.equal(card.props.useShowCodeDiff(value => value), true)
    assert.deepEqual(card.props.turn.data.get('deliverables'), { produced: [], changes: { seq: 60 } })
    assert.equal(card.props.t('changes.title', { count: '2' }), 'vcs:turn.outsideFiles:2')
    assert.equal(card.props.t('changes.all'), 'deliverables:changes.all')
    card.props.openChangesReview({ seq: 60 }, 1)
    assert.deepEqual(reviews, [[{ seq: 60 }, 4]])

    // A turn that changed nothing in the workspace has no graph to open: only the list remains.
    const allOutside = renderSplit({ ...props, turn: makeTurn(6, 72) }).frame
    assert.equal(allOutside.props.className, 'vcs-turn-frame')
    assert.equal(allOutside.props.children.type, outsideList.type)

    // When the card fails, the boundary shows the unsplit banner instead of losing the entry.
    const Boundary = split.boundary.type
    const failed = new Boundary(split.boundary.props)
    failed.props = split.boundary.props
    assert.equal(failed.render(), split.boundary.props.children)
    failed.state = Boundary.getDerivedStateFromError(new Error('card'))
    const { type, props: fallbackProps } = failed.render()
    assert.equal(type(fallbackProps).props.children.type === undefined, false)
    assert.equal(fallbackProps.outsideList, undefined)
    nativeFace.openChangesReview = undefined
    assert.throws(() => outsideList.type(outsideList.props), /unknown shape/u)
    turnTailEntries = []

    cleanupTurn1()
    cleanupTurn2()
    cleanupTurn3()
    cleanupTurn4()
    cleanupOutside()
    capturingEffects = false

    // A Turn without mutation evidence contributes nothing and mounts no hooks.
    const unchanged = tail.component({ ...props, turn: { data: { get: () => undefined } } })
    assert.equal(unchanged, null)

    // Every registration is owned by an effect, so unload removes it.
    for (const effect of effects) assert.equal(typeof effect.label, 'string')
    const localeDisposer = effects.find(effect => effect.label.includes('locale'))?.disposer
    const styleDisposer = effects.find(effect => effect.label.includes('styles'))?.disposer
    const panelDisposer = effects.find(effect => effect.label.endsWith(': panel'))?.disposer
    const turnDisposer = effects.find(effect => effect.label.includes('turn changes'))?.disposer
    const summariesDisposer = effects.find(effect => effect.label.includes('turn summaries'))?.disposer
    const tabTitlesDisposer = effects.find(effect => effect.label.includes('tab titles'))?.disposer
    assert.equal(typeof localeDisposer, 'function')
    assert.equal(typeof styleDisposer, 'function')
    assert.equal(typeof turnDisposer, 'function')
    assert.equal(typeof summariesDisposer, 'function')
    assert.equal(typeof tabTitlesDisposer, 'function')
    styleDisposer()
    panelDisposer()
    summariesDisposer()
    tabTitlesDisposer()
    assert.deepEqual(styles.map(style => style.removed), [true, true])
    assert.equal(ctx.locale.hasNamespace('vcs.panel'), false)
    assert.equal(renderTooltip(title.component({ sessionId: 'session-1' })).props.children[1].props.children, '版本工作台')
    ctx.disposeSync()
    ctx.assertClean()
  } finally {
    ctx.disposeSync()
    globalThis.document = previousDocument
    globalThis.fetch = previousFetch
  }
})

test('the panel shortcut opens the page, collapses the Sidebar, and reveals it again', () => {
  const { plugin } = loadBundle()
  const commands = []
  const opened = []
  const hidden = []
  let expanded = false
  let active
  let snapshot = { byId: { s1: { id: 's1', retainedBy: { mainView: 1 } } } }
  const sidebar = {
    mounted: { getSnapshot: () => 's1' },
    isExpanded: () => expanded,
    active: () => active,
    openTab(kind) {
      opened.push(kind)
      expanded = true
      active = { id: 'tab-vcs', kind }
    },
    hide(id) {
      hidden.push(id)
      expanded = false
    },
  }
  const document = {
    head: { appendChild() {} },
    createElement() { return { dataset: {}, textContent: '', remove() {} } },
  }
  const previousDocument = globalThis.document
  globalThis.document = document
  const ctx = createTestContext({
    activeLocale: 'en',
    services: {
      uiConversation: { events: { register() { return () => undefined } } },
      sidebarRight: sidebar,
      sidebarRightTabs: { register() { return () => undefined } },
      shortcuts: { register(command) { commands.push(command); return () => undefined } },
      sessions: { list: { getSnapshot: () => snapshot } },
    },
  })
  const origInject = ctx.inject
  ctx.inject = (deps, callback) => {
    if (deps[1] !== 'layout') assert.deepEqual(deps, ['shortcuts', 'sessions'])
    return origInject(deps, callback)
  }
  try {
    plugin.apply(ctx)

    assert.equal(commands.length, 3)
    const command = commands[0]
    assert.equal(command.id, 'vcs.view.toggle')
    assert.equal(command.label(), 'Toggle VCS panel')
    assert.deepEqual(command.regions, ['page', 'editable', 'terminal'])
    assert.deepEqual(command.modals, [])
    assert.deepEqual(command.defaults['desktop:macos'], { code: 'KeyG', modifiers: ['primary', 'shift'] })
    assert.deepEqual(command.defaults['desktop:windows'], { code: 'KeyG', modifiers: ['primary', 'shift'] })
    assert.deepEqual(command.defaults['web:windows'], { code: 'KeyG', modifiers: ['primary', 'shift'] })
    assert.equal(command.defaults['web:linux'], undefined)

    // No current Session and a modal both decline without consuming the key.
    snapshot = { byId: {} }
    assert.equal(command.resolve({ modal: null, region: 'page', target: null }).status, 'pass')
    snapshot = { byId: { s1: { id: 's1', retainedBy: { mainView: 1 } } } }
    assert.equal(command.resolve({ modal: 'settings', region: 'page', target: null }).status, 'pass')

    // The first press opens the page; the next press collapses the Sidebar and
    // keeps the tab mounted so the slide-out shows the panel itself.
    const open = command.resolve({ modal: null, region: 'page', target: null })
    assert.equal(open.status, 'handled')
    open.run()
    assert.deepEqual(opened, ['vcs'])
    assert.equal(expanded, true)
    const collapse = command.resolve({ modal: null, region: 'page', target: null })
    assert.equal(collapse.status, 'handled')
    collapse.run()
    assert.deepEqual(hidden, ['tab-vcs'])
    assert.equal(expanded, false)
    assert.equal(active?.kind, 'vcs', 'collapsing keeps the VCS tab')

    // While collapsed, the next press reveals the kept page again.
    const reopen = command.resolve({ modal: null, region: 'page', target: null })
    assert.equal(reopen.status, 'handled')
    reopen.run()
    assert.deepEqual(opened, ['vcs', 'vcs'])

    // Another tab on screen is revealed rather than hiding the Sidebar.
    expanded = true
    active = { id: 'tab-files', kind: 'files' }
    const reveal = command.resolve({ modal: null, region: 'page', target: null })
    assert.equal(reveal.status, 'handled')
    reveal.run()
    assert.deepEqual(opened, ['vcs', 'vcs', 'vcs'])

    // A retained background Session is not the controller's target.
    sidebar.mounted = { getSnapshot: () => 's2' }
    assert.equal(command.resolve({ modal: null, region: 'page', target: null }).status, 'pass')
    ctx.disposeSync()
    ctx.assertClean()
  } finally {
    ctx.disposeSync()
    globalThis.document = previousDocument
  }
})

test('only the workspace tab row reserves space for macOS controls, independent of column folding', () => {
  const css = readFileSync(new URL('../src/client/panel.css', import.meta.url), 'utf8')
  const bar = css.match(/\[data-platform='darwin'\] \.vcs-ws-bar\s*\{([^}]+)\}/u)?.[1] ?? ''
  assert.match(bar, /height: var\(--dsh-frame-top-clearance, 48px\);/u)
  assert.match(bar, /padding-inline-start: var\(--dsh-frame-leading-clearance, 10px\);/u)
  assert.doesNotMatch(css, /vcs-workbench-leading|\.vcs-column-head\s*\{[^}]*(margin-top|padding-inline-start)/u)
  assert.match(css, /\.vcs-ws-tabs \{[^}]*min-width: 0;[^}]*overflow-x: auto;/u)
  // Atelier names folded columns as text and gives the count the title when the workbench drops the scope name.
  assert.doesNotMatch(css, /\.vcs-crumb|\.vcs-column-subject/u)
  // Right-sidebar headers align to DSH's 76px conversation rule (38 + 38) with inset column rules;
  // the global workbench restores 44px headers with flush T-junction dividers beneath its tab bar.
  assert.match(css, /\.vcs-root \{[^}]*--vcs-header-height: 38px;[^}]*--vcs-divider-top: 6px;/u)
  assert.match(css, /\.vcs-ws-panel \.vcs-root \{[^}]*--vcs-header-height: 44px;[^}]*--vcs-divider-top: 0;/u)
})

test('workspace tabs and the add button keep keyboard focus rings inside the scroll strip', () => {
  const css = readFileSync(new URL('../src/client/panel.css', import.meta.url), 'utf8')
  const focus = css.match(/\.vcs-ws-tab button:focus-visible,\s*\.vcs-ws-add:focus-visible\s*\{([^}]+)\}/u)?.[1] ?? ''
  assert.match(focus, /outline-offset: calc\(-1 \* var\(--dsw-focus-ring-width, 2px\)\);/u)
})

test('workspace search shows focus on its rounded border without a separate outline', () => {
  const css = readFileSync(new URL('../src/client/panel.css', import.meta.url), 'utf8')
  const focus = css.match(/\.vcs-ws-search:focus\s*\{([^}]+)\}/u)?.[1] ?? ''
  assert.match(focus, /outline: none;/u)
  assert.match(focus, /border-color: var\(--dsw-alias-state-business-primary\);/u)
  assert.doesNotMatch(css, /\.vcs-ws-search:focus-visible\s*\{[^}]*outline: (?!none)/u)
})

test('the workspace chooser hides the idle scrollbar without moving or disabling its rows', () => {
  const css = readFileSync(new URL('../src/client/panel.css', import.meta.url), 'utf8')
  assert.match(css, /\.vcs-ws-start:not\(\[data-show-scrollbar\]\)\s*\{[^}]*--dsh-scrollbar-thumb: transparent;/u)
  const list = css.match(/\.vcs-ws-start \.vcs-picker-choices\s*\{([^}]+)\}/u)?.[1] ?? ''
  assert.match(list, /scrollbar-gutter: stable;/u)
  assert.doesNotMatch(list, /scrollbar-width: none|overflow(-y)?: (hidden|clip)/u)
})

test('the changed-files card stays hidden by style, never by unregistering the recorder', () => {
  const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
  assert.doesNotMatch(patch, /workspace-changes/u)
  const css = readFileSync(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\[data-turn-tail\] \[data-changed-files\]:not\(\.vcs-turn-outside \[data-changed-files\]\) \{\s*display: none !important;/u)
  assert.match(css, /\.vcs-turn-outside li button > span:first-child \{\s*direction: rtl;/u, 'long outside paths keep their file name')
  assert.match(css, /\.vcs-turn-banner:focus-visible \{[^}]*var\(--dsw-focus-ring-color, var\(--dsw-alias-state-business-primary\)\)/u)
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.vcs-turn-banner,\s*\.vcs-turn-popout \{\s*transition: none;/u)
  assert.doesNotMatch(css, /--atelier-/u)
})

test('SidebarVcsView passes visible and bumps focusRequest on visibility transitions even at revision 0', async () => {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  const sessionStorage = createMemoryStorage({
    'vcs:s1': JSON.stringify({ reposFolded: false }),
  })
  const previousSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const previousFetch = globalThis.fetch
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStorage, configurable: true, writable: true })

  let repoFetches = 0
  let rafCalls = 0
  const origWindowRaf = dom.window.requestAnimationFrame
  const trackedRaf = () => {
    rafCalls += 1
    return rafCalls
  }
  dom.window.requestAnimationFrame = trackedRaf
  globalThis.requestAnimationFrame = trackedRaf
  dom.window.cancelAnimationFrame = () => {}
  globalThis.cancelAnimationFrame = () => {}

  globalThis.fetch = async url => {
    const pathname = new URL(url, 'http://127.0.0.1').pathname
    if (pathname === '/api/vcs.repositories') {
      repoFetches += 1
      return jsonResponse(makeTestReposAnswer([]))
    }
    return jsonResponse({})
  }

  const loaded = loadRealBundle()
  const roots = loaded.createRootManager()
  const ctx = createTestContext({
    activeLocale: 'en',
    services: {
      uiConversation: { events: { register() { return () => undefined } } },
      sidebarRight: {
        mounted: { getSnapshot: () => 's1' },
        isExpanded: () => false,
        active: () => undefined,
        openTab() {},
        commandTarget: () => undefined,
        toggleFullscreen() {},
      },
      sidebarRightTabs: { register() { return () => undefined } },
    },
  })

  try {
    loaded.plugin.apply(ctx)
    const entry = ctx.slots.require('sidebar.right.pane.tab')
    const renderView = tab => loaded.react.createElement(entry.component, {
      sessionId: 's1',
      t: ctx.locale.bind('vcs'),
      useTabInfo: () => ({ tab }),
    })
    const mountTab = tab => roots.mount(renderView(tab))
    const rerenderTab = (mounted, tab) => mounted.rerender(renderView(tab))
    const flush = () => roots.act(async () => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })

    // Case 1: starts hidden at revision 0, then becomes visible via tab-chip click (revision stays 0).
    rafCalls = 0
    const case1 = mountTab({ visible: false, navigation: { revision: 0 } })
    await flush()
    assert.equal(rafCalls, 0)

    rerenderTab(case1, { visible: true, navigation: { revision: 0 } })
    await flush()
    assert.equal(rafCalls, 1, 'revealing a tab bumps focusRequest even at revision 0')

    rerenderTab(case1, { visible: false, navigation: { revision: 0 } })
    await flush()
    assert.equal(rafCalls, 1)
    await case1.unmountAsync()

    // Case 2: restored visible at revision 0 keeps focusRequest at 0, then increments on navigation.
    rafCalls = 0
    const case2 = mountTab({ visible: true, navigation: { revision: 0 } })
    await flush()
    assert.equal(rafCalls, 0, 'reload restoration keeps focusRequest at 0')

    rerenderTab(case2, { visible: true, navigation: { revision: 1 } })
    await flush()
    assert.equal(rafCalls, 1)
    await case2.unmountAsync()

    // Case 3: tab.actions.bindCommands wires the host tab refresh command to the panel command bus.
    let bound = null
    let disposed = 0
    const actions = {
      bindCommands(commands) {
        bound = commands
        return () => { disposed += 1 }
      },
    }
    const case3 = mountTab({ visible: true, navigation: { revision: 0 }, actions })
    await flush()
    assert.equal(typeof bound?.refresh, 'function', 'SidebarVcsView binds the host tab refresh command')
    assert.equal(disposed, 0)
    const beforeRefresh = repoFetches
    await roots.act(async () => {
      bound.refresh()
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
    assert.ok(repoFetches > beforeRefresh, 'bound refresh command triggers a repository reload')
    rerenderTab(case3, { visible: true, navigation: { revision: 0 }, actions: undefined })
    await flush()
    assert.equal(disposed, 1, 'changing or clearing tab actions disposes the previous binding')
    await case3.unmountAsync()

    ctx.disposeSync()
    ctx.assertClean()
  } finally {
    await roots.unmountAllAsync()
    ctx.disposeSync()
    dom.window.requestAnimationFrame = origWindowRaf
    globalThis.fetch = previousFetch
    if (previousSessionStorage !== undefined) Object.defineProperty(globalThis, 'sessionStorage', previousSessionStorage)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
    dom.restore()
  }
})

test('a panel that cannot be loaded says so, and loads on a second try', async () => {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  const previousSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const previousFetch = globalThis.fetch
  const previousWarn = console.warn
  const warnings = []
  Object.defineProperty(globalThis, 'sessionStorage', { value: createMemoryStorage(), configurable: true, writable: true })
  globalThis.fetch = async url => jsonResponse(url.startsWith('/api/vcs.repositories') ? makeTestReposAnswer([]) : {})
  console.warn = (...args) => { warnings.push(args) }

  const chunks = { 'client.panel.js': new URL('./missing/client.panel.js', import.meta.url) }
  const loaded = loadRealBundle({ chunks })
  const roots = loaded.createRootManager()
  const ctx = createTestContext({
    activeLocale: 'en',
    services: {
      uiConversation: { events: { register() { return () => undefined } } },
      sidebarRight: { mounted: { getSnapshot: () => 's1' }, isExpanded: () => true, active: () => undefined, openTab() {} },
      sidebarRightTabs: { register() { return () => undefined } },
    },
  })
  ctx.effect(() => ctx.locale.register('common', { en: { 'load.failed': 'Failed to load', retry: 'Retry' } }), "test: DSH's shared texts")
  const flush = () => roots.act(async () => { await new Promise(resolve => { setImmediate(resolve) }) })
  try {
    loaded.plugin.apply(ctx)
    const view = roots.mountSlot(ctx.slots.require('sidebar.right.pane.tab'), {
      locale: ctx.locale,
      ownerProps: { sessionId: 's1', useTabInfo: () => ({ tab: { visible: true, navigation: { revision: 0 } } }) },
    })
    await flush()
    assert.equal(view.container.querySelector('[role="alert"]')?.textContent, 'Failed to load')
    assert.equal(warnings.length, 1)
    const retry = view.container.querySelector('button')
    assert.equal(retry.textContent, 'Retry')

    delete chunks['client.panel.js']
    await roots.act(async () => { retry.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
    await flush()
    assert.ok((view.container.querySelector('[role="alert"]')) == null)
    assert.ok(view.container.querySelector('.vcs-root'), 'the panel replaces the notice')
    await view.unmountAsync()
    ctx.disposeSync()
    ctx.assertClean()
  } finally {
    await roots.unmountAllAsync()
    ctx.disposeSync()
    console.warn = previousWarn
    globalThis.fetch = previousFetch
    if (previousSessionStorage !== undefined) Object.defineProperty(globalThis, 'sessionStorage', previousSessionStorage)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
    dom.restore()
  }
})

test('VcsTabTitle subscribes to live snapshots and switches between single-repo, multi-repo, all, and tiled views', async () => {
  const dom = installDomEnvironment({ fromUrl: import.meta.url })
  const sessionStorage = createMemoryStorage()
  const previousSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const previousFetch = globalThis.fetch
  Object.defineProperty(globalThis, 'sessionStorage', { value: sessionStorage, configurable: true, writable: true })

  let releaseRepos
  const reposGate = new Promise(resolve => { releaseRepos = resolve })
  globalThis.fetch = async url => {
    const pathname = new URL(url, 'http://127.0.0.1').pathname
    if (pathname === '/api/vcs.repositories') {
      await reposGate
      return jsonResponse(makeTestReposAnswer(['dsh-vcs-panel', 'repo-b', 'repo-c']))
    }
    if (pathname === '/api/vcs.status') {
      return jsonResponse(makeTestStatusAnswer('dsh-vcs-panel', 'main'))
    }
    if (pathname === '/api/vcs.log') {
      return jsonResponse({ commits: [], hasMore: false })
    }
    if (pathname === '/api/vcs.activity') {
      return jsonResponse({ entries: [], next: null, failures: [] })
    }
    return jsonResponse({})
  }

  const loaded = loadRealBundle({
    primitiveOverrides: {
      Tooltip: ({ label, children }) => React.createElement('span', { 'data-tooltip': label }, children),
    },
  })
  const roots = loaded.createRootManager()
  const commands = []
  const ctx = createTestContext({
    activeLocale: 'zh',
    services: {
      uiConversation: { events: { register() { return () => undefined } } },
      sidebarRight: {
        mounted: { getSnapshot: () => 's1' },
        isExpanded: () => true,
        active: () => ({ id: 'tab-vcs', kind: 'vcs' }),
        openTab() {},
        commandTarget: () => undefined,
        toggleFullscreen() {},
      },
      sidebarRightTabs: { register() { return () => undefined } },
      shortcuts: { register(command) { commands.push(command); return () => undefined } },
      sessions: (() => {
        const snapshot = { byId: { s1: { id: 's1', retainedBy: { mainView: 1 } } } }
        return { list: { getSnapshot: () => snapshot } }
      })(),
    },
  })

  try {
    loaded.plugin.apply(ctx)
    const titleEntry = ctx.slots.require('sidebar.right.pane.tab.title')
    const viewEntry = ctx.slots.require('sidebar.right.pane.tab')
    const titleMount = roots.mountSlot(titleEntry, {
      locale: ctx.locale,
      ownerProps: { sessionId: 's1' },
    })
    const viewMount = roots.mountSlot(viewEntry, {
      locale: ctx.locale,
      ownerProps: { sessionId: 's1', useTabInfo: () => ({ tab: { visible: true, navigation: { revision: 0 } } }) },
    })
    const flush = () => roots.act(async () => {
      for (let i = 0; i < 10; i += 1) await Promise.resolve()
    })

    const labelEl = () => titleMount.container.querySelector('.vcs-tab-label')
    const tooltipText = () => titleMount.container.querySelector('[data-tooltip]')?.getAttribute('data-tooltip')
    assert.equal(labelEl()?.textContent, '版本工作台')

    // Multi-repo repository mode displays repository name and notifies title subscriber.
    releaseRepos()
    await flush()
    assert.equal(tooltipText(), 'dsh-vcs-panel · main')
    const scriptSpan = labelEl()?.querySelector('[data-script="alphabetic"]')
    assert.equal(scriptSpan?.textContent, 'dsh-vcs-panel')

    // All-repositories mode shows plain localized label without scriptRuns spans.
    const allRow = viewMount.container.querySelector('[data-all-repositories]')
    assert.ok(allRow, 'overview exposes the all-repositories row when multiple repos exist')
    await roots.act(async () => {
      allRow.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
    assert.equal(labelEl()?.textContent, '全部仓库')
    assert.ok(!labelEl()?.querySelector('[data-script]'))

    // Tiled mode shows plain localized label without scriptRuns spans.
    const tileCmd = commands.find(command => command.id === 'vcs.view.tile')
    assert.ok(tileCmd)
    await roots.act(async () => {
      tileCmd.resolve({ modal: null, region: 'page', target: null }).run()
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
    assert.equal(labelEl()?.textContent, '平铺仓库')
    assert.ok(!labelEl()?.querySelector('[data-script]'))

    // Unmount title subscription cleanly without affecting live panel updates.
    await titleMount.unmountAsync()
    await roots.act(async () => {
      tileCmd.resolve({ modal: null, region: 'page', target: null }).run()
      for (let i = 0; i < 6; i += 1) await Promise.resolve()
    })
    await viewMount.unmountAsync()

    ctx.disposeSync()
    ctx.assertClean()
  } finally {
    await roots.unmountAllAsync()
    ctx.disposeSync()
    globalThis.fetch = previousFetch
    if (previousSessionStorage !== undefined) Object.defineProperty(globalThis, 'sessionStorage', previousSessionStorage)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
    dom.restore()
  }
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

test('global workbench registers quiet sidebar entry, main panel, settings switch, and unbound toggle shortcut', async t => {
  const SwitchPrimitive = props => ({ type: 'dsh-switch', props })
  const { plugin } = loadBundle({
    primitives: {
      Switch: SwitchPrimitive,
    },
  })
  const commands = []
  const selectedPanels = []
  let activePanelId = null
  const localStorage = createMemoryStorage()
  const previousLocalStorage = globalThis.localStorage
  const previousDocument = globalThis.document
  globalThis.localStorage = localStorage
  globalThis.document = {
    documentElement: { style: {} },
    head: { appendChild() {} },
    createElement() { return { dataset: {}, textContent: '', remove() {} } },
  }
  const layout = {
    panelInfo: { getSnapshot: () => ({ activePanelId }) },
    selectPanel(panelId) {
      selectedPanels.push(panelId)
      activePanelId = panelId
    },
  }
  const sessions = {
    list: { getSnapshot: () => ({ byId: { s2: { id: 's2', retainedBy: { mainView: 1 } } } }) },
  }
  const ctx = createTestContext({
    activeLocale: 'zh',
    services: {
      layout,
      sessions,
      shortcuts: { register(command) { commands.push(command); return () => undefined } },
      uiConversation: { events: { register: () => () => undefined } },
      sidebarRight: {
        mounted: { getSnapshot: () => 's2' },
        isExpanded: () => false,
        active: () => undefined,
        openTab() {},
      },
      sidebarRightTabs: { register: () => () => undefined },
    },
  })
  try {
    plugin.apply(ctx)

    // Quiet sidebar entry mirrors Code review (no trailing badge, monochrome icon using size, order 21).
    assert.equal(ctx.slots.has('sidebar.panellist.trailing'), false)
    const nav = ctx.slots.require('sidebar.panellist')
    assert.equal(nav.options.id, 'dsh-repo-atelier-workbench')
    assert.equal(nav.options.order, 21)
    assert.equal(nav.options.label(), '版本工作台')
    const icon = nav.component({ size: 18 })
    assert.equal(icon.props.size, 18)

    // The workbench starts with just the session's workspace, above the three columns.
    const main = ctx.slots.require('main')
    assert.equal(main.options.key, 'dsh-repo-atelier-workbench')
    const emptyTree = await showPanel(main.component({}))
    const emptyPage = emptyTree.type(emptyTree.props)
    assert.match(emptyPage.props.className, /vcs-workbench-empty/)

    const workspaces = [
      { workspaceId: 'ws-1', title: 'Alpha', path: '/Users/dev/alpha', sessionIds: ['s1'] },
      { workspaceId: 'ws-2', title: 'Beta', path: '/Users/dev/beta', sessionIds: ['s2'] },
    ]
    const activeTree = await showPanel(main.component({
      useWorkspaces: selector => selector({ items: workspaces, state: 'idle', phase: 'ready' }),
    }))
    const { panel, strip, tabs, add, body } = renderWorkbench(activeTree)
    assert.equal(panel.props.scopeId, 'ws:ws-2')
    assert.equal(panel.props.presentation, undefined, 'main panel uses full width without right-sidebar fullscreen')
    assert.equal(panel.props.headerLeading, false, 'the workspace dropdown no longer occupies the repository header')
    assert.equal(panel.props.t('empty.repository'), '这个工作区里没有找到仓库。')
    assert.equal(panel.props.t('empty.repositoryHint'), '点上方的「＋」选择包含仓库的工作区。')
    assert.equal(panel.props.t('all.title'), '全部仓库')
    assert.equal(strip.props.role, 'tablist')
    assert.equal(body.props.role, 'tabpanel')
    assert.equal(tabs.length, 1)
    assert.equal(tabs[0].close.props['aria-label'], '关闭「Beta」标签页')
    assert.equal(tabs[0].button.props['aria-keyshortcuts'], 'Delete')
    assert.equal(tabs[0].button.props['aria-controls'], body.props.id)
    assert.equal(tabs[0].button.props['aria-description'], '/Users/dev/beta')
    assert.equal(tabs[0].button.props.id, body.props['aria-labelledby'])
    assert.equal(add.props['aria-label'], '打开工作区标签页')
    assert.equal(add.props['aria-expanded'], undefined)
    assert.equal(add.props['aria-haspopup'], undefined)

    const render = () => renderWorkbench(activeTree)
    const key = (index, key) => render().tabs[index].button.props.onKeyDown({ key, preventDefault() {}, stopPropagation() {} })
    add.props.onClick()
    const choosing = render()
    assert.equal(choosing.panel, undefined)
    assert.equal(choosing.body.props.role, 'tabpanel')
    assert.equal(choosing.tabs[1].button.props.id, choosing.body.props['aria-labelledby'])
    assert.equal(choosing.tabs[1].button.props['aria-controls'], choosing.body.props.id)
    assert.equal(choosing.rows.find(row => row.props['aria-description'].endsWith('/beta')).props.children[2].props.children,
      '当前会话\n已打开')
    const chooser = choosing.body.props.children[2]
    const opened: string[] = []
    const [filter, results] = chooser.type({
      ...chooser.props,
      items: Array.from({ length: 9 }, (_, i) => ({ ...workspaces[0], workspaceId: `extra-${i}` })),
      getChoiceRanks: () => new Map([['extra-7', 0]]),
      onSelect: (id: string) => opened.push(id),
    }).props.children
    const field = filter.props.children.props
    results.props.ref.current = { scrollTop: 144 }
    field.onFocus()
    assert.equal(results.props.ref.current.scrollTop, 0, 'refocusing the filter reveals the Enter target')
    const enter = (isComposing: boolean) => field.onKeyDown({
      key: 'Enter', nativeEvent: { isComposing }, preventDefault() {}, stopPropagation() {},
    })
    enter(true)
    enter(false)
    assert.deepEqual(opened, ['extra-7'])
    choosing.add.props.onClick()
    assert.equal(render().tabs.length, 2)
    const pick = path => render().rows.find(row => row.props['aria-description'].endsWith(path)).props.onClick()
    pick('/alpha')
    assert.equal(render().panel.props.scopeId, 'ws:ws-1')
    assert.deepEqual(render().tabs.map(({ button }) => button.props.tabIndex), [-1, 0])
    assert.deepEqual(render().tabs.map(({ button }) => button.props['aria-selected']), [false, true])
    key(1, 'ArrowRight')
    assert.equal(render().panel.props.scopeId, 'ws:ws-2')
    key(0, 'ArrowLeft')
    assert.equal(render().panel.props.scopeId, 'ws:ws-1')
    key(1, 'Home')
    assert.equal(render().panel.props.scopeId, 'ws:ws-2')
    key(0, 'End')
    assert.equal(render().panel.props.scopeId, 'ws:ws-1')
    render().tabs[0].button.props.onClick()
    assert.equal(render().panel.props.scopeId, 'ws:ws-2')
    const previousRecent = localStorage.getItem('dsh-repo-atelier.workbench.recent')
    render().add.props.onClick()
    const escape = isComposing => render().page.props.onKeyDown({
      key: 'Escape', nativeEvent: { isComposing }, preventDefault() {}, stopPropagation() {},
    })
    escape(true)
    assert.equal(render().tabs.length, 3)
    escape(false)
    assert.equal(render().panel.props.scopeId, 'ws:ws-2', 'return to first tab, not the nearest tab')
    render().add.props.onClick()
    key(2, 'Delete')
    assert.equal(render().panel.props.scopeId, 'ws:ws-2')
    render().add.props.onClick()
    render().tabs[2].close.props.onClick({ detail: 1 })
    assert.equal(render().panel.props.scopeId, 'ws:ws-2')
    assert.equal(localStorage.getItem('dsh-repo-atelier.workbench.recent'), previousRecent)
    render().add.props.onClick()
    pick('/alpha')
    assert.equal(render().tabs.length, 2, 'choosing an open workspace reuses its tab')
    for (const snapshot of [{ phase: 'pending' }, { state: 'loading' }, { state: 'error' }]) {
      activeTree.type({ ...activeTree.props, useWorkspaces: selector => selector({ items: [], ...snapshot }) })
      assert.deepEqual(JSON.parse(localStorage.getItem('dsh-repo-atelier.workbench.tabs')), ['ws-2', 'ws-1'])
    }
    key(1, 'Delete')
    assert.equal(render().panel.props.scopeId, 'ws:ws-2')
    render().add.props.onClick()
    pick('/alpha')
    render().tabs[0].close.props.onClick({ detail: 1 })
    assert.equal(render().panel.props.scopeId, 'ws:ws-1', 'closing an inactive tab keeps the selected scope')
    assert.equal(render().tabs.length, 1)

    key(0, 'Delete')
    const closed = render()
    assert.equal(closed.tabs.length, 0)
    assert.equal(closed.strip.props.role, undefined)
    assert.equal(closed.panel, undefined, 'no VCS panel or repository scan on the chooser')
    assert.equal(closed.body.props.className, 'vcs-ws-start')
    assert.equal(closed.body.props.children[1].props.children, '选择工作区')
    closed.add.props.onClick()
    assert.equal(render().tabs.length, 0)
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const attributes = new Set<string>()
    const currentTarget = {
      toggleAttribute: (name: string, show: boolean) => show ? attributes.add(name) : attributes.delete(name),
      removeAttribute: (name: string) => attributes.delete(name),
    }
    closed.body.props.onPointerEnter({ currentTarget })
    assert.ok(attributes.has('data-show-scrollbar'))
    t.mock.timers.tick(500)
    assert.equal(attributes.has('data-show-scrollbar'), false, 'resting the pointer in the list allows the fade')
    closed.body.props.onScrollCapture({ currentTarget })
    assert.ok(attributes.has('data-show-scrollbar'))
    t.mock.timers.tick(400)
    closed.body.props.onScrollCapture({ currentTarget })
    t.mock.timers.tick(400)
    assert.ok(attributes.has('data-show-scrollbar'), 'continued scrolling postpones the fade')
    t.mock.timers.tick(100)
    assert.equal(attributes.has('data-show-scrollbar'), false)
    t.mock.timers.reset()
    const { rows } = closed
    assert.equal(rows.length, 2)
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-repo-atelier.workbench.recent')), ['ws-1', 'ws-2'])
    assert.equal(rows[1].props.children[2].props.children, '当前会话')
    assert.equal(rows[0].props['aria-description'], '/Users/dev/alpha')
    rows[0].props.onClick()
    assert.equal(render().panel.props.scopeId, 'ws:ws-1')
    render().tabs[0].close.props.onClick({ detail: 1 })
    assert.equal(render().tabs.length, 0)
    pick('/beta')
    assert.equal(render().panel.props.scopeId, 'ws:ws-2')
    key(0, 'Delete')
    const reordered = render().rows
    assert.deepEqual(reordered.map(row => row.props['aria-description']), ['/Users/dev/beta', '/Users/dev/alpha'])
    assert.deepEqual(workspaces.map(item => item.workspaceId), ['ws-1', 'ws-2'])
    reordered[0].props.onClick()

    // The workbench refresh mirrors page.refresh, which DSH routes only to Sidebar tabs.
    const refreshCmd = commands.find(cmd => cmd.id === 'vcs.workbench.refresh')
    assert.equal(refreshCmd.label(), '刷新版本工作台当前工作区标签页')
    assert.deepEqual(refreshCmd.defaults['desktop:macos'], { code: 'KeyR', modifiers: ['primary', 'alt'] })

    // Unbound global workbench shortcut toggles between main panel and conversation.
    const workbenchCmd = commands.find(cmd => cmd.id === 'vcs.workbench.toggle')
    assert.ok(workbenchCmd)
    assert.deepEqual(workbenchCmd.defaults, {})
    assert.equal(workbenchCmd.resolve({ modal: 'settings' }).status, 'pass')
    workbenchCmd.resolve({ modal: null }).run()
    assert.equal(activePanelId, 'dsh-repo-atelier-workbench')

    // Plugin detail settings panel hides summary view, renders page view, and unmounts workbench when switched off.
    const config = ctx.slots.require('plugins.bundle.config')
    assert.equal(config.options.key, '@miorin/dsh-repo-atelier')
    const summaryTree = config.component({ view: 'summary' })
    assert.equal(summaryTree.type(summaryTree.props), null)

    const pageTree = config.component({ view: 'page' })
    const knobs = pageTree.type(pageTree.props)
    const row = knobs.props.children
    const switchEl = row.props.control
    assert.equal(switchEl.type, SwitchPrimitive)
    assert.equal(switchEl.props.checked, true)

    // Turning off while active returns layout to conversation, unmounts main + nav, and leaves right-sidebar tab intact.
    switchEl.props.onChange(false)
    assert.equal(activePanelId, null)
    assert.equal(ctx.slots.has('main'), false)
    assert.equal(ctx.slots.has('sidebar.panellist'), false)
    assert.equal(ctx.slots.has('sidebar.right.pane.tab'), true)
    assert.equal(workbenchCmd.resolve({ modal: null }).status, 'pass')

    // Turning back on restores main + nav cleanly.
    switchEl.props.onChange(true)
    assert.equal(ctx.slots.has('main'), true)
    assert.equal(ctx.slots.has('sidebar.panellist'), true)
    assert.deepEqual(selectedPanels, ['dsh-repo-atelier-workbench', null])
    ctx.disposeSync()
    ctx.assertClean()
  } finally {
    ctx.disposeSync()
    globalThis.localStorage = previousLocalStorage
    globalThis.document = previousDocument
  }
})

test('bidirectional interconnection hands off reading context between right sidebar and global workbench', async () => {
  const { plugin } = loadBundle()
  const selectedPanels = []
  const openedSessions = []
  const openedWorkspaces = []
  const openedTabs = []
  let activePanelId = null
  let mountedSession = 's2'
  let coldAdoptRemaining = 0

  const localStorage = createMemoryStorage()
  const sessionStorage = createMemoryStorage()
  const previousLocalStorage = globalThis.localStorage
  const previousSessionStorage = globalThis.sessionStorage
  const previousDocument = globalThis.document
  globalThis.localStorage = localStorage
  globalThis.sessionStorage = sessionStorage
  globalThis.document = {
    documentElement: { style: {} },
    head: { appendChild() {} },
    createElement() { return { dataset: {}, textContent: '', remove() {} } },
  }

  const layout = {
    panelInfo: { getSnapshot: () => ({ activePanelId }) },
    selectPanel(panelId) {
      selectedPanels.push(panelId)
      activePanelId = panelId
      if (panelId !== null) mountedSession = undefined
    },
  }
  const sessions = {
    list: {
      getSnapshot: () => ({
        byId: {
          s1: { id: 's1', displayTitle: 'Alpha Chat', blank: false, updatedAt: 400 },
          s2: { id: 's2', displayTitle: 'Beta Chat', blank: false, updatedAt: 200, retainedBy: { mainView: 1 } },
          side: { id: 'side', origin: 'side', updatedAt: 500 },
          child: { id: 'child', origin: 'subagent', updatedAt: 600 },
        },
      }),
    },
  }
  const uiWorkspace = {
    openSession(sessionId) {
      openedSessions.push(sessionId)
      activePanelId = null
      mountedSession = sessionId
    },
    async openWorkspace(workspaceId, beforeOpen) {
      openedWorkspaces.push(workspaceId)
      const created = `blank-${workspaceId}`
      beforeOpen?.(created)
      activePanelId = null
      mountedSession = created
    },
  }
  const workspaces = [
    { workspaceId: 'ws-1', title: 'Alpha', path: '/Users/dev/alpha', sessionIds: ['s1'] },
    { workspaceId: 'ws-2', title: 'Beta', path: '/Users/dev/beta', sessionIds: ['s2'] },
    { workspaceId: 'ws-3', title: 'Gamma', path: '/Users/dev/gamma', sessionIds: ['side', 'child'] },
  ]
  const useWorkspaces = selector => selector({ items: workspaces, archivedSessionIds: [], state: 'idle', phase: 'ready' })
  const ctx = createTestContext({
    activeLocale: 'zh',
    services: {
      layout,
      sessions,
      uiWorkspace,
      uiConversation: { events: { register: () => () => undefined } },
      sidebarRight: {
        mounted: { getSnapshot: () => mountedSession },
        isExpanded: () => false,
        active: () => undefined,
        openTab(kind) {
          if (coldAdoptRemaining > 0) {
            coldAdoptRemaining -= 1
            throw new Error('sidebarRight: no session surface is mounted')
          }
          openedTabs.push({ session: mountedSession, kind })
        },
      },
      sidebarRightTabs: { register: () => () => undefined },
    },
  })

  try {
    plugin.apply(ctx)

    // Seed sidebar reading state on s2 (tiled, custom repo + commit + open directory) and workbench layout on ws:ws-2.
    sessionStorage.setItem('vcs:s2', JSON.stringify({
      repo: '/Users/dev/beta/app',
      node: 'abcdef1234567',
      nodeChosen: true,
      treeDirs: ['src/'],
      reposFolded: false,
      historyFolded: true,
    }))
    sessionStorage.setItem('vcs:ws:ws-2', JSON.stringify({
      repo: '/Users/dev/beta/old',
      reposFolded: true,
      historyFolded: false,
      sidebarWidth: 420,
    }))

    // 1. Right sidebar passes an up-left viewJump for a session belonging to a registered workspace.
    const sidebarSlot = ctx.slots.require('sidebar.right.pane.tab')
    const sidebarTree = await showPanel(sidebarSlot.component({
      sessionId: 's2',
      t: (key, vars) => (vars?.name ? `vcs:${key}:${vars.name}` : `vcs:${key}`),
      useTabInfo: () => ({ tab: { visible: true, navigation: { revision: 0 } } }),
      useWorkspaces,
    }))
    const sidebarJump = sidebarTree.props.children.props.viewJump
    assert.ok(sidebarJump, 'right sidebar exposes viewJump when workspace matches')
    assert.equal(sidebarJump.direction, 'up-left')
    assert.equal(sidebarJump.label, 'vcs:workbench.openInWorkbench')
    assert.equal(sidebarJump.title, 'vcs:workbench.openInWorkbenchTitle:Beta')

    // Ungrouped session omits viewJump cleanly.
    const ungroupedTree = await showPanel(sidebarSlot.component({
      sessionId: 's-orphan',
      useTabInfo: () => ({ tab: { visible: true, navigation: { revision: 0 } } }),
      useWorkspaces,
    }))
    assert.equal(ungroupedTree.props.children.props.viewJump, undefined)

    // Activating the sidebar view jump hands off reading content (preserving tiled + workbench geometry) and opens workbench.
    sidebarJump.onJump()
    assert.equal(activePanelId, 'dsh-repo-atelier-workbench')
    assert.equal(localStorage.getItem('dsh-repo-atelier.workbench.workspace'), 'ws-2')
    const handedToWorkbench = JSON.parse(sessionStorage.getItem('vcs:ws:ws-2'))
    assert.equal(handedToWorkbench.repo, '/Users/dev/beta/app')
    assert.equal(handedToWorkbench.node, 'abcdef1234567')
    assert.deepEqual(handedToWorkbench.treeDirs, ['src/'])
    assert.equal(handedToWorkbench.reposFolded, false, 'ascending to workbench keeps the tiles: Repositories opens')
    assert.equal(handedToWorkbench.historyFolded, true, 'and History folds beside it')
    assert.equal(handedToWorkbench.sidebarWidth, 420, 'workbench layout geometry preserved')

    // 2. Global workbench passes a down-right viewJump targeting the workspace's active/recent session.
    const mainSlot = ctx.slots.require('main')
    const workbenchTree = await showPanel(mainSlot.component({
      t: (key, vars) => (vars?.name ? `vcs:${key}:${vars.name}` : `vcs:${key}`),
      useWorkspaces,
    }))
    const { panel: workbenchPanel, add } = renderWorkbench(workbenchTree)
    assert.equal(workbenchPanel.props.scopeId, 'ws:ws-2')
    assert.equal(workbenchPanel.props.focusRequest, 1, 'ascending bumps workbench focusRequest')
    const sessionJump = workbenchPanel.props.viewJump
    assert.ok(sessionJump, 'global workbench exposes down-right viewJump')
    assert.equal(sessionJump.direction, 'down-right')
    assert.equal(sessionJump.label, 'vcs:workbench.openInSession')
    assert.equal(sessionJump.title, 'vcs:workbench.returnToCurrentSessionTitle:Beta Chat')

    // Activating the workbench view jump descends to s2, exits tiled mode, keeps sidebar geometry, and opens VCS tab.
    sessionStorage.setItem('vcs:ws:ws-2', JSON.stringify({
      repo: '/Users/dev/beta/next',
      node: '1122334455667',
      nodeChosen: true,
      reposFolded: false,
      historyFolded: true,
      sidebarWidth: 360,
    }))
    sessionJump.onJump()
    assert.deepEqual(openedSessions, ['s2'])
    assert.deepEqual(openedTabs, [{ session: 's2', kind: 'vcs' }])
    const handedToSidebar = JSON.parse(sessionStorage.getItem('vcs:s2'))
    assert.equal(handedToSidebar.repo, '/Users/dev/beta/next')
    assert.equal(handedToSidebar.node, '1122334455667')
    assert.equal(handedToSidebar.historyFolded, false, 'descending to right sidebar leaves the tiles')
    assert.equal(handedToSidebar.sidebarWidth, 320, 'sidebar layout geometry preserved')

    // 3. Without any independent session, use openWorkspace and hand off before mount.
    sessionStorage.setItem('vcs:ws:ws-3', JSON.stringify({ repo: '/Users/dev/gamma', node: 'fedcba7654321', nodeChosen: true }))
    add.props.onClick()
    renderWorkbench(workbenchTree).rows.find(row => row.props['aria-description'].endsWith('/gamma')).props.onClick()
    const gammaPage = await showPanel(mainSlot.component({
      t: (key, vars) => (vars?.name ? `vcs:${key}:${vars.name}` : `vcs:${key}`),
      useWorkspaces,
    }))
    const { panel: gammaPanel } = renderWorkbench(gammaPage)
    assert.equal(gammaPanel.props.scopeId, 'ws:ws-3')
    const gammaJump = gammaPanel.props.viewJump
    assert.equal(gammaJump.direction, 'down-right')
    assert.equal(gammaJump.title, 'vcs:workbench.openInNewSessionTitle')
    gammaJump.onJump()
    await Promise.resolve()
    assert.deepEqual(openedWorkspaces, ['ws-3'])
    assert.deepEqual(openedSessions, ['s2'])
    assert.equal(sessionStorage.getItem('vcs:side') !== null || sessionStorage.getItem('vcs:child') !== null, false)
    assert.equal(JSON.parse(sessionStorage.getItem('vcs:blank-ws-3')).repo, '/Users/dev/gamma')
    assert.deepEqual(openedTabs.at(-1), { session: 'blank-ws-3', kind: 'vcs' })

    // Handing off to an existing tab must not reorder or duplicate tabs. A closed one is appended.
    renderWorkbench(workbenchTree).add.props.onClick()
    assert.equal(renderWorkbench(workbenchTree).tabs.length, 3)
    sidebarJump.onJump()
    const returned = renderWorkbench(workbenchTree)
    assert.equal(returned.panel.props.scopeId, 'ws:ws-2')
    assert.deepEqual(returned.tabs.map(tab => tab.button.props['aria-description']), ['/Users/dev/beta', '/Users/dev/gamma'])
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-repo-atelier.workbench.recent')).slice(0, 2), ['ws-2', 'ws-3'])
    returned.tabs[0].close.props.onClick({ detail: 1 })
    assert.equal(renderWorkbench(workbenchTree).panel.props.scopeId, 'ws:ws-3')
    sidebarJump.onJump()
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-repo-atelier.workbench.tabs')), ['ws-3', 'ws-2'])
    assert.equal(renderWorkbench(workbenchTree).panel.props.scopeId, 'ws:ws-2')
    assert.equal(JSON.parse(sessionStorage.getItem('vcs:ws:ws-3')).node, 'fedcba7654321')

    // The sidebar handoff is an explicit open, even after the user has closed every tab.
    renderWorkbench(workbenchTree).tabs[1].close.props.onClick({ detail: 1 })
    renderWorkbench(workbenchTree).tabs[0].close.props.onClick({ detail: 1 })
    assert.equal(renderWorkbench(workbenchTree).panel, undefined)
    assert.equal(JSON.parse(sessionStorage.getItem('vcs:ws:ws-3')).node, 'fedcba7654321')
    sidebarJump.onJump()
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-repo-atelier.workbench.tabs')), ['ws-2'])
    assert.equal(renderWorkbench(workbenchTree).panel.props.scopeId, 'ws:ws-2')

    // 4. Turning off the global workbench in plugin settings immediately omits the right-sidebar viewJump.
    const configSlot = ctx.slots.require('plugins.bundle.config')
    const configTree = configSlot.component({ view: 'page' })
    configTree.type(configTree.props).props.children.props.control.props.onChange(false)
    const disabledSidebarTree = await showPanel(sidebarSlot.component({
      sessionId: 's2',
      useTabInfo: () => ({ tab: { visible: true, navigation: { revision: 0 } } }),
      useWorkspaces,
    }))
    assert.equal(disabledSidebarTree.props.children.props.viewJump, undefined)
    ctx.disposeSync()
    ctx.assertClean()
  } finally {
    ctx.disposeSync()
    globalThis.localStorage = previousLocalStorage
    globalThis.sessionStorage = previousSessionStorage
    globalThis.document = previousDocument
  }
})

test('host Tooltip primitive wraps entry surfaces and omits native title attributes', async () => {
  const HostTooltip = ({ children, ...rest }) => ({ type: 'dsh-tooltip', props: rest, children })
  const { plugin } = loadBundle({
    primitives: { Tooltip: HostTooltip },
  })
  const previousLocalStorage = globalThis.localStorage
  const previousDocument = globalThis.document
  globalThis.localStorage = createMemoryStorage()
  globalThis.document = {
    documentElement: { style: {} },
    head: { appendChild() {} },
    createElement() { return { dataset: {}, textContent: '', remove() {} } },
  }
  const workspaces = [
    { workspaceId: 'ws-1', title: 'Alpha', path: '/Users/dev/alpha', sessionIds: ['s1'] },
  ]
  const useWorkspaces = selector => selector({ items: workspaces, archivedSessionIds: [], state: 'idle', phase: 'ready' })
  const sessions = {
    list: { getSnapshot: () => ({ byId: { s1: { id: 's1', title: 'Alpha Chat', retainedBy: { mainView: 1 } } } }), subscribe: () => () => {} },
  }
  const ctx = createTestContext({
    activeLocale: 'en',
    services: {
      layout: { panelInfo: { getSnapshot: () => ({ activePanelId: null }) }, selectPanel() {} },
      workspaces: { list: { getSnapshot: () => ({ items: workspaces, archivedSessionIds: [] }), subscribe: () => () => {} } },
      uiWorkspace: { openSession() {}, openWorkspace: async () => {} },
      sessions,
      shortcuts: { register() {} },
      uiConversation: { events: { register() {} } },
      sidebarRight: { isExpanded: () => false, active: () => undefined, openTab() {}, hide() {}, mounted: { getSnapshot: () => 's1' } },
      sidebarRightTabs: { register() {} },
    },
  })
  try {
    plugin.apply(ctx)

    // 1. Tab title renders through HostTooltip with portal and no native title on its span.
    const tabTitleWrap = renderTooltip(ctx.slots.require('sidebar.right.pane.tab.title').component())
    assert.equal(tabTitleWrap.type, HostTooltip)
    assert.equal(tabTitleWrap.props.label, 'VCS')
    assert.equal(tabTitleWrap.props.side, 'bottom')
    assert.equal(tabTitleWrap.props.portal, true)
    assert.equal(tabTitleWrap.children[0].props.title, undefined)

    // 2. Turn-tail banner renders through HostTooltip with top placement and no native title.
    const turnSlot = ctx.slots.require('conversation.chat.turnTail')
    const turnBannerOuter = turnSlot.component({
      turn: { turn: 1, data: { get: key => (key === 'vcs-changes' ? { changed: true, seq: 4 } : undefined) } },
      sessionId: 's1',
      t: key => `vcs:${key}`,
    })
    const turnBannerRendered = turnBannerOuter.type(turnBannerOuter.props)
    const turnBannerInner = turnBannerRendered.type(turnBannerRendered.props)
    const bannerWrap = renderTooltip(turnBannerInner.props.children)
    assert.equal(bannerWrap.type, HostTooltip)
    assert.equal(bannerWrap.props.label, 'vcs:turn.openHint')
    assert.equal(bannerWrap.props.side, 'top')
    assert.equal(bannerWrap.props.portal, true)
    assert.equal(bannerWrap.children[0].props.title, undefined)

    // 3. Sidebar and global workbench both supply structured viewJump metadata for the layout menu's jump item and its host Tooltip.
    const sidebarTree = await showPanel(ctx.slots.require('sidebar.right.pane.tab').component({
      sessionId: 's1',
      t: (key, vars) => (vars?.name ? `vcs:${key}:${vars.name}` : `vcs:${key}`),
      useTabInfo: () => ({ tab: { visible: true, navigation: { revision: 0 } } }),
      useWorkspaces,
    }))
    assert.equal(sidebarTree.props.children.props.viewJump.direction, 'up-left')
    assert.equal(sidebarTree.props.children.props.viewJump.title, 'vcs:workbench.openInWorkbenchTitle:Alpha')

    const wbPage = await showPanel(ctx.slots.require('main').component({
      t: (key, vars) => (vars?.name ? `vcs:${key}:${vars.name}` : `vcs:${key}`),
      useWorkspaces,
    }))
    const { panel: wbPanel } = renderWorkbench(wbPage)
    assert.equal(wbPanel.props.viewJump.direction, 'down-right')
    assert.equal(wbPanel.props.viewJump.title, 'vcs:workbench.returnToCurrentSessionTitle:Alpha Chat')
    ctx.disposeSync()
    ctx.assertClean()
  } finally {
    ctx.disposeSync()
    globalThis.localStorage = previousLocalStorage
    globalThis.document = previousDocument
  }
})
