import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createWorkbenchPreference,
  filterWorkspaces,
  loadLastWorkspaceId,
  PACKAGE_NAME,
  resolveActiveWorkspace,
  resolveSessionWorkspaceId,
  saveLastWorkspaceId,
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
