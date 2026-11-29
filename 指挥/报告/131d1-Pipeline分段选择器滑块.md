131d1：白色滑块=是；草稿态样式=是；build=通过；Demo 已重载=是；费用 $0

## 完成结果

- 旧版 `6062c07` 用白色选中块。131d 把当前线上位置的滑块设为透明，草稿初始值仍取 Baseline。修复前，正式 Demo 的 Query Rewrite 线上为「开启」，实际选中「关闭」，滑块透明度为 0。修复后，Chrome 在正式 Demo 核对了全部 13 个分段选择器，都默认选中线上值。选中项为白色圆角滑块、很淡的阴影和黑色 600 字重，未选中项在浅灰轨道上用 `#6E6E73`。13 个 Baseline 灰点和 13 个线上蓝点均在原选项上。 [131d 报告](131d-Pipeline配置.md) · [草稿取值](../../frontend/src/pages/SettingsPage.tsx#L17) · [共用分段样式](../../frontend/src/ui/components.css#L166)
- Chrome 将 Candidate K 从线上选项切到另一项，实测滑块平移 200ms。第 75ms 已经过起点、尚未到终点，滑块底色为 `#EAF3FE`，边框为 1px `#0071E3`。点回线上值后恢复白色，草稿操作栏收起。390px 下用方向键切换正常，开启「减少动态效果」时滑块直接到位。参数说明抽屉仍能打开，表中有 13 项。 [共用组件](../../frontend/src/ui/SegmentedControl.tsx#L12) · [草稿样式触发](../../frontend/src/ui/settings/ParamGrid.tsx#L37) · [点回线上回归测试](../../frontend/src/task021o-release.test.tsx#L69)
- `git grep` 确认 `SegmentedControl` 目前只有 Pipeline 的 `ParamGrid` 调用。共用定位逻辑还用于页面页签。Chrome 核对概览、Golden Dataset、Baseline、Agent 工作台、问答验证的页签下划线，仍为 2px 深色。正式 Demo 的 8 个一级页面均打开，HTTP 错误及页面脚本异常均为 0。 [共用组件调用](../../frontend/src/ui/settings/ParamGrid.tsx#L37) · [页签实现](../../frontend/src/components/PageShell.tsx#L21)

## 我是这样理解的

- 「默认选中线上」适用于新草稿。已有有效的保存草稿仍按保存值显示，白色表示当前选中，浅蓝表示本次编辑后与线上不同且尚未保存。没有可用的线上值时仍按 Baseline 或默认配置取值。已验证保存、回读和放弃草稿，并覆盖了线上已关闭 Hybrid Search 时草稿不带 Hybrid Alpha 的情况。保存和放弃使用模拟接口验证。 [初始取值](../../frontend/src/pages/SettingsPage.tsx#L17) · [保存回归测试](../../frontend/src/pipeline-draft-ui.test.tsx#L11) · [后端参数校验](../../backend/app/policy.py#L362)
- 从值班开始提交 `1e49a22a` 接手，工作区干净，未发现 131d1 的半成品或旧报告。按自动值班方式执行，Git 仅用于查看，提交和推送由值班脚本负责。 [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build` 和 `git diff --check` 通过。9 个相关 Vitest 文件共 82 项通过，部分用例有 React `act` 测试环境警告。更新的回归断言先复现默认错选，再覆盖线上起步、选中标记、草稿样式和点回线上。 [默认选中回归](../../frontend/src/task021o-release.test.tsx#L69) · [草稿保存回归](../../frontend/src/pipeline-draft-ui.test.tsx#L11)
- 5174 前端由原监管进程 713 重载，从 PID 44349 更新到 45949，8010 后端保持 PID 44372。正式 Demo 返回新入口 `index-DkHAOZmd.js` 和 `index-CnCEXX99.css`，Chrome 加载的 20 份资源逐字节匹配 `frontend/dist`。验收浏览器已关闭。 [前端重载入口](../../scripts/supervise_web.sh) · [构建及发布静态资源入口](../../scripts/run_web_service.sh)
- 浏览器只允许访问本机 GET。验收前后 `GET /api/pipeline` 的 `data_version`、当前线上版本和 Baseline ID 一致，均无已保存草稿。DeepSeek 及其他付费模型调用 0 次，费用 $0。 [配置读取接口](../../backend/app/main.py#L1859)

## 待回答问题

无。
