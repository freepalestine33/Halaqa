#!/usr/bin/env python3
"""Builds index.html. Ayah text is copied from the KFGQPC file byte for byte - never edit it by hand."""
import json, re, sqlite3, pathlib
import uharfbuzz as hb                          # pip install uharfbuzz fonttools
from fontTools.ttLib import TTFont
from dots import Dots, FA, QAF, FA_DOT_ALREADY_ABOVE, is_noon_fix, YA
R = pathlib.Path(__file__).resolve().parent
src = json.load(open(R/'warshData_v10.json', encoding='utf-8'))
db = sqlite3.connect(':memory:'); db.executescript((R/'quran_athman.sql').read_text(encoding='utf-8'))
rows = db.execute('select start_sura,start_ayah,end_sura,end_ayah from quran_athman order by rowid').fetchall()
idx = {(r['sura_no'], r['aya_no']): i for i, r in enumerate(src)}
assert len(src) == 6214 and len(rows) == 480
nxt = 0
for a, b, c, d in rows:                       # athman must cover the mushaf with no gap or overlap
    assert idx[a, b] == nxt; nxt = idx[c, d] + 1
assert nxt == len(src)
data = {
  'surahs': {r['sura_no']: r['sura_name_ar'].strip() for r in src},
  'ayat': [[r['sura_no'], r['aya_no'], r['aya_text']] for r in src],
  'athman': [[idx[a, b], idx[c, d]] for a, b, c, d in rows],
  # Warsh and Hafs number ayat differently, and the tafsir source counts as Hafs:
  # "sura:warsh_aya" -> [first, last] Hafs aya, listed only where the numbers differ.
  'hafs': json.load(open(R/'warsh_hafs.json')),
}
# Words are shaped here and drawn as SVG paths, so no phone font engine can drop or move a dot or haraka
# (iOS did exactly that with this font).
ttf = R/'warsh.10.ttf'
tt = TTFont(ttf); order = tt.getGlyphOrder()
hbfont = hb.Font(hb.Face(ttf.read_bytes()))
words, glyphs, ids = {}, {}, {}
dots = Dots(tt)
marks = {n for n, c in tt['GDEF'].table.GlyphClassDef.classDefs.items() if c == 3}
# When ya (or waw) carries its own sukun or madda and a hamza follows (شَيْـٔا), the shaper would merge
# the two into ئ and the ya would vanish. A tatweel, for drawing only, keeps the hamza on the line as in the mushaf.
OWN_MARK_THEN_HAMZA = re.compile('([\u0648\u064a\u06d2][\u064b-\u0653\u0656-\u065f\u0670]+)([\u0654\u0655])')
for w in sorted({w for r in src for w in re.split('[ \xa0]+', r['aya_text']) if w}):
    drawn = OWN_MARK_THEN_HAMZA.sub('\\1\u0640\\2', w)
    buf = hb.Buffer(); buf.add_str(drawn); buf.guess_segment_properties()
    if re.fullmatch('[\u0660-\u0669]+', w): buf.direction = 'ltr'   # aya numbers read left to right
    hb.shape(hbfont, buf)
    x, placed = 0, []
    for g, p in zip(buf.glyph_infos or [], buf.glyph_positions or []):
        assert g.codepoint != 0, ('missing glyph', w)
        nm = order[g.codepoint]
        if nm in YA and drawn[g.cluster] == '\u064a': nm += '*'          # ي drawn with its two dots
        placed.append([nm, x + p.x_offset, p.y_offset, g.cluster])
        x += p.x_advance
    # every fa and qaf letter of the word must be one of the glyphs we re-dot
    names = [q[0] for q in placed]
    assert sum(n in FA or n in FA_DOT_ALREADY_ABOVE for n in names) == w.count('\u0641'), ('fa', w, names)
    assert sum(n in QAF for n in names) == w.count('\u0642'), ('qaf', w, names)
    dots.lift_marks(placed, marks)
    out = []
    for name, gx, gy, _ in placed:
        d = dots.ya(name[:-1])[0] if name.endswith('*') else dots.glyph(name)[0] if name in FA or name in QAF or is_noon_fix(name) else Dots.path(dots.contours(name))
        if d:
            i = ids.setdefault(name, len(ids)); glyphs[i] = d
            out += [i, gx, gy]
    words[w] = [x, *out]
data.update(words=words, glyphs=glyphs, em=tt['head'].unitsPerEm, asc=tt['hhea'].ascent, desc=tt['hhea'].descent)
html = (R/'template.html').read_text(encoding='utf-8')
html = html.replace('__DATA__', json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/'))
html = html.replace('__RECITE__', (R/'recite.js').read_text(encoding='utf-8').replace('</script', '<\\/script'))   # voice-recitation engine, inlined
(R/'index.html').write_text(html, encoding='utf-8')
print('OK', len(html.encode()))
