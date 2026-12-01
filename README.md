# Lab-Translation · 待译州

## 当前职责 · WP07D2

本州显示名称「待译工作台」。唯一任务是生产待译句表（translation）及其 sentences.json，包含原句读取、保护占位符、回填清单、翻译 Prompt 和 Google Drive 交接。技术标识 lab-translation、URL、浏览器设置键、SQLite 表名和任务协议均不变。独立校译州 lab-transm 已建立，WP07D2 撤除本州 transm 导入与浏览及旧写入端口，由新州接管。保持既有数据库及答卷文件原状，不做数据迁移，不在本州继续实现仲裁。下游使用公开只读契约，不直接写入 translation 或上游表。

门户卡片由本州发布器在原统一发布锁内按自身 article ID 添加或更新；保持其他卡片字节不变，门户摘要与 manifest 同步，重复发布幂等。卡片身份重复或结构不明确时拒绝覆盖。

## 当前可运行基线（WP05A1，继承 WP00–05A）

独立工作树 `experiment/lab-translation`，从已验收的 lab-frame `1dbc2b7e4c754330b8d3b365008e4c2e9edc39c9` 建立；不是旧 `translation-lab` 的覆盖升级，也不是 Main 镜像或晋升候选。公共 Frame 布局和组件契约不变，本州界面接线仅涉及 frame.js/layout.js 及独立校译模块；Vite 精确适配品牌、自动更新身份和本州浏览器设置命名空间。已保存且授权的目录有合法译句表时启动自动进入；否则打开全局设置，未绑定时业务窗格为空，导航只含 settings.json，继承保存、Undo/Redo、Sarasa、目录选择及共享 F02 权限。WP00 不加载或初始化任何书籍 SQL，不生成 trans，不读写正文，不接入 AI。WP04 已撤下 PDF 空白占位及切分控制，原预览窗内切换 Markdown / 翻译 Prompt / JSON（WP05A）。

唯一正式入口 `/labs/lab-translation/`，通过统一 `release/` manifest 与门户登记；使用现有网关和 `/labs/lab-frame/api/workspace-io/` 公共 F02，不增加端口或 Tunnel。浏览器设置键 `ocr2md.lab-translation.settings.json.v1`，不读取 Frame、V2 或 Sentence 的设置。F02 授权仍由 Frame 的独立签名会话及目录白名单负责；启动及选择目录按 Frame 约定探针，通过后只读发现 SQL；不自动初始化。

## WP04F1 · 单一译句表、统一 SQL 初始化及回填

WP04F1 译句预处理业务表为 `translation`（位于授权书籍的 `ocr2md.v2.sqlite`）；上游 Sentence 州仅为只读输入，不提供独立原句表界面或缓存会话。目录验证后 SQL 组标题打开「SQL · 数据操作」；仅在缺表或可补全旧表时允许用户显式初始化，成功后 SQL 组增加唯一「译句表」并自动进入。已有表通过独立 GET 只读加载，不重新识别。原 AG、源码、MD 预览、Prompt 位置不变。未绑定不显示 SQL 组；失败或换目录清空旧数据和导航，迟到响应不能覆盖新目录。原句 GET 是初始化与只读加载内部的短暂校验输入，不持有第二份业务快照。CM6/MD 阅读直接从译句表 raw 拼接、protected 淡化。

字段：source_line（MDLine）、sentence_index（联合主键）、raw（完整原句）、type、level（继承上游）、text（待校译文本）、protected（唯一回填清单，JSON 有序非重叠半开 UTF-16 区间 `{from,to,kind,text}`）、translatable（0/1），policy/source_line_hash/source_document_hash/sentence_sha256（来源及识别身份）。不重复保存 fill_list。占位符按本句 protected 的序号生成 ⟦P0⟧、⟦P1⟧…；若 RAW 含该前缀，逐次在 P 后加下划线直到无碰撞。每句作用域独立。全文保留所有句，包括整句不可翻译、空行、末尾 LF；整句不可译的 text 仍为完整保护占位符序列。回填一次扫描，拒绝未知、重复、缺失、畸形占位符。初始化强制校验每条 text 为规范模板、回填与 raw 逐字符一致、全书回填 SHA 等于上游 source_document_hash；浏览器独立重算模板和回填，并逐行核对上游瞬时快照，未通过则不进入界面。

