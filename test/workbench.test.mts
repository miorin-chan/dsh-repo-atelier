import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createWorkbenchPreference,
  createWorkspaceSelectionStore,
  filterWorkspaces,
  loadLastWorkspaceId,
  PACKAGE_NAME,
  resolveSessionWorkspaceId,
  resolveWorkspaceTabs,
  resolveWorkspaceTargetSession,
  saveLastWorkspaceId,
  scheduleSidebarVcsOpen,
  shortenWorkspacePath,
  WORKBENCH_ENABLED_STORAGE_KEY,
  WORKBENCH_PANEL_ID,
  WORKBENCH_PANEL_ORDER,
  WORKBENCH_RECENT_STORAGE_KEY,
  WORKBENCH_TABS_STORAGE_KEY,
  WORKBENCH_WORKSPACE_STORAGE_KEY,
  workspaceActivityAt,
  workspaceChoiceRanks,
  workspaceDisplayName,
  workspaceScopeId,
  workspaceTabLabel,
} from '../lib/client/workbench.js'

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    map,
  }
}

const workspaces = [
  { workspaceId: 'ws-1', title: 'Alpha', path: '/Users/dev/alpha', sessionIds: ['s-1'] },
  { workspaceId: 'ws-2', title: 'Beta', path: '/Users/dev/beta', sessionIds: ['s-2', 's-3'] },
  { workspaceId: 'ws-3', title: 'Gamma', path: '/Users/dev/gamma', sessionIds: [] },
]

test('workbench constants and scope encoding stay stable', () => {
  assert.equal(WORKBENCH_PANEL_ID, 'dsh-repo-atelier-workbench')
  assert.equal(WORKBENCH_PANEL_ORDER, 21)
  assert.equal(WORKBENCH_WORKSPACE_STORAGE_KEY, 'dsh-repo-atelier.workbench.workspace')
  assert.equal(WORKBENCH_TABS_STORAGE_KEY, 'dsh-repo-atelier.workbench.tabs')
  assert.equal(PACKAGE_NAME, '@miorin/dsh-repo-atelier')
  assert.equal(workspaceScopeId('ws-alpha'), 'ws:ws-alpha')
})

test('createWorkbenchPreference defaults on, persists false/true, and notifies on change only', () => {
  const storage = memoryStorage()
  const pref = createWorkbenchPreference(storage)
  assert.equal(pref.getSnapshot(), true)

  let notifications = 0
  const unsub = pref.subscribe(() => { notifications += 1 })
  pref.setEnabled(true)
  assert.equal(notifications, 0, 'setting the same value does not notify')

  pref.setEnabled(false)
  assert.equal(pref.getSnapshot(), false)
  assert.equal(storage.map.get(WORKBENCH_ENABLED_STORAGE_KEY), 'false')
  assert.equal(notifications, 1)

  // Re-reading from the same storage keeps disabled state.
  const reloaded = createWorkbenchPreference(storage)
  assert.equal(reloaded.getSnapshot(), false)

  unsub()
  pref.setEnabled(true)
  assert.equal(notifications, 1)
  assert.equal(storage.map.get(WORKBENCH_ENABLED_STORAGE_KEY), 'true')

  // Only a literal 'false' disables; malformed values default to enabled.
  for (const raw of ['', '0', 'no', 'FALSE']) {
    assert.equal(createWorkbenchPreference(memoryStorage({ [WORKBENCH_ENABLED_STORAGE_KEY]: raw })).getSnapshot(), true)
  }

  // Throwing storage degrades cleanly to in-memory state.
  const broken = {
    getItem() { throw new Error('blocked') },
    setItem() { throw new Error('blocked') },
  }
  const resilient = createWorkbenchPreference(broken)
  assert.equal(resilient.getSnapshot(), true)
  resilient.setEnabled(false)
  assert.equal(resilient.getSnapshot(), false)
})

