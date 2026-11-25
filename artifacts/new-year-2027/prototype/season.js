/*
 * Prototype of the season calendar: the same table and the same pure function the game will have
 * (src/model/season.ts in the plan). Every decoration below asks `stage >= N`; nothing checks a date
 * of its own, and nothing is "applied" on a change: the picture is always drawn from the stage.
 */
(function () {
  const MSK = 3 * 3600_000;
  /** Midnight Moscow of a day, as a UTC instant. */
  const day = (iso) => Date.parse(`${iso}T00:00:00Z`) - MSK;

  const STAGES = [
    { n: 1, from: '2026-11-19', name: 'Значок в снегу', short: 'Кепка Церетэла в значке сайта и в кружке обучения в углу получает горстку снега. Больше ничего.' },
    { n: 2, from: '2026-11-23', name: 'Зимние иконки', short: 'Самые частые иконки (крестик, плюс, стрелки, шестерёнка, карандаш, глаз, поиск...) заменяются зимними версиями. Новых вещей нет.' },
    { n: 3, from: '2026-12-01', name: 'Зима пришла', short: 'Все остальные иконки и рисунки пустых мест зимние, у значков зимняя оборотка. Тонкие шапки снега только на больших плашках: окна и главные кнопки.' },
    { n: 4, from: '2026-12-04', name: 'Заголовок', short: 'Надпись «Анти-пустота» в зимнем виде. Раз за заход на неё падает одна снежинка и тает.' },
    { n: 5, from: '2026-12-07', name: 'Первый снег', short: 'На главной изредка падают снежинки, в одном углу проступает иней.' },
    { n: 6, from: '2026-12-10', name: 'Снежинки на скотче', short: 'Две вырезанные снежинки приклеены на главной. Шапки снега на всех плашках, и в HUD сабспейса тоже.' },
    { n: 7, from: '2026-12-13', name: 'Бумажная цепь', short: 'Через верх главной висит цепь из колечек, пока без лампочек. Снег идёт ровно, но тихо.' },
    { n: 8, from: '2026-12-15', name: 'Ёлка', short: 'Внизу появляется небольшой сугроб, на нём голая бумажная ёлка.' },
    { n: 9, from: '2026-12-17', name: 'Игрушки и огоньки', short: 'На ёлке игрушки, у сугроба мандарины, на цепи загораются лампочки.' },
    { n: 10, from: '2026-12-19', name: 'Снег в сабспейсах', short: 'Лёгкий снег в сабспейсах без своих частиц, снег на табличках имён, иней по краям. На ёлке огни и звезда.' },
    { n: 11, from: '2026-12-24', name: 'Подарки под ёлкой', short: 'Под ёлкой подарки, один иногда дёргает ножкой. Отрывной календарь «до Нового года N дней».' },
    { n: 12, from: '2026-12-29', name: 'Всё готово', short: 'Звезда с лучами, огни бегут волной, цепь и на больших окнах, и в сабспейсе, серпантин, шапочка на кружке «#?!».' },
  ].map((s) => ({ ...s, at: day(s.from) }));

  const EVENT = { from: day('2026-12-31'), to: day('2027-01-02') };

  /** The one function: what the season looks like at an instant. */
  function seasonAt(ms) {
    let stage = 0;
    for (const s of STAGES) if (ms >= s.at) stage = s.n;
    const event = ms >= EVENT.from && ms < EVENT.to;
    const quiet = ms >= day('2026-12-25') && ms < day('2026-12-29');
    return { stage, event, quiet, ms };
  }

  /** Days until New Year (Moscow) for the tear-off calendar. */
  function daysLeft(ms) {
    return Math.ceil((day('2027-01-01') - ms) / 86_400_000);
  }

  function mskParts(ms) {
    const d = new Date(ms + MSK);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() };
  }

  window.Season = { STAGES, EVENT, seasonAt, daysLeft, mskParts, day, MSK };
})();
