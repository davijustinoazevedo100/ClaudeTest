"""
Convert an OpenType/TrueType font into a three.js typeface JSON (the format
FontLoader / TextGeometry read), keeping only the characters the reel needs.

It also bakes a pair-kerning table with HarfBuzz, because three.js lays text
out by advance width only. The reel applies the table itself.

    python3 tools/font2three.py /usr/share/fonts/opentype/inter/InterDisplay-Black.otf \
        fonts/InterDisplay-Black.typeface.json
"""
import json
import sys

import uharfbuzz as hb
from fontTools.pens.basePen import BasePen
from fontTools.pens.reverseContourPen import ReverseContourPen
from fontTools.ttLib import TTFont

UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÁÂÃÀÇÉÊÍÓÔÕÚ'
CHARS = UPPER + UPPER.lower() + '0123456789 .,:;!?-–—·\'"/()&@#%+*=<>'


class OutlinePen(BasePen):
    """Records glyph outlines as typeface.json commands (y up, font units)."""

    def __init__(self, glyphset):
        super().__init__(glyphset)
        self.cmds = []
        self.contours = []          # points per contour, to measure winding
        self._pts = []

    def _moveTo(self, p):
        self._pts = [p]
        self.cmds += ['m', p[0], p[1]]

    def _lineTo(self, p):
        self._pts.append(p)
        self.cmds += ['l', p[0], p[1]]

    def _curveToOne(self, p1, p2, p3):
        self._pts += [p1, p2, p3]
        # typeface.json order: end point first, then the two control points
        self.cmds += ['b', p3[0], p3[1], p1[0], p1[1], p2[0], p2[1]]

    def _qCurveToOne(self, p1, p2):
        self._pts += [p1, p2]
        self.cmds += ['q', p2[0], p2[1], p1[0], p1[1]]

    def _closePath(self):
        self.contours.append(self._pts)
        self._pts = []

    _endPath = _closePath


def signed_area(pts):
    return sum(pts[i][0] * pts[i - 1][1] - pts[i - 1][0] * pts[i][1] for i in range(len(pts))) / 2


def fmt(v):
    v = round(v, 1)
    return str(int(v)) if v == int(v) else str(v)


def main(src, dst):
    font = TTFont(src)
    cmap = font.getBestCmap()
    gs = font.getGlyphSet()
    upm = font['head'].unitsPerEm

    # three.js treats clockwise contours (y up) as solids. TrueType outlines
    # already are; CFF outlines run the other way. Decide from the 'O'.
    probe = OutlinePen(gs)
    gs[cmap[ord('O')]].draw(probe)
    outer = max(probe.contours, key=lambda c: abs(signed_area(c)))
    reverse = signed_area(outer) > 0

    glyphs = {}
    for ch in CHARS:
        if ord(ch) not in cmap:
            print(f'  missing glyph {ch!r}', file=sys.stderr)
            continue
        name = cmap[ord(ch)]
        pen = OutlinePen(gs)
        gs[name].draw(ReverseContourPen(pen) if reverse else pen)
        pts = [p for c in pen.contours for p in c]
        glyphs[ch] = {
            'ha': gs[name].width,
            'x_min': min((p[0] for p in pts), default=0),
            'x_max': max((p[0] for p in pts), default=0),
            'o': ' '.join(c if isinstance(c, str) else fmt(c) for c in pen.cmds),
        }

    # pair kerning, measured by shaping every pair of uppercase/digit glyphs
    blob = hb.Blob.from_file_path(src)
    hbfont = hb.Font(hb.Face(blob))
    kset = UPPER + '0123456789.,-'
    kern = {}
    for a in kset:
        for b in kset:
            buf = hb.Buffer()
            buf.add_str(a + b)
            buf.guess_segment_properties()
            hb.shape(hbfont, buf, {'kern': True, 'liga': False})
            adv = buf.glyph_positions[0].x_advance
            if ord(a) in cmap and adv != gs[cmap[ord(a)]].width:
                kern[a + b] = adv - gs[cmap[ord(a)]].width

    head, hhea, post = font['head'], font['hhea'], font['post']
    name = font['name'].getDebugName(4) or 'font'
    data = {
        'glyphs': glyphs,
        'kerning': kern,
        'familyName': name,
        'ascender': hhea.ascent,
        'descender': hhea.descent,
        'underlinePosition': post.underlinePosition,
        'underlineThickness': post.underlineThickness,
        'boundingBox': {'xMin': head.xMin, 'yMin': head.yMin, 'xMax': head.xMax, 'yMax': head.yMax},
        'resolution': upm,
        'capHeight': getattr(font['OS/2'], 'sCapHeight', int(upm * 0.7)),
        'original_font_information': {'fullName': name, 'license': 'SIL Open Font License 1.1'},
        'cssFontWeight': 'normal',
        'cssFontStyle': 'normal',
    }
    with open(dst, 'w') as f:
        json.dump(data, f, separators=(',', ':'), ensure_ascii=False)
    print(f'wrote {dst}: {len(glyphs)} glyphs, {len(kern)} kerning pairs, '
          f'{"reversed CFF" if reverse else "TrueType"} winding, {upm} upm')


if __name__ == '__main__':
    main(*sys.argv[1:3])
