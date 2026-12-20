/**
 * Application-wide shortcut state for the VCS panel.
 *
 * DSH's shortcut registry handles key delivery, per-device defaults, conflict
 * checks, and the Settings > Shortcuts editor; this module owns the command
 * identity and the Session the command acts on. It is deliberately free of
 * React and DSH imports so the rules stay unit-testable.
 */

import type { ShortcutBinding, ShortcutProfile } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import type {
  ShortcutCatalogEntry, ShortcutCommand, ShortcutCommandId, ShortcutContext, Shortcuts,
} from '@deepseek-ai/dsh-client-shortcuts/client'
import type { WorkspaceSelectionStore, WorkspaceTabs } from './workbench.js'

/** Command identity shown in Settings > Shortcuts. */
export const SHORTCUT_ID = 'vcs.view.toggle'

/** Commands for the overview column, tiled layout, and global workbench; they start unbound. */
export const OVERVIEW_SHORTCUT_ID = 'vcs.view.overview'
export const TILE_SHORTCUT_ID = 'vcs.view.tile'
export const WORKBENCH_SHORTCUT_ID = 'vcs.workbench.toggle'

/**
 * A host page command that DSH routes only to dialogs and Sidebar tabs, so the
 * `main` workbench mirrors it. Web arbitrates local input before that routing,
 * so the workbench follows the host command's effective binding there. Desktop
 * dispatches the host binding natively before the DOM and rejects overlapping
 * defaults, so the workbench registers a distinct, editable command whose
 * default is the host command's Web chord.
 */
interface WorkbenchPageCommand {
  /** The host command, such as `page.close`. */
  readonly page: ShortcutCommandId
  /** The Desktop command shown in Settings > Shortcuts. */
  readonly id: ShortcutCommandId
  readonly binding: ShortcutBinding
  readonly aliases: readonly string[]
  /** The action on the active tab, or null when that tab offers none. */
  act(tabs: WorkspaceTabs, id: string): (() => void) | null
}

const CLOSE_TAB: Omit<WorkbenchPageCommand, 'act'> = {
  page: 'page.close' as ShortcutCommandId,
  id: 'vcs.workbench.closeTab' as ShortcutCommandId,
  binding: { code: 'KeyW', modifiers: ['primary', 'alt'] },
  aliases: ['vcs', 'close workspace tab'],
}

const REFRESH: Omit<WorkbenchPageCommand, 'act'> = {
  page: 'page.refresh' as ShortcutCommandId,
  id: 'vcs.workbench.refresh' as ShortcutCommandId,
  binding: { code: 'KeyR', modifiers: ['primary', 'alt'] },
  aliases: ['vcs', 'refresh', 'reload'],
}

/** A command's effective single-combination binding, including user overrides; the catalog leaves `aria` unset otherwise. */
function enabledBinding(shortcuts: Shortcuts | undefined, id: ShortcutCommandId) {
  return shortcuts?.catalog?.getSnapshot().find((row: ShortcutCatalogEntry) => row.id === id && row.aria !== undefined)
}

/** The binding the host will dispatch to the workbench. */
function workbenchBinding(shortcuts: Shortcuts | undefined, command: Omit<WorkbenchPageCommand, 'act'>) {
  return enabledBinding(shortcuts, shortcuts?.runtime === 'web' ? command.page : command.id)
}

/** Show the effective close binding on the workbench's tab close button. */
export function workspaceCloseBinding(shortcuts?: Shortcuts): ShortcutCatalogEntry | undefined {
  return workbenchBinding(shortcuts, CLOSE_TAB)
}

/** Show the effective refresh binding on the workbench panel's History menu. */
export function workspaceRefreshBinding(shortcuts?: Shortcuts): ShortcutCatalogEntry | undefined {
  return workbenchBinding(shortcuts, REFRESH)
}

/** Show the host page refresh binding, which DSH routes to Sidebar tabs, on the Sidebar panel's History menu. */
export function sidebarRefreshBinding(shortcuts?: Shortcuts): ShortcutCatalogEntry | undefined {
  return enabledBinding(shortcuts, REFRESH.page)
}

