/**
 * Browser half of `dsh-repo-atelier`.
 *
 * Registers the version control page in the right Sidebar: its tab type, guide
 * card, localized chip, and body, plus the per-turn entry in
 * `conversation.chat.turnTail`, the eight UI dictionaries, one stylesheet, the
 * Session fold that decides whether a Turn changed files, and the
 * application-wide shortcut. Reads and writes go through the authenticated
 * `/api/vcs.*` routes; writes only happen from explicit header, branch,
 * remote-branch, tag, or commit actions.
 *
 * Every page loads this module, so the panel and the workbench stay out of it:
 * `panel-chunk.tsx` brings them, with their dictionaries and stylesheet, when
 * one of them is first shown.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { Context } from '@deepseek-ai/cordis'
// Side-effect type import: the browser half declares the `connection/reset`
// event this entry subscribes to through `ctx.on`.
import type { ShortcutCommand, ShortcutCommandId, Shortcuts } from '@deepseek-ai/dsh-client-shortcuts/client'
import type { SidebarRightTabDefinition, UseSidebarRightTabInfo } from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type { SlotComponent, Translate } from '@deepseek-ai/dsh-client-ui-slots'

import {
  ATELIER_TOKEN_PREFIX,
  createTabTitleStore,
  createTurnSummaryStore,
  createWorkspaceCache,
  fallbackTabTitleSnapshot,
  formatTabTitle,
  handoffReadingState,
  provideAtelierPrimitives,
  provideAtelierTokenPrefix,
  sendPanelCommand,
  Tooltip,
} from '@miorin/repo-atelier/react'
import type {
  AtelierPrimitives,
  PanelCommand,
  PanelPresentation,
  TabTitleSnapshot,
  TurnGraphTarget,
} from '@miorin/repo-atelier/react'
import { withKnobsLabels } from '@miorin/dsh-plugin-knobs-ui'
import { EARLY_PANEL_DICTIONARIES } from './early-panel-locales.js'
import { ENTRY_DICTIONARIES } from './entry-locales.js'
import { createLazyPart, LazyPanel } from './lazy-panel.jsx'
import type { PanelFile, RetryButtonProps } from './lazy-panel.jsx'
import {
  OVERVIEW_SHORTCUT_ID, SHORTCUT_DEFAULTS, SHORTCUT_ID, TILE_SHORTCUT_ID, WORKBENCH_SHORTCUT_ID, mainSessionId,
  registerWorkspaceClose, registerWorkspaceRefresh, sidebarRefreshBinding, workspaceCloseBinding, workspaceRefreshBinding,
} from './shortcuts.js'
import type { SessionListSnapshot } from './shortcuts.js'
import { createTurnChangesDefinition, turnChangedFiles, turnChanges } from './turn.js'
import type { TrackedTurn } from './turn.js'
import { GitBranchIcon, TurnTailChanges } from './TurnTail.jsx'
import { nativeChangesEntry, TURN_TAIL_SLOT } from './outside.js'
import { OutsideChangesBoundary, OutsideChangesCard } from './OutsideChanges.jsx'
import { scriptRuns } from '@miorin/dsh-client-micro-ui/script-runs'
import {
  createWorkbenchPreference,
  createWorkspaceSelectionStore,
  PACKAGE_NAME,
  resolveSessionWorkspaceId,
  scheduleSidebarVcsOpen,
  WORKBENCH_PANEL_ID,
  WORKBENCH_PANEL_ORDER,
  workspaceActivityAt,
  workspaceDisplayName,
  workspaceScopeId,
} from './workbench.js'
import type {
  SidebarOpenSurface,
  WorkbenchSessionTarget,
  WorkbenchWorkspaceItem,
  WorkspacesSnapshot,
} from './workbench.js'
import { WorkbenchDetailSettings, WorkbenchNavIcon } from './WorkbenchEntry.jsx'
import type { HostSwitchProps } from './WorkbenchEntry.jsx'
import type { UseWorkspacesHook, WorkspaceIcons } from './WorkbenchView.jsx'
import entryStyles from './styles.css'

/** `panel-chunk.tsx`, which the build writes to `client.panel.js`. */
declare const __DSH_LOAD_PANEL__: PanelFile<typeof import('./panel-chunk.jsx')>

/**
 * The locale namespaces of the entry points and of the panel.
 *
 * Their key domain is the open string: pluralized copy selects one of a base
 * key's CLDR categories at runtime (`format.ts`), so the eight dictionaries
 * legitimately differ in which category keys they carry.
 */
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    vcs: string
    'vcs.panel': string
  }
}

declare module '@deepseek-ai/dsh-client-ui-sidebar-right/client' {
  interface SidebarRightTabParamsMap {
    vcs: TurnGraphTarget
  }
}

/** Locale namespace of the entry points, registered at startup. */
const NS = 'vcs'
/** Locale namespace of the panel and the workbench, registered when they load. */
const PANEL_NS = 'vcs.panel'

/**
 * Right-Sidebar identity: the type's id (also the key its body and title
 * register under), the kind pages open by, and the guide card that offers it.
 */