公开来源沿用 Sentence WP04F6 的 GET snapshot；客户端一次初始化内部 GET + POST，本州写端只接受 workspace 和两摘要；F02 授权、Origin、目录白名单保持不变。SQLite mode=rw，不新建库，BEGIN IMMEDIATE 内复读上游公开快照；authorizer 不允许读写上游业务行。已有 WP02 旧表仅在完整 schema 和所有旧字段逐项相等时事务内 ALTER ADD COLUMN text、只写新增字段，校验回读；否则拒绝，保留旧数据。新表或升级后的 schema 一致；再次初始化同源数据无写入。不得删除、替换或自动覆盖过期表，尚无人工重建策略。

保护规则继续使用 wp02/v1，不修改扫描：全文按语法开头识别 LaTeX、媒体、代码、HTML 标签/属性/注释/实体/字面量、脚注及链接、URL/email、Markdown 结构，再投影回句并保护首尾空白和空行。interline_equation/image_body 整句保护；不含未保护 Unicode 字母的句子整句不可翻译。复杂畸形语法仍需人工核实。

| API | 直接验收 |
|---|---|
| readOriginalSnapshot / validateOriginalSnapshot | 同源只读 GET、上游双摘要与字段验证；tests/translation-original.test.mjs |
| build_rows / template / refill / check_row | 原句保护、占位模板与无损逐句/全文门禁；tests/test_translation_preparation.py |
| POST translation/initialize | ocr2md-translation-preparation/v2，created/ready/migrated，事务与旧表安全；同上 |
| initializeTable / initializePreparation / validatePreparation | 单次逻辑初始化、双摘要和逐行回填验证、取消和失败不返回中间表；tests/translation-preparation.test.mjs |
| createFrameWorkspace.setTranslationRows / createReadingDocument(table) | 单表 AG 与 RAW 阅读坐标；tests/translation-reading.test.mjs、双浏览器门禁 |

## WP05A1 · 联邦 SQL 导航与自动恢复

遵守 COMM.md 第 5 节，复用 V2 Tom Select SQL 组标题/原生 dialog 交互及同款配色。未授权不出现 SQL 组；授权后即使无表也以不可选提示保留组标题，绝无「SQL 初始化」伪表项。点击标题或导航 Alt+Enter 打开弹窗；取消不执行操作。仅已有合法表作为唯一可选「译句表」。首次建表按钮仅在上游已保存原句且无表时可用；旧同源 WP02 表显示显式补全字段（不覆盖原有数据）；合法表不需初始化，来源不匹配、未知结构或权限/读取失败不自动重建，弹窗提供只读重新检查。没有危险重建操作。

GET translation/load?workspace=... 使用 F02 授权、SQLite mode=ro、普通读事务、仅本州 translation 与 SQLite 元数据 authorizer；只读公共 Sentence 快照确认来源、句序、RAW、类型和摘要，不调用 build_rows/scan、不写事务、不建表或迁移。状态 missing/legacy/ready；错误保留原表。ready 从数据库读取保护及 text，校验字段、占位与回填，并由客户端复核 RAW 摘要和现有派生视图。启动/刷新自动进入已有合法译句表；进入设置、切换目录、保存设置只读发现，留在设置直至用户选择已有表；用户主动选择表项执行 GET 只读加载。路径变化和授权失败清空旧 AG、源码、Markdown 与 JSON，旧响应不能覆盖新目录。Prompt 草稿与历史仍独立、不会被目录切换重建。

直接测试：tests/test_translation_preparation.py（真实 SQLite、禁止扫描、并发 RESERVED 写锁下只读、库字节不变、缺表/旧表/过期及 HTTP 权限）；tests/translation-preparation.test.mjs（GET、摘要和回填）；tests/translation-workspace.browser.test.mjs（Chromium/iPad-WebKit SQL 组弹窗、取消/键盘/触控、无表不自动初始化、GET 恢复、过期和授权及切换竞态、既有视图回归）。本州正式发布器执行上述直接数据测试及现有跨版本 AG 专项浏览器门禁；SQL 生命周期相关改动另须在构建验收阶段运行完整工作台测试或满足 COMM 第5节的全部受影响专项证据。联邦通用 SQL 专项检查器仍不在本航点范围。

## WP04F6 · 单原句视图与三窗高亮