/** Only the focused, currently mounted workbench receives its page command. */
function registerWorkbenchPageCommand(
  shortcuts: Shortcuts,
  selection: WorkspaceSelectionStore,
  isActive: () => boolean,
  label: () => string,
  command: WorkbenchPageCommand,
): () => void {
  const resolve = ({ target, modal, region, source }: ShortcutContext): ReturnType<ShortcutCommand['resolve']> => {
    if (modal !== null || region === 'terminal' || (source !== undefined && source !== 'keyboard') || !isActive()) {
      return { status: 'pass' }
    }
    const tabs = selection.getSnapshot()
    const id = tabs?.activeId
    const shell = target?.closest<HTMLElement>('[data-vcs-workbench]')
    if (!id || !shell?.isConnected || shell.dataset.vcsWorkbench !== id
      || (shell.dataset.vcsChoosing !== undefined) !== !!tabs.choosing) return { status: 'pass' }
    const action = command.act(tabs, id)
    if (action === null) return { status: 'pass' }
    return {
      status: 'handled',
      run() {
        if (shell.isConnected && isActive() && selection.getSnapshot() === tabs) action()
      },
    }
  }

  if (shortcuts.runtime === 'web') {
    // Decline every event except the enabled, single-key host combination.
    return shortcuts.observeFixedInput(input => {
      if (input.type !== 'keydown') return
      const { gesture } = input
      if (gesture.composing || gesture.defaultPrevented || gesture.secondCode !== undefined) return
      if (!gesture.control && !gesture.alt && !gesture.meta && !gesture.shift) return
      const binding = workbenchBinding(shortcuts, command)?.binding
      if (!binding || binding.secondCode !== undefined || binding.code !== gesture.code) return
      const modifiers = ['alt', 'control', 'meta', 'shift'] as const
      if (modifiers.some(key => gesture[key] !== binding.modifiers.includes(key))) return
      const action = resolve(input.context)
      if (action.status !== 'handled') return
      input.consume()
      if (!gesture.repeat) action.run()
    })
  }

  const registration: ShortcutCommand = {
    id: command.id, label, aliases: command.aliases,
    defaults: {
      'desktop:macos': command.binding,
      'desktop:windows': command.binding,
      'desktop:linux': command.binding,
    },
    regions: ['page', 'editable'], modals: [], resolve,
  }
  try {
    return shortcuts.register(registration)
  } catch {
    // Another plugin may already own the default. Keep the command rebindable.
    try {
      return shortcuts.register({ ...registration, defaults: {} })
    } catch (error) {
      console.warn(`dsh-repo-atelier: ${command.id} could not be registered`, error)
      return () => {}
    }
  }
}

/** Close the active workspace tab, or cancel the chooser that replaced it. */
export function registerWorkspaceClose(
  shortcuts: Shortcuts,
  selection: WorkspaceSelectionStore,
  isActive: () => boolean,
  label: () => string,
): () => void {
  return registerWorkbenchPageCommand(shortcuts, selection, isActive, label, {
    ...CLOSE_TAB,
    act: (tabs, id) => () => {
      if (tabs.choosing) selection.cancelChooser()
      else selection.close(id)
    },
  })
}

/** Refresh the active workspace tab's panel; the chooser has no panel to refresh. */
export function registerWorkspaceRefresh(
  shortcuts: Shortcuts,
  selection: WorkspaceSelectionStore,
  isActive: () => boolean,
  label: () => string,
  refresh: (workspaceId: string) => void,
): () => void {
  return registerWorkbenchPageCommand(shortcuts, selection, isActive, label, {
    ...REFRESH,
    act: (tabs, id) => tabs.choosing ? null : () => { refresh(id) },
  })
}

/**
 * Per-profile defaults: Command+Shift+G on macOS and Control+Shift+G
 * elsewhere. Linux Web is omitted because DSH's Web binding policy rejects
 * this combination; there the command starts unbound and the user can pick a
 * key in Settings > Shortcuts.
 */
export const SHORTCUT_DEFAULTS: Readonly<Partial<Record<ShortcutProfile, ShortcutBinding>>> = Object.freeze({
  'desktop:macos': { code: 'KeyG', modifiers: ['primary', 'shift'] },
  'desktop:windows': { code: 'KeyG', modifiers: ['primary', 'shift'] },
  'desktop:linux': { code: 'KeyG', modifiers: ['primary', 'shift'] },
  'web:macos': { code: 'KeyG', modifiers: ['primary', 'shift'] },
  'web:windows': { code: 'KeyG', modifiers: ['primary', 'shift'] },
})

/** One row of DSH's runtime Session list, as this plugin reads it. */
export interface SessionListRow {
  id?: string
  title?: string
  displayTitle?: string
  blank?: boolean
  updatedAt?: number
  /** The views that keep the Session resident; a resident main view is the open panel. */
  retainedBy?: {
    mainView?: number
  }
}

/**
 * DSH's runtime Session list snapshot, as this command reads it.
 *
 * Internal shape, verified against DSH 0.2.2-rc.5: the sidebar and the
 * Workspace shortcuts read the same retention counters.
 */
export interface SessionListSnapshot {
  byId?: Record<string, SessionListRow | undefined> | null
}

/**
 * Pick the Session whose main view is resident. DSH's runtime Session list
 * records view retention; the same rule is used by the Workspace shortcuts to
 * resolve "the current Session".
 */
export function mainSessionId(snapshot: SessionListSnapshot | undefined): string | null {
  const rows = snapshot?.byId
  if (rows === null || rows === undefined || typeof rows !== 'object') return null
  for (const row of Object.values(rows)) {
    if (row === undefined) continue
    if ((row.retainedBy?.mainView ?? 0) > 0 && typeof row.id === 'string' && row.id !== '') return row.id
  }
  return null
}
