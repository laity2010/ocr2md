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


## WP07E1 · 分句州式动态比较布局

复用分句州 c95b7391 的 Dockview 装配顺序、左侧比较窗/右上源码/右下 AG（默认 60/40，右下 AG 高 40%）及工具栏样式。实际 AI_ID 来自当前有效校译记录，按 ID 排序，动态等高，支持 Dockview 分隔线调节；未加载或只有历史记录时显示空的 AI 比较占位，不伪造 AI。保留翻译基础表逐条记录、筛选、导入及设置。撤除 Markdown/PDF 预览和切分控制；右侧源码完整只读，原文行焦点及 AG 当前行切换驱动左窗仅显示当前 MDLine 的校正回填，缺答标记、历史不参与。公开 transm/load 从同一已核验快照附加 source_rows（source_line、sentence_index、raw、protected、translatable）；不增读写端口、表、用户数据或持久化权威。复用原回填纯函数。全部与采用控件预留禁用，筛选、差异高亮、CM6 仲裁和持久化留 WP07E2–E4。API 及投影直接测试、双浏览器布局/动态 AI/原导入回归。