test('last selected workspace id round-trips and tolerates missing or broken storage', () => {
  const storage = memoryStorage()
  assert.equal(loadLastWorkspaceId(storage), null)
  saveLastWorkspaceId('ws-2', storage)
  assert.equal(storage.map.get(WORKBENCH_WORKSPACE_STORAGE_KEY), 'ws-2')
  assert.equal(loadLastWorkspaceId(storage), 'ws-2')

  saveLastWorkspaceId('', storage)
  assert.equal(loadLastWorkspaceId(storage), 'ws-2', 'empty id is ignored')

  assert.equal(loadLastWorkspaceId(null), null)
  assert.equal(loadLastWorkspaceId({ getItem() { throw new Error('denied') }, setItem() {} }), null)
})

test('restore the selected tab before considering the session and the first registered workspace', () => {
  assert.equal(resolveSessionWorkspaceId(workspaces, 's-3'), 'ws-2')
  assert.equal(resolveSessionWorkspaceId(workspaces, 's-unknown'), null)
  assert.equal(resolveSessionWorkspaceId(workspaces, null), null)

  const saved = { ids: ['ws-3'], activeId: 'ws-3' }
  assert.equal(resolveWorkspaceTabs(saved, workspaces, 's-2'), saved)
  assert.equal(resolveWorkspaceTabs(saved, workspaces.slice(0, 2), 's-2').activeId, 'ws-2')
  assert.equal(resolveWorkspaceTabs(saved, workspaces.slice(0, 2), 's-other').activeId, 'ws-1')
  assert.equal(resolveWorkspaceTabs(saved, [], 's-1'), null)
})

test('workspaceDisplayName, shortenWorkspacePath, and filterWorkspaces handle edge cases', () => {
  assert.equal(workspaceDisplayName({ title: '  My App  ', path: '/Users/dev/my-app' }), 'My App')
  assert.equal(workspaceDisplayName({ title: '   ', path: '/Users/dev/my-app/' }), 'my-app')
  assert.equal(workspaceDisplayName({ title: '', path: '/' }), '/')

  assert.equal(shortenWorkspacePath('/Users/arctic/Projects/app'), '~/Projects/app')
  assert.equal(shortenWorkspacePath('/home/dev/a/b/c/d/repo'), '~/a/…/d/repo')
  assert.equal(shortenWorkspacePath('C:\\Users\\dev\\code\\app'), '~\\code\\app')
  assert.equal(shortenWorkspacePath(''), '')

  const items = [
    { workspaceId: '1', title: 'Default Workspace', path: '/Users/dev/default-workspace', sessionIds: [] },
    { workspaceId: '2', title: '', path: '/Users/dev/backend-api', sessionIds: [] },
  ]
  assert.equal(filterWorkspaces(items, '   ').length, 2)
  assert.deepEqual(filterWorkspaces(items, 'BACKEND').map(item => item.workspaceId), ['2'])
  assert.deepEqual(filterWorkspaces(items, 'default').map(item => item.workspaceId), ['1'])
  assert.deepEqual(filterWorkspaces(items, 'nonexistent'), [])
})

test('open tabs distinguish matching titles and directory names without changing workspace identity', () => {
  const docs = { ...workspaces[0], path: '/code/docs', title: 'Site' }
  const web = { ...workspaces[1], path: '/code/web', title: 'Site' }
  assert.equal(workspaceTabLabel(docs, [docs]), 'Site')
  assert.equal(workspaceTabLabel(docs, [docs, web]), 'Site · docs')
  assert.equal(workspaceTabLabel(web, [docs, web]), 'Site · web')
  const app = { ...docs, title: '', path: '/projects/a/app/' }
  const twin = { ...web, title: '', path: 'C:\\projects\\b\\app' }
  assert.equal(workspaceTabLabel(app, [app, twin]), 'app · a')
  assert.equal(workspaceTabLabel(twin, [app, twin]), 'app · b')
  assert.equal(workspaceTabLabel(twin, [twin]), 'app')
})