WP04F6 原句表为当时 AG 唯一业务视图（WP06C 新增独立校译结果视图），完整显示所有句记录（raw 为主列，text、protected、translatable 等原字段仍可核对）。移除 WP04F2–F4 的待译独立视图、第二源码窗、分隔线、句级双窗滚动及过滤正文投影；不保留隐藏编辑器或平行数据状态。原生列值筛选仍只影响 AG 行，不能改变原文和 MD 预览；全部 RAW 及其物理行号和最终保存句界保留。源码、MD 预览使用同一完整阅读模型；AG、源码、MD 预览按原句身份同步定位，包括整句不可译记录。AG 原生选中行与源码焦点、预览焦点统一橙色底 rgba(235,163,82,.18)，保留各窗口原有结构、字体和原生控件。WP04F5 的保护色 #505e55、暗底 #25302c、细下边线及 V2 引用原色不变。Prompt 编辑仍独立。text 与回填清单不删除，留待 WP05 导出；SQL、上游及其他州不变。

现行接口：createReadingDocument(table) 只生成全文坐标；mountReadingSource(host,onLocate) 单只读 CM6；createFrameWorkspace.setTranslationRows / setReadingDocument 负责三窗装载及同句定位。直接测试 tests/translation-reading.test.mjs，真实双浏览器门禁 tests/translation-workspace.browser.test.mjs 覆盖单视图、完整 RAW、最终句界、保护色、同一选中背景、三向定位及原生筛选和 Prompt。已撤除视图的历史实现与验收可追溯 Git，不再列为现行能力。

## WP03 · 无损 MDLine 阅读与保护淡化

译句表只读加载或首次初始化成功后，AG 与两阅读窗共享译句表。原句 RAW 按上游顺序直接拼接，无插入、删除、规范化或重新分句；物理行号及 UTF-16 半开区间校验，末尾 LF 与空行保留。CM6 唯一只读正文，禁编辑及非装载文本事务，不增加历史或写入接口。已验证的 protected 逐句范围转换为全文坐标，源码采用 CM6 Decoration 淡化；导航切换不重复建表或写 SQL。来源变化或失败清空过期阅读/保护状态。WP03 当时保留 Frame、导航、字号、PDF 空白占位及 Prompt 边界；WP04 仅替换预览模式。

预览复用 V2 已验收的 markdown-preview、latex-inline-preview、裸媒体识别、CSS 与公共脚注卡片、局部授权媒体 URL；不调用 V2 可编辑会话。唯一校译阅读适配为可选 completeTableBoundary 解析规则，解决闭合 HTML 表格紧接独立公式时被 Markdown-it 吞入同一 HTML 块的问题，保留原物理行号。以 CM6 当前文本渲染，经既有 DOMPurify 消毒。已渲染的数学、代码、媒体、注号等不翻译元素以原保护范围和渲染物理行映射匹配，普通文本精确匹配后仅淡化对应部分；隐藏语法不强制显示。不对无法精确匹配的渲染归一化文本猜测字符映射。预览多句同一段落定位允许回退至映射块首行；源与 AG 按精确原句身份定位。未使用远端媒体下载/采用接口。

| 接口 | 契约与验收 |
|---|---|
| createReadingDocument(table) | 精确拼接、行首和句区间索引、保护区间投影；tests/translation-reading.test.mjs |
| mountReadingSource / mountReadingPreview | 独立只读显示端口 setDocument/locate/dispose；预览读取 CM6 正文；双浏览器实际阅读和三窗定位验收 |
| createFrameWorkspace.setReadingDocument(model,path) | 同源更新、清空、AG/源码/预览协调，不改变持久层；tests/translation-workspace.browser.test.mjs |

WP03 的预览保护匹配属于显示层，不构成新的保护识别规则。复杂 Markdown 归一化、未知 HTML 与精确行内点击仍需实书人工验收。未改动上游、WP02 识别策略或持久化结构。

## WP04 · 翻译 Prompt 编辑

保留原 AG 左窗、CM6 源码右上窗、预览右下窗及各自工具栏；撤下独立 PDF 占位和切分 checkbox。原预览下拉选项：Markdown 预览（默认）、翻译 Prompt、JSON（WP05A）。切换仅隐藏/显示同一窗中的阅读器和独立 Prompt CM6，不销毁编辑器、阅读器或其会话，不自动改 AG、原句、保护范围或 SQL。Prompt 模式工具栏自有撤销/重做，源码撤销/重做保持禁用。AG/源码定位继续联动，返回 MD 时恢复最后的阅读定位。

