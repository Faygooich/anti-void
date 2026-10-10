// e2e fixture: the logic recipes that used to be in «+ Новый объект» (removed from the game on
// 2026-10-10). Tests still set the café up from them through e2e/lib/recipes.mjs.
import type { CharacterData } from '../../src/types/character';
import type { InteractionAction, InteractionCondition, InteractionRule, VarDef, VarScope, VarValue } from '../../src/types/interaction';
import type { Achievement, SpatialObject, SubspaceObject } from '../../src/types/subspace';
import { newId } from '../../src/utils/random';
import { createGlow } from '../../src/model/ambience';
import { newSign } from '../../src/model/look';
import { createBoardObject, createLampObject, createSpatialObject } from '../../src/model/subspace';

export const RECIPE_IDS = ['door', 'lamp', 'shop', 'quiz', 'daynight', 'cafe'] as const;
export type RecipeId = (typeof RECIPE_IDS)[number];

/**
 * A ready-made piece of logic: its objects (ids local to the recipe, places around 0, 0) and the
 * variables it uses. `placeRecipe` makes it real at a spot of the room.
 */
export interface Recipe {
  name: string;
  objects: SubspaceObject[];
  varDefs: VarDef[];
  /** Achievements its rules give (fresh ids each time it is built: two cafés don't share them). */
  achievements: Achievement[];
}

/** What a recipe may take from the editor: a lamp's picture, a Матия for an NPC. */
export interface RecipeOptions {
  lang: 'ru' | 'en';
  lampSprite?: { assetId: string | null; width: number; height: number };
  npc?: CharacterData;
}

/** A plate with its name on it (a live sign): the owner puts a picture on it later. */
function plate(id: string, text: string, x: number, z: number, w: number, h: number, rules: InteractionRule[], extra: Partial<SpatialObject> = {}): SpatialObject {
  const o = createSpatialObject(text.split('\n')[0]!.replace(/\{.*?\}/g, '').replace(/[:\s]+$/, '') || id, x, z);
  o.id = id;
  o.size = { w, h };
  o.collision = { enabled: true, width: Math.min(w, 1.2), depth: 0.4 };
  o.sign = newSign(text);
  o.rules = rules;
  return Object.assign(o, extra);
}

function rule(name: string, r: Partial<InteractionRule>): InteractionRule {
  return { id: newId('r_'), name, enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0.5, ...r };
}

const say = (text: string, seconds = 3): InteractionAction => ({ type: 'showText', text, seconds, vars: true });
const varIs = (scope: VarScope, name: string, op: 'eq' | 'gte' | 'lt', value: VarValue): InteractionCondition => ({ type: 'variable', scope, name, op, value });
const setVar = (scope: VarScope, name: string, op: 'set' | 'add' | 'sub', value: VarValue): InteractionAction => ({ type: 'setVar', scope, name, op, value });
const to = (id: string) => ({ target: { kind: 'object' as const, id } });

function door(w: (ru: string, en: string) => string): Recipe {
  const key = w('ключ', 'key');
  return {
    name: w('Дверь с ключом', 'Door with a key'),
    achievements: [],
    varDefs: [],
    objects: [
      plate('key', w('Ключ', 'Key'), -1.6, 0.4, 0.7, 0.5, [
        rule(w('Взять ключ', 'Take the key'), {
          conditions: [{ type: 'holdsItem', item: key, not: true }],
          actions: [{ type: 'giveItem', name: key, image: null, droppable: true }, say(w('Ключ у тебя. Подойди к двери и нажми E', 'You have the key. Go to the door and press E'))],
          else: [say(w('Ключ уже в руке', 'The key is in your hand already'))],
        }),
      ]),
      plate('door', w('Дверь', 'Door'), 1, 0, 1.2, 2, [
        rule(w('Открыть ключом', 'Open with the key'), {
          trigger: { type: 'useItem', item: key },
          sharedCooldown: true,
          cooldown: 6,
          actions: [
            { type: 'fadeObject', opacity: 0.15, seconds: 0.6, ease: 'smooth' },
            { type: 'setCollision', mode: 'off' },
            say(w('Открыто!', 'Open!')),
            { type: 'wait', seconds: 5 },
            { type: 'fadeObject', opacity: 1, seconds: 0.6, ease: 'smooth' },
            { type: 'setCollision', mode: 'on' },
          ],
        }),
        rule(w('Заперто', 'Locked'), { conditions: [{ type: 'holdsItem', item: key, not: true }], actions: [say(w('Заперто. Нужен ключ', 'Locked. You need a key'))] }),
      ]),
    ],
  };
}

