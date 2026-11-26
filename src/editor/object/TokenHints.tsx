import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { GameSession } from '../../game/GameSession';
import { useI18n, type MessageKey } from '../../i18n';
import { fillText } from '../../interaction/context';
import { exprNames } from '../../interaction/expr';
import { BUILTINS, parseSum, parseToken, SCOPE_WORD, type Builtin } from '../../interaction/substitutions';
import { collectVars } from '../../model/varUsage';
import type { VarValue } from '../../types/interaction';
import type { SubspaceData } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import { FieldCheckContext } from '../../ui/primitives/controls';
import { useSubspace } from './VarsUI';

/** One line of the «{» list: what goes in, its words, what it holds now. */
interface Hint {
  token: string;
  group: 'player' | 'subspace' | 'local' | 'group' | 'time';
  description: string;
  value: string;
}

const BUILTIN_DESC: Record<Builtin, MessageKey> = {
  'player.nick': 'tokDesc_nick',
  'player.name': 'tokDesc_name',
  'player.pos.x': 'tokDesc_posx',
  'player.pos.y': 'tokDesc_posy',
  'player.pos.z': 'tokDesc_posz',
  'object.pos.x': 'tokDesc_oposx',
  'object.pos.y': 'tokDesc_oposy',
  'object.pos.z': 'tokDesc_oposz',
  time: 'tokDesc_time',
  'time.hours': 'tokDesc_hours',
  'time.minutes': 'tokDesc_minutes',
  date: 'tokDesc_date',
};
const GROUPS: Hint['group'][] = ['player', 'subspace', 'local', 'group', 'time'];

/**
 * The «{» list and the field checks for the editor: built from the variables the room really has
 * (src/model/varUsage.ts), the values as this player sees them, the selected object's own.
 */
function useHints(game: GameSession, on: boolean) {
  const { t } = useI18n();
  const s = useSubspace(game);
  const client = game.session.client;
  const mine = useStore(client.playerVars)[client.selfId];
  const selectedId = useStore(game.stores.editor).selectedId;
  return useMemo(() => {
    if (!on) return { list: [] as Hint[], check: null };
    const vars = collectVars(s);
    const selected = s.objects.find((o) => o.id === selectedId);
    const defs = new Map((s.varDefs ?? []).map((d) => [`${d.scope}:${d.name}`, d]));
    const show = (v: VarValue | undefined) => (v === undefined ? '' : String(v));
    const me = game.stores.players.get().find((p) => p.isSelf);
    const now = (text: string) =>
      fillText(text, {
        object: selected ?? ({ localVars: {} } as unknown as SubspaceData['objects'][number]),
        vars: s.variables,
        playerVars: mine ?? {},
        defs,
        player: {
          id: client.selfId,
          position: { x: 0, y: 0, z: 0 },
          moving: false,
          isOwner: true,
          username: me?.username,
          name: me?.name,
        },
        distance: 0,
        clock: client.authorityNow(),
      });
    const list: Hint[] = BUILTINS.map((b) => ({
      token: b,
      group: b.startsWith('player') ? 'player' : b.startsWith('object') ? 'local' : 'time',
      description: t(BUILTIN_DESC[b]),
      value: now(`{${b}}`),
    }));
    for (const use of [...vars.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const def = defs.get(`${use.scope}:${use.name}`);
      const nearest = selected ? (selected.kind === 'group' ? selected : s.objects.find((o) => o.id === selected.parent)) : undefined;
      const held = use.scope === 'player' ? mine?.[use.name] : use.scope === 'subspace' ? s.variables[use.name] : use.scope === 'group' ? nearest?.localVars[use.name] : selected?.localVars[use.name];
      list.push({
        token: `${SCOPE_WORD[use.scope]}.${use.name}`,
        group: use.scope,
        description: def?.description ?? '',
        value: show(held ?? def?.initial),
      });
    }
    // A variable is known when something gives it a value: a step, an answer, the list, a value
    // it holds. Only read in some words: a slip of the keyboard.
    const known = new Set([...vars.values()].filter((u) => u.places.some((p) => p.what !== 'text' && p.what !== 'achievement')).map((u) => `${u.scope}:${u.name}`));
    const check = (text: string): string[] => {
      if (!text.includes('{')) return [];
      const out: string[] = [];
      for (const m of text.matchAll(/\{([^{}]*)\}/g)) {
        const token = parseToken(m[1]!);
        const sum = token ? null : parseSum(m[1]!);
        if (sum) {
          // A sum: every name in it must be a number the game knows.
          for (const name of exprNames(sum)) {
            const part = parseToken(name);
            if (part?.kind === 'var' ? !known.has(`${part.scope}:${part.name}`) : part?.kind !== 'pos' && !(part?.kind === 'time' && part.part !== 'time')) out.push(part?.kind === 'var' ? t('tokNoVar', { token: `{${name}}` }) : t('tokNoNumber', { token: `{${name}}` }));
          }
        } else if (!token) out.push(t('tokNoToken', { token: m[0] }));
        else if (token.kind === 'var' && !known.has(`${token.scope}:${token.name}`)) out.push(t('tokNoVar', { token: m[0] }));
      }
      return [...new Set(out)];
    };
    return { list, check };
  }, [on, s, mine, selectedId, client, game, t]);
}

type Field = HTMLInputElement | HTMLTextAreaElement;

/** A text field the hints work in: any typed one of the editor, not numbers, colours or the chat. */
function isWordField(el: Element | null): el is Field {
  if (el instanceof HTMLTextAreaElement) return !el.closest('[data-no-tokens]');
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.type !== 'text' && el.type !== 'search' && el.type !== '') return false;
  // A number field that may hold a sum (a step's, an NPC's point) is a word field too.
  if (el.dataset.expr === undefined && (el.inputMode === 'decimal' || el.inputMode === 'numeric')) return false;
  return !el.closest('.chat-input, [data-no-tokens]') && !el.classList.contains('chat-input');
}

