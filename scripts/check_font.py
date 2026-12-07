"""Checks a compiled font with fontTools and OTS (the sanitizer browsers use).

Usage: .venv/bin/python scripts/check_font.py FONT [FONT ...]
Prints one JSON object per font: tables, names, cmap, metrics and outline
measurements of every glyph, plus OTS problems. Exit code 1 if any check fails.

Phase 6 adds the checks that decide whether a font installs on macOS and Windows
and shows up correctly in font menus: Windows names, a PostScript name an installer
accepts, the four-style menu model, embedding allowed, and vertical metrics that do
not clip any glyph on Windows. They are listed under "install".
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

    names = {str(n.nameID): n.toUnicode() for n in font["name"].names if n.platformID == 3 and n.langID == 0x409}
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

    install, warnings = install_checks(font, names, glyphs, problems)

    return {
        "path": path,
        "install": install,
        "warnings": warnings,
        "ok": not problems,
        "problems": problems,
        "tables": tables,
        "names": {k: names.get(k) for k in [str(i) for i in range(0, 18)] if names.get(k) is not None},
        "cmap": {f"U+{cp:04X}": g for cp, g in sorted(cmap.items())},
        "unitsPerEm": font["head"].unitsPerEm,
        "glyphs": glyphs,
        "ots": {"ok": ots_ok, "log": ots_log},
    }


PS_BAD = set("[](){}<>/%")


def install_checks(font, names, glyphs, problems):
    """What an installer and a font menu look at. Appends to problems; returns facts and warnings."""
    warnings = []
    os2, head, hhea = font["OS/2"], font["head"], font["hhea"]

    # Windows reads names from platform 3 (Windows, Unicode BMP, US English).
    if not any(n.platformID == 3 and n.platEncID == 1 and n.langID == 0x409 for n in font["name"].names):
        problems.append("no Windows English names (platform 3, encoding 1, language 0x409)")
    ps = names.get("6", "")
    if len(ps) > 63:
        problems.append(f"PostScript name is {len(ps)} characters, more than 63")
    if any(ord(c) < 33 or ord(c) > 126 or c in PS_BAD for c in ps):
        problems.append(f"PostScript name {ps!r} has characters installers refuse")
    subfamily = names.get("2", "")
    if subfamily not in ("Regular", "Bold", "Italic", "Bold Italic"):
        problems.append(f"name ID 2 is {subfamily!r}: menus expect Regular, Bold, Italic or Bold Italic")
    family = names.get("1", "")
    if len(family) > 31:
        warnings.append(f"name ID 1 is {len(family)} characters: some Windows apps cut it after 31")
    if names.get("4", "").strip() == "":
        problems.append("no full name (ID 4)")

    # Embedding: 0 is installable, the only setting that lets every app use the font.
    if os2.fsType != 0:
        problems.append(f"fsType is {os2.fsType}: embedding is restricted")
    if os2.usWeightClass not in range(100, 1000, 100):
        problems.append(f"usWeightClass {os2.usWeightClass} is not 100 to 900 in steps of 100")
    bold = subfamily in ("Bold", "Bold Italic")
    if bool(os2.fsSelection & (1 << 5)) != bold or bool(head.macStyle & 1) != bold:
        problems.append("the bold bits in OS/2 fsSelection and head macStyle do not match name ID 2")
    if not bold and not subfamily.endswith("Italic") and not os2.fsSelection & (1 << 6):
        problems.append("fsSelection does not mark a Regular font as REGULAR")

    # Windows clips anything outside usWinAscent and usWinDescent.
    y_max = max((g["bounds"][3] for g in glyphs.values() if g["bounds"]), default=0)
    y_min = min((g["bounds"][1] for g in glyphs.values() if g["bounds"]), default=0)
    if os2.usWinAscent < y_max:
        problems.append(f"usWinAscent {os2.usWinAscent} is below the highest point {y_max}: Windows clips it")
    if os2.usWinDescent < -y_min:
        problems.append(f"usWinDescent {os2.usWinDescent} is above the lowest point {y_min}: Windows clips it")
    if hhea.ascent <= 0 or hhea.descent >= 0:
        problems.append("hhea ascender and descender are not above and below the baseline")

    # Windows needs a Unicode BMP cmap.
    if not any(t.platformID == 3 and t.platEncID == 1 for t in font["cmap"].tables):
        problems.append("no Windows Unicode cmap (3, 1)")
    if not 16 <= head.unitsPerEm <= 16384:
        problems.append(f"unitsPerEm {head.unitsPerEm} is outside 16 to 16384")

    install = {
        "fsType": os2.fsType,
        "weightClass": os2.usWeightClass,
        "fsSelection": os2.fsSelection,
        "macStyle": head.macStyle,
        "winAscent": os2.usWinAscent,
        "winDescent": os2.usWinDescent,
        "yMax": y_max,
        "yMin": y_min,
        "version": head.fontRevision,
    }
    return install, warnings


if __name__ == "__main__":
    results = [check(p) for p in sys.argv[1:]]
    print(json.dumps(results, indent=2))
    sys.exit(0 if all(r["ok"] for r in results) else 1)
