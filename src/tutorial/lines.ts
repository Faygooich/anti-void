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
  matia6: 'Теперь характер. Это то, как Матия ходит, стоит и дурачится d:0)',
  matia7: 'Мои анимации, увы, вам не положены...(Церетэл подмигивает)',
  matia8: 'И имя. Придумайте что-нибудь, чего ещё нет. Это же не так сложно, да?',
  matia9: 'Прелестно. Почти так же хороша, как я dB)(Церетэл щурится на матию)',
  // 2б. A Матия already there
  hasMatia1: 'О, у вас уже есть Матия. Неплохо.(Церетэл щурится на матию)',
  hasMatia2: 'Её можно поменять в любой момент.',
  hasMatia3: 'А можно завести ещё. Я вот один- (появляются два маленьких летающих Церетэла рядом, как мухи, он машет руками и рассеивает их)',
  hasMatia4: '...но меня и одного хватает.',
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
  matia6: 'Now the character. That is how your Matia walks, stands and fools around d:0)',
  matia7: 'My animations, alas, are not for you... (Cereteel winks)',
  matia8: "And a name. Think of something that doesn't exist yet. That's not so hard, is it?",
  matia9: 'Lovely. Almost as pretty as me dB) (Cereteel squints at the Matia)',
  hasMatia1: 'Oh, you already have a Matia. Not bad. (Cereteel squints at the Matia)',
  hasMatia2: 'You can change it any time.',
  hasMatia3: "And you can have more. Me, I'm just one- (two tiny Cereteels fly up beside them like flies, they wave their arms and scatter them)",
  hasMatia4: '...but one of me is plenty.',
  exit1: 'Leaving? Fine then.',
  exit2: "I'll be standing in the corner. I mean, the cap will be standing in the corner. I mean... You get it!",
};

export const LINES: Record<Lang, Record<LineId, string>> = { ru, en };
