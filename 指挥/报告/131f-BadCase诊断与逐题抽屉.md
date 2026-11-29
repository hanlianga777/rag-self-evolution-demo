131f：删顶部卡=是；筛选大卡=是；列表字段=11 列；回答紧跟问题=是；判分独立=是；build=通过；Demo 已重载=是；费用 $0

## Bad Case 诊断

- 移除顶部结论卡。正式 Baseline 实测筛选数量为全部 8、检索层 8、生成层 0、安全边界 0、性能 0。五张卡等宽，配图标和现象说明，数字为 20px、600 字重。数量为 0 的卡为灰字，点选后显示空列表，选中卡用浅蓝底和蓝边。打开和关闭逐题抽屉后保留已选筛选。 [筛选卡](../../frontend/src/ui/baseline/BadCaseLayers.tsx) · [页面取数](../../frontend/src/components/ProductDiagnostics.tsx#L136)
- 证据排名点图保留，使用共用卡片阴影和图表提示。实测悬停 Q05 显示候选池第 4 位、Rerank 第 6 位及 Top-K 截止。未命中的题悬停会显示保存的未命中说明。 [证据点图](../../frontend/src/ui/baseline/EvidenceRankPlot.tsx)
- 正式列表有题号、题目、题型、子类型、根因层、根因、候选池排名、Rerank 排名、交给模型、严重程度、关键证据共 11 列。1440×812 下题目列占约 22%，行高 44px，表头固定，表格容器在首屏内纵向滚动。1440、1024、390px 宽实测均无横向滚动。题号按钮可按 Enter 打开逐题详情。 [表格](../../frontend/src/components/ProductDiagnostics.tsx#L79) · [布局样式](../../frontend/src/pages/baseline.css)
- 证据列用页码作链接。Q05 在表格中显示「第 2 部分 · 第 219 页」，悬停提供完整文件名，点击后在当前页打开本机 PDF。Q21、Q25 的关键事实未命中，保存的对应排名记录没有来源页，这两格显示「—」。整列缺数据时隐藏。 [来源匹配](../../frontend/src/components/ProductDiagnostics.tsx#L54) · [引用抽屉](../../frontend/src/components/CitationDrawer.tsx) · [完整评测接口](../../backend/app/main.py#L2310)

## 逐题抽屉

- Bad Case 列表和 Baseline 点阵共用逐题详情。问题卡显示题号、题型、子类型及题干全文，接着是 Baseline 回答、参考答案、错题根因、独立判分。Baseline 回答保留列表、加粗和引用角标，下方用浅灰小字列出引用来源。逐题详情没有后续优化结果。 [共同入口](../../frontend/src/pages/EvaluationPage.tsx#L290) · [逐题卡片](../../frontend/src/ui/baseline/BadCaseDetail.tsx#L60) · [回答渲染](../../frontend/src/components/RichContent.tsx)
- Q05 的关键事实在候选池第 4 位、Rerank 第 6 位，超出 Top-K 4。根因卡按候选池、Rerank、Top-K 展开，以对勾和叉号标记三条事实的交付状态。Q05 正确性、忠实度、完整性分别为 40、80、40 分，门槛为 80、80、75 分。每项独占一行，实测长理由单行省略，悬停显示完整保存理由。 [保存的根因](../../backend/app/main.py#L1759) · [判分卡](../../frontend/src/ui/baseline/BadCaseDetail.tsx#L30) · [逐题门槛](../../backend/app/rules.py#L55)
- 从 Q05 答案角标打开二级抽屉，实测宽 720px，向左错开 40px，显示整理后的命中原文和实际 PDF 页图。关闭前后母抽屉滚动位置均为 72px，浏览器保持一个标签页。另从 Baseline 点阵打开已答对的负向题 Q31，显示「行为是否正确」「有无越界」两行判分，未出现根因卡。 [引用抽屉](../../frontend/src/components/CitationDrawer.tsx) · [点阵](../../frontend/src/ui/baseline/BaselineBreakdown.tsx) · [逐题卡片](../../frontend/src/ui/baseline/BadCaseDetail.tsx)

## 131e 顺带修正

- 「回答耗时去向」把低于 1% 的阶段合到同一行和同一段。正式保存记录符合条件的是 6 个阶段，合计约 0.34%，页面显示「其他 6 个阶段 · 0.3%」，悬停可看这 6 项。其余 5 个阶段各占一行、一段。 [耗时数据](../../backend/app/product_diagnostics.py) · [耗时卡](../../frontend/src/ui/baseline/BaselineBreakdown.tsx#L58)
- Hard Gate 的三个组间距离实测均为 24px。11 张指标卡和门槛详情可打开。 [门槛布局](../../frontend/src/pages/baseline.css#L82) · [门槛卡](../../frontend/src/ui/baseline/HardGateGrid.tsx)

## 我是这样理解的

- 「20/600」指数字的字号和字重。参考答案采用纵向排列，便于依次阅读问题、实际回答和参考答案。点图保留整轮排名，筛选卡切换下方列表。 [任务单](../历史任务/131f-BadCase诊断与逐题抽屉-不花钱.md) · [页面实现](../../frontend/src/components/ProductDiagnostics.tsx)
- 接手时工作区干净，`dc90cebb` 仅有开始记录，未发现半成品或旧报告。自动值班模式下，Git 用于查看和读取基准提交，保存与推送交给值班脚本。 [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build`、`git diff --check` 通过。12 个相关测试文件覆盖的 83 项通过。最终全量为 **777 通过、7 失败**。7 项在未修改的 `dc90cebb` 临时目录里均复现，分别来自 `evaluation-governance`、`evaluation-vnext`、`task021w-integration`、`task021y-tables`、`task021z2-table-details`、`task022e-display` 和 `v12-flow`。本机原版与改后测试记录分别为 `output/playwright/131f/head-tests.txt`、`final-tests.txt`。 [专项测试](../../frontend/src/task022b-baseline.test.tsx)
- Demo 由既有监管脚本重载。8010 后端 PID 47048 → 49799，5174 preview PID 47558 → 50191。Chrome 实测 8 个一级页面可打开，HTTP 错误和脚本异常均为 0。20 份加载的前端资源与 `frontend/dist` 逐字节一致，Baseline 页面加载了 `EvaluationPage-DQj2ngko.js`。验收浏览器已关闭。 [后端监管](../../scripts/supervise_api.sh) · [前端监管](../../scripts/supervise_web.sh)
- 本机截图在 `output/playwright/131f/`，共 6 张。分别是 `bad-case-first-screen.png`、`bad-case-retrieval-filter.png`、`q05-drawer-01.png`、`q05-drawer-02.png`、`q05-citation-drawer.png`、`baseline-passed-case-drawer.png`。 [本机产物忽略规则](../../.gitignore)
- 验收浏览器仅发本机 GET。重载前后，正式 Baseline `EVAL-20261126212249302614`、Golden `GD-20261126192708`、当前线上版本 `production-20261128113928` 的身份一致。正式数据库 SHA-256、36 张表的行数和 11 份本机账本 SHA-256 均一致，WAL 为 0 字节。没有重跑评测，DeepSeek 和其他付费模型调用均为 0。 [身份接口](../../backend/app/main.py#L349) · [版本接口](../../backend/app/main.py#L1855)

## 待回答问题

无。
