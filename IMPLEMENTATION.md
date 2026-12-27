# 实现：dsh-repo-atelier

本文记录 Repo Atelier 在 DSH 里的适配：宿主端口怎样由 DSH 服务提供、路由与页签怎样注册、客户端接缝与构建。
引擎路由、数据形状、上限、面板管线与复用来源见 `packages/repo-atelier/IMPLEMENTATION.md`。

## Host 适配

### 注册与生命周期

Host 端为无运行时依赖的 Node ESM 插件，注入 `['connection', 'sessions', 'subprocess', 'fs']`。
`apply` 仅在配置显式为字面量 `enabled: false` 时跳过路由注册（如需同时移除前端页签，需在 Plugins 中停用整个 bundle）。
注册顺序与原先一致：插件生命周期 `AbortController`、回合追踪器订阅、刷新中心订阅，
最后逐条注册 `createAtelierRoutes` 返回的路由。 每条路由以 `requestBody: 'buffered'` 注册
在 `ctx.connection.fetch` 的认证栅栏内，读写请求与生命周期的关系由 Repo Atelier 的路由处理。

### 宿主端口的提供方式

[dsh-host.ts](src/lib/dsh-host.ts) 用 DSH 服务实现 Repo Atelier 的 `AtelierHost`：

| 端口 | DSH 来源 |
| --- | --- |
| `fs` | `ctx.fs` 的逐方法转发；会话作用域写入策略的 `scope` 作为 `sessionId` 交给 `writeText`，`ws:*` 工作区作用域省略 `sessionId` 并保留 `workspace-write` 与 `workspaceRoot` |
| `subprocess` | `ctx.subprocess` 原样传入 |
| `scopes` | 普通 ID 读 `ctx.sessions.get(id)` 的 `header.cwd`；`ws:<workspaceId>` 经可选 `ctx.get('workspaceRegistry')` 解析为 `workspace.path`；仍在使用的目录取每个会话的 `cwd` 与 `workingDirectory` 服务给出的当前目录 |
| `activity` | `session/event` 中的 `tool/call`（只取写文件工具 `write`、`edit`、`apply_patch`、`str_replace_editor`，路径从参数的 `path` 解析）、`tool/result`、`workspace/changes` 与 `turn/end`，以及 `session/disposed` |
| `turns` | `head` 来自插件的[回合追踪器](src/lib/turns.ts)，`summary` 来自 `workspaceChanges` 服务（经 `ctx.get` 读取）；`ws:*` 工作区作用域直接返回空 |
| `logger` | `ctx.logger`，消息加 `dsh-repo-atelier: ` 前缀 |

回合追踪器订阅 `session/event`、`session/disposed`、`agent/turn-stopping` 与 `tools/pre-execute`，
在每轮开始与结束时用 Repo Atelier 的后端读取所在仓库的头指针，供轮末横幅与 `vcs.turn` 使用。
Host 侧代码经 [repo-atelier.ts](src/lib/repo-atelier.ts) 导入 Repo Atelier 的 `core` 与 `node`，
构建时这个模块连同包一起打成 `lib/repo-atelier.js`，其余 Host 模块共享同一份引擎实例。

## Client 适配

### 宿主接缝

Client 顶层注入 `['slots', 'locale', 'uiConversation', 'sidebarRight', 'sidebarRightTabs']`。
以下宿主接缝均设有明确的恢复或降级边界：

- **页签注册与崩溃隔离**：注册右侧栏页签类型 `{ id: 'dsh-vcs-panel', kind: 'vcs', guide: [...] }`，
  正文与标题分别注册到 `sidebar.right.pane.tab` / `sidebar.right.pane.tab.title`，key 均为 `dsh-vcs-panel`。
  引导卡片用 `view.label` 作标题、`sidebar.guide` 作说明、轮末横幅的 `GitBranchIcon` 作图标，
  并显示快捷键；`order: 15` 让卡片紧跟在文件卡片（10）之后、终端（20）之前。
  `VcsTabTitle` 订阅 Repo Atelier 的页签标题快照表（插件卸载时清空），
  切走页签卸载正文时保留最后已知标题，渲染 16px `GitBranchIcon`、
  本地化视角标签或由 `script-runs.ts`（复制自工作区 `tools/script-runs/script-runs.mts`）按文字脚本分段的名称，
  以及完整悬停提示。 正文内包 Repo Atelier 的 `ViewErrorBoundary`。
