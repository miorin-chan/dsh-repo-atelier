/**
 * Copy for the DSH entry points around the panel: the sidebar guide card, the
 * session shortcuts, and the turn-tail entry. The panel's own copy comes from
 * Repo Atelier's dictionaries; both register under the `vcs` namespace.
 */

import type { LocaleDict } from '@miorin/repo-atelier/react'

/** English. */
const en: LocaleDict = Object.freeze({
  "turn.openHint": "Open VCS",
  "turn.openGraph": "Open the graph for {name}",
  "turn.chooseGraph": "Choose a repository graph for this turn",
  "turn.graphPartial": "Some changed files could not be matched to a repository",
  "turn.openSummary": "Open VCS (+{added} −{deleted})",
  "shortcut.toggle": "Toggle VCS panel",
  "sidebar.guide": "Working changes, diffs, and commit history.",
  "shortcut.overview": "Toggle VCS overview",
  "shortcut.tile": "Toggle tiled VCS repositories",
})

/** Chinese. */
const zh: LocaleDict = Object.freeze({
  "turn.openHint": "打开版本管理",
  "turn.openGraph": "打开 {name} 的提交图",
  "turn.chooseGraph": "选择本轮改动的仓库提交图",
  "turn.graphPartial": "部分改动文件未能匹配到仓库",
  "turn.openSummary": "打开版本管理（+{added} −{deleted}）",
  "shortcut.toggle": "切换版本管理面板",
  "sidebar.guide": "工作改动、diff 与提交历史。",
  "shortcut.overview": "切换版本管理全景",
  "shortcut.tile": "切换版本管理平铺",
})

/** Japanese. */
const ja: LocaleDict = Object.freeze({
  "turn.openHint": "VCS を開く",
  "turn.openGraph": "{name} のコミットグラフを開く",
  "turn.chooseGraph": "このターンで変更したリポジトリのグラフを選ぶ",
  "turn.graphPartial": "一部の変更ファイルはリポジトリに関連付けられませんでした",
  "turn.openSummary": "VCS を開く（+{added} −{deleted}）",
  "shortcut.toggle": "VCS パネルを切り替え",
  "sidebar.guide": "作業中の変更、差分、コミット履歴。",
  "shortcut.overview": "VCS の全体像を切り替え",
  "shortcut.tile": "VCS のタイル表示を切り替え",
})

/** Spanish. */
const es: LocaleDict = Object.freeze({
  "turn.openHint": "Abrir VCS",
  "turn.openGraph": "Abrir el gráfico de commits de {name}",
  "turn.chooseGraph": "Elegir el gráfico de un repositorio para este turno",
  "turn.graphPartial": "No se pudieron asociar algunos archivos modificados a un repositorio",
  "turn.openSummary": "Abrir VCS (+{added} −{deleted})",
  "shortcut.toggle": "Alternar panel de VCS",
  "sidebar.guide": "Cambios en curso, diferencias e historial de commits.",
  "shortcut.overview": "Alternar el panorama de VCS",
  "shortcut.tile": "Alternar los repositorios en mosaico de VCS",
})

/** French. */
const fr: LocaleDict = Object.freeze({
  "turn.openHint": "Ouvrir VCS",
  "turn.openGraph": "Ouvrir le graphe des commits de {name}",
  "turn.chooseGraph": "Choisir le graphe d’un dépôt pour ce tour",
  "turn.graphPartial": "Certains fichiers modifiés n’ont pas pu être associés à un dépôt",
  "turn.openSummary": "Ouvrir VCS (+{added} −{deleted})",
  "shortcut.toggle": "Basculer le panneau VCS",
  "sidebar.guide": "Modifications en cours, diffs et historique des commits.",
  "shortcut.overview": "Afficher ou masquer la vue d’ensemble VCS",
  "shortcut.tile": "Activer ou désactiver les dépôts VCS en colonnes",
})

/** German. */
const de: LocaleDict = Object.freeze({
  "turn.openHint": "VCS öffnen",
  "turn.openGraph": "Commit-Graph für {name} öffnen",
  "turn.chooseGraph": "Einen Repository-Graphen für diese Runde auswählen",
  "turn.graphPartial": "Einige geänderte Dateien konnten keinem Repository zugeordnet werden",
  "turn.openSummary": "VCS öffnen (+{added} −{deleted})",
  "shortcut.toggle": "VCS-Panel umschalten",
  "sidebar.guide": "Laufende Änderungen, Diffs und Commit-Verlauf.",
  "shortcut.overview": "VCS-Übersicht ein-/ausblenden",
  "shortcut.tile": "VCS-Repositorys nebeneinander ein-/ausschalten",
})

/** Russian. */
const ru: LocaleDict = Object.freeze({
  "turn.openHint": "Открыть VCS",
  "turn.openGraph": "Открыть граф коммитов {name}",
  "turn.chooseGraph": "Выбрать граф репозитория для этого хода",
  "turn.graphPartial": "Не удалось сопоставить некоторые изменённые файлы с репозиториями",
  "turn.openSummary": "Открыть VCS (+{added} −{deleted})",
  "shortcut.toggle": "Переключить панель VCS",
  "sidebar.guide": "Текущие изменения, диффы и история коммитов.",
  "shortcut.overview": "Показать или скрыть обзор VCS",
  "shortcut.tile": "Включить или выключить колонки репозиториев VCS",
})

/** Portuguese. */
const pt: LocaleDict = Object.freeze({
  "turn.openHint": "Abrir VCS",
  "turn.openGraph": "Abrir o grafo de commits de {name}",
  "turn.chooseGraph": "Escolher o grafo de um repositório para este turno",
  "turn.graphPartial": "Não foi possível associar alguns arquivos alterados a um repositório",
  "turn.openSummary": "Abrir VCS (+{added} −{deleted})",
  "shortcut.toggle": "Alternar painel de VCS",
  "sidebar.guide": "Alterações em andamento, diffs e histórico de commits.",
  "shortcut.overview": "Alternar o panorama do VCS",
  "shortcut.tile": "Alternar os repositórios do VCS em colunas",
})

/** Entry-point copy keyed by locale id. */
export const ENTRY_DICTIONARIES = Object.freeze({ en, zh, ja, es, fr, de, ru, pt })
