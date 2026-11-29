131c：删冻结卡=是；构成图=是；50 题内部滚动=是；字段数=14 列；抽屉恢复 Probe/QC=是；PDF 走抽屉=是；候选池=50 道；build=通过；Demo 已重载=是；费用 $0

## 逐项结果

| 项目 | 完成和验收结果 |
| --- | --- |
| 当前测试集页头 | 删掉「当前考卷 · 已冻结」大卡。标题右侧显示灰色锁图标和「已冻结 · 50 题」。题数来自冻结考卷 `GD-20261126192708`。 [页头实现](../../frontend/src/pages/GovernancePage.tsx#L291) · [首屏截图](../../output/playwright/131c/01-当前测试集首屏.png) |
| 考卷构成 | 比例条显示正向 20、消融 10、负向 20。点击比例段或分类标题会同步选中，筛选同一张表。下方按实际子类型分组，50 个点来自冻结考卷，颜色来自同卷完成的 Baseline `EVAL-20261126212249302614`，实机核对为浅灰 42、蓝描边 8。点上悬停可看题号、题目和结果，点击打开题目抽屉。 [构成图实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L183) · [悬停截图](../../output/playwright/131c/02-构成图悬停错题.png) |
| 50 题列表 | 14 列含 13 个数据字段和「详情」列。数据列为题号、题目、题型、子类型、证据、难度、出题方式、考查环节、硬校验、Probe、QC 分数、人工审核和 Baseline。Chrome 实测 50 行均为 44px，表内滚到 Q50 时表头仍固定，横滚时题号、题目位置不变。1440px 窗口下题目列 240px，约占整表 17%，单行省略。 [表格实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L240) · [底部截图](../../output/playwright/131c/03-当前测试集表格底部.png) · [横向字段截图](../../output/playwright/131c/03b-当前测试集横向字段.png) |
| 题目抽屉 | 依次显示题目和题型标签、参考答案、证据原文、质检过程。移除了 Agent 方案和回答对比。Q05 实测可读到硬校验、逐字定位、首个证据命中第 2 位、结论，以及 Probe 题目有效性与召回观察。QC 显示保存的 95 分、通过结论、85 分门槛的勾选和质检说明。各保存记录中有布尔结论的检查项显示勾叉。 [抽屉实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L366) · [质检实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L450) · [质检截图](../../output/playwright/131c/05-题目抽屉质检过程.png) |
| 确认弹窗 | 冻结题有「运行 Probe」「运行 QC」两个入口，QC 继续按原规则要求 Probe 通过。两个确认框均说明会调用模型产生费用、不会影响线上版本。验收打开确认框截图后取消，提交次数为 0。 [Probe 确认框](../../output/playwright/131c/06-Probe确认弹窗.png) · [QC 确认框](../../output/playwright/131c/06-QC确认弹窗.png) |
| 引用 PDF | 表格证据和题目抽屉证据均复用 `CitationDrawer`。短文档名和页码可直接点击，Q05 实测打开「IRB 1300 产品手册 第 1 部分 · 第 137 页」的 720px 二级抽屉，显示了真实页图和上方命中原文。浏览器始终只有一个标签，关闭后母抽屉滚动位置保留。原文展示清洗了表格结构标记，表格内人工审核和状态标签按文字宽度左对齐。 [共用抽屉](../../frontend/src/components/CitationDrawer.tsx) · [原文清洗](../../frontend/src/components/answerMarkup.tsx#L27) · [PDF 截图](../../output/playwright/131c/07-证据PDF二级抽屉.png) |
| 候选池 | 旧界面只显示 10 道，因为读取的是同知识版本的冻结备用卷。正式库 `questions` 有 50 道 `stage='candidate'` 的题。新接口只读该状态，先按 `created_at` 倒序排序再取 50，道数不足则返回实际数量，时间相同时按题记录 ID 倒序。实机返回并显示 50 道，页签只保留列表，共 16 列含详情。点开题目使用同一个只读抽屉。 [候选读取](../../backend/app/golden_read.py#L62) · [原冻结卷读取](../../backend/app/golden_read.py#L81) · [候选池截图](../../output/playwright/131c/08-候选池列表.png) · [只读抽屉截图](../../output/playwright/131c/09-候选题只读抽屉.png) |

## 我是这样理解的

- 本单改的是正式冻结考卷所用的两个页签。候选池指当前为候选状态的题目，不限于冻结备用卷。候选状态表示题目仍待治理或确认，冻结后的列表使用只读权限。生成时间使用题目保存记录的 `created_at`，对导入题表示入库时间。未冻结工作集原有的导入和组卷流程继续可用。 [旧取数口径](130h-GoldenDataset两个tab与题目抽屉.md) · [页面分支](../../frontend/src/pages/GovernancePage.tsx#L294) · [候选接口](../../backend/app/main.py#L796)
- 正式题目表的 Probe、QC 和人工确认按冻结时间截取。题目抽屉默认展示同一时间口径。显式确认重跑后，抽屉可刷新该次质检记录。候选池没有已绑定的 Baseline，故未显示该列。两份表的现有题目均缺少主题簇值，主题簇列按任务单规则隐藏。部分历史 QC 没有语义分项的独立通过标记，分项结论未知，抽屉按实际保存的检查标记和说明显示。 [冻结质量取数](../../backend/app/golden_read.py#L26) · [表格和抽屉实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L240)
- 从 `c4f76b14` 接手。开始时工作区干净，未发现 131c 报告、半成品或部分交付提交。提交和推送由值班脚本负责。 [值班规则](../README.md)

## 验收记录

- `npm --prefix frontend run build` 通过。7 个相关前端测试文件共 50 项通过，后端 2 项通过。后端定向测试覆盖冻结后的质检记录不会反串到冻结表，以及候选池先排时间、再取最近 50。 `git diff --check` 通过。 [构建](../../output/playwright/131c/build.log) · [前端测试](../../output/playwright/131c/frontend.log) · [后端测试](../../output/playwright/131c/backend.log)
- 由原有监管进程重载 8010 后端和 5174 Preview，最终监听进程分别为 `40611` 和 `40783`。后端继续以 `RAG_SAFE_START=1`、`UVICORN_LIFESPAN=off` 运行。在 `http://127.0.0.1:5174` 实测通过 23 项检查，覆盖 Golden 两页签、抽屉、两个确认框、PDF 和 390px 窄屏，并打开了其余 7 个一级页面。Chrome 加载的 20 个资源与本机构建逐一比对相同。页面错误、HTTP 错误和拦截请求均为 0。验收浏览器已关闭，13 张截图只留在本机。 [验收记录](../../output/playwright/131c/acceptance.json) · [重载日志](../../output/playwright/131c/reload-final.log) · [前端最终重载](../../output/playwright/131c/reload-web-final.log)
- 正式库验证前后只读比对一致，包括数据库文件状态、36 张表的行数、7 份快照摘要、线上版本记录和 8 份模型账本摘要。WAL 为 0 字节。本次调用 DeepSeek 和其他付费模型均为 0 次，费用 $0。 [验证前](../../output/playwright/131c/state-before.json) · [验证后](../../output/playwright/131c/state-after.json)

## 待回答问题

无。
