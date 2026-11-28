130e：三个 tab 加抽屉对照=是；证据排名图读诊断数据=是；build=通过；费用 $0

## 画板对照

- 三个页签沿用正式 Demo 的深色侧栏、页头图标和下划线页签。实机侧栏为 224px，画板为 240px，内容边距也沿用全站布局。开始时工作区干净，`ff8de6bf` 只记录了本单开始。[共同要求](../待排/UI改造-130/00-说明.md) · [共享布局](../../frontend/src/ui/layout.css)
- **Baseline 报告**显示答对 42/50、Hard Gate 11/11、8 道 Bad Case 和回答耗时 P50/P99 2.8/3.8 秒。耗时堆叠条及单行图例读取保存的分段用量。题型条实测每行 36px，正确题数为 17/20、5/10、20/20。检索与用量卡呈两列，和题型卡顶部对齐、底部各按内容决定。错题条按 2/6 分段，旁边一行题号可打开详情。画板写「被 Top-K 截掉」，实机使用 126b 对六道题都成立的「找到但没交给模型」，因为 Q29 在 Rerank 后已未出现。题型卡以蓝条突出较低的消融题通过率，检索指标保留口径提示和估算标识。[报告画板](../设计稿/v2/BaselineReport.dc.html) · [题型统计](../../backend/app/product_diagnostics.py#L92) · [错题条](../../frontend/src/ui/baseline/BaselineBreakdown.tsx)
- **Hard Gate**是一张四组表，每个指标实测 34px。消融正确性保存为 70%，门槛为 ≥70%，用蓝色「压线」标记。实机增加「状态」列名和指标口径提示，指标名可打开详情，秒数门槛沿用应用的一位小数格式。[门槛画板](../设计稿/v2/BaselineHardGate.dc.html) · [单表和详情入口](../../frontend/src/ui/baseline/HardGateGrid.tsx)
- **Bad Case 诊断**从 126b `claim_coverage` 读取候选池和重排排名。实机图为 1～12，蓝底覆盖 Top-K 4。核对候选/重排分别为 Q05 4/6、Q06 2/10、Q08 3/10、Q24 12/7、Q27 1/7、Q29 10/未出现。Q21、Q25 显示「候选池里没有这段证据」。实机表格以单行显示冻结原题和依据，悬停可读全文。Q27 的另一组 2/9 排名也可在依据列查到。[诊断画板](../设计稿/v2/BaselineBadCase.dc.html) · [126b 原诊断](126b.md) · [点图实现](../../frontend/src/ui/baseline/EvidenceRankPlot.tsx)
- **Bad Case 抽屉**展示问题全文、根因链路、必需事实表、并排的原始回答与保存判分、后续结果。实机保留当前页面作背景，也保留原回答的引用和 Judge 理由。Q05 三条事实的作用均按冻结标注写为「等价来源」，其中螺钉事实在 Baseline 的 Final 第 2 位，其余两条未交付。三维判分为 40/80/40。后续保存的 Candidate D 的 Top-K 为 6，电池组货号证据进入 Final 第 4 位，本题答对。「看回答对比」已实测打开问答验证的 Q05。Q29 抽屉按保存结果显示 D 仍未答对。[抽屉画板](../设计稿/v2/BadCaseDrawer.dc.html) · [角色表](126b-证据角色表.csv) · [修复依据入口](../../backend/app/main.py#L2337) · [抽屉实现](../../frontend/src/ui/baseline/BadCaseDetail.tsx)

## 我是这样理解的

- 点图一行对应一题。多组证据缺失时画第一组归因证据，其余排名保留在依据列。排名缺失时沿用 126b 的保存状态。事实是否交给模型由 Final 内容匹配判定。后续修复按同一 Baseline 的推荐方案、同一张冻结题卷及保存单题结果核对。[证据覆盖算法](../../backend/app/evidence_roles.py#L87) · [点图和错题表](../../frontend/src/components/ProductDiagnostics.tsx#L75)
- 抽屉随一级页签或 hash 路由变化自动关闭。Chrome 复测了 R1-A →「回归与推荐」、R1-A → Baseline Hard Gate、Bad Case → Baseline 报告和 Bad Case → 问答验证四条路径。390px 视口复核了全屏抽屉和关闭按钮。[共享抽屉](../../frontend/src/components/Dialog.tsx#L34) · [切换用例](../../frontend/src/task130e-drawer-navigation.test.tsx)

## 验收

- `npm --prefix frontend run build` 通过。前端相关测试 26 个文件、161 项通过。后端相关测试 47 项在隔离临时库通过。Git 差异空白检查通过。[前端测试](../../frontend/src/task022b-baseline.test.tsx) · [后端测试](../../backend/tests/test_task126b_evidence_roles.py)
- 8010 和 5174 由原监管进程重启，实测监听 PID 为 8395 和 8372。正式预览实际加载 `index-D-5Dgb-r.js` 与 `EvaluationPage-DRSwDpaE.js`，响应内容 SHA-256 与本机构建一致。重启后首轮报告从导航到四格指标、题型和八个题号齐全用时 1.686 秒。服务缓存预热后，三个页签分别直达实测 0.311、0.409、0.380 秒。正式 Demo 保持运行。[正式服务入口](../../scripts/start_detached_services.sh)
- 1440×812 的 6 张实机截图和 4 张画板对照图保存在本机 `output/playwright/130e/`。其中诊断表和抽屉修复行各有一张滚动后的截图。验收浏览器已关闭，脚本错误、HTTP 错误和被拦截的请求均为 0。[本机截图忽略规则](../../.gitignore)
- 实机读取的是 `EVAL-20261126212249302614`。浏览器仅发本机 GET/HEAD，后端保持安全启动并关闭恢复钩子。正式库文件状态、关键表行数和内容摘要、模型账本文件状态验收前后一致，线上版本仍为 `production-20261128113928`。模型调用 0 次，费用 $0。提交和推送交由值班脚本。[后端安全启动](../../backend/app/main.py#L75) · [自动值班说明](../README.md)

## 待回答问题

无。
