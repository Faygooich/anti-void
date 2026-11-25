# Generates the SVG drawing templates of the gift's parts and the new decorations.
# Run from artifacts/new-year-2027/kit:  python make_templates.py
import os

G = '#c9d3dd'
R = '#c4473d'


def pivot(x, y, label):
    return (f'<g stroke="{R}" stroke-width="2" fill="none"><path d="M{x-12} {y}H{x+12}M{x} {y-12}V{y+12}"/>'
            f'<circle cx="{x}" cy="{y}" r="5"/></g>'
            f'<text x="{x+10}" y="{y-10}" font-family="Inter,sans-serif" font-size="14" fill="{R}">{label}</text>')


def svg(path, w, h, note, ghost='', pivots=()):
    p = ''.join(pivot(*a) for a in pivots)
    s = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">
<!-- {note} -->
<g id="guide"><rect x="1" y="1" width="{w-2}" height="{h-2}" fill="none" stroke="{G}" stroke-width="2"/></g>
<g id="ghost" opacity="0.3" fill="none" stroke="#2c2a27" stroke-width="4" stroke-linejoin="round" stroke-linecap="round">{ghost}</g>
<g id="pivots">{p}</g>
<g id="draw"></g>
</svg>'''
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf8') as f:
        f.write(s)


ROW = {'front': 'передний', 'back': 'задний'}

# ── the gift (8 px per rig unit)
svg('gift/body.svg', 520, 400, 'Корпус коробки спереди: обёртка, горошек, лента-полоса посередине, дальняя сторона на тон темнее. Без крышки, банта и ножек. Точка: низ по центру, сюда крепятся ножки.',
    '<rect x="28" y="28" width="464" height="352" rx="10"/><path d="M220 28V380M300 28V380"/>', [(260, 380, 'низ-центр')])
svg('gift/lid.svg', 580, 140, 'Крышка: чуть шире коробки, полоса ленты посередине. Точки: низ по центру и левый задний угол (шарнир, когда крышка приоткрывается).',
    '<rect x="26" y="24" width="528" height="96" rx="10"/><path d="M250 24V120M330 24V120"/>', [(290, 120, 'низ-центр'), (26, 120, 'шарнир')])
svg('gift/bow-loop-left.svg', 200, 160, 'Левая петля банта. Вокруг точки у узла петля качается и встаёт дыбом.',
    '<path d="M180 140C130 30 20 20 30 110C40 150 140 150 180 140Z"/>', [(180, 140, 'узел')])
svg('gift/bow-loop-right.svg', 200, 160, 'Правая петля банта (можно не зеркалить: разные петли живее).',
    '<path d="M20 140C70 30 180 20 170 110C160 150 60 150 20 140Z"/>', [(20, 140, 'узел')])
svg('gift/bow-tail-left.svg', 120, 140, 'Левый хвостик ленты, висит из-под узла.', '<path d="M100 10L30 120L60 110L110 20Z"/>', [(100, 14, 'узел')])
svg('gift/bow-tail-right.svg', 120, 140, 'Правый хвостик ленты.', '<path d="M20 10L90 120L60 110L10 20Z"/>', [(20, 14, 'узел')])
svg('gift/bow-knot.svg', 100, 90, 'Узел банта, поверх петель.', '<ellipse cx="50" cy="45" rx="34" ry="28"/>', [(50, 45, 'центр')])
for n, note in [('eyes-open', 'обычные'), ('eyes-blink', 'моргнул'), ('eyes-wide', 'испуг, широко'), ('eyes-happy', 'радость, ^^'), ('eyes-tired', 'устал, полуприкрыты')]:
    svg(f'gift/{n}.svg', 240, 80, f'Глаза в тёмной щели под крышкой: {note}. Пара на одном холсте, светлым по прозрачному. Взгляд влево-вправо делает код сдвигом.',
        '<ellipse cx="80" cy="40" rx="20" ry="20"/><ellipse cx="160" cy="40" rx="20" ry="20"/>', [(120, 40, 'центр')])
for row, wid in [('front', 5), ('back', 4)]:
    # long legs (the author, 2026-11-20: high legs like DST's walking table)
    svg(f'gift/leg-{row}-upper.svg', 70, 420, f'Ножка, {ROW[row]} ряд, верхний отрезок: от бедра (низ холста) до коленки (верх). Рисуй вертикально, код повернёт.',
        f'<path d="M35 400L35 20" stroke-width="{wid*3}"/>', [(35, 400, 'бедро'), (35, 20, 'коленка')])
    svg(f'gift/leg-{row}-lower.svg', 70, 540, f'Ножка, {ROW[row]} ряд, нижний отрезок: от коленки (верх) до острого кончика (низ).',
        f'<path d="M35 20L35 500L40 520" stroke-width="{wid*3}"/>', [(35, 20, 'коленка'), (35, 520, 'кончик')])
svg('gift/knee.svg', 50, 50, 'Сустав-коленка поверх стыка отрезков (прячет шов).', '<circle cx="25" cy="25" r="10"/>', [(25, 25, 'центр')])
svg('gift/body-flat.svg', 600, 140, 'Финал: пустая коробка сложилась плоско, без ножек.', '<rect x="20" y="70" width="560" height="50" rx="8"/>', [(300, 120, 'низ-центр')])
svg('gift/badge-2027.svg', 512, 512, 'Лицо значка «2027» (круг булавки).', '<circle cx="256" cy="256" r="236"/>', [(256, 256, 'центр')])
svg('gift/sticker.svg', 104, 104, 'Наклейка на кнопке «Сёрфинг Сабспейсов»: закрытый подарок целиком, маленький, с белым краем наклейки. На кнопке 30x30 px. Своя для каждого подарка: gift/gift1/sticker.png и т. д., или одна общая gift/sticker.png.', '<rect x="22" y="48" width="60" height="38" rx="4"/><rect x="18" y="36" width="68" height="14" rx="3"/>', [(52, 52, 'центр')])
svg('gift/pile-box-pine.svg', 520, 440, 'Неживой подарок под ёлкой №1, целиком с крышкой и бантом.', '<rect x="40" y="120" width="440" height="300" rx="8"/>', [(260, 420, 'низ-центр')])
svg('gift/pile-box-paper.svg', 520, 380, 'Неживой подарок под ёлкой №2.', '<rect x="40" y="100" width="440" height="260" rx="8"/>', [(260, 360, 'низ-центр')])

# ── new decorations
# 10.12 paper flakes and 13.12 paper chain dropped by the author (2026-11-20): a glowing garland instead.
# The cord is drawn by code (it bends to every window); only the bulbs are drawings.
for c, word in (('pink', 'розовая'), ('white', 'белая'), ('violet', 'фиолетовая')):
    svg(f'decor/bulb-{c}.svg', 60, 100, f'Лампочка гирлянды, {word}: цоколь сверху и круглое стекло. Крестик = точка подвеса на проводе. Бумажный кружок за ней, свет и мигание делает код, рисуй только лампочку.', '<rect x="18" y="2" width="24" height="18"/><circle cx="30" cy="48" r="25"/>', [(30, 2, 'подвес')])
tree = '<path d="M380 120L570 440H190Z M380 300L620 700H140Z M380 520L680 900H80Z M330 900h100v120h-100z"/>'
svg('decor/fir-bare.svg', 760, 1040, 'Бумажная ёлка без украшений.', tree, [(380, 1030, 'низ-центр')])
svg('decor/fir-toys.svg', 760, 1040, 'Игрушки, отдельным слоем на холсте ёлки.', tree)
svg('decor/fir-lights-on.svg', 760, 1040, 'Гирлянда на ёлке, огни горят (слой).', tree)
svg('decor/fir-lights-off.svg', 760, 1040, 'Та же гирлянда, огни не горят (слой).', tree)
svg('decor/fir-star.svg', 220, 220, 'Звезда на верхушку.', '<polygon points="110,10 135,80 210,85 150,130 170,205 110,160 50,205 70,130 10,85 85,80"/>', [(110, 200, 'крепление')])
svg('decor/fir-star-rays.svg', 360, 360, 'Лучи вокруг звезды (29.12).', '<circle cx="180" cy="180" r="70"/><circle cx="180" cy="180" r="160"/>', [(180, 180, 'центр звезды')])
svg('decor/drift-tile.svg', 2048, 240, 'Сугроб внизу главной; полоса повторяется по ширине, левый и правый края стыкуются по высоте.', '<path d="M0 120Q256 60 512 110T1024 100T1536 120T2048 120V240H0Z"/>')
for n, s in [('mandarin-1', 200), ('mandarin-2', 200), ('mandarin-peeled', 220), ('mandarin-peel', 220)]:
    svg(f'decor/{n}.svg', s, s, 'Мандарин.', f'<circle cx="{s//2}" cy="{s//2}" r="{int(s*0.38)}"/>', [(s // 2, int(s * 0.9), 'низ')])
svg('decor/tear-sheet.svg', 280, 340, 'Листок отрывного календаря, фон без цифр (цифры и слова пишет код).', '<rect x="14" y="20" width="252" height="306" rx="10"/>', [(140, 20, 'булавка')])
svg('decor/tear-pin.svg', 50, 50, 'Булавка календаря.', '<circle cx="25" cy="25" r="14"/>')
for i in (1, 2, 3):
    svg(f'decor/serpentine-{i}.svg', 320, 220, 'Завиток серпантина.', '<path d="M20 30C120 0 120 120 60 100S80 20 180 60S250 200 300 180"/>')
for i in (1, 2):
    svg(f'decor/corner-hat-{i}.svg', 120, 90, 'Вязаная шапочка на кружок в углу главной (кружок 36 px).', '<path d="M10 80Q60 -20 110 80Z"/>', [(60, 80, 'низ-центр')])
# ── winter versions of the empty-place pen doodles (4x their size)
for n, w, h in [('room', 150, 101), ('matia', 84, 132), ('book', 96, 62)]:
    svg(f'decor/doodle-{n}-winter.svg', w * 4, h * 4, f'Рисунок пустого места «{n}» в зимнем виде, перо как у нынешнего.', f'<rect x="8" y="8" width="{w*4-16}" height="{h*4-16}"/>')
print('done')

# ── «Хлопушка» (the emote from the second gift): src/game/character/popper/popperArt.ts, 120×230;
# the hand holds it at «хват», the paper flies out of «дуло», the cord hangs from «шнурок».
POPPER_GHOST = '<path d="M14 32Q60 22 106 32L76 207L70 215H50L44 207Z"/>'
for state, word in (('popper', 'целая, дуло закрыто фольгой'), ('popper-empty', 'после хлопка: дуло открыто, рваные края фольги')):
    svg(f'decor/{state}.svg', 120, 230, f'Хлопушка, {word}. Дулом вверх. Крестики не двигай: в «хват» её держит рука, из «дула» летят бумажки, от «шнурка» идёт шнур к другой руке. Бумажки, ленты, искры и дым делает код.',
        POPPER_GHOST, [(60, 23, 'дуло'), (60, 175, 'хват'), (60, 214, 'шнурок')])
