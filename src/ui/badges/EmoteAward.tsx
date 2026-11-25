import { useEffect, useRef } from 'react';
import { popperArtUrl } from '../../game/character/popper/popperArt';
import kolpakUrl from '../../content/season/kolpak/player.png?url';
import { useI18n } from '../../i18n';
import { EMOTE_NAMES } from '../../model/emotes';
import { Store } from '../../utils/emitter';
import { useStore } from '../hooks';

/**
 * A thing won in a New Year gift: its picture flies out of the box, spins in the middle of the screen
 * like a badge, its name under it; a click and it flies to where it belongs (the author, 2026-11-25).
 * The second gift's emote «Хлопушка» goes into the «Эмоции» button; the first gift's колпак
 * (model/kolpak.ts) onto the player's Матия, and is worn from the moment it lands.
 */
export interface EmoteAwardShow {
  /** An emote id, or 'kolpak'. */
  emote: string;
  /** Where on the screen the box is. */
  from: { x: number; y: number };
  /** Where it flies on the click and how wide it is there (the Матия's head); absent = the «Эмоции» button. */
  to?: () => { x: number; y: number; w: number; flip?: boolean } | null;
  /** Once it is there (the колпак goes on); the picture waits for it before it is gone. */
  landed?: () => Promise<void>;
}
export const emoteAward = new Store<EmoteAwardShow | null>(null);

/** The things that have a picture of their own for this scene. */
const ART: Record<string, () => string> = { popper: () => popperArtUrl('popper'), kolpak: () => kolpakUrl };

/** The title, when it isn't the emote's name with «!!» (the author's words, 2026-11-25). */
const TITLE: Record<string, { ru: string; en: string }> = { kolpak: { ru: 'Колпак', en: 'Santa hat' } };

/** The line under the title, as a badge's description (the author's words, 2026-11-25). */
const DESC: Record<string, { ru: string; en: string }> = {
  popper: { ru: 'С новым годом?', en: 'Happy New Year?' },
  kolpak: { ru: 'колпак... колпак... колпак...', en: 'hat... hat... hat...' },
};

/** The picture rests turned this many degrees to the right (clockwise): the popper leans, the колпак sits straight. */
const TILTS: Record<string, number> = { popper: 30 };

export function awardEmote(emote: string, from: { x: number; y: number }, opts: Pick<EmoteAwardShow, 'to' | 'landed'> = {}): void {
  if (ART[emote]) emoteAward.set({ emote, from, ...opts });
}