function lamp(w: (ru: string, en: string) => string, opts: RecipeOptions): Recipe {
  const light = opts.lampSprite ? createLampObject(w('Лампа', 'Lamp'), 1, 0, opts.lampSprite) : plate('lamp', w('Лампа', 'Lamp'), 1, 0, 0.6, 1.4, []);
  light.id = 'lamp';
  light.rules = [];
  light.glow = { ...createGlow(), on: false };
  return {
    name: w('Лампа с выключателем', 'Lamp with a switch'),
    achievements: [],
    varDefs: [],
    objects: [
      light,
      plate('switch', w('Выключатель', 'Switch'), -0.8, 0.3, 0.6, 0.6, [rule(w('Свет', 'Light'), { cooldown: 0.3, actions: [{ type: 'setGlow', mode: 'toggle', color: null, audience: 'all', ...to('lamp') }] })]),
    ],
  };
}

function shop(w: (ru: string, en: string) => string): Recipe {
  const coins = w('монетки', 'coins');
  const goods = [
    { label: w('Яблоко', 'Apple'), price: 2, signal: w('яблоко', 'apple') },
    { label: w('Фонарик', 'Torch'), price: 5, signal: w('фонарик', 'torch') },
    { label: w('Шарик', 'Balloon'), price: 3, signal: w('шарик', 'balloon') },
  ];
  return {
    name: w('Магазин', 'Shop'),
    achievements: [],
    varDefs: [{ name: coins, scope: 'player', initial: 10, remember: true, description: w('кошелёк гостя, помнится между визитами', 'a guest’s purse, kept between visits') }],
    objects: [
      plate('counter', w(`Лавка\nУ тебя {игрок.${coins}} монеток`, `Shop\nYou have {player.${coins}} coins`), 0, 0, 1.8, 1.1, [
        rule(w('Меню', 'Menu'), {
          actions: [{ type: 'showMenu', title: w('Лавка', 'Shop'), text: w(`Что возьмёшь? У тебя {игрок.${coins}} монеток.`, `What will you take? You have {player.${coins}} coins.`), buttons: goods.map((g) => ({ label: g.label, price: String(g.price), image: null, signal: g.signal })) }],
        }),
        ...goods.map((g) =>
          rule(g.label, {
            trigger: { type: 'signal', name: g.signal },
            conditions: [varIs('player', coins, 'gte', g.price)],
            actions: [setVar('player', coins, 'sub', g.price), { type: 'giveItem', name: g.signal, image: null, droppable: true }, say(w(`Держи: ${g.signal}!`, `Here you go: ${g.signal}!`))],
            else: [say(w('Не хватает монеток...', 'Not enough coins...'))],
          }),
        ),
      ]),
      plate('piggy', w('Копилка', 'Piggy bank'), 2, 0.4, 0.8, 0.7, [
        rule(w('Монетки', 'Coins'), { cooldown: 30, actions: [setVar('player', coins, 'add', 5), say(w(`+5 монеток. Теперь {игрок.${coins}}`, `+5 coins. Now {player.${coins}}`))] }),
      ]),
    ],
  };
}

