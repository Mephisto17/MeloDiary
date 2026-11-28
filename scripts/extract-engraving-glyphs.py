"""Extract two unchanged Bravura outlines for offline, platform-independent SVG.

Requires fonttools (pip install fonttools).
python scripts/extract-engraving-glyphs.py --font /cache/Bravura.otf
Add --download to fetch the pinned upstream font and its complete OFL license.
HTTPS_PROXY is respected by Python's standard urllib downloader.
"""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen

COMMIT = "37b194378b710cc40e406ab6c4b07608bb9548ae"
FONT_SHA256 = "cdf0f893ee1fdb64b7f6713d71ee0dcfc349c0ac01429a8e451b01a9e79f5f3b"
SOURCE = f"https://raw.githubusercontent.com/steinbergmedia/bravura/{COMMIT}"
ROOT = Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--font", type=Path, required=True)
parser.add_argument("--output", type=Path, default=ROOT / "web/assets/engraving")
parser.add_argument("--download", action="store_true")
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
if args.download:
    args.font.parent.mkdir(parents=True, exist_ok=True)
    args.font.write_bytes(urlopen(f"{SOURCE}/redist/otf/Bravura.otf", timeout=60).read())
    (args.output / "OFL.txt").write_bytes(urlopen(f"{SOURCE}/LICENSE.txt", timeout=60).read())
if hashlib.sha256(args.font.read_bytes()).hexdigest() != FONT_SHA256:
    raise SystemExit("Pinned upstream Bravura.otf SHA-256 mismatch")
font = TTFont(args.font)
glyph_set, cmap = font.getGlyphSet(), font.getBestCmap()
glyphs = {}
for name, codepoint in (("gClef", 0xE050), ("fClef", 0xE062)):
    glyph = glyph_set[cmap[codepoint]]
    pen, bounds_pen = SVGPathPen(glyph_set), BoundsPen(glyph_set)
    glyph.draw(pen)
    glyph.draw(bounds_pen)
    bounds = list(bounds_pen.bounds)
    glyphs[name] = {"codepoint": f"U+{codepoint:04X}", "bounds": bounds, "path": pen.getCommands()}
    x0, y0, x1, y1 = bounds
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {x1-x0} {y1-y0}"><title>{name} from Bravura, Steinberg, SIL OFL 1.1</title><path transform="translate({-x0} {y1}) scale(1 -1)" d="{pen.getCommands()}"/></svg>\n'
    (args.output / f"{name}.svg").write_text(svg, encoding="utf-8")
module = "/** Unmodified Bravura glyph outlines; Steinberg, SIL OFL 1.1. See OFL.txt and SOURCE.md. */\n"
module += f"export const BRAVURA_STAFF_SPACE = {font['head'].unitsPerEm / 4:g};\n"
module += "export const ENGRAVING_CLEFS = " + json.dumps(glyphs, ensure_ascii=False, separators=(",", ":")) + ";\n"
(args.output / "clefs.mjs").write_text(module, encoding="utf-8")
provenance = {"repository": "steinbergmedia/bravura", "commit": COMMIT, "fontSource": f"{SOURCE}/redist/otf/Bravura.otf", "fontSha256": FONT_SHA256, "unitsPerEm": font['head'].unitsPerEm, "staffSpaceUnits": font['head'].unitsPerEm / 4, "glyphs": {k: {"codepoint": v['codepoint'], "bounds": v['bounds']} for k, v in glyphs.items()}, "license": "SIL Open Font License 1.1", "modification": "Two unmodified outlines extracted as SVG paths; no font file or replacement font family distributed."}
(args.output / "provenance.json").write_text(json.dumps(provenance, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Extracted {len(glyphs)} glyphs to {args.output}")
