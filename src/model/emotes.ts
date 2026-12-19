import { KEYED_EMOTES } from '../game/character/keyed/registry';
import type { CodeEmoteId, EmoteId } from '../types/character';

/** Display names of the code emotes and idle gags. */
const CODE_EMOTE_NAMES: Record<CodeEmoteId, { ru: string; en: string }> = {
  wave: { ru: 'Помахать', en: 'Wave' },
  sitDown: { ru: 'Сесть', en: 'Sit down' },
  lieDown: { ru: 'Лечь', en: 'Lie down' },
  drink: { ru: 'Попить', en: 'Drink' },
  hop: { ru: 'Подпрыгнуть', en: 'Hop' },
  nod: { ru: 'Кивнуть', en: 'Nod' },
  shiver: { ru: 'Поёжиться', en: 'Shiver' },
  wiggle: { ru: 'Покачаться', en: 'Wiggle' },
  stretch: { ru: 'Потянуться', en: 'Stretch' },
  shrug: { ru: 'Пожать плечами', en: 'Shrug' },
  spin: { ru: 'Покружиться', en: 'Spin' },

  perfectYawn: { ru: 'Идеальный зевок', en: 'Perfect yawn' },
  goodNight: { ru: 'Спокойной ночи', en: 'Good night' },
  bigStretch: { ru: 'Потягушки', en: 'Big stretch' },
  shush: { ru: 'Тссс!', en: 'Shh!' },
  nodOff: { ru: 'Клюёт носом', en: 'Nodding off' },

  fiveMoreMinutes: { ru: 'Ещё пять минут', en: 'Five more minutes' },
  faceDesk: { ru: 'Лицом в стол', en: 'Face on the desk' },
  fridayDance: { ru: 'Пятничный танец', en: 'Friday dance' },
  rubFace: { ru: 'Растереть лицо', en: 'Rub face' },
  neckRoll: { ru: 'Размять шею', en: 'Neck roll' },

  greetWardrobe: { ru: 'Поздороваться со шкафом', en: 'Greet the wardrobe' },
  sweep: { ru: 'Подметать', en: 'Sweep' },
  openFridge: { ru: 'Открыть холодильник', en: 'Open the fridge' },
  waterPlants: { ru: 'Поливать цветы', en: 'Water the plants' },
  straightenPicture: { ru: 'Поправить картину', en: 'Straighten a picture' },

  faint: { ru: 'Обморок', en: 'Faint' },
  soliloquy: { ru: 'Монолог', en: 'Soliloquy' },
  whyMe: { ru: 'За что?!', en: 'Why me?!' },
  heartbreak: { ru: 'Разбитое сердце', en: 'Heartbreak' },
  wipeTear: { ru: 'Смахнуть слезу', en: 'Wipe a tear' },

  disapprove: { ru: 'Сдержанное неодобрение', en: 'Quiet disapproval' },
  dustSpeck: { ru: 'Смахнуть пылинку', en: 'Brush off a speck' },
  announceGuest: { ru: 'Объявить гостя', en: 'Announce a guest' },
  pourTea: { ru: 'Налить чай', en: 'Pour tea' },
  fixCuff: { ru: 'Поправить манжету', en: 'Fix a cuff' },

  airKiss: { ru: 'Воздушный поцелуй', en: 'Air kiss' },
  paparazzi: { ru: 'Папарацци', en: 'Paparazzi' },
  autograph: { ru: 'Автограф', en: 'Autograph' },
  hairFlip: { ru: 'Взмах волосами', en: 'Hair flip' },
  checkWatched: { ru: 'Смотрят ли?', en: 'Anyone watching?' },

  mimeBox: { ru: 'Коробка', en: 'The box' },
  stairsDown: { ru: 'Лестница вниз', en: 'Stairs down' },
  invisibleWall: { ru: 'Невидимая стена', en: 'Invisible wall' },
  balloon: { ru: 'Воздушный шарик', en: 'Balloon' },
  tipHat: { ru: 'Приподнять шляпу', en: 'Tip the hat' },

  taiChi: { ru: 'Тай-чи', en: 'Tai chi' },
  lateWave: { ru: 'Помахать с опозданием', en: 'Late wave' },
  slowJump: { ru: 'Slo-mo прыжок', en: 'Slow-mo jump' },
  slowGasp: { ru: 'Медленное удивление', en: 'Slow gasp' },
  slowScratch: { ru: 'Почесать затылок', en: 'Scratch the head' },

  tooFriendly: { ru: 'Дружелюбие', en: 'Friendliness' },
  laughX3: { ru: 'Смех', en: 'Laugh' },
  loading: { ru: 'Обновление', en: 'Updating' },
  glitch: { ru: 'Сбой', en: 'Glitch' },

  countHeads: { ru: 'Пересчитать всех', en: 'Count heads' },
  mentalMath: { ru: 'Считает в уме', en: 'Mental math' },
  countdown: { ru: 'Отсчёт 3-2-1', en: 'Countdown 3-2-1' },
  mindPalace: { ru: 'Чертоги разума', en: 'Mind palace' },
  tapFoot: { ru: 'Отбить такт', en: 'Tap the beat' },

  dissolve: { ru: 'Раствориться', en: 'Dissolve' },
  dive: { ru: 'Нырнуть в пол', en: 'Dive into the floor' },
  ripple: { ru: 'Рябь', en: 'Ripple' },
  welcome: { ru: 'Добро пожаловать', en: 'Welcome' },
  somersault: { ru: 'Кувырок', en: 'Somersault' },

  startStop: { ru: 'Начал и бросил', en: 'Start and quit' },
  forgotWhy: { ru: 'Забыл, зачем пришёл', en: 'Forgot why I came' },
  lookThere: { ru: 'Там что-то!', en: 'Look, over there!' },
  twirl: { ru: 'Кружиться', en: 'Twirl' },
  shuffleFeet: { ru: 'Переступить', en: 'Shuffle feet' },

  inMyDay: { ru: 'В моё время...', en: 'Back in my day...' },
  backAche: { ru: 'Поясница', en: 'Aching back' },
  pardon: { ru: 'Ась?', en: 'Eh?' },
  radioExercise: { ru: 'Зарядка по радио', en: 'Morning exercises' },
  cough: { ru: 'Покашлять', en: 'Cough' },

  hmph: { ru: 'Хмф!', en: 'Hmph!' },
  baka: { ru: 'Б-бака!', en: 'B-baka!' },
  flustered: { ru: 'Смущение', en: 'Flustered' },
  fixBangs: { ru: 'Поправить чёлку', en: 'Fix the fringe' },
  huff: { ru: 'Фыркнуть', en: 'Huff' },

  behold: { ru: 'Узрите!', en: 'Behold!' },
  poof: { ru: 'Пуф!', en: 'Poof!' },
  selfApplause: { ru: 'Хлопки себе', en: 'Applause for me' },
  beckon: { ru: 'Иди сюда', en: 'Come here' },
  coinFlip: { ru: 'Монетка', en: 'Coin toss' },
  crown: { ru: 'Корона', en: 'Crown' },

  popper: { ru: 'Хлопушка', en: 'Party popper' },
};

/** Every emote's display name; keyframed emotes (from the animation studio) carry their own. */
export const EMOTE_NAMES = {
  ...CODE_EMOTE_NAMES,
  ...Object.fromEntries(KEYED_EMOTES.map((c) => [c.id, c.name])),
} as Record<EmoteId, { ru: string; en: string }>;
