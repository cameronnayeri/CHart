"""Checks a compiled font with fontTools and OTS (the sanitizer browsers use).

Usage: .venv/bin/python scripts/check_font.py FONT [FONT ...]
Prints one JSON object per font: tables, names, cmap, metrics and outline
measurements of every glyph, plus OTS problems. Exit code 1 if any check fails.
"""

import json
import sys

from fontTools.pens.areaPen import AreaPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.recordingPen import RecordingPen
from fontTools.ttLib import TTFont

REQUIRED = ["head", "hhea", "maxp", "OS/2", "name", "cmap", "post", "hmtx"]


def check(path):
    problems = []
    font = TTFont(path)
    tables = sorted(font.keys())
    for tag in REQUIRED:
        if tag not in font:
            problems.append(f"missing table {tag}")
    if "CFF " not in font and "glyf" not in font:
        problems.append("no outlines (CFF or glyf)")

    names = {str(n.nameID): n.toUnicode() for n in font["name"].names if n.platformID == 3}
    for nid in ("1", "2", "4", "6"):
        if not names.get(nid, "").strip():
            problems.append(f"empty name ID {nid}")

    cmap = font.getBestCmap() or {}
    gs = font.getGlyphSet()
    glyphs = {}
    for name in font.getGlyphOrder():
        area, bounds, rec = AreaPen(gs), BoundsPen(gs), RecordingPen()
        gs[name].draw(area)
        gs[name].draw(bounds)
        gs[name].draw(rec)
        contours = sum(1 for op, _ in rec.value if op == "moveTo") or sum(1 for op, _ in rec.value if op == "closePath")
        glyphs[name] = {
            "advance": font["hmtx"][name][0],
            "area": abs(area.value),
            "bounds": list(bounds.bounds) if bounds.bounds else None,
            "contours": contours,
        }

    ots_ok, ots_log = None, ""
    try:
        import ots

        result = ots.sanitize(path, capture_output=True)
        ots_ok = result.returncode == 0
        ots_log = (result.stdout + result.stderr).decode("utf8", "replace").strip()
        if not ots_ok:
            problems.append("OTS rejected the font: " + ots_log)
    except ImportError:
        ots_log = "opentype-sanitizer not installed"

    return {
        "path": path,
        "ok": not problems,
        "problems": problems,
        "tables": tables,
        "names": {k: names.get(k) for k in ("1", "2", "4", "6")},
        "cmap": {f"U+{cp:04X}": g for cp, g in sorted(cmap.items())},
        "unitsPerEm": font["head"].unitsPerEm,
        "glyphs": glyphs,
        "ots": {"ok": ots_ok, "log": ots_log},
    }


if __name__ == "__main__":
    results = [check(p) for p in sys.argv[1:]]
    print(json.dumps(results, indent=2))
    sys.exit(0 if all(r["ok"] for r in results) else 1)