test('workspace tabs resolve the first frame without writes and remember the initial default', () => {
  const storage = memoryStorage()
  const store = createWorkspaceSelectionStore(storage)
  const initial = store.getSnapshot()
  assert.equal(initial, null)
  store.reconcile([], null)
  const first = resolveWorkspaceTabs(initial, workspaces, 's-2')
  assert.deepEqual(first, { ids: ['ws-2'], activeId: 'ws-2' })
  assert.equal(store.getSnapshot(), initial)
  assert.equal(storage.map.size, 0)

  store.reconcile(workspaces, 's-2')
  assert.deepEqual(store.getSnapshot(), first)
  assert.equal(storage.map.get(WORKBENCH_TABS_STORAGE_KEY), '["ws-2"]')
  assert.equal(loadLastWorkspaceId(storage), 'ws-2')
  assert.deepEqual(createWorkspaceSelectionStore(storage).getSnapshot(), first)
  store.select('ws-3')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-2', 'ws-3'], activeId: 'ws-3' })
  assert.equal(storage.map.get(WORKBENCH_TABS_STORAGE_KEY), '["ws-2","ws-3"]')
})

test('legacy selections migrate without a notification, and selecting a tab keeps its position', () => {
  const storage = memoryStorage({ [WORKBENCH_WORKSPACE_STORAGE_KEY]: 'ws-1' })
  const store = createWorkspaceSelectionStore(storage)
  const first = store.getSnapshot()
  assert.deepEqual(first, { ids: ['ws-1'], activeId: 'ws-1' })
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.ids))

  let notifications = 0
  const unsub = store.subscribe(() => { notifications += 1 })
  store.reconcile(workspaces, 's-3')
  assert.equal(storage.map.get(WORKBENCH_TABS_STORAGE_KEY), '["ws-1"]')
  store.select('ws-1')
  store.select('')
  store.select('  ')
  store.close('unknown')
  assert.equal(store.getSnapshot(), first)
  assert.equal(notifications, 0)

  store.select('ws-2')
  const second = store.getSnapshot()
  assert.deepEqual(second, { ids: ['ws-1', 'ws-2'], activeId: 'ws-2' })
  assert.equal(storage.map.get(WORKBENCH_WORKSPACE_STORAGE_KEY), 'ws-2')
  store.reconcile([...workspaces].reverse(), 's-1')
  assert.equal(store.getSnapshot(), second)
  assert.equal(notifications, 1)

  store.select('ws-1')
  assert.equal(store.getSnapshot().ids, second.ids)
  assert.deepEqual(createWorkspaceSelectionStore(storage).getSnapshot(), { ids: ['ws-1', 'ws-2'], activeId: 'ws-1' })
  assert.equal(notifications, 2)
  unsub()
  store.select('ws-3')
  assert.equal(notifications, 2)
})

test('choosing is transient, unique and independent of visits and persisted real tabs', () => {
  const storage = memoryStorage()
  const store = createWorkspaceSelectionStore(storage)
  store.select('ws-1')
  store.select('ws-2')
  store.select('ws-1')
  const original = store.getSnapshot()
  const recent = store.getRecentIds()
  store.openChooser()
  const choosing = store.getSnapshot()
  assert.deepEqual(choosing, { ...original, choosing: true })
  store.openChooser()
  store.reconcile(workspaces, 's-2')
  assert.equal(store.getSnapshot(), choosing)
  assert.deepEqual(createWorkspaceSelectionStore(storage).getSnapshot(), original)
  store.cancelChooser()
  assert.deepEqual(store.getSnapshot(), original)
  assert.equal(store.getRecentIds(), recent)
  store.openChooser()
  store.select('ws-1')
  assert.deepEqual(store.getSnapshot(), original)
  store.openChooser()
  store.select('ws-2')
  assert.deepEqual(store.getSnapshot(), { ids: original.ids, activeId: 'ws-2' })
  assert.deepEqual(store.getRecentIds(), ['ws-2', 'ws-1'])
  store.openChooser()
  store.select('ws-3')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-1', 'ws-2', 'ws-3'], activeId: 'ws-3' })
})