默认任务书沿用已讨论的统一校译要求：完整 MDLine 上下文、逐句 corrected/translated、目标语言、保护占位符、身份字段及独立 AI_ID.json；最终导出 schema 示例和目录路径留 WP05。WP04 的任务书为本州通用草稿，非按书籍存储：CM6 为唯一编辑权威，历史仅内存，显式点击顶栏全局保存（Prompt 模式）才将当前草稿写入本浏览器独立 localStorage 键 `ocr2md.lab-translation.prompt.md.v1`；切换和 Undo/Redo 不写盘。刷新加载已保存稿、历史重新开始。其他页面已改同一草稿时拒绝覆盖；保存失败保留编辑内容。设置模式仍保存 settings.json；原 Markdown 不可编辑。未生成 trans、未写用户文件或数据库、无跨设备同步。

| 接口 | 直接验收 |
|---|---|
| createPromptStorage(storage).read/save(text,expected) | 默认任务书、精确保存、空字符串、陈旧基线拒绝、失败传播；tests/translation-prompt.test.mjs |
| mountPromptEditor(host,options) | getText/getState/save/undo/redo/activate/layout/dispose；独立 CM6，由真实双浏览器验收 |
| createFrameWorkspace.isPromptActive/getPromptText/savePrompt | 原预览组合端口及全局保存分流；tests/translation-workspace.browser.test.mjs |

## WP05A · 待译句 JSON 预览与下载

译句表加载或初始化验证后，同一份冻结译句表生成唯一派生的 JSON 文本；现有预览下拉增加 JSON，只读 CM6（行号、JSON 语法着色），不改源码、AG 或 Prompt。工具栏「导出 JSON」最初手动下载 sentences.json（WP05A4 改为 input_json 直接落盘），UTF-8，无 BOM，预览与下载同一字符串（含末尾 LF）。未初始化禁用下载，目录变化/失败清除 JSON；切换及下载不读写 SQL，AG 筛选不影响内容。此航点不写书籍目录、不创建 trans、不导出 prompt.md。

输入结构 ocr2md-trans/v1：schema、task_id（去除 task_id 的规范字段顺序 JSON.stringify 的 SHA-256）、source_sha256（原文摘要）、sentence_sha256（已保存分句摘要）、target_language（暂为 zh-CN）、mdlines（按原 source_line 分组，继承 type/level；每组 sentences 保留原 sentence_index 与 text）。仅 translatable=true；整句不可译省略、不重新编号，保留占位符原样，不输出 raw、protected 原值、绝对路径及内部 SQL 字段。回填原值仅留本地。生成器复验每句 text 与回填及全文 RAW SHA，任务 ID 随输入/目标语言变化；尚不绑定 Prompt 摘要，正式工作目录任务协议在下一航点确定。createTranslationJSON(table,options) 为唯一生成器，tests/translation-export-json.test.mjs 验证字段、身份、无损和确定性；mountJSONPreview 由双浏览器验收实际只读预览与下载字节、切换及清理。

## WP05A2 · JSON 行号与跨窗定位

JSON 只读 CM6 复用源码窗 ocr-cm-source 行号、字体及 Everforest 配色；不新增样式体系。indexJSONSentences(text) 仅为现有确定性 JSON 文本生成 MDLine:sentence_index → text 物理行的内存索引，不改变 JSON 字节、任务 ID 或持久数据。沿用三窗句身份焦点，AG/源码点击时定位高亮 JSON 对应 text 行并居中滚动；切回 JSON 恢复最新焦点，未导出的不可译句清除高亮，不误跳其他句。目录清空时索引与高亮清除。JSON 仍单向跟随、只读，不新增反向交互。直接测试及双浏览器覆盖行号样式、准确身份、长文滚动、模式恢复、不可译句及原导出字节。

## WP05A3 · Prompt 样式及本次任务参数

