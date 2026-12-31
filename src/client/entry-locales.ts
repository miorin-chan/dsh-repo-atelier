/**
 * Copy for the DSH entry points around the panel, which every page loads: the
 * sidebar guide card, the session shortcuts, the turn-tail entry, the
 * workbench's sidebar row, and the plugin detail toggle. It registers under the
 * `vcs` namespace. Repo Atelier adds the panel copy under `vcs.panel`.
 */

import type { LocaleDict } from '@miorin/repo-atelier/react'

/** English. */
const en: LocaleDict = Object.freeze({
  "turn.openHint": "Open VCS",
  "turn.openGraph": "Open the graph for {name}",
  "turn.chooseGraph": "Choose a repository graph for this turn",
  "turn.graphPartial": "Some changed files could not be matched to a repository",
  "turn.openSummary": "Open VCS (+{added} −{deleted})",
  "turn.ignoredFiles": "Edits ignored by version control ({count} files)",
  "turn.ignoredFile": "Edits ignored by version control · {name}",
  "turn.outsideFiles": "{count} files edited outside the workspace",
  "turn.outsideFile": "Edited {name} outside the workspace",
  "shortcut.toggle": "Toggle VCS panel",
  "sidebar.guide": "Working changes, diffs, and commit history.",
  "shortcut.overview": "Toggle VCS Repositories column",
  "shortcut.tile": "Toggle tiled VCS repositories",
  "shortcut.workbench": "Toggle VCS workbench",
  "shortcut.closeWorkspaceTab": "Close active VCS workspace tab",
  "shortcut.refreshWorkspaceTab": "Refresh active VCS workspace tab",
  "workbench.navLabel": "VCS workbench",
  "settings.section": "Workbench",
  "settings.workbenchTitle": "Show VCS workbench in sidebar",
  "settings.workbenchHint": "Add a standalone entry in the left sidebar to switch workspaces and browse changes outside a conversation. Turning this off leaves the right-sidebar tab unchanged.",
})

/** Chinese. */
const zh: LocaleDict = Object.freeze({
  "turn.openHint": "打开版本工作台",
  "turn.openGraph": "打开 {name} 的提交图",
  "turn.chooseGraph": "选择本轮改动的仓库提交图",
  "turn.graphPartial": "部分改动文件未能匹配到仓库",
  "turn.openSummary": "打开版本工作台（+{added} −{deleted}）",
  "turn.ignoredFiles": "被版本控制忽略的编辑（{count} 个文件）",
  "turn.ignoredFile": "被版本控制忽略的编辑 · {name}",
  "turn.outsideFiles": "工作区外已编辑 {count} 个文件",
  "turn.outsideFile": "工作区外已编辑 {name}",
  "shortcut.toggle": "切换右侧栏版本工作台",
  "sidebar.guide": "工作改动、diff 与提交历史。",
  "shortcut.overview": "切换版本工作台仓库栏",
  "shortcut.tile": "切换版本工作台平铺",
  "shortcut.workbench": "切换全局版本工作台",
  "shortcut.closeWorkspaceTab": "关闭版本工作台当前工作区标签页",
  "shortcut.refreshWorkspaceTab": "刷新版本工作台当前工作区标签页",
  "workbench.navLabel": "版本工作台",
  "settings.section": "版本工作台",
  "settings.workbenchTitle": "在左侧栏显示版本工作台",
  "settings.workbenchHint": "在左侧栏面板列表中添加独立入口，可脱离对话直接切换工作区并浏览改动与历史。关闭不影响会话右侧栏。",
})

/** Japanese. */
const ja: LocaleDict = Object.freeze({
  "turn.openHint": "VCS を開く",
  "turn.openGraph": "{name} のコミットグラフを開く",
  "turn.chooseGraph": "このターンで変更したリポジトリのグラフを選ぶ",
  "turn.graphPartial": "一部の変更ファイルはリポジトリに関連付けられませんでした",
  "turn.openSummary": "VCS を開く（+{added} −{deleted}）",
  "turn.ignoredFiles": "バージョン管理で無視された編集（{count} ファイル）",
  "turn.ignoredFile": "バージョン管理で無視された編集 · {name}",
  "turn.outsideFiles": "ワークスペース外で{count}ファイルを編集しました",
  "turn.outsideFile": "ワークスペース外の{name}を編集しました",
  "shortcut.toggle": "VCS パネルを切り替え",
  "sidebar.guide": "作業中の変更、差分、コミット履歴。",
  "shortcut.overview": "VCS のリポジトリ列を切り替え",
  "shortcut.tile": "VCS のタイル表示を切り替え",
  "shortcut.workbench": "VCS ワークベンチを切り替え",
  "shortcut.closeWorkspaceTab": "VCS ワークベンチの現在のワークスペースタブを閉じる",
  "shortcut.refreshWorkspaceTab": "VCS ワークベンチの現在のワークスペースタブを更新",
  "workbench.navLabel": "VCS ワークベンチ",
  "settings.section": "ワークベンチ",
  "settings.workbenchTitle": "左サイドバーに VCS ワークベンチを表示",
  "settings.workbenchHint": "左サイドバーに独立した入口を追加し、会話の外からワークスペースを切り替えて変更と履歴を確認できます。オフにしても右サイドバーのタブは変わりません。",
})

