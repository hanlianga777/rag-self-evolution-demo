131g：结论先行=是；删耗时散点=是；按根因分组=是；Q05 归因核对=R1-B 的 Query Rewrite + Multi-Query，Top-K 当时仍为 4；build=通过；Demo 已重载=是；费用 $0

## Agent 概览

- 首卡用浅蓝底和蓝边，左侧先说结论，右侧显示修好 5/8、新增错题 0、答对 42 → 47/50、实测 2 轮共 7 个方案。关键数字首次显示时从 0 开始计数，系统启用减少动态效果时直接显示最终值。已移除「答对题数与回答耗时」散点图。数据取自当前 Baseline、实验 `EXP-20261127161008706100` 的实测记录，以及生效版本 `production-20261128113928`。 [页面](../../frontend/src/ui/evolution/AgentOverview.tsx)
- Baseline 中「排名靠后、没交给模型」共 6 道，修好 Q05、Q08、Q24、Q27。「没检索到」共 2 道，修好 Q25。各题标签用绿勾或灰叉表示结果，三张卡底边对齐。未修好项逐题显示复盘原因和下一步：Q06 的拆解回收证据仍排在第 7 位，建议按文档聚合重排前 10。Q21 缺少装置货号证据，建议用精确匹配索引或词典召回。Q29 的温度证据在重排结果中缺失，建议为没有重排分的候选保留原文匹配分。分组来自 `GET /api/bad-cases?light=true` 的 `bad_case_fault.code`，下一步来自 Round 2 的 `review.boundaries`、`review.actions`。D 的保存逐题记录也证实这三题的关键证据未交付。 [分组与复盘展示](../../frontend/src/ui/evolution/AgentOverview.tsx)
- 五个路线节点依次为 Baseline、Round 1、Round 2、Candidate D、已发布。Baseline 是灰色静态节点，另外四个入口跳到相应轮次，「已发布」定位 Candidate D。Round 1 实测 3 个方案，采用唯一合格的 R1-B，45/50。Round 2 实测 3 个方案，R2-C 合格且同为 45/50，复盘的 `winner_id` 仍为 R1-B。D 来源为 R1-B、R2-A 实测的 Top-K 4→6 以及 Prompt Safe。来源为 `strategy126c.rounds`、D 的 `reasoning.sources` 和 `reasoning.tuning`。 [路线入口](../../frontend/src/pages/EvolutionPage.tsx) · [轮次取数](../../frontend/src/ui/evolution/workbenchData.ts)
- 矩阵位于进化路线下方，完整显示 8 行，列为 Baseline、Round 1 · R1-B、Round 2 · 沿用 R1-B、Candidate D。每列按这一步实际采用方案的保存判定显示对错。来源为正式 Baseline 的 8 道错题和 `strategy126c.ledger[].passed`。 [矩阵](../../frontend/src/ui/evolution/AgentOverview.tsx)

## Q05 归因依据

- Baseline `EVAL-20261126212249302614` 的 Q05 答错，关键货号证据在候选池第 4 位、重排第 6 位，未交给模型。R1-B `EVAL-20261127161802638070` 只打开 Query Rewrite、将 Multi-Query 设为 2，Top-K 仍是 4。保存的 Q05 关键货号证据进入候选池第 2 位并最终交给模型，Final 为第 4 位，逐题最终判定为答对。D `EVAL-20261127200738515730` 延续这次修复。来源为三个评测的逐题接口 `GET /api/evaluations/{run_id}/cases/{question_id}?include_claim_coverage=true`、保存的配置，以及 R1-B 的 `vs_parent.fixed`。 [逐题接口](../../backend/app/main.py)
- 原先的总览取账本中最早出现的修复，先命中了 R1-A 的 Top-K 4→6。现在总览、Agent 概览和问答验证共用同一份沿最终方案父链追溯的归因。Q05、Q25、Q27 显示 Query Rewrite + Multi-Query。Q08 和 Q24 的采用路线在 D 才修好，均有相同 Top-K 改动的单参数实测支持，分别见 R2-A 和 R1-A。D 的保存组合仍包括 Prompt Safe。 [共用归因](../../frontend/src/ui/evolution/repairAttribution.ts) · [早期实测记录](127b.md) · [D 的发布记录](128b.md)

## 我是这样理解的

- 矩阵放在路线下方，让听众先听结论和根因，再看方案如何演进，最后逐题核对。Round 2 同时标出当轮合格方案和正式沿用的方案。Q06 的复盘提出两条方向，页面选用按文档聚合重排这条，因为现有 D 已经使用 Top-K 6。 [任务单](../历史任务/131g-Agent概览-不花钱.md)
- 接手时工作区干净，`6072e0fe` 只有任务开始记录。未发现 131g 半成品或旧报告，直接复用已保存的 E8 评测。 [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build`、`git diff --check` 通过。9 个相关测试文件共 61 项通过。新增回归断言先复现了未采用的 Top-K 方案被误当成主线逐题归因，修复后通过。 [归因回归测试](../../frontend/src/task033d-overview.test.tsx)
- Demo 由原监管脚本重载。8010 后端 PID 49799 → 52109，5174 preview PID 50191 → 52089。Chrome 打开 8 个一级页面，Agent 的三个 tab 可打开，四个路线入口选中对应轮次。浏览器逐项核对了 8 行矩阵和五道题在总览、Agent 概览、问答验证中的统一归因。加载的 20 份资源与 `frontend/dist` 逐字节一致，Agent 概览加载 `EvolutionPage-DwKXMCsg.js`。HTTP 错误和页面脚本异常均为 0，验收浏览器已关闭。 [后端监管](../../scripts/supervise_api.sh) · [前端监管](../../scripts/supervise_web.sh)
- 浏览器在 1440、1024 和 390px 三种宽度核对 Agent 概览，无横向滚动。初次验收发现窄屏网格被内容撑宽 26px，修正网格列的最小宽度后复测通过。实测桌面三卡底边齐平，默认动效下修好数从 0 计到 5，减少动态效果模式直接显示 5。截图存于本机 `output/playwright/131g/`，首屏为 `agent-overview-first-screen.png`，滚动视图为 `agent-overview-scrolled.png`，全长为 `agent-overview-full.png`。 [页面布局](../../frontend/src/pages/evolution.css) · [截图忽略规则](../../.gitignore)
- 验收浏览器只发 GET。执行前后正式 Golden、Baseline、实验和发布版本身份一致，正式数据库 SHA-256、36 张表的行数和 10 份本机账本目录文件的 SHA-256 一致，WAL 为 0 字节。没有重跑评测，DeepSeek 和其他付费模型调用均为 0。Git 只用于查看，保存和推送由值班脚本负责。 [工作区身份接口](../../backend/app/main.py#L349) · [值班规则](../README.md)

## 待回答问题

无。
