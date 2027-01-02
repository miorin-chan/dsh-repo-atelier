# TODO

本文记录实现状态、待办任务与排期。
面板的产品形态与实现契约见 Repo Atelier（`packages/repo-atelier`）的 `DESIGN.md` 与 `IMPLEMENTATION.md`，
DSH 集成见本仓库的 `DESIGN.md` 与 `IMPLEMENTATION.md`，变更记录见 `CHANGELOG.md`。

## 新会话从这里开始

1. 读 `AGENTS.md`，再读与任务相关的设计章节（面板行为在 Repo Atelier 的 `DESIGN.md`）。
2. 从「任务」里选一项，按它的完成标准执行。
   标为“需要用户”的项，agent 只准备环境与检查清单，结论由用户给出。
3. 实机验证使用 Git 夹具与一次性 DSH Web，不碰真实 profile 与工作区仓库：

   ```sh
   node scripts/fixture.mts "$TMPDIR/dsh-web-dev/fixture"
   node ../../tools/dsh-web-dev.mts prepare --workspace "$TMPDIR/dsh-web-dev/fixture" --plugin .
   node ../../tools/dsh-web-dev.mts serve
   ```

`serve` 需要绑定本地端口，在受限沙箱里可改在沙箱外或用预览启动器运行。
任何写操作之前，先确认历史栏头部的仓库名是 `fixture`。
需要远程时在 `$TMPDIR` 建裸仓库（`git init --bare`）作远程，不连真实远程。
沙箱、签名与浏览器操作的经验见工作区 `research/dsh-live-testing/README.md`。
4. 完成后按[开发步骤](README.zh.md#开发)准备目录并运行 `pnpm run check`。
   删除本文件里已完成的任务，把结论按日期写进「当前状态」，新发现的问题写成新任务。
   过程与截图证据放在工作区 `tasks/` 的任务记录里，不进本仓库。

## 当前状态

- 2027-01-02：在单仓库主时间线页的历史栏第 1 行右端、`排版` 按钮左侧接入 DSH 原生「在…
  中打开」拆分按钮与下拉菜单和「在此处打开命令行」内置终端按钮：`@miorin/repo-atelier` 新增宿主无关
  的 `RepositoryActionTarget` 与 `repositoryActions` 插槽（`packages/repo-atelier` 提交 `d12b63f`）；
  `@miorin/dsh-repo-atelier` 在 `client.panel.js` 内实现 `RepositoryActions.tsx` 与 `repo-actions.ts`，
  两者统一只传 `repository.path`（不随工作树复选变化）。
  「在…中打开」经 `createLazyTransportFetch()` 懒加载 `open-in-app/apps`、
  复用 `dsh.open-in-app.choice` 与宿主 `Menu`/`Toast`/`open-in-app` 文案（八语回退齐全，
  在会话右侧栏与全局工作台均显示）；「在此处打开命令行」仅在会话右侧栏且注册了 `terminal` 页签类型时显示，
  新建内置终端并在初始 `cwd` 不同时于首次可写连接后发送一次对应 Shell 的 `cd` 命令。
  自动化检查通过（`plugins/dsh-repo-atelier` 54/54、strict `tsc`、产物 freshness、`sync-template`、`check-inject`、
  `dsh-notices` 全绿，`client.js` 148,176 B `< 155_000` B、`client.panel.js` 967,862 B `< 970_000` B）；
  一次性 `DSH_HOME` 的 DSH Web 实机验证（浅色与深色主题、`1440×900` 桌面 647px 与窄右侧栏 363px）确认：
  控件按 `[>_]` `[在…中打开 ▾]` `[排版]` 顺序居中对齐且无横向溢出与裸 `title`，
  portaled 下拉菜单列出 7 个已安装应用及图标，拦截的 `POST open-in-app/open` 指向子仓 `sub-alpha`，
  内置终端经实机 `pwd` 确认进入 `sub-alpha`，「全部仓库」隐藏两控件，
  全局版本工作台隐藏内置命令行按钮，控制台与未捕获异常均为 0。
  记录见工作区归档 `archive/tasks/2027/2027-01-02-repo-atelier-open-and-terminal/`。

- 2026-12-20：版本工作台的批量范围（全部 / 活跃 / 干净）改存于工作区 `.dsh/vcs-panel.json` 的可选 `batchScope`，
  由 `@miorin/repo-atelier` 的 `POST /api/vcs.batch-scope` 按配置 `revision` 只更新该字段，
  保存发现规则保留已存批量范围，默认 `all` 不写入文件；`vcs.repositories` 同时给出 `batchScope` 与 `configRevision`。
  面板点击后乐观显示目标范围、串行保存，冲突时重读配置并重试一次，其他失败恢复服务端范围并显示错误。
  同一工作区的会话右侧栏与全局版本工作台共用，应用重启后保留；旧会话存储中的 `batchScope` 丢弃。
  自动化检查通过（`packages/repo-atelier` 648/648，`plugins/dsh-repo-atelier` 65/65，两仓 typecheck 与产物检查全绿），
  一次性 DSH Web 实机复核了 `all → active` 切换写入 `.dsh/vcs-panel.json` 及刷新后保持，控制台错误与异常均为空。
  记录见工作区归档 `archive/tasks/2026/2026-12-20-repo-atelier-batch-scope-config/`。

- 2026-12-20：落地跨入口工作区纯数据缓存、分级 SWR 后台重验与 Host 并发合并：
  `@miorin/repo-atelier` 在 `./react` 新增 `createWorkspaceCache`（容量 LRU、
  无时间 TTL 定时器：10 个工作区、每区 16 仓、600 条日志、300 条活动；
  窗口 `blur` / 文档 `hidden` / `activityAt` / 写入单调推进 `dirtyAt`；1.5 s 单仓与 20 s 全仓新鲜窗口；
  后台追赶复用 `ProgressLine`，`manual`/`background` 修订号跨挂载单调保留防 `diffCache` 碰撞，`no-cwd` 错误时定向摘除，
  跨仓交接保留共享缓存并第 0 帧水合），在 `OverviewPane`「按关注」悬停且后台 `loading` 时暂缓行序重排；
  Host 侧 `groupRepositories` 改为 8 路并发探测并按原始顺序归组，`findRepositories` 经 `discoveryFlight` 合并并发发现，
  `WatchHub` 按规范化 `cwd` 匹配投递活动与配置失效通知（`scope-disposed` 仍只关闭目标会话流）。
  `@miorin/dsh-repo-atelier` 创建插件级 `workspaceCache` 供全局工作台与所有会话右侧栏共用（不受左侧栏开关影响），
  接入 `workspaceActivityAt` 与 `connection/reset` 标脏。
  自动化检查通过（`packages/repo-atelier` 644/644，`plugins/dsh-repo-atelier` 65/65，
  打包预检与脚手架检查全绿）；`default-workspace`（82 仓）实测 `vcs.repositories` 从 1,178 ms 降至 248 ms，
  并发三请求合计 1,857 ms、省去 328 次重复 `git` 进程；一次性 DSH Web + Chromium（`fixture`，
  1440×900）实测全局工作台切回、`↘`/`↖` 互跳及右侧栏关闭重开均 0 骨架闪现，控制台错误与异常均为 0。
  评估与落地记录见工作区归档 `archive/tasks/2026/2026-12-20-repo-atelier-workspace-cache-analysis/`。

- 2026-12-18：在一次性 DSH Web 的 Git 和 Jujutsu 仓库上实测了跟随一个文件。
  用图钉、`p`、`f` 与历史栏方向键经过改动、未改动、创建前、删除及删除后的节点，原路径再次出现时回到对应行。
  会话右侧栏与全局工作台双向交接保留位置。长文件名在宽度 320、360、440 像素下的工具栏没有溢出。
  Git 的长文件从第 5,012 行换算到第 5,010 行，面板刷新和页面重载均保留位置，没有再次发起比较。
  过程见工作区归档 `archive/tasks/2026/2026-12-18-repo-atelier-follow-file/`。

- 2026-12-18：Repo Atelier 改为三栏布局（仓库栏 → 历史栏 → 这一步栏），每栏一个头部，折叠是唯一的显隐机制，
  平铺是仓库栏在历史栏折叠时变宽；「全部文件」并入变更树，每张改动文件卡片有「差异 | 源码」，显示偏好收进「显示」菜单。
一次性 DSH Web（三个 Git 夹具仓库，1600×950）上实机检查了栏宽、头部不溢出、宿主尾端按钮可见、范围行、
未改动文件的源码读法与「跳到文件」切到「全部文件」。 没有在夹具上执行写操作。
过程与实现差异见工作区归档 `archive/tasks/2026/2026-12-18-repo-atelier-layout-redesign/`。

- 2026-12-17：全量补齐并升级 Repo Atelier 与 DSH 入口的 tooltips：
  `@miorin/repo-atelier` 在 `primitives.ts` 接入宿主 `Tooltip` 原语（导出 `Tooltip` 与 `hasHostTooltip`，
  宿主存在时统一走 `portal: true` 的宿主气泡并省略原生 `title`、在下拉菜单打开期间抑制触发器气泡、
  在暂存撤销/重做隐藏旧版 `.vcs-stage-history-preview` 避免焦点双重浮层，无宿主时平滑退回原生 `title`），
  并为差异行与全文改动标记等千行级视图新增零额外纤维的 `useDelegatedTooltip` 委托 `document.body` 气泡；
  同步补齐全景栏折叠按钮、静默仓库路径、状态筛选筹码、活动展开按钮与时间线绝对时间等缺失提示，
  并在 `styles.test.mts` 增加 React 18 `ref` 安全与零裸 `title` 静态守卫。
  `@miorin/dsh-repo-atelier` 将页签标题、轮末横幅、工作区切换器与互跳按钮全部接入共享 `Tooltip`。
  自动化检查通过（`packages/repo-atelier` 599/599，`plugins/dsh-repo-atelier` 38/38，工作区护栏全绿）。
  一次性 DSH Web + Chromium（`fixture`，1440×900 明暗双主题）实机验证：右侧栏与全局工作台内零原生 `title` 残留、
  旧版 `.vcs-stage-history-preview` 数量为 0、顶栏按钮/页签/全景筛选与折叠/差异 hunk 均渲染 DSH 原生气泡、
  工作区切换器展开后触发器气泡自动抑制、差异行委托气泡与宿主气泡视觉一致且脱离滚动容器裁剪，
  控制台错误与未捕获异常均为 0。

- 2026-12-17：完成右侧栏与全局「版本工作台」双向互联：
  `@miorin/repo-atelier` 新增可选 `headerTrailing?: ReactNode` 顶栏槽位与宿主无关的阅读态交接工具（`handoff.ts`），
  按 `(scopeKey, repository)` 交接仓库、工作树集合、选中节点、历史范围、改动/文件子视图、
  文件浏览状态、展开/折叠与阅读行锚点及全部仓库/活动筛选，同时让两个表面保留各自的栏宽、
  单双栏、折行与全景栏布局；上升到工作台时保留平铺，下降到窄右侧栏时退出平铺。
  `@miorin/dsh-repo-atelier` 在右侧栏顶栏尾端提供「在版本工作台打开」（全局工作台关闭或未归属工作区时自动隐藏），
  在全局工作台顶栏尾端提供一键「打开/回到会话侧栏」按钮（按当前活跃会话 → 工作区最近非空
  白/非归档会话 → `uiWorkspace.openWorkspace` 新建会话的优先级解析目标），
  并经 `scheduleSidebarVcsOpen` 自动展开或激活右侧栏 VCS 页签（含冷会话跨帧等待与令牌取消防竞态），
  全部 8 种语言词条同步补齐。
  自动化检查通过（`packages/repo-atelier` 594/594，`plugins/dsh-repo-atelier` 37/37，打包预检与工作区护栏全绿）。
  一次性 DSH Web + Chromium（`alpha` / `beta` 双夹具工作区，1440×900 明暗双主题）实机验证：
  右侧栏上升至全局工作台保持选中提交与文件视图、平铺态下降回暖会话自动退出平铺并展开右侧栏、
  跨工作区下降到既有会话与零会话工作区经新建会话自动展开右侧栏且保持目标提交、
  关闭插件详情页开关后右侧栏上升按钮立即隐藏并可恢复，全程控制台错误与未捕获异常均为 0。

- 2026-12-17：完成全局「版本工作台」：
  Host 新增 `ws:<workspaceId>` 作用域经可选 `workspaceRegistry` 解析（保存 `.dsh/vcs-panel.json` 时省略 `sessionId`、
  保留 `workspace-write` 边界），Client 在 `main` 与 `sidebar.panellist`（`order: 21`，
  紧邻原生「代码评审」，单色图标、无计数徽标、不写与右侧栏互斥胶水）挂载全宽工作台，
  经 `@miorin/repo-atelier` 新增的 `headerLeading` 槽位在顶栏最左端嵌入单行面包屑工作区切换器，
  并在插件详情页（`plugins.bundle.config`）提供默认开启的显隐开关与默认空绑定的 `vcs.workbench.toggle` 命令。
  一次性 DSH Web + Chromium（`alpha` / `beta` 两夹具工作区，1440×900 明暗双主题）实机验证：左侧栏静默入口、
  38px 单行面包屑顶栏、`beta` ↔ `alpha` 切换与 `T` 平铺、页面重载保持所选工作区、插件详情页开关启停左侧栏入口，
  控制台错误与未捕获异常均为 0；当场修正工作区下拉箭头初始朝向以匹配 `.vcs-chevron` 旋转约定。
  记录见工作区归档 `archive/tasks/2026/2026-12-17-repo-atelier-global-workbench/`。

- 2026-12-15：文件视图跨版本的阅读行改为一次比较：新增 `vcs.compare`，锚点记下读到它的版本，
  任意两个版本之间读一份不带上下文的 diff 换算行号，取代只覆盖相邻提交的换算。 一次性 DSH Web 在 `fixture` 上实机
  检查了工作区 `routes.js` 第 11 行跳到隔四个提交的 `d594e14` 落在第 10 行、再跨合并跳到 `253cf24` 落在第 11 行，
  各发一次 `vcs.compare` 请求。

- 2026-12-15：完成文件视图：`vcs.tree` / `vcs.tree-search`、「改动 / 文件」开关与 `f`、
  按需读取与目录链压缩、全文卡片与改动标记、跳到文件、按仓库保存的路径与跨版本阅读行、
  「此版本中不存在」，以及提交菜单的「在新工作树中检出…」。
  一次性 DSH Web 在 `fixture` 上实机检查了改动与文件之间的往返（焦点留在同一文件）、
  沿时间线看 `src/long.js` 从新增到父提交里不存在、跳到 `routes.js` 后焦点与改动标记、
  工作区文件保存后从 16 行更新为 17 行，以及新工作树表单的分离 `HEAD` 初值；
  当场修复切换时落到首个可见行而不是光标行、焦点落回时间线两处问题。
  跨提交的行号换算只经单测确认。
  「在预览中打开」留作任务。 过程见工作区 `archive/tasks/2026/2026-12-14-vcs-revision-browse/`。

- 2026-12-14：完成整文件：工具栏开关与文件头按钮、单文件 5,000 行上限从最短空隙补起、打开文件合计 20,000 行预算、
  窄栏「显示」菜单与切换时保持阅读行。 一次性 DSH Web 在 `fixture` 上实机检查了 4,000 行文件整读（3,993 行上下文）、
  7,000 行文件只补 7 行并保留 6,986 行空隙与上限说明、重载后保留、窄栏菜单的键盘操作；
  修复切换时阅读行跳走的问题（第 2,000 行在开、关前后都停在 300 px）。
  滚动帧率：整读 4,000 行时 p50 25 ms（约 40 fps），同样行数的未跟踪新文件基线 p50 31.9 ms，开销来自不虚
  拟化的行（约 6.5–8.2 万个节点）而非整文件本身。 过程见工作区 `archive/tasks/2026/2026-12-14-vcs-revision-browse/`。

- 2026-12-14：完成展开上下文：`vcs.file` 全文路由、`newOid`、空隙行与逐段/整段展开、键盘停靠与按节点保存。
  一次性 DSH Web 在 `fixture` 上实机检查了逐段与整段展开、单栏与左右对比（折行与不折行）的对齐、
  `j` / `k` 经过空隙行、`Enter` 展开后焦点留在下一停靠点、重载后保留与切换节点后重置；当场修复不折行视图
  里空隙行按钮被推出可视宽度的问题。 过程见工作区 `archive/tasks/2026/2026-12-14-vcs-revision-browse/`。

- 2026-11-28：在一次性 DSH Web + Chromium 复核 Git 远端抓取。
  打开前台面板可从本地 HTTPS 远端更新提交图与落后计数，快速归焦不复抓。
  明暗主题下手动选择远端和取消均可用，成功后本地 HEAD、索引和工作区 diff 不变。
- 2026-11-15–2026-11-19：完成右侧栏单一宿主、时间线与多工作树历史、分支/远程分支/标签/提交操作菜单、
  栏布局开关、焦点光标外观、变更树暂存列与批量/撤销重做，以及 8 种语言复数规则；具体变更见 `CHANGELOG.md`。
- 2026-11-20：在一次性 DSH Web（`0.2.2-rc.5`、`fixture` 仓库与本地裸仓库）完成菜单、对话框、右侧栏宿主、
  布局与光标实机复核，并当场修复轻量标签 `tag.gpgSign = true`、菜单项与引用徽标省略号、
  时间线 `+N` 溢出、详情工具栏多引用压缩及窄栏对话框 `<select>` 折行溢出 5 处缺陷（提交 `af1db92`）；
  双层吸顶可读 diff 高度在 `1200×500` / `400` / `360` / `300` 下分别为 `325.5px` / `225.5px` / `185.5px` / `125.5px`，
  无重叠裁切。
- 2026-11-20：完成展开文件成为卡片、hunk 文字命令与 `s`/`u`、行号悬停 `+`/`−` 与多行拖选浮动条、
  合并视图实/虚色条及悬停/滚动横向滚动条，并通过明暗主题、分组/合并、单栏/分栏、
  299.5px 窄栏与 344/344 单测验证（提交 `91491e6`）。
- 2026-11-20：完成「管理仓库」中的 Git / Jujutsu 后端选择：同时含两种标记的仓库写入 `backends` 偏好，
  其它仓库仍按标记优先级；所选标记消失时回退并保留偏好。
  Host 校验、发现、预览、读取与配置读写均已覆盖测试。
  在一次性 DSH Web 以 `jj git init --colocate` 的夹具复核：Git → 自动 → Git 往返切换，配置写入 `"path": "."`，
  切回自动时删除 `backends`，面板分别按 Git 工作树与 Jujutsu 工作副本重读。
- 2026-11-20：用户完成真实环境复核（真实对话轮末横幅、AltGr 键位、真实触屏 `hover: none` 与读屏、
  Desktop 版快捷键动画与重启恢复、WebKit/Safari、真实远程强推/同名分支/认证提示），至此本轮全部待办项已收口。
- 2026-11-24：完成全景栏与平铺（提交 `c15d93f`、`2056c32`、`453fa1f`）。
  先核实的两项：插件不需要 `ctx.shortcuts.invoke()`，
  `ctx.sidebarRight.commandTarget()` 加 `toggleFullscreen()` 就能触发右侧栏原生全屏，
  `useTabInfo().sidebar.fullscreen` 报告状态；`default-workspace` 的 51 棵工作树用 4 路并发读状态共 526 ms。
  以 `default-workspace` 为会话根，`vcs.overview` 与采集脚本逐项一致（43 个仓库、
  35 个已登记、100 个非标签指针，0 处差异），全景栏七项计数与采集脚本的状态规则一致；
  伪造 Git 2.46 / 2.40 时 100 个指针中 97 个与 `%(is-base:)` 相同，其余 3 个是第一父提交启发式与最近候选的差别。
  一次性 DSH Web 实机检查了全景 ↔ 时间线双向联动与键盘交接、超出首页历史时续载到 400 个提交、
  跨仓库打开现有分支菜单、未纳入仓库经预览进入「管理仓库」草稿（未保存）、700px 抽屉、平铺进出的 FLIP 与减少动效、
  状态遍历顺序与循环、窄条展开与收回、「按关注」排序，以及全景与平铺请求并归还右侧栏全屏；
  记录在工作区 `archive/tasks/2026/2026-11-23-vcs-ref-map/evidence/live-2026-11-24.md`。
- 2026-11-24：完成平铺操作条的直接按钮。 选择规则单测覆盖动作表各行及其裁剪与禁用情形，
  组件夹具验证跨仓库等待、现有对话框、写入锁、结果重读，以及删除分支和移除工作树后的焦点回退。
  DSH Web 实机验证仍待进行：复核删除已汇入分支、推送和移除工作树。
- 2026-11-24：完成 Jujutsu 全景读取。
  用 jj 0.47.1 夹具验证书签、工作区、匿名头、基线回退、抓取时间与缺少 jj 的错误，读取前后操作日志头一致；
  客户端测试验证冲突标签、远程书签折叠、平铺遍历及不提供直接按钮。
- 2026-11-25：完成「仓库只在全景栏里切换」：时间线只读当前仓库，仓库按钮开合全景栏，齿轮移到全景栏栏头，
  读取中与读取失败的仓库行可选，平铺默认「按关注」并从时间线与全景行展开。
  界面规格由 Claude Code 设计，Codex CLI 实现，评审后修正了未纳入仓库的读取失败被显示为提示的问题。
  全部 443 项测试通过，其中 Host 的 3 项文件监听测试需在沙箱外运行。
  一次性 DSH Web 以五个仓库的夹具实机检查了 1500px 推出与 700px 抽屉下的切换、`Enter` 交接与 `←` 返回、
  齿轮对话框与焦点归还、平铺进出动画的起止位置、按仓库恢复选中提交，控制台无错误；
  记录在工作区 `tasks/2026-11-25-vcs-overview-navigation/`。 减少动效只经代码与 Codex 的实机记录确认。
- 2026-11-25：完成「贮藏：存放、阅读与取回」。设计前用 Git 2.54 确认 `git stash apply` 冲突、
  未跟踪文件已存在或会覆盖未暂存改动（贮藏含未跟踪文件时）都会留下部分改动且没有 `--abort`，
  因此应用改为 Host 事前检查、写入锁内复查。
  界面与接口规格由 Claude Code 设计，Codex CLI 实现；评审后把暂存撤销历史的清除改回 `considerHistory` 的既有路径，
  只在 index 或 `HEAD` 实际改变时清除。 全部 468 项测试通过（沙箱外运行，含 Host 文件监听测试）。
  Codex 在一次性 DSH Web 的 `fixture` 上走通存放 → 阅读 → 冲突检查 → 从贮藏创建分支 → 丢弃与全景联动，
  控制台无错误；记录在工作区 `tasks/2026-11-25-vcs-stash-actions/evidence/`，Claude Code 未另行实机复核。
- 2026-11-25：完成「全部仓库」。设计前以工作区根与 `plugins/*` 近 10 天的 1,298 个提交测得跨仓库交错的密度，
  据此定下同一改动（30 分钟）与一段工作（45 分钟）两种合并；Git 2.54 与 jj 0.47.1 的时间边界先行实测。
  界面与接口规格由 Claude Code 设计，Codex CLI 实现；评审后改了两处：
  单栏时单击行进入详情（去掉额外的「阅读改动」按钮），
  以及窄栏里仓库名不再先于作者与短 SHA 被截断。 全部 490 项测试通过（沙箱外运行，含 Host 文件监听测试）。
  Codex 在一次性 DSH Web 的四仓库夹具上走通进入、展开、详情、父提交、在仓库中打开、续载、平铺往返、抽屉与刷新恢复；
  Claude Code 复核了 800px 视口的单栏点击与窄栏仓库名。 记录在工作区 `tasks/2026-11-25-vcs-all-repositories/`。
- 2026-11-25：完成「仓库行的同步」：全景栏每个 Git 仓库行带顶部栏同款的同步按钮，在原地同步该仓库入口检出的分支。
  `repositorySync` 的规则单测覆盖计数、无上游、游离、尚无提交、引用上限、Jujutsu、未纳入仓库与写入锁。
  一次性 DSH Web 以四个带本地裸远程的仓库实机检查：非当前仓库推送 1 个提交且时间线不动，
  结果写在行下并随仓库移入一致组、焦点跟随；当前仓库拉取 2 个提交，顶部栏与行下同时报告，
  时间线换到新头；无上游的仓库按钮不可用；分叉时以警示色写出原因；`Tab` 到行内按钮、`Enter` 同步、`↓` 回到行间；
  转动从点击持续到全景重读完成（本地约 250ms），控制台只有 Host 对分叉预期的 409。
  写入锁的不可用提示只经单测确认。

## 任务

### 打开的文件：在预览中打开

- 范围：Repo Atelier `DESIGN.md`「打开文件」的一层为工作区文件提供「在预览中打开」。
  插件可用的 DSH 包里没有文档化的会话文件地址或打开文件的接口，实现时没有做这一项。
- 完成标准：找到或请用户确认一个受支持的扩展点，点击后在 DSH 的预览里打开同一个文件；提交与贮藏版本不显示这个按钮。
  在此之前不改 DSH 本体，也不绕过插件 API。

### 实机复核：平铺的指针卡片与 Jujutsu 仓库栏

- 范围：在一次性 DSH Web 的 `fixture` 仓库与本地裸仓库上，从平铺的指针卡片走一遍删除已汇入分支、
  推送独有分支、移除干净的关联工作树，以及一次跨仓库的直接按钮。
  再加入一个有远程书签、两个工作区、冲突与匿名头的 Jujutsu 夹具，分别打开仓库栏与平铺。
- 完成标准：对话框、写入锁、结果提示与焦点回退符合 Repo Atelier `DESIGN.md`「指针卡片的直接按钮」；
  Jujutsu 的书签、未保存工作区、冲突和匿名头按状态着色，可在平铺中遍历并跳到时间线，且没有直接按钮。
  核对手动刷新后的改动数以及刷新以外两种布局的读取不更新操作日志。
  记录写进工作区 `tasks/` 的任务记录。

## 观察项

- 行目前不虚拟化。数百个文件全部收起时若出现滚动卡顿，先记录文件数、帧率与操作步骤，再提方案。
  整读 4,000 行的文件滚动约 40 fps（2026-12-14），与同样行数的新文件相当；`content-visibility: auto` 试过更慢。

## 待决

- Repo Atelier `DESIGN.md`「其他后续工作」中“在侧栏打开某个版本的文件”与“文件的历史”的先后。
