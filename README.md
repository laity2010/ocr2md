# Lab-Transm · 校译工作台

## WP07B · 空白框架

独立框架型州，Git 分支 experiment/lab-transm，从已验收 lab-frame 1dbc2b7e4c754330b8d3b365008e4c2e9edc39c9 派生，不从待译州复制应用。四窗布局、AG Grid、CM6、预览、PDF 空窗、导航、Undo/Redo、全局保存、Sarasa 和全局状态栏沿用 Frame。默认打开全局设置，导航仅有 settings.json；未绑定资料不访问业务文件。通过原 Frame F02 授权选择目录，验证目录读写，不自动导入正文、JSON、PDF 或 SQL。

技术标识 lab-transm；正式入口 /labs/lab-transm/；独立浏览器设置键 ocr2md.lab-transm.settings.json.v1。保留原 Frame 组件源码，构建入口仅适配品牌、设置命名空间、版本身份及自动更新检查。不借用 Main 登录或设置，不另建网关。Frame F02 API 与权限仍归 Frame；沿用 /labs/lab-frame/api/workspace-io/，其安全契约见 Frame README。发布器采用待译州已验收的按本州 article ID 更新门户机制（9947e82），在统一发布锁下登记静态资源、manifest 和门户；其他 Lab 保持原状。

## 后续职责及数据边界

待译州（lab-translation）负责 translation、保护元素、待译任务及 sentences.json。外部 AI 交付 AI_ID.json。校译州计划负责 transm 数据、答卷导入和浏览、原文校正、译文仲裁及最终互译输出。WP07B 不建立或修改 SQLite。WP07C 已接入原 transm 接口；WP07D 接管验收后撤除待译州相应功能及写入权。未接管前不新增业务写入端口。禁止直接改上游私有表。

## 验收与运行

构建：node node_modules/vite/bin/vite.js build --config labs/lab-transm/vite.config.mjs。
定向验收：node tests/lab-transm-frame.browser.test.mjs（基于原 Frame 双浏览器回归，另核对品牌、独立设置、版本身份）；python3 -m unittest discover -s tests -p 'test_transm_portal_card.py' -v；原 Frame F02 与设置直接测试。
发布：python3 scripts/transm_frame_publish.py，按联邦构建登记、Git、统一 release manifest 和线上 SHA 门禁。物理 iPad 验收由用户执行。


## WP07C · 已验收校译 API 接线

在 WP07B 空框上，直接采用待译州 9947e82 的 sql-actions.js、CSS、transm-client.js 和 WP06C 的 AG 列、联合主键。组标题监听与 dialog 原样复用。仅扩展 loadTransm 对首次发现任务的支持：taskId 缺省时采纳经服务端核验的 task_id；已有期望身份时仍严格比对。服务地址仍为 /labs/lab-translation/api/transm/{load,preview,import}，后端、SQL 结构和唯一写入服务均不改变，不新增私有表读取。授权后只读发现；已有表显示 transm → 翻译表，点击逐行显示同句多 AI 与旧指纹，导入后刷新表项；默认增量，预检与确认按原 API。换目录/权限失效取消旧请求并清空视图；未准备上游任务时提示去待译州，禁止导入。本州保留四项 Frame 设置，不接待译 JSON、Prompt、SQL 初始化。源码、MD/PDF 仍为空框，原文定位/校正、译文仲裁与互译输出在后续航点。WP07D 后端管辖权迁移前仍保留旧入口，未建第二套服务。

定向验收：node --test tests/translation-transm-client.test.mjs；node tests/lab-transm-import.browser.test.mjs（Chromium/WebKit；HTTP 边界夹具）；原 Frame 空框回归。真实用户答卷不自动导入。


## WP07D1 · 校译管辖权接管

本州 API /labs/lab-transm/api/transm/{load,preview,import}，沿用 WP06A 原有事务、DDL、联合主键、指纹、预检计划和保护占位符校验。通过待译州公开 GET translation/load 读取经上游核验的只读快照，不导入其 Python 私有包，不 SELECT translation。唯一可写域 transm；上游及答卷均只读。任务 JSON 序列化与回填纯函数复用原协议。新写入入口先核对旧州公开 GET transm/ownership 退役回执（410, owner=lab-transm, state=retired），否则拒绝导入；旧州回退也会使新写入失败关闭，避免双写。WP07D2 退役旧端口及 UI 后发布本州，期间不重建 SQLite。原布局及仲裁未变。