function quiz(w: (ru: string, en: string) => string): Recipe {
  const score = w('очки', 'score');
  const wrong = w('мимо', 'miss');
  const smart: Achievement = { id: newId('a_'), name: w('Знаток', 'Know-it-all'), description: w('Ответил на все вопросы викторины', 'Answered every question of the quiz'), image: null };
  return {
    name: w('Викторина', 'Quiz'),
    achievements: [smart],
    varDefs: [{ name: score, scope: 'player', initial: 0, remember: true, description: w('верные ответы в викторине', 'right answers in the quiz') }],
    objects: [
      plate('host', w(`Викторина\nОчков: {игрок.${score}}`, `Quiz\nScore: {player.${score}}`), 0, 0, 1.6, 1.1, [
        rule(w('Вопрос 1', 'Question 1'), {
          actions: [
            {
              type: 'showMenu',
              title: w('Вопрос 1', 'Question 1'),
              text: w('Сколько ног у паука?', 'How many legs has a spider?'),
              buttons: [
                { label: '6', price: '', image: null, signal: wrong },
                { label: '8', price: '', image: null, signal: w('верно_1', 'right_1') },
                { label: '10', price: '', image: null, signal: wrong },
              ],
            },
          ],
        }),
        rule(w('Верно 1', 'Right 1'), {
          trigger: { type: 'signal', name: w('верно_1', 'right_1') },
          actions: [
            setVar('player', score, 'add', 1),
            say(w('Верно!', 'Right!'), 1.5),
            { type: 'wait', seconds: 1 },
            {
              type: 'showMenu',
              title: w('Вопрос 2', 'Question 2'),
              text: w('Что тяжелее: килограмм ваты или килограмм железа?', 'Which is heavier: a kilo of cotton or a kilo of iron?'),
              buttons: [
                { label: w('Вата', 'Cotton'), price: '', image: null, signal: wrong },
                { label: w('Железо', 'Iron'), price: '', image: null, signal: wrong },
                { label: w('Одинаково', 'The same'), price: '', image: null, signal: w('верно_2', 'right_2') },
              ],
            },
          ],
        }),
        rule(w('Верно 2', 'Right 2'), { trigger: { type: 'signal', name: w('верно_2', 'right_2') }, actions: [setVar('player', score, 'add', 1), say(w(`Победа! Очков: {игрок.${score}}`, `You win! Score: {player.${score}}`), 4), { type: 'giveAchievement', achievement: smart.id }] }),
        rule(w('Мимо', 'Miss'), { trigger: { type: 'signal', name: wrong }, actions: [say(w('Мимо! Нажми E и попробуй ещё', 'Missed! Press E and try again'))] }),
      ]),
    ],
  };
}

function daynight(w: (ru: string, en: string) => string): Recipe {
  const weather = w('погода', 'weather');
  const clear = w('ясно', 'clear');
  const rain = (density: number): InteractionAction => ({ type: 'setParticles', kind: density ? 'rain' : 'none', density, color: null, speed: 1, wind: 0.2, texture: null, size: 1, fade: 4, audience: 'all' });
  return {
    name: w('Время суток и погода', 'Day, night and weather'),
    achievements: [],
    varDefs: [{ name: weather, scope: 'subspace', initial: clear }],
    objects: [
      plate('station', w(`Погода: {${weather}}\n{сейчас.время}`, `Weather: {${weather}}\n{now.time}`), 0, 0, 1.6, 1, [
        rule(w('Утро', 'Morning'), { trigger: { type: 'clock', hour: 7, minute: 0 }, actions: [{ type: 'setLight', brightness: 1, tint: '#ffffff', vignette: 0, fade: 30, audience: 'all' }, setVar('subspace', weather, 'set', clear)] }),
        rule(w('Вечер', 'Evening'), { trigger: { type: 'clock', hour: 19, minute: 0 }, actions: [{ type: 'setLight', brightness: 0.75, tint: '#ffc79a', vignette: 0.15, fade: 30, audience: 'all' }] }),
        rule(w('Ночь', 'Night'), { trigger: { type: 'clock', hour: 22, minute: 0 }, actions: [{ type: 'setLight', brightness: 0.35, tint: '#7183c9', vignette: 0.3, fade: 30, audience: 'all' }, setVar('subspace', weather, 'set', w('ночь', 'night'))] }),
        rule(w('Дождь', 'Rain'), {
          trigger: { type: 'every', seconds: 600 },
          conditions: [{ type: 'chance', percent: 25 }],
          actions: [rain(0.6), setVar('subspace', weather, 'set', w('дождь', 'rain')), { type: 'wait', seconds: 120 }, rain(0), setVar('subspace', weather, 'set', clear)],
        }),
        rule(w('Который час', 'What time'), { actions: [say(w(`Сейчас {сейчас.время} по Москве, погода: {${weather}}`, `It is {now.time} in Moscow, weather: {${weather}}`))] }),
      ]),
    ],
  };
}

