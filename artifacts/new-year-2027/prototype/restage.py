# One-off: moves the prototype to the quieter calendar (swaps of familiar things first, new things later).
import re


def sub(path, pairs):
    s = open(path, encoding='utf8').read()
    for a, b in pairs:
        if a not in s:
            raise SystemExit(f'{path}: not found: {a[:70]}')
        s = s.replace(a, b)
    open(path, 'w', encoding='utf8').write(s)


sub('calendar.js', [
    ("const corners = event || stage >= 3 ? ['tl', 'tr', 'bl', 'br'] : stage >= 2 ? ['tl', 'br'] : stage >= 1 ? ['tl'] : [];",
     "const corners = event ? ['tl', 'tr', 'bl', 'br'] : stage >= 10 ? ['tl', 'br'] : stage >= 5 ? ['tl'] : [];"),
    ("const amount = event ? 1 : stage >= 5 ? 0.85 : stage >= 3 ? 0.5 : stage >= 2 ? 0.4 : 0.25;",
     "const amount = event ? 0.7 : stage >= 10 ? 0.4 : 0.25;"),
    ("    if (s.stage >= 3) return 'steady';\n    if (s.stage >= 2) return 'sparse';",
     "    if (s.stage >= 7) return 'steady';\n    if (s.stage >= 5) return 'sparse';"),
    ("    if (s.stage >= 3) P.drawDrift(q('drift'), s.event ? 12 : s.stage);\n    if (s.stage >= 9) {",
     "    if (s.stage >= 8) P.drawDrift(q('drift'), s.event ? 12 : s.stage);\n    if (s.stage >= 4) P.drawTitleSnow(q('title-snow'));\n    if (s.stage >= 12) {"),
    ("    if (s.stage >= 8) P.drawMandarins(q('mand'));\n    if (s.stage >= 4) P.drawChain(",
     "    if (s.stage >= 9) P.drawMandarins(q('mand'));\n    if (s.stage >= 7) P.drawChain("),
    ("groundAt: (x) => device.clientHeight * (s.stage >= 3 ? 0.9 : 1),", "groundAt: (x) => device.clientHeight * (s.stage >= 8 ? 0.9 : 1),"),
    ("snow.setMode(s.stage === 1 ? 'first' : snowMode(s));", "snow.setMode(s.stage === 4 ? 'first' : snowMode(s));"),
    ('<svg class="chain" data-from="4" data-k="chain" style="top:-6px"></svg>', '<svg class="chain" data-from="12" data-k="chain" style="top:-6px"></svg>'),
    ("    if (s.stage >= 4) {\n      const w = device.querySelector('.worlds');", "    if (s.stage >= 12) {\n      const w = device.querySelector('.worlds');"),
    ("    if (s.stage >= 5) placeFrost(q('wfrost'), 5, s.event, true);", "    if (s.stage >= 10) placeFrost(q('wfrost'), 2, s.event, true);"),
    ("cap: el.dataset.k === 'tag' ? s.stage", "cap: el.dataset.k === 'tag' ? s.stage >= 10 && s.stage"),
    ("    if (s.stage >= 5) placeFrost(q('frost'), 2, false, true);", "    if (s.stage >= 10) placeFrost(q('frost'), 2, false, true);"),
    ("        if (tr && s.stage >= 7) {", "        if (tr && s.stage >= 8) {"),
])
# placeTapedFlakes: from stage 6, two flakes on PC, one on a phone
sub('calendar.js', [
    ("    if (stage < 2) return;", "    if (stage < 6) return;"),
    ("      ? [{ left: '7%', top: '24%', size: 42, rot: -10 }, { right: '9%', top: '44%', size: 36, rot: 14 }]\n      : [{ left: '19%', top: '17%', size: 64, rot: -10 }, { right: '22%', top: '56%', size: 48, rot: 14 }, { left: '25%', top: '64%', size: 54, rot: 6 }];",
     "      ? [{ right: '9%', top: '44%', size: 34, rot: 14 }]\n      : [{ left: '19%', top: '17%', size: 52, rot: -10 }, { right: '22%', top: '56%', size: 40, rot: 14 }];"),
])
sub('paper-things.js', [
    ("    if (stage >= 8) {\n      const toys", "    if (stage >= 9) {\n      const toys"),
    ("          if (stage >= 6 && ring % 3 === 1) {", "          if (stage >= 9 && ring % 3 === 1) {"),
    ("const h = stage >= 12 ? 1 : stage >= 10 ? 0.86 : stage >= 7 ? 0.72 : 0.5;", "const h = stage >= 12 ? 1 : stage >= 10 ? 0.7 : 0.4;"),
])
sub('snowfall.js', [("const COUNTS = { off: 0, first: 0, sparse: 6, steady: 46, heavy: 110 };", "const COUNTS = { off: 0, first: 0, sparse: 5, steady: 24, heavy: 90 };")])
sub('index.html', [
    (".st3 svg.sk .cap { display: block; }", "/* stage 3: snow only on the big plates; stage 6: on every plate */\n.st3 .bigbtn > svg.sk .cap, .st3 .worlds > svg.sk .cap, .st6 svg.sk .cap { display: block; }"),
    (".st12 .hat { display: block; }", ".st12 .hat.knit { display: block; }\n.capsnow { position: absolute; left: 7px; top: 6px; width: 22px; height: 8px; display: none; }\n.st1 .capsnow { display: block; }\n.kolpak { position: absolute; left: 3px; top: -16px; width: 30px; height: 30px; display: none; }\n.ev .kolpak { display: block; }\n.ev .capsnow, .ev .capicon { display: none; }"),
    ('<svg class="chain" data-from="4" data-k="chain"></svg>', '<svg class="chain" data-from="7" data-k="chain"></svg>'),
    ('<svg class="title-snow" data-from="9"', '<svg class="title-snow" data-from="4"'),
    ('<svg class="serp" data-from="9"', '<svg class="serp" data-from="12"'),
    ('<svg class="drift" data-from="3"', '<svg class="drift" data-from="8"'),
    ('<canvas class="mand" data-from="8"', '<canvas class="mand" data-from="9"'),
    ('<canvas class="tree" data-from="7"', '<canvas class="tree" data-from="8"'),
])
# corner circles: the cap icon gets snow (stage 1) and a колпак (event); the knitted hat only on #?!
s = open('index.html', encoding='utf8').read()
first = s.index('<div class="circ sk-host" data-sk="circle"><svg class="hat"')
end = s.index('</div>', first)
s = s[:first] + ('<div class="circ sk-host" data-sk="circle">'
                 '<svg class="capicon" viewBox="0 0 20 14" width="20"><path d="M2 9 Q4 2 10 2 Q16 2 18 9 Q10 12 2 9Z" fill="none" stroke="#2c2a27" stroke-width="1.4"/><path d="M2 9 L18 9" stroke="#2c2a27"/></svg>'
                 '<svg class="capsnow" viewBox="0 0 22 8"><path d="M3 7 Q5 1 9 3 Q12 0 15 3 Q19 1 20 7 Z" fill="#fff" stroke="#bcbcbc" stroke-width="0.8"/></svg>'
                 '<svg class="kolpak" viewBox="0 0 30 30"><path d="M5 26 Q12 4 24 3 Q20 12 25 26 Z" fill="#c4473d" stroke="#2c2a27" stroke-width="1.4"/><path d="M3 24 Q15 20 27 24 L27 29 Q15 26 3 29 Z" fill="#fff" stroke="#2c2a27" stroke-width="1.2"/><circle cx="24" cy="4" r="3.2" fill="#fff" stroke="#2c2a27" stroke-width="1.2"/></svg>') + s[end:]
s = s.replace('<div class="circ sk-host" data-sk="circle"><svg class="hat" viewBox', '<div class="circ sk-host" data-sk="circle"><svg class="hat knit" viewBox', 1)
open('index.html', 'w', encoding='utf8').write(s)
print('ok')