## WP07E1R · 校译比较布局

从 WP07D1 49ebd5f 独立构建。参考分句州 c95b739 的左右分组、源码/AG 上下布局、字号与工具栏；Dockview 固定三个分组（左比较、右上源码、右下 AG，默认 60/40），左侧容器内按当前有效 AI_ID 动态创建、释放 CM6，等高排列，多窗不足时可滚动；外层分隔线可调，暂不实现左侧窗间独立拖动。避免 WP07E1 失败候选的动态 Dockview 删除故障。撤除 PDF 和 MD 预览。原文/校译记录取自同一只读核验快照；transm/load 附加 source_rows，不增表或写入接口。AG 当前记录或源码焦点定位原 MDLine，左窗按原保护范围回填，缺答显式标记，旧指纹只留基础表。复用原回填函数、Frame 设置、原 AG 筛选/导入及全局导航。全部/采用控件先禁用，下一航点完成筛选/高亮及采用仲裁。失败归档 878f9f9 仅用于保全证据和验收测试，不作为实现基线。


## WP07E2 · 校正分歧筛选与差异高亮

沿用分句州 c95b739 的 reviewProjection 思路：完整原文保持只读，显示文档通过 MDLine 偏移投影。全部默认未勾选；只有同一句至少两个当前有效 AI 答卷、校正文本有差异且至少一个实际修改原文时，才显示该完整 MDLine。不同句子的缺答不构成分歧，历史指纹不参与；同一行多句任一句符合即显示。保留原物理行号和原始换行，不追加空白，不缩减 AG 翻译基础表。点击 AG 的隐藏行不改变审阅焦点；全部恢复后可定位。切换范围时保留当前行，隐藏后取下一可见行或末行，无可见行清空比较窗。左窗逐句对比回填原文与校正，绿色高亮新增/替换字符，红色划除 widget 表示删除（不是校正正文），缺失答卷不着色。Unicode code point 对齐、CM6 UTF-16 偏移；极端长度的差异中段超过百万 LCS 单元时降级标记整个变化中段以限制内存。全部仅内存视图，不发写入请求，不改 SQL、答卷或原文。采用与历史持久化仍待 WP07E3/E4。


## WP07E2A · 四色共识高亮

保留 WP07E2 筛选、布局和只读数据。沿用原 LCS 字符差异的确定性对齐，每个 Unicode 字符记录原文 UTF-16 偏移；新增还记录同一原文边界的插入序位。逐句比较全部当前有效 AI：至少两位且每位都有当前该句答卷、在相同位置执行相同字符编辑时标为一致；缺答或仅一位不构成共识，旧指纹不投票。绿色一致新增、红色一致删除、黄色分歧新增、紫色分歧删除（删除线保留）。同一连续改动可按一致状态分段。插入位置及序位必须相同，不跨位置匹配。极端长度超出原 LCS 内存门槛时，仅当完整校正一致才给降级区间一致色，否则用分歧色，不臆测字符级一致。只缓存当前 MDLine 的全 AI 投影，切换重新计算；不增 API、表、写入或控件。


## WP07E2B · 首 AI 窗颜色图例

仅在左侧首个实际 AI 窗工具栏显示一份四色图例，随 AI_ID 排序和名单变化转移；无 AI 占位时不显示。复用 WP07E2A 已有四色样式类，不另配色、不修改共识算法、布局分组、筛选、接口或表。窄窗图例可换行，保留 AI 标识和采用控件。浏览器验收检查两/三 AI 动态切换、首 AI 由 gpt 变为 gemini 时图例唯一性及实际四个背景色。

## WP07E3A · 最终原句派生 API

当前核验快照 createComparison(sourceRows, answers) 增加 resolveSentence(sourceLine, sentenceIndex, adoptedAI=null) 和 finalOutput(adoptions=new Map())。以句为单位：至少两位有效 AI 且全部有完整、结构有效的同一整句校正时自动采用；其余情况采用人工指定的有效答卷，未采用或不可用则沿用 raw。非翻译元素原样输出，旧指纹不投票；保护文本由现有 refill 恢复。为避免破坏 MDLine，改动句首尾空白、换行或换行后缩进的候选不进入最终输出（structure-mismatch），不改写候选或猜测修复。无变化为 original；其余输出标记 consensus/adopted/original 及回退原因。