function cafe(w: (ru: string, en: string) => string, opts: RecipeOptions): Recipe {
  const coins = w('монетки', 'coins');
  const orders = w('заказы', 'orders');
  const state = w('состояние', 'state');
  const open = w('Открыто', 'Open');
  const closed = w('Закрыто', 'Closed');
  const takings = w('выручка', 'takings');
  const washed = w('вымыто', 'washed');
  const busy = w('машина_занята', 'machine_busy');
  const cup = w('чашка', 'cup');
  const cups = w('капучино_всего', 'cappuccinos');
  const tenCups: Achievement = { id: newId('a_'), name: w('Выпил 10 капучино', 'Had 10 cappuccinos'), description: w('Десять капучино в этом кафе', 'Ten cappuccinos in this café'), image: null };
  const barista = opts.npc ? structuredClone(opts.npc) : null;
  const objects: SubspaceObject[] = [
    plate('entrance', w('Вход', 'Entrance'), 0, 3, 1.4, 0.6, [
      rule(w('Привет', 'Hello'), {
        trigger: { type: 'zone', edge: 'in', shape: 'rect', radius: 1.5, w: 3, d: 1.6 },
        cooldown: 3,
        actions: [say(w('Добро пожаловать, {игрок.ник}!', 'Welcome, {player.nick}!')), { type: 'playSound', assetId: null, volume: 0.5 }],
      }),
    ]),
    plate('counter', w('Стойка', 'Counter'), -1.5, -0.6, 1.8, 1, [
      rule(w('Меню', 'Menu'), {
        conditions: [varIs('subspace', state, 'eq', open)],
        actions: [
          {
            type: 'showMenu',
            title: w('Кафе', 'Café'),
            text: w(`Что будешь, {игрок.имя}? У тебя {игрок.${coins}} монеток.`, `What will it be, {player.name}? You have {player.${coins}} coins.`),
            buttons: [
              { label: w('Капучино', 'Cappuccino'), price: '3', image: null, signal: w('капучино', 'cappuccino') },
              { label: w('Чай', 'Tea'), price: '2', image: null, signal: w('чай', 'tea') },
              { label: w('Пирожное', 'Cake'), price: '4', image: null, signal: w('пирожное', 'cake') },
            ],
          },
        ],
        else: [say(w('Кафе закрыто. Приходи утром!', 'The café is closed. Come in the morning!'))],
      }),
      rule(w('Машина занята', 'Machine busy'), { trigger: { type: 'signal', name: w('капучино', 'cappuccino') }, conditions: [varIs('subspace', busy, 'eq', true)], actions: [say(w('Подождите, кофемашина занята', 'Please wait, the machine is busy'))] }),
      rule(w('Не хватает', 'Not enough'), { trigger: { type: 'signal', name: w('капучино', 'cappuccino') }, conditions: [varIs('subspace', busy, 'eq', false), varIs('player', coins, 'lt', 3)], actions: [say(w('Не хватает монеток...', 'Not enough coins...'))] }),
      rule(w('Оплата капучино', 'Pay for cappuccino'), {
        trigger: { type: 'signal', name: w('капучино', 'cappuccino') },
        conditions: [varIs('subspace', busy, 'eq', false), varIs('player', coins, 'gte', 3)],
        actions: [
          setVar('player', coins, 'sub', 3),
          setVar('player', orders, 'add', 1),
          setVar('player', cups, 'add', 1),
          setVar('subspace', takings, 'add', 3),
          { type: 'sendSignal', name: w('варить', 'brew'), ...to('machine') },
          ...(barista ? [{ type: 'sendSignal' as const, name: w('к_машине', 'to_machine'), ...to('barista') }] : []),
        ],
      }),
      rule(w('Чай', 'Tea'), {
        trigger: { type: 'signal', name: w('чай', 'tea') },
        conditions: [varIs('player', coins, 'gte', 2)],
        actions: [setVar('player', coins, 'sub', 2), setVar('subspace', takings, 'add', 2), { type: 'giveItem', name: cup, image: null, droppable: false }, say(w('Держи чай!', 'Here is your tea!'))],
        else: [say(w('Не хватает монеток...', 'Not enough coins...'))],
      }),
      rule(w('Пирожное', 'Cake'), {
        trigger: { type: 'signal', name: w('пирожное', 'cake') },
        conditions: [varIs('player', coins, 'gte', 4)],
        actions: [setVar('player', coins, 'sub', 4), setVar('subspace', takings, 'add', 4), say(w('Приятного аппетита!', 'Enjoy!'))],
        else: [say(w('Не хватает монеток...', 'Not enough coins...'))],
      }),
      rule(w('Десятый капучино', 'Tenth cappuccino'), {
        trigger: { type: 'varChanged', scope: 'player', name: cups },
        conditions: [varIs('player', cups, 'gte', 10)],
        actions: [{ type: 'giveAchievement', achievement: tenCups.id }],
      }),
      rule(w('Пятый в подарок', 'Fifth one free'), {
        trigger: { type: 'varChanged', scope: 'player', name: orders },
        conditions: [varIs('player', orders, 'gte', 5)],
        actions: [setVar('player', coins, 'add', 3), setVar('player', orders, 'set', 0), say(w('{игрок.ник}, пятый капучино в подарок!', '{player.nick}, the fifth cappuccino is on us!'))],
      }),
    ]),
    plate('machine', w('Кофемашина', 'Coffee machine'), -3.6, -1.6, 1, 1.2, [
      rule(w('Варка', 'Brewing'), {
        trigger: { type: 'signal', name: w('варить', 'brew') },
        sharedCooldown: true,
        cooldown: 10,
        actions: [
          setVar('subspace', busy, 'set', true),
          { type: 'setGlow', mode: 'on', color: '#ffb35c', audience: 'all' },
          { type: 'showHud', key: 'coffee', label: w('Кофе готовится', 'Coffee is brewing'), mode: 'progress', seconds: 10, audience: 'self' },
          say(w('Пш-ш-ш...', 'Psshhh...'), 10),
          { type: 'wait', seconds: 10 },
          { type: 'setGlow', mode: 'off', color: null, audience: 'all' },
          setVar('subspace', busy, 'set', false),
          { type: 'giveItem', name: cup, image: null, droppable: false },
          { type: 'showHud', key: 'coffee', label: w('Капучино готов! Сядь за столик, потом отнеси чашку в мойку', 'Your cappuccino is ready! Sit at a table, then take the cup to the sink'), mode: 'text', seconds: 5, audience: 'self' },
        ],
      }),
      rule(w('Подсказка', 'Hint'), { actions: [say(w('Закажи кофе у стойки', 'Order a coffee at the counter'))] }),
    ], { glow: { ...createGlow(), on: false, color: '#ffb35c', radius: 2.5 } }),
    plate('table', w('Столик', 'Table'), 1.8, -0.8, 1.1, 0.8, [
      rule(w('Сесть', 'Sit down'), { actions: [{ type: 'sitOn', pose: 'sit', facing: 0 }] }),
      rule(w('Попить', 'Drink'), { conditions: [{ type: 'holdsItem', item: cup }], actions: [{ type: 'wait', seconds: 0.8 }, { type: 'matiaEmote', emote: 'drink', activity: '', seconds: 0 }] }),
    ]),
    plate('sink', w('Мойка', 'Sink'), 3.6, -1.6, 1, 0.9, [
      rule(w('Помыть', 'Wash'), { trigger: { type: 'useItem', item: cup }, actions: [{ type: 'takeItem', item: cup }, setVar('subspace', washed, 'add', 1), say(w(`Чисто! Вымыто чашек: {${washed}}`, `Clean! Cups washed: {${washed}}`))] }),
      rule(w('Без чашки', 'No cup'), { conditions: [{ type: 'holdsItem', item: cup, not: true }], actions: [say(w('Принеси чашку и нажми E', 'Bring a cup and press E'))] }),
    ]),
    plate('sign', w(`Кафе: {${state}}\nВыручка: {${takings}}`, `Café: {${state}}\nTakings: {${takings}}`), 0, -3.2, 2.4, 1.2, [
      rule(w('Закрытие', 'Closing'), { trigger: { type: 'clock', hour: 23, minute: 0 }, actions: [setVar('subspace', state, 'set', closed), { type: 'setLight', brightness: 0.3, tint: '#5a6aa8', vignette: 0.3, fade: 8, audience: 'all' }] }),
      rule(w('Открытие', 'Opening'), { trigger: { type: 'clock', hour: 9, minute: 0 }, actions: [setVar('subspace', state, 'set', open), { type: 'setLight', brightness: 1, tint: '#ffffff', vignette: 0, fade: 8, audience: 'all' }] }),
    ]),
  ];
  // The regulars: who had the most cappuccinos here, ever.
  const board = createBoardObject(w('Постоянные гости', 'Regulars'), 3.4, 1.4, cups);
  board.id = 'board';
  objects.push(board);
  if (barista) {
    // The barista stands behind the counter and walks to the machine and back with each cappuccino.
    const npc = createSpatialObject(barista.name, -2.4, -1.4);
    npc.id = 'barista';
    npc.npc = { character: barista };
    npc.size = { w: 0.7, h: Math.max(0.6, barista.proportions.height * 1.6) };
    npc.anchor = { x: 0.5, y: 0 };
    npc.collision = { ...npc.collision, enabled: false };
    npc.rules = [
      rule(w('К машине', 'To the machine'), {
        trigger: { type: 'signal', name: w('к_машине', 'to_machine') },
        actions: [{ type: 'walkRoute', points: [{ x: -3.6, z: -1 }, { x: -2.4, z: -1.4 }], loop: false, speed: 1.2 }],
      }),
    ];
    objects.push(npc);
  }
  return {
    name: w('Кафе', 'Café'),
    varDefs: [
      { name: coins, scope: 'player', initial: 10, remember: true, description: w('кошелёк гостя, помнится между визитами', 'a guest’s purse, kept between visits') },
      { name: orders, scope: 'player', initial: 0, remember: true, description: w('каждый пятый капучино в подарок', 'every fifth cappuccino is free') },
      { name: cups, scope: 'player', initial: 0, remember: true, description: w('сколько капучино выпито здесь за всё время', 'cappuccinos had here, ever') },
      { name: state, scope: 'subspace', initial: open },
      { name: takings, scope: 'subspace', initial: 0 },
      { name: washed, scope: 'subspace', initial: 0 },
      { name: busy, scope: 'subspace', initial: false, description: w('кофемашина варит', 'the machine is brewing') },
    ],
    achievements: [tenCups],
    objects,
  };
}

