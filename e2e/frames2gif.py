"""Turns the frames an e2e script filmed (OUT/frames/<name>/0000.png.. + times.json) into OUT/<name>.gif,
each frame held as long as it really was on screen. Usage: python e2e/frames2gif.py <OUT> [scale]"""
import json
import sys
from pathlib import Path

from PIL import Image

out = Path(sys.argv[1])
scale = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0
for d in sorted((out / 'frames').iterdir()):
    times = json.loads((d / 'times.json').read_text())
    frames = []
    for i in range(len(times)):
        im = Image.open(d / f'{i:04d}.png').convert('RGB')
        if scale != 1:
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        frames.append(im)
    # Each frame stays until the next was taken; the last one rests a second before the loop.
    durations = [max(20, b - a) for a, b in zip(times, times[1:])] + [1000]
    # One palette for the whole film, so the paper does not shimmer from frame to frame.
    sheet = Image.new('RGB', (frames[0].width, frames[0].height * 3))
    for k, f in enumerate([frames[0], frames[len(frames) // 2], frames[-1]]):
        sheet.paste(f, (0, k * frames[0].height))
    pal = sheet.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
    q = [f.quantize(palette=pal, dither=Image.Dither.NONE) for f in frames]
    path = out / f'{d.name}.gif'
    q[0].save(path, save_all=True, append_images=q[1:], duration=durations, loop=0, optimize=True)
    print(path, len(frames), 'frames', sum(durations), 'ms')
