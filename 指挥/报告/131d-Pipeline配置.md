131d：技术选型无小卡=是；分段选择器恢复=是；底边对齐=是；build=通过；Demo 已重载=是；费用 $0

## 完成结果

- 技术选型用 2 行 × 4 列展示接口返回的 8 项固定配置。每项有 16px 图标、12px 灰色标签和 13px 黑色值，格子之间用 1px 细线相隔，右上角保留「固定，不参与调参」。Chrome 核对了全部 8 格的字号、颜色和分隔线。 [页面实现](../../frontend/src/pages/SettingsPage.tsx#L59) · [网格样式](../../frontend/src/pages/settings.css#L1) · [Pipeline 首屏](../../output/playwright/131d/01-Pipeline首屏.png)
- 四组可调参数使用两列。Chrome 实测同行两张卡的底边差均为 0px，参数行统一为 43px，较短的卡在底部留空。复用 131a 的分段组件，浅灰轨道上的灰点表示 Baseline，蓝点表示当前线上 Candidate D。开关继续显示「开启／关闭」。正式 Demo 默认有 13 个灰点、13 个蓝点，草稿滑块为 0 个。Candidate K 从线上 12 点选到 24，白色滑块用 200ms 滑动，截图定格在第 75ms。再点回 12 时滑块消失。390px 窄屏实测「减少动效」下滑块直接到位。 [分段实现](../../frontend/src/ui/settings/ParamGrid.tsx#L19) · [动画实现](../../frontend/src/ui/SegmentedControl.tsx#L12) · [草稿中间帧](../../output/playwright/131d/02-草稿滑块动画中间帧.png)
- Max Tokens 的 ⓘ 说明已补上「生成前会按这个上限检查上下文容量；选不限时不检查。」生成前的容量检查读取现有的 Max Tokens，选不限时直接返回。生成后的程序化安全检查由评测流程调用，规则仍绑定旧语料的固定来源。页面仍有 13 个可调参数。 [提示实现](../../frontend/src/pages/SettingsPage.tsx#L42) · [生成前检查](../../backend/app/ai_service.py#L297) · [不限分支](../../backend/app/context_budget.py#L58) · [评测调用](../../backend/app/evaluation.py#L986) · [固定安全规则](../../backend/app/safety_guard.py#L7)
- 参数说明抽屉延用 130j 的单行表格，表格卡使用共用浅阴影，抽屉标题使用共用参数图标。1440px 视口下 13 行均为单行，表格卡内容宽度和可用宽度都是 710px。Baseline 或线上一列整列无记录时隐藏该列，已有值逐行显示。验收检查了列表和表格，未出现「+1」「+2」式缩写。 [抽屉实现](../../frontend/src/pages/SettingsPage.tsx#L112) · [空列测试](../../frontend/src/task021o-release.test.tsx#L101) · [参数说明抽屉](../../output/playwright/131d/03-参数说明抽屉.png)

## 我是这样理解的

- 「默认不显示草稿」指先隐藏白色滑块，同时保留实际草稿取值用于编辑。点选异于线上的值时，滑块从线上值的位置滑过去。线上和 Baseline 标点始终取自接口。 [草稿状态](../../frontend/src/pages/SettingsPage.tsx#L23) · [滑块起点](../../frontend/src/ui/SegmentedControl.tsx#L19)
- 截图使用 1440×900，便于同屏看完四组卡片。390px 窄屏沿用 130j 的表内横向滚动，短值保持单行。 [130j 报告](130j-Pipeline与发布收尾.md) · [抽屉样式](../../frontend/src/pages/settings.css#L34)
- 接手提交为 `1a558c2c`。工作区干净，131a 和 130j 的组件及原规则已在仓库里。131d 没有已有报告或半成品。提交和推送交给值班脚本。 [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build` 和 `git diff --check` 通过。三个回归断言在修改前分别复现草稿滑块默认显示、空对照列显示和 Max Tokens 提示缺句。修改后 7 个相关前端测试文件共 41 项通过。 [修改前测试](../../output/playwright/131d/tests-before.log) · [构建日志](../../output/playwright/131d/build.log) · [测试日志](../../output/playwright/131d/frontend-tests.log)
- 8010 后端从 PID 42021 重载到 44372，5174 Preview 从 PID 43255 重载到 44349。两端由原监管进程接管并返回 HTTP 200。后端保持 `RAG_SAFE_START=1` 和 `UVICORN_LIFESPAN=off`。Chrome 打开了 8 个一级页面，加载的 20 份资源与本机构建逐一比对相同，页面和 HTTP 错误均为 0。验收浏览器已关闭。 [重载日志](../../output/playwright/131d/reload.log) · [浏览器验收](../../output/playwright/131d/acceptance.json)
- 验收浏览器只允许本机只读请求，草稿点选只在浏览器内生效。正式库以只读模式核对，前后 36 张表行数、库文件状态、线上版本、Baseline、配置草稿和 8 份费用账本摘要一致，WAL 为 0 字节。DeepSeek 和其他付费模型调用均为 0 次，费用 $0。三张截图留在本机。 [重载前核对](../../output/playwright/131d/state-before.json) · [验收后核对](../../output/playwright/131d/state-after.json)

## 待回答问题

无。