adoptions 是当前快照的内存 Map，键 source_line:sentence_index，值 AI_ID；未给或移除键即恢复自动规则。跨快照持久化及指纹校验留待仲裁存储航点，不得直接复用旧 Map。finalOutput 返回完整 Markdown、源/输出 MDLine 偏移、原行号及逐句输出偏移/决策，供源码和预览共用；不写数据库，不修改原文、候选、现有筛选或布局。直接测试 node --test tests/transm-final-output.test.mjs，原 comparison/diff/client 测试继续回归。采用按钮、最终源码投影与 MD 预览接线留待后续航点。

## WP07E3B · 最终原句源码及内存采用

createComparison.projectFinal(all,adoptions) 与 finalOutput 共用逐句决策及 MDLine 输出位置映射；源码窗改为显示最终原句，默认仍仅显示原始校正分歧 MDLine，「全部」显示完整最终原文，原始物理行号及争议集合不随采用改变。当前 MDLine 的 AI 工具栏「采用」按该 AI 可用的非共识句逐句登记；自动共识不受覆盖；缺答/结构不合规沿用原句。切换 AI 清除该 MDLine 原人工方案，不混搭不同 AI；取消恢复默认规则，其他 MDLine 不变。无可用非共识句时禁用；切换焦点恢复当前行控件状态。createAdoptionSession 仅在同一核验快照内持有内存句键 Map；新的加载快照（刷新、导入、换目录等）清除选择，未写 SQL、localStorage 或上游。单行采用只替换 CM6 当前 MDLine 范围，不重建编辑器、布局或改变原比较颜色。MD 预览、持久化及 Undo/Redo 留待后续航点。直接测试 transm-adoption-session.test.mjs，双浏览器导入回归覆盖采用/切换/取消、全部/争议、焦点及无写入。

## WP07E3CR · 最终原句 MD 预览

从已验收 f324d7a3 独立实现，失败 WP07E3C（86c82ea4）仅作负面证据。固定 Dockview 四组：左 AI，右源码 / MD 预览 / AG 上下排列，保留左右 60/40，右默认 40/30/30，可拖分隔线。预览资源完整实现 layout / dispose，空工作台及 Settings 隐藏状态同样可调用。复用已有 renderMarkdown、Obsidian 样式、Frame 字号，直接接收源码窗的同一 projectFinal 投影；不另建文本权威、不恢复 PDF、不改 SQLite 或仲裁。采用、取消和全部筛选时重新渲染变化后的 Markdown，相同文本不重复渲染。previewLocations 使用投影物理行映射到 MDLine；源码与 AG 焦点高亮最小相交块，点击渲染块定位首个 MDLine，链接及原生控件除外。按块定位，不等同逐字符或连续滚动联动；过滤视图原样解析，不引入隐藏上下文。先验空 Frame 双浏览器，再验实际加载与采用、筛选和预览双向定位。

## WP07E3DR · 撤除校译 AG 窗

从已验收 624a8097 独立重建；WP07E3D 失败候选 72aa5520 仅作负面证据（iPad-WebKit 刷新时窗口仍为100px）。校译工作台只有三个固定 Dockview 组：左 AI 比较、右上最终原句、右下 MD 预览，左右默认60/40、右上下50/50，分隔线可调。撤除工作台专属 AG 装配、列、定位及 DOM，不保留隐藏网格；全局设置 AG 及其注册独立保留。导航、导入、记录统计、旧指纹处理、源码/预览定位、仲裁与筛选、SQLite及所有上游均不改变。setTransmRows 保留接口，UI只消费同一核验 comparison。校译工作区采用单一容器尺寸驱动：Dockview disableAutoResizing，ResizeObserver 读取实时可见容器大小，忽略隐藏/零尺寸；显示先于数据装配，首次有效尺寸设定分组比例，后续尺寸变化不重置拖动比例；释放时断开 observer。保留上一失败版的即时几何断言，新增真实 viewport 调整/恢复；设置、导入、刷新恢复及两/三 AI 回归必须通过双浏览器。