- **Turn 改动判定与每轮摘要缓存**：`createTurnChangesDefinition` 注册 `vcs-changes` 事件定义，
  聚合每轮最新的 `workspace/changes` 事件序号（`seq`）与成功的文件写入工具结果；
  Conversation 引擎要求 Location 数据键与定义 `kind` 完全同名，因此键固定为 `vcs-changes`。
  `conversation.chat.turnTail` 条目（`order: -10`）仅在该标志为真时经 Repo Atelier 的回合摘要表按
  `(sessionId, turn, seq)` 读取一次 `/api/vcs.turn`，切回 Chat 直接同步渲染；缺失的轮次回退展示“打开版本工作台”；
  净改动文件数为 0 的轮次隐藏横幅；连接重置（`connection/reset`）时仅重拉未就绪条目。
  点击横幅通过 `ctx.sidebarRight.openTab('vcs', { params })` 把该会话的候选发给页签。
  面板只消费一次当前导航 revision，先重新发现仓库，再进入单仓库时间线或打开仓库栏的多仓库筛选。
  候选筛选不写入会话存储，显式仓库导航可取消正在等待发现的推荐。
- **入口与键盘焦点**：轮末横幅与全局快捷键打开同一个右侧栏页签。
  快捷键 `vcs.view.toggle` 在可选的 `['shortcuts', 'sessions']` 作用域注册（默认键位冲突时回退为空绑定），
  用 `mainSessionId` 与 `sidebar.mounted` 确认控制器作用在屏幕上的会话；
  右侧栏正展开且活动页签是 VCS 时 `hide(tab.id)` 收起右侧栏——页签与正文保持挂载，宿主滑走的是面板本身，
  避免关闭页签后先卸载内容再收起造成的跳变；否则 `openTab('vcs')` 打开或显示页签。
  正文通过框架注入的 `useTabInfo()` 读取 `tab`：`SidebarVcsView` 跟踪 `tab.visible` 与 `tab.navigation.revision`，
  从隐藏切为可见时即使 `revision === 0` 也递增 `focusRequest`，面板据此按自己的焦点规则认领焦点；
  并通过 `tab.actions.bindCommands({ refresh })` 将宿主页签刷新命令转发为 `sendPanelCommand(sessionId, 'refresh')`。
- **仓库栏与平铺的全屏与命令**：`SidebarVcsView` 从 `useTabInfo()` 读取 `sidebar.fullscreen` 与 `panel.isFloating`，
  需要宽度时用 `ctx.sidebarRight.commandTarget(.vcs-root)` 取得本页签所在窗格，再调用 `toggleFullscreen(target)`，
  与右侧栏自己的全屏按钮走同一个动作，不需要 `ctx.shortcuts.invoke()`。
  只有平铺请求全屏：面板窄于 900px 时请求，浮动窗格或已全屏时不请求，退出平铺时只归还自己请求过的全屏；
  仓库栏按三栏的折叠规则放进现有宽度，不请求全屏。
  「切换仓库栏」`vcs.view.overview` 与「切换平铺」`vcs.view.tile` 在同一可选作用域注册，`defaults: {}`；
  命令解析出屏幕上的会话后，必要时先打开页签，再经 Repo Atelier 的 `sendPanelCommand` 按会话投递。
- **全局版本工作台与详情页开关。** 插件在 `plugins.bundle.config` 注册设置页（`key: '@miorin/dsh-repo-atelier'`）。
  当 `view === 'page'` 时，使用 `@miorin/dsh-plugin-knobs-ui` 渲染「在左侧栏显示版本工作台」开关。
  原生 `Switch` 缺失时回退为带 `role="switch"` 的按钮。
  开关默认开启，状态存在 `localStorage` 的 `dsh-repo-atelier.workbench.enabled`。
  开启时在 `main`（`key: 'dsh-repo-atelier-workbench'`）挂载 `WorkbenchPage`、
  在 `sidebar.panellist`（`id: 'dsh-repo-atelier-workbench'`、`order: 21`，
  紧邻原生「代码评审」`20`）挂载单色 `WorkbenchNavIcon`（不注册 `sidebar.panellist.trailing`）；
  关闭时若 `layout.panelInfo` 正指向该面板则先 `selectPanel(null)` 再卸载两个槽位，不额外干涉会话右侧栏。
  可选的 `['shortcuts', 'layout']` 作用域注册默认空绑定的 `vcs.workbench.toggle` 命令。