/** Spanish. */
const es: LocaleDict = Object.freeze({
  "turn.openHint": "Abrir VCS",
  "turn.openGraph": "Abrir el gráfico de commits de {name}",
  "turn.chooseGraph": "Elegir el gráfico de un repositorio para este turno",
  "turn.graphPartial": "No se pudieron asociar algunos archivos modificados a un repositorio",
  "turn.openSummary": "Abrir VCS (+{added} −{deleted})",
  "turn.ignoredFiles": "Ediciones ignoradas por el control de versiones ({count} archivos)",
  "turn.ignoredFile": "Ediciones ignoradas por el control de versiones · {name}",
  "turn.outsideFiles": "{count} archivos editados fuera del espacio de trabajo",
  "turn.outsideFile": "{name} editado fuera del espacio de trabajo",
  "shortcut.toggle": "Alternar panel de VCS",
  "sidebar.guide": "Cambios en curso, diferencias e historial de commits.",
  "shortcut.overview": "Alternar la columna Repositorios de VCS",
  "shortcut.tile": "Alternar los repositorios en mosaico de VCS",
  "shortcut.workbench": "Alternar el espacio de VCS",
  "shortcut.closeWorkspaceTab": "Cerrar la pestaña del espacio de trabajo activo en VCS",
  "shortcut.refreshWorkspaceTab": "Actualizar la pestaña del espacio de trabajo activo en VCS",
  "workbench.navLabel": "Espacio de VCS",
  "settings.section": "Espacio de VCS",
  "settings.workbenchTitle": "Mostrar el espacio de VCS en la barra lateral",
  "settings.workbenchHint": "Agrega una entrada independiente en la barra lateral izquierda para cambiar de espacio de trabajo y revisar cambios fuera de una conversación. Desactivarlo no afecta la pestaña de la barra lateral derecha.",
})

/** French. */
const fr: LocaleDict = Object.freeze({
  "turn.openHint": "Ouvrir VCS",
  "turn.openGraph": "Ouvrir le graphe des commits de {name}",
  "turn.chooseGraph": "Choisir le graphe d’un dépôt pour ce tour",
  "turn.graphPartial": "Certains fichiers modifiés n’ont pas pu être associés à un dépôt",
  "turn.openSummary": "Ouvrir VCS (+{added} −{deleted})",
  "turn.ignoredFiles": "Modifications ignorées par le contrôle de version ({count} fichiers)",
  "turn.ignoredFile": "Modifications ignorées par le contrôle de version · {name}",
  "turn.outsideFiles": "{count} fichiers modifiés hors de l’espace de travail",
  "turn.outsideFile": "{name} modifié hors de l’espace de travail",
  "shortcut.toggle": "Basculer le panneau VCS",
  "sidebar.guide": "Modifications en cours, diffs et historique des commits.",
  "shortcut.overview": "Afficher ou masquer la colonne des dépôts VCS",
  "shortcut.tile": "Activer ou désactiver les dépôts VCS en colonnes",
  "shortcut.workbench": "Basculer l’espace VCS",
  "shortcut.closeWorkspaceTab": "Fermer l’onglet de l’espace de travail actif dans VCS",
  "shortcut.refreshWorkspaceTab": "Actualiser l’onglet de l’espace de travail actif dans VCS",
  "workbench.navLabel": "Espace VCS",
  "settings.section": "Espace VCS",
  "settings.workbenchTitle": "Afficher l’espace VCS dans la barre latérale",
  "settings.workbenchHint": "Ajoute une entrée dédiée dans la barre latérale gauche pour changer d’espace de travail et consulter les modifications hors d’une conversation. La désactivation laisse l’onglet de la barre latérale droite intact.",
})

