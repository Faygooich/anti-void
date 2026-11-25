"""
Turns the author's колпак drawing (any frame, transparent background, brim at the bottom, pompom
to the right) into the two season pictures:

  src/content/season/cereteel/kolpak.png   Церетэл's hat part on the kit's canvas: the cap's own
                                           canvas (699x306) centred at the bottom with PAD_SIDE px
                                           more on each side, PAD_TOP on top, PAD_BOTTOM below; the brim's
                                           bottom lies on the cap's brim line (BRIM_Y of the cap).
  src/content/season/site/favicon-kolpak.png  the site's icon, 512x512, the whole hat centred.

  python tools/kolpak-cut/cut.py <drawing.png> [--scale 1.0] [--dx 0] [--dy 0]

The author's колпак of 2026-11-25 is cut with --scale 0.95 --dx 0 --dy 45 (the author: 1.1 / -50 came out too big and too far right; lower and the hair
fringe covers the fur).

--scale: brim width in cap pixels / the drawing's brim width. --dx/--dy shift the hat on the cap
canvas (cap pixels, +y down). Keep PAD_SIDE/PAD_TOP/PAD_BOTTOM equal to KOLPAK_PAD in cereteelSystem.ts.
"""
import argparse
import hashlib
import os

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SEASON = os.path.join(ROOT, 'src', 'content', 'season')
CAP_W, CAP_H = 699, 306
PAD_SIDE, PAD_TOP, PAD_BOTTOM = 220, 220, 120
BRIM_Y = 263  # the cap's brim line from the cap canvas's top (the kit's blue line)
BRIM_W = 610  # the brim's width on the cap canvas at --scale 1
PLAYER_BRIM = 300  # the brim's width on the players' picture, px


def ink_box(a):
    ys, xs = np.nonzero(a[:, :, 3] > 20)
    return xs.min(), xs.max() + 1, ys.min(), ys.max() + 1


def main():
    p = argparse.ArgumentParser()
    p.add_argument('src')
    p.add_argument('--scale', type=float, default=1.0)
    p.add_argument('--dx', type=float, default=0)
    p.add_argument('--dy', type=float, default=0)
    o = p.parse_args()

    im = Image.open(o.src).convert('RGBA')
    a = np.array(im)
    x0, x1, y0, y1 = ink_box(a)
    hat = im.crop((x0, y0, x1, y1))
    ha = np.array(hat)[:, :, 3] > 20
    # The brim + dome: the columns left of the pompom's gap (the first empty-ish run right of centre
    # is not reliable in a hand drawing, so: the body = columns whose ink reaches the lower third).
    low = ha[int(ha.shape[0] * 0.66):, :].any(axis=0)
    cols = np.nonzero(low)[0]
    # The pompom also reaches low; the body is the widest run of columns from the left.
    runs, start = [], cols[0]
    for i in range(1, len(cols)):
        if cols[i] != cols[i - 1] + 1:
            runs.append((start, cols[i - 1] + 1))
            start = cols[i]
    runs.append((start, cols[-1] + 1))
    bx0, bx1 = max(runs, key=lambda r: r[1] - r[0])
    # The brim's bottom: the median of the lowest ink across the body (the fur's teeth go below it).
    bottoms = [np.nonzero(ha[:, x])[0].max() for x in range(bx0, bx1) if ha[:, x].any()]
    brim_bottom = float(np.median(bottoms))

    k = BRIM_W * o.scale / (bx1 - bx0)
    hat = hat.resize((round(hat.width * k), round(hat.height * k)), Image.LANCZOS)
    W, H = CAP_W + 2 * PAD_SIDE, CAP_H + PAD_TOP + PAD_BOTTOM
    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    cx = W / 2 + o.dx  # the cap is centred on its canvas
    left = cx - (bx0 + bx1) / 2 * k
    top = PAD_TOP + BRIM_Y + o.dy - brim_bottom * k
    canvas.alpha_composite(hat, (round(left), round(top)))
    cb = ink_box(np.array(canvas))
    if cb[0] <= 0 or cb[1] >= W or cb[2] <= 0 or cb[3] >= H:
        raise SystemExit(f'the hat leaves the canvas {W}x{H}: ink {cb}; grow the pads')
    os.makedirs(os.path.join(SEASON, 'cereteel'), exist_ok=True)
    canvas.save(os.path.join(SEASON, 'cereteel', 'kolpak.png'), optimize=True)
    print(f'kolpak.png {W}x{H}, scale {k:.3f}, ink x {cb[0]}..{cb[1]} y {cb[2]}..{cb[3]}')

    # The icon: the whole hat, centred, a small margin, square.
    full = im.crop((x0, y0, x1, y1))
    side = 512
    m = 0.9 * side / max(full.size)
    full = full.resize((round(full.width * m), round(full.height * m)), Image.LANCZOS)
    icon = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    icon.alpha_composite(full, ((side - full.width) // 2, (side - full.height) // 2))
    os.makedirs(os.path.join(SEASON, 'site'), exist_ok=True)
    icon.save(os.path.join(SEASON, 'site', 'favicon-kolpak.png'), optimize=True)
    print('favicon-kolpak.png 512x512')

    # The players' колпак (a part of their Матия, the gift-1 present): the hat cropped tight, its
    # brim PLAYER_BRIM px wide; the anchor is the middle of the brim's bottom. The game knows the
    # picture by its sha256 (src/content/season/kolpak.gen.ts), so nobody can put another one in.
    kp = PLAYER_BRIM / (bx1 - bx0)
    player = im.crop((x0, y0, x1, y1)).resize((round((x1 - x0) * kp), round((y1 - y0) * kp)), Image.LANCZOS)
    os.makedirs(os.path.join(SEASON, 'kolpak'), exist_ok=True)
    path = os.path.join(SEASON, 'kolpak', 'player.png')
    player.save(path, optimize=True)
    with open(path, 'rb') as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    pw, ph = player.size
    ax = (bx0 + bx1) / 2 * kp / pw
    ay = 1 - brim_bottom * kp / ph
    with open(os.path.join(SEASON, 'kolpak.gen.ts'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(
            '// Written by tools/kolpak-cut/cut.py: do not edit by hand.\n'
            '/** The players\' колпак picture (kolpak/player.png): its sha256 asset id, size, and the middle of the brim\'s bottom (from the bottom-left). */\n'
            f"export const KOLPAK_ART = {{ assetId: '{digest}', w: {pw}, h: {ph}, anchor: {{ x: {ax:.4f}, y: {ay:.4f} }}, brim: {PLAYER_BRIM} }} as const;\n"
        )
    print(f'kolpak/player.png {pw}x{ph}, anchor {ax:.3f},{ay:.3f}, {digest[:12]}')


if __name__ == '__main__':
    main()
