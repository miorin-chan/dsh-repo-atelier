import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createWorkbenchPreference,
  createWorkspaceSelectionStore,
  filterWorkspaces,
  loadLastWorkspaceId,
  PACKAGE_NAME,
  resolveActiveWorkspace,
  resolveSessionWorkspaceId,
  resolveWorkspaceTargetSession,
  saveLastWorkspaceId,
  scheduleSidebarVcsOpen,
  shortenWorkspacePath,
  WORKBENCH_ENABLED_STORAGE_KEY,
  WORKBENCH_PANEL_ID,
  WORKBENCH_PANEL_ORDER,
  WORKBENCH_WORKSPACE_STORAGE_KEY,
  workspaceDisplayName,
  workspaceScopeId,
} from '../lib/client/workbench.js'

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value) },
    map,
  }
}

test('workbench constants and scope encoding stay stable', () => {
  assert.equal(WORKBENCH_PANEL_ID, 'dsh-repo-atelier-workbench')
  assert.equal(WORKBENCH_PANEL_ORDER, 21)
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

test('resolveActiveWorkspace prefers saved id, then current session workspace, then first item', () => {
  const items = [
    { workspaceId: 'ws-1', title: 'Alpha', path: '/Users/dev/alpha', sessionIds: ['s-1'] },
    { workspaceId: 'ws-2', title: 'Beta', path: '/Users/dev/beta', sessionIds: ['s-2', 's-3'] },
    { workspaceId: 'ws-3', title: 'Gamma', path: '/Users/dev/gamma', sessionIds: [] },
  ]

  assert.equal(resolveSessionWorkspaceId(items, 's-3'), 'ws-2')
  assert.equal(resolveSessionWorkspaceId(items, 's-unknown'), null)
  assert.equal(resolveSessionWorkspaceId(items, null), null)

  // Explicit saved preference wins over active session.
  assert.equal(resolveActiveWorkspace(items, { preferredId: 'ws-3', sessionId: 's-2' })?.workspaceId, 'ws-3')
  // Removed preference falls back to active session workspace.
  assert.equal(resolveActiveWorkspace(items, { preferredId: 'ws-gone', sessionId: 's-2' })?.workspaceId, 'ws-2')
  // No matching session falls back to the first workspace in registry order.
  assert.equal(resolveActiveWorkspace(items, { preferredId: null, sessionId: 's-other' })?.workspaceId, 'ws-1')
  // Empty list yields null.
  assert.equal(resolveActiveWorkspace([], { preferredId: 'ws-1', sessionId: 's-1' }), null)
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

test('createWorkspaceSelectionStore loads, persists, ignores empty ids, and notifies on change only', () => {
  const storage = memoryStorage({ [WORKBENCH_WORKSPACE_STORAGE_KEY]: 'ws-1' })
  const store = createWorkspaceSelectionStore(storage)
  assert.equal(store.getSnapshot(), 'ws-1')

  let notifications = 0
  const unsub = store.subscribe(() => { notifications += 1 })
  store.select('ws-1')
  store.select('')
  assert.equal(notifications, 0)

  store.select('ws-2')
  assert.equal(store.getSnapshot(), 'ws-2')
  assert.equal(storage.map.get(WORKBENCH_WORKSPACE_STORAGE_KEY), 'ws-2')
  assert.equal(notifications, 1)

  unsub()
  store.select('ws-3')
  assert.equal(notifications, 1)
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

  // Before the session catalog arrives, falls back to Host session order without dropping candidates.
  assert.deepEqual(
    resolveWorkspaceTargetSession({ workspaceId: 'ws-d', sessionIds: ['s-first', 's-second'] }, { archivedSessionIds: ['s-first'] }),
    { kind: 'session', sessionId: 's-second', title: null, current: false },
  )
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
