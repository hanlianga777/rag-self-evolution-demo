130h：两个 tab 加抽屉对照=是；build=通过；费用 $0

## 完成情况

- **当前测试集**显示正式冻结考卷 `GD-20261126192708`，考卷状态卡五步完成。正向、消融、负向分别为 20、10、20 题，卡内细分从冻结题目逐项计数。Chrome 实测了选中态浅蓝底、1px 蓝边、36px 题表行高、单行题干、省略号、题号搜索、分类筛选、翻页和 CSV 下载。[Golden 画板](../设计稿/v2/Golden.dc.html) · [页面实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L87) · [当前测试集实机截图](../../output/playwright/130h/01-当前测试集.png)
- **候选池**读取已冻结备用卷 `GD-BACKUP-20261126192915148181`，四格显示 10 题、4 / 2 / 4、10/10 和对应主卷。逐行核对了 10 个可替换题位，包括 B01 → Q05 和 B10 → Q49。备用题可以打开题目抽屉。[GoldenPool 画板](../设计稿/v2/GoldenPool.dc.html) · [快照读取](../../backend/app/golden_read.py#L7) · [备用卷冻结报告](124a4.md) · [候选池实机截图](../../output/playwright/130h/02-候选池.png)
- **题目抽屉**依次显示问题全文、参考答案、标准证据、冻结前的四项检查和评测结果。Q05 的货号、螺钉规格、数量和转矩已加粗。两条原文链接分别定位手册第 137、142 页，四项冻结检查均有通过标记。评测结果读取同一冻结考卷的已保存记录，实机显示 Baseline 答错、Candidate D 答对。点击「看回答对比」打开 Q05，切换 tab 或页面会关闭抽屉。[GoldenDrawer 画板](../设计稿/v2/GoldenDrawer.dc.html) · [抽屉实现](../../frontend/src/pages/FrozenGoldenPaper.tsx#L199) · [评测取数](../../backend/app/main.py#L2328) · [抽屉实机截图](../../output/playwright/130h/03-题目抽屉-Q05.png)
- **130g 补修**恢复了 130a 知识库长副标题，Chrome 逐字核对 8 个页面，8/8 一致。知识库 1440px 实机为两行 5+4，主题名单行省略，悬停看全文，片段数单独成行。[130a 定稿](../历史任务/130a-UI全站地基_规范色字号标签导航页头-不花钱.md) · [副标题](../../frontend/src/helpText.ts#L1) · [主题卡样式](../../frontend/src/pages/knowledge.css#L62) · [知识库实机截图](../../output/playwright/130h/04-知识库-五列主题卡.png)

## 我是这样理解的

| 画板 | 实机差异和原因 |
| --- | --- |
| Golden | 沿用统一页头、深色侧栏和 10px 重点卡规范。题型卡按内容决定高度，使用 130a 要求的卡片密度，画板的卡内解释小字省去。表内显示冻结题干，长题干由浏览器单行省略。 |
| GoldenPool | 四格汇总和表格读取已冻结备用卷。由同一知识库版本中已保存的 `replace_slot` 对照主卷同题型题位。冻结候选池沿用只读入口，画板的「导入题目」保留在未冻结工作集原有的导入流程中。表格加了「详情」方便键盘打开备用题。 |
| GoldenDrawer | 用保存的证据原句、短文件名和实际 PDF 页码代替画板里的示例小标题与 Top-K 解说。参考答案加粗只影响呈现。质量结果取冻结日前的记录，答对和答错来自匹配题卷、评测身份的已完成记录。备用题评测区显示「—」。 |
| 知识库 | 桌面按 5 列，现有 9 个主题形成 5+4 两行。窄屏按 2 列保存单行主题可读性。 |

来源：[130 系列共同要求](../待排/UI改造-130/00-说明.md) · [冻结考卷取数](../../backend/app/golden_read.py#L7) · [已保存回答对比](../../frontend/src/components/SavedAnswerComparison.tsx#L27) · [Chrome 实机记录](../../output/playwright/130h/acceptance.json)

## 验收

- 前端生产构建通过。18 个相关前端测试文件共 139 项通过，后端 14 项通过。后端测试使用自动清理的临时目录。 [构建日志](../../output/playwright/130h/build.log) · [前端测试](../../output/playwright/130h/frontend-related.log) · [后端测试](../../output/playwright/130h/backend.log)
- 已按共同要求更新正式 Demo。原监管进程重启 8010 后端，监听 PID 从 13866 变为 16786。5174 由原监管进程重载，最终监听 PID 为 17042。Chrome 加载 `index-DpmRn3QN.js`、`GovernancePage-BqMBPuEb.js`、`KnowledgePage-CzDyuAEA.js`，响应摘要与本机构建逐个一致。测试集首批题表 0.398 秒出现。两页签、Q05 抽屉、知识库补修实机图及三张画板预览均为 1440×812，保存在本机。另验收了 390px 下的页面和抽屉。浏览器脚本错误、HTTP 错误及被拦截请求均为 0，验收浏览器已关闭。 [Chrome 验收记录](../../output/playwright/130h/acceptance.json) · [本机截图](../../output/playwright/130h/)
- 模型调用 0 次，费用 $0。验收仅使用本机 GET/HEAD。后端维持 `RAG_SAFE_START=1`、`UVICORN_LIFESPAN=off`。正式库文件状态、36 张表的行数、7 份题卷快照摘要、当前 Baseline、线上版本及 8 份本机模型账本摘要前后一致。两次读取 WAL 都是 0 字节。 [验证前](../../output/playwright/130h/state-before.json) · [验证后](../../output/playwright/130h/state-after.json)

## 待回答问题

无。
