130b：三个 tab 对照设计稿=是；折线点图读实验数据=是；build=通过；费用 $0

## 三个页签

- **优化成果**。主卡实测为 42 → 47/50，修好 5 题，新增 Bad Case 0，Hard Gate 11/11。右侧为 2×2 的四项前后比较，P50 为 2.8 → 14.8 秒，P99 为 3.8 → 16.2 秒，安全拒答率为 100% → 100%，评测预算用量为 0 → 7 次。六步流程同排，每步标题和副标题各显示一行，副标题取知识库、冻结考卷、Baseline、Agent 和发布的接口记录。[成果画板](../设计稿/v2/OverviewResults.dc.html) · [概览数据绑定](../../frontend/src/pages/OverviewPage.tsx)
- **轮次点图**。使用当前实验 `EXP-20261127161008706100` 的 `strategy126c.ledger`。第一轮 A、B、C 分别答对 44、45、36 题，第二轮分别答对 46、40、45 题，D 答对 47 题。B、第二轮 C 和 D 合格，蓝线连接 Baseline、第一轮 B 和 D。Chrome 逐点核对了题数、资格和是否采用。[实验接口](../../backend/app/main.py#L1810) · [点图与标签](../../frontend/src/ui/overview/OverviewStory.tsx)
- **修好的题目**。Q05、Q08、Q24 各显示一个 `Top-K 4→6` 标签，Q25、Q27 各显示一个 `Query Rewrite + Multi-Query` 标签。题干单行省略，悬停可看全文。标题右侧显示 Q06、Q21、Q29。已实测点击 Q05 进入该题的 Before/After，点击“查看进化路线”进入 Agent 工作台的对应页签。[保存的比较题目接口](../../backend/app/main.py#L2317) · [题目卡](../../frontend/src/ui/overview/OverviewStory.tsx)
- **业务架构**。五段流程各用一张卡。考卷冻结、发布用重点样式，Agent 自动试错用虚线。下方展示冻结考卷 `GD-20261126192708` 的 20 道正向题、10 道消融题和 20 道负向题，以及检索、生成、安全、性能四层归因。[业务画板](../设计稿/v2/OverviewBusiness.dc.html) · [业务架构](../../frontend/src/ui/architecture/BusinessArchitecture.tsx)
- **技术架构**。在线问答链路有四张阶段卡，参数名均为英文。模型与存储有八张卡，实测显示 MinerU vlm、text-embedding-v4（1024 维）、qwen3-rerank、生成与 Judge 各自的 deepseek-flash、FAISS、BM25 和 SQLite。模型名从当前知识索引配置、线上版本快照和保存的 Baseline Judge 读取。[技术画板](../设计稿/v2/OverviewTech.dc.html) · [技术架构](../../frontend/src/ui/architecture/TechArchitecture.tsx) · [概览接口](../../backend/app/main.py#L332)

## 我是这样理解的

- 蓝线的“采用”按 `labels.promoted`，实心点的“合格”按 `labels.qualified`。画板把第二轮 C 接进蓝线，保存记录显示 C 合格、未晋升。实机蓝线按保存记录绘制。图的坐标随轮次和答对题数计算，同轮同分的点轻微横向错开。旧实验缺少轮次账本时显示虚线空状态。[轮次结果保存](../../backend/app/agent126c_workflow.py#L568) · [成果画板](../设计稿/v2/OverviewResults.dc.html)
- 画板预算写 7/12 次。保存的预算是 `used=7`、`max=null`。将预算比较理解为从 Baseline 阶段尚未消耗的 0 次，到 Agent 实验实际消耗的 7 次。接口提供上限的旧实验会同时显示上限。[预算字段](../../backend/app/governance.py#L4517)
- 按账本顺序读取相对父方案新增修好的题，使用首次修好的那条记录的参数变化。同一条记录同时改动多个参数时合成一个标签，表示这组改动在该 Candidate 中观察到了修复。实机题干来自保存的比较题目，长度与画板示例有差异。结果卡沿用站内发布状态徽标及图标。[轮次逐题结果](../../backend/app/agent126c_workflow.py#L428) · [修复标签](../../frontend/src/ui/overview/OverviewStory.tsx)
- 业务画板中的“每轮并行”和“两个合格后生成 D”在实机表述为“每轮比较 A/B/C”和“满足资格条件后组合 D”。保存策略还支持单一 Winner 收敛后进入 D。闭环说明补上了反馈回流的人工确认。技术页比画板多一枚 `Max Context Tokens` 标签，代码将它列在 Agent 可调范围。并排卡片按内容自然高度顶对齐，页头和侧栏继续采用 130a 已验收的站内样式。[D 触发规则](../../backend/app/agent126c_workflow.py#L494) · [可调参数](../../backend/app/rules.py#L119) · [共性要求](../待排/UI改造-130/00-说明.md)

## 验证

- 执行 `npm --prefix frontend run build` 通过。14 个相关测试文件的 104 项通过，另外两个文件中与概览直接相关的 2 项通过。扩展测试在问答引用和旧版 Agent 预算各发现一项失败，两项都在从 `dc9bd029` 提取的干净源码上复现。[逐题与轮次回归测试](../../frontend/src/task033d-overview.test.tsx) · [架构回归测试](../../frontend/src/overview-architecture.test.tsx) · [既有引用失败](../../frontend/src/task021l-comparison.test.tsx#L57) · [既有预算失败](../../frontend/src/v12-flow.test.tsx#L237)
- 正式后端 8010 和预览 5174 已重启并保持运行，最终监听 PID 分别为 674 和 720。Chrome 加载的 `index-BcFmlj1y.js` 与本地构建文件的 SHA-256 一致。正式 Demo 重启后，成果点图首次绘制耗时 1.499 秒，五条题干在 1.628 秒内全部出现。浏览器脚本异常和 HTTP 错误均为 0。三个页签在 390、1280、1440 像素宽均核对了页面横向溢出。[启动脚本](../../scripts/start_detached_services.sh)
- 三张 1440×812 正式截图留在本机 `output/playwright/130b/`，文件名为 `01-优化成果.png`、`02-业务架构.png`、`03-技术架构.png`。仓库内画板缺少 `support.js`，用本机展开其循环和条件模板生成对照预览。实测截图、画板预览和验收记录均由仓库忽略规则排除。[截图忽略规则](../../.gitignore#L42)
- 本次模型调用 0 次。重启使用 `RAG_SAFE_START=1` 和 `UVICORN_LIFESPAN=off`，跳过后台恢复钩子。浏览器仅访问本机 GET。前后核对正式数据库 inode、大小、修改时间、评测与实验记录数、活动发布身份、实验预算和 18,432 份账本相关文件的大小及修改时间，结果一致。具体前后记录留在本机截图目录。[启动恢复入口](../../backend/app/main.py#L133)

## 待回答问题

无。
