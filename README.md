# OCR2MD · V2 执行细则（当前实现、数据架构与验收边界）

> **接手前必读**：先读取 OCR2MD 统一根目录联邦 `AGENTS.md`、`BUILD.md`、`COMM.md`，再读 V2 本州 `AGENTS.md`、本 `README.md`，然后按任务查阅实际源码、公开接口和测试；构建历史查 Git commit message / Notes。此处区分 **[已实现] / [仍待实现] / [风险已修复]**。历史构建证据不得推翻当前契约；README 本身不替代代码和可执行门禁。未经测试，不得把目标描述成已上线功能。
>
> **2026-11-24 用户最新批准 [WP25A–G 集成验收 PASS]：PDF 以逻辑块为单位，Markdown 以真实硬回车行（MD Line）为单位。每行有 PBS、块内行偏移、CM6 物理行号及继承的 Block Type；新增行继承上一行的 PBS，取消显式 PBS 分割和人工新增逻辑块 ID。以第 3.1 节为现行架构；第 3.2 节为公共接口。WP24 `0b29707` 为发布恢复基线；WP25 已通过集成门禁，实际发布身份以统一 manifest 为准，用户 iPad 实机验收仍待完成。** V2 工作树：`labs/lab-ocr-v2`；Git 分支：`experiment/lab-ocr-v2`；统一开发入口：`https://ocr2md.laity.bid/labs/lab-ocr-v2/`。

## 1. 版本身份、框架和边界

| 称呼 | 实际项目 | 权威角色 |
| --- | --- | --- |
| V0 | `main` | 历史主线工作台，**不是** V1 源码；Git 分支/工作树名称不作改名 |
| V1 | `lab-ocr` | 现有已验证交互、PDF 动态多轨 PBS、手势和样式的**复用基线** |
| V2 | `lab-ocr-v2` | 当前 **2 Tables + N Derived Views（两实体表 + N 个前端派生视图）** 的独立实验工作台和唯一 V2 发布目标；已统一行级审阅投影，标题、注释配对、LaTeX、断块、媒体、表格 View 已实现 |
| Frame | `lab-frame` | 原四窗、全局设置、目录授权、导航和 AG Grid 的基础框架 |

- V2 是 **框架型 Lab**，不是 V0/Main 的镜像。优先复用真实 V1 `lab-ocr` 的原组件及公开 API，不得把 V0 的 `ui/pdf-preview.js` 固定双轨误当 V1；业务数据用隔离适配器接入，不额外制作平行 PDF、AG、Settings、导航、状态栏或 CM6 实例。
- 保留已验收 Frame 公共源码（`ui/frame/*`、共享 F02 I/O 与脚本）逐字节隔离；V2 只允许自己受精确签名校验的 Vite 构建适配。不在 V2 实验中修改 V0/V1/Frame 工作树及其持久化数据。
- 工作目录只由 **Frame 原全局设置** `workspace.dataDirectory` 绑定并保存。只在 Frame F02 授权 Cookie、目录白名单及实际读写 `probe` 验证通过后，才可处理书籍数据。原 MinerU JSON、PDF、媒体、其他数据库一律只读保护；禁止假定使用仓库目录或其他 Lab 的数据库。
- 已弃用 V2 的历史证据在 Git 标签 `archive/retired-lab-ocr-v2-20261120`。不得把它的旧业务源码、SQLite 或 UI 当成当前 V2 基线恢复。

### 1.1 AG Grid 表头筛选：统一跨版本规范引用

**唯一跨版本契约**：统一开发区根目录联邦 `COMM.md`（由联邦 `AGENTS.md` 第 10 条登记；旧 `CROSS_VERSION_COMPONENTS.md` 只是兼容链接）；V1 `labs/lab-ocr/ui/enum-checkbox-filter.js` 的 `EnumCheckboxFilter` 是已核验的多选过滤组件基线。新建/调整 V2 AG Grid 列前必须先阅读跨版本规范并查 V1 源码和直接测试，**不得在本 README 中另建或改写同一套强制规则**。PBS/Type/MD Block 的 V2 列序、宽度、排序及过滤状态以本 README 下文为准；Type 即使不可排序，也必须能使用原生 AG 表头多选过滤。

**强制发布门禁（已接入）**：`scripts/v2_frame_publish.py` 发布前执行 Main Git 的 `scripts/verify_cross_version_components.py --target lab-ocr-v2 --browser`，包含 V1 真实组件测试和 V2 真实 AG 浏览器测试；只要 Type 仍是单选，自检就非零退出并阻止发布，不触碰用户 SQL 或旧发布资源。

**WP11 修复现状 [定向跨版本门禁已通过]**：V2 `ui/v2-mineru-entry.js` 已撤除自制 `TypeHeader` 和 `<select>`，直接导入本工作树与 V1 **SHA256 逐字节一致**的 `ui/enum-checkbox-filter.js` / `ui/ag-enum-filter-shared.css`；AG 各列使用 `filter:EnumCheckboxFilter`、原生过滤图标、V1 的 all/多值 checkbox 模型和 AG Grid 自身过滤生命周期。Type 保持列值适配宽度、`sortable:false`；PBS 仍左固定、适配宽度、`sortable:false`；MD Block/其他列序不变。原 `typeFilter` 独立状态和自行删行逻辑完全删除，SQL/CM6/PDF 数据不改。真实 V2 Chromium/iPad-WebKit 原生 Type 过滤测试、V1 原组件行为测试与 `scripts/verify_cross_version_components.py` 发布门禁均已通过；详情见 Git `503464b`。

**WP12 列宽纠偏 [定向浏览器验收已通过]**：逻辑表 `PBS`（固定）、`Type`（不固定）默认列宽按**当前 AG 视图中可见的实际文本**和 AG 字体测量，预留原生过滤按钮及单元格边距；不再按整篇文档所有 Type 值的最长字符串给当前页预留过宽空间。两列 `minWidth` 小于默认拟合宽度，因此使用 AG 原生表头右边缘可双向拖动；用户手动调整后，自动拟合不覆盖手动选择，切换“全部／当前页”和切换 SQL 表后再返回仍可保留。不可排序、原版多值过滤和 `MD Block` 第三列不变；验收脚本：`tests/v2-mineru-base.browser.test.mjs`（Chromium/iPad-WebKit 的真实 resize 拖动及宽度保持）。技术说明见 Git `cf534ec`。

## 2. 数据唯一权威与派生视图执行架构

### 2.1 2 Tables + N Derived Views · V2 当前采用的正式方案

**本节是 V2 的具体架构执行细则，依据本州 `AGENTS.md` 的两实体表、稳定 `logical_id`、唯一 CM6 正文原则；不修改联邦/州宪法。** 旧文档所称的「两表 + N View」，在 V2 中明确解释为 **2 Tables + N Derived Views（前端派生视图）**：**N 不代表新增 SQL 实体表，也不要求为每个功能执行 `CREATE VIEW`。** SQL 普通 View 不储存数据，但在现阶段并不是本方案的派生视图实现层。

1. **SQLite · 唯一持久化权威 [已实现]**：只维护 MinerU 无损原始资料、当前逻辑块正文/顺序/归属及**经明确设计并验收后**需要长期保留的逻辑审阅状态；仍以 `mineru_base`、`logical_block` 两张应用物理表为底座。不得为了标题/LaTeX/断行等每新增一个审阅模块就再建一张表、额外存派生结果或未经授权修改 Schema。
2. **CM6 · 当前会话唯一可编辑正文 [已实现]**：`logical_block.md_block` 是持久化正文，加载后由唯一 CM6 EditorState 表示正在编辑的最新正文；适配器从**当前 CM6 正文快照及 `logical_id`/PBS 位置映射**读取，而不是从可能滞后的 SQL 查询结果自行构造第二个可写正文。正文/结构写回仍使用已有 CM6 事务、原生 Undo/Redo、`md-commit` / `structure-commit` 及旧值冲突保护；派生 View 无权绕开正式写入口。
3. **同一 AG Grid + 两种通用投影 [WP25 已实现]**：逻辑块审阅仍用现有 Block 行集（PBS/Type/MD Block）；MD Line View 是唯一共享行级投影，由当前 CM6 正文与逻辑区间派生，不是第三张实体表、第二个正文或专属标题数据集。标题及未来行级审阅预设在同一 MD Line 行集上应用原生 EnumCheckboxFilter、列序及样式。每行继承持久化 Block Type，行自身的 Markdown 类型另由语法派生为 Line Type；不因输入标题而改写整块类型。两个投影共用一个 AG Grid 实例、当前页/全部范围、原生过滤和现有定位契约。实际接口和测试见第 3.1–3.2 节。WP24 已实现的块级 Type/标题预设仅为历史基线。

**审阅决定的持久化例外 [待设计、未实现]**：例如「忽略 / 待核实 / 已匹配 / 已转换」若要求刷新、重开后仍保留，必须有按稳定身份定位的受控持久化契约、历史/冲突语义及迁移/回归测试。当前 `logical_block` **未提供这些新模块的通用审阅状态字段**（WP11E 专属 chapter_state 除外）；不得假定已有持久化能力，也不得静默为 V2 添加第三张物理表、额外 SQLite View、将状态写入原文或以 AG 过滤状态冒充已保存的仲裁结果。各模块实施前先提交方案取得授权。

**当前与后续范围**：WP24 已发布两表、真实 LF、块级 AG、CM6、PDF/Markdown 联动和显式初始化。已完成行级共同接口、编辑与定位、退役分割，并以同一 MD Line 行集实现标题 View；注释配对、LaTeX、断块、媒体、表格已按 3.2a–e 实施，不将旧 WP23H 的“同一块内堆叠标题”误作新目标。

**旧实现证据（仅历史）**：WP23B/C 使用块级有效 Type 筛选，详见 WP23B（Git `cff15e8`）、WP23C（Git `3695639`）；WP23H 块级多标题交互详见 WP23H（Git `47a9dc1`）。这些已验证的原生筛选器、着色、字号与跨窗定位能力应保留；旧行粒度和混合块整体改为 title 的语义被第 3.1 节取代。

### 2.1a 数据表管辖权（WP04D2）

两表架构只定义 V2 自己拥有的应用表，不是共享 SQLite 的表数量限制。其他州经授权可以独立建立自己的业务表；V2 不验证其业务 Schema、不读取其正文、不修改其表或数据。V2 的公开 state/SQL 导航仍从实际 sqlite_master 中反射本州两表（包括空表），不将外州私有表接入 V2 AG。现有 Markdown、PDF、正文编辑及结构事务接口保持不变。

assert_schema 仅要求 mineru_base、logical_block 两张本州表存在，校验原有字段、PBS、原始档案和版本。已有数据库写入在 BEGIN IMMEDIATE 后验证跨域写入风险，拒绝 V2 表上的触发器和跨州外键依赖；本州 foreign_key_check 限定 logical_block，不将外州内部错误变成 V2 数据错误。旧式 ALTER 迁移如存在外部 View/触发器则拒绝，避免 SQLite 自动改写其他州对象。所有外州独立表可正常共存。现有逻辑表显式重建只写 logical_block，仍保留原来的整库备份流程（备份不是另一个业务权威，不改动原库）。

