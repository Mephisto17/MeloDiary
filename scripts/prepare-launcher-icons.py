"""Resize the approved generated artwork to Android launcher densities; no image generation.

Usage: py scripts/prepare-launcher-icons.py /absolute/path/to/approved-square.png
The artwork must already have a centered subject and full-bleed, unrounded background.
Requires Pillow. Adaptive icons use the system's single mask, never baked rounded corners.
"""
from pathlib import Path
import sys
from PIL import Image, ImageDraw

repo = Path(__file__).resolve().parents[1]
source = Path(sys.argv[1]) if len(sys.argv) > 1 else repo / 'web/assets/brand/app-icon.png'
image = Image.open(source).convert('RGB')
if image.width != image.height:
    raise ValueError('Launcher artwork must be square')
image = image.resize((1024, 1024), Image.Resampling.LANCZOS)
brand = repo / 'web/assets/brand'
brand.mkdir(parents=True, exist_ok=True)
image.save(brand / 'app-icon.png', optimize=True)
for density, size, foreground_size in [
    ('mdpi', 48, 108), ('hdpi', 72, 162), ('xhdpi', 96, 216),
    ('xxhdpi', 144, 324), ('xxxhdpi', 192, 432),
]:
    folder = repo / 'android/app/src/main/res' / f'mipmap-{density}'
    folder.mkdir(parents=True, exist_ok=True)
    image.resize((size, size), Image.Resampling.LANCZOS).save(folder / 'ic_launcher.png', optimize=True)
    image.resize((foreground_size, foreground_size), Image.Resampling.LANCZOS).save(
        folder / 'ic_launcher_foreground.png', optimize=True)
print('Saved 1024px brand artwork, 5 legacy launcher sizes and 5 adaptive foreground sizes.')
if len(sys.argv) > 2:
    # Visual QA only: the center 72/108 window is what a normal adaptive mask shows.
    visible = image.crop((171, 171, 853, 853)).resize((512, 512), Image.Resampling.LANCZOS).convert('RGBA')
    mask = Image.new('L', (512, 512), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, 511, 511), fill=255)
    visible.putalpha(mask)
    visible.save(Path(sys.argv[2]))
    print('Saved circular adaptive preview.')