## WP07E3E · 采用实时更新与光标保护

真实答卷只读诊断：三AI各432条、21个校正分歧MDLine，正式发布包在分歧/全部模式下6次采用或取消均更新最终CM6，但整段替换使段内光标退到段首。原用户实机“未实时反映”的完全相同现象尚未复现，先修复这个已证实的缺陷。adoptionChanges 在同一MDLine内按句身份计算实际字符变更，复用 correctionChanges 的Unicode及有界LCS，使用旧投影UTF-16位置生成一次CM6事务，保留未变字符、其他句和其他行上的光标映射；无文本变化不发文档变更。左侧候选内容与差异装饰未变时不重复分发CM6更新，仅同步采用checkbox；源码和预览仍消费同一最终投影并同步刷新。不改变仲裁规则、筛选、布局、SQL或答卷。直接测试覆盖Unicode、长句回退、多句切换与取消、后续行及光标映射；双浏览器既有导入回归增加段内光标断言。

## WP07E4A · 采用标记数据契约

校译结果表 transm 是人工采用的唯一持久权威：adopted_corrected 与 adopted_translated 两个 INTEGER NOT NULL DEFAULT 0 CHECK(... IN (0,1))，按 source_line、sentence_index、fingerprint、target_language 各自最多一个 AI_ID 为1；历史指纹独立保存，不继承至当前句。新表直接创建带标记结构，旧表 GET 仅虚拟补0，不自动迁移；首次实际写入采用时在 BEGIN IMMEDIATE 内 ALTER 精确旧表，限定授权及结构回读，失败回滚。旧版写入器不识别迁移后结构，回退须保持该契约兼容，禁止用旧版覆盖已迁移表。没有新增表，translation、sentence、OCR、JSON 答卷及 corrected/translated 内容不因采用修改。现有导入器识别两个精确表结构，相同答卷保留标记；全量导入确实改变某一字段文本时仅清除该字段旧采用，增量/无变化不清除。GET transm/load 回传 adoption_revision（当前任务身份及全部已存结果与标记摘要）和标记；POST transm/adopt 接收 workspace、adoption_revision、changes（每项 source_line/sentence_index/fingerprint/field/AI_ID，AI_ID=null取消；field只允许两个采用字段），1000项/256KiB上限，复用授权、同源、唯一写入者门禁，拒绝过期指纹、缺失候选、冲突或结构不兼容；一次事务清除组内其他标记并设置唯一选中项，回读确认后返回新摘要。loadTransm/saveTransmAdoptions 为浏览器公开端口，直接测试覆盖。此航点仅数据及传输契约，UI尚未接入持久化、Undo/Redo与空闲保存，不在启动或导入中自动写采用。

## WP07E4B · CM6 内存仲裁与空闲保存

沿用分句州 review-session 的 CM6 StateField/StateEffect、history、invertedEffects 与 isolateHistory(full)；一项 MDLine 采用/取消为一次可逆事务，实际状态按句保存，已保存标记初始化但不进入撤销历史。历史不写盘、不另建表，最终原句只消费当前 choices；受影响 MDLine 使用 WP07E3E 字符局部事务，预览及各 AI 采用状态同步。只恢复当前指纹 adopted_corrected，译文标记原样保留且本航点没有译文仲裁 UI。无争议规则仍优先。850ms 无操作后把变动句标记批量提交 WP07E4A CAS 接口（每批最多1000项）；同一时刻至多一个请求，确认回执才推进已保存基线和 revision，飞行期间的新选择留待后批；失败保留状态与历史，不自动无限重试，全局保存可重试。并发版本冲突不覆盖其他客户端。首次加载、刷新恢复只读；同目录同任务同保存 revision 保留会话历史；切换目录前先锁定并确认保存，失败不开放新目录导航、不销毁旧会话；待保存时导入菜单禁用并提示全局保存；刷新前保护未确认修改，自动更新先 flush。关闭浏览器前采用 beforeunload 原生防丢提示（系统可能限制）。测试：transm-adoption-history.test.mjs 确定性时钟、飞行并发/失败/重试；lab-transm-import.browser.test.mjs 双浏览器验证 UI 历史、即时投影、空闲保存、只读刷新恢复、失败留内存、显式重试、目录与导入回归。未在真实用户 SQLite 执行保存测试。