导入的整库原子换档仅允许在独占 V2 的容器内执行，前后检查实际 sqlite_master，发现外州表/对象即拒绝整库覆盖（包括来源不同或无法识别的旧库），不自动迁移或删除外州数据。历史“旧库可以直接覆盖”的约定限于 V2 独占容器；原本可安全替换的 V2-only 旧库仍可按现行确认流程处理。共享库的并发初始化与整库换档协调须在运行整合前另外验收，不以本次隔离测试冒充并发实证。V2 原有两表、已发布 UI、联邦/州宪法均未修改。

隔离专项 4/4、V2 Python 全量 89/89 PASS；真实夹具额外 sentence/translation 表均不影响 V2 公共 Markdown、正文编辑、同来源重复导入、显式逻辑重建，其他表结构及数据保持一致；外州触发器/外键副作用和整库覆盖均被拒绝；外州内部错误的外键不阻塞 V2 合法事务。旧版注入迁移故障仍验证 DDL 原子回滚，跨表触发器在迁移前拒绝。实际新旧失败与最终 PASS 记录见 Git Notes。

### 2.2 两张已实现的应用物理表

**V2 自有两张应用物理表**：已授权书籍目录内的 `ocr2md.v2.sqlite`。AG、源码、Markdown、PDF 及未来标题等审阅 View 均作为前端投影／派生数据使用；V2 内部不新增第三张业务表、父块表、Markdown 行表或 SQL 历史表；外州业务表不属于本州两表约定的限制范围。仅修改本 README **不会变更当前数据库文件或已发布程序**。

| 物理表 | 当前列与来源 | 作用 |
| --- | --- | --- |
| `mineru_base` | **18 列**；`blockid` 为全局稳定整数索引；`blockid=0` 是非业务源文件档案 | 无损保留三类 MinerU 原始块（`preproc_blocks`、`discarded_blocks`、`para_blocks`）、原始 JSON 字节及 SHA256、完整 `block_json`、原始页码和 bbox；不因逻辑编辑而改变 |
| `logical_block` | **10/11 列**：`logical_id`、`base_blockid`、`parent_id`、`logical_order`、`md_block`、`block_type`、`p`、`b`、`s`、`raw_path`；WP11E 首次新版真实 LF 写入原子增列 `chapter_state` | 当前逻辑块文本、顺序和类型；`logical_id` 为内部稳定身份，`base_blockid` 引用原始基础块，持久化来源类型见 `logical_block.block_type`，WP25 MD Line 继承此 Block Type，另派生 Line Type；旧未标记库保持兼容块级投影 |

