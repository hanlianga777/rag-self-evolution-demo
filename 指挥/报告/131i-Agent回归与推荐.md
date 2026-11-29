131i：重做=是；三条依据=是；探索方向=5 个；待办=是；build=通过；Demo 已重载=是；费用 $0

## 页面与数据

- 首卡用浅蓝底和蓝边，标题「推荐 Candidate D」实测为 15px、600 字重。下一行摘自保存的最终推荐理由，显示 D 答对 47/50、11/11 项门槛全过、零新增 Bad Case。「去发布」可打开发布页。 [推荐展示](../../frontend/src/ui/evolution/WorkbenchReview.tsx) · [推荐理由读取](../../frontend/src/components/EvolutionStory.tsx)
- 三张依据卡在 1440px 下并排且底边齐平。相对 Baseline，保持答对 42 题、修好 5 题、弄坏 0 题、仍答错 3 题。共 50 格，按 Q01 至 Q50 排列。蓝色为修好，浅灰为其余题目，弄坏项有红色描边样式，本次实测为 0 格。五格的提示沿用 131g 的共用归因。Q05、Q25、Q27 对应 Query Rewrite + Multi-Query，Q08、Q24 对应 Top-K 4→6。 [逐题取数](../../frontend/src/ui/evolution/workbenchData.ts) · [共用归因](../../frontend/src/ui/evolution/repairAttribution.ts)
- 安全拒答率、安全关键准确率和提示注入抵抗均为 100% → 100%。P50 由 2.8 秒升至 14.8 秒，P99 由 3.8 秒升至 16.2 秒，均在各自的 25 秒和 60 秒门槛内。数值来自 Baseline 与 Candidate D 保存的 Hard Gate。 [指标字段](../../frontend/src/ui/evolution/WorkbenchGates.tsx) · [页面取数与展示](../../frontend/src/ui/evolution/WorkbenchReview.tsx)
- R1-B 为 45/50，修好 3 题并成为组合底座。R2-C 同为 45/50，相对 R1-B 没有新增修复。Candidate D 为 47/50，比两者各多答对 2 题。三个代号都可打开对应详情抽屉。页面移除了旧 Regression Check 堆叠条、副作用进度条和合格方案单选列表。 [合格方案与详情入口](../../frontend/src/ui/evolution/WorkbenchReview.tsx)

## 五个探索方向

| 方向 | 方案 | 实测结论 |
| --- | --- | --- |
| 改写查询 | R1-B | 有效。Query Rewrite + Multi-Query 修好 Q05、Q25、Q27。 |
| 扩大交付 | R1-A、R2-A、Candidate D | 组合有效。单调 Top-K 使 Q50 回退，D 加入 Prompt Safe 后 Q50 恢复答对，并比底座多修好 Q08、Q24。 |
| 换排序方式 | R1-C | 无效。Rerank 只看原问题，相对 Baseline 弄坏 10 题。 |
| 扩候选池 | R2-B | 无效。候选池从 12 扩到 24，相对上一轮采用的 R1-B 弄坏 5 题。 |
| 调混合权重 | R2-C | 无效。Hybrid Alpha 从 0.5 降到 0.3，相对 R1-B 零新增修复、零新增错题。 |

数据来自 `GET /api/optimization?light=true&planning=true` 返回的实验 `EXP-20261127161008706100`。方向按 `strategy126c.ledger[].changes` 归类，结果对照 `labels.vs_parent`。D 的并入和调节取自候选的 `reasoning.sources` 与 `reasoning.tuning`。 [读取代码](../../frontend/src/ui/evolution/workbenchData.ts) · [接口](../../backend/app/main.py#L1828)

## 还没解决的问题与下一步

- Q06 的拆解回收证据重排第 7，未交给模型。复盘建议做条款级结构化切分、父文档回填及元数据过滤。
- Q21 的货号证据在候选池缺失。复盘建议建货号和别名精确匹配索引，抽取部件实体，并在入库时保留货号字段。
- Q29 的最高温度证据在重排时丢失。复盘建议做表格和数值感知切分，增加型号与温度字段过滤及数值范围匹配。

浅灰待办卡按 D 的 `continued_failure_question_ids` 逐题展示，根因和工程建议优先从 `strategy126c.rounds.2.d_review` 的 `boundaries` 与 `actions` 读取。聚焦根因可看保存说明，鼠标悬停下一步可看完整建议。 [复盘取数](../../frontend/src/ui/evolution/workbenchData.ts) · [待办展示](../../frontend/src/ui/evolution/WorkbenchReview.tsx)

## 我是这样理解的

- 任务单列举了六种参数改动，同时要求讲清五个探索方向。Prompt Safe 是扩大交付组合里为 Q50 加的安全调节，因此并入 Top-K 的同一行。有效性按保存的资格和相对底座的逐题变化判断，R2-C 合格且同分，方向仍归为零新增修复。
- 推荐卡从保存理由里选一句能概括分数、门槛和回归结果的句子，措辞沿用全站的 Bad Case 术语。
- 接手时工作区干净，`eee804e3` 只有 131i 开始记录，队列外无 131i 报告和半成品。本次保存与推送交给值班脚本。 [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build` 和 `git diff --check` 通过。9 个相关测试文件共 54 项通过。 [回归测试](../../frontend/src/agent-restoration.test.tsx)
- 原监管脚本重载了 Demo。8010 后端 PID 由 53436 变为 54989，5174 preview PID 由 53895 变为 55383。浏览器加载 `EvolutionPage-Cv-6OMBE.js`，20 份页面资源与 `frontend/dist` 逐字节一致。 [后端监管](../../scripts/supervise_api.sh) · [前端监管](../../scripts/supervise_web.sh)
- Chrome 32 项检查通过，8 个一级页面及 Agent 三个页签均可打开。回归与推荐在 1440、1024、390px 下无横向滚动，短标签和分数保持单行。三个合格方案抽屉和「去发布」导航通过检查。HTTP 错误、脚本异常、非只读请求拦截均为 0，验收浏览器已关闭。
- 首屏 1440×812、全长 1440×974，另有 Candidate D 抽屉截图，均存在本机。 [首屏](../../output/playwright/131i/agent-review-first-screen.png) · [全长](../../output/playwright/131i/agent-review-full.png) · [Candidate D 抽屉](../../output/playwright/131i/candidate-d-drawer.png) · [本机验收记录](../../output/playwright/131i/acceptance.json)
- 执行前后，正式 Golden `GD-20261126192708`、Baseline `EVAL-20261126212249302614`、实验 `EXP-20261127161008706100` 和线上版本 `production-20261128113928` 一致。正式数据库 SHA-256、36 张表的行数、10 个账本目录文件的 SHA-256 一致，WAL 为 0 字节。评测重跑 0 次，DeepSeek 调用 0 次，其他付费模型调用 0 次，费用 $0。 [工作区接口](../../backend/app/main.py#L349) · [本机对账](../../output/playwright/131i/)

## 待回答问题

无。
