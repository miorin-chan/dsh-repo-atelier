import test from 'node:test'
import assert from 'node:assert/strict'

import { normalizeBinding, parseShortcutDefinitions, presentBinding } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import {
  SHORTCUT_DEFAULTS, SHORTCUT_ID, mainSessionId, registerWorkspaceClose, registerWorkspaceRefresh, sidebarRefreshBinding,
  workspaceCloseBinding, workspaceRefreshBinding,
} from '../lib/client/shortcuts.js'
import { createWorkspaceSelectionStore } from '../lib/client/workbench.js'

test('the shortcut has one identity and platform-primary defaults', () => {
  assert.equal(SHORTCUT_ID, 'vcs.view.toggle')
  assert.deepEqual(Object.keys(SHORTCUT_DEFAULTS).sort(), [
    'desktop:linux', 'desktop:macos', 'desktop:windows', 'web:macos', 'web:windows',
  ])
  for (const binding of Object.values(SHORTCUT_DEFAULTS)) {
    assert.deepEqual(binding, { code: 'KeyG', modifiers: ['primary', 'shift'] })
  }
  // DSH's Web policy rejects Mod+Shift on Linux; the command starts unbound there.
  assert.equal(SHORTCUT_DEFAULTS['web:linux'], undefined)
})

test('mainSessionId selects the Session retained by the main view', () => {
  assert.equal(mainSessionId({
    byId: {
      a: { id: 'a', retainedBy: { mainView: 0 } },
      b: { id: 'b', retainedBy: { mainView: 1 } },
    },
  }), 'b')
  assert.equal(mainSessionId({ byId: { a: { id: 'a' } } }), null)
  assert.equal(mainSessionId({}), null)
  assert.equal(mainSessionId(undefined), null)
})

function closeFixture() {
  const store = createWorkspaceSelectionStore(null)
  store.select('alpha')
  store.select('beta')
  const shell = { isConnected: true, dataset: { vcsWorkbench: 'beta' } }
  const target = { closest: selector => selector === '[data-vcs-workbench]' ? shell : null }
  return { store, shell, context: { modal: null, region: 'page', target } }
}

test('Desktop registers a distinct, editable close shortcut and captures only the focused live tab', () => {
  const { store, shell, context } = closeFixture()
  let command, enabled = true
  const dispose = registerWorkspaceClose({ runtime: 'desktop', register(value) {
    command = value
    return () => { command = undefined }
  } }, store, () => enabled, () => 'Close workspace tab')
  assert.equal(command.id, 'vcs.workbench.closeTab')
  assert.equal(command.label(), 'Close workspace tab')
  const native = { code: 'KeyW', modifiers: ['primary'] }
  const web = { code: 'KeyW', modifiers: ['primary', 'alt'] }
  assert.deepEqual(command.defaults, { 'desktop:macos': web, 'desktop:windows': web, 'desktop:linux': web })
  parseShortcutDefinitions([
    { id: 'page.close', defaults: { 'desktop:macos': native, 'desktop:windows': native, 'desktop:linux': native,
      'web:macos': web, 'web:windows': web } },
    { id: command.id, defaults: command.defaults },
  ])
  for (const change of [{ modal: 'other' }, { modal: 'platform' }, { region: 'terminal' }, { source: 'menu' },
    { source: 'webview' }, { source: 'iframe' }, { target: null }, { target: { closest: () => null } }]) {
    assert.equal(command.resolve({ ...context, ...change }).status, 'pass')
  }
  enabled = false
  assert.equal(command.resolve(context).status, 'pass')
  enabled = true
  const stale = command.resolve(context)
  store.select('alpha')
  stale.run()
  assert.deepEqual(store.getSnapshot().ids, ['alpha', 'beta'])
  assert.equal(command.resolve(context).status, 'pass', 'the UI still shows beta')
  shell.dataset.vcsWorkbench = 'alpha'
  const detached = command.resolve(context)
  shell.isConnected = false
  detached.run()
  assert.equal(command.resolve(context).status, 'pass')
  assert.equal(store.getSnapshot().activeId, 'alpha')
  shell.isConnected = true
  command.resolve({ ...context, region: 'editable', source: 'keyboard' }).run()
  assert.deepEqual(store.getSnapshot(), { ids: ['beta'], activeId: 'beta' })
  shell.dataset.vcsWorkbench = 'beta'
  store.openChooser()
  assert.equal(command.resolve(context).status, 'pass', 'the chooser has not mounted yet')
  shell.dataset.vcsChoosing = ''
  command.resolve({ ...context, region: 'editable' }).run()
  assert.deepEqual(store.getSnapshot(), { ids: ['beta'], activeId: 'beta' })
  assert.equal(command.resolve(context).status, 'pass', 'the stale chooser cannot close the return tab')
  delete shell.dataset.vcsChoosing
  command.resolve(context).run()
  assert.deepEqual(store.getSnapshot().ids, [])
  assert.equal(command.resolve(context).status, 'pass')
  dispose()
  assert.equal(command, undefined)
})

