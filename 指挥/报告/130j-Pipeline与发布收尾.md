130j：5 处已改=是；build=通过；Demo 已重载=是；费用 $0

## 五处改动

1. Pipeline 默认只显示「当前线上」浅蓝底和 1px 蓝边，以及「Baseline 起点」灰点，图例同步保留这两项。实机默认有 13 个线上标记、13 个 Baseline 灰点、0 条草稿下划线。点选线上值仍无下划线，点选与线上不同的值后仅该草稿选项有下划线。[草稿状态](../../frontend/src/pages/SettingsPage.tsx#L22) · [标记实现](../../frontend/src/ui/settings/ParamGrid.tsx#L30) · [Pipeline 首屏](../../output/playwright/130j/01-Pipeline首屏.png)
2. 参数说明抽屉缩短了 Query Rewrite、Multi-Query、Hybrid Search 三句说明。可选值列按文字宽度排版，作用列使用剩余空间。1440×812 实机中 13 行完整显示，两列文字均为单行，行高约 37px。表尾边线造成 0.5px 的测量差。390px 窄屏可以在表内横向滚动。[表格样式](../../frontend/src/pages/settings.css#L44) · [说明文案](../../frontend/src/ui/settings/parameters.ts#L11) · [参数说明抽屉](../../output/playwright/130j/02-参数说明抽屉.png)
3. 「版本记录」与「上线前的三道检查」实测均为 15px、字重 600、卡片内边距 20px。两个标题在 1440px 视口的左边缘均为 273px。[标题样式](../../frontend/src/pages/release.css#L60) · [发布页](../../output/playwright/130j/03-发布页.png)
4. 三道检查右上的灰色标签按顺序为「人工」「系统」「人工」，与快照抽屉用语一致。[检查卡实现](../../frontend/src/ui/release/ReleaseSnapshot.tsx#L108)
5. 四张差异卡的旧值均为黑色，新值均为 `#0071E3`。线上快照的完整配置仍为 14 项、两列，去掉额外的 12px 行间距后，实际行高和行距均为 34px。[差异卡和快照样式](../../frontend/src/pages/release.css#L57) · [线上快照抽屉](../../output/playwright/130j/04-线上快照抽屉.png)

## 我是这样理解的

| 画板 | 本次实机与画板的差异及原因 |
| --- | --- |
| [Pipeline](../设计稿/v2/Pipeline.dc.html) | 沿用 130i 已通过的深色侧栏、统一页头和草稿编辑。草稿下划线只用于本次点选且异于线上的参数，刷新后的首屏显示两种标记。 |
| [PipelineDrawer](../设计稿/v2/PipelineDrawer.dc.html) | 沿用 800px 抽屉与完整参数范围。按 130j 的示例缩短三句说明并按内容排列宽，390px 窄屏在表内滚动。 |
| [Release](../设计稿/v2/Release.dc.html) | 按 130j 把画板的三个检查标签统一成「人工／系统／人工」。版本记录沿用发布页的分区字号和内边距，保留 130i 的评测报告入口。 |
| [ReleaseDrawer](../设计稿/v2/ReleaseDrawer.dc.html) | 沿用 130i 的双列和 24px 列距，画板列距是 28px。本次只压缩纵向行距。 |

## 验收

- 从值班开始提交 `411190e2` 续行。开始时工作区干净，130i 已落地，未发现 130j 半成品。修改前实机复现五处问题，修改后相同页面通过复测。生产构建通过，26 个相关前端测试文件共 217 项通过。[修改前测量](../../output/playwright/130j/before.json) · [构建日志](../../output/playwright/130j/build.log) · [测试日志](../../output/playwright/130j/frontend-tests.log)
- 正式 Demo 在 8010 和 5174 均已重新监听。8010 PID 从 `18722` 变为 `20790`，5174 PID 从 `19358` 变为 `20748`。首次启动短暂发生端口争用，最终由原监管进程 `662`、`713` 接管，临时监管进程已退出，PID 记录已恢复对应两支原进程。核对后端的环境为 `RAG_SAFE_START=1` 和 `UVICORN_LIFESPAN=off`。[重载日志](../../output/playwright/130j/reload.log)
- 正式 Demo 实机加载 `index-B9sR_J4b.js`、`SettingsPage-D9FO603F.js`、`VersionsPage-NVewcUye.js` 和 `index-U-zBd85W.css`，响应摘要与本地构建文件逐一一致。Pipeline 和发布页最后一次实测分别在 0.294 秒和 0.191 秒显示首屏数据。四张 1440×812 实机截图保存在本机，验收浏览器均已关闭。[实机测量](../../output/playwright/130j/acceptance.json) · [验收日志](../../output/playwright/130j/browser-final.log)
- 验收仅允许本机只读请求，保存草稿、回滚和发布写请求均为 0，外部模型调用 0 次。正式库只读前后核对一致，包括当前线上版本、库文件状态、36 张表的行数及 10 份账本摘要。两次 WAL 均为 0 字节。[重载前核对](../../output/playwright/130j/state-before.json) · [验收后核对](../../output/playwright/130j/state-after.json)

## 待回答问题

无。
