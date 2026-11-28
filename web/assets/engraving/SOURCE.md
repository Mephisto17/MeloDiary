# MeloDiary engraving paths

The treble clef (`gClef`, U+E050) and bass clef (`fClef`, U+E062) are unchanged outlines extracted from **Bravura**, the SMuFL reference music font by Steinberg Media Technologies GmbH. They are drawn as inline SVG paths, so Android does not need an installed music font.

- Official source: https://github.com/steinbergmedia/bravura
- Pinned commit: `37b194378b710cc40e406ab6c4b07608bb9548ae`
- Font: https://raw.githubusercontent.com/steinbergmedia/bravura/37b194378b710cc40e406ab6c4b07608bb9548ae/redist/otf/Bravura.otf
- Original font SHA-256: `cdf0f893ee1fdb64b7f6713d71ee0dcfc349c0ac01429a8e451b01a9e79f5f3b`
- Copyright © 2026 Steinberg Media Technologies GmbH, Reserved Font Name “Bravura”.
- License: SIL Open Font License 1.1; the complete upstream text and notice are in `OFL.txt`.

Only the two vector outlines and their metrics are included. No modified font family is distributed. The application scales the outlines and flips the font coordinate system to SVG; it does not alter their control points. The original Bravura name identifies the source, not a renamed derivative font.

Reproduce with Python and `fonttools`:

```powershell
python scripts/extract-engraving-glyphs.py --font ../bravura-source/Bravura.otf --download
```

Omit `--download` to use an existing font file. The script checks the pinned font SHA-256 before extracting. Bravura uses 250 font units per staff space; glyph origins align respectively with the G4 line and the F3 line.