test('a conflicting Desktop default leaves a command that can be rebound in Settings', () => {
  const attempts = []
  registerWorkspaceClose({ runtime: 'desktop', register(command) {
    attempts.push(command)
    if (Object.keys(command.defaults).length) throw new Error('Conflicting or reserved shortcut default')
    return () => {}
  } }, createWorkspaceSelectionStore(null), () => true, () => 'Close tab')
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[1], { ...attempts[0], defaults: {} })
})

test('Web follows the effective page.close keyboard setting without stealing input or repeating closes', () => {
  const { store, shell, context } = closeFixture()
  const entry = (code = 'KeyW') => {
    const binding = normalizeBinding({ code, modifiers: ['primary', 'alt'] }, 'macos')
    return { id: 'page.close', binding, ...presentBinding(binding, 'macos') }
  }
  let listener, catalog = [entry()]
  const shortcuts = {
    runtime: 'web', catalog: { getSnapshot: () => catalog },
    observeFixedInput(fn) { listener = fn; return () => { listener = undefined } },
  }
  const dispose = registerWorkspaceClose(shortcuts, store, () => true, () => '')
  assert.deepEqual(workspaceCloseBinding(shortcuts).keys, ['⌥', '⌘', 'W'])
  const press = (changes = {}, owner = context) => {
    let consumed = false
    const gesture = { code: 'KeyW', meta: true, alt: true, control: false, shift: false, ...changes }
    listener({ type: 'keydown', context: owner, gesture, consume() { consumed = true } })
    return consumed
  }
  listener({ type: 'reset' })
  for (const changes of [{ meta: false }, { alt: false }, { shift: true }, { control: true },
    { composing: true }, { defaultPrevented: true }, { secondCode: 'KeyQ' }, { code: 'KeyA' }]) {
    assert.equal(press(changes), false)
  }
  assert.equal(press({}, { ...context, modal: 'other' }), false)
  assert.equal(press({}, { ...context, target: null }), false)
  assert.equal(press({ repeat: true }), true)
  for (const disabled of [[], [{ ...entry(), aria: undefined }], [{ ...entry(), id: 'some.other' }]]) {
    catalog = disabled
    assert.equal(workspaceCloseBinding(shortcuts), undefined)
    assert.equal(press(), false)
  }
  assert.deepEqual(store.getSnapshot().ids, ['alpha', 'beta'])
  catalog = [entry('KeyY')]
  assert.equal(press(), false)
  store.openChooser()
  shell.dataset.vcsChoosing = ''
  assert.equal(press({ code: 'KeyY' }), true)
  assert.deepEqual(store.getSnapshot(), { ids: ['alpha', 'beta'], activeId: 'beta' })
  delete shell.dataset.vcsChoosing
  assert.equal(press({ code: 'KeyY' }), true)
  assert.deepEqual(store.getSnapshot().ids, ['alpha'])
  shell.dataset.vcsWorkbench = 'alpha'
  assert.equal(press({ code: 'KeyY' }), true)
  assert.equal(press({ code: 'KeyY' }), false)
  assert.deepEqual(store.getSnapshot().ids, [])
  dispose()
  assert.equal(listener, undefined)
})

