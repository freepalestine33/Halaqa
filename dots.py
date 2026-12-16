"""Dot style: fa = one dot above, qaf = two dots above (the font is Maghribi: fa dot below, qaf one dot).
Only the drawing changes. The ayah text is untouched."""
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.svgPathPen import SVGPathPen

FA = {'feh','uniFED2','uniFED3','uniFED3.calt','uniFED3.zz25','uniFED4','uniFED4.calt','uniFED4.zz07',
      'uniFED3_uniFEF0','uniFED4_uniFEF0','uniFED4_uniFBAF','uniFEDF_uniFBAF',
      'uniFE91_afii57456_uniFEB4_afii57458_uniFEE2_afii57456'}
QAF = {'qaf','uniFED6','uniFED7','uniFED7.calt','uniFED7.zz25','uniFED8','uniFED8.zz07',
       'uniFED7_uniFEF0','uniFED8_uniFBAF','uniFED8_uniFEF0'}
FA_DOT_ALREADY_ABOVE = {'uniFED3_afii57454_uniFEE0_afii57456_uniFEE0_uniFEEA_afii57456'}
# Noon forms the font draws with no dot at all (isolated and final noon, and ligatures containing them)
NOON = {'noon','uniFEE6','uniFEE6_afii57456_uni06E2','noon_afii57457_afii57455_uni0653','_959'}
NOON_SECOND = {'uniFEE8_uniFEE6'}      # medial noon already dotted; the final one is not
YA = {'yeh','uniFEF2'}                 # isolated ya: dotless in the font (same glyph as alef maksura), so dotted only when the text letter is ي
GAP, CLEAR = 190, 60

def is_noon_fix(name):
    return name in NOON or name in NOON_SECOND or ('uniFEE6' in name and not name.startswith('uniFEE6_'))

class Dots:
    def __init__(self, tt):
        self.gs = tt.getGlyphSet(); self.cache = {}

    def contours(self, name):
        pen = DecomposingRecordingPen(self.gs); self.gs[name].draw(pen)
        out, cur = [], []
        for op, args in pen.value:
            cur.append((op, args))
            if op in ('closePath', 'endPath'): out.append(cur); cur = []
        return out

    @staticmethod
    def box(contour):
        p = [q for _, a in contour for q in a if q]
        return min(x for x, _ in p), min(y for _, y in p), max(x for x, _ in p), max(y for _, y in p)

    @staticmethod
    def path(contours):
        pen = SVGPathPen(None)
        for c in contours:
            for op, args in c: getattr(pen, op)(*args)
        return pen.getCommands()

    def bounds(self, name):
        b = [self.box(c) for c in self.contours(name)]
        return (min(v[0] for v in b), min(v[1] for v in b), max(v[2] for v in b), max(v[3] for v in b)) if b else None

    def glyph(self, name):
        """(svg path, box of the new dots) for a fa or qaf glyph"""
        if name in self.cache: return self.cache[name]
        if is_noon_fix(name): return self.noon(name)
        cs = self.contours(name); bx = [self.box(c) for c in cs]
        inside = lambda i, j: i != j and bx[j][0] <= bx[i][0] and bx[j][1] <= bx[i][1] and bx[j][2] >= bx[i][2] and bx[j][3] >= bx[i][3]
        holes = [i for i in range(len(cs)) if any(inside(i, j) for j in range(len(cs)))]
        head = max(holes, key=lambda i: bx[i][2])           # rightmost counter = head of the first letter
        body = next(j for j in range(len(cs)) if inside(head, j))
        cx = (bx[head][0] + bx[head][2]) / 2
        top = max(q[1] for _, a in cs[body] for q in a if q and abs(q[0] - cx) < 160)
        small = [i for i in range(len(cs)) if i not in holes and i != body
                 and bx[i][2] - bx[i][0] < 300 and bx[i][3] - bx[i][1] < 300]
        if name in FA: old = [i for i in small if bx[i][3] < 50]                          # dot below
        else:          old = [i for i in small if bx[i][1] > top and abs((bx[i][0]+bx[i][2])/2 - cx) < 300]
        assert len(old) <= 1, (name, old)
        dot = self.contours('_' if name in FA else '_.007'); d = self.box(dot[0])
        dx, dy = round(cx - (d[0] + d[2]) / 2), round(top + GAP - d[1])
        moved = [[(op, tuple((q[0] + dx, q[1] + dy) if q else q for q in a)) for op, a in c] for c in dot]
        res = self.path([c for i, c in enumerate(cs) if i not in old] + moved), (d[0]+dx, d[1]+dy, d[2]+dx, d[3]+dy)
        self.cache[name] = res
        return res

    def ya(self, name):
        key = name + '*'
        if key in self.cache: return self.cache[key]
        cs = self.contours(name); pts = [q for _, a in cs[0] for q in a if q]
        x0, x1, y0 = min(x for x, _ in pts), max(x for x, _ in pts), min(y for _, y in pts)
        dot = self.contours('_.007'); d = self.box(dot[0])
        dx, dy = round((x0 + x1) / 2 - (d[0] + d[2]) / 2), round(y0 - 120 - d[3])
        moved = [[(op, tuple((q[0] + dx, q[1] + dy) if q else q for q in a)) for op, a in c] for c in dot]
        self.cache[key] = (self.path(cs + moved), (d[0]+dx, d[1]+dy, d[2]+dx, d[3]+dy))
        return self.cache[key]

    def noon(self, name):
        """Final noon (alone or inside a ligature) is drawn without its dot by this font: add one above the bowl."""
        cs = self.contours(name)
        body = max(cs, key=lambda c: self.box(c)[2] - self.box(c)[0])
        pts = [q for _, a in body for q in a if q]
        x0 = min(x for x, _ in pts)
        head = max(pts, key=lambda q: q[1])[0] if name.startswith('noon') else x0 + 885   # spike of the final noon
        left_top = max(y for x, y in pts if x < x0 + 0.2 * (head - x0))
        dot = self.contours('_'); d = self.box(dot[0])
        dx, dy = round(x0 + 0.58 * (head - x0) - (d[0] + d[2]) / 2), round(left_top + 90 - d[1])
        moved = [[(op, tuple((q[0] + dx, q[1] + dy) if q else q for q in a)) for op, a in c] for c in dot]
        res = self.path(cs + moved), (d[0]+dx, d[1]+dy, d[2]+dx, d[3]+dy)
        self.cache[name] = res
        return res

    def lift_marks(self, placed, marks):
        """placed: [name, x, y, cluster]. Raise harakat that would now sit on a dot."""
        for name, x, y, cluster in placed:
            if name not in FA and name not in QAF and not is_noon_fix(name): continue
            l, b, r, t = self.glyph(name)[1]
            hit = []
            for m in placed:
                if m[3] != cluster or m[0] not in marks: continue
                mb = self.bounds(m[0])
                if mb and m[1]+mb[2] > x+l-20 and m[1]+mb[0] < x+r+20 and m[2]+mb[3] > b-CLEAR and m[2]+mb[1] > 300:
                    hit.append((m, m[2] + mb[1]))
            if hit:
                lift = max(0, y + t + CLEAR - min(low for _, low in hit))
                for m, _ in hit: m[2] += lift
