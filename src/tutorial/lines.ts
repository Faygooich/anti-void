import type { Lang } from '../i18n';

/*
 * What Церетэл says in the tutorial. The Russian is the author's own, verbatim from his dialogue
 * file (D:\Скачаные\Церетэл-туториал-диалоги.txt) - his marks included (speech.ts reads them):
 * **weight**, a #note, d:) smileys, (stage directions), @ник. The English is a translation by
 * meaning (Церетэл is they/them in English).
 */
const ru = {
  // 1. The entrance
  intro2: 'Здравствуйте! Добро пожаловать в мой мир d:)',
  intro3: 'Позвольте представиться. Меня зовут Церетэл, я - архитектор фантазий и снов, ваш дорогой друг d;) (подмигивает)',
  intro4: 'А вы, стало быть, {ник}? Настало ваше время заполнить Пустоту!(Церетэл щурится на ник, как будто читает его по слогам.)',
  intro6: 'Всё вокруг - мои владения. **Анти-пустота**#Особым шрифтом',
  intro7: 'Каждый сабспейс тут - маленький мир фантазий. Чей-то сон или чьи-то воспоминания.',
  intro8: 'Пойдёмте, покажу.',
  // 2а. The first Матия (none yet)
  matia1: 'Сначала вам нужно тело. Без тела во снах не совсем уютно...',
  matia2: 'Здесь тело называют Матией. Матия - ваше отражение в Анти-пустоте.',
  matiaNew: 'Вот сюда.',
  matia4: 'Если долго вглядываться в пустоту, она начнёт вглядываться в вас.',
  matia5: 'Так подайте же ей чем любоваться!',
  // Части тела по очереди
  limbHead: 'Начнём с головы. Загрузите картинку.',
  limbTorso: 'Теперь туловище.',
  limbArm: 'Руки. Правая отразит левую, если не загрузить отдельную картинку.',
  limbLeg: 'И ноги. С ними та же история.',
  matia6: 'Теперь темперамент. Это то, как Матия ходит, стоит и дурачится d:0)',
  matia7: 'Мои анимации, увы, вам не положены...(Церетэл подмигивает)',
  matia8: 'И имя. Придумайте что-нибудь, чего ещё нет. Это же не так сложно, да?',
  matia9: 'Прелестно. Почти так же хороша, как я dB)(Церетэл щурится на матию)',
  // 2б. A Матия already there
  hasMatia1: 'О, у вас уже есть Матия. Неплохо.(Церетэл щурится на матию)',
  hasMatia2: 'Её можно поменять в любой момент.',
  hasMatia3: 'А можно завести ещё. Я вот один- (появляются два маленьких летающих Церетэла рядом, как мухи, он машет руками и рассеивает их)',
  hasMatia4: '...но меня и одного хватает.',
  // 3. Talking: someone else's subspace, the chat, @links, the Tab list
  social1: 'Тут можно заглянуть в чужие миры.',
  social2: 'Здесь можно поговорить.',
  social3: 'Нажмите Enter и скажите что-нибудь. Например, «Церетэл милашка».',
  social3Touch: 'Нажмите сюда и скажите что-нибудь. Например, «Церетэл милашка».',
  // Only when they really wrote «Церетэл милашка» (an air kiss with it), before social4.
  sweetie: 'Ох, вы мне льстите. Продолжайте d;) (подмигивает)',
  social4: 'Я услышал. И все в комнате тоже слышат, имейте в виду.',
  social5: 'Если написать @ и чей-то ник, получится ссылка. Нажмёте - окажетесь в профиле.\nС адресом сабспейса точно так же.',
  social6: 'Зажмите Tab.',
  social6Touch: 'Нажмите сюда.',
  social7: 'Это все, кто тут сейчас. Иногда пустота не такая уж и пустая.',
  social8: 'Нажмёте на имя - откроется профиль.',
  social9: 'Можешь оставить тут свой стикер, я буду рад d;)',
  // The guestbook on the home screen
  guest1: 'Гостевая Книга. На главной ты можешь оставить любой комментарий и рисунок.',
  guest2: 'В сабспейсах могут быть такие же, это очень важно! Оставляя в них рисунки, вы повышаете **ЦЕННОСТЬ**#Особым шрифтом# сабспейсов.',
  // 4. The player's profile
  profile1: 'А теперь вы. Откройте свой профиль.',
  profile2: 'Это ваша страница. Её видят все, кто нажмёт на ваш ник.',
  profile3: 'Фон, цвета, шрифты, рамка. Поменять можно всё.',
  profile4: 'Попробуйте что-нибудь сотворить. Смелее, хуже пустоты всё равно не будет d:_)',
  profile5: 'Гости могут клеить сюда стикеры.',
  // 5. Their own world
  world1: 'Теперь самое интересное. **ВАШ**#Особым шрифтом# мир.',
  world2: 'Создайте сабспейс. Укажите любое название и адрес.',
  world2b: 'О, у вас уже есть что показать? Заходите в свой или создайте новый.',
  world3: 'Пусто! Но это поправимо. Из пустоты можно достать вообще что угодно.',
  world3b: 'Вижу, вы тут уже потрудились. Давайте достанем из пустоты ещё что-нибудь.',
  world4: 'Это простой режим. Добавьте что-нибудь: картинку, предмет, лампу.',
  world5: 'Двигайте, крутите. Не понравилось - Ctrl+Z.',
  world5Touch: 'Двигайте, крутите. Не понравилось - вот стрелка назад.',
  world6: 'Полный режим - для правил и логики. Это потом, когда освоитесь.',
  // 6. The end
  final1: 'Вот и всё. Дальше вы как-нибудь сами.',
  final2: 'Пустоты... Много. Места хватит на всех.',
  final3: 'Захотите повторить экскурсию - загляните в меню «Аккаунт».',
  final4: 'Сладких снов, {ник}.',
  // Leaving in the middle
  exit1: 'Уходите? Ну и ладно.',
  exit2: 'Я буду стоять в углу. В смысле, кепка будет стоять в углу. В смысле... Вы поняли!',
};

