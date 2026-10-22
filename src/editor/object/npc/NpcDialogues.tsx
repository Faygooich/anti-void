import { useState } from 'react';
import type { GameSession } from '../../../game/GameSession';
import { useI18n } from '../../../i18n';
import { LIMITS } from '../../../model/schemas';
import type { AssetStore } from '../../../storage/AssetStore';
import type { NpcAnswer, NpcBrain, NpcDialogue, NpcLine } from '../../../types/npc';
import type { NpcObject } from '../../../types/subspace';
import { Button, Select, TextField } from '../../../ui/primitives/controls';
import { newId } from '../../../utils/random';
import { ImagePickField } from '../FieldEditor';
import { ConditionsEditor, StepsEditor } from '../RuleBuilder';
import { EmotePick } from './NpcSheets';

const NEW_LINE = '__new';

function newLine(): NpcLine {
  return {
    id: newId('ln_'),
    text: '',
    emote: null,
    answers: [],
    button: '',
    next: null,
  };
}

function newAnswer(text: string): NpcAnswer {
  return {
    id: newId('an_'),
    text,
    conditions: [],
    actions: [],
    next: null,
    toState: null,
  };
}

/** A line's name in the pickers: its number and its first words. */
function lineName(t: ReturnType<typeof useI18n>['t'], d: NpcDialogue, l: NpcLine): string {
  const n = d.lines.indexOf(l) + 1;
  const words = l.text.trim().replace(/\s+/g, ' ');
  return words ? `${t('npcLine', { n })}: ${words.length > 28 ? `${words.slice(0, 28)}...` : words}` : t('npcLine', { n });
}

/** Where an answer (or a line without answers) leads: another line, a new one, or the end. */
function NextPick(props: { label: string; dialogue: NpcDialogue; self: NpcLine; value: string | null; onChange(next: string | null, made?: NpcLine): void }) {
  const { t } = useI18n();
  const { dialogue: d } = props;
  const options = [
    { value: '', label: t('npcEnd') },
    ...d.lines.filter((l) => l.id !== props.self.id).map((l) => ({ value: l.id, label: lineName(t, d, l) })),
    ...(d.lines.length < LIMITS.maxNpcLines ? [{ value: NEW_LINE, label: t('npcNewLine') }] : []),
  ];
  return (
    <Select<string>
      label={props.label}
      value={props.value ?? ''}
      options={options}
      onChange={(v) => {
        if (v === NEW_LINE) {
          const made = newLine();
          props.onChange(made.id, made);
        } else props.onChange(v || null);
      }}
    />
  );
}