test('closing or unregistering the return workspace keeps the chooser and a valid fallback', () => {
  const store = createWorkspaceSelectionStore(null)
  for (const id of ['ws-1', 'ws-2', 'ws-3', 'ws-2']) store.select(id)
  store.openChooser()
  store.close('ws-2')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-1', 'ws-3'], activeId: 'ws-3', choosing: true })
  store.reconcile(workspaces.slice(0, 2), null)
  store.cancelChooser()
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-1'], activeId: 'ws-1' })
  store.openChooser()
  store.close('ws-1')
  store.openChooser()
  store.cancelChooser()
  store.reconcile(workspaces, 's-2')
  assert.deepEqual(store.getSnapshot(), { ids: [], activeId: null })
  store.select('ws-1')
  store.openChooser()
  store.reconcile(workspaces.slice(1), 's-2')
  assert.deepEqual(store.getSnapshot(), { ids: [], activeId: null })
})

test('explicit workbench visits outlive closed tabs and never reorder the tab strip', () => {
  const storage = memoryStorage()
  const store = createWorkspaceSelectionStore(storage)
  store.reconcile(workspaces, 's-1')
  store.select('ws-3')
  store.select('ws-2')
  store.select('ws-3')
  store.select('ws-3')
  assert.deepEqual(store.getSnapshot().ids, ['ws-1', 'ws-3', 'ws-2'])
  assert.deepEqual(store.getRecentIds(), ['ws-3', 'ws-2'])
  store.close('ws-3')
  assert.equal(store.getSnapshot().activeId, 'ws-2')
  assert.deepEqual(store.getRecentIds(), ['ws-3', 'ws-2'], 'automatic neighbor selection is not a visit')
  store.select('ws-2')
  store.close('ws-2')
  store.close('ws-1')
  const restored = createWorkspaceSelectionStore(storage)
  restored.reconcile(workspaces, 's-1')
  assert.deepEqual(restored.getSnapshot(), { ids: [], activeId: null })
  assert.deepEqual(restored.getRecentIds(), ['ws-2', 'ws-3'])
  restored.reconcile([workspaces[0], workspaces[2]], 's-1')
  assert.deepEqual(createWorkspaceSelectionStore(storage).getRecentIds(), ['ws-3'])
})

test('recent choices survive legacy, invalid, duplicate and inaccessible stored ids', () => {
  const storage = memoryStorage({
    [WORKBENCH_WORKSPACE_STORAGE_KEY]: 'ws-2',
    [WORKBENCH_RECENT_STORAGE_KEY]: '{',
  })
  const store = createWorkspaceSelectionStore(storage)
  store.reconcile(workspaces, null)
  store.close('ws-2')
  assert.deepEqual(createWorkspaceSelectionStore(storage).getRecentIds(), ['ws-2'])
  storage.setItem(WORKBENCH_RECENT_STORAGE_KEY, '["ws-3",null," ","gone","ws-1","ws-3"]')
  const restored = createWorkspaceSelectionStore(storage)
  restored.reconcile(workspaces, null)
  assert.deepEqual(restored.getRecentIds(), ['ws-3', 'ws-1'])
  assert.equal(storage.getItem(WORKBENCH_RECENT_STORAGE_KEY), '["ws-3","ws-1"]')
  const denied = createWorkspaceSelectionStore({
    getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') },
  })
  denied.select('ws-3')
  denied.select(' ')
  denied.close('ws-3')
  assert.deepEqual(denied.getRecentIds(), ['ws-3'])
})