/** Sidebar tab type id; it predates the rename and stays so restored layouts keep the tab. */
const TAB_ID = 'dsh-vcs-panel'
/** The copy of this plugin's own entry points, the panel copy they show, and the shared settings text. */
const LOCALE_DICTIONARIES = Object.freeze(withKnobsLabels({
  en: { ...EARLY_PANEL_DICTIONARIES.en, ...ENTRY_DICTIONARIES.en },
  zh: { ...EARLY_PANEL_DICTIONARIES.zh, ...ENTRY_DICTIONARIES.zh },
  ja: { ...EARLY_PANEL_DICTIONARIES.ja, ...ENTRY_DICTIONARIES.ja },
  es: { ...EARLY_PANEL_DICTIONARIES.es, ...ENTRY_DICTIONARIES.es },
  fr: { ...EARLY_PANEL_DICTIONARIES.fr, ...ENTRY_DICTIONARIES.fr },
  de: { ...EARLY_PANEL_DICTIONARIES.de, ...ENTRY_DICTIONARIES.de },
  ru: { ...EARLY_PANEL_DICTIONARIES.ru, ...ENTRY_DICTIONARIES.ru },
  pt: { ...EARLY_PANEL_DICTIONARIES.pt, ...ENTRY_DICTIONARIES.pt },
}))
/** DSH's theme publishes the panel's design tokens under this prefix. */
const DSH_TOKEN_PREFIX = '--dsw-'
const TAB_KIND = 'vcs'
const GUIDE_ID = 'vcs'
/** The Files card is 10 and Terminal is 20; sit directly between them. */
const GUIDE_ORDER = 15

/** Turn-tail entry identity and position (first, where the card used to be). */
const TURN_TAIL_ID = 'dsh-vcs-panel'
const TURN_TAIL_ORDER = -10

/**
 * The command identity as the registry's catalog key.
 *
 * `SHORTCUT_ID` is the plain string this plugin owns; DSH keys its command
 * catalog and guide entries by a nominally branded id, as its own registrations
 * brand theirs at the same boundary.
 */
const COMMAND_ID = SHORTCUT_ID as ShortcutCommandId

/** Required client services: slots, locale, the Conversation registries, and the right Sidebar. */
export const inject = ['slots', 'locale', 'uiConversation', 'sidebarRight', 'sidebarRightTabs']

/**
 * The renderer SlotRegistry face this entry registers through.
 *
 * Internal shape, verified against DSH 0.2.2-rc.5: the `slots` service is
 * installed by the renderer package, which is not part of this plugin's
 * installed type set. The two Sidebar slots it contributes are declared by
 * `dsh-client-ui-sidebar-right`; the Turn-tail slot is owned by the chat
 * package and restated here.
 */
interface SlotRegistryFace {
  /** Run one registration inside the slot's lifetime. */
  inject(name: string, register: () => () => void): () => void
  /** Contribute one component to a declared slot. */
  register(options: SlotRegistration, component: SlotComponent<never>): () => void
  /** Read the live registrations a slot renders. */
  entriesOfSlot?(name: string): readonly unknown[]
}

/** The registration options of the slots this entry contributes to. */
type SlotRegistration =
  | { readonly name: 'sidebar.right.pane.tab'; readonly key: string; readonly locale: string }
  | { readonly name: 'sidebar.right.pane.tab.title'; readonly key: string; readonly locale: string }
  | { readonly name: 'conversation.chat.turnTail'; readonly id: string; readonly order: number; readonly locale: string }
  | { readonly name: 'main'; readonly key: string; readonly locale: string }
  | {
      readonly name: 'sidebar.panellist'
      readonly id: string
      readonly order: number
      readonly locale: string
      readonly label: () => string
    }
  | { readonly name: 'plugins.bundle.config'; readonly key: string; readonly locale: string }

/** Optional browser layout service used to toggle or leave the global workbench panel. */
interface ClientLayoutService {
  readonly panelInfo?: {
    getSnapshot?(): { readonly activePanelId?: string | null } | undefined
  }
  selectPanel?(panelId: string | null): void
}

/** Optional browser Workspace navigation service (`ctx.uiWorkspace`). */
interface ClientUiWorkspaceService {
  openSession?(sessionId: string): void
  openWorkspace?(workspaceId: string, beforeOpen?: (sessionId: string) => void): Promise<void>
}

/** Optional browser Workspace controller snapshot face (`ctx.workspaces`). */
interface ClientWorkspacesService {
  readonly list?: {
    getSnapshot?(): WorkspacesSnapshot | undefined
    subscribe?(listener: () => void): () => void
  }
}

/** Stable empty defaults for optional host snapshot subscriptions. */
const EMPTY_WORKSPACE_ITEMS: readonly WorkbenchWorkspaceItem[] = Object.freeze([])
const EMPTY_WORKSPACES_SNAPSHOT: WorkspacesSnapshot = Object.freeze({
  items: EMPTY_WORKSPACE_ITEMS,
  archivedSessionIds: [],
  state: 'idle',
  phase: 'ready',
})
const NOOP_SUBSCRIBE = () => () => {}

/** Props handed to the `main` keyed slot occupant. */
interface MainWorkbenchSlotProps {
  t?: Translate
  useWorkspaces?: UseWorkspacesHook
}

/** Props handed to the `plugins.bundle.config` keyed slot occupant. */
interface BundleConfigSlotProps {
  view: 'summary' | 'page'
  t?: Translate
}

/** Read an optional service from a Cordis context without hard-injecting it. */
function readOptionalService<T>(ctx: Context, name: string): T | undefined {
  const getter = (ctx as unknown as { get?(key: string): unknown }).get
  if (typeof getter === 'function') return getter.call(ctx, name) as T | undefined
  return (ctx as unknown as Record<string, unknown>)[name] as T | undefined
}

/**
 * The browser Session controller's live list face.
 *
 * Internal shape, verified against DSH 0.2.2-rc.5: the `sessions` service
 * publishes the Session rows under `list.getSnapshot()`. The installed type
 * packages declare the Host `SessionStore` under that same name.
 */
