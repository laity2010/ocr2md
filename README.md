# Lab-Frame · 独立空白框架与 Workspace F02（2026-11-20）

这是独立的框架型 Lab，不是 Main 的附属客户端。**不调用 Main 编辑 Cookie、`/api/session`、`/api/workspace/roots`、Main 的本地端口或 V1 目录服务。** 业务空壳四窗仍不读取 OCR、PDF、MinerU、SQL 或用户正文；仅在公开 Frame F02 API 上提供通用目录和文件 I/O。与其它 Lab 共用的仅是中性的 `/labs/` 发布门户／网关，不引入新 Tunnel、监听端口或发布根。

## 正式授权与目录边界

- 服务端权限权威是本项目独立私有配置 `ocr2md/.ops/frame-access.json`，**不入 Git、不进入静态发布资源**。通过 `python3 scripts/frame_access_setup.py` 首次生成，默认仅纳入存在的 `~/Documents`、`~/Library/CloudStorage`、`~/Downloads`；可在首次执行时重复 `--root /实际目录` 指定更窄的白名单。不得以 `~` 或 `/` 作为全盘授权根；需额外目录时在 Mac 上运行 `python3 scripts/frame_access_setup.py --add-root /实际目录`，无需修改源码或访问码。
- 每个私人配置保存随机 16 位访问码、独立 256 位签名密钥及允许的绝对目录，权限 `0600` 且所有者必须为当前服务用户；无配置、权限不安全、目录不存在时一律拒绝读写。访问码仅在 Mac 本机用 `python3 scripts/frame_access_setup.py --show-code` 查看，避免进入仓库、日志或 GitHub。
- iPad Safari 在「工作区 → 资料目录 → 浏览目录」的目录树上方，直接在同一工作区输入专属访问码并点击「授权 Frame」，`POST /labs/lab-frame/api/workspace-io/unlock` 发放 **7 天、HttpOnly、Secure、SameSite=Lax、Path=/labs/** 的 HMAC 签名会话 Cookie；`GET .../session` 仅返回是否已授权。授权码尝试限流；未经授权的 `roots/browse/probe/list/read/create/replace` 均 403，不提供 CORS，也不借用 Main 登录。
- 公共目录发现为 `GET .../roots` 与 `GET .../browse?path=...`；目录范围由 Frame 白名单校验（含目录符号链接/路径穿越限制）；文件 I/O 一律在选定的 `workspace.dataDirectory` 下，通过独立凭据重复校验。V2 调用 F02 正式端口继承同一**Frame** 身份，不另建业务私有文件授权。

## 工作流与窗口

1. 打开 `https://ocr2md.laity.bid/labs/lab-frame/` 默认显示原有全局设置 `settings.json`；四窗空白框架、导航 Tom Select、AG Grid、Sarasa、全局状态栏和顶栏保存保持原组件，绝不重造平行设置。
2. 选择「工作区 → 目录 → 资料目录 → 浏览目录」；若未授权，目录选择区域的树状目录上方显示密码输入框和「授权 Frame」按钮（**不在全局顶栏、不弹窗**）。提交有效访问码并确认签名会话后，在同一区域自动加载目录树；已授权时隐藏输入框。目录树初始收起、仅用户点击才展开，可手动「刷新 Mac 目录」；授权过期刷新时清空旧目录并恢复输入框。
3. 采用目录或更改路径立即执行真实 `probe`（随机临时文件写入、读回并删除）并在全局状态栏显示结果；采用不自动保存，顶栏「保存」仅提交现有设置。刷新后对已保存目录重新探针，不自动导入或改写用户文件。
4. 同一目录重复采用仍重新检查；目录树的每 5 秒后台刷新仅更新已展开分支；用户点击「刷新目录」会重新请求 Frame 自己的授权根清单（含新加入的 Obsidian 工作目录），保留仍有效的选中与展开状态。无权限或 I/O 异常不得显示已验证成功；多轮请求只允许最新结果更新状态。

## 公开 F02 API 与数据安全

`ui/frame/workspace-io.js` 暴露 `createFrameWorkspaceIO()` / `frameWorkspaceIO`，对应 `scripts/frame_workspace_io.py`：`probe(workspace)`、`listFiles(workspace,path='')`、`readFile(workspace,path)`、`createFile(workspace,path,contentBase64)`、`replaceFile(workspace,path,contentBase64,expectedSha256)`。文件最大 **8 MiB**，create 独占拒绝覆盖，replace 要求原文件 SHA-256 CAS，并以同目录临时文件原子更新；服务器无删除接口，拒绝路径越界、符号链接及硬链接文件。用户原始 MinerU/PDF 不会因目录绑定自动修改。

服务端复用中性统一 Lab Gateway（`/labs/lab-frame/api/workspace-io/*`）。部署前验证独立配置、Gateway Python 可执行和单一可信 HTTPS LAN Origin；不再检验 Main/V1 的进程或配置。发布使用仓库 `release/` + manifest，独立状态与 Git SHA 核验。


## 公共文档编辑权核心（WP09B1 · 独立验收）

`scripts/frame_edit_lease.py` 是 Frame 拥有的后端通用租约核心。现有统一 Gateway 为单进程、多线程；未来接线必须从 Frame scripts 的同一规范模块名导入唯一 `DOCUMENT_EDIT_LEASES`，不能在各州新建实例或用 Origin/Cookie/客户端路径作为租约权威。仅在隔离测试允许构造 `DocumentEditLeases` 实例。运行时状态保存在服务进程内存；没有新增端口、凭据、用户库表、锁文件或状态数据库。进程重启后全部旧令牌失效；目前不支持多个 Gateway 进程/主机共同持有编辑权。若部署拓扑变化，须先改共享权威再启用门禁。

**服务端公开 API**：调用方先用现有 F02 验证签名会话及 `checked_workspace`，以服务端固定的已存在数据库 basename 调用；管理器不替代 F02 授权，拒绝非规范真实目录、符号链接/硬链接及缺失或变更的数据库。资源槽为实际目录 dev/ino + 固定文件名，租约绑定数据库 dev/ino；访问域名、浏览器标签页和 Cookie 均不参与资源身份。状态无令牌/会话 ID 泄露；会话 ID 每个页面独立随机生成，令牌由服务器生成 256 位随机值，不得写 URL、日志或持久化。

| API | 语义 |
| --- | --- |
| `status(workspace, database_name)` | 只返回 held/remaining_ms；不授予权限 |
| `acquire(workspace, database_name, session)` | 空闲时独占授予 LeaseGrant；活跃时 409 lease_busy；相同 session 也不重新发放令牌 |
| `renew(workspace, database_name, session, token)` | 仅当前有效所有者续租；过期或旧令牌 409 lease_lost |
| `release(workspace, database_name, session, token)` | 仅当前有效所有者释放；调用方先确认已安全保存 |
| `with write_guard(workspace, database_name, session, token) as path:` | 进入时核验；事务从 BEGIN 到 COMMIT/ROLLBACK、连接关闭均在同一文档互斥区间内执行；成功写入续租，异常不续租；不同文档独立并行；保留业务 CAS |

租期 90 秒（建议心跳 20 秒；使用服务端 monotonic 时间），不允许强抢活跃租约；长事务执行中即使租期达到截止点，也不允许接管或释放，事务完成后按结果处理。现阶段仅支持已存在的文档 DB；初始化/重建、更换数据库、状态/UI、授权 HTTP 适配、跨设备请求和全部业务写路径接线属于后续 WP09B2/B3/B4。对绕过守卫的旧端口、外部进程及本机直接修改不宣称有保护。未启用任何现网编辑门禁，V2 现有操作保持原样；本航点只做独立核心验收，不改变运行发布身份。

直接验收：`python3 tests/lab-frame-edit-lease.test.py -v`，包含并发竞争、同一资源/不同会话、续租过期/释放/重启、实际隔离 SQLite 长事务及回滚、跨文档并行、错误资源及文件身份、状态隐私。F02 既有授权和文件 I/O 回归仍独立执行。

## 最小验收门禁

- `python3 tests/lab-frame-standalone-access.test.py -v`：不调用 Main 的真实独立授权、Cookie、目录树和 F02 五操作、安全/跨目录/来源拒绝。
- `python3 tests/lab-frame-workspace-io.test.py -v`、`node --test tests/lab-frame-workspace-io-client.test.mjs`、`python3 tests/lab-frame-runtime-guard.test.py -v`：I/O 直接测试、独立运行配置。
- `node tests/lab-frame-access-auth.browser.test.mjs` 和目录采用/刷新/WebKit 测试：验证同一个资料目录树区域中的访问码与授权按钮、错误码拒绝、自动加载、失效清树、iPad Safari 同类浏览器和 F02 状态；不能把浏览器 mock 代替真实 Gateway 验证。
- 在 Main 接口不可用的独立环境仍可授权、列目录、探针及执行安全 F02 操作；最后核查发布 SHA 和公网所有资源哈希。真实 iPad Safari 尚须以用户设备最终核验，未拿到设备反馈前不宣称实机 PASS。

---

> 独立审计与 Grok/Muse 交接的唯一入口：[AUDIT.md](AUDIT.md)。先确认审计者自身 ACK，不以 GitHub Issue 代替实际派单。

# OCR2MD V6 · 技术手册

OCR2MD V6 是运行于 Mac 的 Markdown 校阅工作台，当前业务模块为**章节定界**。使用 MinerU JSON 转换出的 `.minerujson.md` 作为可编辑母文档，结合原始 PDF 进行定位核对。公网入口：[https://ocr2md.laity.bid/](https://ocr2md.laity.bid/)。

跨版本工程原则以 [`AGENTS.md`](./AGENTS.md) 为准；本文件只描述 **V6 当前实现和操作方法**。功能演进、问题溯源见 Git Commit，不在 README 中追加开发流水账。

V6 独立起步，不继承 V5 及更早版本的旧组件、AEL 或工程备忘，也不以 V5 作为运行后备。旧实现仅供按需只读参考。

## 当前工作台

- **Dockview 三窗／四窗切换**：左侧 AG Grid 章节表、右上 CodeMirror 6（CM6）源码、右下共用预览窗。预览栏默认用下拉框切换 Markdown 阅读预览或 PDF.js 原文；勾选「拆分」后 PDF 成为右下独立 Dockview 窗格，与 Markdown 预览左右并排，可拖动分隔线调宽；取消勾选回到原共用窗。PDF.js 实例、缩放和 OCR 定位保持不变，切换无需重新创建 PDF Viewer。
- **CMD / CM6 单一编辑状态**：CMD（`CMDocument`）是围绕 CodeMirror 6 的轻量文档接口；CM6 EditorState 持有唯一可编辑的 Markdown 正文及 Undo/Redo 历史。CMD 的 `getMarkdown()` 直接返回唯一正文；已完成的一次性 `minerujson:end` 迁移不再给正式编辑器增加过渡输出模式。iOS/iPadOS 使用 Safari 原生光标与文本选区，Mac 保留既有 CM6 选区。AG 与 Markdown 预览从正文派生，Zustand Vanilla 只传递修订号及定位事件。正常保存不清空撤销历史。
- **统一元素读写通道（Main 2026-10-30）**：标题、媒体、LaTeX、注释对与 HTML 元素分析器从 CMD `readSource()` 获取同一 CM6 文档的只读快照；各识别器的规则仍由业务模块维护，不产生影子文档。已标定元素由 CMD 的 `queryElements`、`readAnnotations`、`readHtmlElements` 等正式语义端口查询，标定通过 `editAnnotations` 等受章节范围、乐观版本和 MinerU 证据边界约束的 CMD 事务写回唯一 CM6 EditorState。拼写扫描同样走 CMD `markSpellingCandidates` / `querySpellingElements`，首次扫描自动单事务标定；AG 只负责审阅，Markdown/PDF 只负责显示，所有存盘由全局 Save 完成。模块识别器扫描只读 CMD 快照属于候选发现，不是独立数据状态或旁路编辑。
- **AG 功能菜单与状态**：AG 工具栏保留「全部」和元素下拉（标题／媒体／LaTeX／注释对）；功能按钮及标题起始编号集中在随模块切换的「功能」下拉，没有可执行功能时禁用。AG 当前章节范围/元素数量显示在全局状态栏，与保存和扫描状态并列。
- **HTML 表格阅读样式（纯 CSS）**：`ui/markdown-preview.css` 为预览中的原生 `<table>` 提供 Everforest 风格的细边框、表头、柔和隔行色及数字等宽；`<figure class="table-block">` 显示标题、内容、注释及来源三段式层次；iPad/窄屏只在表格内部横向滚动。视觉参考 MIT 开源 Water.css 与 Simple.css，未复制或全局加载 CSS 框架，不新增运行时 JS、依赖、组件状态，也不修改 CMD 源码及 AG 表。
- **代码围栏指定语言及语法高亮**：行号菜单「插入围栏块」展开语言输入（可留空，示例 `python` / `json` / `html`），按「插入」提交一个受保护的 CMD 事务。预览使用已按需注册常用语言的 `highlight.js` + 官方 GitHub Dark CSS，为 Python、JS/TS、JSON、HTML、CSS、Bash、SQL、YAML、Markdown、Diff 等着色；未识别的语言保持安全转义原文，`math` / `latex` / `tex` 仍交给 KaTeX，Markdown 不添加任何业务标签。
- **源码行号菜单 · 插入围栏块**：增加「插入围栏块」命令。没有选区时按光标位置生成完整的 ` ``` ` 围栏并将光标放在内容行；已有选区时按整行包裹已有内容而不丢失原文，并为包含连续反引号的内容自动选用更长的围栏分隔符。与 Callout 一样，只经 CMD 单一事务写入、支持撤销与显式全局保存，保持虚拟章节及 MinerU 原始证据保护。
- **源码行号菜单 · 不遮盖当前行**：菜单按 CM6 当前行的完整可视高度（包含自动换行）自适应避让；优先出现在行下方，空间不足时弹到行上方，极小视口在可用空间内滚动菜单，而不是盖住正在编辑的行；反复点 `>+`、`>−` 后会重定位，保留原选区与行号可见位置。
- **源码行号菜单 · 稳定选区和定位**：行号菜单顶部以小字显示当前选区的行数及起止行号（未选取时显示光标行）。引用层级加减保持同一多行／反向选区、原有光标行和可见屏幕位置；菜单发起的 CMD 编辑明确让源码担当滚动主导，且在 CodeMirror 长行重排后短暂校正当前行的位置，避免被阅读预览牵引。
- **源码多行引用层级**：`>+` / `>−` 已收进光标行号菜单，使用 CMD 的单次编辑事务显式保留 CM6 原有选区（含反向多行选区），可连续逐层增加或移除 `>`，不会在点按按钮后退化为只改光标行；鼠标与 iPad 触控分别防止焦点抢占，不修改 MinerU 原始证据，仍通过全局保存。
- **源码行号 Callout 菜单**：只有 **CM6 光标所在行**的行号替换成可点击按钮，其余行号保持原样；在该行号旁弹出菜单，菜单提供「插入 Callout」「>+ 增加引用层级」「>− 减少引用层级」三项，默认插入 `> [!note]-` 隐藏块，定位光标到新正文。菜单不占源码工具栏、不改变光标或虚拟章节；通过 CMD `replaceRanges` 一次撤销，遵守 MinerU 证据保护，仍需全局「保存」。
- **Obsidian Callout 阅读预览**：Markdown 的 `> [!note]-` 默认收起、`> [!note]+` 默认展开、`> [!note]` 常驻显示，标题可自行指定，内容支持列表、强调、HTML 与多层 `>` 嵌套。兼容既有 `> [! ds]-` 等带空格标记；普通引用与代码示例不误判。折叠使用原生 `<details>/<summary>`，Chrome/iPad 点击、键盘均可操作；**收起时标题缩小为约 13.8px、降低对比度、缩减边框与留白，展开后恢复正常卡片样式**；展开标题不触发 WCP 源码/PDF 跳转，预览重绘同章节尽量保留用户折叠状态；无需新增运行时库、不修改母文档。
- **阅读预览 · 原位注释卡**：正文中点击原生 `[^编号]` 脚注时，由 `markdown-it-footnote` + DOMPurify 提供原注释 HTML，开源 `@floating-ui/dom`（Floating UI）提供定位、翻转和边界避让；弹出单张可滚动卡片，阅读位置和 URL hash 不跳转。支持 iPad 点按、Mac 悬停与固定、Esc/轻点外部关闭；仅点击卡片「定位注文」时走现有 WCP 多窗定位。虚拟章节跨章节引用只在**只读预览投影**中补入所需定义及原始 CMD 行号，不增写书籍正文；脚注 Markdown 和已标定 CMD 标签保持不变。
- **HTML 元素定位**：AG「元素 → HTML 元素」通过 CMD 的只读 Lezer Markdown 语法扫描将行内/块级 HTML 的成对开始/结束标签合并为一行，HTML 注释、自闭合与 HTML 空元素各占一行（含 CMD 标定与 MinerU 来源注释）；「类型」列只有「单行／开合」，显示标签名、起始行、结束行及源码片段，起止行可分别定位，未匹配标签保留并提示缺失。按标签名/类型筛选。点击行走现有 WCP 定位消息，同步源码、Markdown 阅读预览及 PDF；支持「全部」与虚拟章节范围。代码块/行内代码里的示例标签不当作真实 HTML，扫描不改写 CMD 或另建文档。
- **注释对审阅**：独立 AG 表通过两套可编辑 JavaScript 正则模板识别正文引用及注释正文，以命名捕获组 `(?<id>...)` 配对。AG 按注释号连续显示两行：首行「注引」、次行「注文」，各有独立源码行和原文，点击任意有效元素行均通过现有 WCP/CMD → Markdown/PDF 多窗定位。配对状态以绿色（已配对）、黄色（缺引用／缺正文）、红色（编号冲突）显示；缺失一端保留占位行。标定仍针对逻辑上的整对注释，统计数量不因双行显示而翻倍。**AG 显示「待转换」（黄色）、「已转换」（绿色）以及缺失/冲突状态，不再把成功配对误报为已转换。** 单对「转换标定」或「功能 → 转换全部已配对」都只对当前 AG 范围内明确一对一的注释操作；批量转换会一次性把注引转成 Obsidian `[^1]`、注文开头转成 `[^1]: `，并写入 `ocr2md:note-ref`、`ocr2md:note-body` CMD HTML 注释标记。勾选 AG「全部」可跨章节转换。**浏览、扫描、配对本身不自动修改书籍**，以免 OCR 误判污染原文。上述文本改写和标定组成**一次 CMD 撤销事务**，仍需全局「保存」才能持久化；已经有 CMD 标签但仍是旧引用格式的项目允许再次规范化；未配对或编号冲突的项不自动改写，原注文正文内容保留。功能菜单「注释正则配对模板」可编辑、检查并应用两套规则，模板暂存于**当前浏览器本地偏好**，不会自动跨浏览器同步或触碰书籍 Markdown。默认模板支持 `[^1]`、`<sup>1</sup>`、`\\<sup>1\\</sup>` 引用和 `1\.`、`1.` 数字正文；会跳过形如 `M\\<sup>uch\\</sup>` 的非数字 OCR 上标。此前保存的**原始默认模板**自动升级，用户自定义模板不覆盖；不识别时可调整正则，不推断未知 OCR 编号。
- **CMD 统一 HTML 读写**：`CMDocument.readHtml()` / `writeHtml()` 在同一个 CM6 Markdown 文档中处理标准 HTML 元素、自定义 HTML 元素和 HTML 注释；`writeComment()` 只是调用通用写入接口的便捷方法，不构成第二种数据格式。 `readAnnotations({tag?,attributes?})`、`writeAnnotation({tag,attributes,at|target})`、`removeAnnotation(target)`、`editAnnotations(operations)` 统一管理 HTML 注释标签及键值属性，支持行内与独立注释、源码定位和旧格式读取；全部读写同一 CM6 Markdown，修改作为单次撤销事务，禁止改写 MinerU 原始证据；CMD 不推断 `>` 嵌套或业务类型。章节模块通过 CMD 读取标签与属性、写入注释，仍兼容旧自定义标题标签；不设注释／标签双写入管线。
- **源码引用缩进**：第二行工具栏最右侧的 `>+` / `>−` 按钮针对 CM6 光标行或选区覆盖的多行，各增加或移除一个前导 `>`；整组选区变化为一次撤销步骤，不重新定位源码滚动。`minerujson:block` 锚点允许带一层或多层引用前缀，AG、PDF 和章节导出仍按原 ID 定位；多行原始 JSON／PDF 证据注释不允许缩进以保护原文。
- **章节定界**：AG 按顺序显示标题（固定首列）、层级、PDF 页码、独立成章、章节文件；勾选通过 CM6 的 HTML 注释标定正文。修改标题和勾选实时更新大纲，保存后持久化。起始编号默认 `000`，保留用户输入的位数及前导零。
- **章节导出**：使用模块栏的「导出章节」，按当前勾选和编号生成母文档旁的 `chapters/*.md` 与 `manifest.json`。更改编号只重算显示，不自动写文件；章节文件与当前母文档匹配时可在 AG 中打开。
- **滚动与定位**：CM6 ↔ Markdown 阅读预览可按文本元素同步滚动；**PDF 不跟随 Markdown 连续滚动**。明确点击 AG、Markdown 内容或 CM6 源码时，PDF 才跳到相应 OCR 区域并显示可见高亮。直接滚动 PDF 不反向牵动其他窗格；预览下拉切换不改变 PDF 当前阅读位置。
- **PDF 预热与工具栏**：后台加载 PDF 映射和页面，首页渲染成功之前，下拉 PDF 选项和拆分选项不可用；Markdown 仍正常工作。切回 Markdown 后，PDF 缩放／页码专用按钮不占工具栏空间；重新进入 PDF 时恢复原工具和阅读状态。
- **PDF 阅读**：官方 PDF.js Viewer、深色显示、连续页面、缩放与页码跳转。高亮根据 MinerU `page_size` / `bbox` 定位的是 **OCR 文本区域**，不是 PDF 逐字字形匹配；PDF 只读。
- **MinerU 无损审阅注释**：原始 JSON 的 `discarded_blocks`（页眉、页脚、页码、侧栏、页脚注释等）、与正文不同的 `preproc_blocks` 及版面元数据，按 PDF 页附于 Markdown 的 HTML 注释中，包含 OCR 文字、坐标和完整结构；正文不混入未审阅的附属内容。原始 JSON 仍压缩保留、可逆还原。对现有已编辑母文档采取仅插入注释的迁移，保留原有章节标定。
- **工程菜单**：点击顶栏版本标牌可以选择「初始化数据文档」。经编辑授权和确认后，先备份已保存的母文档，再恢复原始转换样本并重载工作台（撤销历史重新开始）；未保存的编辑不在备份中。此前导出的 `chapters/` 不会被此操作删除。

当前界面使用 Everforest 深色风格和完整 Sarasa Fixed SC 字体。**源码着色分工**：Markdown 沿用本机 Obsidian/Everforest；HTML 使用 CodeMirror/Lezer 官方解析；LaTeX 在现有 CMD 公式扫描器的只读范围内，使用官方 `@codemirror/legacy-modes` 的 `stexMath` 识别语法、`@codemirror/theme-one-dark` 的 `oneDarkHighlightStyle` 着色。One Dark 仅用作语法令牌样式，不替换 Markdown 主题、不修改正文或引入第二编辑器。Mac Chrome/WebKit 支持模拟 iPad 横屏检查，最终触控体验仍以真实 iPad Safari 验收为准。

## 表格 HTML 三段式结构（人工触发的批量转换）

OCR2MD 暂将一张表格视为一个整体，**仅分为三个逻辑部分**：**标题、内容、注释及来源**。
「注释及来源」合为第三部分，不再拆出第四个并列的结构区。建议用标准 HTML
`<figure>` 包住三部分；标题用其第一个子元素 `<figcaption>`，内容用 `<table>`，
表下注释及数据来源放在 `</table>` 后同一个 `<div class="table-notes">` 容器内。
这里的 `table-notes` 是 OCR2MD 的 CSS/内容约定，不是 HTML 标准标签。

```html
<figure class="table-block">
  <figcaption>【待填写：表格标题】</figcaption>
  <table>
    <thead><tr><th>年份</th><th>人口</th></tr></thead>
    <tbody><tr><td>2020</td><td>1,000</td></tr></tbody>
  </table>
  <div class="table-notes">
    <p>【待填写：表格注释及来源】</p>
  </div>
</figure>
```

- **标题**：对应 `<figcaption>`；不使用表格外松散文本的位置来推断归属。使用这个三段式结构时，不再重复设置 `<table><caption>`，以免同一个标题重复两次。
- **内容**：对应 `<table>`，保留原有表头、表体、合计行及单元格结构。
- **注释及来源**：对应 `.table-notes`，可以包含多段注释和来源，但仍视为同一个逻辑部分；**不要**把它误写成 `<tfoot>`。

HTML AG 中点击「功能 → 规范全部表格」会按「全部／当前章节」范围给尚未包裹的独立 HTML `<table>` 补齐上述三段式外壳；不推断、移动或删除表格之外的 OCR 标题与注释。新增的 `<figcaption>`、`.table-notes` 分别放入可见的 `【待填写：表格标题】`、`【待填写：表格注释及来源】`，供人工审阅时直接替换。原 `<table>` 内容保持逐字节一致；已经在 `<figure>` 中的表格不重复包裹；结构异常、嵌套、越过证据区的表格跳过并提示，不擅自修复。整个批次作为**一次 CMD 撤销事务**，仍需全局点击「保存」才持久化。

## 结构与数据

| 位置 | 职责 |
| --- | --- |
| `ui/main.js`、`ui/workspace.js` | 应用入口、操作编排、Dockview 三窗／四窗预览拆分与恢复 |
| `ui/cm-document.js`、`ui/chapter-markers.js` | CM6 文档封装及章节 HTML 标定 |
| `ui/outline-index.js`、`ui/outline-grid.js`、`ui/chapter-files.js` | 章节索引、AG 表、文件归属及导出内容 |
| `ui/markdown-preview.js`、`ui/pdf-preview.js` | Markdown 只读投影、PDF.js 原文及 OCR 区域高亮 |
| `ui/scroll-sync.js`、`ui/view-store.js` | CM6/Markdown 连续滚动及跨视图点击定位事件 |
| `packages/minerujson-md/` | MinerU JSON ↔ Markdown 转换；格式限制见[组件说明](./packages/minerujson-md/README.md) |
| `scripts/v6_serve.py`、`scripts/v6_chapters.py`、`scripts/v6_initialize.py` | 正式静态服务、授权文件接口、章节发布与工程初始化 |
| `scripts/v6_git.py`、`scripts/v6_publish.py`、`tests/` | Git 构建/回退、唯一发布目录及隔离测试 |

默认运行数据在 Git 忽略的 `.v6/` 中：

- `.v6/workspace/buffetts-alpha.minerujson.md`：可保存的工作母文档；首次不存在时从仓库中**只读** Buffett’s Alpha 转换样本加载。
- `.v6/workspace/buffetts-alpha.original.pdf`：原始 PDF 的经哈希校验的**只读工作区副本**，供 macOS 后台服务读取；不是同步编辑中的 PDF。
- 母文档所在目录的 `chapters/`：导出章节及 manifest；`.initialize-backups/`：工程初始化之前已保存母文档的备份。
- `.v6/release/`：唯一正式静态发布目录；`.v6/private/`：本机编辑授权资料，不能提交 Git。

`V6_DOCUMENT_PATH`、`V6_PDF_PATH` 可将服务指向**独立测试母文档/PDF**。正式服务默认读取上述工作区文件；浏览器通过 `/api/document`、`/api/pdf`（支持 HTTP Range）、`/api/pdf-map` 和 `/api/chapters` 获取当前数据，保存、导出、初始化需通过编辑授权及同源校验。

### 工作根目录与首层书籍目录（Main）

该目录能力由独立 WCP Workspace 模块实现；公开接口、模块所有权、Mac/Linux 审计方法与隔离数据约束见 [`WORKSPACE_COMPONENT.md`](WORKSPACE_COMPONENT.md)。AM 唯一权威契约位于 `tests/am/registry.sql` 的 `B01–B09`，不要在 Settings/Shell 复制目录浏览和转换逻辑。

「全局设置 → 工作区 → 文件与目录」包含 `rootPath`（书库根目录）与 `bookName`（当前书籍工作目录）。`rootPath` 本身**不是**母 Markdown 文件夹；每个首层子目录是一部书，内含 `mineru json/` 和 `pdf/`，各提供一个 `.json` 和一个 `.pdf` 原始文件。先在根目录控件浏览/选定书库，再在书籍控件选书，最后使用顶栏「保存」统一提交、准备并加载。未选择书籍时，旧母文档保持工作状态。

如果书籍目录没有 `${书名}.minerujson.md`，服务器调用已有 `@ocr2md/minerujson-md` 转换器，从只读 MinerU JSON 生成带原始块锚点与 Markdown 标题的母文档；验证通过才切换。已有母文档仅验证而**绝不覆盖**；转换失败、多个同类原始来源、权限不足均拒绝切换。`pdf/` 原件和 `mineru json/` 原件均不移动、不修改。CMD 的章节独立成章标定仍需人工校阅，初始转换不冒充已完成章节定界。前端保持 AG/CMD/CM6 模块和统一保存，不引入第二编辑器。

Mac 服务器只允许原工作区、`~/Documents`、以及 `V6_WORKSPACE_ALLOWED_ROOTS` 指定的目录。Lab 仍只允许自己的隔离运行目录。首次 iCloud 书库访问可能还需 macOS 给运行服务器的 Python 应用授权；网页白名单不等于系统隐私授权。


### CMD 分句模块（无损句子层试验）

AG「元素 → 分句」从当前 CM6 文档经 CMD 提取文本块、页/块编号和字符偏移；`extractTextBlocks()` 返回原文所有片段（包括空格、换行、Markdown、LaTeX、MinerU 注释及不可编辑的证据尾部），`reconstructSource()` 必须逐字符还原。**没有第二份可编辑文档**。首版使用浏览器原生 `Intl.Segmenter` 的 sentence 模式，预留换成 winkNLP 等其它 NLP 引擎的纯函数入口；基于当前正文识别句子时能连接相邻的同页 MinerU 物理文本块，保留同句多个源码片段和稳定句子 ID。

首次进入由 CMD 一次性插入 `ocr2md:sentence` 行内 HTML 注释（锚点位于每个片段的首个完整词之后，以免 Markdown 把行首 HTML 注释误作块级 HTML）；CM6 仍管理唯一来源、一次 Undo/Redo、全局保存。AG 句子表可以浏览正文、句子 ID、跨块来源并点击行号多窗定位。 分句模块 AG 顶栏有独立的「全部覆盖」checkbox：勾选后依照 AG 当前章节与状态筛选结果高亮预览中对应的所有句子（浅绿色底纹、细下划线和淡金色句末标点），未覆盖的可读文本保持原样，便于检查分句遗漏；取消勾选恢复单句高亮。Chrome 使用浏览器 CSS Highlights，iPad Safari 使用不截获点击的只读几何覆盖层；均不修改 CM6/CMD/Markdown。状态栏明确区分「当前筛选句数 / 预览实际覆盖句数 / 未映射句数」，对于原 OCR 畸形 HTML、未呈现在 Markdown 预览的句子不会猜测位置或错误涂色。 选中任一句子时，Markdown 预览用Chrome 原生 CSS Highlights / Safari 只读几何覆盖层（都不改写正文文本节点） 给该句全部可见源码片段画细下划线，并强调最后一个句号/问号/感叹号；跨 MinerU 块覆盖两个预览片段，切换句子或模块即时清除旧强调，不修改文档或预览布局。点击预览中同一文本块内的不同句子、或源码中的不同字符位置，使用 CMD 已标定句子 ID/片段偏移反向选中并滚动 AG 对应行；包括同一物理行的不同句子与跨 MinerU 块的同一句，避免仅以行号粗略匹配。旧文档重入直接读取 CMD；显式「重新分句并标定」用于重新扫描、增量补标。**首版句子状态为待审阅，AG 手工合并/拆分/确认及翻译写入将由后续阶段扩展**，不能据此声称自动分句百分百准确。对不安全的 Markdown 位置保守不插标签。

### 非法断行审阅（第一版）

AG「元素 → 非法断行」用已有离线英文 Hunspell 词典筛出高置信度 OCR 断词，并检查同一 PDF 页连续 MinerU 块之间的句子续接，例如 `govern\nment` 或 `inter-\nnational`。普通 Markdown 软换行（即使没有句号）不视为非法；跳过标题、列表、引用、表格、代码、公式、空行、HTML 和 MinerU 原文证据。检测只做审阅，**不自动删除换行或替换原词**。

首次检测在 **CMD** 中将当前 AG 范围内的疑似断词作为一次原子 CM6 事务标定：`<!--ocr2md:illegal-break ...-->` 紧贴非法换行前方，保留 Markdown 预览结构；支持一次撤销、全局保存、重载读回 AG 清单与 CM6 波浪线、点击行号多窗定位。已标定断行无需重复调用词典；扫描规则升级后，旧文档须通过「功能 → 重新扫描并标定」补标，新标定不会重复插入已有 CMD 记录。当前规则可检测 Buffett’s Alpha 的相邻 OCR 块 `about ↵ 3` 与 `latest ↵ 13F`（后一处的前文含正常行内 LaTeX）。误报需要人工核实；**普通段落的语义断句、自然段重组暂不属于当前检测范围**。

### 拼写审阅（实验）

AG「元素 → 拼写检查」首次扫描完成自动通过 CMD 正式语义接口，将当前 AG 范围内的疑似错误词一次性批量写入紧贴单词前的 `<!--ocr2md:spellcheck ...-->` HTML 注释，**一次撤销、手动全局保存**。标定后切离/重入与保存重载只读取 CMD 注释，不重复调用词典；「功能 → 重新扫描并标定」用于显式复核和补标，正文编辑后失效的标注不会继续标红。AG 不读取原始 Markdown/注释，也不规划 CMD 写入；只接收 CMD 从 CM6 当前文档导出的元素列表。其余机制：使用离线 `nspell`（MIT）与 `dictionary-en`（词典 MIT AND BSD），在浏览器 Web Worker 中检查英文 Markdown 正文；CM6 官方 `@codemirror/lint` 绘制拼写波浪线，AG Grid 列出疑似错词、词典建议、源码行号和原文片段。点击 AG 行号通过现有 WCP 聚焦消息定位源码、Markdown 与 PDF。切离仅清除 CM6 临时红线；已有 CMD 标定保留。不会自动纠错或自动保存，也不会联网传送文本。代码围栏、行内代码、HTML/MinerU 证据注释及常见链接不参加拼写检查。最多处理 200 万字符；单轮报告上限 800 项，达到上限会明确提示结果不完整。特定人名/术语可能误报，建议须人工核实。

**MinerU 父子块标定**：旧文档不会在网页刷新时被自动改写。旧文档中首次点击 PDF 原始子区域或蓝色子块编号时，若找不到对应 CMD 子块锚点，会执行一次带 Undo 的原始子块补标（不自动保存），成功后根据新文档重新计算源码行号；不会错误地跳至父块占位正文。蓝色子块编号支持点击或键盘操作，父框空白区域只定位父块。现在在 PDF 原文工具栏可直接点击「补标子块」，或在 AG「文本块」模块的「功能 → 标定原始子块」操作。该按钮只在当前 CM6 源码里添加 MinerU `blocks[]` 原始层级路径注释，显示原生类型（例如 `<!-- minerujson:subblock:v1:4:0:0 type="table_caption" id="p4b0s0" -->`）；有实际 Markdown 子内容时将标签放到其前面，原始 OCR 子块本来没有文本的只写结构注释，不生成或删除标题。不会覆盖用户正文、章节、表格或封存 JSON；作为一次 CM6 编辑可 Undo，不自动保存，用户保存后才写盘。新的 MinerU JSON 转换也直接生成带类型的子标签。由于当前演示文章第 5 页 p4b0 的 caption/body/footnote 三个原始子块均没有 OCR spans，源码原本只有 metadata-only 占位符，补标不会凭空生成标题文字；如 PDF 原文字层可选，可单独点击「提取文本」插入光标进行人工审阅。

**CMD 原始父子块标签作用域**：按源码行顺序，每一个 `<!-- minerujson:block:v1:页:块 -->` 或 `<!-- minerujson:subblock:v1:页:块:子路径 ... -->` 都是**其自身作用域的第一行**，作用域终止于**紧接着出现的下一个父块或子块标签的前一行**（不包含下一个标签）；父标签只管理到第一个子标签前，绝不吞并任何子标签所辖正文。没有子标签的旧文档，父标签管理到下一父标签前。每次 CM6 源码增删行后重新计算，不储存行号：用户只需在两标签之间添加/修改文本，便自动归属前一标签，并在源码↔PDF 双向点击时选中相应原始 bbox。空白行也属于标签作用域；仅有标签/无可用 Markdown 内容时继续显示缺正文状态。封存 MinerU JSON 区不属于任何标签作用域，不重排原始 OCR 内容。

**PDF 空内容标签**：只要原始 MinerU PDF bbox 有覆盖，但该标签在**当前 CM6 源码作用域**（自标签行起，到下一父/子标签前）没有可用正文、HTML、图片或其他有效内容，就将父块 checkbox+编号标签或蓝色子块编号标签显示为**琥珀色虚线边框**。未建立 CMD 子标签的原始子覆盖框也以虚线提示待配对。有实际内容则为实线；用户通过编辑、Undo 或审阅使该作用域变空/有内容时自动切换。虚线只表示目前没有对应内容，不推断是 OCR 漏识别还是人工合并、移动或修正；不修改原始 PDF 坐标、CMD 内容、标签 ID 或 checkbox 状态。

**PDF 原始子块定位语义**：HTML 注释是 MinerU 的结构标签，不能当作真实 OCR 正文。PDF 点击 `p页b块s子块` 后，如果 CMD 中该子块已有文字、HTML 表格或媒体，则定位到该内容行（同时保留标签行作溯源）；如果 MinerU 仅提供 bbox 而没有文字，则明确报告“源码缺正文；第 N 行仅标签”，仍可定位结构标签，但不能宣称找到真实正文。典型 p4b0 的 caption/body/footnote 原始 `lines[].spans[]` 都为空，因此点击 p4b0s0/s1/s2 只确认三组空间位置；确有 PDF 文字层时，仍由用户通过「提取文本」决定是否补入当前源码光标，不会自动代替 OCR 证据。页面显示位置和标签/正文位置是两套独立坐标系，绝不伪造文字对应。

**PDF 父子标签操作**：所有绿色 `p页b块` 父标签和蓝色 `p页b块s子块` 子标签在 PDF 页边同时常显，无收纳菜单。每一页左右两侧分别统一避让排布，利用对应原始 OCR 覆盖框的**整个高度**选择最接近框内中部的无冲突位置，必要时在拥挤处稍微移到附近空白行，子块以细引线指向原始框。故标签不再扎堆于 bbox 左上/右上角；覆盖框及原始 MinerU 坐标完全不变。单击父标签定位源码父块，双击仍只定位，连续三击才改变父块 checkbox 独立/接续，长按父标签仍可拖动排序；单击子标签或其覆盖区域直接定位对应 CMD 子块。标签位置随 PDF 缩放重新计算，不会重建 OCR 块或自动保存。

**PDF 子区域定位**：编号直接来自原生 JSON：`p页码b块号s子索引`。例如 `p3b0s0` 取 `pdf_info[3].para_blocks[0].blocks[0].bbox`，`p3b0s1` 取相邻的 `blocks[1].bbox`；CMD 对应 HTML 注释包含同一 `id`，PDF 原文页边常显蓝色子块标牌，按各自 bbox 的垂直高度避让排列（不增加 checkbox）。点击任一子框按相同原始索引定位到 CMD 的子块锚点；未补标的旧文档第一次点选子块时自动在 CM6 补齐可 Undo 的子锚点，不自动保存，也可以显式点击 PDF 工具栏「补标子块」。所有标签仅从封存 MinerU 原始 JSON 计算，不重写 OCR 内容。对错误到覆盖其他顶层块的 bbox，保留原始数据、仅抑制冲突覆盖框。 PDF 父块的绿色覆盖 bbox 取所有有效原始子块 bbox 的最小外接矩形（`min(x0,y0)`、`max(x1,y1)`），因此表格标题／正文／注释都被父框包住；MinerU 原始父块坐标另外保留，不修改封存 JSON，缺少有效子块时回退原始父块坐标。与其他顶层块大面积冲突的错误 OCR 子框不参与父框扩展。

**PDF 提取文本（人工审阅模式）**：先在源码窗放好光标，再点选 PDF 原文中的块，点击「提取文本」把 PDF.js 原文字层能提取的文字插入当前源码光标（有选区时插在光标端，不替换选中文字）。按钮不再以 CMD 对应块内容、行内注释或媒体结构判定可否提取；没有可读 PDF 文本层的块仍不可提取。提取不会覆盖 OCR 内容、不会自动保存，可一次 Undo 撤销；CMD 保留虚拟章节、只读 MinerU 原始证据保护。PDF 没有文字层的扫描图像不在该按钮内重新 OCR。

## 开发、测试、发布

本机需 Node.js/npm、Python 3；浏览器测试需 Mac 上的 Chrome 与已安装的 Playwright WebKit。

```bash
npm ci
npm run dev                         # Vite 本机开发，http://127.0.0.1:5196/
# 有意义的正式构建必须经过 Git 检查点（包含修改目的）：
python3 scripts/v6_git.py build --change "改动摘要" --purpose "原因与验收" -- npm run build
python3 scripts/v6_publish.py      # 将 dist/ 发布至 .v6/release/
```

正式站点通过 Cloudflare Tunnel 指向 Mac 的 V6 服务 `127.0.0.1:4396`；发布 Python 服务端代码后，还需要单独重启 V6 LaunchAgent 才能生效。Main 是持续发布的开发工作台：新版本构建后直接发布到内外网。页面每 5 秒查询 `/healthz`，从后台回到前台（`focus` / `pageshow` / `visibilitychange`）及网络恢复时也会立即检查。**无未保存内容时自动重载**；CMD/设置存在未保存修改时显示新版提示，待用户保存后自动更新；操作窗口未关闭时等关闭后更新。正在执行的写入/导出/初始化请求结束前不重载。旧页面若因移动浏览器长时间挂起无法执行检查，手动刷新一次后会恢复自动更新能力。发布本身不执行数据初始化。

旧母文档无损注释升级是**一次性、显式、增量**操作，不能用重新生成的样本覆盖已编辑正文。先编译转换器，再用只读预检和 SHA 条件保护；应用前自动保留原文备份：

```bash
npm --prefix packages/minerujson-md run build
node scripts/v6_annotate_document.mjs --document .v6/workspace/buffetts-alpha.minerujson.md
# 仅在核对预检结果和当前 SHA 后执行；会留下 .lossless-audit-backups/ 备份：
node scripts/v6_annotate_document.mjs --document .v6/workspace/buffetts-alpha.minerujson.md --apply --expected-sha <当前母文档SHA256>
```

测试须使用 `.v6/tests/` 的隔离母文档及测试端口，**不要对正式 `.v6/workspace/` 执行初始化或写入测试**。常用回归入口：

```bash
npm run test:outline                 # AG/章节定界、CM6/预览定位
npm run test:scroll-sync             # CM6 ↔ Markdown 元素级滚动
npm run test:preview                 # Markdown 渲染
npm run test:shell                   # 顶栏、布局、Undo/保存
node tests/promoted-chapters-browser.test.mjs
node tests/shared-preview-browser.test.mjs
node tests/preview-split-browser.test.mjs
node tests/media-browser.test.mjs           # Media 隔离下载、断点续传、CMD 撤销和路径验证
node tests/media-paste-browser.test.mjs     # 剪贴板图片写入 media、CMD 指定光标粘贴及保存
node tests/latex-browser.test.mjs           # LaTeX 行内、独立、围栏、KaTeX 语法审阅与定位
node tests/latex-review-browser.test.mjs    # 审阅下拉持久化、授权保护、保存/重开
node tests/latex-four-view-browser.test.mjs # LaTeX AG → CMD/MD/PDF 四窗精确点击定位
node tests/obsidian-image-preview-browser.test.mjs # Obsidian 尺寸图片预览（只读）
node tests/pdf-click-only-browser.test.mjs
node tests/engineering-initialize-browser.test.mjs
node --test tests/mineru-lossless-migration.test.mjs
node tests/mineru-lossless-ui-browser.test.mjs
```

部分 `node tests/*.mjs` 直接读取已构建的 `dist/`，应在本地完成构建后执行。测试中的 Chrome/WebKit 均应检查；真实 iPad Safari 的视觉/滚动仍需人工确认。Mac 上原生 Chrome iPad 模拟入口为 `node scripts/v6_ipad_chrome.mjs`（使用独立 Profile/CDP，不替代真实 iPad）。

故障与版本管理：

```bash
python3 scripts/v6_git.py status
python3 scripts/v6_git.py review                  # 本地提交和差异，尚不合并
python3 scripts/v6_git.py rollback --to <已知正常的Git提交>
python3 scripts/v6_git.py recover-source --build-id <构建ID>
```

上述回退使用独立 Git worktree 重建发布，不改当前开发分支。**日终 squash 与 GitHub 推送均需用户另行明确批准**；具体工程原则见 `AGENTS.md`。

## 主线与实验：一个核心，独立 Git Worktree

目前集成主线为 `build/2026-10-20`（历史 `v6` 分支不是当前开发主线）。
正式版无 `V6_LAB_ID`，沿用已有 `vite.config.mjs`、`ui/index.html` 和 `scripts/v6_serve.py`。
实验版使用**同一套文件**：设置 `V6_LAB_ID=<实验名>` 即选择 `/labs/<实验名>/`、
`labs/<实验名>/dist/` 和 `labs/<实验名>/.runtime/`，且在服务端独立校验文档、PDF、授权、设置及发布目录。
主线生产端口与工作数据不随实验构建改变。

实验 `labs/<实验名>/lab.json` 仅登记需要替换的模块。可用槽位：`chapterBoundary`、`media`、`latex`、`settings`；
每个值必须指向本实验的 `./modules/*.js`，并满足对应模块接口。没有覆盖的模块直接使用主线文件；
若需修改通用接口，应先通过 AM 契约审计，不应让实验越过消息/API 边界。旧 `cm-html` 标定实验已吸收到主线，
只保留同名公网实验入口的空模块配置。

```sh
# 1. 创建实验分支及独立 Worktree（不会改动主线内容）
python3 scripts/v6_lab_worktree.py create latex-v2 --trunk build/2026-10-20
# 实验工作区: ../ocr2md-v6-experiments/latex-v2

# 2. 在实验 Worktree 内构建、运行；实验机需自己的 node_modules
cd ../ocr2md-v6-experiments/latex-v2
npm ci
V6_LAB_ID=latex-v2 npm run build
V6_LAB_ID=latex-v2 V6_PORT=4410 python3 scripts/v6_serve.py
# 实验 URL 由独立路由映射至 /labs/latex-v2/

# 3. 日后在集成主线工作区进行同步、查看差异及合并可行性检查
python3 scripts/v6_lab_worktree.py sync latex-v2 --trunk build/2026-10-20
python3 scripts/v6_lab_worktree.py status latex-v2 --trunk build/2026-10-20
python3 scripts/v6_lab_worktree.py merge-check latex-v2 --trunk build/2026-10-20
```

`sync` 使用普通 Git merge，不 rebase；`merge-check` 只计算能否合并，**不会**合入主线。

LAN HTTPS 使用**现有正式 V6 的 TLS 4443 监听和证书**，仅此监听按 `V6_LAN_LAB_ROUTES` 的静态白名单将 `/labs/<实验名>/` 转发到回环地址的实验端口（默认 `cm-html=4408`）；正式 `/`、`/api/` 不转发，公网 4396 的入口也不会开放此路径。实验服务仍仅监听 `127.0.0.1`，并应设置 `V6_LAB_LAN_ORIGIN=https://<LAN-IP>:4443`，允许这一个 HTTPS 来源完成实验的授权保存。实验 Cookie 以实验路径隔离。实验保存授权时读取正式 V6 的 12 位编辑授权码（只读 `.v6/private/editor-token`）；实验登录成功后仍签发自己的 `v6lab_<实验名>` Cookie，使用独立会话密钥，不复用 `v6edit`、正式 Markdown 或媒体目录。仅隔离验收可用 `V6_LAB_UNLOCK_TOKEN_PATH` 指向实验 `.runtime/` 内的测试令牌。增加新实验需要明确配置对应端口与 Origin，不通过客户端自由指定上游服务。

实验定型后的正式合并需先验收并获得用户明确批准，再通过正常 Git merge 在集成主线上执行。
合并完成后可以移除实验覆盖配置，保留 Git 提交作为演进历史。

## 边界与参考

- **现行文档体系**：V6 不使用 MOPJO，也没有 MOPJO 模块或数据库作为编辑数据源。文档编辑由 CMD/CM6 承接，MinerU JSON ↔ Markdown 转换器仍是独立组件；AG、预览和 PDF 定位读取文档派生结果。历史文档中的 MOPJO 称谓不代表 V6 现行模块。
- **文本块身份设计（已确定、尚未实施）**：原始 OCR 块以文档内的 `pageIndex:blockIndex`（`minerujson:block:v1`）作为稳定身份，无需逐块额外生成 UID；只有人工增补、复制为独立块或拆分出来的新块，才在创建时自动分配 UID（拟用 `ocr2md:block:v1:<UUID>`）。移动块时连同身份锚点一起移动，不重编原始 OCR 来源编号；PDF 来源另行关联，不伪造 MinerU 块。此规则是后续 CMD 文本块编辑功能的设计，不代表当前版本已支持增补或移动。
- **LaTeX 审阅插件**：由 CMD 统一标定，CM6 持有唯一 Markdown 正文。**统一格式：单个 HTML 注释紧接原生公式，不写关闭注释、不为标定插入硬回车。**行内 `<!--ocr2md:latex id="..." review="latex"-->$公式$`；独立 `<!--ocr2md:latex id="..." review="latex"-->$$公式$$`（整条在同一物理行）。两类公式统一由 CMD 事务修改，AG 只审阅，预览只渲染，采用全局「保存」落盘。历史成对注释可读取，由「规范标定」显式迁移；不覆盖 MinerU 原始证据，保留原公式内容与 ID，支持 Undo/Redo、保存重载及 KaTeX 显示。不再写独立审阅 JSON 或 HTTP 状态。
- **Obsidian 图片尺寸预览**：MD 预览使用独立 `ui/obsidian-images.js` 只读适配器，支持 `![[media/图片.png|300]]`、`![[media/图片.png|300x200]]`、`![说明|300](media/图片.png)` 和现存兼容写法 `![](media/图片.png|300)`；只解析图片链接，保留内嵌代码和其他 wikilink 的原样文本，CMD、原始 Markdown 与保存行为不变。图片必须能经当前服务路径访问。
- **粘贴图片**：源码 CM6 先选择插入位置，再通过系统粘贴图片；Media 校验 12 MiB 内的 JPEG/PNG/GIF/WebP 并在 `media/` 原子保存、内容哈希去重，CMD 仅在原文未变化时把 `![](media/<hash>.<ext>)` 插入原光标／替换原选区。粘贴文字仍由 CM6 原生处理，未授权或失败不修改文档；需要点击全局保存使 Markdown 落盘。
- **媒体模块首版范围**：左侧模块下拉选择「媒体」，列表列出左侧固定的图片缩略预览、Markdown 图片 URL、源码行号、采用和状态；采用列区分绿色已采用与橙色未采用（按当前未保存的母文档、已发布章节中的图片链接判断），同时列出 `media/` 内未被引用的完整文件。采用和状态可复用 AG 勾选筛选器按值筛选；Media 的采用扫描同时识别标准图片、`|宽度[x高度]` 与 `![[media/图片.png|尺寸]]`，并保留远程下载后的尺寸标注；缩略图仅在打开 Media 时加载，点击打开原图，下载完成后优先显示本地图片。支持逐条下载、下载全部、暂停/续传。仅允许正式 MinerU CDN `cdn-mineru.openxlab.org.cn` 的 HTTPS JPG/PNG/GIF/WebP；每次最多取 512 KiB，未完成部分存入母文档旁的 `media/.<hash>.part`，重启后从断点继续。完整文件校验格式后才通过 CMD 原子替换 URL；需再点「保存」使 Markdown 改动落盘。母文档路径是 `media/<hash>.<ext>`，`chapters/` 导出自动调整为 `../media/<hash>.<ext>`。其他站点、HTML `<img>` 和大型媒体尚未支持。媒体下载及保存都需要现有编辑授权；测试使用独立临时文档与模拟远端，不访问用户工作媒体。
- **单起始锚点格式**：MinerU 转换器默认生成不含 `minerujson:end` 的 `.minerujson.md`；正式母文档已经完成 SHA 校验、备份和一次性格式迁移，保存及重新打开均保持此格式。离线迁移脚本保留供旧文档使用，运行时 CMD 不再提供特殊兼容投影。块来源仍是原始 `pageIndex:blockIndex`。人工增补块 UID、可视化移动操作仍属后续功能；不把无 `end` 误称为已支持任意跨块合并。

- 当前实现章节定界，以及首版 Media：识别 Markdown 图片、逐项／顺序下载、暂停与 HTTP Range 续传、源文档本地路径替换和章节导出相对路径修正。其他章节清洗插件、通用多目录工作台及完整 Obsidian 功能尚未完成。
- V6 的 MinerU 映射与 PDF 只读证据使用 Buffett’s Alpha 样本；扩大到新文档或动态 PDF 绑定，需要另行实现与验证。MinerU JSON 严格逆转换的可编辑范围见组件 README。
- `labs/cm-html/` 是已冻结的旁路实验（标签 `cm-html-lab-frozen-20261021`）；V6 主线不依赖其运行时文件。
- [`PROJECT_INIT.md`](./PROJECT_INIT.md) 记录早期 V7/V8 初始化 Git 标签的使用方式，是历史起点，不覆盖当前的 `AGENTS.md`；实现变更查 Git 历史。
