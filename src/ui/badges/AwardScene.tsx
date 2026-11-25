import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { badgeDesc, badgeName, type BadgeView } from '../../model/badges';
import type { AssetStore } from '../../storage/AssetStore';
import { useStore } from '../hooks';
import { openGroupPhoto } from '../photo/photoStore';
import { awardOrigins, awardQueue, awardThenPhoto, isPreview, takeAward } from './awards';
import { Pin } from './Pin';

/** How long the own profile may take to open and show the badge's slot before the pin just fades. */
const LAND_WAIT_MS = 4000;

/**
 * Plays new badges' award scenes one by one: the pin grows in, turns twice; a click opens the own
 * profile and the pin flies onto its plate (the next badge waits until it has landed).
 */
export function AwardHost() {
  const app = useApp();
  const { lang, t } = useI18n();
  const queue = useStore(awardQueue);
  const screen = useStore(app.screen);
  const [flight, setFlight] = useState<{ badge: BadgeView; from: DOMRect; size: number } | null>(null);
  const badge = flight ? undefined : queue.find((b) => b.data.scene === 'room' || screen.name === 'home');
  const stage = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const assets = app.persistence?.assets ?? null;
  // The scene starts once its picture is here, so it never turns with an empty or stand-in face.
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => {
    if (!badge) return;
    const want = [badge.data.image, badge.data.backImage].filter((x): x is string => !!x);
    if (!want.length || !assets) return setReady(badge.id);
    let alive = true;
    void assets
      .ensure(want)
      .catch(() => undefined)
      .then(() => Promise.all(want.map((id) => assets.url(id))))
      .then(() => alive && setReady(badge.id));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per badge, not per queue change
  }, [badge?.id, assets]);
  useEffect(() => {
    if (!badge || ready !== badge.id) return;
    const pin = stage.current?.querySelector<HTMLElement>('.bpin-tilt');
    const origin = awardOrigins.get(badge.id);
    awardOrigins.delete(badge.id);
    const box = stage.current?.getBoundingClientRect();
    if (origin && box) {
      // Out of the New Year gift: from the box on the screen, up in an arc to the middle.
      const dx = origin.x - (box.left + box.width / 2);
      const dy = origin.y - (box.top + box.height / 2);
      stage.current?.animate(
        [
          { opacity: 0.9, transform: `translate(${dx}px, ${dy}px) scale(0.12)`, easing: 'cubic-bezier(.3,.7,.4,1)' },
          { opacity: 1, transform: `translate(${dx * 0.45}px, ${Math.min(dy * 0.45, 0) - 90}px) scale(0.6)`, offset: 0.45, easing: 'cubic-bezier(.4,0,.3,1)' },
          { transform: 'translateY(-10px) scale(1.12)', offset: 0.78, easing: 'ease-in-out' },
          { transform: 'translateY(0) scale(1)' },
        ],
        { duration: 1200 },
      );
    } else {
      // It flies out from the depth with a spring...
      stage.current?.animate(
        [
          { opacity: 0, transform: 'translateY(40px) scale(0.15)', easing: 'cubic-bezier(.2,.9,.25,1)' },
          { opacity: 1, transform: 'translateY(-10px) scale(1.14)', offset: 0.45, easing: 'cubic-bezier(.4,0,.3,1)' },
          { transform: 'translateY(3px) scale(0.96)', offset: 0.72, easing: 'ease-in-out' },
          { transform: 'translateY(0) scale(1)' },
        ],
        { duration: 900 },
      );
    }
    // ...spinning hard at once and slowing down, overshooting face-on and rocking to rest.
    pin?.animate(
      [
        { transform: 'rotateZ(-14deg) rotateX(18deg) rotateY(0deg)', easing: 'cubic-bezier(.12,.82,.28,1)' },
        { transform: 'rotateZ(4deg) rotateX(-10deg) rotateY(752deg)', offset: 0.62, easing: 'cubic-bezier(.45,0,.4,1)' },
        { transform: 'rotateZ(-2deg) rotateX(6deg) rotateY(708deg)', offset: 0.8, easing: 'cubic-bezier(.45,0,.4,1)' },
        { transform: 'rotateZ(1deg) rotateX(-2deg) rotateY(724deg)', offset: 0.92, easing: 'ease-in-out' },
        { transform: 'rotateZ(0deg) rotateX(0deg) rotateY(720deg)' },
      ],
      { duration: 1900, delay: 80 },
    );
    text.current?.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: 1500, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
    text.current?.querySelector('.baward-tap')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, delay: 2300, fill: 'forwards' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the scene plays once its picture is ready
  }, [ready]);
  if (flight)
    return (
      <AwardFlight
        {...flight}
        assets={assets}
        onLanded={() => {
          // The New Year badge: hung on the plate, straight on to the group photo (the author, 2026-11-25).
          if (awardThenPhoto.delete(flight.badge.id)) openGroupPhoto();
          setFlight(null);
        }}
      />
    );
  if (!badge || ready !== badge.id) return null;
  const done = () => {
    if (isPreview(badge.id)) return takeAward(badge.id);
    const pin = stage.current?.querySelector<HTMLElement>('.bpin');
    if (pin) setFlight({ badge, from: pin.getBoundingClientRect(), size: pin.offsetWidth });
    takeAward(badge.id);
    const backend = app.backend.get() as { badgeSeen?: (id: string) => Promise<void>; account: { username: string } } | null;
    void backend?.badgeSeen?.(badge.id);
    const me = backend?.account.username;
    if (me) app.openProfile(me);
  };
  return (
    <div className="baward" onClick={done}>
      <div className="baward-in">
        <div className="baward-stage" ref={stage}>
          <Pin data={badge.data} assets={app.persistence?.assets ?? null} size={Math.min(230, Math.round(window.innerWidth * 0.6))} big />
        </div>
        <div ref={text} style={{ opacity: 0, display: 'grid', gap: 8 }}>
          <div className="baward-title" style={{ opacity: 1 }}>{badgeName(badge.data, lang)}</div>
          <p className="baward-desc" style={{ opacity: 1 }}>{badgeDesc(badge.data, lang)}</p>
          {badge.note && <p className="baward-note">{badge.note}</p>}
          {/* Plain words here: a tap anywhere hangs the badge, the link is on its card. */}
          {badge.data.artist && <span className="baward-artist">{t('badgeArtistBy')} @{badge.data.artist}</span>}
          {!isPreview(badge.id) && <span className="baward-tap">{t('badgeAwardTap')}</span>}
        </div>
      </div>
    </div>
  );
}

