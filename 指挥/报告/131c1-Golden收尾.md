131c1：5 处已改=是；build=通过；Demo 已重载=是；费用 $0

## 五处结果

| 项目 | 验收结果 |
| --- | --- |
| 证据列 | 列内显示首条证据。Q05 显示「第 1 部分 · 第 137 页」，悬停逐行列出完整短名和第 137、142 页，点击首条仍能打开原页。Q04 显示「IRB 1200 规格 · 第 64 页」。浏览器逐行核对，未出现「+N」。 [列表实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L300) · [本机实测截图](../../output/playwright/131c1/evidence-hover.png) |
| Probe | 列内显示「通过」「未召回全」等简短结论。Q05 悬停可读「证据未召回全 · 分数 100」，表格结论完整可见。 [实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L336) |
| 考卷构成 | 比例条显示「正向 20」「消融 10」「负向 20」，点选消融仍筛出 10 题。50 个点实测均为 12×12px，横向和纵向间距均为 6px。 [比例条](../../frontend/src/pages/FrozenGoldenPaper.tsx#L209) · [点样式](../../frontend/src/pages/golden-workspace.css#L127) |
| 抽屉证据表格 | 短值设最小宽度并保持在一行。1440px 和 390px 下，Q05 的「电池组」「3HAC044075-001」均为单行，长注释正常换行，整页无横向溢出。 [表格渲染](../../frontend/src/components/answerMarkup.tsx#L36) · [样式](../../frontend/src/pages/golden-workspace.css#L183) · [本机窄屏截图](../../output/playwright/131c1/drawer-mobile.png) |
| 候选池 | 逐列按整表能否显示有效值判断。正式候选池 50 题中有 30 题具备可显示的文档与页码，证据列保留，主题簇全空已隐藏。用合成接口响应另测整列为破折号、空白或证据缺文档时隐藏，同时确认硬校验未通过、人工未确认和 QC 0 分仍会显示。 [列判断](../../frontend/src/pages/FrozenGoldenPaper.tsx#L289) · [浏览器验收记录](../../output/playwright/131c1/acceptance-green.json) |

## 我是这样理解的

- 多条证据采用任务单允许的省略「等」方案，悬停列出全部可定位的文档和页码。同一文档同一页段合并显示。正式考卷 Q01 的第 219 页属于第 2 部分，按正式数据展示。 [证据整理](../../frontend/src/pages/FrozenGoldenPaper.tsx#L137) · [本机实测截图](../../output/playwright/131c1/evidence-hover.png)
- 候选池按「整列没值才隐藏」执行。修复前从正式 Demo 读到 30 道题有带页码的证据，因此保留这列，合成数据另外验证全空时的显示。 [修复前的浏览器记录](../../output/playwright/131c1/acceptance-red.json)
- 从 `b8d66412` 接手时工作区干净，已有 131c 的正式交付，无 131c1 半成品或部分交付记录。提交和推送由值班脚本负责。 [131c 报告](131c-GoldenDataset.md) · [值班规则](../README.md)

## 验收

- `npm --prefix frontend run build` 通过，9 个相关前端测试文件共 67 项通过，`git diff --check` 通过。 [构建记录](../../output/playwright/131c1/build.log) · [测试记录](../../output/playwright/131c1/frontend.log)
- 正式 Demo 由原监管进程重载。8010 的监听 PID 从 40611 变为 42021，5174 从 40783 变为 42015，两端均返回 HTTP 200。后端继续以 `RAG_SAFE_START=1`、`UVICORN_LIFESPAN=off` 运行。正式 Demo 共通过 15 项浏览器检查，打开了其余 7 个一级页面，加载的 20 份前端资源与本机构建逐个比对一致。页面错误和拦截请求均为 0，验收浏览器已关闭。 [重载记录](../../output/playwright/131c1/reload.log) · [浏览器验收记录](../../output/playwright/131c1/acceptance-green.json)
- 正式库前后只读核对一致，包括 36 张表行数、7 份快照摘要、生产版本记录和 8 份费用账本摘要。WAL 为 0 字节。浏览器只放行本机只读请求。DeepSeek 和其他付费模型调用均为 0 次，费用 $0。 [验证前](../../output/playwright/131c1/state-before.json) · [验证后](../../output/playwright/131c1/state-after.json)

## 待回答问题

无。
