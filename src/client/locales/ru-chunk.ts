/** On-demand Russian dictionary chunk for `vcs.panel`. */
import atelierRu from '@miorin/repo-atelier/react/locales/ru'
import workbenchRu from '../workbench-locales/ru.js'

/** Merged Russian dictionary for Repo Atelier and the workspace empty state. */
export const PANEL_LOCALE_DICT = Object.freeze({ ...atelierRu, ...workbenchRu })
