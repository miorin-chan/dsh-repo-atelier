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
同一组路由原样转发[临时 Git 只读请求](../../packages/repo-atelier/IMPLEMENTATION.md#临时-git-只读请求)的
`view=git-readonly` 等查询参数和 `vcs.watch` 事件流。

### 宿主端口的提供方式

[dsh-host.ts](src/lib/dsh-host.ts) 用 DSH 服务实现 Repo Atelier 的 `AtelierHost`：

| 端口 | DSH 来源 |
| --- | --- |
| `fs` | `ctx.fs` 的逐方法转发；会话作用域写入策略的 `scope` 作为 `sessionId` 交给 `writeText`，`ws:*` 工作区作用域省略 `sessionId` 并保留 `workspace-write` 与 `workspaceRoot` |
| `subprocess` | `ctx.subprocess` 原样传入 |
| `scopes` | 会话 ID 读 `ctx.sessions.get(id)` 的 `header.cwd`，返回 `kind: 'session'`。`ws:<workspaceId>` 经可选 `workspaceRegistry` 读取默认环境的 `mainDirectory`，返回 `kind: 'workspace'`。仍在使用的目录取每个会话的 `cwd` 与 `workingDirectory` 服务给出的当前目录 |
| `activity` | `session/event` 中的原生工具调用和结果、PTC 子调用结果、`workspace/changes` 与 `turn/end`，以及 `session/disposed` |
| `turns` | `head` 来自插件的[回合追踪器](src/lib/turns.ts)，`summary` 来自 `workspaceChanges` 服务（经 `ctx.get` 读取）；`ws:*` 工作区作用域直接返回空 |
| `web` | 进程的全局 `fetch`；头像存在 `$DSH_HOME/repo-atelier/author-pictures`，`DSH_HOME` 未设置或不是绝对路径时只存内存 |
| `logger` | `ctx.logger`，消息加 `dsh-repo-atelier: ` 前缀 |

原生工具通过 `tool/call` 与 `tool/result` 配对。`run_code` 内各次读写的参数与结果都在 `tool/ptc-dispatch` 中，
刷新订阅按会话记住 `turn/start` 到 `turn/end` 之间的轮次，用成功写入的 `subCallId` 向引擎提供配对的调用和结果。
`write`、`edit` 从 `file_path` 取路径，`str_replace_editor` 使用 `path`，多文件的 `apply_patch` 交给引擎按未知路径刷新。

回合追踪器订阅 `session/event`、`session/disposed`、`agent/turn-stopping` 与 `tools/pre-execute`，
在轮末用 Repo Atelier 的后端读取所在仓库的头指针，供轮末横幅与 `vcs.turn` 使用。
即使外层程序随后失败，子代理成功写入的那一轮也会记录头指针。
Host 侧代码经 [repo-atelier.ts](src/lib/repo-atelier.ts) 导入 Repo Atelier 的 `core` 与 `node`，
构建时这个模块连同包一起打成 `lib/repo-atelier.js`，其余 Host 模块共享同一份引擎实例。

## Client 适配

### 宿主接缝

Client 顶层注入 `['slots', 'locale', 'uiConversation', 'sidebarRight', 'sidebarRightTabs']`。
[客户端入口](src/client/index.tsx) 通过 `@miorin/dsh-atelier` 的 `registerAtelier` 注册两个入口，工作区标签、
目标会话选择、页面命令和加载生命周期见 [Atelier 接入说明](../../packages/dsh-atelier/README.zh.md)。
下面记录版本插件提供的参数与业务适配。

- **页签注册与崩溃隔离**：注册右侧栏页签类型 `{ id: 'dsh-vcs-panel', kind: 'vcs', guide: [...] }`，
  正文与标题分别注册到 `sidebar.right.pane.tab` / `sidebar.right.pane.tab.title`，key 均为 `dsh-vcs-panel`。
  引导卡片用 `view.label` 作标题、`sidebar.guide` 作说明、轮末横幅的 `GitBranchIcon` 作图标，
  并显示快捷键；`order: 15` 让卡片紧跟在文件卡片（10）之后、终端（20）之前。
  `VcsTabTitle` 订阅 Repo Atelier 的页签标题快照表（插件卸载时清空），切走页签卸载正文时保留最后已知标题，
  渲染 16px `GitBranchIcon`、本地化视角标签或由 `@miorin/workbench-ui/script-runs` 按文字脚本分段的名称，
  以及完整悬停提示。 正文内包 Repo Atelier 的 `ViewErrorBoundary`。
- **Turn 改动判定与每轮摘要缓存**：`createTurnChangesDefinition` 注册 `vcs-changes` 事件定义，
  聚合每轮最新的 `workspace/changes` 事件序号（`seq`）与成功的文件写入工具结果；
  Conversation 引擎要求 Location 数据键与定义 `kind` 完全同名，因此键固定为 `vcs-changes`。
  PTC 子调用事件没有轮次字段，`vcs-ptc-changes` 根据引擎解析的 `match.location` 归属轮次。
  每轮第一条成功写入发布标记。若同轮有 `vcs-changes`，横幅优先读取其摘要序号。
  `conversation.chat.turnTail` 条目（`order: -10`）仅在该标志为真时经 Repo Atelier 的回合摘要表按
  `(sessionId, turn, seq)` 读取一次 `/api/vcs.turn`，切回 Chat 直接同步渲染；缺失的轮次回退展示“打开版本工作台”；
  净改动文件数为 0 的轮次隐藏横幅；连接重置（`connection/reset`）时仅重拉未就绪条目。
  点击横幅通过 `ctx.sidebarRight.openTab('vcs', { params })` 把该会话的候选发给页签。
  面板先重新发现仓库，再进入单仓库时间线或打开仓库栏的多仓库筛选。
  面板确认处理后，插件用 `WeakMap` 按 `tab.signal` 记住该页签的导航版本。
  隐藏后重挂正文不会重放旧请求，再点横幅会获得新版本。
  候选筛选不写入会话存储，显式仓库导航可取消正在等待发现的推荐。
- **命令**。`vcs.view.toggle` 使用 `Mod+Shift+G`，Linux Web 默认无绑定。
  `vcs.view.overview`、`vcs.view.tile` 默认无绑定，分别通过 `sendPanelCommand` 向会话投递仓库栏与平铺切换请求。
  全局入口使用默认无绑定的 `vcs.workbench.toggle`，关闭与刷新沿用 `vcs.workbench.closeTab` 和 `vcs.workbench.refresh`。
- **全局入口**。主面板 ID 为 `dsh-repo-atelier-workbench`，左侧栏使用相同 ID 和 `order: 21`。
  偏好、标签与最近选择沿用 `localStorage` 前缀 `dsh-repo-atelier.workbench`。
  [详情页](src/client/WorkbenchEntry.tsx) 通过 `plugins.bundle.config` 的 `@miorin/dsh-repo-atelier` 条目接入，
  使用 `@miorin/dsh-plugin-knobs-ui` 和宿主 `Switch` 修改 `atelier.preference`，原语缺失时回退到 `role="switch"` 按钮。
- **共用正文**。[Panel](src/client/panel-chunk.tsx) 把 `scopeId`、语言、焦点请求、
  刷新信号、刷新按键、活动时间与 `viewJump` 交给同一个 `RepoAtelier`。
  `sessionScope` 取自 `body.kind === 'session'`，独立于两端共享的仓库缓存。
  右侧栏另传 `visible` 供打开时自动记录使用。
  变更、版本、命名和手动快照均由引擎按 `scopes.get` 返回的 `kind` 与 `cwd` 核实作用域和所选仓库。
  全局视图直接使用已注册工作区，无需借用会话。
  操作历史两端都可读取，`/api/vcs.recovery` 预演和确认仅接受会话。
  插件不另设工作区单选限制。会话视图另传轮末导航、页签标题发布函数和 `presentation`，
  平铺需要全屏时通过 `sidebarRight.commandTarget` 定位窗格并调用 `toggleFullscreen`。
  全局视图传 `headerLeading={false}`，仓库栏以仓库计数为标题。
  空仓库提示指向工作区选择页。在排版菜单跳转时，`handoffReadingState` 在会话 ID 与 `ws:<workspaceId>` 间交接阅读状态，
  进入工作区时 `preserveTiled` 为真，返回会话时为假。
- **仓库快照**。每次 `apply` 用 `createWorkspaceCache({ createStore: createWorkspaceStore })` 建立插件自己的缓存。
  `workspaceKey` 在全局页取工作区 `path`，在右侧栏只取会话的实际 `cwd`，缺失时交给面板按作用域解析。
  作用域或目录变化时重新挂载正文。
  刷新快捷键和回合事件沿用 [Repo Atelier 的快照规则](../../packages/repo-atelier/DESIGN.md#jujutsu-的读取快照)。
  右侧栏与全局工作台各自保留临时 Git 页。
  `handoffReadingState` 和 `createWorkspaceCache` 不传递临时授权或快照确认，
  `ws:*` 作用域也不借用同目录会话的 `sessionScope`。
  自动重验只读，分级策略由 Repo Atelier 决定。
  窗口失焦、页面隐藏或连接重置时标记缓存待查，重置另通知回合摘要表。
  工作区移除时释放对应目录与成员会话的缓存、待处理命令、阅读状态和标题。
  停用插件时释放整个缓存与待处理命令。
- **单仓库标题行动作**。
  [RepositoryActions.tsx](src/client/RepositoryActions.tsx) 与 [repo-actions.ts](src/client/repo-actions.ts)
  随 `client.panel.js` 加载，通过 `<RepoAtelier repositoryActions={...}>` 挂入历史栏第 1 行右端、排版按钮左侧。
  - `createOpenInAppController` 在面板首次挂载时经 `createLazyTransportFetch()` 懒加载 `open-in-app/apps`（不在启
    动阶段请求），渲染 `open-in-app/icon/<id>`，点击后向 `open-in-app/open` 提交 `{ app, path: repository.path }`。
    与宿主文件页共享 `localStorage` 中 JSON 序列化的 `dsh.open-in-app.choice`（仅经下拉菜单选择且启动成功后写入）。
    宿主注册了 `open-in-app` 命名空间时直接复用其应用名与控件文案，缺失时回退到 `vcs.panel` 的八语词条；
    下拉菜单与提示条复用宿主 `Menu` 与 `Toast` 原语（桌面端成功静默，失败与移动端成功提示）。
  - `openRepositoryTerminal` 仅在会话右侧栏且 `sidebarRightTabs` 注册了 `terminal` 时传给面板，
    调用 `sidebarRight.openTabIn(sessionId, 'terminal', { paneId })` 打开内置终端页签。
    若可选服务 `webTerminals` 报告的新终端初始 `info.cwd` 与 `repository.path` 不同，
    `waitAndChangeTerminalDirectory` 仅在首次达到 `phase === 'connected' && writable` 时写入一次对应
    Shell 的切换目录命令（POSIX / fish：`cd -- '...'`；`cmd`：`cd /d "..."`；PowerShell：
    `Set-Location -LiteralPath '...'`），等待上限 15 秒并在插件停用时清理监听。
- **隐藏宿主改动卡片**：`workspace-changes` 拒绝 `maxFiles: 0`，因此 `cordis.patch.yml` 不改动宿主配置，
  改由样式规则隐藏 `[data-turn-tail] [data-changed-files]`，仅作用于文件卡片，
  并放行 `.vcs-turn-group` 内由本插件渲染的卡片，保留改动记录器与 `present` 交付卡片。
  宿主 DOM 标记变更时仅退化为重新显示原卡片。
- **复用宿主改动卡片**。DSH 没有公开这张卡片，也没有按文件筛选的入口，因此这里依赖内部形状。
  `vcs.turn` 返回 `ignored` 或 `outside` 时，[native-changes.ts](src/client/native-changes.ts) 从
  `ctx.slots.entriesOfSlot` 取得 id 为 `@deepseek-ai/dsh-client-ui-deliverables` 的在用轮末条目，
  并调用它的 `inject()` 取得数据源与动作。
  [ChangeGroupCard.tsx](src/client/ChangeGroupCard.tsx) 为每个非空组渲染一份原组件。
  - `changesSummary` 只含该组的文件与合计，横幅从整轮合计中扣除已渲染的组。
  - `changesDiff`、`loadChangesDiff` 与 `openChangesReview` 把行号换回记录列表中的下标，预览与审阅页因此打开正确的文件。
  - Turn 数据只给出改动记录、不给交付文件，`present` 卡片仍由宿主条目渲染。
  - `showCodeDiff` 恒为真，与不受开发者工具开关影响的横幅一致。
  - 标题与多文件审阅按钮的无障碍名称标明所属分组。
    两组的单文件按钮都在宿主操作提示前读出组名。
  - 找不到条目、成员形状不符或组件抛错时，`ChangeGroupsBoundary` 退回以整轮合计显示的横幅。
    错误不会传到 slot，否则 DSH 会停用整个条目。
  - DSH 重启后不再提供旧轮次的改动摘要，这份列表随之消失，与宿主卡片相同。
  - DSH 升级后需复查：条目的 `component`、`inject`、`locale` 与 `module` 字段，`inject()` 的成员名，
    `deliverables` Turn 数据的 `changes.seq`，`changes.diff` 地址中的 `index` 参数，词条键 `changes.title`、
    `changes.singleTitle`、`changes.openReview` 与 `changes.viewDiff`，以及行按钮的首个 `span` 是路径。
- **原语、主题与词条**：`apply` 读取宿主模块表里的 `@deepseek-ai/dsh-client-ui-primitives`（`try/catch` 可选读取），
  通过 `<AtelierProvider tokenPrefix="--dsw-" primitives={primitives}>` 包裹页签标题、
  轮末横幅与交给 `@miorin/dsh-atelier` 的 `Tooltip`，并将 `tokenPrefix`、`primitives` 与 `loadEditor` 传给
  `<Panel>` 中的 `<RepoAtelier>`（不再写入全局 `provideAtelierPrimitives` 或 `provideAtelierTokenPrefix`）。
  标签栏复用同一模块提供的文件夹、加号、关闭与勾选图标。
  页签标题、轮末横幅、工作区标签栏与视图跳转共用 `@miorin/repo-atelier/react/shell` 的 `Tooltip`。
  仅在缺少宿主 `Tooltip` 时使用原生 `title`。未知 locale 跟随宿主回退到英文。
  插件列表展示名与描述位于 `locale/*.json`。
- **按需加载面板、编辑器与额外词条**。
  `client.js` 只包含入口、Atelier 工作台框架与 `@miorin/repo-atelier/react/shell` 轻量壳层。
  构建注入的 `__DSH_LOAD_PANEL__` 交给 Atelier，
  由 `@miorin/dsh-client-micro-ui/lazy-panel` 预取分块并在任一入口首次显示面板时执行。
  失败时用宿主 `Button` 提供重试。
  - 启动时插入 [styles.css](src/client/styles.css) 并将[入口文案](src/client/entry-locales.ts)和
    [入口所需的面板词条](src/client/early-panel-locales.ts)注册到 `vcs`。
    `test/i18n.test.mts` 核对后者与包内一致。
  - 面板加载后插入 `atelierStyles('--dsw-')` 与 [panel.css](src/client/panel.css)，
    并将 [基线词条](src/client/locales/base.ts)（仅 `en` 与 `zh`）注册到 `vcs.panel`。
    其余六种语言（`ja`、`de`、`es`、`fr`、`pt`、`ru`）各成独立分块，
    在 `install` 内检查当前语言并订阅 `ctx.locale.subscribe`，
    命中时按需下载并通过三参 `ctx.locale.register('vcs.panel', lang, mod.PANEL_LOCALE_DICT)` 注册。
    卸载时取消订阅并逐一撤除已注册的语言、基线词条与两份样式；异步加载完成前已卸载则跳过注册，
    下载失败只记警告并允许后续切换重试。
  - `<Panel>` 通过 `loadEditor` 把 `__DSH_LOAD_EDITOR__` 注入 `<RepoAtelier>`，
    打开文本文件时才下载并执行 `client.editor.js`（CodeMirror 适配器）。
  - 面板加载前收到的命令与阅读状态由 `@miorin/repo-atelier` 保留，面板显示后执行。

### 构建与类型

源码是 TypeScript：宿主半在 `src/host/`，私有宿主模块在 `src/lib/`，客户端半在 `src/client/`。
[构建工具](scripts/build.mts)用 esbuild 从这些源码生成以下产物。

| 源码 | 产物 | 形态 |
| --- | --- | --- |
| `src/host/index.ts` | `index.js` | ESM，Node；`../lib/*.js` 说明符改写为 `./lib/*.js` 并保持 external |
| `src/client/index.tsx` | `client.js`、`client.js.map` | 压缩后的单文件 CommonJS 和它的源码映射，外套 `window.__ModuleLoader__.load({ id, factory })` |
| `src/client/panel-chunk.tsx` | `client.panel.js`、`client.panel.js.map` | 形态同上，内联 Repo Atelier 面板与 `en`/`zh` 基线词条，登记为 `client.js` 的分块 |
| `src/client/editor-chunk.ts` | `client.editor.js`、`client.editor.js.map` | 形态同上，通过 `dsh.build.extraLazyChunks` 按需加载 CodeMirror 适配器 |
| `src/client/locales/<lang>-chunk.ts` | `client.locale-<lang>.js`、`client.locale-<lang>.js.map` | 形态同上，各自仅含对应语言（`ja`/`de`/`es`/`fr`/`pt`/`ru`）的面板与空仓库词条 |
| `src/lib/repo-atelier.ts` | `lib/repo-atelier.js` | 打包 `@miorin/repo-atelier` 的 `core` 与 `node` |
| 其余 `src/lib/**/*.ts` | `lib/**/*.js` | 每个模块单独产出，相对说明符保留 |
| `src/client/**/*.ts` | `lib/client/**/*.js` | 客户端纯模块镜像，供 `node --test` 直接 import |

构建删除源码里已不存在的 `lib/` 产物，`--check` 把它们与落后的产物一样报为过期。
所有浏览器文件只把宿主模块表提供的 `react`、`react/jsx-runtime` 与 `@deepseek-ai/*` 设为 external，其余内联。
主入口与任一分块共同用到的模块只打包进 `client.js`，各分块共用同一份导出表读取它们，因此共享的 store 只有一份。
[构建配置](package.json) 用 `dsh.build.clientLoader` 把 CSS 作为文本读取，`extraLazyChunks` 声明编辑器与六个语言分块，
`bundledLib` 指定宿主引擎入口，`clientMirror` 启用 Node 测试镜像。
`test/bundle.test.mts` 守住 `client.js`（`< 155_000` B）与 `client.panel.js`（`< 970_000` B）的体积预算，
并经源码映射确认轻壳与面板分块没有混入 CodeMirror 或额外语言。
统一构建工具自动识别 `panel-chunk.tsx`。Git 忽略这些产物。
安装依赖和 `pnpm test` 都会生成它们，打包时 `lib/client/` 随 `lib/` 一并收录。
Atelier、Repo Atelier 和其他共享库均为构建依赖，本地链接路径见[安装说明](README.zh.md#安装)。
轮末横幅还使用 `@miorin/dsh-session-list/archive` 的 `ARCHIVE_SAFE` 标记。
用户安装插件时无需另装这些库。

`pnpm run build:tools` 按 [tsconfig.tools.json](tsconfig.tools.json) 严格检查 `scripts/*.mts` 并在同目录生成 `.mjs`。
`pnpm run build` 和 `pnpm run check` 都先编译工具。
npm 包收录工具的 `.mjs` 入口、`.mts` 源码及编译配置，供源码重建。
`tsc -p tsconfig.json` 以 `strict` 检查 `src/`。
DSH 类型包只以 `import type` 使用：服务声明集中在 `src/dsh.d.ts`，`Context` 来自 `@deepseek-ai/cordis`。
客户端半唯一的 `@deepseek-ai/*` 运行时读取是上文的原语模块（并在 `package.json` 的 `dsh.client.inject`
中声明 `@deepseek-ai/dsh-client-ui-renderer`）。
类型包版本由[版本同步工具](scripts/sync-types.mts)钉到运行中的 DSH 与 cordis。

## 保留的标识

改名前就存在的持久标识原样保留，原因见[产品设计](DESIGN.md#品牌名与保留的标识)：
插件行 ID `dsh-vcs-panel`（`cordis.patch.yml`）、右侧栏页签类型与轮末条目 ID `dsh-vcs-panel`、
页签种类 `vcs`、快捷键 ID `vcs.view.*`、词条命名空间 `vcs`、
共享仓库配置 `.kanon/repositories.json` 与面板偏好 `.dsh/repo-atelier.json`、
`sessionStorage` 键前缀 `vcs:` 与 DOM 类名前缀 `vcs-`。