/** The next click anywhere (once) opens «Групповое Фото» instead of what it would do. */

/**
 * The pin from the scene flies onto its slot on the plate once the own profile shows it (hidden
 * there until it lands), and is stuck in with a little wobble. No slot (the plate is full, the
 * badge went to the collection): it fades where it is.
 */
function AwardFlight(props: { badge: BadgeView; from: DOMRect; size: number; assets: AssetStore | null; onLanded(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const landed = useRef(props.onLanded);
  landed.current = props.onLanded;
  useEffect(() => {
    const flyer = ref.current;
    if (!flyer) return;
    const t0 = performance.now();
    let raf = 0;
    let slot: HTMLElement | null = null;
    const finish = () => {
      if (slot) {
        slot.style.visibility = '';
        slot.dataset.stab = '';
        setTimeout(() => slot && delete slot.dataset.stab, 600);
      }
      landed.current();
    };
    const seek = () => {
      slot = document.querySelector<HTMLElement>(`[data-badge-pin="${CSS.escape(props.badge.id)}"]`);
      const r = slot?.getBoundingClientRect();
      if (!slot || !r || !r.width) {
        if (performance.now() - t0 < LAND_WAIT_MS) raf = requestAnimationFrame(seek);
        else flyer.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.6)' }], { duration: 350, fill: 'forwards' }).onfinish = finish;
        return;
      }
      // The badges block may stand low in the profile: bring its slot into sight first.
      slot.scrollIntoView({ block: 'center', behavior: 'instant' });
      // Let the profile settle in (it floats in), then fly.
      slot.style.visibility = 'hidden';
      setTimeout(() => {
        const to = slot!.getBoundingClientRect();
        const dx = to.left + to.width / 2 - (props.from.left + props.from.width / 2);
        const dy = to.top + to.height / 2 - (props.from.top + props.from.height / 2);
        const k = to.width / props.from.width;
        const turn = getComputedStyle(slot!).rotate;
        flyer.animate(
          [
            { transform: 'translate(0, 0) scale(1) rotate(0deg)', easing: 'cubic-bezier(.5,0,.6,.4)' },
            { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 60}px) scale(${(1 + k) / 2 + 0.1}) rotate(-12deg)`, offset: 0.45, easing: 'cubic-bezier(.3,.6,.4,1)' },
            { transform: `translate(${dx}px, ${dy}px) scale(${k}) rotate(${turn === 'none' ? '0deg' : turn})` },
          ],
          { duration: 700, fill: 'forwards' },
        ).onfinish = () => {
          flyer.style.visibility = 'hidden';
          finish();
        };
      }, 350);
    };
    raf = requestAnimationFrame(seek);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one flight per mount
  }, []);
  const { from } = props;
  return (
    <div ref={ref} className="baward-flyer" style={{ left: from.left, top: from.top, width: from.width, height: from.height }}>
      <Pin data={props.badge.data} assets={props.assets} size={props.size} big still />
    </div>
  );
}
