130f：两列逐行对齐=是；无展开回答=是；Monitoring 无假数据=是；build=通过；费用 $0

## 画板对照

- **Before/After** 左侧三种筛选实测为 5 道已修好、3 道仍未修好、50 道全部。选中态为浅蓝底和蓝框，列表每题显示一行题干，下一行显示题型和前后结果。右侧题目单行显示，答对和答错各有图标。两张说明卡分开显示，下面的回答、引用、判分和检索路径共用行高。Q05 两侧正文框各高 168px，After 可在框内滚动，滚动前后其余行的位置一致。配置与耗时明细保留在对比区下方。390px 视口把两侧纵向排布，每侧重复标注行名，页内无横向溢出。[画板](../设计稿/v2/QABeforeAfter.dc.html) [对比页](../../frontend/src/components/SavedAnswerComparison.tsx)
- **Q05 的保存结果**为正确性 40 → 100、忠实度 80 → 100、完整性 40 → 100，正确性和完整性标为「新满足」。After 的第 137–141 页引用标「新增」，点击可查看原文。按 126b 的证据角色记录，电池组货号在 Baseline 候选池第 4 位、重排第 6 位、未进入 Final。Candidate D 的候选池第 2 位、重排第 6 位、Final 第 4 位。画板中的 After「排序第 4 位」实机标为 Final 第 4 位，重排与交付分别显示。主卡先显示 Top-K 4 → 6，其余变化在下方明细。判分理由取保存原文，单行截断处可悬停查看全文。[证据角色取数](../../backend/app/evidence_roles.py) [单题接口](../../backend/app/main.py#L2338) [判分和链路](../../frontend/src/components/AnswerEvidence.tsx)
- **实时问答**保留左侧会话管理，右侧新增「版本与引用来源」。空会话显示当前线上版本。已有回答显示请求时的版本，引用可打开原文。四个标注按钮在回答下方同一行，问题标注可填写原因并保存到对应的监控记录。正式 Demo 用一条真实历史记录放进独立验收浏览器的本机会话，核对了历史回答版本 `production-20261125011814`、4 条引用和四钮同一行。当前线上版本为 `production-20261128113928`。历史会话缺少可直接关联的监控 ID 时仍可提交本机优化线索。[画板](../设计稿/v2/QALive.dc.html) [对话页](../../frontend/src/pages/AssistantPage.tsx) [流式响应及监控 ID](../../backend/app/main.py#L2515)
- **Monitoring** 四格显示保存问答量、P50 口径的耗时、引用率和人工标注的问题数。正式 Demo 实测为 18 条、4.1 秒、94%、0 条。最近 7 天的柱图按浏览器本地日期统计服务端记录，验收时在 11 月 24 日有 3 条问答，7 天内问题标注为 0。问题问答表当前显示空态，有标注时列出问题、标注、严重程度和保存原因。全部问答记录仍可打开抽屉。无线上问答记录时，图表区显示虚线次要卡和「上线后的问答会在这里按天统计」，离线用例已验证。画板的「拒答与追问」缺少保存分类，实机继续展示可核对的引用率。[画板](../设计稿/v2/QAMonitoring.dc.html) [监控页](../../frontend/src/pages/VerificationPage.tsx) [七天统计](../../frontend/src/components/MonitoringWeek.tsx)

## 我是这样理解的

- 画板里的累计 5 条用于说明布局。页面进度沿用服务端现行规则，最近 20 条已判定问答中至少 4 条有问题，或出现一条严重安全问题，才会产生人工确认线索。人工确认后，当前有效 Baseline 绑定的待启动上下文才可启动。正式 Demo 显示 0 / 4，按钮不可用。普通阈值、严重安全触发和人工确认路径在离线测试中通过。[服务端监控规则](../../backend/app/governance.py#L31) [监控进度接口](../../backend/app/main.py#L1896)
- 数字空格修在界面生成文案和可读引用名里，资料编号、保存原文和页码定位照原记录读取。Baseline 正式页已核对「其中 2 道没检索到」。候选池计数、分页、超时提示和评测重试等文案也补了空格。[诊断结论](../../frontend/src/components/ProductDiagnostics.tsx#L82) [展示格式](../../frontend/src/presentation/format.ts)

## 验收

- 8010 和 5174 已由原监管进程重启，监听 PID 分别是 9893 和 9957。正式预览实测加载 `index-w6KqL-ZY.js`、`VerificationPage-BUtXd_cZ.js`、`SavedAnswerComparison-BdpfqbtT.js`，响应 SHA-256 与本机构建文件一致。对比、实时问答和监控首屏实测分别为 1.788、1.592 和 0.125 秒。[共同验收要求](../待排/UI改造-130/00-说明.md) [本机浏览器验收记录](../../output/playwright/130f/acceptance.json)
- 前端生产构建通过。前端全量 774 项中 772 项通过。Baseline 旧诊断栏文案和旧 Agent 预算按钮 2 项失败，在开工版本 `8b439bb7` 的独立临时副本中也复现。本单覆盖的前后对比、实时问答、监控及数字间距用例通过。后端相关测试 9 项通过，使用临时数据库和离线环境。[前端全量结果](../../output/playwright/130f/frontend-full-final.log) [开工版本对照结果](../../output/playwright/130f/frontend-head.log) [后端验证用例](../../backend/tests/test_task032g_verification.py)
- 9 张实机图和 3 张画板预览均为 1440×812，保存在本机 `output/playwright/130f/`。截图涵盖三个页签、引用、问答和标注抽屉。监控上下文抽屉需要触发记录，正式库当前有 0 条触发记录，已在离线用例核对打开与关闭。实机请求错误、脚本错误及被拦截请求均为 0，验收浏览器已关闭。[本机截图](../../output/playwright/130f/) [上下文交互用例](../../frontend/src/v14-ui-contract.test.tsx)
- 正式验收只发本机 GET/HEAD。正式库主文件状态、监控记录摘要、关键表行数、线上版本和模型账本前后一致。验收末次采样短暂观察到一个零字节 SQLite WAL 文件。模型调用 0 次，费用 $0。自动值班脚本负责保存和推送。[本机验收前状态](../../output/playwright/130f/state-before.json) [本机验收后状态](../../output/playwright/130f/state-after.json) [自动值班说明](../README.md)

## 待回答问题

无本单阻塞项。全量前端两项开工前已存在的失败记在上方验收结果中。
