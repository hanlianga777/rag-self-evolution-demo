131c2：无 Baseline 信息=是；删证据列=是；无横向滚动=是；按难度上色=是；build=通过；Demo 已重载=是；费用 $0

## 完成结果

- 131c1 已完成比例条文案和 Probe 简短结论、悬停分数。本单沿用这两处，移除 Golden 对评测逐题结果的请求、构成图的评测配色和图例、试题表的 Baseline 列，以及历史抽屉的 Baseline 文案。Chrome 实测检查了当前测试集、候选池和两类题目抽屉中的文字、辅助标签，进入 Golden 未发出评测逐题结果请求。 [131c1 报告](131c1-Golden收尾.md) · [构成图及列表](../../frontend/src/pages/FrozenGoldenPaper.tsx#L187) · [历史抽屉](../../frontend/src/pages/GovernancePage.tsx#L329)
- 50 个点按题卷难度分布为简单 8、中等 18、复杂 24。灰阶由浅到深，比例条也用这三档，显示「正向 20」「消融 10」「负向 20」。悬停显示题号、题目、难度，点击消融段筛出 10 题。 [构成图](../../frontend/src/pages/FrozenGoldenPaper.tsx#L187) · [灰阶样式](../../frontend/src/pages/golden-workspace.css#L94)
- 正式测试集实测 50 行、11 列。候选池实测 50 行、14 列，空主题簇列隐藏。两张表在 1440px 窗口下的可用宽度和内容宽度均为 1116px，尝试横移后横向滚动位置均为 0。题目单行省略，其余列的表头和已显示数据无截断。行高 36px，两表均能在表内纵向滚到最后一题，表头固定。390px 复查两表和页面均无横向溢出。 [列表列配置](../../frontend/src/pages/FrozenGoldenPaper.tsx#L269) · [紧凑表格样式](../../frontend/src/pages/golden-workspace.css#L153)
- 两个列表均移除证据列。题目可点击或按 Enter 打开抽屉，实测 Q05 能从抽屉打开证据 PDF 第 137 页。硬校验仅显示有辅助标签的图标，Probe 显示简短结论并在悬停提示中显示分数，人工审核显示图标及「已审」「未审」。合成候选池响应验证了空白和破折号整列隐藏，硬校验未通过、QC 0 分和人工未审均会显示。旧版工作题表也移除了「出处」列。 [列表及状态](../../frontend/src/pages/FrozenGoldenPaper.tsx#L269) · [证据抽屉](../../frontend/src/pages/FrozenGoldenPaper.tsx#L408) · [候选池兼容入口](../../frontend/src/pages/BusinessImportPanel.tsx#L36) · [回归测试](../../frontend/src/task130h-golden.test.tsx)

## 我是这样理解的

- 正式测试集按任务单列出的 11 个字段显示。详情入口放在题目文字上。候选池的「来源」表示题稿从哪里进入候选池，仍与生成时间和状态一起按接口有值时显示。 [列配置](../../frontend/src/pages/FrozenGoldenPaper.tsx#L269)
- 历史题若缺少可识别的难度，小方点保留虚线边框，悬停注明未记录或展示原值。已记录的中文、英文难度都映射到三档灰阶。 [难度映射](../../frontend/src/pages/FrozenGoldenPaper.tsx#L95) · [难度提示](../../frontend/src/pages/FrozenGoldenPaper.tsx#L222)
- 接手时工作区干净，未找到本单半成品或报告。131c1 的交付提交为 `9eb4b8dd`。提交和推送由值班脚本处理。 [131c1 报告](131c1-Golden收尾.md) · [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build` 和 `git diff --check` 通过。8 个相关前端测试文件共 34 项通过。扩展到 9 个文件时为 38 通过、1 失败。失败项在接手提交 `116a00f3` 的独立临时副本中也复现，知识库测试仍尝试点击「查看详情 · 大主题」旧入口。 [失败位置](../../frontend/src/task021w-integration.test.tsx#L27)
- 正式 Demo 前端由原监管进程重载，5174 的监听 PID 从 `42015` 变为 `43255`。后端 8010 的 PID 为 `42021`。两端均返回 HTTP 200。Chrome 另外打开了其余七个一级页面，加载的 20 份前端资源逐个与本机构建比对一致，页面与 HTTP 错误均为 0。验收浏览器已关闭。 [前端启动方式](../../scripts/run_web_service.sh) · [前端监管方式](../../scripts/supervise_web.sh)
- 正式库前后以 SQLite 只读模式核对，数据库文件状态、36 张表行数、7 份快照摘要、发布版本记录及 8 份模型费用账本摘要一致，WAL 为 0 字节。浏览器仅允许本机只读请求，未执行任何付费操作。DeepSeek 及其他付费模型调用均为 0 次，费用 $0。 [费用规则](../../AGENTS.md)

## 待回答问题

无。
