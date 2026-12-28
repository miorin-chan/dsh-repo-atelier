/** Empty repository state specific to workspace browsing. */
import type { LocaleDict } from '@miorin/repo-atelier/react'

/** English. */
const en: LocaleDict = Object.freeze({
  "workbench.noRepos": "No repositories found in this workspace.",
  "workbench.noReposHint": "Use + above to choose a workspace with a repository.",
})

/** Chinese. */
const zh: LocaleDict = Object.freeze({
  "workbench.noRepos": "这个工作区里没有找到仓库。",
  "workbench.noReposHint": "点上方的「＋」选择包含仓库的工作区。",
})

/** Japanese. */
const ja: LocaleDict = Object.freeze({
  "workbench.noRepos": "このワークスペースにリポジトリが見つかりません。",
  "workbench.noReposHint": "上部の「＋」からリポジトリのあるワークスペースを選んでください。",
})

/** Spanish. */
const es: LocaleDict = Object.freeze({
  "workbench.noRepos": "No se encontraron repositorios en este espacio de trabajo.",
  "workbench.noReposHint": "Use el botón + de arriba para elegir un espacio de trabajo con un repositorio.",
})

/** French. */
const fr: LocaleDict = Object.freeze({
  "workbench.noRepos": "Aucun dépôt trouvé dans cet espace de travail.",
  "workbench.noReposHint": "Utilisez le bouton + en haut pour choisir un espace de travail contenant un dépôt.",
})

/** German. */
const de: LocaleDict = Object.freeze({
  "workbench.noRepos": "In diesem Arbeitsbereich wurden keine Repositorys gefunden.",
  "workbench.noReposHint": "Wählen Sie oben über + einen Arbeitsbereich mit einem Repository aus.",
})

/** Russian. */
const ru: LocaleDict = Object.freeze({
  "workbench.noRepos": "В этой рабочей области нет репозиториев.",
  "workbench.noReposHint": "Нажмите «+» вверху и выберите рабочую область с репозиторием.",
})

/** Portuguese. */
const pt: LocaleDict = Object.freeze({
  "workbench.noRepos": "Nenhum repositório encontrado neste espaço de trabalho.",
  "workbench.noReposHint": "Use o botão + acima para escolher um espaço de trabalho com um repositório.",
})

/** Workbench copy keyed by locale id. */
export const WORKBENCH_DICTIONARIES = Object.freeze({ en, zh, ja, es, fr, de, ru, pt })
