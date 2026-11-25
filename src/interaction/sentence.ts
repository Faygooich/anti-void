import type { Lang, MessageKey, Params } from '../i18n';
import { EMOTE_NAMES } from '../model/emotes';
import type { EmoteId } from '../types/character';
import { varToken } from './substitutions';
import type { InteractionAction, InteractionCondition, InteractionRule, InteractionTrigger, MatiaTarget, ObjectTarget, VarScope, VarValue } from '../types/interaction';

/** What a sentence needs from outside: the words, and the names of the room's objects. */
export interface SentenceWords {
  lang: Lang;
  t(key: MessageKey, params?: Params): string;
  /** An object's name by its id (undefined: no such object any more). */
  objectName(id: string): string | undefined;
  /** A dialogue's name, by id (any NPC's in the room). */
  dialogueName?(id: string): string | undefined;
  npcStateName?(id: string): string | undefined;
  /** An achievement's name by its id. */
  achievementName?(id: string): string | undefined;
  /** An indicator's words by its id (see collectHuds). */
  hudName?(key: string): string | undefined;
}

/** How many steps a sentence names before it says "and N more". */
const MAX_STEPS = 6;
const MAX_QUOTE = 40;

const quote = (text: string) => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > MAX_QUOTE ? `${one.slice(0, MAX_QUOTE - 1)}…` : one;
};

/** A step's number in a sentence; a sum in braces is shown as written. */
const num = (v: number | string) => (typeof v === 'string' ? v : String(Math.round(v * 100) / 100));

function boolWord(v: VarValue, w: SentenceWords): string {
  return typeof v === 'boolean' ? w.t(v ? 's_yes' : 's_no') : valueText(v);
}

function varName(w: SentenceWords, scope: VarScope, name: string): string {
  return w.t(scope === 'player' ? 's_varPlayer' : scope === 'local' ? 's_varLocal' : 's_varSubspace', { name: name || '?' });
}

function valueText(v: VarValue): string {
  return typeof v === 'string' ? `«${quote(v)}»` : typeof v === 'boolean' ? String(v) : num(v);
}

export function triggerPhrase(tr: InteractionTrigger, w: SentenceWords): string {
  const t = w.t;
  switch (tr.type) {
    case 'zone':
      return t(tr.edge === 'out' ? 's_zoneOut' : 's_zoneIn');
    case 'signal':
      return t('s_signal', { name: quote(tr.name) || '?' });
    case 'chat':
      return t('s_chat', { words: quote(tr.words) || '?' });
    case 'every':
      return t('s_every', { s: num(tr.seconds) });
    case 'clock':
      return t('s_clock', { time: `${String(tr.hour).padStart(2, '0')}:${String(tr.minute).padStart(2, '0')}` });
    case 'varChanged':
      return t('s_varChanged', { name: varName(w, tr.scope, tr.name) });
    case 'useItem':
      return tr.item ? t('s_useItem', { item: quote(tr.item) }) : t('s_useAnyItem');
    case 'itemDropped':
      return tr.item ? t('s_itemDropped', { item: quote(tr.item) }) : t('s_dropAnyItem');
    default:
      return t(`s_${tr.type}` as MessageKey);
  }
}

const OPS: Record<string, string> = { eq: '=', neq: '≠', gt: '>', lt: '<', gte: '≥', lte: '≤' };

export function conditionPhrase(c: InteractionCondition, w: SentenceWords): string {
  const t = w.t;
  const body = (() => {
    switch (c.type) {
      case 'playerState':
        return t(`s_state_${c.state}` as MessageKey);
      case 'variable': {
        const right = c.useVar && c.from ? varName(w, c.from.scope, c.from.name) : boolWord(c.value, w);
        const left = varName(w, c.scope, c.name);
        return c.op === 'contains' ? t('s_contains', { a: left, b: right }) : `${left} ${OPS[c.op] ?? c.op} ${right}`;
      }
      case 'distance':
        return t(c.op === 'lt' ? 's_closer' : 's_farther', { m: num(c.value) });
      case 'chance':
        return t('s_chance', { p: num(c.percent) });
      case 'holdsItem':
        return c.item ? t('s_holds', { item: quote(c.item) }) : t('s_holdsAny');
      case 'npcState':
        return t('s_npcState', { name: w.npcStateName?.(c.state) ?? '?' });
      case 'hasAchievement':
        return t('s_hasAchievement', { name: w.achievementName?.(c.achievement) ?? '?' });
      default:
        return t(`s_${c.type}` as MessageKey);
    }
  })();
  return c.not ? t('s_not', { what: body }) : body;
}

