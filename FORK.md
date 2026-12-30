# Fork 维护说明

### macOS 内置浏览器与 Fast 共用宿主（等待上游吸收）

本地自定义服务的草稿选档（等待上游吸收）。[模型菜单和创建入口](runtime/src/injector/features.rs)共用宿主的 `ComposerScope.node`。[速度选择器](runtime/src/injector/assets/ultrafast_runtime.js)按草稿暂存档位，提交时核对服务商、端点和模型，将首轮档位传入 `baseParams.serviceTier`，在 `afterConversationCreated` 中交给[会话偏好](runtime/src/native_cli.rs)保存。预热不会消费草稿，未发送的档位不会写入共享文件。合并时用 `git log -S'withDraftSpeed' -- runtime/src/injector` 定位，检查同项目两个草稿逆序发送、首轮档位及选回标准。宿主为该路径原生提供独立选档后可移除。见[回归测试](test/injector.test.mjs)及[功能说明](docs/fork-capabilities.md#custom-provider-ultrafast)。

Build 40556 会把全局 CLI 路径写入浏览器的 MCP 配置，并校验连接进程的父进程链。仅替换子命令的执行路径仍会触发 `untrusted-process-ancestry`。[宿主识别](runtime/src/injector/config.rs) 和[启动环境](runtime/src/injector/processes.rs) 在检测到包内 `cua_node/bin/node` 和 `node_repl` 均可执行时保留宿主直接启动的会话核心。[界面适配](runtime/src/injector/assets/ultrafast_runtime.js) 继续为本地会话准备目录，速度选择通过宿主桥接按会话保存，不向浏览器进程注入 Panel 代理。普通输入框和 Panel 请求均经 `prepareCatalog` 在 `turn/start` 入队前补充档位，显式原生档位优先。[宿主桥接](inject/codex-panel.user.js) 按会话等待先前的速度保存，确保立即发送和重开菜单时能读到新档位。其他会话不受影响。重新附着时，[运行时](runtime/src/injector.rs) 将 `bundledCua` 与 `ultrafastRestartRequired` 一起传给[启动器](src-tauri/src/main.rs)。[重启提示](launcher/src/App.tsx) 按原因区分两种情况。内置 CUA 的宿主仍经旧代理启动时提示内置浏览器可能受影响，未内置 CUA 的宿主需要加载速度配置时提示 Fast / Ultrafast。合并时保留这一区分，原提示见 `842e0154`（PR #46）。

[启动器](launcher/src/App.tsx)的重启提示由 `ultrafast_restart_matches_only_the_connected_core_launch` 和 [App 组件测试](launcher/src/App.spec.tsx) 覆盖。速度选择和发送见 [RPC 测试](test/injector.test.mjs)及 [原生请求测试](runtime/src/injector/features.rs)。用 `git log -S'has_bundled_cua' -- runtime/src/injector/config.rs` 定位。合并时保留原生进程链和签名校验，待上游提供等价接入后移除差异。离线测试 `bundled_cua_starts_without_proxy_and_reads_an_offline_tab` 使用模拟浏览器，真实宿主重启后另跑[浏览器验收](runtime/tests/iab-smoke.mjs)。[使用限制](docs/fork-capabilities.md#custom-provider-ultrafast) · [更新日志](CHANGELOG.md#未发布)

### Codex 26.1218.102019 适配（Build 49173，等待上游吸收）

macOS arm64 的 Build 49173 通过[实包检查](runtime/README.md#检查新版-codex-适配)。29,120 个模块均可读取，18 项准备完成。隔离回放覆盖 35 个补丁模块的 47 个变体、会话行初始化、侧栏切换和普通编辑模式下的技能草稿回读。未在真实会话中发送消息或绑定 Jira。

[版本列表](runtime/src/codex_update.rs)和安装提醒共用这条记录。合并时仅匹配上述架构、版本和构建号，保留原有 `verified` 选包顺序。[启动器](launcher/src/App.tsx)优先显示当前版本的待验证、部分适配和失败状态。用 `git log -S'26.1218.102019' -- runtime/src/codex_update.rs` 定位，复核[目标版本下拉框](launcher/src/App.spec.tsx)。上游提供等价记录后可移除。[英文说明](README.md) · [中文说明](README.zh-CN.md) · [更新卡片](docs/fork-capabilities.md#codex-updates-through-panel) · [更新日志](CHANGELOG.md#未发布)

### Codex 26.1218.51550 启动与侧边栏（Build 48034，等待上游吸收）

[图标栏](inject/codex-panel.user.js)在工作区内匹配嵌套的背景层，保留原生描边和圆角。[皮肤](inject/dream-skin/dream-skin.css)与[标题栏识别](inject/dream-skin/renderer-inject.js)覆盖独立的原生标题栏。合并时保留[皮肤修订号](runtime/src/injector/dream_skin.rs)，核对收起及调整侧栏宽度时两侧边缘对齐，普通和宽幅背景沿用各自透明度。上游支持同一结构后可移除。用 `git log -S'data-app-shell-titlebar' -- inject/dream-skin` 定位。

[任务面板](inject/codex-panel.user.js)通过原生路由选择 SSH 项目，核对主机、目录和当前窗口项目后只填草稿。[检测](runtime/src/injector.rs)等待可见编辑器，复用窗口状态回读补检，并把[延迟模块匹配失败](runtime/src/injector/assets/rspack_runtime.js)同步给[总览](launcher/src/NativeAdapterGraph.tsx)。合并时保留整轮错误与单项失败的区别。用 `git log -S'taskPanelComposerAvailable' -- inject runtime` 定位，核对[输入框回放](test/inject-composer-preparation.test.mjs)、[远程选项](test/inject.test.mjs)和[启动器状态](launcher/src/App.spec.tsx)。上游支持相同路由与状态回读后可移除。[规划与草稿](docs/fork-capabilities.md#plan-ordinary-tasks-and-split-sub-issues)

macOS arm64 的 Build 48034 资源副本中，29,120 个模块均可读取，18 项适配准备与缓存回读通过。仅在[版本列表](runtime/src/codex_update.rs)补充该架构、版本和构建号的展示记录，保留[启动器](launcher/src/App.tsx)对本机异常状态的优先显示和原有选包顺序。用 `git log -S'26.1218.51550' -- runtime/src/codex_update.rs` 定位，按[实包检查](runtime/README.md#检查新版-codex-适配)复核。上游提供等价记录后可移除。[更新卡片](docs/fork-capabilities.md#codex-updates-through-panel)

本次修复让[会话行](runtime/src/injector/tabs.rs)在订阅焦点时读取已初始化的选中状态和主机。合并时保留原生临时变量的赋值与缓存回读，归档仍使用原生选中状态。[侧栏布局](runtime/src/injector/features.rs)通过展开共享参数的组件定位固定栏，保留原生悬浮栏和独立的导航入口。用 `git log -S'sidebar_input' -- runtime/src/injector/tabs.rs` 和 `git log -S'原生固定侧栏的渲染位置' -- runtime/src/injector/features.rs` 定位。上游覆盖同一行为后可移除对应差异。

用独立资源副本运行[缓存检查](runtime/src/injector/adapters.rs)中的 `actual_archive_cached_preparation`，回放首次渲染、缓存命中、标签焦点切换与归档，核对固定栏和悬浮栏只挂载一次。图标栏交互见[导航测试](test/inject-navigation-regression.test.mjs)。[英文说明](README.md) · [中文说明](README.zh-CN.md) · [侧边栏布局](docs/fork-capabilities.md#native-sidebar-layout) · [更新日志](CHANGELOG.md#未发布)

### Codex 26.1215.61830 适配（Build 46709，等待上游吸收）

[任务面板功能](runtime/src/injector/adapters.rs)单独检查项目、工作位置、计划模式和技能草稿接口。[窗口检查](runtime/src/injector.rs)只读，实际操作的失败步骤单独反馈给[启动器](launcher/src/NativeAdapterGraph.tsx)。合并时保留[当前窗口的项目确认与技能草稿解析](inject/codex-panel.user.js)和[宿主的会话搜索与轮次确认](runtime/src/injector/bridge.rs)。[宽幅皮肤](inject/dream-skin/dream-skin.css)在图标栏的任务面板和代码审查页去掉标题栏重复渐变。上游提供等价行为后可移除对应差异。用 `git log -S'check_task_panel' -- runtime/src/injector/adapters.rs` 定位。[规划说明](docs/fork-capabilities.md#plan-ordinary-tasks-and-split-sub-issues) · [更新日志](CHANGELOG.md#未发布)

本次补充的[本机检查](runtime/src/server/routes.rs)复用[全局状态读取](runtime/src/server/store.rs)和[首次绑定的身份解析规则](runtime/src/server/session.rs)。等待输入框前核对仓库根目录、会话归属、项目 ID 映射、Manage Panel 文件、SSH 项目格式和本地会话搜索接口。当前会话可通过本地归属或唯一匹配的原生项目 ID 验证首次绑定身份。使用原生控制器方法和独立的编辑器状态写入并回读示例草稿，不切换项目、不改动当前输入框或绑定 Jira。合并时用隔离数据验证遗漏新项目和归属冲突会报错，缺少可验证的本地会话或输入框、计划模式仍在加载时保持「待验证」。见[输入框检查](test/inject-composer-preparation.test.mjs)及[运行时验证](runtime/tests/ai_runtime_contract.rs)。用 `git log -S'check-task-panel' -- inject/codex-panel.user.js` 定位。

新增任务面板功能检查前，macOS arm64 资源副本通过 [Rust 整包和缓存检查](runtime/README.md#检查新版-codex-适配)。28,687 个模块均可读取，17 项准备成功。当时运行的 Panel 也报告 17 项已准备。终端会话复用与聚焦、深浅色皮肤下的「已查看图像」缩略图另经隔离回放验证。

[版本列表](runtime/src/codex_update.rs) 只为上述架构、版本和构建号增加展示记录。合并时保留[启动器](launcher/src/App.tsx)对本机异常状态的优先显示和原有 `verified` 选包顺序。用 `git log -S'26.1215.61830' -- runtime/src/codex_update.rs` 定位。上游提供等价记录后可移除。[英文说明](README.md) · [中文说明](README.zh-CN.md) · [更新卡片](docs/fork-capabilities.md#codex-updates-through-panel) · [更新日志](CHANGELOG.md#未发布)

### Codex 26.1215.41732 适配（Build 45005，等待上游吸收）

macOS arm64 资源副本经 [Rust 整包检查](runtime/README.md#检查新版-codex-适配) 识别 28,687 个模块，17 项均准备成功，无不可读资源。当前窗口已加载配额、Dot、会话菜单、排队消息和宠物相关补丁。

[版本列表](runtime/src/codex_update.rs) 仅补充该架构、版本和构建号对应的展示记录，保留当前版本的异常提示和 `verified` 选包顺序。可用 `git log -S'26.1215.41732' -- runtime/src/codex_update.rs` 定位。上游提供等价记录后可移除。[英文说明](README.md) · [中文说明](README.zh-CN.md) · [更新卡片](docs/fork-capabilities.md#codex-updates-through-panel) · [更新日志](CHANGELOG.md#未发布)

### 原生摘要布局（长期保留）

[启动器](launcher/src/App.tsx) 在侧边栏布局下方提供「摘要布局」。[Tauri 偏好](src-tauri/src/main.rs) 通过 `set_native_summary_layout` 保存 `nativeSummaryLayout`，默认值为 `system`。[布局适配](runtime/src/injector/features.rs) 将标题栏和内容区的两处停靠判断接入同一个偏好。选择 `floating` 时复用 Codex 的非停靠分支，宽度和浮层交互仍由原生组件决定。[连接心跳](runtime/src/injector/bridge.rs) 与[注入脚本](inject/codex-panel.user.js) 负责同步选择。没有原生切换能力的版本保留偏好并禁用控件。合并时用 `git log -S'nativeSummaryLayout' -- launcher/src/App.tsx` 定位，上游提供等价设置后可移除。[摘要布局](docs/fork-capabilities.md#summary-layout) · [更新日志](CHANGELOG.md#未发布)

### Codex 26.1215.22330 适配（Build 43690，等待上游吸收）

[Rust 适配器](runtime/src/injector) 中，`features.rs` 识别普通会话速度选项的参数，`settings_runtime.js` 将新版侧栏的 portal 和悬浮栏放在同一个会话上下文内，避免重复挂载导航与页脚。`tabs.rs` 跟随焦点订阅和菜单的同步读取、异步更新，`terminal.rs` 跟随分隔条转发的拖动参数，`update_bindings.rs` 读取原生更新事件。快捷短语随停靠和浮层摘要显示，文件预览仍隐藏卡片。上游覆盖相同行为后可逐项移除。可用 `git log -S'preserveSplitVisibility' -- runtime/src/injector/features.rs` 定位。

macOS arm64 的独立资源副本包含 28,685 个模块。Rust 的 `actual_archive_cached_preparation` 完成 17 项准备并命中二次缓存。隔离 Chromium 回放两份原生摘要模块，核对标题栏和内容区同步从跟随模式切换到浮层再切回。模拟会话核对两种摘要下短语填入、预览栏开关，以及侧栏展开、折叠和悬停时的入口数量。[侧栏布局](docs/fork-capabilities.md#native-sidebar-layout) · [快捷短语](docs/fork-capabilities.md#quick-phrases)

皮肤的摘要浮层复用原生的横向进入动画，但显示态会保持摘要动画面板不透明，避免首帧先透出未模糊的页面文字。隐藏态仍由原生 `aria-hidden`、`inert` 和动画状态控制，停靠摘要与快捷短语不复用这条规则。样式版本在 `runtime/src/injector/dream_skin.rs` 递增；隔离 DOM 验证覆盖可见首帧和隐藏态。

### Codex Build 40556 的五项原生适配（等待上游吸收）

本次修复兼容 macOS 版 Codex 26.1209.41427，保留原有偏好和原生菜单样式。 [Rust 注入器](runtime/src/injector) 中的 `adapters.rs` 和 `tabs.rs` 识别同步读取、异步更新的菜单。侧栏在原生窗口分组加入新标签页和并排打开操作，标题菜单保持原样。侧栏导航显式指定其他目标时继续交给 Codex。 `pets.rs` 识别带方向的动画序列并保留减少动态效果设置。 `features.rs` 跟随合并后的布局信号，访问权限仍由宿主判断。 `recommendations.rs` 从外层信号读取主机，识别选择器缓存的会话类型。 `terminal.rs` 接入激活标签后的展开操作和关闭最后一个标签后的收起操作。

合并时用 `git log -S'deferred_menu_edits' -- runtime/src/injector/tabs.rs` 定位，逐项核对原生调用和旧版路径。上游覆盖同一行为后可移除对应差异。用独立的 `webview.asar` 副本运行 `adapters.rs` 中的整包与缓存测试。整包检查分别核对菜单和侧栏，单独识别到会话导航无法证明菜单已接入。该构建共读取 27,561 个模块，安装后启动器确认 14 项已启用，当前会话页的侧栏菜单返回两项操作。另用隔离数据复放宠物动画、侧栏布局、推荐档位和终端开合。[更新日志](CHANGELOG.md#未发布)

### Codex App Server 请求兼容（等待上游吸收）

Build 36969 通过 Electron 发送 `mcp-request` 并接收 `mcp-response`。Build 40556 调用桌面服务的 `appServer.request`。Rust 宿主、快捷短语与 Fast 菜单共用 `requestNativeAppServer`。回包按主机与请求编号匹配，每个请求只发送一次。沿用旧通道的宿主在缺少可识别的原生入口时仍可使用 `fetch`。 [注入脚本](inject/codex-panel.user.js) · [Rust 桥接](runtime/src/injector/assets/app_server_0.js)

合并时用 `git log -S'allowLegacyMcp' -- inject/codex-panel.user.js` 定位。上游在两个构建提供等价请求与回包行为后可移除。隔离测试覆盖账号读取、会话查询、快捷短语、Fast 和超时后的单次发送。当前改动待在已安装应用复验。 [桥接测试](test/injector.test.mjs) · [用户说明](docs/fork-capabilities.md#codex-updates-through-panel) · [更新日志](CHANGELOG.md#未发布)

Codex 侧边栏布局（长期保留）。Launcher 在「偏好设置 → 常用」保存 `nativeSidebarLayout`，默认跟随 Codex，也可切换到经典侧边栏或图标栏与侧边栏。入口为 `launcher/src/App.tsx` 与 `src-tauri/src/main.rs`。连接心跳经 `runtime/src/injector/bridge.rs` 将偏好交给原生布局适配。Build 36969 的图标栏选择器和外壳共用同一个布局信号，宿主负责访问条件、上下文侧栏以及活动和 Dot 的位置。实包模块复放对照了原生布局在三种选择下的行为。Build 41015、41890 和 42668 移除了双栏选择器。runtime/src/injector/features.rs 通过原生 renderBrowserPanels 和工作区挂载点定位导航。`runtime/src/injector/assets/settings_runtime.js` 复用同一份原生导航。图标栏复用原生导航行渲染「主页」，下方是自定义快捷方式和「更多」。图标使用 20px 尺寸，背景与侧栏共用皮肤。`inject/codex-panel.user.js` 复用原生侧栏的页面分类，记录「主页」返回位置。主页高亮取决于会话列表是否可用。标题栏开关只控制当前可折叠的左栏，固定侧栏和任务面板不显示开关。保留原生 contextualNavigation。Build 42668 移除了资料空间、自动化和自定义的专用组件，缺失时由 pageNavigation 提供页面链接，走原生路由。原生快捷方式按唯一选中项分配到图标栏和更多菜单，同时匹配资料空间和站点时优先选中站点。悬浮预览整体避开图标栏，原生功能侧栏给窗口按钮保留标题栏高度。从图标栏或「其他」进入功能页时，外壳释放会话栏宽度，保留原生 `leadingSidebarSlot`。底部独立挂载原生页脚，复用紧凑头像、用量和 Skydive 的可用条件。会话列表上方保留「新聊天」、个人和共享 Dot，折叠与悬浮预览共享会话内容，不重复挂载页脚。未识别到布局时控件置灰并保留偏好。本次通过 Build 42668 静态整包检查，在隔离 Chromium 模拟外壳中验证了侧栏开关和三组导航。41015 和 41890 已通过原生模块改写与语法检查，41890 在隔离浏览器中回放切换、面板高亮、更多菜单和折叠。42668 通过整包与缓存检查，隔离浏览器使用该版本的原生分类函数和模拟外壳回放 22 个功能入口及主页返回。定向测试见 [导航测试](test/inject-navigation-regression.test.mjs)。适配总览分别显示「侧边栏布局」与「设置界面」的状态。合并时保留原生布局分支与实时生效，待上游提供等价偏好后可移除。可用 `git log -S'nativeSidebarLayout' -- launcher/src/App.tsx` 定位。[用户说明](docs/fork-capabilities.md#native-sidebar-layout) · [更新日志](CHANGELOG.md#未发布)

Codex 26.1204.51411（macOS arm64，Build 36969）宿主适配（等待上游吸收）。注入脚本从当前活动页寻找新版原生主内容区域。任务面板在图标栏模式下挂到工作区，在经典模式下挂到主内容区。隔离 Chromium 测试覆盖两种布局的入口点击、面板加载和原生导航恢复。发送限制适配通过新版带键的信号读取额度和 Provider。Dot 偏好订阅接入原生作用域信号。会话菜单为新版组装函数传入 Panel 菜单项，打开会话时调用原生布局接口。排队消息标记随新版包装组件传递到原生队列。终端改用所选布局的控制器创建原生终端标签。检查更新从原生作用域信号读取当前频道。实包副本读取了 26,965 个模块并完成全部 14 项适配。合并时按实际原生调用核对上述路径。[源码适配](runtime/src/injector) · [用户说明](docs/fork-capabilities.md#rspack-based-codex-builds) · [更新日志](CHANGELOG.md#未发布)

macOS 启动器设置保存（2026-12-03，等待上游吸收）：Tauri 调用改用原生 `postMessage` 通道，避开自定义协议请求未完成时一直等待的路径；保留原鉴权、成功与失败回调、载荷序列化及 Channel 协议，不超时重发写入。会话用量弹窗保存期间允许关闭，关闭不取消或重复提交写入。代码为 `src-tauri/src/macos_ipc.js`、`src-tauri/src/main.rs` 和 `launcher/src/App.tsx`；针对性验证为 `test/launcher-macos-ipc.test.mjs` 与 `launcher/src/App.spec.tsx`，覆盖偏好消息、二进制与 Channel 载荷及保存未完成时关闭窗口；独立数据目录、独立 Bundle ID 且禁网的原生窗口已验证位置双向切换、保存后控件可操作、关闭并重开弹窗及偏好文件回读。用户入口同步中英文 README 与 `docs/fork-capabilities.md#native-composer-usage`，发布说明见中文 `CHANGELOG.md`。来源可用 `git log -S'macos_ipc.js' -- src-tauri/src/main.rs` 定位；合并时保留消息协议与单次写入语义，上游提供等价传输修复后移除对应差异。

Codex 26.1123.92249（macOS arm64，build 32874）将界面移入同目录的 `webview.asar`。Rust 启动、后台适配和离线检查均按实际界面资源包读取并计算缓存摘要。会话菜单识别新版输入框注册参数，推荐档位识别本地 provider 的独立判断。启动器持续显示整体或逐项适配错误，普通数字在淡出时合并最新值，连续回复期间也会按动画节奏更新。输入框用量栏沿用[原生会话用量](docs/fork-capabilities.md#native-composer-usage)的布局。隔离读取该版本的 26,107 个模块后，13 项适配全部准备成功，更新列表据此标记该构建为已验证源码适配。补充验证当前 26.1123.101703 / build 33106：独立副本的 26,107 个模块全部可读取，13 项适配均准备成功；真实速度设置与菜单函数在原生权限为空、模型未声明速度档位时，隔离渲染在补丁开启后显示 priority/ultrafast，关闭后恢复隐藏，源模型数据不变。新增新旧资源包选择、内容摘要更新及损坏独立包不回退的回归检查。验证范围见[能力索引](docs/fork-capabilities.md#rspack-based-codex-builds)。合并上游时分别核对资源选择、各功能契约与错误展示，等价实现可替换对应差异。

自定义服务推荐档位（等待上游吸收）。本地会话使用非 OpenAI provider 时，原生模型选择器读取已登录账号的推荐档位，并按推理强度合并 Panel 保存的自定义项。未覆盖的强度继承当前服务支持的账号推荐，清空后完全跟随账号。入口为启动器“偏好设置 → 模型与高级 → 配置上下文 → 推荐档位”。设置由现有模型配置命令保存在 `model-context.json` 的 `recommendedModelTiers`。Rust 注入器在 Codex 页面初始化时读取该字段，原生目录负责过滤可用模型与强度。针对 Codex 26.1120.50957 的隔离验证执行了安装包中的选择器模块，覆盖账号推荐以及自定义一档、两档。代码见 `launcher/src/ModelContextSettings.tsx`、`runtime/src/models.rs` 和 `runtime/src/injector/recommendations.rs`。用户说明见中英文 README、`docs/fork-capabilities.md#per-model-context-windows` 及中文变更日志。可用 `git log -S'recommendedModelTiers' -- runtime/src/models.rs` 定位引入提交。上游支持自定义 provider 的账号推荐与档位编辑后可移除此适配。

本次推荐组选择修复（等待上游吸收）。`selection_edits` 先选取第一组满足原生档位数量要求的账号推荐，所有组都不足时使用第一组包含可用档位的账号推荐，再按推理强度合并自定义项。官方 OpenAI 和远端会话采用原生规则。回归以较早的推荐组只含 Low、后续组满足原生要求为夹具，另隔离复放 Build 33106 的真实选择器。上游提供等价选择后可移除。来源可用 `git log -S'panelNativePresetSize' -- runtime/src/injector/recommendations.rs` 定位。[选择逻辑与测试](runtime/src/injector/recommendations.rs) · [用户说明](docs/fork-capabilities.md#per-model-context-windows)

Fast / Ultrafast 会话目录隔离（2026-12-01，等待上游吸收）：开关不再写入全局 `model_catalog_json` 或 `model_catalog_url`，也不再启动模型目录代理。通过原生公共请求入口，在本地 `thread/start`、`thread/resume` 发送前按实际 cwd 和 provider 读取目录、生成独立副本，仅向本次请求追加目录配置；显式请求目录优先。每次读取源以保留项目目录和最新上下文设置。旧版状态只用于精确匹配的一次恢复，用户后来改过的字段保持原样。代码见 `runtime/src/models_adapter.rs`、`runtime/src/injector/features.rs` 和 `runtime/src/injector/assets/ultrafast_runtime.js`。验证覆盖目录与配置字节不变、项目/provider 隔离、旧记录精确恢复、异步请求及直接 RPC；当前 App 真实模块的 Rust 改写/解析通过，隔离真实 CLI 已确认临时配置会发送所选档位。已有加载中的会话需重启 Codex，服务端实际档位支持不在本修复承诺内。上游支持不改目录的同等核心能力后移除。

Fast / Ultrafast 重连与平台可用性（本次修复，等待上游吸收）。未内置 CUA 的 macOS 宿主启用此选项时，`processes::ultrafast_restart_required` 核对 TCP 调试端口的监听进程、已配置的 Codex 可执行文件及端口参数，再检查主进程或其 Node 工具进程是否直接派生包内 `codex app-server`。运行时将结果随连接状态返回，Launcher 保持连接就绪，并沿用重启提醒和确认入口。Microsoft Store 版 Codex 使用应用包内置会话核心。Launcher 将开关标为不可用并显示原因，`Environment::renderer_preferences` 在发给界面的偏好中关闭该选项，用户值仍保存在偏好文件。合并时保留连接状态与重启提示的独立判断，以及 Store 安装路径的支持边界。上游支持等价的核心接入后可重新评估。来源可用 `git log -S'ultrafast_restart_required' -- runtime/src/injector/processes.rs` 定位。[进程识别](runtime/src/injector/processes.rs) · [运行时状态](runtime/src/injector.rs) · [偏好读取](runtime/src/injector/config.rs) · [启动器状态](src-tauri/src/main.rs) · [界面测试](launcher/src/App.spec.tsx) · [用户说明](docs/fork-capabilities.md#custom-provider-ultrafast)

原生适配启动时机（等待上游吸收）。Panel 启动 Codex 时按安装包内容与模块依赖查询已合成的 Rspack 补丁。启动拦截仅在匹配的主框架加载入口脚本时替换响应。每次启动、重连或手动重试，Panel 都会在适配准备完成后立即刷新一次 Codex 界面。刷新可能影响未发送的草稿、附件和正在提交的消息。即使已有相同版本的缓存也会刷新。心跳和菜单延迟挂载只同步状态。刷新前已打开的任务面板会自动重开。

通过 Panel 更新 Codex 时，`runtime/src/codex_update.rs` 从验签后的暂存应用生成适配缓存，安装后按资源内容复用。`--apply-adapters-after-update` 用于预热缺失的缓存。每轮适配在 `native_adapters` 汇合后调用一次 `reload_renderer`，读取入口修订号、菜单和侧栏的实际状态。会话菜单加载失败后提供「重试加载」。[用户说明](docs/fork-capabilities.md#codex-updates-through-panel)

代码在 `runtime/src/injector.rs`、`runtime/src/injector/startup.rs`、`runtime/src/injector/adapters.rs` 和 `launcher/src/App.tsx`。通过 `git log -S'pendingStartup' -- runtime/src/injector.rs` 定位。隔离 smoke 测试覆盖首条请求仍在处理时的后台准备、手动重试、入口接管和重连。隔离 Electron 验证管道模式在首次加载时应用实际补丁。macOS 的 LaunchServices + TCP 模式仍取决于调试连接和窗口的启动顺序。中英文 README、能力索引和中文 CHANGELOG 的未发布条目记录用户行为。上游提供等价的启动时机和入口验证后可移除。

Rust 会话菜单初始化顺序修复（2026-11-27，等待上游吸收）：完整适配计划直接随改写后的原生入口初始化，保证先于 factory 注册执行，不再只依赖新文档脚本。`entryWrapped` 区分已准备计划与真正接管入口；同版本重连仍检查入口是否已接管。刷新后尚未接管时报告失败，用户可通过运行概览的会话菜单重试。菜单等待 15 秒仍未执行会明确失败，后续侧栏真正执行时恢复就绪；启动器从周期状态与主动查询同步菜单，避免首次通知遗漏后继续等待。代码在 `runtime/src/injector/{source_ast.rs,adapters.rs}`、`runtime/src/injector.rs` 及运行时资产；验证覆盖无预注入的初始/延迟模块执行、同版本有效重连与失效重连恢复。用户说明见中英文 README、中文 `CHANGELOG.md` 和会话标签能力索引。上游提供同等初始化与状态确认后可移除此差异。

本次更新频道和会话菜单状态修复（等待上游吸收）。连接后原生频道仍在加载时，自动检查等待频道就绪，开始查询后才计入 15 分钟间隔。手动检查不依赖频道绑定。原生更新适配以频道读取及状态订阅均启用为就绪条件。适配总览等候会话菜单实际挂载，15 秒超时记为部分失败，侧栏晚到时重新汇总并保留其他失败。macOS arm64 的 26.1123.101703 / Build 33106 隔离资源包完成 26,107 个模块的 13 项适配准备，另独立复放了频道读取及订阅。更新列表的「已验证源码适配」标记按架构、版本和构建号读取该记录。合并时保留本地就绪与实际检查间隔的边界，及侧栏晚到后的状态回读。原生状态等价后可移除。来源可用 `git log -S'publish_finished_adapters' -- runtime/src/injector.rs` 定位。 [运行时](runtime/src/injector.rs) · [更新绑定](runtime/src/injector/update_bindings.rs) · [隔离测试](runtime/tests/injector_smoke.rs) · [用户说明](docs/fork-capabilities.md#codex-updates-through-panel)

更新状态与连接通知隔离（等待上游吸收）。`runtime/src/injector.rs` 的 `managedStatus` 仅携带连接信息。[启动器](src-tauri/src/main.rs) 接收连接通知、注入失败或服务停止时保留 Panel 的版本列表、下载进度和已验证包。原生更新的安装入口只在连接时可用。合并时保留这两类状态的边界，核对断连后仍能选版下载和回退。原始变更以 `git log -S'include_updates' -- src-tauri/src/main.rs` 定位。上游具备等价隔离及验证后移除。[更新路径](#通过-panel-完成-codex-更新重启)

连接状态协议（2026-11-27，等待上游吸收）：Rust `runtime/src/injector.rs` 的 `managed_status` 同时保留控制接口的 `status.pageVisible` 和启动器事件需要的外层 `pageVisible`；`update_action` 出口将缺失或 null 的更新版本列表输出为 `[]`。修正前，事件因缺字段被忽略，控制轮询又因 `codexUpdateVersions:null` 无法解析为 Vec，导致已连接持续显示等待。基础连接就绪与更新检查结果独立；保留 `src-tauri/src/main.rs` 的原有状态解析与真实就绪判断。当前以 `codex_updates_work_without_injection_and_use_native_rollout_when_connected` 核对断连和已连接时的检查结果，原管道 CDP 自检曾覆盖 pending、error 和正常空列表。用户说明为中英文 README 与 `docs/fork-capabilities.md#rspack-based-codex-builds`，发布记录在中文 `CHANGELOG.md` 未发布；来源用 `git log -S'connected_status_keeps_launcher_fields_when_update_check_has_no_versions' -- runtime/src/injector.rs` 定位。上游具备等价协议及验证后移除；现场安装验证单独记录。

旧版会话标签语义契约恢复（2026-11-23，等待上游吸收）：另一台 Codex 26.1111.21308 报 `Native conversation focus missing or ambiguous`。语义重构误将原有 `focus(scope, view.tabId)` 约定收窄为只接收整个 `view`，并要求侧栏最终展示 props 转发实际只在输入中使用的 `conversationId`。`runtime/src/injector/tabs.rs` 保留 scope、视图参数绑定和唯一候选核对，同时接受 `view.tabId`；侧栏从入参绑定取得会话 ID，并关联原生导航调用，默认值解构取其左侧绑定，不恢复模块位置或变量名依赖。两个最小旧契约夹具均修前失败、修后通过；`tabs/rspack/revisions/window-target` 定向检查 41 项通过、1 项可选提取夹具跳过。另从官方 `appcast-26.1111.21308.xml` 的完整包提取真实 27194 `app.asar`（SHA-256 `64782f30d783c24eb483e92f9a2e884ada6d24dc105fc27659ba16e073da145c`），在隔离环境中读取 25,488 个 factory：修前复现同焦点错误，修后七项功能及原生服务/更新规划均无错误；当前 26.1117.41037 / build 29803 的隔离源码副本同样全部通过。未启动旧 App 或核对另一台机器的运行界面，不能据此断言整页错误根因或远端验收。用户说明同步中英文 README、中文 `CHANGELOG.md` 与能力索引；来源 `7080cddb`。上游提供等价焦点与侧栏支持后随会话标签适配评估移除。

Codex 指定升级和回退版本（等待上游吸收）。运行概览的更新卡片列出官方清单中符合系统和架构条件的版本。`runtime/src/codex_update.rs` 从已安装应用的 `Info.plist` 读取版本和构建号。独立更新进程将当前构建作为 `installed` 行交给启动器，`launcher/src/App.tsx` 按完整版本号降序排列，同版本按构建号降序排列。只有该行标明「当前版本」，仅供对照，不参与下载和安装。更新服务按构建号生成 `downgrade` 状态，供回退操作使用。升级优先使用直达有效增量包，其次用同一条目的官方签名 ZIP。低于当前构建的版本只有在提供适用的官方签名 ZIP 时才可回退，必须主动选择，即使已是最新版也可使用。使用 ZIP 的目标标记「完整包」，可回退的目标标记「可回退」，没有适用包的版本标记「无可用更新包」并置灰。升级默认优先选最新的可下载且有源码适配记录的版本，记录按架构、版本和构建号匹配。下载从同一清单快照解析所选目标，由 `runtime/src/codex_update.rs` 验签、验证应用后暂存。新包通过验证后才替换待安装包，取消或失败时可重新选中原包。恢复待安装包不要求连接，连接后才按自动检查设置和原有间隔读取清单。

Codex 安装前适配检查（等待上游吸收）。[更新服务](runtime/src/codex_update.rs)在验签后调用 [prepare_update_cache](runtime/src/injector/adapters.rs)，恢复已下载包时也按当前规则复查。扫描报错、资源解析失败或必需功能适配失败、不完整时阻止该包进入安装，保留此前可用的包。沿用运行时对可选入口缺失的判定。扫描通过但 `version_row` 中的版本、Build 和架构没有验证记录时，[启动器](src-tauri/src/main.rs)在退出前通过[安装确认框](src-tauri/src/update_dialog.rs)提示风险。没有可扫描入口和 Codex 自带更新也须提示。当前版本的实时结果不回填历史记录。核对失败包、未收录包、已验证包及恢复路径，见[用户说明](docs/fork-capabilities.md#codex-updates-through-panel)。本次改动可用 `git log -S'codex_update_adapter_warning' -- src-tauri/src/main.rs` 定位。上游覆盖安装前检查和确认流程后评估移除。

`launcher/src/App.tsx` 用 `displayedCodexVersion` 在没有目标时显示当前构建。下载、安装和删除操作仍由 `targetCodexBuild` 决定。对未下载的目标提供下载按钮，选中已暂存目标时提供安装按钮。安装向 `install_codex_update` 传入所选待安装构建，确认框显示目标版本及是否回退。退出前重新核对目标，遇到自带更新冲突时保留当前会话，安装回读核对精确版本及构建号。定向验证入口为 Rust `codex_update`、启动器组件及安装测试。手动删除经 `control_codex_update_download` 和 `discard-staged-codex-update` 核对所选构建与暂存记录，只清理 `codex-update/staged`，随后恢复官方版本列表。可用 `git log -S'rollback_available' -- runtime/src/codex_update.rs` 定位。上游提供等价版本选择后可移除。 [英文 README](README.md) · [中文 README](README.zh-CN.md) · [能力说明](docs/fork-capabilities.md#codex-updates-through-panel) · [更新日志](CHANGELOG.md#未发布)

Codex 更新清单快照与失败重查（2026-11-21，等待上游吸收）：官方 appcast 会按 `installation_id` 灰度分流，只读实测其余参数相同时可 HTTP 307 分流到不同版本。Panel 在私有更新目录保存稳定的 installation ID，检查之间沿用同一灰度分配；账号读取失败、缺少套餐或返回 `unknown` 时使用公开的 `free` 分流。检查成功的内部 offer 仍附带本次 `appcastXml`，仅在既有进程内缓存中保留。下载将其写入原临时清单并沿用原目标、已装构建、架构、长度、Ed25519 和 App/CLI 签名校验，不再次读取另一清单或账号 plan。手动强制检查替换旧快照。Launcher 在 failed 状态提供检查更新按钮，不能继续显示失效的下载入口。代码为 `runtime/src/codex_update.rs`、`runtime/src/injector.rs` 和 `launcher/src/App.tsx`；定向验证为固定 installation ID、账号读取异常回退 `free`、本地 appcast 变化后仍下载选定目标、force check 恢复、App 失败图标和点击路径；不实际下载/安装官方更新。用户说明同步中英文 README、中文 `CHANGELOG.md` 及 `docs/fork-capabilities.md#codex-updates-through-panel`。官方检查与下载提供同一不可变目标契约后可重新评估。

构建号（本次变更，长期保留）。为使不同克隆、worktree 和源码压缩包的本地构建号一致，[打包脚本](scripts/run-tauri.mjs) 从 Git 跟踪的 [BUILD_NUMBER](BUILD_NUMBER) 读取正整数。重新安装或失败重试不修改编号，需要新构建号时将数字加一并随代码提交。macOS `codex:install` 在准备资源前通过 `createLocalBuildEnvironment` 读取并打印编号，再沿用同一环境调用 `runTauri`，资源准备和编译实时输出到终端。来源用 `git log --diff-filter=A -- BUILD_NUMBER` 定位。

本次改动让 `.github/workflows/release-macos.yml` 的 macOS 和 Windows 构建任务通过 `CODEX_PANEL_RELEASE_BUILD_NUMBER` 把同一个 `github.run_number` 交给 `scripts/run-tauri.mjs`。同一次发布运行的重试使用同一号。两类包都通过 `CODEX_PANEL_BUILD_NUMBER` 写入 `src-tauri/src/main.rs` 的 `BUILD_NUMBER` 和进程快照，供启动日志与 `launcher/src/App.tsx` 的「关于」显示。macOS 另通过 `bundle.macOS.bundleVersion` 写入 `CFBundleVersion`。合并时保留标签决定产品 SemVer 和更新排序、发布构建号取工作流运行编号、本地构建号取仓库文件的边界。上游提供等价双平台构建编号后评估吸收。定向检查见 `test/local-build-number.test.mjs`，发布后可回读 macOS 包的 Info.plist。用户入口为中英文 README、`docs/fork-capabilities.md#local-build-numbers` 和中文 `CHANGELOG.md`。来源可用 `git log -S'CODEX_PANEL_RELEASE_BUILD_NUMBER' -- scripts/run-tauri.mjs` 定位。

原生适配后台进度与并发（2026-11-20，长期保留）：主窗口先挂载基础 Panel 入口并注册连接，再异步读取适配缓存、提取源码和分析各能力；不再以完整适配作为连接门槛。源码读取和语义分析在 Rust 后台任务中运行，独立能力由最多四个 worker 有界并发，各自建立 Context，共用只读 Catalog，重叠工厂改写从原始工厂统一合成；宠物窗口等待主窗口首轮准备完成后复用结果，等待不阻塞基础连接。各能力完成即通知，`nativeServices` / `nativeUpdate` 描述通过 `FuturesUnordered` 并发热启用，不让一项 CDP 应用等待阻塞其他能力的准备及进度；需要重新加载的界面补丁统一合成，准备完成后自动刷新一次启用。个别能力失败不阻止其他成功项。已有成功缓存跨进程复用。独立 `nativeAdaptersStatus` 事件把阶段、能力及模块进度传至 Rust snapshot；启动器顶部现有状态模块保留原连接图标、标题、状态及说明，在 reading/adapting/prepared/applying 时将适配文字、三维模块图谱及进度条放在连接状态下方，占满卡片宽度，不在卡片外另加提示或覆盖连接状态。图谱模块节点与弧形光流读取真实 waiting/loading/prepared/ready/failed 状态，统一使用灰/蓝/黄/绿/红并配文字图例；prepared 明确表示已适配、等待应用，不能视作已启用。常显最多 10 个功能名，选中或悬停、失败、loading 优先，保留全部节点及悬停/点击详情；名称显示修复用 `git log -S'visibleLabels' -- launcher/src/NativeAdapterGraph.tsx` 定位。支持拖动旋转和点击节点查看详情，新增模块不增加区域高度。仅整体 ready 后光流汇回核心并短暂显示成功，再收起适配区域；partial/failed 保持实际状态，不走成功完成动画。减少动态效果时遵循用户设置。该显示变更沿用已有事件，不改变并发、缓存或原生协议。资源读取明确标明阶段；路径单独一行省略，title保留完整文本，避免末尾字符单独换行。nativeAdaptersStatus.progress 传当前阶段百分比；源码读取、模块分析和合成使用真实处理数量，模块进度最多每 100ms 更新一次且结束必报，adapt 汇总各项处理比例；缓存及写入有真实计数时显示相应阶段进度，无计数时为 null，不能用估计耗时冒充整体百分比；收起后不常驻成功清单；连接错误、需重启和停止状态优先于适配提示；不能复用会把连接降级的 waitingForCodex。受控最终重载使用有界 applyingNativeAdapters 标识，结束后仍按真实 renderer 就绪状态判断。现行代码为 `runtime/src/injector/adapters.rs`、`runtime/src/injector/adapters/cache.rs`、`runtime/src/injector/revisions.rs`、`runtime/src/injector.rs`、`src-tauri/src/main.rs`、`launcher/src/App.tsx`、`launcher/src/NativeAdapterGraph.tsx` 和 `launcher/src/NativeAdapterGraph.css`。定向 Rust 注入自检 42 项及模拟注入 smoke 3 项已通过，覆盖模块缓存、进度、基础先连接、服务完成即应用和界面统一刷新；完整 Codex build 30866 ASAR 副本的冷准备与缓存命中均通过，十二项适配成功，命中时跳过源码提取和分析。已安装 App 仍待验收。图谱验证要求覆盖状态映射、旋转、节点详情及完成/失败分支，安装后的实际 App 效果单独验收。用户说明同步中英文 README、中文 `CHANGELOG.md` 与能力索引。来源定位 `f0199c19`；本次并发应用用 `git log -S'complete_adapter_application' -- runtime/src/injector.rs` 定位，管道 CDP 自检确认两项请求同时等待、反序完成时其他模块进度仍可更新。原生不再需要适配后可随对应补丁移除。

快捷短语命令提示与跨行删除（2026-11-20，等待上游吸收）：配置编辑器在行首 Backspace 时合并上一行，行尾 Delete 对称合并下一行，保持可连续删除；2026-11-23 补齐非空选区的删除事务，Backspace/Delete 可删除跨段落文本、Skill 标签及全选内容，避免 ProseMirror 禁止浏览器默认跨段删除后没有执行编辑。两个删除键的跨行与 AllSelection 定向测试修前失败、修后通过；隔离 Chromium 打开真实注入配置对话框，验证删除、全选清空后输入、行首合并和保存重开，主会话草稿不变。未安装或刷新日常 App。Enter 仍逐行添加独立短语。输入 `@` 或 `$` 显示当前会话可用的 Skill 命令，随输入实时筛选，精确名称优先于名称前缀、名称包含及说明匹配，支持方向键选择、Enter/Tab 或鼠标插入及 Escape 关闭；优先复用原生 Skill 查询结果，尚未读取时通过相同 host/cwd 的只读 skills/list 拉取。插入使用原生 controller 的 Skill mention 方法，但仅作用于独立配置文档，保存仍保留完整 Skill 引用，不改变会话草稿或触发发送。代码为 `inject/codex-panel.user.js`；直接验证为真实注入脚本与原生编辑器契约的隔离浏览器自检，覆盖冷缓存、空目录、保存重开、连续退格和零发送。用户说明同步中英文 README、中文 `CHANGELOG.md` 与能力索引；来源定位 `git log -S'requestQuickPhraseSkills' -- inject/codex-panel.user.js`，原生提供等价独立配置编辑后评估移除。

原生适配方案持久缓存（2026-11-20，长期保留；2026-11-21 改为逐模块）：初始化先在当前 Panel 数据目录的 `codex-adapters` 读取成功方案，再决定是否提取界面资源和运行 AST 分析。Rust 缓存以界面资源包内容 SHA-256 为持久标识。每次流式计算摘要并检查读取前后的文件变化，路径、ctime、inode、权限等不进入持久键；同内容复制或属性变化不再触发全部模块失效，真实内容改变仍重算。Node 旧 metadata 缓存与 Rust 初版整包缓存不作为新格式的命中，首次采用逐项格式需构建一次。`runtime/src/injector/revisions.rs` 用 syn/quote/proc_macro2 解析函数及其 helper 闭包，从各入口追踪实际依赖，分别计算源码目录、quota、ultrafast、dot、tabs、queue、pets、projectlessChat、repositoryBranchPrefix、settingsPresentation、terminal、nativeUpdate、nativeServices 及重叠合成摘要，包含 Cargo.lock 中 parser 版本，不使用整个注入脚本摘要；同文件的独立适配实现分别判断，注释、测试、浏览器资源与产品版本变更不使分析缓存失效。普通 UI、快捷短语、媒体及 build 号不使适配失效；修改单项只重算该项，共享依赖变化只重算受影响项。`runtime/src/injector/adapters.rs` 与 `adapters/cache.rs` 分别持久保存成功模块，单项失败不清除成功项，重试只处理失败项；主窗口与仅宠物模式共用 pets、nativeServices 等模块结果，主入口与最终组合分别缓存，重叠工厂始终从原始源码统一合成。完整缓存命中跳过源码提取和语义分析；新进程有单项变化时仍读取一次原生源码，其他项复用已有分析。独立缺项共用一次读取的只读源码目录，宠物窗口延后首轮准备以复用主窗口结果，不重复读取。原子写入只保存工厂改写、模块导出描述和入口源码，不保存凭据、会话、偏好或实时服务数据；偏好和入口 URL 每次重新生成，原始工厂字节门禁保留。`runtime/src/injector.rs` 不使用整体注入摘要作为分析版本；应用版本另包含实际浏览器运行时资源，运行时代码更新只重新应用界面而复用分析缓存。nativeServices 与 nativeUpdate 独立通知并即时应用；Rust runtime 编译包含摘要、缓存及 renderer 资源。隔离验证覆盖跨进程命中、单项变化、共享依赖变化、失败单项重试、损坏组合复用模块、full/pets 共用和资源清单；未安装或刷新日常 Codex。用户说明同步中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#rspack-based-codex-builds`；原始实现见 `996ed497`，Rust 迁移用 `git log -- runtime/src/injector/revisions.rs runtime/src/injector/adapters/cache.rs` 定位。原生不再需要适配时可随适配器移除缓存。

原生适配按语义定位（2026-11-20，长期保留）：用户要求移除所有对代码位置的依赖。当前 Rspack 与旧 ESM 适配统一使用现有依赖 Oxc 的语法树、词法绑定、导出和调用图，取消生成文件名/哈希、压缩变量、模块共现、相邻声明、对象字段排列、末尾导出和剩余源码批量替换。此前按版本追加字符串或正则分支的记录仅为历史，不再是当前实现规则。`runtime/src/injector/adapters.rs` 从全部 webview JS 的 Rspack 协议导出收集工厂与轻量导出索引，读取声明不执行 chunk 或 factory；具体 id/chunk 仅由该安装包的图产生。AST 范围仅用于编辑已识别节点，Rspack factory 参数和导出协议仍为真实契约。`runtime/src/injector/source_ast.rs` 提供绑定及范围编辑。`runtime/src/injector/` 下的功能模块、`legacy.rs` 和 `update_bindings.rs` 沿实际数据流识别额度、Ultrafast、Dot、标签/通知、队列、宠物、无项目新聊天、更新订阅和渠道。项目/自动化/宠物服务由规划阶段生成导出描述，运行时不扫描源码字符串，也不执行未知工厂探测服务；旧版仅导入声明的同源 ESM 节点并校验导出能力。原始工厂字节核对仍保留，拒绝应用到已变更模块；local/custom provider、policy blocker、通知附加 state、归档 active 与原生布局/焦点边界保留。全目录验证暴露的 pets 无条件解析已用三条独立语义线索 OR 预筛修复，最终仍由 AST 校验；缓存限制总节点数，规划的能力检查分别持有自身 AST，不保留全部工厂的解析图。现行 `runtime/src/injector/source_ast.rs` 使用 runtime/Cargo.lock 锁定的 Oxc Rust parser，随原生 runtime 编译，不打包 Node parser 或原生 binding。语法绑定、导出和调用关系的定位规则不因 Rust 迁移改变。验证入口见 [Rust 整包检查](runtime/README.md#检查新版-codex-适配) 和 `runtime/tests/injector_smoke.rs`。此前曾静态核对 26.1117.31558 / 29513 的全部工厂及真实函数隔离复放。未安装、重启或执行真实账号发送，不将准备成功称为真实 App 验收。用户说明同步中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#rspack-based-codex-builds`；来源定位 `3168beaa`。上游提供等价能力后可移除对应补丁，后续兼容仅以真实契约变化重新评估，不重新引入位置规则。

下载失败后续传（2026-11-20，等待上游吸收）：`runtime/src/codex_update.rs` 在网络中断或超时后保留大小有效的部分内容，同进程重试相同目标版本/构建复用会话及 HTTP Range。取消、更换目标、无效范围和验签失败保留清理流程，服务退出后不恢复续传；不改变官方签名验证和安装时机。定向验证为 download/transport 测试，不修改生产下载。用户说明同步中英文 README、中文 `CHANGELOG.md` 与能力索引；定位 `git log -S'failure.retryable' -- scripts/codex-update-transport.mjs`。上游提供等价续传后评估移除。

设置开关交互（2026-11-20，等待上游吸收）：`launcher/src/App.tsx` 公共 Setting 和 `PetAnimationSettings.tsx` 声音设置统一仅开关本身及键盘激活切换，标题、说明和空白不切换；保留无障碍名称、说明关联和依赖禁用。Web 设置已使用独立开关按钮。定向验证为 `launcher/src/App.spec.tsx` 与隔离浏览器直接操作，不修改当前账号配置。用户说明同步中英文 README、中文 `CHANGELOG.md` 与能力索引；定位 `git log -S'aria-label={title}' -- launcher/src/App.tsx`。上游提供等价交互后评估移除。

发布完整性与构建缓存（2026-11-19，长期保留）。`.github/workflows/release-macos.yml` 的托管路径首次在 ARM `macos-15` 执行 macOS 通用版编译及打包，确认 ARM 分配失败后自动重试改用 `macos-15-intel`。两种运行器均生成包含 Apple Silicon 与 Intel 的通用版。`.github/workflows/build-release-macos.yml` 将未签名 App 和发布说明归档供 `package-macos` 签名、验签和打包。托管作业通过 GitHub Actions 产物交接该归档。自托管作业使用同一台专用 Mac，在检出目录外按运行 ID 和构建尝试号交接归档，仅在签名后上传发布产物。打包作业用构建作业输出的标识定位归档，真机构建清理存放超过 30 天的归档。本地归档缺失时，打包失败并由主流程启动托管构建。真机的两个 Cargo `target` 链接到检出目录同级的 `.codex-panel-rust-targets`，供之后的真机构建复用。托管 macOS 和 Windows 通过 GitHub 保存 Rust 缓存，包含失败时的缓存。产物上传关闭重复压缩，重跑全部任务可替换同名产物。编译时提供更新公钥，供 Rust 嵌入。

首次发布的 macOS 打包未成功时，主工作流使用 `always()` 执行分配检查。GitHub 确认 ARM 未获分配且任务没有启动任何步骤后，主流程通过 `workflow_dispatch` 创建 Intel 重试运行。ARM 成功的发布只在主运行内跳过该检查。重试工作流在默认分支运行，等待原发布结束，再用自带的 `GITHUB_TOKEN` 重跑对应任务一次。重跑沿用原标签、提交、运行编号、Build 号和已成功的产物。Build 59 曾在 ARM 分配失败后跳过派发作业，手动执行检查已使原发布进入 Intel 重试。合并时保留上述触发与重试边界。GitHub 或上游提供等价调度后可评估移除。验证使用 `node --test test/release-workflow.test.mjs` 和 `actionlint`。来源可用 `git log -- .github/workflows/release-macos.yml scripts/retry-macos-release.sh` 定位。[主发布流程](.github/workflows/release-macos.yml) · [重试工作流](.github/workflows/release-macos-runner-fallback.yml)

在发布仓库注册带 `codex-panel-release` 标签的专用 Mac，准备完整 Xcode，并设 Actions 变量 `CODEX_PANEL_SELF_HOSTED_MACOS=true` 后，首次 tag 发布优先在真机编译和打包。真机 macOS、Windows 与发布都是同一次 GitHub Actions 运行中的作业，沿用同一标签、提交和 Build 号，取消发布即可停止其中的构建。真机选中 Command Line Tools 时优先使用已安装的 `/Applications/Xcode.app`，也可在运行器上设置完整 Xcode 的 `DEVELOPER_DIR`。Rust 编译前先生成并链接 macOS 12 的 ARM 与 Intel Swift 更新助手。真机打包失败时在同次运行转为托管 ARM，继续保留托管 ARM 分配失败后的 Intel 重试。真机未接单时遵循 GitHub 自托管作业的排队规则，离线维护时可关闭该变量直走托管。合并时保留同一发布所用版本、构建号与产物的关联。验证沿用[发布流程测试](test/release-workflow.test.mjs)。[发布工作流](.github/workflows/release-macos.yml) · [macOS 构建和打包](.github/workflows/build-release-macos.yml)

发布说明和主分支日志归档以 GitHub 已正式发布的 Release 为准，再用对应 Git 标签快照读取条目。隔离预演发现已取消的 `v0.7.11-fork` 会让新版说明漏掉三条产品更新，归档也会写入已取消的版本。合并时保留正式发布筛选和标签快照归档。验证见 [发布准备测试](test/prepare-fork-release.test.mjs)，来源可用 `git log -- scripts/prepare-fork-release.mjs` 定位。

Rust 迁移后，macOS 与 Windows 的发布缓存都包含 `src-tauri/target` 和 `runtime/target`。需要预热时，在 `main` 上手动运行 [Warm release build cache](.github/workflows/warm-release-cache.yml)。它用与发布一致的运行器、工具链及 Release 编译模式生成依赖缓存，命中完整缓存时跳过编译。新标签可从 `main` 恢复匹配的依赖缓存，正式构建仍重新编译应用和运行时。切换到 Intel 运行器重跑时使用该架构自己的缓存。预热任务止于编译，日常推送继续走轻量检查。验证配置用 `actionlint .github/workflows/release-macos.yml .github/workflows/warm-release-cache.yml`，实际命中与耗时以发布日志为准。

打包阶段仅安装锁定的 Tauri signer，发布汇总阶段不安装项目依赖，版本回写只安装锁定的 TOML 解析器；复用编译阶段的发布说明，删除重复版本准备、App 复制和 App 浅层验签，保留深层严格验签、打包后 CLI 冒烟及更新签名验证。`scripts/prepare-rust-app.mjs` 打包 Rust 运行时并生成完整性清单。`scripts/verify-updater-signature.mjs` 流式读取更新包计算摘要，避免整包占用内存。只有 macOS 打包和 Windows 构建都成功才发布固定六项资产；保留 tag 驱动版本、通知接收者和发布后回写规则。上述变化仅涉及维护者的构建与发布流程。验证使用 `actionlint`、`test/native-runtime-package.test.mjs`、`test/release-workflow.test.mjs`、`test/prepare-fork-release.test.mjs`、`test/release-metadata.test.mjs`、`test/updater-signature.test.mjs`，以及独立 signer 的真实 macOS 更新包验签；执行机镜像迁移需重新验证两种架构。若上游提供等价构建复用与发布门槛，可移除对应实现。来源定位：`git log -S'Preserve unsigned App for packaging' -- .github/workflows/release-macos.yml`。

模型刷新结果提示（2026-11-19，等待上游吸收）：手动刷新始终请求当前 provider，`originalCatalog` 仅保留恢复配置用途，不再截断远端刷新；请求失败保留原状态和生成目录并报错，成功后保存 provider 新快照，不改原始本地文件。`modelContextState` 按最终写入的 JSON 结构比较生效模型，忽略对象字段及模型排列顺序，保留实际参数、显式 priority 和选项数组的差异。启动、刷新和保存统一经 `withModelContextSettings` 应用自定义 API 的 Ultrafast 偏好；Launcher 通过 `CODEX_PANEL_PREFERENCES_FILE` 传递同一偏好文件，避免刷新删除启动时补齐的档位而误报更新。源目录快照不混入 Panel 补充档位。模型表头底部留白放在不透明的 sticky 表头内部，不使用透明外边距，避免滚动行从表头下方缝隙露出。`ModelContextSettings` 分别显示“模型目录已是最新，本次没有变化”、候选更新待勾选、实际生效目录更新需重启；仅后者沿原路径新增重启提醒，不清除先前未应用变更的提醒。隔离回归覆盖键/模型重排、Ultrafast 启动后重复刷新及保存、实际元数据变化。代码与验证：`scripts/codex-provider-ultrafast-catalog.mjs`、`src-tauri/src/main.rs`、`launcher/src/ModelContextSettings.tsx`、`test/codex-provider-ultrafast-catalog.test.mjs`；用户说明同步中英文 README、中文 `CHANGELOG.md` 及 `docs/fork-capabilities.md#per-model-context-windows`。定位 `git log -S'isDeepStrictEqual' -- scripts/codex-provider-ultrafast-catalog.mjs`；上游提供等价刷新反馈后移除该补充。

Codex 29030 侧栏适配（2026-11-19，等待上游吸收）：26.1111.71704 将侧栏会话行移入独立的 CGsD 模块，归档文案不再内嵌，旧资源筛选与 `codex.localTaskRow.archiveTask` 判定均无法命中。`runtime/src/injector/tabs.rs` 保留旧文案判定并接受新结构，继续使用现有导航、焦点、高亮与 menu/sidebar 双就绪标记，不改会话数据或原生布局。直接验证覆盖独立侧栏资源发现、改写后侧栏行为与就绪标记，以及当前真实安装包的改写语法；测试入口为 `injector::tabs::tests`。用户说明同步中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#conversation-tabs-and-split-view`。定位 `8d19c7b5`；上游提供等价侧栏复用与高亮行为后随标签适配一起评估移除。

GPT 目录兼容与主菜单修复（2026-11-19，等待上游吸收）：`withOfficialModels` 将服务商清单与当前安装 CLI 内置官方目录的 `gpt-` ID 取精确交集；不显示其他系列、官方未收录的 GPT 图片/音频模型或服务商未提供的官方模型。官方同名条目补齐缺失/空值元数据及空推理范围，服务商明确值和非空范围优先；缺失默认且官方默认不在服务商范围时选该范围首项；源快照、用户上下文/压缩/推理覆盖及主代理 `model_reasoning_effort` 保留。官方目录只补元数据，不代表 provider 可用性，刷新失败或兼容交集为空时保留原目录并报错；原选单不再适用但仍有候选时明确提示需重新勾选保存。`withModelContextSettings` 同时按数字版本降序排列并设置递增 `priority`，使原生 `model/list` 和主模型菜单按 6.2 → 6.1 → 6 → 5.6 显示；启动时 Ultrafast 组合与代理输出复用同一规则。主链：`ModelContextSettings` → `refresh_model_catalog` / `set_model_context_windows` → `modelContextSettings` → `model-context-catalog.json` → 原生 `model/list`。代码：`scripts/codex-provider-ultrafast-catalog.mjs`、`launcher/src/ModelContextSettings.tsx`；定向验证：`test/codex-provider-ultrafast-catalog.test.mjs` 的官方交集、缺省元数据、显式限制、源保留及主代理出站覆盖。原生 CLI 检查仅用隔离 HOME/CODEX_HOME/工作区与本机模拟服务，不访问真实 provider。用户文档：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#per-model-context-windows`；定位 `git log -S'withOfficialModels' -- scripts/codex-provider-ultrafast-catalog.mjs`。上游提供等价兼容目录与菜单顺序后重新评估。

安装确认框精简（2026-11-24，等待上游吸收）：用户要求下载验签后的确认步骤不再重复展示版本日志。`src-tauri/src/main.rs` 调用 `UpdateDialog::prompt` 时只传目标版本，macOS 和其他平台的确认框均只保留确认提示与“稍后 / 安装并重启”按钮；安装进度、取消与重启流程保留。原生确认框专用的 Markdown 模块、依赖和版本说明附件清理随该展示功能一并移除；此前的 macOS Markdown 展示与旧附件残留修复为历史实现。版本说明继续在“关于 → 版本更新”页展示。验证入口为 Rust 编译、版本说明缓存测试及 `launcher/src/App.spec.tsx`，不以此代替真实安装验收。用户说明同步中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#signed-in-app-updates`；来源可用 `git log -S'notes: Option<&str>' -- src-tauri/src/update_dialog.rs` 定位。上游具备等价确认步骤后评估移除。

更新界面版本说明（2026-11-18，等待上游吸收）：GitHub 发行版正文随选中版本经过既有自动/手动检查、缓存与状态快照传到“关于 → 版本更新”，仅在更新页面展示；页面支持 Markdown 与长内容滚动，没有正文时显示“该版本暂无版本说明。”。安装确认框只保留目标版本、确认提示与操作按钮，不重复日志。保留“查看发布说明”外链及现有下载、验签、安装与重启行为，不增加发行版请求。代码为 `src-tauri/src/main.rs`、`src-tauri/src/update_dialog.rs`、`launcher/src/App.tsx` 与 `launcher/src/launcher.css`；针对性验证入口为 `src-tauri/src/main.rs` 内版本选择/缓存测试及 `launcher/src/App.spec.tsx`，验证范围为所选版本正文传递、缓存回读及空正文显示、隔离更新页展示和原生确认框编译，实际安装与 Windows 实机效果仍待验收。用户入口同步中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#signed-in-app-updates`。来源定位：`git log -S'update_notes' -- src-tauri/src/main.rs`；上游提供等价的更新说明展示后评估移除。

模型目录手动刷新（2026-11-18，等待上游吸收）：模型上下文弹窗的“刷新模型目录”经 `refresh_model_catalog` → `refresh-catalog` 主动获取当前 provider 的完整候选目录，更新源快照及已选模型的生效元数据。优先使用 `model_catalog_url`（Panel Ultrafast 代理还原为原 provider URL）；官方 `openai` 未显式配置 endpoint 时使用 `https://chatgpt.com/backend-api/codex/models`，订阅与 API key 账号的完整目录均走此端点；自定义 provider 使用其 `base_url` + `/models`。附带当前 CLI 的 `client_version`、provider `query_params`、静态及环境请求头；显式认证复用 `env_key`、`experimental_bearer_token` 或 Authorization 请求头，也支持匿名 provider。官方 `openai` 无显式 token/Authorization、目标 origin/path 严格为上述官方端点且 `requires_openai_auth` 未设 false 时，先调用原生 `account/read`（`refreshToken: true`），再只读同一 `CODEX_HOME/auth.json`，按当前 `account.type` 取凭据：ChatGPT 使用 `tokens.access_token` 及可选 `ChatGPT-Account-ID=tokens.account_id`，API key 只用 `OPENAI_API_KEY`，不跨模式借用旧订阅 token。不自行实现 OAuth 或复制凭据；该原生账号路径的有效 `cli_auth_credentials_store` 仅支持 `file`（原生缺省也是 file），`keyring`、`auto`、`ephemeral` 不读取遗留 auth 文件并明确报错；command-only 等无受支持显式凭据的认证也报错，自定义 provider 不借用订阅 token。要求返回完整 `{models: [ModelInfo]}`，不以本地缓存或其他来源兜底；原用户外部 `model_catalog_json` 文件仅保留用于恢复原配置，手动刷新始终请求当前 provider，不因原文件存在或缺失而改读本地文件。尊重 provider 返回的上下文等元数据，不套用原生 Sol 旧默认修正；保留用户上下文、压缩阈值、子代理配置及未保存表单输入；provider 不再返回的旧模型覆盖仍保存在快照中且允许原值回存，只对实际返回且选中的模型生成目录，拒绝新增或修改未知模型覆盖。逐行 checkbox、表头全选/清空与计数控制模型选择，勾选为表单草稿，保存才生效，取消放弃；至少选择一个模型。完整候选保留在快照，`selectedModels` 单独持久化；后续刷新保留选择，新发现模型默认不勾选，旧快照缺少该字段时以已有模型为初始选择。默认子代理与角色模型菜单只列已选模型，保留显示当前已存但不在清单中的值；取消勾选不删除该模型的上下文、压缩、推理或子代理配置，“全部使用默认值”不重置选择。按模型 `multi_agent_reasoning_effort` 为空即默认未指定；源默认值保留，用户覆盖单独保存并写入生成目录。`supported_reasoning_levels` 缺失或为空表示能力未知，允许新增或修改显式设置；仅非空列表明确排除所选值时拒绝，包括旧值，不修改 provider 原支持列表。目录未给范围时，使用当前 CLI 内置官方同名模型的范围与默认值补齐界面及生成目录，不再写死通用六档；仅官方清单中的 GPT 且服务商确实返回的模型作为候选，保留已有覆盖并可选择“默认”清除。模型列表表头 sticky 保持可见，模型页内容裁切使滚动行不覆盖固定说明；API 显示副本和生成目录都按数值版本降序、同版本名称升序排列，生成目录重写 priority 为排序索引以匹配原生 model/list 的排序。模型表、默认子代理模型和角色模型菜单共用该顺序，不改源目录次序或元数据。`catalogChanged` 为真时才标记重启，无变化时显示已是最新；请求或目录格式失败保留已有快照及配置，不报告刷新成功。代码：`launcher/src/ModelContextSettings.tsx`、`src-tauri/src/main.rs`、`scripts/codex-provider-ultrafast-catalog.mjs`。`test/codex-provider-ultrafast-catalog.test.mjs` 使用本地模拟 provider 验证默认及显式目录 URL、认证与查询参数、完整元数据、已有设置、重复刷新及 HTTP/格式/重定向失败保留；在全新隔离 HOME/CODEX_HOME、工作空间和 Panel 数据中，刷新通过 HTTP 请求本地模拟 provider，生成目录经当前 CLI `0.169.0-alpha.11.1` 的原生 `model/list` 接受；模型集合与元数据取自模拟服务，显式上下文和压缩阈值保留，原配置未变。官方账号分支单测覆盖默认端点、原生刷新与读取凭据顺序、API key 不借旧订阅 token，以及原生刷新失败、非 file 存储和自定义 provider 不借账号凭据；当前目录测试 13 项通过、1 项原有 Ultrafast 核心测试跳过。在全新隔离 HOME/CODEX_HOME、工作空间和数据中，当前 CLI 经本地 OAuth 与工作区路由模拟完成原生令牌刷新及文件更新，官方目录传输转至本地模拟服务，验证新令牌与账号头、生成目录及原生模型选择 API；未访问真实订阅。本轮夹具先复现空范围首次设置 `max` 失败，修复后新增 `max`、改为 `ultra` 均写入生成目录，源默认 null 和支持列表保持原样；非空列表排除 `max` 时包括旧值也拒绝，允许列表内值且拒绝空值。隔离浏览器验证从默认未指定首次选择并保存 `max`，读取源默认仍为 null、用户覆盖及生成目录均为 `max`；Launcher 类型检查和构建通过，未验证真实模型推理。这些目标不包含真实服务商推理验证。本次排序夹具先复现原始乱序，修复后验证系列与数值版本顺序、源快照字节不变；当前目录测试 14 项通过、1 项原有 Ultrafast 核心测试跳过。隔离真实浏览器使用 74 模型，在 724×415 小窗口滚动 800 像素后表头仍位于列表顶部、固定说明不被覆盖；列表与默认子代理下拉框按 GPT 6.2 → 6.1 → 6 排列，源目录仍保留原顺序。Launcher 类型检查与构建通过；未安装现用 App。本轮选择测试覆盖选择保存与回读、新候选默认未选、原参数保留、Ultrafast 同步不补回已取消模型，以及已选模型全部暂时消失后刷新与再次同步仍保留原有效目录；当前目录测试 15 项通过、1 项原有核心测试跳过。隔离真实浏览器与当前 CLI 验证取消选择后原生列表只剩所选模型、刷新后新增模型未选、再勾选保存后进入列表、全选与清空、取消丢弃草稿、默认值操作保留选择及角色菜单过滤；类型检查、Launcher 构建和 Rust check（排除未准备打包资源）通过。未访问真实服务、安装或重启现用 App。用户入口同步中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#per-model-context-windows`。来源可用 `git log -S'refresh_model_catalog' -- src-tauri/src/main.rs` 定位；合并时保留当前 provider 来源、完整元数据、原外部文件及已有配置，上游提供等价无损刷新入口后移除。

GPT-6.2 快速与超快档位（2026-11-18，等待上游吸收）：本机模型目录已为 `gpt-6.2-astra`、`gpt-6.2-sol` 提供 priority/ultrafast，但旧名单在窗口权限和目录适配时排除了它们。当时的适配器 将这两个精确 ID 加入原有名单，沿用大小写和空格兼容；保留开关默认关闭、local/custom provider 限定、原始请求模型 ID 和原生保存路径。现行实现见 `runtime/src/injector/legacy.rs`、`runtime/src/injector/features.rs` 和 `runtime/src/models_adapter.rs`。针对性验证见 `injector::features::tests` 和 `injector::legacy::tests`。26.1111.21308 / build 27194 的两个真实原生模块改写与语法检查通过；隔离核心连接本地模拟接口，确认两个 6.2 模型均保留原始 ID 并发出 `service_tier: "ultrafast"`。真实窗口点击与真实服务商请求仍未验证。用户入口同步中英文 README、中文 `CHANGELOG.md` 及 `docs/fork-capabilities.md#custom-provider-ultrafast`。来源定位：`e80f1122`；上游提供等价 GPT-6.2 速度档位支持后评估移除。

新聊天默认项目（等待上游吸收）。[聊天偏好](launcher/src/App.tsx)保存 `newChatProjectMode`，可沿用上次项目（`system`，默认）、采用当前会话项目（`current`）或不带项目（`projectless`）。旧 `defaultProjectlessChat` 开启时保留不带项目。[启动器](src-tauri/src/main.rs)和[运行时](runtime/src/injector/config.rs)分别读取同一偏好。[适配器](runtime/src/injector/source_ast.rs)沿用 `projectlessChat` 缓存标识。仅在选择当前会话且没有指定项目时跳过原生提前返回，交给 Codex 查询会话的本地、远程或无项目归属。保留项目内新建、显式目标和已有聊天。[启动初始化](runtime/src/injector/adapters.rs)和[心跳](runtime/src/injector/bridge.rs)共用[页面设置](inject/codex-panel.user.js)。核对 [App 测试](launcher/src/App.spec.tsx)、`projectless_chat_respects_the_switch_and_explicit_projects` 和[新版原生模块隔离回放](docs/codex-compatibility.md#default-project-for-new-chats)。旧入口见 `224b7c49`，本次改动用 `git log -S'newChatProjectMode' -- launcher/src/App.tsx` 定位。上游提供等价的三种选择后评估移除。

App / CLI 共享会话（本次新增，等待上游吸收）：macOS / Windows 启动器的“偏好设置 → 模型与高级 → App 与 CLI 共享会话”默认关闭；已连接 Codex 后复制共享 CLI 命令到终端执行，无需重启 App。`runtime/src/shared_session.rs` 提供仅监听本机的认证网关，`runtime/src/injector/bridge.rs` 复用现有原生请求和通知桥，`scripts/codex-shared-session-native.mjs` 读取真实连接元信息并通过原生 `retainActiveConversation` 租约保留终端正在查看的会话，`src-tauri/src/shared_cli.rs` 启动对应 CLI。Windows 命令使用 `Start-Process -NoNewWindow -Wait` 复用终端。凭据只保存在本机 `shared-session.json`（以 `0600` 模式写入）及 CLI 子进程环境中，不进入复制命令。此能力不删除写入锁，不切换 App transport，不代答审批，不自动恢复已归档会话；普通 `codex` 命令仍独立并可能冲突。通过 /quit 退出 CLI 或关闭共享仅释放视图，不取消 App 任务；CLI 停止操作仍停止共享任务。共享 CLI 只续接已有会话，新建与分叉先在 App 完成。用户文档为中英文 README、中文 `CHANGELOG.md`、`docs/shared-sessions.md`、`docs/fork-capabilities.md#app-and-cli-shared-sessions`。macOS 隔离 App 与本地模拟模型已验证原生状态、CLI 发送与回复、退出、归档释放；针对性 Node / UI / Rust 检查通过。Windows 实机及真实账号审批待验证。本次未发布版本。来源定位：`git log -S'sharedSessionBackend' -- launcher/src/App.tsx`；上游提供等价的 App / CLI 后台复用与安全生命周期后评估移除。

内置 Lumi 宠物包（本次新增，长期保留）：`inject/pets/lumi` 随 Panel 打包完整 v2 图集、原生元数据及 18.75 秒比心舞蹈动画。侧栏以共用 LinearIcon 的爪印图标标识独立“宠物”页，统一展示内置与导入资源的预览卡片；Lumi 显示 9 个动作及 16 个视线方向。内置项、同 ID 导入覆盖及与内置图像字节/行列/动作/视线数据完全相同的导入副本合并为一张 Lumi 卡片；`summaries` 返回 `builtinLumi` 标记，不按名称猜测或删除记录。与内置完全相同的 `panel-lumi` 导入在 summary 中省略，运行时直接读取内置清单和图集；再次导入相同内容复用已有移除流程恢复内置，不创建新的托管图或覆盖记录。只对不同内容的同 ID 自定义覆盖显示预览和“恢复内置动画”；其他不同内容的自定义版本保留独立卡片。Build 41890 将原生设置放在主入口的模块表中。`runtime/src/injector/adapters.rs` 的 `build_services` 同时检查分块和主入口中共用绑定的 `appServices` 与 `setAppServices`。主窗口刷新后，`runtime/src/injector.rs` 与宠物页共用 `native_pet_selection` 只读检查。返回字符串或 null 才算成功，仅识别目录时须在总览标明宠物适配失败。合并时用 `git log -S'native_pet_selection' -- runtime/src/injector.rs` 定位，保留实际选择回读。[用户说明](docs/fork-capabilities.md#imported-pet-animations) 连接 Codex 后“使用 Lumi”经 `use_builtin_lumi` → 受管 `use-lumi` 控制请求 → 原生 settings 写入固定 `panel-lumi`；`read_pet_selection` / `pet-selection` 读取 `settings.read('selected-avatar-id').effective`，用于正在使用状态，页面重开、连接恢复及回到窗口时重新核对。“取消使用”经 `cancel_builtin_lumi` / `cancel-lumi` 仅在当前仍为 Lumi 或内容等同的已导入副本时写 null 恢复默认 Codex，随后回读；副本 ID 由 injector 重新读取可信本地清单推导，不接受调用方提供的任意 ID；不覆盖已经选择的其他宠物。原生宠物目录加入该本地内置项，主窗口与浮窗共用；内置及新增本地 ID 排除官方账号宠物选择同步，不写 Codex 自定义宠物目录。默认动画复用既有动画包加载，自定义同 ID 资源优先，移除后恢复内置效果。2026-11-16 同步已完成的 `lumi-quality-repair-20261114`：标准图集保持 8×11，完整动画图集为 8×14，清单覆盖九种状态及十六方向；清除头发尖角和红紫残留、统一双弧下摆，补齐举臂、比心、落臂共 12 帧准备，合计 2813ms 后接 14 轮舞蹈及四拍有声收势，总长 18.75 秒；删除与首舞帧像素相同的重复准备末帧。保留 `panel-lumi` 身份、元数据及既有资源文件名，未改写用户导入包。标准图 SHA256 为 `2920935203e5451fb3f6cd0fc2fb1a02f38dedfb81edb18f00af712362930009`，完整动画图为 `ba4d4fe235ae6b6c91ae04f955fcea4178f515e72ea415c7855cb21c3c4d1844`。代码为 launcher/src/PetAnimationSettings.tsx、launcher/src/App.tsx、src-tauri/src/main.rs、runtime/src/pets.rs、runtime/src/injector/pets.rs、runtime/src/injector.rs 和 scripts/prepare-rust-app.mjs。定向检查见 test/codex-renderer-pets.test.mjs、runtime/src/injector/pets.rs 和 launcher/src/PetAnimationSettings.spec.tsx。用户说明同步中英文 README、中文 `CHANGELOG.md`、docs/pet-animations.md 与能力索引。本次变更定位 `a6c222ab`；合并时保留实际原生选择、取消恢复默认、私有控制通道及仅本地生效边界。原生提供等价内置分发与动画后重新评估。

可导入宠物动画（本次新增，长期保留）：独立“宠物”页通过原生文件选择器导入 JSON 清单及同目录 PNG/静态 WebP；按 petId 保存到 data/pet-animations，重复导入替换同一宠物，移除后恢复原生动作，不修改源文件或官方 App。列表接口附带该包图集、行列、idle 首帧和格子比例，与内置卡共用预览样式；显示手动导入来源、petId 及已导入/正在使用状态。新的普通 ID 在共享原生目录中登记为本地宠物，可经 use_imported_pet/cancel_imported_pet → use-pet/cancel-pet 选择或取消；请求 ID 必须属于当前可信清单，先同步主窗口与浮窗再写原生选择。移除正在使用的本地宠物先取消，失败保留资源；导入本身不自动选择。pet_、custom: 前缀保留已有原生覆盖行为。状态帧、时长、循环、图集行列和 16 个视线方向由资源包定义。缺少动作或方向时回退原生；统一造型须提供全部实际状态和 lookFrames。动画可附带同目录 M4A/MP3/WAV/Ogg 音频（每文件≤16MiB），导入边界校验并复制，按引用清理托管文件；runtime 随动作播放、结束或取消时停止。 悬停通过专用 CDP binding 只传当前播放器整数 ID，回到同一 renderer context 调用 playAudio 并附带 userGesture，避免 Owl 首次悬停被自动播放策略阻止；不改全局自动播放或麦克风权限。内置 Lumi 连续截取用户指定官方试听 3.189597506–21.002097506 秒，完整保留有声前奏；前 2813ms 用 32/33/34/35 与 104–110 补齐举臂、比心和落臂，第 2.813 秒对齐原试听 6.002097506 秒的 128 BPM 网格拍点，随后 28 拍配合原有 14 轮舞步，最后四拍过门用 110–104 逆向及 35/34/33/32 完成收势，保留完整 32 拍乐句。音轨不变速、不插入静音，末拍 468.75ms 渐出，总长 17.8125 秒，归位停帧的最后 937ms 无声。运行时按音频 currentTime 与累计帧截止点选择画面；静音和结束后以 performance.now 继续，消除逐帧 setTimeout 累积漂移。旧无音乐版本用包含图像与全部动画数据的精确 SHA-256 指纹匹配，沿用内置替换流程保留身份和去重，不匹配不同音频或自定义变体；petSounds 默认开启，通过既有偏好文件同步到两窗，静音不重启动画。相同无音乐旧Lumi副本保留身份并读取内置音乐，有不同音乐的版本不去重。主窗口与独立宠物浮窗订阅相同配置，注册清单变化在巡检时发布，无需为每次导入重载页面；首次安装或适配器升级仍沿用一次 renderer 重载。代码：launcher/src/PetAnimationSettings.tsx、launcher/src/App.tsx、src-tauri/src/main.rs、runtime/src/pets.rs、runtime/src/injector/pets.rs 和 runtime/src/injector.rs。只接受数据清单，不执行包中代码；路径、大小、帧索引和格式头在导入边界校验。当前原生结构核对版本为 26.1106.51428 / build 26605；通用导入和运行时定向检查见 runtime/src/pets.rs、test/codex-renderer-pets.test.mjs、launcher/src/PetAnimationSettings.spec.tsx。日常安装版及系统文件选择器仍需单独验收。用户入口为中英文 README、中文 `CHANGELOG.md`，详细指南 docs/pet-animations.md，索引 docs/fork-capabilities.md#imported-pet-animations；本次变更用 git log -S'importPetAnimation' -- scripts/pet-animations.mjs 定位。合并时保留数据导入、独立浮窗、预览卡片、按宠物绑定及原生回退边界；原生提供等价可配置导入后再评估移除。

在线宠物目录（长期保留）：启动器「宠物 → 在线宠物」支持切换 Petdex 和 Codex Pets Gallery、搜索、翻页、预览与一键安装。Tauri 通过已验证的 Rust sidecar 从固定域读取宠物清单和图集，转换为本地动画并复用注册表。安装后进入「我的宠物」，连接 Codex 后可启用。v1 保留九个动作，v2 另有十六个视线方向。代码见 `launcher/src/PetAnimationSettings.tsx`、`src-tauri/src/main.rs` 和 `runtime/src/pets/community.rs`。验证用现有 Launcher 组件测试及独立数据目录中的两站目录和安装回读。用户入口同步中英文 README、`docs/pet-animations.md`、Fork 能力索引和中文更新日志。源码来源为 `e1fbe24`，上游具备等价功能后重新评估。

原生排队消息重载恢复（本次修复，等待上游吸收）：Codex 26.1103.60933 / build 25894 的后台队列可在设置未就绪时向界面发送空快照；设置恢复后原订阅未重新读取，消息仍保留在后台。`runtime/src/injector/features.rs` 按结构定位原生 `queuedMessages` 状态，在已发布的执行设置或对应 host 核心版本变化时重建该订阅；`runtime/src/injector/adapters.rs` 纳入设置与 `appServerVersion$` 发布模块。复用原生读取、发送与取消，不绕过功能开关，不改持久数据。验证：`queue_recovery_keeps_single_active_subscription`；真实 Codex 的独立临时副本、本地模型接口与虚拟设置中，后台队列保留 1 条，修复前配置恢复后界面仍为 0 条，修复后同一界面自动恢复为 1 条，继续入队显示 2 条。27194 的新增隔离机制验证复用实际主进程协调器与服务端队列、MYVk/bBSc/jMec/CfsC 模块，底层 RPC/响应式环境用本地替身：设置先就绪、核心版本后就绪时，旧补丁后台 1 条/界面 0 条，新补丁只重读一次后显示 1 条。2026-11-17 现场现有四个会话的核心与界面队列均为空，未确认本次复发原因；未对生产队列执行写入或失效刷新，新修复尚未安装。2026-11-16 现场补充：26.1111.21308 / build 27194 的持久队列、`MYVk.Ax` 与 `iKMW.kf` 均有 2 条，`QueuedMessageList` 已挂载，但其 `ComposerRail.Item` 为 `data-composer-rail-item="present"` 时仍保留 `grid-template-rows:0fr`，内容被裁切。这与设置恢复订阅是不同根因，保留既有修复。本次在 `runtime/src/injector/features.rs` 给原生队列 Item 添加专属标记，`runtime/src/injector/adapters.rs` 纳入该组件；`inject/codex-panel.user.js` 仅让该标记的 `present` 队列展开为 `1fr`，`exiting` 保留原生动画，不影响其他面板。此补充的 8 项定向测试和注入脚本语法检查通过；真实 27194 资源生成适配计划时命中 `I8ET` 与 `MYVk`，无解析失败。全新隔离 Chromium 数据、工作区及浏览器配置中，两条队列消息的容器由 0px 恢复为 66px，`exiting` 仍为 0px；未连接外部服务。现场仅给该会话现存队列容器补上同一显示标记与样式后，两条消息恢复可见、容器高 69px；当前文档刷新后该临时修正失效，永久修复代码尚未安装或发布。用户说明：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#rspack-based-codex-builds`。定位：`76af772e`；上游为设置和核心版本就绪提供等价队列通知并修复队列面板折叠残留后移除。

并排会话通知跳转（本次修复，沿用会话标签的“等待上游吸收”生命周期）：Rspack 的 `navigate-to-route` 普通通知携带 `notificationThread` 时，在原生最终导航处复用 `focusExisting`；按 host/会话 ID 找到已打开标签，跨页面先回 owner，再聚焦对应输入框，保留布局和唯一会话位置。未打开的会话及携带附加 state 的通知继续原生导航，不跳过问题面板、审阅等动作；其他原生通知处理继续执行。代码：`runtime/src/injector/tabs.rs`、`runtime/src/injector/adapters.rs`。针对性验证见 `injector::tabs::tests` 与 `node --test test/codex-renderer-tabs.test.mjs`；26.1103.60933 / build 25894 的真实通知 factory 改写、语法检查及隔离 Chromium 中真实 handler 的前后对照通过，含右侧输入焦点、跨页返回和普通独立会话跳转。已安装 App 尚未替换，系统通知的现场点击未验收。文档：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#conversation-tabs-and-split-view`。来源定位：`89ae3056`；上游通知具备等价标签定位行为后移除此补充。

会话菜单新版适配补充（2026-10-30，沿用下述能力与移除条件）：26.1027.30824 的入口经 `app-main`、`app-runtime` 加载 `app-initial`、`app-primary`，菜单准备须沿这些实际字面量引用查找缺失模块，复用读取缓存及既有 CDP 分块传输。原生聚焦函数改为等价三元表达式，侧栏导航直接传递可缺省的 host，结构识别接受这些已核实的形式，标签身份使用原生解析的会话 host，继续只改写侧栏会话导航及最终高亮，不改会话数据。现行代码见 `runtime/src/injector/legacy.rs`。当时的 10 项定向测试和该版安装包静态资源的隔离复放均通过。此次变更尚未安装到日常运行的 App，不将离线验证视为真实客户端验收。

macOS 原生弹窗恢复（本次修复，等待上游吸收）：`src-tauri/src/update_dialog.rs` 的 `prepare_dialog_window` 在主线程恢复隐藏或最小化的管理窗口并激活应用，再通过 AppKit 的 `beginSheetModalForWindow` 将原生确认框挂到该窗口；`src-tauri/src/main.rs` 的错误提示和更新结果共用该入口，同样指定父窗口，并使用非阻塞显示，避免菜单主线程等待自身处理弹窗。保留原生重启确认、取消不停止服务、签名验证后安装及原生安装进度，不新增网页替代框。本机 macOS 27.2 隔离对照显示：无普通主窗口时 Alert 点击落到玻璃效果层，仅激活应用不足以恢复；普通主窗口配合系统模态流程时点击正常；只恢复主窗口、继续手动置前 Alert 仍被用户复现失败。这是已复现的触发条件，未确认系统内部根因或所有 macOS 版本行为。验证：macOS Rust 编译通过；隔离程序复用当前原生确认框代码，用户确认取消和确认均正常，日志验证隐藏/最小化恢复、取消、确认、进度及关闭；Tauri 窗口查找桥仅编译验证，已安装 Panel 尚未替换。用户说明：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#taurirust-desktop-manager`、`docs/codex-compatibility.md#recovery-after-desktop-updates`。来源定位 `git log -S'prepare_dialog_window' -- src-tauri/src/update_dialog.rs`；上游具有等价窗口恢复与非阻塞消息路径后移除。

会话标签页与并排显示（本次新增，等待上游吸收）：已有会话页中，侧栏 Codex 会话右键菜单新增“在新标签页中打开”和“在右侧并排打开”，分别带标签页加号和左右分栏线性 SVG 图标，使用原生菜单 icon 渲染。复用原生已有会话 `orbit-activity` 标签及布局控制器，启用原生输入框与会话恢复，不创建临时会话，不在关闭标签时归档或删除会话；首页和 ChatGPT 会话菜单不扩展，不新增重启后标签恢复。侧栏点击已有会话时复用原生激活视图与指定 composer 聚焦接口；内容标签的 composer 使用原始 local 身份，主页面使用恢复后的 client 身份；聚焦与高亮必须按当前视图选用对应身份，不能用主页面别名查找内容标签输入框。原生焦点订阅同步侧栏行高亮，同步最终行样式、React 缓存依赖以及原生 active/selected 显示属性，保留归档等操作对主页面状态的判断，不再重新导航；按 host/id 记录本窗口由入口打开的标签所属 scope，跨页面先导航回 owner 再聚焦。重复右键操作只切换已有视图布局，菜单按当前原生布局隐藏已处于该状态的操作：标签页隐藏“在新标签页中打开”，当前分栏隐藏“在右侧并排打开”；主会话两项均隐藏，不显示禁用项。“恢复为独立页面”确认原生标签关闭后导航同一会话，并移出目标主页面同组由 Panel 打开的会话标签，再切到完整页面；不能只切 full 而残留同组会话标签。原会话、文件及其他原生标签保留。菜单每次打开均读取当前标签状态；“恢复为独立页面”只对内容会话标签或仍有同组 Panel 会话标签的主会话显示，普通独立页面不显示，文件标签不触发该项。验证新增目标复用、跨页 owner、不同 host 和恢复路径；标签与恢复菜单修复已安装并核对注入就绪；输入焦点及高亮修复通过隔离测试和真实模块组合校验，用户已确认主/子会话光标与高亮切换正常。模块按结构发现并通过原有 importmap 注入，不写官方 App 文件。菜单准备优先复用前置适配器已读取的 initial/primary 模块，仅对缺失模块查询资源记录、importmap 和 script/modulepreload 链接；Codex 资源记录满时会主动 clearResourceTimings，而 HTML 不直接列出 initial/primary，须从页面 module script 沿字面量 import 找 initial，再从 initial 找 primary，每个模块读取一次。已用 26.1023.51421 安装包的真实入口和模块复现：资源记录为空时安装版本失败，修复后改写及语法检查成功。重新读取使用 no-store，失败保留原始异常以区分缺失和读取失败。2026-10-28 新版 26.1023.51421 原生模块离线结构匹配通过；重装后主窗口注入就绪，运行日志确认菜单模块已执行（threadTabsStatus=ready），右键操作尚未现场验收。原生 initial/primary 模块保留在远端 CDP 对象中，每次读取最多 500,000 个字符并最终释放对象；禁止一次返回全部源码，现场合计约 15 MB 的响应曾导致连接断开并缺少菜单适配。大模块回归覆盖读取、已有适配保留与失败释放；当前真实模块只读准备成功。首次菜单准备失败不阻断 Panel 连接，复用后台巡检约每 5 秒重试，首次失败后最多重试 3 次，达到上限记录日志并停止；启动器 Codex 连接卡显示等待、加载、准备、实际执行成功和失败原因，手动重试通过现有受管控制通道重置次数并排入后台巡检，不重启 Codex 进程。状态仅来自已挂载主窗口，实际模块执行标记才允许报告已加载；重新连接也可重新尝试；失败不重载，恢复后通过已有注册替换流程重载一次并停止重试，后续页面加载发布最新注册 ID。隔离测试覆盖连续失败、恢复和停止重试；菜单修复已重装，用户确认菜单恢复。代码见 `runtime/src/injector/legacy.rs`、`runtime/src/injector/tabs.rs` 与 `runtime/src/injector.rs`。核对版本 26.1021.31345，针对性验证见 `legacy_tabs_use_native_ownership_and_sidebar_focus` 与 `injector::tabs::tests`，真实模块组合改写及语法检查；真实 App 的输入焦点与侧栏高亮已由用户确认。用户入口：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#conversation-tabs-and-split-view`。来源定位 `f430fa16`；合并时保留原生菜单、会话身份和关闭语义，上游提供等价入口后移除。

macOS 启动语言：`runtime/src/injector/processes.rs` 的 `launch_tcp` 在调用系统 open 前去掉终端 LANG、LANGUAGE、LC_*，避免终端英文环境覆盖系统或应用语言；不修改用户偏好，不影响 Windows/Linux 或其他子进程。核对 `/usr/bin/open` 子进程收到的环境变量，不将此修改视为已解决 Statsig 配置超时造成的英文回退。

Dot 启动修复：旧版 ESM 的原生 signal family 读取必须显式传入 undefined key；单参数读取会把布尔返回值当作 atom，引发 `n.read is not a function`。新版 Rspack 使用标量 signal，必须单参数读取；错误传入 undefined key 会触发 `o[E.ak] is not a function`，两种 API 不可混用。`legacy_dot_uses_explicit_signal_key_and_preserves_other_capabilities` 和 `dot_preserves_other_capabilities_and_tracks_preference` 覆盖此调用约定；Dot 模块加入注入源码摘要，更新后重连触发界面重载。

自定义 API 的 Dot 入口（本次新增，等待上游吸收）：启动器“偏好设置 → 模型与高级 → 恢复 Dot 入口”以 `showCustomProviderDot` 独立持久化，默认关闭，旧偏好文件缺字段时也为 false。沿用 Launcher 偏好保存与可信心跳，仅在连接 Panel 时将原生 `orbit` 及新版独立的 `orbit.navigation` 客户端能力返回为可用，跳过该能力的账号与 Provider 门槛，其他能力原样判断；关闭时恢复原始门槛，服务端授权不变且可能拒绝实际操作；不修改模型发现配置。原生响应式状态接收开关，适配已加载后切换无需重启，首次安装或适配更新沿用原有一次界面重载。源码核对版本 ChatGPT 26.1016.62342 与 26.1021.31345；后者把导航与功能拆为父子能力，适配须同时覆盖两者。适配按运行时已存在的能力名判断，不匹配 Dot 配置的完整文本、字段顺序、引号或父子层级；保留唯一能力函数、相同状态作用域和 Provider 判断结构校验。不创建原生缺失的能力，不按 `orbit.*` 扩大范围。实际新版模块改写及语法检查通过，测试覆盖新旧结构、字段换序与不同引号、原生能力缺失、开启关闭和其他能力保留；新版安装后的真实账号 Dot 访问尚未验证。入口与持久化代码：`launcher/src/App.tsx`、`src-tauri/src/main.rs`；适配代码：`runtime/src/injector/legacy.rs`、`runtime/src/injector/features.rs`、`inject/codex-panel.user.js`；新版额度模块不匹配时仍安装 Dot 独立模块。验证：`dot_preserves_other_capabilities_and_tracks_preference`、`launcher/src/App.spec.tsx`；用户说明：中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#custom-provider-dot-entry`。来源定位 `git log -S'showCustomProviderDot' -- launcher/src/App.tsx`；上游原生支持自定义 Provider 的等价 Dot 入口后移除该适配。

本地任务项目导航（本次修复，等待上游吸收）：继续规划/新建对话不再通过侧栏 DOM 查找并点击项目。当前原生按钮走 navigate-to-route `/` 加 state.project={type:"local",projectId}，注入复用相同协议；仍先 resolveNativeProject，再 waitForNativeProject 核验项目与目录，失败不预填，不改变远程选择和已有会话恢复路径。代码 `inject/codex-panel.user.js`；验证 `test/inject-composer-preparation.test.mjs` 在无侧栏行时覆盖规划、新建及切换确认失败，`test/inject.test.mjs` 保留项目解析与目录检查。现场 TAPON-9090/TP-13 的项目 ID 存在但侧栏选择失败；当前 Codex 自动化访问受工具限制，真实安装后的按钮操作尚未验证。用户说明：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#local-task-project-navigation`。来源 `git log -S"native project button" -- inject/codex-panel.user.js`；上游消除同等侧栏依赖后移除。

新版项目读取适配（同上能力，本次修复）：ChatGPT 26.1021.31345 的 `get-global-state` 已返回 432；按已加载同源 `app-shared` 模块的 `projectCatalog.readSelection/readLocalProjects/readRemoteProjects` 能力发现服务，不固定资源哈希或导出名，只缓存服务并实时读取状态，旧版继续走 fetch。项目 ID 确认和可用目录检查不放宽。上述源码与两项注入测试覆盖接口移除、导航后读取新选择和原有正常预填；当前真实运行时只读验证通过，已重装并核对安装包与连接状态，完整按钮操作仍待确认。来源定位 `git log -S'nativeDesktopServicesPromise' -- inject/codex-panel.user.js`；沿用上述用户文档和移除条件。

Rspack 项目读取补充（同上能力）：新版服务位于 Rspack 的 `appServices`，不再提供 `app-shared` 资源名；`nativeDesktopServices` 复用已有注册表的 `findModule` 和 `require`，按 `setAppHost` / `setAppServices` / `appServices:` 识别服务，继续实时读取项目选择和目录，不放宽 `waitForNativeProject`。修复“在新对话打开”已跳到空白新会话、但项目确认超时而未预填的问题。当前安装包静态核对服务 holder 及目录读取契约；`node --test test/inject.test.mjs test/inject-composer-preparation.test.mjs test/injector-composer-prefill.test.mjs` 的 75 项通过，覆盖 Rspack 项目确认和原有草稿预填。此次尚未刷新日常运行的客户端，真实按钮预填仍待确认。来源 `git log -S'const runtime = window.__codexPanelRspack__;' -- inject/codex-panel.user.js`；沿用上述文档、生命周期及移除条件。

规划会话命名复用 `inject/codex-panel.user.js` 中的原生路由读取。`threadIdFromLocation` 优先读取当前原生路由，即使窗口 URL 固定为 index.html、侧栏未渲染或仍选中旧会话也可触发确认。首次发送后，`publishPendingThreadAssociation` 在 `client-new-thread:` 临时路由期间保留待关联状态。切到正式会话后，host 核验首条消息和目录，再设置并回读标题。绑定沿用现有授权流程。`test/inject-composer-preparation.test.mjs` 覆盖临时路由切到正式会话以及侧栏选中旧会话的场景，现有预填测试覆盖无侧栏的场景。用户说明见中英文 README、能力索引和中文更新日志。用 `git log -S'const routeMatch = nativeNavigator' -- inject/codex-panel.user.js` 和 `git log -S'client-new-thread:' -- inject/codex-panel.user.js` 定位变更。

发布 Telegram 通知（本次新增，长期保留）：沿用 sub2api `.github/workflows/release.yml` 的通知流程，在 `.github/workflows/release-macos.yml` 成功发布后使用 `TELEGRAM_BOT_TOKEN`、`TELEGRAM_CHAT_ID` 两个仓库 Secret 发送版本、标签更新内容、Release 与 macOS 下载链接；保留 Markdown 转义、3500 字符内容截断、缺凭据跳过及通知失败不影响发布。普通 Check 不通知。内部发布运维能力，不新增产品界面或产品更新日志；验证 YAML、Bash 语法及本地模拟发送载荷，真实 Telegram 投递未验证。来源定位 `git log -S'Send Telegram Notification' -- .github/workflows/release-macos.yml`；移除通知需求后删除。

Telegram 版本公告（长期保留，发布运维）。Actions 自动发布与本机 `gh` 账号公开的 Release 都进入 `.github/workflows/release-follow-up.yml`，检查两平台发布资产齐备后，按 `TELEGRAM_CHAT_ID` 和 `TELEGRAM_PACKAGE_CHAT_ID` 发送个人与频道公告。两路沿用 `TELEGRAM_BOT_TOKEN`，使用 Release 正文及公开安装包链接。发送成功记录消息 ID，投递失败写入运行摘要，投递结果未知时先核对 Telegram。普通通知失败与 Release 结果分别记录。已发布版本可从 Actions → Telegram release channel → Run workflow 按 `release_tag` 单独补发频道公告。使用 `actionlint` 和 `node --test test/telegram-release-channel.test.mjs` 检查，真实投递以运行记录的消息 ID 为准。 [发布后工作流](.github/workflows/release-follow-up.yml) · [频道公告](.github/workflows/telegram-release-channel.yml)

显式重启 Codex（本次新增，长期保留）：运行概览的 Codex 连接区域新增重启按钮，`launcher/src/App.tsx` → `restart_codex` → `restart_launcher(..., RestartTarget::Codex)`，`src-tauri/src/main.rs` 精确查找官方 App 主进程（包含已连接的 managed 进程），通过 `update_dialog.rs` 确认中断运行任务，取消无副作用；确认后先停止 injector 自动重连，再正常退出 Codex 并重启服务/官方 App，使核心重新加载 Ultrafast 等配置。原重启服务保留只重连已连接 Codex 的语义。验证包括 launcher 点击路径、类型检查与 macOS Rust 编译；真实当前 Codex 的中断重启需单独实测，Windows/Linux 此次仅静态审核。用户文档为中英文 README 与 `docs/fork-capabilities.md`，发布说明为中文 `CHANGELOG.md` 的“未发布”段。来源定位 `git log -S'async fn restart_codex' -- src-tauri/src/main.rs`；上游具备等价独立操作后重新评估。

Ultrafast 核心模型目录（本次修复，等待上游吸收）：`launcher/src/App.tsx` 切换 Ultrafast 前通过 `src-tauri/src/main.rs` 的 `read_model_discovery` 读取用户层 `features.api_key_model_discovery`：开启时仅在缺失或 false 时询问，关闭时仅在字段存在时询问，否则直接保存。弹窗仅提供同时添加/删除配置、仅切换并保留配置两个选项，Escape 可取消；读取失败不保存开关。`set_launcher_preference` 只在显式选择修改时调用已打包目录脚本的配置入口，复用 Codex 原生 config/read 与带版本检查的 config/batchWrite；添加写 true，删除移除字段，失败显示错误并不保存开关。后台目录同步不修改模型发现配置。桌面可能下发 discovery=false；使用适配目录的前提是模型发现已开启，用户层显式 true 优先于桌面 assignment。真实核心测试以显式用户配置验证桌面 false assignment 后仍有模型、出站保留 ultrafast，关闭 Ultrafast 后用户 discovery 设置仍保留；不预设 ultrafast_mode。真实请求 292976/293025 的原生 turn_input 收到 ultrafast，但核心记录 unset 且网关入站缺少 service_tier；直连 292993 入站/出站均保留，确认之前界面适配不完整。实际内置 CLI 0.162.0-alpha.17.2 隔离复现：内置 service_tiers 仅 priority；仅补两模型 ultrafast 后核心可发出参数。`scripts/codex-provider-ultrafast-catalog.mjs` 在托管 injector 启动前及偏好变化时，通过原生 config API 修改当前非 openai provider 的 model_catalog_url，提供仅回环监听的目录；原目录 URL 存在时保留其元数据，缺省时读取当前 CLI 内置完整目录，不使用缺字段的 model/list。只给 gpt-6-astra 和 gpt-6.1-sol 补 service_tiers，不写全局 model_catalog_json 或官方 provider。有效目录 URL 与用户层原值分别存于 Panel 数据目录，关闭开关仅恢复自己仍持有的用户层字段，保留继承关系；高优先级目录覆盖不改写，原生版本检查防止覆盖并发编辑。同一 injector 运行周期在内存中保留目录入口：关闭后旧 URL 继续返回普通目录，重新开启复用 URL 并恢复 Ultrafast 能力，避免未重启核心访问 404；持久配置仍按原规则恢复。启动器保存成功后显示立即重启/稍后提醒，重启复用现有原生中断确认，不自动执行。核心缓存目录及 provider URL，热写与 reloadUserConfig 不足以更新，需重启 Codex；运行时须保持 Panel 的目录服务在线。core 请求会带 provider 的 Authorization，不记录或返回该头。验证 `test/codex-provider-ultrafast-catalog.test.mjs`：目录保留、原配置恢复，以及显式指定测试二进制时的真实核心 baseline → 原线程恢复/新线程出站 ultrafast → 关闭恢复，全程临时 HOME/CODEX_HOME/workspace、本地模拟 API。来源定位 `git log -S'createUltrafastCatalogAdapter' -- scripts/codex-provider-ultrafast-catalog.mjs`。说明同步中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#custom-provider-ultrafast`；原生核心对自定义 provider 提供等价 tier 能力后移除。真实 provider 是否实际使用该速度及响应 default 的问题独立于本修复，尚未确认。

退出与更新互斥认领（本次整合补充，等待上游吸收）：本地审核发现 PR #28 分别检查 `exit.requested` 与 `update_installing` 的竞态，可能让更新与普通退出同时开始，更新失败后无法恢复服务。`ExitState::transition` 仅保护两者的检查与认领；锁外执行线程创建、进程等待及 UI 操作，主线程仍不等待生命周期锁。`begin_update` 与 `begin` 共用该短锁。验证 `update_and_exit_claims_are_mutually_exclusive`、`quit_during_update_does_not_poison_exit_after_failed_install` 及原单次清理测试；来源定位 `git log -S'fn begin_update' -- src-tauri/src/main.rs`。此为退出修复的内部并发整合，不增加新产品开关；用户说明沿用上述三项修复文档。

PR #28 选择性整合（等待上游吸收）：保留贡献者 `dba44875ba8c12169635a69f19f33e1b4e7cc2db` 的历史，只吸收退出清理、可用侧栏过滤和模块映射去重。`src-tauri/src/macos_exit.rs` 将原生 AppKit 退出转交 Tauri；`src-tauri/src/main.rs` 的 `ExitState` 在后台单次清理，等待子进程前释放 child 锁，保留更新安装及重启保护。`inject/codex-panel.user.js` 遍历可用侧栏并监听 inert/hidden 变化；入口仍在 Explore 前，无 Explore 时沿用原内容侧栏回退，不吸收图标栏末尾布局。当时移入的 `prepared` 标识避免模块延迟执行前重复创建 importmap，保留本地 Ultrafast 多模块映射与两个独立偏好开关。复用现有导航 key、心跳和重连规则，不重复引入 PR 早期实现。针对性验证：Rust 原生退出回调及单次非阻塞清理测试、`test/codex-sidebar-mount.test.mjs`、`injector::legacy::tests` 和隔离浏览器挂载；真实已安装 App 的退出及更新重启仍待验证。用户说明：中英文 README、中文 `CHANGELOG.md` 和 `docs/fork-capabilities.md`。上游等价吸收各项行为及验证后删除对应差异。

自定义 provider Ultrafast（本次新增，长期保留）：独立 `customProviderUltrafast` 开关默认关闭，入口为启动器“偏好设置 → 模型与高级 → 显示自定义 API 的 Ultrafast 选项”。通过现有偏好保存、文件监听、可信心跳和 React 订阅即时更新菜单；核心目录能力仍需重启 Codex 才生效；线程 provider 优先于有效配置，仅已知 local 非 `openai` provider 的 `gpt-6-astra`、`gpt-6.1-sol` 获得 Ultrafast 权限和缺失目录项。名单依据 2026-10-13 官方 Speed 与 API Ultrafast 指南；开关开启时其他模型（含旧目录和自定义别名）禁止 Ultrafast，切换模型时同步重算选项及请求速度。原生菜单、选中图标、setter 与请求参数共用同一权限；保留原生保存路径，关闭不删除已存速度。`runtime/src/injector/legacy.rs` 结构识别 app-initial 的速度 hook/provider reader 与 app-primary 的菜单，和 quota adapter 合并到同一 importmap；未知结构不改写，官方及远程边界不变，不写 App 包。代码还涉及 injector、注入脚本、Launcher 偏好。验证：`injector::legacy::tests`、`launcher/src/App.spec.tsx`；本机原生模块改写、隔离模拟路径及安装后模块加载验证通过；2026-10-13 自定义 provider 的 Astra API 实发携带 `service_tier: ultrafast`，HTTP 200 但返回 `service_tier: default`，未证实服务端 Ultrafast 生效；原生界面实发与 6.1 Sol 实发尚未验证。用户文档：中英文 README、`docs/fork-capabilities.md#custom-provider-ultrafast`；发布记录：`CHANGELOG.md` 的“未发布”日志。来源定位：`git log -S'customProviderUltrafast' -- launcher/src/App.tsx`。上游原生按自定义 provider 暴露速度能力后重新评估并移除等价适配。


连接状态与多窗口挂载隔离（本次修复，等待上游吸收）：`runtime/src/injector.rs` 在单窗口挂载失败时只记录该窗口错误，继续尝试其他窗口；无任何成功窗口或保留连接时仍报告等待。`runtime/src/injector/bridge.rs` 的 `heartbeat` 在各窗口连接中每 2 秒执行一次。现场通过 target ID 定位持续失败的 `/space/local-page-…` 页面；当前原生 `main-B6ZOwXa3.js` 确认独立 Page 以 `window=page` 标识，并会以 `prewarm=1` 创建隐藏窗口。`runtime/src/injector/cdp.rs` 的 `is_main_target` 在连接和重载前排除此类窗口；未带独立窗口标记的主窗口 Page 不排除。 主窗口另有脚本正确但侧栏尚未渲染的现场记录（entryMounted=false、sourceMatches=true、sidebarCount=0）；当时的重连逻辑 仅在补丁代码变化或额度模块首次准备成功时重载；sourceHash 只包含注入与额度适配源码，不包含服务地址、实例路径等连接配置。管理进程更换与挂载重试均保留当前文档、会话路由和草稿；hostCapability 变化时销毁旧 Panel 注入并在原文档重建，旧隔离桥监听器停止处理消息，由新心跳更新 startupToken；同版本实例保留自有 Panel 历史 key，避免返回失效或重开时重复入栈。首次升级到此修复因代码变化仍重载一次。失败日志记录目标标题与路由路径（不记录查询参数），避免再把未定位的页面误判成连接丢失。测试：`target_scope_and_loopback_boundaries`、`runtime/tests/injector_smoke.rs`；用户说明：中英文 README、中文 `CHANGELOG.md` 和 `docs/fork-capabilities.md`。来源定位：`edc4247b`；上游等价处理窗口失败与心跳后移除。

本地整合 PR #27（2026-10-08）：合入 Fork 远端 `9bc03f1c406b9565a96030ed28603b6d28453d49`，精确上游基线仍为 `6a79ef522238ff11681cb85a9d803d19442a3d00`。保留上游 rail / 标题栏及自动账号姓名读取；没有 rail 时使用 #27 的 destination / Free 新聊天整行后入口，导航采用 #27 Data Router 和旧 MemoryRouter 双路径。此前未提交的本地修复已备份撤下，不作为本次实现。维护者保留自动读取姓名；后续针对头像菜单弹出的修复见下述“账号身份无菜单读取”，真实窗口恢复仍需安装后确认。验证：`npm run check` 的全部等价步骤、Rust launcher 单元测试与 Rail / Plugins / Free 隔离 Chrome 挂载。代码与测试沿用下述各条目；本次只整合本地代码，不安装、不发布。

账号身份无菜单读取（本次修复，等待上游吸收）：`preparePanel → captureHostContext → readCodexUser` 自动获取姓名和头像时，直接读取头像组件已有的 `sidebarFooter.profileIdentity`，保留当前 React alternate 选择；旧布局仍读可见姓名或已展开菜单。禁止模拟 ArrowDown / Escape 展开或收起原生账号菜单，避免点击 Panel 时弹出设置菜单。当前安装的 `app-initial-61c077dcc1af.js` 已核对该数据结构；未加载身份时返回 null，不阻塞面板。代码：`inject/codex-panel.user.js`；回归：`test/inject-navigation-regression.test.mjs` 的真实 React 身份切换与菜单事件断言，以及 `test/inject-fullheight-regression.test.mjs` 的 Panel 显示 / 菜单零展开。用户入口：中英文 README 与中文 `CHANGELOG.md`、`docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations`。来源定位：`git log -S'footer.profileIdentity' -- inject/codex-panel.user.js`；上游提供无菜单副作用的自动身份读取后移除。

导航与图标局部恢复（本次变更，等待上游吸收）：按维护者要求仅取回本地备份中有复现依据的历史键识别、重复导航抑制和单 SVG 样式覆盖；#27 的 Data Router、可见工作区及旧版 / Free 布局支持继续保留。rail 入口仍在 Explore 前，克隆按钮保留原生图标居中容器，未选中使用 `--button-text-color`、选中保持 `--color-token-foreground`。当前选中的原生目的地以新历史记录退出 Panel，不回退到其他页面；复制了 Panel state 的其他历史键不能打开面板；Codex 对同一 URL 执行 REPLACE 补充侧栏状态时，将当前 Panel 历史键归属迁移到替换后的键，避免刚打开就误关闭。2026-10-08 现场诊断确认该替换包含 sidebarProductMode / sidebarProductModeAccountKey；Data Router 与旧 MemoryRouter 的替换和原生 PUSH 通过针对性测试。账号姓名继续自动读取；读取方式采用下述“账号身份无菜单读取”，不触发菜单。代码：`inject/codex-panel.user.js`；验证：`test/inject-navigation-regression.test.mjs`、`test/codex-sidebar-mount.test.mjs`、`test/inject-fullheight-regression.test.mjs`、`test/inject.test.mjs`；用户入口：中英文 README、`docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations` 与`CHANGELOG.md` 的“未发布”日志。来源定位：`git log -S'panelLocationKeys' -- inject/codex-panel.user.js`。上游等价解决原生缓存导航与 React 图标重绘后移除此补充。备份中的 `rateLimitState/sendBlocked` 分支会整块取消发送阻止而非仅额度条件，因此未恢复；CLI、importmap 重新发现和端口重连已由 #27 覆盖。

更新后连接恢复（等待上游吸收）：现场已确认 Codex 26.928.31416 普通启动时没有 remote-debugging 参数，Panel 持续轮询旧端口。macOS 启动器复用普通进程检测，在连接未就绪且参数缺失时只在状态变化后显示管理窗口；轮询错误不能覆盖恢复提示，端口可用后仍自动恢复。按用户指定的简短文案显示“Codex 已经更新，请点击下方按钮重新启动”，状态仅提示需要重启，不展示调试端口解释；检测逻辑保持不变。用户点“重启 Codex 并连接”后复用已可置前的原生确认框，选择“稍后”不停止现有 Panel 服务，不自动退出用户 Codex，不绑定版本号、不修改官方应用。源文件 `src-tauri/src/main.rs`、`src-tauri/src/update_dialog.rs`、`launcher/src/App.tsx`；验证 `renderer_readiness_downgrades_without_losing_a_pending_open`、`launcher/src/App.spec.tsx`、`runtime/tests/injector_smoke.rs` 及隔离原生弹窗。说明同步中英文 README、中文 `CHANGELOG.md`、`docs/codex-compatibility.md` 和 `docs/fork-capabilities.md`。来源 `git log -S'confirm_ordinary_codex_restart' -- src-tauri/src/main.rs`；合并保留确认先于停止服务，上游等价实现后移除此差异。下一次官方自动更新全过程仍需现场确认。按维护契约手工同步，当前环境未提供 fork-doc 技能。

自定义 API 适配重新发现（等待上游吸收）：真实窗口已安装映射但 performance 仅剩 CSS，旧发现逻辑重注入时读取失败并移除适配。旧适配器 从现有 importmap 的原 URL 识别当前 app-primary 模块；无效映射跳过，仍需源码结构验证，保留官方 provider 及其他发送阻止条件。当前以 `runtime/src/injector/legacy.rs` 处理旧 ESM 资源，验证用 `legacy_quota_preserves_native_blockers_and_provider_boundary`。对方 26.928.21956 原脚本匹配和改写语法已通过，本机真实 importmap 只读发现通过，对方最终发送待确认。来源 `44904d0a`；上游等价修复后移除。

新聊天整行挂载修复（等待上游吸收）：真实 DOM 的新聊天按钮嵌套在 `.sidebar-item` 横向行，旁边有快速聊天；面板插到整行之后，并覆盖内层按钮的满高/伸缩尺寸为独立行。不复制整行附加操作、不修改原按钮。验证 `test/codex-sidebar-mount.test.mjs` 的原按钮点击保留与 `test/inject-fullheight-regression.test.mjs` 的真实浏览器上下边界、36px 行高及两种布局加载。源文件 `inject/codex-panel.user.js`；来源 `git log -S'const row = reference.parentElement.closest' -- inject/codex-panel.user.js`。上游等价修复后移除。

Free 侧边栏兼容（等待上游吸收）：没有插件、宠物及 destination 行时，在主侧边栏可见且非 inert 的新聊天入口之后挂载；保留原有布局优先顺序，不按套餐判断、不选择正文按钮。参考行没有独立图标时创建自己的 SVG。代码 `inject/codex-panel.user.js`；测试 `test/codex-sidebar-mount.test.mjs`、`test/inject-fullheight-regression.test.mjs` 覆盖两种布局、点击/键盘、重建、图标及真实隔离 Chromium 加载。用户说明：中英文 README、`docs/fork-capabilities.md` 和更新日志。来源定位 `git log -S'Free 账号可能没有' -- inject/codex-panel.user.js`；上游具有等价入口策略后移除。他人 Free 账号真实 DOM 尚未采集，现场效果需安装后确认。

本次整合 `codex/latest-codex-compat` 至 `310cec5`，保留其新版 CLI、发送适配、侧边栏挂载和断线重连；同时保留 `57a4ae5` 的 Data Router / 可见工作区修复及 `0ed6707` 的面板图标替换。内部兼容行为沿用各条目契约，合并验证包含相关 Node 测试、隔离 Chromium 挂载及通用安装包校验。

26.928.20755 侧边栏挂载（等待上游吸收）：官方 app-initial-74096abaa6b3.js 的导航使用 `data-slate-sidebar-content`、`data-sidebar-destination`，部分原生行渲染为链接或 role=button 的 div。入口定位优先新版侧边栏目的地，旧滚动区域兼容链接及 role 按钮；克隆后去除 href、aria-labelledby、原生导航 data 标记，非 button 保留 Enter/Space 激活。代码 `inject/codex-panel.user.js`；`test/codex-sidebar-mount.test.mjs` 验证新版滚动区域外的导航项、旧结构、唯一入口、键盘激活和侧边栏重建后的重新挂载；已有 `test/inject.test.mjs` 同步选择器 fixture。错误提示不再将未挂载直接归因为用户没打开主窗口。实际 Codex UI 自动化被工具限制，验证为源码核对、隔离 DOM 与打包检查，现场恢复仍待确认。

分离窗口识别（等待上游吸收）：首次加载和重新连接时，面板未就绪错误统一显示“Codex 中的任务面板尚未就绪，请稍后重试。”；仅汉化提示，不改超时和注入逻辑。用户现场日志确认 `detached-window.html?initialRoute=%2Fdetached-window` 无 Panel 入口。injector 按 URL 路径及解析后的 initialRoute 排除此类窗口，避免重载和注入分离聊天；入口未挂载或 source hash 不符时不得返回注入成功；只有主窗口存在时才注入，无主窗口时明确提示打开含项目侧边栏的主窗口。核对 `runtime/src/injector/cdp.rs` 的 `target_scope_and_loopback_boundaries` 以及 `runtime/tests/injector_smoke.rs` 中的启动顺序。真实登录后挂载仍需现场验证；可选 quota adapter 不可用不等于 CDP 断连。

连接恢复（等待上游吸收）：调试端口中断后，macOS 常驻 injector 重新发现有效 Codex 端口、清理旧连接并更新运行描述；启动等待普通 Codex 退出期间也探测新出现的有效端口。失效候选不阻止后续候选探测。`waitingForCodex.message` 将端口和底层错误码传给启动器，提示实际“重启服务”入口，保留本机回环与原有原点校验。不自动关闭用户 Codex。代码：`runtime/src/injector.rs`、`src-tauri/src/main.rs`；针对性验证：`runtime/src/injector/processes.rs` 的端口发现及 `runtime/tests/injector_smoke.rs` 的重连路径。后续现场已确认更新或普通启动后的 Codex 缺少调试启动参数，恢复入口见“更新后连接恢复”条目；不得把模拟端口恢复或构建成功描述为未来更新全过程已验证。上游具备等价发现与错误显示后移除此条目。

## 2026-09-30 最新版兼容

- 生命周期：等待上游吸收。目的：修复官方 ChatGPT 26.928.20755 将 CLI 移入包目录后，程序发现和启动签名校验仍使用旧路径的问题。
- 不变量：macOS 优先使用 `Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex`，旧布局仍使用 `Contents/Resources/codex`；启动器继续校验官方应用和实际二进制的签名、`Identifier=codex`、`TeamIdentifier=2DC432GLL2`，不改用未签名 shell 包装脚本，不修改官方应用。代码：`shared/codex-executable.mjs`、`src-tauri/src/main.rs`。
- 项目模型选择与请求校验共用 `shared/panel-automation-options.mjs`，类型同步于 `.d.mts`；新增 `gpt-6.1-sol`、`gpt-6-sol`、`gpt-6-luna`，推理强度与默认值取自官方 CLI 0.159.2 的实际 `model/list`。保留已保存模型及自动化默认设置。同步现有目录断言：`test/panel-automation.test.mjs`。
- 来源基线：`shay-wong/codex-panel` 的 `9628e79`；提交后可用 `git log -S'codex-cli' -- shared/codex-executable.mjs` 定位。合并时保留真实二进制的签名校验；上游提供等价目录支持与模型选项后移除此差异。
- 用户入口：中英文 README；验证范围和限制：`docs/codex-compatibility.md`；索引：`docs/fork-capabilities.md`；发布记录：中文 `CHANGELOG.md`。按本文件维护契约手工维护，当前环境未提供 fork-doc 技能。
- 新版 composer 的提交门增加会话状态及 `isLoading` 条件；`runtime/src/injector/legacy.rs` 识别扩展表达式但完整保留所有非额度条件。`legacy_quota_preserves_native_blockers_and_provider_boundary` 验证加载中、会话不可用、待建会话和安全策略仍禁止提交；实际 `app-primary-92c16ff2fe4e.js` 改写后通过语法检查。沿用原有默认关闭、自定义本地 provider 限定及未知结构不改写约定；真实登录后发送尚未验证。


继续规划导航确认（本次修复）：公共会话识别优先读取 `activeThreadRow` 的实际激活 ID，再回退 URL；不能使用导航前写入的 `lastNativeThreadId` 当作打开成功证据。此契约同时适用于预填前检查和发送后的绑定确认。代码 `inject/codex-panel.user.js`；验证 `node --test test/inject.test.mjs`，覆盖 URL 不变但正确会话已激活，以及其他会话激活时禁止预填；定位 `git log -S'Native in-app navigation' -- inject/codex-panel.user.js`。
本文档是 `shay-wong/codex-panel` 面向维护者和 AI 编码代理的活跃差异台账，只记录相对于 `chuspeeism/dashi-taskboard` 有意保留的行为差异。

## 维护约定

### 本地聊天中的技能重载命令

- 生命周期为等待上游吸收。Codex 将聊天里的重载命令绑定到规划技能开关时，Panel 可为普通本地聊天额外注册原生命令。`showForceReloadSkills` 默认关闭，关闭恢复原生显示规则。云端和远程聊天沿用原生规则。
- `launcher/src/App.tsx` 与 `src-tauri/src/main.rs` 保存偏好，`runtime/src/injector/bridge.rs` 和 `inject/codex-panel.user.js` 使用已有宿主心跳同步。`runtime/src/injector/features.rs` 在原生聊天输入框里复用命令注册和 `forceReload`，按活跃聊天定位工作目录。原生已注册时沿用现有优先级，重载请求仍由 Codex 执行。
- 当前改动用 `git log -S'showForceReloadSkills' -- launcher/src/App.tsx` 定位。合并时核对工作目录、原生命令权限和分屏目标。上游允许普通本地聊天使用同一命令后可移除适配。
- 隔离验证使用 Codex 26.1201.41126（Build 33981）的实际模块，检查开启后发送 `skills/list`（`forceReload: true`）、关闭后注销及分屏目录选择。已安装桌面窗口待验。用户说明见 [README.md](README.md)、[README.zh-CN.md](README.zh-CN.md)、[能力索引](docs/fork-capabilities.md#reload-skills-in-local-chats)和 [CHANGELOG.md](CHANGELOG.md#未发布)。

### Microsoft Store 版 Fast / Ultrafast（等待上游吸收）

- 在「偏好设置 → 模型与高级 → 显示 Fast / Ultrafast 选项」开启后，商店版保留内置会话核心。[注入器](runtime/src/injector) 只为受支持的本地自定义 API 模型显示 `model/list` 声明的档位，保留原生明确禁用的限制。OpenAI 和远程主机沿用原生规则。下节的目录补充和 CLI 代理仅适用于其他安装版本。
- [启动器](src-tauri/src/main.rs) 重启时按应用路径、配置目录和本机回环地址匹配唯一受管实例。合并时用 `git log -S'storeCatalogOnly' -- runtime/src/injector` 定位，核对仅有 Fast 的目录、同时提供两档的目录和 Panel 重连。上游提供等价行为后可移除适配。[用户说明](docs/fork-capabilities.md#custom-provider-ultrafast) · [更新日志](CHANGELOG.md#未发布)

### 本地 OpenAI Fast / Ultrafast

- 生命周期：等待上游吸收；目的：用户明确要求现有 UF 开关也适用于 `openai`，缺省 provider 沿用官方默认。保留仅本地、既有支持模型、默认关闭及关闭恢复的边界；额度放行开关仍只限自定义服务商。
- 菜单与请求使用同一适配权限，OpenAI 使用受管本地模型目录保留原认证和目录设置，不改官方账号权益；实际支持、速度和计费由服务端决定。历史 UF 条目中的 local/custom 限定由本条更新，其他不变量继续保留。
- 代码与验证：`runtime/src/injector/`、`runtime/src/models.rs`、`runtime/src/models_adapter.rs`，对应 Rust 适配及定向测试；覆盖 OpenAI 显式/缺省 provider、菜单选择和请求档位、关闭恢复、远程与非支持模型。界面入口 `launcher/src/App.tsx` 同步“显示 Fast / Ultrafast 选项”，用户说明见中英文 README、`docs/fork-capabilities.md#custom-provider-ultrafast` 和中文更新日志。未把静态参数测试当作真实 OpenAI 请求成功。
- 新版原生客户端的扩展新建与预热入口同样在入队前准备会话目录；扩展只修改嵌套 `request.config`，保留外层实验标记及预热专用回调。启动恢复等待宿主接口注册，主文档 interactive 时提前安装桥接，避免与原生初始化互锁。修复针对“菜单可选但会话未加载速度能力”的实际失败场景，已有内存会话仍需重启后恢复。
- 合并模型菜单回读每个模型的已选速度时同样使用增强后的目录；按目标模型判断支持范围，避免重新渲染后误显示为普通。
- 新版 App 的真实发送位于原生会话服务。受管启动通过仅作用于子进程的 `CODEX_CLI_PATH` 别名转发实际 CLI，在最终 `thread/start` / `thread/resume` 入站处加入会话目录；保留请求 ID、反向审批、通知及其他命令。别名不替换原 CLI，不写用户配置；独立状态文件只记录阶段、次数和速度枚举。
- 受管启动会忽略继承的旧 Panel CLI 代理路径。开启 Fast / Ultrafast 时，新代理直接调用已解析的 CLI。使用 Build 41015 内置 CLI 隔离验证，开关开启和关闭时均能收到 `configRequirements/read` 响应。[启动环境](runtime/src/injector/processes.rs) · [更新日志](CHANGELOG.md#未发布)
- Build 36969 的本地自定义服务在新对话中可能返回空的原生速度选项。已有开关开启时，桌面适配将档位与保存回调传入 Codex 原生模型选择器。闪电按钮、子菜单、勾号及键盘导航均由原生组件渲染。菜单通过共用的 App Server 通道调用 CLI 代理的 `codexPanel/requestSpeed`。CLI 的请求期限为 9 秒，界面等待 10 秒。选择按会话、服务商、端点和模型保存于 Panel 数据目录。CLI 代理在 `turn/start` 使用当前会话的模型与服务商，为该轮填写 `serviceTierForTurn`。调用方显式给定的档位优先。默认选项清除该范围的选择。合并后用同版 CLI 和回环 Responses 服务核对两档请求，并在桌面重开菜单核对选中状态。原生菜单和发送路径都支持该自定义服务后，可移除此入口。 [菜单适配](runtime/src/injector/assets/ultrafast_runtime.js) · [CLI 代理](runtime/src/native_cli.rs)
- 开启「显示 Fast / Ultrafast 选项」时，`gpt-6.3-astra` 与其他受支持的本地模型遵循同一规则。开关优先于目录的档位声明，保留已有档位元数据，按需补充 `priority` 和 `ultrafast`。合并时同步核对 `runtime/src/models.rs`、原生菜单和脚本中的模型范围。CLI 代理沿用同一范围，显式指定的当轮档位优先。Build 41890 的原生读取函数返回信号，必须通过外层订阅函数获取当前会话的目标、配置和服务商。Rust 适配保留这层调用。隔离回放验证了目录仅声明 Fast 时仍能选择超快，同版 CLI 与本地模拟服务验证了请求中的 `service_tier` 为 `ultrafast`。来源可用 `git log -S'FAST_ONLY_MODEL' -- runtime/src/native_cli.rs` 定位。 [用户说明](docs/fork-capabilities.md#custom-provider-ultrafast)
- 合并时保持菜单、核心模型目录和配置恢复一致；上游等价支持后重新评估。来源分支 `codex/rust-runtime-migration`。

### 原生 Rust 运行时迁移

- 生命周期：长期保留；分类：运行时与构建内部架构。目的为移除安装包的 Node.js 运行时及主机依赖，保留现有用户界面、数据格式与公开 HTTP/CLI 契约。
- 默认路径为 Tauri → `codex-panel-runtime inject`，服务、SQLite、CDP 注入、模型配置、宠物、更新、共享会话与自动化均由 Rust 执行。前端及 Codex 渲染器脚本保留 JavaScript；构建工具、渲染器测试和数据库差分测试仍可使用 Node。交接 Skill 的发布器改为 `panelctl handoff publish`，原临时文档逐字入评论、失败保留文档、禁止向归档议题发布的不变量不变。
- 桌面注入和适配统一由 `runtime/src/injector.rs` 与 `runtime/src/injector/` 处理。旧 Node 注入器、适配器和配套的打包脚本已删除。合并上游时将需要的功能移入 Rust，保留安装器识别旧进程的能力。新增版本按 [Rust 整包检查](runtime/README.md#检查新版-codex-适配) 验证，模拟 CDP 入口见 `runtime/tests/injector_smoke.rs`，原生模块样本保存在 `runtime/tests/fixtures/`。此项仅影响维护流程，可用 `git log -S'桌面注入和适配统一由' -- FORK.md` 定位移除记录。
- 代码：`runtime/`、`src-tauri/src/main.rs`、默认 Tauri 配置、`scripts/prepare-rust-app.mjs`、安装/预检/包内 CLI 验收脚本和 `skills/handoff-panel/`。数据目录与数据库沿用原规则，测试只访问临时目录及模拟服务，不执行生产数据迁移。
- 本地签名沿用 Fork 规则：安装器优先显式 `CODEX_PANEL_CODESIGN_IDENTITY`（允许 `-`）、其次 `APPLE_SIGNING_IDENTITY`、再复用匹配证书，无可用证书时使用 ad-hoc。资源准备和 `app:sign` 均接受 `-`，未指定身份时也使用 ad-hoc；构建与最终签名使用同一身份，原生 runtime 先签名再计算完整性清单，最终只签 launcher 与 App，不重新改写 runtime。发布签名与更新验签策略不变。
- macOS 通用版准备完成后，将已签名的通用 runtime 同步到 ARM 与 Intel 的架构后缀入口，供 Tauri 分别编译时查找；三个入口内容一致，最终仍只打包一份通用 runtime，完整性清单继续使用该文件摘要。验证：`test/native-runtime-package.test.mjs`；来源定位 `git log -S'if (triples.length === 2)' -- scripts/prepare-rust-app.mjs`。
- 验证：`cargo test --manifest-path runtime/Cargo.toml -- --test-threads=1`；数据库旧/新实现差分；模拟 Codex app-server/CDP；`node scripts/verify-packaged-taskctl.mjs <App.app>`。构建、签名、跨平台与真实 Codex 交互是不同验收项目，未执行的项目不得以静态测试代替。开发说明见 `runtime/README.md`；用户运行时说明同步中英文 README 和 `docs/fork-capabilities.md`。
- 私有嵌入页加载：每次安装 CDP 桥接先恢复 `Page.setBypassCSP`，再注入页面，避免继承 Codex CSP 后阻止 JS/CSS、页面握手超时；原生导航暂未挂载时在同一连接内限时重试。偏好文件首次尚未创建时，共享会话使用启动器默认开关。zzy 的真实失败现场已确认仅启用 CSP 放行并重载 Panel 后恢复 `frameReady`，JS/CSS 与任务、项目接口均成功；不据此认定其他原生适配均已验收。针对性验证为 `runtime/tests/injector_smoke.rs` 和 `shared_session` 测试。
- 来源：`codex/rust-runtime-migration`。合并时保持资源清单、原生 CLI 包装器、启动入口和全部平台打包入口一致；若上游提供等价原生运行时，再评估移除本差异。
- 本次同步 `origin/main` 的 `18c07bcb765af573a771b85aadd9f178e283ec16` 属于 Fork 分支整合，不改变下述精确上游基线或独立版本。底部终端、终端布局偏好、适配刷新连接保留、逐模块缓存与并发进度，以及目录失败隔离和自动队列标签过滤均移植到 Rust 主路径；这些人工功能修改连同对应文档应放在机械合并之后的独立功能提交，不埋入合并提交。

- 新增、修改或移除 Fork 行为时，必须在同一提交中同步对应条目。
- 吸收上游默认执行真实 `git merge`，在合并提交中保留已核对的上游父节点；逐项解决冲突并记录等价覆盖、适配或不采用的原因。手动移植只表示代码已吸收，不能代替祖先关系或推进已合并基线。后续先用 `git merge-base HEAD upstream/main` 确认续接节点，再检查其后的上游提交。
- 对外可见的能力在满足仓库的用户确认和测试授权规则后，必须在同一提交中同步功能代码、已授权的针对性测试、中英文 README 入口、英文详细用户文档及索引、`FORK.md` 和中文 `CHANGELOG.md`。测试未获授权或无法执行时，应如实记录，不得擅自补充。
- 仅面向维护者、构建、合并或内部兼容性的差异只记录在本文档中，除非仓库规则要求其他内部文档。
- 当上游行为和回归覆盖已经等价时，移除对应条目。
- 解决合并冲突时以行为不变量为准，不以整文件归属或同名字段为准。
- 每项能力使用以下生命周期之一：`长期保留` 表示 Fork 特有的产品或策略契约；`等待上游吸收` 表示上游具备等价行为和测试后即可移除的通用修复。
- 每项能力必须记录生命周期、原始目的、行为不变量、代码和测试路径、中英文 README 入口及英文详细用户文档路径，或仅维护者可见的分类、来源提交、合并指引、移除条件和针对性验证方式。

### 文档职责

根级用户入口同时维护英文 `README.md` 和简体中文 `README.zh-CN.md`，两者必须保持功能、命令、默认值和风险说明一致。详细用户指南暂时仅维护英文，位于 `docs/`；中文 README 可以链接到对应英文指南，因此简体中文当前属于详细文档的链接型语言入口。英文 Fork 能力索引位于 `docs/fork-capabilities.md`，并由中英文 README 共同链接。本文档使用中文，负责 Fork 维护和上游合并。更新日志仅维护中文 `CHANGELOG.md`，日常改动写入“未发布”；中英文 README 和英文能力索引均链接该文件，不维护英文日志或另一个语言副本。

当前没有其他完整维护或链接型语言入口。

Sol 默认上下文修正（本次修复，等待上游吸收）：`withCurrentModelDefaults` 仅将原生来源中 `gpt-6.1-sol` 的已知旧组合 context=272000/max=872000 修正为 context=500000，依据 2026-11-06 核实的官方模型文档；原始元数据保留，显式 `contextWindows` 仍优先。新快照记录 catalogSource：原配置无 model_catalog_json、无原 provider model_catalog_url（Panel 自有代理还原后判断）才为native，external来源跨provider变化保留；旧快照无来源且无原外部文件/当前外部URL时，读取设置即重读当前内置目录并标native，保留全部显式覆盖；外部目录和更新后的其他数值不替换。默认占位、压缩百分比和生成目录使用同一修正；全部清空后只要修正仍必要就保持 Panel 目录，避免撤销目录后真实 CLI 回到272000。修正标志随 model-context.json 保存并供 Ultrafast 组合复用。直接验证覆盖旧快照清空保存/回读500000、真实CLI读取、显式值保留、外部来源/新版值不改和Ultrafast同步。用户说明同步中英文 README、中文 `CHANGELOG.md` 及按模型指南；来源 `git log -S'withCurrentModelDefaults' -- scripts/codex-provider-ultrafast-catalog.mjs`。上游原生目录默认更新后不再触发该条目修正。

子代理模型与推理强度（本次新增，长期保留）：模型上下文弹窗分“模型配置 / 子代理”两页；后者编辑全局 `agents.default_subagent_model`、`agents.default_subagent_reasoning_effort`，并复用 `listConfiguredAgents` 发现用户配置注册的角色文件与个人 agents 目录中的独立 TOML，逐角色编辑 `model`、`model_reasoning_effort`。选项来自当前模型目录，保留既有未知值，切换模型不自动改写强度；选择继承或全部默认移除对应字段。`ModelContextSettings` → `set_model_context_windows` → `modelContextSettings`；全局设置和目录变更复用带版本检查的 `config/batchWrite`，高优先级覆盖时明确报错；原生 API 不允许写角色文件，角色变更定位顶层字符串并原子替换目标文件，保留符号链接、权限、注释、换行、指令和其他设置。旧调用未传字段保持原配置，保存后沿用重启提醒。角色文件优先于单次 spawn、全局默认与父代理；具体模型和强度继承沿用官方规则。代码 `launcher/src/ModelContextSettings.tsx`、`src-tauri/src/main.rs`、`scripts/codex-provider-ultrafast-catalog.mjs`、`server/ai-chat-catalog.mjs`；直接检查 `test/codex-provider-ultrafast-catalog.test.mjs` 以及隔离实际 Launcher 与 CLI 配置接口的保存、重开、恢复默认路径；中英文 README、中文 `CHANGELOG.md` 和 `docs/fork-capabilities.md#per-model-context-windows` 同步。来源 `git log -S'defaultSubagentModel' -- launcher/src/ModelContextSettings.tsx`；上游提供等价设置入口后重新评估。

重启提醒持久化（本次修复，长期保留）：模型配置/Ultrafast 保存成功 → 原生后端 `restart_reminder::mark` → Panel 数据目录 `restart-required.json`，记录标签、保存时间及真实 Codex 主进程身份。`current_ui_state` 返回 `codexRestartReminder`；显式 Codex/CodexUpdate 重启确认后捕获当前提醒，`start_launcher_locked` 返回 child_pid 后持锁以 `clear_if_unchanged` 清除同一记录，取消、退出/启动失败、仅重连 Service 均不清；重启期间新保存的提醒保留。外部重启仍以进程身份不同且启动时间晚于保存判定，无进程、检测失败或仅重装 Panel 均保留。macOS 使用 proc_pidinfo 微秒启动时间，Windows GetProcessTimes，Linux /proc starttime+boot_id；不使用 injector PID 判定。文件操作串行、临时文件原子替换；前端稍后只隐藏当前挂载，重开恢复，连接回到running时读一次状态核实。针对性原生模块自检、Launcher重开/稍后/确认重启清除/取消及失败保留/外部重启清除，以及隔离实际页面验证；不为验证重启真实用户App。此前已丢失的内存提醒无法自动找回；来源 `git log -S'codex_restart_reminder' -- src-tauri/src/main.rs`。

Ultrafast 设置说明：`launcher/src/App.tsx` 分行展示适用服务商与模型、必需的 `features.api_key_model_discovery = true`、重启及保持 Panel 运行的要求，以及实际支持/速度/计费由服务端决定；开关改名为“显示 Fast / Ultrafast 选项”。

重启提醒按钮样式（本次修复）：`launcher/src/App.tsx` 的保存后提醒操作区使用等高 size=2 按钮，主操作 soft、稍后 outline；Flex 居中并保留固定 8px 间隔，移除 ghost 负边距导致的挤压和上下错位，窄窗可换行。隔离真实 Launcher 暗色页面量测按钮同Y、正文/按钮同X、间隔8px；不改变重启与稍后行为。

按模型子代理推理（本次新增，长期保留）：沿用“偏好设置 → 模型与高级 → 配置上下文”，为每个模型新增 `multi_agent_reasoning_effort` 下拉选择；源目录的 `supported_reasoning_levels` 非空时使用其选项，缺失或为空时采用当前 CLI 官方同名模型的范围；默认项展示服务商值或其缺失时的官方默认，二者都为空才未指定。用户覆盖单独保存并应用到生成目录；仅非空支持列表明确排除所选值时拒绝，不对旧值一律豁免，不修改源支持列表。`ModelContextSettings.tsx` → `set_model_context_windows` → `modelContextSettings` → `model-context.json` 的 `multiAgentReasoningEfforts` → 完整目录对应字段；只改推理也保留目录，恢复默认移除覆盖，全部默认同时清除上下文、压缩和推理。Ultrafast 组合保留三类值，不写全局子代理设置、不修改单次派发参数。保存后重启生效；界面默认值使用源目录与上述原生 Sol 修正，显式保存的覆盖值分别显示。直接验证使用全新隔离 HOME/CODEX_HOME/Panel 数据及工作区，执行单独推理、组合保存、回读和恢复；真实子代理请求另行验证。中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#per-model-context-windows` 同步；来源 `git log -S'multiAgentReasoningEfforts' -- scripts/codex-provider-ultrafast-catalog.mjs`；上游支持等价按模型编辑后重新评估。

按模型配置上下文（本次新增，长期保留）：每个模型新增独立自动压缩阈值，写入目录字段 `auto_compact_token_limit`，由 `model-context.json` 的 `autoCompactTokenLimits` 持久化；与 `contextWindows` 共用目录生成逻辑，Ultrafast 启停重写目录时保留两类值。压缩输入框右侧 tokens / % 按钮切换正整数 token 数与百分比模式，切换到百分比时换算并保留两位小数；百分比大于 0 且不超过 90%，持久化为百分比字符串，保存及 Ultrafast 同步时按模型自己的上下文（已保存的模型值或源目录默认值，不混入全局覆盖）向下取整生成目录 token 值。UI 实时显示对应 token 数，未知上下文时拒绝百分比。每个模型以名称、上下文框、压缩框三列单行展示，两个输入框宽 128px，长名称区域可横向滚动并有完整名称/ID 悬停提示。上下文框右侧展示不可交互的 tokens 单位；名称与 ID 仅大小写或空格/连字符不同时不重复显示 ID，完整 ID 保留在名称悬停提示中。模型弹窗打开时锁住 launcher-main 的背景滚动，关闭后恢复原滚动位置和滚动能力；列表用 overscroll-behavior: contain 阻止边界滚动传到外层。模型列表隐藏滚动条但保留滚动能力，右侧仅留 4px，不为滚动条预留大块空白，单位按钮取消 ghost 负边距，避免点击区域挤到滚动条。留空恢复源模型默认值；任一类非空均保留自定义目录，全部清空仅清设置覆盖并保留模型选择，生成目录仍按勾选模型输出（原生 Sol 修正仍必要时保留修正）。API 返回当前有效配置中的全局上下文与自动压缩值；界面顶部以两张固定卡片分别展示配置来源标签（全局/按模型）及全局 token 数或独立配置；仅模型列表滚动，卡片、简短公式与底部操作固定；弹窗外围留白 12px，压缩顶部卡片与行间距，模型列表伸展占满余下高度，不再设置 45vh 上限，支持混合来源，不与保存流程耦合；允许保存按模型设置，不拦截、不弹确认、不写全局键；核心按模型窗口 90% 限制实际阈值。弹窗以简短说明保留单位切换、默认值及重启提示，只展示一行 min 公式；示例及详细取整规则保留在用户文档。压缩输入框展示具体默认 token 数（目录阈值与当前输入窗口 90% 的较小值，目录无阈值则取 90%），随上下文编辑实时更新；清空仍表示未覆盖。目录无 context_window 时沿用核心的 max_context_window，二者及阈值均未知则显示未提供。来源定位 `git log -S'autoCompactTokenLimits' -- scripts/codex-provider-ultrafast-catalog.mjs`。本次百分比直链验证覆盖右侧按钮双向切换、保存回读保留模式、544k×50%=272k 与 272k×50%=136k、全局配置与模型默认值分离和 Ultrafast 同步保留。隔离 CLI 自检验证 Astra/Sol 阈值独立回读、单独设置压缩阈值、清空单个和全部恢复、Ultrafast 开关保留阈值，以及全局配置保留与优先级提醒；Launcher 真实页面隔离预览验证双输入框保存回读与重启提醒，类型检查、Launcher 构建及 macOS Rust check 通过。已按用户要求本地安装；未验证真实会话触发压缩。入口为 Launcher“偏好设置 → 模型与高级 → 配置上下文”；`launcher/src/ModelContextSettings.tsx` → `src-tauri/src/main.rs` 的 `read_model_context_settings` / `set_model_context_windows` → 已打包的 `scripts/codex-provider-ultrafast-catalog.mjs`。用当前 CLI 的 `debug models` 读取完整目录，Panel 数据目录中的 `model-context.json` 保留源目录及原用户配置，`model-context-catalog.json` 只修改选中模型的 `context_window` / `auto_compact_token_limit`，通过带版本检查的原生 `config/batchWrite` 设置 `model_catalog_json`。正整数输入，留空默认，全部清空并保存不重置模型选择；存在全局 `model_context_window` 时仅提醒优先级；更高优先级目录配置仍提示处理，不覆盖它们。目录为快照，CLI/服务目录更新后需恢复默认再重新配置；保存后需重启 Codex。已有 Ultrafast 代理目录先还原为源元数据，启动及偏好变化时在 Panel 管理的快照上组合 Ultrafast，保留上下文数值；外部目录继续沿用原规则。验证按仓库授权仅执行直接链路自检，未新增回归测试：隔离 HOME/CODEX_HOME/workspace、本机模拟 Responses API 和真实 CLI 0.165.0-alpha.1.2 确认 Astra 131072、Sol 262144 独立生效（核心报告 95% 可用窗口）、默认恢复及 Ultrafast 组合；浏览器验证保存/回读，TypeScript、Launcher 构建与 macOS Rust 编译通过。本地安装保留真实用户配置；未验证真实服务容量及 Windows/Linux 运行。中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#per-model-context-windows` 同步；来源定位 `git log -S'modelContextSettings' -- scripts/codex-provider-ultrafast-catalog.mjs`。合并时保持完整目录元数据、按模型独立值和原配置恢复；上游提供等价按模型设置后重新评估此项。

自定义服务发送（本次修复，等待上游吸收）：ChatGPT 26.917.51856 和 26.917.71314 的本地 Codex composer无条件合并两项官方账号额度限制，导致独立 API provider 也被禁用。启动器“偏好设置 → 模型与高级 → 移除账号额度不足时 API 发送限制”独立开关默认关闭，以 `customProviderQuotaFix` 持久化；首次安装适配时沿用注入流程重载一次 Codex 界面，默认关闭或首次没有偏好文件时也预装适配；之后开关通过偏好文件目录监听立即发布心跳，经现有可信桥更新运行时布尔 store，原生 composer 使用已识别的 React `useSyncExternalStore` 订阅并重算提交状态，不重启 Panel 服务、不刷新 Codex。服务未启动时下次启动读取设置。路径：`launcher/src/App.tsx` → `src-tauri/src/main.rs` 的 `set_launcher_preference` → preferences JSON → injector。受管 injector 从资源加载记录或模块标签自动发现 `app-primary-*.js`，通过 composer 根标记、策略错误分支、五项提交禁用表达式、React hook 和原生 provider 读取函数的关联结构推导压缩变量，仅唯一匹配时改写额度条件；保留旧版 `app-primary-aaee46b7f0ce.js` 的既有适配作为旧结构回退，文件哈希与变量名变化无需新增版本映射，原生逻辑变化仍需重新核对。绝对化模块的字面量导入，保留原始 `import.meta.url`；将同步 importmap 安装代码拼入既有 new-document 注册，用 MutationObserver 在 documentElement 出现时插入精确 URL → blob 映射，再忽略缓存重载。关闭开关仅将运行时 store 设为 false，恢复原生额度判断；重新安装或升级适配时才沿用旧注册撤销与重载。实际 Codex Framework 153 中 Fetch 未触发，因此已移除响应拦截实现；Electron 42 的隔离缓存复现不能作为生产根因证明。复用线程 provider 优先、原生模型配置次之的判定，仅对已识别的本地非 `openai` provider 排除额度子条件；必须保留外部禁用、策略错误及后续空输入、上传等原生提交检查，不改登录、凭据、全局额度或官方 App 文件，不识别的源码保持原样。隐藏横幅开关不影响此设置。当前实现见 `runtime/src/injector/legacy.rs` 和 `runtime/src/injector/features.rs`，分别核对 `legacy_quota_preserves_native_blockers_and_provider_boundary` 与 `quota_preserves_non_quota_blockers_and_provider_boundary`。旧版已静态核对依赖导入与 `import.meta.url`，隔离 Chromium 153 验证模块替换及关闭恢复；新版核对真实资源改写与语法，新旧 fixture 和更换哈希/变量名 fixture 验证发送边界、模块发现和开关即时变化。日志区分模块准备与实际执行，不记录凭据或消息正文；旧版用户已确认真实客户端恢复发送；新版真实发送结果单独验收。用户入口：中英文 README；详解：`docs/fork-capabilities.md#custom-provider-send-availability`；记录：中文 `CHANGELOG.md` 的“未发布”。来源定位：`13378bf5`。合并时保持 provider 识别和两项额度条件的边界；客户端原生提供等价修复后移除对应构建适配。

加载失败重试（本次修复，等待上游吸收）：错误页“重新加载”直接复用 `showPanel → preparePanel`，不能走对已打开面板提前返回的 `openPanel`；失败后可再次重试，不增加导航记录。启动器断开时明确提示先启动或重启服务。代码 `inject/codex-panel.user.js`；验证 `node --test test/inject.test.mjs`，覆盖重复失败、连接恢复及既有原生历史行为；用户入口为中英文 README，详细说明 `docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations`。来源定位 `git log -S'retry.addEventListener("click", showPanel)' -- inject/codex-panel.user.js`；合并时保留本契约，上游具备等价恢复行为与覆盖后移除。

模型目录读取（本次修复，等待上游吸收）：Jira 显式绑定、规划/重新规划登记、聊天创建/设置/发送的共享模型目录必须使用 Codex `model/list` 分页元数据并耗尽 `nextCursor`，不得恢复 `debug models` 的完整提示词导出或仅调大缓冲区。工作流仍只查询 Skills，本地 Skill 符号链接补齐保持不变。代码 `server/ai-chat-catalog.mjs`、`server/codex-app-server.mjs`；本地查询在目标仓库目录运行并在读取后关闭子进程。验证 `node --test test/jira-planning.test.mjs test/ai-chat-runner.test.mjs test/ai-chat-server.test.mjs test/claim-queue.test.mjs test/jira-lifecycle.test.mjs test/workflow-settings.test.mjs`，包括 3 MiB debug 导出场景下 CLI 绑定、Spec 保存、重新规划和分页元数据字段保留。用户入口：中英文 README，详细说明 `docs/fork-capabilities.md#link-jira-requirements-to-repository-issues`；来源定位 `git log -S'async function listModels(appServer)' -- server/ai-chat-catalog.mjs`。合并时保留统一目录路径，上游具备等价实现与验证后移除。

### 任务面板入口图标

- 布局切换修复（本次）：`ensureEntry` 记录创建时是否位于图标导航栏；文字侧栏与图标栏互换时按当前原生参考按钮重建入口，保留点击与当前选中状态，避免只迁移旧文字按钮而撑宽导航栏。同种布局继续复用入口。`test/codex-sidebar-mount.test.mjs` 覆盖双向切换、入口唯一、图标容器、无障碍标签和点击；用户说明沿用中英文 README、中文 `CHANGELOG.md` 及 `docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations`。来源定位：`git log -S'entryInRail' -- inject/codex-panel.user.js`。

- 生命周期：`等待上游吸收`；内部兼容性修复。侧边栏参考行可能是宠物头像，复制样式后清空 `.icon-leading-slot` 并创建面板 SVG，不继承头像、动画或图片；旧版 SVG 参考行保持替换能力。入口子节点仅保留图标和文字，避免复制原生通知蓝点而常驻；不修改原生参考行。针对性验证：`node --test test/codex-sidebar-mount.test.mjs`，检查蓝点清除、原行不变及点击打开；合并时保留该内容边界，上游等价修复后移除。
- 代码：`inject/codex-panel.user.js`；验证：`node --test test/inject.test.mjs` 覆盖宠物替换、重复执行及文字保留，并核对实际窗口图标。来源：`git log -S'slot.replaceChildren(icon)' -- inject/codex-panel.user.js`。上游具有等价图标槽替换后移除。

### 新版 Codex 导航兼容

- 任务面板重开（等待上游吸收）。`inject/codex-panel.user.js` 的 `preparePanel` 直接显示同地址且已就绪的 iframe，省去重开时的服务、账号和项目请求。Codex 账号通知触发身份核对，同一账号保留页面，账号变化或退出时重新加载。首次打开和加载失败重试沿用启动提示。`test/inject.test.mjs` 覆盖页面复用、账号切换、退出登录及失败重试。用户说明见中英文 README、[能力索引](docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations)和中文 `CHANGELOG.md`。来源可用 `git log -S'accountNeedsConfirmation' -- inject/codex-panel.user.js` 定位。上游提供等价行为后可移除。

- 侧栏入口开合（等待上游吸收）。点击 `inject/codex-panel.user.js` 中的任务面板入口时，若面板已打开则通过 `leavePanel()` 返回打开前的原生页面，收起后可从同一入口重新打开。无障碍标签随打开状态同步，Panel 应用和后台服务继续运行。针对性验证使用 `test/codex-sidebar-mount.test.mjs`、`test/inject-navigation-regression.test.mjs` 的入口和导航场景，以及隔离的打开、收起和重开流程。使用说明见中英文 README、中文 `CHANGELOG.md` 及 `docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations`。用 `git log -S'if (active) leavePanel()' -- inject/codex-panel.user.js` 定位来源。合并时沿用原生历史，上游提供等价开合行为后移除此项。

- 生命周期：`等待上游吸收`；分类：内部兼容性修复，保持既有任务面板入口与原生返回行为。
- 原因与不变量：新版 Data Router 的 navigator 不再提供 location；使用 `router.state.location`、`navigate` 与 `subscribe`，在导航实际提交后同步面板，并在销毁时取消订阅。旧版 MemoryRouter 保留现有实现。多个会话常驻 DOM 时选择可见工作区；面板隐藏原内容后继续复用已挂载区域，不挂到隐藏会话。
- 代码与验证：`inject/codex-panel.user.js`、`test/inject.test.mjs`；`node --test test/inject.test.mjs test/inject-fullheight-regression.test.mjs`，覆盖新旧导航、异步提交、前进返回、订阅清理及隔离 Chromium 实际挂载。实际安装版本仅在当前窗口应用修复后核对面板 ready 与可见尺寸，不改任务数据库。
- 来源定位：`git log -S'router.subscribe(syncNativeNavigation)' -- inject/codex-panel.user.js`。合并时保留导航提交时机和可见区域选择；上游提供等价兼容后移除此项。

## 精确上游基线

- Fork 分支：`main`
- 权威上游：`chuspeeism/dashi-taskboard`
- 上游默认分支：`main`
- GitHub Fork 创建时间：`2026-08-03T14:40:11Z`
- 本次合并的上游父提交：`74ef777fb5975371814e60d2345f15332fdface5`
- 精确已合并上游基线：`74ef777fb5975371814e60d2345f15332fdface5`
- 比较范围：`74ef777fb5975371814e60d2345f15332fdface5..HEAD`

此前合入上游 PR #460：本地 Codex CLI 缺失导致 `ENOENT` 时，`GET /api/local/ai/catalog` 返回 HTTP 200、`available:false` 和空模型/Skill/命令目录；工作区无效等其他错误保留原状态。同步 `AI_SANDBOX_MODES`、类型声明和隔离服务端/浏览器测试。机械冲突解决保留 Fork 的 app-server 模型分页、独立 Skill 目录与去重、远端执行、现有 `ApiError` 和引用模块路径；不改变创建对话的 CLI 前提。上次合入的 E2E/CI 与 Fork 隔离适配继续保留。本次不改变 Fork 发布版本，用户说明见中英文 README、`docs/fork-capabilities.md#local-ai-catalog-availability` 和未发布更新日志。


此前选择性移植（2026-11-24）吸收 `0bf90db15c295c69f68431e8202b674b38b36dd4` 的可选 AI 目录失败隔离、`574b1605b919f96f92f6a8454e710cbb7918df42` 的旧 renderer fetch 拒绝清理，并参考 `eb88067695cc360540bce24ceaa9435a0cf1b7de` 的标签规则适配 Fork 持久化队列。当时只移植代码，Git 祖先仍停在 `bc25451c5c49a14abb6c4e8250b62c626b007f8a`；本轮真实合并将该段上游历史纳入祖先关系，不重复改写已等价覆盖的功能。

- 可选目录（沿用本地 AI 目录能力）：`server/ai-chat-catalog.mjs` 的 `discoverAiCatalog` / `discoverAppServerAiCatalog` 仅将 Skill、commands 各自失败降级为空列表；models 仍必需，保留模型全分页元数据、符号链接 Skill 补齐，以及独立 Skill/工作流查询的严格失败语义。合并时不得将模型失败一并吞掉。Rust 主路径为 `runtime/src/server/ai.rs`，对应 `runtime/tests/ai_runtime_contract.rs` 的可选 Skill 失败及模型严格失败检查已通过；原 `test/ai-chat-runner.test.mjs` 保留为 Node 目录参考。
- 旧 fetch 兼容（等待上游吸收）：`inject/codex-panel.user.js` 的 `requestNativeFetch` 在旧 IPC 异步拒绝时立即完成并清除监听器和定时器，仅明确包含 HTTP fetch service 的失效才记住停用旧回退；原生 catalog/roots 仍先于该标记查询，之后热就绪可直接恢复，不改其他错误语义。验证入口：`test/inject.test.mjs` 的 native project fetch 与服务就绪路径；原生提供等价稳定目录接口后随旧回退评估移除。
- 队列标签（沿用持久化自动执行生命周期）：只把上游标签意图适配到 Fork scan/jira 自动来源，不采用其远端自动化执行核心；入队及派发两处均过滤，保留手动、恢复、已开始任务重试、正在运行和可逆标签切换。Rust 主路径为 `runtime/src/database/claims.rs`，`runtime/src/database/tests.rs` 已验证自动入队及派发过滤、手动/恢复与删标签恢复资格；原 `test/claim-queue.test.mjs` 保留为 Node 参考。用户说明同步中英文 README、`docs/fork-capabilities.md` 的目录、注入和队列章节及中文 `CHANGELOG.md`；本次文档核对不代替隔离代码测试或真实 App 验收。

本轮真实合并（2026-11-27）：上游父节点为 `74ef777fb5975371814e60d2345f15332fdface5`，覆盖 PR #471、#472、#473、#476；上游版本仍为 `1.1.27`，Fork 版本不变。默认 `no-auto-claim` 标签及 Rust/新库对应列表已由紧邻合并前的独立功能提交 `ae4b7de0afb99e043516263241f57f13e17d625a` 实现，功能、说明和直接验证不埋入本合并提交。

- 可选 AI 目录与旧 fetch 拒绝清理沿用上述已吸收实现，保留模型分页、原生目录服务和失败边界。
- 项目切换保留 `inject/codex-panel.user.js` 的原生服务/路由及项目、主机、路径精确核对，不采用上游仅尾目录名相同即放行；也不引入未经本 Fork 现场确认的强制退搜索/活动页、首页跳转和将 iframe 移到 `body` 的遮挡绕行。旧 `codex-taskboard.user.js` 不恢复。
- 自动执行保留 Panel 持久化队列及现有原生 `localAutomations` 服务直连，不引入 capnweb 或恢复上游 SSH Scheduled Task 执行核心；因此不携带 capnweb bundle、复制清单项及只针对旧核心的测试。已更名的 `shared/panel-automation.mjs` 和对应测试保留其旧兼容用途，不改为当前队列入口。
- 上游 `no-auto-claim`/`ssh-import` 的说明按 Fork 的 scan/Jira 实际过滤范围保留在中英文 README 和能力指南，不复制上游“仅 SSH、不适用本地”的描述。默认标签只影响新项目的可选列表，已有项目配置不覆盖。
- 本次合并逐项核对十三条上游变更路径；冲突按既有 Fork 决策解决。合并后的产品源码与已验证的 `ae4b7de0` 一致，合并提交仅更新基线和取舍说明；直接功能验证沿用同一源码树的新项目/空 Issue 标签、旧项目保留和真实 LabelPicker 选择结果，补充相关源文件语法检查。

持续移动的 `upstream/main` 只有在祖先关系证明它与上述 SHA 相同时才是本文档基线；后续新提交仍属于待合并候选。合并提交本身的 Fork 侧父提交不是比较基线。

**2026-12-07 上游审查记录**。已核对从合并基线 `74ef777f` 到 `7ac760164be7737669f58017efe4b494f153393c` 的 8 个提交。下一次审查从这个提交之后开始，合并使用本节开头的精确基线。 [上游对比](https://github.com/chuspeeism/dashi-taskboard/compare/74ef777f...7ac76016)

- **#480 macOS Codex CLI 查找**。保留 Fork 的查找和报错逻辑。Rust 运行时已支持新旧两种 App 布局，`shared/codex-executable.mjs` 的路径解析也使用两种临时 App 包核对通过。 [上游 PR](https://github.com/chuspeeism/dashi-taskboard/pull/480) · [Rust 实现](runtime/src/server/codex.rs)
- **#481 新建本地任务会话时切换项目**。保留 Fork 按原生项目 ID 导航并核对工作目录的流程。定向测试覆盖侧栏没有项目行时准备草稿，以及项目确认失败时停止预填。 [上游 PR](https://github.com/chuspeeism/dashi-taskboard/pull/481) · [定向测试](test/inject-composer-preparation.test.mjs)

本次上游合并在 `1.1.22` 基线上吸收 Windows Store Codex 激活、Windows profile 路径匹配、随机 TCP CDP 和 injector 无控制台启动。Fork 保留 Jira 活动与正式会话、Panel 稳定剪贴板引用、桌面端签名与运行时完整性校验、停止 Panel 时不关闭 Codex，以及持久化自动认领队列；上游远程 Scheduled Task 自动化不重新成为 Fork 的执行入口。桌面端产品名仍为 `Codex Panel`，私有实例鉴权、bundle ID、包名和当前 `0.1.0` 应用版本保持不变。

更新方式采用“下载并验签、确认后安装并重启”流程；“关于 → 版本更新 → 自动下载”开关默认开启，通过既有 `set_launcher_preference` 持久保存 `autoDownloadUpdates`，对启动、后台、菜单及关于页检查生效。关闭后 `offer_update` 只保留版本与发布说明，手动 `download_available_update` 从已检查的可信 Fork Release 取得版本并复用 `prepare_update`；不重新读取 Release 列表。保存开关不启动或取消下载，已有验签包仍可安装。发布源固定为 `shay-wong/codex-panel`，只信任 Fork 自己的更新签名公钥，旧的仅跳转发布页策略已废止。代码为 `launcher/src/App.tsx`、`src-tauri/src/main.rs`，用户说明同步中英文 README、`docs/fork-capabilities.md#signed-in-app-updates`，发布记录在中文 `CHANGELOG.md` 未发布；本次能力用 `git log -S'autoDownloadUpdates' -- launcher/src/App.tsx` 定位。保留长期 Fork 更新策略；上游提供等价偏好与手动下载流程后评估吸收。

`src-tauri/tauri.conf.json` 必须保留 `plugins.updater` 配置对象及空的 `pubkey` 占位，使本地构建也能正常启动；`prepare_update` 使用仓库内的 Fork 公钥，发布流水线可通过编译时 `CODEX_PANEL_UPDATER_PUBLIC_KEY` 覆盖它。自定义构建只有在替换为自己的签名源时才需要覆盖公钥。修改后需实际启动签名 App，确认无 `PluginInitialization("updater", ...)` 错误且服务就绪。

上游 `1.1.22` 的 Beta App bundle 重命名与迁移、Beta 发布通道和对应发布工作流不适用于 Fork；更新包生成按 Fork 标签与签名策略单独配置，不恢复上游品牌及 Beta 发布流水线。

本轮继续吸收精确 HTTPS trusted-origin 边界、确定性的 Issue 树查询、Markdown 图片边界修复、Issue 详情控件改进，以及 WSL CLI 发现并访问 Windows launcher runtime 的能力；这些属于上游能力，不新增 Fork 能力条目。Fork 继续使用 `Codex Panel`、`panelctl` 和 `manage-panel` 主命名，并保留 Jira、桌面端、自动化和 Cloud 扩展的不变量。

本轮继续吸收 `1.1.22-beta.3` 至 `1.1.22-beta.6` 的 PR 原生构建范围选择、各平台 Rust 缓存、编辑器视频选择、任务 checkbox 垂直对齐和附件卡片紧凑排版。上游把任务字段、记录和附件处理抽到共享模块的删重方案会同时删除 Fork 的 Jira、自动化、Cloud 和对应回归测试，因此本轮保留 Fork 现有实现；上游 GPT-6 Pro 网页审查和 Beta release workflow 仍不适用于 Fork；更新预下载与确认安装现按新决定采用。

本轮合入 `c346e8e`：采用上游 Jira 配置与同步串行化、AI 权限映射与子进程收尾、CLI 请求处理复用、任务关系批量读取、评论附件重试与文档模型抽取、稳定实时订阅及看板计算优化。文档模型保留 Fork 的稳定 issue/image 剪贴板标识；Dashboard 模块提取保留总结梯度重试入口；实时订阅保留 Jira/claim 活动刷新。原生启动器采用结构化事件并保留 renderer 就绪与实际打开确认。合并保留 Fork 的 Bearer 认证、原生会话和结构化 Skill 引用、稳定附件引用、私有宿主鉴权与桌面启动所有权。更新包与元数据生成现按 Fork 仓库、标签、签名公钥适配，不能发布上游品牌或使用上游更新公钥。Fork 的已有本地输入验证覆盖 Jira 与原生绑定字段，因此不恢复缺失依赖的上游 task-input 模块；批量关系读取独立吸收。

本轮合入 `1528a8e`：吸收父任务详情创建子任务、按顶层任务加权的项目完成度、名称/优先级排序、创建日期开关、正文与评论附件回显及本机文件操作、外部 Agent 会话归属与恢复命令、Jira Cloud 增强搜索分页及头像修复。上游新增字段移植到 Fork 现有本地/Cloud 校验与记录映射，不恢复已删除的共享重构文件；新 Cloud 迁移使用 `0013_agent_sessions.sql` 和 `0014_attachment_body_fallback.sql` 避免编号碰撞。Fork 保留 `panel:` 消息协议、独立版本与标签发布流程、工作流仅查询 Skills，以及基于 MemoryRouter 的导航历史，不恢复上游设置标题匹配关闭分支。

本轮同步 `ef90f5b`：吸收 Windows 安装版 `panelctl` 入口，并保留自动化响应中的 `idleReason` 协议字段。上游“所有待办等待权限时暂停”实现依赖旧的 Taskboard 定时任务和临时判断会话；Fork 已由持久化 Claim Queue、依赖状态和阻塞恢复流程承担同一自动执行入口，因此不引入第二套旧定时任务路径或其 Taskboard 命名。产品名、`panelctl` 和当前 Codex Panel 自动化入口保持不变。

子任务入口适配（本轮独立功能提交，长期保留）：详情页的直接创建子任务仅用于普通任务；Jira 需求继续通过已有规划与关联执行任务流程拆分。代码：`web/src/components/TaskDetail.tsx`；验证：`web/src/components/TaskDetail.spec.tsx` 同时覆盖普通任务创建入口与 Jira 原流程。用户文档：中英文 README 与 `docs/fork-capabilities.md#task-organization-and-external-sessions`。来源定位：`git log -S'currentTask.source === "local" ? () => onCreateChild' -- web/src/components/TaskDetail.tsx`。上游若支持 Fork 的 Jira 规划与跨仓库关联约束，再评估吸收此适配。

本轮同步 `6a79ef5`（上游 `1.1.26`）：吸收新版 Codex 导航栏独立入口与原生标题栏拖动区域保留、紧凑账号菜单身份读取及受限 WebP 头像、叠放通知与撤销、待认领评论的重复状态操作隐藏，以及 Windows Store Codex 配套可执行文件缓存。保留 Fork 的 MemoryRouter 导航历史、私有桥、额度适配、产品名和独立版本；不引入绑定上游组织与产品的 SignPath Windows 测试签名流水线。

本轮同步 `9aa1f4e`（正式版 `v1.1.27`）：保留 Fork 已覆盖的经典侧栏、Free 布局、隐藏节点过滤和导航历史；吸收 Windows 按 PID 唤醒窗口的底层能力及只读诊断工具。紧随合并的独立功能提交将窗口唤醒接入现有首次及后续打开请求，只使用本次启动返回的 PID，聚焦失败仅记日志；无托管 PID 时不猜测其他窗口。入口按宿主语言同步文案且只在变化时写 DOM，保留图标与无障碍属性；标题栏只读取一次挂载点，避免恢复上游旧进程管理流程。代码：`runtime/src/windows_codex.rs`、`runtime/src/injector.rs`、`inject/codex-panel.user.js`；验证：`runtime/src/windows_codex.rs` 的窗口激活检查、`test/codex-sidebar-mount.test.mjs`；用户说明：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#sidebar-language-and-windows-window-activation`。来源定位：`44b664f2`。Windows 真机前台聚焦仍待验证。Fork 品牌、独立版本和签名更新源保持不变。

## Fork 发布版本策略

- 权威上游版本来源：精确合并基线中的 `package.json`
- 发布版本来源：规范 `vX.Y.Z-fork` 标签。Actions 在构建目录同步 `package.json`、`package-lock.json` 根包条目、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 和 `src-tauri/Cargo.lock` 的 launcher 条目；main 中的字段仅作本地开发构建版本，不代表最新 Release。
- 精确基线的上游版本：`1.1.27`（本次同步目录容错修复，不改变 Fork 发布版本）
- 最近已核实发布：`v0.5.2-fork`。后续发布以 GitHub 标签与 Release 为准，无需逐版修改此台账。

Fork 使用独立的 `X.Y.Z-fork` 版本，从 `0.0.1-fork` 开始，发布标签为 `vX.Y.Z-fork`；后续按 Fork 自身变更递增。上游版本只记录合并基线，不决定、重置或覆盖 Fork 版本。此决定替代旧的 `<upstream-version>-fork.<N>` 策略，后续应用 fork-doc 时以本仓库约定为准。

生命周期：长期保留。版本生成与更新筛选同步接受规范 `vX.Y.Z-fork`，仍只信任 `shay-wong/codex-panel` Release 和 Fork 签名。代码：`scripts/release-metadata.mjs`、`src-tauri/src/main.rs`；验证：`node --test test/release-metadata.test.mjs` 与 Rust 更新器版本/来源检查。用户文档：中英文 README 的更新说明和 `docs/fork-capabilities.md#signed-in-app-updates`。来源定位：`git log -S'is_release_tag' -- src-tauri/src/main.rs`。合并时保留独立版本；仅在维护者明确改变版本策略时移除。

已有本地 `0.1.0` 开发版高于新的 `0.0.1-fork`，需手动安装一次独立版本；更新器不增加降级例外，之后按版本递增更新。

## 浏览器端到端验证隔离

- 生命周期：长期保留；仅面向维护者，不新增产品更新日志。
- 目的与不变量：复用上游 8 条真实页面测试，以随机回环端口启动 Fork 的 `createPanelServer`；数据、Codex 状态、技能与工作目录使用新的临时目录，启动前校验规范路径与实际默认配置不重叠；禁用 Codex 执行和 Jira/云端请求，不读取日常用户配置。
- 代码：`tests/server.mjs`、`tests/helpers.ts`、`e2e.config.ts`、`.github/workflows/check.yml`。项目创建测试填写 Fork 必需的唯一项目 Key；属性编辑继续等待保存完成。
- CI：保留 main push 仅类型检查和普通测试的策略，E2E 仅在 PR/manual 运行，纯文档 PR 跳过；固定 Playwright Chromium 1.64.0，禁用遥测，失败产物保留 14 天。
- 验证与说明：中英文 README 的验证章节；`npm run typecheck`、`node --test test/check-workflow.test.mjs`、`npm run build:web`、`E2E_TELEMETRY_DISABLED=1 npm run test:e2e`。
- 来源：本次合并后的独立适配提交，`git log -S'canonicalPath(value)' -- tests/server.mjs` 可定位。上游提供等价隔离与 Fork CI 策略后可移除重复适配；不得恢复对真实用户数据和外部服务的访问。

## 活跃 Fork 能力

「用时」展开闪烁（等待上游吸收）。[皮肤样式](inject/dream-skin/dream-skin.css)只在开启皮肤时取消收起态历史容器的透明度和滤镜变化，避免展开首帧的消息卡片失去壁纸模糊。保留原生高度动画、裁剪和消息模糊。[样式修订号](runtime/src/injector/dream_skin.rs)与样式同步更新。用原生样式和对比明显的壁纸在隔离浏览器核对展开与收起，见[皮肤说明](docs/fork-capabilities.md#dream-skin)。本次改动可用 `git log -S'[data-history-section][data-open="false"]' -- inject/dream-skin/dream-skin.css` 定位。原生动画保留消息背景模糊时评估移除。

Build 45005 会话皮肤（等待上游吸收）。[调色逻辑](inject/dream-skin/renderer-inject.js) 根据壁纸亮度和背景不透明度调整默认文字与会话底色，保留自定义配色。亮色宽幅壁纸下清除工作区重复底色，侧栏和图标栏共用会话底色，按叠加后的亮度选择侧栏文字、会话标题和工具栏图标颜色。[皮肤样式](inject/dream-skin/dream-skin.css) 将宽幅深色壁纸上的浅色衬底限于消息和活动行，用原生滚动渐变作为标题栏下方的模糊蒙版，保留原生滚动预留空间，清除重复的标题栏和输入框外底色。原生 `[data-user-message-bubble]` 出现时立即绘制气泡，不依赖会话外层锚点或异步标记。将原生宽图段落限制在回复正文内，保留放大按钮。Build 46709 的「已查看图像」仅在缩略图按钮上将 `--color-surface-secondary` 恢复为原生 `--app-color-background-surface-under`，外层卡片仍用消息透明度。用 `git log -S'--app-color-background-surface-under' -- inject/dream-skin/dream-skin.css` 定位，亮暗模式下用透明和不透明图片核对底色与点击区域。合并时保留暗色配色、消息透明度和模糊设置，更新 [STYLE_REVISION](runtime/src/injector/dream_skin.rs)。隔离 Chromium 使用原生样式片段和模拟会话结构，核对壁纸空白区、活动行展开、次级文字颜色及切回暗色的效果。回放原生气泡和图片段落时，核对侧栏壁纸、普通和无锚点消息的初始与稳定底色，以及宽图边界和点击区域。核对侧栏与会话空白区的底色、滚动前后的标题和按钮点击区域、背景不透明度及手动配色。亮色适配始于 `23580dad`，消息和宽图修复见 `c8999661`，侧栏与标题栏调色用 `git log -S'--ds-titlebar-tint' -- inject/dream-skin/renderer-inject.js` 定位。上游提供等价显示效果和验证后可移除。[中文说明](README.zh-CN.md) · [English](README.md) · [皮肤说明](docs/fork-capabilities.md#dream-skin) · [更新日志](CHANGELOG.md#未发布)

浮动聊天与会话底部皮肤（等待上游吸收）。[皮肤样式](inject/dream-skin/dream-skin.css) 在 Build 46709 的 Quick Chat 入场结束后移除宿主的零半径滤镜，浮层模糊和底色应用于 dialog 和 region 内的背景节点。宽幅壁纸下清除原生输入框下半部渐变，输入框和「问题」卡片将模糊与控件分层绘制，可滚动的卡片保留视口模糊。宽幅皮肤用 1px 内阴影绘制会话输入框边线，模糊层向内缩 1px，给边线留出空间。隔离 Chromium 核对背景采样、滚动、按钮和尺寸，并对比皮肤标记前后的四边，未在安装版确认间歇闪烁。上游提供等价效果后可移除。见 [Dream Skin](docs/fork-capabilities.md#dream-skin)。

会话与终端刷新（等待上游吸收）。[皮肤渲染器](inject/dream-skin/renderer-inject.js) 将顶部渐变的 `:has(*)` 交给浏览器判断，避免遍历整页元素及其祖先。[皮肤样式](inject/dream-skin/dream-skin.css) 将输入框底部渐变的匹配限定在原生 `.pointer-events-none` 包装层，跳过消息列表。命令组只在卡片上判断步骤结构，步骤与竖线直接匹配。同步更新 [STYLE_REVISION](runtime/src/injector/dream_skin.rs)。[宿主脚本](inject/codex-panel.user.js) 在切换会话时复用输入框查询结果，只绘制一次基础短语。两处监听器跳过仅涉及终端输出行的变更，同批有其他界面变化时仍刷新。皮肤按消息节点增删更新部件标记，跳过纯文本变化，取消每 30 秒重算主题。切换页面和打开弹窗时仍检查布局，同次检查复用查询结果。合并时用 `git log -S'refreshMessages' -- inject/dream-skin/renderer-inject.js` 定位，在隔离页面核对流式回复和历史消息加载时的整页查询次数。合并时用 `git log -S'onHostMutations' -- inject/codex-panel.user.js` 定位，运行[快捷短语测试](test/inject-quick-phrases.test.mjs)，在隔离页面核对终端连续输出及同批弹窗更新。用 `git log -S'.pointer-events-none:has(> [data-thread-scroll-footer' -- inject/dream-skin/dream-skin.css` 定位样式改动。对比切换会话、开合终端和滚动加载历史消息时的样式重算耗时，核对亮暗模式下命令组间距、竖线和输入框底部渐变。上游覆盖这些行为后可移除重复逻辑。[中文说明](README.zh-CN.md) · [English](README.md) · [皮肤说明](docs/fork-capabilities.md#dream-skin) · [更新日志](CHANGELOG.md#未发布)

Build 43690 浮层适配（等待上游吸收）。[皮肤样式](inject/dream-skin/dream-skin.css) 在 Radix 定位容器下匹配菜单、弹出卡片和编辑器工具栏的实际背景，避免依赖构建生成的类名后缀。会话中选中回复文字后，原生操作栏独立挂在页面上。将浮层底色和模糊应用到 `[data-selection-popup] > [data-selection-popup-surface]`，保留外层定位和按钮点击区域。Build 46709 的「搜索聊天」使用 `[data-content-search-bar] > .bg-surface-secondary` 绘制浮层，保留原生定位和输入区域。隔离回放时分别调整浮层不透明度、模糊和背景底色不透明度，核对搜索框只跟随前两项。可用 `git log -S'data-content-search-bar' -- inject/dream-skin/dream-skin.css` 定位。浮动摘要和快捷短语配置窗口使用独立的模糊背景层，保留内部控件的视口定位。摘要吸顶标题不再重复绘制底色。修改内置样式时同步更新 [STYLE_REVISION](runtime/src/injector/dream_skin.rs)，使已连接页面重新加载样式。隔离 Chromium 使用原生样式和模拟结构核对了 12 类浮层，并检查了命令列表坐标。另用原生选区组件在隔离页面核对操作栏的底色、模糊、位置和两个按钮的点击区域。合并时可用 `git log -S'data-popcorn-edit-toolbar-root' -- inject/dream-skin/dream-skin.css` 定位，上游覆盖同样的背景与定位行为后可移除。[皮肤说明](docs/fork-capabilities.md#dream-skin) · [更新日志](CHANGELOG.md#未发布)

Dream Skin（本次变更，长期保留）。Launcher 独立「皮肤」页提供本地主题库、图片、视频及 ZIP 导入、应用、暂停、外观调整和删除。图库和 Studio 以原生 WebView 加载官方页面。社区应用经用户确认，下载后核对包字节数和 SHA-256。主题保存在 Panel 数据目录。应用、暂停和调整正在使用的皮肤时，Launcher 通过控制通道立即请求同步，Rust 注入器复用已连接的 Codex 窗口。背景底色、消息背景、浮层和输入框的不透明度，消息、浮层和输入框的模糊，以及自定义配色均按主题保存。活动皮肤通过现有样式表即时更新。首页问候语直接读取皮肤安全区的对齐方向，名字和副标题继承问候语。新聊天页的输入框沿用 Codex 原生宽度，皮肤在任何窗口宽度下都保留原生 `--thread-content-max-width`。隔离浏览器按 Build 41890 的首页结构验证了左、中、右三种对齐。不透明度在 0% 时底色全透，在 100% 时为实色。消息背景默认 46%，浮层默认 85%。模糊独立于不透明度。滑块用 0% 至 100% 展示强度，映射到 0–24 px 并按半径保存。内置皮肤的消息和浮层默认显示 83%，输入框默认 0%。首次调整背景时记录此前的输入框默认值。输入框恢复默认时取一次当前背景值，并允许主题原有的输入框透明度生效。后续两个滑块独立保存。排队消息栏在同时带有 `data-codex-panel-queued-messages` 和 `data-composer-rail-item` 的原生底色节点应用输入框的不透明度和模糊。本地主题库使用缩略图卡片，进入可见区域时读取预览，右上角的勾标记已应用的皮肤。悬停卡片或用键盘聚焦删除按钮时显示左上角的删除入口，点击后打开确认框，内置与导入皮肤使用同一入口。强调色和其他颜色直接列在同一组，已应用皮肤的默认色块读取 renderer 的实际配色。内置皮肤在未应用或等待连接时从随包预设读取默认色。Launcher 为原生色块指定中性色内边，保证 WebKit 和 Chromium 都能辨认接近底色的色块。连续调色时输入框保持可用，读取和保存按顺序完成，切回皮肤页后读取已保存的颜色。恢复默认配色时清除当前主题的全部颜色覆盖。「本地皮肤」可拖放或选择文件，每次导入一个。导入只保存并选中新卡片，点「应用」后切换当前皮肤。图片和视频默认从 Codex 读取主色，主题 ZIP 使用作者配色。Launcher 主窗口接收系统拖放，用一次性标识将落点确认交给皮肤页。系统文件选择器和拖放共用 Rust 的本地拷贝流程。删除当前应用的皮肤时先保存停用状态，再请求同步，恢复 Codex 原有外观。删除导入皮肤时清除库中副本，删除内置皮肤时移除本地库条目，内置资源由应用打包分发。缺少皮肤库文件时初始化 Gothic Void Crusade。删除最后一套时保存无选中项的空库，重启时读取该状态，导入后重新选中皮肤。本地视频支持当前系统可解码的 MP4 和 WebM。Launcher 从首个已解码帧生成 JPG 封面，并在导入时计算配色和构图数据。Rust 将本地图片和视频原样拷贝到暂存目录。Launcher 通过只在导入期间开放的本机地址读取暂存副本以生成配色和封面。视频仅回传封面，ZIP 沿用原有解析流程提取背景图。主题 JSON 保存配置，Rust 在验证完成后将暂存目录移入主题库。重新启动时清除中断拷贝留下的暂存文件。Launcher 通过专用图像协议读取预览，Codex 通过其原生媒体协议从文件加载壁纸和播放视频。旧版 JSON 皮肤继续从原位置读取。在减少动态效果、切换主题及暂停时分别显示封面、释放旧媒体和恢复原生外观。侧栏选中项及发送、停止按钮共同使用强调色，Safe CSS 仍由注入器重新编译。macOS 显示宽幅壁纸时，原生失焦底层使用透明底色，主内容区圆角外的原生 backing 背景透明，同时保留原生 outline，避免拖动窗口时出现白边或覆盖页面壁纸。侧栏会话预览的模糊和配色应用到卡片表面，保留 Codex 原生锚点定位。工作进度、展开的执行详情、会话中的系统错误和最终回复共用消息的不透明度和模糊。系统错误与最终回复由外层绘制，内部错误栏和批注容器保持透明。最终回复在原生标记出现时就绘制底色、边框和模糊。内联 Mermaid 图表的底板和操作按钮收在回复卡片的边框内。底部终端的标签栏和输出区由外层统一绘制，随背景底色不透明度调整。嵌入主窗口的 Dot 页面沿用工作区底色。macOS 的 Codex 会话在 `main` 上按窗口坐标绘制宽幅静态壁纸，供输入框模糊采样。Build 48034 的 `edgeScroll` 布局用内层工作区的 `overflow-hidden` 和原生 `--pane-inner-radius` 裁剪会话内容，保留外层壁纸和原生描边。用 `git log -S'--pane-inner-radius' -- inject/dream-skin/dream-skin.css` 定位，展开和收起底部终端后分别缩放窗口，核对上下圆角、消息导航和输入框模糊。右侧文件预览按背景底色设置绘制一层。宽幅壁纸模式下，主区域已绘制底色时，预览容器与 Pierre 编辑器背景保持透明，以保留单层底色和语法高亮。输入框图片附件的移除图标和底色采用相互对比的配色。工作进度和最终回复的卡片内边距一致。回复不加外边距，亮色活动标题不加内边距，行间距和标题高度由 Codex 控制。展开命令时将原生间隔留在卡片外。Build 46709 单条命令用 `exec-shell-body.pt-3`，命令组用 `indented-` 和 `steps-` 类。合并时核对折叠行前后间距、单条命令成功和失败时的上下留白，以及命令组竖线与首行的对齐。单条命令可用 `git log -S'exec-shell-body' -- inject/dream-skin/dream-skin.css` 定位。用 `git log -S'[class*="indented-"][class*="steps-"]' -- inject/dream-skin/dream-skin.css` 定位。活动卡片保留 Codex 原生状态文字的透明度变化，避免切换时叠字。首页项目选择保留原生点状下划线并跟随强调色。单张推荐卡按内容紧凑展示，推荐列表保留原生行高和皮肤半透明底色。Build 46709 的普通推荐行沿用设备栏的左右缩进，只收窄背景的上下边缘。合并时核对两条推荐的背景分隔、原生图标位置和关闭按钮点击区域。用 `git log -S'--ds-suggestion-inset' -- inject/dream-skin/dream-skin.css` 定位。默认副文案随界面语言显示。每套皮肤可独立修改首页标题，保存后同步到已连接的 Codex，恢复默认使用主题名称。菜单、下拉框、提示、弹窗、悬浮预览、选区工具栏、批注框和通知共用浮层的不透明度和模糊。选区批注输入框在入场动画结束后释放透明合成层，让浮层模糊可以采样壁纸。设置应用在实际绘制底色的节点，避免定位层移动或多层底色叠加。侧栏选中配色由会话行绘制，表格操作组的底色随按钮显隐。合并时保留本地主题状态、网页与 Launcher IPC 的隔离、同一连接下的应用和清理。[注入器](runtime/src/injector.rs) 在停止服务或退出 Panel 时只断开连接，已加载的皮肤保留到文档重载。合并时区分断开连接和主动暂停，隔离验证同页重连不重复注入、换肤释放旧资源、手动暂停恢复原有外观。代码见 `launcher/src/DreamSkin.tsx`、`src-tauri/src/dream_skin.rs`、`src-tauri/src/dream_skin/import.rs`、`runtime/src/injector/dream_skin.rs` 和 `inject/dream-skin/`。保留固定上游提交 `6fc42df48a6a5365011f55cc349e20c038e56d1d` 的 MIT 授权及 Gothic Void Crusade 背景图署名。隔离验证皮肤标签、导入与切换、透明度、暂停和重连，以及原生网页容器的导航与社区包路径。使用说明见中英文 README、`docs/fork-capabilities.md#dream-skin` 和中文 `CHANGELOG.md`。提交后可用 `git log -S'dream_skin_state' -- launcher/src/DreamSkin.tsx` 定位。上游提供等价能力后重新评估。

macOS 文件预览的「打开」按钮在 Finder 图标请求失败时，使用已安装 Codex 资源包中的同一 PNG。Rust Runtime 读取资源，`inject/codex-panel.user.js` 在该按钮的图片加载失败时替换。原生资源路径稳定返回完整图片后可移除。

- 会话命名（本次变更，长期保留）：Jira 规划／重新规划统一为“Jira ID · 阶段 · 任务标题”，普通新建任务会话使用“任务 ID · 任务标题”。`web/src/App.tsx` 生成原生请求，`server/app.mjs` 与 `web/src/components/TaskDetail.tsx` 保持规划记录及显示一致；`inject/codex-panel.user.js` 的发送确认不依赖侧栏条目，由 host 核验实际会话、目录和任务文本，`runtime/src/injector/bridge.rs` 命名后回读确认。不批量改写已有标题。验证：`test/inject-composer-preparation.test.mjs`、`test/inject.test.mjs`、`test/board-interactions.test.mjs`；用户文档：中英文 README 与 `docs/fork-capabilities.md`。合并时保留阶段、ID、标题及 host 确认边界；仅维护者改变命名规则时调整。来源定位：`160d1584`。

- 原生预填成功后的误报修复（本次变更，等待上游吸收）：`waitForPreparedComposer` 只选择可见输入框；本地路径在预填前定位并记录待发送关联，Skill 和正文由输入框控制器解析并回读，成功后不再要求草稿留在输入框。发送监听先于预填，关联确认等待准备结束，已有会话保留 `previousTurnId`；预填失败清理待关联并保留真实错误。代码：`inject/codex-panel.user.js`；针对性验证：`test/inject-composer-preparation.test.mjs`、`test/inject.test.mjs`、`test/injector-composer-prefill.test.mjs`。用户说明：中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#link-jira-requirements-to-repository-issues`。来源定位：`git log -S'prefillTaskComposer' -- inject/codex-panel.user.js`。合并保留先监听发送、后确认实际会话的顺序；上游等价处理可见输入框与立即发送后移除。

- 原生对话预填诊断（维护用途）。对照 `runtime/src/injector/bridge.rs` 的 `read_task_turn` 和 `inject/codex-panel.user.js` 的 `fillTaskDraft`，区分上一轮读取、内存解析和输入框写入后的回读。日志不得记录提示词、消息正文、凭据或 Skill 路径。验证见 `test/injector.test.mjs` 和 `test/injector-composer-prefill.test.mjs`。旧版诊断来源为 `f19c80ba`。

- 输入框重建与草稿恢复后的会话命名（本次修复，等待上游吸收）：`markPendingThreadAssociationSubmitted` 从实际 Enter 目标或发送按钮所属输入框重新定位节点；节点变化或恢复状态没有 DOM 引用时，先核对完整议题编号，避免将其他议题或编号前缀相同的草稿误关联，再记录发送。沿用 host 对会话、工作区与首条消息的确认、命名及回读，不增加自动发送。代码 `inject/codex-panel.user.js`；`test/inject-composer-preparation.test.mjs` 覆盖节点替换、未发送状态恢复、Enter/点击和不同议题，`test/inject.test.mjs` 保留原有发送边界。隔离 Chrome 验证四种节点替换/恢复与发送组合，经真实确认函数完成一次命名并回读；原生 RPC 使用本地替身，已安装 App 和真实消息未操作。用户说明同步中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#link-jira-requirements-to-repository-issues`。来源定位 `git log -S'event.target?.closest?.(selector)' -- inject/codex-panel.user.js`；上游提供等价恢复后移除。

### 全局可定制 AI 工作流

飞书文档读取（本次变更，沿用本节长期保留契约）：Manage Panel 对关联的 Docx/Wiki 正文优先使用 `lark-doc` 与 `lark-cli docs +fetch --as user`，复用已有授权直接读取。缺少或过期授权、scope 不足时，先读当前 `lark-shared` 的身份权限说明，告知原因并询问能否授权；同意后按最小 scope 分步授权并重试，区分应用 scope、文档访问权和用户授权。不得默认申请全部权限、切换身份或自动转浏览器；浏览器回退必须由用户明确选择，已有明确授权可复用。规则源：`skills/manage-panel/SKILL.md`；用户说明：中英文 README 与 `docs/fork-capabilities.md#configurable-ai-workflows`；发布记录：中文 `CHANGELOG.md` 的“未发布”节。验证：`node --test test/manage-panel-skill.test.mjs`，并对照当前 Lark 命令和技能核对读取、授权失败及浏览器选择路径；这不代表真实账号授权或 Agent 后续执行已验证。定位：`git log -S'Read linked Feishu/Lark documents' -- skills/manage-panel/SKILL.md`。合并时保留上述入口与授权边界；上游提供等价规则后再吸收。

- 原生导航历史（本次变更）：Panel 在 Codex MemoryRouter 中以同路径、独立 state 标记创建历史记录；返回和前进统一控制原生页面与 Panel 的显示。删除按钮标题、命令菜单、通知及会话变更关闭分支，不包装 window.history。连接通过 React 祖先 props 找到 navigator，只观察 push/replace/go，不占用 React 唯一 listen，卸载恢复原方法。沿用原生嵌入能力生命周期及用户文档；定位：`git log -S'PANEL_ROUTE_STATE' -- inject/codex-panel.user.js`。
原规划会话执行状态衔接（本次修复）：普通任务与 Jira 规划均可在用户明确要求后沿用当前会话；Jira 先解析已发布的仓库执行 Issue，缺少绑定时显式绑定后重读；明确授权在当前会话接手时按下述显式替换契约转交，保留目标仓库的开发上下文规则；仅批准 Spec 或发布任务不启动执行。规划与执行固定规则及 Manage Panel 明确要求，用户授权实现后、编辑前，用最新版本和原完整会话绑定执行 `issue move --status in_progress`，验证后进入 `in_review`；不依赖再次点击 Panel，不从任意会话消息推断执行。已有对话须重读更新后的 Skill 或执行配置。沿用本节生命周期及用户文档。代码：`shared/workflow-prompts.json`、`skills/manage-panel/SKILL.md`；验证：`node --test test/task-planning-api.test.mjs`；定位：`git log -S'Continue from planning into execution' -- skills/manage-panel/SKILL.md`。合并时保留固定规则不受自定义模板替换及原会话绑定、Spec、子任务范围约束。

原 Jira 规划会话绑定（等待上游吸收）。当前发布的执行 Issue 属于本地原规划会话登记的仓库时，Rust `bind-thread` 按指定会话 ID 调用 Codex 的 `thread/read`，该路径独立于侧栏快照及旧会话归属表。原生项目 ID 映射到登记的项目。未分组的会话必须处于登记的规划工作区。绑定仍走原有版本与冲突检查，开始执行仍由 Agent 写入。代码见 `runtime/src/server/session.rs`，定向验证见 `runtime/tests/injector_smoke.rs`。用户说明见中英文 README、[能力索引](docs/fork-capabilities.md#configurable-ai-workflows)和中文 `CHANGELOG.md`。来源可用 `git log -S'published_planning_binding' -- runtime/src/server/session.rs` 定位。上游支持等价身份解析后可移除。

按需阶段读取（本次变更）：手动准备、原生自动派发及内嵌队列都使用 Manage Panel 入口，不提前附加实现/审核 Skill 或模板。Agent 读取需求后通过现有 `panelctl workflow get STAGE --project PROJECT_ID --json` 获取适用阶段的当前配置，再按序读取 `skills[].path`。纯调研（包括保存报告）核实依据后交付，跳过代码阶段；代码改动或明确代码审核请求才进入审核。`in_review` 不是已运行代码审核的证明。适用条件固定在 `shared/workflow-prompts.json`，不新增任务类型、数据库字段或调度器；模型遵循情况需真实任务验证，接口测试不能证明。验证：`test/workflow-settings.test.mjs` 覆盖只附加入口、准备后更新配置、CLI 返回路径/提示词/适用条件及缺失回退；来源定位：`git log -S'Select applicable workflow stages' -- skills/manage-panel/SKILL.md`。合并时保留按需读取与授权边界，上游等价吸收后移除此补充。

通用规划与 Spec（本次变更，沿用长期保留的工作流契约）：普通主任务与 Jira 都可规划和拆分，不能按 Jira 关联隐藏规划能力。普通任务通过 `prepare-planning` 只读准备草稿，手动发送只绑定会话、不修改执行状态；Spec 独立保存在 `task_plans`，不替换任务描述或绑定，保存使用版本检查。`issue planning get/save` 统一读取与保存，实际 Jira 来源委托原有 Jira plan；普通关联执行 Issue 仍有自己的 Spec。普通拆分复用 `issue create`、`parent`、`blocks/blocked_by`，确认后创建同项目 backlog 子任务，保留已有子任务；不引入第二套发布器。后续授权实现复用同一会话并读取 Spec，Jira 才额外检查关联仓库、生命周期和发布 manifest。代码：`server/database.mjs`、`server/app.mjs`、`cli/panelctl.mjs`、`web/src/components/TaskDetail.tsx`、`web/src/App.tsx`、`inject/codex-panel.user.js`、`skills/manage-panel/SKILL.md`；验证：`node --test test/task-planning.test.mjs test/task-planning-api.test.mjs test/inject.test.mjs`；文档：`README.md`、`README.zh-CN.md`、`docs/fork-capabilities.md#plan-ordinary-tasks-and-split-sub-issues`。来源定位：`git log -S'getTaskPlan' -- server/database.mjs`。合并时保护通用规划与 Jira 扩展的分离，上游等价吸收后移除此补充。

四个阶段支持完整的多行流程模板（每阶段最多 4000 字符）与有序 Skill；自定义模板替换默认步骤，留空使用 `shared/workflow-prompts.json` 中的默认模板，可单独恢复而不改变 Skill。唯一占位符 `{{skill_instructions}}` 由统一解析器填入所选 Skill 顺序或默认方式；移除该占位符即可自定义执行方式，所选 Skill 仍在适用阶段遵循。模板进入规划草稿、按需读取的执行/审核配置及两种交接入口；任务上下文与固定规则单独附带，页面可展开查看，固定规则与实际发送共用该 JSON 来源。CLI 返回适用条件 `appliesWhen`、已解析的 `prompt`、独立的 `rules` 及有序 Skill 路径。默认审核命令属于模板默认方式，不再额外写死到自定义指令中。验证复用 `test/workflow-settings.test.mjs`，覆盖保存重读与四阶段生成结果。

执行阶段的固定规则和 `skills/manage-panel/SKILL.md` 以交付和验收证据决定状态。可恢复的失败保持 `in_progress`，纠正后复验。确实无法推进才记录恢复条件并转 `blocked`。核对交付物且必需检查和审核通过后转 `in_review`。合并时用 `server/workflow-settings.mjs` 的 `resolveWorkflow` 检查默认和自定义步骤均附带上述规则。以 `git log -S'可恢复的失败保持' -- shared/workflow-prompts.json` 定位。

审核阶段的固定规则限定单独审核只读，修复、推送与对外评论分别核对授权。复用同一候选和范围的有效证据，汇总一次结论。合并时检查 `runtime/src/server/routes.rs` 对 `shared/workflow-prompts.json` 的模板替换及固定规则返回，保留 `runtime/src/server/ai.rs` 内嵌交接只输出摘要的约定。通过 `git log -S'单独请求审核时只读' -- shared/workflow-prompts.json` 定位。

工作流读取仅通过 `getSkillCatalog` 解析目标工作区 Skills，不查询模型或 Slash 命令；保留本地符号链接 Skill 与远端主机解析，避免模型输出过大导致规划配置返回 `INTERNAL_ERROR`。已有聊天目录仍可直接复用。代码：`server/ai-chat-catalog.mjs`、`server/ai-chat.mjs`、`server/workflow-settings.mjs`；验证：`node --test test/workflow-settings.test.mjs test/task-planning-api.test.mjs test/ai-chat-runner.test.mjs`，覆盖超大模型输出下 CLI 读取及远端 Skill 路径。当前变更来源定位：`git log -S'getSkillCatalog' -- server/ai-chat.mjs`。

技能搜索接受 ID 及带 `$` 前缀的引用，例如 `$shay-skills:review`。
工作流选择器按真实文件路径去重，优先带命名空间的 ID；已选别名在编辑器中映射并去重，保存后生效。目录仍保留原 ID 和调用路径，已有调用可继续解析。

- 生命周期：`长期保留`。目的：允许不同用户选择自己的 Skill，基础规划、执行、审核和交接不依赖 Fork 作者的个人技能。
- 行为不变量：Codex Panel App 的“偏好设置 → 工作流 → 配置工作流”打开占满右侧区域的独立编辑页，保留左侧导航。保存或返回后回到“工作流”标签的配置入口，未保存时返回会放弃本次修改。配置需要 Panel 服务处于运行状态，入口位于启动器偏好设置。配置为所有本地项目共用，四个阶段保存有顺序的 Skill ID；每阶段最多 20 个，执行与审核合计最多 20 个不同 ID。调用时按目标项目 catalog 解析实际路径；任一配置项缺失时整个阶段回到默认流程并提示，不执行残缺链。未配置时规划实际切换 Codex 原生 Plan 并保留未发送草稿，执行使用默认 Codex Agent，审核由 Agent 执行官方 `codex review --uncommitted` 或已提交改动的 `--base <development base SHA>`，交接使用内置脱敏临时文档。原生 Plan 确认后须退出该模式才可写 Spec 或发布。配置在进入适用阶段时读取，已有对话后续阶段也使用当前配置，不重跑已完成阶段或重绑已有会话，不按个人安装情况自动迁移。内置 `manage-panel`、`handoff-panel` 继续提供 Panel 集成；不改第三方 Skill。 专用页面使用受信任 `panel_browser_url` 与当前私有 runtime token，并附加 `view=workflow-settings&language=zh`；前端只加载编辑器，不初始化任务面板或其项目选择存储。
- 代码：`launcher/src/App.tsx`、`launcher/src/launcher.css`、`src-tauri/src/main.rs`、`web/src/main.tsx`、`server/workflow-settings.mjs`、`server/database.mjs`、`server/app.mjs`、`server/claim-queue.mjs`、`server/ai-chat.mjs`、`cli/panelctl.mjs`、`web/src/components/WorkflowSettingsDialog.tsx`、`web/src/App.tsx`、`inject/codex-panel.user.js`、`runtime/src/injector/bridge.rs`、`skills/manage-panel/SKILL.md`、`skills/handoff-panel/SKILL.md`。用户文档：`README.md`、`README.zh-CN.md`、`docs/fork-capabilities.md#configurable-ai-workflows`；发布记录：`CHANGELOG.md` 的“未发布”。
- 来源：当前改动，提交后用 `git log -S'getWorkflowSettings' -- server/database.mjs` 定位。合并时保留全局范围、按目标项目解析、有序 Skill 引用、缺失提示与实际原生 Plan；不得把普通 prompt 中的 `/plan` 或 `/review` 文本声称为模式切换。CLI 审核与 App 内联审核是不同入口。
- 移除条件：上游提供等价的全局阶段选择及默认流程后吸收；当前原生 composer 与 CLI 版本耦合仍需维护。
- 验证：仅在隔离数据和 fake catalog 下保存、重读及解析四阶段配置，检查缺失 Skill 的整阶段默认行为；在隔离 UI 中选择、排序、清空、保存后重新打开，核对未发送的 Plan 草稿与自定义 Skill 路径。

原生计划模式切换（等待上游吸收）。Build 42668 的快捷命令可能插入 Plan 技能。准备草稿时，`inject/codex-panel.user.js` 的 `selectNativeCollaborationMode` 等待当前输入框的模式控制器就绪，沿用原生启用回调并回读状态后再请求预填。保留手动发送。上游提供等价的显式模式选择后可移除。用 `git log -S'currentComposerFiber' -- inject/codex-panel.user.js` 定位。定向验证见 [草稿测试](test/inject-composer-preparation.test.mjs) 与隔离 Chromium 中的模拟输入框回放。[用户说明](docs/fork-capabilities.md#plan-ordinary-tasks-and-split-sub-issues) · [更新日志](CHANGELOG.md#未发布)

原生规划草稿的 Manage Panel 路径（本次修复，等待上游吸收）。macOS 安装器的用户级副本和包内副本位于不同路径。Rust `Config::native_manage_panel_skill_path` 优先解析已安装的用户级 `manage-panel/SKILL.md`，找不到时使用包内路径。规划准备 `planning::prepare_local`、手动与队列准备 `claims::{prepare_manual,reserve}` 以及 `GET /api/meta` 共用原生引用路径。本地任务的 [`fillTaskDraft`](inject/codex-panel.user.js) 沿用快捷短语的原生技能链接，不操作技能菜单。用 `parsePromptText` 在内存中核对技能名称、路径和正文，再用 `setPromptText` 一次填入空输入框并回读文档。已有草稿或附件时停止。CLI 的 Skill 文本入口使用包内路径。隔离的 `runtime/tests/http_contract.rs` 检查路径选择，[草稿测试](test/injector-composer-prefill.test.mjs)覆盖解析后只剩 `$` 或写入后丢失正文。用户入口为中英文 README、`docs/fork-capabilities.md#plan-ordinary-tasks-and-split-sub-issues` 和中文 `CHANGELOG.md`。路径来源见 `git log -S'native_manage_panel_skill_path' -- runtime/src/server/config.rs`，本次预填改动见 `git log -S'fillTaskDraft' -- inject/codex-panel.user.js`。合并时保留已安装 Skill 与原生引用路径一致、草稿手动发送的边界。上游具备等价路径解析后可移除。

普通规划与自动认领（本次修复，等待上游吸收）。`planning::prepare_local` 为「全局」中未归档、未绑定会话的普通本地议题返回 `projectless`，由原生新建入口预填未发送草稿。已有普通规划沿用保存的会话绑定或旧线程 ID。继续普通规划或手动执行时先读取最近轮次 ID，收到新一轮和真实工作区后再确认绑定。自动认领通过原生队列 API 领取、绑定或报告失败，桥接只发送对应 API 定义的字段。发送前分别核对原生 Skill 标签和草稿正文。合并时保留手动规划与自动认领各自的发送边界。上游实现等价路径后可移除。来源可用 `git log -S'__JSON_resolvedSkills__' -- runtime/src/injector/assets/start_conversation_0.js` 和 `git log -S'let projectless' -- runtime/src/server/planning.rs` 定位。[规划准备](runtime/src/server/planning.rs) · [原生桥接](runtime/src/injector/bridge.rs) · [HTTP 合约测试](runtime/tests/http_contract.rs) · [输入框测试](test/inject.test.mjs) · [用户说明](docs/fork-capabilities.md#plan-ordinary-tasks-and-split-sub-issues)

### 额度耗尽横幅显示偏好

- 额度提示按 React 当前生效组件的 `banner.banner_type` 识别，移除标题列表；限定已核实的账户与工作区额度耗尽类型，保留单模型限制、未知通知及无组件类型的通知。遍历止于下一个 DOM 祖先，避免匹配到外层其他横幅；通过 DOM 的 React props 选择当前 alternate。代码与验证：`inject/codex-panel.user.js`、`test/inject-usage-banner.test.mjs`；隔离浏览器验证实际 React 重渲染、标题与类型变化、开关恢复。沿用本节生命周期与用户文档。

切换会话新增横幅或原地更新文案时，在 MutationObserver 回调中立即同步隐藏，不等待页面延迟刷新。验证：`node --test test/inject-usage-banner.test.mjs`。

- 生命周期：`长期保留`。目的：允许用户收起 Codex 对话中的额度耗尽横幅。
- 行为不变量：启动器分为“运行概览”和“偏好设置”；前者展示服务状态与维护操作，后者使用常用、聊天、模型与高级、工作流四个标签。“聊天”中的“隐藏额度耗尽提示”默认关闭，保存到现有 `preferences.json`；通过受管 injector 心跳实时传递，关闭后恢复。仅匹配当前中英文 Codex 与工作额度耗尽横幅，其他额度及错误提示不变，不改变服务端限额，不修改官方 App。未识别的文案或结构保持显示。
- 代码：`launcher/src/App.tsx`、`launcher/src/launcher.css`、`src-tauri/src/main.rs`、`runtime/src/injector.rs`、`inject/codex-panel.user.js`。用户文档：`README.md`、`README.zh-CN.md`、`docs/fork-capabilities.md#exhausted-usage-banner-visibility`；发布记录：`CHANGELOG.md` 的“未发布”。
- 来源：当前改动，提交后用 `git log -S'hide_usage_banner' -- src-tauri/src/main.rs` 定位。合并时保留默认关闭、设置持久化、心跳传递和精确横幅匹配；上游提供等价开关时可吸收并移除此项。
- 验证：隔离启动器预览中切换开关，验证横幅隐藏与恢复、刷新后选择保留、其他提示仍显示；检查原生编译与 JavaScript 语法。未做正式环境自动化测试。

项目模型列表包含 `gpt-6-astra`（显示为 `6 Astra`），支持 `low/medium/high/xhigh/max/ultra`，该模型默认强度为 `low`。菜单与宿主请求校验共用 `shared/panel-automation-options.mjs`，类型同步于 `.d.mts`，验证见 `test/panel-automation.test.mjs`。沿用既有模型选项维护策略，不改变已保存选择或自动化默认模型；后续上游提供等价选项时吸收其实现。

### 持久化项目 Key 与稳定 Issue ID

- 生命周期：`等待上游吸收`
- 原始目的：让 Issue 编号来自项目级持久字段，而不是每次按项目名称临时推导，避免同名前缀项目共享编号序列。
- 行为不变量：每个项目保存一个由 1-32 位大写字母、数字或中间的单个连字符或点号组成、全局唯一的 Project Key；新 Issue 使用 `KEY-N`。Project Key 只能通过“项目文档”后的“项目设置”或既有右键快捷入口显式原子迁移；迁移同步修复该项目中仍使用历史前缀的本地 `PREFIX-N` Issue，保持任务 UUID、关系与会话关联不变，跨项目迁入的 Issue 保留原编号。同一 Key 的重复迁移也必须修复残留历史前缀。只读 Issue、Jira 规划、活动、评论、附件与树查询接受内部 UUID、Panel Issue ID 或唯一的 Jira Key；Jira Key 有歧义时必须返回冲突，不得猜测。旧项目升级优先保留首个合法历史前缀；冲突项目按项目创建顺序获得确定性的数字后缀。本地 SQLite、Cloud D1 和一次性 Cloud 数据迁移保持一致。
- 代码和测试路径：`shared/domain.mjs`、`server/database.mjs`、`server/app.mjs`、`cloud/src/index.mjs`、`cloud/migrations/0012_project_issue_key.sql`、`scripts/migrate-to-cloud.mjs`、`cli/panelctl.mjs`、`web/src/App.tsx`、`web/src/components/ProjectSettingsView.tsx`、`test/jira-planning.test.mjs`、`test/server.test.mjs`、`test/cloud-shared-worker.test.mjs` 和 `test/project-home.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：本次 Fork 改造；提交后可用 `git log -S'issue_key' -- server/database.mjs cloud/src/index.mjs` 定位。
- 合并指引：上游修改项目 schema、项目创建或 Issue identifier 分配时，保留持久且全局唯一的 Key、显式原子迁移、任务 UUID 与关联关系不变、本地与 Cloud 行为一致；不要恢复按项目名称即时推导。
- 移除条件：上游提供等价的项目级稳定 Key、冲突迁移和本地/Cloud 一致性后同步移除。
- 针对性验证：在隔离数据目录创建两个同前三字母项目并确认 Key 不同；确认重复显式 Key 返回 409、历史本地 identifier 被修复、跨项目迁入 identifier 保持不变，并分别使用 Panel Issue ID 与 Jira Key 读取同一关联任务；运行 `node --test test/jira-planning.test.mjs test/server.test.mjs test/cloud-shared-worker.test.mjs test/cloud-migration.test.mjs test/project-home.test.mjs`、`npm run typecheck` 和 `npm run build:web`。

### 使用 Codex Panel 产品与仓库名

- 生命周期：`长期保留`
- 原始目的：让浏览器标题、中英文仓库入口和 GitHub 仓库使用 Fork 项目名 `Codex Panel` / `codex-panel`，避免继续显示旧 Fork 名或上游通用名称。
- 行为不变量：`web/index.html`、中英文 README、Skill、CLI、环境变量、注入协议、本地存储、SQLite 和尚未部署的 Cloudflare 资源统一使用 `Codex Panel` / `panel` / `manage-panel` / `panelctl` / `CODEX_PANEL_*`，包括反向隧道使用 `CODEX_PANEL_TRUSTED_ORIGINS`，WSL 使用 `CODEX_PANEL_WSL_RUNTIME_FILE` 覆盖自动发现的 Windows runtime；Panel 自有的剪贴板 MIME 与 HTML data 属性使用 `panel` 命名，上游现有的 `taskboard://composer-reference` 持久化协议继续兼容。旧浏览器键、环境变量、自动任务名称及本仓库管理的旧链接必须自动迁移或兼容读取，不能因改名丢失本地状态。数据库只使用已完成改名的 `panel.sqlite`，不再保留旧数据库文件名迁移逻辑；用户级默认数据位置统一为固定支持目录，首次自包含安装只做一次在线快照且保留仓库源数据。
- 代码和测试路径：`web/index.html`、`package.json`、`package-lock.json`、`skills/manage-panel`、`cli/panelctl.mjs`、`server/index.mjs`、`server/app.mjs`、`shared/panel-paths.mjs`、`web/src/storageMigration.ts`、`web/src/components/InlineMediaComposer.tsx`、`integrations/deepseek-harness`、`scripts/install-macos-launcher.mjs`、`scripts/managed-install.mjs`、`scripts/panel-supervisor.mjs`、`runtime/src/injector/bridge.rs`、`scripts/verify-linux-packages.mjs`、`cloud/src/index.mjs`、`test/panel-supervisor.test.mjs` 和 `test/panel-naming.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md`、`docs/fork-capabilities.md` 和 `docs/cloud-collaboration.md`。
- 来源：Fork 初始定制及本次改名；可用 `git log -S'<title>Codex Panel</title>' -- web/index.html` 定位。
- 合并指引：合并上游 HTML、包清单、剪贴板或服务入口改动时保留 Panel 主命名、Panel 自有剪贴板标识和上述单向迁移边界，同时继续接受上游现有的 composer-reference 协议；旧名称不能重新成为其他新写入或用户文档的主入口。
- 移除条件：Fork 更名或停止作为独立产品维护时同步更新或移除。
- 针对性验证：运行 `npm run build:web`，确认 `dist/web/index.html` 包含 `<title>Codex Panel</title>`，并确认 GitHub 仓库与本地目录都使用 `codex-panel`。

### 看板式横向列表

- 生命周期：`等待上游吸收`
- 原始目的：让横向列表具备与议题看板一致的分栏和卡片信息层级，并避免 Jira 内部长标识挤压标题与元信息。
- 行为不变量：横向列表复用议题看板的状态色、流程箭头、列间距、列内滚动和卡片层级；Jira Issue 有外部 Key 时优先显示外部 Key，标题单独成行，元信息在卡片内换行。所有结构性样式必须限定在横向布局，竖向列表继续使用紧凑行。
- 代码和测试路径：`web/src/components/IssueListView.tsx`、`web/src/styles.css` 和 `test/board-interactions.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：`78d2000be19d1f5212bdab3a40fa85e7de78ea00` 及本次扩展；提交后可用 `git log -S'displayIdentifier' -- web/src/components/IssueListView.tsx` 定位本次变更。
- 合并指引：上游修改列表或看板样式时，保留横向列表与议题看板的视觉语义一致性、Jira 外部 Key 优先展示和竖向紧凑布局；避免用整文件覆盖破坏任一布局。
- 移除条件：上游横向列表提供等价的看板式分栏、Jira Key 层级和竖向布局隔离后同步移除。
- 针对性验证：运行 `npm run typecheck` 和 `npm run build:web`；在横向与竖向列表分别确认 Jira Key、卡片层级、状态列滚动和紧凑行，并在窄视口确认页面无横向溢出。

### 项目总结有限梯度重试

- 生命周期：`等待上游吸收`
- 原始目的：避免一次临时 Codex 失败让项目总结保持错误状态 24 小时，同时限制后台自动尝试次数。
- 行为不变量：项目总结生成失败后按 5、15、60 分钟依次等待并自动重试，第四次失败后停止自动重试；失败次数和最后尝试时间保存在 `project_summaries`，服务重启不能重置上限。失败状态始终保留手动重试入口，手动失败继续累计且不得重新开启无限自动重试；任意一次成功都会保存新总结并把失败次数归零。旧数据库中的错误记录迁移为第一次失败，已有总结、时间和错误文本不得丢失。
- 代码和测试路径：`server/project-summary.mjs`、`server/database.mjs`、`server/app.mjs`、`web/src/api.ts`、`web/src/components/DashboardView.tsx`、`web/src/components/DashboardView.css` 和 `test/project-summary.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：当前项目总结恢复修复；提交后可用 `git log -S'FAILURE_RETRY_DELAYS_MS' -- server/project-summary.mjs` 定位。
- 合并指引：上游修改 Dashboard 总结生成、轮询或 `project_summaries` schema 时，保留持久化的 5/15/60 分钟有限重试、第四次失败后的停止边界、独立手动重试和成功归零；不得恢复失败后统一等待 24 小时或无上限后台重试。
- 移除条件：上游提供等价的持久化有限梯度重试、手动恢复入口、成功归零和旧数据迁移后同步移除。
- 针对性验证：运行 `node --test test/project-summary.test.mjs`、`npm run typecheck` 和 `npm run build:web`；在隔离数据目录与 fake Codex 下确认第四次失败后不再自动生成，点击重试时显示 loading，成功后总结立即更新且按钮消失。

### Cloud 一次性迁移完整性

- 生命周期：`等待上游吸收`
- 原始目的：确保把现有本地 Panel 数据一次性迁移到 Cloudflare 时，不会在迁移成功的表象下丢失 Project README 内联图片或改变由 Issue mention 自动生成的关系语义。
- 行为不变量：Cloud 迁移包必须完整包含项目 README、`project_readme_attachments` 元数据、普通附件和 README 附件字节、任务开始日期，以及 `task_relations.origin`；两类附件都必须写入并校验 R2，D1 计数必须覆盖 README 附件。缺少这些数据的 v2 包必须要求用户重新导出，不能静默导入不完整数据。
- 代码和测试路径：`scripts/migrate-to-cloud.mjs`、`scripts/wrangler-cloud-adapter.mjs`、`test/cloud-migration.test.mjs`、`cloud/migrations/0010_project_readme_attachments.sql` 和 `cloud/migrations/0010_task_relation_origin.sql`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/cloud-collaboration.md`。
- 来源：本次上游合并后的完整性修复；提交后可用 `git log -S'project_readme_attachments' -- scripts/migrate-to-cloud.mjs` 定位。
- 合并指引：上游调整本地或 Cloud schema、迁移包版本、D1 导入或 R2 附件存储时，必须以当前生产 schema 的用户数据表和语义字段为清单核对迁移覆盖；不能只验证行数而忽略附件字节、关系来源或新表。
- 移除条件：上游迁移工具等价保留 Project README 附件、关系来源和对应完整性验证后同步删除。
- 针对性验证：运行 `node --test test/cloud-migration.test.mjs`，确认隔离的真实 D1/R2 模拟迁移后可以下载 Project README 图片，mention 关系仍为 `origin='mention'`，且 v2 包被明确拒绝。

### Tauri/Rust Codex Panel 桌面管理器

- 普通窗口尺寸记忆（长期保留）：`src-tauri/src/main.rs` 收到主窗口 Resized 后推迟保存，连续调整共用一个后台任务。macOS 事件可能携带上一次的尺寸。停止约 300 毫秒后，`remember_window_size` 在主线程读取窗口实际尺寸，按显示器比例换算逻辑宽高，再由后台通过 `update_preferences` 原子写入偏好。隐藏窗口和正常退出前也会回读尺寸。启动时恢复普通窗口尺寸，最大化、全屏和临时弹窗不覆盖尺寸。macOS 重装时，`scripts/install-macos-launcher.mjs` 的 `stopInstalledLauncher` 按可执行路径确认进程，向对应 PID 发出 AppKit 退出请求，由 `src-tauri/src/macos_exit.rs` 转入正常退出并保存尺寸，再清理残余服务。隔离 AppKit 窗口验证调整尺寸后直接调用安装脚本的退出函数，重开保留尺寸。字段 `windowSize` 默认缺省，旧配置保持兼容；测试 `launcher_window_size_round_trips_preferences` 使用隔离临时目录验证缩放、读写与旧偏好保留。来源定位 `git log -S'LauncherWindowSize' -- src-tauri/src/main.rs`；上游提供等价窗口尺寸恢复后可吸收。用户说明见中英文 README 与 `docs/fork-capabilities.md`。

- 菜单收起问题诊断（维护用途，定位后评估删除）：`src-tauri/src/menu_diagnostics.rs` 通过 AppKit 通知观察本进程菜单的开始/结束跟踪及原生动作发送，不替换 delegate 或关闭逻辑；日志带毫秒时间、PID、菜单对象标识。`main.rs` 记录菜单回调、异步操作、阻塞错误弹窗与菜单跟踪期间状态刷新的成对 span/耗时，启动记录版本与平台。前缀 `[menu-diagnostic]`，沿用现有日志路径，不记录任务内容、凭据或错误正文。验证：隔离 macOS `cargo check` 与原生通知投递/日志探针；真实无法收起问题仍待对方复现。

- 错误提示布局修复：`launcher/src/launcher.css` 的 `#errorNotice` 使用单行 Flex，正文可收缩换行，关闭按钮保持右侧。沿用本节生命周期和用户文档；合并时避免恢复 Radix Callout 将正文与按钮排在同列的默认网格。验证：隔离的模拟启动器浏览器检查短提示、窄窗口长提示及关闭操作；来源定位：`git log -S'#errorNotice' -- launcher/src/launcher.css`。

界面采用固定左侧导航：运行概览使用状态摘要、“服务与连接”及“功能与维护”两组卡片，上方三张等高连接卡片，下方两张紧凑横向维护卡片，使用纯图标按钮与悬停说明；会话菜单加载详情按需展开，窄窗口使用单列；偏好设置默认打开“常用”，可在标题下方切换“聊天”“模型与高级”和“工作流”；关于页集中展示应用版本、检查更新、安装与发布说明。打开面板的主操作位于运行概览的状态摘要下方，与服务维护操作保持同一内容区；内容区单独滚动，原有服务与保存契约保持不变。

- 偏好设置分类（等待上游吸收）。将常用设置集中显示，其他设置通过标题下方的分类标签访问。自动打开任务面板继续依赖自动连接，切换分类沿用既有偏好键、默认值和保存路径。从“工作流”标签点击“配置工作流”进入编辑器。保存或返回后重新显示该标签。代码位于 `launcher/src/App.tsx` 和 `launcher/src/launcher.css`。针对性验证使用 `launcher/src/App.spec.tsx` 检查设置与工作流返回，并在隔离窗口核对分类布局。中英文 README 的启动器介绍与 `docs/fork-capabilities.md#taurirust-desktop-manager` 记录用户入口。合并时保留分类和返回行为，上游具备等价交互后移除此条。

管理界面源码位于 `launcher/`，使用 React 与 `@radix-ui/themes` 3.3，工作流编辑器使用相同控件库；不再维护手写 `src-tauri/ui/index.html`。`npm run build:launcher` 通过 `launcher/vite.config.ts` 生成 `dist/launcher`，Tauri 的 `frontendDist` 指向 `../dist/launcher`；`app:prepare` 先构建 Web 和 launcher 再打包 runtime。保留既有 Tauri command/event 契约及 Rust 进程管理，`src-tauri/ui/` 的 PNG 图标仍供 Rust `include_bytes!` 和 Vite public 资源使用。当前 UI 迁移可用 `git log -S'@radix-ui/themes' -- launcher/src/App.tsx` 定位；验证使用 launcher TypeScript 检查与 `npm run build:launcher`，实际 App 安装仍需单独授权。

- 生命周期：`长期保留`
- 原始目的：以跟随上游维护的 Tauri/Rust 桌面基础承载 `/Applications/Codex Panel.app`，同时保留 Fork 的 Panel、Jira、Skills、`panelctl`、固定数据目录和 Codex 内嵌能力，不再维护独立 Swift 产品路径。
- macOS 安装与迁移（本次变更，长期保留）。本地安装和「关于 → 版本更新 → 安装并重启」统一使用 `/Applications/Codex Panel.app`。[共享安装逻辑](src-tauri/src/macos_install.rs) 负责替换、注册系统副本，更新指向受管旧副本的登录启动路径并保留其他启动参数，最后清理用户目录的受管旧版。无写入权限时保留用户副本。以 `git log --diff-filter=A -- src-tauri/src/macos_install.rs` 定位。
- [本地安装器](scripts/install-macos-launcher.mjs) 负责构建与签名，通过已验签启动器的 `--install-local` 调用共享安装逻辑。[Run](.codex/environments/environment.toml) 与手动 `open` 均指向系统路径。本地安装和启动迁移共用 `initialize_data`。固定目录没有 `panel.sqlite` 时优先迁移用户版数据库及附件，再检查系统版。仅本地安装且目标为空时再检查仓库 `.data`。数据迁移冲突时保留旧包并中止启动，避免服务创建空库。保留对受管 `~/Applications/Codex.app` 引导器的清理，不覆盖未受管应用，不改动官方 Codex。固定数据目录与 `~/.local/bin/panelctl` 路径不变。合并时对照 [安装路径检查](test/panel-naming.test.mjs)，在隔离目录核对首装、旧副本迁移、两处重复和同名非受管应用。以 `git log -G'open .*Applications/Codex Panel.app' -- .codex/environments/environment.toml` 定位。上游具备等价迁移并通过验证后再评估移除。
- 行为不变量：macOS 上显式 `npm run codex:install` 和用户确认的应用内更新共用系统安装路径。`npm ci` 不得写入用户应用或全局集成。产品名和 bundle id 固定为 `Codex Panel` 与 `com.shay.codex-panel`；SwiftPM 源码和构建脚本不再是产品路径。macOS 保留 Tauri 默认应用菜单及原生 Edit 菜单，通过 AppKit 的 copy:/paste:/cut:/selectAll: 分发到当前输入框，支持 Cmd+C/V/X/A 和撤销/重做；不得再次关闭默认菜单导致 WKWebView 编辑快捷键失效。Tauri App 常驻菜单栏，提供运行状态、内嵌 Panel、根据服务进程状态切换的同一个启动/停止项、独立的重启服务、浏览器、日志、数据目录、开机自启动，以及默认开启的“启动时连接 Codex”和“连接后自动打开 Panel”；重启和浏览器项只在服务运行时启用。管理窗口必须用一个紧凑的顶部控制面组合当前状态、Panel 主操作、同一个启动/停止按钮、独立重启、浏览器入口，以及 Panel 服务、Codex 连接与内嵌面板状态，不得再重复单独的服务控制区；Codex 连接与 Panel 页面实际可见必须分开判断，打开请求在 renderer 切换期间保持排队，只有 injector 重新读取状态并确认 `pageVisible=true` 后才能完成；异步操作按钮必须至少显示 300ms loading，再短暂保留清晰的成功或失败状态，服务启动、停止和重启必须在阻塞线程池执行，不能冻结 WebView 或使 loading 无法绘制；浏览器入口只接受启动器写入的私有回环 URL，并必须保留其中的实例 token 路径，不能降级为裸 origin；旧管理器已有的位置操作、启动偏好依赖关系、可见的更新结果与 Release 入口，以及可展开的运行详情保留在下方。管理窗口和 macOS 应用/Dock 图标使用同一套带 `PANEL` 角标的官方 Codex 明暗资源，并随系统主题切换。bundle 必须携带 Rust launcher、原生 `codex-panel-runtime`、`panelctl` 和两个 Panel Skills；数据始终保存在 `~/Library/Application Support/Codex Panel/data`。安装器只能覆盖带 Codex Panel marker 的 App；从旧 Swift App 升级时，必须先通过私有 descriptor、启动 token 和精确命令验证并停止旧 injector，再停止旧 bundle 内精确匹配的 Panel server，不能遗留执行已删除路径的 PPID 1 进程。启动前必须验证当前 Codex Panel App 签名和打包 runtime，按 `Identifier=com.openai.codex`、`Identifier=codex` 和 `TeamIdentifier=2DC432GLL2` 校验官方 App 与内置 CLI，拒绝符号链接，并移除 Node、shell 与动态加载器注入变量；Windows 环境变量名必须按不区分大小写的语义过滤。Windows 的 Authenticode 签名可选：配置 `CODEX_PANEL_WINDOWS_CERTIFICATE_THUMBPRINT` 和证书时生成签名 NSIS，并在 launcher 启动 runtime 前验证自身签名者；未配置时可构建和使用未签名 NSIS，畸形配置不得静默降级。两种模式都用编译进 launcher 的 SHA-256 清单验证 `codex-panel-runtime.exe`、Panel 资源、`panelctl` 和 Skills，拒绝篡改或未列出的 runtime 文件。Panel 监听器由 Rust 预占并仅绑定回环地址，服务使用私有实例 token 和 secret；macOS injector 使用权限仅限当前用户的 v2 descriptor 与 token-authenticated Unix socket，Windows 必须保留供 `panelctl` 发现服务的 runtime descriptor，但 open/status/stop 只使用启动器持有的子进程控制管道，不得尝试创建 Unix socket。Tauri 必须持有 injector 进程组，只有 renderer 的当前 source hash、启动 token、挂载点和新鲜心跳全部匹配时才显示运行正常。macOS TCP 路径必须以 `--attach-existing` 发现并复用当前 Codex 的真实 CDP 端口，包括旧 Swift 迁移现场；没有可用 CDP 时才通过 LaunchServices 用随机回环端口启动官方 App。Windows 必须通过系统包激活 API 启动 Store Codex，并使用同样受限的随机回环 TCP CDP，不能直接执行受保护的 `ChatGPT.exe`。已经无 CDP 运行的 Codex 仍需完全退出后重试。停止或退出只终止 Tauri 拥有的 injector 和 Panel server，不退出官方 ChatGPT/Codex，也不修改 `ChatGPT.app` 或 `app.asar`。意外退出按 2、5、15 秒恢复，60 秒内第四次失败后停止。Panel 启动读取持久化缓存，常驻时到期后台复查。成功结果缓存 24 小时，临时失败缓存 5 分钟，API 限流缓存到 GitHub 返回的重置时间。手动检查可绕过成功缓存，所有更新入口仍遵守有效限流缓存。优先使用 Panel 登录的 GitHub 账号，无 Panel 账号时沿用本机已认证 `gh` CLI，再使用匿名 GitHub API，Panel token 失效明确要求重新登录而非静默匿名回退，并区分额度耗尽、网络失败、暂无 Release、当前版本和可用更新。只接受 `shay-wong/codex-panel` 下规范化 `vX.Y.Z-fork` 标签和精确 Release URL，下载与验签使用 Tauri updater，更新元数据和包固定到所选 Fork 标签；安装前须用户确认，只停止自有服务，失败恢复服务。构建缺少 Fork 更新公钥时禁止安装；Windows 使用带 Tauri 更新签名的 NSIS 安装器支持应用内更新，Authenticode 可选。macOS 签名优先级为 `CODEX_PANEL_CODESIGN_IDENTITY`（允许 `-`）、`APPLE_SIGNING_IDENTITY`、可复用的匹配本机证书、最后 ad-hoc；发布前必须运行 bundle preflight 校验 App 与 Rust 运行时的签名和资源完整性。非 macOS 环境应成功跳过 macOS App 安装。
- 打包依赖不变量：Tauri App 必须从实际打包的运行时代码自动发现并携带其直接导入的全部生产依赖；macOS、Linux 和 Windows 包验证必须在发布前检查这些依赖存在，不能依赖人工同步白名单，也不能让源码测试通过但安装态服务因 `ERR_MODULE_NOT_FOUND` 退出。
- Codex Skill mention 不变量：Panel 通过 Codex 原生 composer 创建 Skill mention 后，必须同时按 Skill 名称（允许 Codex 返回命名空间前缀）和规范化真实路径确认身份；用户 Skills 通过符号链接安装时，不能因为 catalog 的别名/链接路径与 composer 的命名空间 ID/真实路径不同而误报创建超时。
- Codex Skill mention 时序不变量：Codex 已接受 Skill 选择但异步渲染 mention 时，Panel 必须等待 mention 在 composer 中稳定落地后再继续；外层 host 请求预算必须覆盖该等待，不能先报错并留下半完成输入框。
- Panel 服务端口不变量：launcher-owned listener 优先绑定 `127.0.0.1:47823`，端口被占用时回退到随机回环端口；Codex CDP 始终使用独立的随机端口。
- Panel 只读请求不变量：Web 客户端只对网络层失败的 `GET` 和 `HEAD` 请求按 150、350 毫秒有限重试；取消请求和写请求不得重放，耗尽重试后必须说明服务暂时不可用，不能把单次瞬时失败直接表述成服务已停止。
- Codex host bridge 不变量：Panel 页面已经显示但 renderer host bridge 的首个 heartbeat 尚未到达时，原生 Codex 操作必须等待最多 4 秒，不能立即误报启动器未运行；host 同时接受旧版单 Skill 字段和当前 `skills[]`，App Server 请求不得错误绑定 iframe execution context。
- Windows 上的 Panel 生命周期中断使用由 runtime 路径和启动 token 派生、并再次校验启动 token 的 named pipe；它只承载需要响应的 native Codex turn 中断，不替代 Tauri 持有的 open/status/stop 子进程控制管道。
- CI 触发约束：main push 在 Ubuntu 执行 npm ci、npm run typecheck（Web/Launcher TypeScript 静态类型检查）及 npm test（Node 与组件测试），不运行前端构建或 Rust 编译，不查询或上传 PR 检查复用证据。PR 继续运行完整普通 Check，并按合并树第一父提交的文件变更选择三平台 cargo check --locked --all-targets；纯 Web/文档跳过原生检查，未知范围保留，手动 workflow_dispatch 运行全部检查。普通 Check 不生成安装包；原生检查临时关闭 bundle 资源和 externalBin，并生成空完整性清单与最小 HTML。正式 tag 发布使用真实资源、校验、打包签名及上传；运行包下载每次含正文最多 120 秒、最多 3 次。代码 `.github/workflows/check.yml`、`scripts/prepare-rust-app.mjs`；验证 `test/check-workflow.test.mjs`、`test/native-runtime-package.test.mjs`。内部 CI 能力，不记入产品更新日志；来源定位 `git log -S'main-check:' -- .github/workflows/check.yml`。
- 代码和测试路径：`src-tauri/Cargo.toml`、`src-tauri/tauri.conf.json`、`src-tauri/Entitlements.plist`、`src-tauri/release.json`、`src-tauri/src/main.rs`、`src-tauri/icons`、`launcher/src/App.tsx`、`.codex/environments/environment.toml`、`.github/workflows/check.yml`、`cli/panelctl.mjs`、`scripts/prepare-rust-app.mjs`、`scripts/preflight-macos-app.mjs`、`scripts/verify-packaged-taskctl.mjs`、`scripts/install-macos-launcher.mjs`、`scripts/codex-injector-control.mjs`、`runtime/src/injector.rs`、`runtime/src/injector/control.rs`、`server/app.mjs`、`web/src/api.ts`、`web/src/api.spec.ts`、`test/cli.test.mjs`、`test/launcher-ui.test.mjs`、`test/injector-control.test.mjs`、`test/injector.test.mjs`、`runtime/tests/injector_smoke.rs` 和 `package.json`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：上游 Tauri/Rust 桌面基础与本次 Fork 能力迁移；见 `1be8d58e`。
- 合并指引：上游调整 Tauri、安装器或 injector 时，优先采用上游桌面基础，同时保留 `Codex Panel` 名称、固定数据目录、Panel/Jira/Skills/`panelctl` 打包、官方签名校验、净化环境、launcher-owned loopback listener、token-authenticated control、真实 renderer 就绪、现有 TCP CDP 接管、有限恢复和 Fork 签名的确认安装。不得恢复 Swift 产品路径、上游签名公钥或上游更新源、`taskctl` 主命名、外部可写 runtime 执行、仅凭 HTTP/CDP 可达报告正常，或在升级后遗留旧 bundle 进程。
- 移除条件：Fork 不再提供桌面端 Codex 内嵌，或上游完整提供上述品牌、扩展打包、安全边界和迁移契约时同步删除对应 Fork 差异。
- 针对性验证：运行 `node --check scripts/install-macos-launcher.mjs`、`node --check scripts/preflight-macos-app.mjs`、`node --check scripts/prepare-rust-app.mjs`、`node --check scripts/build-windows-app.mjs` 和 `node --check scripts/verify-packaged-taskctl.mjs`、`node --test test/injector-control.test.mjs test/native-runtime-package.test.mjs`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo check --manifest-path src-tauri/Cargo.toml`、`npm run app:build:local` 和 `npm run codex:install`；再对完成最终签名的 `/Applications/Codex Panel.app` 运行 `npm run app:preflight -- "/Applications/Codex Panel.app"` 与 `npm run app:verify-packaged-panelctl -- "/Applications/Codex Panel.app"`。安装后确认主进程为 `codex-panel-launcher`，子进程为 `Contents/MacOS/codex-panel-runtime inject`，runtime descriptor 使用固定数据目录且实际 CDP 端口与当前 Codex 一致，control `status` 返回 `ready: true`，日志出现 `panelManagedReady:true`，旧 `CodexPanelLauncher`、旧 bundle injector 和旧 Panel server 均不存在。Windows 发布还需在 Windows 主机上验证无证书构建与配置证书构建：无证书可启动，畸形配置明确失败，配置证书时 NSIS 与 launcher 的 Authenticode 签名有效，并确认 Store Codex 通过系统包激活 API 使用随机回环 TCP CDP，篡改 `codex-panel-runtime.exe` 或 `app/inject/codex-panel.user.js` 后 launcher 拒绝启动 runtime。

### Fork 签名的应用内更新

并行打包与可选 Windows 签名（沿用本节生命周期）：`.github/workflows/release-macos.yml` 使用互不依赖的 `build-macos` 和 `build-windows`，macOS 编译后由 `package-macos` 独立打包；`release` 仅在 `package-macos` 和 `build-windows` 均成功时执行，六项资产全部通过校验后才发布。`scripts/merge-windows-updater.mjs` 仍允许单独创建 Windows 清单，但正式发布流程要求两个平台齐备。Windows 缺 Authenticode 证书可构建并启动，显式 unsigned 入口忽略残留证书配置；配置存在时继续严格验证，Tauri 更新签名和 runtime 完整性校验不降级。验证：`test/release-workflow.test.mjs`、`test/merge-windows-updater.test.mjs`、`test/build-windows-app.test.mjs`、`test/telegram-release-channel.test.mjs`。用户文档：中英文 README、中文 `CHANGELOG.md` 及 `docs/fork-capabilities.md#signed-in-app-updates`；来源定位：`git log -S'package-macos' -- .github/workflows/release-macos.yml`。合并时保留双平台发布门槛、资产完整性和两类签名的职责区别；上游等价实现后移除此补充。

#### Agent 发布配置与操作

- 发布规范和 Actions 配置集中在本节；用户文档只说明下载、安装、更新及其限制，不承载 Agent 授权规则或维护操作。
- 发布校验只核对资产集合、上传状态及签名，不限制显示或上传顺序；DMG 使用正常文件名，不添加排序前缀。
- 首次生成并安全备份 Tauri 更新密钥（`npm run tauri -- signer generate --help`）；后续版本沿用同一密钥，私钥不得入库。
- GitHub Actions 仓库 Variable `CODEX_PANEL_UPDATER_PUBLIC_KEY` 填公钥文件内容；Secret `TAURI_SIGNING_PRIVATE_KEY` 填私钥文件内容；可选 Secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` 填私钥密码。如需 Windows Authenticode 签名，配置 Secret `WINDOWS_CERTIFICATE_PFX_BASE64`、`WINDOWS_CERTIFICATE_PASSWORD` 和 Variable `CODEX_PANEL_WINDOWS_CERTIFICATE_THUMBPRINT`；全部未配置时生成未签名安装包，配置不完整则报错。公钥编译进 App，私钥仅用于更新包签名；缺少密钥时发布构建失败。
- 日常改动仅维护中文 `CHANGELOG.md` 的“未发布”。发布标签仍为版本来源，`scripts/prepare-fork-release.mjs` 自动同步构建目录的 7 个版本文件，保留 Cargo 注释与格式；发布说明按最近其他可达 Fork 标签去重提取该日志的中文条目。
- 发布成功后，`release-follow-up.yml` 的 `sync-version` job 从最新 main 检出，用同一脚本更新 package.json、package-lock.json、src-tauri/Cargo.toml、src-tauri/Cargo.lock、tauri.conf.json、runtime/Cargo.toml、runtime/Cargo.lock，同时按发布标签快照将中文 `CHANGELOG.md` 的已发布条目归档到版本标题下；历史积压按最早包含该条目的可达 Fork 标签归档，标签创建后 main 新增条目继续保留在未发布段。仅提交 7 个版本文件和单份 `CHANGELOG.md`，并以 GitHub Actions bot 自动提交回 main，提交包含 `[skip ci]`，不重复打包。各版本回写串行，旧发布重跑不降级，已一致不重复提交；并发 main 推进导致普通 push 拒绝时报告失败，不强推。使用工作流自带 GITHUB_TOKEN，不额外配置密钥；分支保护必须允许该回写，否则需维护者处理权限。
- 版本回写测试的子进程必须将 `GITHUB_ENV` 指向隔离临时文件，不能继承真实 Actions 环境输出路径；否则模拟版本会覆盖后续打包使用的产物名称。`test/prepare-fork-release.test.mjs` 核验模拟环境输出，并在带外层发布环境文件的隔离验证中确认外层内容不变。
- 该版本同步约定长期保留，不再要求手动版本提交；拉取包含自动回写提交的 main 后，本地编译和重装获得发布版本。发布标签和其源代码快照不改写；回写失败不撤销已发布资产。验证：版本准备测试、隔离 Git 仓库执行实际回写脚本、工作流语法检查。来源定位 `git log -S'sync-version:' -- .github/workflows/release-macos.yml`。
- 按 Git 授权规则推送产品提交和 `vX.Y.Z-fork` 标签，触发 Release macOS and Windows；保留 main 祖先检查、Tauri 签名验证与资产完整性检查。两个平台并行打包；统一发布任务要求 `package-macos` 和 `build-windows` 均成功，收集并验证全部六项资产后才发布，任一平台失败均不发布。
- 完成后核实标签目标、工作流结果、DMG，以及 `.app.tar.gz`、`.sig` 和 `latest.json`；在隔离环境验证安装，不覆盖用户已安装 App。上传失败可能留下 Draft Release，先核实失败原因和已有资产，不强制移动已发布标签。

#### 本地打包上传

在 macOS 的仓库目录运行一条命令，即可发布当前 Git 提交。

```bash
npm run package
```

新发布默认在已有最高 Fork 版本上递增补丁号。用 `npm run package -- 0.10.0-fork` 可以指定版本，参数开头的 `v` 可省略。脚本使用 `v0.10.0-fork` 作为 Git 标签。新版本须高于已正式发布的最高 Fork 版本。

首次配置使用仓库支持的 Node.js、Rustup 和完整 Xcode。用 `gh` 登录有权推送 `main` 和标签、读取 Actions 变量及写入 Release 的 GitHub 账号。脚本会读取仓库的更新公钥并为构建所用的 Rust 工具链安装两个 macOS 目标。

在 Git 忽略的仓库根目录 `.env` 中用 `TAURI_SIGNING_PRIVATE_KEY_PATH` 指向现有 Fork 更新签名私钥文件。加密私钥另用 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD_PATH` 指向口令文件。两项都接受绝对路径或相对仓库根目录的路径。

[打包脚本](scripts/package-release.mjs) 分别读取私钥和口令。每项优先使用环境变量中的非空值（`TAURI_SIGNING_PRIVATE_KEY` 或 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`），其次使用环境变量中的文件路径，最后使用仓库 `.env` 中的对应路径。终端预先加载其中一个或两个路径时，仍能读到配套的口令文件。

脚本给当前提交打上带 `Codex-Panel-Packaging: local` 附注的标签，并把标签和需要快进的 `main` 一并推送到 GitHub。标签触发 Actions 构建 Windows x64。脚本按标签和提交查找并等待该次运行的 `.exe` 与 `.sig`，沿用同一个 Build 号，在本机临时检出中编译 macOS 通用包。

验签通过后，`gh release create --draft` 在创建草稿时直接上传六项资产。已有草稿只补传缺失文件。若 GitHub 列表暂时查不到草稿或文件尚未列全，脚本只重试查询，累计等待最多 30 秒。核对草稿、标签和六项资产的大小及 SHA-256 后才发布，发布结果以 GitHub 返回的 Release 为准。[回归测试](test/upload-local-release.test.mjs)

本地和 Actions 共用 [macOS 更新包脚本](scripts/create-macos-updater.mjs)。Tauri 解压时去掉第一层路径，因此归档顶层只能有 `Codex Panel.app`。打包时禁用 AppleDouble 元数据并排除已有的 `._*` 文件。更新签名前用 `tar:!mac-ext` 解压，确保这些文件不会被 macOS 自动隐藏，再检查目录结构、应用签名和运行时。合并时保留这项验证，可用 `git log -S'tar:!mac-ext' -- scripts/create-macos-updater.mjs` 定位。

脚本会等待 `release-follow-up.yml` 回写版本和运行 TG 通知，显示对应 Actions 链接及作业状态。个人和频道消息 ID 记录在该次运行中。仍停在发布提交上的干净分支会自动快进到本次回写提交。

产物保存在 `.tmp/packages/<标签>-<后缀>/`。在原检出目录的同一提交上重跑同一条命令可以继续该标签的发布，已生成且校验通过的资产可直接用于补传。

接管已有标签的发布时，仍可显式传入标签以及 Windows 运行 ID、本地已签名的 Windows 安装器或待上传目录。

```bash
npm run package -- "$release_tag" --windows-run "$windows_run_id" --publish
npm run package -- "$release_tag" --upload-only /path/to/package-directory --publish
```

指定产物来源时，省略 `--publish` 会把资产留在 Release 草稿。有同版本的本地 Windows 安装器和相邻的 `.sig` 时，使用 `--windows-installer /path/to/setup.exe --build-number <编号>`。复用普通标签的 Actions 产物时，等 Actions 的发布作业结束或取消后再接管同一草稿。 [打包入口](scripts/package-release.mjs) · [Actions 运行查询](scripts/package-release-actions.mjs) · [上传脚本](scripts/upload-local-release.mjs) · [发布后工作流](.github/workflows/release-follow-up.yml)


- 本次发布流程：按用户确认采用免费 ad-hoc App 签名，不依赖 Developer ID 或 Apple 公证，保留 runtime 完整性校验与独立 Tauri 更新验签。`.github/workflows/release-macos.yml` 仅响应本 Fork 的 `v*-fork` 标签并核实版本、main 祖先关系；构建通用 App、验证打包 CLI、生成 DMG 与更新资产，资产上传完成后发布。公钥来自 Actions Variable，私钥来自 Secret。用户安装说明：中英文 README、`docs/fork-capabilities.md` 和更新日志；发布配置维护于本节；验证：`actionlint .github/workflows/release-macos.yml`、现有发布元数据和验签检查、实际 Actions 构建。来源定位：`git log -S'Ad-hoc sign and verify App' -- .github/workflows/release-macos.yml`。合并时不得恢复上游付费签名、公证和 Beta 版本前置条件；获得证书后按新的明确要求调整。

- 生命周期：`长期保留`。
- 原始目的：采用上游下载、验签、用户确认安装与重启流程，同时只更新 Fork 自身。
- 常驻复查与红点（本次变更，沿用本节生命周期）。[启动器](src-tauri/src/main.rs) 的 `start_automatic_update_checks` 在启动和缓存到期时复用 `offer_update`，无需连接 Codex。登录或退出 GitHub 会清除旧检查缓存，不立即触发检查或下载。复查中和临时失败时保留本次运行已发现的版本及已验签包的安装入口。[左侧「关于」](launcher/src/App.tsx) 按 `updateAvailable` 显示[红点](launcher/src/launcher.css)。合并时核对缓存到期、手动复查、限流与红点状态，保留自动下载偏好和安装确认。以 `git log -S'start_automatic_update_checks' -- src-tauri/src/main.rs` 定位。
- macOS 应用内更新继续由 [Tauri 启动器](src-tauri/src/main.rs) 验签、确认并原位安装。新版从 `~/Applications/Codex Panel.app` 启动并取得单实例锁后，调用[共享安装逻辑](src-tauri/src/macos_install.rs) 的 `migrate_on_startup` 自动迁移。系统副本版本更高时验签并启动它。同版采用刚启动的更新包，避免同版旧构建没有迁移逻辑。不比较本地 Build。系统副本成功启动后才更新登录项并清理用户目录中的受管副本。合并时用隔离应用目录核对旧路径升级、同版本优先刚启动的更新包、保留更高系统版本、无权限保留旧版及登录项参数不变。
- 行为不变量：版本发现继续使用 Fork Release 和规范 `vX.Y.Z-fork`；每个候选从精确 tag 下读取 `latest.json`，包地址属于相同 Fork Release。Tauri 插件验签成功前不得安装；官方构建使用仓库内 Fork 公钥，发布流水线可用 `CODEX_PANEL_UPDATER_PUBLIC_KEY` 覆盖，禁止使用上游公钥。自动检查可下载准备，但安装必须确认；下载或验签失败会移除安装动作并保留发布页入口；macOS 使用原生确认弹窗并置于前台，其他平台保留 Tauri 对话框。仅停止自有服务，失败尝试恢复，成功重启；Windows 使用带 Tauri 更新签名的 NSIS 安装器执行同一套应用内更新流程，Authenticode 可选。更新不迁移/覆盖用户数据目录。
- 代码及验证：`src-tauri/src/main.rs`、`src-tauri/src/update_dialog.rs`、`src-tauri/build.rs`、`src-tauri/Cargo.toml`、`launcher/src/App.tsx`、`launcher/src/launcher.css`、`scripts/create-macos-updater.mjs`、`scripts/release-metadata.mjs`、`scripts/verify-updater-signature.mjs`；`test/launcher-ui.test.mjs`、`test/release-metadata.test.mjs`、`test/updater-signature.test.mjs` 及 `cargo check --manifest-path src-tauri/Cargo.toml`。
- 用户文档：`README.md`、`README.zh-CN.md`、`docs/fork-capabilities.md#signed-in-app-updates`；来源为当前行为调整，可用 `git log -S'prepare_update' -- src-tauri/src/main.rs` 定位。
- 合并指引：沿用上游 updater 下载/验签/install API，保留 Fork 身份、公钥和下载链限定；不重写验证器到产品运行路径。发布脚本检测实际 macOS 架构，先验证 App 再签名归档、验证 updater 签名后生成元数据。资产顺序不作为发布条件；私钥只在发布环境中使用。
- 移除条件：停止 Fork 独立发布。验证需隔离签名样本和假宿主；真实更新验收必须使用 Fork 公钥构建的安装包和对应签名 Release，不能用生产安装自测。

### GitHub 更新登录（2026-11-24，长期保留）

- 目的与入口：「关于 → 版本更新 → GitHub 账号」默认未登录；用户点击登录后显示授权码，在 GitHub 官方授权页确认，成功显示 `@账号` 并可退出。不申请 OAuth scope，仅认证读取公开 release；公开 OAuth Client ID 随应用分发，不需要 client secret。
- 路径与不变量：`launcher/src/GitHubLogin.tsx` → Rust `github_auth_*` command → `github_auth.rs` → 系统凭据库。轮询遵守服务器 interval，`slow_down` 至少增加 5 秒，取消或离开页停止。access/refresh token 仅由 Rust 与 macOS Keychain、Windows Credential Manager、Linux Secret Service 持有，不写普通配置、localStorage 或日志，不带到 release 下载 URL。Linux 需安装 `secret-tool` 且服务已解锁；系统凭据库不可用不得降级明文。短期 access 过期可无 secret 刷新，刷新后整体替换 token pair。
- 更新边界：Panel 账号优先，无 Panel 账号时沿用本机已认证 `gh`，再使用匿名 API；Panel token 失效须明确重新登录，不静默匿名回退。未启用内置登录时不访问可选凭据库。`github-login-enabled` 只保存非敏感账号名，`status` 仅读该文件并返回 `enabled/login`，打开“关于”不读取令牌；旧空标记返回已启用但无账号名，界面显示“已保存 GitHub 登录”，实际 `access_token` 成功读取后在既有身份锁内补齐账号名。账号名回填失败不阻止原有凭据使用，登录及令牌刷新仍先写系统凭据再保存标记，退出沿用原删除路径；不改变签名或钥匙串 ACL。所有更新入口遵守有效限流缓存，手动可绕过成功缓存，登录/退出清旧缓存以便用户重查，不自动检查或下载；身份变更和缓存写入共用代次锁，旧身份请求不能写回限流缓存。现有 Fork 来源、公钥及验签要求不变。该优化用 `git log -S'store_login' -- src-tauri/src/github_auth.rs` 定位；定向自检覆盖仅状态查询零凭据读取、实际更新读取一次并回填及退出清理，真实系统授权仍单独验收。
- 代码与验证：`src-tauri/src/github_auth.rs`、`src-tauri/src/github_credentials.rs`、`src-tauri/src/main.rs`、`launcher/src/GitHubLogin.tsx`、`launcher/src/GitHubLogin.spec.tsx`；沿用 Rust updater 接线，无需改运行时打包脚本。TypeScript、UI 主路径、Rust 编译与 GitHub 定向测试通过；真实 OAuth 和各平台凭据库尚未执行，不视为实际验收。
- 用户说明：中英文 README、`docs/fork-capabilities.md#github-login-for-update-checks`；发布记录：`CHANGELOG.md` 的“未发布”日志。来源：本次变更，提交后用 `git log -S'GitHubAuth' -- src-tauri/src/github_auth.rs` 定位。合并保留凭据边界、认证优先级、限流和用户启动授权流程；上游提供等价安全登录与更新读取后评估移除。

### 自包含安装 Panel runtime、Skills 与 CLI

- 生命周期：`长期保留`
- 原始目的：让用户通过一个明确的集成安装命令得到不依赖 Git 仓库路径的可运行副本，无需手工复制 Skill 或执行 `npm link`；新的 Codex 任务可以直接调用 `$manage-panel` 和 `$handoff-panel`，并能从 shell 找到两者依赖的 `panelctl`。
- 行为不变量：`npm ci` 只安装项目依赖，不得调用集成安装器。显式 `npm run codex:install` 必须先构建最小生产 runtime 并原子复制到固定用户支持目录，再把 `manage-panel` 与 `handoff-panel` 作为真实受管副本安装到标准 `~/.agents/skills`，把真实受管 wrapper 安装到 `~/.local/bin/panelctl`，最后清理确认属于本项目的旧 `~/.codex/skills`、`taskctl` 和 Node-bin 软链接。runtime、Skills、CLI 和启动器均不得指回源仓库；重复安装只更新带 Panel 所有权标记的目标，其他软链接、真实文件和目录必须保留或拒绝覆盖。固定数据目录不存在时，按用户目录旧版、系统目录旧版、仓库的次序查找含 `panel.sqlite` 的数据目录，通过 SQLite 在线备份复制，保留仓库源数据。已有目标数据不得覆盖。`handoff-panel` 使用全局交接 Skill 选择或内置脱敏总结，不要求个人 `handoff`；不得复制或修改第三方 Skill。必须保留生成的临时文档，评论中的文档内容不得裁剪或重写，发布失败不得破坏交接文档。
- 代码和测试路径：`scripts/install-macos-launcher.mjs`、`scripts/managed-install.mjs`、`shared/panel-paths.mjs`、`package.json`、`skills/manage-panel/SKILL.md`、`skills/handoff-panel/SKILL.md`、`skills/handoff-panel/scripts/publish-handoff.mjs`、`test/handoff-panel-skill.test.mjs` 和 `cli/panelctl.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：本次 Fork 能力；可用 `git log -S'handoff-panel' -- scripts/install-macos-launcher.mjs skills/handoff-panel package.json` 定位。
- 合并指引：上游修改依赖或启动器安装时，保留“依赖安装不触发用户级写入”“runtime、两个 Panel Skills、CLI、启动器由显式同一入口安装”“安装副本不依赖仓库路径”“受管目标可原子刷新”“用户目标不覆盖”“第三方 `$handoff` 不修改”六个不变量，不能只保留启动器生成。
- 移除条件：上游提供等价的自包含 Panel runtime、Skills 与 CLI 安装能力，或 Fork 不再通过本地 Skill 管理及交接 Issue 时同步移除。
- 针对性验证：运行 `node --check scripts/install-macos-launcher.mjs`、`node --test test/handoff-panel-skill.test.mjs test/panel-naming.test.mjs`、`npm run app:build:local` 和 `npm run codex:install`；再对完成最终签名的 `/Applications/Codex Panel.app` 运行 `npm run app:preflight -- "/Applications/Codex Panel.app"` 与 `npm run app:verify-packaged-panelctl -- "/Applications/Codex Panel.app"`。确认包清单没有 `postinstall` 且仍保留 `codex:install`；首次安装不覆盖已有数据，重复安装只刷新受管 runtime、两个 Skills、`panelctl` 和带 marker 的 App，用户自有同名路径保持不变；最后确认 `codex-panel-launcher.json` 和安装结果都不含源仓库路径。

### 启动时等待 Codex renderer

- 受管 Codex 首次启动且调试端口未开放时，Rust 注入器使用启动器已有的等待提示，保留端口请求错误到运行日志。隔离验证覆盖端口稍后开放后自动连接及打开 Panel，也核对了异常响应和连接后断线的诊断。[连接轮询](runtime/src/injector.rs)
- 生命周期：`等待上游吸收`
- 原始目的：修复 Electron 已开放 CDP `/json/version`、但 `/json/list` 尚未出现主 Codex 页面，或头像浮层 renderer 先出现时，独立启动器报错且未完成嵌入的问题。
- 行为不变量：首次注入最多等待 30 秒，排除全局听写和头像浮层等辅助 renderer，并等待主 renderer 的 `app://` 文档进入 `complete` 后才执行一次 CSP-bypass reload，使 document-start 注入生效但不得中断 Codex 初始 bootstrap；后续驻留监控仍按原有节奏处理替换后的 renderer。
- 代码和测试路径：`runtime/src/injector.rs`、`runtime/src/injector/cdp.rs`、`runtime/tests/injector_smoke.rs`。
- 用户文档：`README.md` 和 `README.zh-CN.md` 的“Embed in Codex”/“嵌入 Codex”章节，以及 `docs/fork-capabilities.md`；两种入口都记录 30 秒等待行为。
- 来源：本次 Fork 修复；见 `f9530bef`。
- 合并指引：若上游重构启动器，必须保留“CDP 就绪不等于主 renderer 就绪”“辅助 renderer 不能作为注入目标”以及“首次 reload 必须晚于官方 bootstrap 完成”的不变量，并用辅助窗口先出现、主窗口延迟出现和主文档先 loading 后 complete 的检查验证。
- 移除条件：上游实现等价的主 renderer 等待和辅助窗口过滤逻辑，并包含能覆盖该启动顺序的回归测试。
- 针对性验证采用 `target_scope_and_loopback_boundaries` 和 `injector_startup_waits_for_navigation_and_allows_private_frame_scripts`。隔离环境首次嵌入单独核对主窗口挂载。

### 在 Panel 与 Codex 原生页面之间切换

- Build 40556 的自定义菜单引用了旧版快捷方式组件，缺少 `data-sidebar-primary-navigation`。[适配器](runtime/src/injector/adapters.rs) 仅在资源完整且没有可用的原生列表时沿用 [ensureEntry](inject/codex-panel.user.js)。[启动器状态](runtime/src/injector.rs) 通过 `entryMounted` 确认按钮已挂载。原生列表适配成功时仍检查 `sidebarEntryRegistered`，模块缺失或改写失败仍报错。合并时用 `git log -S'uses_panel_entry' -- runtime/src/injector.rs` 定位，核对[隔离注入测试](runtime/tests/injector_smoke.rs)和[入口点击测试](test/codex-sidebar-mount.test.mjs)。上游统一入口检测后可移除。见[功能说明](docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations)。
- 生命周期：`等待上游吸收`
- 原始目的：修复 Codex 会话页的主内容 frame 覆盖原生标题栏时，Panel 入口变为选中但页面没有挂载，以及 Panel 激活后通过全局命令菜单、活动视图或通知无法返回原生目的地的问题。
- 行为不变量：主内容 frame 只要覆盖大部分 viewport 就可以作为挂载锚点，不得因其顶部位于原生标题栏上方而拒绝；会话页、Plugins 和 Sites 均能直接切换到 Panel。再次点击 Panel 入口时，URL 中的 `project` 参数优先；没有该参数时恢复上次选择的任意项目，包括“所有项目”。Panel 与原生目的地共享 MemoryRouter 历史；Back 返回原页面，Forward 恢复面板，从面板导航到原生目的地后可以返回面板。不再依赖语言或点击入口；非导航操作与相同 location 的刷新保持显示状态。历史随当前 renderer 存活，不跨重载持久化。
- 新版原生快捷方式由 `runtime/src/injector/features.rs` 将 `builtin:codex-panel` 注册到侧栏的 `availableDestinations`。默认排在第一个快捷方式位置，个人 Dot 可见时排在它后面。在没有 Space 的侧栏也可通过「更多 → 自定义侧边栏」排序或将入口移到「更多」。缺少原生注册入口的布局沿用已有入口。`inject/codex-panel.user.js` 同步选中态，打开任务面板时隐藏原页面的侧栏高亮，并收起代码审查等页面的 `data-app-shell-leading-sidebar`，保留主导航。关闭后随原生路由恢复。原生快捷方式通过隔离模块复放验证，辅助栏宽度和输入内容恢复由 `test/inject-fullheight-regression.test.mjs` 在隔离浏览器验证。
- 代码和测试路径：`inject/codex-panel.user.js`、`web/src/App.tsx`、`test/inject.test.mjs`、`test/project-home.test.mjs`。
- 用户文档：`README.md` 和 `README.zh-CN.md` 的“Embed in Codex”/“嵌入 Codex”章节，以及 `docs/fork-capabilities.md`。
- 来源：本次 Fork 修复；可用 `git log -S'conversation content frames can host Panel' -- test/inject.test.mjs`、`git log -S'handleNativeDestinationCommand' -- inject/codex-panel.user.js` 和 `git log -S'closePanelForNativeThreadChange' -- inject/codex-panel.user.js` 定位。
- 合并指引：上游调整 Codex 主内容 DOM、React 或路由时，检查祖先 navigator 的 location/push/replace/go 契约；不替换 React 的单一 listen，不再退回标题匹配或 window.history 推断。主内容挂载仍以实际覆盖范围为准。
- 移除条件：上游提供等价的跨会话页和原生页面双向切换逻辑，并覆盖会话 frame 从 viewport 顶部开始、命令菜单鼠标与 Enter、活动通知、非导航命令和 History 状态同步场景。
- 针对性验证：运行 `node --test --test-name-pattern='conversation content frames|Panel participates' test/inject.test.mjs` 和 `node --test test/project-home.test.mjs`；选择“所有项目”，离开后再次点击 Panel 入口，确认没有 URL `project` 参数时恢复“所有项目”，显式 URL 参数仍覆盖记录。再通过全局命令菜单分别选择对话、插件和设置，确认原生目的地可见；打开活动视图并选择一条通知，确认通知目标可见；执行主题切换时 Panel 应保持打开。

### 内嵌 AI 对话关联议题

- 生命周期：`等待上游吸收`
- 原始目的：允许已有本地 AI 对话在创建后继续关联、改绑或取消关联 Issue，让 Issue 活动时间线直接显示和打开处理它的内嵌对话，并把讨论结论可靠交接给后续原生 Codex 任务。
- 窗口布局不变量：桌面端内嵌对话必须支持通过标题栏拖动、从上边和左边调整大小以及最大化或还原，并持久化普通窗口位置、尺寸和最大化状态；移动端保持全屏且不得覆盖桌面布局记录。对应路径为 `web/src/components/AiChat.tsx`、`web/src/styles.css` 和 `test/ai-chat-ui.test.mjs`；针对性验证应覆盖拖动、缩放、最大化、关闭重开、整页刷新和移动端全屏。
- 行为不变量：只允许把空闲对话关联到其原始项目中的活跃 Issue，运行中的对话不能改绑；打开关联菜单时必须按对话原始项目直接加载活跃 Issue，不得复用当前看板项目的任务数组。关联同时持久化 Issue ID 和编号。Issue 活动时间线只显示实际关联到当前 Issue 的本地对话，按最近活动时间与评论排序并计入活动数量，点击时必须打开对应线程；对话历史应显示关联编号。内嵌聊天中的 `/handoff` 和 `/交接` 必须复用同一 Codex 线程总结既有上下文，只在该轮成功并返回摘要后，以带稳定标记的 Codex Agent 评论写入 Issue 并广播活动更新；`--issue ISSUE-ID` 可以覆盖默认的关联 Issue。独立的全局 `$handoff-panel --issue ISSUE-ID` 先解析目标 Issue 及交接配置，使用所选 Skill 或内置总结生成脱敏临时文档，再逐字通过 `panelctl` 写入 Issue；写入失败时保留文档并报告部分失败，不修改个人 `$handoff`。打开本地原生对话时必须按 Panel 当前界面语言预填 `$manage-panel`、Issue 编号、标题、最新交接和 `panelctl` 读取位置；打开 SSH 对话时必须按同一界面语言预填完整 Issue 快照。两种路径均不得显示内部路由标记或自动发送；未发送的输入框不算任务，第一次真实发送产生新 thread ID 后才能写回对应 binding，SSH Issue 同时才能变为处理中。
- 代码和测试路径：`server/ai-chat.mjs`、`server/app.mjs`、`server/database.mjs`、`inject/codex-panel.user.js`、`runtime/src/injector.rs`、`runtime/src/injector/bridge.rs`、`skills/manage-panel/SKILL.md`、`skills/handoff-panel/SKILL.md`、`skills/handoff-panel/scripts/publish-handoff.mjs`、`web/src/api.ts`、`web/src/App.tsx`、`web/src/components/AiChat.tsx`、`web/src/components/TaskDetail.tsx`、`web/src/styles.css`、`test/ai-chat-runner.test.mjs`、`test/handoff-panel-skill.test.mjs`、`test/injector-composer-prefill.test.mjs`、`runtime/tests/injector_smoke.rs` 和 `test/server.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：本次 Fork 能力；可用 `git log -S'bindThreadToIssue' -- web/src/components/AiChat.tsx server/ai-chat.mjs` 定位。
- 合并指引：上游调整 AI 对话模型、Issue 活动时间线或原生任务创建协议时，保留“按对话原项目加载活跃 Issue、运行时只读、双字段持久化、活动时间线反向入口、同线程交接摘要、显式目标路由、原 `$handoff` 不变、全局 `$handoff-panel` 按配置或内置流程逐字复用脱敏临时文档、最新交接预填和新 thread 自动写回”的完整路径，不能只保留创建时关联。
- 移除条件：上游提供等价的对话改绑、取消关联、Issue 反向展示、交接记录、上下文预填和原生 thread 自动关联能力后同步移除。
- 针对性验证：运行 `node --test test/ai-chat-runner.test.mjs test/handoff-panel-skill.test.mjs test/injector-composer-prefill.test.mjs`、`injector::bridge::tests`、`npm run typecheck` 和 `npm run build`；在任意 Codex 对话中发送 `$handoff-panel --issue ISSUE-ID 重点说明`，确认所选交接 Skill 或内置流程生成脱敏临时文档，随后目标 Issue 收到内容一致的交接评论；分别对本地和 SSH 项目点击“在对话中打开”，确认本地输入框包含 `$manage-panel`、Issue 编号、标题和最新交接，SSH 输入框包含完整 Issue 快照，两者均跟随 Panel 界面语言、不显示 `e-panel`、不自动发送；第一次真实发送后两者才显示新原生任务关联，SSH Issue 同时才变为处理中。

### 内嵌 AI 对话显示本地图片

- 生命周期：`等待上游吸收`
- 原始目的：让 AI 在本地生成的二维码、截图等图片可以直接显示在 Panel 内嵌对话中，不再被浏览器误解析为 Panel HTTP 路径。
- 行为不变量：只把已保存 AI 消息中由 Markdown AST 明确标识的绝对本地图片路径或 `file:` URL 改写为仅允许回环访问的 Panel API；请求只能携带 event ID 和该图片在原 Markdown 中的起始偏移，服务端必须重新解析已保存事件来取得路径，浏览器不能直接提交任意文件路径。只返回通过文件头确认的 PNG、JPEG、GIF 或 WebP，缺失或伪装文件必须拒绝；HTTP(S) 图片保留原地址，本地图片按对话宽度响应式缩放。
- 代码和测试路径：`server/ai-chat.mjs`、`server/app.mjs`、`server/database.mjs`、`web/src/api.ts`、`web/src/components/AiChat.tsx`、`web/src/styles.css`、`test/ai-chat-server.test.mjs` 和 `test/ai-chat-ui.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：本次 Fork 修复；可用 `git log -S'AI_CHAT_LOCAL_IMAGE_UNSUPPORTED' -- server/app.mjs test/ai-chat-server.test.mjs` 定位。
- 合并指引：上游调整 AI 消息 Markdown 渲染或本地资源访问时，继续保留“事件与源码偏移绑定、服务端重新解析、回环限制和真实图片格式校验”的读取边界，不能退化为接受浏览器绝对路径的通用文件接口。
- 移除条件：上游提供等价的本地图片显示能力，并保留事件绑定、回环访问和格式校验边界后同步移除。
- 针对性验证：运行 `node --test test/ai-chat-server.test.mjs test/ai-chat-ui.test.mjs`、`npm run typecheck` 和 `git diff --check`；在全新隔离数据目录中写入包含 URI 编码本地 PNG 路径的 AI 消息，确认图片显示且普通 HTTP(S) 图片不被改写，再确认伪装成图片的文本文件被拒绝。

### 受管 iframe 的 Codex 原生权限边界

- 生命周期：`长期保留`
- 原始目的：允许用户替换 Panel UI 来源，同时避免任意自定义 HTTP(S) iframe 获取本机 Codex 用户、项目、thread 和绝对路径，或调用原生任务与自动化能力。
- 行为不变量：只有 `frameOrigin === managedPanelOrigin()` 的启动器受管来源可以接收 `panel:host-context` 和 thread 关联消息，并请求打开原生任务、创建任务、展开侧边栏或操作自动化；其他自定义来源只可接收主题和标题栏拖拽区域消息并显示看板。Cloud 模式仍通过本地 companion 提供的受管来源使用原生能力，不能以“来源可显示”替代“来源受信任”的判断。
- 代码和测试路径：`inject/codex-panel.user.js` 和 `test/inject.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：本次 Fork 安全修复；可用 `git log -S'isTrustedPanelOrigin' -- inject/codex-panel.user.js test/inject.test.mjs` 定位。
- 合并指引：上游调整 iframe URL、自定义来源或原生消息协议时，继续把显示层消息与 Codex 原生权限分开；新增原生能力必须放在受管来源检查之后，宿主上下文不得发往普通自定义来源。
- 移除条件：上游提供等价或更严格的显式来源授权模型，并覆盖宿主上下文与每项原生消息能力后同步移除。
- 针对性验证：运行 `node --test test/inject.test.mjs`；分别使用默认受管来源和不同来源的 `window.__CODEX_PANEL_URL__`，确认前者可以接收宿主上下文并操作原生能力，后者只能收到主题和拖拽区域消息。

### Jira Bearer Token 认证

- 生命周期：`等待上游吸收`
- 原始目的：支持不使用 Jira 用户名和密码、只提供 Personal Access Token 的 Jira Data Center 或 Server 连接，同时保留 Jira Cloud 邮箱与 API Token 等 Basic Auth 用法。
- 行为不变量：Basic Auth 必须有非空用户名或邮箱，并且只发送 `Authorization: Basic ...`；Bearer Auth 不发送用户名，并且只发送 `Authorization: Bearer ...`。切换认证方式时必须重新输入密码或 Token；凭据不得通过配置状态或错误信息返回前端，配置文件继续保持 `0600` 权限。
- 代码和测试路径：`server/app.mjs`、`server/jira-config.mjs`、`server/jira-integration.mjs`、`web/src/App.tsx`、`web/src/api.ts`、`web/src/components/JiraConnectionDialog.tsx`、`web/src/styles.css` 和 `web/src/types.ts`。本次按仓库直接路径确认规则未新增持久化测试。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：当前 Jira 认证扩展；提交后可用 `git log -S'JIRA_USERNAME_REQUIRED' -- server/jira-integration.mjs` 定位。
- 合并指引：上游调整 Jira 配置或请求封装时，保留显式认证方式、Basic 非空用户名校验、Bearer 不发送用户名、认证方式切换重输凭据及响应不泄漏凭据的边界，不能根据空白用户名静默切换认证方式。
- 移除条件：上游提供等价的 Bearer PAT 支持、认证切换和凭据边界后同步移除。
- 针对性验证：使用定向请求 harness 确认空白 Basic 用户名在网络请求前返回 `JIRA_USERNAME_REQUIRED`，合法 Basic 和 Bearer 分别只发送对应认证头；运行 `npm run typecheck`、`npm run build:web` 和 `git diff --check`，并在安装态设置界面确认两种认证方式可以切换且切换后要求重新输入凭据。

### Jira 未完成任务可靠同步

- 生命周期：`等待上游吸收`
- 原始目的：稳定同步当前 Jira 登录用户的全部未完成任务，并在分页失败、任务消失、权限变化或账号切换时保留上次可信数据和明确的用户控制。
- 行为不变量：JQL 只读取 `assignee = currentUser()` 且 `statusCategory != Done` 的任务；全部搜索分页成功后才在一个事务中落库。搜索结果中消失的已有 Jira 必须按 Key 复查，能确认已完成或离开范围时归档，无法确认时保留并标记同步状态未知。认证、权限、网络和分页失败不得清理缓存任务，进入 Jira 项目时仍返回缓存并展示持久化错误。`/myself` 稳定身份变化必须在搜索新账号任务前要求确认。打开 Jira 项目沿用一分钟节流，手动同步始终强制执行且不限次数。顶部紧凑状态栏和 Jira 设置必须显示最后尝试、最后成功、未完成数量、未知数量及可执行失败原因。
- 代码和测试路径：`server/app.mjs`、`server/database.mjs`、`server/jira-config.mjs`、`server/jira-integration.mjs`、`web/src/App.tsx`、`web/src/api.ts`、`web/src/components/JiraConnectionDialog.tsx`、`web/src/styles.css`、`web/src/types.ts` 和 `test/jira-integration.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：当前 Jira 可靠同步扩展；提交后可用 `git log -S'jira_sync_state' -- server/database.mjs` 定位。
- 合并指引：上游调整 Jira 搜索、任务列表入口、配置格式或同步 UI 时，保留“完整分页后单事务写入、消失任务逐项复查、失败继续读取缓存、账号变化先确认、状态持久可见”五个边界；不得让自动同步失败阻断已有 Jira 任务读取，也不得恢复 Scheduled Task 或多 provider 设计。
- 移除条件：上游提供等价的未完成任务原子同步、缺失复查、缓存回退、账号切换确认和同步健康展示后同步移除。
- 针对性验证：运行 `node --test test/jira-integration.test.mjs`、`npm run typecheck`、`npm run build:web` 和 `git diff --check`；使用本地 Jira 响应端确认分页成功、失败缓存、账号变化确认前无搜索，以及桌面和 390px 窄视口的状态栏与详情布局。

### Jira 外部需求与仓库执行 Issue 关联

- [复核流程](docs/fork-capabilities.md#link-jira-requirements-to-repository-issues)（等待上游吸收）。[数据库](runtime/src/database/jira.rs)按标题、描述、优先级、标签及关联仓库计算 `changedFields`。只有来源变化才标记 `needsReview`。打开会话和普通保存不推进复核基准。[详情](web/src/components/TaskDetail.tsx)和 [panelctl](runtime/src/cli.rs)通过同一 [Spec 接口](runtime/src/server/routes.rs)核对规划版本与已复核的 Jira 版本。确认不会发布执行单。此前已发布的规划改动后，`executionPaused` 在重新发布前仍阻止新开工和自动认领，[已排队的执行单](runtime/src/database/claims.rs)保留在原队列。发布中断后仅能复核原 Spec，使用原清单和预留的执行单 ID 续发。使用隔离的需求链接变更核对普通保存、双版本冲突、复核和独立发布。本次改动可用 `git log -S'reviewedJiraVersion' -- runtime/src/server/routes.rs` 定位。上游具备同等复核和执行约束后评估移除。

- [立即开始](runtime/src/server/planning.rs)仅对写入前的只读仓库识别设 120 秒上限。超时应终止该进程并释放同一 Jira 的锁，允许重试或手动关联。单仓库直启不受影响。[详情](web/src/components/TaskDetail.tsx)对启动前读取和失败后补查各等待最多 15 秒，启动请求最多等待 210 秒。未收到结果时提示核对状态，不自动重发。保留补充回答和每个执行仓库的 `jira_simple_start_items.scope`。
- [仓库列表](runtime/src/cli.rs)和 Jira AI 规划均使用 `/api/projects` 与 [设备工作区](runtime/src/server/routes.rs)。[App.tsx](web/src/App.tsx) 在两个关联入口打开时刷新工作区，优先使用当前设备路径。合并时保留 [Manage Panel](skills/manage-panel/SKILL.md) 的证据判断、已有手动关联和只读模式边界。

- 生命周期：`等待上游吸收`
- 原始目的：把 Jira 保持为独立外部需求，同时允许一个需求跨多个仓库拆成多个本地执行 Issue，避免 Jira 刷新覆盖仓库内的实施内容。
- 行为不变量：一个 Jira 可以选择一个或多个具有本地 workspace 的项目并关联其中多个执行 Issue；每个执行 Issue 最多关联一个 Jira。仓库候选必须合并本机 Codex workspace 映射与已有 Panel 项目，使用与顶部项目菜单相同的可搜索、独立滚动选择组件；搜索过滤只能改变内部候选列表，不能改变管理弹窗的外框尺寸。尚未持久化的候选只能在用户显式保存关联时按需创建 Panel 项目。授权 Jira 规划时，Agent 用 `jira repositories list` 查询已保存项目和设备工作区，复用项目 README 及相关仓库文档/代码核实职责，明确时可自动补齐多个仓库，有歧义才询问。选中未登记候选时按返回的真实 ID 和路径登记；`jira repositories set` 使用最新 Jira version 并保留所有现有关联，只有明确要求时才能移除，保留用户排除项。原生 Plan 模式退出后才写入，以“AI 仓库关联”评论记录新增理由；不凭目录或名称猜测，不启动执行或发布 tickets，也不在 Jira 同步时后台启动 AI。执行 Issue 的关联卡片必须返回 Panel 内的 Jira 需求，外部 Jira 入口保留在需求详情页。仓库变更必须先展示差异并等待显式保存，活动记录必须优先显示项目名称而不是内部 ID；普通关联不自动创建、迁移或删除 Issue。详情摘要关联多个仓库时必须稳定显示首个仓库和 `+N`，完整列表保留在悬停提示中。待认领 Jira 可一键创建并开始：无仓库时先以只读临时 Codex 识别，问题返回详情等待回答，明确时保存关联再继续；单仓库直接执行，多仓库保留选择并识别各自范围，scope 持久化到启动记录并写入各仓库 Issue，重试复用；自动关联分析本身不创建规划会话，simple-start 完成或进行中后仍可继续进入 Jira 规划并保存 Spec；规划不会取消、替换或丢失已有执行成果。Jira 先回写为进行中，每仓库复用唯一执行 Issue 或创建一个 backlog Issue 及独立正式 Codex 任务，全部仓库就绪后才统一释放到待认领。部分失败必须持久化保留进度，重试复用预留 Issue 与会话 ID、已有关联和对话，不重复回写或创建。右下角内嵌聊天只承载 `temporary` 临时问答；Jira 新建或重新规划、简单创建和队列执行必须登记为 `formal` 原生 Codex 任务并通过原生路由打开，不得回退到内嵌聊天或出现在临时聊天历史。规划未关联仓库时创建无项目任务，关联一个仓库时必须先选择对应的 Codex 项目再应用仓库 workspace，关联多个仓库时必须先选择目标项目；仅设置活动 workspace 不等同于关联 Codex 项目。新建与重新规划任务默认使用“帮我批准”（`workspace-write`）权限，已有规划任务继续复用其已保存权限。Panel 必须按全局规划配置选择 Skill，未配置或配置不可用时实际切换 Codex 原生 Plan；规划 prompt 填入可编辑输入框并保持未发送，只有用户手动发送后才启动 Codex，原生 Plan 确认后须退出该模式再写 Spec 或发布；输入框文档回读确认成功后，不得再依赖 DOM 中的技能标签判断是否预填成功，以免立即发送时丢失 Jira 会话关联。Codex `skills/list` 漏掉 `~/.agents/skills` 下的直接符号链接目录时，Panel 必须从有效 `SKILL.md` 补齐本地 catalog；Codex 已返回的同名 Skill 保持优先，补齐项必须继续作为结构化 Skill 引用发送，不能退化为普通 `$名称` 文本。Spec 属于 Jira 的本地规划产物，发布前必须获得用户确认并为每个 ticket 选择已关联仓库。发布后的 Issue 以 backlog 创建，保留跨仓库阻塞关系并关联同一 Jira；规划不授权执行；一键创建与后续规划可以连续使用，规划不会取消或替换已有执行成果。Jira 标题、描述、需求链接或仓库变化后必须复核，未开始 Issue 在此期间不得进入 `in_progress`；重新发布只取消被替代的 backlog 或 todo，保留 `in_progress`、`in_review`、`done` 和 `blocked` 成果、关系和可见告警，并把这些成果继续作为新规划约束。关联 Issue 只能移动到该 Jira 已选项目；归档保留关系，永久删除前必须解除。Jira 同步只更新外部需求镜像的 key、标题、原始状态、URL、同步时间和错误，不修改关联执行 Issue 的本地字段。
- 仓库缓存不变量：设备 workspace 缓存只能保留当前 Panel 项目或 Codex 当前返回的项目 ID，已删除 Codex 项目的失效缓存不得继续生成重复仓库候选。
- 从 Jira 详情或右键菜单「在新对话打开」时，[App.tsx](web/src/App.tsx) 读取 `getJiraTaskContext` 的关联项目，单仓库直接使用，多仓库与规划共用 [仓库选择框](web/src/components/JiraRepositoryDialog.tsx)。只将本次选择传给新草稿，交接内容和手动发送流程不变。
- [项目与会话归属](runtime/src/server/store.rs)按需只读查询 `.codex-global-state.sqlite` 的全局设置，仅在数据库文件不存在时读取旧 JSON。首次绑定 Jira 缺少宿主上报时，[session.rs](runtime/src/server/session.rs) 先核对本机 `thread/read` 并按主机映射还原项目 ID。若未取得可用项目，须用同一会话的本地归属与 `session_meta` 工作目录核对，不能按目录猜测项目。验证时让旧 JSON 缺少新项目，核对 `panelctl jira repositories list` 和无窗口的 `conversation bind`。
- 显式绑定不变量：`conversation bind` 对尚无规划记录的 Jira 复用 `planning::start`，以当前原生会话 ID 登记正式规划并生成可用于保存 Spec 的版本；已有任务绑定但 `plan=null` 时再次绑定同样补建。已有规划、Spec 及规划会话不因普通绑定改变，不发送 prompt、不执行 tickets、不修改 Jira 状态。当前入口见 [routes.rs](runtime/src/server/routes.rs) 的 `bind-thread` 和 [planning.rs](runtime/src/server/planning.rs)。上游提供等价显式绑定流程后可移除该补丁。
- 活动跳转不变量：Jira 活动中的 Issue 关联和解除记录必须按保存的 Issue 编号直接打开对应 Panel Issue，即使当前 Jira 项目没有加载目标仓库的任务。
- Jira ID 路由不变量：任何对话收到完整 Jira ID 后都必须先通过 `jira planning get` 解析 `context.issues`，不得先用工作目录和 `context current` 猜测关联 Issue；该只读解析不授权 `jira planning save` 或 `jira planning publish`。
- 所有项目详情不变量：从“所有项目”打开 Issue 时必须保留“所有项目”作为当前范围和返回位置，不得自动切换顶部项目；详情中的标签与开发上下文仍使用该 Issue 自身所属项目。
- 显式会话绑定不变量：主动创建的 Codex 会话只有在用户明确要求时才可通过 `panelctl conversation bind ISSUE_ID` 绑定 Panel Issue 或 Jira 需求；调用 Skill、提及或读取 Issue、评论 Issue、处于相同仓库均不得隐式绑定。本地已保存会话按指定 ID 解析完整项目、主机和实际 worktree 身份，支持旧归属表与 session metadata，以及本节工作流记录的同仓库 Jira 规划会话原生读回；远端会话仍必须使用宿主提供的完整身份。普通绑定禁止覆盖其他会话；用户明确授权接手后可用 `--replace-thread-id OLD_ID` 核对并替换当前绑定；绑定 Jira 时沿用上述缺失规划补建规则，保留已有规划和 Jira 字段及状态。立即执行、自动认领和手动绑定产生的任务级对话统一显示在活动区，不得在详情正文重复提供固定入口；Jira 活动必须按真实 Codex thread ID 去重并同时显示规划会话与关联会话。
- 描述格式不变量：Jira 纯文本描述中以 `#` 开始的编号项必须按有序列表显示，普通 Panel Issue 的 Markdown 不得被改写；只读 Issue 描述和评论的任务列表必须让正文与行内代码保持在 checkbox 右侧的同一文本流中，编辑器已有内容容器的 Grid 布局保持不变。
- 规划启动与诊断不变量：即使尚未关联仓库，也必须允许规划会话在 Panel 管理的非 Git 工作目录启动；规划草稿提交后的待绑定意图必须跨 renderer 重载保留，再次点击规划时先通过 Codex `thread/list` 与 `thread/read` 按 Jira Key 复核未绑定会话，唯一匹配直接恢复，多个匹配必须停止而不能猜测或创建重复会话。同一规范化仓库路径存在多个 Codex project ID 时应视为同一目标项目。绑定完成后必须使用 Jira Key 和标题命名 Codex 会话。Codex 无法启动或切换时必须显示实际诊断，不得被注入脚本的二次异常覆盖，也不能只显示退出码。
- 生命周期控制不变量：Jira 进入进行中时只释放没有未完成前置依赖的 backlog frontier；回到待认领或在关联工作未完成时提前结束必须生成非破坏性确认。确认暂停后，`todo` 回到 `backlog`、`in_progress` 进入 `blocked`，macOS 和 Windows 上的活动 Codex turn 都会尝试中断，但代码、对话和 worktree 保留；个别 turn 中断失败不得回滚 Issue 暂停，必须显示失败数量供用户处理。Jira 再次进行中时恢复符合依赖条件的暂停 Issue。已完成 Jira 重新打开时保留历史 Issue 和对话，允许创建新的返工 Issue 与独立对话，既有复杂规划还可选择新的默认“帮我批准”规划会话；重新规划只有在新会话与可编辑草稿成功准备后才能替换旧计划并清除提醒，准备失败必须保留旧计划且允许重试，准备草稿不得自动启动 Codex。执行期间必须拒绝同一 Jira 的同步、仓库、关联和生命周期并发写入。重复 Jira 必须记录 canonical Jira，禁止一键执行与规划；已关闭但仍有关联且等待确认的重复 Jira 保持可见，迁移已有仓库和 Issue 关系必须显式确认，canonical 在当前同步账号不可访问时保留原关系。
- 自动完成不变量：Jira 设置中的自动完成默认关闭；只有至少一个关联 Issue 且所有关联 Issue 均为未归档的 `done` 时才可触发。Panel 必须先按 Jira `fields.updated` 重新读取远端，只有版本未变化且实时 transitions 中恰好一个操作映射到 `done` 时才回写，成功后再次读取确认。远端变化必须保留本地 `done` 并让用户选择接受完整远端状态或按最新远端版本仍然完成；transition 缺失、歧义或最终失败不得猜测或回滚本地 Issue。5xx、超时与 429 最多按 30 秒、2 分钟重试两次，最终错误和手动重试入口持久化可见。
- 对话归档不变量：Jira 设置中的自动归档默认关闭，只有开启后才在完成、同步或关联变化时自动执行；手动归档不受该开关影响。自动与手动都必须要求 Jira 为 `done`、至少关联一个执行 Issue、全部关联 Issue 都是未归档的 `done`，且仍存在未归档的相关对话，并统一归档该 Jira 的规划对话以及通过简单创建、自动认领或返工建立的执行对话。归档只把本地 AI 对话移出活跃列表，必须保留 thread、run、event 和 Codex thread ID；运行中的 turn 保留可见直到收尾，归档对话不得再启动新 turn。关闭开关不恢复已归档对话；Jira 重开后的返工或重新规划必须创建新的未归档对话，不能复用历史线程。
- 代码和测试路径：`shared/domain.mjs`、`server/database.mjs`、`server/ai-chat-catalog.mjs`、`server/ai-chat.mjs`、`server/ai-chat-process.mjs`、`server/app.mjs`、`server/jira-auto-complete.mjs`、`server/jira-integration.mjs`、`runtime/src/injector.rs`、`runtime/src/injector/control.rs`、`runtime/src/injector/bridge.rs`、`cli/panelctl.mjs`、`skills/manage-panel`、`web/src/App.tsx`、`web/src/api.ts`、`web/src/components/AiChat.tsx`、`web/src/components/JiraConnectionDialog.tsx`、`web/src/components/MarkdownDocument.tsx`、`web/src/components/ProjectSelectionMenu.tsx`、`web/src/components/TaskDetail.tsx`、`web/src/styles.css`、`web/src/types.ts`、`test/ai-chat-runner.test.mjs`、`test/board-interactions.test.mjs`、`test/injector-control.test.mjs`、`runtime/tests/injector_smoke.rs`、`test/issue-detail-markdown.test.mjs`、`test/jira-auto-complete.test.mjs`、`test/jira-integration.test.mjs`、`test/jira-lifecycle.test.mjs` 和 `test/jira-planning.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：当前 Jira 外部需求关联、AI 规划与生命周期控制能力；提交后可用 `git log -S'jira_lifecycles' -- server/database.mjs` 定位生命周期扩展，用 `git log -S'vertical-align: -2px' -- web/src/styles.css` 定位只读任务列表修复。
- 合并指引：上游调整 Jira 同步、Skill catalog、任务 schema、AI 对话列表、项目移动或详情侧栏时，保留外部需求与本地执行单元的边界、Jira 对执行 Issue 的一对多关系、执行 Issue 对 Jira 的至多一关系、仓库约束和显式保存，以及一键创建的幂等重试、正式任务与临时聊天隔离、0/1/多仓库规划选路、符号链接用户 Skill 的结构化引用、规划默认“帮我批准”但必须由用户发送草稿并显式发布、依赖 frontier 授权、非破坏性暂停和恢复、默认关闭的自动归档与独立手动入口、完成后仅隐藏活跃对话而不删除历史、重新打开后的新对话、重复任务 canonical 确认迁移、默认关闭且带远端版本检查的自动完成行为；不得把正式任务回退到内嵌聊天、把专用关系退化为同项目 Issue 关系、把显式 Skill 退化为普通文本、让规划隐式授权执行、让 Jira 回退删除本地状态，或让同步写入执行 Issue。
- 移除条件：上游提供等价的跨仓库 Jira 需求关联、双向详情维护、同步隔离和生命周期约束后同步移除。
- 针对性验证：运行 `node --test test/inject.test.mjs test/board-interactions.test.mjs test/jira-auto-complete.test.mjs test/jira-integration.test.mjs test/jira-lifecycle.test.mjs test/jira-planning.test.mjs test/server.test.mjs`、`npm run typecheck` 和 `npm run build:web`；在 Jira 详情选择多个仓库、保存并关联执行 Issue，确认双方详情可打开和解除关系，仓库差异不会在保存前生效，普通 Issue 详情保持紧凑。使用本地 Jira 响应端让第二个仓库首次失败并重试，确认 Jira 只转换一次、每仓库只有一个 Issue 和一个对话，而且首次失败时没有 Issue 提前进入待认领。在隔离预览中验证 Jira 规划会话、Spec、生命周期提醒和 390px 关联弹窗；确认单仓库规划会话同时选中对应 Codex 项目并使用其 workspace，仓库搜索前后弹窗外框尺寸不变。确认 Jira 回退后的暂停会中断活动 turn 并保留本地状态，再次进行中只释放依赖 frontier，重新打开可创建返工 Issue 或新的规划会话，重复任务迁移前要求确认且 canonical 不可访问时保留原关联。开启 Jira 自动完成后，验证全部关联 Issue 为 `done` 才触发唯一完成 transition，远端变化显示接受远端与仍然完成，失败保留本地 `done` 和重试入口。自动归档保持默认关闭，手动按钮只在完成条件满足时可用；开启后立即扫描既有资格项，关闭后不恢复历史。整体验收使用全新隔离 Panel 数据、Codex 状态、临时仓库和进程内 Jira fake，实测一个待认领 Jira 一次创建两个仓库 Issue 和两个不同对话，暂停与恢复保留关联 worktree，重复 Jira 禁止规划与执行，自动完成冲突保留本地完成状态并显示远端/Panel 版本；在 `1280x720` 深浅主题和 `390x844` 窄视口确认关键状态、操作和提示无横向溢出。

### Panel 持久化自动执行队列

- 默认标签（2026-11-27，沿用本节长期保留契约）：吸收上游 `d5d93f6d6fd01fde1fe1e43039b2ca42402c1c41` 的标签入口，将 `no-auto-claim` 加入 `shared/domain.mjs`、`runtime/src/database/schema.rs` 及新库 `base.sql` 的项目默认标签；Cloud/Node 创建项目沿用 shared 列表。只提供新项目可选标签，不自动赋给 Issue，不回填已有项目，不改自动认领筛选或执行核心；前端直接展示项目返回的标签并沿用普通标签颜色。中英文 README、`docs/fork-capabilities.md#persistent-automatic-execution-queue` 与中文 `CHANGELOG.md` 未发布同步说明。来源定位 `git log -S'"no-auto-claim"' -- runtime/src/database/schema.rs`；合并时保持各创建入口默认一致，上游等价入口可保留，既有项目不覆盖。

- 手动执行详情状态（本次修复）：`in_progress` 且没有活动自动派发时，详情执行按钮复用卡片的 `processing.running`，显示处理中并打开已有绑定会话，不得重新准备执行；回到 `todo` 恢复准备入口。本地任务即使已有会话也保留“在新对话打开”；显式新对话走 `newConversation`，跳过旧会话读取和恢复，确认原生 home composer 可见后预填，首次发送后复用现有绑定更新流程。SSH 和 Jira 专用入口沿用原有生命周期。代码：`web/src/App.tsx`、`web/src/components/TaskDetail.tsx`；验证：`npx vitest run web/src/components/TaskDetail.spec.tsx --environment jsdom`；定位：`git log -S'canOpenProcessing' -- web/src/components/TaskDetail.tsx`。沿用本节生命周期与用户文档；上游等价吸收后移除此补充。
- 运行位置可见标签兼容（本次修复）：Codex 本地按钮同时渲染长短标签时必须读取 `innerText`，不能把隐藏文字拼接后误判为未选中并阻断预填。支持本地模式当前中英繁体名称。代码 `inject/codex-panel.user.js`；验证 `node --test test/inject.test.mjs`；定位 `git log -S'const visibleLabel' -- inject/codex-panel.user.js`。
- 手动执行准备（本次变更）：`prepareManualExecution` 只读生成 Manage Panel 入口草稿，Agent 按需读取工作流配置；项目与运行位置选择先于预填，实际发送经 host 确认后再通过已有任务更新接口绑定并进入处理中。等待草稿发送时暂停新的原生自动派发；未开始的派发错误不得称为执行停止。代码：`web/src/components/TaskDetail.tsx`、`web/src/App.tsx`、`server/claim-queue.mjs`、`inject/codex-panel.user.js`、`runtime/src/injector.rs`；验证：`test/claim-queue.test.mjs`、`test/inject.test.mjs`；定位：`git log -S'prepareManualExecution' -- server/claim-queue.mjs`。合并时保留手动发送边界，上游等价吸收后移除此补充。

- 跨 Jira 共享执行（本次变更，长期保留）：共用规划详情显式“同仓库一起实现”才启用；规划共享本身不授权执行分组，新加入成员需再次纳入。计划保存 shared_execution 标记，重新规划换 thread 后重置；只扩展同仓库当前发布批次的执行 peers，原生队列与手动准备串行复用实际绑定、分支及 worktree。各 Jira 独立授权、暂停、发布、状态与验收，不隐式执行其他 backlog。保留既有独立绑定及多上下文冲突提示；历史实际共用会话或工作树仍阻止并发、提前归档和清理。代码：`server/database.mjs`、`server/app.mjs`、`server/claim-queue.mjs`、`web/src/components/TaskDetail.tsx`、`web/src/api.ts`、`web/src/types.ts`；验证：`test/jira-shared-execution.test.mjs`、`test/jira-shared-native-claim.test.mjs`、`test/claim-queue.test.mjs` 和 TaskDetail 组件测试。文档：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md`、打包 manage-panel Skill。定位：`git log -S'enableSharedJiraExecution' -- server/database.mjs`。合并上游时保留显式分组与独立授权，不得按共享规划自动共享执行；上游等价提供后吸收移除。

- 跨 Jira 共享规划（本次变更，长期保留）：默认独立规划，仅通过 Jira 详情“加入已有规划会话”显式复用任意仓库的活跃正式规划会话；CLI 显式 conversation bind 在 Jira 尚无计划时也复用共享路径，继续需审查计划仍回原会话；规划会话仓库与执行仓库分离，发布仍约束 Jira 关联仓库。不根据 Jira 关系自动加入，不替换已有计划，不改会话标题、不自动发送。Spec、版本、发布、生命周期与执行 Issue 按 Jira ID 独立；`sharedPlanningJira` 提供共享需求上下文，Skill 写入必须指定 Jira ID。迁移仅移除两张规划表的 thread 唯一约束，保留发布条目、依赖和外键；共享需求或执行任务未完成时阻止归档。代码：`server/database.mjs`、`server/app.mjs`、`web/src/components/TaskDetail.tsx`、`web/src/App.tsx`、`inject/codex-panel.user.js`；验证：`test/jira-shared-planning.test.mjs`、`test/inject-composer-preparation.test.mjs` 和 TaskDetail 组件测试。文档：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md`、`skills/manage-panel/SKILL.md`。定位：`git log -S'migrateSharedJiraPlanning' -- server/database.mjs`。上游等价实现显式共享、独立计划与共享归档约束后可吸收；合并不得恢复全局 thread 唯一约束或按单一 Jira 推断共享会话归属。

- 同 Jira 执行复用（本次变更）：同一 Jira、同一仓库的已授权任务串行复用已有执行绑定、分支和 worktree；当前规划发布的任务按 publication 限定范围，返工不复用已完成的历史批次。每张 Issue 独立保存状态和活动，同仓库依赖可在前置待审核且存在执行上下文时继续，跨仓库依赖仍等待完成。已有独立绑定保持不变，不迁移正在执行的会话；同组存在运行或等待回复/失败待处理的执行时不创建另一执行。共享会话忙时有限重试，工作区不匹配时阻塞。队列会话字段允许多任务共享，迁移原子保留历史；真实会话绑定并进入执行/审核后同步队列状态并清除旧错误，历史评论和尝试保留。共享组尚有未完成任务时不得清理 worktree。代码：`server/claim-queue.mjs`、`server/database.mjs`、`server/app.mjs`、`inject/codex-panel.user.js`、`runtime/src/injector.rs`、`runtime/src/injector/bridge.rs`；验证：`test/claim-queue.test.mjs`、`runtime/tests/injector_smoke.rs`。提交后使用 `git log -S'jiraExecutionPeers' -- server/database.mjs` 定位；合并时保留共享绑定与串行派发约束。

- 原生会话状态展示修复（本次变更）：详情活动接入看板同一份会话进度，按真实 thread ID 显示运行/空闲；未读取到状态显示未知，不得把任务绑定占位记录的 idle 当成原生运行状态。详情可见会话纳入已有轮询，按 API 的 64 个 ID 上限分批，不修改任务或队列。代码：`web/src/App.tsx`、`web/src/taskConversations.ts`、`web/src/components/TaskDetail.tsx`；验证：`test/conversation-activity-status.test.mjs`；提交定位：`git log -S'conversationActivityStatus' -- web/src/taskConversations.ts`。上游合并时保留原生状态来源与未知态，等价吸收后删除此补充。

- 生命周期：`等待上游吸收`
- 原始目的：由 Panel 自己保存自动认领策略、执行队列和尝试记录，承接自动认领与 Jira 授权执行，并让手动准备复用工作流和原生发送确认，不再让 Codex Scheduled Task 充当执行核心。
- 行为不变量：仓库项目的自动化策略必须持久化保存开关、项目暂停、5/10/15/30/60 分钟扫描间隔、模型和推理强度，并展示排队、运行、阻塞和失败数量；Jira 项目和 Cloud 模式不可配置。全局默认项目并行数为 `3`，用户可在 `1-8` 内修改；每个项目可跟随默认值或设置自己的 `1-8` 覆盖值，不设跨项目总上限。周期扫描只纳入未关联 Jira 的本地 `todo` Issue；Jira 关联 Issue 只有在 Jira 为进行中且没有待处理生命周期决定时才可进入队列。`enqueueDueProjectScans`、`enqueueAuthorizedJiraClaims` 与 `listReadyClaims` 对 scan/jira 来源排除 trim/lower 后为 `ssh-import` 或 `no-auto-claim` 的标签；manual/resume 不受此过滤影响，已开始任务的 `scheduleClaimRetry` 转为 resume 后沿用原重试规则；source 仍为 scan/jira 的 queued/retry_wait 候选继续受标签过滤。已排队自动项新增标签后只暂停候选，保留队列状态，删标签后恢复资格，不取消运行中工作。关闭自动认领只阻止新的自动入队，已有队列继续调度；Jira 简单一键创建使用 `manual` 队列来源；详情页“准备执行”不入队，默认当前目录，可选新建 worktree，已有绑定与开发上下文复用。手动发送确认后才回写真实会话、目录并进入处理中。项目暂停阻止队列调度。队列先处理手动与恢复来源，Jira 与扫描来源再按 Issue 优先级、看板顺序和入队时间调度；达到项目容量时 Issue 保持 `todo` 并显示等待槽位。新的自动执行默认在关联仓库对应的 Codex 原生项目中，从已展开菜单里选择真实可见且可交互的“新建本地工作树”，再提交只附加 `manage-panel` 的入口提示，由 Agent 按任务内容读取适用阶段的配置，使 Codex 环境初始化脚本生效；Panel 不得自行创建 worktree，只能在 Codex 返回后持久化真实 thread binding、worktree 路径和分支。Jira 关联 Issue 必须以 Jira external key 作为任务标题、执行提示和分支命名要求，不能以 Panel Issue 标识替代。临时启动或连接失败最多按 30 秒、2 分钟重试两次；需要用户输入时显示“等待你的回复”，只能在收到 Issue 评论或关联对话回复后重新入队；其他执行失败显示“重新准备执行”，只能由用户明确重试，自动扫描不得自行重试阻塞工作。Jira 暂停或存在待处理暂停决定时，评论与手动执行都不得绕过授权。若评论早于运行 turn 完全收尾，恢复请求必须先持久化并在收尾时消费，不能丢失。服务重启必须记录中断尝试，只在原对话、执行记录和开发上下文一致时恢复，否则阻塞且不得创建替代对话。worktree 在 `in_review` 保留；Issue 为 `done` 后只在 worktree 干净且分支已合入 `origin/main` 或本地 `main` 时自动移除。项目容量只约束 Panel 的一键执行与自动认领，不限制用户自建 Codex 任务或 Scheduled Task；迁移旧自动化时也只能暂停 Panel 本地记录的具体 automation ID。
- 代码和测试路径：`server/ai-chat.mjs`、`server/app.mjs`、`server/database.mjs`、`server/claim-queue.mjs`、`web/src/App.tsx`、`web/src/api.ts`、`web/src/components/ProjectAutomationMenu.tsx`、`web/src/components/TaskDetail.tsx`、`web/src/styles.css`、`web/src/types.ts`、`test/claim-queue.test.mjs` 和 `test/project-automation-settings.test.mjs`。
- 用户文档：`README.md`、`README.zh-CN.md` 和 `docs/fork-capabilities.md`。
- 来源：当前 Panel 持久化自动执行能力；提交后可用 `git log -S'default_project_parallelism' -- server/database.mjs` 定位本次项目并行扩展。
- 合并指引：上游调整项目自动化、原生 Codex 对话、开发上下文或 Jira 放行路径时，保留“Panel 持久化策略与队列、四类来源稳定排序、默认与项目覆盖容量、无跨项目总上限、Codex 原生 worktree 与环境初始化、真实 thread/worktree/branch 回写、Jira Key 分支上下文、保守重启、有限重试、用户输入恢复、项目暂停总闸、只处理已知旧 automation ID”的边界；不得恢复 Panel 自建 worktree、由 Scheduled Task prompt 查询和认领 Issue，也不得触碰或宣称限制用户自建任务。
- 移除条件：上游提供等价的 Panel 持久化队列、项目容量、workspace/worktree 隔离、手动与 Jira 入队、对话复用、保守重启、有限重试、阻塞恢复和安全旧自动化迁移后同步移除。
- 针对性验证：运行 `node --test test/claim-queue.test.mjs test/inject.test.mjs test/injector-composer-prefill.test.mjs test/project-automation-settings.test.mjs`、`injector::bridge::tests`、`npm run typecheck`、`npm run build:web` 和 `npm test`；测试必须同时证明默认项目并行数和项目覆盖独立生效、不同项目不共享总上限、槽位释放后等待项继续运行、原生 claim reservation 不会重复派发、Codex 返回前 Issue 与开发上下文不提前变更、返回后真实 thread/worktree/branch 一次性绑定，以及 Jira Key 进入任务和分支上下文。在全新隔离数据目录和临时仓库中确认 Codex 原生“新建本地工作树”触发项目环境初始化、Panel 不自行创建 worktree、多 Skill mention 按 name 与 path 正确插入、等待槽位保持 `todo`，并确认 `done` 仅清理干净且已合并的 worktree。

### 本地化交付审查

- 生命周期：`长期保留`
- 原始目的：让 Fork 的交付审查不依赖 ChatGPT 网页、浏览器自动化或外部交互式登录，避免本地已完成并通过 CI 的工作被不可用的网页会话阻塞。
- 行为不变量：每个执行会话都必须对自己的最终候选进行本地代码审查，审查深度随实现风险增加，但不增加第二个强制审查入口。实质性候选变化会使旧 SHA 的审查失效；协调会话只核验审查证据，不重复审查。用户 UI 确认仍按实际视觉影响执行，但不再等待任何外部审查服务或 ChatGPT 网页审查。
- 代码和测试路径：`AGENTS.md`；这是仅面向维护者和 AI 编码代理的交付策略，不涉及产品代码或持久化测试。
- 来源：当前 Fork 交付策略调整；提交后可用 `git log -S'Fork delivery must not depend on ChatGPT web' -- AGENTS.md` 定位。
- 合并指引：上游调整审查流程时，保留“执行 Agent 本地审查覆盖全部实现、风险只影响审查深度、结果绑定精确 SHA、无第二审查服务或外部网页登录依赖”四个不变量，不恢复强制 ChatGPT 网页审查。
- 移除条件：Fork 明确重新采用可靠且非交互的外部审查基础设施，或停止维护独立交付流程时同步移除。
- 针对性验证：确认 `AGENTS.md` 的 Review by risk 和 Acceptance 段落不要求第二个审查服务、ChatGPT 网页、浏览器或外部登录，并仍要求执行 Agent 本地审查、按风险增加深度及 SHA 失效规则。

## 上游合并检查清单

1. 每次实际完成上游合并后，根据 Git 祖先关系重新确定精确基线，不得用持续移动的上游分支头替代。
2. 按能力审计新的 `baseline..HEAD` 范围，以及已暂存、未暂存和未跟踪的工作区变更。
3. 分别审查 `长期保留` 的不变量和 `等待上游吸收` 的候选项；只有上游行为和测试等价后才移除条目。
4. 按行为和不变量解决冲突。只有手工合并结果可能携带 Fork 行为时，才检查 `git show --remerge-diff`。
5. 保留 Fork 独立版本线，仅在发布时按自身变更递增 `X.Y.Z-fork`，标签使用 `vX.Y.Z-fork`；上游合并只更新基线记录。
6. 仓库规则要求时，从源定义重新生成产物。
7. 在同一提交中同步代码、已授权的测试和 `FORK.md`。公开变更还必须同步中英文 README 入口、英文详细用户文档及索引和中文更新日志 `CHANGELOG.md`。
8. 更新本文档的基线部分，并在完成合并任务前运行针对性验证。

## 明确排除项

- 仓库现有的云端协作、本地 AI 聊天、自动化、Issue 编辑器和 UI 行为在 Fork 创建基线中已属于上游，不是 Fork 差异。
- 仅存在于上游的轻量标签 `pre-cloud-collaboration-2026-07-24` 不是 Fork 发布版本。
- 不含有意 Fork 解决结果的纯上游合并、生成产物噪声、被忽略的本地状态，以及最终效果已被回退的行为都不属于 Fork 能力。
- 尚未合并的上游独有工作属于待合并输入，不属于 Fork 能力。
- 截至上游 `1.1.6`，Tauri/Rust 桌面基础、新版 AI Composer、Agent/Skill/命令补全、可搜索 Issue 关系选择器、富文本剪贴板、项目 README、全项目视图、Linux 桌面打包、WSL CLI 访问 Windows launcher 和 Issue 跨项目移动已经进入 Fork；上游品牌与更新签名公钥、上游发布工作流、`taskctl` 主命名和与 Fork 发布策略冲突的打包入口仍明确排除。
- 上游 `1.1.6` 的单连接 Jira REST 基础同步、直接回写、主题化 Issue 属性菜单和 Issue 跨项目移动已经等价吸收；Fork 仅继续维护本文记录的可靠同步、Bearer 认证和跨仓库关联扩展。

### 横向列表与 Jira 项目筛选

- 来源：[@InTheManXG 的 PR #29](https://github.com/shay-wong/codex-panel/pull/29)，保留贡献者提交 `1cd13fa12b5993f1af98967d9b792828f595bebc` 及其后续合并记录。

- 横向列表保持每张议题卡片的内容高度，由列容器滚动，避免大量议题压缩卡片并使属性控件溢出。代码：`web/src/styles.css` 的横向列表卡片规则。
- 复用 `TaskFilterMenu` 与 `taskFilters`，从已同步 Jira 议题 `externalKey` 的项目部分生成选项。Panel 的 `projectId` 是 Jira 汇总项目，不能用于区分 JR / JD。默认不限制项目，多选取并集并与其他筛选取交集；全部项目仅清空该项，项目选择随其他筛选保存到 URL。该项不改变 Jira 同步范围，不请求真实 Jira，也不写入任务数据。
- 代码：`web/src/taskFilters.ts`、`web/src/components/TaskFilterMenu.tsx`；直接验证：`TaskFilterMenu.spec.tsx` 覆盖 JR/JD 选择、URL 回读及全部项目恢复时保留其他筛选。布局使用隔离浏览器的真实横向列表结构验证。生命周期：Fork 界面修复与筛选能力，实际安装效果待交付后确认。

关联 Jira 面板内导航（本次修复，等待上游吸收）：`web/src/components/TaskDetail.tsx` 的关联 Jira 卡片阻止普通链接整页导航，复用 `onOpenTask` → `App.openTaskDetail` 切换项目与详情，避免私有 iframe 重载后失去宿主初始化。保留 href 与现有卡片样式，不改关联数据或外部 Jira 打开入口。`web/src/components/TaskDetail.spec.tsx` 覆盖默认导航取消及目标回调；隔离组件测试和 Web 类型检查通过，安装后的现场验证待确认。用户说明沿用中英文 README、`docs/fork-capabilities.md` 的关联需求入口，新增`CHANGELOG.md` 的“未发布”日志。来源：`git log -S'关联任务沿用面板内切换' -- web/src/components/TaskDetail.tsx`；上游等价采用内部导航后移除。

项目 Key 分隔符支持（本次变更）：创建和迁移输入保留内部连字符与点号，可使用多个分段，如 `TP-A-B`、`TP-A.B`；共享 `PROJECT_ISSUE_KEY_PATTERN` 与本地/云端 API 保持一致，不接受首尾符号或相邻符号。历史编号按末尾序号恢复完整前缀，例如 `TP-A.B-1` 恢复为 `TP-A.B`；已有项目不会自动改名。验证 `test/project-issue-key.test.mjs`、本地与云端 `Project Key migration` 用例，覆盖创建、迁移、关联保留和后续编号。用户文档为中英文 README、`docs/fork-capabilities.md` 与`CHANGELOG.md` 的“未发布”日志；来源定位 `git log -S'single internal hyphens' -- server/app.mjs`。

Jira 概览卡片点击入口（本次变更，等待上游吸收）：`web/src/components/TaskDetail.tsx` 将 Jira 自身详情的概览卡片改为原生按钮，复用“关联仓库”入口的关联管理窗口，支持查看并进入执行 Issue；加载和保存期间沿用现有禁用条件。`web/src/components/TaskDetail.spec.tsx` 验证点击卡片打开窗口，再点击关联 Issue 调用导航。用户说明同步中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md`。来源：`git log -S'aria-label={text("管理 Jira 关联"' -- web/src/components/TaskDetail.tsx`；上游提供等价可点击入口后移除。


新版 Codex 集成补充（本次修复，沿用上述能力生命周期）：26.1021.31345 将执行工作树切到“工作位置 → 此计算机 → 配置本地环境 → 新建工作树”独立开关；`selectNativeWorktree` 读取关联 label 和 aria-checked，保留旧菜单路径。项目目录改读 `projectCatalog`，路径规范化调用 `workspaceRoots.read(requestId, options)`；仍在后续 host 确认真实会话 cwd。旧自动任务迁移调用 `localAutomations` 的现有 list/update 等方法，服务写失败不回退重复写，当前 Panel 自有认领队列不变。额度阻断拆到 `codex-composer-adapter`，按 primary 的 provider reader 和原生导入映射识别，只在已知本地自定义 Provider 且开关开启时跳过两项账号额度判断，保留安全策略和其余阻断。诊断分开记录 providerModulesPrepared、quotaBootstrapPrepared、quotaApplied，重载判据使用通用映射准备状态，避免额度不匹配反复重载。代码：`inject/codex-panel.user.js`、`runtime/src/injector.rs`、`runtime/src/injector/legacy.rs`；测试：`test/inject-worktree-selection.test.mjs`、`test/inject.test.mjs`、`test/injector-native-automation.test.mjs`、`injector::legacy::tests` 和 `runtime/tests/injector_smoke.rs`。用户说明：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md`。历史定位：`a2965db0`。合并时保留这些真实接口边界；上游等价支持后移除适配。当前原生目录与自动任务列表只读验证通过，真实发送、任务暂停和工作树创建不作为测试执行。

## 跨仓库原生阻塞关系

- 生命周期：长期保留。普通关系入口允许不同项目的 `blocks` / `blocked_by`，双方详情显示并跳转到真实项目，执行队列沿用原生依赖检查；父子和相关关系继续限制同项目，不合并执行上下文。
- 代码：`server/database.mjs`、`cloud/src/index.mjs`、`cloud/migrations/0015_cross_project_blocking.sql`、`web/src/components/IssueRelations.tsx`；本地启动替换旧全关系同项目触发器，Cloud 随 Worker 应用迁移。
- 验证：`test/cross-project-blocking.test.mjs` 覆盖旧触发器升级、添加/删除/双向读取、同仓库成功路径和跨仓库执行等待；`web/src/components/TaskDetail.spec.tsx` 覆盖选择器。用户文档：中英文 README、中文 `CHANGELOG.md` 与 `docs/fork-capabilities.md#cross-repository-blocking`；CLI 参考同步说明。
- 来源：当前改动，提交后用 `git log -S'crossProject?.task.id' -- web/src/components/IssueRelations.tsx` 定位。上游等价支持关系 API、选择器、数据库升级和依赖调度后可吸收；不能只放开选择器而保留服务端跨项目拒绝。

### 输入框输出吞吐与缓存命中率

- 工具栏重绘排序（2026-12-03，等待上游吸收）：原生 React 重绘可能把尾部控件追加在第三方用量栏之后，导致 Grid 将控件排入额外一行；`inject/codex-panel.user.js` 在用量栏已属于当前 footer 但不再是最后一个元素时，将原有用量栏重新移到末尾，保持运行时控件重绘后的排序，不重建控件或改变统计。真实 CSS 的隔离浏览器在 736px、360px 宽度均复现了控件落入左下方、footer 由 60px 增至 88px；修复后重绘保持 60px 且按钮坐标不变，11 项会话用量测试通过；定向用例在 `test/codex-thread-usage.test.mjs`。来源可用 `git log -S'footer.lastElementChild !== state.line' -- inject/codex-panel.user.js` 定位；合并时保留原生控件顺序，上游支持稳定的用量挂载槽后可移除。
- 统计断连恢复（本次修复，等待上游吸收）：现场确认停止按钮仍在、日志仍追加 Token，但心跳停留在旧时间；`pollThreadUsage` 在读取失败或空结果时保留已有本轮身份/统计/估算，避免后续 delta 因 turnId 丢失被忽略。旧版 `CdpConnection.close` 主动标记 closed、拒绝 pending 请求/事件等待并清理定时器，允许 `injectAll` 移除旧连接、重新接入；不等待 WebSocket close 事件，不重启 Codex。用 fake socket 复现无关闭回执时挂起，隔离日志/DOM用例验证失败和空结果后持续增量及正常校准；源码与宿主检查共 54 项通过。现场旧连接是否卡在关闭握手未取内部堆证据，不将该推断当作已证实触发原因。代码 `runtime/src/injector/cdp.rs`、`inject/codex-panel.user.js`；测试 `test/codex-thread-usage.test.mjs` 和 `usage_resets_at_turn_boundary_and_ignores_duplicates`。用户说明同步中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#native-composer-usage`；来源 `git log -S'一次回读失败不能丢失' -- inject/codex-panel.user.js`。上游等价恢复连接并保留活动统计后移除。
- 本次新增，等待上游吸收。参考 CodexPlusPlus 的本地 rollout 数据口径，按 Panel 宿主桥独立实现，不引入其扩展框架。代码：`runtime/src/injector/bridge.rs`、`inject/codex-panel.user.js`。
- Launcher“偏好设置 → 聊天 → 配置会话用量 → 显示会话用量”通过 `showThreadUsage` 持久化，默认开启；缺少该字段的既有配置也视为开启。`launcher/src/App.tsx` → `src-tauri/src/main.rs` 的 `set_launcher_preference` → 偏好文件 → injector 可信 heartbeat → 注入层 `setThreadUsageVisible`。关闭时删除用量行、清空局部统计并停止日志轮询及流事件统计；重新开启即时挂载，无需重启；首个可信 heartbeat 前不显示，避免已关闭用户启动时闪现。同一区域的默认开启项 `usageDotMatrix`（使用点阵数字）经相同保存与心跳链路即时切换字形；两种字形共用滚轮动画、统计和 12px 字号，切换时取消旧动画并直接显示当前值。
- 用量条使用速度表和数据库图标，SVG 跟随文字颜色。TPS 与缓存命中率共用 `renderUsageNumber` 的逐位滚轮：每个指标只保存一个实时目标和当前显示值，目标变化时更新同一动画状态，不取消重开或排队。每帧按剩余距离两倍计算期望速度，按配置上下限约束后，以 120ms 响应平滑接近；同方向更新目标保留速度，反向先归零再平滑加速，最高速度为硬上限，起停与换向过渡允许低于最低速度，越远越快、越近越慢；两项动画到达当前值后停止，活跃 TPS 仅在新正文到达时更新目标；各位按连续数值进位/借位，指针共用显示值。普通字形和 12px SVG 点阵均支持，单位和中文标签保持普通 12px 文字，前后间距沿用 3px、缓存百分号前 4px。辅助技术读取完整目标数值；初次显示、缺失值及减少动态效果时直接切换。保留新一轮清空统计的规则。日志解析返回 inProgress，依据原生 task_started/turn_started、task_complete/turn_aborted 区分进行与结束；首次有效速度产生前显示 `-- tok/s`，已有读数不因短暂停顿隐藏，缓存用量缺数据时独立显示三点跳动；结束后缺失数据不持续 loading；读取失败或空结果保留已有本轮状态及估算，后续同轮增量仍可更新，减少动态效果时三点静止。
- 日志文件名兼容原生的 `会话ID.jsonl` 和 `会话ID_附加UUID.jsonl`；仍校验原生返回的会话 ID 与文件名，不接受其他会话文件。对应回归覆盖普通文件名、附加 UUID 和不匹配 ID。
- 只读本地原生会话，不接受前端文件路径；缓存命中率继续按当前轮真实输入量加权。2026-11-24 正文接收速率：仅统计 `item/agentMessage/delta` 中当前消息最近 3 秒收到的估算 Token 总数，再除以固定 3 秒，排除思考文本、思考摘要、计划和工具内容。新版 Codex 在原生 app-server 就绪后不再通过 window 的 mcp-notification 广播正文 delta，统计从现有 `nativeDesktopServices().appServerManagers.dup()` 监听 local manager 就绪、复制 manager，同时订阅 `turn/started`、`item/agentMessage/delta`、`thread/tokenUsage/updated` 和 `turn/completed`。32874 的窗口广播可能漏掉轮次事件，导致本轮正文因轮次 ID 不匹配而被丢弃。直连启用后四种通知均按同一通道处理，旧版无原生管理器时沿用窗口广播。关闭统计、输入框全部消失或销毁注入时释放 pending/resolved 订阅 lease 与复制的 client；RPC 断开后由后续轮询重新接入。固定窗口优先使用原生订阅 listener 第二参数 `receivedAtMs` 的 Unix 毫秒时间作为原始接收时刻；旧版没有该值时才回退到本地 `Date.now()`，避免界面排队投递把不同接收时刻的片段合并到同一时刻。`recordUsageDelta` 只在新正文到达时计算并保存读数；`currentUsageSpeed` 两次到达之间返回保存值，不随每帧经过时间降低分母对应的速率。现场已观察到正文片段在 2ms 内集中到达，旧的两个时间点/250ms 门槛使整条回复持续显示 `--`。不再对回调间隔求导或设置最小采样间隔，首批正文即可给出接收速率，避免毫秒级分母产生虚高值。每批到达时只保留该消息最近 3 秒内的片段，空档不重新计算或隐藏读数。正文消息 `itemId` 变化时重建窗口，首批片段立即更新，在此之前保留上一读数；新一轮开始时清空，收到正文前显示 `-- tok/s`。完成直接返回最后有效值，不再按最后输出时刻重算分母；没有有效值的已结束会话和未观察到采样的历史会话显示 `--`。此前按回调时间差测速及短流完成放宽采样时长的规则均由固定接收窗口替代，结束时不重新计算。实时采样独立于本轮 pendingTokens，原生用量补报与每秒日志回读只更新总量和缓存率，不进入正文速度窗口。ASCII 仍按 4 字符/token、其他字符按 1 字符/token 估算；该值是正文接收速率，客户端合并传输无法还原模型原始生成时间，短回复读数不能用于估算后台吞吐，也不能计量不可见的模型思考；不加约等号，仅在 tooltip 明示正文估算。原生通知继续核对宿主、线程和轮 ID，异步回读不覆盖更新的流事件；首页和远端会话不继承本地读数。动画沿用用户配置，到达最新目标即停帧。验证入口为 `test/codex-thread-usage.test.mjs` 的正文输入框和动画用例，核对新版直连正文通知、旧版广播兼容与去重、摘要排除、稳定输出、固定三秒计数、首批及集中到达显示、跨消息保留、结束保留和缓存率更新；80 项用量与注入检查通过；隔离浏览器复现 2ms 批量正文显示 55.4 tok/s。本机已安装 Apple 开发证书签名的 Build 3，并在真实输入框观察到原生正文产生 37.4 tok/s、结束后保持；未用模拟事件替代实机结果。用户说明同步中英文 README、中文 CHANGELOG 和能力索引。来源可用 `git log -S'recordUsageDelta' -- inject/codex-panel.user.js` 定位；上游提供等价正文实时统计后可移除。
- 验证：`test/codex-thread-usage.test.mjs` 的隔离日志、宿主校验、输入框显示与首页清理，以及宿主桥原有检查；静态隔离浏览器验证布局。实际 Codex 安装后显示尚待确认。用户说明同步中英文 README、中文 CHANGELOG 和 `docs/fork-capabilities.md`；上游具有等价指标后移除此差异。当前环境无 fork-doc 技能，按维护契约手动同步。
- 本次滚轮验证：复用 `test/codex-thread-usage.test.mjs` 的输入框显示用例，在新建临时数据目录与工作区运行通过；隔离浏览器直接载入当前共享渲染代码和模拟宿主数据，验证 TPS 与缓存命中率递增、递减、99.9 → 100.0 进位及字形切换。未新增回归测试。经用户授权使用仓库安装器构建并安装至 `~/Applications/Codex Panel.app`；App 与内置 Node 验签通过，App 和固定 runtime 中的注入脚本与源码 SHA-256 一致，重启 Panel 后受管控制接口返回 `ready: true`。真实会话中的动画观感仍由用户确认。
- 滚轮对齐修复：实际 Codex renderer 中，行内滚轮基线使数字中心比标签、单位低 6.5px。统计行及速度、缓存两组标签改用 Flex 垂直居中，移除滚轮的行内基线偏移；重新安装后读取实际 renderer，两个指标的数字、标签与单位中心差均为 0px，保留滚轮动画。
- 速度表指针：表盘与指针拆成独立 SVG path，指针围绕 (12,15) 旋转；`renderUsageNumber` 复用逐帧插值数值驱动指针，0–100 tok/s 对应 -90° 至 90°，超过上限时仅指针停在右端，数字仍显示实际速度；首次显示及减少动态效果直接定位，无数据时指针归零。宿主和统计口径不变。隔离模拟宿主验证升降、中间帧、缺失值和满量程，既有输入框检查通过；已安装用户指定的 0–100 刻度版本，核对 App 脚本与源码一致、受管状态 ready，并在真实会话采样中观察到指针随 TPS 变化。
- 会话用量位置：Launcher“偏好设置 → 聊天 → 配置会话用量”提供输入框上方/输入框工具栏，沿用 `threadUsageAboveComposer` 布尔偏好（默认 false 为工具栏），无需迁移。`pollThreadUsage` 从当前输入框的 `[data-composer-trailing-controls]` 定位底部工具栏，统计行与左右原生控件等距。两侧空档容纳不下统计时，用量栏在控件下方居中另起一行。上方模式及旧布局无挂载点时使用 before/after，保留会话身份与动画。工具栏宽度不足时隐藏可视缓存前缀并保留可访问文本。代码：`inject/codex-panel.user.js`、`launcher/src/App.tsx`。此前在隔离浏览器验证了 736/620/520px 下的避让和位置切换。build 33106 的等距布局验证见下条。
- 本次用量问题在 Codex 26.1123.101703（build 33106）复现。`positionUsageInToolbar` 取左右控件内侧边缘的中点，同排右侧包含原生上下文窗口圆环。`ResizeObserver` 随数字显示宽度或工具栏尺寸变化重新定位，行内垂直位置相对工具栏底部计算。空档容不下统计时在控件下方居中。`onUsageNotification` 在订阅错过 `turn/started` 时用收到的第一段本轮 `item/agentMessage/delta` 建立 3 秒采样窗口。只读测量发现圆环与原统计行重叠。工作树修复按 33106 的工具栏结构在隔离 Chromium 中复放。736px 时保持同排，左右净间距为 63.492px 和 63.508px。580px 时在控件下方居中，统计行中线与输入框中线相差 0.008px。`test/codex-thread-usage.test.mjs` 覆盖晚订阅。隔离浏览器复用 33106 的原生 RPC 模块和两段 MessagePort 传输合成通知，正常订阅和错过轮开始都显示 33.3 → 66.7 tok/s，完成后保留 66.7 tok/s 和 97.4% 缓存命中率。已安装版本用于现场只读测量，修复验证基于工作树。用户说明见[英文 README](README.md)、[中文 README](README.zh-CN.md)、[能力索引](docs/fork-capabilities.md#native-composer-usage)和[中文变更日志](CHANGELOG.md#未发布)。
- 数字速度配置：偏好设置“数字变化速度”保存 `usageAnimationMinSpeed` / `usageAnimationMaxSpeed`，默认 5/40 刻度每秒。`set_usage_animation_speeds` 验证有限数、最低大于 0、最高不低于最低，然后通过既有 `update_preferences` 原子保存两项；缺字段按默认值读取。心跳传递配置，注入层验证后更新速率，正在运行的动画下一帧即采用；不重置显示值、位置或字形。隔离实际渲染代码验证目标覆盖、立即反向、速度上下限、动态改速、到达及进位；隔离 Launcher 验证保存重读和无效区间提示，既有输入框和 Launcher 检查通过。已安装到本机，App 内两份脚本与源码一致、受管状态 ready，原生偏好界面已显示最低/最高速度字段。
- 集中设置窗口：偏好页的“配置会话用量”打开与模型设置一致的 Radix Dialog，将显示开关、位置选择、点阵样式与数字速度四组原有控件移入；显示项继续即时保存，速度保留“保存速度”。窗口内显示保存错误，关闭后重新打开读取已保存速度；背景内容区锁定滚动。复用原保存命令及偏好字段，不新增数据迁移或原生窗口进程。代码 `launcher/src/App.tsx`、`launcher/src/launcher.css`；隔离浏览器验证统一入口、四组控件、窗口内错误、保存与重开，类型检查和既有 Launcher 检查通过。已安装本机，确认统一入口可见、受管状态 ready。
- 速度连续性修复：真实 renderer 采样观察到目标更新时速度从约 -0.2 跳到 20 刻度/秒，并出现最长约 117ms 的帧间隔。动画状态保留有符号 velocity，同方向目标变化只调整期望速度；反向行为采用下述惯性修复规则；按实际帧间隔积分，取消原 50ms 截断。每位预建含首尾重复数字的滚动条，运动中只改 transform，不再逐帧重建 SVG。针对性用例覆盖更新与反向时速度连续；隔离一秒运动对比 SVG 新建量 3793 → 0。活跃轮次保留 `currentUsageSpeed` 的未舍入 TPS 和滚轮连续小数位置，日志仍按原频率读取；目标到达与回落顺序历史上采用下条规则，现由 2026-11-24 的正文实时采样要求替代，读数到达后停止。针对性检查同时覆盖无新宿主响应时继续更新、活跃目标保留连续小数位置和完成后收敛。最终版本已安装并核对源码一致及 ready；实际活跃会话 4.5 秒采样取得 255 帧，帧间隔中位约 16.7ms、最长 50ms，最长静止 0ms（单次现场样本）。

- TPS 到达顺序（2026-11-05，历史行为，已由 2026-11-23 实时窗口要求替代）：按用户当时明确要求，新 Token 或真实用量校准改变数据样本时锁定本次目标，重复轮询与经过时间不压低未到达目标；到达后才按本轮已知 Token 与经过时间回落，新样本立即替换尚未到达的目标。`renderUsageNumber` 保留样本键和追赶标记，沿用已有动画与速率配置；流式 delta 及时更新目标，数字和指针共用显示值，完成后收敛到最终均速。`test/codex-thread-usage.test.mjs` 先复现目标提前下降，再验证到达 80 后回落、重复样本不打断、新样本替换及完成后停止，7 项用量检查通过。使用本机 0.5/50 速率配置隔离回放，40 → 80 在 2.40 秒到达 80，2.42 秒首次回落；未改变统计口径、宿主接口或用户配置。 已通过现有安装流程更新当前 macOS App，签名校验通过，受管状态确认 ready 且加载源码一致；真实会话的显示效果由用户确认。

- TPS 反向惯性修复（2026-11-05）：临时日志确认新目标 21.518 到达时旧速度仍为 -0.4，导致显示 21.436 → 21.425 后才回升；首批当前会话记录中出现 14 次同类下探。共用动画在旧速度与目标方向相反时将速度归零，再沿用原有 120ms 平滑加速，同方向更新仍保留速度。既有用量检查补充下调目标不再上冲、回落中新目标上调不再下探的断言，先失败后通过；7 项用量检查全部通过。定位所需的 `[panel.tps-debug]` 日志、临时来源字段和 injector 转发已删除，已采集的诊断文件保留。 真实样本隔离回放的前 80ms 由旧版 21.436 → 21.424333 改为 21.436 → 21.446166；已安装到当前 macOS App，签名与受管 source hash 校验通过。

### 通过 Panel 完成 Codex 更新重启

- 版本列表的适配状态与选包优先级分开维护（长期保留）。[版本数据](runtime/src/codex_update.rs) 按架构、版本和构建号匹配适配记录，缺少记录时显示「未验证」。[启动器](launcher/src/App.tsx) 只在当前版本待验证、部分适配或适配失败时优先显示本机状态。本机检查通过仍按内置记录显示，避免未收录的版本误标「已适配」。用[启动器组件测试](launcher/src/App.spec.tsx)核对已连接且检查通过、缺少记录的当前版本。本次修正可用 `git log -S'installed && phase === "ready"' -- launcher/src/App.tsx` 定位。下载大小来自实际选用的增量包或完整包，下载后随元数据保留。合并时保留原有 `verified` 选包顺序，以 `git log -S'CodexVersionOption' -- launcher/src/App.tsx` 定位。隔离验证覆盖包类型和大小、当前版本、回退与已下载操作。上游提供等价展示后可移除。[版本列表](docs/fork-capabilities.md#codex-updates-through-panel)

- 未连接时手动更新和回退（本次变更，长期保留）。为避免新版 Codex 启动或注入失败时无法回退，[启动器](src-tauri/src/main.rs) 通过[独立更新服务](src-tauri/src/codex_update_service.rs)的私有输入输出通道调用 [`codex-panel-runtime codex-update`](runtime/src/main.rs)。独立更新进程持有检查结果与下载任务，恢复已验证的暂存包。原路径换版后重新读取本机版本和暂存包，按应用的 CFBundleExecutable 判断 Codex 是否仍在运行。注入器仅提供可选的频道、套餐和原生更新状态。未连接时仅手动检查，使用官方稳定版的 `free` 清单。不得据此推断原生更新器空闲。合并时保留这条独立路径，用 [Launcher 组件](launcher/src/App.spec.tsx)、[Rust 更新器](runtime/src/codex_update.rs) 和 [独立检查](runtime/src/injector.rs) 中的 `codex_updates_work_without_injection_and_use_native_rollout_when_connected` 核对停服后选旧版、下载完整包和按所选构建回退。以 `git log -S'"codex-update"' -- runtime/src/main.rs` 定位。上游具备等价的断连恢复能力和验证后再评估移除。

- 历史适配记录（本次变更，等待上游吸收）。[版本列表](runtime/src/codex_update.rs) 仅在 macOS arm64 增补四项展示记录。26.1111.21308（27194）与 26.1117.41037（29803）见本文「旧版会话标签语义契约恢复」，26.1120.50957（30866）见「原生适配后台进度与并发」，26.1201.41126（33981）依据当时的完整归档扫描。各版本的架构和构建号分别与官方清单 [27194](https://persistent.oaistatic.com/codex-app-prod/appcast-26.1111.21308.xml)、[29803](https://persistent.oaistatic.com/codex-app-prod/appcast-26.1117.41037.xml)、[30866](https://persistent.oaistatic.com/codex-app-prod/appcast-26.1120.50957.xml)、[33981](https://persistent.oaistatic.com/codex-app-prod/appcast-26.1201.41126.xml) 对应。仅记录当时完整源码包的适配准备结果，不持久化本机检测结果，不扩展清单、架构或默认选包优先级。合并时核对 `version_row` 的 `adaptation` 与 `verified` 仍各自生效，本机检查通过也保留版本清单中的标记。以 `git log -S'26.1120.50957' -- runtime/src/codex_update.rs` 定位。上游具备等价记录和验证后可移除。[用户说明](docs/fork-capabilities.md#codex-updates-through-panel)

- 已连接时，检查更新通过共用的 App Server 通道发送 `account/read`，为官方清单查询取得当前账号套餐。Build 36969 使用 Electron 消息，Build 40556 使用 `appServer.request`。隔离测试覆盖两种通道的账号响应，当前改动待在已安装应用复验。 [桥接测试](test/injector.test.mjs) · [用户说明](docs/fork-capabilities.md#codex-updates-through-panel)

- 网络错误提示：`scripts/codex-update-transport.mjs` 将 macOS `NSURLErrorDomain` 原始诊断写入现有运行日志，对检查和下载入口只返回简短的网络重试提示；官方地址、增量包和验签等业务错误继续保留原有原因。`test/codex-update-transport.test.mjs` 用子进程错误验证提示与日志，用户说明见中英文 README、中文 `CHANGELOG.md` 及 `docs/fork-capabilities.md#codex-updates-through-panel`。沿用本节生命周期，变更定位 `git log -S'Network request failed:' -- scripts/codex-update-transport.mjs`。

- 长期保留。macOS Codex 更新卡片常驻，Rust `UpdateManager::check` 直接读取官方 appcast，按数字构建号、架构和最低 macOS 要求判断可用版本。连接后从当前原生 AppScope 读取稳定或测试版设置及组织策略。检查请求保留账号 plan type，账号读取失败、缺少套餐或返回 `unknown` 时使用公开的 `free` 分流，避免临时账号读取异常隐藏版本。原生跳过记录独立保存。自动检查在连接后及保持连接期间每 15 分钟异步查询，手动检查绕过已完成缓存。无效清单或读取失败显示错误，35 秒未完成允许重试，迟到响应不覆盖新结果。原生更新订阅提供已下载和下载中的状态。以隔离清单、原生频道和手动刷新验证检查路径。
- `launcher/src/App.tsx` 的下载按钮通过 `download_codex_update` 和 `download-codex-update` 交给 Rust `runtime/src/codex_update.rs`。下载复用本次检查的官方清单，由 `CodexTransport` 使用 macOS URLSessionDataTask 传输。增量包须匹配所选构建和当前 `deltaFrom`，并核对 Sparkle 的权限、大小和语言要求。完整包从同一兼容条目取得。两种包均核对长度及官方 Ed25519 签名，再在独立目录中通过 Sparkle BinaryDelta 合成新版或解压 ZIP。应用的版本、构建号、架构及 App/CLI 官方签名通过检查后，提交为 `data/codex-update/staged/ChatGPT.app` 并提供安装按钮。下载不要求 Codex 运行。Panel 提供暂停、HTTP Range 续传和取消，准备与验签期间仍可取消。未完成下载的续传限当前 Panel 运行期间。下载按钮保留下载图标，安装并重启保留安装包图标，暂停与取消间距为 8px。
- `install_codex_update` 进入 `restart_launcher`，确认前后分别核对 `codex-update-status` 与所选构建。Codex 已退出时可直接确认安装 Panel 暂存包。若 Codex 仍在运行且无法确认原生更新状态，提示先退出 Codex 再重试，不能要求先重连。发现 Sparkle 正在下载或已有待安装更新时，不退出 Codex，不替换应用。经确认且无冲突后，暂停重连并按需正常退出 Codex，由 [安装器](src-tauri/src/codex_update.rs) 在同卷复制、再次验签并替换，失败回滚，成功后由 Panel 启动。仅安装 Codex 自身下载的更新时仍需连接，走 Sparkle 退出安装路径，验证下载品牌、bundle 变化和官方 App/CLI 签名，两分钟超时不自动启动。
- `scripts/prepare-rust-app.mjs` 为 macOS App 打包 `tools/BinaryDelta`、`tools/Sparkle-LICENSE` 和双架构 `tools/CodexTransport`。Sparkle 2.9.1 工具来源、最多三次网络重试和固定 SHA-256 由 `scripts/prepare-codex-delta.mjs` 管理。生产工具仅访问官方 HTTPS 域名，回环 HTTP 限隔离测试编译。运行时通过私有通道向启动器报告更新状态。macOS 下载及解压写入 Panel 暂存目录，安装需要应用所在目录可写。`scripts/codex-update-download.mjs` 等旧 Node 下载模块保留增量包路径供历史对照，完整 ZIP 由 Rust 运行时处理。
- 定向验证使用 `codex_update` Rust 模块、Launcher 组件检查及隔离清单、签名与一次性 App 目录。维护时核对选出的包与版本列表一致，并检查 ZIP 和增量包共用的验签、暂存、保留原包及安装契约。实际官方包下载与安装升级需要单独验证。上游原生接口支持直接下载并保留 Panel 启动参数后重新评估。 [英文 README](README.md) · [中文 README](README.zh-CN.md) · [能力说明](docs/fork-capabilities.md#codex-updates-through-panel) · [更新日志](CHANGELOG.md#未发布)

### 禁止 Codex 自动更新（长期保留）

- macOS 和 Windows 均在「运行概览 → 功能与维护 → Codex 更新」提供 `disableCodexAutoUpdate`。设置缺省时开启，升级时沿用已有的布尔值。开关保存后提示通过 Panel 重启 Codex。
- macOS 开启时保存 `com.openai.codex` 偏好域中 `SUAutomaticallyUpdate` 的原值并立即写入 `false`。旧版已开启的配置在新版 Panel 启动时首次同步。此键控制自动下载安装，自动检查使用独立的原生偏好。关闭时，若当前值仍为 Panel 写入的值，则恢复原值或删除原先缺省的键。若用户或 Codex 已更改该值，保留当前值。
- 正在运行的 Codex 可能改写自动下载偏好，已下载的更新仍可能在退出时安装。保存开关后显示重启提醒。受管启动时，`start_launcher_locked` 传入 `CODEX_SPARKLE_ENABLED=false`，原生运行时通过 macOS `open --env` 传给新进程，Codex 跳过内置更新器初始化。Panel 提供手动检查、下载、验签和安装。
- Windows 启动器在 `launcher/src/App.tsx` 重用同一偏好，`runtime/src/injector/processes.rs` 启动时读取保存值，复用 `runtime/src/windows_codex.rs` 定位官方 MSIX 包声明的专属 `chatgpt-desktop.exe` 别名。开启时通过绝对别名路径启动并将 `CODEX_SPARKLE_ENABLED=false` 传给 Codex 子进程。缺少别名时使用标准包激活，并在运行日志记录缺少别名。Microsoft Store 管理其分发的更新。官方 Windows Codex `26.1123.101703` 已核对包清单和更新器初始化条件，Windows 实机验收待确认。来源可用 `git log -S'codex_execution_alias' -- runtime/src/windows_codex.rs` 定位。
- 实现在 `launcher/src/App.tsx`、`src-tauri/src/main.rs`、`src-tauri/src/codex_update.rs` 和 `runtime/src/injector/processes.rs`。验证入口为 `launcher/src/App.spec.tsx` 和隔离偏好域中的 Rust 读写检查。
- 用户说明见中英文 README、中文 `CHANGELOG.md` 和 `docs/fork-capabilities.md#codex-updates-through-panel`。通过 `git log -S'SUAutomaticallyUpdate' -- src-tauri/src/codex_update.rs` 定位原生偏好同步。合并须保留原值恢复、启动前禁用更新器和 Panel 手动更新。用户明确移除此配置或原生提供等价控制后重新评估。
- macOS 的 `disableCodexAutoUpdateCheck` 独立保存，默认关闭。它复用 `src-tauri/src/codex_update.rs` 的原值恢复逻辑，立即将 `SUEnableAutomaticChecks` 设为 `false`。Codex build 33106 的 Sparkle 初始化会将该键改回开启。Rust 注入器在每次启动 Codex 时读取此开关，复用 `CODEX_SPARKLE_ENABLED=false` 停用内置更新器。任一更新开关开启时都能停用内置更新器。
- 独立更新进程在后台状态轮询时读取同一偏好，启用开关后暂停首次及每 15 分钟的官方清单查询。`check-codex-updates` 仍发起主动检查。隔离 CDP 回放覆盖暂停、手动请求、结果回读和恢复查询。Launcher 组件及隔离浏览器验证了开关和手动入口，隔离 macOS 偏好域验证了两个原生键的独立写入与恢复。可用 `git log -S'disableCodexAutoUpdateCheck' -- runtime/src/injector/config.rs` 定位本次实现。

### 本次用量动画与计数修复

- `usageAnimationMode` 仅选择点阵动画：默认 `smooth` 连续追踪，`morph` 为 500ms 点阵变换（含加载圆点转数字）。普通数字固定 120ms 渐隐 + 180ms 渐显，隐藏动画选择和速度设置；切回点阵恢复上次选择。Launcher → `set_usage_animation_mode` → 偏好原子保存 → injector 心跳 → 注入渲染；无需重启，最低/最高速度仅连续追踪使用。
- 仅 `task_started` / `turn_started` 确认轮起点；`turn_context` 可重复，缺真实起点继续扩读至现有 8 MiB 上限，仍缺时不显示 TPS。完成日志清除残留估算，tooltip 分子包含当前估算。真实日志修复前 9009/443.519=20.3，修复后与完整读取一致为 14087/627.837=22.4 tok/s。
- 验证：`test/codex-thread-usage.test.mjs` 覆盖截断上下文、完成校准与模式/样式切换；隔离实际 Launcher 页面与模拟宿主验证保存、重读及动画。未安装、未核实用户现场视觉效果。来源：`git log -S'usageAnimationMode' -- inject/codex-panel.user.js`。与既有会话用量能力共同维护。

## 原生设置展示（2026-11-24，长期保留）

- 目的与入口：在「偏好设置 → 常用 → Codex 设置界面」选择跟随 Codex、弹窗或整页。默认 `system` 保持原生决定，`dialog` / `page` 显式选择展示方式；重新打开设置后生效，无需重启。
- 路径与不变量：`launcher/src/App.tsx` → Rust `set_native_settings_mode` → Panel 偏好 `nativeSettingsMode` → injector 心跳 → renderer runtime。只在原生设置 gate `3561799561` 的调用位置通过 `useSyncExternalStore` 读取偏好，原生 hook 始终执行；不改 Statsig 服务端状态或其他 gate。原生菜单与 Electron 导航桥共用 modal provider；直接 `/settings/*` 路由和带 `account_id` 的专用链接仍走原生整页。新适配作为独立 `settingsPresentation` 模块缓存，首次仅生成该模块，已有成功模块继续复用，图谱显示「设置界面」节点。
- 代码：`runtime/src/injector/source_ast.rs`、`runtime/src/injector/adapters.rs`、`runtime/src/injector/assets/settings_runtime.js`、`inject/codex-panel.user.js`、`launcher/src/App.tsx`、`launcher/src/NativeAdapterGraph.tsx`、`src-tauri/src/main.rs` 及运行时打包清单。展示覆盖保留语义绑定，不依赖压缩变量、模块位置或生成文件名。
- 验证：`rewrites_only_settings_gate_and_preserves_native_subscription`、`test/codex-settings-presentation.test.mjs`、`launcher/src/App.spec.tsx` 及 Rust 设置命令直接路径；真实 Codex 26.1117.41037 / build 29803 的静态匹配和原生 provider/menu 隔离验证已通过，安装后的实际 App 行为另行验收。
- 用户说明：中英文 README、`docs/fork-capabilities.md#native-settings-presentation`；发布记录：`CHANGELOG.md` 的“未发布”日志。来源：原始实现见 `69746920`。合并时保留默认原生决定、只覆盖设置展示、直接路由边界及独立缓存；上游提供等价本地展示选项后评估移除。

## 按仓库分支前缀（2026-11-24，长期保留）

- 目的与入口：原生「设置 → Git → 分支前缀」旁提供「按仓库配置…」，使用最大 640px 弹窗和分隔线列表，不加单项卡片；左侧显示仓库名及单行省略路径，右侧为前缀输入框和删除图标。列表容器不超过 470px 时输入框移至下一行占满，名称、路径与删除图标留在顶部；路径悬停或键盘聚焦可见全文。行内直接编辑，失焦或按 Enter 保存，留空保存显式空前缀。「添加」仅列出尚未配置的仓库，添加后回到列表；删除配置恢复全局，未配置时沿用全局。
- 不变量：映射保存在当前 Codex profile 的 `localStorage`（`codex-panel.repository-branch-prefixes.v1`），按原生项目 ID、来源 host 和根路径匹配目标会话，不能用当前 UI 选中的仓库改写全局设置。未配置沿用原生全局值，显式空字符串表示不加前缀，必须忽略原生 `codex/` 默认。保留其他 developer instructions 及用户显式分支名称或前缀要求。新建会话通过原生 `additionalDeveloperInstructions` 追加覆盖，普通冷恢复通过 `threadConfiguration.readDeveloperInstructions` 的结果和原生会话仓库归属再次覆盖，保留原结果其他字段；创建分支界面通过同一原生归属信号匹配，同仓库的独立 worktree 共用配置，无会话归属时才按 cwd/host 匹配根路径。原生活跃订阅会话不热更新，特殊 aeon/appearance 恢复模式保留服务端指令，不能承诺已有会话全部更新，用户需新建会话以确保当前配置生效。
- 代码：`inject/codex-panel.user.js`、`runtime/src/injector/repository.rs`、`runtime/src/injector/adapters.rs`、`runtime/src/injector/assets/repository_runtime.js`。适配沿原生调用、参数和属性绑定识别，不依赖模块位置、生成文件名或变量名。
- 验证方式：独立临时数据、工作区和浏览器中保存两个仓库的自定义与空前缀、重开及刷新持久化、恢复全局、名称建议与新建会话参数检查；静态核对真实原生工厂改写及语法，核对 `injector::adapters::tests` 和 `injector::revisions::tests`，新能力未新增回归测试。安装后的真实会话与模型创建分支须单独验收。
- 用户说明：中英文 README、`docs/fork-capabilities.md#repository-branch-prefixes`；发布记录：`CHANGELOG.md` 的“未发布”更新日志。来源：原始实现见 `86b1879b`。合并时保持全局回退、显式空前缀和目标仓库隔离；上游提供等价的仓库级前缀配置和指令路径后评估移除。

## 底部终端布局（本次恢复，等待上游吸收）

- Build 46709 的共享工作区由 [terminal.rs](runtime/src/injector/terminal.rs) 识别原生保留标志和按会话挂载的面板。[终端运行时](runtime/src/injector/assets/terminal_runtime.js) 将底部容器交给同一个原生面板组件，在各自会话中读取终端状态。非共享工作区直接挂载。隔离回放核对切回原会话时复用面板、保留高度、隐藏和淘汰。原生隐藏时仍可释放渲染器，未测真实 PTY 恢复耗时。
- Build 36969 的新版工作区已移除 `MainContentLayout`。终端适配通过原生布局标记、根组件和右侧标签渲染器识别工作区。注入点复用外层组件中由同一原生 hook 和路由键取得的作用域。整包副本的 26,965 个模块通过适配准备。隔离 Chromium 使用该包的改写结果，核对打开、收起、复用会话及右侧面板状态。安装版终端和真实 PTY 另行核验。
- 目的与入口：「偏好设置 → 常用 → 终端布局」复用相邻原生设置展示项的下拉控件，提供「跟随 Codex」（`system`）、「底部」（`bottom`，默认）与「右侧」（`right`）；通过 `set_terminal_layout` 保存 `terminalLayout` 枚举，连接且终端适配就绪后经现有心跳即时切换，通常在两秒内；不标记需重启，不刷新界面或重建适配缓存。新版仅有原生右侧终端时，跟随 Codex 和右侧均用原生右侧布局；旧版保留原生双布局实现、默认位置及能力限制。新旧路径都迁移已有终端标签，保留会话 ID、内容标识与标签状态，不重新创建或关闭会话。
- 不变量：独立底部 controller 与右侧文件标签并存；复用原生终端会话、标签渲染和上边缘缩放，不重建 PTY。收起保留会话，关闭单标签仍走原生关闭与撤销路径；底部操作不得修改右侧活动文件或全宽状态。保留原生及用户配置的终端快捷键，不写用户的 keybindings 文件。保持 Codex 的 `toggleTerminalPanel`、会话选择与聚焦请求。新版 `TerminalPanel` 的焦点判断只映射所选布局的可见状态、焦点区域名和活动标签控制器，Panel 不直接聚焦输入框。用 `git log -S'fn terminal_focus(' -- runtime/src/injector/terminal.rs` 定位本次修改。
- 代码与打包：`launcher/src/App.tsx` → `src-tauri/src/main.rs` 保存 `terminalLayout` → `runtime/src/injector/bridge.rs` 心跳 → `inject/codex-panel.user.js` 调用终端运行时 `setLayout`；`runtime/src/injector/adapters.rs` 注册 `terminal`，`runtime/src/injector/terminal.rs` 改写原生工厂并提供响应式布局读取。新版通过原生 detach、signals 及 replace 重绑目标渲染闭包，旧版使用原生 `moveTabTo`；`runtime/src/injector/assets/terminal_runtime.js` 编译嵌入 Rust runtime，图谱入口保留在 `launcher/src/NativeAdapterGraph.tsx`。`scripts/prepare-rust-app.mjs` 打包原生 runtime，不再携带 Node 或主机 `.mjs`。定位仍遵循原生语法绑定、导出与调用关系，不按模块 ID 或代码位置匹配。
- 统一刷新连接保留：Codex 主窗口可能在应用适配的刷新期间短暂从 targets 消失。`runtime/src/injector.rs` 的目标清理保留未关闭且正在应用适配的连接，避免主动关闭导致 Fetch 入口拦截丢失、终端仍使用右侧布局；已关闭连接仍清理，应用完成或既有超时后恢复普通清理。验证见 `applying_reload_retains_a_temporarily_missing_target` 和 `runtime/tests/injector_smoke.rs`。修前右侧布局及错误就绪状态已隔离复现；安装现场的触发过程仍未确认，不将隔离验证称为现场验收。
- 验证方式：Rust 终端适配直接契约检查、原生 factory/controller 隔离自检，以及临时数据和一次性工作区中的浏览器主路径；核对三态设置保存、即时切换、已有标签迁移、底部与右侧文件同时显示、标签关闭、收起保留与拖动高度。本次 build 30866 / build 27194 的隔离原生 factory 复放已确认切换保留 session、内容标识及标签状态，切换本身关闭调用为 0；旧版同时保留能力门禁与新建终端方向。Rust 注入集成入口为 `runtime/tests/injector_smoke.rs`。上述为验证范围，执行结果由本次交付记录；未承诺已安装 App、真实 PTY 或重启后的会话恢复。
- 用户说明：中英文 README、`docs/fork-capabilities.md#bottom-terminal-layout`；发布记录：中文 `CHANGELOG.md` 的“未发布”。原始实现用 `1d097093` 定位；Rust 人工迁移用 `git log -- runtime/src/injector/terminal.rs` 定位；本次运行时切换用 `8df9e90c` 定位。合并时保持原生会话关闭路径及底部/右侧状态隔离；原生重新提供等价底部终端后评估移除。

## 会话快捷短语（2026-11-05，长期保留）

- 目的：实现用户确认的“轻量列表” demo，在会话右侧项目摘要下方直接发送常用短语。
- 路径：`inject/codex-panel.user.js` 的 `syncQuickPhrases` 在当前会话中独立显示列表；摘要可用时挂到其动画父容器，隐藏或缺失时使用独立的右上方位置；配置窗口按行写入当前 Codex profile 的 `localStorage`（`codex-panel.quick-phrases.v1`）；`sendQuickPhrase` 查找当前会话编辑器的原生 `composerController`，调用 `setPromptText` 还原文字和 Skill 引用并聚焦输入框，按当前模式选择仅填入，或派发现有原生 `run-command` 的 `composer.queue` / `composer.steer`。没有新增 host API、数据库结构或 Launcher 配置。
- 不变量：当前 profile 内保留共用基础列表，同一原生项目下的会话与 worktree 共用仓库覆盖；覆盖是整份替换，空列表也保留，无覆盖或无项目时用基础列表，空行忽略；沿用当前输入框模型和权限，不覆盖草稿或附件；原生 `submitReady` 为 false 时保留已填入短语并提示，不把异步命令派发当成实际提交成功。新会话 `home` 和已有会话 `thread` 均显示列表；无可见 Codex 输入框的页面、已打开的 Panel 及可见的原生右侧内容栏不显示列表；上方浮窗隐藏不控制快捷短语的显示。仅修改 DOM 注入，不修改官方 App 包。
- 运行中动作（2026-11-21）：卡片与配置弹窗复用 `createQuickPhraseActionControl`，以文本显示当前模式，旁边只保留有内边距的切换图标按钮，两处模式和下方说明立即同步，说明区分仅填入、任务后排队和即时引导及空闲时发送，切换不重建编辑器或清空未保存短语，点击依次循环加入队列（默认）、直接引导和填入输入框，选择写入当前 profile 的 `codex-panel.quick-phrases.action.v1`，跨仓库共用，不改变仓库短语存储键；先还原完整引用、聚焦同一个 composer，再等待更新并沿用原生 `composer.queue` / `composer.steer` 命令，忙碌时排队或引导、空闲和首页正常发送，不按 Send/发送按钮文字猜测。保留现有草稿及附件检查、当前会话校验和原生提交检查。29803 的原生命令注册及队列意图以抽取的未改动函数配本地替身复放；`test/inject-quick-phrases.test.mjs` 和隔离原生 PM 浏览器验证三种动作、忙碌按钮、刷新持久化及空闲发送，未向真实会话发送。来源 `git log -S'QUICK_PHRASES_ACTION_KEY' -- inject/codex-panel.user.js`；上游具备等价快捷短语动作后可随本能力评估移除。
- 点击发送时只切换现有短语按钮的禁用状态，不重建原生 Skill 标签；输入框短暂不可用或控制器暂时未读到时保留已有图标和颜色，取得新的有效会话控制器后才重绘。`contenteditable` 和 composer 属性变化会触发重新同步。隔离 JSDOM 复放核对发送前后标签节点、图标创建次数、禁用状态和队列命令。
- 仓库配置与 Skill 命令（2026-11-20）：当前仓库页签读取原生目录的实际仓库名称，目录未就绪时先显示“当前仓库”，异步结果只更新同一项目仍连接的页签，不展示内部 ID，不改变原 projectId 和存储键。配置弹窗顶部保留基础和当前仓库两个主要 Tab，采用底部分隔线与选中下划线的页签外观，无项目时初始只显示基础；“其他仓库…”合并原生本地/远端项目目录及已保存的仓库覆盖，每次选择按 projectId 查找或附加独立仓库 Tab，已打开的仓库只切换焦点，不替换其他页签；页签横向滚动且不设数量上限，保存和恢复基础均取该 Tab 的 projectId，不切换原生会话或草稿；基础沿用 `codex-panel.quick-phrases.v1`，仓库条目写入其 `.project.<encoded projectId>` 键；“恢复基础配置”只移除当前仓库键。当前项目从同会话的项目组、项目 header React `group.threadKeys`、原生 `threadProjectAssignments.readMemberships` 或 home 的显式路由项目/实时选择取得，不沿用上个会话的缓存；折叠项目或从 Recent 打开自动归组会话时仍读取原生已计算的 group，保留仓库覆盖；切换原生路由或项目后重绘。配置区为独立原生 ProseMirror 视图，通过独立解析上下文将 `plainTextMode` 固定为 true，复用当前 controller 的 `parsePromptText`、schema 和 `inlineMentionIconRegistry.createPlugin` 显示原生标签及图标；一行固定为一个 paragraph，不改变会话原有 Markdown 模式，Enter 分行、粘贴 Skill 链接即还原引用；保存调用 `getPersistedText` 读取独立 doc，关闭只销毁独立视图，不写入真实草稿，不复制其发送或持久化插件。“应用到所有自定义仓库…”先打开独立短语选择框，从当前完整编辑文档（含未保存内容）序列化候选，忽略编辑器光标和文本选区；初始不选，支持多选、全选和确认数量，只有确认后追加所选项到所有已有 `.project.` 配置键。保留其他条目，按完整条目去重，不创建新覆盖，也不改基础列表；取消和 Escape 不写入，部分失败时明确提示未全部完成。命令原文保留 Markdown Skill 链接；卡片和编辑器共用原生 schema/spec 与图标 registry，重绘、换 controller 或销毁时释放图标视图。保存和应用到所有仓库统一用 `quickPhrasesText`，在独立 transaction 中补全原生 `promptLinkLabel` 的 label/icon 查询信息，避免原生 plain 序列化丢失插入标签的 displayName/skillIcon；不修改活动编辑文档，重新打开及卡片均保留原生显示。复用当前安装原生 controller 的 `setPromptText` 和 `skillMention` 解析，纯 Skill 与附带文字均不新增 host API。来源定位：`git log -S'quickPhrasesStorageKey' -- inject/codex-panel.user.js`。沿用 `test/inject-quick-phrases.test.mjs` 与导航检查，新增能力通过隔离浏览器直接路径验证，不新增回归测试。
- 「最近」会话的仓库识别（本次修复）。侧栏及原生会话归属未提供项目时，`syncQuickPhrasesProject` 通过 `thread/read` 读取当前本地会话的工作目录。工作目录在本地主机的原生项目目录中唯一匹配时，复用该项目的 `projectId` 和原有仓库短语。没有唯一匹配或明确标为无项目的会话使用基础列表。切换会话后丢弃前一会话的查询结果。配置中的 `quickPhraseSkills` 优先使用原生输入框提供的工作目录，已有会话缺少该字段时读取 `thread/read`。按当前主机及工作目录查询 `skills/list`，包括项目第二个及后续根目录。上游提供等价的仓库识别及 Skill 查询后可移除该补充。[注入脚本](inject/codex-panel.user.js) · [定向测试](test/inject-quick-phrases.test.mjs) · [用户说明](docs/fork-capabilities.md#quick-phrases) · [更新日志](CHANGELOG.md)
- Build 43690 在关闭摘要后保留动画容器，容器仍有尺寸。`syncQuickPhrasesNow` 排除自身或祖先带有 `inert`、`hidden` 或 `aria-hidden="true"` 的摘要。合并时保留这一判断。[快捷短语测试](test/inject-quick-phrases.test.mjs) 覆盖保留节点时的关闭和重开，隔离 Chromium 验证了关闭浮层和停靠摘要后点击短语仍能填入。
- 独立显示修复：用户报告浮窗隐藏导致快捷短语消失，移除 `!summary` 隐藏条件，为摘要缺失设置独立位置。`test/inject-quick-phrases.test.mjs` 先复现失败，再验证摘要隐藏、显示、移除后的列表可见与点击发送；使用临时数据和工作区，在隔离浏览器中验证隐藏浮窗后仍可点击发送。按此前安装授权同步到当前安装，保留本机短语配置；未创建新版本 tag。
- 新会话修复：原选择器仅匹配 `data-composer-placement="thread"`，导致尚无会话 ID 的首页不显示列表；`quickPhraseComposer` 同时识别可见的 `home` 输入框，显示与原生发送共用该选择。上述针对性检查扩展到 `home`，先失败后通过，并保留已有会话用例；隔离浏览器确认新会话显示和首条短语发送，安装后仍由用户确认真实 App 的发送效果。
- 浮窗样式：快捷短语容器复用原生 island 浮层的 `rounded-2xl bg-surface-elevated-secondary electron:elevation-prominent`，仅调整容器留白为 16px。独立挂载、新会话、保存与发送逻辑不变；隔离浏览器使用当前安装包 CSS，确认与项目浮窗的背景、圆角和阴影一致，并验证上方浮窗隐藏后仍可点击发送。纯样式变更未新增测试。
- 点击短语时的错误提示由 [适配器](runtime/src/injector/adapters.rs) 的 `build_services` 识别原生通知服务的读取函数。[注入脚本](inject/codex-panel.user.js) 的 `sendQuickPhrase` 遇到草稿、附件或提交错误时，通过 `showQuickPhraseError` 调用当前窗口的 `danger`，相同提示复用同一 ID，约 5 秒后消失。合并时保留当前窗口的服务绑定，勿另建通知实例。来源 `git log -S'showQuickPhraseError' -- inject/codex-panel.user.js`。
- 原生通知不可用时，点击短语的错误在卡片内显示约 5 秒。空的 `.codex-panel-phrases-status` 不占空间，底部保留 16px 内边距。`setQuickPhraseStatus` 用 180ms 同步过渡高度、上边距和透明度，开启减少动态效果时直接切换。配置弹窗仍在原处提示错误。来源 `git log -S'phrases-status:empty' -- inject/codex-panel.user.js`。
- 右侧内容栏避让：`syncQuickPhrases` 检查可见的 `aside[data-app-shell-focus-area="right-panel"]`，文件或预览栏打开时隐藏快捷短语及其配置窗口，关闭后恢复。此标记来自当前原生 `GLt` 内容栏组件；不改变左侧项目导航。`test/inject-quick-phrases.test.mjs` 为 home/thread 两种输入框复现打开后仍显示的问题，修复后两项通过；隔离浏览器验证打开隐藏、关闭恢复及恢复后发送。
- 收起：快捷短语根容器使用原生 `details` / `summary`，默认展开；点击标题或键盘 Enter 切换，收起仅保留标题、配置入口和方向箭头。配置按钮取消 summary 的默认切换动作，关闭配置后保留原折叠状态。复用已有 DOM，在会话切换和右侧栏暂时隐藏期间保留状态，页面重载后恢复默认展开，不增加持久化字段。隔离浏览器验证收起、收起时配置、键盘展开与展开后发送；两项既有快捷短语检查通过，未新增测试。
- 动画同步：摘要可用时共用原生动画父容器，不再延迟追踪屏幕坐标；缺少摘要时保留独立定位。节点发现合并到下一帧，保留新会话、折叠卡片及右侧栏避让。
- 弹窗居中修复：原生 CSS 的 `*,:after,:before,::backdrop{margin:0}` 清除了浏览器 dialog 的自动外边距；`.codex-panel-phrases-dialog` 明确设置 `margin:auto`。使用当前安装包 CSS 和实际注入脚本在隔离浏览器复现 `(0,0)` 偏位，修复后 1280×720 视窗内横纵中心偏差均为 0px；不改变配置和发送逻辑。
- 验证：实际注入脚本的语法检查，以及隔离临时数据、工作区和独立 origin 中的配置 → 保存 → 刷新 → 点击发送路径。已只读核实当前安装版的摘要节点和 ProseMirror 编辑器父级 React controller；未向真实会话发送消息，未新增回归测试。按用户随后授权，已安装到 `~/Applications/Codex Panel.app`，更新资源清单并通过深度严格签名校验；保留现有 Launcher/Node 二进制，通过现有安装流程重连原 Codex 实例。运行控制通道确认 ready，实际加载的组合 source hash 与已安装源码一致。工具安全限制禁止直接访问 Codex 窗口，真实界面点击发送、Windows/Linux 仍待确认。
- 用户入口：中英文 README；详细说明及索引：`docs/fork-capabilities.md#quick-phrases`；更新日志：中文 `CHANGELOG.md`。
- 发布前检查：`test/inject.test.mjs`、`test/inject-usage-banner.test.mjs`、`test/inject-composer-preparation.test.mjs` 共 74 项既有检查通过；本地审查确认修改局限于快捷短语 DOM、当前输入框发送和本地配置，不调整原生宿主 API。
- 来源：2026-11-05 用户要求按已确认 demo 实现，当前 `codex/quick-phrases` 分支。合并时保留本地存储键、当前会话定位和原生发送路径；上游提供等价的快捷短语配置与发送能力后重新评估移除。当前无 fork-doc 技能，按本文件维护契约手动同步。


### 显式跨会话接手（本次修复，等待上游吸收）

用户明确要求在当前会话实现或接手任务时，Manage Panel 使用 `conversation bind ISSUE_ID --replace-thread-id OLD_ID`；API 核对旧 ID 与最新绑定相同才更新，默认绑定仍拒绝覆盖。新身份复用宿主解析；同一数据库事务保存带旧完整绑定的交接评论，使旧会话继续出现在活动区。状态、Spec、分支和工作树不变，不自动启动或停止任何会话；接手后重读并沿用既有开发上下文。代码：`cli/panelctl.mjs`、`server/app.mjs`、`server/database.mjs`、`skills/manage-panel/`；针对性验证：`test/server.test.mjs`、`test/cli.test.mjs`、`test/manage-panel-skill.test.mjs`。用户说明：中英文 README、中文 `CHANGELOG.md` 和 `docs/fork-capabilities.md#configurable-ai-workflows`。来源定位：`git log -S replaceThreadId -- server/app.mjs`。上游具备等价显式转交与历史保留后移除；合并不得恢复技能的无条件禁止接手规则。


### Codex Rspack 模块兼容

- 2026-11-14 核对 26.1111.21308 / build 27194：原始 7,328 个 factory 的六项适配准备全部通过，无功能代码变更。新版原生 footer 与当前用量工具栏选择器匹配；更新状态、频道、旧自动任务 registry 和输入框发送标记隔离调用通过；真实 MYVk/jMec 的设置就绪复放仍需要现有队列刷新适配。57 项定向检查通过。隔离 App 副本确认 `enableUpdater=false`、`enableSparkle=false`，适配器准备无异常；原生与注入后都停在 startup-loader，因此不能声称真实 Fast/Ultrafast 点击、完整发送或工作树切换通过。用户说明与验证边界见 `docs/fork-capabilities.md#rspack-based-codex-builds`。

- 等待上游吸收：适配 26.1103.31037 / build 25241 从命名 ESM 切换到 Rspack 数字 chunk 后失效的自定义 API 发送限制、Ultrafast、Dot、会话标签和更新状态。既有开关、官方模型名单、local/custom 限定、安全策略、会话唯一位置与焦点行为保持。
- 路径：`prepareNativeAdapters` → 只读解析当前界面资源包的模块声明 → 按语义及 require/export 关系准备 factory 改写 → CDP Fetch 仅替换该版本主入口成功响应 → new-document runtime 在原生执行前代理模块注册表 → 初始或延迟加载时替换已验证的 factory。无 bootstrap 时主入口保留原生执行；源码不匹配时不替换。原生应用文件不写入，不在准备阶段执行模块，不按 chunk hash 或模块 ID 建版本表。
- 桌面运行时从 `runtime/src/injector/adapters.rs` 读取资源并组合适配计划。各项功能的识别规则见同目录的 `features.rs`、`tabs.rs`、`pets.rs` 和 `update_bindings.rs`，旧 ESM 由 `legacy.rs` 处理。Rspack 菜单与侧栏都真正执行后才报告 ready。
- 验证：[Rust 整包检查](runtime/README.md#检查新版-codex-适配) 与 `runtime/tests/injector_smoke.rs`。当前源码离线改写、原生依赖映射和隔离 Chromium 的入口/延迟加载路径通过。真实用户发送、当前App交互和安装验证分开报告，不把源码匹配视为用户验收。
- 文档：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#rspack-based-codex-builds`。原始实现见 `225acb82`。合并时保留 factory 执行时序、原始源核对及 provider/安全策略边界；上游提供等价公开扩展API后再移除此适配。

- Rspack 运行时修复：Dot 偏好使用标量 signal 的单参数 get；Ultrafast 与额度适配在 factory 作用域捕获 require，避免被内层 service tier 参数或组件局部变量遮蔽。这三处错误只有执行时出现，语法通过不能证明可渲染。隔离复放检查了真实 getter 契约及变量遮蔽，真实原生 getter 隔离复现错误并验证修复。

- 26.1103.60933 / build 25894 的发送判断改为 `submitDisabledReasons`；`runtime/src/injector/features.rs` 的 `quota` 沿用 provider 与 host 识别，只在开关启用且有效服务为本地非 OpenAI 时，条件生成 `reserve-limit`、`usage-limit` 两项原因。改写发生在原生 memo 比较前，保证开关或 provider 改变后缓存同步更新；保留所有其他原因及旧版布尔路径。当时的定向测试复现旧实现失败，并验证原因缓存、切换、有效 provider 与非额度限制；两个真实 composer 变体改写及语法通过。真实客户端发送与安装另行验证。来源定位：`431fabca`；沿用本条生命周期与移除条件。

- 26.1106.51428 / build 26605 删除了 `open-page-on-right` 所在的会话作用域 helper；`runtime/src/injector/tabs.rs` 从当前原生预览路径读取 location、route、thread scope，并从 `RouteScope` 的定义读取 route key 和 blocked signal，复用原生标签、布局与焦点调用。旧 helper 存在时沿用其导出；不按模块 ID 固定版本。原生统一标签栏的全宽状态独立于 layout.mode，菜单读取该全宽 signal，保证全宽标签提供并排入口、分栏提供标签入口。当前 6,965 个真实 factory 的菜单、侧栏与通知改写和语法检查通过，当时的 14 项检查覆盖新结构、全宽识别与原有直接路径。全新隔离的真实 26605 App 中，悬浮菜单的标签打开、切为右侧并排、全宽/分栏入口切换及两套输入框显示通过，无作用域或运行时错误；原生右键菜单已确认共用同一 builder，但 OS 弹出菜单的选择未可靠验证。日常 App 未替换。用户说明：中英文 README、中文 `CHANGELOG.md`、`docs/fork-capabilities.md#conversation-tabs-and-split-view`。本次变更定位：`b32d3108`；沿用本条生命周期与移除条件，不将菜单验证扩展为该版本所有适配器均受支持的结论。


- 26605 其余兼容补充（本次修复，沿用本节生命周期）：quota 两层 `replace` 用回调保留压缩变量中的 `$&`；Fast/Ultrafast 菜单支持逗号声明解构。`selectNativeWorktree` 识别 Additional settings / 更多设置 / 其他設定，保留 Location / Work in 的本地目标与开关确认；额度横幅新增 `plus_gpt6_rate_limit_reached`。`requestCodexAutomationViaCdp` 复用原生 Rspack registry，在首次 Panel bootstrap 前等待 appServices.localAutomations 就绪，再执行一次操作；旧任务暂停迁移与 quota 策略恢复不再落入已删除的 fetch handler。现有 Claim Queue 入口不变。代码为 `runtime/src/injector/features.rs`、`runtime/src/injector/bridge.rs`、`inject/codex-panel.user.js`；验证为`injector::features::tests`、injector-native-automation、inject-worktree-selection、inject-usage-banner 定向测试与当前原生模块复放。文档同步中英文 README、中文 `CHANGELOG.md` 及 `docs/fork-capabilities.md#rspack-based-codex-builds`。来源定位：`git log -S'Additional settings' -- inject/codex-panel.user.js`。合并时保留非额度阻塞与操作不重复执行；上游原生接口等价后移除。

### 本地 Rust 构建占用

- 维护者构建配置，长期保留：`src-tauri/Cargo.toml` 的 dev profile 使用 `debug="line-tables-only"`、`incremental=false`，test 继承 dev；保留文件/行号回溯，降低调试符号与增量缓存占用，代价是 Rust 改动后重编较慢。Release、优化与安装签名路径不变，不调整全局 Cargo 或其他仓库。
- 清理仅通过 Cargo 指定 `--profile dev`，必要时分别指定本机显式 target；先 dry-run 并核对没有正在编译，再执行。保留 Release 构建与其 host build scripts，不接触已安装 App、Panel 数据、配置与凭据。不要定期自动清整个 target，避免每次重装重复编译。
- 文档：中英文 README 的 Verify/验证；配置验证使用隔离小项目检查 rustc 参数及无 incremental 目录，真实缓存清理后比较占用。内部构建策略无需产品 changelog。来源可用 `git log -S'line-tables-only' -- src-tauri/Cargo.toml` 定位。

### Windows 资源路径兼容

- 基于上游 `a7522c2` 修复本地已复现的 Node 22.23.2 入口解析错误。`src-tauri/src/main.rs` 在服务和模型配置入口对资源路径使用依赖树现有 `dunce::simplified`，仅转换可安全简化的 verbatim 路径，不重新 canonicalize、不更改签名或完整性校验。真正的超长路径与设备路径保留库的安全边界。
- 验证：my-windows 上普通路径语法检查成功，带前缀路径报 EISDIR；本地 Rust 编译检查；新增 Windows 专用路径回归用例，需 Windows Rust 环境执行。未替换远端安装包；上游等价兼容后移除此差异。当前无 fork-doc 技能，手动同步维护记录。

### Windows UF 模块读取与模型名称（2026-11-06）

- 等待上游吸收：Windows Codex 26.1029.7803.0 的 chunk 同时导出 `__rspack_esm_id` 与 `__rspack_esm_ids`；读取器遗漏前者，使所有候选模块报 Unexpected token export。只将该声明纳入已有声明转换，不执行工厂、不修改原生应用文件。
- UF 设置、模型菜单与目录共用同一受支持名称范围：`gpt-6-astra` / `gpt-6.1-sol` 及大小写、空格写法；不扩展其他模型、不改变实际请求 ID，保留 local/custom provider 边界。现行代码见 `runtime/src/injector/adapters.rs`、`runtime/src/injector/legacy.rs`、`runtime/src/injector/features.rs` 和 `runtime/src/models_adapter.rs`。
- 验证：真实 Windows app.asar 只读复放从 0 个模块恢复至 6677 个，UF 两个模块改写及语法检查通过；定向 Node 测试 27 项通过，2 项环境相关测试跳过。未替换已安装 Panel，真实窗口与服务商 UF 请求仍待验证。当前无 fork-doc 技能，手动维护。上游提供等价导出读取及名称兼容后移除此差异；来源可用 `git log -S"Windows UF 模块读取" -- FORK.md` 定位。

### 自定义服务商快速档位

- 等待上游吸收：现有 UF 开关对受支持模型同时补齐 `priority` 与 `ultrafast`，原生菜单选择快速后使用 `priority` 请求档位。旧 ESM、Rspack 权限与模型目录保持一致，已有档位元数据不覆盖、不重复添加。现行代码见 `runtime/src/injector/legacy.rs`、`runtime/src/injector/features.rs` 和 `runtime/src/models_adapter.rs`。
- 定向隔离测试验证无原生快速权限及目录时菜单出现快速、选择后请求档位为 priority、关闭开关恢复限制。尚未安装或验证真实服务商请求。上游等价支持后移除此差异；当前无 fork-doc 技能，按契约手工同步。

### Windows 系统打开结果判断

- 等待上游吸收：`src-tauri/src/windows_open.rs` 使用现有 windows 依赖的 ShellExecuteW，替代 `main.rs` 通过 explorer.exe 退出码判断打开成败的实现。大于 32 表示系统接受打开请求；其余保留目标和 Shell 错误码，拒绝内嵌 NUL。共用入口覆盖 Codex、日志、目录及链接，不更改连接、调试端口或启动配置。
- Windows 真实接口验证：无操作命令打开返回 42，文件不存在返回 2；返回值边界单元测试通过，生产模块及测试代码使用 windows 0.61.3 完成 x86_64-pc-windows-msvc 编译检查。系统接受请求不等于目标应用完成启动，已安装 Panel 按钮效果仍待重新打包后验证。上游等价修复后移除此差异；当前无 fork-doc 技能，按契约手工同步。

### Windows 后台控制台窗口

- 启动器的后台 PowerShell、taskkill 和 GitHub CLI 调用使用 `CREATE_NO_WINDOW`；启动 `codex-panel-runtime.exe inject` 同样设置该标志。保留标准流、退出状态与错误处理，不隐藏产品窗口。
- 路径：`src-tauri/src/main.rs`、`runtime/src/windows_codex.rs`、`runtime/src/injector/processes.rs`。Windows 退出轮询每 100ms 查进程，因此所有后台检查必须明确隐藏控制台。
- 来源：用户报告每次启动连续弹出黑框；源码确认旧调用未设置窗口标志。Node 应用程序错误仍需独立取得原始错误码，不能仅以隐藏窗口认定崩溃已修复。
