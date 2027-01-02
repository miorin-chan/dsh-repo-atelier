/**
 * Native DSH actions rendered at the right end of a single repository's title
 * row: the built-in terminal button (Session Right Sidebar only) and the
 * external-application split button sharing DSH's `open-in-app` catalog and choice.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ComponentType, ReactNode } from 'react'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import { Tooltip } from '@miorin/repo-atelier/react/shell'
import type { AtelierPrimitives, RepositoryActionTarget } from '@miorin/repo-atelier/react'
import {
  OPEN_IN_APP_FALLBACK_NAMES,
  OPEN_IN_APP_ICON_PREFIX_ROUTE,
  preferredOpenInApp,
} from './repo-actions.js'
import type { OpenInAppController, OpenInAppOutcome } from './repo-actions.js'

interface HostMenuProps {
  className?: string
  open: boolean
  autoFocus?: boolean
  portal?: boolean
  dense?: boolean
  align?: 'start' | 'end'
  onClose(): void
  items: readonly { id: string; label: string; icon?: ReactNode; disabled?: boolean }[]
  onSelect(id: string): void
  anchor: ReactNode
}

interface HostToastProps {
  text: string
  tone?: 'success'
  icon?: ReactNode
  onDone(): void
}

/** Subset of `@deepseek-ai/dsh-client-ui-primitives` consumed by these controls. */
export interface RepoActionPrimitives extends AtelierPrimitives {
  Menu?: ComponentType<HostMenuProps>
  Toast?: ComponentType<HostToastProps>
  isMobileDevice?: () => boolean
  IconTerminalOutlineRegular?: ComponentType<{ size?: number }>
  IconChevronDownOutlineRegular?: ComponentType<{ size?: number }>
  IconRightUpOutlineRegular?: ComponentType<{ size?: number }>
  IconWarningOutlineRegular?: ComponentType<{ size?: number }>
}

interface ToastState {
  readonly seq: number
  readonly kind: 'opened' | 'failed'
}

export interface RepositoryActionsProps {
  readonly repository: RepositoryActionTarget
  readonly t: Translate
  readonly openInApp: OpenInAppController
  readonly getOpenInAppTranslate: () => Translate | null
  readonly primitives: RepoActionPrimitives | null
  readonly onOpenTerminal?: (() => void) | undefined
}

function asComponent<Props>(value: unknown): ComponentType<Props> | undefined {
  return typeof value === 'function' || (typeof value === 'object' && value !== null)
    ? value as ComponentType<Props>
    : undefined
}

function ExternalOpenGlyph({ primitives, size }: { primitives: RepoActionPrimitives | null; size: number }) {
  const Icon = asComponent<{ size?: number }>(primitives?.IconRightUpOutlineRegular)
  if (Icon !== undefined) return <Icon size={size} />
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3H3v10h10v-3" />
      <path d="M9 3h4v4" />
      <path d="M7 9l6-6" />
    </svg>
  )
}

function ChevronDownGlyph({ primitives, size }: { primitives: RepoActionPrimitives | null; size: number }) {
  const Icon = asComponent<{ size?: number }>(primitives?.IconChevronDownOutlineRegular)
  if (Icon !== undefined) return <Icon size={size} />
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 4.5L6 7.5L9 4.5" />
    </svg>
  )
}

function TerminalGlyph({ primitives }: { primitives: RepoActionPrimitives | null }) {
  const Icon = asComponent<{ size?: number }>(primitives?.IconTerminalOutlineRegular)
  if (Icon !== undefined) return <Icon size={14} />
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 4.5L6.5 8L3 11.5" />
      <path d="M8.5 11.5H13" />
    </svg>
  )
}

function WarningGlyph({ primitives }: { primitives: RepoActionPrimitives | null }) {
  const Icon = asComponent<{ size?: number }>(primitives?.IconWarningOutlineRegular)
  return Icon !== undefined ? <Icon size={14} /> : null
}