function targetText(target: ObjectTarget | undefined, fallback: ObjectTarget['kind'], w: SentenceWords): string {
  const kind = target?.kind ?? fallback;
  if (!target || kind === 'self') return kind === 'all' ? w.t('s_toAll') : '';
  switch (target.kind) {
    case 'object':
      return `«${w.objectName(target.id) ?? '?'}»`;
    case 'group':
      return w.t('s_toGroup', { name: w.objectName(target.id) ?? '?' });
    case 'tag':
      return w.t('s_toTag', { tag: target.tag || '?' });
    case 'all':
      return w.t('s_toAll');
    default:
      return '';
  }
}

function whoText(who: MatiaTarget | undefined, w: SentenceWords): string {
  if (!who || who.kind === 'trigger') return '';
  return who.kind === 'near' ? w.t('s_whoNear', { m: num(who.radius) }) : w.t('s_whoRoom');
}

const toggleKey = (base: string, mode: 'on' | 'off' | 'toggle') => `s_${base}_${mode}` as MessageKey;

function emoteName(id: string, lang: Lang): string {
  return EMOTE_NAMES[id as EmoteId]?.[lang] ?? id;
}

export function actionPhrase(a: InteractionAction, w: SentenceWords): string {
  const t = w.t;
  const body = (() => {
    switch (a.type) {
      case 'showText':
        return t('s_showText', { text: quote(a.text) });
      case 'playAnimation':
        return t(`s_anim_${a.mode}` as MessageKey);
      case 'setVisibility':
        return t(toggleKey('visible', a.mode));
      case 'setCollision':
        return t(toggleKey('solid', a.mode));
      case 'setEnabled':
        return t(toggleKey('enabled', a.mode));
      case 'setGlow':
        return t(toggleKey('glow', a.mode));
      case 'setLoopSound':
        return t(toggleKey('loop', a.mode));
      case 'moveObject': {
        const at = a.relative ? t('s_moveBy', { x: num(a.x), y: num(a.y), z: num(a.z) }) : t('s_moveTo', { x: num(a.x), y: num(a.y), z: num(a.z) });
        return a.seconds ? `${at} ${t('s_over', { s: num(a.seconds) })}` : at;
      }
      case 'turnObject':
        return t(a.relative ? 's_turnBy' : 's_turnTo', { d: num(a.degrees) });
      case 'resizeObject':
        if (typeof a.scale === 'string') return t(a.multiply ? 's_grow' : 's_sizeTo', { k: a.scale });
        return a.multiply ? t(a.scale >= 1 ? 's_grow' : 's_shrink', { k: num(a.scale >= 1 ? a.scale : 1 / a.scale) }) : t('s_sizeTo', { k: num(a.scale) });
      case 'fadeObject':
        return t('s_fade', { p: typeof a.opacity === 'string' ? a.opacity : num(a.opacity * 100) });
      case 'walkRoute':
        return t(a.loop ? 's_walkLoop' : 's_walkRoute', { n: a.points.length });
      case 'npcEmote':
        return t('s_npcEmote', { emote: emoteName(a.emote, w.lang) });
      case 'startDialogue':
        return t('s_startDialogue', { name: w.dialogueName?.(a.dialogue) ?? '?' });
      case 'setNpcState':
        return t('s_setNpcState', { name: w.npcStateName?.(a.state) ?? '?' });
      case 'matiaEmote':
        return a.activity ? t('s_busy', { s: num(a.seconds) }) : t('s_matiaEmote', { emote: emoteName(a.emote, w.lang) });
      case 'setVar': {
        const name = varName(w, a.scope, a.name);
        const value = a.useVar && a.from ? varName(w, a.from.scope, a.from.name) : boolWord(a.value, w);
        if (a.op === 'toggle') return t('s_varToggle', { name });
        if (a.op === 'random') return t('s_varRandom', { name, a: valueText(a.value), b: num(a.max ?? 0) });
        const sign = { set: '=', add: '+', sub: '-', mul: '×' }[a.op];
        return a.op === 'set' ? `${name} = ${value}` : `${name} ${sign}${a.op === 'mul' ? '' : '='} ${value}`;
      }
      case 'showMenu':
        return a.title ? t('s_menu', { title: quote(a.title) }) : t('s_menuPlain');
      case 'askPlayer':
        return t('s_ask', { text: quote(a.text) });
      case 'goToSubspace':
        return a.toMenu ? t('s_toMenu') : t('s_goTo', { handle: a.handle || '?' });
      case 'wait':
        return t('s_wait', { s: num(a.seconds) });
      case 'sendSignal':
        return t('s_sendSignal', { name: quote(a.name) || '?' });
      case 'repeat':
        return t('s_repeat', { n: a.times });
      case 'oneOf':
        return t('s_oneOf', { n: a.count });
      case 'showHud':
        return t('s_hud', { label: quote(a.mode === 'variable' && a.var ? `${a.label ? `${a.label}: ` : ''}${varToken(a.var.scope, a.var.name)}` : a.label) || '?' });
      case 'hideHud':
        return a.key === '*' ? t('s_hideHudAll') : t('s_hideHud', { label: quote(w.hudName?.(a.key) ?? a.key) || '?' });
      case 'giveItem':
        return t('s_give', { item: quote(a.name) || '?' });
      case 'takeItem':
        return a.item ? t('s_take', { item: quote(a.item) }) : t('s_takeAny');
      case 'spawnCopy':
        return t('s_spawnCopy', { name: w.objectName(a.template) ?? '?' });
      case 'sitOn':
        return t(a.pose === 'lie' ? 's_lie' : 's_sit');
      case 'freezePlayer':
        return t('s_freeze', { s: num(a.seconds) });
      case 'setSpawn':
        return t(a.mode === 'room' ? 's_spawnRoom' : a.mode === 'player' ? 's_spawnPlayer' : 's_spawnReset');
      case 'giveAchievement':
        return t('s_giveAchievement', { name: w.achievementName?.(a.achievement) ?? '?' });
      case 'setCamera':
        // The list says «Изометрия»; inside a sentence it is «изометрия».
        return a.camera ? t('s_setCamera', { mode: t(`camera_${a.camera.mode}`).toLocaleLowerCase() }) : t('s_cameraBack');
      default:
        return t(`s_${a.type}` as MessageKey);
    }
  })();
  // Whom it is for, when it is not the rule's own object or whoever set the rule off.
  const target = 'target' in a || a.type === 'sendSignal' ? targetText(a.target, a.type === 'sendSignal' ? 'all' : 'self', w) : '';
  const who = whoText(a.who, w);
  const extra = [target, who].filter(Boolean).join(', ');
  return extra ? `${body} (${extra})` : body;
}