/**
 * The «{» being typed before the caret: where it starts and what follows it so far. In a sum
 * (`{room.coins + pl`) it is the name being typed (`inner`): only that is put in, without braces.
 */
function openToken(el: Field): { start: number; query: string; inner: boolean } | null {
  const caret = el.selectionStart ?? el.value.length;
  const before = el.value.slice(0, caret);
  const brace = before.lastIndexOf('{');
  if (brace < 0) return null;
  const inside = before.slice(brace + 1);
  if (inside.includes('}')) return null;
  const query = /[\p{L}\p{N}_.]*$/u.exec(inside)![0];
  if (query.length === inside.length) return { start: brace, query, inner: false };
  // Inside a sum, after a sign or a bracket: a name starts with a letter, never a digit.
  return /^[\d.]/.test(query) ? null : { start: caret - query.length, query, inner: true };
}

/** Sets a field's value the way typing would, so React hears of it. */
function typeInto(el: Field, value: string, caret: number): void {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.setSelectionRange(caret, caret);
}

/**
 * The editor's {…} help: a list under any text field once «{» is typed (↑ ↓, Enter or Tab puts it
 * in, Esc closes), and a line under a TextField for a {…} that names nothing. Only while `on`
 * (the editor is open): elsewhere it just shows its children.
 */