interface ClientSessionList {
  readonly list?: {
    getSnapshot?(): SessionListSnapshot | undefined
    subscribe?(listener: () => void): () => void
  }
}

/** Props of the right-Sidebar tab body: Session identity, translator, and tab info hook. */
interface SidebarVcsViewProps {
  sessionId: string
  t: Translate
  useTabInfo: UseSidebarRightTabInfo
  useWorkspaces?: UseWorkspacesHook
}

/** Props of the right-Sidebar tab title: optional Session identity, translator, and tab info hook. */
interface SidebarVcsTitleProps {
  sessionId?: string
  t?: Translate
  useTabInfo?: UseSidebarRightTabInfo
}

/**
 * Props of the Turn-tail entry.
 *
 * Internal shape, verified against DSH 0.2.2-rc.5: the chat package owns this
 * slot, so the entry receives the Turn Location, its Session identity, and the
 * registered translator.
 */
interface TurnTailEntryProps {
  turn: TrackedTurn
  sessionId: string
  t: Translate
}

/** Register one session-scoped shortcut command on the active on-screen Session. */
function registerSessionShortcut(
  ctx: Context,
  scope: Context,
  options: {
    id: ShortcutCommandId
    label: () => string
    aliases: string[]
    defaults: ShortcutCommand['defaults']
    run: (sessionId: string) => void
    fallbackUnbound?: boolean
  },
): () => void {
  const sidebar = ctx.sidebarRight
  // The injected `sessions` service is the browser Session controller; its
  // live list face is not part of this plugin's installed type set.
  const sessions = (scope as unknown as { readonly sessions?: ClientSessionList }).sessions
  const command: ShortcutCommand = {
    id: options.id,
    label: options.label,
    aliases: options.aliases,
    defaults: options.defaults,
    regions: ['page', 'editable', 'terminal'],
    modals: [],
    resolve(context) {
      // Web/Linux already block commands behind modals; Desktop native input
      // takes priority over them, so decline explicitly instead of opening a
      // tab behind a dialog.
      if (context?.modal !== null && context?.modal !== undefined) return { status: 'pass' }
      const sessionId = mainSessionId(sessions?.list?.getSnapshot?.())
      if (sessionId === null || sidebar.mounted?.getSnapshot?.() !== sessionId) return { status: 'pass' }
      return { status: 'handled', run: () => { options.run(sessionId) } }
    },
  }
  try {
    return scope.shortcuts.register(command)
  } catch (error) {
    if (options.fallbackUnbound) {
      console.warn('dsh-repo-atelier: shortcut default is unavailable', error)
      try {
        return scope.shortcuts.register({ ...command, defaults: {} })
      } catch (fallbackError) {
        console.warn('dsh-repo-atelier: shortcut could not be registered', fallbackError)
        return () => {}
      }
    }
    console.warn(`dsh-repo-atelier: ${options.id} could not be registered`, error)
    return () => {}
  }
}

/** Register the application-wide panel shortcut on a scope with `shortcuts` and `sessions`. */
function registerPanelShortcut(ctx: Context, scope: Context, t: Translate): () => void {
  const sidebar = ctx.sidebarRight
  return registerSessionShortcut(ctx, scope, {
    id: COMMAND_ID,
    label: () => t('shortcut.toggle'),
    aliases: ['vcs', 'version control', 'toggle vcs', 'changes'],
    defaults: SHORTCUT_DEFAULTS,
    fallbackUnbound: true,
    run() {
      // A visible panel collapses the Sidebar; the tab and its body stay mounted
      // so the slide back to the conversation animates the panel, not an empty
      // page. The next press reveals the same tab again.
      if (sidebar.isExpanded()) {
        const active = sidebar.active()
        if (active?.kind === TAB_KIND) {
          sidebar.hide(active.id)
          return
        }
      }
      sidebar.openTab(TAB_KIND)
    },
  })
}

/** Register one unbound panel-layout command (overview or tiled layout). */
function registerLayoutShortcut(
  ctx: Context, scope: Context, t: Translate, id: string, labelKey: string, panelCommand: PanelCommand,
): () => void {
  const sidebar = ctx.sidebarRight
  return registerSessionShortcut(ctx, scope, {
    id: id as ShortcutCommandId,
    label: () => t(labelKey),
    aliases: ['vcs', panelCommand],
    defaults: {},
    run(sessionId) {
      if (!sidebar.isExpanded() || sidebar.active()?.kind !== TAB_KIND) sidebar.openTab(TAB_KIND)
      sendPanelCommand(sessionId, panelCommand)
    },
  })
}

declare const require: ((specifier: string) => unknown) | undefined

/**
 * DSH's UI primitives module. The Web shell seeds
 * `@deepseek-ai/dsh-client-ui-primitives` into its frozen module table, so the
 * panel shares its live CSS Modules, icon sprite, and lazy Shiki highlighter
 * without bundling a second copy; a missing or failing module leaves the
 * panel's local fallbacks in place.
 */
function dshPrimitives(): (AtelierPrimitives & WorkspaceIcons) | null {
  if (typeof require !== 'function') return null
  try {
    const loaded = require('@deepseek-ai/dsh-client-ui-primitives')
    return typeof loaded === 'object' && loaded !== null ? loaded as AtelierPrimitives & WorkspaceIcons : null
  } catch {
    return null
  }
}