export function EmoteAwardHost() {
  const { lang } = useI18n();
  const award = useStore(emoteAward);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const spin = useRef<HTMLImageElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);

  const TILT = award ? (TILTS[award.emote] ?? 0) : 0;

  useEffect(() => {
    if (!award) return;
    const TILT = TILTS[award.emote] ?? 0;
    leaving.current = false;
    const box = stage.current?.getBoundingClientRect();
    if (box) {
      // Out of the gift: from the box on the screen, up in an arc to the middle (as the 2027 badge).
      const dx = award.from.x - (box.left + box.width / 2);
      const dy = award.from.y - (box.top + box.height / 2);
      stage.current!.animate(
        [
          { opacity: 0.9, transform: `translate(${dx}px, ${dy}px) scale(0.12)`, easing: 'cubic-bezier(.3,.7,.4,1)' },
          { opacity: 1, transform: `translate(${dx * 0.45}px, ${Math.min(dy * 0.45, 0) - 90}px) scale(0.6)`, offset: 0.45, easing: 'cubic-bezier(.4,0,.3,1)' },
          { transform: 'translateY(-10px) scale(1.12)', offset: 0.78, easing: 'ease-in-out' },
          { transform: 'translateY(0) scale(1)' },
        ],
        { duration: 1200 },
      );
    }
    // The badge's spin: hard at once, slowing down, overshooting face-on and rocking to rest, leaning
    // 30° to the right (the author, 2026-11-25).
    spin.current?.animate(
      [
        { transform: `rotateZ(${TILT - 14}deg) rotateX(18deg) rotateY(0deg)`, easing: 'cubic-bezier(.12,.82,.28,1)' },
        { transform: `rotateZ(${TILT + 4}deg) rotateX(-10deg) rotateY(752deg)`, offset: 0.62, easing: 'cubic-bezier(.45,0,.4,1)' },
        { transform: `rotateZ(${TILT - 2}deg) rotateX(6deg) rotateY(708deg)`, offset: 0.8, easing: 'cubic-bezier(.45,0,.4,1)' },
        { transform: `rotateZ(${TILT + 1}deg) rotateX(-2deg) rotateY(724deg)`, offset: 0.92, easing: 'ease-in-out' },
        { transform: `rotateZ(${TILT}deg) rotateX(0deg) rotateY(720deg)` },
      ],
      { duration: 1900, delay: 80 },
    );
    text.current?.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 450, delay: 1500, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'forwards' });
  }, [award]);

  if (!award) return null;
  const done = () => {
    if (leaving.current) return;
    leaving.current = true;
    const end = () => emoteAward.set(null);
    const from = stage.current?.getBoundingClientRect();
    if (award.to) {
      // The колпак: onto the Матия's head, landing as wide as it will be worn; it is put on as it lands.
      root.current?.animate([{ backgroundColor: getComputedStyle(root.current).backgroundColor }, { backgroundColor: 'transparent' }], { duration: 500, fill: 'forwards' });
      text.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
      const head = award.to();
      const landed = award.landed;
      const put = () => (landed ? landed().catch(() => undefined) : Promise.resolve());
      if (!from || !head) {
        void put();
        stage.current?.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.6)' }], { duration: 350, fill: 'forwards' }).finished.then(end, end);
        return;
      }
      const dx = head.x - (from.left + from.width / 2);
      const dy = head.y - (from.top + from.height / 2);
      const k = Math.max(0.05, head.w / from.width);
      // Worn mirrored (she looks the other way): it turns over in the air, the pompom to her side.
      const sx = head.flip ? -1 : 1;
      const fly = stage.current!.animate(
        [
          { transform: 'translate(0, 0) scale(1, 1) rotate(0deg)', easing: 'cubic-bezier(.5,0,.6,.4)' },
          { transform: `translate(${dx * 0.5}px, ${Math.min(dy * 0.5, 0) - 120}px) scale(${((1 + k) / 2) * (sx < 0 ? 0.1 : 1)}, ${(1 + k) / 2}) rotate(-14deg)`, offset: 0.5, easing: 'cubic-bezier(.3,.5,.5,1)' },
          { transform: `translate(${dx}px, ${dy - 8}px) scale(${k * sx}, ${k}) rotate(${4 * sx}deg)`, offset: 0.86, easing: 'ease-out' },
          { transform: `translate(${dx}px, ${dy}px) scale(${k * sx}, ${k}) rotate(0deg)` },
        ],
        { duration: 900, fill: 'forwards' },
      );
      fly.finished.then(async () => {
        // On her head now: the real one goes on, then the flown picture fades over it.
        await put();
        await new Promise((r) => setTimeout(r, 120));
        stage.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: 'forwards' }).finished.then(end, end);
      }, end);
      return;
    }
    // The «Эмоции» button that is on screen (the room's corner, or the phone's bar).
    const button = [...document.querySelectorAll<HTMLElement>('[data-emotes-button]')].find((b) => b.getBoundingClientRect().width > 0);
    const to = button?.getBoundingClientRect();
    root.current?.animate([{ backgroundColor: getComputedStyle(root.current).backgroundColor }, { backgroundColor: 'transparent' }], { duration: 500, fill: 'forwards' });
    text.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    if (!from || !to) {
      stage.current?.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(0.6)' }], { duration: 350, fill: 'forwards' }).finished.then(end, end);
      return;
    }
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const k = Math.max(0.08, (to.height * 1.2) / from.height);
    const fly = stage.current!.animate(
      [
        { transform: 'translate(0, 0) scale(1) rotate(0deg)', easing: 'cubic-bezier(.5,0,.6,.4)' },
        { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 60}px) scale(${(1 + k) / 2 + 0.1}) rotate(-12deg)`, offset: 0.45, easing: 'cubic-bezier(.3,.6,.4,1)' },
        { transform: `translate(${dx}px, ${dy}px) scale(${k}) rotate(8deg)`, opacity: 1, offset: 0.9 },
        { transform: `translate(${dx}px, ${dy}px) scale(${k * 0.3}) rotate(8deg)`, opacity: 0 },
      ],
      { duration: 780, fill: 'forwards' },
    );
    fly.finished.then(() => {
      // The button takes it in with a little hop.
      button!.animate([{ transform: 'none' }, { transform: 'translateY(-4px) scale(1.08)' }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.3,.7,.4,1)' });
      end();
    }, end);
  };
  return (
    <div className="baward" ref={root} onClick={done}>
      <div className="baward-in">
        <div className="baward-stage eaward-stage" ref={stage}>
          <img ref={spin} src={ART[award.emote]!()} alt="" draggable={false} style={{ transform: `rotate(${TILT}deg)` }} />
        </div>
        <div ref={text} style={{ opacity: 0, display: 'grid', gap: 8 }}>
          <div className="baward-title" style={{ opacity: 1 }}>
            {TITLE[award.emote]?.[lang] ?? `${EMOTE_NAMES[award.emote as keyof typeof EMOTE_NAMES]?.[lang] ?? award.emote}!!`}
          </div>
          {DESC[award.emote] && (
            <p className="baward-desc" style={{ opacity: 1 }}>
              {DESC[award.emote]![lang]}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
