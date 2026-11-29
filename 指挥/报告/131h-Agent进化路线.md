131h：Baseline 灰卡=是；结果前置=是；策略为跑前=是；流水线图=是；黑色减淡=是；build=通过；Demo 已重载=是；费用 $0

## 进化路线

- 轮次选择复用 FilterCards。Baseline 起点为 42/50 的灰色禁用卡。Round 1 显示采用 R1-B、45/50，Round 2 显示沿用 R1-B、45/50，Candidate D 显示 47/50、已发布。选中轮次使用浅蓝底和蓝边。 [筛选卡](../../frontend/src/ui/FilterCards.tsx) · [轮次和采用数据](../../frontend/src/ui/evolution/workbenchData.ts)
- 三个视图都按「本轮方案 → 方案实测对比 → Agent 策略 → 这一轮要修的题」排列。三张方案卡底边对齐，增加了清楚的修好与弄坏对照口径。卡里保留参数改动、答对、修好、弄坏、Hard Gate、针对题号和详情入口。改动标签复用均分行，题号按自身宽度排列。R1-B 和 Candidate D 的采用卡使用浅蓝底和蓝边。 [路线页面](../../frontend/src/ui/evolution/WorkbenchRoute.tsx) · [卡片样式](../../frontend/src/pages/evolution.css)
- 保留实测表。浏览器实测普通行的答对条、耗时条及通过方块为 `#D2D2D7`，未通过方块为白底灰边。采用行的答对条、耗时条和通过方块为 `#0071E3`。三个视图在 1440、1024、390px 宽度下均无横向滚动，表格整列缺数据时会隐藏。 [表格与取数](../../frontend/src/ui/evolution/WorkbenchRoute.tsx) · [配色](../../frontend/src/pages/evolution.css)
- SVG 流水线用五个节点显示知识库、候选池、Rerank、Top-K、生成回答，每个节点下方显示问题数。Round 1 的 Q21、Q25 挂在候选池，Q29 挂在 Rerank，Q05、Q06、Q08、Q24、Q27 挂在 Top-K。Round 1 的 Q05、Q25、Q27 与 D 的 Q08、Q24 实测为蓝边。Round 2 沿用底座，其 5 道剩余题均为浅灰。 [诊断接口](../../backend/app/main.py#L1771) · [流水线](../../frontend/src/ui/evolution/WorkbenchRoute.tsx)

## 跑前策略与实测对账

| 视图 | 跑前记录 | 本轮结论 |
| --- | --- | --- |
| Round 1 | Baseline 8 道错题中，6 道在候选池但关键证据未交给模型，2 道没有找到必要证据。R1-A 增加交付段数，R1-B 用 Query Rewrite 和 Multi-Query 补召回，R1-C 试关键词重排。 | R1-B 合格并获采用，45/50，新增错题 0。R1-A 弄坏 Q50，R1-C 弄坏 10 道。 |
| Round 2 | R1-B 还错 5 道。Agent 参考上一轮的安全回退和试错，保留原重排。R2-A 再试 Top-K 6，R2-B 放大候选池，R2-C 提高关键词权重。Q21 转工程处理。 | R2-C 合格同分，保存的采用方案仍为 R1-B。R2-A 弄坏 Q50，R2-B 相对 R1-B 弄坏 5 道。 |
| Candidate D | R1-B、R2-C 均合格后触发组合，底座为 R1-B，并入 R2-A 实测过的 Top-K 6，用 Safe 提示缓解已经观察到的 Q50 风险。计划修好 Q06、Q08、Q24、Q29。 | 相对底座命中 Q08、Q24，Q06、Q29 未兑现，来源方案中答错的 Q50 恢复答对。相对 Baseline 修好 5 道、新增错题 0，答对 47/50，11/11 项门槛通过。 |

观察、假设、行动用三列卡显示，底部另写一条「本轮结论」。策略来源是实验 `EXP-20261127161008706100` 的 `strategy126c.rounds.1.plan`、`rounds.2.plan`、`rounds.2.d` 及候选保存的 `reasoning`。上一轮实测只作为下一轮跑前输入。结论和对账来自 `review`、`d_review` 与 `ledger` 中保存的判定。 [取数](../../frontend/src/ui/evolution/workbenchData.ts) · [规划和复盘写入](../../backend/app/agent126c_workflow.py)

## 抽屉和概览修正

- Candidate 抽屉复用共用卡片阴影和图标。D 的四枚配置标签等宽，50 道题使用与 Baseline 相同的方块样式。点击 Q24 后可打开保存的 Baseline 和 D 的回答对照。 [抽屉](../../frontend/src/ui/evolution/WorkbenchCandidate.tsx) · [方块样式](../../frontend/src/ui/components.css)
- Agent 概览「已发布」节点补「线上运行 · 可回滚到 Baseline」。Q06、Q21、Q29 各用一行简短根因、一行下一步，悬停或键盘聚焦可看保存的根因原文。核对 8 行修复矩阵，行距为 36px。 [概览](../../frontend/src/ui/evolution/AgentOverview.tsx) · [矩阵样式](../../frontend/src/pages/evolution.css)
- Baseline 逐题抽屉实测 Q05、正向、跨段综合的标签均按自身宽度左对齐。共享抽屉通过配置标签入口启用均分，通用身份标签入口保持左对齐。 [Baseline 逐题](../../frontend/src/ui/baseline/BadCaseDetail.tsx) · [共享抽屉](../../frontend/src/components/Dialog.tsx)

## 我是这样理解的

- Round 2 三张卡展示当轮实测的 R2-A、R2-B、R2-C。实际沿用的 R1-B 采用态标在实测表的 R1-B 行。
- D 的「并入 + 调节」中间卡标注 R2-A 的实测来源，详情打开 R2-A。Safe 与 Top-K 的组合成绩以右侧 Candidate D 的实测为准。流水线用本轮底座的错题诊断作对照，按采用方案的逐题判定上色。Q29 的证据在候选池出现、在重排结果缺失，因此挂在 Rerank。
- 接手时工作区干净，`2ec6388a` 仅有开始记录，报告和历史目录均无 131h 半成品。Git 只用于查看，保存和推送交给值班脚本。 [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build`、`git diff --check` 通过。9 个相关测试文件共 54 项通过，包括无跑前记录时的显示、轮次切换、抽屉、Baseline 和既有 Agent 页签。 [回归测试](../../frontend/src/agent-restoration.test.tsx)
- 原监管脚本完成重载。8010 后端 PID 52109 → 53436，5174 preview PID 52089 → 53895。Chrome 执行 47 项检查全部通过，8 个一级页面可打开。20 个浏览器资源与 `frontend/dist` 逐字节相同，路线页读取 `EvolutionPage-CSHYWfi_.js`。HTTP 错误、脚本异常和非只读拦截均为 0，验收浏览器已关闭。 [后端监管](../../scripts/supervise_api.sh) · [前端监管](../../scripts/supervise_web.sh)
- 本机 `output/playwright/131h/` 有 7 张截图。Round 1、Round 2、Candidate D 各有首屏和全长截图，另有 `candidate-d-drawer.png`。同目录有构建、测试和浏览器核对记录。 [本机产物忽略规则](../../.gitignore)
- 后端保持安全启动并关闭启动恢复钩子。执行前后正式 Golden `GD-20261126192708`、Baseline `EVAL-20261126212249302614`、实验 `EXP-20261127161008706100`、线上版本 `production-20261128113928` 的身份一致。正式数据库 SHA-256、36 张表的行数、10 个账本目录文件的 SHA-256 均一致，WAL 为 0 字节。评测重跑 0 次，DeepSeek 调用 0 次，其他付费模型调用 0 次，费用 $0。 [工作区身份接口](../../backend/app/main.py#L349)

## 待回答问题

无。
