/**
 * Copy for the global VCS workbench around Repo Atelier's columns, and for the
 * ways between it and a session. It loads with the panel.
 */

import type { LocaleDict } from '@miorin/repo-atelier/react'

/** English. */
const en: LocaleDict = Object.freeze({
  "workbench.tabList": "Workspaces",
  "workbench.chooseWorkspace": "Choose workspace",
  "workbench.openTab": "Open workspace tab",
  "workbench.closeTab": "Close {name} tab",
  "workbench.opened": "Open",
  "workbench.noRepos": "No repositories found in this workspace.",
  "workbench.noReposHint": "Use + above to choose a workspace with a repository.",
  "workbench.currentSession": "Current session",
  "workbench.searchPlaceholder": "Filter workspaces…",
  "workbench.searchEmpty": "No matching workspaces",
  "workbench.emptyTitle": "No workspaces available",
  "workbench.emptyHint": "Add a workspace in the left sidebar to switch to it and browse its changes and history here.",
  "workbench.errorTitle": "Unable to load workspaces",
  "workbench.openInWorkbench": "Open in VCS workbench",
  "workbench.openInWorkbenchTitle": "Open {name} in VCS workbench",
  "workbench.openInSession": "Open in session sidebar",
  "workbench.openInSessionTitle": "Open in session sidebar ({name})",
  "workbench.returnToCurrentSession": "Return to current session sidebar",
  "workbench.returnToCurrentSessionTitle": "Return to current session sidebar ({name})",
  "workbench.openInNewSessionTitle": "Open in a new session sidebar",
})

/** Chinese. */
const zh: LocaleDict = Object.freeze({
  "workbench.tabList": "工作区",
  "workbench.chooseWorkspace": "选择工作区",
  "workbench.openTab": "打开工作区标签页",
  "workbench.closeTab": "关闭「{name}」标签页",
  "workbench.opened": "已打开",
  "workbench.noRepos": "这个工作区里没有找到仓库。",
  "workbench.noReposHint": "点上方的「＋」选择包含仓库的工作区。",
  "workbench.currentSession": "当前会话",
  "workbench.searchPlaceholder": "筛选工作区…",
  "workbench.searchEmpty": "没有匹配的工作区",
  "workbench.emptyTitle": "暂无可用工作区",
  "workbench.emptyHint": "先在左侧栏添加工作区，即可在这里切换并浏览其版本改动与历史。",
  "workbench.errorTitle": "无法读取工作区列表",
  "workbench.openInWorkbench": "在全局版本工作台打开",
  "workbench.openInWorkbenchTitle": "在全局版本工作台打开「{name}」",
  "workbench.openInSession": "在会话右侧栏打开",
  "workbench.openInSessionTitle": "在会话右侧栏打开（{name}）",
  "workbench.returnToCurrentSession": "返回当前会话右侧栏",
  "workbench.returnToCurrentSessionTitle": "返回当前会话右侧栏（{name}）",
  "workbench.openInNewSessionTitle": "在新会话右侧栏打开",
})

/** Japanese. */
const ja: LocaleDict = Object.freeze({
  "workbench.tabList": "ワークスペース",
  "workbench.chooseWorkspace": "ワークスペースを選択",
  "workbench.openTab": "ワークスペースのタブを開く",
  "workbench.closeTab": "「{name}」タブを閉じる",
  "workbench.opened": "開いています",
  "workbench.noRepos": "このワークスペースにリポジトリが見つかりません。",
  "workbench.noReposHint": "上部の「＋」からリポジトリのあるワークスペースを選んでください。",
  "workbench.currentSession": "現在のセッション",
  "workbench.searchPlaceholder": "ワークスペースを絞り込み…",
  "workbench.searchEmpty": "一致するワークスペースがありません",
  "workbench.emptyTitle": "利用可能なワークスペースがありません",
  "workbench.emptyHint": "左サイドバーでワークスペースを追加すると、ここで切り替えて変更と履歴を確認できます。",
  "workbench.errorTitle": "ワークスペース一覧を読み込めません",
  "workbench.openInWorkbench": "VCS ワークベンチで開く",
  "workbench.openInWorkbenchTitle": "VCS ワークベンチで「{name}」を開く",
  "workbench.openInSession": "セッションの右サイドバーで開く",
  "workbench.openInSessionTitle": "セッションの右サイドバーで開く（{name}）",
  "workbench.returnToCurrentSession": "現在のセッションの右サイドバーに戻る",
  "workbench.returnToCurrentSessionTitle": "現在のセッションの右サイドバーに戻る（{name}）",
  "workbench.openInNewSessionTitle": "新しいセッションの右サイドバーで開く",
})

