/**
 * Global VCS workbench UI: the navigation icon, workspace tabs above Repo
 * Atelier's columns, the main panel page, and the plugin settings switch.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentType, FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import type { ShortcutCatalogEntry } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import { KnobRow, KnobsPanel } from '@miorin/dsh-plugin-knobs-ui'
import { RepoAtelier, Tooltip, ViewErrorBoundary } from '@miorin/repo-atelier/react'

import { scriptRuns } from './script-runs.js'
import { GitBranchIcon } from './TurnTail.jsx'
import {
  filterWorkspaces,
  PACKAGE_NAME,
  resolveSessionWorkspaceId,
  resolveWorkspaceTabs,
  resolveWorkspaceTargetSession,
  shortenWorkspacePath,
  workspaceChoiceRanks,
  workspaceDisplayName,
  workspaceScopeId,
  workspaceTabLabel,
} from './workbench.js'
import type {
  WorkbenchPreference,
  WorkbenchSessionSummary,
  WorkbenchSessionTarget,
  WorkbenchWorkspaceItem,
  WorkspaceSelectionStore,
  WorkspacesSnapshot,
} from './workbench.js'

/** Width budget used when clamping the floating Workspace menu inside the viewport. */
const MENU_WIDTH = 280
const MENU_MARGIN = 8
const MENU_GAP = 6
/** Show the filter input once the Workspace list grows past a glanceable menu. */
const SEARCH_THRESHOLD = 6

/** Minimal props of DSH's native Switch primitive when available from the host module table. */
export interface HostSwitchProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: string
  disabled?: boolean
}

/** Snapshot selector hook matching DSH's `useWorkspaces` standard prop. */
export type UseWorkspacesHook = <Selected>(selector: (snapshot: WorkspacesSnapshot) => Selected) => Selected

/** Left-sidebar panel icon matching DSH's built-in Code review quiet monochrome style. */
export function WorkbenchNavIcon({ size }: { size?: number }) {
  return <GitBranchIcon size={size ?? 16} />
}

/** Use the host's sprite when available, with standalone fallbacks for older shells. */
export type WorkspaceIcons = Partial<Pick<typeof import('@deepseek-ai/dsh-client-ui-primitives'),
  'IconPlusOutlineMedium' | 'IconCloseOutlineMedium' | 'IconFolderCloseRegular' | 'IconCheckOutlineMedium'>>