- **工作区标签与持久化。** [WorkbenchPage](src/client/WorkbenchView.tsx) 订阅 `main` 插槽的 `useWorkspaces`，
  与右侧栏跳转共用 [createWorkspaceSelectionStore](src/client/workbench.ts)。
  `localStorage` 中的 `dsh-repo-atelier.workbench.workspace` 保存当前工作区 ID，
  `dsh-repo-atelier.workbench.tabs` 保存有序 ID 数组（JSON）。
  主动关闭最后一项写入 `[]`，优先于旧的单项选择。记录缺失或损坏时可沿用旧的单项选择。
  首次打开或工作区全部失效且没有备选项时，快照为 `null`，等待有工作区可选。
  仅在 DSH 工作区列表就绪后校正选择，避免加载中的空列表清掉标签。
  `dsh-repo-atelier.workbench.recent` 独立保存按最近选择排序的工作区 ID，旧版有当前标签时用它初始化。
  选择页在打开时用 `workspaceChoiceRanks` 确定顺序，保留至本次选择结束。
  当前 DSH 的 `WorkspaceView.sessionIds` 记录工作区成员，可能包含侧边会话和子代理。
  对于未访问的工作区，工作台先排除已归档成员，再用 `@miorin/dsh-session-list/catalog` 中的 `isListedSession`
  根据 `ctx.sessions.list` 摘要的 `origin` 和 `blank` 筛出非空白主会话，按各工作区最新的 `updatedAt` 排序。
  排序和恢复规则见[工作区标签栏](DESIGN.md#工作区标签栏)。
- **临时选择标签。** `WorkspaceTabs.choosing` 仅在内存中存在，`activeId` 仍指向取消时要返回的工作区。
  选择工作区、从会话跳转或取消时清除标记。关闭最后一个工作区后复用选择页，标签栏留空。
  关闭快捷键同时核对工作区 ID 和 `data-vcs-choosing`，防止页面切换期间误关返回目标。
- **工作台的页面命令。** 当前 DSH 的 `page.close` 与 `page.refresh` 只识别弹层和右侧栏页签，
  `main` 没有可注册的目标：`page.refresh` 在工作台里吞掉按键却什么也不做，`page.close` 找不到目标时可能关闭窗口。
  [shortcuts.ts](src/client/shortcuts.ts) 用同一个 `registerWorkbenchPageCommand` 镜像这两条命令，
  要求工作台处于前台，焦点在当前工作台内且没有弹层。
  Web 在 `shortcuts.observeFixedInput` 中匹配 `shortcuts.catalog` 里宿主命令的生效按键，
  尊重改键、冲突与本地控件的处理结果。
  macOS 与 Windows 桌面版在 DOM 之前分发宿主键位，默认键又不能重叠，
  所以桌面版另注册 `vcs.workbench.closeTab`（默认 `Mod+Alt+W`）与 `vcs.workbench.refresh`（默认 `Mod+Alt+R`），
  默认键取宿主命令在 Web 上的组合，与其他默认键冲突时改为空绑定。
  关闭按钮订阅快捷键目录，只在当前标签上提示有效键位。
  历史栏「刷新」同样订阅目录，经 `refreshShortcut` 把各自表面收到的键交给面板：
  工作台用 `workspaceRefreshBinding`（与上面的分发规则一致），右侧栏页签用 `sidebarRefreshBinding`，即 `page.refresh`。
  刷新把 `refresh` 面板命令发给当前标签的 `ws:<workspaceId>` 作用域，与历史栏 `⋯` 的「刷新」相同；
  选择页没有面板，让宿主照常处理按键。
- **工作台布局与作用域。** `WorkbenchPage` 在面板上方渲染 `WorkspaceTabBar`。
  macOS 只在标签栏使用宿主的 `--dsh-frame-top-clearance` 与 `--dsh-frame-leading-clearance` 给窗口控件留出空间。
  「＋」打开的临时标签与关闭全部标签后的空白页共用 `WorkspaceChoices`，直接使用宿主已有的工作区与会话元数据。
  仅当前工作区标签挂载 `RepoAtelier`，选择页与非当前标签不触发仓库扫描。
  插件在 `apply` 生命周期内创建一份共享 `workspaceCache = createWorkspaceCache()`，
  同时传给 `WorkbenchPage` 与 `SidebarVcsView`（右侧栏的 `sessionWorkspace` 解析独立于左侧栏开关，
  关闭全局工作台入口时仍共享缓存），分别传入 `workspaceKey`（`active.path` / `sessionWorkspace?.path`）
  与由 `workspaceActivityAt` 汇总的最近会话时间戳（覆盖主会话、侧边会话与子代理）。
  `connection/reset` 调用 `workspaceCache.markAllDirty()`，插件卸载时调用 `workspaceCache.dispose()`。
  `ViewErrorBoundary` 的 `key` 和 `RepoAtelier` 的 `scopeId` 都取 `ws:<workspaceId>`，
  复用面板在 `sessionStorage` 按作用域保存的阅读状态。
  页面刷新后仍可恢复，新开浏览器会话时恢复标签顺序、当前项和最近选择记录。
  面板找不到仓库时，工作台的翻译函数将两条会话提示换成工作区提示。
  `headerLeading={false}` 省去默认目录名，让面板本地化的仓库计数成为栏标题。
  `viewJump` 按需提供 `direction: 'down-right'` 的视图跳转，成为面板排版菜单的最后一项，不传 `presentation`。
- **右侧栏 ↔ 全局工作台双向互联**：
  - 两个方向都由 Repo Atelier 的阅读快照携带当前仓库跟随的路径、读法、阅读行和版本。
    目标先恢复原来的滚动位置，交接本身不触发跨版本比较。
    `p` 由面板在文件上处理，宿主无需注册全局快捷键。
  - 右侧栏 `SidebarVcsView` 订阅工作台开关与 `useWorkspaces`（缺失时退回可选的 `ctx.workspaces`），
    当开关开启、当前会话命中已注册工作区且 `ctx.layout.selectPanel` 可用时，
    向 `RepoAtelier` 传入 `direction: 'up-left'` 的 `viewJump`（排版菜单末项「在全局版本工作台打开」）；
    点击后先调用 `handoffReadingState(sessionId, 'ws:<workspaceId>', { preserveTiled: true })`，
    再由 `workspaceSelection.select(workspaceId)` 激活或追加工作区标签。
    递增工作台 `focusRequest` 后调用 `ctx.layout.selectPanel(WORKBENCH_PANEL_ID)`。
  - 全局工作台 `WorkbenchPage` 经 `resolveWorkspaceTargetSession` 从当前工作区成员中排除 `archivedSessionIds`。
    会话目录 `byId` 非空时，先用 `hasSessionRow` 排除缺少摘要的成员、侧边会话和子代理，再判断当前会话是否可用。
    其余候选通过 `isListedSession` 区分非空白与空白主会话，选择顺序见[与会话右侧栏互跳](DESIGN.md#与会话右侧栏互跳)。
    目录缺失或为空时仍优先返回工作区内的未归档当前会话，其次按宿主成员顺序选择。
    `ctx.uiWorkspace`（或回到当前会话时的 `ctx.layout.selectPanel(null)`）可用时，
    向 `RepoAtelier` 传入 `direction: 'down-right'` 的 `viewJump`（由 `sessionJumpTitle` 生成目标会话悬停提示）。
    点击调用 `handoffReadingState('ws:<workspaceId>', targetSessionId, { preserveTiled: false })`。
    新建空白会话时在 `ctx.uiWorkspace.openWorkspace(workspaceId, beforeOpen)` 的同步回调中交接。
    随后通过 `scheduleSidebarVcsOpen` 在会话右侧栏 store 接管就绪后调用 `ctx.sidebarRight.openTab('vcs')`
    （已驻留会话同步完成，首次打开的冷会话按帧重试并在切走或卸载时取消）。
- **隐藏宿主改动卡片**：`workspace-changes` 拒绝 `maxFiles: 0`，因此 `cordis.patch.yml` 不改动宿主配置，
  改由样式规则隐藏 `[data-turn-tail] [data-changed-files]`，仅作用于文件卡片，
  并放行 `.vcs-turn-outside` 内由本插件渲染的那一份，保留改动记录器与 `present` 交付卡片。
  宿主 DOM 标记变更时仅退化为重新显示原卡片。
- **借用宿主改动卡片列出工作区外的文件**：DSH 没有公开这张卡片，也没有按文件筛选的入口，因此这里依赖内部形状。
  `vcs.turn` 返回 `outside` 时，[outside.ts](src/client/outside.ts) 从 `ctx.slots.entriesOfSlot` 取得 id
  为 `@deepseek-ai/dsh-client-ui-deliverables` 的在用轮末条目，并调用它的 `inject()` 取得数据源与动作。
  [OutsideChanges.tsx](src/client/OutsideChanges.tsx) 再以收窄后的 props 渲染原组件：
  - `changesSummary` 只含工作区外的文件与它们的合计。
  - `changesDiff`、`loadChangesDiff` 与 `openChangesReview` 把行号换回记录列表中的下标，预览与审阅页因此打开正确的文件。
  - Turn 数据只给出改动记录、不给交付文件，`present` 卡片仍由宿主条目渲染。
  - `showCodeDiff` 恒为真，与不受开发者工具开关影响的横幅一致。
  - 标题换成本插件的「工作区外」文案，其余文案沿用宿主词条。
  - 找不到条目、成员形状不符或组件抛错时，`OutsideChangesBoundary` 退回以整轮合计显示的横幅。
    错误不会传到 slot，否则 DSH 会停用整个条目。
  - DSH 重启后不再提供旧轮次的改动摘要，这份列表随之消失，与宿主卡片相同。
  - DSH 升级后需复查：条目的 `component`、`inject`、`locale` 与 `module` 字段，`inject()` 的成员名，
    `deliverables` Turn 数据的 `changes.seq`，`changes.diff` 地址中的 `index` 参数，
    词条键 `changes.title` 与 `changes.singleTitle`，以及行按钮的首个 `span` 是路径。
- **原语、主题与词条**：`apply` 先把宿主模块表里的 `@deepseek-ai/dsh-client-ui-primitives`
  （`try/catch` 可选读取）交给 `provideAtelierPrimitives`（涵盖 `Button`、`Input`、
  `SegmentedControl`、`Checkbox`、`StateDot`、`Tooltip`、搜索图标与代码高亮）。
  标签栏复用同一模块提供的文件夹、加号、关闭与勾选图标。
  页签标题、轮末横幅、工作区标签栏与视图跳转共用 `@miorin/repo-atelier/react` 的 `Tooltip`。
  仅在缺少宿主 `Tooltip` 时使用原生 `title`。
  `provideAtelierTokenPrefix('--dsw-')` 让内联颜色与委托气泡使用 DSH 主题。
  未知 locale 跟随宿主回退到英文。
  插件列表展示名与描述位于 `locale/*.json`。
- **按需加载面板**：每个页面都会加载所有插件的 `client.js`，而多数访问不打开面板。
  因此 `client.js` 只含入口，即引导卡片、快捷键、页签标题、轮末横幅、导航图标与设置。
  面板和工作台由 [panel-chunk.tsx](src/client/panel-chunk.tsx) 汇总，构建为 `client.panel.js`，启动后在后台下载，
  两者之一首次显示时才执行。
  - [lazy-panel.tsx](src/client/lazy-panel.tsx) 决定何时下载，并在文件到达前显示等待、失败与重试，原因写在文件开头。
  - 样式与词条也分成两份。`client.js` 启动时插入 `<style data-plugin="dsh-repo-atelier">`，
    内容是 [styles.css](src/client/styles.css)（轮末横幅、页签标题与隐藏宿主改动卡片规则），
    并注册 `vcs` 词条，内容是[插件入口文案](src/client/entry-locales.ts)和入口用到的
    [Repo Atelier 词条](src/client/early-panel-locales.ts)；`test/i18n.test.mts` 保证后者与包内一致。
    面板加载后再插入 `<style data-plugin="dsh-repo-atelier/panel">`，
    内容是 `atelierStyles('--dsw-')` 与 [panel.css](src/client/panel.css)，并注册 `vcs.panel` 词条，
    内容是 Repo Atelier 全部词条和[工作台文案](src/client/workbench-locales.ts)。
    停用插件会撤除两份。
  - 面板加载前收到的命令与视图跳转由 `@miorin/repo-atelier` 保留，面板显示后立即执行。

### 构建与类型

源码是 TypeScript：宿主半在 `src/host/`，私有宿主模块在 `src/lib/`，客户端半在 `src/client/`。
[构建工具](scripts/build.mts)用 esbuild 从这些源码生成以下产物。

| 源码 | 产物 | 形态 |
| --- | --- | --- |
| `src/host/index.ts` | `index.js` | ESM，Node；`../lib/*.js` 说明符改写为 `./lib/*.js` 并保持 external |
| `src/client/index.tsx` | `client.js`、`client.js.map` | 压缩后的单文件 CommonJS 和它的源码映射，外套 `window.__ModuleLoader__.load({ id, factory })` |
| `src/client/panel-chunk.tsx` | `client.panel.js`、`client.panel.js.map` | 形态同上，内联 Repo Atelier 面板与工作台，登记为 `client.js` 的分块 |
| `src/lib/repo-atelier.ts` | `lib/repo-atelier.js` | 打包 `@miorin/repo-atelier` 的 `core` 与 `node` |
| 其余 `src/lib/**/*.ts` | `lib/**/*.js` | 每个模块单独产出，相对说明符保留 |
| `src/client/workbench.ts` | `lib/client/workbench.js` | 供 Node 测试的 ESM，内联共享会话目录判断函数 |
| 其余 `src/client/**/*.ts` | `lib/client/**/*.js` | 客户端纯模块镜像，供 `node --test` 直接 import |

构建删除源码里已不存在的 `lib/` 产物，`--check` 把它们与落后的产物一样报为过期。
两个浏览器文件只把宿主模块表提供的 `react`、`react/jsx-runtime` 与 `@deepseek-ai/*` 设为 external，其余内联。
两者都用到的模块只打包进 `client.js`，面板从那里读取它们的导出，因此共享的 store 只有一份。
拆分方法写在 [client-panel.mts](scripts/client-panel.mts)。
Git 忽略这些产物。安装依赖和 `npm test` 都会生成它们，打包时 `lib/client/` 随 `lib/` 一并收录。
`@miorin/repo-atelier`、`@miorin/dsh-plugin-knobs-ui` 与 `@miorin/dsh-session-list` 均列为 `devDependencies`，
发布时钉死精确版本。
本地链接路径见[安装说明](README.zh.md#安装)。
工作台仅从 `@miorin/dsh-session-list/catalog` 导入上述两个判断函数，随 `client.js` 和工作台测试镜像分别打包。
Host 和 Client 运行时都无需加载共享库。

`npm run build:tools` 按 [tsconfig.tools.json](tsconfig.tools.json) 严格检查 `scripts/*.mts` 并在同目录生成 `.mjs`。
`npm run build` 和 `npm run check` 都先编译工具。
npm 包收录工具的 `.mjs` 入口、`.mts` 源码及编译配置，供源码重建。
`tsc -p tsconfig.json` 以 `strict` 检查 `src/`。
DSH 类型包只以 `import type` 使用：服务声明集中在 `src/dsh.d.ts`，`Context` 来自 `@deepseek-ai/cordis`。
客户端半唯一的 `@deepseek-ai/*` 运行时读取是上文的原语模块（并在 `package.json` 的 `dsh.client.inject`
中声明 `@deepseek-ai/dsh-client-ui-renderer`）。
类型包版本由[版本同步工具](scripts/sync-types.mts)钉到运行中的 DSH 与 cordis。

## 保留的标识

改名前就存在的持久标识原样保留，原因见[产品设计](DESIGN.md#品牌名与保留的标识)：
插件行 ID `dsh-vcs-panel`（`cordis.patch.yml`）、右侧栏页签类型与轮末条目 ID `dsh-vcs-panel`、页签种类 `vcs`、
快捷键 ID `vcs.view.*`、词条命名空间 `vcs`、共享仓库配置 `.dsh/repositories.json` 与面板偏好 `.dsh/repo-atelier.json`、
`sessionStorage` 键前缀 `vcs:` 与 DOM 类名前缀 `vcs-`。
