/**
 * "What's new" on the home screen. The newest entry goes first; its card shows until the player
 * closes it, and comes back once when a newer entry is added. Give each entry a fresh `id`.
 */
export interface ChangelogEntry {
  /** The version for versioned updates (so every session adding to it finds the same entry). */
  id: string;
  /** The game version the update ships as: `26w39a` = 2026, week 39, first build of the week. */
  version?: string;
  /** ISO date of the update. */
  date: string;
  /** A headline and a few short paragraphs. */
  ru: { title: string; paragraphs: string[] };
  en: { title: string; paragraphs: string[] };
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    id: '26w48a',
    version: '26w48a',
    date: '2026-11-25',
    ru: {
      title: 'Камеры и высота',
      paragraphs: [
        'В редакторе комнаты появилась новая вкладка «Камера», между «Атмосферой» и «Планировкой». Там можно выбрать, как игроки будут видеть вашу комнату: обычная, изометрия, фиксированная, свободная, сбоку и сверху.',
        'Изометрия тут настоящая, без перспективы, как в старых играх. Её можно поворачивать на 90° на Z и C, если создатель комнаты разрешил. Сбоку это вид как на сцену, камера ездит за Матией только влево-вправо. Сверху получается почти карта, Матии в этом виде ложатся к камере, чтобы их было видно.',
        'Фиксированную камеру можно поставить куда угодно: настраиваете вид в редакторе и жмёте «Взять с вида». Ещё можно выбрать, следит она за Матией или стоит и смотрит в одну точку.',
        'В свободной камере Матия ходит как обычно, а камеру таскаешь отдельно мышкой, как в редакторе, на телефоне двумя пальцами. Вернуть её к Матии можно кнопкой «К Матии» или на F.',
        'Для любой камеры можно ограничить, насколько близко и далеко игроки могут приближать, и запретить вид от первого лица. А галочка «Предпросмотр» сразу показывает в редакторе, как это будет выглядеть.',
        'Ещё добавил в логику шаг «Сменить камеру»: можно сменить камеру всем или только тому, кто запустил правило, плавно или сразу. Пригодится для катсцен.',
        'И мелочь: в полном режиме редактора пустая комната теперь сразу открывает список объектов, а не выбор типа.',
        'Точку спавна в комнате теперь можно поднять: в редакторе, во вкладке «Комната», у «Точки спавна» появилось поле Y. Матии появляются на этой высоте и падают на пол или на то, что окажется под ними.',
        'То же самое добавил в шаг «Переместить Матию»: можно задать высоту, на которую её перенесёт.',
        'Добавил в логику новый шаг «Изменить точку спавна». Можно перенести спавн для всех, а можно только тому, кто его запустил, типа чекпоинт: он и в следующий заход появится там же. Ещё есть «вернуть обычную», чтобы снять его точку.',
        'Пофиксил, что двигающиеся и крутящиеся объекты резко выкидывали Матию из себя. Теперь они плавно её толкают, как и должно быть.',
        'Добавил в редактор сетку координат: кнопка рядом с палитрой или клавиша H. Сетка ложится на пол, а у выбранного объекта, если он висит в воздухе, ещё и на его высоте. У курсора видно, какие там x и z. В «Настройках редактора» можно поменять шаг, цвет и включить притягивание к сетке, тогда объекты и точки встают ровно на линии.',
        'Переделал группы в редакторе. Теперь группа - это полноценная папка: в «Объектах» она свёрнута в стопку листков с числом объектов внутри, развернёшь - и видно всё, что в ней лежит. Группы можно класть друг в друга, а объекты перетаскивать в стопку и обратно прямо за ручку в списке. Старые группы в ваших комнатах переделались сами.',
        'Над списком появился поиск по именам и меткам и фильтры: только группы, NPC, с правилами, скрытые и заблокированные. Такой же поиск теперь везде, где надо выбрать объект, например в «Кому: другой объект» в правилах, и там же можно выбрать сразу всю группу.',
        'У группы теперь своя форма, как у объекта: её можно двигать, поворачивать и растягивать вместе со всем, что внутри, прятать, блокировать, давать ей метки, переменные и правила. Клик, E или касание любого объекта в группе срабатывают и для группы, а шаги правил над группой работают на неё целиком. Ещё появились переменные «у группы», в тексте {group.имя}.',
        'Клик по объекту в комнате теперь сначала выбирает самую внешнюю его группу, следующий клик - группу внутри, и так до самого объекта. Двойной клик сразу выбирает сам объект.',
      ],
    },
    en: {
      title: 'Cameras and height',
      paragraphs: [
        "The room editor has a new tab, «Camera», between «Atmosphere» and «Layout». There you pick how players will see your room: usual, isometric, fixed, free, side-on and from above.",
        "The isometric view is the real thing, no perspective, like in old games. It can be turned by 90° with Z and C if the room's maker allows it. Side-on is like looking at a stage, the camera only rides left and right after the Matia. From above it's almost a map, and Matias lie back towards the camera in it so you can see them.",
        "A fixed camera can go anywhere: set up the view in the editor and hit «Take from the view». You can also pick whether it follows the Matia or just stands and looks at one spot.",
        "With the free camera the Matia walks as usual and you drag the camera around separately with the mouse, like in the editor, or with two fingers on a phone. «To the Matia» or F brings it back to her.",
        "For any camera you can limit how close and how far players can zoom, and turn off first person. And the «Preview» tick shows right in the editor how it will look.",
        "I also added a logic step «Change the camera»: it changes the camera for everyone or only for whoever set the rule off, smoothly or at once. Handy for cutscenes.",
        "And a small thing: in the full editor an empty room now opens straight on the object list, not on picking a kind.",
        "The room's spawn point can now be raised: in the editor, on the «Room» tab, «Spawn point» got a Y field. Matias appear at that height and drop to the floor or whatever is under them.",
        'I added the same to the «Move Matia» step: you can set the height she gets moved to.',
        "Added a new logic step, «Change spawn point». It can move the spawn for everyone, or only for whoever set it off, like a checkpoint: they'll appear there next time they come in too. There's also «back to the usual» to drop their point.",
        'Fixed moving and turning objects throwing a Matia out of themselves with a jerk. Now they push her along smoothly, the way it should be.',
        'I added a coordinate grid to the editor: the button next to the palette, or the H key. It lies on the floor, and if the selected object hangs in the air, at its height too. Next to the cursor you can see its x and z. In «Editor settings» you can change the step and the colour and turn on snapping, then objects and points land right on the lines.',
        "I redid groups in the editor. A group is now a real folder: in «Objects» it is folded into a little stack of sheets with how many objects it holds, open it and you see everything inside. Groups can go inside each other, and objects can be dragged into a stack and back out by their handle right in the list. The old groups in your rooms turned into new ones by themselves.",
        "The list got a search by names and tags, and filters: groups only, NPC, with rules, hidden and locked. The same search is now everywhere you pick an object, for example in «Whom: another object» in rules, and there you can pick a whole group at once too.",
        "A group now has its own form, like an object: you can move, turn and stretch it with everything inside, hide it, lock it, give it tags, variables and rules. A click, E or touch on any object in a group counts for the group too, and rule steps aimed at a group work on it as a whole. There are also «on the group» variables now, {group.name} in words.",
        "A click on an object in the room now first picks its outermost group, the next click the group inside, and so on down to the object itself. A double click picks the object straight away.",
      ],
    },
  },
  {
    id: '26w46b',
    version: '26w46b',
    date: '2026-11-15',
    ru: {
      title: 'Аккаунт',
      paragraphs: [
        'Теперь аккаунт можно удалить в меню «Аккаунт». С аккаунта выкинет сразу на всех устройствах, а через 30 дней сотрутся все данные вместе с Матиями и профилем. Если передумаете, просто зайдите в него до этого, и удаление отменится.',
        'Переделал меню «Аккаунт», теперь там все по вкладкам и во вкладке «Общее» теперь можно привязать Telegram и Google, потом входить через них в один клик. Ник и пароль при этом никуда не деваются.',
        'При регистрации теперь надо выбрать «мне есть 14» или «мне есть 18». Кто уже играет, увидит этот вопрос один раз на главной, поменять ответ можно в «Аккаунте».',
        'Сабспейс теперь можно пометить как 18+ в его настройках. Тем, кому нет 18, такие сабспейсы не видны.',
      ],
    },
    en: {
      title: 'Account',
      paragraphs: [
        "You can now delete your account in the «Account» menu. It signs you out on every device right away, and in 30 days all the data is erased along with your Matias and profile. Changed your mind? Just sign in before then and the deletion is cancelled.",
        "Redid the «Account» menu, now everything is in tabs, and on the «General» tab you can now link Telegram and Google and then sign in with them in one click. Your nick and password stay as they were.",
        "Signing up now asks you to pick «I am 14 or older» or «I am 18 or older». If you already play, you'll see this question once on the home screen, and you can change the answer in «Account».",
        "A subspace can now be marked 18+ in its settings. Players under 18 don't see such subspaces.",
      ],
    },
  },
  {
    id: '26w46a',
    version: '26w46a',
    date: '2026-11-11',
    ru: {
      title: 'Графика и редактор',
      paragraphs: [
        'Добавил «Настройки графики»: «Настройки → Графика...». Можно выбрать «Низко», «Средне» или «Высоко», а можно настроить самому.',
        'Там можно менять чёткость, сглаживание, количество частиц и качество текстур, выключить вспышки, ореолы ламп, анимацию картинок, GIF и пространства вокруг, живую Матию на главной и анимации интерфейса. Ограничение FPS переехало туда же, добавил 120 и 144. Ещё есть «Авто-качество», которое само снижает чёткость, когда игра не тянет, и счётчик FPS в углу.',
        'В разделе «Красота» появились дополнительные настройки: затенение углов, мягкие частицы и новые «Тени».',
        'Графику можно сохранить для отдельного сабспейса.',
        'Теперь игра потребляет меньше ресурсов, пока открыто какое-нибудь окно.',
        'В редакторе Матий теперь можно приближать сцену: колесом мыши на пк, а на телефоне щипком.',
        'Переделал меню «Сабспейсы»: теперь это сетка карточек с обложками + поиск сразу по всем спискам, появилась вкладка «Недавние». Можно выбрать мелкие, средние или крупные карточки, а можно вернуть старый вид списком.',
        'Ещё переделал меню «Мои Матии» в таком же стиле.',
        'Теперь сабспейсы могут быть БОЛЬШИМИ. В редакторе во вкладке «Комната» появились «Вид», «Атмосфера» и «Планировка». В «Планировке» сетка 12×12: закрашиваешь клетки, и из них получается комната. Одна клетка это 6 на 6 метров, обычная комната как была, 2×2, а самая большая выходит 72 на 72 метра.',
        'Там же можно настроить высоту комнаты, от 3 до 20 метров.',
        'Если убрать потолок, через него теперь можно прыгать и стоять выше.',
      ],
    },
    en: {
      title: 'Graphics and the editor',
      paragraphs: [
        'I added «Graphics settings»: «Settings → Graphics...». You can pick «Low», «Medium» or «High», or set everything up yourself.',
        'In there you can change sharpness, smoothing, the amount of particles and texture quality, and turn off flashes, lamp halos, animated pictures, GIFs and the space around, the live Matia on the home screen and interface animations. The FPS limit moved there too, and I added 120 and 144. There is also «Auto quality», which lowers the sharpness by itself when the game cannot keep up, and an FPS counter in the corner.',
        'The «Beauty» section has extra settings now: corner shading, soft particles and the new «Shadows».',
        'You can save the graphics for a single subspace.',
        'The game now uses fewer resources while some window is open.',
        'In the Matia editor you can now zoom the scene: with the mouse wheel on PC, and a pinch on a phone.',
        'I redid the «Subspaces» menu: it is now a grid of cards with covers + a search through all the lists at once, and there is a «Recent» tab. You can pick small, medium or big cards, or bring back the old list view.',
        'I also redid the «My Matias» menu in the same style.',
        "Subspaces can now be BIG. The editor's «Room» tab now has «Look», «Atmosphere» and «Layout». «Layout» is a 12×12 grid: fill in cells and the room is made of them. One cell is 6 by 6 metres, the usual room stays 2×2, and the biggest comes out 72 by 72 metres.",
        "There you can also set the room's height, from 3 to 20 metres.",
        'If you take the ceiling away, you can now jump through it and stand above it.',
      ],
    },
  },
  {
    id: '26w44a',
    version: '26w44a',
    date: '2026-10-30',
    ru: {
      title: 'Значки и многое другое',
      paragraphs: [
        'Теперь Матию можно сменить прямо в игре, не выходя из сабспейса, для этого нужно нажать на плашку «Ваша Матия» слева сверху.',
        'Переделал знаки должностей. Теперь это настоящие значки, как на рюкзаке или шоппере. В дальнейшем их количество будет пополняться!',
        'В редакторе профиля значки можно развесить как хочешь, повернуть и убрать лишние. По клику на значок видно, когда он получен и у скольких игроков он есть в коллекции.',
        'Починил столкновения с объектами. Раньше у углов и стыков коллайдеров её могло дёрнуть, телепортировать рядом или вообще вывести в out of bounds. Однако... Все не так просто.',
        'Для каждого объекта можно настроить свой коллайдер: боксы и цилиндры, настроить их можно прямо в редакторе. Кнопка «Коллайдеры» вверху показывает коллайдеры всей комнаты.',
        'Зона в правиле теперь тоже трёхмерная: у неё есть высота, сдвиг и поворот, и её можно править мышкой в комнате. Старые зоны остались бесконечными по высоте, новые по умолчанию три метра, так что прыжок над низкой зоной её не заденет.',
        'Починил «В чч:мм»: правило срабатывало не всегда и могло не сработать, если его перенесли на другое время в тот же день. Теперь срабатывает раз в день в своё время.',
        'Действие «Показать изображение» теперь всегда показывает картинку по центру экрана, что бы ни было открыто. И у него появились размер в процентах от самой картинки и сдвиг от центра.',
        'Названия треков в чате теперь можно скрыть: «Настройки → Скрыть названия треков в чате».',
        'В новых сабспейсах гостевая книга теперь включена сразу. В уже существующих комнатах всё осталось как было.',
      ],
    },
    en: {
      title: 'Badges and a lot more',
      paragraphs: [
        'Now you can change your Matia right in the game without leaving the subspace: just click the «Your Matia» chip in the top left.',
        'I redid the rank signs. They are real pins now, like on a backpack or a tote bag. There will be more of them later!',
        'In the profile editor you can hang the badges however you like, turn them and put away the extra ones. Clicking a badge shows when you got it and how many players have it in their collection.',
        'I fixed collisions with objects. At the corners and joints of colliders she used to get jerked, teleported nearby or even thrown out of bounds. But... it is not that simple.',
        'Every object can have its own collider: boxes and cylinders, and you set them up right in the editor. The «Colliders» button at the top shows the colliders of the whole room.',
        'A rule\'s zone is three-dimensional too now: it has a height, an offset and a turn, and you can edit it with the mouse in the room. Old zones stay endless in height, new ones are three metres by default, so jumping over a low zone does not touch it.',
        'I fixed «At hh:mm Moscow time»: the rule did not always fire and could miss if you moved it to another time on the same day. Now it fires once a day at its time.',
        'The «Show image» action now always puts the picture in the middle of the screen, whatever is open. It also got a size in percent of the picture itself and an offset from the middle.',
        'Track names in the chat can be hidden now: «Settings → Hide track names in the chat».',
        'New subspaces now open with the guestbook already on. Rooms that already exist stay as they were.',
      ],
    },
  },
  {
    id: '26w43b',
    version: '26w43b',
    date: '2026-10-21',
    ru: {
      title: 'NPC',
      paragraphs: [
        'Переделал NPC, теперь они - отдельный вид объектов. В их карточке больше нет лишних настроек, зато теперь можно сменить модельку, включить имя над головой и поменять анимации.',
        'У NPC теперь есть полноценный поиск путей и свой отдельный редактор логики. Также появились редактор диалогов и состояний.',
      ],
    },
    en: {
      title: 'NPCs',
      paragraphs: [
        'I redid NPCs, they are their own kind of object now. Their card has no extra settings anymore, but now you can change the model, turn on the name over the head and change the animations.',
        'NPCs now have proper pathfinding and their own logic editor. Also there are new editors for dialogues and states.',
      ],
    },
  },
  {
    id: '26w43a',
    version: '26w43a',
    date: '2026-10-21',
    ru: {
      title: 'Туториал',
      paragraphs: [
        'Теперь на сайте есть туториал! Всем игрокам, и новым, и старым, на главной страничке один раз предлагается его пройти. Также потом его можно пройти по кнопке в левом верхнем углу и перепройти заново в меню «Аккаунт».',
        'В туториале вы познакомитесь с Церетэлом, хозяином Анти-пустоты, архитектором снов и фантазий!',
        'Ещё в этом обновлении: обновил меню, добавил систему поддержки и жалоб, возможность нарисовать спрайты используя рисовалку, отдельное меню «Настройки», предупреждение перед удалением объектов, новая система паролей, система предзагрузки контента, исправленный интерфейс, упрощенные переменные и прочие исправления...',
      ],
    },
    en: {
      title: 'Tutorial',
      paragraphs: [
        "The site has a tutorial now! Every player, new and old, gets offered it once on the main page. After that you can take it with the button in the top left corner, and take it again from the «Account» menu.",
        "In the tutorial you'll meet Cereteel, the master of the Anti-void, architect of dreams and fantasies!",
        'Also in this update: I redid the menu, added support and reports, a way to draw sprites with the drawing tool, a separate «Settings» menu, a warning before deleting objects, a new password system, content preloading, a fixed-up interface, simpler variables and other fixes...',
      ],
    },
  },
  {
    id: '26w42a',
    version: '26w42a',
    date: '2026-10-13',
    ru: {
      title: 'Логика',
      paragraphs: [
        'Переделал всю логику объектов.',
        'Правила теперь собираются в большом окне «Логика» карточками «Когда → Если → То», шаги можно перетаскивать и сворачивать, а под каждой карточкой правило написано обычной фразой. Объекты научились слать друг другу сигналы, а на карте сигналов видно, кто кому что шлёт.',
        'Появились переменные игрока, которые запоминаются между визитами, меню с кнопками и вопросы игроку, подстановки вроде {игрок.ник} и {сейчас.время}.',
        'Свою комнату теперь можно проверить кнопкой «Играть как гость».',
        'Правила теперь работают по таймеру и по часам (по Москве), умеют ставить паузы и показывать индикаторы сверху экрана, а таблички показывают переменные вживую. Комната живёт, даже когда в ней никого нет.',
        'Можно выдавать предметы в руки, их можно применять к другим объектам. Ещё есть временные копии объектов и список сотрудников сабспейса.',
        'Из своей Матии можно сделать NPC, который ходит по маршруту, садится и играет эмоции. Объекты плавно двигаются, а мелкие можно пинать.',
        'Есть шаблоны (правишь один - меняются все копии) и запись (подвигал объекты, нажал «Стоп» - получил итог).',
        'Комнаты теперь выдают свои достижения, они попадают в новый блок профиля, а таблица лидеров показывает лучших игроков по любой переменной.',
        'Появилась «Табличка», её можно настроить так же, как плашки в профиле.',
        'Так же настраиваются окна «Показать меню» и «Спросить игрока»: общий вид для всего сабспейса лежит в редакторе под кнопкой «Вид окон», а у отдельных можно включить свой. Карточки достижений берут этот вид и в нём же остаются в профиле.',
        'Логики стало так много, что редактор начал пугать, поэтому я его переделал. Теперь у него два режима, «Простой» и «Полный».',
        'Карточка объекта теперь разложена по вкладкам «Вид», «Место» и «Поведение» (в полном есть ещё «Ещё»), так что панель больше не длинная простыня.',
        'В редакторе появилась Трансформация: объект можно двигать, крутить и менять размер прямо в комнате, таская за ручки, а не циферками. Ещё работают клавиши G, R и T, X, Y и Z, а с зажатым Ctrl шаг фиксируется.',
        'В гостевых книгах у записей теперь не просто лицо Матии, а аватарка с рамкой из профиля.',
      ],
    },
    en: {
      title: 'Logic',
      paragraphs: [
        'Redid all of the objects’ logic.',
        'Rules are now built in a big «Logic» window as “When → If → Then” cards, steps can be dragged and folded, and under each card the rule is written as a plain sentence. Objects learned to send each other signals, and the signal map shows who sends what to whom.',
        'There are player variables that are remembered between visits, menus with buttons and questions to the player, substitutions like {player.nick} and {now.time}.',
        'You can now test your own room with the «Play as a guest» button.',
        'Rules now run on a timer and on the clock (Moscow time), can pause and show indicators at the top of the screen, and signs show variables live. A room keeps living even when nobody is in it.',
        'You can hand out things to hold, and they can be used on other objects. There are also temporary copies of objects and the subspace’s crew list.',
        'You can make an NPC out of your own Matia: it walks a route, sits down and plays emotes. Objects move smoothly, and small ones can be kicked around.',
        'There are templates (edit one - all its copies change) and recording (move objects around, press «Stop» - get the result).',
        'Rooms now give out their own achievements, which go into a new profile block, and a leaderboard shows the best players by any variable.',
        'There is a «Sign» now, and it can be set up just like the panels in a profile.',
        'The «Show a menu» and «Ask the player» windows are set up the same way: the look for the whole subspace is in the editor under the «Window look» button, and single ones can have their own. Achievement cards take this look and keep it in the profile.',
        'There got to be so much logic that the editor started to look scary, so I redid it. Now it has two modes, «Simple» and «Full».',
        'The object’s card is now split into the «Look», «Place» and «Behaviour» tabs (Full adds «More»), so the panel is no longer one long sheet.',
        'The editor got Transform: you can move, turn and resize an object right in the room by dragging its handles instead of fiddling with numbers. The keys G, R and T, X, Y and Z work too, and holding Ctrl snaps it to steps.',
        'Guestbook entries now show the profile avatar with its frame instead of just the Matia’s face.',
      ],
    },
  },
  {
    id: '26w41a',
    version: '26w41a',
    date: '2026-10-06',
    ru: {
      title: 'Новый дизайн',
      paragraphs: [
        'Переделал интерфейс по своему макету, постарался подвести под единый стиль все элементы игры.',
        'Сменил весь шрифт, поменял акцентные цвета.',
        'Изменил описание и названия для всех характеров.',
        'Переделал страницы ошибок и страницу обновления',
        'Теперь любые @ники и @айди сабспейсов в чате, гостевых книгах, профилях и везде-везде кликабельные.',
        'Блинк теперь может вести не только в другой сабспейс, но и в главное меню, переключатель есть в его настройках.',
      ],
    },
    en: {
      title: 'New design',
      paragraphs: [
        'I redid the interface from my own template and tried to bring every element of the game into one style.',
        'Changed the whole font, changed the accent colours.',
        'Changed the descriptions and names of all temperaments.',
        'Redid the error pages and the update page',
        'Now any @nicks and subspace @ids in the chat, guestbooks, profiles and everywhere else are clickable.',
        'A blinkie can now lead not only to another subspace but to the main menu too, the switch is in its settings.',
      ],
    },
  },
  {
    id: '26w40d',
    version: '26w40d',
    date: '2026-10-01',
    ru: {
      title: 'Новая рисовалка и занятые Матии',
      paragraphs: [
        'Переделал рисовалку в гостевой книге и стикерах для профиля: теперь там есть разные инструменты и кисточки, возможность выбрать любой цвет, горячие клавиши, и драгндроп картинок. Также пофиксил то что стикеры мылились в профилях.',
        'Холст теперь можно открыть на весь экран и зумить, при этом, когда вы в игре, вам виден чат. Все работает на мобилках.',
        'Также всем характерам я добавил уникальные анимации во время редактирования комнаты, чтения гостевой книги, написания чего-то в чате (еще над головой появляется «…»).',
        'Во взаимодействии «Показать текст» теперь также можно вставлять переменные, используя вот такой формат: {имя}',
        'Имена переменных сабспейса и переменных объекта теперь не могут совпадать.',
        'А еще теперь в редакторе Матии можно выключить любую часть тела, это была самая древняя функция из списка недобавленных.',
      ],
    },
    en: {
      title: 'New drawing tool and busy Matias',
      paragraphs: [
        'I redid the drawing tool in the guestbook and in profile stickers: now it has different tools and brushes, any colour you like, hotkeys and drag-and-drop for pictures. Also fixed stickers looking blurry in profiles.',
        'The canvas can now be opened full screen and zoomed, and while you’re in the game you can still see the chat. Everything works on phones.',
        'Also every temperament got its own animations for editing the room, reading the guestbook and typing in the chat (plus a «…» shows up over the head).',
        'The «Show text» interaction can now insert variables too, in this format: {name}',
        'Subspace variables and object variables can no longer have the same name.',
        'And now you can switch off any body part in the Matia editor, the oldest feature on the not-yet-added list.',
      ],
    },
  },
  {
    id: '26w40c',
    version: '26w40c',
    date: '2026-09-30',
    ru: {
      title: 'Обновление редактора',
      paragraphs: [
        'Объекты в редакторе теперь можно менять местами. Перетащите строку в списке «Объекты сабспейса» мышью, а на телефоне - за точки справа от названия. Порядок решает, кто кого закрывает: объект ниже в списке рисуется поверх тех, что выше, там, где они накладываются друг на друга.',
        'Небо вокруг комнаты теперь может двигаться. Загрузите GIF как панораму или как любую грань куба - в редакторе, вкладка «Комната» → «Пространство вокруг» - и он будет играть за окнами и там, где убраны стены или потолок.',
        'У редактора появились свои цвета. Нажмите на палитру рядом с «Готово» и выберите цвет маркеров в комнате - объекта, спавна, переноса Матии и прибытия - и акцент панели редактора. Выбор запоминается на этом устройстве, другие игроки его не видят.',
        'Объекты можно объединять в группы. Выберите несколько - кликом с зажатым Ctrl или кнопкой «Выбрать несколько» под списком - и нажмите «Сгруппировать» (Ctrl+G). Клик по любому объекту группы выбирает её целиком: группу можно передвинуть, спрятать, дублировать или удалить разом, а второй клик открывает один объект. «Разгруппировать» (Ctrl+Shift+G) разбирает её обратно.',
        'В редакторе заработали привычные клавиши: Ctrl+Z отменяет последнее изменение, Ctrl+Y возвращает его, Ctrl+C и Ctrl+V копируют и вставляют объект - даже в другую комнату, Ctrl+D дублирует, Delete удаляет, а Esc снимает выделение. Для отмены есть и кнопки со стрелками рядом с вкладками. Все клавиши редактора собраны в Меню → Клавиши.',
      ],
    },
    en: {
      title: 'Editor update',
      paragraphs: [
        'You can now reorder objects in the editor. Drag a row in the «Subspace objects» list with the mouse, or on a phone by the dots to the right of its name. The order decides what covers what: an object lower in the list is drawn over the ones above it where they overlap.',
        'The sky around the room can now move. Upload a GIF as the panorama or as any face of the cube - in the editor, the «Room» tab → «Space around» - and it plays behind the windows and wherever walls or the ceiling are removed.',
        'The editor has colours of its own now. Press the palette next to «Done» to pick the colours of the markers in the room - the object, the spawn, a Matia move and an arrival - and the accent of the editor panel. The choice is remembered on this device, and other players don’t see it.',
        'Objects can now be grouped. Select several - click with Ctrl held, or use «Select several» under the list - and press «Group» (Ctrl+G). A click on any object of a group selects all of it: move, hide, duplicate or delete the group in one go, and a second click opens a single object. «Ungroup» (Ctrl+Shift+G) takes it apart again.',
        'The editor now knows the usual keys: Ctrl+Z undoes the last change, Ctrl+Y brings it back, Ctrl+C and Ctrl+V copy and paste an object - even into another room, Ctrl+D duplicates, Delete deletes, and Esc lets go of the selection. There are arrow buttons next to the tabs for undoing too. All the editor keys are listed in Menu → Keys.',
      ],
    },
  },
  {
    id: '26w40b',
    version: '26w40b',
    date: '2026-09-29',
    ru: {
      title: 'Головной убор',
      paragraphs: [
        'У Матии появилась новая часть тела - головной убор. Нарисуйте шапку, кепку или корону в Редакторе Матии → «Головной убор» и включите «Есть головной убор». Он держится на голове и двигается вместе с ней. Аватарка Матии - в гостевой книге, на главной и в списке игроков - тоже показывает головной убор, а не только голову.',
        'Сбоку длинного профиля больше нет полосы прокрутки. Листайте его колесом мыши, тачпадом или пальцем. Пока ниже есть что посмотреть, нижний край окна плавно растворяется.',
        'Гостевая книга сабспейса больше не открывается сама, когда вы прячете интерфейс клавишей F1. Раньше после первого же визита в книгу её окно всплывало при каждом нажатии.',
        'У Матий и объектов с гладкой, не пиксельной картинкой больше нет светлой каймы по краям. Раньше она проступала на тёмном фоне, например когда Матия стояла перед чёрным объектом.',
        'Страницы ошибок - «Здесь пустота», «Сюда нельзя» и подобные - а также окно «Обновление загружается», которое ненадолго появляется во время выкладки новой версии, стали проще: лишние анимации убраны, остался только текст.',
      ],
    },
    en: {
      title: 'Headwear',
      paragraphs: [
        'Your Matia has a new body part: headwear. Draw a hat, a cap or a crown in the Matia editor → «Headwear» and turn on «Has headwear». It stays on the head and moves with it. A Matia’s avatar - in the guestbook, on the home screen and in the player list - now shows the headwear too, not just the head.',
        'A long profile no longer has a scrollbar along its side. Scroll it with the mouse wheel, the touchpad or a finger. While there is more below, the bottom edge of the window gently fades out.',
        'A subspace’s guestbook no longer opens by itself when you hide the interface with F1. Before, once you had looked into the book, its window popped up on every press.',
        'Matias and objects with smooth, non-pixel-art pictures no longer have a light rim along their edges. Before, it showed against anything dark, say when a Matia stood in front of a black object.',
        'Error pages - like “Only void here” and “Not this way” - and the “Update loading” screen that briefly appears while a new version is going live are simpler now: the animations are gone, leaving just the text.',
      ],
    },
  },
  {
    id: '26w40a',
    version: '26w40a',
    date: '2026-09-29',
    ru: {
      title: 'Профиль игрока',
      paragraphs: [
        'У каждого игрока появился свой профиль. Откройте его через свой @ник на главной → «Мой профиль» или нажмите на имя Матии в чате и в списке игроков. Поставьте аватарку и рамку (подойдёт и GIF), фон, цвета, шрифты и вид плашек. Ниже соберите блоки: «О себе», витрину сабспейсов, своих Матий, текст, картинки и статистику.',
        'Гости могут нарисовать стикер и приклеить его в любое место вашего профиля. Во вкладке «Стикеры» при редактировании профиля стикеры можно двигать, закреплять, убирать в архив или вовсе запретить.',
        'Ссылки стали короче: anti-void.ru/@ник открывает профиль, anti-void.ru/@сабспейс - сабспейс. Поэтому @id сабспейса больше не может совпадать с чьим-то ником. Если совпадал, к нему добавилось «_space», порталы в него работают как раньше.',
        'Зажмите Tab в сабспейсе, и появится список игроков: название и @id сабспейса, ники, значки владельца, соредакторов и модерации, качество связи. На телефоне этот список открывает кнопка рядом с «Игроки».',
        'У кнопок интерфейса теперь свои нарисованные иконки: крестики, стрелки, карандаш, шестерёнка, кнопки музыки и другие. Они выглядят одинаково на любом устройстве, а не берутся из шрифтов телефона или компьютера.',
        'Заголовки набраны новым шрифтом, Trebuchet MS: название игры, заголовки окон, имя в профиле и карточка «Что нового». Там, где этого шрифта нет (например, на Android), показывается похожий на него Ubuntu.',
        'Дух Пустоты в позе лотоса теперь сидит правильно: скрещённые ноги видны поверх тела, а не прячутся за ним.',
      ],
    },
    en: {
      title: 'Player profiles',
      paragraphs: [
        'Every player now has a profile. Open yours from your @nick on the main page → «My profile», or click a Matia’s name in the chat or the player list. Set an avatar and a frame (GIFs work too), a background, colours, fonts and the look of the panels. Below, gather blocks: «About», a showcase of subspaces, your Matias, text, pictures and stats.',
        'Guests can draw a sticker and stick it anywhere on your profile. In the «Stickers» tab while editing your profile you can move stickers, pin them, send them to the archive or turn them off.',
        'Links got shorter: anti-void.ru/@nick opens a profile, anti-void.ru/@subspace a subspace. So a subspace @id can no longer match anyone’s nick. Where it did, «_space» was added to it, and portals to it work as before.',
        'Hold Tab in a subspace to see who is there: the subspace’s name and @id, nicks, signs for the owner, co-editors and moderators, and connection quality. On phones the button next to «Players» opens it.',
        'Interface buttons now have hand-drawn icons of their own: crosses, arrows, the pencil, the gear, the music buttons and the rest. They look the same on every device instead of coming from the phone’s or computer’s fonts.',
        'Headings use a new font, Trebuchet MS: the game’s name, window titles, the name in a profile and the «What’s new» card. Where the font is missing (on Android, for example), the similar Ubuntu is shown instead.',
        'The Void Spirit now sits properly in the lotus pose: the crossed legs show in front of the body instead of hiding behind it.',
      ],
    },
  },
  {
    id: '26w39b',
    version: '26w39b',
    date: '2026-09-27',
    ru: {
      title: 'Большое обновление редактора',
      paragraphs: [
        'Кнопка «Создать объект» стала кнопкой «Редактор», а «Объекты» из меню убраны: всё теперь в одном месте. В редакторе камера больше не привязана к Матии. Двигайте её правой кнопкой мыши, клавишами WASD или двумя пальцами, а кнопка «Заморозить камеру» удержит её на месте, пока вы работаете.',
        'Объекты можно вращать вокруг любой из девяти точек, как якорь в Figma: новые поворачиваются от середины нижнего края. Координаты теперь точны до тысячных, а у каждого объекта появилась своя настройка тени.',
        '«Показать текст» умеет вывести надпись в любой точке комнаты: по координатам комнаты или относительно объекта. «Переместить Матию» тоже может считать место от объекта.',
        'В редакторе видны переменные объекта и сабспейса. Они меняются вживую, и их можно поправить руками. Для значения переменной теперь явно выбирается тип: число, текст или да/нет. Время до повторного срабатывания правила теперь называется «Перезарядка».',
        'В Меню → «Какие стены прятать» можно выбрать, какие стены становятся прозрачными (одна перед камерой, все стены перед камерой, все), и насколько.',
        'Если у характера вашей Матии есть частицы (сердечки Дивы, «z» Сони, рябь Духа Пустоты), в редакторе Матии их можно заменить своими картинками. Их увидят все.',
        'Портреты в гостевых книгах теперь загружаются у всех, а «Сменить спрайт» больше не мигает белой заготовкой.',
      ],
    },
    en: {
      title: 'A big editor update',
      paragraphs: [
        'The “Create object” button is now “Editor”, and “Objects” has left the menu: everything is in one place. In the editor the camera is no longer tied to your Matia. Move it with the right mouse button, the WASD keys or two fingers, and “Freeze camera” keeps it still while you work.',
        'Objects can turn around any of nine points, like an anchor in Figma: new ones turn from the middle of their bottom edge. Coordinates are now precise to thousandths, and every object has its own shadow settings.',
        '“Show text” can put its line anywhere in the room: by the room’s coordinates or relative to the object. “Move Matia” can count its spot from the object too.',
        'The editor shows the object’s and the subspace’s variables. They change live, and you can set them by hand. A variable’s value now has an explicit type: number, text or yes/no. The wait before a rule can fire again is now called “Cooldown”.',
        'In Menu → “Which walls to hide” choose which walls turn see-through (the one facing the camera, all walls facing it, all of them) and how much.',
        'If your Matia’s temperament has particles (the Diva’s hearts, the Sleepy one’s “z”, the Void Spirit’s ripple), you can swap them for pictures of your own in the Matia editor. Everyone will see them.',
        'Guestbook portraits now load for everyone, and “Change sprite” no longer blinks to a blank placeholder.',
      ],
    },
  },
  {
    id: '26w39a',
    version: '26w39a',
    date: '2026-09-27',
    ru: {
      title: 'Переезд на новый хостинг',
      paragraphs: [
        'Анти-пустота переехала на новый, более мощный хостинг. Сама игра теперь весит примерно вчетверо меньше и открывается заметно быстрее, особенно с телефона.',
        'Если связь пропала или сервер перезапускается, игра больше не выкидывает вас в меню: сверху появится «Переподключение…», и через несколько секунд вы окажетесь в той же комнате на том же месте. Раньше в такой момент игра просто молча замирала.',
        'Если вы зайдёте в тот же сабспейс с другой вкладки или устройства, прежняя вкладка выйдет в меню и скажет почему.',
        'В Меню появилась настройка «Частота кадров»: 30, 60 или без лимита. По умолчанию стоит 60 - так телефоны и ноутбуки меньше греются и дольше держат заряд.',
        'Подсказка с клавишами на компьютере теперь появляется вверху экрана и не закрывает кнопку «Эмоции», а список сабспейсов на телефоне целиком помещается в экран.',
        'Частые нажатия E и клики по предметам больше не заставляют игру лагать: звуки не накладываются друг на друга до бесконечности, тряска экрана не уносит камеру, а вспышки и молнии не вызывают подёргиваний. Правило предмета теперь срабатывает не чаще четырёх раз в секунду, даже если в нём стоит пауза 0.',
        'Музыку в комнате гость больше не может переключать в одиночку: трек сменится, когда он закончится у большинства. Хозяин и соавторы управляют музыкой как раньше.',
        'Большие GIF больше не подвешивают игру при загрузке, а игроки, у которых пропала связь, не висят в комнате «онлайн» и не занимают место. Игра бережнее хранит картинки на вашем устройстве: давно не нужные удаляются и при надобности скачиваются снова.',
        'Сервер стал устойчивее: исправлены ошибки, из-за которых он мог перезапуститься и выкинуть всех из комнат, добавлена защита от флуда. Если вы не заходили в Анти-пустоту 90 дней, войти в аккаунт нужно будет заново.',
        'Это первое обновление с номером версии - 26w39a: год, неделя и буква сборки. Теперь обновления будут выходить по-новому: реже, зато в каждой версии сразу много проверенных и доработанных нововведений и исправлений.',
      ],
    },
    en: {
      title: 'Moving to a new host',
      paragraphs: [
        'Anti-void has moved to a new, more powerful host. The game itself is now about four times lighter and opens noticeably faster, especially on a phone.',
        'If the connection drops or the server restarts, the game no longer throws you out to the menu: "Reconnecting…" shows up at the top, and a few seconds later you are back in the same room at the same spot. Before, the game would simply freeze silently at such a moment.',
        'If you enter the same subspace from another tab or device, the earlier tab goes back to the menu and tells you why.',
        'The Menu has a new Frame rate setting: 30, 60 or unlimited. It is 60 by default, so phones and laptops run cooler and last longer on battery.',
        'On a computer, the controls hint now shows at the top of the screen and no longer covers the Emotes button, and the subspace list fits a phone screen.',
        'Pressing E or clicking objects over and over no longer makes the game lag: sounds do not pile up endlessly, screen shakes do not carry the camera away, and flashes and lightning do not cause stutters. An object’s rule now fires at most four times a second, even with a cooldown of 0.',
        'A guest can no longer skip the room’s music alone: a track changes once it has ended for most people in the room. The owner and co-editors control the music as before.',
        'Large GIFs no longer freeze the game while loading, and players who lost their connection no longer stay "online" in a room taking up a place. The game is more careful with pictures stored on your device: ones not needed for a long time are removed and downloaded again when needed.',
        'The server is more stable: bugs that could restart it and throw everyone out of their rooms are fixed, and there is flood protection. If you have not visited Anti-void for 90 days, you will need to sign in again.',
        'This is the first update with a version number - 26w39a: the year, the week and the build letter. Updates now come out in a new way: less often, but each version brings many new features and fixes at once, tested and polished.',
      ],
    },
  },
  {
    id: '2026-09-27-animations',
    date: '2026-09-27',
    ru: {
      title: 'Новые анимации Матий',
      paragraphs: [
        'Эмоции и походки всех характеров переделаны: движения стали плавнее и живее, у жестов появились замах, пауза на главной позе и мягкое завершение.',
        'Некоторые эмоции придуманы заново - например, «Лицом в стол» и «Спокойной ночи».',
        'Руки больше не перекрывают друг друга неправильно, а локти не выламываются, и многое другое.',
      ],
    },
    en: {
      title: 'New Matia animations',
      paragraphs: [
        'Emotes and gaits of every temperament have been redone: motion is smoother and livelier, gestures now wind up, hold on the main pose and settle softly.',
        'Some emotes are new ideas altogether - like Face on the desk and Good night.',
        'Arms no longer overlap each other the wrong way, elbows no longer bend out of shape, and much more.',
      ],
    },
  },
  {
    id: '2026-09-26-home-matia',
    date: '2026-09-26',
    ru: {
      title: 'Живая Матия на главной',
      paragraphs: [
        'Теперь ваша Матия на главной живая: следит за курсором, отзывается на тычки и поглаживания, а если потянуть её за руку, растягивается. Её можно взять и бросить - она отскочит от краёв экрана и приземлится на кнопки или заголовок.',
        'Пока вас нет, она скучает, засыпает и уходит погулять, а иногда сама выбирается посидеть на заголовке. Каждый характер ведёт себя по-своему.',
        'Ваши другие Матии иногда заходят в гости. Нажмите на гостью, чтобы играть ею.',
      ],
    },
    en: {
      title: 'A living Matia on the home screen',
      paragraphs: [
        'Your Matia on the home screen is alive now: it follows the cursor, reacts to pokes and strokes, and stretches when you pull its arm. You can pick it up and throw it - it bounces off the edges of the screen and lands on the buttons or the title.',
        'While you are away it gets bored, falls asleep and wanders off, and now and then it goes to sit on the title by itself. Every temperament does it its own way.',
        'Your other Matias drop by now and then. Click a guest to play as it.',
      ],
    },
  },
  {
    id: '2026-09-26-worth',
    date: '2026-09-26',
    ru: {
      title: 'Ценность сабспейсов',
      paragraphs: [
        'Теперь рядом с каждым сабспейсом в списке видно его ценность: это число гостей, которые оставили рисунок в его гостевой книге. Лайков нет, есть только рисунки.',
        'Ещё там показано, сколько человек заходило в сабспейс. Каждый аккаунт считается один раз.',
        'Списки можно сортировать по ценности, по посещениям или по тому, где сейчас больше всего играют.',
      ],
    },
    en: {
      title: 'Subspace value',
      paragraphs: [
        'Every subspace in the list now shows its value: the number of guests who left a drawing in its guestbook. There are no likes, only drawings.',
        'It also shows how many people have been inside. Each account counts once.',
        'Lists can be sorted by value, by visits, or by where the most people are playing right now.',
      ],
    },
  },
  {
    id: '2026-09-26-keys',
    date: '2026-09-26',
    ru: {
      title: 'Свои клавиши',
      paragraphs: [
        'Теперь на компьютере вы можете переназначить любые клавиши управления под себя: Меню → Клавиши или ссылка «Клавиши» на главной.',
        'У каждого действия есть основная и запасная клавиша - от ходьбы и прыжка до эмоций, чата и скрытия интерфейса. Всё запоминается на этом устройстве, а вернуть как было можно одной кнопкой.',
      ],
    },
    en: {
      title: 'Your own keys',
      paragraphs: [
        'On a computer you can now rebind any control key to suit you: Menu → Keys, or the Keys link on the home screen.',
        'Every action has a main and a spare key - from walking and jumping to emotes, chat and hiding the interface. It is kept on this device, and one button brings the defaults back.',
      ],
    },
  },
  {
    id: '2026-09-26-screenshots',
    date: '2026-09-26',
    ru: {
      title: 'Скриншоты и GIF',
      paragraphs: [
        'Теперь вы можете сделать скриншот или записать GIF прямо в игре: Меню → Сделать скриншот. Снимок рисуется заново в высоком качестве, так что даже с телефона получается чёткая картинка.',
        'Чтобы убрать с экрана весь интерфейс, нажмите F1 или выберите Меню → Скрыть интерфейс. На телефоне вернуть его можно кнопкой с глазом в углу.',
        'Можно выбрать чёткость и длину GIF, оставить или убрать имена и реплики, а ещё снять комнату без своей Матии.',
      ],
    },
    en: {
      title: 'Screenshots and GIFs',
      paragraphs: [
        'You can now take a screenshot or record a GIF right in the game: Menu → Take a screenshot. The picture is drawn again in high quality, so even a phone gets a crisp image.',
        'To clear the whole interface off the screen, press F1 or pick Menu → Hide interface. On a phone, the eye button in the corner brings it back.',
        'Choose the sharpness and the GIF’s length, keep or drop names and speech, and even leave your own Matia out of the shot.',
      ],
    },
  },
  {
    id: '2026-09-26-exact-values',
    date: '2026-09-26',
    ru: {
      title: 'Точные значения',
      paragraphs: [
        'Теперь рядом с любым ползунком можно вписать число вручную: поворот предмета в градусах, размер, прозрачность, громкость и всё остальное. Просто кликните по значению справа от названия.',
        'Полупрозрачные предметы больше не прячут Матий, постеры и ковры, которые находятся за ними.',
        'Постеры и предметы с нулевым отступом теперь лежат вплотную к стене и полу, без зазора.',
        'Пол, стены и потолок теперь можно оживить: поставьте GIF или лист из нескольких кадров и укажите их число в Комната → Пол.',
      ],
    },
    en: {
      title: 'Exact values',
      paragraphs: [
        'Every slider now lets you type a number: an object’s rotation in degrees, size, opacity, volume and the rest. Just click the value next to its name.',
        'See-through objects no longer hide the Matias, posters and rugs behind them.',
        'Posters and objects with zero offset now lie flush against walls and floors, with no gap.',
        'Floors, walls and ceilings can now come alive: set a GIF or a sheet of several frames and enter how many in Room → Floor.',
      ],
    },
  },
  {
    id: '2026-09-25-spawn-point',
    date: '2026-09-25',
    ru: {
      title: 'Точка спавна',
      paragraphs: [
        'Теперь вы можете сами решить, где появляются гости вашего сабспейса. В редакторе откройте Комната → Точка спавна и кликните по полу или впишите координаты.',
        'В редакторе все координаты видны прямо в комнате: где стоит объект, куда перенесёт Матию взаимодействие, куда приведёт Блинк. А любую такую точку можно указать кликом на сцене.',
      ],
    },
    en: {
      title: 'Spawn point',
      paragraphs: [
        'You can now choose where guests appear in your subspace. In the editor, open Room → Spawn point and click the floor or type in the coordinates.',
        'In the editor every coordinate shows right in the room: where an object stands, where an interaction moves your Matia, where a Blinkie leads. And any such point can be picked with a click on the scene.',
      ],
    },
  },
  {
    id: '2026-09-25-ambience',
    date: '2026-09-25',
    ru: {
      title: 'Атмосфера комнаты',
      paragraphs: [
        'Теперь в комнату можно напустить тумана, приглушить свет, поменять его оттенок и запустить в воздух снег, дождь, светлячков, пузыри или свои картинки. Всё это - в редакторе, Комната → Атмосфера.',
        'Любой объект может светиться, а в выборе объектов появилась готовая лампа.',
        'Взаимодействия умеют менять туман и свет на ходу, включать лампы, устраивать вспышки, молнии и тряску - для всех в комнате или только для того, кто их запустил.',
      ],
    },
    en: {
      title: 'Room ambience',
      paragraphs: [
        'You can now fill a room with fog, dim the light, change its tint and set snow, rain, fireflies, bubbles or your own pictures floating in the air. It is all in the editor, Room → Ambience.',
        'Any object can glow, and there is a ready-made lamp among the objects.',
        'Interactions can change fog and light on the fly, switch lamps, and set off flashes, lightning and shakes - for everyone in the room or only for whoever triggered them.',
      ],
    },
  },
  {
    id: '2026-09-25-floor-ceiling',
    date: '2026-09-25',
    ru: {
      title: 'Окна в полу и потолке',
      paragraphs: [
        'Теперь окна можно прорезать не только в стенах, но и в полу и потолке: выберите поверхность в разделе «Положение» или разместите объект кликом по полу или потолку.',
        'По окну в полу можно ходить, как по стеклу, - под ногами будет видно то, что вокруг комнаты.',
        'На пол и потолок можно класть и постеры: ковры, люки, узоры и многое другое.',
      ],
    },
    en: {
      title: 'Windows in floors and ceilings',
      paragraphs: [
        'Windows can now be cut not only in walls but in the floor and the ceiling too: pick the surface under “Position”, or place the object by clicking the floor or the ceiling.',
        'You can walk over a window in the floor as if it were glass, with the space around the room below your feet.',
        'Posters can go on the floor and ceiling as well: rugs, hatches, patterns and much more.',
      ],
    },
  },
  {
    id: '2026-09-25-first-person',
    date: '2026-09-25',
    ru: {
      title: 'Вид от первого лица',
      paragraphs: [
        'Теперь вы можете смотреть на подпространство глазами своей Матии: приблизьте камеру колесом мыши до упора и прокрутите ещё чуть-чуть. Чтобы выйти, прокрутите колесо обратно.',
        'Щёлкните по экрану - и осматривайтесь мышью. Клик срабатывает там, куда смотрит точка в центре, а Esc возвращает курсор.',
        'На телефоне всё так же: разведите пальцы до упора и осматривайтесь, проводя пальцем по экрану.',
      ],
    },
    en: {
      title: 'First-person view',
      paragraphs: [
        'You can now see the subspace through your Matia’s eyes: zoom the camera all the way in with the mouse wheel and scroll a little more. Scroll back to step out.',
        'Click the screen and look around with the mouse. A click lands where the dot in the middle points, and Esc gives the cursor back.',
        'On a phone it works the same way: spread your fingers all the way and look around by swiping.',
      ],
    },
  },
  {
    id: '2026-09-24-pauses',
    date: '2026-09-24',
    ru: {
      title: 'Паузы во взаимодействиях',
      paragraphs: [
        'Теперь между действиями в правиле можно поставить паузу: в блоке «То» выберите «Пауза» и укажите, сколько секунд ждать. Следующие действия начнутся, когда она закончится.',
        'Так получаются маленькие сценки: дверь открывается, через секунду раздаётся звук, ещё через две появляется надпись.',
        'Пока правило ждёт, для этого игрока оно повторно не срабатывает.',
      ],
    },
    en: {
      title: 'Pauses in interactions',
      paragraphs: [
        'You can now put a pause between the actions of a rule: in the “Then” block pick “Pause” and set how many seconds to wait. The next actions start when it is over.',
        'This makes little scenes possible: a door opens, a second later a sound plays, two more and a caption appears.',
        'While a rule waits, it does not fire again for that player.',
      ],
    },
  },
  {
    id: '2026-09-24-windows-sky',
    date: '2026-09-24',
    ru: {
      title: 'Окна и небо',
      paragraphs: [
        'Теперь во вкладке «Комната» можно убрать потолок и любые стены (пол остаётся), а в разделе «Пространство вокруг» выбрать, что видно снаружи: цвет, панораму 360° или небо из шести картинок.',
        'В «Создать объект» появилось Окно - оно прорезает дыру в стене по форме вашей маски: где маска прозрачная, стены нет. Своя картинка окна станет рамой.',
        'Окном можно сделать и любой настенный объект, а спрятанное окно закрывается.',
      ],
    },
    en: {
      title: 'Windows and sky',
      paragraphs: [
        'The “Room” tab can now remove the ceiling and any walls (the floor stays), and under “Space around” you choose what is seen outside: a colour, a 360° panorama or a sky of six pictures.',
        '“Create object” now has the Window - it cuts a hole in the wall shaped by your mask: where the mask is transparent, the wall is gone. The window’s own picture becomes its frame.',
        'Any wall object can become a window too, and a hidden window closes.',
      ],
    },
  },
  {
    id: '2026-09-24-blinkies',
    date: '2026-09-24',
    ru: {
      title: 'Блинки',
      paragraphs: [
        'Теперь в «Создать объект» есть Блинк - кнопка 88×31, как на старых сайтах. Впишите в неё @id любого сабспейса, своего или чужого, и по нажатию E ваша Матия плавно перейдёт туда.',
        'Так можно делать двери, лестницы и дорожки к друзьям. Место, где вы появитесь, можно выбрать в настройках Блинка.',
        'Пока у Блинка нет своей картинки, он сам рисует пиксельную кнопку с @id.',
      ],
    },
    en: {
      title: 'Blinkies',
      paragraphs: [
        '“Create object” now has the Blinkie - an 88×31 button like on old websites. Write the @id of any subspace in it, yours or someone else’s, and press E: your Matia smoothly steps over there.',
        'Use them for doors, stairs and paths to your friends. Where you come out can be set in the Blinkie’s settings.',
        'Until a Blinkie has a picture of its own, it draws a pixel button with its @id.',
      ],
    },
  },
  {
    id: '2026-09-24-room-look',
    date: '2026-09-24',
    ru: {
      title: 'Пол, стены и потолок',
      paragraphs: [
        'Теперь вы можете красить комнату в любой цвет или класть на пол, стены и потолок картинку плиткой и выбирать, сколько раз она повторяется. Это находится в Объекты → Комната. Любой стене можно дать свою отделку.',
        'Предметы, которые не поворачиваются к камере, теперь можно крутить по всем трём осям. Например, положить картинку на пол, как ковёр.',
        'В Меню появился ползунок «Контрастность чата».',
      ],
    },
    en: {
      title: 'Floor, walls and ceiling',
      paragraphs: [
        'You can now paint the room any colour or lay a tiled picture on the floor, walls and ceiling, and choose how many times it repeats. Find it in Objects → Room. Any wall can have its own finish.',
        'Objects that don’t face the camera can now be turned on all three axes, for example laid flat on the floor like a rug.',
        'The Menu now has a Chat contrast slider.',
      ],
    },
  },
  {
    id: '2026-09-24-phones',
    date: '2026-09-24',
    ru: {
      title: 'Поддержка телефонов',
      paragraphs: [
        'Теперь, чтобы управлять вашим персонажем, вы можете использовать касания или джойстик. Поменять их можно через Меню → Управление.',
        'Рекомендовано играть с телефонов, держа их в горизонтальном положении.',
        'Экраны, меню, чат, редакторы и многое другое подстроены под маленький экран и управление пальцами.',
      ],
    },
    en: {
      title: 'Phone support',
      paragraphs: [
        'You can now control your character with taps or a joystick. Switch between them in Menu → Controls.',
        'We recommend playing on phones held in landscape.',
        'Screens, menus, chat, editors and much more now fit small screens and finger controls.',
      ],
    },
  },
];

const SEEN_KEY = 'anti-void.changelog.seen';

/** The id of the entry the player last closed, if any. */
export function changelogSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function markChangelogSeen(id: string): void {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    /* private mode: it will show again next visit */
  }
}
