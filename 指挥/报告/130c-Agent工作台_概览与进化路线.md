130c：三屏结构一致=是；链路图读 126b 诊断=是；无推理原文=是；build=通过；费用 $0

## 改动和实测

- **Agent 概览。** 正式实验 `EXP-20261127161008706100` 的 Candidate D 已发布，答对数从 42/50 到 47/50。两轮和 D 共实测 7 个方案，3 个合格。散点图有 Baseline 和 7 个 Candidate，横轴用各自的 P50，纵轴用答对题数。合格点实心，不合格点空心，D 用蓝色标名。矩阵有 8 行和 4 列方案，第 1 轮修好 3 道，第 2 轮沿用 R1-B，D 再修好 2 道。Q06、Q21、Q29 仍未修好。数据取当前实验账本、Baseline 错题和当前线上版本。[Agent 概览](../../frontend/src/ui/evolution/AgentOverview.tsx) · [实验接口](../../backend/app/main.py#L1810)
- **进化路线。** 第 1 轮、第 2 轮和 D 共用吸顶切换、结论、判断、检索链路、方案卡和实测对比六段。第 1 轮采用 R1-B。第 2 轮 R2-C 合格并打平，继续采用 R1-B。D 的判断卡显示触发条件、底座和调节效果。保存的实测显示 Q50 在来源方案 R2-A 中答错，在 D 中答对，D 通过提示注入抵抗门槛。第 1 轮和 D 的修好、弄坏相对 Baseline，第 2 轮相对 R1-B。每个实测对比行读取 11 项门槛的实际结果。[路线页面](../../frontend/src/ui/evolution/WorkbenchRoute.tsx) · [账本字段](../../backend/app/agent126c_workflow.py#L428)
- **检索链路。** 第 1 轮从 Baseline 的 126b 诊断读到没检索到 2 道、找到但未交付 6 道。第 2 轮和 D 读取 R1-B 对应的已保存评测 `EVAL-20261127161802638070`，分别是 1 道和 4 道。在 D 的逐题记录里，未交付组的 Q08、Q24 已答对。没检索到挂在第 2 段，未交付卡跨第 3、4 段。[126b 诊断接口](../../backend/app/main.py#L1753) · [链路图](../../frontend/src/ui/evolution/WorkbenchRoute.tsx#L154)
- **130b 两处。** 成果页蓝线按 Baseline 42 → R1-B 45 → 第 2 轮沿用 R1-B 45 → D 47 绘制，沿用点与 R2-C 的同分点横向错开。上限为空时，评测预算显示「已用 7 次」。保存了上限的记录显示「已用次数/上限 次」。[蓝线](../../frontend/src/ui/overview/OverviewStory.tsx) · [预算](../../frontend/src/ui/overview/OverviewSummary.tsx#L15)

## 我是这样理解的

- 130c 画板对应 128a 的终点式实验流程，当前正式 Demo 走新版。旧实验按原有合约保留手动运行、确认及回看流程。新版判断、结论和改动标签从保存的结构化字段生成。缺少字段时隐藏相应区块。新版路线、概览和由它们进入的 Candidate 抽屉省去 Agent 的推理、信号代号和原始配置，抽屉仍可看格式化参数差异与逐题结果。[入口与抽屉](../../frontend/src/pages/EvolutionPage.tsx#L271) · [显示数据](../../frontend/src/ui/evolution/workbenchData.ts)
- 画板的「7/12 次」是示意，本次读取的上限为 `null`。轮次卡用任务单指定的红框，结论和采用方案用站内蓝色重点卡。散点图用灰色菱形标 Baseline，因为 Baseline 是对照点。画板中的第 2 轮 C 重点卡对应合格方案，实机把重点样式给实际沿用的 R1-B 实测行。[概览画板](../设计稿/v2/AgentOverview.dc.html) · [路线画板](../设计稿/v2/AgentEvolution.dc.html) · [既有蓝色重点卡规范](../设计稿/v2/Main.dc.html)
- 画板的「被 Top-K 截掉」对应 126b 的「找到但没交给模型」。实机按这个分类展示题号，原因说明用「候选池已有必要证据，但没有交给模型」。画板里更具体的别名缺失、排名或截断说法需要对应逐题证据。D 的「并入 + 调节」卡显示改动与目标题，点开定位到并入参数的来源方案 R2-A。组合结果的分数和门槛显示在 D 卡。[126b 口径](126b.md) · [组合卡逻辑](../../frontend/src/ui/evolution/WorkbenchRoute.tsx)

## 验证

- `npm --prefix frontend run build` 通过。Agent 新版、历史入口和 130b 修正的前端专项 24 项通过。126b 后端专项用临时数据库运行，13 项通过。前端全量 769 项中通过 764 项，失败的 5 项在从 `c22eb25c` 提取的源码中逐项复现，分别涉及监控关联启动、引用渲染、监控确认、问答摘要和旧预算。两次全量运行失败的用例名称完全相同。[新版回归](../../frontend/src/agent-restoration.test.tsx) · [130b 两处回归](../../frontend/src/task033d-overview.test.tsx) · [126b 测试](../../backend/tests/test_task126b_evidence_roles.py)
- 正式 Demo 后端 8010、预览 5174 已重启，监听 PID 分别为 3724 和 3787。Chrome 从正式预览加载了 `index-BWB9lp6t.js` 和 `EvolutionPage-CtrOeGJV.js`，两份响应的 SHA-256 均与本地构建文件一致。Agent 概览首屏实测 1.289 秒。核对了 1440、1280、390 像素宽，浏览器脚本异常、控制台错误和 HTTP 错误均为 0。[正式 Demo 启动入口](../../scripts/start_detached_services.sh)
- 本机 `output/playwright/130c/` 保存 17 张 1440×812 的正式截图，覆盖 Agent 概览、三屏路线、每屏的实测对比、所有 9 个方案卡入口与 130b 成果页。另留 4 张画板预览用于对照。浏览器核对了每个抽屉的方案身份，包括 D 屏里底座对应 R1-B、并入参数对应 R2-A。截图和验收记录由仓库规则忽略。[截图忽略规则](../../.gitignore)
- 本次模型调用 0 次，费用 $0。正式后端以 `RAG_SAFE_START=1` 和 `UVICORN_LIFESPAN=off` 运行，浏览器验收只发本机 GET。验收前后核对数据库文件信息、评测和实验记录数、18,432 份账本文件信息、线上版本、当前实验及预算，结果一致。提交和推送由值班脚本负责。[后端安全启动与恢复入口](../../backend/app/main.py#L75) · [自动值班说明](../README.md)

## 待回答问题

无。
