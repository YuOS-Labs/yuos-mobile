#!/usr/bin/env python3
"""Subset the Yu desktop's Material Symbols Rounded font to the icons the app uses.

Scans app/, components/ and hooks/ for quoted icon names (append `.fill` for the
filled style) and writes assets/fonts/MaterialSymbolsRounded.ttf plus the
name→codepoint map in assets/fonts/material-symbols.json. Run it after adding an
icon name. Requires fonttools.
"""
import json
import pathlib
import re
import sys

from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = pathlib.Path(__file__).resolve().parent.parent
SOURCE = sys.argv[1] if len(sys.argv) > 1 else (
    '/usr/lib/yuos/system-desktop/resources/usr/share/yuos-desktop-shell/'
    'assets/material-symbols/MaterialSymbolsRounded.ttf'
)


def ligature_codepoints(font):
    cmap = font.getBestCmap()
    chars = {g: chr(cp) for cp, g in cmap.items() if cp < 128}
    pua = {}
    for cp, g in cmap.items():
        if cp >= 0xE000:
            pua.setdefault(g, cp)
    names = {}
    for lookup in font['GSUB'].table.LookupList.Lookup:
        for st in lookup.SubTable:
            if st.LookupType == 7:
                st = st.ExtSubTable
            for first, ligs in getattr(st, 'ligatures', {}).items():
                for lig in ligs:
                    parts = [first, *lig.Component]
                    if lig.LigGlyph in pua and all(p in chars for p in parts):
                        names.setdefault(''.join(chars[p] for p in parts).lower(), pua[lig.LigGlyph])
    return names


def used_names(available):
    used = set()
    for folder in ('app', 'components', 'hooks'):
        for path in (ROOT / folder).rglob('*.ts*'):
            for name in re.findall(r"['\"]([a-z0-9_]+(?:\.fill)?)['\"]", path.read_text()):
                if name.removesuffix('.fill') in available:
                    used.add(name)
    return sorted(used)


def instance(fill):
    return instancer.instantiateVariableFont(TTFont(SOURCE), {'FILL': fill, 'GRAD': 0, 'opsz': 24, 'wght': 400})


def main():
    available = ligature_codepoints(TTFont(SOURCE))
    names = used_names(available)
    outline = [n for n in names if not n.endswith('.fill')]
    filled = [n for n in names if n.endswith('.fill')]

    font = instance(0)
    glyph_map = {n: available[n] for n in outline}
    subsetter = subset.Subsetter(subset.Options(layout_features=[], name_IDs=['*'], notdef_outline=True))
    subsetter.populate(unicodes=glyph_map.values())
    subsetter.subset(font)

    if filled:
        solid = instance(1)
        solid_glyphs = solid.getGlyphSet()
        solid_cmap = solid.getBestCmap()
        taken = set(available.values())
        free = (cp for cp in range(0xE000, 0xF900) if cp not in taken)
        for name in filled:
            src = solid_cmap[available[name.removesuffix('.fill')]]
            pen = TTGlyphPen(solid_glyphs)
            solid_glyphs[src].draw(pen)
            glyph = name.replace('.', '_')
            font['glyf'][glyph] = pen.glyph()
            font['hmtx'][glyph] = solid['hmtx'][src]
            glyph_map[name] = next(free)
            for table in font['cmap'].tables:
                if table.isUnicode():
                    table.cmap[glyph_map[name]] = glyph

    font.save(ROOT / 'assets/fonts/MaterialSymbolsRounded.ttf')
    (ROOT / 'assets/fonts/material-symbols.json').write_text(json.dumps(dict(sorted(glyph_map.items())), indent=0) + '\n')
    print(f'{len(glyph_map)} icons')


if __name__ == '__main__':
    main()