Prompt CM6 与只读源码窗复用 ocr-cm-source、Everforest、Markdown 源码着色及标题标记，独立编辑与 Undo/Redo 保留。既有本浏览器 Prompt 用户草稿原样加载，不强行替换旧文本；新增默认任务书引用文末自动参数。createPromptParameters(artifact,workspace) 以当前 JSON 导出派生任务身份、摘要、语言、句数及 AI_ID；WP05A9 后 input_json、output_directory 仅来自全局 Drive 链接，缺失则明确不可执行。参数来自当前 JSON，不另设目标语言权威；目标语言当前仍为 zh-CN，正式配置及落盘留 WP05B。不得声称路径已有文件或自动写入。参数区在同一 CM6 文档末尾只读，复制/getPromptText 得到完整任务书，显式保存只存用户正文，参数切换不进入历史或修改草稿 dirty 状态。无有效表/换目录/授权失败立即清除旧参数。直接测试及双浏览器覆盖样式、当前路径、参数区拒绝编辑、草稿保存、切换更新及既有 Prompt/JSON 回归。

## WP05A4 · JSON 直接导出至 input_json

现有「导出 JSON」按钮不再触发浏览器下载，而是 POST translation/export（仅工作目录与当前预览 UTF-8 SHA-256）。后端复用 F02 授权及固定目录/普通文件安全端口，只读重新核验已保存译句和上游句表，按同一 ocr2md-trans/v1 字节协议校验 SHA-256；匹配后只允许创建当前资料目录 trans/sentences.json（必要时创建固定 trans 目录），回读验证完整内容及摘要。已存在相同文件幂等复用；不同内容拒绝覆盖、保留旧任务与其他 AI 文件，不提供重建或删除操作。拒绝符号/硬链接及任意客户端输出路径，沿用公共文件服务 8 MiB 上限。本机导出路径及回读核验独立于 Drive 交接；WP05A9 后 Prompt 的 input_json 只使用 Drive 输入链接，本机回读不代表 Drive 已核验。目录切换/任务变化时清除状态，迟到结果不污染新目录。用户正文、JSON 预览/格式/定位、SQL、AG 与其他州数据不变。直接测试包含跨语言字节一致、真实隔离文件、冲突和权限；双浏览器验证固定路径、回读状态、无浏览器下载、筛选不影响导出。目标语言设置及 prompt.md 落盘留 WP05B。

## WP05A5 · Prompt 一键复制

翻译 Prompt 工具栏在 Undo/Redo 旁提供「复制」，仅 Prompt 模式显示。用户点击时从当前 CM6 getText 读取完整正文（包括未保存编辑）与自动参数，调用当前浏览器 Clipboard API writeText；成功/失败走全局状态栏，等待期间禁止重复点击。复制不保存草稿、不修改历史、不访问服务器或 SQL。剪贴板不可用或权限拒绝时明确失败，不冒称复制成功。直接测试与 Chromium/iPad-WebKit 浏览器测试在 Clipboard API 边界校验完整文本、拒绝、切换目录和历史，不覆盖实际宿主剪贴板；物理设备权限由用户实际验收。

## WP05A7 · Google Drive 交接归入全局设置（WP05A9 固定 Drive 交接）

校译交接固定使用 Google Drive（WP05A9 取消 handoffMode）。全局设置仅保留 translation.driveInput（输入文件链接）、translation.driveDirectory（原交付目录链接），默认空。原设置中的 handoffMode 在校译州读取时不再展示，显式保存时移除，其他记录和已有链接保留。Prompt 正文默认模板和自动参数仅使用 Drive，缺少合法链接时明确不可执行，无本机回退。用户自定义 Prompt 保留，当前任务身份、摘要、句数、语言仍由译句表生成；本机 JSON 导出及回读验证不变，不代表 Drive 文件已验证。无新增配置文件、SQL 表或自动上传；换任务须自行核对链接，外部 AI 必须核对身份及摘要。直接测试及 Chromium/iPad-WebKit 定向验收：`node tests/translation-workspace.browser.test.mjs --drive-only`。

## 已确定的后续执行边界（尚未实现）

- WP05 后续：指定目标语言；在书籍工作目录 trans/ 导出 prompt.md（sentences.json 已由 WP05A4 实现）。整 MDLine 作为 AI 上下文、按既定句序输出；保护元素、来源/分句摘要、任务身份验证及无损回填。外部 AI 经 Google Drive 领取同一输入和提示词，只写自己的 AI_ID.json，逐句返回 corrected（拼写/OCR 校正，不润色）和 translated（基于校正后原文的指定语言译文），不得跨句移位或改动保护元素。文件生成和更新不得覆盖已有外部结果；具体冲突策略待该航点确认。
- 后续独立航点：验证导入多 AI 结果、保留所有译文、仅对校正分歧仲裁；未校正/未翻译如实标记，基于未采用校正的译文标明来源差异。最终按原句身份生成一份校正原文、多份译文的句级交叉互译文档，原句与上游始终不变。WP06A 已定义独立 transm 结果表，后续界面、仲裁仍未实现。