test('unvisited choices use the latest valid, non-blank and non-archived session, with stable ties', () => {
  const sessions = {
    's-1': { updatedAt: 10 }, 's-2': { updatedAt: 5 }, 's-3': { updatedAt: 25 },
  }
  const rank = (recent: string[], rows = sessions, archived: string[] = []) =>
    [...workspaceChoiceRanks(workspaces, recent, rows, archived).keys()]
  assert.deepEqual(rank(['ws-3']), ['ws-3', 'ws-2', 'ws-1'])
  assert.deepEqual(rank(['ws-1']), ['ws-1', 'ws-2'])
  assert.deepEqual(rank([], sessions, ['s-3']), ['ws-1', 'ws-2'])
  assert.deepEqual(rank([], { ...sessions, 's-3': { updatedAt: 10 } }), ['ws-1', 'ws-2'])
  assert.deepEqual([...workspaceChoiceRanks(workspaces, [], {
    's-1': { updatedAt: NaN }, 's-2': { updatedAt: Infinity }, 's-3': { updatedAt: 25, blank: true },
  }, []).keys()], [])
  assert.deepEqual([...workspaceChoiceRanks(workspaces, ['ws-2'], null, []).keys()], ['ws-2'])
})

test('side and subagent activity cannot promote a workspace in the chooser', () => {
  const items = [workspaces[0], workspaces[1], { ...workspaces[2], sessionIds: ['s-4'] }]
  const rows = {
    's-1': { origin: 'rewind', updatedAt: 10 },
    's-2': { updatedAt: 5 },
    's-3': { origin: 'side', updatedAt: 40 },
    's-4': { origin: 'subagent', updatedAt: 50 },
  }
  assert.deepEqual([...workspaceChoiceRanks(items, [], rows, []).keys()], ['ws-1', 'ws-2'])
  assert.deepEqual([...workspaceChoiceRanks(items, ['ws-3'], rows, []).keys()], ['ws-3', 'ws-1', 'ws-2'])
})

test('closing the last tab persists an empty strip even with an active session or stale selection', () => {
  const storage = memoryStorage()
  const store = createWorkspaceSelectionStore(storage)
  store.reconcile(workspaces, 's-2')
  let notifications = 0
  store.subscribe(() => { notifications++ })
  store.close('ws-2')
  const closed = store.getSnapshot()
  assert.deepEqual(closed, { ids: [], activeId: null })
  assert.equal(storage.map.get(WORKBENCH_TABS_STORAGE_KEY), '[]')
  assert.equal(loadLastWorkspaceId(storage), null)
  store.close('ws-2')
  store.reconcile([], null)
  store.reconcile(workspaces, 's-1')
  assert.equal(store.getSnapshot(), closed)
  assert.equal(notifications, 1)

  saveLastWorkspaceId('ws-1', storage)
  const restored = createWorkspaceSelectionStore(storage)
  assert.deepEqual(resolveWorkspaceTabs(restored.getSnapshot(), workspaces, 's-3'), closed)
  restored.reconcile(workspaces, 's-3')
  assert.deepEqual(restored.getSnapshot(), closed)
  restored.select('ws-3')
  assert.deepEqual(createWorkspaceSelectionStore(storage).getSnapshot(), { ids: ['ws-3'], activeId: 'ws-3' })
})

test('session handoffs can activate or append before mount, and closing picks right then left', () => {
  const storage = memoryStorage({
    [WORKBENCH_TABS_STORAGE_KEY]: '["ws-3","ws-1"]',
    [WORKBENCH_WORKSPACE_STORAGE_KEY]: 'ws-3',
  })
  const store = createWorkspaceSelectionStore(storage)
  store.select('ws-2')
  store.select('ws-1')
  store.reconcile(workspaces, 's-2')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-3', 'ws-1', 'ws-2'], activeId: 'ws-1' })
  store.close('ws-1')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-3', 'ws-2'], activeId: 'ws-2' })
  store.close('ws-2')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-3'], activeId: 'ws-3' })
  store.select('ws-1')
  store.close('ws-3')
  assert.deepEqual(createWorkspaceSelectionStore(storage).getSnapshot(), { ids: ['ws-1'], activeId: 'ws-1' })
})

