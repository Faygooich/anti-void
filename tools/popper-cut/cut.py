"""
Turns the author's popper drawing (any frame, cone lying on its side, mouth to the right) into the
game's popper picture: mouth straight up, the cone's axis down the middle of the frame.

  python tools/popper-cut/cut.py <drawing.png>
  python tools/popper-cut/cut.py --cord <cord.png>

Writes src/content/season/decor/popper.png and popper-empty.png (the same picture: the drawing's
mouth is open already) and prints the numbers for popperArt.ts (POPPER_SIZE, POPPER_MOUTH,
POPPER_FOOT).
"""
import math
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'content', 'season', 'decor')
PAD = 8
MAX_SIDE = 512


def main(src):
    im = Image.open(src).convert('RGBA')
    a = np.array(im)[:, :, 3]
    ys, xs = np.nonzero(a > 20)
    # The tip: the leftmost inked pixel. The mouth: the middle of the rim (the right end of the cone).
    i = xs.argmin()
    tip = (float(xs[i]), float(ys[i]))
    right = xs > xs.max() - (xs.max() - xs.min()) * 0.3
    top = (float(xs[right][ys[right].argmin()]), float(ys[right].min()))
    bot = (float(xs[right][ys[right].argmax()]), float(ys[right].max()))
    mouth = ((top[0] + bot[0]) / 2, (top[1] + bot[1]) / 2)
    # Turn so tip -> mouth points up (PIL turns counter-clockwise, y down).
    ang = math.degrees(math.atan2(-(mouth[1] - tip[1]), mouth[0] - tip[0]))
    turn = 90 - ang
    c = (im.width / 2, im.height / 2)
    rot = im.rotate(turn, resample=Image.BICUBIC, center=c)

    def turned(p):
        r = math.radians(turn)
        dx, dy = p[0] - c[0], p[1] - c[1]
        return (c[0] + dx * math.cos(r) + dy * math.sin(r), c[1] - dx * math.sin(r) + dy * math.cos(r))

    tip2, mouth2 = turned(tip), turned(mouth)
    ra = np.array(rot)[:, :, 3]
    ys, xs = np.nonzero(ra > 8)
    axis = (tip2[0] + mouth2[0]) / 2
    half = max(axis - xs.min(), xs.max() + 1 - axis) + PAD
    x0, x1 = axis - half, axis + half
    y0, y1 = ys.min() - PAD, ys.max() + 1 + PAD
    out = rot.crop((round(x0), round(y0), round(x1), round(y1)))
    k = min(1.0, MAX_SIDE / max(out.size))
    out = out.resize((round(out.width * k), round(out.height * k)), Image.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    for name in ('popper.png', 'popper-empty.png'):
        out.save(os.path.join(OUT, name), optimize=True)
    w, h = out.size
    print(f'turned {turn:.1f} deg, frame {w}x{h}')
    print(f'POPPER_SIZE = {{ w: {w}, h: {h} }}')
    print(f'POPPER_MOUTH = {{ x: 0.5, y: {(mouth2[1] - y0) / (y1 - y0):.3f} }}')
    print(f'POPPER_FOOT = {{ x: 0.5, y: {(tip2[1] - y0) / (y1 - y0):.3f} }}')




def cord(src):
    """The author's cord drawing (one stroke, any slope) -> decor/popper-cord.png: the stroke laid
    flat, left to right, cropped tight; the game stretches it from the popper's foot to the hand."""
    im = Image.open(src).convert('RGBA')
    arr = np.array(im)
    # Ink only: dark pixels (a stray pale speck in the drawing is left out).
    ink = (arr[:, :, 3] > 160) & (arr[:, :, :3].max(axis=2) < 120)
    # The stroke's soft edge stays: keep pixels near solid ink.
    near = np.array(Image.fromarray((ink * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
    arr[:, :, 3] = np.where(near, arr[:, :, 3], 0)
    im = Image.fromarray(arr)
    ys, xs = np.nonzero(ink)
    i, j = xs.argmin(), xs.argmax()
    a, b = (float(xs[i]), float(ys[i])), (float(xs[j]), float(ys[j]))
    ang = math.degrees(math.atan2(-(b[1] - a[1]), b[0] - a[0]))
    rot = im.rotate(-ang, resample=Image.BICUBIC, center=a)
    ra = np.array(rot)[:, :, 3]
    ys, xs = np.nonzero(ra > 8)
    out = rot.crop((xs.min(), ys.min() - 2, xs.max() + 1, ys.max() + 3))
    out.save(os.path.join(OUT, 'popper-cord.png'), optimize=True)
    print(f'cord {out.width}x{out.height}')


if __name__ == '__main__':
    if sys.argv[1] == '--cord':
        cord(sys.argv[2])
    else:
        main(sys.argv[1])