function ApplicationIcon({ appId, primitives, size }: { appId: string; primitives: RepoActionPrimitives | null; size: number }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <ExternalOpenGlyph primitives={primitives} size={size} />
  return (
    <img
      src={`${OPEN_IN_APP_ICON_PREFIX_ROUTE}/${appId}`}
      width={size}
      height={size}
      className="vcs-open-target-icon"
      alt=""
      draggable={false}
      onError={() => { setFailed(true) }}
    />
  )
}

function resolveAppName(appId: string, nativeT: Translate | null): string {
  const key = `app.${appId}`
  if (nativeT !== null) {
    const label = nativeT(key)
    if (label !== key) return label
  }
  return OPEN_IN_APP_FALLBACK_NAMES[appId] ?? appId
}

function resolveOpenCopy(
  nativeT: Translate | null,
  t: Translate,
  nativeKey: string,
  fallbackKey: string,
  params?: Record<string, unknown>,
): string {
  if (nativeT !== null) {
    const label = nativeT(nativeKey, params)
    if (label !== nativeKey) return label
  }
  return t(fallbackKey, params)
}

/**
 * Compact split button mirroring DSH's `OpenTargetButton` directory control
 * for the active repository's root path.
 */
function RepositoryOpenInAppButton({
  repository, t, openInApp, getOpenInAppTranslate, primitives,
}: Omit<RepositoryActionsProps, 'onOpenTerminal'>) {
  const subscribe = useCallback((listener: () => void) => openInApp.subscribe(listener), [openInApp])
  const getSnapshot = useCallback(() => openInApp.getSnapshot(), [openInApp])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const [menuOpen, setMenuOpen] = useState(false)
  const [toast, setToast] = useState<ToastState | null>(null)
  const toastSeq = useRef(0)
  const anchorRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    openInApp.syncChoice()
    void openInApp.load()
  }, [openInApp])

  const apps = snapshot.apps ?? []
  const preferredId = preferredOpenInApp(apps, snapshot.choice)
  const hasMenu = apps.length > 1
  const busy = snapshot.busy
  const nativeT = getOpenInAppTranslate()

  // Close the fallback menu on outside click or Escape when DSH's Menu primitive is absent.
  const HostMenu = asComponent<HostMenuProps>(primitives?.Menu)
  useEffect(() => {
    if (HostMenu !== undefined || !menuOpen) return undefined
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node | null
      if (target !== null && anchorRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [HostMenu, menuOpen])

  const report = useCallback((outcome: OpenInAppOutcome) => {
    if (outcome.kind === 'skipped') return
    if (outcome.kind === 'opened' && primitives?.isMobileDevice?.() !== true) return
    toastSeq.current += 1
    setToast({ seq: toastSeq.current, kind: outcome.kind })
  }, [primitives])

  const launch = useCallback((appId: string, remember: boolean) => {
    setMenuOpen(false)
    void openInApp.launch(appId, repository.path, remember).then(report)
  }, [openInApp, report, repository.path])

  const onMenuClose = useCallback(() => { setMenuOpen(false) }, [])
  const onMenuSelect = useCallback((id: string) => {
    if (!id.startsWith('app:')) return
    launch(id.slice(4), true)
  }, [launch])

  const dismissToast = useCallback(() => { setToast(null) }, [])

  if (preferredId === undefined) return null

  const preferredName = resolveAppName(preferredId, nativeT)
  const openLabel = resolveOpenCopy(nativeT, t, 'open.title', 'workbench.openInTitle', { app: preferredName })
  const moreLabel = resolveOpenCopy(nativeT, t, 'path.more', 'workbench.openInMore')
  const items = apps.map(id => {
    const name = resolveAppName(id, nativeT)
    return {
      id: `app:${id}`,
      icon: <ApplicationIcon key={id} appId={id} primitives={primitives} size={14} />,
      label: id === preferredId
        ? resolveOpenCopy(nativeT, t, 'path.appDefault', 'workbench.openInDefault', { app: name })
        : name,
    }
  })

  const splitButton = (
    <div
      className="vcs-open-target"
      data-repo-open-in=""
      data-state={busy ? 'busy' : 'idle'}
    >
      <Tooltip label={openLabel} side="bottom" delayMs={350} disabled={menuOpen}>
        <button
          type="button"
          className="vcs-open-target-main"
          data-repo-open-in-main=""
          disabled={busy}
          aria-label={openLabel}
          onClick={() => { launch(preferredId, false) }}
        >
          <ApplicationIcon key={preferredId} appId={preferredId} primitives={primitives} size={13} />
        </button>
      </Tooltip>
      {hasMenu ? (
        <button
          type="button"
          className="vcs-open-target-chevron"
          data-repo-open-in-more=""
          disabled={busy}
          aria-haspopup="menu"
          aria-expanded={menuOpen && !busy}
          aria-label={moreLabel}
          onClick={() => {
            if (!menuOpen) openInApp.syncChoice()
            setMenuOpen(current => !current)
          }}
        >
          <ChevronDownGlyph primitives={primitives} size={10} />
        </button>
      ) : null}
    </div>
  )

  const HostToast = asComponent<HostToastProps>(primitives?.Toast)
  const toastNode = toast === null ? null : (
    HostToast !== undefined ? (
      <HostToast
        key={`repo-open-in-${String(toast.seq)}`}
        text={toast.kind === 'failed'
          ? resolveOpenCopy(nativeT, t, 'path.openError', 'workbench.openInError')
          : resolveOpenCopy(nativeT, t, 'path.opened', 'workbench.openInOpened')}
        {...(toast.kind === 'failed'
          ? { icon: <WarningGlyph primitives={primitives} /> }
          : { tone: 'success' as const })}
        onDone={dismissToast}
      />
    ) : null
  )

  if (HostMenu !== undefined) {
    return (
      <>
        <HostMenu
          className="vcs-open-target-anchor"
          open={menuOpen && !busy && hasMenu}
          autoFocus
          portal
          dense
          align="end"
          onClose={onMenuClose}
          items={items}
          onSelect={onMenuSelect}
          anchor={splitButton}
        />
        {toastNode}
      </>
    )
  }

  return (
    <div ref={anchorRef} className="vcs-open-target-anchor">
      {splitButton}
      {menuOpen && !busy && hasMenu ? (
        <div className="vcs-picker-menu vcs-open-target-menu" role="menu" aria-label={moreLabel}>
          {items.map(item => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="vcs-menu-item"
              onClick={() => { onMenuSelect(item.id) }}
            >
              {item.icon}
              <span className="vcs-menu-item-name">{item.label}</span>
            </button>
          ))}
        </div>
      ) : null}
      {toastNode}
    </div>
  )
}

/**
 * Title-row actions for one repository: built-in terminal icon button
 * (Session Right Sidebar only) followed by the native open-in-app split button.
 */
export function RepositoryActions({
  repository, t, openInApp, getOpenInAppTranslate, primitives, onOpenTerminal,
}: RepositoryActionsProps) {
  const terminalLabel = t('workbench.openTerminal')
  return (
    <>
      {onOpenTerminal === undefined ? null : (
        <Tooltip label={terminalLabel} side="bottom" delayMs={250}>
          <button
            type="button"
            className="vcs-icon-button vcs-repo-terminal-btn"
            data-repo-open-terminal=""
            aria-label={terminalLabel}
            onClick={onOpenTerminal}
          >
            <TerminalGlyph primitives={primitives} />
          </button>
        </Tooltip>
      )}
      <RepositoryOpenInAppButton
        repository={repository}
        t={t}
        openInApp={openInApp}
        getOpenInAppTranslate={getOpenInAppTranslate}
        primitives={primitives}
      />
    </>
  )
}
