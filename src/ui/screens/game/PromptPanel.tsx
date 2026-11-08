import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useAssetUrl } from '../../../editor/useAssetUrl';
import { useI18n } from '../../../i18n';
import { LIMITS } from '../../../model/schemas';
import type { PromptView } from '../../../network/protocol';
import type { RoomClient } from '../../../network/RoomClient';
import type { AssetStore } from '../../../storage/AssetStore';
import type { CharacterData } from '../../../types/character';
import { renderPortrait } from '../../guestbook/portrait';
import { useStore } from '../../hooks';
import { Icon } from '../../icons';
import { Button } from '../../primitives/controls';
import { useLookTheme } from '../../looks/LookTheme';

function ButtonImage(props: { assets: AssetStore; id: string | null }) {
  const url = useAssetUrl(props.assets, props.id);
  return url ? <img className="prompt-image" src={url} alt="" /> : null;
}

/** The step's (or the line's) picture standing over the card, as in a visual novel: it goes with the card. */
function PromptPicture(props: { assets: AssetStore; id: string; fit: PictureFit }) {
  const url = useAssetUrl(props.assets, props.id);
  const { size, offsetX, offsetY } = props.fit;
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [view, setView] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    if (size === undefined) return;
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [size]);
  if (!url) return null;
  const style: CSSProperties = {};
  // `size` percent of the picture's own size, never past the window; without it the picture fits the card's space.
  if (size !== undefined && natural) {
    const k = Math.min(size / 100, (view.w * 0.9) / natural.w, (view.h * 0.9) / natural.h);
    Object.assign(style, { width: Math.max(1, Math.round(natural.w * k)), height: Math.max(1, Math.round(natural.h * k)), maxWidth: 'none', maxHeight: 'none' });
  } else if (size !== undefined) style.visibility = 'hidden';
  // The offset is a percent of the window from where the picture stands.
  if (offsetX || offsetY) style.translate = `${Math.round(((offsetX ?? 0) * view.w) / 100)}px ${Math.round(((offsetY ?? 0) * view.h) / 100)}px`;
  return <img className="prompt-picture float-in" src={url} alt="" draggable={false} style={style} onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />;
}

/** How a menu's picture is sized and moved (`size` unset: it fits the space over the card). */
interface PictureFit {
  size?: number;
  offsetX?: number;
  offsetY?: number;
}
function fitOf(prompt: PromptView): PictureFit {
  return prompt.kind === 'menu' ? { size: prompt.imageSize, offsetX: prompt.imageOffsetX, offsetY: prompt.imageOffsetY } : {};
}

/** The player's own Матия's face (as in the guestbook, without the tile), for the pointer at the chosen line. */
function usePortrait(character: CharacterData | null, assets: AssetStore): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    if (!character) return;
    void renderPortrait(character, assets).then((blob) => {
      if (!alive) return;
      made = blob ? URL.createObjectURL(blob) : null;
      setUrl(made);
    });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [character, assets]);
  return url;
}

const NEXT = ['Enter', 'NumpadEnter', 'KeyE', 'Space'];
/** Letters per second an NPC's line is typed out at. */
const TYPE_RATE = 40;

