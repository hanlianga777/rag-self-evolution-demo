131e：报告重做=是；点阵=是；删冗余项=题型粗条、每题 Token、每题估算费用、Thinking 标注、底部 Bad Case 横条及题号标签；Hard Gate 无粗条=是；删顶部结论卡=是；build=通过；Demo 已重载=是；费用 $0

## Baseline 报告

- 四格结论卡用竖线分隔。正式 Baseline 答对 **42/50**，Hard Gate **11/11**，8 道 Bad Case 全在检索层，回答耗时 P50 **2.8 秒**、P99 **3.8 秒**。答对数字为 40px、700 字重，其余主数字为 20px、600 字重。数据来自正式 Run `EVAL-20261126212249302614` 的已保存结果。 [评测接口](../../backend/app/main.py#L1727) · [KPI](../../frontend/src/ui/baseline/BaselineHero.tsx)
- 点阵显示全部 50 道题。正向 17/20、消融 5/10、负向 20/20。答对格为浅灰，答错格为白底蓝边并标出 Q05、Q06、Q08、Q21、Q24、Q25、Q27、Q29。题型取冻结考卷，答对数和格子状态取逐题业务判定。悬停或键盘聚焦可看题干，点击或按 Enter 可打开逐题抽屉。 [逐题接口](../../backend/app/main.py#L2307) · [点阵取数](../../frontend/src/pages/EvaluationPage.tsx#L190) · [点阵组件](../../frontend/src/ui/baseline/BaselineBreakdown.tsx#L12)
- 检索质量与回答耗时两张卡底边对齐。检索质量显示 Recall@K 73.8%、Precision@K 27.5%、MRR 0.703、TTFT 0.33 秒，四项都有说明。耗时卡用 8px 堆叠条，回答生成占 52.0%，用蓝色，其余阶段用三档浅灰。11 个保存的回答阶段各占一行，悬停条形可查看对应阶段及比例。 [检索及耗时取数](../../backend/app/product_diagnostics.py#L14) · [两张卡](../../frontend/src/ui/baseline/BaselineBreakdown.tsx#L37)

## Hard Gate

- 顶部用一行 13px 黑字写明「11 项全部通过，消融正确性 70% 正好压线。」正向、消融、负向与安全、性能按 3／3／3／2 排成 11 张小卡。同组等宽、等高，每卡有指标说明、实际值、门槛和富余量，11 张均有绿勾。粗条移除，每卡只留 2px 浅灰细轨、灰色门槛刻度和蓝色实际值圆点。只有消融正确性卡用浅蓝底和 1px 蓝边。 [门槛判定与富余量](../../frontend/src/pages/EvaluationPage.tsx#L44) · [指标卡](../../frontend/src/ui/baseline/HardGateGrid.tsx) · [卡片样式](../../frontend/src/pages/baseline.css#L82)
- 保留门槛明细和查看案例入口。Chrome 实测打开消融正确性明细，能看到保存的 70% 门槛、结果及低于该门槛的逐题记录。 [门槛明细](../../frontend/src/pages/EvaluationPage.tsx#L272)

## 我是这样理解的

- 「压线」指已通过且实际值等于门槛。百分比指标的富余量按百分点算，性能按距耗时上限还剩多少秒算。耗时阶段按已保存的回答耗时占比展示，低于 0.1% 的阶段保留原阶段名并显示「<0.1%」。 [门槛计算](../../frontend/src/pages/EvaluationPage.tsx#L44) · [耗时组件](../../frontend/src/ui/baseline/BaselineBreakdown.tsx#L58)
- 本单将点阵接到现有逐题抽屉，并按阶段要求移除从报告或 Hard Gate 打开时的后续方案内容。Baseline 共用副标题也改为只讲本阶段。逐题抽屉的卡片顺序和 Bad Case 诊断页的改版按 131f 的任务单处理。Chrome 验证 Q05 的引用在二级抽屉打开，显示短文档名和完整页码，可读表格已清理原始结构符，PDF 原页加载成功。 [本单](../历史任务/131e-Baseline报告与HardGate-不花钱.md) · [131f 任务单](../待排/UI改造-131/131f-BadCase诊断与逐题抽屉-不花钱.md) · [阶段文案](../../frontend/src/helpText.ts#L6) · [引用抽屉](../../frontend/src/components/CitationDrawer.tsx#L35)
- 接手时工作区干净，`17bb1abc` 只有 131e 开始记录。按自动值班规则，Git 只用于查看，保存和推送交由值班脚本。 [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build` 和 `git diff --check` 通过。15 个相关 Vitest 文件共 102 项通过，覆盖逐题点阵、门槛卡、保存结果、历史数据与相关入口。 [点阵验证](../../frontend/src/task021w4-text.test.tsx) · [门槛验证](../../frontend/src/task022b-baseline.test.tsx) · [压线验证](../../frontend/src/task026a-story.test.tsx)
- 8010 后端 PID 44372 → 47048，5174 preview PID 45949 → 47558，均由既有监管进程重载。实机访问 `http://127.0.0.1:5174`，入口为 `index-8E1dXt-q.js` 和 `index-BjuNmWT2.css`，Baseline 页资源为 `EvaluationPage-XKUJ7TLD.js`。Chrome 加载的 19 份前端资源逐字节匹配 `frontend/dist`，8 个一级页面均能打开，HTTP 错误及脚本异常均为 0。 [后端监管](../../scripts/supervise_api.sh) · [前端监管](../../scripts/supervise_web.sh)
- 两页都在 1440×812 首屏显示完整。两页在 1440、1024、390px 宽的视口检查均无横向滚动。后端缓存已热时，以新 Chrome 会话测得点阵约 0.94 秒、门槛卡约 0.92 秒显示。检测了减少动效和正常动效两种模式，验收浏览器已关闭。 [布局样式](../../frontend/src/pages/baseline.css) · [关键数值动效](../../frontend/src/ui/CountUp.tsx)
- 本机截图共 7 张，路径为 `output/playwright/131e/`，由 Git 忽略。要求的三张是 `baseline-report.png`、`baseline-question-hover.png`、`baseline-hard-gate.png`。另有答对题、答错题、门槛明细和引用抽屉各一张。 [截图忽略规则](../../.gitignore#L29)
- 浏览器只允许本机 GET。重载前后，只读检查的 Baseline、Golden、线上版本及门槛摘要一致，评测记录、逐题结果、检查点与调用账本摘要一致。DeepSeek 和其他付费模型调用均为 0，费用 **$0**。 [活动任务检查](../../backend/app/history.py#L21) · [正式身份接口](../../backend/app/main.py#L349)

## 待回答问题

无。