function FolderGlyph() {
  return (
    <svg className="vcs-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M2.25 4.25A1.25 1.25 0 0 1 3.5 3h2.6a1.25 1.25 0 0 1 .88.37l.9 1.01c.24.27.58.42.94.42h3.68a1.25 1.25 0 0 1 1.25 1.25v5.7A1.25 1.25 0 0 1 12.5 13h-9a1.25 1.25 0 0 1-1.25-1.25v-7.5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** 12px check mark for the selected Workspace row. */
function CheckGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 6.25 4.9 8.65 9.5 3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Popout glyph for ascending from the right Sidebar tab into the full-width global workbench. */
function OpenInWorkbenchGlyph() {
  return (
    <svg className="vcs-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M7 3H4.5A1.5 1.5 0 0 0 3 4.5v7A1.5 1.5 0 0 0 4.5 13h7a1.5 1.5 0 0 0 1.5-1.5V9"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M9.5 3H13v3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13 3 7.5 8.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Right-sidebar dock glyph for returning from the global workbench to a Session's right Sidebar tab. */
function OpenInSessionGlyph() {
  return (
    <svg className="vcs-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <rect
        x="2.25"
        y="2.75"
        width="11.5"
        height="10.5"
        rx="1.75"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path d="M10 2.75v10.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M4.75 8h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M6.5 6.35 8.15 8 6.5 9.65" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export interface OpenInWorkbenchButtonProps {
  workspaceName: string
  onClick: () => void
  t: Translate
}

/** Top-bar trailing icon button inside the right Sidebar tab that hands off into the global workbench. */
export function OpenInWorkbenchButton({ workspaceName, onClick, t }: OpenInWorkbenchButtonProps) {
  const label = t('workbench.openInWorkbench')
  return (
    <Tooltip label={t('workbench.openInWorkbenchTitle', { name: workspaceName })} side="bottom" align="end" delayMs={250} maxWidth={320}>
      <button
        type="button"
        className="vcs-icon-button vcs-workbench-jump"
        aria-label={label}
        onMouseDown={event => { event.stopPropagation() }}
        onClick={event => {
          event.stopPropagation()
          onClick()
        }}
      >
        <OpenInWorkbenchGlyph />
      </button>
    </Tooltip>
  )
}

export interface OpenInSessionButtonProps {
  target: WorkbenchSessionTarget
  onClick: () => void
  t: Translate
}

/** Top-bar trailing icon button inside the global workbench that jumps back to a Workspace Session's right Sidebar. */
export function OpenInSessionButton({ target, onClick, t }: OpenInSessionButtonProps) {
  const label = t('workbench.openInSession')
  const title = target.kind === 'workspace'
    ? t('workbench.openInNewSessionTitle')
    : target.current
      ? (target.title === null ? t('workbench.returnToCurrentSession') : t('workbench.returnToCurrentSessionTitle', { name: target.title }))
      : (target.title === null ? label : t('workbench.openInSessionTitle', { name: target.title }))
  return (
    <Tooltip label={title} side="bottom" align="end" delayMs={250} maxWidth={320}>
      <button
        type="button"
        className="vcs-icon-button vcs-session-jump"
        aria-label={label}
        onMouseDown={event => { event.stopPropagation() }}
        onClick={event => {
          event.stopPropagation()
          onClick()
        }}
      >
        <OpenInSessionGlyph />
      </button>
    </Tooltip>
  )
}

/** Render a user-named Workspace label with balanced CJK/alphabetic runs in Chinese locales. */
function BalancedLabel({ text }: { text: string }) {
  return (
    <>
      {scriptRuns(text).map((run, index) => (
        <span key={index} data-script={run.script}>{run.text}</span>
      ))}
    </>
  )
}

/** Compute fixed menu coordinates anchored under the trigger inside the viewport. */
function menuPositionOf(trigger: HTMLElement | null): { left: number; top: number } | null {
  const rect = trigger?.getBoundingClientRect()
  if (rect === undefined) return null
  const viewport = typeof window === 'undefined' ? rect.left + MENU_WIDTH + MENU_MARGIN : window.innerWidth
  return {
    left: Math.max(MENU_MARGIN, Math.min(rect.left, viewport - MENU_WIDTH - MENU_MARGIN)),
    top: rect.bottom + MENU_GAP,
  }
}

interface WorkspacePickerProps {
  items: readonly WorkbenchWorkspaceItem[]
  getChoiceRanks: () => ReadonlyMap<string, number>
  tabs: readonly WorkbenchWorkspaceItem[]
  active: WorkbenchWorkspaceItem | null
  sessionWorkspace: WorkbenchWorkspaceItem | null
  onSelect: (workspaceId: string) => void
  icons?: WorkspaceIcons
  t: Translate
}

/** Follow visual order, including the optional session shortcut and search field. */
function navigateChoices(event: ReactKeyboardEvent<HTMLElement>) {
  if (event.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input'))
  if (rows.length === 0) return
  const index = rows.findIndex(row => row === event.target)
  if ((event.key === 'Home' || event.key === 'End') && rows[index]?.tagName === 'INPUT') return
  event.preventDefault()
  event.stopPropagation()
  let next = 0
  if (event.key === 'ArrowDown') next = (index + 1) % rows.length
  else if (event.key === 'ArrowUp') next = index <= 0 ? rows.length - 1 : index - 1
  else if (event.key === 'End') next = rows.length - 1
  rows[next]?.focus()
}

/** The empty workbench and the + menu use the same registry, filter and selection action. */
function WorkspaceChoices({
  items, getChoiceRanks, tabs, active, sessionWorkspace, onSelect, icons, t, inline = false,
}: WorkspacePickerProps & { inline?: boolean }) {
  const [query, setQuery] = useState('')
  // Background session updates must not move the row under the pointer or change Enter's target.
  const [ranks] = useState(getChoiceRanks)
  const ordered = useMemo(() => [...items].sort((a, b) => (
    (ranks.get(a.workspaceId) ?? ranks.size) - (ranks.get(b.workspaceId) ?? ranks.size)
  )), [items, ranks])
  const results = useRef<HTMLDivElement>(null)
  const Folder = icons?.IconFolderCloseRegular ?? FolderGlyph
  const Check = icons?.IconCheckOutlineMedium ?? CheckGlyph
  const opened = useMemo(() => new Set(tabs.map(item => item.workspaceId)), [tabs])
  const showSearch = items.length > SEARCH_THRESHOLD
  const filtered = useMemo(() => (showSearch ? filterWorkspaces(ordered, query) : ordered), [ordered, query, showSearch])
  return (
    <>
      {showSearch ? (
        <div className="vcs-ws-search-wrap">
          <input
            type="search"
            className="vcs-ws-search"
            value={query}
            placeholder={t('workbench.searchPlaceholder')}
            aria-label={t('workbench.searchPlaceholder')}
            onChange={event => {
              setQuery(event.target.value)
              if (results.current) results.current.scrollTop = 0
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && filtered.length > 0) {
                event.preventDefault()
                event.stopPropagation()
                onSelect(filtered[0].workspaceId)
              }
            }}
          />
        </div>
      ) : null}
      <div className="vcs-picker-choices" ref={results}>
        {filtered.length === 0 ? (
          <p className="vcs-picker-menu-note" role="status">{t('workbench.searchEmpty')}</p>
        ) : filtered.map(item => {
          const name = workspaceDisplayName(item)
          const current = item.workspaceId === active?.workspaceId
          const badge = inline
            ? (item.workspaceId === sessionWorkspace?.workspaceId ? t('workbench.currentSession') : null)
            : (!current && opened.has(item.workspaceId) ? t('workbench.opened') : null)
          return (
            <button
              key={item.workspaceId}
              type="button"
              role={inline ? undefined : 'menuitemradio'}
              aria-checked={inline ? undefined : current}
              aria-description={item.path}
              tabIndex={inline ? undefined : -1}
              className="vcs-menu-item vcs-ws-item"
              data-current={current ? 'true' : undefined}
              onClick={() => { onSelect(item.workspaceId) }}
            >
              <span className="vcs-ws-item-check" aria-hidden="true">
                {inline ? <Folder size={18} /> : current ? <Check size={12} /> : null}
              </span>
              <Tooltip label={item.path} side="right" delayMs={400} maxWidth={380}>
                <span className="vcs-ws-item-body">
                  <span className="vcs-ws-item-name"><BalancedLabel text={name} /></span>
                  <span className="vcs-ws-item-path" aria-hidden="true"><bdi dir="ltr">{shortenWorkspacePath(item.path)}</bdi></span>
                </span>
              </Tooltip>
              {badge ? <span className="vcs-ws-opened">{badge}</span> : null}
            </button>
          )
        })}
      </div>
    </>
  )
}

/** Open a registered workspace or return to its tab. Only registry metadata is needed here. */
function WorkspacePicker(props: WorkspacePickerProps) {
  const { items, active, sessionWorkspace, onSelect, icons, t } = props
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const openedByKeyboardRef = useRef(false)

  const Plus = icons?.IconPlusOutlineMedium
  const showSearch = items.length > SEARCH_THRESHOLD

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true })
  }, [])

  const openMenu = useCallback((byKeyboard: boolean) => {
    openedByKeyboardRef.current = byKeyboard
    setPosition(menuPositionOf(triggerRef.current))
    setOpen(true)
  }, [])

  const toggleMenu = useCallback((byKeyboard: boolean) => {
    if (open) close(byKeyboard)
    else openMenu(byKeyboard)
  }, [close, open, openMenu])

  const choose = useCallback((workspaceId: string) => {
    close(false)
    onSelect(workspaceId)
  }, [close, onSelect])

  useLayoutEffect(() => {
    if (!open) return
    if (showSearch) {
      menuRef.current?.querySelector('input')?.focus({ preventScroll: true })
      return
    }
    if (openedByKeyboardRef.current && menuRef.current !== null) {
      const current = menuRef.current.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
        ?? menuRef.current.querySelector<HTMLElement>('[role="menuitemradio"]')
      current?.focus()
    } else {
      menuRef.current?.focus({ preventScroll: true })
    }
  }, [open, showSearch])

  useEffect(() => {
    if (!open) return undefined
    const hasDoc = typeof document !== 'undefined'
    const hasWin = typeof window !== 'undefined'
    const onPointer = (event: Event) => {
      const target = event.target as Node | null
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      close(false)
    }
    const onResize = () => { close(false) }
    const onScroll = (event: Event) => {
      const target = event.target as Node | null
      if (menuRef.current?.contains(target)) return
      close(false)
    }
    if (hasDoc) {
      document.addEventListener('pointerdown', onPointer, true)
      document.addEventListener('scroll', onScroll, true)
    }
    if (hasWin) window.addEventListener('resize', onResize)
    return () => {
      if (hasDoc) {
        document.removeEventListener('pointerdown', onPointer, true)
        document.removeEventListener('scroll', onScroll, true)
      }
      if (hasWin) window.removeEventListener('resize', onResize)
    }
  }, [close, open])

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close(true)
      return
    }
    if (event.key === 'Tab') {
      close(false)
      return
    }
    navigateChoices(event)
  }

  const onWrapBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    if (!open) return
    const next = event.relatedTarget as Node | null
    if (next !== null && (menuRef.current?.contains(next) || triggerRef.current?.contains(next))) return
    close(false)
  }

  return (
    <div className="vcs-picker-wrap vcs-ws-picker-wrap" onBlur={onWrapBlur}>
      <Tooltip
        label={t('workbench.openTab')}
        side="bottom"
        disabled={open}
        delayMs={250}
        maxWidth={360}
      >
        <button
          ref={triggerRef}
          type="button"
          className="vcs-ws-add"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t('workbench.openTab')}
          onMouseDown={event => { event.stopPropagation() }}
          onClick={event => {
            event.stopPropagation()
            toggleMenu(event.detail === 0)
          }}
          onKeyDown={event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
            event.preventDefault()
            event.stopPropagation()
            if (!open) openMenu(true)
          }}
        >
          {Plus ? <Plus size={16} /> : <span aria-hidden="true">+</span>}
        </button>
      </Tooltip>
      {open && position !== null ? (
        <div
          ref={menuRef}
          className="vcs-picker-menu vcs-ws-menu"
          role="menu"
          aria-label={t('workbench.menuLabel')}
          tabIndex={-1}
          style={position}
          onKeyDown={onMenuKeyDown}
        >
          <div className="vcs-picker-header">
            <span className="vcs-picker-header-title" aria-hidden="true">{t('workbench.menuTitle')}</span>
            {sessionWorkspace !== null && sessionWorkspace.workspaceId !== active?.workspaceId ? (
              <span className="vcs-picker-actions">
                <Tooltip label={t('workbench.currentSessionTitle')} side="bottom" delayMs={250}>
                  <button
                    type="button"
                    className="vcs-ws-session-btn"
                    onClick={() => { choose(sessionWorkspace.workspaceId) }}
                  >
                    {t('workbench.currentSession')}
                  </button>
                </Tooltip>
              </span>
            ) : null}
          </div>
          <WorkspaceChoices {...props} onSelect={choose} />
        </div>
      ) : null}
    </div>
  )
}

