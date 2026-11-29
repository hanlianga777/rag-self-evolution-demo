import sys
sys.path.insert(0, "/home/claude/diagrams")
from kit import Svg, T, page

W, H = 1120, 1084
X0, RIGHT = 136, 1096
s = Svg(W, H, "tech", "RAG 自进化技术架构",
        "六层技术架构：交互层、服务层、被优化的 RAG Pipeline（标出 13 个 Agent 可调参数）、评测层、离线知识处理层、模型与存储。")
warn = []


def row(n, w, gap, x0=X0):
    return [x0 + i * (w + gap) for i in range(n)]


def chk(title, lines, w):
    for t in [title] + list(lines):
        if s._width(t, 12) > w - 20:
            warn.append(f"{t!r} {s._width(t, 12)}>{w - 20}")


def node(x, y, w, h, title, lines=(), **kw):
    chk(title, lines, w)
    return s.node(x, y, w, h, title, lines, **kw)


def stage(x, y, w, h, title, params):
    """Pipeline stage: title plus a list of (tunable?, text)."""
    n = s.node(x, y, w, h, title, [], kind="step")
    s.nodes[-1] = s._t(x + 12, y + 24, title, 12, T["ink"], weight=600)
    for k, (tun, text) in enumerate(params):
        cy = y + 48 + k * 18
        if tun:
            s.nodes.append(f'<circle cx="{x + 16}" cy="{cy - 4}" r="3.5" fill="{T["accent"]}"/>')
            col = T["ink"]
        else:
            s.nodes.append(f'<circle cx="{x + 16}" cy="{cy - 4}" r="3" fill="none" stroke="{T["soft"]}" stroke-width="1.2"/>')
            col = T["muted"]
        s.nodes.append(s._t(x + 28, cy, text, 12, col))
        if s._width(text, 12) > w - 36:
            warn.append(f"{text!r}")
    return n


# 01 交互层
y1 = 0
s.band(y1, 96, "01", "交互层", ["React + Vite"])
pages = ["RAG 自进化概览", "知识库", "Golden Dataset", "Pipeline 配置", "Baseline", "Agent 工作台", "发布", "问答验证"]
px = row(8, 108, 12)
chips = []
for x, p in zip(px, pages):
    s.chip(x, y1 + 36, 108, p)
    chips.append(dict(x=x, cx=x + 54, b=y1 + 60))

# 02 服务层
y2 = 140
s.band(y2, 120, "02", "服务层", ["FastAPI 后端"])
svc = [("知识库管理", ["解析·分块·索引", "主题聚类"]), ("题卷治理", ["出题·硬校验", "Probe·QC·冻结"]),
       ("评测治理", ["逐题评测·判分", "Hard Gate·归因"]), ("Agent 优化", ["策略·Candidate", "Sandbox·回归"]),
       ("发布治理", ["发布资格·Gate", "快照·回滚·审计"]), ("线上监控", ["问答记录·标注", "监控 Agent"])]
sx = row(6, 148, 14)
sn = [node(x, y2 + 28, 148, 64, t, l) for x, (t, l) in zip(sx, svc)]

# 03 RAG Pipeline (focus)
y3 = 308
s.band(y3, 172, "03", "RAG Pipeline", ["被优化的对象", "五段流水线"], focus=True)
stx = row(5, 176, 20)
st = [
    ("查询理解", [(1, "Query Rewrite"), (1, "Multi-Query"), (1, "HyDE"), (1, "Query Decompose")]),
    ("检索召回", [(1, "Candidate K"), (1, "Hybrid Search"), (1, "Hybrid Alpha"), (0, "FAISS 语义 + BM25")]),
    ("筛选排序", [(1, "Rerank"), (1, "Min Score"), (1, "Top-K（Parent 数）"), (0, "qwen3-rerank")]),
    ("上下文组装", [(1, "Max Tokens"), (0, "Child 命中回填 Parent"), (0, "生成前容量检查"), (0, "引用编号")]),
    ("回答生成", [(1, "Prompt Strategy"), (1, "Thinking"), (0, "Temperature 0 固定"), (0, "deepseek-flash")]),
]
stn = [stage(x, y3 + 28, 176, 120, t, p) for x, (t, p) in zip(stx, st)]
for a, b in zip(stn, stn[1:]):
    s.path([(a["r"], a["cy"]), (b["x"], b["cy"])])