/** One component of DSH's ui-primitives module, when present. */
function hostComponent<Props>(primitives: AtelierPrimitives | null, name: 'Button' | 'Switch'): ComponentType<Props> | undefined {
  const candidate = (primitives as Readonly<Record<string, unknown>> | null)?.[name]
  return typeof candidate === 'function' || (typeof candidate === 'object' && candidate !== null)
    ? candidate as ComponentType<Props>
    : undefined
}

/** Retry button for a shell without ui-primitives. */
function PlainButton({ onClick, children }: RetryButtonProps) {
  return <button type="button" onClick={onClick}>{children}</button>
}

/** Add one stylesheet to the page, and return its removal. */
function addStyles(part: string, css: string): () => void {
  const style = document.createElement('style')
  style.dataset.plugin = part
  style.textContent = css
  document.head.appendChild(style)
  return () => { style.remove() }
}

/** Register the unbound global shortcut that opens or closes the VCS workbench panel. */
function registerWorkbenchShortcut(
  scope: Context,
  t: Translate,
  isEnabled: () => boolean,
): () => void {
  const layout = readOptionalService<ClientLayoutService>(scope, 'layout')
  if (typeof layout?.selectPanel !== 'function') return () => {}
  const command: ShortcutCommand = {
    id: WORKBENCH_SHORTCUT_ID as ShortcutCommandId,
    label: () => t('shortcut.workbench'),
    aliases: ['vcs', 'workbench', 'version control'],
    defaults: {},
    regions: ['page', 'editable', 'terminal'],
    modals: [],
    resolve(context) {
      if (!isEnabled()) return { status: 'pass' }
      if (context?.modal !== null && context?.modal !== undefined) return { status: 'pass' }
      return {
        status: 'handled',
        run: () => {
          const active = layout.panelInfo?.getSnapshot?.()?.activePanelId ?? null
          try {
            layout.selectPanel?.(active === WORKBENCH_PANEL_ID ? null : WORKBENCH_PANEL_ID)
          } catch {
            // Panel may be tearing down concurrently.
          }
        },
      }
    },
  }
  try {
    return scope.shortcuts.register(command)
  } catch (error) {
    console.warn(`dsh-repo-atelier: ${WORKBENCH_SHORTCUT_ID} could not be registered`, error)
    return () => {}
  }
}

/**
 * Register the Sidebar page, its guide card, the Turn-tail entry, the global
 * VCS workbench, the plugin detail toggle, the locale dictionaries, the Turn
 * fold, and the panel shortcuts for the lifetime of this plugin entry.
 */
