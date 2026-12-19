#!/usr/bin/env python3
"""Render the supplied WS block mark as reproducible SVG icon sources."""
import html
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MARK = [
    '░██       ░██   ░██████   ',
    '░██       ░██  ░██   ░██  ',
    '░██  ░██  ░██ ░██         ',
    '░██ ░████ ░██  ░████████  ',
    '░██░██ ░██░██         ░██ ',
    '░████   ░████  ░██   ░██  ',
    '░███     ░███   ░██████   ',
]
BG, INK = '#101210', '#d2efac'


def source(width=432, rounded=False, transparent=False):
    columns = max(len(line.rstrip()) for line in MARK)
    scale = width / columns
    height = len(MARK) * 2 * scale
    left, top = (512 - width) / 2, (512 - height) / 2
    solids, shades = [], []
    for row, line in enumerate(MARK):
        for column, char in enumerate(line):
            if char in ('█', '░'):
                shape = f'M{column} {row*2}h1v2h-1z'
                (solids if char == '█' else shades).append(shape)
    background = '' if transparent else f'<rect width="512" height="512" rx="{96 if rounded else 0}" fill="{BG}"/>'
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Wordsmith WS">'
            '<title>Wordsmith WS</title>'
            f'<defs><pattern id="shade" width=".5" height=".5" patternUnits="userSpaceOnUse"><path d="M0 0h.25v.25H0z" fill="{INK}"/></pattern></defs>'
            f'{background}<g transform="translate({left:.6f} {top:.6f}) scale({scale:.6f})">'
            f'<path d="{"".join(shades)}" fill="url(#shade)"/>'
            f'<path d="{"".join(solids)}" fill="{INK}"/></g></svg>')


def build():
    target = ROOT / 'icons'
    target.mkdir(exist_ok=True)
    (target / 'mark.txt').write_text('\n'.join(line.rstrip() for line in MARK) + '\n', encoding='utf-8')
    for name, options in [('favicon.svg', {'rounded': True}), ('app-icon.svg', {}),
                          ('maskable.svg', {'width': 340}), ('mark.svg', {'transparent': True})]:
        (target / name).write_text(source(**options) + '\n', encoding='utf-8')
    jobs = [
        *[{'source': 'favicon.svg', 'size': size, 'file': f'favicon-{size}x{size}.png'} for size in (16, 32, 48)],
        {'source': 'app-icon.svg', 'size': 180, 'file': 'apple-touch-icon.png'},
        {'source': 'app-icon.svg', 'size': 192, 'file': 'icon-192.png'},
        {'source': 'app-icon.svg', 'size': 512, 'file': 'icon-512.png'},
        {'source': 'maskable.svg', 'size': 512, 'file': 'icon-maskable-512.png'},
    ]
    (target / 'export-sizes.json').write_text(json.dumps(jobs, indent=2) + '\n')
    (target / 'README.txt').write_text(
        'Wordsmith WS icon pack\n\n'
        'Original block mark supplied by the project owner.\n'
        'Vectors preserve every solid and shaded cell; shade cells use a 25% dot pattern.\n'
        f'Palette: background {BG}, mark {INK}.\n\n'
        'favicon.svg and favicon.ico: browser icons.\n'
        'favicon-16x16/32x32/48x48.png: browser PNG fallbacks.\n'
        'apple-touch-icon.png: opaque 180px iPhone icon.\n'
        'icon-192.png and icon-512.png: standard app icons.\n'
        'icon-maskable-512.png: mark fits inside the central 80% safe circle.\n'
        'mark.svg: transparent source mark.\n'
        'app-icon.svg and maskable.svg: opaque vector masters.\n'
        'mark.txt: supplied ASCII/block source.\n'
        'export-sizes.json: raster export sizes.\n', encoding='utf-8')
    print(target)


if __name__ == '__main__':
    build()
