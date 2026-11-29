131k：Before/After 回退后小改=是；实时问答删右栏=是；发送按钮=是；Monitoring 重做=是；删柱状图=是；build=通过；Demo 已重载=是；费用 $0

## 完成情况

- **Before/After** 按 `6062c07` 恢复了两张独立的 Before 和 After 卡片，使用共用白底、14px 圆角、细边、阴影和线性图标。左右卡的回答、引用、判分和检索路径起点和底边逐段对齐。Q05 两侧回答框均为 168px，滚动 After 时，下面各段的位置不变。左侧题目列表和右侧两张说明卡底边齐平。切到「全部」可在列表内滚动 50 道题，搜索 Q05 回到一题。两侧引用可打开本机 PDF 原页。[对比组件](../../frontend/src/components/SavedAnswerComparison.tsx) · [布局样式](../../frontend/src/components/SavedAnswerComparison.css) · [首屏](../../output/playwright/131k/01-before-after.png) · [滚动后](../../output/playwright/131k/02-before-after-scrolled.png)
- **Q05** 的「这道题为什么变好」沿用 131g 的共同归因，显示 Query Rewrite + Multi-Query。Q05 在采用的 R1-B 已修好，当时 Top-K 仍为 4。底部配置差异仍显示最终线上版本实际使用的 Top-K 4 → 6，本题关键标签只标 Query Rewrite 和 Multi-Query。保存结果中的证据位置分别为 Before 重排第 6 位、未交付，After Final 第 4 位。[131g 逐题依据](131g-Agent概览.md#q05-归因依据) · [共用归因](../../frontend/src/ui/evolution/repairAttribution.ts) · [界面取数](../../frontend/src/components/SavedAnswerComparison.tsx#L100)
- **实时问答** 删除右栏，保留会话列表，对话面板居中，桌面实测宽 880px。输入区在对话底部，圆角 14px 并带阴影。三张示例卡等宽、底边齐平，带图标和悬停上浮。空输入时发送按钮为浅灰底、灰色图标并禁用，填写后为实心蓝底、白色图标，悬停加深。生成时显示停止方块。历史回答的正文为黑色，文内角标和回答下方的 12px 来源行使用浅灰底。两种引用入口均实测打开 PDF 抽屉。历史样本有四条引用，回答版本可在「AI 助手」上悬停查看。[问答组件](../../frontend/src/pages/AssistantPage.tsx) · [样式](../../frontend/src/pages/assistant.css) · [空状态](../../output/playwright/131k/03-live-empty.png) · [历史回答](../../output/playwright/131k/04-live-history.png)
- **Monitoring** 移除了七天柱状图和「问题怎样回流」说明卡。线上运行卡的四格实测为 **19 条、4.3 秒、95%、0 条**。闭环按线上问答、人工标注、监控 Agent、进入考卷候选池排列，当前显示 **19 条、0 条被标为有问题、0/4、未知**。人工标注节点下显示「暂无」。启动按钮在监控 Agent 节点下，当前不可用。记录表一行 44px，固定表头、内部滚动，题目列宽 30%，每条留一个「查看」，人工标注在记录抽屉内。有问题的记录在有数据时才显示明细表。[监控页面](../../frontend/src/pages/VerificationPage.tsx#L151) · [取数接口](../../backend/app/main.py#L1914) · [首屏](../../output/playwright/131k/05-monitoring.png) · [记录抽屉](../../output/playwright/131k/08-monitoring-record.png)
- **共性要求** 1440、1024 和 390px 均核对了三个页签，无横向滚动。引用使用短文档名和完整页码，悬停可看原文件名。源文表格的结构标记按现有引用格式清洗，空列隐藏。Monitoring 抽屉内打开的引用为 720px 二级抽屉，关闭后原抽屉滚动位置保持。Round 用英文，均分只用于适合的一组配置项，状态和身份标签按内容宽度显示。[浏览器验收](../../output/playwright/131k/acceptance.json) · [二级引用抽屉](../../output/playwright/131k/10-monitoring-citation.png) · [原文表格显示](../../frontend/src/components/answerMarkup.tsx#L38)

## 我是这样理解的

- 任务单允许验收时点示例卡，禁止发送。因此点击示例只填入输入框，用户点发送或按回车才发出请求。停止按钮终止浏览器读取并丢弃迟到响应。现有服务端由后台线程生成回答，浏览器停止后，已经开始的服务端生成仍可能完成。正式验收只操作了未发送状态，停止分支由模拟响应的前端测试覆盖。[问答组件](../../frontend/src/pages/AssistantPage.tsx#L88) · [停止测试](../../frontend/src/inline-runtime.test.tsx) · [现有流式接口](../../backend/app/main.py#L2541)
- 「线上运行」的统计用服务端保存的监控事件。耗时取有记录的中位数，引用率取有引用计数记录的问答。旧本机会话仅在记录列表标「仅本机保存」。截图中的历史对话取自一条真实保存的监控记录，在独立验收浏览器中显示，未写入正式数据。[统计取数](../../frontend/src/pages/VerificationPage.tsx#L37) · [旧会话合并](../../frontend/src/components/chatPresentation.ts) · [浏览器验收](../../output/playwright/131k/acceptance.json)
- 开工点为 `56d0326a`，工作区干净，本单只有开始记录。系列说明实际位于 `指挥/待排/UI改造-131/00-说明.md`。本单用普通文件操作归档，保存和推送由值班脚本接管。[系列说明](../待排/UI改造-131/00-说明.md) · [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build` 和 `git diff --check` 通过。27 个相关测试文件中 201 项通过。扩展测试最初发现 Golden 旧用例仍断言旧页码列文案，开工版本独立复现同一失败。最终选跑排除了这一项。[构建日志](../../output/playwright/131k/build.log) · [测试日志](../../output/playwright/131k/tests-final.log) · [开工版本对照](../../output/playwright/131k/test-golden-start.log)
- 8010 和 5174 由原监管进程重载，最终监听 PID 为 58198 和 59140。后端安全启动参数实测为 `RAG_SAFE_START=1` 和 `UVICORN_LIFESPAN=off`。正式 Demo 实际加载 `index-C8FW-_Ui.js`、`VerificationPage-EIA6clTf.js` 和 `SavedAnswerComparison-DPOjxVnu.js`，共 18 份资源与构建产物逐字节一致。三页首屏出现数据分别用时 0.916、0.865、0.029 秒。10 张 1440×812 截图均保存在本机，验收浏览器已关闭。[验收记录](../../output/playwright/131k/acceptance.json) · [本机截图](../../output/playwright/131k/)
- 验收浏览器只发本机 GET/HEAD，页面异常、HTTP 错误和被拦截请求均为 0。实机发送、保存标注和启动监控 Agent 均为 0 次。执行前后正式数据库 SHA-256、36 张表的行数、Golden、Baseline、实验和线上版本身份，以及账本目录下 18,440 份 JSON 文件摘要均一致。未重跑评测。付费模型调用 0 次，费用 $0。[验收前状态](../../output/playwright/131k/state-before.json) · [验收后状态](../../output/playwright/131k/state-after.json)

## 待回答问题

- **有几道线上问题进入考卷候选池，未知。** 当前候选池接口返回的 50 道题都来自审定题稿的机器检查导入，保存字段缺少可关联的监控事件 ID。监控接口当前有 0 条人工标注的问题，但这不足以证明过去手工导入题目的来源。页面因此显示「未知」。[候选池接口](../../backend/app/main.py#L658) · [监控接口](../../backend/app/main.py#L1914)
