import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { startTutorial } from '../../tutorial/startTutorial';
import { setTutorialState, showsCircle, tutorialState, type TutorialState } from '../../tutorial/tutorialState';
import { useStore } from '../hooks';
import { prefersReducedMotion } from '../motion/spring';
import { Button } from '../primitives/controls';
import { penStroke } from '../sketch/handDrawn';
import { CapIcon } from './CapIcon';
import './tutorial.css';

/** «Нет»: the card goes straight into the circle, this long (the author's pick). */
const FLY_MS = 350;
/** «Да»: the card floats out like any window. */
const LEAVE_MS = 320;
/** The circle's size, px; folded it is a circle this wide, open a pill this tall. */
const D = 37;

/**
 * The circle's pen line in three pieces, so it can grow into a pill without being drawn anew: the
 * two round ends stay as they are and ride with the sides, only the straight lines between them
 * stretch (a straight line stretched is still a straight line).
 */
function ringPaths(): { left: string; mid: string; right: string } {
  const r = D / 2 - 0.6;
  const half = (from: number, cx: number) => {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 12; i++) {
      const a = from + (Math.PI * i) / 12;
      pts.push([cx + r * Math.cos(a), D / 2 + r * Math.sin(a)]);
    }
    return pts;
  };
  return {
    // bottom → round the left → top, and top → round the right → bottom
    left: penStroke(half(Math.PI / 2, D / 2), 'tut-left').replace(/^M[^QL]*/, `M${D / 2} ${D / 2 + r}`),
    mid: `${penStroke([[0, D / 2 - r], [100, D / 2 - r]], 'tut-top')}${penStroke([[0, D / 2 + r], [100, D / 2 + r]], 'tut-bottom')}`,
    right: penStroke(half(-Math.PI / 2, 0), 'tut-right').replace(/^M[^QL]*/, `M0 ${D / 2 - r}`),
  };
}

type Invite = 'open' | 'flying' | 'leaving' | null;

/**
 * The tutorial's corner of the home screen: the one-time invitation «Показать туториал?» and, once
 * it is answered and until the tutorial is gone through, a circle with Церетэл's cap (drawn after the site's icon)
 * in the top-left corner that asks again. «Нет» sends the card flying into that circle; under the
 * pointer the circle grows into a pill «Туториал».
 */
export function TutorialCorner(props: { accountId: string }) {
  const app = useApp();
  const { t } = useI18n();
  const dialog = useStore(app.dialog);
  const [state, setState] = useState<TutorialState | null>(() => tutorialState(props.accountId));
  const [invite, setInvite] = useState<Invite>(() => (state === null ? 'open' : null));
  const card = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const corner = useRef<HTMLButtonElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const ring = useMemo(ringPaths, []);
  // How wide the pill opens: the circle plus the word «Туториал» (measured, it changes with the language).
  const [openW, setOpenW] = useState(D + 80);

  const answer = (next: TutorialState) => {
    setTutorialState(props.accountId, next);
    setState(next);
  };
  const no = () => {
    if (invite !== 'open') return;
    answer('declined');
    setInvite('flying');
  };
  const yes = () => {
    if (invite !== 'open') return;
    setInvite('leaving');
    startTutorial(app, props.accountId);
    setState('started');
  };

  // The flight: measured once both the card and the circle it lands in are on the page.
  useLayoutEffect(() => {
    if (invite !== 'flying') return;
    const from = card.current;
    const to = corner.current;
    const done = () => setInvite(null);
    if (!from || !to) return done();
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    if (prefersReducedMotion()) {
      backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, fill: 'forwards' });
      to.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
      const t = setTimeout(done, 150);
      return () => clearTimeout(t);
    }
    const dx = b.left + b.width / 2 - (a.left + a.width / 2);
    const dy = b.top + b.height / 2 - (a.top + a.height / 2);
    const ease = 'cubic-bezier(0.4, 0, 0.2, 1)';
    const flight = from.animate(
      [
        { transform: 'none', opacity: 1 },
        { opacity: 1, offset: 0.75 },
        // One scale for both sides: the card stays a card (its round corners and pen line), only small.
        { transform: `translate(${dx}px, ${dy}px) scale(${b.height / a.height})`, opacity: 0 },
      ],
      { duration: FLY_MS, easing: ease, fill: 'forwards' },
    );
    from.querySelector('.dialog-body')?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0, offset: 0.75 }, { opacity: 0 }], { duration: FLY_MS, fill: 'forwards' });
    // Only the paper goes, not its opacity: the card inside it has to stay solid while it flies.
    backdrop.current?.animate([{}, { backgroundColor: 'transparent' }], { duration: FLY_MS, easing: 'ease-out', fill: 'forwards' });
    to.animate([{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 0, transform: 'scale(0.6)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: FLY_MS, easing: 'ease-out' });
    // On the animation's own clock, not a timer: a paused flight (e2e frames) waits with it.
    let live = true;
    flight.finished.then(() => live && done(), () => undefined);
    return () => {
      live = false;
    };
  }, [invite]);

  useEffect(() => {
    if (invite !== 'leaving') return;
    const t = setTimeout(() => setInvite(null), LEAVE_MS);
    return () => clearTimeout(t);
  }, [invite]);

  useEffect(() => {
    if (invite !== 'open' || dialog) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && no();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  });

  useLayoutEffect(() => {
    if (label.current) setOpenW(D + label.current.scrollWidth + 15);
  }, [t, invite, state]);

  // While the invitation flies, the circle is already there (invisible) to be flown into.
  const circle = showsCircle(state) && invite !== 'open' && invite !== 'leaving';
  return (
    <>
      {circle && (
        <button ref={corner} type="button" className={`tut-corner ${invite === 'flying' ? '' : 'float-in'}`} style={{ '--tut-open': `${openW}px` } as CSSProperties} aria-label={t('tutorial')} onClick={() => setInvite('open')}>
          <span className="tut-ring" aria-hidden>
            <svg className="tut-ring-l" viewBox={`0 0 ${D / 2} ${D}`}>
              <path d={ring.left} />
            </svg>
            <svg className="tut-ring-m" viewBox={`0 0 100 ${D}`} preserveAspectRatio="none">
              <path d={ring.mid} vectorEffect="non-scaling-stroke" />
            </svg>
            <svg className="tut-ring-r" viewBox={`0 0 ${D / 2} ${D}`}>
              <path d={ring.right} />
            </svg>
          </span>
          <span className="tut-cap">
            <CapIcon width={27} />
          </span>
          <span className="tut-label-box">
            <span ref={label} className="tut-label">
              {t('tutorial')}
            </span>
          </span>
        </button>
      )}
      {invite &&
        !dialog &&
        createPortal(
          <div ref={backdrop} className="dialog-backdrop tut-invite-backdrop" style={invite === 'leaving' ? { opacity: 0, transition: 'opacity var(--dur-soft) var(--ease-soft)' } : undefined} onMouseDown={(e) => e.target === e.currentTarget && no()}>
            <div ref={card} className={`card dialog tut-invite ${invite === 'leaving' ? 'float-out' : 'float-in'}`} role="dialog" aria-modal="true" aria-label={t('tutorialAsk')}>
              <div className="dialog-body stack">
                <h2 className="h2">{t('tutorialAsk')}</h2>
                <div className="row-wrap tut-invite-buttons">
                  <Button variant="primary" autoFocus onClick={yes}>
                    {t('yes')}
                  </Button>
                  <Button onClick={no}>{t('tutorialNo')}</Button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
