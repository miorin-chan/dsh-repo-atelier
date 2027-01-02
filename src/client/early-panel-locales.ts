/**
 * Repo Atelier copy that shows before the panel loads, in the tab title and the
 * turn-tail entry. Its dictionaries load with the panel, so these entries repeat
 * them; `test/i18n.test.mts` keeps the two equal.
 */

import type { LocaleDict } from '@miorin/repo-atelier/react/shell'

/** English. */
const en: LocaleDict = Object.freeze({
  "view.label": "VCS",
  "tile.title": "Tiled",
  "all.title": "All repositories",
  "all.count.one": "{count} repository",
  "all.count.other": "{count} repositories",
  "top.detached": "Detached HEAD",
  "top.unborn": "No commits yet",
  "top.worktreeSelection": "Worktrees · {count}",
  "worktree.workspaceSelection": "Workspaces · {count}",
  "timeline.changes.one": "{count} changed",
  "timeline.changes.other": "{count} changed",
  "turn.filesChanged.one": "{count} file changed",
  "turn.filesChanged.other": "{count} files changed",
})

/** Chinese. */
const zh: LocaleDict = Object.freeze({
  "view.label": "版本工作台",
  "tile.title": "平铺仓库",
  "all.title": "全部仓库",
  "all.count.other": "{count} 个仓库",
  "top.detached": "分离头指针",
  "top.unborn": "尚无提交",
  "top.worktreeSelection": "工作树 · {count}",
  "worktree.workspaceSelection": "工作区 · {count}",
  "timeline.changes.other": "{count} 个改动",
  "turn.filesChanged.other": "{count} 个文件改动",
})

/** Japanese. */
const ja: LocaleDict = Object.freeze({
  "view.label": "VCS",
  "tile.title": "タイル表示",
  "all.title": "すべてのリポジトリ",
  "all.count.other": "{count} 個のリポジトリ",
  "top.detached": "デタッチ HEAD",
  "top.unborn": "コミットなし",
  "top.worktreeSelection": "作業ツリー · {count}",
  "worktree.workspaceSelection": "ワークスペース · {count}",
  "timeline.changes.other": "{count} 件の変更",
  "turn.filesChanged.other": "{count} 件のファイル変更",
})

/** Spanish. */
const es: LocaleDict = Object.freeze({
  "view.label": "VCS",
  "tile.title": "Mosaico",
  "all.title": "Todos los repositorios",
  "all.count.one": "{count} repositorio",
  "all.count.other": "{count} repositorios",
  "top.detached": "HEAD separado",
  "top.unborn": "Todavía sin commits",
  "top.worktreeSelection": "Árboles de trabajo · {count}",
  "worktree.workspaceSelection": "Espacios de trabajo · {count}",
  "timeline.changes.one": "{count} cambio",
  "timeline.changes.other": "{count} cambios",
  "turn.filesChanged.one": "{count} archivo cambiado",
  "turn.filesChanged.other": "{count} archivos cambiados",
})

/** French. */
const fr: LocaleDict = Object.freeze({
  "view.label": "VCS",
  "tile.title": "Colonnes",
  "all.title": "Tous les dépôts",
  "all.count.one": "{count} dépôt",
  "all.count.other": "{count} dépôts",
  "top.detached": "HEAD détaché",
  "top.unborn": "Aucun commit",
  "top.worktreeSelection": "Arbres de travail · {count}",
  "worktree.workspaceSelection": "Espaces de travail · {count}",
  "timeline.changes.one": "{count} modification",
  "timeline.changes.other": "{count} modifications",
  "turn.filesChanged.one": "{count} fichier modifié",
  "turn.filesChanged.other": "{count} fichiers modifiés",
})

/** German. */
const de: LocaleDict = Object.freeze({
  "view.label": "VCS",
  "tile.title": "Spalten",
  "all.title": "Alle Repositorys",
  "all.count.one": "{count} Repository",
  "all.count.other": "{count} Repositorys",
  "top.detached": "Losgelöster HEAD",
  "top.unborn": "Noch keine Commits",
  "top.worktreeSelection": "Arbeitsbäume · {count}",
  "worktree.workspaceSelection": "Arbeitsbereiche · {count}",
  "timeline.changes.one": "{count} Änderung",
  "timeline.changes.other": "{count} Änderungen",
  "turn.filesChanged.one": "{count} Datei geändert",
  "turn.filesChanged.other": "{count} Dateien geändert",
})

/** Russian. */
const ru: LocaleDict = Object.freeze({
  "view.label": "VCS",
  "tile.title": "Колонки",
  "all.title": "Все репозитории",
  "all.count.one": "{count} репозиторий",
  "all.count.few": "{count} репозитория",
  "all.count.many": "{count} репозиториев",
  "all.count.other": "{count} репозитория",
  "top.detached": "Отделённый HEAD",
  "top.unborn": "Коммитов пока нет",
  "top.worktreeSelection": "Рабочие деревья · {count}",
  "worktree.workspaceSelection": "Рабочие пространства · {count}",
  "timeline.changes.one": "{count} изменение",
  "timeline.changes.few": "{count} изменения",
  "timeline.changes.many": "{count} изменений",
  "timeline.changes.other": "{count} изменения",
  "turn.filesChanged.one": "Изменён {count} файл",
  "turn.filesChanged.few": "Изменено {count} файла",
  "turn.filesChanged.many": "Изменено {count} файлов",
  "turn.filesChanged.other": "Изменено {count} файла",
})

/** Portuguese. */
const pt: LocaleDict = Object.freeze({
  "view.label": "VCS",
  "tile.title": "Colunas",
  "all.title": "Todos os repositórios",
  "all.count.one": "{count} repositório",
  "all.count.other": "{count} repositórios",
  "top.detached": "HEAD separado",
  "top.unborn": "Ainda sem commits",
  "top.worktreeSelection": "Árvores de trabalho · {count}",
  "worktree.workspaceSelection": "Espaços de trabalho · {count}",
  "timeline.changes.one": "{count} alteração",
  "timeline.changes.other": "{count} alterações",
  "turn.filesChanged.one": "{count} arquivo alterado",
  "turn.filesChanged.other": "{count} arquivos alterados",
})

/** Early panel copy keyed by locale id. */
export const EARLY_PANEL_DICTIONARIES = Object.freeze({ en, zh, ja, es, fr, de, ru, pt })
