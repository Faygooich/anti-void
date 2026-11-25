import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { loadCereteelKit } from '../../tutorial/guide/cereteelSystem';
import { DRAFT_LINES } from '../../tutorial/guide/draftLines';
import type { CharacterData, EmoteId } from '../../types/character';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';
import { pop, wakeSound } from '../../tutorial/sound';
import { GuideLayer, type Guide } from './Guide';

/** His emotes, as the panel names them. */
const EMOTES: [EmoteId, string][] = [
  ['behold', 'Узрите!'],
  ['poof', 'Пуф!'],
  ['selfApplause', 'Хлопки'],
  ['beckon', 'Иди сюда'],
  ['coinFlip', 'Монетка'],
  ['crown', 'Корона'],
];

/** A short name for a plate he can stand on, for the list. */
function label(el: Element): string {
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const cls = [...el.classList].filter((c) => !c.startsWith('float') && c !== 'sketchy')[0] ?? el.tagName.toLowerCase();
  return text ? `${text.slice(0, 26)}${text.length > 26 ? '…' : ''}` : `.${cls}`;
}

/**
 * `?guide` (the local build only): Церетэл over whatever screen is open, signed in or not, with a
 * small panel to send him somewhere, make him say a line from the author's file, or play an emote.
 */
export function GuideDemo() {
  const app = useApp();
  const screen = useStore(app.screen);
  const backend = useStore(app.backend);
  const [character, setCharacter] = useState<CharacterData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [floors, setFloors] = useState<Element[]>([]);
  const [target, setTarget] = useState(0);
  const [line, setLine] = useState(0);
  const [custom, setCustom] = useState('');
  const [nick, setNick] = useState('');
  // Folded at first on a phone: the panel would cover half of it.
  const [open, setOpen] = useState(() => window.innerWidth > 600);
  const playing = useRef(false);

  useEffect(() => {
    if (screen.name === 'boot' || character) return;
    // As he looks today (the колпак on 31.12-1.01).
    loadCereteelKit(app.persistence.assets).then((k) => setCharacter(k.character), (e: unknown) => setError(String(e)));
  }, [app, screen.name, character]);

  const rescan = () => {
    if (!guide) return;
    const els = [...document.querySelectorAll('h1.title, .h2, .btn:not(.btn-ghost), .card, .card-plain, .chip, .matia-chip, .gb-preview, .world-row, .whats-new-btn, .tut-corner, .label, .segmented, .input')]
      .filter((el) => !el.closest('.guide-demo, .guide-layer') && guide.ctrl.floorOf(el));
    setFloors(els);
    setTarget((t) => Math.min(t, els.length));
  };
  useEffect(rescan, [guide, screen]);
  useEffect(() => {
    if (!guide) return;
    guide.voice = true;
    guide.ctrl.onPop = (out) => pop(out);
  }, [guide]);
  // A handle for the e2e check.
  useEffect(() => {
    if (new URLSearchParams(location.search).has('e2e')) (window as unknown as { __guide?: Guide | null }).__guide = guide;
  }, [guide]);

  const el = (): Element | null => floors[target] ?? null;
  const say = (text: string) => void guide?.say(text, { avoid: [...document.querySelectorAll('.guide-demo-avoid')] });
  const next = () => {
    const n = (line + 1) % DRAFT_LINES.length;
    setLine(n);
    say(DRAFT_LINES[n]!);
  };
  const playAll = async () => {
    if (!guide || playing.current) return;
    playing.current = true;
    for (let i = line; i < DRAFT_LINES.length && playing.current; i++) {
      setLine(i);
      await guide.say(DRAFT_LINES[i]!);
    }
    playing.current = false;
  };

  if (!character || !app.persistence) return error ? <div className="card guide-demo">{error}</div> : null;
  const who = nick || backend?.account.username || 'гость';
  return (
    <>
      <GuideLayer assets={app.persistence.assets} character={character} nick={who} onReady={setGuide} />
      <div className={`card guide-demo stack-sm ${open ? '' : 'folded'}`} onPointerDown={wakeSound}>
        <div className="row">
          <strong className="grow">Церетэл · демо</strong>
          <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>
            {open ? 'Свернуть' : 'Открыть'}
          </Button>
        </div>
        {open && guide && (
          <>
            <div className="row-wrap">
              <Button size="sm" onClick={() => void guide.ctrl.appearOn(el(), 0.5)}>
                Появись
              </Button>
              <Button size="sm" onClick={() => void guide.ctrl.vanish()}>
                Исчезни
              </Button>
            </div>
            <label className="field">
              <span>Куда ({floors.length})</span>
              <select className="input" value={target} onChange={(e) => setTarget(Number(e.target.value))} onFocus={rescan}>
                {floors.map((f, i) => (
                  <option key={i} value={i}>
                    {label(f)}
                  </option>
                ))}
                <option value={floors.length}>низ экрана</option>
              </select>
            </label>
            <div className="row-wrap">
              <Button size="sm" variant="primary" onClick={() => void guide.ctrl.goTo(el(), 0.5)}>
                Иди
              </Button>
              <Button size="sm" onClick={() => void guide.ctrl.goTo(el(), 0.1)}>
                К левому краю
              </Button>
              <Button size="sm" onClick={() => void guide.ctrl.goTo(el(), 0.9)}>
                К правому
              </Button>
              <Button size="sm" onClick={() => guide.ctrl.placeOn(el(), 0.5)}>
                Сразу туда
              </Button>
            </div>
            <label className="field">
              <span>Реплика из txt</span>
              <select className="input" value={line} onChange={(e) => setLine(Number(e.target.value))}>
                {DRAFT_LINES.map((l, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {l.slice(0, 48)}
                  </option>
                ))}
              </select>
            </label>
            <div className="row-wrap">
              <Button size="sm" variant="primary" onClick={() => say(DRAFT_LINES[line]!)}>
                Скажи
              </Button>
              <Button size="sm" onClick={next}>
                Следующую
              </Button>
              <Button size="sm" onClick={() => void playAll()}>
                Все подряд
              </Button>
              <Button size="sm" variant="ghost" onClick={() => {
                playing.current = false;
                guide.hush();
              }}>
                Тихо
              </Button>
            </div>
            <div className="row">
              <input className="input grow" placeholder="Свой текст" value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && custom && say(custom)} />
              <Button size="sm" disabled={!custom} onClick={() => say(custom)}>
                Скажи
              </Button>
            </div>
            <input className="input" placeholder={`@ник в репликах: ${who}`} value={nick} onChange={(e) => setNick(e.target.value)} />
            <div className="row-wrap">
              {EMOTES.map(([id, name]) => (
                <Button key={id} size="sm" variant="ghost" onClick={() => guide.ctrl.emote(id)}>
                  {name}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
