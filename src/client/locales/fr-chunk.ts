/** On-demand French dictionary chunk for `vcs.panel`. */
import atelierFr from '@miorin/repo-atelier/react/locales/fr'
import workbenchFr from '../workbench-locales/fr.js'

/** Merged French dictionary for Repo Atelier and the workspace empty state. */
export const PANEL_LOCALE_DICT = Object.freeze({ ...atelierFr, ...workbenchFr })
