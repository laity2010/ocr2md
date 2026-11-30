# Lab-Transm · 校译工作台

## WP07B · 空白框架

独立框架型州，Git 分支 experiment/lab-transm，从已验收 lab-frame 1dbc2b7e4c754330b8d3b365008e4c2e9edc39c9 派生，不从待译州复制应用。四窗布局、AG Grid、CM6、预览、PDF 空窗、导航、Undo/Redo、全局保存、Sarasa 和全局状态栏沿用 Frame。默认打开全局设置，导航仅有 settings.json；未绑定资料不访问业务文件。通过原 Frame F02 授权选择目录，验证目录读写，不自动导入正文、JSON、PDF 或 SQL。

技术标识 lab-transm；正式入口 /labs/lab-transm/；独立浏览器设置键 ocr2md.lab-transm.settings.json.v1。保留原 Frame 组件源码，构建入口仅适配品牌、设置命名空间、版本身份及自动更新检查。不借用 Main 登录或设置，不另建网关。Frame F02 API 与权限仍归 Frame；沿用 /labs/lab-frame/api/workspace-io/，其安全契约见 Frame README。发布器采用待译州已验收的按本州 article ID 更新门户机制（9947e82），在统一发布锁下登记静态资源、manifest 和门户；其他 Lab 保持原状。

## 后续职责及数据边界

待译州（lab-translation）负责 translation、保护元素、待译任务及 sentences.json。外部 AI 交付 AI_ID.json。校译州计划负责 transm 数据、答卷导入和浏览、原文校正、译文仲裁及最终互译输出。WP07B 不建立或修改 SQLite；已有 transm 结果及导入功能暂仍由待译州提供，WP07C 接入已验收接口，WP07D 在接管验收后撤除待译州相应功能及写入权。未接管前不新增业务写入端口。禁止直接改上游私有表。

## 验收与运行

构建：node node_modules/vite/bin/vite.js build --config labs/lab-transm/vite.config.mjs。
定向验收：node tests/lab-transm-frame.browser.test.mjs（基于原 Frame 双浏览器回归，另核对品牌、独立设置、版本身份）；python3 -m unittest discover -s tests -p 'test_transm_portal_card.py' -v；原 Frame F02 与设置直接测试。
发布：python3 scripts/transm_frame_publish.py，按联邦构建登记、Git、统一 release manifest 和线上 SHA 门禁。物理 iPad 验收由用户执行。