test('unregistering multiple workspaces follows surviving neighbors before the session or registry', () => {
  const storage = memoryStorage({
    [WORKBENCH_TABS_STORAGE_KEY]: '["gone-a","ws-3","gone-b","gone-c","ws-1","ws-2"]',
    [WORKBENCH_WORKSPACE_STORAGE_KEY]: 'gone-b',
  })
  const store = createWorkspaceSelectionStore(storage)
  const before = store.getSnapshot()
  assert.equal(resolveWorkspaceTabs(before, [], null), null)
  assert.equal(store.getSnapshot(), before, 'a pending empty render leaves the stored tabs intact')
  store.reconcile(workspaces, 's-2')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-3', 'ws-1', 'ws-2'], activeId: 'ws-1' })
  store.reconcile([workspaces[2]], null)
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-3'], activeId: 'ws-3' })
  store.reconcile(workspaces.slice(0, 2), 's-2')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-2'], activeId: 'ws-2' })
  store.reconcile([], null)
  const empty = store.getSnapshot()
  assert.equal(empty, null, 'an empty registry is not an explicit close')
  assert.equal(createWorkspaceSelectionStore(storage).getSnapshot(), empty)
  store.reconcile([], null)
  assert.equal(store.getSnapshot(), empty)
  store.reconcile(workspaces, 'unmatched')
  assert.deepEqual(store.getSnapshot(), { ids: ['ws-1'], activeId: 'ws-1' })
})

test('invalid or restricted storage leaves usable, unique workspace tabs', () => {
  assert.deepEqual(
    resolveWorkspaceTabs({ ids: ['ws-1', 'ws-1', 'ws-3'], activeId: null }, workspaces, 's-2'),
    { ids: ['ws-1', 'ws-3'], activeId: 'ws-1' },
  )
  for (const raw of ['{', 'null', '{}', '"ws-2"', '[null,0,{}," "]']) {
    const storage = memoryStorage({ [WORKBENCH_TABS_STORAGE_KEY]: raw, [WORKBENCH_WORKSPACE_STORAGE_KEY]: 'ws-1' })
    assert.deepEqual(createWorkspaceSelectionStore(storage).getSnapshot(), { ids: ['ws-1'], activeId: 'ws-1' })
  }
  const mixed = memoryStorage({
    [WORKBENCH_TABS_STORAGE_KEY]: '["ws-3",null,"ws-3","",{},"ws-1"]',
    [WORKBENCH_WORKSPACE_STORAGE_KEY]: 'unknown',
  })
  const clean = createWorkspaceSelectionStore(mixed)
  clean.reconcile(workspaces, 's-2')
  assert.deepEqual(clean.getSnapshot(), { ids: ['ws-3', 'ws-1'], activeId: 'ws-3' })
  assert.equal(mixed.map.get(WORKBENCH_TABS_STORAGE_KEY), '["ws-3","ws-1"]')
  assert.equal(loadLastWorkspaceId(mixed), 'ws-3')

  const denied = {
    getItem() { throw new Error('denied') },
    setItem() { throw new Error('denied') },
  }
  for (const storage of [null, denied]) {
    const store = createWorkspaceSelectionStore(storage)
    store.reconcile(workspaces, null)
    store.select('ws-2')
    store.close('ws-1')
    assert.deepEqual(store.getSnapshot(), { ids: ['ws-2'], activeId: 'ws-2' })
    store.close('ws-2')
    store.reconcile(workspaces, 's-2')
    assert.deepEqual(store.getSnapshot(), { ids: [], activeId: null })
  }
})

