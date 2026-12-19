/**
 * Global VCS workbench UI: the navigation icon, workspace tabs above Repo
 * Atelier's columns, the main panel page, and the plugin settings switch.
 */

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentType, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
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
  'IconPlusOutlineMedium' | 'IconCloseOutlineMedium' | 'IconFolderCloseRegular'>>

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

interface WorkspaceListProps {
  tabs: readonly WorkbenchWorkspaceItem[]
  onSelect: (workspaceId: string) => void
  icons?: WorkspaceIcons
  t: Translate
}

/** Follow the same visible order for short lists and filtered results. */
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

interface WorkspaceChoicesProps extends WorkspaceListProps {
  items: readonly WorkbenchWorkspaceItem[]
  getChoiceRanks: () => ReadonlyMap<string, number>
  sessionWorkspace: WorkbenchWorkspaceItem | null
}

function WorkspaceChoices({
  items, getChoiceRanks, tabs, sessionWorkspace, onSelect, icons, t,
}: WorkspaceChoicesProps) {
  const [query, setQuery] = useState('')
  // Background session updates must not move the row under the pointer or change Enter's target.
  const [ranks] = useState(getChoiceRanks)
  const ordered = useMemo(() => [...items].sort((a, b) => (
    (ranks.get(a.workspaceId) ?? ranks.size) - (ranks.get(b.workspaceId) ?? ranks.size)
  )), [items, ranks])
  const results = useRef<HTMLDivElement>(null)
  // Enter in the filter always opens the first result, even after navigating to the end.
  const showFirstResult = () => {
    if (results.current) results.current.scrollTop = 0
  }
  const Folder = icons?.IconFolderCloseRegular ?? FolderGlyph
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
            onFocus={showFirstResult}
            onChange={event => {
              setQuery(event.target.value)
              showFirstResult()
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
          const badges = [
            item.workspaceId === sessionWorkspace?.workspaceId && t('workbench.currentSession'),
            opened.has(item.workspaceId) && t('workbench.opened'),
          ].filter(Boolean)
          return (
            <button
              key={item.workspaceId}
              type="button"
              aria-description={item.path}
              className="vcs-menu-item vcs-ws-item"
              onClick={() => { onSelect(item.workspaceId) }}
            >
              <span className="vcs-ws-item-icon" aria-hidden="true"><Folder size={18} /></span>
              <Tooltip label={item.path} side="right" delayMs={400} maxWidth={380}>
                <span className="vcs-ws-item-body">
                  <span className="vcs-ws-item-name"><BalancedLabel text={name} /></span>
                  <span className="vcs-ws-item-path" aria-hidden="true"><bdi dir="ltr">{shortenWorkspacePath(item.path)}</bdi></span>
                </span>
              </Tooltip>
              {badges.length ? <span className="vcs-ws-status">{badges.join('\n')}</span> : null}
            </button>
          )
        })}
      </div>
    </>
  )
}

interface WorkspaceTabBarProps extends WorkspaceListProps {
  panelId: string
  active: WorkbenchWorkspaceItem | null
  onChoose: () => void
  onCancel: () => void
  onClose: (workspaceId: string) => void
  closeBinding?: ShortcutCatalogEntry
}

function updateTabEdges(list: HTMLElement) {
  const remaining = list.scrollWidth - list.clientWidth - list.scrollLeft
  list.toggleAttribute('data-overflow-left', list.scrollLeft > 1)
  list.toggleAttribute('data-overflow-right', remaining > 1)
}

