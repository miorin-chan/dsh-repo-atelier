/** Baseline panel dictionaries (`en` and `zh`) bundled directly in `client.panel.js`. */
import en from '@miorin/repo-atelier/react/locales/en'
import zh from '@miorin/repo-atelier/react/locales/zh'
import workbenchEn from '../workbench-locales/en.js'
import workbenchZh from '../workbench-locales/zh.js'

/** Repo Atelier's baseline dictionaries merged with the workspace-specific empty state. */
export const PANEL_BASE_DICTIONARIES = Object.freeze({
  en: Object.freeze({ ...en, ...workbenchEn }),
  zh: Object.freeze({ ...zh, ...workbenchZh }),
})
