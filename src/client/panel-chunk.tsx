/**
 * What runs when the panel or the workbench is first shown: both views, their
 * dictionaries and their stylesheet. The build writes this module, and what
 * only it needs, to `client.panel.js`.
 */

import { atelierStyles, DICTIONARIES } from '@miorin/repo-atelier/react'
import panelCss from './panel.css'
import { WORKBENCH_DICTIONARIES } from './workbench-locales.js'

export { RepoAtelier, ViewErrorBoundary } from '@miorin/repo-atelier/react'
export { WorkbenchPage } from './WorkbenchView.jsx'

/** Repo Atelier's dictionaries, and the copy of the workbench around it. */
export const PANEL_DICTIONARIES = Object.freeze({
  en: { ...DICTIONARIES.en, ...WORKBENCH_DICTIONARIES.en },
  zh: { ...DICTIONARIES.zh, ...WORKBENCH_DICTIONARIES.zh },
  ja: { ...DICTIONARIES.ja, ...WORKBENCH_DICTIONARIES.ja },
  es: { ...DICTIONARIES.es, ...WORKBENCH_DICTIONARIES.es },
  fr: { ...DICTIONARIES.fr, ...WORKBENCH_DICTIONARIES.fr },
  de: { ...DICTIONARIES.de, ...WORKBENCH_DICTIONARIES.de },
  ru: { ...DICTIONARIES.ru, ...WORKBENCH_DICTIONARIES.ru },
  pt: { ...DICTIONARIES.pt, ...WORKBENCH_DICTIONARIES.pt },
})

/** Repo Atelier's stylesheet for the host's token prefix, followed by this plugin's rules for it. */
export function panelStyles(tokenPrefix: string): string {
  return `${atelierStyles(tokenPrefix)}\n${panelCss}`
}