## 构建与验收

联邦 START 远端同步后，`node node_modules/vite/bin/vite.js build --config labs/lab-translation/vite.config.mjs`；`node tests/translation-frame.browser.test.mjs` 验证实际构建的双浏览器空框架、导航、独立设置、发布身份及跨州更新隔离。WP01/02 运行 `python3 -m unittest discover -s tests -p test_translation_preparation.py -v`、`node --test tests/translation-original.test.mjs tests/translation-preparation.test.mjs` 与既有设置/I/O 回归；`node tests/translation-workspace.browser.test.mjs` 在实际构建上验证两浏览器统一 SQL 初始化、单表只读显示、原生 Type 过滤、同目录刷新及换目录/失败清理。联邦布局检查与 `verify_cross_version_components.py --target lab-translation --browser` 为正式发布门禁。提交干净源码后重新构建，用 `python3 scripts/translation_frame_publish.py` 复用 Frame 正式发布器；随后检查线上 SHA、版本、manifest 文件哈希及其他 Lab 不变，完成联邦 END。真实 iPad 仍需用户验收。

## WP05A8R · 浏览器测试范围纠偏

对齐审阅州 V2 的专项门禁：`node tests/cross-version-ag-filter.browser.test.mjs` 仅执行真实 Chromium/iPad-WebKit Type 表头原生过滤器、all/多值/清空及模型恢复，以及装载该表必要的前置流程。`node tests/translation-workspace.browser.test.mjs` 默认仍执行原 WP01–WP05A7 全部工作台回归，不删除任何原断言；SQL 导航/初始化/恢复变更仍须完成 COMM 第5节的实际双浏览器及直接数据测试，其他功能按变更影响验收。两个入口共享同一个真实页面夹具，使用私有 loopback 端口并校验预览的构建身份，避免超时残留的旧预览造成误判。发布器、业务源码和联邦门禁时限不变。原 WP05A7 的发布失败及隔离验收证据保留于 Git；本航点采用已验收隔离成果，沿原州分支正式集成发布。

## WP05A10 · Prompt 模板与 GD 参数纠偏

固定输出 handoff、input_json、output_directory、result_filename、input_status。输入和交付链接独立校验：有效值保留，缺失或无效值显示空字符串；任一缺项明确不可执行，不回退本机；无有效译句表时不保留旧任务身份或旧链接。默认正文明确 input_status 不可执行时禁止领取、校译、交付。只迁移 Git 中已知的 WP04/WP05A3/WP05A6–A7/WP05A9 默认正文（比较时统一 CRLF 和末尾换行），自定义正文和持久化原记录不被隐式覆盖。保持 Settings、导出 JSON、SQL、任务身份协议及联邦门禁不变。直接测试和 --drive-only 双浏览器专项验收。


## WP06A · transm 校译结果数据底座

与 translation 同一授权书籍的 ocr2md.v2.sqlite，独立结果权威 transm；不改变 translation / sentence 或任何原文、文件。复用 translation.read_saved 与公开 Sentence 快照；无有效当前译句表时拒绝，旧表刷新仍遵循原保护策略（本航点不实现过期译句表重建）。transm 主键为 source_line、sentence_index、fingerprint、AI_ID、target_language；数据为 corrected、translated（保留占位符）、task_id、result_sha256。指纹 SHA-256 按同一 MDLine 全部 RAW、句序、text、protected、type、level、policy、translatable 及句内索引计算；不纳入整篇摘要，未变化的同位置 MDLine 可复用。移动到不同 source_line 不自动猜测映射。旧指纹留存，不冒充当前结果。

读取固定 trans/sentences.json，与当前确定性任务 JSON 全字段匹配；仅扫描同目录普通 AI_ID.json（不追随符号/硬链接），单文件沿用 F02 8 MiB，最多 100 个答卷、累计 64 MiB；列表截断拒绝。逐文件核对任务五字段、AI_ID 与文件名、句身份与重复、占位符及非空结果；允许真实部分覆盖，单文件中任一记录非法则整文件拒绝并报告，其他合法文件可导入。旧任务答卷一律不猜配，须交付匹配当前任务的文件；不会覆盖或搬移任何文件。增量只插入缺失/新指纹或补齐缺失结果；同指纹完整结果跳过。全量允许显式更新同指纹结果，但保留未出现在本轮答卷的已有结果及旧指纹历史。无有效动作不创建表。预检只读，确认事务内重算预检摘要，变化拒绝；仅允许本表写入、回读验证再提交。禁止未知表结构或触发器。