/** German. */
const de: LocaleDict = Object.freeze({
  "turn.openHint": "VCS öffnen",
  "turn.openGraph": "Commit-Graph für {name} öffnen",
  "turn.chooseGraph": "Einen Repository-Graphen für diese Runde auswählen",
  "turn.graphPartial": "Einige geänderte Dateien konnten keinem Repository zugeordnet werden",
  "turn.openSummary": "VCS öffnen (+{added} −{deleted})",
  "turn.ignoredFiles": "Von der Versionsverwaltung ignorierte Änderungen ({count} Dateien)",
  "turn.ignoredFile": "Von der Versionsverwaltung ignorierte Änderungen · {name}",
  "turn.outsideFiles": "{count} Dateien außerhalb des Arbeitsbereichs bearbeitet",
  "turn.outsideFile": "{name} außerhalb des Arbeitsbereichs bearbeitet",
  "shortcut.toggle": "VCS-Panel umschalten",
  "sidebar.guide": "Laufende Änderungen, Diffs und Commit-Verlauf.",
  "shortcut.overview": "VCS-Spalte „Repositorys“ ein-/ausblenden",
  "shortcut.tile": "VCS-Repositorys nebeneinander ein-/ausschalten",
  "shortcut.workbench": "VCS-Arbeitsbereich umschalten",
  "shortcut.closeWorkspaceTab": "Aktiven Arbeitsbereich-Tab in der VCS-Ansicht schließen",
  "shortcut.refreshWorkspaceTab": "Aktiven Arbeitsbereich-Tab in der VCS-Ansicht aktualisieren",
  "workbench.navLabel": "VCS-Arbeitsbereich",
  "settings.section": "Arbeitsbereich",
  "settings.workbenchTitle": "VCS-Arbeitsbereich in der Seitenleiste anzeigen",
  "settings.workbenchHint": "Fügt links einen eigenen Eintrag hinzu, um unabhängig von einer Unterhaltung Arbeitsbereiche zu wechseln und Änderungen zu lesen. Das Ausblenden lässt den Tab in der rechten Seitenleiste unverändert.",
})

/** Russian. */
const ru: LocaleDict = Object.freeze({
  "turn.openHint": "Открыть VCS",
  "turn.openGraph": "Открыть граф коммитов {name}",
  "turn.chooseGraph": "Выбрать граф репозитория для этого хода",
  "turn.graphPartial": "Не удалось сопоставить некоторые изменённые файлы с репозиториями",
  "turn.openSummary": "Открыть VCS (+{added} −{deleted})",
  "turn.ignoredFiles": "Правки, игнорируемые системой контроля версий (файлов: {count})",
  "turn.ignoredFile": "Правки, игнорируемые системой контроля версий · {name}",
  "turn.outsideFiles": "Изменено файлов вне рабочей области: {count}",
  "turn.outsideFile": "Изменён вне рабочей области: {name}",
  "shortcut.toggle": "Переключить панель VCS",
  "sidebar.guide": "Текущие изменения, диффы и история коммитов.",
  "shortcut.overview": "Показать или скрыть столбец репозиториев VCS",
  "shortcut.tile": "Включить или выключить колонки репозиториев VCS",
  "shortcut.workbench": "Переключить рабочую область VCS",
  "shortcut.closeWorkspaceTab": "Закрыть вкладку текущей рабочей области VCS",
  "shortcut.refreshWorkspaceTab": "Обновить вкладку текущей рабочей области VCS",
  "workbench.navLabel": "Рабочая область VCS",
  "settings.section": "Рабочая область VCS",
  "settings.workbenchTitle": "Показывать рабочую область VCS на боковой панели",
  "settings.workbenchHint": "Добавляет отдельный пункт в левую боковую панель, чтобы переключать рабочие области и просматривать изменения вне диалога. Отключение не затрагивает вкладку справа.",
})

/** Portuguese. */
const pt: LocaleDict = Object.freeze({
  "turn.openHint": "Abrir VCS",
  "turn.openGraph": "Abrir o grafo de commits de {name}",
  "turn.chooseGraph": "Escolher o grafo de um repositório para este turno",
  "turn.graphPartial": "Não foi possível associar alguns arquivos alterados a um repositório",
  "turn.openSummary": "Abrir VCS (+{added} −{deleted})",
  "turn.ignoredFiles": "Edições ignoradas pelo controle de versão ({count} arquivos)",
  "turn.ignoredFile": "Edições ignoradas pelo controle de versão · {name}",
  "turn.outsideFiles": "{count} arquivos editados fora do espaço de trabalho",
  "turn.outsideFile": "{name} editado fora do espaço de trabalho",
  "shortcut.toggle": "Alternar painel de VCS",
  "sidebar.guide": "Alterações em andamento, diffs e histórico de commits.",
  "shortcut.overview": "Alternar a coluna Repositórios do VCS",
  "shortcut.tile": "Alternar os repositórios do VCS em colunas",
  "shortcut.workbench": "Alternar espaço VCS",
  "shortcut.closeWorkspaceTab": "Fechar a aba do espaço de trabalho ativo no VCS",
  "shortcut.refreshWorkspaceTab": "Atualizar a aba do espaço de trabalho ativo no VCS",
  "workbench.navLabel": "Espaço VCS",
  "settings.section": "Espaço VCS",
  "settings.workbenchTitle": "Mostrar espaço VCS na barra lateral",
  "settings.workbenchHint": "Adiciona uma entrada independente na barra lateral esquerda para alternar espaços de trabalho e ver alterações fora de uma conversa. Desativar mantém a aba da barra lateral direita inalterada.",
})

/** Entry-point copy keyed by locale id. */
export const ENTRY_DICTIONARIES = Object.freeze({ en, zh, ja, es, fr, de, ru, pt })