/** The strip survives a workspace change. Only its active tab owns a live panel. */
function WorkspaceTabBar({
  panelId, onChoose, onCancel, onClose, closeBinding, tabs, active, onSelect, icons, t,
}: WorkspaceTabBarProps) {
  const Folder = icons?.IconFolderCloseRegular ?? FolderGlyph
  const Close = icons?.IconCloseOutlineMedium
  const Plus = icons?.IconPlusOutlineMedium
  // A null entry is the one temporary tab. An empty strip already shows the chooser.
  const entries = !active && tabs.length ? [...tabs, null] : tabs
  const strip = useRef<HTMLDivElement>(null)
  const focusAfterChange = useRef<boolean | null>(null)
  const previous = useRef(active?.workspaceId)

  const focusChoices = () => {
    strip.current?.closest('[data-vcs-workbench]')?.querySelector<HTMLElement>('.vcs-ws-start input, .vcs-ws-start button')?.focus()
  }

  useLayoutEffect(() => {
    const last = previous.current
    previous.current = active?.workspaceId
    // Keyboard close and reopening from the chooser can originate outside the bar.
    const focus = focusAfterChange.current ?? (last !== active?.workspaceId && !tabs.some(tab => tab.workspaceId === last))
    focusAfterChange.current = null
    const list = strip.current
    if (!active && focus) focusChoices()
    const selected = list?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
    if (!list || !selected) return
    if (active && focus) selected.focus({ preventScroll: true })
    const reveal = () => {
      selected.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      updateTabEdges(list)
    }
    reveal()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(reveal)
    observer.observe(list)
    return () => { observer.disconnect() }
  }, [active, tabs])

  const choose = () => {
    if (!active) {
      strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      return focusChoices()
    }
    focusAfterChange.current = true
    onChoose()
  }
  const select = (item: WorkbenchWorkspaceItem | null) => {
    if (!item) return focusChoices()
    if (item !== active) focusAfterChange.current = true
    onSelect(item.workspaceId)
  }
  const close = (item: WorkbenchWorkspaceItem | null, keyboard: boolean) => {
    if (!item) return onCancel()
    // A tap on the last × should not summon the on-screen keyboard.
    focusAfterChange.current = keyboard || tabs.length > 1
    onClose(item.workspaceId)
  }
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    let next: number
    switch (event.key) {
      case 'ArrowLeft': next = (index + entries.length - 1) % entries.length; break
      case 'ArrowRight': next = (index + 1) % entries.length; break
      case 'Home': next = 0; break
      case 'End': next = entries.length - 1; break
      case 'Delete': next = -1; break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
    if (next === -1) {
      if (!event.repeat) close(entries[index], true)
    } else select(entries[next])
  }

  return (
    <div className="vcs-ws-bar" data-window-drag="">
      <div
        className="vcs-ws-tabs"
        role={entries.length ? 'tablist' : undefined}
        aria-label={entries.length ? t('workbench.tabList') : undefined}
        ref={strip}
        onScroll={event => { updateTabEdges(event.currentTarget) }}
        onWheel={event => {
          if (!event.ctrlKey && event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        {entries.map((item, index) => {
          const name = item ? workspaceTabLabel(item, tabs) : t('workbench.chooseWorkspace')
          const selected = item === active
          const closeLabel = t('workbench.closeTab', { name })
          return (
            <div key={item?.workspaceId ?? ''} className="vcs-ws-tab" data-selected={selected || undefined} role="presentation">
              <Tooltip label={item ? `${name}\n${item.path}` : name} side="bottom" delayMs={350} maxWidth={400}>
                <button
                  type="button"
                  role="tab"
                  id={`${panelId}-${index}`}
                  aria-controls={panelId}
                  aria-description={item?.path}
                  aria-selected={selected}
                  aria-keyshortcuts={item ? 'Delete' : 'Delete Escape'}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => { select(item) }}
                  onKeyDown={event => { onKeyDown(event, index) }}
                >
                  {item ? <Folder size={14} /> : <GitBranchIcon size={14} />}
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
                  onClick={event => { close(item, event.detail === 0) }}
                >
                  {Close ? <Close size={14} /> : <span aria-hidden="true">×</span>}
                </button>
              </Tooltip>
            </div>
          )
        })}
      </div>
      <Tooltip label={t('workbench.openTab')} side="bottom" delayMs={250}>
        <button
          type="button"
          className="vcs-ws-add"
          aria-label={t('workbench.openTab')}
          onClick={choose}
          onKeyDown={event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
            event.preventDefault()
            event.stopPropagation()
            choose()
          }}
        >
          {Plus ? <Plus size={16} /> : <span aria-hidden="true">+</span>}
        </button>
      </Tooltip>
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
  const { active, tabs, returnId } = useMemo(() => {
    const resolved = resolveWorkspaceTabs(selection, items, currentSessionId)
    if (resolved === null) return { active: null, tabs: [], returnId: null }
    const byId = new Map(items.map(item => [item.workspaceId, item]))
    return {
      active: resolved.choosing || resolved.activeId === null ? null : byId.get(resolved.activeId) ?? null,
      returnId: resolved.choosing ? resolved.activeId : null,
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

  const shared = { tabs, onSelect: workspaceSelection.select, icons, t }
  const bar = (
    <WorkspaceTabBar
      {...shared} active={active} panelId={panelId} closeBinding={closeBinding}
      onChoose={workspaceSelection.openChooser} onCancel={workspaceSelection.cancelChooser} onClose={workspaceSelection.close}
    />
  )
  if (active === null) {
    const getChoiceRanks = () => workspaceChoiceRanks(items, workspaceSelection.getRecentIds(), sessionsById, archivedSessionIds)
    return (
      <div
        className="vcs-workbench-shell"
        data-vcs-workbench={returnId ?? ''}
        data-vcs-choosing={returnId ? '' : undefined}
        tabIndex={returnId ? -1 : undefined}
        onKeyDown={event => {
          if (!returnId || event.key !== 'Escape' || event.nativeEvent.isComposing || event.defaultPrevented) return
          event.preventDefault()
          event.stopPropagation()
          workspaceSelection.cancelChooser()
        }}
      >
        {bar}
        <section
          className="vcs-ws-start"
          id={panelId}
          role={returnId ? 'tabpanel' : undefined}
          aria-labelledby={returnId ? `${panelId}-${tabs.length}` : `${panelId}-title`}
          onKeyDown={navigateChoices}
          onPointerEnter={revealScrollbar}
          onScrollCapture={revealScrollbar}
        >
          <GitBranchIcon size={46} className="vcs-workbench-empty-icon" />
          <h2 id={`${panelId}-title`}>{t('workbench.chooseWorkspace')}</h2>
          <WorkspaceChoices {...shared} items={items} getChoiceRanks={getChoiceRanks} sessionWorkspace={sessionWorkspace} />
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