export function buildRecipe(id: RecipeId, opts: RecipeOptions): Recipe {
  const w = (ru: string, en: string) => (opts.lang === 'ru' ? ru : en);
  switch (id) {
    case 'door':
      return door(w);
    case 'lamp':
      return lamp(w, opts);
    case 'shop':
      return shop(w);
    case 'quiz':
      return quiz(w);
    case 'daynight':
      return daynight(w);
    case 'cafe':
      return cafe(w, opts);
  }
}

/**
 * The recipe's objects at a spot of the room, as one group: fresh ids (and every rule's "Кому"
 * pointed at them), places moved over to the spot (a route's points too), kept inside the room.
 */
export function placeRecipe(recipe: Recipe, at: { x: number; z: number }, room: { width: number; depth: number }): SubspaceObject[] {
  const ids = new Map(recipe.objects.map((o) => [o.id, newId('o_')]));
  const group = { id: newId('g_'), name: recipe.name };
  const inX = (x: number) => Math.max(-room.width / 2 + 0.4, Math.min(room.width / 2 - 0.4, x));
  const inZ = (z: number) => Math.max(-room.depth / 2 + 0.4, Math.min(room.depth / 2 - 0.4, z));
  // The whole set moves as one, so that it fits in the room (its middle no further than it can go).
  const xs = recipe.objects.flatMap((o) => (o.kind === 'spatial' ? [o.position.x] : []));
  const zs = recipe.objects.flatMap((o) => (o.kind === 'spatial' ? [o.position.z] : []));
  const fit = (at: number, lo: number, hi: number, half: number) => {
    const min = -half + 0.4;
    const max = half - 0.4;
    if (hi - lo > max - min) return (min + max) / 2 - (lo + hi) / 2;
    return Math.min(max - hi, Math.max(min - lo, at));
  };
  const ox = fit(at.x, Math.min(...xs), Math.max(...xs), room.width / 2);
  const oz = fit(at.z, Math.min(...zs), Math.max(...zs), room.depth / 2);
  const shift = (x: number, z: number) => ({ x: Math.round(inX(x + ox) * 100) / 100, z: Math.round(inZ(z + oz) * 100) / 100 });
  const fix = (a: InteractionAction): InteractionAction => {
    let next = a;
    if (a.target?.kind === 'object') next = { ...next, target: { kind: 'object', id: ids.get(a.target.id) ?? a.target.id } };
    if (next.type === 'walkRoute') next = { ...next, points: next.points.map((p) => shift(p.x, p.z)) };
    if (next.type === 'spawnCopy') next = { ...next, template: ids.get(next.template) ?? next.template };
    return next;
  };
  return recipe.objects.map((o) => {
    const copy = structuredClone(o);
    copy.id = ids.get(o.id)!;
    copy.group = group;
    copy.rules = copy.rules.map((r) => ({ ...r, actions: r.actions.map(fix), ...(r.else ? { else: r.else.map(fix) } : {}) }));
    if (copy.kind === 'spatial') copy.position = { ...copy.position, ...shift(copy.position.x, copy.position.z) };
    return copy;
  });
}

/** The recipe's variables that the room doesn't have yet, after the room's own. */
export function mergeVarDefs(room: readonly VarDef[], add: readonly VarDef[]): VarDef[] {
  const has = new Set(room.map((d) => `${d.scope}:${d.name}`));
  return [...room, ...add.filter((d) => !has.has(`${d.scope}:${d.name}`))];
}