- **WP31D 启动默认导航**：已保存目录首次 F02 验证且初始 SQLite 物理清单已有 logical_block 时，完成原有正文加载后通过工作台原生 SQL 导航进入逻辑表、逻辑块审阅。首次无库/显式保存目录继续原流程；之后手动进入设置、选择基础表或其他 View 不自动跳回。启动仅选择界面；WP11E 有效旧章节指令迁移按独立内存草稿空闲保存；不更改其他 View 或持久化。
- **WP22 · V2 默认逻辑块审阅与右侧 PDF 2/3 布局 [已实现；待 iPad Safari 实机验收]**：此为 V2 **本版独有**的布局/文字标牌改动，仅在 `labs/lab-ocr-v2/vite.config.mjs` 对 Frame 的真实 `ui/frame/layout.js`、`ui/frame/index.html` 做**精确原文校验的构建期适配**，不改 Frame/V1 工作树、统一四窗组件或相关 API。AG 自有顶栏去掉冗余文字「AG 表」，保留既有下拉和右侧「全部」/页码工具；原「空白框架」模块在 V2 下拉和启动状态改为「逻辑块审阅」，保持 `frame` 的内部稳定模块 ID 与全局设置入口。右侧**上源码约 1/3、下 PDF 预览约 2/3**（通过 Dockview 原生 `panel.api.setSize({height:约 2/3})` 在首次显示时设置，用户可继续拖动改尺寸），启动默认**三个 Panel、不切分**，预览类型选择框默认 PDF；同一个 PDF.js 预览实例保留在原预览窗，Markdown 预览在下拉中继续可切换；现有切分按钮保留供用户手动选择，但**不再默认拆出第四窗**。不修改现有 SQL / PBS / CMD 原文、PDF 绘制/坐标/缓存或 V1 公共 Frame 基线。真实 Buffett 267 块 Chromium/iPad-WebKit 浏览器验收：Panel 数 3、V1 PDF.js 实例 1、AG 无冗余标签、模块名准确、右侧 Preview 高度比例 Chromium 0.66628/iPad-WebKit 0.66698，并复测可选切分/恢复不重建 PDF。详见 WP22 默认 PDF 与逻辑块审阅布局（Git `6275730`）。
- **WP21 · PDF 提取替换后 CM6 源码可视区域稳定 [已发布；虚拟组尾处理待按 3.1 改造]**：WP20 的「提取文本替换/插入」曾使用 `{from:0,to:整篇,insert:全篇}` 修改**唯一 CM6 文档**，即使仅一个逻辑块改动也会使 CM6 丢失局部高度/滚动锚点：真实 Buffett 267 块样本在源码**第 60 行**操作时，Chromium 从第 60 行跳到第 1 行，`scrollTop` 由 `2532` 变 `252`。WP21 改为只替换选中 `logical_id` 的**局部 `from,to)`（包含该块的虚拟组尾 LF）**，提交前强制用 `composeLogicalSource` 比对整个目标源码完全一致，不允许引入 WP18 的块边界错位；使用唯一 CM6 原生 `EditorView.scrollSnapshot()` 映射局部 ChangeSet 保持视觉锚点，替换时保留当前逻辑行内光标偏移、CM6 Undo/Redo 和 SQL 旧值差量。行号菜单/API 在源码窗失焦后调用现有 V1 `scroll-sync.js` 的 `sourceEditGesture()`，**让正在操作的源码窗保持滚动主导权**，Markdown 重绘不能反向拖走源码。没有新滚动实例、数据库字段、Frame/V1 公共源码改动。真实267块第60行测试：Chromium `scrollTop=2123`、行位置约`95px`操作前后相等；iPad-WebKit `scrollTop=2831`、行位置约`297px`操作前后相等；撤销/重做、3次 SQL MD 提交及 267 个逻辑身份验证通过。相关说明 [WP21 PDF 替换视口稳定（Git `ae37ec6`）。
- **WP20 · V2 源码行号 PDF 文字插入与替换 [已发布；单行文本约束待按 3.1 改造]**：沿用 V1 Frame 行号按钮/浮层的原结构与视觉样式，在**V2 本地行号组件副本**通过两个可选回调新增「提取文本插入」「提取文本替换」。原 V1/Frame 工作树和它们的 API、按钮菜单不变；**WP17 所称 V2 `v2-md-line-gutter.js` 与 V1 字节相同的结论仅适用于 WP17，不再适用于本次 V2 特有扩展**。点击行号菜单捕获当前物理行的唯一 `logical_id`；不使用 PDF 窗口之前选中的框。PDF 经 V2 adapter→本 V2 已有的 V1 PDF.js 预览实例新增只读公开 `readNativeTextInBox({page,bbox,pageSize})`，同一实例、同一缓存按该 `logical_id` 的原始页号和 bbox 读取**真正 PDF.js 原生文字层**；没有 PDF、坐标失效或原生文字为空时，两项菜单禁用，不把 OCR、MinerU 或 MD 作为替代。**插入**将规范为单行的 PDF 文本插入该逻辑行的 CM6 光标位置（光标不在本行则行首），不删除现有正文；**替换**只以 PDF 原文替换目标 `md_block` 全部正文，不影响相邻行或 PBS。两者通过 WP15/WP18 类型化的**同一个 CM6 文档/Undo/Redo** 操作和 WP10 SQL 旧值条件 `md-commit` 保存；重复内容不自动去重、无改动不另存。PDF 原工具栏「提取文本」按钮仍保持 WP17 的原有插入行为。真实 Chromium/iPad-WebKit 测试包含“PDF 当前选中别的块也只读菜单行”、“无原生文字层按钮禁用”、插入/替换/撤销/重做、0 结构提交。详见 WP20 行号 PDF 原文插入和替换（Git `c8af594`）。
- **WP19 · 滚动与高亮焦点分离 [已实现；待 iPad Safari 实机验收]**：V2 四窗中，手指/鼠标滚动只改变当前窗口的阅读位置；V1 `scroll-sync.js` 仍可保持 CM6 源码窗与 Markdown 预览窗的**阅读位置同步**，但其 `viewStore.scrollTarget` **绝不能当作 `focusTarget`**，不允许以滚动时首个可见行更新光标、AG 高亮/PBS 当前页或 PDF/Markdown 选中块。V2 `ui/v2-pane-focus.js` 仅接受 **显式点击/选中/主动定位**的 `focusTarget` 更新 `v2-sync-focus`，并保留 AG 行点击、PDF PBS 标签点击、Markdown 元素点击和真实 CM6 光标选择的跨窗定位。滚动不改变 CM6 selection、逻辑块高亮、不写入 SQL/PBS，不隐式移动其他窗的**焦点**；阅读位置继续按既有 V1 规则同步。真实 V2 Chromium/iPad-WebKit 双浏览器测试验证“Markdown 与 CM6 滚动 → AG/选中块/页码/光标不变 → 明确 AG/MD 点击仍更新焦点”；真实 22 页 PDF 额外验证 PDF 滚动不会改变已选择的 PBS 高亮。详见 WP19 滚动与高亮焦点分离（Git `59651ea`）。
- **WP18 · CM6 正文前缀错位防线 [历史防错位验收；虚拟 LF 限制已被 3.1 取代]**：2026-11-23 发现用户书籍中 267 个逻辑块里 211 行被错误改写，起点 `p1b11s0`（`CE Credits: 1` 行后异常出现 `\n\nM`），其后所有逻辑正文在统一拼接源码中的起始位置**整体右偏 2 个 UTF-16 字符**，导致标题 `##`、HTML `<t`、普通英文前两个字符被吞到前块尾部或虚拟空行。用原始 MinerU/基础表及当前 PBS 组别**全书 267/267 严格比对**，可完整证明一次统一偏移、并非 OCR 丢字；已先创建用户 SQLite 的单独完整性备份。V2 普通 CM6 事务改为从**原始逻辑行的真实 MD 文本范围**严格推导编辑结果，只有 `planOwnedTextEdit` 重组的源码与 CM6 拟提交的源码逐字节相等时才允许放行；任何跨逻辑块/虚拟 LF 的 Backspace、Delete、粘贴或不一致位置映射均拒绝，不再依赖 `mapPos` 在交界处猜测区间。行尾键入不将显示用 LF 写成正文；SQL 组显式多行整理改走单次类型化 CM6 历史，仍可 Undo/Redo 和旧值乐观保存。以上禁止虚拟 LF 编辑及单行整理仅为旧版行为，不再是后续目标；严格重组校验必须保留。所有两表/N View、PBS、PDF 几何和原始 JSON 不变。真实 267 块开头/结尾逐块校验见 `tests/v2-prefix-ownership.test.mjs`；现场根因和修复说明见 WP18 CM6 逻辑块前缀防线（Git `0174efb`）。**不自动覆盖现有已编辑 SQL**：事故库恢复必须先有独立备份、全书严格匹配单次偏移、再以带旧值条件的 `md-commit` 恢复受损正文；不重建逻辑表，不改 PBS。
- **WP17 · V1 行号操作 + PDF 原生文字层提取 [已发布旧实现；行删除/文本归属待按 3.1 改造]**：仅当前 CM6 焦点逻辑块的行号显示 V1 Frame 原 `createMdLineGutter` 真实按钮及「删除当前行」菜单，其他行号为普通数字；复用 V1 `frame/md-line-gutter.js` 的逐字节原件及原样按钮 CSS，经 V2 适配 `onDelete(logical_id)`。**已发布旧模型（非新目标）**：一个源码正文行就是一条有稳定 `logical_id/PBS` 的 SQL 行，直接删掉结构行会破坏 PDF/AG 关系；「删除当前行」在 V2 **只清空该行 `md_block`，保留空行和逻辑块/PBS**，使用原生 CM6 撤销/重做、旧值乐观 `md-commit`，不能悄悄删除物理 SQL 行。PDF 仍由 V1 `mountLabOcrPdf` 的 `getTextContent()` / `pdfTextInBox` / `onExtractText` 控制「提取文本」按钮可用性：无原 PDF 文字层或目标 bbox 内无字则禁用，绝不借用 OCR 或 MD；有文字时仅把**当前高亮逻辑块**的原生文本层文字（规范成一条正文行）插入唯一 CM6 的该块光标位置，整文档位置重映射保持所有虚拟 LF 不进 SQL、PBS 不变；状态只走全局顶栏，支持 Undo/Redo 与 SQL 差量。详见 WP17 V1 行号和 PDF 原文（Git `30318ef`）。
- **WP16 · PDF 虚线跟随当前 MD Block [已实现；待实机验收]**：V1 PDF 组件 `sourceEmpty` 是旧版空来源标签，但 V2 目前用加载时的 `md_block` 空值填充它，**不能代表当前 CM6 已恢复的 HTML 是否有内容**。旧版 PDF-map 把加载时的 `md_block` 空值缓存到 `sourceEmpty`，WP15 通过 CM6 恢复内容或 Undo/Redo 时，PDF 覆盖框及标签因此仍可能错误显示虚线。V2 仅在适配层复用 V1 公共 `setEmptyMdBlocks()`，在 CM6 load/edit/structure/saved 时同步当前 `md_block` 的空块 ID，V2 CSS 对 `sourceEmpty=true` 且 `mdEmpty=false` 的块显示实线，**不改写已加载的 PDF-map 标记；真正原始 OCR 仍保存在只读基础表**。容器 `table` 的 s0 虽无独立文本，但只要同 PBS 父组的 s1+ 中存在非空正文，整个容器为实线；真正空白的逻辑子块仍保持虚线。全程不改 SQL、MinerU 原文、PBS、PDF 坐标或 V1 公共源码。详见 WP16 虚线同步修复（Git `4caf8be`）。
- **WP15 · 真实跨页表格恢复 [已实现，待 iPad 实机验收]**：MinerU 可能在 `para_blocks` 中将次页表格 caption/body/footnote 清成 `lines_deleted:true`，同时把次页表体合并到前页。V2 仍从最终 `para_blocks` 建立唯一逻辑 ID/PBS/类型/原始路径，但对**同原始文件、同页、同类型、同 index、同 bbox** 能唯一匹配的 `preproc_blocks` 表格，改用其物理页原文来初始化 `md_block`；对明确的跨页重复脚注按严格原文一致和连续表头证据归位，根 `table` 仍允许为空。真实 22 页样本的 p4b0s1/s2/s3 分别恢复 `Table 1 (continued)`、`<table>...</table>`、Notes，p3 的合并表体分成当前页片段，不更改逻辑行数（267）、两张表/PBS 或原始 JSON。**已有编辑的数据库不自动重建**：在 SQL 组使用「恢复跨页表格正文（不重建）」，后端只读预览逐一核对旧 `md_block` 必须等于原 para 导入文本，跳过已人工编辑块；用户第二次确认后经唯一 CM6 历史一次应用、Undo/Redo 和原有 `md-commit` 旧值事务保存。`Raw Block` 仍真实显示 `para_blocks` 原始子元素（可能为空），预处理来源属于不可变 `mineru_base` 的同页 `preproc_blocks`，不得伪造为 para 原文。无匹配或有歧义的来源拒绝猜测，详见 WP15 真实表格恢复（Git `3b3b3c5`）。
- **WP09 初始化现状**：仅取最终 `para_blocks` 作为逻辑来源，不把前处理和丢弃块当正文；每个顶层 para 为 s0 原始父块，原始 `blocks[]` 内每个 caption/body/footnote 等直系元素生成独立 s1+ 子行。真实 22 页样本为 539 个原始基础块 / 224 个 para 根 + 43 个直系子元素 = **267 条逻辑行**。Raw Block 只读外联该元素自身 span 的 `content/html/image_path` 与原有行结构，Raw Block 保留原样不生成 Markdown 标题/围栏/媒体标记、不合并不同类型；原始 JSON 字节归档于基础表 `blockid=0`。新书初始化产生新结构；同源非空旧库不会自动覆盖，仅在导航下拉点击 SQL 组标题，弹窗提供「导入基础表」、「重建逻辑表（覆盖编辑）」、「仅整理正文断行（不重建）」三个明确不同的操作；危险重建需二次确认，AG 顶栏不放数据操作按钮。
- **当前窗口**：框架原导航下拉 `SQL` 组展示 SQLite `sqlite_master` 中真实两表。AG 基础表仍每次从 SQL 读取 120 行分页；**AG 逻辑表取消翻页，完整加载当前逻辑表供视图过滤**，默认按 CM6/Markdown/PDF 当前焦点逻辑块的 **PBS `p` 值**只显示同一逻辑页，AG 工具栏最左端「全部」checkbox 勾选时显示全部逻辑块，取消勾选恢复当前焦点 `p`。这里的 `p` 是逻辑归属页，不是跨页块的原始 PDF 物理页；过滤不修改 SQL，列由数据库元数据提供，横向虚拟化不等于字段缺失。**逻辑表 AG 显示列序以 `PBS`（左固定、当前可见文本最适宽度、可拖动列宽、不可排序）、`Type`（V1 列值复选、当前可见文本最适宽度、可拖动列宽、不可排序）、`MD Block`（`md_block`）开头**；其余物理字段全部保留在后，并附只读外联字段 `Raw Block`（基础表 `block_json` + `raw_path`），基础表列序不变。源码窗为**唯一可编辑 CM6 文档**。已发布 WP23C 仍采用旧虚拟补尾/单块单行限制，现已废止为目标规则；新正文归属、真实空行及事务依第 3.1 节，待实现。现有 850ms 空闲 SQL 增量写回、旧值冲突保护与统一 Undo/Redo 须保留。Markdown 预览由真实 V1 渲染器投影当前 CM6 文档。AG↔CM6↔MD↔PDF 同步高亮定位和结构；PDF 原始几何只读，但 PBS 拖动关系可编辑。
- **V1 PDF 现状**：直接复用 V1 `lab-ocr` 的 `mountLabOcrPdf` 和 `layoutPbsLabels` 原版动态多轨、引线、手势与 PDF.js。三窗时预览下拉可选 PDF/Markdown；四窗切分时同一个 PDFViewer 和工具栏 DOM 移入独立面板，恢复也不重新建立 PDF 实例。原始 PDF 位置只取基础表的真实 bbox，失配/多来源/无 PDF 时不伪造覆盖框。
- **PBS 三列现状**：`scripts/v2_pdf_projection.py` 从持久化 `p、b、s` 生成 `p0b0s0` 等两层标签，禁止孙块，不从 `logical_order` 全页重编号。WP07 复用 V1 PDF 拖动可调整根块组前后顺序、归入为子块、调整同组子块前后顺序（含 V1 支持的相邻跨页归入）；**插槽处及其后所有同级编号统一顺延，不跳过空号**；结构经 CM6 内存事务、AG/PDF 即时显示和空闲 SQL 增量更新。**手工拆分子块、任意脱离父组操作仍未开放；WP10 已开放 CM6 正文编辑**。

## 3. PDF 逻辑块 → MD Line（2026-11-24 用户最新批准）

### 3.1 现行架构与行为 [已实现；实机按功能验收]

**实施进度**：WP25A–G 已完成；实机反馈发现 WP25B 对旧人工 ID 的整本只读门禁错误，WP25H 纠偏：已有 ID 保留并可正常编辑，禁止新增/删除不等于禁止编辑。 公共行索引接入 CM6、PDF 操作及 AG 行级标题预设；发布身份以统一 manifest 为准。详见 WP25G 集成证据（Git `d261525`）。

**WP25I UI 纠偏**：WP25D 在 CM6 gutter 更新时将新正文与旧外部逻辑区间混用，导致行号插件崩溃；WP25F 擅自套用通用 MD Line 列布局。恢复既定标题列序、原行号样式与焦点行按钮。行号组件只能读取同一 CM6 EditorState 的正文和 structureField；验收须包含真实键盘输入、Enter、Undo/Redo、重开及实际行号菜单，同时捕获 CM6 console 插件异常。见 WP25I 故障与验收（Git `65e4a79`）。

本节取代 WP08/WP13/WP14/WP18/WP23C 的虚拟 LF、单块单行和旧编辑限制，也取代 WP23G 的显式分割、人工 logical_id 库存增删，以及 WP23H 的块级有效 Type 与同一单元格堆叠标题。已验收的历史代码和 Git 证据不删除，不再作为新构建目标。WP24 保留为恢复基线；运行身份必须核对统一 manifest，不因文档更新改变运行行为。

**A. 两表不变、行级公共投影**

- `mineru_base` 保留不可变的原始 MinerU/PDF 证据；`logical_block` 保留原始块对应的稳定 `logical_id`、两层 PBS、持久化来源类型及完整 `md_block`。CM6 是唯一会话可编辑正文，SQL 是唯一持久化正文。
- `MD Line View` 是从唯一 CM6 正文、现有逻辑块边界和来源信息派生的通用内存行索引；不新增物理表、SQL VIEW、第二个 EditorState、专用标题行集或持久化行号。所有行级业务使用这一公共投影，不分别计算 PBS/行号。
- 每个真实 LF 终结一个合法 MD Line，包括长度为零的空行。逻辑块的全部真实字符（含 LF）必须有且仅有一个归属；块间空行属于前块。CM6 自动折行不是新 MD Line。最终 LF 后 CM6 的 EOF 光标位置不是额外持久化行；它只是在已有正文末端可编辑的位置，输入产生的真实内容按末块归属并维护真实 LF。
- 块内行偏移从 0 开始，物理源码行号从 1 开始，按 CM6 当前文档计算。行偏移和行号会随编辑/归组变化，不能充当稳定持久化身份；行定位使用当前文档版本 + logical_id + line_offset，跨修订必须重新解析或拒绝过期定位。

| 公共行字段（WP25A 已验证接口） | 含义 |
| --- | --- |
| logical_id / base_blockid | 所属稳定逻辑块 ID 与原始基础块 ID |
| pbs（p/b/s） | 当前所属逻辑块的两层编号；随块归组/排序而变 |
| line_offset | 块内第几条真实硬回车行，0-based |
| source_line | CM6 当前物理行号，1-based（非视觉折行） |
| from / to | CM6 UTF-16 半开区间，包含该行真实 LF；可另计算 textTo 指向 LF 前 |
| md_line | 行正文（不含行末 LF）；空行是空字符串，重组时 LF 不得丢失 |
| block_type | 继承所属逻辑块的持久化 Type，空行亦继承，不随 Markdown 内容改变 |
| line_type / title_level | 当前独立派生 title/text/blank 与标题层级（非标题为 null）；后续元素属性逐步扩展，不改写 Block Type |

例：块 `p1b3s0` 的 `md_block = "A\n\n## B\n\n"` 从 CM6 第 21 行开始，产生偏移 0/1/2/3、物理行 21/22/23/24，内容依次 A、空、## B、空。四行继承相同 Block Type，只有第三行的 Line Type 为 title。下一块从第 25 行开始。按逻辑顺序及行偏移拼回所有 md_line + 原 LF，必须与 CM6 全文及各 SQL md_block 精确相等。

**B. 行级编辑与归属**

- CM6 行号菜单、源码编辑、PDF 文本插入/替换、业务审阅改写均以真实 MD 行为操作目标，不把整块正文当成一行；普通字符输入、删除、Enter、粘贴仍由原生 CM6 事务完成。行级 API 不绕开 CM6。
- 新增行继承上一行的 logical_id、PBS 和 Block Type；例如在 A 块最后一个空行按 Enter，新行仍属 A，后续 B 原有行不换归属。行首、块交界、EOF 和多行粘贴必须按实际事务的旧行及新增行区分；文档开头没有上一行时继承首块。非换行字符编辑原有行时保持该行既有归属，不能把下一块首行挪给前块。验收用真实 LF/UTF-16 边界，不用光标位置猜测。
- 删除或编辑行不得删除逻辑 ID，也不改其他块的 PBS。清空块时保留有归属的真实空行。跨块范围操作不得静默吞并原有块或把剩余文字错误归属；WP25C 先验证无歧义的逐块行删除/替换，不能确定归属时整笔拒绝并保留正文，未经专项确认不开放隐式跨块合并。
- 取消显式 PBS 分割：撤下 WP23G 的「在此分割逻辑块」菜单及公开操作，禁止普通行编辑或业务 View 生成任何新逻辑块 ID、人工子块或库存增删。旧已存在的人工逻辑 ID 不得静默删除/合并；识别并保留，正常参与正文编辑与既有块归组，所有写回必须保持原逻辑 ID 集合。是否按 WP24 已有明确初始化入口重建该书由用户决定。无新建人工块功能；原始 MinerU 初始化仍可创建原生根与直系子块。
- 保留 WP23D/E/F 的真实 LF 与归组规则：独立组末至少一个真实空行，组内相邻子块至少一个真实 LF；新归组消除新形成的子块间多余空行，保留块内及既有相邻边界的人工空行。空行维护必须在同一实际 CM6 历史事务完成，不在加载/保存或渲染时偷偷补删。PBS 归组、排序仍以逻辑块为单位，保留原有 V1 PDF 手势和两层规则，禁止孙块。
- 编辑单位是行，持久化单位仍为块。只对受影响的 MD Block 重组写回，保留 WP18 严格全文/各块重组校验、旧值 CAS、原子事务及失败保留内存。原生 CM6 Undo/Redo 同时恢复正文、真实 LF、逻辑区间及派生行索引；不增加平行历史或仅为行号变动写入 SQL。PDF 原始页号/bbox 及来源始终不变。

**C. 行级 View 和多窗定位**

- 同一 AG Grid 保留原逻辑块审阅（PBS、Type、MD Block），并增加通用 MD Line View；行级列建议为 MD Line、PBS、块内偏移、源码行号、Block Type、Line Type。字段/列序经航点验收，不改变已验证的块审阅列契约。
- 标题 View 的前三列严格为 MD Line、源码行号（source_line）、PBS（2026-11-24 用户最新明确约定，WP25J）；Level、Type 及其余字段随后，保留现有样式和相对顺序；标题预设必须明确取消继承自逻辑块视图的固定列状态（pinned:null），实际渲染表头从左到右为上述顺序；块视图的 PBS 左固定不变。验收须检查 AG ColumnState 的 pinned 与实际 DOM 表头顺序，而非仅检查 columnDefs；共用行集不等于共用列布局。标题 View 用同一 MD Line 行集的原生 Line Type=title 多值筛选，不把普通 text 块内所有行升级为 title；同一块含多标题时显示为各自的 AG 行，复用 V1 原着色、全局基础字号和 AG 原生表头过滤。围栏内 # 不误判；添加/删除标题及时进出筛选。LaTeX、注释、非法断行、媒体已按下列各节实施，HTML 表格待实施；多行元素/跨行关联使用公共行范围，不假定每个元素必然只占一行，也不另建可写文档。
- AG/CM6/MD 预览以实际 source_line 或经公共索引校验的行范围定位；PDF 仍定位原逻辑块覆盖框。PDF 点块默认定位所属首行（保留既有聚焦规则），CM6 同一块内换行应更新行级 AG/Markdown 焦点而不重绘/改变 PDF 原始框。阅读滚动不等于显式焦点。逻辑页码范围继续通过 PBS 派生，排序或拖动后行号即时重算。

**D. 数据兼容与发布边界**

- WP24 已获准不迁移旧编辑、通过 SQL 组显式初始化；该授权不等于后续自动清理任意书籍。新目标优先复用 v3 真实 LF、两表和现有 API，不要求变更 SQLite schema 或重新初始化已兼容的书籍。旧人工块本身并非不兼容状态，不得因此将整本书锁为只读；仅对真正不兼容或库存增删的请求执行安全拒绝；不未经确认重建、迁移或删除。恢复仍使用明确授权的备份/初始化路径。
- **WP25H 编辑验收门禁**：涉及编辑权限、历史数据兼容或正文事务的改动，必须在真实已保存书籍的隔离副本及可复现历史库存夹具上，通过实际浏览器键盘输入、CM6 文本变化、SQLite 局部保存、撤销重做和重开验证；不能只验证空白初始化、干净夹具或直接 dispatch。原书只读复制，不自动初始化。
- WP23G 库存变更协议已退役；旧缓存客户端的创建/删除请求须安全拒绝，不能只隐藏按钮。旧有效块 Type 与标题堆叠仅在行级替代通过后移除，不以删测试代替验收。当前兼容旧未标记库的既有安全门禁继续有效。

### 3.2 公共 MD Line API 与回归边界

源码行号按钮菜单显示当前 CM6 主选区物理起止行及行数（选区结束恰在下一行行首时不计该行；无选区为当前行）。「引用>+」「引用>-」分别给选中真实 MD 行行首添加或仅移除一个 `>`，无前缀则减法跳过。通过同一快照的公共 MD Line refs 和一次原生 CM6 事务，保留稳定 logical_id/PBS、Undo/Redo 与 CAS；引用结构性空行时仍由既有原生事务补足必要组尾 LF；EOF 虚拟光标行不参与编辑。旧非真实 LF 库仅显示选区范围，引用操作不可用。

模块 `ui/v2-md-line-index.js`；唯一入口 `createMdLineIndex(doc, intervals)`。输入必须来自同一修订的既有 `v2SourcePort.getDoc()`（CM6 Text）及 `getIntervals()`（owned-LF 格式），不创建第二个 EditorState，不另存正文或增加 SQL 表。调用方须在正文或结构修订后重新生成索引，且只用最新索引解析定位。返回值、行、块行数组及引用均只读；内部 Map 不暴露。

| 接口 | 返回与边界 |
| --- | --- |
| rows | 按当前 CM6 物理行序排列的冻结行数组，包含真实空行 |
| atSourceLine(n) | 1-based 物理行号 → 行；越界、EOF 额外光标行返回 null |
| forBlock(id) | 稳定 logical_id → 所属真实行的只读数组；不存在返回空数组 |
| atBlockLine(id,offset) | 块内 0-based 行偏移 → 同一行对象；越界返回 null |
| atOffset(pos) | UTF-16 字符位置 → 行；LF 属于该行，EOF/非法位置返回 null |
| makeRef(n) | 当前索引有效行 → 冻结引用 {revision,logical_id,line_offset}，无效返回 null |
| resolve(ref) | 同一快照引用 → 行；其他快照、旧修订或不存在的行返回 null |
| revision | 索引独有、不透明的内存令牌，不可作为持久化/跨进程 ID |
| eofOwner | 最后真实块的 logical_id，空文档为 null；不制造额外 MD 行 |

每行字段：logical_id、base_blockid、pbs、p/b/s、line_offset、source_line、from/to（UTF-16 半开区间，包含真实 LF）、textTo（LF 前）、md_line（不含 LF）、block_type（持久化继承类型）、type（原始元素类型，等于 block_type）、line_type（title/text/blank）、title_level（非标题 null）。标题识别复用现有 V1 ATX 规则及 WP23H 的跨块围栏排除；不将有标题的整个块改为 title。其他 View 的派生属性依各自适配器。空行文字完全保留；行偏移和物理行号不是持久化身份。CM6 自动视觉折行不增加 MD Line。

输入校验：全量逻辑区间连续无重叠；稳定 ID、顺序、PBS 组及编号合法唯一；拒绝任何 groupEndPad（含 0）、不完整尾部、缺真实 LF、跨行切割及不合法输入。组末至少两个 LF、组内至少一个 LF。空文档允许空索引。所有真实 LF 必须存在，绝不补删。每行按原序拼接 md_line + LF 与完整正文及每块 SQL md_block 一致。索引是单次修订只读快照，不负责订阅、编辑、缓存失效、SQL 写回或新行归属；CM6/AG/PDF/MD 通过正式调用接入。

直接测试：`node tests/v2-md-line-index.test.mjs`、`node tests/v2-md-line-index.fixture.test.mjs`；真实工作台测试 `tests/v2-owned-edit.browser.test.mjs` 按受影响模式运行 Chromium/WebKit，核对编辑、定位、Undo/Redo、SQLite CAS 和重开。任何新 View 复用当前修订的公共行索引与唯一正文，不另立行集权威。

### 3.2 · WP32 MDLine 原始类型继承（增补）

MDLine 的 type 直接继承逻辑行 block_type，即初始化时对应的 MinerU 原始元素 type；子元素分别继承自身类型，不用共享 base_blockid 的父类型覆盖。空行仍保留物理归属及原始 type，line_type 与 title_level 保持原来的实时 Markdown 派生语义，不因标题修订或类型继承互相覆盖。此处不增加分类器、不改正文或持久化字段、不增加实体表。

既有授权只读 GET /labs/lab-ocr-v2/api/mineru-base/markdown 的 v2-logical-md/v3 响应增补 mdLines 数组，按实际物理行顺序，每项提供 source_line、logical_id、base_blockid、line_offset、from、to、textTo、type；坐标与当前 CM6 公共行索引一致（UTF-16 半开区间，包含真实 LF，textTo 为 LF 前）。原 markdown、sha256、rowCount、segments 及版本不变；v2 旧虚拟换行格式不提供该字段。下游以 mdLines 的 type 为上游继承属性，不另写分类器；手动插入正文中的 HTML/图片不会自动改变原始块 type。WP07F2B 将保存态 mdLines 投影接入与 CM6 完全相同的 V2 公共行索引：在既有字段上增加 pbs、p/b/s、level（零级为空字符串）、line_type、title_level（非标题为 null），以及绑定同一正文摘要和全部属性的 mdlineSha256（canonical JSON SHA-256）；旧 type 仍为逻辑块元素类型，不混淆为行语法类型。非空有效 type、真实 LF 及所有行归属由该索引校验；无独立分类器或物理表。后端通过本州只读 Node 适配器复用已安装的 CM6/Markdown 模块，运行时失败拒绝快照，不生成默认属性。

验收：直接索引 14 行、Python Markdown 往返 6/6、真实隔离 SQLite 新书491行/已编辑497行，以及 Chromium/WebKit 的 CM6 索引与公开 mdLines 全字段逐行一致；涵盖 table_caption、table_body、table_footnote、image_body、原始标题及空行、UTF-16 和原文无损。原用户库未主动写入，物理 iPad 未实机验证。

### 3.2 · WP11A 标题章节定界（Main 行为迁入）

- 仅在真实 LF 标题 View 的既有前五列（MD Line、源码行号、PBS、Level、Type）之后增加「章节」checkbox 与「章节文件」。原共同 MD Line 全集、原生 Type 筛选和分页行为不变；以全文标题顺序计算章节归属，不因当前页或 AG 筛选/排序改变。默认每标题独立成章，首项固定，取消后归属上一勾选标题。文件名复用 Main chapterAssignments/chapterStartFormat 算法及 .cmd.chapter.md 后缀；标题栏起始编号默认 000、保留前导零，当前书籍会话有效，不自动创建文件。
- WP11E：退役 CMD 章节指令写入；同一个 CM6 EditorState 的独立 chapter StateField/StateEffect 持有章节决策，原生历史统一撤销重做。保存块内当前有效标题的取消勾选偏移（按 logical_id 分组的升序唯一整数数组 JSON，默认 []；首标题仍独立），不以全局行号/PBS 为身份。普通正文修改映射存活标题锚点；明确删除或无法定位时取消对应决策，移动逻辑块使用稳定 ID 与原标题校验。checkbox 不修改 Doc、正文行数、PBS 或正文焦点；标题 View 和文件名实时从同一公共 MDLine 与该字段派生。
- 兼容已存在十列真实 LF 库：读取时只识别原先确实生效的同块相邻指令，逐章验证迁移前后导出文件名/正文完全相等，然后在 CM6 内存初始化为独立状态及干净正文，保留原 SQL 快照作为未确认基线；850ms 空闲短租约下在同一现有 md-commit 或 structure-commit 事务增列、CAS 正文/结构/章节差量并校验当前全局标题索引。普通非有效指令和 HTML 注释不删；不重建库，不增表，不改基础表。十列无指令库不在只读加载时写盘，首次新版 owned-LF 保存增列；未知 Schema/外部迁移依赖拒绝。旧写协议不可修改已升级库，旧页面须先保全草稿再刷新。GET markdown 对已升级库返回 chapterStateSchema=1 与 chapterStates，GET revision 包含实际持久化状态；完整基线/恢复副本及丢回执核验包含章节字段。导出从同一已保存状态派生，旧未迁移库只读兼容原解析。用户实际书籍不由构建脚本修改；上线后打开按上述受控保存路径迁移。
- WP11B 的 850ms 内存标定、CAS 和原生历史延续；WP09D4 的自由正文编辑机制保持不变。

- WP11C2 标题定界视口：章节 checkbox 是标定事务而非跨窗导航，不发布旧光标伪点击。同一标题 View 与范围内的更新（含租约回读/保存、起始编号调整）使用公共 AG setRows(rows,{preserveViewport:true}) 保留原生视口，不按旧焦点滚动；真正的跨窗定位、切换范围保持原行为。标题投影行点击须解析为当前 MD Line 才能通过原快照校验；其他 View 保持原数据刷新策略。长列表实际滚动回归见 tests/v2-chapter-viewport.browser.test.mjs。

- WP11D：真实 LF 正文已加载时，原导航下拉新增「章节」组，点击组头或「章节文件」项打开弹窗（不切换编辑文档），列出当前标题 View 的全部独立章节文件及「导出章节文件」按钮。导出以完成空闲保存的当前 CM6 源码 SHA 与全篇章节边界摘要核对已保存 SQL 快照，在后端复用同一 MD Line/章节投影切分；前文归首章，新库按章节状态切分纯正文；未迁移十列旧库只读剔除原有效标定注释，保留其余 LF/正文。WP09D5：POST chapter-export 仅需 F02 Cookie、Origin、授权目录及目录写入探测，不申请/续租/释放正文租约。以稳定书籍目录 inode 的非阻塞 flock 序列化同书导出（并发返回 409），锁内读取一致 SQL 只读快照并核对正文/章节摘要，保留原有暂存、清单及替换流程；导出期间其他会话仍可保存 SQL，输出对应已核验快照。原表、原正文、原媒体不写入。输出为工作目录下 chapters/*.cmd.chapter.md 与 chapters/media/；复制全部非隐藏普通本地媒体（含未引用文件，保留子目录），仅输出中将本地相对引用及已有下载文件的远程引用规范成 media/ 路径，支持 Markdown、角括号、Obsidian 嵌入、HTML img 及裸图片行。未下载/缺失的媒体须先在媒体 View 处理，导出不发远程下载请求。受管理的输出清单记录正文和媒体哈希；无清单、人工修改、额外文件或符号链接拒绝覆盖；完整暂存后替换。未生成虚拟章节编辑窗口，不增表。

- WP08E 大 PDF：恢复 PDF.js 原生 URL 加载，F02 授权的标准 HTTP 200/206/416 原始字节服务保持不变；禁用流式预取、原生 rangeChunkSize 1 MiB，不再使用自研 PDFDataRangeTransport、批量读取协议或客户端调度器。保留官方加载任务进度/销毁、原版页树校验及渲染。真实原件的内部结构可能要求读取接近全书，不能承诺所有文档首页固定字节预算；傅科摆尤其如此。原件、SQLite、界面、覆盖框及 WP08D 独立映射加载不变。旧批量请求明确拒绝并提示刷新。
- WP08G：F02 授权原件 HEAD prepare 自动生成私有优化缓存（8–512 MiB、128 页以上扁平页树、无签名/表单/结构树及页注释；QPDF 16 页分组，页字典、资源和原始流摘要逐页验证），源 SHA-256 和原件 stat 版本、候选 SHA-256/文件身份绑定；缓存位于 V2 独立运行目录，4 GiB 上限、不自动删除现有副本。准备后标准 Range URL 固定版本及缓存键，拒绝失效缓存或变化原件；不适用时固定原件版本。优化副本使用官方 512 KiB Range，原件沿用 WP08E。映射仍来自原件和原 SQLite，绝不将副本放进书籍目录。运行工具由独立环境提供（pikepdf==10.18.4，默认 ~/.cache/ocr2md/lab-ocr-v2/pdf-tools-v1/bin/python，可通过 OCR2MD_V2_PDF_PYTHON 配置；缓存通过 OCR2MD_V2_PDF_CACHE 配置）；工具不可用时原件回退。
- WP08H：PDF URL version 为原件内容 SHA-256；stat 五元组仅作为 128 项摘要 LRU 的失效提示，首次或属性变化时重新读字节，前后 stat 校验；旧 WP08G stat 键缓存仅经原件及候选 SHA 核验后绑定新内容键。候选元数据变化不换内容身份，损坏或旧内容请求仍拒绝。PDF 窗感知 409 后最多独立重开一次，恢复当前页及缩放；同一内容保留原映射，检测到原件内容变化则停用旧映射，不刷新 CM6/SQL；仍失败提供原有手动重试。官方 Range 和 F02 不变。旧前端 stat URL 需刷新至新版。
- WP08D：PDF 原文与授权只读 pdf-map 并行加载，映射加载独立状态、60 秒单次时限及一次瞬态重试，失败显示具体原因并可单独重试；不重新加载原文。只有页数、来源和当前 CM6 逻辑身份核验通过才恢复覆盖框，重放最近有效显式焦点。切换工作区取消旧请求，过期回执不应用；不增表、不重写原始 PDF、SQL 或正文。

### 3.2a 注释匹配 View（WP26）
- WP26A 已通过隔离验收：复用 V1 bf32515 识别与配对算法、双端表格、注号排序、页范围、原生表头筛选及当前修订端点定位。默认全文；无新 SQL 业务表或独立正文，不改变标题 View。详见 WP26A（Git `335fbad`）。
- WP26B 已通过隔离验收：V1 格式选择与匹配状态下拉，规则和人工决定仅当前会话有效，不写正文或额外表；标准脚注状态按当前正文派生。详见 WP26B（Git `76dcd88`）。WP26C 已通过隔离验收：复用 V1 安全脚注转换计划，经唯一 CM6 replaceMdLines 原生行事务写回，保留真实 LF、原始块、PBS、旧值 CAS、Undo/Redo；同一行多注引合并规划，冲突拒绝并显示失败原因，已保存的标准脚注可重开识别。详见 WP26C（Git `cb7c022`）。V1 独立审阅/规则表不得照搬进 V2；持久化审阅元数据另行确定，不擅自新增实体表或修改原始表。

- WP10A 连续注文：注释匹配 → 功能 → 拆分连续注文，扫描显式注释/尾注标题下各小节；连续 1..N 唯一有序路径（允许跨原始行），重复候选或正文同名章节注引下限缺号时标为待核实。只预览，按组人工确认，替换编号前的水平分隔为硬回车（无空格的数字句点补空格），其余正文保留；复用唯一 CM6 replaceMdLines 的 allowMultiline，一次 Undo/Redo、原 logical_id/PBS、CAS。V2 注引格式新增精确单独的 LaTeX 数字上标 `$^{7}$`，不放行外层代码/公式/链接。不增加物理表。章重号与尾注章映射仍需后续独立处理，不据下限自动配对。

### 3.2b LaTeX View（WP27）
- 复用 V1 bf32515 的 latex-index、latex-view、latex-scan、KaTeX 及原 PDF.js 公式截图接口；列序严格为源码、渲染、类型、预览、截图、PBS、行号、来源、错误 / 边界、定界。默认全文、134px 行高、原生过滤；退出恢复原视图行高、范围和列布局。
- 唯一 CM6 公共 MD Line 派生公式；原始 Span 通过 base_blockid + raw_path 取证，使用物理页和真实 bbox，不以 PBS 猜测原始位置。仅 OCR / 仅 MD / 已匹配 / 已修订 / 有歧义保留 V1 判断。真实 MD 行及范围按当前修订验证；不新增实体表、独立正文或公式编辑状态。
- 公式审阅为只读，正文修订在 CM6 进行；即时更新公式与渲染状态；V1 中间色高亮全部公式，选中不重复填色；WP27B 恢复 V1 原生行内公式定界与预览：新初始化按 typed inline_equation Span 生成 `$...$`；已存在的正文不自动覆盖，在 LaTeX 功能菜单显式补全经完整原始段落证据核对的行，通过唯一 CM6 事务保存，可撤销；人工修改或证据不明确的段落跳过。详见 WP27（Git `d170db8`） 与 WP27B（Git `6a99dcd`）。

### 3.2c 断块 View（WP28）
- 复用 V1 bf32515 的 block-break-view、block-break-merge、block-break-review-cell，列序为逻辑块 PBS、接续预览 A/B、审阅、前块、后块、前行、后行、类型、前文末尾、后文开头、检测依据（原固定列、92px 行高、默认全文及原生筛选）。切出恢复现有 View。
- 由同一修订的公共 MD Line 派生同组相邻正文块疑似断词/续接；不跨独立父块、不跨非正文或空块屏障。A/B 当前行引用与全文证据核对，源码字符着色、原始物理 PDF 覆盖框双端定位。MD 预览保留 V1 普通定位，不另建界面。
- 审阅待定/断块合并/忽略；合并只接受 V1 安全条件（物理行相邻、后块单非空正文行），现有 CM6 replaceMdLines 原生事务使 A 承接正文、B 清空并保留真实 LF 与 ID/PBS，局部 SQL CAS 保存、Undo/Redo。原始坐标不变，空块原有虚线。未增加第三张表；人工忽略和已合并审阅回执仅当前会话，刷新重新派生未合并候选，合并正文长期保存。详见 WP28（Git `bca579a`）。

### 3.2d 媒体 View（WP29）
- **WP31B**：列序预览、引用、来源、源码行号、PBS、操作、其他列。未引用本地媒体点击使用 AG 原生单行选中，蓝色区别于有正文定位的橙色；不改变源码/预览/PDF 焦点。功能 → 插入所选媒体：选中本地图片后用现有 CM6 普通文本事务在源码光标处插入图片引用（已有引用的媒体保留点击前光标）；验证当前书籍/文档修订，跨块门禁及原 SQL 自动保存不变，Undo/Redo 不删除文件。
- AG 与 Markdown 本地图片统一 `mediaFileUrl` 授权资源地址；本地临时加载失败最多重试两次，不销毁缩略图或改写正文，旧请求不得覆盖新路径。AG 行显式定位在预览图片尺寸变化时保持目标物理行，真实滚动手势解除锚点；保持现有 AG 原生焦点及列序。
- **WP29E（图片格式与列序）**：`image_body` / `image` / `chart_body` 初始化统一输出标准 Markdown `![](<URL>)`；采用裸远端链接时补齐图片语法，已有标准定界符保留。历史裸路径只在用户明确点击「功能 → 规范化图片链接」时，经同一 CM6 行事务修正、支持 Undo/Redo/CAS；不得打开书籍时自动修改。保留独立图表行的预览映射。媒体 View 原 WP29E 列序为预览、来源、源码行号、PBS、操作、其他列（WP31B 调整为预览、引用、来源、源码行号、PBS、操作、其他列）；不固定左右列，防止 AG 改变列序。详见 WP29E（Git `7d77473`）。
- **WP29D（公共 AG 焦点）**：定位仅调用 AG 原生单行选中 API，禁用其独立点击选择和选择框，由现有多窗焦点事件统一控制；保留橙色高亮。不得在纯焦点变化时重设 rowClassRules、redrawRows、rowData 或列定义。页范围变化或真实数据变更仍走原有数据投影。真实书籍双浏览器 DOM 身份回归见 WP29D（Git `a850dc3`）。
- **WP29C**：兼容 MinerU `chart_body` 的独立裸图片 URL 及采用后的独立 `media/` 本地路径；媒体扫描与 Markdown 预览使用同一 V2 行解析规则，保持物理行号、稳定逻辑 ID、PBS 与原始 PDF 定位。预览采用独立行映射，不改原文；正文仅显式替换 URL。实际书籍 11 张图片隔离副本 Chromium/WebKit 完整回归通过。见 WP29C（Git `558c41a`）。
- **WP29B**：Markdown 预览优先使用当前已授权书籍中已经完整下载的 MinerU 图片，即使 CM6 引用仍为远端 URL；只读复用 media-status / media-file，未下载或查询失败则保留远端 URL。替换引用仍需显式操作，不改正文、两表或 AG 列布局。Chromium/WebKit 完整媒体工作台回归通过；见 WP29B（Git `8483614`）。
- 复用 V1 bf32515 的 media-view、media-module 与 v6_media 字节服务；列定义按 WP29E 顺序、78px 行高、默认全文、原生多选过滤。功能菜单包括下载并替换全部、规范化图片链接、刷新媒体清单；切换回其它 View 恢复行高与既有布局。
- 清单从唯一 CM6 正文的公共 MD Line 与当前书籍 media/ 文件动态派生；链接按当前源码偏移及旧值核验，多引用同一 URL 统一替换，保留已有 Markdown 定界符和其它字符，历史裸链接按 WP29E 补齐图片定界；一笔 replaceMdLines 原生事务、原 SQLite CAS 保存及 Undo/Redo。未引用本地文件不制造源码位置，撤销链接不删除文件。MD 预览使用 V2 书籍授权的媒体文件 URL。
- 新增 F02 已授权工作目录下的 media-inventory/status/chunk/file API，沿用 V1 512 KiB 分块、partial 文件、校验及安全路径策略，仅下载明确允许的 MinerU CDN，不允许任意 URL 或路径；状态读取不主动建立媒体目录。无新增 SQL 表或第二正文。实际下载仅在隔离 loopback 夹具验证；真实 CDN、用户原书及 iPad 实机未执行。详见 WP29（Git `4d81b21`）。

- **WP31A 图片粘贴**：Main 原有 store_pasted_image 校验、哈希去重、原子保存至已授权书籍 media/；V2 仅适配二进制上传端点和 CM6 图片 paste 事件。原文与逻辑块结构仍匹配才使用原生文本编辑事务插入图片引用；原有编辑门禁、Undo/Redo、SQL CAS 不变。不新增表、逻辑块或编辑历史；撤销保留附件。

### 3.2e 表格 View（WP30）
- 功能 → 组织源码：选中当前表格组任一行，以父 ID 收集组内标题/正文/注释，标题及注释加一级引用，正文首行之前插入 `><!-- image -->`、`>>[! ds-html]- HTML Table`，HTML 行加二级引用。无标题允许直接从占位开始；多正文、顺序不明、非完整 HTML 或已有非目标引用拒绝，不猜测改写。已组织格式重复执行无变化。使用同一 MD Line 快照及 replaceMdLines 的显式 allowMultiline 选项，一次 CM6 历史事务，新增行仍属原正文块，空白父块及组尾 LF 保留。原 Type/PBS/逻辑身份和其他块不变。
- 复用 V1 `projectTableBlockRows`；列序：源码行号、PBS、Type、MD Line、摘要、PDF 页（0起）、BlockID、ParentID、已合并至 BlockID、Block BBox。行号与 PBS 固定左侧（保留 PBS 数值升序），MD Line 直接显示同一块第一条非空的当前 CM6 源码行，空白块留空；原摘要列保留；默认全部、58px 行高、原生 AG 多选筛选。每个逻辑 `table*` 块及其所有直接逻辑子块各一行（依据稳定 logical_id / parent_id，保留原 Type，包括 text、空白父块与空白注释块），不按 HTML 内容猜测类型。V1 投影函数在 V2 本地适配中增加可选收录谓词，默认仍保持原 V1 Type 规则。
- V2 由当前逻辑行、公共 MD Line 与已有 PDF covers 只读派生。BlockID 是稳定 logical_id，摘要优先原始 Raw Block，源码行是同一块第一条非空物理 MD Line；空白块不借用子块行，直接定位 PDF。物理 PDF 页/BBox 与逻辑 PBS p 分别独立；无证据留空。V2 无 V1 历史吸收字段，合并目标列保留空值，不新增持久化字段。
- 只读审阅，不新增 SQLite 表、不改正文或原书；有源码行时走既有四窗定位，空白块只选原 PDF/AG，不移动源码窗或 Markdown 预览。

### 3.3 PBS 结构执行细则

废止虚拟组尾 LF、单块单行与隐式整理旧正文的方案；PDF 切分恢复、原始覆盖框、两层 PBS 及原生拖放规则保持。

**用途**：修正 OCR 块识别时的张冠李戴、跨栏/跨页归属错误、既有原始块归入和重组（不再新建/分割 PBS）；**只允许“父块分组 → 子块”两层，禁止孙块、递归多层和复杂树结构**。

- **字段与身份**：逻辑表已将 `p`、`b`、`s` **作为三个整数持久化**，对外显示 `pNbMsK`。`pNbM` 为父块**分组**，不另建一条父块 SQL 行；每个实际逻辑行代表 `sK` 子块，`(p,b,s)` 在当前逻辑表唯一。`logical_id` 保留为稳定的内部行身份；AG 首列显示派生 PBS，所有十个 SQL 真实字段仍可检查。`base_blockid` 指向不变的原始基础块 ID，PDF 物理页和原始 bbox 始终来自基础表，跨页逻辑归属不改变物理覆盖框。
- **默认 `s0` 与 `s1+`**：每个 `para_blocks` 顶层基础块仍是唯一 `s0`，其原始 JSON 直系子元素分别是同组 `s1+`（table_caption/body/footnote、image_body、chart_caption/body/footnote 等）。子行可以和父行共用 `base_blockid`，但 `logical_id` 各自唯一，不能把多个原始类型的 Raw Block 合并为一个 MD Block。没有第三级。
- **插入槽位顺延（WP07 已接入 V1 手势与 SQL 事务）**：父块 `before` 在目标 `b` 腾槽（目标及后续 `b+1`），`after` 在目标 `b+1` 腾槽（后续 `b+1`）；父块带所有子块一起移动，其 `s` 和 `parent_id` 保持原关系，受顺延的父块子块同步更新 `b`。例如 `p1b3s0` 移至 `p1b4s0` **之后**：目标保持 `p1b4s0`，移动块成为 `p1b5s0`，原 `p1b5s0` 及其后所有同页父块成为 `p1b6s0` 等。旧 `p1b3` 留空不补号。子块 `before/after` 对目标 `s/s+1` 腾槽，后续同组 `s+1`；`child` 在目标 `s+1` 腾槽，归入多行父块组时按插入行数顺延后续 `s`，不产生孙块。**即使原编号有空号，也统一顺延，不因空号停止**。不在整个页上重新从零编号；只修改受影响的逻辑行。PBS 可有空号，不要求连续。
- **WP07 iPad 实机 no-op 修复**：CM6 文本顺序不变**不等于**结构没变化。旧版曾只移动 `logical_order`、PBS 保持旧编号；遇到此类已按目标排列但 `b/s` 仍颠倒的状态，拖动必须允许**只更正 PBS**，经同一 CM6 StateEffect/Undo/Redo 和空闲 SQL 差量事务写回。只有块序已符合目标且 PBS 同级顺序也正确时，重复放置才是真正无操作；不创建 CM6 历史、不标脏、不写 SQL，状态栏提示「已在目标位置」，不可报「写入失败」。回归见 `tests/v2-structure-move.test.mjs` 和 `tests/v2-mineru-base.browser.test.mjs`。
- **结构/状态职责**：`p,b,s` 管当前归属编号，`logical_id` 不变；CM6 的 StateField / StateEffect 负责内存结构、正文和同一原生 Undo/Redo；WP25 源码窗已按第 3.1 节 MD Line 行级操作，禁止无归属字符及任何编辑新增逻辑块身份。SQL 仅存最新状态，不加历史表。空闲后 `structure-commit` 使用 Frame F02 目录权限、旧值乐观冲突检查、`BEGIN IMMEDIATE` 事务、局部五列 `UPDATE`，冲突回滚、CM6 当前状态保留并警告；已保存的 Undo/Redo 也作为新的增量变更写回。
- **当前范围和起点**：只将 `para_blocks` 根及其直接子元素初始化为逻辑块；其余原始块组保留在基础表。PBS 根按原始 PDF 页顺序初始化 `p/b/s0`，原生子元素依源顺序标 `s1+`。PDF 子块优先投影自己的原始 bbox，没有可用子 bbox 再沿用原始父块 bbox。
- **WP07 验收门禁**：真实 V1 PDF 标签拖动，包括 `p1b3s0 → p1b4s0 之后` 的根块和后续 `b+1`、同组子块 `s+1`、父块带子块、缺号仍顺延、跨页原 bbox 保持原位、无孙块、AG/CM6/MD/PDF 联动、同源 CM6 Undo/Redo、SQL 延迟增量事务、冲突回滚；并单独验证 iPad-WebKit 和正文编辑不破坏 PBS。**拆分新文本子块不属于 WP07**。

## 4. 旧 SQLite 原地升级与数据边界：[WP10 已增加 9→10 列保护性迁移]

- **WP10 MD Block 物理字段与安全迁移**：十列逻辑表以 `md_block` 唯一持久化正文；`raw_path` 是原始子元素外联路径，AG 的 `Raw Block` 从基础表只读动态获取，不在 SQL 再存一份。旧九列 `markdown_text` 经来源 SHA 验证后在一个事务内升级为 `md_block` + `raw_path`，保留已有人工文本/PBS，不因刷新重建；新书初始化仅一次生成 Markdown 标题、图片、公式标记。`md-commit` 使用逐行旧/新值乐观校验保存文本，CM6 编辑/Undo/Redo 可回写，失败保留内存；原基础表不修改。
- **WP15 SQL 表格修复操作**：原 SQL 组增设「恢复跨页表格正文（不重建）」：首次点击只读预览有来源证据、未改动原 `md_block` 的候选行，第二次确认才一次性进入 CM6 历史；SQL 仅执行现有 `md-commit`，不执行 `logical-rebuild`/`structure-commit`，不修改 PBS。重建逻辑表依然是破坏性操作，本修复不需要点击它。详见 WP15 真实表格恢复（Git `3b3b3c5`）。
- **WP09 SQL 组入口（历史；WP24 已改为初始化逻辑表，见 3.1D）**：沿用原 Tom Select 导航的 SQL optgroup 标题点击事件，模态弹窗区分三个动作：`导入基础表` 使用 F02 `import`，同源非空逻辑表保留不覆盖；`重建逻辑表（覆盖编辑）` 经二次明确确认后调用 `logical-rebuild`，只在已授权资料目录事务覆盖 `logical_block`（**当前正文和 PBS 会被清除**），不修改 `mineru_base` 及原文件；`仅整理正文断行（不重建）` 经二次明确确认后使用 CM6 Undo/Redo + 增量 SQL 正文提交，不改变 PBS。原 SQL 表条目继续切换 AG 视图，AG 顶栏不新增数据操作按钮。 **其中「仅整理正文断行（不重建）」是旧版功能，按第 3.1 节退役，不能用于新架构。**

- WP05 时用户明确当时 V2 **没有任何人工编辑**，同意直接升级 PBS，不要求先建独立 WP05 门禁。已知五列、六列 `logical_block` 在来源不变及 Frame F02 授权验证后，**原地事务升级九列（WP10 再升级十列）**，保留现有文本、ID、顺序和类型，不执行整体从 MinerU 重建覆盖。
- 已修复早前“未知九列非空逻辑状态被自动重建造成内容丢失”的入口：不兼容且非空的未知逻辑表现在**拒绝覆盖**，仅已确认的五/六/九列执行可验证迁移；空逻辑表可按原规则补齐。测试见 `tests/test_v2_pbs_upgrade.py` 与 `tests/test_v2_mineru_base.py`。
- 数据读写仍要求已保存资料目录、F02 目录白名单与读写 `probe`，保护 MinerUJSON/PDF 原件、其他书籍和 Lab。活动 SQLite 日志、符号/硬链接、来源 SHA 不一致等情况下拒绝不安全迁移。
- 未验证过的未知旧 Schema 仍可能被拒绝；不能为让它看起来兼容而擅自删除重转。

## 5. 开发、验收与发布门禁

- **按联邦/州约定执行**：任务开始依次读统一根目录联邦 `AGENTS.md`、`BUILD.md`、`COMM.md`，再读本州 `AGENTS.md` 和本 README，查受影响源码、公开 API 和独立测试；先固定可回退 Git 点；在隔离夹具上实验，不以推测修补未定位故障；任何新的结构 Schema 必须有明确迁移与数据恢复测试。README 只记录当前项目契约；正常、失败、回退及违宪的构建记录以 Git commit message / Notes 追溯，不另立历史文档。
- **Frame/F02**：`ui/frame/*` 基线一致性和 Settings 保存、权限验证、两表导航；旧 `/api/v2/` 不得复活。V2 的业务 API 为 `/labs/lab-ocr-v2/api/mineru-base/{state,import,markdown,pdf-map,pdf,structure-commit,logical-rebuild}`；`structure-commit` 和 `md-commit` 均仅允许带 Frame 会话/同源来源/旧值校验的 POST 差量提交，只处理本书籍的授权数据；不新设端口、Tunnel、认证或平行文件管理器。V2 的 F03 自动更新在 CM6 结构未保存时延后执行，不依赖 iOS 的离开页面弹窗。
- **现行测试**：`python3 tests/test_v2_mineru_base.py -v`（两表、原始字节与兼容迁移）、`python3 tests/test_v2_pdf_projection.py -q`、`python3 tests/test_v2_pbs_upgrade.py -q`、**`python3 tests/test_v2_structure_commit.py -q`**；`node tests/v2-block-source.test.mjs`、`node tests/v2-block-source-fixture.test.mjs`、`node tests/v2-focus-map.test.mjs`、`node tests/v2-logical-ag-filter.test.mjs`、**`node tests/v2-structure-move.test.mjs`**、`node tests/lab-ocr-pbs-layout.test.mjs`、`node tests/v2-pdf-evidence-adapter.test.mjs`；`node tests/v2-mineru-base.browser.test.mjs`、`node tests/v2-real-markdown-preview.browser.test.mjs`、`node tests/v2-clean-frame.browser.test.mjs`、`node tests/v2-clean-frame-isolation.test.mjs`。WP08 重点手势回归可用 `V2_TEST_WP08_ONLY=1 node tests/v2-real-markdown-preview.browser.test.mjs`，保留不加标志的全量 WP07 PDF 手势测试。浏览器回归包括 Chromium 和 iPad-WebKit，重点检查真实 V1 PDF 标签拖放、CM6 源码可编辑及唯一正文归属、Undo/Redo 后 SQL 再次写入、PDFViewer 不换实例、不重复下载及原 bbox 不变；**实机 iPad Safari 仍须单独验收**；WP10 还需 `tests/test_v2_md_block.py`、`md-commit` 的冲突回滚和 Type 表头筛选测试。
- **Git/发布**：变更经过有依据的定向回归与审计、commit/push 后，按 `AGENTS.md` 第 9 节的唯一 `release/`+manifest 网关发布同一 `lab-ocr-v2` 入口，核对 Git SHA、静态文件 SHA256 和其余 Lab 不变。WP07 修改 SQLite 写入接口，发布后必须通过既有 V2 发布脚本同步刷新常驻 Gateway 的 Python 业务模块。
- **V2 后端运行版本同步**：Gateway 使用常驻 Python 进程导入 V2 模块；静态资源发布不等于更新其 `sys.modules` 缓存。V2 的正式发布脚本 `scripts/v2_frame_publish.py` 对比上次发布 SHA 与本次 Git SHA，若 V2 五个 Python 业务模块发生变化，发布后只通过既有 `launchctl kickstart -k` 刷新 **同一个统一 Gateway**，并核验 `/labs/healthz` 的发布 ID；纯静态变更不重启。禁止清理用户书籍 SQLite 或建立第二个 Gateway。直接测试：`python3 tests/test_v2_gateway_publish_sync.py -q`。

## 6. Git 历史查询

使用 `git log --show-notes`、`git show <SHA>` 或 `git notes show <SHA>` 查询原提交、验收、失败与回退证据。远端 Notes 同步：`git fetch origin refs/notes/commits:refs/notes/commits`。构建历史不在 README 另列。

## 公共 AG 表浏览组件（WP07F0）

V2 原 Frame AG 挂载与构建适配器中已经验收的 v2BaseGridPort 实现提取至公开模块 ui/shared/ag-table-browser.js。V2 自身也使用此模块，不保留第二套实现；Frame 基线源码逐字节不变。公共 API：mountAGTableBrowser(host,{columns,rows,getRowId?,rowClassRules?}) → {port,layout,dispose}；port.setColumns(cols,tableViewIdentity)、setRows、fitColumns、getColumnState、setRowHeight、getColumns、getFilterModel、setFilterModel、getDisplayedRows、onRowClicked、focusRow 保留原行为；V2 特有媒体行样式由调用者传入。公共模块复用 V1 EnumCheckboxFilter 及原 CSS、AG 主题、原生排序/筛选/选中/调宽，默认不编辑、不排序（列可独立声明），不拥有 SQL/目录/导航/业务状态，不读写其他州数据。使用方以验收 Git 版本的同一公开源模块和原组件依赖接入（独立可构建的固定版本，不引用活动兄弟工作树的私有文件）；只提供本州列、记录和可选稳定行身份。V2 的两表读取、派生 View、定位与回写完全保持本州原接口。直接契约 tests/ag-table-browser.browser.test.mjs 双浏览器；V2 原真实工作台及跨版本过滤门禁继续验收。

## WP08A · 大 PDF 按需加载

V2 原有 F02 授权的唯一 PDF 接口 GET/HEAD /api/mineru-base/pdf?workspace=… 复用 Main get_pdf 的 Range/64 KiB 读取循环；打开同一授权目录唯一普通 PDF，验证文件头及非符号链接/非硬链接，移除 PDF 固定 64 MiB 文件限制（MinerU JSON 限制不变）。支持完整 200、单段/开放尾端/后缀 206、无效或多段 416（Content-Range: bytes */size）；关闭时不再写第二次响应。PDF.js 启用 256 KiB Range，禁用流式整文件预取与自动预取，保持原首页绘制门禁及 Viewer、文本层、覆盖框、PBS 和四窗联动。无 Gateway、数据库、目录授权或其他州业务修改。

## WP08B · 多分卷 PDF 物理页映射

基础块 page_index 是卷内原始页码；PDF 物理页为归档分卷累计页数 + 卷内页码，按 source_path/source_sha256 精确绑定，不读取 PBS 的 p 来推算。多分卷仅接受唯一授权 PDF 与 MinerU_<原PDF文件名stem>__<14位时间戳>.json 的相同文件名及严格递增归档顺序，逐卷原始 SHA、连续局部页序及基础块来源必须一致。公开投影携带 sourceVolumes（sourcePath/sourceSha256/pageOffset/pageCount）及每框源页/全局页。PDF.js 核对实际总页数，并在请求多卷覆盖框及原生文本/公式证据时校验真实页面宽高比（允许2%尺寸取整误差）；同名同序契约不是扫描内容逐页认证。无法映射时保留 PDF 原文及正常页码工具栏，禁止覆盖框、公式及原生框内提取，明确仅原文。取消复用 Viewer 的200页固定定位上限，按实际 numPages 校验。现有逻辑PBS可能仍为重复的卷内p，不自动重排，不改基础表、逻辑表、用户数据或WP08A分段读取。

## WP09A · CM6 原生查找与替换

V2 源码窗在 Undo/Redo 前增加查找按钮（仅绑定正文时可用），使用既有 @codemirror/search 的 openSearchPanel/closeSearchPanel，原生面板置顶并中文化，保留原键盘快捷键与匹配高亮。搜索不写盘；替换及全部替换仍走原有 CM6 transactionFilter/changeFilter、真实 LF 所有权、撤销历史及 850ms CAS 保存。每次原生替换作为独立历史操作；跨块不合法替换继续整体拒绝，不另设搜索组件、SQL 写路径、数据表或公共 Frame 修改。

## WP09B2 · V2 编辑权接入

复用 Frame 公共 `frame_edit_lease.DOCUMENT_EDIT_LEASES`（基线 1349dca9），通过现有 V2 API 的 POST edit-acquire/edit-renew/edit-release（F02 Cookie + Origin + 已授权 workspace），会话和令牌经 X-OCR2MD-Edit-Session / X-OCR2MD-Edit-Token 请求头传递，不写 URL/LocalStorage。现有库所有 V2 POST（含媒体字节及导入、重建）由同一 write_guard 包住；旧客户端无令牌拒绝，保留 CAS。不存在数据库时仅允许既有独占原子首建，不走可覆盖导入路径。读取不需要租约。每页独立随机会话；首次加载申请，其他会话只读，心跳20秒，失败冻结，不自动重取；手动申请必须先确认无未保存编辑，获权后重新读取SQL；无未保存编辑时可释放。CM6 readOnly facet及事务过滤覆盖文本/结构，后端最终校验所有写入。Frame 通用文件API、外部进程与其他州写入不是本州门禁范围。旧页面未保存内容不覆盖；进一步的应急恢复与跨域真实验收见后续航点。

## WP09B3 · 安全移交及异常恢复

持有编辑权点击释放时先冻结 CM6，等待当前已提交操作完成（若保存正进行则提示稍后重试），立即通过既有 CAS flush 保存待写正文/结构，仅在全部确认且仍持有令牌时释放；失败不主动释放，不清空正文。失联/令牌拒绝进入只读，保留 CM6 内容与历史，并显示显式恢复副本导出（JSON 包含当前逻辑块/结构、正文及已确认保存基线，不含令牌）；刷新仍有原 beforeunload 警告，不自动将正文写入浏览器持久存储。重新申请后核验同一工作区、Schema、逻辑身份及结构和文本：若 SQL 完全等于当前内存则确认保存，若完全等于已确认基线则继续原 CAS 写入，否则释放新租约、保留本地编辑，要求人工核对，不自动合并/覆盖。租约请求12秒超时、并发续租合并；进程重启/离线旧令牌失效后重新申请，不能强抢有效租约。下载副本为人工恢复资料，不是自动导入功能。

## WP09B4 · 最终跨域验收

同一完整 SQL 快照核验也用于仍持有编辑权、保存回执丢失后的主动释放：已提交的新值被确认，不重复写入；基线相同才执行 CAS；竞争值不覆盖。真实双 Origin / 两独立浏览器会话使用同一隔离 SQLite 和 Frame 租约核心，回归原生只读搜索、原生替换与实际落库后回执丢失。启用发布后旧页面无令牌的写入会被拒绝；有未保存正文的旧页面须先保全，再刷新。新页面之间通过后端租约仲裁，不依赖跨域浏览器存储；物理设备及其他州未纳入本次门禁。

### WP09B4R · 旧库导入兼容
从已验收的 B3 恢复点重新核验 B4 的回执/只读 HTTP 改动。启动时旧库状态 409 仅在无本地同文档会话、无未保存编辑时尝试恢复原有授权导入：先取得该现有数据库租约，再调用已有导入规则；未知非空逻辑表或外州对象仍由后端拒绝覆盖。替换数据库后旧身份令牌不得复用，须重新取得新库租约。原 AG 发布门禁的旧库夹具显式验证两次租约及每个已有库写请求的令牌；实际并发安全另由真实 SQLite 双浏览器测试验收。

## WP09C · 工作目录独占 SQL checkbox
独占编辑权入口迁至全局设置 → 工作区/目录 → 资料目录控件，原生 checkbox「以独占形式打开 SQL」，恢复副本按钮也同处，不在全局状态栏放控件。V2 仅通过既有构建适配器挂载，不改共享 Settings/Frame 文件。已有文档勾选表示实际租约，申请失败保持未勾选；取消先安全保存再释放，失败恢复勾选。选择其他目录或未绑定时勾选为打开意图；默认独占，显式选择保留在本标签页 sessionStorage（仅布尔偏好，无令牌），保存并验证目录后才打开。只读不导入/创建/补全数据库；现有正常数据库仍可浏览。后端租约、CAS、未保存草稿核验与导出机制不变。

### WP09C1 · 资料目录独占控制响应
已加载同一文档重新进入全局设置，F02仍验证目录，但不重新读取全量SQL或刷新AG；切换文档正常加载。租约申请及释放进度、占用拒绝、超时、失权与冲突结果在checkbox下方持久显示。编辑权改变仍以SQL正文核对及实际租约为准；AG投影异步刷新，不锁住checkbox。只读正文核对超时45秒，写事务不设此超时，不强抢其他会话。

### WP09C2P2 · V2 PDF 首绘及映射传输恢复
隐藏期间不计算零尺寸 fit；PDF.js 已解析而首绘未完成时，可测量窗口恢复后允许原有布局和渲染队列继续工作，仍以真实 pagerendered 确认就绪。PDF-map 只读网络异常、超时及502/503/504最多三次尝试，目录变化立即放弃；授权、来源及映射校验错误不重试、不伪造覆盖框。SQL、租约及布局不变。

### WP09C2R2 · 同文档持久快照刷新
CM6 公共端口 refreshPersistedSnapshot(snapshot, workspace) 只接受已加载同目录且无脏编辑的已核验快照；相同正文、逻辑身份、结构和协议不重置 CM6 历史，外部变化时按逻辑块尽量保持光标并重建历史。发出 load 而非 clear，沿用 AG/MD 现有投影，PDF 保留原实例、页码、缩放，仅刷新覆盖框结构与空正文标记；身份不符时仅显示原文。不同目录仍使用 clear；租约与 CAS、两表不变。

### WP09D1 · 跨会话版本核验与同文档同步
GET revision 与 GET markdown 使用同一逻辑行内容 SHA-256（包含格式、逻辑身份、顺序、正文、类型和 PBS）；只读核验在 SQLite 一致性读事务中扫描逻辑表，不解析原始档案、不新增表、不写盘。当前可见、无脏草稿、未持租约的会话在 focus/pageshow/online/visibilitychange 及5秒轮询核验；仅指纹变化时获取完整已验证快照，返回时再次检查工作目录、CM6文档身份、版本代次与编辑权，禁止覆盖脏草稿。使用 C2R2 端口更新正文及派生视图，不重载PDF。断网保留当前状态，恢复后重试。租约申请交接及checkbox仍保持C2R2行为。

### WP09D2R · 自动编辑意图与原功能入口
无显式旧偏好时已有 SQL 只读打开；源码指针/焦点和明确编辑操作申请同一租约，竞争有限重试，取得租约后核验完整快照或脏稿基线。6 秒空闲、失焦或隐藏触发确认保存后释放；确认弹窗、正在保存、重建、媒体及异步粘贴保留租约。SQL 功能组（包括全局设置）本身为编辑意图，弹窗按钮在核验后开放。AG 功能通过原有回调申请租约，依赖旧选择时拒绝变化后的盲目执行。当前仍保留旧手动模式兼容；D3删除偏好及控件并完善提前输入保护。现有两表、公共组件与 CAS 不变。

### WP09D3A · 统一自动编辑权
取消目录设置中的独占 checkbox 及 sessionStorage 手动偏好读取/写入；旧偏好不影响启动。正常文档打开只读，编辑意图自动申请，空闲/失焦保存确认后释放。目录设置仅保留状态及脏稿导出，不新增手动控制。首建和旧库迁入沿用原有授权保护。原 CAS、两表、PDF 与 CM6 不变。提前输入仍明确提示未执行，另在 D3B 单独验证输入保护；不静默重放旧偏移。

### WP09D4 · 内存编辑与短期 SQLite 写入权
真实 LF 正文加载并取得已确认基线后，CM6 原生输入、文本粘贴、搜索替换、历史及纯内存操作不依赖租约；保留逻辑归属/结构事务门禁。所有 owned-LF 脏事务沿用 WP11B 的 850ms 空闲调度，取得同一后端租约后核对 SQL 完整基线、按原 CAS 差量保存，确认后立即释放（仍在运行的管理或媒体操作除外）；释放不强行提交正在编辑的草稿。网络失败、冲突、未确认回执不丢弃内存历史，不静默覆盖；联网后重新核验，冲突保留草稿并可导出。未迁移旧库沿用原安全门禁；图片字节上传/SQL 管理仍须取得实际写入权。F02、两表、PDF 及其他州不变。