## WP07E5 · AI 校正句 / 原句双区显示

每个 AI 比较窗仍只有一个只读 CM6 和一个采用控件。当前 MDLine 的顶部为「校正句」（完整回填后的候选，缺答显式提示），其后为「原句」（逐句拼接原始 RAW），两段标签独立且行号各自从1开始，同一滚动区域，切换焦点回到顶部，采用/取消不重新生成不变的比较内容。createComparison.reviewDisplay(ai,id) 复用当前行快照缓存，返回两段准确的范围、文本、行号和装饰；correctionReview 复用原 Unicode/LCS/共识分类，同时返回原字符删除区间。绿色/黄色仅标记校正句新增，红色/紫色仅标记原句将被删除的实际字符（删除线）；不再向校正句插入已删除字符的虚拟 widget。旧 candidate/candidateDisplay/correctionConsensus 接口保持兼容。源/MD预览、CM6采用历史及空闲持久化、SQL、右窗布局不改。测试覆盖真实直撇号/弯撇号差异、保护元素、多句、缺失答卷及双浏览器 Muse→Gemini、原句/校正句实际DOM、四色及既有仲裁回归。

## WP07E6 · 校正差异集中、原句纯净对照

按用户调整，覆盖 WP07E5 的差异分布约定，保留同一只读 CM6 的两段布局。校正句展示回填候选及四色新增/删除，复用 WP07E2A 的删除线 widget（不进入真实 CM6 文本）；原句区域严格为同一个 RAW，不含任何差异标记，仅保留通常的源码语法着色。切换焦点后在新文档上单独请求滚动至顶部，不因采用变化重置未改变的比较窗。初始化规则仍以整句全 AI 完全一致才自动采用；有争议而无人工采用标记时必须输出 RAW，2/3 多数不算共识；取消人工采用同样恢复 RAW。普通启动/刷新是只读恢复，不得清除持久化采用。真实第205行检查确认 Gemini 的 adopted_corrected=1，故其刷新后显示 Gemini 属正常恢复，不是自动采用；本航点不写用户数据。新增针对该标题的直/弯撇号、无采用初始、切换、取消和已保存恢复直接测试；浏览器断言实际候选文档无虚拟字符、删除widget仅校正区、原句DOM无差异标记及首次加载未采用。CM6历史、空闲保存、SQL及右窗不变。

## WP07E7 · 全量初始化语义

覆盖 WP07E4A 中全量导入保留相同答卷采用标记的旧约定：普通 GET/刷新和增量导入保留采用；显式全量初始化在原导入预检及 BEGIN IMMEDIATE 确认事务内清零当前指纹、当前目标语言的 adopted_corrected/adopted_translated（即使答卷完全相同或未重新交付的当前答卷），不删除任何历史答卷，不修改旧指纹/其他语言采用、上游或 JSON。预检报告新增 reset_adoptions（置零的非零标记数），原 plan_sha256 绑定全量 stored 快照及答卷摘要；预检只读、过期计划拒绝、事务回读失败回滚。即使无答卷更新及无标记需清零，只要已有表，全量仍可确认执行；弹窗明确提示不可撤销。全量成功回执后强制新建 CM6 审阅会话及 history，即使 revision 相同；从新只读快照派生，争议句无采用即 RAW，一致句按原共识规则；增量/普通刷新仍沿用既有恢复逻辑。未直接执行用户真实资料的全量初始化；须由用户在界面确认。测试覆盖旧表、相同答卷、两类标记、历史/缺交答卷保留、计划冲突及回滚、双浏览器零更新初始化/RAW/历史清空及刷新恢复。

## WP07E8R · AI 窗原生协同滚动

从 9047f42c 独立重建，失败候选 8e43ff31 的区段估算不复用。左侧 AI 窗默认同步原生 CM6 scrollTop（以像素为单位，目标窗超出可滚范围则夹紧）；不读取虚拟化行高估算，不宣称不同折行文本逐字或按区段精确对齐。最近 wheel/touchstart/pointerdown/keydown 操作窗取得驱动权，其他窗的滚动事件不回传；切换审阅行归零并释放驱动，采用/取消不重建比较文档，移除窗清理监听。右侧源码/预览、CM6 仲裁及历史、SQL 均不改变。直接测试 linked-scroll 的边界及反馈；独立浏览器夹具使用真实长文本 CM6、原生滚轮及模拟触摸手势后的原生 scroll 事件、驱动接管、稳定性、焦点切换及无写入；物理 iPad 惯性滚动仍需实机验收。

