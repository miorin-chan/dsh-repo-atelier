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
import type { WorkspaceSelectionStore } from './workbench.js'

/** Command identity shown in Settings > Shortcuts. */
export const SHORTCUT_ID = 'vcs.view.toggle'

/** Commands for the overview column, tiled layout, and global workbench; they start unbound. */
export const OVERVIEW_SHORTCUT_ID = 'vcs.view.overview'
export const TILE_SHORTCUT_ID = 'vcs.view.tile'
export const WORKBENCH_SHORTCUT_ID = 'vcs.workbench.toggle'

// Desktop routes page.close to the sidebar or the native window before DOM
// delivery. Use the Web close chord for a distinct, editable Desktop command.
const CLOSE_TAB_ID = 'vcs.workbench.closeTab' as ShortcutCommandId
const CLOSE_TAB_BINDING: ShortcutBinding = { code: 'KeyW', modifiers: ['primary', 'alt'] }

/** Show the same effective binding the host will dispatch, including user overrides. */
export function workspaceCloseBinding(shortcuts?: Shortcuts): ShortcutCatalogEntry | undefined {
  const id = shortcuts?.runtime === 'web' ? 'page.close' : CLOSE_TAB_ID
  return shortcuts?.catalog?.getSnapshot().find((row: ShortcutCatalogEntry) => row.id === id && row.aria !== undefined)
}

/** Only the focused, currently mounted workbench can close its selected tab. */
export function registerWorkspaceClose(
  shortcuts: Shortcuts,
  selection: WorkspaceSelectionStore,
  isActive: () => boolean,
  label: () => string,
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
    return {
      status: 'handled',
      run() {
        if (!shell.isConnected || !isActive() || selection.getSnapshot() !== tabs) return
        if (tabs.choosing) selection.cancelChooser()
        else selection.close(id)
      },
    }
  }

  if (shortcuts.runtime === 'web') {
    // Web arbitrates local input before the global sidebar resolver. Decline
    // every event except the enabled, single-key page.close combination.
    return shortcuts.observeFixedInput(input => {
      if (input.type !== 'keydown') return
      const { gesture } = input
      if (gesture.composing || gesture.defaultPrevented || gesture.secondCode !== undefined) return
      if (!gesture.control && !gesture.alt && !gesture.meta && !gesture.shift) return
      const binding = workspaceCloseBinding(shortcuts)?.binding
      if (!binding || binding.secondCode !== undefined || binding.code !== gesture.code) return
      const modifiers = ['alt', 'control', 'meta', 'shift'] as const
      if (modifiers.some(key => gesture[key] !== binding.modifiers.includes(key))) return
      const action = resolve(input.context)
      if (action.status !== 'handled') return
      input.consume()
      if (!gesture.repeat) action.run()
    })
  }

  const command: ShortcutCommand = {
    id: CLOSE_TAB_ID, label, aliases: ['vcs', 'close workspace tab'],
    defaults: {
      'desktop:macos': CLOSE_TAB_BINDING,
      'desktop:windows': CLOSE_TAB_BINDING,
      'desktop:linux': CLOSE_TAB_BINDING,
    },
    regions: ['page', 'editable'], modals: [], resolve,
  }
  try {
    return shortcuts.register(command)
  } catch {
    // Another plugin may already own the default. Keep the command rebindable.
    try {
      return shortcuts.register({ ...command, defaults: {} })
    } catch (error) {
      console.warn(`dsh-repo-atelier: ${CLOSE_TAB_ID} could not be registered`, error)
      return () => {}
    }
  }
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
