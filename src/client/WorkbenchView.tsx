/**
 * Global VCS workbench UI: the left-sidebar navigation icon, the Workspace
 * breadcrumb switcher injected into Repo Atelier's top bar, the full-width
 * main panel page, and the plugin detail settings switch.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentType, FocusEvent as ReactFocusEvent, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import { KnobRow, KnobsPanel } from '@miorin/dsh-plugin-knobs-ui'
import { RepoAtelier, Tooltip, ViewErrorBoundary } from '@miorin/repo-atelier/react'

import { scriptRuns } from './script-runs.js'
import { GitBranchIcon } from './TurnTail.jsx'
import {
  filterWorkspaces,
  loadLastWorkspaceId,
  PACKAGE_NAME,
  resolveActiveWorkspace,
  resolveSessionWorkspaceId,
  resolveWorkspaceTargetSession,
  saveLastWorkspaceId,
  shortenWorkspacePath,
  workspaceDisplayName,
  workspaceScopeId,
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

/** 14px outline folder glyph for the top-bar Workspace breadcrumb button. */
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

/** 12px chevron indicator matching Repo Atelier's TopBar pickers (`.vcs-chevron` rotates right → down/up). */
function ChevronGlyph({ open }: { open: boolean }) {
  return (
    <svg className="vcs-chevron" data-open={open ? 'true' : undefined} width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M4 2.5 8 6 4 9.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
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

export interface WorkspaceSwitcherProps {
  items: readonly WorkbenchWorkspaceItem[]
  active: WorkbenchWorkspaceItem
  sessionWorkspace: WorkbenchWorkspaceItem | null
  onSelect: (workspaceId: string) => void
  t: Translate
}

/**
 * Single-select Workspace breadcrumb switcher rendered at the leading edge of
 * Repo Atelier's top bar. Reuses Repo Atelier's picker button & floating menu
 * tokens so visual rhythm and overlay focus isolation stay aligned.
 */
export function WorkspaceSwitcher({ items, active, sessionWorkspace, onSelect, t }: WorkspaceSwitcherProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const openedByKeyboardRef = useRef(false)

  const activeName = workspaceDisplayName(active)
  const showSearch = items.length > SEARCH_THRESHOLD
  const filtered = useMemo(() => (showSearch ? filterWorkspaces(items, query) : items), [items, query, showSearch])

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false)
    setQuery('')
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
    if (workspaceId !== active.workspaceId) onSelect(workspaceId)
  }, [active.workspaceId, close, onSelect])

  useLayoutEffect(() => {
    if (!open) return
    if (showSearch && searchRef.current !== null) {
      searchRef.current.focus({ preventScroll: true })
      return
    }
    if (openedByKeyboardRef.current && menuRef.current !== null) {
      const current = menuRef.current.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
        ?? menuRef.current.querySelector<HTMLElement>('[role="menuitemradio"]')
      current?.focus({ preventScroll: true })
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

  const focusableItems = (): HTMLElement[] => (
    Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])
  )

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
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
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      const rows = focusableItems()
      if (rows.length === 0) return
      const activeEl = typeof document === 'undefined' ? null : document.activeElement as HTMLElement | null
      const index = activeEl === null ? -1 : rows.indexOf(activeEl)
      if ((event.key === 'Home' || event.key === 'End') && activeEl === searchRef.current) return
      event.preventDefault()
      event.stopPropagation()
      let nextIndex = 0
      if (event.key === 'ArrowDown') nextIndex = index < 0 ? 0 : (index + 1) % rows.length
      else if (event.key === 'ArrowUp') nextIndex = index <= 0 ? rows.length - 1 : index - 1
      else if (event.key === 'End') nextIndex = rows.length - 1
      rows[nextIndex]?.focus({ preventScroll: true })
    }
  }

  const onWrapBlur = (event: ReactFocusEvent<HTMLDivElement>) => {
    if (!open) return
    const next = event.relatedTarget as Node | null
    if (next !== null && (menuRef.current?.contains(next) || triggerRef.current?.contains(next))) return
    close(false)
  }

  return (
    <div className="vcs-ws-crumb" onBlur={onWrapBlur}>
      <div className="vcs-picker-wrap vcs-ws-picker-wrap">
        <Tooltip
          label={`${t('workbench.switchAria', { name: activeName })}\n${active.path}`}
          side="bottom"
          disabled={open}
          delayMs={250}
          maxWidth={360}
        >
          <button
            ref={triggerRef}
            type="button"
            className="vcs-picker-button vcs-ws-button"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={t('workbench.switchAria', { name: activeName })}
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
            <FolderGlyph />
            <span className="vcs-picker-label vcs-ws-label"><BalancedLabel text={activeName} /></span>
            <ChevronGlyph open={open} />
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
              {sessionWorkspace !== null && sessionWorkspace.workspaceId !== active.workspaceId ? (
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
            {showSearch ? (
              <div className="vcs-ws-search-wrap">
                <input
                  ref={searchRef}
                  type="search"
                  className="vcs-ws-search"
                  value={query}
                  placeholder={t('workbench.searchPlaceholder')}
                  aria-label={t('workbench.searchPlaceholder')}
                  onChange={event => { setQuery(event.target.value) }}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && filtered.length > 0) {
                      event.preventDefault()
                      event.stopPropagation()
                      choose(filtered[0].workspaceId)
                    }
                  }}
                />
              </div>
            ) : null}
            <div className="vcs-picker-choices">
              {filtered.length === 0 ? (
                <p className="vcs-picker-menu-note">{t('workbench.searchEmpty')}</p>
              ) : filtered.map(item => {
                const name = workspaceDisplayName(item)
                const current = item.workspaceId === active.workspaceId
                return (
                  <Tooltip key={item.workspaceId} label={item.path} side="right" delayMs={400} maxWidth={380}>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={current}
                      tabIndex={-1}
                      className="vcs-menu-item vcs-ws-item"
                      data-current={current ? 'true' : undefined}
                      onClick={() => { choose(item.workspaceId) }}
                    >
                      <span className="vcs-ws-item-check" aria-hidden="true">
                        {current ? <CheckGlyph /> : null}
                      </span>
                      <span className="vcs-ws-item-body">
                        <span className="vcs-ws-item-name"><BalancedLabel text={name} /></span>
                        <span className="vcs-ws-item-path">{shortenWorkspacePath(item.path)}</span>
                      </span>
                    </button>
                  </Tooltip>
                )
              })}
            </div>
          </div>
        ) : null}
      </div>
      <span className="vcs-ws-sep" aria-hidden="true">/</span>
    </div>
  )
}

