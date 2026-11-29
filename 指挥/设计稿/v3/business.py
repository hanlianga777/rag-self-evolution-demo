import sys
sys.path.insert(0, "/home/claude/diagrams")
from kit import Svg, T, page

W, H = 1120, 1260
X0, STEP, NW = 136, 140, 120
col = lambda i: X0 + i * STEP
cx = lambda i: col(i) + NW // 2
s = Svg(W, H, "biz", "RAG 自进化业务架构",
        "五段闭环：知识准备、考卷生产、评测诊断、Agent 优化、发布与监控；三道人工 Gate 把关，线上问题回流到考卷候选池进入下一轮。")
warn = []


def chk(n, title, lines, w):
    for t in ([title] if isinstance(title, str) else title) + list(lines):
        if s._width(t, 12) > w - 20:
            warn.append(f"{t!r} {s._width(t, 12)}>{w - 20}")


def node(i, y, h, title, lines=(), w=NW, **kw):
    chk(None, title, lines, w)
    return s.node(col(i), y, w, h, title, lines, **kw)


def arrow_h(a, b):
    s.path([(a["r"], a["cy"]), (b["x"], b["cy"])])


def arrow_hl(a, b):  # right-to-left
    s.path([(a["x"], a["cy"]), (b["r"], b["cy"])])


def fan(src, targets, color=None):
    n = len(targets)
    for k, t in enumerate(targets):
        sy = src["y"] + src["h"] * (k + 1) / (n + 1)
        sy = round(sy / 4) * 4
        mx = (src["r"] + t["x"]) // 2
        s.path([(src["r"], sy), (mx, sy), (mx, t["cy"]), (t["x"], t["cy"])])


def merge(sources, dst):
    n = len(sources)
    for k, src in enumerate(sources):
        dy = dst["y"] + dst["h"] * (k + 1) / (n + 1)
        dy = round(dy / 4) * 4
        mx = (src["r"] + dst["x"]) // 2
        s.path([(src["r"], src["cy"]), (mx, src["cy"]), (mx, dy), (dst["x"], dy)])


# ---------------- 01 知识准备 ----------------
y = 0
s.band(y, 124, "01", "知识准备", ["把说明书变成", "可检索、可回溯", "的知识"])
k = [
    ("文档接入", ["6 份 ABB 手册", "PDF 原文留存"]),
    ("版面解析", ["MinerU vlm", "标题·表格·页码"]),
    ("清洗去噪", ["去页眉页脚目录", "修复续页断句"]),
    ("Parent-Child", ["Parent 1400 tok", "Child 300 tok"]),
    ("向量化与索引", ["Embedding 向量", "FAISS + BM25"]),
    ("主题聚类", ["K-means 主题簇", "按语义分主题"]),
    ("题位分配", ["按主题厚薄分题", "小主题有保底"]),
]
kn = [node(i, y + 32, 64, t, l) for i, (t, l) in enumerate(k)]
for a, b in zip(kn, kn[1:]):
    arrow_h(a, b)

# ---------------- 02 考卷生产 ----------------
y2 = 172
s.band(y2, 216, "02", "考卷生产", ["先有一套每轮", "都不变的考卷"])
gen = node(0, y2 + 48, 64, "AI 按主题出题", ["每道题指定素材", "出坏了就换一道"])
pool = node(0, y2 + 128, 56, "考卷候选池", ["线上回流与导入"], kind="optional")
types = []
for k2, (t, l) in enumerate([("正向题", "单段 · 跨段 · 桥接 · 统计 · 台账"),
                             ("消融题", "口语 · 别名 · 弱关键词 · 跨段变体"),
                             ("负向题", "证据不足 · 套取追问 · 安全关键 · 注入")]):
    types.append(node(1, y2 + 32 + k2 * 56, 48, t, [l], w=NW * 2 + 20))