function steps(list: InteractionAction[], w: SentenceWords): string {
  if (!list.length) return w.t('s_nothing');
  const named = list.slice(0, MAX_STEPS).map((a) => actionPhrase(a, w));
  const more = list.length - named.length;
  return more > 0 ? `${named.join(', ')} ${w.t('s_more', { n: more })}` : named.join(', ');
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The rule read aloud: "Когда игрок нажмёт E, если «монетки» игрока ≥ 3, то «монетки» игрока -= 3,
 * отправить сигнал «варить» («Кофемашина»). Иначе: сказать «Не хватает…»."
 */
export function ruleSentence(rule: InteractionRule, w: SentenceWords): string {
  const conds = rule.conditions.filter((c) => c.type !== 'always' || c.not).map((c) => conditionPhrase(c, w));
  const head = capital(triggerPhrase(rule.trigger, w));
  const joint = w.t(rule.match === 'any' ? 's_or' : 's_and');
  const main = conds.length ? `${head}, ${w.t('s_if')} ${conds.join(` ${joint} `)}, ${w.t('s_then')} ${steps(rule.actions, w)}` : `${head}: ${steps(rule.actions, w)}`;
  const otherwise = rule.else && conds.length ? ` ${w.t('s_else')}: ${steps(rule.else, w)}.` : '';
  return `${main}.${otherwise}`;
}
