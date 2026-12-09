# Рисунки сезона (Новый год 2026-27)

Сюда кладутся рисунки автора, PNG с прозрачностью, с теми же именами и папками, что в наборе
`artifacts/new-year-2027/kit/` (список: `kit/README.md`):

- `site/favicon-winter.png`, `site/favicon-kolpak.png`, `site/pin-back-winter.png`, `site/title-winter.png`
- `icons/<имя>.png` (имя иконки из `src/ui/icons.tsx`)
- `cereteel/kolpak.png`
- `decor/...`, `gift/...`

Какого файла нет, то остаётся обычным. Код: `src/ui/season/seasonArt.ts`.

## Подарок на паучьих ножках

19 частей в `gift/`: `body`, `lid`, `bow-loop-left`, `bow-loop-right`, `bow-tail-left`,
`bow-tail-right`, `bow-knot`, `eyes-open`, `eyes-blink`, `eyes-wide`, `eyes-happy`, `eyes-tired`,
`leg-front-upper`, `leg-front-lower`, `leg-back-upper`, `leg-back-lower`, `knee`, `body-flat`,
`badge-2027`. Размеры и точки те же, что в шаблонах `kit/gift/*.svg` (8 px на единицу рига),
таблица в коде: `src/game/gift/giftParts.ts`. Подарков три (`gift1` коричневый с фиолетовой лентой, `gift2` розовый с зелёной, `gift3`
тёмно-фиолетовый с тёмной): часть только одного из них кладётся в `gift/<подарок>/<имя>.png`,
общая для всех трёх в `gift/<имя>.png`. Какой части нет, ту рисует карандаш
(`src/game/gift/giftPencil.ts`). Стенд со всеми частями: `tools/gift-lab/index.html` на локальном Vite.

Наклейка на кнопке «Сёрфинг Сабспейсов» (по одной на каждый подарок, ждущий в сабспейсах):
`gift/<подарок>/sticker.png` или общая `gift/sticker.png`, 104×104, центр, шаблон `kit/gift/sticker.svg`.

## Гирлянда (с 13.12)

Нарисованная целиком: `decor/garland-pc.png` (3840×240, на ПК висит в половину размера от левого
края, шире 1920 растягивается) и `decor/garland-phone.png` (1170×300, во всю ширину телефона).
Свечение кодом поверх стекла; места лампочек записаны в `src/ui/season/drawnGarland.ts`, при новом
рисунке их надо найти заново. Без этих файлов гирлянду рисует карандаш, как ниже.

Лампочки `decor/bulb-pink.png`, `decor/bulb-white.png`, `decor/bulb-violet.png`: 60×100, цоколь
сверху, подвес в середине верхнего края (шаблоны `kit/decor/bulb-*.svg`). Какой нет, ту рисует
карандаш (`src/ui/season/garlandArt.ts`). Провод, бумажные кружки за лампочками и свечение всегда кодом (`Garland.tsx`). Горит только в ивент (31.12-2.01), до него висит выключенной.

## Значок «2027»

`badges/ny2027.png` (512×512, круг на прозрачном): лицо значка «2027» везде, где он показан (сцена
награды, профиль, Tab, админка), пока админ не загрузил в «Значках» другую картинку.
`gift/badge-2027.png`: тот же рисунок, вылетает из третьего подарка.