test('resolveWorkspaceTargetSession prefers current session, then most recent non-blank session, then workspace open', () => {
  const ws = { workspaceId: 'ws-a', sessionIds: ['s-old', 's-blank', 's-recent', 's-archived'] }
  const sessionsById = {
    's-old': { id: 's-old', displayTitle: 'Older task', blank: false, updatedAt: 100 },
    's-blank': { id: 's-blank', displayTitle: 's-blank', blank: true, updatedAt: 500 },
    's-recent': { id: 's-recent', displayTitle: 'Latest work', blank: false, updatedAt: 300 },
    's-archived': { id: 's-archived', displayTitle: 'Archived', blank: false, updatedAt: 900 },
    's-other': { id: 's-other', displayTitle: 'Other workspace', blank: false, updatedAt: 1000 },
  }

  // Current active session wins when it belongs to this workspace and is not archived.
  assert.deepEqual(
    resolveWorkspaceTargetSession(ws, { archivedSessionIds: ['s-archived'], currentSessionId: 's-old', sessionsById }),
    { kind: 'session', sessionId: 's-old', title: 'Older task', current: true },
  )

  // Archived current session is rejected; picks most recent non-blank session instead of newer blank.
  assert.deepEqual(
    resolveWorkspaceTargetSession(ws, { archivedSessionIds: ['s-archived'], currentSessionId: 's-archived', sessionsById }),
    { kind: 'session', sessionId: 's-recent', title: 'Latest work', current: false },
  )

  // Current session in another workspace falls back to this workspace's most recent non-blank session.
  assert.deepEqual(
    resolveWorkspaceTargetSession(ws, { archivedSessionIds: ['s-archived'], currentSessionId: 's-other', sessionsById }),
    { kind: 'session', sessionId: 's-recent', title: 'Latest work', current: false },
  )

  // When only blank sessions remain, falls back to the blank session and omits opaque id titles.
  assert.deepEqual(
    resolveWorkspaceTargetSession({ workspaceId: 'ws-b', sessionIds: ['s-blank'] }, { sessionsById }),
    { kind: 'session', sessionId: 's-blank', title: null, current: false },
  )

  // Empty or fully archived workspace resolves to a workspace-level open.
  assert.deepEqual(
    resolveWorkspaceTargetSession({ workspaceId: 'ws-c', sessionIds: ['s-archived'] }, { archivedSessionIds: ['s-archived'], sessionsById }),
    { kind: 'workspace', workspaceId: 'ws-c' },
  )
  assert.deepEqual(
    resolveWorkspaceTargetSession({ workspaceId: 'ws-empty', sessionIds: [] }, { sessionsById }),
    { kind: 'workspace', workspaceId: 'ws-empty' },
  )
})

test('workbench jumps skip side, subagent and missing rows even when current or newest', () => {
  const sessionsById = {
    side: { origin: 'side', updatedAt: 500 },
    child: { origin: 'subagent', updatedAt: 400 },
    empty: undefined,
    draft: { blank: true, updatedAt: 300 },
    olderDraft: { blank: true, updatedAt: 200 },
    main: { origin: 'rewind', displayTitle: 'Main', updatedAt: 100 },
  }
  const jump = (ids: string[], currentSessionId?: string) => resolveWorkspaceTargetSession(
    { workspaceId: 'ws', sessionIds: ['side', 'child', 'missing', 'empty', ...ids] },
    { currentSessionId, sessionsById },
  )
  for (const current of ['side', 'child', 'missing', 'empty', undefined]) {
    assert.deepEqual(jump(['main', 'draft'], current), { kind: 'session', sessionId: 'main', title: 'Main', current: false })
  }
  assert.deepEqual(jump(['main', 'draft'], 'draft'), { kind: 'session', sessionId: 'draft', title: null, current: true })
  assert.deepEqual(jump(['olderDraft', 'draft']), { kind: 'session', sessionId: 'draft', title: null, current: false })
  assert.deepEqual(jump([]), { kind: 'workspace', workspaceId: 'ws' })
})

test('before the catalog arrives, workbench jumps keep the current session or follow unarchived host order', () => {
  const workspace = { workspaceId: 'ws', sessionIds: ['archived', 'first', 'second'] }
  for (const sessionsById of [undefined, null, {}]) {
    const options = { archivedSessionIds: ['archived'], sessionsById }
    assert.deepEqual(resolveWorkspaceTargetSession(workspace, options),
      { kind: 'session', sessionId: 'first', title: null, current: false })
    assert.deepEqual(resolveWorkspaceTargetSession(workspace, { ...options, currentSessionId: 'second' }),
      { kind: 'session', sessionId: 'second', title: null, current: true })
  }
})