export interface WorkbenchPageProps {
  t: Translate
  locale: string
  useWorkspaces?: UseWorkspacesHook
  workspaceSelection?: WorkspaceSelectionStore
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

/**
 * Full-width global VCS workbench mounted in DSH's `main` keyed slot.
 * Renders the standard `<RepoAtelier>` for one selected Workspace at a time,
 * injecting the single-select Workspace breadcrumb at the top bar's leading edge
 * and an optional jump-to-session-sidebar control at the trailing edge.
 */
export function WorkbenchPage({
  t,
  locale,
  useWorkspaces,
  workspaceSelection,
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
  const [localPreferredId, setLocalPreferredId] = useState<string | null>(() => (
    workspaceSelection === undefined ? loadLastWorkspaceId() : null
  ))
  const sharedPreferredId = useSyncExternalStore(
    workspaceSelection?.subscribe ?? NOOP_SUBSCRIBE,
    workspaceSelection?.getSnapshot ?? RETURN_NULL,
  )
  const preferredId = workspaceSelection === undefined ? localPreferredId : sharedPreferredId
  const sessionsById = useSyncExternalStore(
    subscribeSessions ?? NOOP_SUBSCRIBE,
    getSessionsById ?? RETURN_NULL,
  )
  const currentSessionId = getCurrentSessionId()

  const active = useMemo(
    () => resolveActiveWorkspace(items, { preferredId, sessionId: currentSessionId }),
    [currentSessionId, items, preferredId],
  )
  const sessionWorkspace = useMemo(() => {
    const id = resolveSessionWorkspaceId(items, currentSessionId)
    return id === null ? null : items.find(item => item.workspaceId === id) ?? null
  }, [currentSessionId, items])
  const sessionTarget = useMemo(() => (
    active === null
      ? null
      : resolveWorkspaceTargetSession(active, { archivedSessionIds, currentSessionId, sessionsById })
  ), [active, archivedSessionIds, currentSessionId, sessionsById])

  const handleSelect = useCallback((workspaceId: string) => {
    if (workspaceSelection !== undefined) {
      workspaceSelection.select(workspaceId)
      return
    }
    setLocalPreferredId(workspaceId)
    saveLastWorkspaceId(workspaceId)
  }, [workspaceSelection])

  if (!useWorkspaces) {
    return (
      <div className="vcs-workbench-shell vcs-workbench-empty" data-vcs-workbench="">
        <GitBranchIcon size={24} className="vcs-workbench-empty-icon" />
        <p className="vcs-workbench-empty-title">{t('workbench.emptyTitle')}</p>
        <p className="vcs-workbench-empty-hint">{t('workbench.emptyHint')}</p>
      </div>
    )
  }

  if (snapshot?.state === 'error' && items.length === 0) {
    return (
      <div className="vcs-workbench-shell vcs-workbench-empty" data-vcs-workbench="">
        <GitBranchIcon size={24} className="vcs-workbench-empty-icon" />
        <p className="vcs-workbench-empty-title">{t('workbench.errorTitle')}</p>
      </div>
    )
  }

  if (active === null) {
    if (snapshot?.phase === 'pending') {
      return <div className="vcs-workbench-shell" data-vcs-workbench="" />
    }
    return (
      <div className="vcs-workbench-shell vcs-workbench-empty" data-vcs-workbench="">
        <GitBranchIcon size={24} className="vcs-workbench-empty-icon" />
        <p className="vcs-workbench-empty-title">{t('workbench.emptyTitle')}</p>
        <p className="vcs-workbench-empty-hint">{t('workbench.emptyHint')}</p>
      </div>
    )
  }

  const scopeId = workspaceScopeId(active.workspaceId)
  const showSessionJump = onOpenInSession !== undefined
    && sessionTarget !== null
    && (canOpenSessionTarget === undefined || canOpenSessionTarget(sessionTarget))

  return (
    <div className="vcs-workbench-shell" data-vcs-workbench="">
      <ViewErrorBoundary key={scopeId} t={t}>
        <RepoAtelier
          key={scopeId}
          scopeId={scopeId}
          t={t}
          locale={locale}
          visible={true}
          focusRequest={focusRequest}
          headerLeading={
            <WorkspaceSwitcher
              items={items}
              active={active}
              sessionWorkspace={sessionWorkspace}
              onSelect={handleSelect}
              t={t}
            />
          }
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