/** `text` typed out letter by letter from when it changes; `all()` shows the rest at once. */
function useTyped(text: string, on: boolean): { shown: string; done: boolean; all(): void } {
  const [count, setCount] = useState(on ? 0 : text.length);
  const frame = useRef(0);
  useEffect(() => {
    if (!on) return setCount(text.length);
    setCount(0);
    const start = performance.now();
    const tick = () => {
      const n = Math.min(text.length, Math.floor(((performance.now() - start) / 1000) * TYPE_RATE));
      setCount(n);
      if (n < text.length) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [text, on]);
  const all = () => {
    cancelAnimationFrame(frame.current);
    setCount(text.length);
  };
  return { shown: text.slice(0, count), done: count >= text.length, all };
}
const BACK = ['Escape'];
/** How long the picture waits after an answer for the next window (it may carry the same picture). */
const PICTURE_HOLD = 700;

/**
 * A rule's menu or question: a card at the bottom of the screen in the interface's own look. The
 * chosen line carries the player's Матия's little face; arrows pick, Enter takes, Esc closes.
 * While it is open the Матия stands still and the keys belong to the card.
 */
export function PromptPanel(props: { client: RoomClient; assets: AssetStore; character: CharacterData }) {
  const prompt = useStore(props.client.prompt);
  const face = usePortrait(props.character, props.assets);
  // An answer may open another window with the same picture: it stays put a moment instead of blinking.
  // `room`: the closed card's height, kept empty under it so the picture does not drop meanwhile.
  const [held, setHeld] = useState<{ image: string; fit: PictureFit; room: number } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (prompt) return setHeld(null);
    if (!held) return;
    const timer = setTimeout(() => setHeld(null), PICTURE_HOLD);
    return () => clearTimeout(timer);
  }, [prompt, held]);
  const picture = prompt ? (prompt.image ?? null) : (held?.image ?? null);
  if (!prompt && !picture) return null;
  return (
    <div className="prompt-wrap" ref={wrap}>
      {picture && <PromptPicture key={picture} assets={props.assets} id={picture} fit={prompt ? fitOf(prompt) : (held?.fit ?? {})} />}
      {!prompt && held && <div style={{ height: held.room }} />}
      {prompt && (
        <PromptCard
          key={prompt.kind === 'menu' && prompt.talk ? 'talk' : prompt.id}
          prompt={prompt}
          assets={props.assets}
          face={face}
          initial={props.character.name.slice(0, 1).toUpperCase()}
          onAnswer={(answer) => {
            // Esc closes it with the window; a button or a typed answer keeps it for what comes next.
            if (prompt.image && (answer.choice !== undefined || answer.text !== undefined)) {
              const card = wrap.current?.querySelector<HTMLElement>('.prompt-card');
              setHeld({ image: prompt.image, fit: fitOf(prompt), room: card?.offsetHeight ?? 0 });
            }
            props.client.answerPrompt(prompt.id, answer);
          }}
        />
      )}
    </div>
  );
}

/** A menu as it looks with this look, for the window that sets it up: nothing it does goes anywhere. */
export function PromptPreview(props: { prompt: PromptView; assets: AssetStore; character: CharacterData | null }) {
  const face = usePortrait(props.character, props.assets);
  return <PromptCard prompt={props.prompt} assets={props.assets} face={face} initial={props.character?.name.slice(0, 1).toUpperCase() ?? 'М'} onAnswer={() => undefined} preview />;
}