export function TokenHints(props: { game: GameSession; on: boolean; children: ReactNode }) {
  const { t } = useI18n();
  const { list, check } = useHints(props.game, props.on);
  const [open, setOpen] = useState<{
    el: Field;
    start: number;
    query: string;
    inner: boolean;
  } | null>(null);
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => {
    if (!open) return [];
    const q = open.query.toLowerCase();
    const starts = list.filter((h) => h.token.toLowerCase().startsWith(q));
    const inside = list.filter((h) => !starts.includes(h) && h.token.toLowerCase().includes(q));
    // Kept in their groups, the ones starting with what is typed first in each.
    return GROUPS.flatMap((g) => [...starts, ...inside].filter((h) => h.group === g));
  }, [open, list]);

  const refresh = useCallback((el: Element | null) => {
    if (!isWordField(el)) return setOpen(null);
    const at = openToken(el);
    setOpen((prev) => {
      if (!at) return null;
      if (!prev || prev.el !== el || prev.query !== at.query) setIndex(0);
      return { el, ...at };
    });
  }, []);

  const insert = useCallback(
    (h: Hint) => {
      if (!open) return;
      const { el, start, inner } = open;
      const caret = el.selectionStart ?? el.value.length;
      // An existing «}» right after the caret is the token's own end (in a sum, the rest of the name is).
      const rest = el.value.slice(caret).replace(inner ? /^[\p{L}\p{N}_.]*/u : /^[\p{L}\p{N}_.]*\}/u, '');
      const text = inner ? h.token : `{${h.token}}`;
      const value = el.value.slice(0, start) + text + rest;
      if (el.maxLength > 0 && value.length > el.maxLength) return;
      typeInto(el, value, start + text.length);
      setOpen(null);
    },
    [open],
  );

  useEffect(() => {
    if (!props.on) return setOpen(null);
    const onInput = (e: Event) => refresh(e.target as Element);
    const onFocus = (e: FocusEvent) => refresh(e.target as Element);
    const onBlur = () => setTimeout(() => !listRef.current?.matches(':hover') && setOpen(null), 120);
    const onSelect = (e: Event) => open && e.target === open.el && refresh(open.el);
    document.addEventListener('input', onInput, true);
    document.addEventListener('focusin', onFocus, true);
    document.addEventListener('focusout', onBlur, true);
    document.addEventListener('selectionchange', onSelect);
    return () => {
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('focusin', onFocus, true);
      document.removeEventListener('focusout', onBlur, true);
      document.removeEventListener('selectionchange', onSelect);
    };
  }, [refresh, open, props.on]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target !== open.el) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(null);
      } else if (shown.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length);
      } else if (shown.length && (e.key === 'Enter' || e.key === 'Tab')) {
        e.preventDefault();
        e.stopPropagation();
        insert(shown[Math.min(index, shown.length - 1)]!);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, shown, index, insert]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [index, shown]);

  const box = open?.el.getBoundingClientRect();
  const below = box ? window.innerHeight - box.bottom > 240 || box.top < 240 : true;
  const width = box ? Math.max(260, Math.min(360, box.width)) : 260;
  return (
    <FieldCheckContext.Provider value={check}>
      {props.children}
      {open &&
        box &&
        !(open.inner && shown.length === 0) &&
        createPortal(
          <div
            ref={listRef}
            className="token-hints card"
            role="listbox"
            aria-label={t('tokListLabel')}
            style={{
              left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)),
              width,
              ...(below ? { top: box.bottom + 4 } : { bottom: window.innerHeight - box.top + 4 }),
            }}
            onMouseDown={(e) => e.preventDefault()}
          >
            <div className="sk-scroll token-hints-body">
              {shown.length === 0 && <span className="tiny muted token-hints-empty">{t('tokNothing')}</span>}
              {GROUPS.map((g) => {
                const rows = shown.filter((h) => h.group === g);
                if (!rows.length) return null;
                return (
                  <div key={g} className="token-hints-group">
                    <span className="tiny muted token-hints-head">{t(`tokGroup_${g}` as MessageKey)}</span>
                    {rows.map((h) => {
                      const active = shown.indexOf(h) === index;
                      return (
                        <button
                          key={h.token}
                          type="button"
                          role="option"
                          aria-selected={active}
                          data-active={active || undefined}
                          className="token-hint"
                          onMouseEnter={() => setIndex(shown.indexOf(h))}
                          onClick={() => insert(h)}
                        >
                          <code className="token-hint-name">{h.token}</code>
                          <span className="tiny muted token-hint-desc">{h.description}</span>
                          <span className="tiny token-hint-value">{h.value}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </FieldCheckContext.Provider>
  );
}
