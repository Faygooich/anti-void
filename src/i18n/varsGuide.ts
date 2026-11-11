import type { Lang } from './index';

/**
 * The guide «Как это работает» of the variables window: variables, the {…} and the indicators,
 * as the game does them (src/interaction/substitutions.ts, src/model/varUsage.ts, «Показать
 * индикатор»). Russian is the source; no long dashes in either: « - » and «...» only.
 */
export type GuideBlock =
  | { kind: 'p'; text: string }
  | { kind: 'h'; text: string }
  | { kind: 'list'; items: string[] }
  /** A {…} and what it holds. */
  | { kind: 'rows'; rows: [string, string][] }
  /** A small card of a rule or a sign, line by line. */
  | { kind: 'example'; title: string; lines: string[] };

export type GuideTab = 'vars' | 'tokens' | 'huds';

export const GUIDE: Record<Lang, { title: string; tabs: Record<GuideTab, string>; body: Record<GuideTab, GuideBlock[]> }> = {
  ru: {
    title: 'Как это работает',
    tabs: { vars: 'Переменные', tokens: 'Подстановки {…}', huds: 'Индикаторы' },
    body: {
      vars: [
        { kind: 'p', text: 'Переменная - это ячейка, где правила хранят число, текст или да/нет: монетки гостя, счёт комнаты, открыта ли дверь.' },
        { kind: 'h', text: 'Где живут' },
        {
          kind: 'list',
          items: [
            '«У игрока» - своя у каждого гостя. В тексте: {player.coins}. С галочкой «Помнить между визитами» не забывается, когда гость уходит.',
            '«В сабспейсе» - одна на всех. В тексте: {room.score}.',
            '«У объекта» - своя у каждого объекта. В тексте: {object.open}.',
          ],
        },
        { kind: 'h', text: 'Как попадают в список' },
        {
          kind: 'p',
          text: 'Заводить переменную отдельно не нужно. Она появляется в окне «Переменные» сама, как только её где-то используют: в шаге «Изменить переменную», в условии, в «Спросить у игрока», в тексте с {…}, на доске лидеров, в индикаторе. Когда пропадёт последнее место, где она была, пропадёт и из списка.',
        },
        { kind: 'p', text: 'В шаге имя переменной просто пишется: под полем видны те, что уже есть. Новое имя - новая переменная. Имя пишется латиницей: буквы a-z, цифры и _, например coins или cups_total.' },
        { kind: 'h', text: 'Окно «Переменные»' },
        {
          kind: 'list',
          items: [
            'Стартовое значение - с него переменная начинает, пока правило её не поменяет.',
            'Описание - его видно в подсказках, когда набираешь имя или «{».',
            '«используется в N местах» - нажми, и откроется список мест. Клик по месту выбирает этот объект.',
            '«переименовать» - имя меняется сразу во всех правилах и текстах. У переменной игрока сохранённые значения переезжают на новое имя.',
            'Убрать переменную можно, только когда она нигде не используется.',
          ],
        },
        { kind: 'example', title: 'Пример: монетки', lines: ['Стойка, правило «Оплата»', 'Когда игрок нажмёт E,', 'если coins у игрока ≥ 3,', 'то coins у игрока -= 3', 'и сказать «Осталось {player.coins}»'] },
      ],
      tokens: [
        { kind: 'p', text: 'В любом поле редактора можно написать {…}, и в игре на этом месте будет значение. Набери «{» - выпадет список того, что можно вставить. Стрелки выбирают, Enter или Tab вставляют, Esc закрывает.' },
        {
          kind: 'rows',
          rows: [
            ['{player.nick}', 'ник игрока, @masha'],
            ['{player.name}', 'имя его Матии'],
            ['{player.pos.x}', 'где стоит игрок, по оси X. Есть ещё {player.pos.y} (высота) и {player.pos.z}'],
            ['{object.pos.x}', 'где стоит этот объект, по оси X. Так же y и z'],
            ['{player.coins}', 'переменная игрока coins'],
            ['{room.score}', 'переменная сабспейса score'],
            ['{object.open}', 'переменная этого объекта open'],
            ['{time}', 'время по Москве, 14:05'],
            ['{time.hours}', 'часы, 14'],
            ['{time.minutes}', 'минуты, 05'],
            ['{date}', 'число и месяц, 20.10'],
          ],
        },
        { kind: 'p', text: 'Имена одни и те же на любом языке игры: сначала чьё (player, room, object), потом что.' },
        { kind: 'p', text: 'Каждый игрок видит своё: у Маши в {player.coins} её монетки, у Пети - его.' },
        { kind: 'p', text: 'Если в имени ошибка, под полем появится красная строка, а в игре текст останется как написан, со скобками.' },
        { kind: 'h', text: 'Счёт и Random' },
        { kind: 'p', text: 'Внутри {…} можно считать: + - * / % ^ и скобки. Дробная часть пишется точкой.' },
        {
          kind: 'rows',
          rows: [
            ['{room.coins * 2}', 'монетки сабспейса, умноженные на 2'],
            ['{player.pos.x + 1.5}', 'на полтора метра правее игрока'],
            ['{Random(0, 10)}', 'случайное целое от 0 до 10, оба края входят'],
            ['{Round(room.score / 3)}', 'счёт, поделённый на 3 и округлённый'],
          ],
        },
        { kind: 'p', text: 'Есть ещё Floor, Ceil, Abs, Sqrt, Min и Max. Random выпадает заново каждый раз, когда текст заполняется.' },
        { kind: 'h', text: 'В числовых полях и в точках NPC' },
        { kind: 'p', text: 'То же работает вместо числа в числовых полях шагов: в «Подождать» можно поставить {Random(1, 5)} секунд. И в точках NPC: X и Z могут быть {…}.' },
        { kind: 'example', title: 'Пример: погоня', lines: ['Состояние NPC «Погоня»', 'Занятие: идёт к точке, бегом', 'X: {player.pos.x}', 'Z: {player.pos.z}', 'NPC бежит за тем, кто его запустил, куда бы тот ни пошёл'] },
        { kind: 'example', title: 'Пример: табличка', lines: ['Текст таблички: Выручка: {room.takings}', 'В игре: Выручка: 12', 'Правило прибавило - табличка показывает уже 15'] },
      ],
      huds: [
        { kind: 'p', text: 'Индикатор - плашка сверху экрана. Её показывает шаг «Показать индикатор».' },
        { kind: 'h', text: 'Виды' },
        {
          kind: 'list',
          items: [
            '«Переменная» - подпись и число из переменной: «Кофе: 3». Меняется само, когда меняется переменная, показывать заново не надо.',
            '«Надпись» - любой текст. Его {…} тоже меняются сами.',
            '«Таймер» - обратный отсчёт секунд.',
            '«Полоска» - заполняется за эти секунды.',
          ],
        },
        { kind: 'h', text: 'Настройки' },
        {
          kind: 'list',
          items: [
            '«Секунд» - сколько висит плашка. 0 - пока её не уберут. У таймера и полоски это их время.',
            '«Кто увидит» - только тот, кто запустил правило, или все в комнате. Каждый всё равно видит свои значения.',
            'Тот же шаг ещё раз заменяет плашку, а не добавляет вторую.',
            'Убрать - шаг «Убрать индикатор»: выбери плашку из индикаторов комнаты или «все индикаторы».',
          ],
        },
        { kind: 'example', title: 'Пример: сколько выпито', lines: ['Стойка, правило «Кофе»', 'Когда игрок нажмёт E:', 'coffee у игрока += 1,', 'индикатор «Переменная», подпись «Кофе», переменная coffee', 'На экране: Кофе: 1, потом Кофе: 2...'] },
      ],
    },
  },
  en: {
    title: 'How it works',
    tabs: { vars: 'Variables', tokens: 'Substitutions {…}', huds: 'Indicators' },
    body: {
      vars: [
        { kind: 'p', text: 'A variable is a slot where rules keep a number, a text or a yes/no: a guest’s coins, the room’s score, whether a door is open.' },
        { kind: 'h', text: 'Where they live' },
        {
          kind: 'list',
          items: [
            '“On the player” - each guest has their own. In a text: {player.coins}. With “Remember between visits” it stays when the guest leaves.',
            '“In the subspace” - one for everyone. In a text: {room.score}.',
            '“On the object” - each object has its own. In a text: {object.open}.',
          ],
        },
        { kind: 'h', text: 'How they get into the list' },
        {
          kind: 'p',
          text: 'There is nothing to create first. A variable shows up in the “Variables” window by itself as soon as something uses it: a “Change variable” step, a condition, “Ask the player”, a text with {…}, a leaderboard, an indicator. Once the last place using it is gone, it leaves the list too.',
        },
        { kind: 'p', text: 'In a step you just type the variable’s name: the ones that exist are offered under the field. A new name is a new variable. Names are Latin: letters a-z, digits and _, like coins or cups_total.' },
        { kind: 'h', text: 'The “Variables” window' },
        {
          kind: 'list',
          items: [
            'Starting value - what it holds until a rule changes it.',
            'Description - shown in the hints as you type a name or “{”.',
            '“used in N places” - click it to see the places. A click on a place picks that object.',
            '“rename” - the name changes in every rule and text at once. For a player variable the saved values move to the new name.',
            'A variable can be removed only when nothing uses it.',
          ],
        },
        { kind: 'example', title: 'Example: coins', lines: ['Counter, rule “Pay”', 'When the player presses E,', 'if the player’s coins ≥ 3,', 'then the player’s coins -= 3', 'and say “Left: {player.coins}”'] },
      ],
      tokens: [
        { kind: 'p', text: 'Any field of the editor may hold {…}: in the game the value stands there. Type “{” and a list of what fits drops down. Arrows pick, Enter or Tab puts it in, Esc closes.' },
        {
          kind: 'rows',
          rows: [
            ['{player.nick}', 'the player’s nick, @masha'],
            ['{player.name}', 'their Matia’s name'],
            ['{player.pos.x}', 'where the player stands, on the X axis. There are also {player.pos.y} (height) and {player.pos.z}'],
            ['{object.pos.x}', 'where this object stands, on the X axis. Likewise y and z'],
            ['{player.coins}', 'the player variable coins'],
            ['{room.score}', 'the subspace variable score'],
            ['{object.open}', 'this object’s variable open'],
            ['{time}', 'Moscow time, 14:05'],
            ['{time.hours}', 'hours, 14'],
            ['{time.minutes}', 'minutes, 05'],
            ['{date}', 'day and month, 20.10'],
          ],
        },
        { kind: 'p', text: 'The names are the same in any language of the game: whose first (player, room, object), then what.' },
        { kind: 'p', text: 'Each player sees their own: Masha’s {player.coins} are her coins, Petya’s are his.' },
        { kind: 'p', text: 'If a name has a typo, a red line shows under the field, and in the game the text stays as written, braces and all.' },
        { kind: 'h', text: 'Sums and Random' },
        { kind: 'p', text: 'Inside {…} you can count: + - * / % ^ and brackets. Decimals are written with a point.' },
        {
          kind: 'rows',
          rows: [
            ['{room.coins * 2}', 'the subspace’s coins, times 2'],
            ['{player.pos.x + 1.5}', 'a metre and a half to the right of the player'],
            ['{Random(0, 10)}', 'a random whole number from 0 to 10, both ends in'],
            ['{Round(room.score / 3)}', 'the score divided by 3 and rounded'],
          ],
        },
        { kind: 'p', text: 'There are also Floor, Ceil, Abs, Sqrt, Min and Max. Random rolls anew every time a text is filled in.' },
        { kind: 'h', text: 'In number fields and NPC points' },
        { kind: 'p', text: 'The same works in place of a number in the number fields of steps: “Wait” can take {Random(1, 5)} seconds. And in NPC points: X and Z can be {…}.' },
        { kind: 'example', title: 'Example: a chase', lines: ['NPC state “Chase”', 'Activity: goes to a point, running', 'X: {player.pos.x}', 'Z: {player.pos.z}', 'The NPC runs after whoever set it going, wherever they go'] },
        { kind: 'example', title: 'Example: a sign', lines: ['The sign says: Takings: {room.takings}', 'In the game: Takings: 12', 'A rule adds some - the sign already shows 15'] },
      ],
      huds: [
        { kind: 'p', text: 'An indicator is a plate at the top of the screen. The “Show indicator” step shows it.' },
        { kind: 'h', text: 'Kinds' },
        {
          kind: 'list',
          items: [
            '“Variable” - a caption and the number from a variable: “Coffee: 3”. It changes by itself as the variable does, no need to show it again.',
            '“Text” - any words. Their {…} change by themselves too.',
            '“Timer” - counts the seconds down.',
            '“Bar” - fills up over those seconds.',
          ],
        },
        { kind: 'h', text: 'Settings' },
        {
          kind: 'list',
          items: [
            '“Seconds” - how long the plate stays. 0: until it is removed. For a timer and a bar it is their time.',
            '“Who sees it” - only whoever set the rule off, or everyone in the room. Each still sees their own values.',
            'The same step again replaces the plate rather than adding a second one.',
            'To remove one, the “Hide indicator” step: pick the plate among the room’s indicators, or “all indicators”.',
          ],
        },
        { kind: 'example', title: 'Example: cups drunk', lines: ['Counter, rule “Coffee”', 'When the player presses E:', 'the player’s coffee += 1,', 'indicator “Variable”, caption “Coffee”, variable coffee', 'On screen: Coffee: 1, then Coffee: 2...'] },
      ],
    },
  },
};