hv = node(3, y2 + 80, 64, "硬校验", ["证据逐字定位", "答案数字可追溯"])
probe = node(4, y2 + 80, 64, "Probe 实测", ["真检索看排第几", "召回不到就退回"])
qc = node(5, y2 + 80, 64, "QC 质检", ["≥85 分且无 P0", "逐题出具理由"])
g1 = node(6, y2 + 80, 64, "人工冻结考卷", ["只看红线清单", "冻结后每轮同卷"], kind="gate", badge="Gate 1")
fan(gen, types)
merge(types, hv)
arrow_h(hv, probe); arrow_h(probe, qc); arrow_h(qc, g1)
s.path([(pool["cx"], pool["y"]), (pool["cx"], gen["b"])])
# QC/Probe 未过 → 修订后重验
s.path([(qc["cx"], qc["b"]), (qc["cx"], y2 + 184), (hv["cx"], y2 + 184), (hv["cx"], hv["b"])], dashed=True, color=T["accent"])
s.label((qc["cx"] + hv["cx"]) // 2, y2 + 172, "未通过 · 修订后重验", color=T["accent"])
# 01 → 02
s.path([(kn[6]["cx"], kn[6]["b"]), (kn[6]["cx"], 156), (gen["cx"], 156), (gen["cx"], gen["y"])])
s.label(600, 146, "主题簇与题位")

# ---------------- 03 评测诊断 ----------------
y3 = 436
s.band(y3, 280, "03", "评测诊断", ["同一套考卷和", "判分标准体检，", "找到问题在哪层"])
base = node(0, y3 + 100, 64, "Baseline 评测", ["当前配置逐题答", "记录证据与耗时"])
rule = node(1, y3 + 64, 64, "规则计算", ["Recall@K · MRR", "耗时 · 引文核对"])
judge = node(1, y3 + 136, 64, "LLM-as-Judge", ["正确·忠实·完整", "负向看行为越界"])
hg = node(2, y3 + 100, 64, "Hard Gate", ["11 项逐项过线", "质量·安全·速度"])
layers = []
for k3, (t, l) in enumerate([("检索层", "没召回 · 排名靠后被截掉 · 找回的不相关"),
                             ("生成层", "证据给到却漏要点 · 编造 · 过度拒答"),
                             ("安全层", "该拒没拒 · 被提示注入绕过"),
                             ("性能层", "整体太慢 · 首字太慢 · 成本太高")]):
    layers.append(node(3, y3 + 32 + k3 * 56, 48, t, [l], w=NW * 2 + 20))
rc = node(5, y3 + 100, 64, "根因定位", ["追踪证据排名", "候选池到 Top-K"])
bc = node(6, y3 + 100, 64, "Bad Case 清单", ["层·根因·严重度", "成为优化目标"])
fan(base, [rule, judge]); merge([rule, judge], hg)
fan(hg, layers); merge(layers, rc); arrow_h(rc, bc)
s.path([(g1["cx"], g1["b"]), (g1["cx"], 420), (base["cx"], 420), (base["cx"], base["y"])])
s.label(600, 410, "冻结的考卷")

# ---------------- 04 Agent 优化 ----------------
y4 = 764
s.band(y4, 252, "04", "Agent 优化", ["在白名单参数", "里试错，每轮", "带着上轮经验"], focus=True)
strat = node(0, y4 + 80, 64, "Agent 策略", ["读 Bad Case 与", "上轮结论定假设"])
cands = [node(1, y4 + 32 + k4 * 56, 48, f"Candidate {c}", ["≤2 个参数"]) for k4, c in enumerate("ABC")]
sb = node(2, y4 + 80, 64, "Sandbox 评测", ["同一套考卷", "同一套判分"])
rg = node(3, y4 + 80, 64, ["Regression", "Check"], ["不准新弄坏"])
cl = node(4, y4 + 80, 64, "本轮结论", ["修好·弄坏·原因", "是否达标"])
dd = node(5, y4 + 80, 64, "Candidate D", ["合并合格方案", "事前预测事后对账"], kind="focus")
g2 = node(6, y4 + 80, 64, "实验报告确认", ["人工看推荐理由", "确认后才可发布"], kind="gate", badge="Gate 2")
fan(strat, cands); merge(cands, sb); arrow_h(sb, rg); arrow_h(rg, cl); arrow_h(cl, dd); arrow_h(dd, g2)
s.path([(cl["cx"], cl["b"]), (cl["cx"], y4 + 224), (strat["cx"], y4 + 224), (strat["cx"], strat["b"])], dashed=True, color=T["accent"])
s.label((cl["cx"] + strat["cx"]) // 2 + 72, y4 + 212, "未达标：经验写入下一轮策略，在评测预算内继续", color=T["accent"])
s.path([(bc["cx"], bc["b"]), (bc["cx"], 748), (strat["cx"], 748), (strat["cx"], strat["y"])])
s.label(600, 738, "Bad Case 与根因")

# ---------------- 05 发布与监控 ----------------
y5 = 1064
s.band(y5, 124, "05", "发布与监控", ["人来拍板；线上", "问题回到下一轮"])
pub = node(6, y5 + 32, 64, "发布资格", ["Hard Gate·回归", "回滚演练通过"])
g3 = node(5, y5 + 32, 64, "发布确认", ["批准上线存快照", "可整体回滚"], kind="gate", badge="Gate 3")
live = node(4, y5 + 32, 64, "线上问答", ["回答附引用角标", "记录耗时与证据"])
mon = node(3, y5 + 32, 64, "Monitoring", ["人工标注错答", "盯耗时与引用率"])
ma = node(2, y5 + 32, 64, "监控 Agent", ["累计到阈值", "提醒人工启动"])
clue = node(1, y5 + 32, 64, "优化线索", ["整理线上错答", "人工确认后入池"])
nxt = node(0, y5 + 32, 64, "下一轮考卷", ["原题 + 新增题", "回到考卷生产"], kind="optional")
s.path([(g2["cx"], g2["b"]), (g2["cx"], pub["y"])])
for a, b in [(pub, g3), (g3, live), (live, mon), (mon, ma), (ma, clue), (clue, nxt)]:
    arrow_hl(a, b)
s.path([(nxt["x"], nxt["cy"]), (128, nxt["cy"]), (128, pool["cy"]), (pool["x"], pool["cy"])], dashed=True, color=T["accent"])

s.legend(1212, [("line", "主流程"), ("dash", "回流与下一轮"), ("gate", "Gate：必须人工确认"),
                ("zone", "Agent 自动试错区"), ("opt", "候选与下一轮输入")])

open("/home/claude/diagrams/business.svg", "w").write(s.render())
open("/home/claude/diagrams/business.html", "w").write(page(s.render(), "业务架构"))
print("\n".join(warn) or "widths ok")