/** Spanish. */
const es: LocaleDict = Object.freeze({
  "workbench.tabList": "Espacios de trabajo",
  "workbench.chooseWorkspace": "Elegir espacio de trabajo",
  "workbench.openTab": "Abrir pestaña de espacio de trabajo",
  "workbench.closeTab": "Cerrar la pestaña «{name}»",
  "workbench.opened": "Abierto",
  "workbench.noRepos": "No se encontraron repositorios en este espacio de trabajo.",
  "workbench.noReposHint": "Use el botón + de arriba para elegir un espacio de trabajo con un repositorio.",
  "workbench.currentSession": "Sesión actual",
  "workbench.searchPlaceholder": "Filtrar espacios de trabajo…",
  "workbench.searchEmpty": "No hay espacios de trabajo coincidentes",
  "workbench.emptyTitle": "No hay espacios de trabajo disponibles",
  "workbench.emptyHint": "Agrega un espacio de trabajo en la barra lateral izquierda para cambiar a él y revisar sus cambios e historial aquí.",
  "workbench.errorTitle": "No se pudieron cargar los espacios de trabajo",
  "workbench.openInWorkbench": "Abrir en el espacio de VCS",
  "workbench.openInWorkbenchTitle": "Abrir {name} en el espacio de VCS",
  "workbench.openInSession": "Abrir en la barra lateral de la sesión",
  "workbench.openInSessionTitle": "Abrir en la barra lateral de la sesión ({name})",
  "workbench.returnToCurrentSession": "Volver a la barra lateral de la sesión actual",
  "workbench.returnToCurrentSessionTitle": "Volver a la barra lateral de la sesión actual ({name})",
  "workbench.openInNewSessionTitle": "Abrir en la barra lateral de una nueva sesión",
})

/** French. */
const fr: LocaleDict = Object.freeze({
  "workbench.tabList": "Espaces de travail",
  "workbench.chooseWorkspace": "Choisir un espace de travail",
  "workbench.openTab": "Ouvrir un onglet d’espace de travail",
  "workbench.closeTab": "Fermer l’onglet « {name} »",
  "workbench.opened": "Ouvert",
  "workbench.noRepos": "Aucun dépôt trouvé dans cet espace de travail.",
  "workbench.noReposHint": "Utilisez le bouton + en haut pour choisir un espace de travail contenant un dépôt.",
  "workbench.currentSession": "Session actuelle",
  "workbench.searchPlaceholder": "Filtrer les espaces de travail…",
  "workbench.searchEmpty": "Aucun espace de travail correspondant",
  "workbench.emptyTitle": "Aucun espace de travail disponible",
  "workbench.emptyHint": "Ajoutez un espace de travail dans la barre latérale gauche pour y basculer et consulter ses modifications et son historique ici.",
  "workbench.errorTitle": "Impossible de charger les espaces de travail",
  "workbench.openInWorkbench": "Ouvrir dans l’espace VCS",
  "workbench.openInWorkbenchTitle": "Ouvrir {name} dans l’espace VCS",
  "workbench.openInSession": "Ouvrir dans la barre latérale de session",
  "workbench.openInSessionTitle": "Ouvrir dans la barre latérale de session ({name})",
  "workbench.returnToCurrentSession": "Revenir à la barre latérale de la session actuelle",
  "workbench.returnToCurrentSessionTitle": "Revenir à la barre latérale de la session actuelle ({name})",
  "workbench.openInNewSessionTitle": "Ouvrir dans la barre latérale d’une nouvelle session",
})