function PromptCard(props: { prompt: PromptView; assets: AssetStore; face: string | null; initial: string; onAnswer(answer: { choice?: number; text?: string }): void; preview?: boolean }) {
  const { t } = useI18n();
  const { prompt, preview } = props;
  const [pick, setPick] = useState(0);
  const [answer, setAnswer] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const theme = useLookTheme(prompt.look, props.assets);
  const talk = prompt.kind === 'menu' && !!prompt.talk;
  const more = prompt.kind === 'menu' ? prompt.more : undefined;
  // A line's own words on its button, else «Дальше» / «Пока».
  const buttons = prompt.kind === 'menu' ? prompt.buttons.map((b) => (more && !b.label ? { ...b, label: t(more === 'next' ? 'talkNext' : 'talkEnd') } : b)) : [];
  const cols = buttons.length > 3 ? 2 : 1;
  const typed = useTyped(prompt.text, talk && !preview);
  // A new line: the pointer goes back to its first answer.
  useEffect(() => setPick(0), [prompt.id]);

  const close = () => props.onAnswer({});
  // While the line is still being typed, the first press shows it whole.
  const choose = (i: number) => (typed.done ? props.onAnswer({ choice: i }) : typed.all());
  const send = () => answer.trim() && props.onAnswer({ text: answer });

  const latest = useRef({ pick, choose, close });
  latest.current = { pick, choose, close };

  // The card takes the keys before the game sees them (no walking, no E on the counter behind it).
  useEffect(() => {
    if (preview) return;
    const onKey = (e: KeyboardEvent) => {
      const { pick, choose, close } = latest.current;
      if (BACK.includes(e.code)) {
        e.preventDefault();
        e.stopPropagation();
        return close();
      }
      if (e.target === field.current || prompt.kind !== 'menu') return;
      const move = (d: number) => setPick((p) => Math.min(buttons.length - 1, Math.max(0, p + d)));
      let used = true;
      if (e.code === 'ArrowUp' || e.code === 'KeyW') move(-cols);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') move(cols);
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') move(-1);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') move(1);
      else if (NEXT.includes(e.code)) {
        if (!e.repeat) choose(pick);
      } else used = false;
      if (used) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [prompt.kind, buttons.length, cols, preview]);

  useEffect(() => {
    if (prompt.kind === 'ask' && !preview) field.current?.focus();
  }, [prompt.kind, preview]);

  const title = prompt.kind === 'menu' ? prompt.title : '';
  const face = (
    <span className="prompt-face" aria-hidden>
      {props.face ? <img src={props.face} alt="" /> : props.initial}
    </span>
  );
  // With a look the window is one of its panels, as a profile's block is, and so are the buttons and the answer field.
  const plate = theme ? ' lt-panel' : '';

  return (
    // A new element when the look comes or goes: the drawn outline of the plain card must not stay on a panel.
    <div key={theme ? 'look' : 'plain'} {...theme?.root} className={`prompt-card${theme ? ` ${theme.root.className}${plate}` : ' card'}${preview ? '' : ' float-in'}`} role="dialog" aria-label={title || prompt.text}>
      <div className="row prompt-head">
        {title ? <h2 className="h2 grow prompt-title">{title}</h2> : <span className="grow" />}
        <Button variant="ghost" className="btn-icon" aria-label={t('close')} title={t('close')} onClick={close}>
          <Icon name="close" />
        </Button>
      </div>
      {prompt.text && (
        <p className="prompt-text" data-typing={!typed.done || undefined} onClick={talk ? typed.all : undefined}>
          {typed.shown}
          {/* The rest keeps its place, so the card does not grow as the letters come. */}
          {!typed.done && <span className="prompt-text-rest" aria-hidden>{prompt.text.slice(typed.shown.length)}</span>}
        </p>
      )}
      {prompt.kind === 'menu' && (
        <div className="prompt-choices" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
          {buttons.map((b, i) => (
            <button key={i} type="button" className={`prompt-choice${plate}`} data-picked={i === pick || undefined} onPointerEnter={() => setPick(i)} onClick={() => choose(i)}>
              <span className="prompt-pointer">{i === pick && face}</span>
              <ButtonImage assets={props.assets} id={b.image} />
              <span className="prompt-label">{b.label}</span>
              {b.price && <span className="prompt-price">{b.price}</span>}
            </button>
          ))}
        </div>
      )}
      {prompt.kind === 'ask' && (
        <form
          className={`prompt-ask${plate}`}
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <span className="prompt-pointer">{face}</span>
          <input
            ref={field}
            className="input grow"
            style={prompt.look?.answerColor ? ({ '--wl-answer': prompt.look.answerColor } as CSSProperties) : undefined}
            value={answer}
            maxLength={LIMITS.maxAnswer}
            placeholder={t('askPlaceholder')}
            aria-label={t('askPlaceholder')}
            onChange={(e) => setAnswer(e.target.value)}
          />
          <Button type="submit" variant="primary" disabled={!answer.trim()}>
            {t('askSend')}
          </Button>
        </form>
      )}
      <span className="tiny muted prompt-keys">{t(prompt.kind === 'menu' ? 'menuKeys' : 'askKeys')}</span>
    </div>
  );
}
