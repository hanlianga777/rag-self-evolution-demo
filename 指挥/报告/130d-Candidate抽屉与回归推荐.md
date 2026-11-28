130d：A/B/C/D 抽屉同格式=是；无流水长表=是；build=通过；费用 $0

## 完成情况

- 先修了 130c 审核指出的四处。进化路线选中轮次使用 `#EAF3FE` 底色和 1px `#0071E3` 边框，复查全站选中态样式后未发现其他红边框。三屏主句都补上「弄坏 0 题」。第 1 轮补充了 R1-A 的防注入问题和 R1-C 弄坏 10 题的结果。第 2 轮说明 R2-C 合格并打平、R1-B 的 P50 更短。D 屏交代 R1-B 底座、R2-A 的 Top-K 改动、Safe 调节和 Q50 的恢复。概览散点的 8 个点全部标名。修复矩阵用白底红叉显示答错、灰底绿勾显示答对。[路线结论](../../frontend/src/ui/evolution/WorkbenchRoute.tsx#L94) · [散点与矩阵](../../frontend/src/ui/evolution/AgentOverview.tsx#L39) · [选中样式](../../frontend/src/pages/evolution.css#L218)
- 正式 Demo 的两轮 A/B/C 和 D 共 7 个方案使用同一抽屉。每个抽屉有名字、单行改动标签、资格、四格结论、2×2 原因、英文参数及来源、三组题号、10×5 题格和三组 Hard Gate。移除了新版抽屉的逐题流水长表和空回归追踪。点击题格可看题干和判定变化，再打开对应方案与 Baseline 的两份保存回答。实机核对了 R1-A 新增错题 Q50 和 D 修好的 Q08。[方案抽屉](../../frontend/src/ui/evolution/WorkbenchCandidate.tsx#L67) · [逐题比较来源](../../backend/app/main.py#L2315) · [回答对比入口](../../frontend/src/pages/EvolutionPage.tsx#L388)
- 回归与推荐页显示保存推荐、每个合格方案的四段堆叠条、带门槛竖线的 5 项安全和速度指标，以及合格方案单选列表。正式实验 `EXP-20261127161008706100` 推荐 D。相对 Baseline，D 保持答对 42 题、修好 5 题、弄坏 0 题、仍答错 3 题。R1-B 和 R2-C 各保持 42 题、修好 3 题、弄坏 0 题、仍答错 5 题。D 的安全指标为 100% → 100%，P50 为 2.8 → 14.8 秒，P99 为 3.8 → 16.2 秒，两项耗时均在保存门槛内。「去发布」已验证能打开发布页。[回归与推荐](../../frontend/src/ui/evolution/WorkbenchReview.tsx#L22) · [堆叠条口径](../../frontend/src/ui/evolution/workbenchData.ts#L132) · [门槛显示](../../frontend/src/ui/evolution/WorkbenchGates.tsx#L13)

## 我是这样理解的

- 130d 的两张画板对应 130c 已接入的 128a 终点式工作台。旧实验保留原有报告确认、运行及回看入口。「相对上一版」按进轮时的当前最优比较，D 则和组合底座比较。答对首格、题目变化和回归堆叠条统一以 Baseline 为对照。例如 R2-B 相对 R1-B 少答对 5 题，和 Baseline 比则新增 2 道错题。[工作台入口](../../frontend/src/pages/EvolutionPage.tsx#L364) · [比较口径](../../frontend/src/ui/evolution/workbenchData.ts#L128)
- 抽屉按实际保存的参数和值写来源。A/B/C 的「发现」取保存的目标题号和可匹配诊断，「假设」用改动类型说明要验证的机制，「预期」取评测前保存的预测题号。D 的 Q50 说明来自来源方案和 D 的保存结果。数据缺失时给出简短空状态。逐题对比要求两份评测完成、Judge 身份和冻结题卷一致。[抽屉数据与检查](../../frontend/src/ui/evolution/WorkbenchCandidate.tsx#L31)
- 对照 `CandidateDrawer`，实机增加当前工作台背景，标题直接标方案名。「相对上一版」写净增减的答对题数，D 的「多答对 2 题」来自 R1-B 45/50 和 D 47/50。D 的参数表以实际保存差异排列。题号多时标签保持单行，可横向查看，完整题号也在题格中。桌面为 10 列，窄屏为 5 列。速度条给门槛右侧留空间，门槛值可在悬停和无障碍标签中读取。[抽屉画板](../设计稿/v2/CandidateDrawer.dc.html) · [实机样式](../../frontend/src/pages/evolution.css#L279)
- 对照 `AgentReview`，实机用当前保存的安全与速度门槛，展示安全 3 项、速度 2 项。推荐方案放在首位。单选用于切换正在查看的副作用数据，正式推荐仍由已保存决定给出。「去发布」只打开发布页。Candidate D 的线上状态保存在发布记录中。[推荐画板](../设计稿/v2/AgentReview.dc.html) · [单选与推荐逻辑](../../frontend/src/ui/evolution/WorkbenchReview.tsx#L22)

## 验证

- `npm --prefix frontend run build` 通过，前端相关测试 10 个文件共 70 项通过，`git diff --check` 通过。测试覆盖新工作台和旧实验入口。[前端回归](../../frontend/src/agent-restoration.test.tsx) · [旧入口测试](../../frontend/src/task023-tabs.test.tsx)
- 8010 后端与 5174 正式预览已由原监管进程重启，监听 PID 分别为 5895 和 5953。Chrome 在正式预览加载的 `index-C4TzHEfm.js` 和 `EvolutionPage-NT9Sj4_-.js` 与本地构建文件的 SHA-256 一致。概览首屏数据实测 1.820 秒。在 1440、1280、390 像素宽复核，浏览器脚本错误、HTTP 错误和被拦截请求均为 0。[正式服务脚本](../../scripts/start_detached_services.sh)
- 21 张 1440×812 实机截图和 2 张画板参考图保存在本机 `output/playwright/130d/`。实机截图覆盖概览、三屏路线、七个方案抽屉的上下段、两题保存回答及回归与推荐页。值班脚本负责提交和推送。[本机截图忽略规则](../../.gitignore) · [自动值班说明](../README.md)
- 模型调用 0 次，费用 $0。浏览器验收只发本机 GET，后端沿用安全启动。只读比对了验收前后的 SQLite 表行数，以及实验、评测、推荐、发布、审批和付费设置等关键记录的摘要，同时核对当前线上版本和实验预算，结果一致。[后端启动与读取入口](../../backend/app/main.py#L75)

## 待回答问题

无。