test('Desktop registers a distinct refresh shortcut that refreshes only the focused live tab', () => {
  const { store, shell, context } = closeFixture()
  const refreshed = []
  let command, enabled = true
  const dispose = registerWorkspaceRefresh({ runtime: 'desktop', register(value) {
    command = value
    return () => { command = undefined }
  } }, store, () => enabled, () => 'Refresh workspace tab', id => { refreshed.push(id) })
  assert.equal(command.id, 'vcs.workbench.refresh')
  assert.equal(command.label(), 'Refresh workspace tab')
  // page.refresh owns Mod+R on Desktop and Mod+Alt+R on Windows Web; macOS Web leaves it unbound.
  const native = { code: 'KeyR', modifiers: ['primary'] }
  const web = { code: 'KeyR', modifiers: ['primary', 'alt'] }
  assert.deepEqual(command.defaults, { 'desktop:macos': web, 'desktop:windows': web, 'desktop:linux': web })
  parseShortcutDefinitions([
    { id: 'page.refresh', defaults: { 'desktop:macos': native, 'desktop:windows': native, 'desktop:linux': native,
      'web:windows': web } },
    { id: 'page.close', defaults: { 'desktop:macos': { code: 'KeyW', modifiers: ['primary'] } } },
    { id: 'vcs.workbench.closeTab', defaults: { 'desktop:macos': { code: 'KeyW', modifiers: ['primary', 'alt'] } } },
    { id: command.id, defaults: command.defaults },
  ])
  for (const change of [{ modal: 'other' }, { region: 'terminal' }, { source: 'menu' }, { source: 'webview' },
    { target: null }, { target: { closest: () => null } }]) {
    assert.equal(command.resolve({ ...context, ...change }).status, 'pass')
  }
  enabled = false
  assert.equal(command.resolve(context).status, 'pass')
  enabled = true
  const stale = command.resolve(context)
  store.select('alpha')
  stale.run()
  assert.deepEqual(refreshed, [], 'a tab switch drops the pending refresh')
  assert.equal(command.resolve(context).status, 'pass', 'the UI still shows beta')
  shell.dataset.vcsWorkbench = 'alpha'
  const detached = command.resolve(context)
  shell.isConnected = false
  detached.run()
  assert.deepEqual(refreshed, [])
  shell.isConnected = true
  command.resolve({ ...context, region: 'editable', source: 'keyboard' }).run()
  assert.deepEqual(refreshed, ['alpha'])
  assert.deepEqual(store.getSnapshot(), { ids: ['alpha', 'beta'], activeId: 'alpha' }, 'refresh leaves the tabs alone')
  store.openChooser()
  shell.dataset.vcsChoosing = ''
  assert.equal(command.resolve(context).status, 'pass', 'the chooser has no panel to refresh')
  dispose()
  assert.equal(command, undefined)
})

test('a conflicting Desktop refresh default leaves a command that can be rebound in Settings', () => {
  const attempts = []
  registerWorkspaceRefresh({ runtime: 'desktop', register(command) {
    attempts.push(command)
    if (Object.keys(command.defaults).length) throw new Error('Conflicting or reserved shortcut default')
    return () => {}
  } }, createWorkspaceSelectionStore(null), () => true, () => 'Refresh', () => {})
  assert.equal(attempts.length, 2)
  assert.deepEqual(attempts[1], { ...attempts[0], defaults: {} })
})

