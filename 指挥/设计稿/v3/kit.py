"""Tiny SVG kit following the diagram-design skill rules, skinned with the demo tokens.

Rules honored: orthogonal connectors with r=8 rounded elbows, arrows drawn before boxes,
masked arrow labels with a gap, 4px grid, legend strip at bottom, accessible title/desc.
"""
from html import escape

T = dict(
    paper="#FFFFFF",        # diagram sits inside a white demo card
    band="#F5F5F7",         # zone / band fill
    band_focus="#F2F7FE",   # Agent automatic zone
    ink="#1D1D1F",
    muted="#6E6E73",
    soft="#AEAEB2",
    rule="#E5E5EA",
    node_stroke="#D2D2D7",
    accent="#0071E3",
    accent_tint="#EAF3FE",
)
SANS = "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', 'Microsoft YaHei', sans-serif"
MONO = "'SF Mono', Menlo, Consolas, monospace"


class Svg:
    def __init__(self, w, h, slug, title, desc):
        self.w, self.h, self.slug, self.title, self.desc = w, h, slug, title, desc
        self.bg, self.wires, self.labels, self.nodes, self.top = [], [], [], [], []

    # ---------- primitives ----------
    def band(self, y, h, num, name, lines, focus=False, x=8):
        fill = T["band_focus"] if focus else T["band"]
        self.bg.append(f'<rect x="{x}" y="{y}" width="{self.w - 2 * x}" height="{h}" rx="12" fill="{fill}"/>')
        self.bg.append(f'<line x1="{x + 116}" y1="{y + 16}" x2="{x + 116}" y2="{y + h - 16}" stroke="{T["rule"]}" stroke-width="1"/>')
        col = T["accent"] if focus else T["muted"]
        self.bg.append(self._t(x + 16, y + 28, num, 12, col, mono=True, weight=500))
        self.bg.append(self._t(x + 16, y + 52, name, 16, T["ink"], weight=600))
        for i, line in enumerate(lines):
            self.bg.append(self._t(x + 16, y + 76 + i * 18, line, 12, T["muted"]))

    def node(self, x, y, w, h, title, lines=(), kind="step", badge=None, icon=None, mono_lines=False):
        stroke, fill, dash = T["node_stroke"], "#FFFFFF", ""
        if kind == "focus":
            stroke, fill = T["accent"], T["accent_tint"]
        elif kind == "gate":
            stroke = T["accent"]
        elif kind == "optional":
            dash = ' stroke-dasharray="4,3"'
            fill = "#FBFBFD"
        elif kind == "muted":
            fill = "#FBFBFD"
        sw = 1.2 if kind in ("focus", "gate") else 1
        self.nodes.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="8" fill="{fill}" stroke="{stroke}" stroke-width="{sw}"{dash}/>')
        titles = title if isinstance(title, list) else [title]
        ty = y + 22 if lines or len(titles) > 1 else y + h / 2 + 4
        for k, tt in enumerate(titles):
            self.nodes.append(self._t(x + 12, ty + k * 16, tt, 12, T["ink"], weight=600))
        ly = ty + (len(titles) - 1) * 16 + 18
        for i, line in enumerate(lines):
            self.nodes.append(self._t(x + 12, ly + i * 16, line, 12 if not mono_lines else 11, T["muted"], mono=mono_lines))
        if badge:
            bw = 8 * len(badge) + 4
            bx, by = x + w - bw - 8, y - 8
            self.top.append(f'<rect x="{bx}" y="{by}" width="{bw}" height="16" rx="8" fill="{T["accent"]}"/>')
            self.top.append(self._t(bx + bw / 2, by + 12, badge, 11, "#FFFFFF", weight=600, anchor="middle"))
        return dict(x=x, y=y, w=w, h=h, cx=x + w / 2, cy=y + h / 2, r=x + w, b=y + h)

    def chip(self, x, y, w, text, on=False):
        stroke = T["accent"] if on else T["node_stroke"]
        fill = T["accent_tint"] if on else "#FFFFFF"
        col = T["accent"] if on else T["ink"]
        self.nodes.append(f'<rect x="{x}" y="{y}" width="{w}" height="24" rx="6" fill="{fill}" stroke="{stroke}" stroke-width="1"/>')
        self.nodes.append(self._t(x + w / 2, y + 16, text, 12, col, anchor="middle", weight=500))

    def path(self, pts, dashed=False, color=None, arrow=True, r=8):
        color = color or T["soft"]
        d = self._rounded(pts, r)
        dash = ' stroke-dasharray="4,3"' if dashed else ""
        marker = f' marker-end="url(#{self.slug}-arr-{"a" if color == T["accent"] else "m"})"' if arrow else ""
        self.wires.append(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.2"{dash}{marker}/>')

    def label(self, x, y, text, color=None, anchor="middle"):
        """Masked label; caller places it 8px off the connector."""
        color = color or T["muted"]
        w = self._width(text, 12) + 12
        lx = x - w / 2 if anchor == "middle" else (x if anchor == "start" else x - w)
        self.labels.append(f'<rect x="{lx}" y="{y - 13}" width="{w}" height="18" rx="4" fill="{T["paper"]}"/>')
        tx = lx + w / 2
        self.labels.append(self._t(tx, y, text, 12, color, anchor="middle"))

    def legend(self, y, items):
        self.top.append(f'<line x1="16" y1="{y}" x2="{self.w - 16}" y2="{y}" stroke="{T["rule"]}" stroke-width="1"/>')
        x = 16
        for kind, text in items:
            cy = y + 24
            if kind == "line":
                self.top.append(f'<line x1="{x}" y1="{cy}" x2="{x + 24}" y2="{cy}" stroke="{T["soft"]}" stroke-width="1.2"/>')
            elif kind == "dash":
                self.top.append(f'<line x1="{x}" y1="{cy}" x2="{x + 24}" y2="{cy}" stroke="{T["accent"]}" stroke-width="1.2" stroke-dasharray="4,3"/>')
            elif kind == "gate":
                self.top.append(f'<rect x="{x}" y="{cy - 8}" width="24" height="16" rx="8" fill="{T["accent"]}"/>')
            elif kind == "zone":
                self.top.append(f'<rect x="{x}" y="{cy - 8}" width="24" height="16" rx="4" fill="{T["band_focus"]}" stroke="{T["rule"]}"/>')
            elif kind == "dot":
                self.top.append(f'<circle cx="{x + 12}" cy="{cy}" r="4" fill="{T["accent"]}"/>')
            elif kind == "opt":
                self.top.append(f'<rect x="{x}" y="{cy - 8}" width="24" height="16" rx="4" fill="#FBFBFD" stroke="{T["node_stroke"]}" stroke-dasharray="4,3"/>')
            self.top.append(self._t(x + 32, cy + 4, text, 12, T["muted"]))
            x += 32 + self._width(text, 12) + 32

    # ---------- helpers ----------
    @staticmethod
    def _width(text, size):
        w = 0
        for ch in text:
            w += size if ord(ch) > 0x2E80 else size * 0.58
        return round(w)

    @staticmethod
    def _t(x, y, text, size, color, weight=400, anchor="start", mono=False):
        fam = MONO if mono else SANS
        return (f'<text x="{x}" y="{y}" font-family="{fam}" font-size="{size}" font-weight="{weight}" '
                f'fill="{color}" text-anchor="{anchor}">{escape(text)}</text>')

    @staticmethod
    def _rounded(pts, r):
        if len(pts) == 2:
            return f"M{pts[0][0]} {pts[0][1]} L{pts[1][0]} {pts[1][1]}"
        d = f"M{pts[0][0]} {pts[0][1]}"
        for i in range(1, len(pts) - 1):
            (x0, y0), (x1, y1), (x2, y2) = pts[i - 1], pts[i], pts[i + 1]
            def toward(ax, ay, bx, by, dist):
                if ax == bx:
                    return ax, ay + (dist if by > ay else -dist)
                return ax + (dist if bx > ax else -dist), ay
            seg_in = abs(x1 - x0) + abs(y1 - y0)
            seg_out = abs(x2 - x1) + abs(y2 - y1)
            rr = min(r, seg_in / 2, seg_out / 2)
            px, py = toward(x1, y1, x0, y0, rr)
            qx, qy = toward(x1, y1, x2, y2, rr)
            d += f" L{px} {py} Q{x1} {y1} {qx} {qy}"
        d += f" L{pts[-1][0]} {pts[-1][1]}"
        return d

    def render(self):
        defs = (f'<defs><marker id="{self.slug}-arr-m" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">'
                f'<polygon points="0 0, 8 3, 0 6" fill="{T["soft"]}"/></marker>'
                f'<marker id="{self.slug}-arr-a" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto">'
                f'<polygon points="0 0, 8 3, 0 6" fill="{T["accent"]}"/></marker></defs>')
        body = "\n".join(self.bg + self.wires + self.labels + self.nodes + self.top)
        return (f'<svg viewBox="0 0 {self.w} {self.h}" xmlns="http://www.w3.org/2000/svg" role="img" '
                f'aria-labelledby="{self.slug}-title {self.slug}-desc" style="width:100%;height:auto;display:block">'
                f'<title id="{self.slug}-title">{escape(self.title)}</title><desc id="{self.slug}-desc">{escape(self.desc)}</desc>'
                f'{defs}<rect width="100%" height="100%" fill="{T["paper"]}"/>\n{body}\n</svg>')


def page(svg, heading):
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>{escape(heading)}</title>
<style>body{{margin:0;background:#F5F5F7;font-family:{SANS};padding:24px}}
.card{{max-width:1160px;margin:0 auto;background:#fff;border:1px solid #E5E5EA;border-radius:14px;padding:20px;
box-shadow:0 1px 2px rgba(0,0,0,.04),0 4px 14px rgba(0,0,0,.04)}}</style></head>
<body><div class="card">{svg}</div></body></html>"""
