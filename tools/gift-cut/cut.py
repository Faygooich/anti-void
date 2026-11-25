"""
Cuts the author's gift drawings (src/content/season/gift/*.png, 1280×1280, all drawn in one frame:
the lid raised over the eye slot as in «как подарок должен выглядеть с одной лапкой.jpg») into the
rig's parts, at the rig's 8 template px per unit.

  python -I tools/gift-cut/cut.py          writes the parts + prints the numbers for giftParts.ts

Per gift N (file number = the game's giftN): gift/giftN/{body,lid,bow-*,sticker}.png.
Shared: gift/{slot,eyes-open,leg-front-*,leg-back-*}.png.
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'content', 'season', 'gift')
SRC = ROOT

# The author's frame (canvas px). One rig unit = U canvas px (the box, 659 px wide, is 58 units).
CX = 648.5            # the box's middle
BASE = 1000.0         # the box's bottom (the rig's hip line)
U = 659 / 58
PX = 8                # template px per unit (giftParts.PX_PER_UNIT)
F = PX / U            # canvas px -> template px
LID_DROP = 105        # the lid in the drawings is raised by this much over the closed box
KNOT = (612.0, 292.0)  # where the bow's ribbons cross (lid raised, canvas px)
PAD = 6


def load(name):
    return Image.open(os.path.join(SRC, name)).convert('RGBA')


def crop_scaled(img, box, pivot_canvas):
    """Crops `box` (canvas px), scales by F; returns (image, pivot in template px)."""
    x0, y0, x1, y1 = box
    part = img.crop((x0, y0, x1, y1))
    w = max(1, round((x1 - x0) * F))
    h = max(1, round((y1 - y0) * F))
    part = part.resize((w, h), Image.LANCZOS)
    piv = [round((pivot_canvas[0] - x0) * F, 1), round((pivot_canvas[1] - y0) * F, 1)]
    return part, piv


def bbox(img, thr=8):
    a = np.array(img)[:, :, 3]
    ys, xs = np.nonzero(a > thr)
    return int(xs.min()) - PAD, int(ys.min()) - PAD, int(xs.max()) + 1 + PAD, int(ys.max()) + 1 + PAD


def masked(img, keep):
    """`img` with alpha kept only where keep(x, y) (numpy grids)."""
    arr = np.array(img).copy()
    h, w = arr.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    arr[:, :, 3] = np.where(keep(xx, yy), arr[:, :, 3], 0)
    return Image.fromarray(arr)


def split_box(img):
    """The gift drawing: lid above the empty row band, body below."""
    a = np.array(img)[:, :, 3]
    rows = [r for r in range(300, 600) if (a[r] > 40).sum() == 0]
    cut = (rows[0] + rows[-1]) // 2
    lid = masked(img, lambda x, y: y < cut)
    body = masked(img, lambda x, y: y >= cut)
    return lid, body


def save(img, rel):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)


def leg(img, a, b, name_pivot_bottom):
    """
    Turns a leg half so its axis a->b runs straight (pivot a). For the thigh the picture points up
    from its pivot (hip at the bottom), for the shin down from it (knee at the top).
    """
    ax, ay = a
    bx, by = b
    L = math.hypot(bx - ax, by - ay)
    dx, dy = (bx - ax) / L, (by - ay) / L       # along the axis, a -> b
    px, py = -dy, dx                             # across
    half = 70                                    # canvas px each side of the axis
    over = 40                                    # beyond the ends
    W = int(2 * half * F) + 1
    H = int((L + 2 * over) * F) + 1
    # Build an affine for Image.transform: canvas = M * (u, v, 1)
    if name_pivot_bottom:
        # t = (H-1-v)/F - over -> canvas = a + d*t + p*(u/F - half)
        c0 = ax + dx * ((H - 1) / F - over) - px * half
        c1 = ay + dy * ((H - 1) / F - over) - py * half
        coeffs = (px / F, -dx / F, c0, py / F, -dy / F, c1)
    else:
        c0 = ax + dx * (-over) - px * half
        c1 = ay + dy * (-over) - py * half
        coeffs = (px / F, dx / F, c0, py / F, dy / F, c1)
    # supersample x4 for a clean edge
    k = 4
    big = img.transform((W * k, H * k), Image.AFFINE, tuple(c / k if i in (0, 1, 3, 4) else c for i, c in enumerate(coeffs)), resample=Image.BILINEAR)
    part = big.resize((W, H), Image.LANCZOS)
    # trim empty columns symmetric around the axis, keep the axis in the middle
    arr = np.array(part)[:, :, 3]
    cols = np.nonzero(arr.max(0) > 8)[0]
    m = W // 2
    reach = max(m - cols.min(), cols.max() - m) + 3
    part = part.crop((m - reach, 0, m + reach + 1, H))
    w = part.width
    pv_a = [w // 2, round(H - 1 - over * F) if name_pivot_bottom else round(over * F)]
    pv_b = [w // 2, round(H - 1 - (over + L) * F) if name_pivot_bottom else round((over + L) * F)]
    return part, pv_a, pv_b


def main():
    out = {}
    colors = {}
    for n in (1, 2, 3):
        g = load(f'подарок {n}.png')
        lid, body = split_box(g)
        # body: pivot = the box's bottom middle
        bimg, bpiv = crop_scaled(body, bbox(body), (CX, BASE))
        save(bimg, f'gift{n}/body.png')
        # lid: pivot = where the box's bottom middle would be minus the box... = the closed lid's
        # spot on the box top: canvas (CX, BASE - 44 U) once the lid is dropped by LID_DROP.
        lid_piv = (CX, BASE - 44 * U - LID_DROP)
        limg, lpiv = crop_scaled(lid, bbox(lid), lid_piv)
        save(limg, f'gift{n}/lid.png')
        out['body'] = {'w': bimg.width, 'h': bimg.height, 'pivot': bpiv}
        out['lid'] = {'w': limg.width, 'h': limg.height, 'pivot': lpiv}
        arr = np.array(g)
        wrap = arr[700, 450, :3]
        rib = arr[700, 640, :3]
        colors[f'gift{n}'] = ['#%02x%02x%02x' % tuple(wrap), '#%02x%02x%02x' % tuple(rib)]

        bow = load(f'бантик {n}.png')
        kx, ky = KNOT
        pieces = {
            'bow-loop-left': lambda x, y: (x < kx) & (y < ky),
            'bow-loop-right': lambda x, y: (x >= kx) & (y < ky),
            'bow-tail-left': lambda x, y: (x < kx) & (y >= ky),
            'bow-tail-right': lambda x, y: (x >= kx) & (y >= ky),
            'bow-knot': lambda x, y: (x - kx) ** 2 + (y - ky) ** 2 < 30 ** 2,
        }
        for name, keep in pieces.items():
            p = masked(bow, keep)
            if name == 'bow-knot':
                # a soft round edge, so the seams under it never show
                a = np.array(p)
                h, w = a.shape[:2]
                yy, xx = np.mgrid[0:h, 0:w]
                d = np.sqrt((xx - kx) ** 2 + (yy - ky) ** 2)
                a[:, :, 3] = (a[:, :, 3] * np.clip((30 - d) / 5, 0, 1)).astype(np.uint8)
                p = Image.fromarray(a)
            img, piv = crop_scaled(p, bbox(p, 4), KNOT)
            save(img, f'gift{n}/{name}.png')
            out[name] = {'w': img.width, 'h': img.height, 'pivot': piv}

        # The sticker on «Сёрфинг Сабспейсов»: the whole closed gift with a white rim, 104×104.
        closed = Image.new('RGBA', (1280, 1280), (0, 0, 0, 0))
        closed.alpha_composite(body)
        closed.alpha_composite(lid, (0, LID_DROP))
        closed.alpha_composite(bow, (0, LID_DROP))
        x0, y0, x1, y1 = bbox(closed, 8)
        sq = max(x1 - x0, y1 - y0) + 70
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        st = closed.crop((int(cx - sq / 2), int(cy - sq / 2), int(cx + sq / 2), int(cy + sq / 2)))
        a = st.split()[3]
        rim = a.filter(ImageFilter.MaxFilter(41)).filter(ImageFilter.GaussianBlur(2))
        white = Image.new('RGBA', st.size, (255, 255, 255, 0))
        white.putalpha(rim)
        white.alpha_composite(st)
        save(white.resize((104, 104), Image.LANCZOS), f'gift{n}/sticker.png')

    # The slot and the eyes (shared), placed by the box's bottom middle like the body.
    eyes = load('глаза.png')
    e = np.array(eyes).astype(np.float32)
    light = (e[:, :, 0] + e[:, :, 1] + e[:, :, 2]) / 3
    inside = e[:, :, 3] > 200
    spark = np.zeros_like(e)
    spark[:, :, :3] = 255
    spark[:, :, 3] = np.where(inside, np.clip((light - 40) / 160, 0, 1) * 255, 0)
    slot = e.copy()
    slot[:, :, :3] = np.where(inside[..., None], 0, slot[:, :, :3])
    slot_img = Image.fromarray(slot.astype(np.uint8))
    spark_img = Image.fromarray(spark.astype(np.uint8))
    simg, spiv = crop_scaled(slot_img, bbox(slot_img), (CX, BASE))
    save(simg, 'slot.png')
    eimg, epiv = crop_scaled(spark_img, bbox(spark_img, 20), (CX, BASE))
    save(eimg, 'eyes-open.png')
    out['slot'] = {'w': simg.width, 'h': simg.height, 'pivot': spiv}
    out['eyes-open'] = {'w': eimg.width, 'h': eimg.height, 'pivot': epiv}
    ys, xs = np.nonzero(spark[:, :, 3] > 60)
    eyes_mid_y = (ys.min() + ys.max()) / 2

    # Legs: the thigh from the hip up to the knee, the shin from the knee down to the foot.
    hip, knee, foot = (445.0, 1000.0), (264.0, 864.0), (134.0, 1181.0)
    up = load('лапка(верхняя половина).png')
    lo = load('лапка(нижняя половина).png')
    uimg, upiv, uend = leg(up, hip, knee, True)
    limg2, lpiv2, lend = leg(lo, knee, foot, False)
    for row in ('front', 'back'):
        save(uimg, f'leg-{row}-upper.png')
        save(limg2, f'leg-{row}-lower.png')
        out[f'leg-{row}-upper'] = {'w': uimg.width, 'h': uimg.height, 'pivot': upiv, 'end': uend}
        out[f'leg-{row}-lower'] = {'w': limg2.width, 'h': limg2.height, 'pivot': lpiv2, 'end': lend}

    nums = {
        'parts': out,
        'colors': colors,
        'bowAt': [round((KNOT[0] - CX) / U, 2), round((KNOT[1] + LID_DROP - (BASE - 44 * U)) / U, 2)],
        'eyesMidY': round((eyes_mid_y - BASE) / U, 2),
        'slotTop': round((bbox(slot_img)[1] + PAD - BASE) / U, 2),
        'lift': round((foot[1] - hip[1]) / U, 2),
        'hipX': round((hip[0] - CX) / U, 2),
        'footX': round((foot[0] - CX) / U, 2),
        'thigh': round(math.dist(hip, knee) / U, 2),
        'shin': round(math.dist(knee, foot) / U, 2),
    }
    json.dump(nums, sys.stdout, indent=1, ensure_ascii=False)


if __name__ == '__main__':
    main()