| API | 请求与返回 | 直接验收 |
|---|---|---|
| POST transm/preview | workspace、mode(full/incremental)；文件级状态、inserted/updated/skipped/changed_fingerprint、plan_sha256 | tests/test_transm.py |
| POST transm/import | 同上加 plan_sha256；事务确认、导入统计 | 同上 |
| GET transm/load?workspace=... | missing/ready、当前 rows、历史 stale_rows、task_id；只读且不扫描答卷 | 同上 |

WP06A 仅数据底座，不新增导航或 AG；WP06B/C/D 分别为导入弹窗、翻译表 View 与校正仲裁。所有写入测试只在临时隔离 SQLite/目录进行。实际用户目录不自动导入。


## WP06BR · transm 导入接线

在原 SQL 组标题处理函数注册 transm，沿用既有 Tom Select 与原生 dialog 骨架、按钮、全局状态栏；原 SQL 标题及 Alt+Enter 不变，不新增键盘约定。两个现有导航在授权后出现 transm 组，标题打开弹窗，组内仅不可选提示；翻译表子项及 AG View 见 WP06C。当前译句表未验证时禁用导入。默认增量，打开/模式切换/重新扫描调用 WP06A preview，显示逐文件状态、有效句和增量统计；确认仅发送 workspace/mode/plan_sha256。取消不写入；写入失败或不明确提示重新扫描，目录或任务切换废弃旧请求。仅使用现有 API，后端及原句表不变。定向直接测试与 --transm-only 双浏览器专项验收。


## WP06C · 翻译基础表

复用已存在 GET transm/load，译句表就绪后、导入成功后、主动选择表项及刷新时只读发现；仅 state=ready 显示 transm 组的「翻译表」子项，不虚构未建表选项，不扫描或初始化。独立任务身份及取消保护，换目录清空旧结果，加载失败不破坏译句表。复用同一 AG 实例及导航；点击翻译表显示每条持久记录（MDLine、句序、AI_ID、corrected、translated、状态、target_language、fingerprint、task_id、result_sha256），不合并 AI、不写入；旧指纹标识并与当前记录区分，旧行不定位当前原句。按 SQLite 联合主键生成唯一 AG 行身份；当前记录以 MDLine+句序复用原源码/预览定位，反向定位优先保留已选当前 AI 行。原句表列与筛选不变，两视图各自保留筛选模型；不改变阅读正文、Prompt、JSON 或后端。AG 下拉只显示当前视图，导航负责选择。测试：translation-transm-client.test.mjs、--transm-only 双浏览器（HTTP边界夹具），既有跨版本 AG 门禁。


## WP07D2 · 校译权退役

本州恢复 WP06 前已验收的待译业务接线（652b64f5），保留 WP07A/A2 的品牌、设置及发布机制。原 WP06 的 transm 模块与专属测试迁入校译州；相关历史段落仅为历史记录。旧 /labs/lab-translation/api/transm/* 一律 410，不读取或写入用户数据；GET transm/ownership 返回不含资料的退役回执 {owner:lab-transm,state:retired}，新校译州写入前必须核验。GET translation/load 及原准备、JSON、Prompt、交接能力不变。既有 SQLite 的 transm 表和答卷原样保留。禁止本州修改 transm。测试：test_transm_retired.py、原准备测试及跨版本 AG 筛选/Drive/JSON 交接浏览器回归。

## WP07F2D · MDLine 权威属性透传
只读验证 Sentence 公共快照的完整 mdLines/mdlineSha256、原文物理行坐标、源行摘要及同一 MDLine 的 type/level；初始化请求绑定属性版本，普通加载核验同一原句快照并原样转交完整属性（含折入 RAW 的空行）。浏览端也核对清单及身份。不新增物理列，不重新分类，不改变保护策略、待译任务 JSON 字节/任务 ID 或已存翻译结果。属性缺失/错配拒绝，不自动写表。