export type LineId = keyof typeof ru;

const en: Record<LineId, string> = {
  intro2: 'Hello! Welcome to my world d:)',
  intro3: 'Allow me to introduce myself. My name is Cereteel, architect of fantasies and dreams, your dear friend d;) (winks)',
  intro4: 'And you, I take it, are {ник}? Your time has come to fill the Void! (Cereteel squints at the name as if reading it syllable by syllable.)',
  intro6: 'Everything around is my domain. **Anti-void**#font',
  intro7: "Every subspace here is a little world of fantasy. Someone's dream or someone's memories.",
  intro8: "Come, I'll show you.",
  matia1: 'First, you need a body. Dreams are not quite cosy without one...',
  matia2: 'Here a body is called a Matia. A Matia is your reflection in the Anti-void.',
  matiaNew: 'Right here.',
  matia4: 'If you gaze long into the void, the void will gaze back into you.',
  matia5: 'So give it something to admire!',
  limbHead: "Let's start with the head. Upload a picture.",
  limbTorso: 'Now the torso.',
  limbArm: "The arms. The right one mirrors the left unless you upload a picture of its own.",
  limbLeg: 'And the legs. Same story.',
  matia6: 'Now the temper. That is how your Matia walks, stands and fools around d:0)',
  matia7: 'My animations, alas, are not for you... (Cereteel winks)',
  matia8: "And a name. Think of something that doesn't exist yet. That's not so hard, is it?",
  matia9: 'Lovely. Almost as pretty as me dB) (Cereteel squints at the Matia)',
  hasMatia1: 'Oh, you already have a Matia. Not bad. (Cereteel squints at the Matia)',
  hasMatia2: 'You can change it any time.',
  hasMatia3: "And you can have more. Me, I'm just one- (two tiny Cereteels fly up beside them like flies, they wave their arms and scatter them)",
  hasMatia4: '...but one of me is plenty.',
  social1: "Here you can peek into other people's worlds.",
  social2: 'Here you can talk.',
  social3: 'Press Enter and say something. For example, "Cereteel is a sweetie".',
  social3Touch: 'Tap here and say something. For example, "Cereteel is a sweetie".',
  sweetie: 'Oh, you flatter me. Do go on d;) (winks)',
  social4: 'I heard you. And so did everyone in the room, mind you.',
  social5: "Write @ and someone's nick, and it becomes a link. Click it and you're on their profile.\nA subspace's address works the same way.",
  social6: 'Hold Tab.',
  social6Touch: 'Tap here.',
  social7: "That's everyone here right now. Sometimes the void isn't so empty after all.",
  social8: 'Click a name and their profile opens.',
  social9: "You can leave a sticker of yours here, I'd be glad d;)",
  guest1: 'The Guestbook. On the main page you can leave any comment and a drawing.',
  guest2: 'Subspaces can have them too, and that matters a lot! Drawings left in them raise a subspace\'s **WORTH**#font#.',
  profile1: 'And now you. Open your profile.',
  profile2: 'This is your page. Everyone who clicks your nick sees it.',
  profile3: 'Background, colours, fonts, frame. You can change it all.',
  profile4: "Try making something. Be bold, it can't be worse than the void anyway d:_)",
  profile5: 'Guests can stick stickers here.',
  world1: 'Now for the best part. **YOUR**#font# world.',
  world2: 'Create a subspace. Give it any name and address.',
  world2b: 'Oh, you already have something to show? Go into one of yours or create a new one.',
  world3: 'Empty! But that can be fixed. You can pull absolutely anything out of the void.',
  world3b: "I see you've been busy here already. Let's pull something more out of the void.",
  world4: 'This is the simple mode. Add something: a picture, a thing, a lamp.',
  world5: "Move it, turn it. Don't like it - Ctrl+Z.",
  world5Touch: "Move it, turn it. Don't like it - here's the arrow back.",
  world6: "The full mode is for rules and logic. That's for later, once you've settled in.",
  final1: "That's all. You'll manage on your own from here.",
  final2: "The void... There's a lot of it. Room enough for everyone.",
  final3: 'If you ever want the tour again, look in the «Account» menu.',
  final4: 'Sweet dreams, {ник}.',
  exit1: 'Leaving? Fine then.',
  exit2: "I'll be standing in the corner. I mean, the cap will be standing in the corner. I mean... You get it!",
};

export const LINES: Record<Lang, Record<LineId, string>> = { ru, en };
