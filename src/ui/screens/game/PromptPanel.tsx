import { useEffect, useRef, useState } from 'react';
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

function ButtonImage(props: { assets: AssetStore; id: string | null }) {
  const url = useAssetUrl(props.assets, props.id);
  return url ? <img className="prompt-image" src={url} alt="" /> : null;
}

/** The player's own Матия's face (as in the guestbook, without the tile), for the pointer at the chosen line. */
function usePortrait(character: CharacterData, assets: AssetStore): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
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
const BACK = ['Escape'];

/**
 * A rule's menu or question: a card at the bottom of the screen in the interface's own look. The
 * chosen line carries the player's Матия's little face; arrows pick, Enter takes, Esc closes.
 * While it is open the Матия stands still and the keys belong to the card.
 */
export function PromptPanel(props: { client: RoomClient; assets: AssetStore; character: CharacterData }) {
  const prompt = useStore(props.client.prompt);
  const face = usePortrait(props.character, props.assets);
  if (!prompt) return null;
  return <PromptCard key={prompt.id} prompt={prompt} client={props.client} assets={props.assets} face={face} initial={props.character.name.slice(0, 1).toUpperCase()} />;
}

function PromptCard(props: { prompt: PromptView; client: RoomClient; assets: AssetStore; face: string | null; initial: string }) {
  const { t } = useI18n();
  const { prompt, client } = props;
  const [pick, setPick] = useState(0);
  const [answer, setAnswer] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const buttons = prompt.kind === 'menu' ? prompt.buttons : [];
  const cols = buttons.length > 3 ? 2 : 1;

  const close = () => client.answerPrompt(prompt.id, {});
  const choose = (i: number) => client.answerPrompt(prompt.id, { choice: i });
  const send = () => answer.trim() && client.answerPrompt(prompt.id, { text: answer });

  const latest = useRef({ pick, choose, close });
  latest.current = { pick, choose, close };

  // The card takes the keys before the game sees them (no walking, no E on the counter behind it).
  useEffect(() => {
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
  }, [prompt.kind, buttons.length, cols]);

  useEffect(() => {
    if (prompt.kind === 'ask') field.current?.focus();
  }, [prompt.kind]);

  const title = prompt.kind === 'menu' ? prompt.title : '';
  const face = (
    <span className="prompt-face" aria-hidden>
      {props.face ? <img src={props.face} alt="" /> : props.initial}
    </span>
  );

  return (
    <div className="prompt-wrap">
      <div className="prompt-card card float-in" role="dialog" aria-label={title || prompt.text}>
        <div className="row prompt-head">
          {title ? <h2 className="h2 grow prompt-title">{title}</h2> : <span className="grow" />}
          <Button variant="ghost" className="btn-icon" aria-label={t('close')} title={t('close')} onClick={close}>
            <Icon name="close" />
          </Button>
        </div>
        {prompt.text && <p className="prompt-text">{prompt.text}</p>}
        {prompt.kind === 'menu' && (
          <div className="prompt-choices" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
            {buttons.map((b, i) => (
              <button key={i} type="button" className="prompt-choice" data-picked={i === pick || undefined} onPointerEnter={() => setPick(i)} onClick={() => choose(i)}>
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
            className="prompt-ask"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <span className="prompt-pointer">{face}</span>
            <input ref={field} className="input grow" value={answer} maxLength={LIMITS.maxAnswer} placeholder={t('askPlaceholder')} onChange={(e) => setAnswer(e.target.value)} />
            <Button type="submit" variant="primary" disabled={!answer.trim()}>
              {t('askSend')}
            </Button>
          </form>
        )}
        <span className="tiny muted prompt-keys">{t(prompt.kind === 'menu' ? 'menuKeys' : 'askKeys')}</span>
      </div>
    </div>
  );
}
