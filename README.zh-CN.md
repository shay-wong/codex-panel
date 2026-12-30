# Codex Panel

打开 Codex Panel 桌面侧栏的 **皮肤**，可以拖入或选择图片、视频或主题 ZIP，在缩略图列表中选择、应用或删除皮肤，内置皮肤也可以删除。可以调整背景底色不透明度，分别调整消息、浮层和输入框的不透明度及模糊，也可自定义皮肤配色。宽幅壁纸延伸到会话列表和图标栏。在 macOS 上调整窗口大小时，宽幅静态壁纸也会铺满会话区左上、左下圆角外的区域。开启输入框背景模糊后，边框依然清晰。新消息和滚动加载的历史消息会局部应用皮肤。展开「用时」记录时，消息保持模糊，沿用原生展开动画。退出 Panel 后，当前页面会保留皮肤，直到刷新页面或重启 Codex。亮色模式下，侧栏和会话共用随壁纸亮度调整的底色，标题和工具栏图标自动切换深浅。消息滚动到标题栏下方时会逐渐模糊。消息发出时立即应用背景和模糊设置，回复中的图片会等比缩放到气泡内。「已查看图像」的缩略图保留原生实色底。活动标题与回复之间沿用 Codex 原生间距。展开单条命令或命令组时，卡片内上下留白一致。「搜索聊天」框、选中回复文字时出现的操作栏、菜单、弹窗、浮动聊天窗口、「问题」卡片、浮动摘要和快捷短语共用浮层设置，浮动摘要在首次显示时也保持模糊。新聊天页的输入框保留 Codex 原生宽度，首页推荐行的背景与设备栏左右对齐，相邻背景之间留有空隙。在同一标签内可使用原版 Studio，或从原版 Gallery 直接应用兼容的社区主题。 [Dream Skin 使用说明](docs/fork-capabilities.md#dream-skin)

在 **偏好设置 → 模型与高级 → 配置上下文 → 刷新模型目录** 中每次直接获取当前服务商的完整模型目录，保留已保存的上下文、压缩阈值与子代理设置。候选仅包含当前 Codex 官方目录与服务商都支持的 GPT 模型，缺失元数据采用官方同名模型的默认值。勾选要保留的模型后保存，Codex 只启用这些模型；后续刷新保留选择，新发现的模型默认不勾选。官方 OpenAI 复用以文件保存的当前 Codex 订阅或 API key 登录；自定义服务商使用自己的配置凭据。候选列表立即更新；刷新后明确显示无变化、候选更新待选择或生效目录更新需重启。刷新和保存保留已启用的 Ultrafast 档位，单纯 JSON 字段或模型排列顺序变化不算更新。模型表头滚动时保持可见；Panel 列表和 Codex 主模型菜单都按数字版本从大到小排列，不改变已保存的服务商源数据。模型选择、目录响应格式与支持的认证方式详见[按模型配置上下文](docs/fork-capabilities.md#per-model-context-windows)。

在 **偏好设置 → 聊天 → 新聊天默认项目** 选择「沿用上次项目」（默认）、「当前会话的项目」或「不带项目」。例如上次选了 A，后来打开 B 的会话，选择第二项后，新聊天会使用 B。从项目旁的「＋」新建时始终使用指定项目。旧开关已开启的用户会保留「不带项目」。[新聊天默认项目](docs/fork-capabilities.md#default-project-for-new-chats)

在 **偏好设置 → 聊天 → 在本地聊天中显示技能重载命令** 开启后，可在普通本地聊天的「操作」菜单里使用「强制重新加载技能」。默认关闭，Panel 已连接且适配就绪后，切换开关无需重启。 [在本地聊天中重载技能](docs/fork-capabilities.md#reload-skills-in-local-chats)

在 **偏好设置 → 常用 → Codex 设置界面** 中，可选择默认的 **跟随 Codex**、**弹窗** 或 **整页**，重新打开原生设置后生效，无需重启。专用设置链接仍沿用原生路由。详见[原生设置展示](docs/fork-capabilities.md#native-settings-presentation)。

在 **偏好设置 → 常用 → 侧边栏布局** 中，可选择 **跟随 Codex**（默认）、**经典侧边栏** 或 **图标栏与侧边栏**。适配加载后，连接中的窗口会即时切换。在 Build 41015、41890、42668 和 43690 中，「新聊天」和 Dot 位于会话列表上方。最左侧图标栏跟随侧栏主题，顶部是「主页」、快捷方式和「更多」。标题栏按钮在主页收起或展开会话列表，在资料空间、自动化和自定义页控制当前页导航。若这些页面缺少原生侧栏，Panel 会补上导航链接。代码审查、设置、活动和任务面板隐藏该按钮。图标栏只高亮一个入口。悬停预览已收起的会话列表时，仍可点击图标栏。代码审查等页面保留自己的侧栏。点击「主页」可回到原会话，恢复之前的侧栏状态。图标栏底部显示头像以及可用的用量和 Skydive 入口。收起会话侧栏后仍可使用这些图标。无法切换时，控件会说明原因并保留已保存的选择。[侧边栏布局](docs/fork-capabilities.md#native-sidebar-layout)

在 **偏好设置 → 常用 → 摘要布局** 中选择 **浮层**，即可切回旧版浮层，不占用右侧栏。选择 **跟随 Codex**（默认）可恢复原生布局。[摘要布局](docs/fork-capabilities.md#summary-layout)

macOS / Windows 新增默认关闭的 **App 与 CLI 共享会话**。在 Panel 已连接 Codex 时，打开 **偏好设置 → 模型与高级 → App 与 CLI 共享会话**，点击 **复制共享 CLI 命令**，再到终端执行复制的命令，即可复用 App 当前后台，无需重启 Codex。普通 `codex` 命令仍使用独立后台，同一会话仍可能发生占用冲突。使用期间保持 Panel 和 Codex 运行，审批和问题提示在 App 中处理；关闭共享只断开共享终端视图，不取消 App 中的任务。新建或分叉会话请先在 App 完成。详见[共享会话指南](docs/shared-sessions.md)；macOS 隔离主流程已通过，Windows 实机验收待完成。

在 **偏好设置 → 常用 → 终端布局** 下拉框中，可选择 **跟随 Codex**、**底部**（默认）或 **右侧**。选择「底部」后，原生终端在会话下方打开，支持 macOS arm64 版 Codex Build 36969。连接且终端适配就绪后，保存的选择通过下一次心跳生效，通常在两秒内，无需重启或刷新 Codex；已有终端标签和会话随布局移动。用原生终端操作或已有快捷键打开终端，由 Codex 决定打开哪个会话以及何时聚焦。当 Codex 保留会话工作区时，切回该会话会复用底部终端面板和高度。底部终端可与右侧文件同时显示，拖动上边缘调整高度；收起保留运行中的终端会话，关闭标签仍使用原生关闭操作。安装包的 Rust 运行时保留此布局及适配刷新中断后底部仍显示在右侧的修复。详见[底部终端布局](docs/fork-capabilities.md#bottom-terminal-layout)。

侧栏新增独立的 **宠物** 页面，内置与导入资源统一显示预览卡片。Panel 会先读取 Codex 当前选择的宠物，再将「宠物」标为已启用。使用默认宠物也能通过检查。读取失败时，适配总览会列出原因。Lumi 只显示一张卡片；与内置内容相同的资源直接使用内置包，不再重复保存覆盖或显示恢复按钮。连接 Codex 后，点击 **使用 Lumi** 选择内置 Lumi；**正在使用** 根据原生当前选择显示，**取消使用** 恢复默认 Codex。内含 9 个原生动作、16 个视线方向与 18.75 秒悬停比心舞蹈，主窗口和浮窗共用。新版清理头发杂色和尖角，统一弧形下摆，并调整落臂接舞蹈的节拍。详见[宠物包指南](docs/pet-animations.md)。

在 **宠物 → 在线宠物** 切换 Petdex 和 Codex Pets Gallery，可搜索、翻页、预览并点击 **一键安装**。安装结果显示在 **我的宠物**，连接 Codex 后点击 **使用** 即可切换。详见[社区宠物指南](docs/pet-animations.md#install-a-community-pet)。

在 **宠物 → 我的宠物 → 导入宠物包** 选择 JSON 清单及同目录图集，即可新增本地宠物，再点击卡片的“使用”；同 ID 再次导入替换资源，移除正在使用的本地宠物会先恢复默认 Codex。动画可附带音乐，内置 Lumi 从开头播放有声前奏，先用 2.813 秒完成举臂、比心和落臂，再按音乐时钟跳完 14 轮舞步，跟随最后四拍收势，音乐在末拍渐出；“播放宠物声音”开关即时生效。保持 Panel 连接，主窗口和浮窗共用。详见[宠物包指南](docs/pet-animations.md)及[能力索引](docs/fork-capabilities.md#imported-pet-animations)。

在原生 **设置 → Git → 分支前缀** 旁点击 **按仓库配置…**，以分隔线列表显示已配置仓库，左侧为名称和路径，右侧为前缀输入框及删除图标；窄布局中输入框移到下一行，路径省略时可悬停或聚焦查看完整内容。直接在该行编辑前缀，输入框失焦或按 Enter 保存，留空表示不添加前缀。“添加”只提供尚未配置的仓库，选择自定义或不添加前缀后保存回列表。未配置的仓库沿用全局，删除配置后恢复全局。配置应用到新建会话和分支名称建议，不添加前缀时也忽略原生 `codex/` 默认值。已有会话可能保留原指令，请新建会话以确保生效。详见[仓库分支前缀](docs/fork-capabilities.md#repository-branch-prefixes)。

新会话和已有会话中的**快捷短语**都显示在摘要下方，停靠和浮层两种布局均可使用。关闭摘要后，快捷短语回到右上角，仍可点击使用。打开右侧文件或预览栏时，快捷短语自动隐藏，关闭后恢复。点击标题栏可收起或展开列表，收起后仍可打开“配置”。点击“配置”，每行输入一条并保存，再点击短语即可通过当前原生输入框发送，也可用作新会话的第一条消息。发送期间只禁用现有短语按钮，不重绘原生 Skill 标签，因此输入框短暂切换时图标和颜色仍保留。卡片和配置弹窗均显示当前模式，两处切换会立即同步，模式下方的说明随之更新；点击旁边的切换图标依次切换“加入队列”（默认）、“直接引导”和“填入输入框”；会话空闲时排队和引导均直接发送，执行任务时分别使用原生队列或引导，选择与配置保存在本机同一 Codex 配置环境中；配置顶部提供“基础配置”和“当前仓库：仓库名称”两个 Tab，分别编辑兜底列表和当前仓库的完整覆盖；仓库页签使用实际名称，目录加载前显示“当前仓库”，不展示内部 ID；点击“其他仓库…”可连续打开多个仓库，各自保留独立页签；重复选择会切到已有页签，页签较多时可横向滚动，无需切换当前会话；“恢复基础配置”取消所选仓库的定制。点击“应用到所有自定义仓库…”，在弹出的列表中勾选一条、多条或全选，再确认应用；不再依赖编辑器光标或文本选区。所选短语追加到已有的自定义列表，相同条目不重复添加。在配置编辑器输入 `@` 或 `$`，提示随输入实时筛选，名称精确匹配优先，其次是名称前缀、包含和说明匹配，使用方向键配合 Enter/Tab 或鼠标插入；行首退格会合并上一行，可继续连续删除；选中多行或全选后按 Backspace/Delete，可删除包含 Skill 标签的整段选区。每行可填写文字或粘贴 `[$shay-skills:commit](/路径/SKILL.md)` 这样的 Skill 链接，也可在链接后追加指令；卡片和配置区使用相同的原生 Skill 标签和图标，保存、重新打开后保持一致，隐藏完整路径但保留引用，点击条目时以原生 Skill 引用发送；不会覆盖已有草稿或附件。点击短语遇到错误时，Codex 会显示约 5 秒的原生通知。详见[快捷短语](docs/fork-capabilities.md#quick-phrases)。摘要有动画容器时，短语随其同步移动；摘要缺失时保持独立位置。

「最近」中的本地会话工作目录能对应到唯一已登记的项目时，快捷短语会显示「当前仓库」页签及该仓库已保存的短语。配置中的 `@` 和 `$` 按当前会话的工作目录查找 Skill，也支持项目的第二个及后续根目录。

任务支持在明确授权后由新会话接手：`panelctl conversation bind ISSUE_ID --replace-thread-id OLD_ID` 替换刚读取的旧绑定，旧会话保留在活动记录中，Spec、状态、分支和工作树不变。详见[会话工作流](docs/fork-capabilities.md#configurable-ai-workflows)。

**macOS 上 Codex 打不开或连接失败时**，在 Panel 的 **运行概览 → 功能与维护 → Codex 更新** 点击「检查更新」，选择标有「可回退」的旧版，下载后确认「回退 Codex 并重启」。也可以直接选择 Panel 已验证的安装包。若 Codex 仍在运行且 Panel 无法确认其内置更新状态，先退出 Codex，再重试安装，无需重新连接。

未连接时，Panel 仅在手动检查时查询面向 Free 套餐的官方稳定版清单，可选版本可能与连接时不同。可下载的旧版仅限清单中仍提供兼容签名 ZIP 的版本。

macOS 上，可在「Codex 更新」卡片选择目标版本。没有待安装的包且没有可用升级时，「目标版本」默认显示当前版本号和构建号。手动选择旧版后，按钮随所选版本变化。列表将已安装版本与官方清单中适合当前系统和架构的版本一起按完整版本号从新到旧排列。「当前版本」一行显示本机版本号和构建号，仅供对照，无法选中。升级优先使用直达增量包，其次提供标为「完整包」的官方签名 ZIP。即使已是最新版，也可手动选择标为「可回退」的旧版，下载该版本的官方签名 ZIP。没有适用更新包的版本标为「无可用更新包」并置灰。列表按架构、版本号和构建号标注「已适配」或「未验证」，并在有可用包时显示包类型和下载大小。连接时，当前版本优先显示本机检测结果。断开后按已有适配记录显示。「已适配」表示本轮已报告的检查均通过。「待验证」表示仍需等聊天输入框出现后补检。若有失败，列表会显示「部分适配」或「适配失败」。其他版本按架构、版本号和构建号匹配适配记录，已包括 Apple 芯片 Mac 上的 Codex 26.1215.41732（Build 45005）、26.1215.61830（Build 46709）和 26.1218.51550（Build 48034）。「未验证」表示暂无匹配记录。标记不改变默认升级目标。更新卡片直接查询官方清单，不受原生更新弹窗及「跳过这个版本」影响。手动检查会重新查询，下载复用本次检查的清单，避免灰度分流后目标版本消失。下载失败后可重新检查更新，检查成功后恢复下载入口。点击「下载更新」通过 macOS 系统网络直接下载，支持暂停、继续和取消。网络中断或超时后，在同一次 Panel 运行中重试相同版本可接着已有进度下载。关闭 Panel 后不保留续传状态。下载和安装按钮跟随所选版本。尚未下载的目标只显示下载按钮。选中已验证并暂存的版本后可以安装或点击「删除安装包」。Panel 在新包通过验证后才替换待安装包。重开 Panel 后会恢复已验证的安装包，开启自动检查时会在连接后刷新版本列表。确认显示的目标版本后，Panel 安装该版本并重启 Codex。忙碌或检查超时后可手动重试。 [通过 Panel 完成 Codex 更新](docs/fork-capabilities.md#codex-updates-through-panel)

macOS 上，Panel 连接 Codex 后通过桌面 App Server 读取账号套餐，支持 Build 36969 和 40556。账号读取失败、响应缺少套餐或返回 `unknown` 时，Panel 使用公开的 `free` 更新分流，避免临时账号读取异常隐藏可用版本。Panel 会在私有数据目录保存一个更新安装 ID，让官方灰度分流在多次检查之间保持稳定。[通过 Panel 完成 Codex 更新](docs/fork-capabilities.md#codex-updates-through-panel)

Panel 在验签后检查下载的 Codex 更新包，恢复已下载的包时也会重新检查。扫描报错或必需功能适配失败、适配不完整时会阻止安装。版本未收录或无法提前扫描时，安装确认框会提示风险。启动、重连或手动重试时，适配准备完成后会立即刷新一次 Codex 界面，这可能影响未发送的草稿、附件和正在提交的消息。

如果通过旧版 Panel 启动 Codex 26.1218.51550 时进入错误页，可先退出 Panel，直接打开 Codex。使用包含[侧边栏修复](docs/fork-capabilities.md#native-sidebar-layout)的 Panel 连接时，相关适配会自动更新。图标栏模式下，主内容区的描边与侧栏右边缘对齐，标题栏继续使用皮肤样式。

macOS 和 Windows 均可在 **运行概览 → 功能与维护 → Codex 更新** 使用「禁止 Codex 自动更新」。没有已保存的选择时默认开启，通过 Panel 重启 Codex 后停用内置更新器。macOS 支持在 Panel 手动更新。Windows 通过 Codex 应用包的启动别名应用开关，商店更新由 Microsoft Store 管理。[更新控制](docs/fork-capabilities.md#codex-updates-through-panel)

macOS 同一张卡片的「禁止 Codex 自动检查更新」会暂停 Panel 对 Codex 版本的定时查询。通过 Panel 重启 Codex 后，内置更新器也会停用。手动检查仍可在卡片上操作。[更新控制](docs/fork-capabilities.md#codex-updates-through-panel)

Codex 更新检查或下载发生网络错误时，卡片显示简短的重试提示，完整系统诊断可通过“运行日志”查看。

macOS 上，自动检查会等待原生更新频道加载，此时仍可手动检查。

Apple 芯片 Mac 的适配记录还包括 Codex 26.1111.21308（Build 27194）、26.1117.41037（Build 29803）、26.1120.50957（Build 30866）、26.1123.101703（Build 33106）和 26.1201.41126（Build 33981）。这些记录表示当时读取完整源码包后适配准备通过，当前功能是否可用以本机实时检测为准。 [Codex 更新检查](docs/fork-capabilities.md#codex-updates-through-panel)

连接通知会保留最近的 Codex 更新结果，不再反复切回“正在读取更新状态…”。

macOS 管理窗口的输入框支持系统编辑快捷键：`⌘C` 复制、`⌘V` 粘贴、`⌘X` 剪切、`⌘A` 全选。

在 **偏好设置 → 模型与高级 → 配置上下文** 中为每个模型单独填写上下文 token 数（右侧固定显示 `tokens` 单位）；留空使用默认值，保存后重启 Codex 生效。Sol 原生目录的旧默认 272000 会修正为官方 500000，“全部使用默认值”后也保持；外部目录和显式设置保留原值。“子代理推理强度”按模型修改 `multi_agent_reasoning_effort`，选项来自服务商目录，缺失值由官方同名模型补齐，“默认”显示合并后的默认值。每个模型还可单独设置自动压缩阈值，点击输入框右侧 `tokens` / `%` 按钮切换具体值和百分比模式（大于 0%、不超过 90%）；下方显示模型自身配置，全局值仅在顶部展示；百分比会保留，修改模型上下文时重新换算，留空恢复该模型默认值；顶部固定卡片分别显示上下文与压缩阈值的当前配置来源：全局（附具体数值）或按模型，保存不受此提示限制，不修改全局配置。实际压缩阈值取设置的 token 数与上下文大小 × 90% 中的较小值，具体值和百分比模式均受此限制；百分比先换算为 token 数并向下取整。重启提醒会保留到重开或重装 Panel 之后；“稍后”仅收起本次提示；在 Panel 确认重启且成功发起启动后立即清除，取消或启动失败则保留，也支持检测外部重启后清除。填写值需符合模型服务的实际限制。详见[按模型设置上下文](docs/fork-capabilities.md#per-model-context-windows)。

模型上下文弹窗包含**模型配置、子代理和推荐档位**。在“推荐档位”页可为本地自定义服务覆盖指定推理强度的模型，并调整自定义项的顺序。输入框先选取第一组满足 Codex 原生完整性条件的账号推荐，再按推理强度应用已配置的覆盖。留空或点击“恢复账号推荐”，保存并重启 Codex 后，输入框的“默认”使用已登录账号提供且当前服务支持的档位。在“子代理”页可配置全局默认模型、默认推理强度，以及 `reviewer`、`explorer`、`docs_researcher` 等个人角色各自的模型和推理强度；选择“继承默认”移除对应覆盖。角色配置优先于单次派发和全局默认，保存后重启 Codex 生效。详见[模型与子代理设置](docs/fork-capabilities.md#per-model-context-windows)。

先打开一个会话，再右键侧栏中的其他 Codex 会话，可选择**在新标签页中打开**或**在右侧并排打开**，均在同一窗口内显示。同一会话只保留一个位置，左侧点击将输入光标和高亮切换到对应会话，保留当前布局；普通会话通知也会回到已打开的标签页或并排会话。右键“恢复为独立页面”可移出标签并回到完整会话页。菜单适配同时支持已移除旧会话定位函数的 Codex 26.1106.51428，以及将侧栏会话行拆入独立模块的 26.1111.71704。会话菜单加载超时后，适配总览会显示部分失败。侧栏稍后就绪时，菜单状态自动恢复为已加载。参见[会话标签页与并排显示](docs/fork-capabilities.md#conversation-tabs-and-split-view)。

Codex 26.1123.92249（macOS arm64，build 32874）从独立的 `webview.asar` 加载界面。该构建的 13 项原生适配均已通过源码验证。

适配采用 Rspack 数字模块的新版 Codex，覆盖自定义 API 发送限制开关、Ultrafast、Dot、会话标签与更新状态读取，沿用已有设置。包括 Codex 26.1117.31558 在内的适配改用语法树、导出和调用关系识别，不再依赖生成文件名、模块共现、相邻声明或字段顺序。原生接口或业务规则改变时仍需重新核对；会话标签同时支持 Codex 26.1111.21308 的旧式标签 ID 焦点调用，以及会话 ID 只保留在入参、不转发给展示组件的侧栏结构。安装包的 Rust 运行时按 Codex 安装包内容与各模块实际依赖独立缓存，同内容复制或文件属性变化不再使缓存失效；普通界面、快捷短语和媒体更新直接复用，修改某项适配只重算该项，共享依赖变化只重算受影响项。某项失败仍保留其他成功项的缓存，重试只处理失败项；主窗口与宠物窗口共用模块结果，分别保存最终组合。Panel 先建立连接，再在后台准备原生适配。更新检查未完成或失败不会将已连接误报为等待连接。启动器顶部状态模块上方保留连接状态，下方以完整宽度展示适配文字、当前模块和阶段进度条；资源读取单独标明阶段，长路径保持单行，悬停可看全文；按实际处理模块数显示阶段进度，无可计数进度时显示活动状态。同一状态卡中的三维图谱按真实状态展示模块节点及弧形光流，包括仓库分支前缀，以灰、蓝、黄、绿、红分别表示等待、适配中、已适配待应用、已启用和失败，并提供文字图例。图中常显最多 10 个功能名，优先显示选中或悬停、失败、适配中的模块；保留全部节点，其他模块可悬停或点击查看。可拖动旋转、点击节点查看详情，新增模块不会使图谱区域增高；整体就绪后图谱短暂显示成功再收起。适配失败时，启动器持续显示原因，部分失败时列出对应功能。独立模块由最多四个 worker 共用原生源码目录并发处理；原生服务及更新描述准备好后并发启用，不阻塞适配进度；Panel 启动 Codex 时会尝试在主窗口首次加载时应用缓存中的界面补丁。每轮适配准备完成后会自动刷新一次，统一应用界面补丁。会话菜单加载失败时，可在运行概览的会话菜单卡片里点 **重试加载**。宠物窗口复用主窗口的准备结果。支持 Codex 26.1103.60933 的发送禁用原因列表，开关仅为本地自定义服务排除账号额度原因，保留其他发送限制。Panel 更新后，Codex 设置或核心队列能力加载完成时自动恢复原生排队消息显示，无需切换会话或重启 Codex；同时修复 Codex 26.1111.21308 中排队面板动画卡在折叠状态、消息已加载却不可见的问题。同时适配 Codex 26.1106.51428 的自定义服务额度与 Fast/Ultrafast 控件、改名后的“更多设置”工作树入口、GPT-6 Plus 额度横幅及旧原生自动任务暂停。独立工作树开关、原生目录与旧自动任务服务继续保留，详见 [Rspack 兼容说明](docs/fork-capabilities.md#rspack-based-codex-builds)。

注入入口随 Codex 语言显示“任务面板”或“Panel”；Windows 打开面板时尝试唤醒本次启动的 Codex 窗口，并保留最大化状态。参见[入口语言与 Windows 窗口唤醒](docs/fork-capabilities.md#sidebar-language-and-windows-window-activation)。

本地任务继续规划和新建对话直接按已保存的 Codex 项目 ID 导航，不再依赖侧栏项目是否展开或渲染；确认目标项目与工作目录后才预填内容。新版 Codex（包括 Rspack 版本）通过原生项目目录服务实时读取项目选择，避免旧接口移除后误报切换超时并留下空白输入框。旧 fetch 请求被异步拒绝时立即清理；仅明确的 HTTP fetch 服务失效会停用旧回退，之后就绪的原生目录仍可直接使用。

macOS 退出在后台单次清理托管进程，避免界面等待清理而卡住。多个隐藏或不可交互侧栏并存时，面板选择可用侧栏并保留原有入口位置，布局切换时同步入口样式，图标栏不显示文字或被撑宽；输入框尚未加载时，注入重试复用已准备的自定义 API 模块映射。参见[桌面管理器](docs/fork-capabilities.md#taurirust-desktop-manager)和[侧栏导航](docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations)。

在 **偏好设置 → 模型与高级 → 恢复 Dot 入口** 开启独立开关，可跳过 Dot 的客户端账号权限与 Provider 限制；默认关闭，连接 Panel 时生效，服务端仍可能拒绝实际操作。适配加载后切换即时生效。首次安装或更新适配的加载时机见 [Rspack 兼容说明](docs/fork-capabilities.md#rspack-based-codex-builds)。已核对 ChatGPT 26.1016.62342 源码能力路径，尚未验证真实账号的 Dot 可用性。详见 [Dot 入口说明](docs/fork-capabilities.md#custom-provider-dot-entry)。

在 **偏好设置 → 模型与高级 → 显示 Fast / Ultrafast 选项** 开启独立开关，支持 GPT-6 Astra、GPT-6.1 Sol、GPT-6.2 Astra / Sol 和 GPT-6.3 Astra。开关默认关闭。切换前先读取 Codex 用户 `config.toml`，模型发现配置仍由原有确认弹窗决定是否修改。

**Microsoft Store 版**沿用内置会话核心。本地自定义 API 的 ⚡ 菜单只显示模型目录中已有的速度档位，原生明确禁用的档位仍不可用。OpenAI 和远程主机沿用原生规则。重启 Panel 时，会重新连接匹配的受管 Codex 窗口。

**其他版本**的本地 OpenAI 和自定义 API 会话即使目录只列出快速或未列出速度档位，也能通过 ⚡ 选择快速和超快。显式设置的原生档位优先。创建或恢复会话时，Panel 按工作区和服务商读取最新目录，仅通过本次请求的临时配置补充档位，保留用户和项目的模型目录地址。调用方显式指定的目录优先。升级时只恢复仍由旧版 Panel 占用的目录字段，用户后来改过的值保持不变。已经加载的会话需重启 Codex 后生效。本地自定义服务缺少原生速度选项时，Panel 按当前会话、服务商端点和模型记住选择。远程主机沿用原生规则，关闭开关会保留已保存的速度偏好。实际支持、速度和计费由服务端决定。首次安装或更新适配的加载时机见 [Rspack 兼容说明](docs/fork-capabilities.md#rspack-based-codex-builds)。详见 [Fast / Ultrafast](docs/fork-capabilities.md#custom-provider-ultrafast)。

打开任务面板时自动读取已有的账号姓名和头像，不再主动展开原生头像菜单。
再次打开已就绪的任务面板时，立即显示已有页面。Codex 通报登录状态变化时，Panel 会重新核对账号。[任务面板导航](docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations)
任务面板导航栏入口保留原生图标对齐和未选中颜色，选中颜色不变；点击原生页面不会因缓存的面板标记而重新打开面板。 Codex 原地更新当前页面状态时，侧边栏和 App 打开的面板都会保持显示。 其他 Codex 窗口挂载重试时，已连接主窗口的连接状态保持就绪，无需点击打开面板刷新。 独立 Page 文档窗口及其隐藏预热窗口不注入 Panel；主窗口内的 Page 不受影响。重连后即使复用相同的适配缓存，也会刷新一次主窗口。
macOS 上 Codex 更新后，连接端口可用时 Panel 自动重连；启动参数丢失时，管理窗口会提示“重启 Codex 并连接”，确认后才重启 Codex。详见[更新后恢复连接](docs/codex-compatibility.md#recovery-after-desktop-updates)。 macOS 原生确认框和提示框弹出前会先恢复隐藏或最小化的 Panel 管理窗口。

使用 Panel 补充的速度菜单时，各草稿独立选档。首条消息沿用该草稿的选择，创建会话后再保存。刷新窗口会清除未发送草稿的临时档位。

在内置电脑操作组件的 macOS 版 Codex 中，如果当前进程仍使用旧版 Panel 的启动方式，Panel 会提示内置浏览器可能受影响。请等任务完成后再重启 Codex。Panel 沿用原生会话核心和按会话准备的模型目录。若原生菜单没有速度选项，Panel 通过宿主桥接提供按会话隔离的 Fast / Ultrafast 菜单。旧版 Codex 需要重启才能加载速度配置时，提示会写明 Fast / Ultrafast。[Fast / Ultrafast](docs/fork-capabilities.md#custom-provider-ultrafast)

自定义 API 发送限制开关在重新连接已安装模块映射的窗口时，会重新识别输入框脚本并保留适配。

任务面板兼容 Free 等没有插件或宠物入口的侧边栏，必要时在“新聊天”下方显示入口。 任务面板独占“新聊天”整行下方的一行，保留原有新聊天和快速聊天操作。

本地构建 0.4.4-fork 适配桌面版 26.928.20755 的侧边栏入口；隔离 DOM 验证覆盖旧滚动区之外的导航项、链接和 role 按钮。已登录客户端内的实际挂载仍待现场确认。

适配目标（2026-09-30）：ChatGPT 桌面版 **26.928.20755** 和独立 Codex CLI **0.159.2**。macOS 启动器识别新版内置 CLI 目录；项目模型选项新增 **6.1 Sol**、**6 Sol** 和 **6 Luna**。构建或安装前请查看[验证范围](docs/codex-compatibility.md)。

macOS Release 提供 Apple Silicon 与 Intel 通用 DMG，使用临时签名（ad-hoc），未经 Apple 公证。首次打开可能需要在“系统设置 → 隐私与安全性”中允许打开。

打开 Jira 的“关联仓库”或“管理 Jira 关联”时，Panel 会重新读取本机 Codex 项目。添加项目后重新打开选择窗口即可搜索。

未关联仓库时可点击“识别仓库并开始”。Codex 只读识别仓库及各自范围，明确后进入现有执行队列。有歧义时可在详情内补充回答，这条执行路径不要求 Spec。单个已关联仓库直接执行，多个已关联仓库保留选择并分别确定范围。自动识别本身不会创建规划会话，但开始执行后仍可点击“AI 规划”，创建正式规划会话并保存 Spec，已有执行工作会继续保留。

只读识别超过 120 秒会停止，本次不会保存关联或启动任务。可重试或手动关联仓库。如果提示未收到启动结果，请先核对 Jira 状态和关联的 Issue。

共用规划后，可在“管理 Jira 关联”中点击“同仓库一起实现”，让同仓库任务依次复用执行会话、分支和 worktree。该操作不启动执行，各 Jira 的授权和进度仍独立，已有执行绑定保持不变。

首次将本地会话绑定到 Jira 时，Panel 可向 Codex 查询项目和工作目录。若查询未返回项目，Panel 也能用 Codex 保存的明确项目归属和同一会话的工作目录完成绑定，无需打开会话窗口。规划会话可跨仓库共用，页面选择和显式 `panelctl conversation bind JIRA_ID`（尚无计划时）均支持；各 Jira 的执行仓库关联不变。

相关 Jira 可在详情中选择“加入已有规划会话”，共享讨论上下文，各自的 Spec、发布和执行仍独立；不会根据 Jira 关联自动合并会话。

Jira AI 规划可根据需求与仓库文档识别并关联一个或多个仓库：明确时自动保存并记录理由，有歧义才询问，保留已有手动关联；原生 Plan 模式退出后才写入。无需配置固定 Jira 项目映射。参见 [Jira 仓库关联](docs/fork-capabilities.md#link-jira-requirements-to-repository-issues)。

Jira 会话绑定、规划初始化和聊天模型选择统一使用分页模型元数据，避免导出完整模型提示词过大导致失败。详见 [Jira 规划与绑定](docs/fork-capabilities.md#link-jira-requirements-to-repository-issues)。


继续规划以实际激活的原生会话确认导航，窗口 URL 未变化时也能继续预填。手动执行进入处理中后，详情按钮与卡片共用运行状态：显示“正在处理 · 查看对话”或“处理中 · 查看对话”，点击打开原会话；回到待认领才显示“准备执行”。已有绑定或 Jira 规划对话时，隐藏“在新对话打开”，避免重复创建。
适配总览将「任务面板功能」与「任务面板入口」分开显示。Panel 会检查本地仓库、当前会话所属的项目和工作目录、本地会话搜索、SSH 项目数据格式、计划模式和草稿写入。检测会在独立的内存文档中写入并回读示例，保留你正在编辑的草稿。缺少本地项目会话或输入框时显示「待验证」，打开本地项目中的聊天后自动补检。打开 SSH 议题时，Panel 会先核对项目、主机和目录，再填入草稿。总览也会指出实际操作中失败的步骤。[规划与草稿](docs/fork-capabilities.md#plan-ordinary-tasks-and-split-sub-issues)

规划与手动执行会读取 Codex 运行位置按钮的可见文字，避免隐藏的长短标签导致预填前误判并停在空白输入框。需要计划模式时，「AI 规划」会先确认输入框已切换模式。本地任务沿用快捷短语的原生技能链接，一次填入技能和正文，保留已有草稿和附件。规划草稿由你手动发送。
本地任务草稿使用可见输入框，预填完成后立即发送也能继续关联对话，不再将成功提交误报为缺少 Skill。
导航重建输入框或恢复未发送草稿后，按 Enter 和点击发送均会恢复匹配议题的关联，继续完成会话命名与确认。

普通任务（包括 backlog 主任务）也可以使用 **AI 规划**：默认预填原生 Plan 草稿，手动发送后只绑定会话，不进入执行。详情页的 **规划 Spec** 支持编写、编辑与持久化查看；Agent 使用 `panelctl issue planning get/save`，保存前读取 `plan.version`，过期版本会拒绝覆盖。Spec 保留在主任务，不替换描述。确认拆分后，可用 `issue create --status backlog` 和 `issue relation` 创建同一项目内的多个子任务及前置依赖，已有子任务继续复用，创建不会启动执行。之后明确授权实现时，可以在原会话继续，并读取已保存的 Spec。只有 Jira 需求才增加关联仓库、Jira 状态同步和 `jira planning publish` 发布处理。

「全局」中的普通议题首次规划时会打开无项目草稿。macOS 的「AI 规划」准备草稿时优先使用已安装的用户级 `manage-panel`。在 Codex 输入框核对后即可手动发送。详见[任务规划](docs/fork-capabilities.md#plan-ordinary-tasks-and-split-sub-issues)。

项目模型选择支持 **6 Astra**（`gpt-6-astra`），思考强度包含 `max` 和 `ultra`。

在原规划对话里明确要求实现后，Agent 按 Manage Panel 规则先保留原绑定、回写“处理中”，再开始改代码；验证完成后回写“待审核”，不需要再点 Panel 的执行按钮。Jira 规划也可在明确授权后沿用当前会话，先确认已发布的仓库执行 Issue 并完成绑定和领取，不接管其他会话的任务。规划讨论、保存 Spec 和发布任务本身不启动实现。这是 Agent 主动回写，已有对话需读取更新后的 Manage Panel 或执行阶段配置才能采用新规则。

在本地 Jira 规划会话里实现已发布的同仓库议题时，Panel 直接向 Codex 核对会话归属和工作目录后完成绑定。[原规划会话执行](docs/fork-capabilities.md#configurable-ai-workflows)

新建 Jira 规划会话使用“Jira ID · Jira 规划 · 任务标题”，重新规划使用“Jira ID · Jira 重新规划 · 任务标题”。发送草稿后，Panel 等 Codex 分配正式会话 ID，再设置并回读原生标题。侧栏条目尚未出现时也可以完成命名。

显式绑定 Jira 会话时会补建缺失的规划记录，让同一会话可以继续保存 Spec 和发布 tickets；已有规划保持不变。参见 [Jira 规划](docs/fork-capabilities.md#link-jira-requirements-to-repository-issues)。

Jira 需求或关联仓库变化后，可在 **管理 Jira 关联 → 规划 → Spec** 查看变更字段。如果原方案仍适用，点击 **确认当前 Spec 仍适用**。也可用 `panelctl jira planning save` 确认复核。发布执行单需要另行确认。

[English](README.md) | [Fork 能力（英文）](docs/fork-capabilities.md) | [更新日志](CHANGELOG.md)

一个本地优先的 Issue 看板，可在浏览器中运行，也可以通过独立 CDP 启动器或注入脚本嵌入 Codex。React UI 与随附 Codex Skill 使用的 `panelctl` CLI 共用同一套 HTTP API。

Panel 已加入 Codex 原生导航历史：返回回到打开面板前的页面，前进重新打开面板；从面板进入原生目的地后，也能返回面板。显示状态跟随实际路由，不再匹配按钮或命令标题；切换主题等不导航的操作保持面板打开。

面板加载失败时可点击“重新加载”在当前页面重试；若提示启动器未连接，先在 Codex Panel 中启动或重启服务。详见[面板导航与恢复](docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations)。

每个项目仪表盘每天生成一次 Codex 项目总结。生成失败后，Panel 会依次等待 5、15、60 分钟重试，随后停止自动尝试；仪表盘仍保留手动重试入口，任意一次生成成功都会重置失败次数。

Jira 活动中的 Issue 关联和解除记录都能打开对应的 Panel Issue，即使目标仓库没有加载在当前 Jira 视图中，历史解除记录也仍然可跳转。

面板支持概览、列表、甘特图和归档 Issue 工作流。横向列表沿用议题看板的分栏与卡片层级，竖向列表保持紧凑；同步自 Jira 的 Issue 会优先显示外部 Key。Issue 可以设置开始与截止日期，也可以从详情页移动到其他项目并保留关联对话。本地 Jira 连接会把分配给当前 Jira 登录用户的未完成任务同步到固定 Jira 项目。每个 Jira 需求可以选择一个或多个仓库项目，并关联这些仓库中已有的执行 Issue；可搜索、可滚动的仓库选择器会列出本机 Codex 的全部仓库，尚未进入 Panel 的仓库只在保存关联时注册为项目。每个执行 Issue 最多属于一个 Jira 需求，Jira 刷新不会覆盖本地工作内容，活动记录中的仓库变更显示项目名称而不是内部 ID。点击 Jira 概览卡片可打开关联管理，查看并进入关联执行 Issue。执行 Issue 上的关联 Jira 卡片会返回 Panel 内的需求详情，外部 Jira 入口仍保留在该详情页；关联仓库较多时摘要显示首个仓库和 `+N`，悬停可查看完整列表。已保存仓库关联的待认领 Jira 可以一键切换到进行中，为每个仓库创建一个执行 Issue 和一个正式的原生 Codex 任务，并在所有仓库就绪后再统一把 Issue 释放到待认领；部分失败后重试会继续原操作，不会重复创建。复杂需求则可以打开默认使用“帮我批准”（`workspace-write`）权限的正式原生 Codex 规划任务：未关联仓库时创建无项目任务，关联一个仓库时直接在该项目下创建，关联多个仓库时先选择本次规划使用的项目。Panel 会把生成的规划 prompt 与全局选择的规划 Skill 填入可编辑输入框；没有可用自定义 Skill 时使用 Codex 原生 Plan，由用户检查后手动发送。原生规划确认后，需要退出 Plan 模式再保存 Spec 或发布 tickets。正式规划和执行任务通过 Codex 原生任务路由打开，不会出现在右下角仅用于临时问答的内嵌聊天中；`~/.agents/skills` 下以直接符号链接安装的用户 Skill 仍会作为真实 Skill 引用，而不是普通 `$名称` 文本。如果草稿发送后、Panel 记录绑定前 renderer 重载，待绑定意图仍会保留；再次点击规划会按精确 Jira Key 恢复唯一匹配的 Codex 会话，不会重复创建。生成的 Spec 保存在 Jira 需求上，已确认仓库的 tickets 会发布为带依赖关系的已关联 backlog Issue。即使尚未选择仓库也可以开始规划，发送后 Codex 启动失败时会显示实际诊断。Jira 描述中以 `#` 开始的编号项会按有序列表显示，不会改写普通 Panel Issue 的 Markdown。Jira 内容或仓库变化后必须重新复核才能再次发布，未开始 Issue 在此期间不能进入执行，重新规划只会取消被替代且尚未开始的工作；已开始成果会作为新计划约束继续显示。打开 Jira 项目时最多每分钟刷新一次，也可以手动同步。只有全部 Jira 搜索分页成功后才会应用刷新；Jira 不可用时仍显示缓存任务，切换到其他 Jira 登录账号前必须确认。Jira 顶部和设置中会显示最后尝试、最后成功、未完成与状态未知数量，以及可执行的失败原因。修改已同步 Jira Issue 的标题、描述、优先级、标签、截止日期或状态时，Panel 会直接回写 Jira。连接支持账号密码或 Jira Cloud 邮箱与 API Token 的 Basic Auth，也支持 Jira Data Center 或 Server Personal Access Token 的 Bearer Auth。凭据保存在 Panel 本地数据目录中，云端模式不可用；除非 Jira 位于受信任的内网，否则应使用 HTTPS。

Jira 状态与规划分开控制执行授权。Jira 进入进行中时，Panel 只把依赖 frontier 中符合条件的 backlog Issue 释放到待认领。Jira 回到待认领或在关联工作未完成时提前结束，会先要求确认是否暂停；暂停会把待认领 Issue 移回 backlog、把进行中 Issue 设为阻塞并尝试中断其活动 Codex turn，但不会删除代码、对话或 worktree。个别 turn 中断失败不会撤销 Issue 暂停，Panel 会显示仍需处理的失败数量。Jira 再次进入进行中后会恢复符合条件的暂停 Issue。已完成 Jira 重新打开时会保留历史 Issue 和对话，并可创建新的返工 Issue 或开启新的规划会话；新规划启动失败时仍保留旧计划供重试，重开操作完成前会拒绝同一 Jira 的同步和关系修改。重复 Jira 会记录 canonical Jira，迁移已有关系前必须确认。即使 canonical 未分配给当前用户，Panel 也会按 Key 探测；只有当前 Jira 账号无法读取时才保留原关系。

Jira 设置可以开启默认关闭的“自动完成 Jira”。只有存在关联 Issue 且全部为未归档的完成状态时，Panel 才会重新读取 Jira 的状态与更新时间，查找唯一可用的完成 transition，执行后再次读取确认。远端在上次同步后有变化时不会覆盖，而是在 Jira 详情中让用户选择接受远端或仍然完成；失败不会回滚本地 Issue，并保留手动重试入口。

Jira 设置还可以开启默认关闭的“自动归档对话”。开启后，只有 Jira 与全部关联执行 Issue 都完成，Panel 才会把自己管理的规划和执行对话移出活跃列表；即使没有开启自动归档，满足相同条件时也可以在 Jira 详情点击“归档对话”。已有 run、消息和 Codex thread ID 继续保存在本地并可读取；已经运行的 turn 会保留到结束后再从活跃列表消失。关闭自动归档不会恢复已经归档的对话，Jira 重新打开后会创建新的返工或规划对话，不会继续使用已归档历史。

仓库项目使用 Panel 自己持久化的执行队列，不再依赖 Codex Scheduled Task。可以在项目自动化菜单开启自动认领，按 5、10、15、30 或 60 分钟扫描未关联 Jira 的待认领 Issue；Jira 关联 Issue 会在其 Jira 需求授权执行后进入队列。手动入口改为“准备执行”，只附加 Manage Panel，读取任务后按需加载工作流配置；默认使用当前目录，也可选择新建 worktree，已有执行上下文会复用。用户在 Codex 中发送后才关联对话并进入处理中。自动认领仍自动发送；关闭自动认领只阻止新的自动入队，不会冻结已有队列，暂停项目则会让全部排队项继续等待。带 `ssh-import` 或 `no-auto-claim` 标签的 Issue 不会通过周期扫描或 Jira 自动入队、派发，标签忽略大小写和首尾空白；已排队自动项加标签后暂停候选，删除标签后恢复资格，手动、恢复及已开始任务重试保留原规则，不取消运行中的工作。全局默认每个项目同时执行 3 个 Issue，可在 1-8 内调整；每个项目可以跟随默认值或单独覆盖为 1-8，不设置跨项目总上限。新的自动执行会选择 Codex 原生菜单中真实可见的“新建本地工作树”，使项目配置的 Codex 环境初始化脚本正常执行；Panel 不再自行创建 worktree，而是在 Codex 创建任务后保存实际线程、worktree 和分支。Jira 关联任务会使用 Jira Key 生成原生任务标题、执行提示和分支命名要求，不再使用 Panel Issue 标识。适用的实现与代码审核阶段使用全局配置，默认采用 Codex 执行与官方 Codex CLI 审核，启动或连接类临时失败最多重试两次；服务重启后只有原对话和开发上下文仍一致时才恢复。需要用户输入时显示“等待你的回复”，只有评论或关联对话回复后才重新入队；其他执行失败显示“重新准备执行”，由用户明确重试，自动扫描不会自行重试阻塞工作。Jira 暂停的任务要等 Jira 恢复进行中后才能继续。队列优先处理手动和恢复来源，Jira 授权与周期扫描来源再按 Issue 优先级排序；自动化菜单显示等待数量、运行数与容量、阻塞和失败数量。worktree 会保留到审核，并只在 Issue 完成、目录干净且分支已合并时自动清理。准备阶段先确认运行位置再填入提示词；等待手动发送时不派发新的自动任务。准备失败不会改变手动 Issue 的状态；自动派发失败会明确提示“未确认开始”，不再误称执行已经停止。

自动认领发送的草稿包含原生「Manage Panel」Skill 标签，Panel 在 Codex 确认新一轮消息后关联会话。[执行队列](docs/fork-capabilities.md#persistent-automatic-execution-queue)

新建项目的可用标签默认包含 `no-auto-claim`，按需给指定 Issue 添加即可排除自动认领，不会自动加到所有 Issue；已有项目可在标签选择器中创建。

同一 Jira、同一仓库的拆分任务串行复用一个原生执行会话、分支和 worktree，每张任务保留独立状态与活动。同仓库依赖可在前置任务进入待审核后继续，跨仓库依赖仍等待完成。会话确认接手后会清除过期队列错误。已有的独立会话不会被自动迁移或合并。

原生会话活动与看板共用实时会话进度；无法读取时显示“状态未知”，不再误报“空闲”。

看板筛选支持名称和优先级排序，显示设置可开启创建日期。有已同步 Jira 议题时，筛选菜单提供“Jira 项目”，可多选 JR、JD 等项目编号，或选择“全部项目”恢复显示。普通任务详情可创建子任务，仪表盘按顶层任务等权计算进度并计入子任务完成比例。任务和评论可记录外部 Agent 会话并复制终端恢复命令，详见[任务组织与外部会话](docs/fork-capabilities.md#task-organization-and-external-sessions)。

在详情的 **关系 → 添加阻塞议题 / 添加被阻塞议题** 中可选择其他仓库的任务。双方详情均显示原生依赖，执行会等待未完成的前置任务；父子和“相关议题”关系仍限同一项目。CLI 的 `panelctl issue relation add --type blocks|blocked_by` 同样支持，详见[跨仓库阻塞关系](docs/fork-capabilities.md#cross-repository-blocking)。

在 **偏好设置 → 聊天 → 配置会话用量** 打开“会话用量设置”窗口，统一管理显示开关、位置、数字样式与变化速度。设置保存期间可以关闭窗口，当前保存会继续执行。“显示会话用量”控制整条统计，默认开启；设置即时生效，无需重启，关闭后也停止统计读取。“会话用量位置”可选输入框上方或输入框工具栏，默认工具栏，选择会保存并即时生效。工具栏用量与左右控件的间距相等，右侧的上下文窗口圆环也计入间距。两侧空档放不下统计时，用量在控件下方居中另起一行。输入框换行、删行或用量数字宽度变化时会自动重新排布。原生工具栏重绘后，按钮仍留在原有行内。旧版布局无该挂载点时显示在输入框下方。“使用点阵数字”默认开启，关闭后即时切回普通数字，统计方式不变。点阵数字的“动画效果”可选“连续追踪”（默认）和“点阵变换”；后者用 500ms 重组，加载圆点可直接组成首个点阵数字。普通数字固定使用 120ms 渐隐与 180ms 渐显，隐藏动画选择和速度设置；切回点阵后恢复之前选中的效果。速度设置仅影响点阵的连续追踪。连续追踪下，TPS 与缓存命中率各自持续追踪唯一的最新目标，更新目标时从当前显示值继续，不重新开始或排队；离目标越远越快，越近越慢，同方向目标更新保留当前速度；反向目标先将旧速度归零，再朝新目标平滑加速，不再反向下探或上冲。“数字变化速度”可设置共用的最低、最高速度，默认 5 和 40 刻度/秒，点击“保存速度”后即时生效；两项动画到达最新数值后停止，活跃 TPS 仅在新正文到达时取得新的目标；起停与换向过渡期间可低于最低速度。开启减少动态效果时直接更新。本地 Codex 会话在所选位置显示正文接收速率（tok/s）与缓存命中率，分别配有速度表和数据库图标。速度表指针与 TPS 数字同步转动，刻度为 0–100 tok/s；超过 100 时仅指针停在最右侧，数字仍显示实际速度；缺少数据时指针归零。收到正文前显示 `-- tok/s`，首批正文到达即显示数值；缓存用量尚无数据时显示三个依次跳动的小圆点，首次数据就绪后直接显示数字；数字、单位与中文标签保留 12px 字号，图标保留轮廓样式；等待与滚轮动画均遵循减少动态效果设置。本轮结束后仍缺少数据则显示 `--`。TPS = 当前消息最近 3 秒收到的正文估算 Token 总数 ÷ 固定 3 秒，保留一位小数。仅 `item/agentMessage/delta` 正文参与，思考文本、思考摘要、计划与工具内容均不计入。新版 Codex 通过原生通知订阅取得正文片段。订阅在回复中途接入时，收到的第一段正文也能显示速率。旧版保留广播通道，并对重复片段去重。不再要求两个到达时间点或最小间隔，短回复、集中到达的片段也能显示数值，避免用毫秒级回调间隔作分母形成虚高速度。仅在新正文到达时更新读数，最后有效速度持续保留，超过 3 秒没有新片段也不隐藏。每批正文到达时只统计该消息最近 3 秒内收到的片段；新的正文消息重新建立窗口，首批片段立即更新，在此之前保留上一读数。新一轮开始时清空速度。结束时保留最后一次接收速率；没有观察到正文则显示 `--`。此前已完成且未观察到正文采样的会话也显示 `--`。ASCII 约 4 字符算 1 Token，其他字符约 1 字符算 1 Token。这是正文接收速率，不是模型精确生成速度；客户端合并传输无法还原原始生成时间，短回复读数不能据此估算后台吞吐。原生用量只更新本轮总量和缓存命中率，不参与正文速度计算。点阵变换与普通数字随新读数刷新，日志仍每秒读取。数值前不显示约等号，估算状态仅在悬停说明中提示。命中率仍按本轮真实输入 Token 加权；缺少数据显示 `--`，支持会话 ID 后附加 UUID 的原生日志文件，不支持远端会话，不改变请求或缓存策略。

统计读取失败或暂时为空时保留本轮数据，后续增量继续更新；Panel 心跳超时后释放旧连接，交给已有重连流程恢复。

## 环境要求

- 从源码构建需要 Rust 1.88 及以上版本，以及 Node.js 22.x 系列的 22.22.3 或更高版本，或 24.8 及以上版本。安装包使用原生 Rust 运行时，运行时不需要 Node.js。

## 本地运行

```bash
npm install
npm run build
npm start
```

打开 <http://127.0.0.1:47823>。在 macOS 上，SQLite 数据库默认保存在 `~/Library/Application Support/Codex Panel/data/panel.sqlite`。

如需启用前端热更新进行开发：

```bash
npm run dev
```

Vite UI 运行在 <http://127.0.0.1:5173>，并将 API 请求代理到本地服务。

## 使用 CLI

在项目目录中运行：

```bash
npm run panelctl -- project create \
  --id my-project \
  --name "My project" \
  --issue-key MY \
  --workspace-path /absolute/path/to/repository

npm run panelctl -- issue create \
  --project my-project \
  --title "Implement the next slice" \
  --status todo \
  --priority high \
  --labels product,mvp
```

每个项目都有一个全局唯一的项目 Key，长度为 1-32 位，支持字母、数字和中间的单个连字符或点号（例如 `TP-A-B`、`TP.ADMIN`、`TP-A.B`，后者生成 `TP-A.B-1`），不允许首尾符号或相邻符号；新 Issue 使用稳定的 `KEY-N` 编号。创建项目界面要求填写 Key；CLI 和自动仓库注册可省略 `--issue-key`，由服务分配下一个可用 Key。可在“项目文档”后的“项目设置”中原子迁移本地项目 Key 和历史本地 Issue 编号，任务与会话关联保持不变。CLI 只读查询既接受 Panel Issue ID，也接受其关联的 Jira Key。

不安装用户级命令也可以使用 `npm run panelctl -- ...`。运行 `npm run codex:install` 后，安装器会把受管的 `panelctl` 启动文件安装到 `~/.local/bin/panelctl`；该命令还会安装下文所述的 Codex Skills、独立 runtime 和生成式应用。通过 `CODEX_PANEL_URL` 可让 CLI 连接到其他本地或局域网服务。云端部署通过回环地址上的本地伴随服务配置，使用 `panelctl cloud login` 登录。

在 Jira 规划对话中，用户明确要求的仓库关联可以通过 `panelctl jira repositories set JIRA_ID --projects PROJECT_ID,... --if-version N` 保存；写入前必须用 `jira planning get` 读取最新的 `context.jira.version`。Panel 不会根据当前对话或目录自动推断仓库关联。

## 配置 AI 工作流

缺少本地 Codex CLI 时，AI 目录返回不可用状态，模型、Skill 和命令列表为空。模型读取成功时，可选的 Skill 或命令目录读取失败只使对应列表为空；模型目录仍必须可用。创建和运行对话仍需可用的 CLI。详见[本地 AI 目录可用性](docs/fork-capabilities.md#local-ai-catalog-availability)。

读取关联的飞书/Lark Docx 或 Wiki 正文时，Manage Panel 指引 Agent 优先使用 `lark-doc` 和 `lark-cli docs +fetch --as user`，复用已有访问权限；缺少授权或 scope 时先说明原因并询问你能否授权，只有你明确选择后才改用浏览器。

任务入口只附加 Manage Panel。它先读取需求，再通过 `panelctl workflow get <阶段> --project PROJECT_ID --json` 获取适用阶段的当前配置。纯调研核实来源、结论和未确定事项，不加载实现或代码审核 Skill；保存调研报告也不自动转成代码任务。获授权的代码改动再使用配置的实现和审核流程；明确要求代码审核时可以直接进入审核。`in_review` 也可表示调研报告等你确认。CLI 返回 `appliesWhen`、`prompt`、`rules`、有序 `skills` 及其路径、`mode` 和 `missing`；Agent 进入阶段时读取对应 `SKILL.md`。工作流解析只读取 Skills，不查询模型列表，因此模型列表读取失败不会阻断此操作。Skill 配置读取失败会报告问题，不当成空配置。

每个阶段都可在 Skill 选择旁编辑完整流程模板，修改步骤与输出格式，也可恢复默认。`{{skill_instructions}}` 自动填入所选 Skill 顺序或该阶段的默认方式。自定义模板替换默认步骤；任务上下文与 Panel 固定规则单独附带，可在编辑器中展开查看。

服务运行时，在 Codex Panel App 的“偏好设置 → 工作流 → 配置工作流”打开独立编辑页，编辑器占满左侧导航右边的区域。保存或点击“返回偏好设置”即可回到“工作流”标签的配置入口。可以分别为 AI 规划、任务执行、代码审核、任务交接选择有顺序的已安装 Skill，所有本地项目共用。阶段留空时分别使用 Codex 原生 Plan、默认 Codex 执行、官方 Codex CLI 审核、Panel 内置交接。任一选中 Skill 在目标项目不可用时，整个阶段使用默认流程并提示缺失项。进入适用阶段时读取当前配置，包括已有对话的后续阶段；已完成阶段不会重跑。需要沿用原规划流程时，依次选择 `grill-with-docs`、`to-spec`、`to-tickets`；执行阶段可选 `implement`。不会根据本机安装情况自动配置。默认行为与限制见[英文详细说明](docs/fork-capabilities.md#configurable-ai-workflows)。

实施中遇到可修复的问题时，任务保持处理中。代理修正并核实交付结果后再提交审核。单独请求审核时只读。同一改动已有的有效检查可以复用，修复问题或对外发表评论需要相应授权。

## 安装 Codex Skills

先安装依赖，再显式安装 Codex 集成：

```bash
npm ci
npm run codex:install
```

本地打包读取仓库根目录的 [BUILD_NUMBER](BUILD_NUMBER)。同一份源码在不同克隆、worktree 和源码压缩包中使用相同的构建号，重复安装也不会变。需要新编号时，将文件中的数字加一并随代码提交。`codex:install` 在准备资源前打印 `Codex Panel local Build N`，并实时显示构建输出。

本地包和正式包均可在「关于」查看版本及 `Build N`。macOS 和 Windows 正式包使用 GitHub Actions 的发布运行编号，macOS 也将该编号写入 `CFBundleVersion`。详见[构建号](docs/fork-capabilities.md#local-build-numbers)。

集成命令会构建独立 runtime 并复制到 `~/Library/Application Support/Codex Panel/runtime`，把 `manage-panel` 和 `handoff-panel` 复制到标准用户 Skill 目录 `~/.agents/skills`，把 `panelctl` 安装到 `~/.local/bin`，然后生成 macOS 启动器；启动器还会在自己的 App bundle 中保存一份受签名保护的 runtime 副本。安装结果都是带所有权标记的真实副本，不是指回 Git 仓库的符号链接。单独运行 `npm ci` 只安装项目依赖，不会写入这些用户级集成。安装完成后启动一个新的 Codex 任务即可使用 `$manage-panel` 和 `$handoff-panel`。

固定数据目录没有 `panel.sqlite` 时，两种安装方式都会先查用户目录的受管旧版，再查系统目录的受管旧版。如果目标目录为空，本地安装器还会检查仓库的 `.data`。找到后通过在线快照复制数据库，一并复制附件和本地配置，保留仓库源数据。本地安装器还会清理原来由本仓库管理的 `~/.codex/skills` 和 Node 可执行目录软链接。重复运行时只会原子更新带 Codex Panel 所有权标记的文件；用户自己维护的文件和目录不会被覆盖。移动或删除仓库不会破坏已经安装的 runtime。拉取代码更新后，再运行该命令安装新版本。

浏览器中的 `taskboard.*` 设置和草稿会迁移为 `panel.*`。旧 `CODEX_TASKBOARD_*` 环境变量仍可作为回退别名，但新配置应统一使用 `CODEX_PANEL_*`。

`$manage-panel` 会指导 Codex 检查 Issue、将其移动到 `in_progress`、使用乐观版本控制、验证工作并移动到 `in_review`；只有用户明确确认验收或要求标记完成时，才会将 Issue 移动到 `done`。

`$handoff-panel --issue PROJECT-123 重点保留验收结论` 可以在任意 Codex 对话中使用。它会先解析目标 Issue 和全局交接配置，使用选中的 Skill 或 Panel 内置总结生成脱敏临时文档，再把文档逐字作为 Codex Agent 的 `AI 对话交接` 评论附加到 Issue。发布失败时仍保留临时文档；不要求安装或修改个人 `handoff` Skill。

## 嵌入 Codex

工作流 Skill 搜索支持带 `$` 前缀的引用，例如 `$shay-skills:review`。
工作流选择器按真实 Skill 文件去重，优先显示带命名空间的 ID，并保留已有选择。

点击 Codex 左侧的“任务面板”可打开面板。再点一次可收起并返回之前的 Codex 页面，Panel 应用和后台服务继续运行。详见[面板导航](docs/fork-capabilities.md#switch-between-panel-and-native-codex-destinations)。

开启隐藏额度提示后，切换会话新增的横幅会立即隐藏，不再等待页面延迟刷新。

### 推荐：使用 Codex Panel 桌面端

启动器将“运行概览”和“偏好设置”分开。进入“偏好设置 → 聊天”可开启“隐藏额度耗尽提示”，默认关闭。开启后会在连接期间隐藏 Codex 和工作额度耗尽横幅，关闭后恢复；选择会记住并在重启后生效，不改变账户额度。详见[横幅显示设置](docs/fork-capabilities.md#exhausted-usage-banner-visibility)。

针对 ChatGPT 桌面版（已核对 26.917.51856 和 26.917.71314 的源码结构），可在启动器 **偏好设置 → 模型与高级** 开启 **移除账号额度不足时 API 发送限制**。Panel 在后台准备适配，并尝试在下一次启动 Codex 时载入。适配启用后，开关即时生效，无需重启 Panel 服务或刷新 Codex；未发送的输入保持不变。启动器各项设置（含宠物声音）统一仅点击开关或键盘操作开关才会切换，点击标题、说明和行空白不切换。此开关默认关闭，独立于隐藏额度提示；关闭后立即恢复原有额度判断。开启时，Panel 适配本地 Codex 输入框，避免登录账号额度耗尽时错误禁用自定义模型服务的发送入口，保留现有登录和服务凭据。Panel 自动发现当前输入框模块并识别额度与 provider 代码结构，文件哈希或压缩变量名变化不再需要逐版本登记；无法识别的结构保持原行为。兼容范围与验证限制见[自定义服务发送](docs/fork-capabilities.md#custom-provider-send-availability)。

停止拖动约 300 毫秒后，Panel 会读取并保存窗口的实际大小。调整后立即关窗或退出也会保存。下次启动或本地重装后会恢复这个尺寸。最大化和全屏不会覆盖普通窗口的大小。

macOS 上，首次安装和重装都用 `npm run codex:install` 安装到 `/Applications/Codex Panel.app`。安装成功后，安装器会移除 `~/Applications/Codex Panel.app` 的受管旧副本。即使两处原来都有受管副本，也只保留系统目录中的新版。如果「登录时启动」指向旧副本，安装器会同步更新路径并保留其他启动参数。安装器仍会清理受管的旧引导器 `~/Applications/Codex.app` 并迁移旧 Swift 启动器，不会覆盖非受管应用或修改官方 Codex。

Tauri/Rust 桌面端仍使用 `~/Library/Application Support/Codex Panel/data` 数据目录和 `~/.local/bin/panelctl` 命令。移动或删除源仓库不影响使用。仓库的 **Run** 操作会安装并打开系统目录中的应用。手动启动可从 Finder 打开，或执行以下命令。

```bash
open "/Applications/Codex Panel.app"
```

运行概览的 **Codex 连接 → 重启 Codex** 可在确认后完整退出并重新启动 Codex，重新加载核心配置（包括 Ultrafast 模型目录）；正在运行的任务会中断。**Panel 服务 → 重启服务** 在连接正常时只重启 Panel 并重新连接。

应用常驻 macOS 菜单栏。菜单会显示当前运行状态，并提供打开内嵌 Panel、一个随状态切换的启动/停止项、独立的重启服务操作，以及浏览器、日志和数据目录入口；浏览器和重启操作只在服务运行时启用。菜单还可分别控制开机自启动、应用启动时连接 Codex、连接后自动打开 Panel；后两项默认开启。只有当前注入已挂载到 renderer 并持续发布新鲜心跳时，状态才显示“正常”。受管集成意外退出后会按 2、5、15 秒重试；60 秒内第四次失败后停止自动恢复。

管理窗口使用 Tauri WebView 承载的 React 与 Radix Themes；运行概览、分组偏好和内嵌工作流编辑器共用简洁控件与明暗主题，服务、进程和文件操作沿用现有 Rust command。左侧固定导航区分运行概览、偏好设置和关于；打开面板的主操作放在运行概览的状态摘要和服务操作区域内。版本信息、检查更新、安装更新与发布说明集中在关于页；日志与运行诊断保留在运行概览。右侧使用简洁状态摘要，按“服务与连接”和“功能与维护”分组；上方三张等高连接卡片，下方用紧凑横向卡片展示会话菜单和 Codex 更新。卡片使用纯图标按钮，悬停显示说明；更新按钮按状态切换为检查、加载或安装，会话菜单详情按需展开。偏好设置默认打开“常用”，集中展示登录时启动、连接 Codex、自动打开任务面板和系统外观。通过标题下方的标签切换到“聊天”“模型与高级”或“工作流”。Codex 连接就绪与内嵌 Panel 实际可见会分别显示，等待 renderer 的打开请求会保持排队而不是误报失败，Panel 刚显示时触发的原生 Codex 操作也会短暂等待首个 host bridge heartbeat。异步操作按钮会至少显示 300ms loading，再短暂保留清晰的成功或失败状态；服务启动、停止和重启等待进程生命周期操作时，管理窗口仍保持响应；浏览器入口会校验并保留启动器的私有回环地址。启动偏好、更新与 Release、日志、数据目录和运行详情位于下方。窗口标题区与 macOS App/Dock 使用同一套带 `PANEL` 角标的 Codex 明暗图标，并跟随系统外观切换。

Panel 会在运行概览的会话菜单卡片中显示加载状态，失败时可手动重试而无需重启 Codex。

发布成功后，流水线自动把 7 个版本文件和单份中文[更新日志](CHANGELOG.md)提交回 main：已发布条目按标签快照归档到对应版本，标签之后新增的条目仍保留在“未发布”。拉取 main 的版本同步提交后，源码编译和本地重装即可使用对应版本。

Fork 从 `0.0.1-fork`（标签 `v0.0.1-fork`）开始独立版本，不再随上游版本变化。已有本地 `0.1.0` 开发版需手动安装一次以切换到新版本线。

Panel 检查自身更新无需连接 Codex。启动时先读缓存，没有有效缓存时查询 Fork 的 GitHub Releases。Panel 持续运行时，缓存到期后会在后台复查。成功结果缓存 24 小时，临时失败缓存 5 分钟，API 限流持续到 GitHub 指定的重置时间。手动检查可绕过成功缓存，所有入口都遵守限流。

左侧「关于」旁的红点表示 Panel 有新版本。复查期间或复查暂时失败时，Panel 会保留本次运行中已发现的版本。若更新包已经验签，「安装并重启」入口也会保留。

检查优先使用 Panel 登录的 GitHub 账号，未登录时沿用本机已认证的 `gh` CLI，否则使用匿名 GitHub API。Panel 令牌失效时明确要求重新登录，不静默回退匿名，并分别提示额度耗尽、网络失败、暂无 Release、已是最新版本或发现新版本。只有规范化的 `vX.Y.Z-fork` 标签会成为更新候选，**关于 → 版本更新 → 自动下载** 默认开启，关闭后只检查版本，点击 **下载更新** 才下载。设置会保存，并对启动、后台、菜单与关于页检查生效。下载仍验证签名，只有用户确认后才安装并重启 Panel。macOS 使用原生前台确认弹窗，其他平台继续使用 Tauri 对话框。官方 Fork 构建内置更新公钥，自定义构建可用 `CODEX_PANEL_UPDATER_PUBLIC_KEY` 覆盖。详见[更新包配置](docs/fork-capabilities.md#signed-in-app-updates)。

在 **关于 → 版本更新 → GitHub 账号** 中点击 **登录 GitHub**，复制显示的授权码，在 GitHub 官方授权页确认；成功后显示 `@账号`，可点击 **退出登录**。登录可选，仅用于认证读取公开发布信息，令牌保存在系统凭据库；Linux 需要已安装 `secret-tool` 且 Secret Service 已解锁。登录或退出会清除旧检查缓存，不会自动检查或下载更新。详见[GitHub 更新登录](docs/fork-capabilities.md#github-login-for-update-checks)。

打开“关于”只读取本地账号信息，不读取钥匙串。旧登录尚未保存账号名时显示“已保存 GitHub 登录”，检查更新读取凭据后补齐。安装不同的 ad-hoc 构建后，实际检查更新或登录、退出时仍可能需要系统授权。

发现新版本后，**关于 → 版本更新** 会显示该版本的说明，支持 Markdown 标题、列表、行内格式和长内容滚动。没有说明时显示“该版本暂无版本说明。”；“查看发布说明”仍可打开 GitHub 发行版。下载并通过签名验证后，安装确认框只显示目标版本、确认提示和“稍后 / 安装并重启”按钮，不再重复展示版本日志。

macOS 上，通过 **关于 → 版本更新 → 安装并重启** 更新 Panel 也会迁移到 `/Applications/Codex Panel.app`。Tauri 验签后先在原位置安装。新版从 `~/Applications` 启动时自动迁移。系统副本版本更高时，验签后直接使用它。版本相同时使用刚启动的更新包，不比较本地 Build 号。系统副本启动后，Panel 会更新指向旧副本的登录启动项并清理用户目录中的受管副本。若没有写入系统目录的权限，Panel 会提示迁移未完成并保留用户副本。数据目录不变。

App bundle 内包含原生 Rust Panel runtime、`panelctl`、两个 Panel Skills 和构建后的网页界面，不再打包 Node.js 或主机侧 JavaScript 依赖。网页界面与 Codex 渲染器中的注入逻辑继续使用 JavaScript。macOS 安装器依次使用 `CODEX_PANEL_CODESIGN_IDENTITY`（允许 `-` 表示 ad-hoc）、`APPLE_SIGNING_IDENTITY`、可复用的匹配本机证书；都不可用时使用 ad-hoc 签名。Windows 的 Authenticode 签名可选：配置证书与 `CODEX_PANEL_WINDOWS_CERTIFICATE_THUMBPRINT` 时签名，全部留空时生成未签名的 NSIS 安装包；两种模式都保留 Tauri 更新包签名。macOS 与 Windows 并行打包，两边均成功且六项发布资产通过校验后才发布。

连接前，应用会先校验自身 App 签名和打包 runtime，再按 OpenAI 的 Identifier 和 Team ID 校验官方 `ChatGPT.app` 及其内置 Codex 可执行文件，拒绝符号链接，并从子进程环境中移除 Node、shell 和动态加载器注入变量。Windows 始终在执行前校验编译进 launcher、覆盖原生运行时和全部 Panel 资源文件的 SHA-256 清单；配置了 Authenticode 证书的构建还会校验 launcher 的签名者。Panel 服务通过启动器持有的监听器和私有实例 token 仅绑定回环地址。如果正在运行的 Codex 已暴露有效 CDP，包括旧 Swift 启动器留下的端口，新 injector 会接管真实端口；否则通过 macOS LaunchServices 使用随机私有 CDP 端口启动官方应用。已经在无 CDP 模式下运行的 Codex 仍需完全退出后才能重新以 CDP 启动。运行状态、打开和停止请求在 macOS 使用受启动 token 保护且仅当前用户可访问的 Unix socket，在 Windows 使用启动器持有的子进程控制管道；Windows 上的 Panel 生命周期操作通过受启动 token 认证的 named pipe 中断 native Codex turn。停止或退出 Tauri 只会等待自己负责的 injector 和 Panel 服务退出，官方 ChatGPT/Codex 应用继续运行。应用不会修改 `ChatGPT.app` 或 `app.asar`。

启动器持有的 Panel 监听器优先使用 `127.0.0.1:47823`，端口不可用时回退到私有随机端口。Codex CDP 继续使用独立的随机端口。

更新仓库代码后，请重新运行 `npm run codex:install`。OpenAI 正常签名的 `ChatGPT.app` 更新无需重新安装 Panel。`npm run launcher:install` 仍作为兼容别名保留。最近一次管理器日志位于 `~/Library/Logs/Codex Panel.log`。

### 备选：在终端运行启动器

完全退出所有正在运行的 Codex 窗口，然后运行：

```bash
CODEX_PANEL_HOST=127.0.0.1 npm run codex
```

该命令会在前台运行同一套生命周期。使用嵌入面板期间请保持命令运行。

### 高级用法：保留当前窗口并单独打开 Panel 窗口

保持现有 Codex 窗口开启。在 Panel 仓库中，以独立 CDP 端口启动第二个 Codex 实例：

```bash
open -n -a /Applications/ChatGPT.app --args \
  --remote-debugging-port=9231 \
  --remote-allow-origins=http://127.0.0.1:9231 \
  --disable-features=LocalNetworkAccessForSubframeNavigations
```

新的 Codex 窗口出现后，在另一个终端中运行注入器：

```bash
CODEX_PANEL_HOST=127.0.0.1 \
npm run codex:inject -- --port 9231 --open
```

使用嵌入面板期间，请保持注入器终端运行。原 Codex 窗口不会受到影响，新窗口会显示 Panel 侧边栏入口。如果端口 `9231` 已被占用，请在两条命令中使用同一个其他端口。

CDP 可以访问后，启动器会等待最多 30 秒，让 Codex 创建主 renderer，再等待初始 `app://` 文档完成加载，然后启用 CSP bypass 并受控重载一次 renderer。它会忽略头像浮层等辅助 renderer；把这次重载推迟到 `complete` 后，既能让 Codex 完成桌面 bootstrap，也不会进入 fallback 错误页。启动器在第一次主 renderer 尝试时就会消费自动打开请求；如果 frame 仍失败，本地服务和页面上的重试入口会保留，但不会循环把用户从对话拉回 Panel。

Codex 自带的渲染器 CSP 会阻止任意 HTTP iframe。CDP CSP bypass 不会追溯改变已经加载的文档，因此启动器启用 bypass 后必须执行上面的 bootstrap 后受控重载，再打开 Panel。Chromium 151 还会对回环地址的子框架导航执行 Local Network Access 检查，因此启动器只关闭 `LocalNetworkAccessForSubframeNavigations`，并由受管 iframe 显式委派对应的本地网络权限；其他 Local Network Access 检查仍保持启用。接管或刷新已有 resident renderer 时也遵循同一个单次重载规则。同一台设备上的其他进程无需认证即可访问 CDP。由于关闭 Panel 后会按设计保留由管理器启动的 ChatGPT，因此在这个启用了 CDP 的 ChatGPT 实例整个运行期间，都只能运行可信的本地代码。

### Linux App：Ubuntu 24.04 x64 软件包

Linux 桌面版第一版仅支持 Ubuntu 24.04 LTS x64。请先安装官方 ChatGPT 桌面版 `.deb`，并确认运行 `chatgpt` 可以打开它。然后从 Fork 的 [GitHub Releases](https://github.com/shay-wong/codex-panel/releases/latest) 下载 Codex Panel `.deb` 或 `.AppImage`。请将以下命令中的 `<file>` 替换为下载的文件名。

安装 `.deb` 软件包：

```bash
sudo apt install ./<file>.deb
```

或者运行 AppImage：

```bash
chmod +x ./<file>.AppImage
./<file>.AppImage
```

如需在 Ubuntu 24.04 x64 上构建这两种软件包，请运行：

```bash
npm ci
npm run app:build:linux:x64
```

第一版不支持 ARM64、Fedora、RPM 软件包或其他 Linux 发行版。

macOS 本地构建优先使用 `CODEX_PANEL_CODESIGN_IDENTITY`，其次为 `APPLE_SIGNING_IDENTITY`；资源准备与 `app:sign` 在未指定时均使用 `-`（ad-hoc）。构建及 `npm run app:sign -- /App的绝对路径` 使用同一身份；先签原生运行时，再生成完整性清单，最后签启动器和 App。单独构建命令不会完成最终 App 签名，独立的发布签名策略保持不变。

### Windows App：托盘启动器与内置 Panel

先从 Microsoft Store 安装官方 Codex App。在 Windows x64 上运行以下命令构建当前用户级 NSIS 安装包：

```powershell
npm ci
npm run app:build:windows
```

安装包位于 `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/`。它包含托盘启动器、原生 Rust 运行时、本地服务、构建后的 Web UI、`manage-panel` Skill、`panelctl.cmd` 和注入脚本。Panel 数据存储在 `%LOCALAPPDATA%\Codex Panel\data`，日志存储在 `%LOCALAPPDATA%\Codex Panel\Logs`，Skill 会复制到 `%USERPROFILE%\.agents\skills\manage-panel`。

在 WSL 中运行 `panelctl` 时，它会自动查找 `%LOCALAPPDATA%\Codex Panel\data` 下的 Windows launcher descriptor，并通过 Windows `curl.exe` 请求正在运行的 Windows 桌面端。只有需要显式覆盖 descriptor 时，才设置指向 WSL 路径的 `CODEX_PANEL_WSL_RUNTIME_FILE`。

Windows 安装包由 GitHub Actions 打包，不要求 Authenticode 证书。全部不配置时发布未签名 NSIS，Windows 可能提示未知发布者或按系统安全策略阻止运行；配置证书与 `CODEX_PANEL_WINDOWS_CERTIFICATE_THUMBPRINT` 时签名，配置不完整或格式错误会报错。`npm run app:build:windows:unsigned` 可显式选择未签名构建。Tauri 更新包签名和 runtime 完整性检查继续保留；应用内更新会验签后安装对应 Release 的包。隐私说明见[隐私策略](PRIVACY.md)，保留数据的行为见 [Windows 卸载说明](docs/windows-uninstall.md)。

Codex 26.715.52143 的渲染器 CSP 会阻止任意 HTTP iframe。因此，启动器会启用 CDP CSP 绕过，重新加载该渲染器一次，安装文档启动脚本，并等待 Panel OOPIF 实际加载。同一台机器上的其他进程访问 CDP 时不需要身份验证，因此启动器运行时只能运行受信任的本地代码。

如果 Codex 已通过其他方式启用了 CDP，可运行：

```bash
npm run codex:inject -- --port 9229 --open
```

该命令也会持续运行，以便注入的标签页在服务退出后重新启动 Panel。使用 `Ctrl-C` 停止。

兼容的 Codex 版本会把「任务面板」默认放在原生侧边栏快捷方式的第一位。个人 Dot 可见时，「任务面板」排在它后面。通过「更多 → 自定义侧边栏」可调整顺序或将入口移到「更多」。无法注册原生快捷方式时，启动器会检查侧边栏中已有的「任务面板」按钮是否已加载。Panel 填满原生标题栏下方的工作区，保留窗口拖动和原生导航。打开任务面板时，原页面的上下文操作、侧栏高亮和代码审查等页面的辅助栏会隐藏，关闭后恢复。紧凑账号菜单中的名称和头像会用于 Issue 活动。通知统一叠放，悬停或键盘聚焦时展开并暂停消失，可滑动关闭或执行提供的撤销操作。

无论当前位于会话页，还是 Plugins、Sites 等原生页面，都可以直接点击 Panel 入口打开任务面板。再次打开时会恢复上次选择的任意项目，包括“所有项目”；Panel URL 显式包含 `project` 参数时仍以 URL 为准。Panel 已加入 Codex 原生导航历史：返回回到打开面板前的页面，前进重新打开面板；从面板进入原生目的地后，也能返回面板。显示状态跟随实际路由，不再匹配按钮或命令标题；切换主题等不导航的操作保持面板打开。

在 Jira 议题中点击「在新对话打开」，草稿会使用关联仓库。关联多个仓库时，先选择本次对话使用的仓库。

已绑定会话的本地任务也可以点击“在新对话打开”，主动打开新输入框并填入任务与交接内容；首次手动发送后才更新绑定。见[英文工作流说明](docs/fork-capabilities.md#configurable-ai-workflows)。

“在对话中打开”会选择对应的原生 Codex 项目，并在本地和 SSH 项目中都打开尚未发送的输入框。本地草稿使用 `$manage-panel`，包含 Issue 编号、标题、最新“AI 对话交接”和 `panelctl` 读取位置，并在执行前刷新 Issue；SSH worker 无法调用本机 `panelctl`，所以远程草稿直接包含当前 Issue 描述、评论和开发上下文。两种草稿都跟随 Panel 界面语言、不显示内部路由标记且不会自动发送；只有第一次真实发送创建 Codex 任务后，Panel 才会写回对应的本地或 SSH thread binding，SSH Issue 也只在此时移到处理中。记录的 ID 可通过 Codex 原生路由桥接点击打开。每个 Issue 可以绑定一个 Git 分支或一个 worktree；选项从所选 Codex 项目的仓库中扫描，而不是手工输入。该集成复用 Codex 现有的项目、输入框和路由标记，导航连接通过 React 祖先属性找到已有 MemoryRouter，并观察 push、replace 和 go；不会替换 `fetch`、加载私有代码块或编辑 Codex 数据文件。

本地内嵌 AI 对话也可以通过聊天标题栏中的关联菜单绑定到 Issue。打开菜单时会直接加载对话原始项目中的活跃 Issue，即使当前看板正在查看另一个项目，也可以正常改绑或取消关联。关联后的对话会显示在 Issue 的活动时间线中，点击即可打开对应的本地聊天。桌面端可以拖动聊天标题栏移动窗口，从上边或左边调整大小，或者最大化和还原；Panel 会在下次打开时恢复普通窗口的位置、尺寸和最大化状态。移动端继续全屏显示，不会覆盖桌面布局记录。Markdown 图片引用本地 PNG、JPEG、GIF 或 WebP 文件时，会通过 Panel 仅限回环访问的图片接口显示；路径包含空格时必须使用 URI 编码或尖括号。发送 `/handoff` 或 `/交接` 可以让同一 Codex 线程总结当前讨论；命令后还可以追加需要重点保留的内容。加入 `--issue ISSUE-ID` 可以把交接记录到指定的活跃 Issue，而不是当前关联的 Issue，例如 `/交接 --issue PROJECT-123 重点保留验收结论`。

需要把交接附加到 Panel Issue 时，使用 `$handoff-panel --issue ISSUE-ID [交接重点]`；原生和内嵌 Codex 对话都适用。它使用全局交接配置或内置总结，逐字复用脱敏后的临时文档；发布失败时保留文档并明确报告部分失败，不修改个人 Skill。成功的交接会进入 Issue 活动流程，供后续 Codex 任务读取。Issue 的状态、优先级、负责人、工作流、开发上下文和重复周期使用跟随 Panel 明暗主题的菜单，不再依赖浏览器原生下拉层。

如需使用其他 UI 来源，请在用户脚本运行前设置 `window.__CODEX_PANEL_URL__`。自定义来源只有显示权限：可以接收主题更新，并向宿主报告标题栏拖拽区域；但不会收到 Codex 项目、用户身份、thread ID、绝对工作区路径，也不能打开或创建原生任务、展开侧边栏或操作自动化。只有 `window.__CODEX_PANEL_MANAGED_ORIGIN__` 指定的启动器受管来源（默认是本地 Panel 来源）拥有这些原生能力。

## 配置

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `CODEX_PANEL_HOST` | `0.0.0.0` | HTTP 监听地址；使用 `127.0.0.1` 可禁用局域网访问 |
| `CODEX_PANEL_PORT` | `47823` | 本地 HTTP 端口 |
| `CODEX_PANEL_TRUSTED_ORIGINS` | 未设置 | 允许通过回环反向隧道访问的逗号分隔精确 HTTPS 来源 |
| `CODEX_PANEL_HOME` | macOS 上为 `~/Library/Application Support/Codex Panel` | 已安装 runtime 和默认数据根目录 |
| `CODEX_PANEL_DATA_DIR` | `$CODEX_PANEL_HOME/data` | SQLite 数据目录 |
| `CODEX_PANEL_URL` | `http://127.0.0.1:47823` | CLI API 地址 |
| `CODEX_PANEL_WSL_RUNTIME_FILE` | 从 Windows `LOCALAPPDATA` 自动发现 | Windows launcher descriptor 的 WSL 路径 |
| `CODEX_PANEL_CODESIGN_IDENTITY` | 匹配的本机 Apple Development 身份，否则为 `-` | 签名 `Codex Panel.app` 时显式指定身份名称或证书哈希 |
| `CODEX_PANEL_WINDOWS_CERTIFICATE_THUMBPRINT` | 无 | 可选的 Authenticode 证书指纹；不配置时生成未签名安装包 |

`npm start` 会输出本地 URL 和可用的局域网 URL。同一受信任网络中的协作者可以打开局域网 URL，共用同一个 Panel 服务。任务、评论和附件变更会通过服务器发送事件广播到所有已打开的客户端；重新连接的客户端会执行完整刷新，避免遗漏断线期间的变更。协作者可设置 `CODEX_PANEL_URL=http://<host-ip>:47823`，让 `panelctl` 连接共享服务。

局域网模式没有账户认证：受信任局域网中任何能够访问该 URL 的人都可以读写 Panel。通过公网访问或部署到云端时，必须设置经过认证的访问边界。

连接本地监听器的反向隧道必须把公网 HTTPS 来源配置到 `CODEX_PANEL_TRUSTED_ORIGINS`，例如 `https://board.example.test`；多个来源使用逗号分隔。每项必须是无路径、查询、片段、凭据或通配符的精确 HTTPS 来源，空值和规范化后重复的来源会在启动时被拒绝。代理或隧道必须保持回环 socket 连接，并保留与配置完全匹配的公网 `Host`，或把它改写为本地或私有地址。代理必须保留浏览器提供的 `Origin`；只有请求没有该头时才能补入已配置的公网 HTTPS 来源，且不能依赖 forwarded headers。使用已配置公网 Host 或 Origin 的请求可以访问普通 Panel HTTP 和实时接口，但不能获得设备本地能力。旧名称 `CODEX_TASKBOARD_TRUSTED_ORIGINS` 仅保留兼容读取。

## 通过 Cloudflare 共享

两位相互信任的协作者可以在 Cloudflare 上运行 Panel：Worker Static Assets 和 API 路由负责提供服务，D1 作为权威业务数据库，私有 R2 Bucket 保存附件。部署使用带共享密码的 HTTPS Basic Authentication，并在全局修订号变化后刷新已打开的看板。

仓库没有预先配置可用的远端资源 ID 或自定义域名。提交的 Wrangler 文件只是本地开发和 dry-run 模板；执行任何远端迁移或部署前，必须自行创建 Cloudflare 资源并替换其中的全零 D1 ID。

每台设备保留各自的项目检出路径映射，并继续通过本地伴随服务提供 Codex、Git/worktree、Skill 和 MCP 能力。云端模式不会回退到本地 SQLite 数据库，也不会同时写入本地和云端数据库。

有关所有者部署、现有 GitHub 安装配置、密码轮换、本地路径映射和一次性本地数据迁移流程，请参阅英文版 [Cloud collaboration](docs/cloud-collaboration.md) 指南。

## Issue Markdown

Issue 描述和评论支持 GFM，包括表格和任务列表。任务列表中的行内代码会和正文一起排在 checkbox 右侧。带 `mermaid` 标记的围栏代码块会在加载后渲染为只读图表；渲染失败时保留源码。Markdown HTML 注释不会显示，原始 HTML 默认禁用。

## 验证

本地 Rust Debug 编译仅保留文件/行号信息，并关闭增量编译以减少磁盘占用；测试继承相同设置，Release 构建不变。可清理旧 Debug 产物，保留 Release 和重装缓存：

```bash
cargo clean --manifest-path src-tauri/Cargo.toml --profile dev
cargo clean --manifest-path src-tauri/Cargo.toml --profile dev --target-dir src-tauri/target/aarch64-apple-darwin
```

第二条清理显式 Apple Silicon 目标（如有）。Debug 产物按需重新生成，下次 Debug 编译会更慢；已安装应用和 Panel 数据不受影响。

```bash
npm run check
```

该命令会运行 TypeScript 检查、生产前端构建、组件测试，以及服务器、CLI 和注入脚本测试套件。

浏览器端到端测试单独运行：

```bash
npx --yes playwright@1.64.0 install chromium
npm run build:web
E2E_TELEMETRY_DISABLED=1 npm run test:e2e
```

测试会通过随机回环端口启动本地 Panel，使用一次性数据、工作区和技能目录，禁用 Codex 执行及 Jira/云端请求。CI 在代码 PR 和手动检查中运行此套件，失败产物保留 14 天。

管理窗口重启后恢复上次普通尺寸；全屏和最大化尺寸不覆盖记录。