/** German. */
const de: LocaleDict = Object.freeze({
  "workbench.tabList": "Arbeitsbereiche",
  "workbench.chooseWorkspace": "Arbeitsbereich auswählen",
  "workbench.openTab": "Arbeitsbereich im Tab öffnen",
  "workbench.closeTab": "Tab „{name}“ schließen",
  "workbench.opened": "Geöffnet",
  "workbench.noRepos": "In diesem Arbeitsbereich wurden keine Repositorys gefunden.",
  "workbench.noReposHint": "Wählen Sie oben über + einen Arbeitsbereich mit einem Repository aus.",
  "workbench.currentSession": "Aktuelle Sitzung",
  "workbench.searchPlaceholder": "Arbeitsbereiche filtern…",
  "workbench.searchEmpty": "Keine passenden Arbeitsbereiche",
  "workbench.emptyTitle": "Keine Arbeitsbereiche verfügbar",
  "workbench.emptyHint": "Fügen Sie in der linken Seitenleiste einen Arbeitsbereich hinzu, um hier zwischen Arbeitsbereichen zu wechseln und Änderungen sowie Verlauf zu prüfen.",
  "workbench.errorTitle": "Arbeitsbereiche konnten nicht geladen werden",
  "workbench.openInWorkbench": "Im VCS-Arbeitsbereich öffnen",
  "workbench.openInWorkbenchTitle": "{name} im VCS-Arbeitsbereich öffnen",
  "workbench.openInSession": "In der rechten Sitzungsleiste öffnen",
  "workbench.openInSessionTitle": "In der rechten Sitzungsleiste öffnen ({name})",
  "workbench.returnToCurrentSession": "Zur aktuellen Sitzungsleiste zurückkehren",
  "workbench.returnToCurrentSessionTitle": "Zur aktuellen Sitzungsleiste zurückkehren ({name})",
  "workbench.openInNewSessionTitle": "In einer neuen Sitzungsleiste öffnen",
})

/** Russian. */
const ru: LocaleDict = Object.freeze({
  "workbench.tabList": "Рабочие области",
  "workbench.chooseWorkspace": "Выбрать рабочую область",
  "workbench.openTab": "Открыть вкладку рабочей области",
  "workbench.closeTab": "Закрыть вкладку «{name}»",
  "workbench.opened": "Открыта",
  "workbench.noRepos": "В этой рабочей области нет репозиториев.",
  "workbench.noReposHint": "Нажмите «+» вверху и выберите рабочую область с репозиторием.",
  "workbench.currentSession": "Текущий сеанс",
  "workbench.searchPlaceholder": "Фильтр рабочих областей…",
  "workbench.searchEmpty": "Подходящие рабочие области не найдены",
  "workbench.emptyTitle": "Нет доступных рабочих областей",
  "workbench.emptyHint": "Добавьте рабочую область в левой боковой панели, чтобы переключаться на неё и просматривать изменения и историю здесь.",
  "workbench.errorTitle": "Не удалось загрузить рабочие области",
  "workbench.openInWorkbench": "Открыть в рабочей области VCS",
  "workbench.openInWorkbenchTitle": "Открыть {name} в рабочей области VCS",
  "workbench.openInSession": "Открыть на боковой панели сеанса",
  "workbench.openInSessionTitle": "Открыть на боковой панели сеанса ({name})",
  "workbench.returnToCurrentSession": "Вернуться на боковую панель текущего сеанса",
  "workbench.returnToCurrentSessionTitle": "Вернуться на боковую панель текущего сеанса ({name})",
  "workbench.openInNewSessionTitle": "Открыть на боковой панели нового сеанса",
})

/** Portuguese. */
const pt: LocaleDict = Object.freeze({
  "workbench.tabList": "Espaços de trabalho",
  "workbench.chooseWorkspace": "Escolher espaço de trabalho",
  "workbench.openTab": "Abrir aba de espaço de trabalho",
  "workbench.closeTab": "Fechar a aba “{name}”",
  "workbench.opened": "Aberto",
  "workbench.noRepos": "Nenhum repositório encontrado neste espaço de trabalho.",
  "workbench.noReposHint": "Use o botão + acima para escolher um espaço de trabalho com um repositório.",
  "workbench.currentSession": "Sessão atual",
  "workbench.searchPlaceholder": "Filtrar espaços de trabalho…",
  "workbench.searchEmpty": "Nenhum espaço de trabalho correspondente",
  "workbench.emptyTitle": "Nenhum espaço de trabalho disponível",
  "workbench.emptyHint": "Adicione um espaço de trabalho na barra lateral esquerda para alternar para ele e consultar alterações e histórico aqui.",
  "workbench.errorTitle": "Não foi possível carregar os espaços de trabalho",
  "workbench.openInWorkbench": "Abrir no espaço VCS",
  "workbench.openInWorkbenchTitle": "Abrir {name} no espaço VCS",
  "workbench.openInSession": "Abrir na barra lateral da sessão",
  "workbench.openInSessionTitle": "Abrir na barra lateral da sessão ({name})",
  "workbench.returnToCurrentSession": "Voltar à barra lateral da sessão atual",
  "workbench.returnToCurrentSessionTitle": "Voltar à barra lateral da sessão atual ({name})",
  "workbench.openInNewSessionTitle": "Abrir na barra lateral de uma nova sessão",
})

/** Workbench copy keyed by locale id. */
export const WORKBENCH_DICTIONARIES = Object.freeze({ en, zh, ja, es, fr, de, ru, pt })
