/** DSH entry points for the Repo Atelier panel, its live tab title and turn banners. */
import { useEffect, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { ShortcutBinding, ShortcutProfile } from '@deepseek-ai/dsh-client-shortcuts/protocol'
import type { SlotComponent, Translate } from '@deepseek-ai/dsh-client-ui-slots'
import { registerAtelier, workspaceScopeId } from '@miorin/dsh-atelier'
import type { WorkspaceIcons } from '@miorin/dsh-atelier'
import { createWorkspaceStore } from '@miorin/dsh-atelier/cache'
import {
  AtelierProvider,
  clearPanelState,
  clearPendingPanelRequests,
  createTabTitleStore,
  createTurnSummaryStore,
  createWorkspaceCache,
  fallbackTabTitleSnapshot,
  formatTabTitle,
  handoffReadingState,
  sendPanelCommand,
  Tooltip,
} from '@miorin/repo-atelier/react/shell'
import type {
  AtelierPrimitives,
  PrimitiveTooltipProps,
  TurnGraphTarget,
} from '@miorin/repo-atelier/react/shell'
import { withKnobsLabels } from '@miorin/dsh-plugin-knobs-ui'
import { EARLY_PANEL_DICTIONARIES } from './early-panel-locales.js'
import { ENTRY_DICTIONARIES } from './entry-locales.js'
import { createPtcChangesDefinition, createTurnChangesDefinition, turnChangedFiles, turnChanges } from './turn.js'
import type { TrackedTurn } from './turn.js'
import { GitBranchIcon, TurnTailChanges } from './TurnTail.jsx'
import { nativeChangesEntry, TURN_TAIL_SLOT } from './native-changes.js'
import { ChangeGroupCard, ChangeGroupsBoundary } from './ChangeGroupCard.jsx'
import { scriptRuns } from '@miorin/workbench-ui/script-runs'
import { createOpenInAppController, waitAndChangeTerminalDirectory } from './repo-actions.js'
import type { TerminalViewLike } from './repo-actions.js'
import { PACKAGE_NAME, WorkbenchDetailSettings } from './WorkbenchEntry.jsx'
import type { HostSwitchProps } from './WorkbenchEntry.jsx'
import entryStyles from './styles.css'

declare const __DSH_LOAD_PANEL__: () => Promise<typeof import('./panel-chunk.jsx')>
declare const __DSH_LOAD_EDITOR__: () => Promise<typeof import('./editor-chunk.js')>
declare const __DSH_LOAD_LOCALE_JA__: () => Promise<typeof import('./locales/ja-chunk.js')>
declare const __DSH_LOAD_LOCALE_DE__: () => Promise<typeof import('./locales/de-chunk.js')>
declare const __DSH_LOAD_LOCALE_ES__: () => Promise<typeof import('./locales/es-chunk.js')>
declare const __DSH_LOAD_LOCALE_FR__: () => Promise<typeof import('./locales/fr-chunk.js')>
declare const __DSH_LOAD_LOCALE_PT__: () => Promise<typeof import('./locales/pt-chunk.js')>
declare const __DSH_LOAD_LOCALE_RU__: () => Promise<typeof import('./locales/ru-chunk.js')>

/** Lazy loaders for non-baseline panel dictionaries, downloaded only when selected. */
const EXTRA_PANEL_LOCALES = Object.freeze({
  ja: () => __DSH_LOAD_LOCALE_JA__(),
  de: () => __DSH_LOAD_LOCALE_DE__(),
  es: () => __DSH_LOAD_LOCALE_ES__(),
  fr: () => __DSH_LOAD_LOCALE_FR__(),
  pt: () => __DSH_LOAD_LOCALE_PT__(),
  ru: () => __DSH_LOAD_LOCALE_RU__(),
})

type ExtraPanelLocale = keyof typeof EXTRA_PANEL_LOCALES

function normalizeExtraPanelLocale(active: string): ExtraPanelLocale | null {
  const base = active.trim().toLowerCase().split(/[-_]/, 1)[0] ?? ''
  return Object.hasOwn(EXTRA_PANEL_LOCALES, base) ? base as ExtraPanelLocale : null
}

/** Lazy loader for CodeMirror, passed into `<RepoAtelier>` so the panel chunk omits it. */
const loadEditor = () => __DSH_LOAD_EDITOR__().then(mod => mod.createEditor)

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
/** Locale namespace of the repository panel, registered when it loads. */
const PANEL_NS = 'vcs.panel'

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
/** Turn-tail entry identity and position (first, where the card used to be). */
const TURN_TAIL_ID = 'dsh-vcs-panel'
const TURN_TAIL_ORDER = -10

/**
 * Per-profile defaults: Command+Shift+G on macOS and Control+Shift+G
 * elsewhere. Linux Web is omitted because DSH's Web binding policy rejects
 * this combination; there the command starts unbound and the user can pick a
 * key in Settings > Shortcuts.
 */
const SHORTCUT_DEFAULTS: Readonly<Partial<Record<ShortcutProfile, ShortcutBinding>>> = Object.freeze({
  'desktop:macos': { code: 'KeyG', modifiers: ['primary', 'shift'] },
  'desktop:windows': { code: 'KeyG', modifiers: ['primary', 'shift'] },
  'desktop:linux': { code: 'KeyG', modifiers: ['primary', 'shift'] },
  'web:macos': { code: 'KeyG', modifiers: ['primary', 'shift'] },
  'web:windows': { code: 'KeyG', modifiers: ['primary', 'shift'] },
})

/** Required client services: slots, locale, the Conversation registries, and the right Sidebar. */
export const inject = ['slots', 'locale', 'uiConversation', 'sidebarRight', 'sidebarRightTabs'] satisfies (keyof Context)[]

type PluginContext = Pick<Context, (typeof inject)[number] | 'effect'>

/** The plugin contributes the turn banner and its settings alongside Atelier's own slots. */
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
  | { readonly name: 'conversation.chat.turnTail'; readonly id: string; readonly order: number; readonly locale: string }
  | { readonly name: 'plugins.bundle.config'; readonly key: string; readonly locale: string }

/** Props handed to the `plugins.bundle.config` keyed slot occupant. */
interface BundleConfigSlotProps {
  view: 'summary' | 'page'
  t?: Translate
}

/** Props of the right-Sidebar tab title. */
interface SidebarVcsTitleProps {
  sessionId?: string
  t?: Translate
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
function hostComponent<Props>(primitives: AtelierPrimitives | null, name: 'Switch' | 'Button'): ComponentType<Props> | undefined {
  const candidate = (primitives as Readonly<Record<string, unknown>> | null)?.[name]
  return typeof candidate === 'function' || (typeof candidate === 'object' && candidate !== null)
    ? candidate as ComponentType<Props>
    : undefined
}

/** Add one stylesheet to the page, and return its removal. */
function addStyles(part: string, css: string): () => void {
  const style = document.createElement('style')
  style.dataset.plugin = part
  style.textContent = css
  document.head.appendChild(style)
  return () => { style.remove() }
}

/** Optional Host-provided client services used to hand off to a newly opened terminal tab. */
interface OptionalTerminalService {
  readonly webTerminals?: {
    view(sessionId: string, key: string, contentId: string): TerminalViewLike
  }
}

interface SidebarTabRecordLike {
  readonly id: string
  readonly kind: string
  readonly contentId: string
}

interface SidebarRightRuntimeLike {
  tabsIn?(sessionId: string): readonly SidebarTabRecordLike[]
  openTabIn?(sessionId: string, kind: string, options?: { readonly paneId?: string }): string | undefined
  openTab(kind: string, options?: { readonly paneId?: string }): void
}

function webTerminalsService(
  ctx: Pick<Context, 'get'> & OptionalTerminalService,
): OptionalTerminalService['webTerminals'] {
  return typeof ctx.get === 'function'
    ? ctx.get('webTerminals') as OptionalTerminalService['webTerminals']
    : ctx.webTerminals
}

export function apply(owner: Context): void {
  const ctx: PluginContext = owner
  // The chat and plugin settings packages declare these two extension slots.
  const slots = ctx.slots as SlotRegistryFace
  const primitives = dshPrimitives()
  const hostSwitch = hostComponent<HostSwitchProps>(primitives, 'Switch')
  ctx.effect(() => ctx.locale.register(NS, LOCALE_DICTIONARIES), 'dsh-repo-atelier: locale')
  ctx.effect(() => addStyles('dsh-repo-atelier', entryStyles), 'dsh-repo-atelier: styles')

  ctx.effect(() => ctx.uiConversation.events.register(createTurnChangesDefinition()), 'dsh-repo-atelier: turn changes')
  ctx.effect(() => ctx.uiConversation.events.register(createPtcChangesDefinition()), 'dsh-repo-atelier: PTC turn changes')

  const turnSummaries = createTurnSummaryStore()
  const workspaceCache = createWorkspaceCache({ createStore: createWorkspaceStore })
  const openInApp = createOpenInAppController()
  const terminalHandoffs = new Set<() => void>()
  ctx.effect(() => () => {
    turnSummaries.dispose()
    workspaceCache.dispose()
    openInApp.dispose()
    for (const stop of [...terminalHandoffs]) stop()
    terminalHandoffs.clear()
    clearPendingPanelRequests()
  }, 'dsh-repo-atelier: turn summaries and workspace cache')

  const t: Translate = ctx.locale.bind(NS)
  const panelTranslate: Translate = ctx.locale.bind(PANEL_NS)
  const tabTitles = createTabTitleStore()
  const consumedNavigations = new WeakMap<AbortSignal, number>()
  ctx.effect(() => () => { tabTitles.dispose() }, 'dsh-repo-atelier: tab titles')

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
      <AtelierProvider tokenPrefix={DSH_TOKEN_PREFIX} primitives={primitives}>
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
      </AtelierProvider>
    )
  }

  /** Tooltip bound to this plugin's host primitives and token prefix for `@miorin/dsh-atelier`. */
  function BoundTooltip(props: PrimitiveTooltipProps) {
    return (
      <AtelierProvider tokenPrefix={DSH_TOKEN_PREFIX} primitives={primitives}>
        <Tooltip {...props} />
      </AtelierProvider>
    )
  }

  // DSH's own dictionaries are bound by namespace name, outside this plugin's typed namespaces.
  const nativeTranslators = new Map<string, Translate>()
  const bindNative = (namespace: string): Translate => {
    const bound = nativeTranslators.get(namespace) ?? (ctx.locale.bind as (name: string) => Translate)(namespace)
    nativeTranslators.set(namespace, bound)
    return bound
  }
  const getOpenInAppTranslate = (): Translate | null => {
    const locale = ctx.locale as { hasNamespace?(name: string): boolean }
    return typeof locale.hasNamespace === 'function' && locale.hasNamespace('open-in-app')
      ? bindNative('open-in-app')
      : null
  }
  const canOpenTerminal = (): boolean => (
    typeof (ctx.sidebarRightTabs as { get?(kind: string): unknown }).get === 'function'
      ? (ctx.sidebarRightTabs as { get(kind: string): unknown }).get('terminal') !== undefined
      : true
  )
  const openRepositoryTerminal = (sessionId: string, paneId: string | undefined, targetPath: string): void => {
    const sidebar = ctx.sidebarRight as unknown as SidebarRightRuntimeLike
    const placement = paneId === undefined ? undefined : { paneId }
    const before = new Set((sidebar.tabsIn?.(sessionId) ?? []).map(tab => tab.id))
    const openedId = typeof sidebar.openTabIn === 'function'
      ? sidebar.openTabIn(sessionId, 'terminal', placement)
      : (sidebar.openTab('terminal', placement), undefined)
    const openedTab = (sidebar.tabsIn?.(sessionId) ?? []).find(tab => (
      openedId !== undefined ? tab.id === openedId : tab.kind === 'terminal' && !before.has(tab.id)
    ))
    const webTerminals = webTerminalsService(owner as unknown as Pick<Context, 'get'> & OptionalTerminalService)
    if (webTerminals === undefined || openedTab === undefined) return
    const view = webTerminals.view(sessionId, openedTab.id, openedTab.contentId)
    let stop: (() => void) | undefined
    const cleanup = (): void => {
      terminalHandoffs.delete(cleanup)
      stop?.()
    }
    terminalHandoffs.add(cleanup)
    stop = waitAndChangeTerminalDirectory({
      state: {
        getSnapshot: () => view.state.getSnapshot(),
        subscribe: listener => view.state.subscribe(listener),
      },
      write: (data, typed) => { view.write(data, typed) },
    }, targetPath, {
      onSettled: () => { terminalHandoffs.delete(cleanup) },
    })
  }

  const atelier = registerAtelier(owner, {
    panelId: 'dsh-repo-atelier-workbench',
    order: 21,
    storagePrefix: 'dsh-repo-atelier.workbench',
    namespace: NS,
    navLabel: () => t('workbench.navLabel'),
    Icon: GitBranchIcon,
    icons: primitives ?? undefined,
    Tooltip: BoundTooltip,
    Button: hostComponent(primitives, 'Button'),
    sidebar: {
      id: 'dsh-vcs-panel', kind: TAB_KIND, guideId: TAB_KIND, order: 15,
      title: () => t('view.label'), description: () => t('sidebar.guide'), Title: VcsTabTitle,
    },
    shortcuts: {
      sidebar: {
        id: 'vcs.view.toggle', label: () => t('shortcut.toggle'), defaults: SHORTCUT_DEFAULTS,
        aliases: ['vcs', 'version control', 'toggle vcs', 'changes'],
      },
      workbench: {
        id: 'vcs.workbench.toggle', label: () => t('shortcut.workbench'),
        aliases: ['vcs', 'workbench', 'version control'],
      },
      close: { id: 'vcs.workbench.closeTab', label: () => t('shortcut.closeWorkspaceTab') },
      refresh: { id: 'vcs.workbench.refresh', label: () => t('shortcut.refreshWorkspaceTab') },
      session: [
        { id: 'vcs.view.overview', label: () => t('shortcut.overview'), aliases: ['vcs', 'overview'],
          run: sessionId => sendPanelCommand(sessionId, 'overview') },
        { id: 'vcs.view.tile', label: () => t('shortcut.tile'), aliases: ['vcs', 'tile'],
          run: sessionId => sendPanelCommand(sessionId, 'tile') },
      ],
    },
    load: __DSH_LOAD_PANEL__,
    install(part) {
      const unregisterBase = part.registerPanelLocale(ctx)
      const removeStyles = addStyles('dsh-repo-atelier/panel', part.panelStyles(DSH_TOKEN_PREFIX))
      const loaded = new Set<ExtraPanelLocale>()
      const inFlight = new Set<ExtraPanelLocale>()
      const cleanups: Array<() => void> = []
      let disposed = false

      const ensureLocale = (active: string): void => {
        const lang = normalizeExtraPanelLocale(active)
        if (lang === null || disposed || loaded.has(lang) || inFlight.has(lang)) return
        inFlight.add(lang)
        EXTRA_PANEL_LOCALES[lang]().then(
          mod => {
            inFlight.delete(lang)
            if (disposed || loaded.has(lang)) return
            loaded.add(lang)
            cleanups.push(ctx.locale.register(PANEL_NS, lang, mod.PANEL_LOCALE_DICT))
          },
          (error: unknown) => {
            inFlight.delete(lang)
            console.warn(`dsh-repo-atelier: failed to load panel locale "${lang}"`, error)
          },
        )
      }

      ensureLocale(ctx.locale.getLocale().active)
      const unsubscribe = ctx.locale.subscribe(() => {
        ensureLocale(ctx.locale.getLocale().active)
      })
      return () => {
        disposed = true
        unsubscribe()
        for (const dispose of cleanups.reverse()) dispose()
        cleanups.length = 0
        unregisterBase()
        removeStyles()
      }
    },
    renderBody: ({ Panel }, body) => (
      <Panel body={body} t={panelTranslate} cache={workspaceCache}
        sidebar={ctx.sidebarRight} tabTitles={tabTitles} consumedNavigations={consumedNavigations}
        tokenPrefix={DSH_TOKEN_PREFIX} primitives={primitives} loadEditor={loadEditor}
        openInApp={openInApp} getOpenInAppTranslate={getOpenInAppTranslate}
        canOpenTerminal={canOpenTerminal()} onOpenTerminal={openRepositoryTerminal} />
    ),
    handoff: handoffReadingState,
    onInvalidate(reason) {
      workspaceCache.markAllDirty()
      if (reason === 'reset') turnSummaries.reset()
    },
    onRemove(workspace) {
      workspaceCache.drop(workspace.path)
      for (const scope of [workspaceScopeId(workspace.workspaceId), ...workspace.sessionIds]) {
        workspaceCache.dropScope(scope)
        clearPendingPanelRequests(scope)
        clearPanelState(scope)
        tabTitles.drop(scope)
      }
    },
  })

  ctx.effect(() => slots.inject(TURN_TAIL_SLOT, () => {
    /**
     * Banner for a Turn that changed files, reading that Turn's recorded
     * repository head and line-diff totals. Clicking it opens the VCS page in
     * the right Sidebar. Git-ignored and outside files use separate
     * native cards inside the same frame.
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
      if (seq === null || (!summary?.ignored && !summary?.outside)) {
        return (
          <AtelierProvider tokenPrefix={DSH_TOKEN_PREFIX} primitives={primitives}>
            <TurnTailChanges {...entry} />
          </AtelierProvider>
        )
      }
      const nativeCard = nativeChangesEntry(slots)
      if (nativeCard === null) {
        return (
          <AtelierProvider tokenPrefix={DSH_TOKEN_PREFIX} primitives={primitives}>
            <TurnTailChanges {...entry} />
          </AtelierProvider>
        )
      }
      const groups = (['ignored', 'outside'] as const).flatMap(kind => {
        const group = summary[kind]
        if (group === undefined) return []
        const card = (
          <ChangeGroupCard key={kind} entry={nativeCard} kind={kind} group={group} seq={seq} slotProps={props}
            t={props.t} nativeT={bindNative(nativeCard.locale)} />
        )
        return [{ group, card }]
      })
      return (
        <AtelierProvider tokenPrefix={DSH_TOKEN_PREFIX} primitives={primitives}>
          <ChangeGroupsBoundary fallback={<TurnTailChanges {...entry} />}>
            <TurnTailChanges {...entry} groups={groups} />
          </ChangeGroupsBoundary>
        </AtelierProvider>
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
        preference={atelier.preference}
        SwitchComponent={hostSwitch}
        t={props.t ?? t}
      />
    )
  }

  ctx.effect(() => slots.inject('plugins.bundle.config', () => slots.register({
    name: 'plugins.bundle.config',
    key: PACKAGE_NAME,
    locale: NS,
  }, BundleConfigView)), 'dsh-repo-atelier: bundle config')
}