# 04 评测层
y4 = 528
s.band(y4, 120, "04", "评测层", ["给每次回答", "打分并归因"])
ev = [("规则计算", ["Recall@K·MRR·耗时", "引文是否在原文"]), ("LLM-as-Judge", ["正确·忠实·完整", "温度 0·3 次取中位"]),
      ("Hard Gate", ["11 项逐项过线", "质量·安全·速度"]), ("Bad Case 诊断", ["四层归因", "证据排名追踪"]),
      ("Regression Check", ["50 题逐题对照", "新增错题为 0"])]
evx = row(5, 176, 20)
en = [node(x, y4 + 28, 176, 64, t, l) for x, (t, l) in zip(evx, ev)]
for a, b in zip(en, en[1:]):
    s.path([(a["r"], a["cy"]), (b["x"], b["cy"])])

# 05 知识处理层
y5 = 696
s.band(y5, 120, "05", "知识处理层", ["离线建库，回答", "时只读索引"])
kp = [("PDF 原文", ["6 份 ABB 手册"]), ("版面解析", ["MinerU vlm"]), ("清洗去噪", ["页眉页脚·目录"]),
      ("Parent-Child", ["1400 / 300 tok"]), ("Embedding", ["1024 维向量"]), ("建立索引", ["FAISS + BM25"]),
      ("主题聚类", ["K-means"])]
kx = row(7, 120, 20)
kn = [node(x, y5 + 32, 120, 56, t, l) for x, (t, l) in zip(kx, kp)]
for a, b in zip(kn, kn[1:]):
    s.path([(a["r"], a["cy"]), (b["x"], b["cy"])])

# 06 模型与存储
y6 = 856
s.band(y6, 160, "06", "模型与存储", ["按用途分组，", "全部固定不调"])
groups = [("解析与向量", [("MinerU vlm", "OpenDataLab"), ("text-embedding-v4", "阿里云百炼")]),
          ("检索与排序", [("qwen3-rerank", "阿里云百炼"), ("FAISS", "Meta 开源"), ("BM25", "关键词检索")]),
          ("生成与判分", [("deepseek-flash", "回答生成"), ("deepseek-flash", "LLM-as-Judge")]),
          ("记录与原文", [("SQLite", "评测·快照·审计"), ("本地 PDF", "引用原页")])]
for g, (gname, items) in enumerate(groups):
    gx = X0 + g * 244
    s.bg.append(f'<rect x="{gx}" y="{y6 + 20}" width="228" height="128" rx="8" fill="none" stroke="{T["node_stroke"]}" stroke-dasharray="4,3"/>')
    s.bg.append(s._t(gx + 12, y6 + 40, gname, 12, T["muted"], weight=600))
    for k, (t, l) in enumerate(items):
        yy = y6 + 52 + k * 32
        s.nodes.append(f'<rect x="{gx + 8}" y="{yy}" width="212" height="28" rx="6" fill="#FFFFFF" stroke="{T["node_stroke"]}"/>')
        s.nodes.append(s._t(gx + 20, yy + 18, t, 12, T["ink"], weight=600))
        s.nodes.append(s._t(gx + 208, yy + 18, l, 12, T["muted"], anchor="end"))
# connectors
s.path([(chips[3]["cx"] + 24, chips[3]["b"]), (chips[3]["cx"] + 24, sn[2]["y"])])
s.label(chips[3]["cx"] + 72, 124, "HTTP / JSON", anchor="start")
s.path([(sn[3]["cx"], sn[3]["b"]), (sn[3]["cx"], 284), (stn[0]["cx"], 284), (stn[0]["cx"], stn[0]["y"])])
s.label((sn[3]["cx"] + stn[0]["cx"]) // 2, 276, "下发配置、逐题提问")
s.path([(stn[4]["cx"], stn[4]["b"]), (stn[4]["cx"], 512), (en[0]["cx"], 512), (en[0]["cx"], en[0]["y"])])
s.label(760, 504, "回答、证据、耗时")
# 索引 → 检索召回（虚线，走左侧通道，不与实线重叠）
s.path([(kn[5]["cx"], kn[5]["y"]), (kn[5]["cx"], 680), (128, 680), (128, 496), (stn[1]["cx"] + 40, 496),
        (stn[1]["cx"] + 40, stn[1]["b"])], dashed=True, color=T["accent"])
s.label(560, 668, "回答时读取同一份索引", color=T["accent"])

s.legend(1036, [("line", "调用关系"), ("dash", "读取同一份索引"), ("dot", "Agent 可调参数（13 项）"),
                ("zone", "被优化的 RAG Pipeline")])

open("/home/claude/diagrams/tech.svg", "w").write(s.render())
open("/home/claude/diagrams/tech.html", "w").write(page(s.render(), "技术架构"))
print("\n".join(warn) or "widths ok")