test('scheduleSidebarVcsOpen opens synchronously when warm, retries when cold, and aborts on session change or cancel', () => {
  // Warm session opens on attempt 0.
  const openedWarm: string[] = []
  const cancelWarm = scheduleSidebarVcsOpen({
    mounted: { getSnapshot: () => 's-1' },
    openTab: kind => { openedWarm.push(kind) },
  }, 's-1', 'vcs')
  assert.deepEqual(openedWarm, ['vcs'])
  cancelWarm()

  // Cold session throws until React adopts the session surface on frame 2.
  const queue: Array<() => void> = []
  let attempts = 0
  const openedCold: string[] = []
  let mounted: string | undefined = 's-2'
  scheduleSidebarVcsOpen({
    mounted: { getSnapshot: () => mounted },
    openTab(kind) {
      attempts += 1
      if (attempts < 3) throw new Error('sidebarRight: no session surface is mounted')
      openedCold.push(kind)
    },
  }, 's-2', 'vcs', {
    maxAttempts: 5,
    schedule(fn) {
      queue.push(fn)
      return () => {
        const index = queue.indexOf(fn)
        if (index >= 0) queue.splice(index, 1)
      }
    },
  })
  assert.equal(attempts, 1)
  assert.equal(openedCold.length, 0)
  queue.shift()?.()
  assert.equal(attempts, 2)
  queue.shift()?.()
  assert.equal(attempts, 3)
  assert.deepEqual(openedCold, ['vcs'])
  assert.equal(queue.length, 0)

  // Switching to a different session aborts immediately via mounted subscription.
  const listeners = new Set<() => void>()
  const otherQueue: Array<() => void> = []
  let otherOpens = 0
  let currentMounted: string | undefined
  scheduleSidebarVcsOpen({
    mounted: {
      getSnapshot: () => currentMounted,
      subscribe(listener) {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    openTab() { otherOpens += 1 },
  }, 's-3', 'vcs', {
    maxAttempts: 10,
    schedule(fn) {
      otherQueue.push(fn)
      return () => {
        const index = otherQueue.indexOf(fn)
        if (index >= 0) otherQueue.splice(index, 1)
      }
    },
  })
  assert.equal(listeners.size, 1)
  currentMounted = 's-other'
  for (const listener of listeners) listener()
  assert.equal(listeners.size, 0, 'subscription cleaned up on abort')
  assert.equal(otherQueue.length, 0, 'pending retry cancelled on abort')
  assert.equal(otherOpens, 0)
})

test('workspaceActivityAt returns the latest positive session timestamp across workspace members and fallback session', () => {
  const workspace = { workspaceId: 'ws-1', title: 'Alpha', path: '/Users/dev/alpha', sessionIds: ['s-main', 's-side', 's-missing', 's-zero'] }
  const sessionsById = {
    's-main': { updatedAt: 1_000 },
    's-side': { updatedAt: 4_500 }, // side sessions and subagents still count as activity
    's-fallback': { updatedAt: 5_200 },
    's-zero': { updatedAt: 0 },
    's-neg': { updatedAt: -10 },
    's-nan': { updatedAt: Number.NaN },
    's-inf': { updatedAt: Number.POSITIVE_INFINITY },
  }
  assert.equal(workspaceActivityAt(workspace, null, sessionsById), 4_500)
  assert.equal(workspaceActivityAt(workspace, 's-fallback', sessionsById), 5_200)
  assert.equal(workspaceActivityAt(null, 's-main', sessionsById), 1_000)

  // Paired negative/empty cases.
  assert.equal(workspaceActivityAt(workspace, 's-fallback', null), null)
  assert.equal(workspaceActivityAt({ ...workspace, sessionIds: [] }, null, sessionsById), null)
  assert.equal(workspaceActivityAt({ ...workspace, sessionIds: [] }, '', sessionsById), null)
  assert.equal(workspaceActivityAt({ ...workspace, sessionIds: ['s-zero', 's-neg', 's-nan', 's-inf', 's-missing'] }, null, sessionsById), null)
})
