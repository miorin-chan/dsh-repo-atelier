/**
 * Both Atelier surfaces load the same panel, dictionaries and stylesheet.
 */

import { useCallback, useMemo } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots'
import type { AtelierBodyProps } from '@miorin/dsh-atelier'
import { atelierStyles, DICTIONARIES, RepoAtelier, ViewErrorBoundary } from '@miorin/repo-atelier/react'
import type { PanelPresentation, TabTitleSnapshot, TabTitleStore, WorkspaceCache } from '@miorin/repo-atelier/react'
import panelCss from './panel.css'
import { WORKBENCH_DICTIONARIES } from './workbench-locales.js'

interface PanelProps {
  body: AtelierBodyProps
  t: Translate
  sidebar: Context['sidebarRight']
  cache: WorkspaceCache
  tabTitles: TabTitleStore
  consumedNavigations: WeakMap<AbortSignal, number>
}

export function Panel({ body, t, sidebar, cache, tabTitles, consumedNavigations }: PanelProps) {
  const { scopeId, locale, visible, focusRequest, refresh, refreshShortcut, activityAt, viewJump } = body
  const workspaceKey = body.kind === 'workspace' ? body.workspace.path : body.cwd
  const info = body.kind === 'session' ? body.info : undefined
  const fullscreen = info?.sidebar?.fullscreen
  const floating = info?.panel?.isFloating
  const presentation = useMemo<PanelPresentation>(() => ({
    fullscreen: fullscreen === true,
    floating: floating === true,
    toggleFullscreen(element) {
      const target = sidebar.commandTarget(element)
      if (target === undefined) return false
      sidebar.toggleFullscreen(target)
      return true
    },
  }), [floating, fullscreen, sidebar])
  // DSH can replace a hidden tab's snapshot without a new navigation. The signal
  // identifies the tab's lifetime, and each explicit open advances its revision.
  const signal = info?.tab.signal
  const revision = info?.tab.navigation?.revision ?? 0
  const params = info?.tab.navigation?.params
  const turnGraph = useMemo(() => {
    if (!signal || consumedNavigations.get(signal) === revision) return undefined
    if (params?.scopeId !== scopeId || !Array.isArray(params.graphs) || revision <= 0) return undefined
    return { ...params, revision, onConsumed: () => { consumedNavigations.set(signal, revision) } }
  }, [consumedNavigations, params, revision, scopeId, signal])
  const publishTitle = useCallback((snapshot: TabTitleSnapshot) => {
    tabTitles.set(scopeId, snapshot)
  }, [scopeId, tabTitles])
  const workspaceTranslate = useCallback<Translate>((key, values) => {
    if (key === 'empty.repository') return t('workbench.noRepos')
    if (key === 'empty.repositoryHint') return t('workbench.noReposHint')
    return t(key, values)
  }, [t])

  return (
    <ViewErrorBoundary key={JSON.stringify([scopeId, workspaceKey])} t={t}>
      <RepoAtelier
        scopeId={scopeId}
        sessionScope={body.kind === 'session'}
        locale={locale}
        visible={visible}
        focusRequest={focusRequest}
        refresh={refresh}
        refreshShortcut={refreshShortcut}
        cache={cache}
        workspaceKey={workspaceKey}
        activityAt={activityAt}
        viewJump={viewJump}
        {...(body.kind === 'session'
          ? { t, presentation, turnGraph, onTitleChange: publishTitle }
          : { t: workspaceTranslate, headerLeading: false })}
      />
    </ViewErrorBoundary>
  )
}

/** Repo Atelier's dictionaries and the workspace-specific empty state. */
const PANEL_DICTIONARIES = Object.freeze({
  en: { ...DICTIONARIES.en, ...WORKBENCH_DICTIONARIES.en },
  zh: { ...DICTIONARIES.zh, ...WORKBENCH_DICTIONARIES.zh },
  ja: { ...DICTIONARIES.ja, ...WORKBENCH_DICTIONARIES.ja },
  es: { ...DICTIONARIES.es, ...WORKBENCH_DICTIONARIES.es },
  fr: { ...DICTIONARIES.fr, ...WORKBENCH_DICTIONARIES.fr },
  de: { ...DICTIONARIES.de, ...WORKBENCH_DICTIONARIES.de },
  ru: { ...DICTIONARIES.ru, ...WORKBENCH_DICTIONARIES.ru },
  pt: { ...DICTIONARIES.pt, ...WORKBENCH_DICTIONARIES.pt },
})

export function registerPanelLocale(ctx: Pick<Context, 'locale'>) {
  return ctx.locale.register('vcs.panel', PANEL_DICTIONARIES)
}

/** Repo Atelier's stylesheet for the host's token prefix, followed by this plugin's rules for it. */
export function panelStyles(tokenPrefix: string): string {
  return `${atelierStyles(tokenPrefix)}\n${panelCss}`
}
