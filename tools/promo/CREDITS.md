# Промо-ролики: откуда что

Обновляйте при каждом новом ролике, если в нём появилось что-то новое.

## Музыка
Трек каждого ролика даёт автор (`track.file` в `films/<имя>.ts`). Права на трек у его
правообладателя; перед публикацией проверить, можно ли его использовать.
- launch: DELTARUNE Chapter 5 Trailer Music (Performance Video), Toby Fox.

## Звуковые эффекты (CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/)
`promo.mjs fetch` скачивает наборы и проверяет CC0 по License.txt в каждом архиве.
- Kenney, Interface Sounds - https://kenney.nl/assets/interface-sounds
- Kenney, Impact Sounds - https://kenney.nl/assets/impact-sounds
- Kenney, RPG Audio - https://kenney.nl/assets/rpg-audio
- «Вжухи» синтезируются в `lib/mix.mjs` из розового шума (ffmpeg anoisesrc).

## Картинка
- Комнаты: файлы .subspace от автора или сабспейсы anti-void.ru по @id (только чтение).
- Матии: активные Матии игроков с их публичных профилей (только чтение), по выбору автора.
- Гостевая книга главной, рисунки, аватарки, рамки и стикеры игроков с anti-void.ru (публичные).
- Шрифт заголовков Buccaneer Cyr из игры, контуры - `src/ui/sketch/handDrawn.ts`, интерфейс
  в живых сценах - настоящая игра.
