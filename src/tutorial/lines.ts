import type { Lang } from '../i18n';

/*
 * What Церетэл says in the tutorial. The Russian is the author's own, verbatim from his dialogue
 * file (D:\Скачаные\Церетэл-туториал-диалоги.txt) - his marks included (speech.ts reads them):
 * **weight**, a #note, d:) smileys, (stage directions), @ник. The English is a translation by
 * meaning (Церетэл is they/them in English).
 */
const ru = {
  // 1. The entrance
  intro1: 'О. Гость.',
  intro2: 'Здравствуйте! Добро пожаловать в мой мир d:)',
  intro3: 'Позвольте представиться. Церетэл, архитектор фантазий и снов. Ваш дорогой друг d;) (подмигивает)',
  intro4: 'А вы, стало быть, @ник. Настало ваше время заполнить Пустоту!',
  intro5: 'Запомню. Или нет. Посмотрим, как себя покажете.',
  intro6: 'Всё вокруг - мои владения. **Анти-пустота**#Особым шрифтом',
  intro7: 'Каждый сабспейс тут - маленький мир фантазий. Чей-то сон, или чьи то воспоминания.',
  intro8: 'Пойдёмте, покажу.',
  // Leaving in the middle
  exit1: 'Уходите? Ну и ладно.',
  exit2: 'Я буду стоять в углу. В смысле, кепка будет стоять в углу. В смысле.. Вы поняли!',
};

export type LineId = keyof typeof ru;

const en: Record<LineId, string> = {
  intro1: 'Oh. A guest.',
  intro2: 'Hello! Welcome to my world d:)',
  intro3: 'Allow me to introduce myself. Cereteel, architect of fantasies and dreams. Your dear friend d;) (winks)',
  intro4: 'And you, I take it, are @ник. Your time has come to fill the Void!',
  intro5: "I'll remember that. Or not. We'll see how you do.",
  intro6: 'Everything around is my domain. **Anti-void**#font',
  intro7: "Every subspace here is a little world of fantasy. Someone's dream, or someone's memories.",
  intro8: "Come, I'll show you.",
  exit1: 'Leaving? Fine then.',
  exit2: "I'll be standing in the corner. I mean, the cap will be standing in the corner. I mean.. You get it!",
};

export const LINES: Record<Lang, Record<LineId, string>> = { ru, en };