export function apply(ctx: Context): void {
  // The renderer's slot registry is not part of this plugin's installed type
  // set; its two calls are the only slot service surface this entry uses.
  const slots = (ctx as unknown as { readonly slots: SlotRegistryFace }).slots
  const primitives = dshPrimitives()
  const hostSwitch = hostComponent<HostSwitchProps>(primitives, 'Switch')
  const RetryButton = hostComponent<RetryButtonProps>(primitives, 'Button') ?? PlainButton
  ctx.effect(() => {
    provideAtelierPrimitives(primitives)
    provideAtelierTokenPrefix(DSH_TOKEN_PREFIX)
    return () => {
      provideAtelierPrimitives(null)
      provideAtelierTokenPrefix(ATELIER_TOKEN_PREFIX)
    }
  }, 'dsh-repo-atelier: primitives and tokens')
  ctx.effect(() => ctx.locale.register(NS, LOCALE_DICTIONARIES), 'dsh-repo-atelier: locale')
  ctx.effect(() => addStyles('dsh-repo-atelier', entryStyles), 'dsh-repo-atelier: styles')

  // The panel and the workbench share one chunk, which brings their copy and stylesheet.
  const panel = createLazyPart(__DSH_LOAD_PANEL__, part => {
    const disposers = [
      ctx.locale.register(PANEL_NS, part.PANEL_DICTIONARIES),
      addStyles('dsh-repo-atelier/panel', part.panelStyles(DSH_TOKEN_PREFIX)),
    ]
    return [part, () => { for (const dispose of disposers) dispose() }]
  })
  ctx.effect(() => () => { panel.dispose() }, 'dsh-repo-atelier: panel')

  ctx.effect(() => ctx.uiConversation.events.register(createTurnChangesDefinition()), 'dsh-repo-atelier: turn changes')

  const turnSummaries = createTurnSummaryStore()
  const workspaceCache = createWorkspaceCache()
  ctx.effect(() => {
    const disposeReset = typeof ctx.on === 'function'
      ? ctx.on('connection/reset', () => {
        turnSummaries.reset()
        workspaceCache.markAllDirty()
      })
      : undefined
    return () => {
      if (typeof disposeReset === 'function') disposeReset()
      turnSummaries.dispose()
      workspaceCache.dispose()
    }
  }, 'dsh-repo-atelier: turn summaries and workspace cache')

  const t: Translate = ctx.locale.bind(NS)
  const panelTranslate: Translate = ctx.locale.bind(PANEL_NS)
  const tabTitles = createTabTitleStore()
  ctx.effect(() => () => { tabTitles.dispose() }, 'dsh-repo-atelier: tab titles')

  const workbenchPreference = createWorkbenchPreference()
  const workspaceSelection = createWorkspaceSelectionStore()
  let workbenchFocusRevision = 0
  const workbenchFocusListeners = new Set<() => void>()
  const bumpWorkbenchFocus = () => {
    workbenchFocusRevision += 1
    for (const listener of workbenchFocusListeners) listener()
  }
  const subscribeWorkbenchFocus = (listener: () => void) => {
    workbenchFocusListeners.add(listener)
    return () => { workbenchFocusListeners.delete(listener) }
  }
  const getWorkbenchFocus = () => workbenchFocusRevision
  // Controls name the keys the host will actually dispatch, so they follow user rebinding.
  const subscribeShortcutCatalog = (listener: () => void) => (
    readOptionalService<Shortcuts>(ctx, 'shortcuts')?.catalog?.subscribe(listener) ?? NOOP_SUBSCRIBE()
  )
  const getCloseBinding = () => workspaceCloseBinding(readOptionalService<Shortcuts>(ctx, 'shortcuts'))
  const getWorkspaceRefreshBinding = () => workspaceRefreshBinding(readOptionalService<Shortcuts>(ctx, 'shortcuts'))
  const getSidebarRefreshBinding = () => sidebarRefreshBinding(readOptionalService<Shortcuts>(ctx, 'shortcuts'))

  let handoffToken = 0
  let cancelPendingSidebarOpen = () => {}
  const clearPendingSidebarOpen = () => {
    handoffToken += 1
    cancelPendingSidebarOpen()
    cancelPendingSidebarOpen = () => {}
  }
  ctx.effect(() => clearPendingSidebarOpen, 'dsh-repo-atelier: pending sidebar handoff')

  const subscribeHostSessions = (listener: () => void) => (
    readOptionalService<ClientSessionList>(ctx, 'sessions')?.list?.subscribe?.(listener) ?? NOOP_SUBSCRIBE()
  )
  const getHostSessionsById = () => readOptionalService<ClientSessionList>(ctx, 'sessions')?.list?.getSnapshot?.()?.byId ?? null
  const subscribeHostWorkspaces = (listener: () => void) => (
    readOptionalService<ClientWorkspacesService>(ctx, 'workspaces')?.list?.subscribe?.(listener) ?? NOOP_SUBSCRIBE()
  )
  const getHostWorkspacesSnapshot = () => (
    readOptionalService<ClientWorkspacesService>(ctx, 'workspaces')?.list?.getSnapshot?.() ?? EMPTY_WORKSPACES_SNAPSHOT
  )
  const useFallbackWorkspaces: UseWorkspacesHook = selector => selector(
    useSyncExternalStore(subscribeHostWorkspaces, getHostWorkspacesSnapshot),
  )

  const openWorkbenchFromSession = (sessionId: string, workspaceId: string) => {
    const layout = readOptionalService<ClientLayoutService>(ctx, 'layout')
    if (!workbenchPreference.getSnapshot() || typeof layout?.selectPanel !== 'function') return
    clearPendingSidebarOpen()
    handoffReadingState(sessionId, workspaceScopeId(workspaceId), { preserveTiled: true })
    workspaceSelection.select(workspaceId)
    bumpWorkbenchFocus()
    try {
      layout.selectPanel(WORKBENCH_PANEL_ID)
    } catch {
      // Main panel may be tearing down concurrently.
    }
  }

  const canOpenSessionTarget = (target: WorkbenchSessionTarget): boolean => {
    const uiWorkspace = readOptionalService<ClientUiWorkspaceService>(ctx, 'uiWorkspace')
    const layout = readOptionalService<ClientLayoutService>(ctx, 'layout')
    if (target.kind === 'workspace') return typeof uiWorkspace?.openWorkspace === 'function'
    return typeof uiWorkspace?.openSession === 'function'
      || (target.current && typeof layout?.selectPanel === 'function')
  }

  const openSessionFromWorkbench = (workspace: WorkbenchWorkspaceItem, target: WorkbenchSessionTarget) => {
    const uiWorkspace = readOptionalService<ClientUiWorkspaceService>(ctx, 'uiWorkspace')
    const layout = readOptionalService<ClientLayoutService>(ctx, 'layout')
    const fromScopeId = workspaceScopeId(workspace.workspaceId)
    const sidebarSurface = ctx.sidebarRight as unknown as SidebarOpenSurface
    clearPendingSidebarOpen()

    if (target.kind === 'session') {
      handoffReadingState(fromScopeId, target.sessionId, { preserveTiled: false })
      if (typeof uiWorkspace?.openSession === 'function') {
        try {
          uiWorkspace.openSession(target.sessionId)
        } catch (error) {
          console.warn('dsh-repo-atelier: could not open target session', error)
          return
        }
      } else if (target.current && typeof layout?.selectPanel === 'function') {
        try {
          layout.selectPanel(null)
        } catch {
          return
        }
      } else {
        return
      }
      cancelPendingSidebarOpen = scheduleSidebarVcsOpen(sidebarSurface, target.sessionId, TAB_KIND)
      return
    }

    if (typeof uiWorkspace?.openWorkspace !== 'function') return
    const token = handoffToken
    let openedSessionId: string | null = null
    void uiWorkspace.openWorkspace(target.workspaceId, sessionId => {
      if (handoffToken !== token) return
      openedSessionId = sessionId
      handoffReadingState(fromScopeId, sessionId, { preserveTiled: false })
    }).then(() => {
      if (handoffToken === token && openedSessionId !== null) {
        cancelPendingSidebarOpen = scheduleSidebarVcsOpen(sidebarSurface, openedSessionId, TAB_KIND)
      }
    }).catch(error => {
      console.warn('dsh-repo-atelier: could not open workspace session', error)
    })
  }

  /**
   * Track the active UI locale so dates and counts follow the language switch.
   * The translate function reads the locale at call time; subscribing makes the
   * caller re-render when the switch happens.
   */
  function useActiveLocale(): string {
    const [locale, setLocale] = useState(() => ctx.locale.getLocale().active)
    useEffect(() => ctx.locale.subscribe(() => {
      setLocale(ctx.locale.getLocale().active)
    }), [])
    return locale
  }

  /**
   * Version control panel living in a right-Sidebar tab.
   *
   * Opening or revealing the page asks the panel to refresh and land keyboard
   * focus after the host has focused its pane. An already visible page starts
   * with that request handled by the initial load.
   */
  function SidebarVcsView(props: SidebarVcsViewProps) {
    const locale = useActiveLocale()
    const info = props.useTabInfo()
    const { tab } = info
    const fullscreen = info.sidebar?.fullscreen === true
    const floating = info.panel?.isFloating === true
    // The overview and the tiled layout ask for the Sidebar's own fullscreen
    // presentation, through the same action as its chrome button.
    const presentation = useMemo<PanelPresentation>(() => ({
      fullscreen,
      floating,
      toggleFullscreen: element => {
        const target = ctx.sidebarRight.commandTarget(element)
        if (target === undefined) return false
        ctx.sidebarRight.toggleFullscreen(target)
        return true
      },
    }), [floating, fullscreen])
    const navRevision = tab.navigation?.revision ?? 0
    const graphTarget = tab.navigation?.params
    const turnGraph = useMemo(() => graphTarget?.scopeId === props.sessionId && Array.isArray(graphTarget.graphs) && navRevision > 0
      ? { ...graphTarget, revision: navRevision } : undefined, [graphTarget, navRevision, props.sessionId])
    const [focusRequest, setFocusRequest] = useState(tab.visible && navRevision > 0 ? 1 : 0)
    const wasVisibleRef = useRef(tab.visible)
    const lastRevisionRef = useRef(tab.visible ? navRevision : 0)

    useEffect(() => {
      const becameVisible = tab.visible && !wasVisibleRef.current
      wasVisibleRef.current = tab.visible
      if (!tab.visible) return
      const navigated = navRevision > 0 && navRevision !== lastRevisionRef.current
      if (navRevision > 0) lastRevisionRef.current = navRevision
      if (becameVisible || navigated) setFocusRequest(value => value + 1)
    }, [navRevision, tab.visible])

    useEffect(() => (
      tab.actions?.bindCommands?.({
        refresh: () => { sendPanelCommand(props.sessionId, 'refresh') },
      })
    ), [props.sessionId, tab.actions])

    const onTitleChange = useCallback((snapshot: TabTitleSnapshot) => {
      tabTitles.set(props.sessionId, snapshot)
    }, [props.sessionId])

    const workbenchEnabled = useSyncExternalStore(workbenchPreference.subscribe, workbenchPreference.getSnapshot)
    const readWorkspaces = props.useWorkspaces ?? useFallbackWorkspaces
    const workspaceItems = readWorkspaces(snapshot => snapshot?.items ?? EMPTY_WORKSPACE_ITEMS)
    const sessionsById = useSyncExternalStore(subscribeHostSessions, getHostSessionsById)
    // Cache sharing stays active even when the left-sidebar global workbench entry is hidden.
    const sessionWorkspace = useMemo(() => {
      const workspaceId = resolveSessionWorkspaceId(workspaceItems, props.sessionId)
      return workspaceId === null ? null : workspaceItems.find(item => item.workspaceId === workspaceId) ?? null
    }, [props.sessionId, workspaceItems])
    const canOpenWorkbench = workbenchEnabled && sessionWorkspace !== null
      && typeof readOptionalService<ClientLayoutService>(ctx, 'layout')?.selectPanel === 'function'
    const panelT = props.t ?? panelTranslate
    const refreshBinding = useSyncExternalStore(subscribeShortcutCatalog, getSidebarRefreshBinding)

    return (
      <LazyPanel part={panel} t={panelT} Button={RetryButton}>
        {({ RepoAtelier, ViewErrorBoundary }) => (
          <ViewErrorBoundary key={props.sessionId} t={panelT}>
            <RepoAtelier
              {...props}
              scopeId={props.sessionId}
              locale={locale}
              visible={tab.visible}
              focusRequest={focusRequest}
              presentation={presentation}
              turnGraph={turnGraph}
              viewJump={canOpenWorkbench ? {
                direction: 'up-left',
                label: panelT('workbench.openInWorkbench'),
                title: panelT('workbench.openInWorkbenchTitle', { name: workspaceDisplayName(sessionWorkspace) }),
                onJump: () => { openWorkbenchFromSession(props.sessionId, sessionWorkspace.workspaceId) },
              } : undefined}
              refreshShortcut={refreshBinding}
              cache={workspaceCache}
              workspaceKey={sessionWorkspace?.path ?? null}
              activityAt={workspaceActivityAt(sessionWorkspace, props.sessionId, sessionsById)}
              onTitleChange={onTitleChange}
            />
          </ViewErrorBoundary>
        )}
      </LazyPanel>
    )
  }

  /**
   * The Sidebar chip's text and branch icon. Subscribes to the per-Session live
   * snapshot store and falls back to `sessionStorage` before the body mounts.
   */
  function VcsTabTitle(props?: SidebarVcsTitleProps) {
    const locale = useActiveLocale()
    const sessionId = props?.sessionId
    const hasSession = typeof sessionId === 'string' && sessionId !== ''
    const [, setRevision] = useState(0)

    useEffect(() => {
      if (!hasSession) return undefined
      return tabTitles.subscribe(sessionId, () => {
        setRevision(value => value + 1)
      })
    }, [hasSession, sessionId])

    const live = hasSession ? tabTitles.get(sessionId) : null
    const snapshot = live ?? (hasSession ? fallbackTabTitleSnapshot(sessionId) : null)
    const view = formatTabTitle(snapshot, props?.t ?? t, locale)

    return (
      <Tooltip label={view.tooltip} side="bottom" delayMs={300} maxWidth={360}>
        <span className="vcs-tab-title">
          <GitBranchIcon size={16} className="vcs-tab-icon" />
          <span className="vcs-tab-label">
            {view.userNamed
              ? scriptRuns(view.label).map((run, index) => (
                <span key={index} data-script={run.script}>{run.text}</span>
              ))
              : view.label}
          </span>
        </span>
      </Tooltip>
    )
  }

  /**
   * The Sidebar tab type: a page opened by kind, with one guide card. The guide
   * is how a user who never opened the panel discovers it.
   */
  const sidebarDefinition: SidebarRightTabDefinition = {
    id: TAB_ID,
    kind: TAB_KIND,
    title: () => t('view.label'),
    guide: [{
      id: GUIDE_ID,
      order: GUIDE_ORDER,
      commandId: COMMAND_ID,
      title: () => t('view.label'),
      description: () => t('sidebar.guide'),
      icon: GitBranchIcon,
    }],
  }

  ctx.effect(
    () => ctx.sidebarRightTabs.register(sidebarDefinition),
    'dsh-repo-atelier: sidebar tab type',
  )

  ctx.effect(() => slots.inject('sidebar.right.pane.tab', () => slots.register({
    name: 'sidebar.right.pane.tab',
    key: TAB_ID,
    locale: PANEL_NS,
  }, SidebarVcsView)), 'dsh-repo-atelier: sidebar tab body')

  ctx.effect(() => slots.inject('sidebar.right.pane.tab.title', () => slots.register({
    name: 'sidebar.right.pane.tab.title',
    key: TAB_ID,
    locale: NS,
  }, VcsTabTitle)), 'dsh-repo-atelier: sidebar tab title')

  // DSH's own dictionaries are bound by namespace name, outside this plugin's typed namespaces.
  const nativeTranslators = new Map<string, Translate>()
  const bindNative = (namespace: string): Translate => {
    const bound = nativeTranslators.get(namespace) ?? (ctx.locale.bind as (name: string) => Translate)(namespace)
    nativeTranslators.set(namespace, bound)
    return bound
  }

  ctx.effect(() => slots.inject(TURN_TAIL_SLOT, () => {
    /**
     * Banner for a Turn that changed files, reading that Turn's recorded
     * repository head and line-diff totals. Clicking it opens the VCS page in
     * the right Sidebar. Changes outside the workspace continue in DSH's own
     * card inside the same frame.
     */
    function ActiveTurnTailEntry(props: TurnTailEntryProps) {
      const locale = useActiveLocale()
      const coordinates = turnChanges(props.turn)
      const turnNumber = coordinates?.turn ?? null
      const seq = coordinates?.seq ?? null
      const [, setRevision] = useState(0)
      // The cache keys a summary by its numbered Turn; a changed Turn always
      // has one, and an unnumbered location caches nothing.
      const summary = turnNumber === null ? null : turnSummaries.get(props.sessionId, turnNumber, seq)
      useEffect(() => {
        if (turnNumber === null) return undefined
        const unsubscribe = turnSummaries.subscribe(props.sessionId, turnNumber, seq, () => {
          setRevision(value => value + 1)
        })
        turnSummaries.observe(props.sessionId, turnNumber, seq)
        return unsubscribe
      }, [props.sessionId, turnNumber, seq])
      const entry = {
        turn: props.turn,
        summary,
        locale,
        t: props.t,
        onOpen: () => {
          // A transcript can be retained in a different pane. Do not send its
          // navigation to the session that happens to be on screen.
          if (ctx.sidebarRight.mounted.getSnapshot() !== props.sessionId) return
          const graphs = summary?.graphs
          ctx.sidebarRight.openTab(TAB_KIND, graphs === undefined ? undefined : {
            params: { scopeId: props.sessionId, graphs },
          })
        },
      }
      const outside = summary?.outside
      const nativeCard = outside === undefined || seq === null ? null : nativeChangesEntry(slots)
      if (outside === undefined || seq === null || nativeCard === null) return <TurnTailChanges {...entry} />
      return (
        <OutsideChangesBoundary fallback={<TurnTailChanges {...entry} />}>
          <TurnTailChanges {...entry} outsideList={(
            <OutsideChangesCard entry={nativeCard} outside={outside} seq={seq} slotProps={props} t={props.t}
              nativeT={bindNative(nativeCard.locale)} />
          )} />
        </OutsideChangesBoundary>
      )
    }

    /** Skip hooks and subscriptions on Turns that changed no files. */
    function TurnTailEntry(props: TurnTailEntryProps): ReactNode {
      if (!turnChangedFiles(props.turn)) return null
      return <ActiveTurnTailEntry {...props} />
    }
    return slots.register({
      name: TURN_TAIL_SLOT,
      id: TURN_TAIL_ID,
      order: TURN_TAIL_ORDER,
      locale: NS,
    }, TurnTailEntry)
  }), 'dsh-repo-atelier: turn tail')

  /** Plugin detail settings panel (`plugins.bundle.config`) toggling the left-sidebar workbench entry. */
  function BundleConfigView(props: BundleConfigSlotProps) {
    return (
      <WorkbenchDetailSettings
        view={props.view}
        preference={workbenchPreference}
        SwitchComponent={hostSwitch}
        t={props.t ?? t}
      />
    )
  }

  /** Full-width global VCS workbench (`main` slot), independent of per-Session right-sidebar tabs. */
  function MainWorkbenchView(props: MainWorkbenchSlotProps) {
    const locale = useActiveLocale()
    const focusRequest = useSyncExternalStore(subscribeWorkbenchFocus, getWorkbenchFocus)
    const closeBinding = useSyncExternalStore(subscribeShortcutCatalog, getCloseBinding)
    const refreshBinding = useSyncExternalStore(subscribeShortcutCatalog, getWorkspaceRefreshBinding)
    const panelT = props.t ?? panelTranslate
    return (
      <LazyPanel part={panel} t={panelT} Button={RetryButton}>
        {({ WorkbenchPage }) => (
          <WorkbenchPage
            t={panelT}
            locale={locale}
            useWorkspaces={props.useWorkspaces}
            icons={primitives ?? undefined}
            workspaceSelection={workspaceSelection}
            closeBinding={closeBinding}
            refreshBinding={refreshBinding}
            workspaceCache={workspaceCache}
            focusRequest={focusRequest}
            getCurrentSessionId={() => {
              const sessions = readOptionalService<ClientSessionList>(ctx, 'sessions')
              return mainSessionId(sessions?.list?.getSnapshot?.())
            }}
            getSessionsById={getHostSessionsById}
            subscribeSessions={subscribeHostSessions}
            canOpenSessionTarget={canOpenSessionTarget}
            onOpenInSession={openSessionFromWorkbench}
          />
        )}
      </LazyPanel>
    )
  }

  ctx.effect(() => slots.inject('plugins.bundle.config', () => slots.register({
    name: 'plugins.bundle.config',
    key: PACKAGE_NAME,
    locale: NS,
  }, BundleConfigView)), 'dsh-repo-atelier: bundle config')

  ctx.effect(() => {
    let disposeMain: (() => void) | undefined
    let disposeNav: (() => void) | undefined
    const unmount = () => {
      disposeNav?.()
      disposeNav = undefined
      disposeMain?.()
      disposeMain = undefined
    }
    const mount = () => {
      if (disposeMain !== undefined) return
      disposeMain = slots.inject('main', () => slots.register({
        name: 'main',
        key: WORKBENCH_PANEL_ID,
        locale: PANEL_NS,
      }, MainWorkbenchView))
      disposeNav = slots.inject('sidebar.panellist', () => slots.register({
        name: 'sidebar.panellist',
        id: WORKBENCH_PANEL_ID,
        order: WORKBENCH_PANEL_ORDER,
        locale: NS,
        label: () => t('workbench.navLabel'),
      }, WorkbenchNavIcon))
    }
    const sync = () => {
      if (workbenchPreference.getSnapshot()) {
        mount()
      } else {
        const layout = readOptionalService<ClientLayoutService>(ctx, 'layout')
        if (layout?.panelInfo?.getSnapshot?.()?.activePanelId === WORKBENCH_PANEL_ID) {
          try { layout.selectPanel?.(null) } catch { /* Layout may already be tearing down. */ }
        }
        unmount()
      }
    }
    sync()
    const unsubscribe = workbenchPreference.subscribe(sync)
    return () => {
      unsubscribe()
      unmount()
    }
  }, 'dsh-repo-atelier: global workbench')

  // The shortcut is optional: without the host services the page keeps its
  // normal registrations and simply has no global key.
  ctx.inject(['shortcuts', 'sessions'], scope => {
    scope.effect(() => registerPanelShortcut(ctx, scope, t), 'dsh-repo-atelier: panel shortcut')
    scope.effect(() => registerLayoutShortcut(ctx, scope, t, OVERVIEW_SHORTCUT_ID, 'shortcut.overview', 'overview'), 'dsh-repo-atelier: overview shortcut')
    scope.effect(() => registerLayoutShortcut(ctx, scope, t, TILE_SHORTCUT_ID, 'shortcut.tile', 'tile'), 'dsh-repo-atelier: tile shortcut')
  })
  ctx.inject(['shortcuts', 'layout'], scope => {
    scope.effect(() => registerWorkbenchShortcut(scope, t, workbenchPreference.getSnapshot), 'dsh-repo-atelier: workbench shortcut')
    scope.effect(() => {
      const layout = readOptionalService<ClientLayoutService>(scope, 'layout')
      if (!layout?.panelInfo) return () => {}
      return registerWorkspaceClose(scope.shortcuts, workspaceSelection, () => (
        workbenchPreference.getSnapshot() && layout.panelInfo?.getSnapshot?.()?.activePanelId === WORKBENCH_PANEL_ID
      ), () => t('shortcut.closeWorkspaceTab'))
    }, 'dsh-repo-atelier: close workspace tab')
    scope.effect(() => {
      const layout = readOptionalService<ClientLayoutService>(scope, 'layout')
      if (!layout?.panelInfo) return () => {}
      return registerWorkspaceRefresh(scope.shortcuts, workspaceSelection, () => (
        workbenchPreference.getSnapshot() && layout.panelInfo?.getSnapshot?.()?.activePanelId === WORKBENCH_PANEL_ID
      ), () => t('shortcut.refreshWorkspaceTab'), workspaceId => {
        sendPanelCommand(workspaceScopeId(workspaceId), 'refresh')
      })
    }, 'dsh-repo-atelier: refresh workspace tab')
  })
}