## WP07E9 · MD 预览本地媒体

校译州的 Markdown renderer 保留原始相对链接，预览层在 DOMPurify 清理后、进入实际 DOM 前，以当前 F02 已授权资料目录为上下文，映射合法 media/<24位小写十六进制>.(jpg|jpeg|png|gif|webp) 到审阅州公开只读 GET /labs/lab-ocr-v2/api/mineru-base/media-file?workspace=...&path=...。复用现有 Frame Cookie 与 V2 媒体字节服务，不新增后端、不访问其他州私有表、不下载或改写媒体。其他图片 URL 沿用原 renderer；本航点不新增远端 CDN 缓存查询。缓存相同文本时也核对资料目录，解绑/换目录清空旧预览，不将旧目录图片带入新目录。源码、RAW、SQL、采用与预览筛选/定位不变：「全部」未勾选时仅渲染可见争议行。测试：transm-media-url.test.mjs、lab-transm-media.browser.test.mjs 双浏览器实际图片解码、标准 Markdown 与 HTML 图片、相对路径未改写、过滤/定位/目录隔离、无业务写入；复用 V2 已有 test_v2_media.py 只读媒体端口测试。

## WP07F1R · 公共组件浏览 SQL

从 71aa7d1f 稳定基线接入 WP07F0 已验收公共 AG 浏览组件，固定 V2 Git ec5ee2942099876ccc30b9a3cc63eb5ee11a8b47 的 ui/shared/ag-table-browser.js（同一 Git blob b4112697f4adb107c7413f2098b82208eb4d1393）。以 Git 版本化源包接入本州，source.json 记录来源与模块及原 CSS/EnumCheckboxFilter 的 SHA256；不直接加载活动兄弟工作树，不改写公共组件，不新建 AG 实现。ui/transm/table-schema.js 只注册 transm 表名、11 个物理字段、联合主键、列显示策略和一个派生旧指纹状态。公共 mountAGTableBrowser、setColumns、setRows 承担实际表浏览。导航在已授权且 load 返回 ready 时显示「浏览 SQL」；独立全幅 AG 模块，原校正布局与默认恢复不变。浏览时重新只读 GET transm/load，含当前和历史记录及持久化采用标记；未保存采用时拒绝浏览并提示保存，不由浏览触发写入。离开销毁网格，旧目录响应不得污染新目录；原 SQL 组导入入口、设置、CM6 采用/历史和所有上游不变。无新 API、数据库表或写路径。直接版本哈希测试与双浏览器真实数据行、原生筛选/排序、只读、待保存保护、标记回读及目录隔离验收。WP07F1 独立 AG 失败归档不作为实现来源。

## WP07F2 · MDLine 属性无损继承

现有 GET transm/load 的 source_rows 从已核验的同一上游 translation 快照原样带回 type、level；客户端只对服务端判定当前指纹的句记录按 source_line/sentence_index 派生 type、level，旧指纹和旧协议无属性时明确显示未知，不以当前行号猜测历史类型。浏览 SQL 在 sentence_index 后显示两列，沿用公共 AG 和原生复选过滤。原文、上游、指纹、现有 11 个物理字段、写入/采用/导入、布局及其他列不变；不执行迁移、初始化或重译。直接 SQLite 夹具、客户端及双浏览器 SQL 浏览验证属性与历史隔离。

### WP07F2E · 权威属性继承
校译州验证待译快照的全文摘要、MDLine 完整清单、属性摘要、物理坐标和源行身份；属性缺失或不符拒绝，不补造类型。当前 SQL 只展示当前有效答卷，继承 type、level、PBS、line_type、title_level 等属性；旧指纹记录保留原始 SQLite 行和独立 stale_rows，只计数、不混入当前校译。未改变任务 ID、校译指纹、物理表结构、已保存答卷或采用状态。