test('Web refreshes on the effective page.refresh key and leaves it to the host elsewhere', () => {
  const { store, shell, context } = closeFixture()
  const refreshed = []
  const entry = (id = 'page.refresh') => {
    const binding = normalizeBinding({ code: 'KeyR', modifiers: ['primary', 'alt'] }, 'macos')
    return { id, binding, ...presentBinding(binding, 'macos') }
  }
  // macOS Web starts page.refresh unbound; this is a user binding.
  let listener, catalog = [entry()]
  const shortcuts = {
    runtime: 'web', catalog: { getSnapshot: () => catalog },
    observeFixedInput(fn) { listener = fn; return () => { listener = undefined } },
  }
  const dispose = registerWorkspaceRefresh(shortcuts, store, () => true, () => '', id => { refreshed.push(id) })
  const press = (changes = {}, owner = context) => {
    let consumed = false
    const gesture = { code: 'KeyR', meta: true, alt: true, control: false, shift: false, ...changes }
    listener({ type: 'keydown', context: owner, gesture, consume() { consumed = true } })
    return consumed
  }
  for (const changes of [{ alt: false }, { shift: true }, { composing: true }, { defaultPrevented: true }, { code: 'KeyW' }]) {
    assert.equal(press(changes), false)
  }
  assert.equal(press({}, { ...context, target: { closest: () => null } }), false, 'the right sidebar keeps its own binding')
  assert.equal(press(), true)
  assert.equal(press({ repeat: true }), true)
  assert.deepEqual(refreshed, ['beta'], 'a held key refreshes once')
  for (const disabled of [[], [{ ...entry(), aria: undefined }], [entry('vcs.workbench.refresh')]]) {
    catalog = disabled
    assert.equal(press(), false)
  }
  catalog = [entry()]
  store.openChooser()
  shell.dataset.vcsChoosing = ''
  assert.equal(press(), false, 'the chooser lets the host report that nothing refreshes')
  assert.deepEqual(refreshed, ['beta'])
  dispose()
  assert.equal(listener, undefined)
})

test('each History menu names the refresh key its surface receives', () => {
  const entry = (id, code, modifiers, platform = 'macos') => {
    const binding = normalizeBinding({ code, modifiers }, platform)
    return { id, binding, ...presentBinding(binding, platform) }
  }
  let catalog = [
    entry('page.refresh', 'KeyR', ['primary']),
    entry('vcs.workbench.refresh', 'KeyR', ['primary', 'alt']),
  ]
  const host = runtime => ({ runtime, catalog: { getSnapshot: () => catalog } })
  // Desktop dispatches the host's ⌘R to Sidebar tabs and the workbench's own command to the workbench.
  assert.deepEqual(workspaceRefreshBinding(host('desktop'))?.keys, ['⌥', '⌘', 'R'])
  assert.equal(workspaceRefreshBinding(host('desktop'))?.aria, 'Alt+Meta+R')
  assert.deepEqual(sidebarRefreshBinding(host('desktop'))?.keys, ['⌘', 'R'])
  // Web follows page.refresh on both surfaces.
  assert.deepEqual(workspaceRefreshBinding(host('web'))?.keys, ['⌘', 'R'])
  assert.deepEqual(sidebarRefreshBinding(host('web'))?.keys, ['⌘', 'R'])
  catalog = [entry('page.refresh', 'KeyR', ['primary', 'alt'], 'windows')]
  assert.deepEqual(sidebarRefreshBinding(host('web'))?.keys, ['Ctrl', '+', 'Alt', '+', 'R'])

  // Unbound, disabled, or missing commands name no key, and neither does a host without shortcuts.
  for (const rows of [[], [{ ...entry('page.refresh', 'KeyR', ['primary']), aria: undefined }],
    [entry('vcs.workbench.closeTab', 'KeyW', ['primary', 'alt'])]]) {
    catalog = rows
    assert.equal(sidebarRefreshBinding(host('web')), undefined)
    assert.equal(workspaceRefreshBinding(host('web')), undefined)
  }
  catalog = [entry('page.refresh', 'KeyR', ['primary'])]
  assert.equal(workspaceRefreshBinding(host('desktop')), undefined, 'the workbench never names the host key it cannot receive')
  assert.equal(sidebarRefreshBinding(undefined), undefined)
  assert.equal(workspaceRefreshBinding(undefined), undefined)
})
