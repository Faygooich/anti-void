"""Pairs the screenshots of two ui-tour runs side by side (before | after), one image per screen.
   python e2e/ui-compare.py [before_dir after_dir out_dir scale]"""
import os, sys
from PIL import Image, ImageDraw
b = sys.argv[1] if len(sys.argv) > 1 else 'e2e/out/ui-before'
a = sys.argv[2] if len(sys.argv) > 2 else 'e2e/out/ui-after'
o = sys.argv[3] if len(sys.argv) > 3 else 'e2e/out/ui-compare'
scale = float(sys.argv[4]) if len(sys.argv) > 4 else 0.6
os.makedirs(o, exist_ok=True)
names = sorted(f for f in os.listdir(a) if f.endswith('.png'))
for n in names:
    pb, pa = os.path.join(b, n), os.path.join(a, n)
    if not os.path.exists(pb):
        continue
    ib, ia = Image.open(pb).convert('RGB'), Image.open(pa).convert('RGB')
    w, h = int(ib.width * scale), int(ib.height * scale)
    ib, ia = ib.resize((w, h), Image.LANCZOS), ia.resize((w, h), Image.LANCZOS)
    out = Image.new('RGB', (w * 2 + 12, h), (255, 255, 255))
    out.paste(ib, (0, 0)); out.paste(ia, (w + 12, 0))
    out.save(os.path.join(o, n))
print(len(names), 'pairs in', o)