interface WorkspaceTabBarProps extends WorkspacePickerProps {
  panelId: string
  onClose: (workspaceId: string) => void
  closeBinding?: ShortcutCatalogEntry
}

/** The strip survives a workspace change. Only its active tab owns a live panel. */
function WorkspaceTabBar({ panelId, onClose, closeBinding, ...props }: WorkspaceTabBarProps) {
  const { tabs, active, onSelect, icons, t } = props
  const Folder = icons?.IconFolderCloseRegular ?? FolderGlyph
  const Close = icons?.IconCloseOutlineMedium
  const strip = useRef<HTMLDivElement>(null)
  const focusAfterChange = useRef<boolean | null>(null)
  const previous = useRef(active?.workspaceId)

  useLayoutEffect(() => {
    const last = previous.current
    previous.current = active?.workspaceId
    // Keyboard close and reopening from the chooser can originate outside the bar.
    const focus = focusAfterChange.current ?? (last !== active?.workspaceId && !tabs.some(tab => tab.workspaceId === last))
    focusAfterChange.current = null
    const list = strip.current
    if (!active && focus) {
      list?.closest('[data-vcs-workbench]')?.querySelector<HTMLElement>('.vcs-ws-start input, .vcs-ws-start button')?.focus()
      return
    }
    const selected = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
    if (!list || !selected) return
    if (focus) selected.focus({ preventScroll: true })
    const reveal = () => selected.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    reveal()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => { observer.disconnect() }
  }, [active, tabs])

  const select = (id: string) => {
    if (id === active?.workspaceId) {
      // The user may have scrolled the current tab out of view before choosing it again.
      onSelect(id)
      strip.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus()
      return
    }
    focusAfterChange.current = true
    onSelect(id)
  }
  const close = (id: string, keyboard: boolean) => {
    // A tap on the last × should not summon the on-screen keyboard.
    focusAfterChange.current = keyboard || tabs.length > 1
    onClose(id)
  }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
      case 'ArrowRight': next = (index + 1) % tabs.length; break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      case 'Delete': next = -1; break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
    if (next === -1) {
      if (!event.repeat) close(tabs[index].workspaceId, true)
    } else select(tabs[next].workspaceId)
  }

  return (
    <div className="vcs-ws-bar" data-window-drag="">
      <div
        className="vcs-ws-tabs"
        role={active ? 'tablist' : undefined}
        aria-label={active ? t('workbench.menuTitle') : undefined}
        ref={strip}
        onWheel={event => {
          if (!event.ctrlKey && event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        {tabs.map((item, index) => {
          const id = item.workspaceId
          const name = workspaceTabLabel(item, tabs)
          const selected = id === active?.workspaceId
          const closeLabel = t('workbench.closeTab', { name })
          return (
            <div key={id} className="vcs-ws-tab" data-selected={selected || undefined} role="presentation">
              <Tooltip label={`${name}\n${item.path}`} side="bottom" delayMs={350} maxWidth={400}>
                <button
                  type="button"
                  role="tab"
                  id={`${panelId}-${index}`}
                  aria-controls={panelId}
                  aria-description={item.path}
                  aria-selected={selected}
                  aria-keyshortcuts="Delete"
                  tabIndex={selected ? 0 : -1}
                  onClick={() => { select(id) }}
                  onKeyDown={event => { onKeyDown(event, index) }}
                >
                  <Folder size={14} />
                  <span className="vcs-ws-label"><BalancedLabel text={name} /></span>
                </button>
              </Tooltip>
              <Tooltip label={closeLabel} shortcutKeys={selected ? closeBinding?.keys : undefined} side="bottom" delayMs={350}>
                <button
                  type="button"
                  tabIndex={-1}
                  className="vcs-ws-close"
                  aria-label={closeLabel}
                  aria-keyshortcuts={selected ? closeBinding?.aria : undefined}
                  onClick={event => { close(id, event.detail === 0) }}
                >
                  {Close ? <Close size={14} /> : <span aria-hidden="true">×</span>}
                </button>
              </Tooltip>
            </div>
          )
        })}
      </div>
      <WorkspacePicker {...props} onSelect={select} />
    </div>
  )
}

export interface WorkbenchPageProps {
  t: Translate
  locale: string
  useWorkspaces?: UseWorkspacesHook
  workspaceSelection: WorkspaceSelectionStore
  closeBinding?: ShortcutCatalogEntry
  icons?: WorkspaceIcons
  focusRequest?: number
  getCurrentSessionId: () => string | null
  getSessionsById?: () => Readonly<Record<string, WorkbenchSessionSummary | undefined>> | null
  subscribeSessions?: (listener: () => void) => () => void
  canOpenSessionTarget?: (target: WorkbenchSessionTarget) => boolean
  onOpenInSession?: (workspace: WorkbenchWorkspaceItem, target: WorkbenchSessionTarget) => void
}

const EMPTY_WORKSPACES: WorkspacesSnapshot = Object.freeze({ items: [], archivedSessionIds: [], state: 'idle', phase: 'ready' })
const FALLBACK_USE_WORKSPACES: UseWorkspacesHook = selector => selector(EMPTY_WORKSPACES)
const NOOP_SUBSCRIBE = () => () => {}
const RETURN_NULL = () => null

/** Full-width global VCS workbench mounted in DSH's `main` keyed slot. */
export function WorkbenchPage({
  t,
  locale,
  useWorkspaces,
  workspaceSelection,
  closeBinding,
  icons,
  focusRequest = 0,
  getCurrentSessionId,
  getSessionsById,
  subscribeSessions,
  canOpenSessionTarget,
  onOpenInSession,
}: WorkbenchPageProps): ReactNode {
  const readWorkspaces = useWorkspaces ?? FALLBACK_USE_WORKSPACES
  const snapshot = readWorkspaces(state => state)
  const items = snapshot?.items ?? []
  const archivedSessionIds = snapshot?.archivedSessionIds ?? []
  const panelId = useId()
  const selection = useSyncExternalStore(workspaceSelection.subscribe, workspaceSelection.getSnapshot)
  const sessionsById = useSyncExternalStore(
    subscribeSessions ?? NOOP_SUBSCRIBE,
    getSessionsById ?? RETURN_NULL,
  )
  const currentSessionId = getCurrentSessionId()
  const panelTranslate = useCallback<Translate>((key, params) => {
    if (key === 'empty.repository') return t('workbench.noRepos')
    if (key === 'empty.repositoryHint') return t('workbench.noReposHint')
    return t(key, params)
  }, [t])

  // A pending or failed refresh can temporarily supply an empty catalog. Only
  // reconcile persistent tabs against an authoritative list of registrations.
  const ready = useWorkspaces !== undefined && snapshot?.items !== undefined
    && snapshot.phase !== 'pending' && snapshot.state !== 'loading' && snapshot.state !== 'error'
  useLayoutEffect(() => {
    if (ready) workspaceSelection.reconcile(items, currentSessionId)
  }, [currentSessionId, items, ready, workspaceSelection])
  const { active, tabs } = useMemo(() => {
    const resolved = resolveWorkspaceTabs(selection, items, currentSessionId)
    if (resolved === null) return { active: null, tabs: [] }
    const byId = new Map(items.map(item => [item.workspaceId, item]))
    return {
      active: resolved.activeId === null ? null : byId.get(resolved.activeId) ?? null,
      tabs: resolved.ids.map(id => byId.get(id)).filter(item => item !== undefined),
    }
  }, [currentSessionId, items, selection])
  const sessionWorkspace = useMemo(() => {
    const id = resolveSessionWorkspaceId(items, currentSessionId)
    return id === null ? null : items.find(item => item.workspaceId === id) ?? null
  }, [currentSessionId, items])
  const sessionTarget = useMemo(() => (
    active === null
      ? null
      : resolveWorkspaceTargetSession(active, { archivedSessionIds, currentSessionId, sessionsById })
  ), [active, archivedSessionIds, currentSessionId, sessionsById])

  const scrollbarTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(scrollbarTimer.current), [active?.workspaceId])
  function revealScrollbar({ currentTarget }: { currentTarget: HTMLElement }) {
    // One wheel step can emit scroll and scrollend before the same paint.
    currentTarget.toggleAttribute('data-show-scrollbar', true)
    clearTimeout(scrollbarTimer.current)
    scrollbarTimer.current = setTimeout(() => currentTarget.removeAttribute('data-show-scrollbar'), 500)
  }

  if (items.length === 0) {
    const failed = snapshot?.state === 'error'
    if (!failed && (snapshot?.phase === 'pending' || snapshot?.state === 'loading')) {
      return <div className="vcs-workbench-shell" data-vcs-workbench="" />
    }
    return (
      <div className="vcs-workbench-shell vcs-workbench-empty" data-vcs-workbench="">
        <GitBranchIcon size={24} className="vcs-workbench-empty-icon" />
        <p className="vcs-workbench-empty-title">{failed ? t('workbench.errorTitle') : t('workbench.emptyTitle')}</p>
        {failed ? null : <p className="vcs-workbench-empty-hint">{t('workbench.emptyHint')}</p>}
      </div>
    )
  }

  const getChoiceRanks = () => workspaceChoiceRanks(items, workspaceSelection.getRecentIds(), sessionsById, archivedSessionIds)
  const choices = { items, getChoiceRanks, tabs, active, sessionWorkspace, onSelect: workspaceSelection.select, icons, t }
  const bar = <WorkspaceTabBar {...choices} panelId={panelId} onClose={workspaceSelection.close} closeBinding={closeBinding} />
  if (active === null) {
    return (
      <div className="vcs-workbench-shell" data-vcs-workbench="">
        {bar}
        <section
          className="vcs-ws-start"
          aria-labelledby={panelId}
          onKeyDown={navigateChoices}
          onPointerEnter={revealScrollbar}
          onScrollCapture={revealScrollbar}
        >
          <GitBranchIcon size={46} className="vcs-workbench-empty-icon" />
          <h2 id={panelId}>{t('workbench.menuLabel')}</h2>
          <WorkspaceChoices {...choices} inline />
        </section>
      </div>
    )
  }

  const scopeId = workspaceScopeId(active.workspaceId)
  const showSessionJump = onOpenInSession !== undefined
    && sessionTarget !== null
    && (canOpenSessionTarget === undefined || canOpenSessionTarget(sessionTarget))

  return (
    <div className="vcs-workbench-shell" data-vcs-workbench={active.workspaceId}>
      {bar}
      <div className="vcs-ws-panel" role="tabpanel" id={panelId} aria-labelledby={`${panelId}-${tabs.indexOf(active)}`}>
        <ViewErrorBoundary key={scopeId} t={t}>
          <RepoAtelier
            scopeId={scopeId}
            t={panelTranslate}
            locale={locale}
            visible={true}
            focusRequest={focusRequest}
            headerLeading={false}
            headerTrailing={showSessionJump ? (
              <OpenInSessionButton
                target={sessionTarget}
                onClick={() => { onOpenInSession(active, sessionTarget) }}
                t={t}
              />
            ) : undefined}
          />
        </ViewErrorBoundary>
      </div>
    </div>
  )
}

/** Accessible switch fallback when the host does not expose `Switch` from ui-primitives. */
function FallbackSwitch({ checked, onChange, label }: HostSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="vcs-ws-switch"
      onClick={() => { onChange(!checked) }}
    >
      <span className="vcs-ws-switch-thumb" aria-hidden="true" />
    </button>
  )
}

export interface WorkbenchDetailSettingsProps {
  view: 'summary' | 'page'
  preference: WorkbenchPreference
  SwitchComponent?: ComponentType<HostSwitchProps>
  t: Translate
}

/** Plugin detail settings panel (`plugins.bundle.config`) following workspace knobs guidelines. */
export function WorkbenchDetailSettings({ view, preference, SwitchComponent, t }: WorkbenchDetailSettingsProps) {
  const enabled = useSyncExternalStore(preference.subscribe, preference.getSnapshot)
  if (view !== 'page') return null
  const label = t('settings.workbenchTitle')
  const SwitchControl = SwitchComponent ?? FallbackSwitch
  return (
    <KnobsPanel
      scope={PACKAGE_NAME}
      heading={t('settings.section')}
      data-dsh-repo-atelier-settings=""
    >
      <KnobRow
        data-dsh-repo-atelier-workbench-setting=""
        icon={<GitBranchIcon size={16} />}
        title={label}
        onTitleClick={() => { preference.setEnabled(!enabled) }}
        description={t('settings.workbenchHint')}
        control={<SwitchControl checked={enabled} onChange={next => { preference.setEnabled(next) }} label={label} />}
      />
    </KnobsPanel>
  )
}
