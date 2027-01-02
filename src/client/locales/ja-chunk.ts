/** On-demand Japanese dictionary chunk for `vcs.panel`. */
import atelierJa from '@miorin/repo-atelier/react/locales/ja'
import workbenchJa from '../workbench-locales/ja.js'

/** Merged Japanese dictionary for Repo Atelier and the workspace empty state. */
export const PANEL_LOCALE_DICT = Object.freeze({ ...atelierJa, ...workbenchJa })
