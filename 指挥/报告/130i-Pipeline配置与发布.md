130i：四个画板对照=是；无内部编号=是；build=通过；费用 $0

## 完成情况

- **Pipeline 配置**显示 8 张技术选型卡。实机读到 MinerU vlm、Parent 1400 / Child 300 / 重叠 50、text-embedding-v4（1024 维）、qwen3-rerank、生成与 Judge 均为 deepseek-flash、FAISS + BM25，以及固定 Temperature 0。13 项可调参数按查询理解、检索召回、筛选排序、回答生成分组。参数名用英文，选项单行排列，线上值用浅蓝底和 1px 蓝边，Baseline 值用灰点标记。来源为 `GET /api/pipeline` 的 `index`、`frozen_models`、`fixed_parameters`、`search_space`、`baseline_config`、`active_version`。[取数入口](../../backend/app/main.py#L1855) · [检索实现](../../backend/app/retrieval.py#L309) · [实机截图](../../output/playwright/130i/01-Pipeline配置.png)
- **参数说明抽屉**用一张 13 行表显示参数、作用、可选值、Baseline 和线上。实机核对了四个蓝字值，依次是 Query Rewrite 开、Multi-Query 2、Top-K 6、Prompt Strategy Safe。来源为同一个 Pipeline 接口的参数范围和两套保存配置。[表格实现](../../frontend/src/pages/SettingsPage.tsx#L98) · [实机截图](../../output/playwright/130i/02-参数说明抽屉.png)
- **发布**显示 Candidate D 当前线上，答对 47/50，多伦多时间 11-28 06:39 发布。三道检查分别展示人工复核、Hard Gate 11/11 与 Regression Check 零新增错题、回滚演练与人工批准。相对 Baseline 的四张差异卡从实际配置计算。版本表显示 D 和答对 42/50 的 Baseline 回滚点，两行都能打开快照，回滚点可以进入回滚确认。来源为 `GET /api/versions`、`GET /api/evaluation?light=true`、`GET /api/release-review`。[页面实现](../../frontend/src/pages/VersionsPage.tsx#L104) · [发布依据](128b.md#发布与验收) · [实机截图](../../output/playwright/130i/03-发布.png)
- **版本快照抽屉**显示「来自」「上线依据」「出问题时」三格。线上版本的 13 项可调参数与固定 Temperature 共 14 项，分两列展示，四项改动用蓝字。审批与回滚四行依据来自保存的实验报告审批、发布快照和当次独立环境回滚演练回执。发布审查接口核对候选与恢复目标。页面把回执与打开的版本逐项核对后才显示演练结果。两个抽屉和发布页面均核对了审批流水号、评测编号、实验编号和知识库内部标识的显示情况。[快照实现](../../frontend/src/ui/release/ReleaseSnapshot.tsx#L130) · [回执取数](../../backend/app/release_view.py#L8) · [线上快照](../../output/playwright/130i/04-线上版本快照抽屉.png) · [Baseline 快照](../../output/playwright/130i/05-Baseline回滚点快照.png)

## 我是这样理解的

| 画板 | 实机差异及原因 |
| --- | --- |
| [Pipeline](../设计稿/v2/Pipeline.dc.html) | 采用全站统一页头和深色侧栏。保留原草稿编辑，灰色下划线指示草稿选中值，线上与 Baseline 仍能单独辨认。短参数组按内容决定高度。 |
| [PipelineDrawer](../设计稿/v2/PipelineDrawer.dc.html) | 800px 抽屉保留原页作为遮罩底图。说明压成一句话，较长句子可换行。「Min Score」列出契约中的五个离散值，方便辨认可选范围。 |
| [Release](../设计稿/v2/Release.dc.html) | 三道检查右上保留「查看评测报告」，方便查原有资格详情。版本表使用「时间」，同时覆盖正式发布时间和 Baseline 回滚点入库时间。画板中的两个发布版本名作为版本记录名称展示，审批和评测使用文字与结果说明。 |
| [ReleaseDrawer](../设计稿/v2/ReleaseDrawer.dc.html) | 「出问题时」提示从版本记录选择目标，回滚仍需原确认框。另实测历史 Baseline 快照，它显示关联的 42/50 记录和回滚兼容性提示。 |

## 验收

- 值班开始提交为 `d1f3c6f0`。开始时工作区干净，队列和历史报告中未发现可续接的 130i 半成品。前端生产构建通过，26 个相关前端测试文件共 217 项通过，后端相关测试 14 项通过。模拟测试覆盖草稿保存、待发布确认、回滚确认和回执关联错误的情况。[构建日志](../../output/playwright/130i/build-final.log) · [前端测试](../../output/playwright/130i/frontend-delivery.log) · [后端测试](../../output/playwright/130i/backend-final.log)
- 由原监管进程重载正式 Demo。8010 后端监听 PID 从 16786 变为 18722，5174 preview 从 17042 变为 19358。实机加载 `index-AsVGbB3O.js`、`SettingsPage-CMuzfLtK.js`、`VersionsPage-BOmayRsm.js`、`parameters-CmnQTpbE.js`，逐个核对响应摘要与构建产物一致。Pipeline 首屏 0.314 秒出数据，发布页在 0.989 秒内显示保存的回滚演练结果。四张画板预览和五张实机图均为 1440×812，也验证了 390px 窄屏。浏览器脚本错误、HTTP 错误和被拦截请求均为 0，验收浏览器已关闭。[实机验收数据](../../output/playwright/130i/acceptance.json) · [本机截图与画板](../../output/playwright/130i/)
- 实机只发本机 GET/HEAD。验收打开并取消了回滚确认，也试点了草稿选项。生产写请求、模型调用、付费请求均为 0，费用 $0。后端以 `RAG_SAFE_START=1` 和 `UVICORN_LIFESPAN=off` 重载。前后两次只读快照一致，核对范围包括正式库文件状态、36 张表的行数、7 份冻结题卷摘要、当前 Baseline、线上版本和 8 份模型账本摘要，两次 WAL 均为 0 字节。[前快照](../../output/playwright/130i/state-before.json) · [后快照](../../output/playwright/130i/state-after.json)

## 待回答问题

无。