/** One player's answer: its words, when it shows, what it does, where the NPC goes, where the talk goes. */
function AnswerRow(props: { obj: NpcObject; brain: NpcBrain; dialogue: NpcDialogue; line: NpcLine; answer: NpcAnswer; set(a: NpcAnswer, made?: NpcLine): void; remove(): void; game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const { answer: a } = props;
  const [open, setOpen] = useState<'if' | 'do' | null>(null);
  return (
    <div className="npc-answer">
      <div className="row npc-answer-head">
        <span className="npc-answer-mark" aria-hidden />
        <div className="grow">
          <TextField label={t('npcAnswerText')} value={a.text} maxLength={LIMITS.maxNpcAnswer} onChange={(text) => props.set({ ...a, text })} />
        </div>
        <Button size="sm" variant="ghost" className="btn-quiet-danger" onClick={props.remove}>
          {t('npcDelete')}
        </Button>
      </div>
      <div className="row-wrap npc-answer-tabs">
        <Button size="sm" variant={open === 'if' ? 'accent' : 'ghost'} aria-expanded={open === 'if'} onClick={() => setOpen(open === 'if' ? null : 'if')}>
          {t('npcAnswerIf')}
          {a.conditions.length > 0 && ` (${a.conditions.length})`}
        </Button>
        <Button size="sm" variant={open === 'do' ? 'accent' : 'ghost'} aria-expanded={open === 'do'} onClick={() => setOpen(open === 'do' ? null : 'do')}>
          {t('npcAnswerDo')}
          {a.actions.length > 0 && ` (${a.actions.length})`}
        </Button>
      </div>
      {open === 'if' && <ConditionsEditor conditions={a.conditions} onChange={(conditions) => props.set({ ...a, conditions })} assets={props.assets} game={props.game} obj={props.obj} />}
      {open === 'do' && <StepsEditor actions={a.actions} onChange={(actions) => props.set({ ...a, actions })} assets={props.assets} game={props.game} obj={props.obj} />}
      <div className="grid-2">
        <NextPick label={t('npcAnswerNext')} dialogue={props.dialogue} self={props.line} value={a.next} onChange={(next, made) => props.set({ ...a, next }, made)} />
        <Select<string>
          label={t('npcAnswerState')}
          value={a.toState ?? ''}
          options={[{ value: '', label: t('npcKeepState') }, ...props.brain.states.map((s) => ({ value: s.id, label: s.name }))]}
          onChange={(v) => props.set({ ...a, toState: v || null })}
        />
      </div>
    </div>
  );
}

/** One line of the NPC: what it says (and plays), and the answers under it, or its button. */
function LineCard(props: { obj: NpcObject; brain: NpcBrain; dialogue: NpcDialogue; line: NpcLine; set(l: NpcLine, made?: NpcLine): void; remove(): void; game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const { line: l, dialogue: d } = props;
  const n = d.lines.indexOf(l) + 1;
  return (
    <section className="npc-line" id={`npc-line-${l.id}`}>
      <div className="row">
        <h3 className="npc-line-title grow">{props.obj.name || t('npcLine', { n })}</h3>
        <span className="tiny muted">{t('npcLine', { n })}</span>
        {d.lines.length > 1 && (
          <Button size="sm" variant="ghost" className="btn-quiet-danger" onClick={props.remove}>
            {t('npcDelete')}
          </Button>
        )}
      </div>
      <TextField label={t('npcLineText')} value={l.text} maxLength={LIMITS.maxText} multiline onChange={(text) => props.set({ ...l, text })} />
      <EmotePick label={t('npcLineEmote')} value={l.emote} onChange={(emote) => props.set({ ...l, emote })} />
      <ImagePickField label={t('field_promptImage')} value={l.image ?? null} assets={props.assets} onChange={(image) => props.set({ ...l, image })} />
      <div className="field">
        <span className="field-label">{t('npcAnswers')}</span>
        {l.answers.map((a) => (
          <AnswerRow
            key={a.id}
            obj={props.obj}
            brain={props.brain}
            dialogue={d}
            line={l}
            answer={a}
            game={props.game}
            assets={props.assets}
            set={(next, made) =>
              props.set(
                {
                  ...l,
                  answers: l.answers.map((x) => (x.id === a.id ? next : x)),
                },
                made,
              )
            }
            remove={() =>
              props.set({
                ...l,
                answers: l.answers.filter((x) => x.id !== a.id),
              })
            }
          />
        ))}
        {l.answers.length < LIMITS.maxNpcAnswers && (
          <div>
            <Button size="sm" variant="ghost" onClick={() => props.set({ ...l, answers: [...l.answers, newAnswer('')] })}>
              + {t('npcAddAnswer')}
            </Button>
          </div>
        )}
      </div>
      {!l.answers.length && (
        <div className="grid-2">
          <TextField label={t('npcButton')} value={l.button} maxLength={LIMITS.maxNpcAnswer} placeholder={l.next ? t('talkNext') : t('talkEnd')} onChange={(button) => props.set({ ...l, button })} />
          <NextPick label={t('npcAnswerNext')} dialogue={d} self={l} value={l.next} onChange={(next, made) => props.set({ ...l, next }, made)} />
        </div>
      )}
    </section>
  );
}

/** The NPC's dialogues: one picked at a time, its lines top to bottom like a script. */
export function NpcDialogues(props: { obj: NpcObject; brain: NpcBrain; setBrain(b: NpcBrain): void; game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const { brain } = props;
  const [picked, setPicked] = useState<string | null>(brain.dialogues[0]?.id ?? null);
  const d = brain.dialogues.find((x) => x.id === picked) ?? brain.dialogues[0];
  const setDialogue = (next: NpcDialogue) =>
    props.setBrain({
      ...brain,
      dialogues: brain.dialogues.map((x) => (x.id === next.id ? next : x)),
    });
  const add = () => {
    const first = newLine();
    const made: NpcDialogue = {
      id: newId('dl_'),
      name: t('npcNewDialogue', { n: brain.dialogues.length + 1 }),
      start: first.id,
      lines: [first],
    };
    props.setBrain({ ...brain, dialogues: [...brain.dialogues, made] });
    setPicked(made.id);
  };
  /** A line changed (and maybe a new one made for it to lead to, added after it). */
  const setLine = (dlg: NpcDialogue, l: NpcLine, made?: NpcLine) => {
    const lines = dlg.lines.map((x) => (x.id === l.id ? l : x));
    if (made) lines.splice(lines.indexOf(l) + 1, 0, made);
    setDialogue({ ...dlg, lines });
    if (made) requestAnimationFrame(() => document.getElementById(`npc-line-${made.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const removeLine = (dlg: NpcDialogue, l: NpcLine) => {
    // Whatever led to it now ends the talk.
    const lines = dlg.lines
      .filter((x) => x.id !== l.id)
      .map((x) => ({
        ...x,
        next: x.next === l.id ? null : x.next,
        answers: x.answers.map((a) => (a.next === l.id ? { ...a, next: null } : a)),
      }));
    setDialogue({
      ...dlg,
      lines,
      start: dlg.start === l.id ? lines[0]!.id : dlg.start,
    });
  };

  return (
    <div className="npc-dialogues stack">
      <div className="row-wrap npc-dialogue-pick">
        {brain.dialogues.map((x) => (
          <Button key={x.id} size="sm" variant={x.id === d?.id ? 'accent' : 'default'} aria-pressed={x.id === d?.id} onClick={() => setPicked(x.id)}>
            {x.name || '...'}
          </Button>
        ))}
        {brain.dialogues.length < LIMITS.maxNpcDialogues && (
          <Button size="sm" variant="ghost" onClick={add}>
            + {t('npcAddDialogue')}
          </Button>
        )}
      </div>
      {!d ? (
        <p className="small muted npc-empty">{t('npcNoDialoguesYet')}</p>
      ) : (
        <>
          <div className="row">
            <div className="grow">
              <TextField label={t('npcDialogueName')} value={d.name} maxLength={LIMITS.maxNpcStateName} onChange={(name) => setDialogue({ ...d, name })} />
            </div>
            <Button
              size="sm"
              variant="ghost"
              className="btn-quiet-danger"
              onClick={() => {
                props.setBrain({
                  ...brain,
                  dialogues: brain.dialogues.filter((x) => x.id !== d.id),
                });
                setPicked(null);
              }}
            >
              {t('npcDeleteDialogue')}
            </Button>
          </div>
          <p className="tiny muted">{t('npcDialogueHow')}</p>
          {d.lines.map((l) => (
            <LineCard key={l.id} obj={props.obj} brain={brain} dialogue={d} line={l} game={props.game} assets={props.assets} set={(next, made) => setLine(d, next, made)} remove={() => removeLine(d, l)} />
          ))}
          {d.lines.length < LIMITS.maxNpcLines && (
            <div>
              <Button size="sm" onClick={() => setDialogue({ ...d, lines: [...d.lines, newLine()] })}>
                + {t('npcAddLine')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
