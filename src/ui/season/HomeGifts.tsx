import { useEffect, useRef, useState, type RefObject } from 'react';
import { useApp } from '../../app/App';
import { seasonStore } from '../../app/season';
import { ServerBackend } from '../../backend/ServerBackend';
import { giftStickerUrl } from '../../game/gift/giftDraw';
import type { ColorwayId } from '../../game/gift/giftPencil';
import { useStore } from '../hooks';
import { catchHomeGift, giftsFlying, giftsView, homeGiftLanded, loadGifts } from './giftStore';
import { HomeGiftsEngine, type HomeGiftId } from './homeGiftsEngine';
import './season.css';

/**
 * The New Year 2027 gifts on the home screen (31.12 to 4.01, signed-in players): the gifts not
 * caught here yet walk about the page; a click on one jumps it into «Сёрфинг Сабспейсов»
 * (`target`). `held` = the tutorial or a dialog is up: they wait unseen.
 */
export function HomeGifts(props: { target: RefObject<HTMLElement | null>; held: boolean }) {
  const app = useApp();
  const backend = useStore(app.backend);
  const server = backend instanceof ServerBackend ? backend : null;
  const season = useStore(seasonStore);
  const view = useStore(giftsView);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<HomeGiftsEngine | null>(null);
  // The gifts this visit started with: caught ones stay in it until they are in the button.
  const [ids, setIds] = useState<HomeGiftId[] | null>(null);

  useEffect(() => {
    if (!server || !season.photo) return;
    void loadGifts(server).catch(() => undefined);
  }, [server, season.photo]);

  const live = !!server && season.photo && !!view?.open;
  useEffect(() => {
    if (!live) setIds(null);
    else if (ids === null && view) setIds(view.homeLeft);
  }, [live, view, ids]);

  useEffect(() => {
    if (!canvas.current || !server || !ids?.length) return;
    const e = new HomeGiftsEngine(canvas.current, ids, {
      target: () => props.target.current,
      onCatch: (id) => catchHomeGift(server, id),
      onDip: () => {
        const t = props.target.current;
        if (!t) return;
        t.classList.remove('gift-dip');
        void t.offsetWidth;
        t.classList.add('gift-dip');
      },
      onIn: (id) => homeGiftLanded(id),
    });
    engine.current = e;
    if (import.meta.env.DEV) (window as unknown as { __homeGifts?: HomeGiftsEngine }).__homeGifts = e;
    return () => {
      e.destroy();
      engine.current = null;
    };
    // the engine lives for the visit; the button is looked up when a gift jumps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server, ids]);

  useEffect(() => engine.current?.setHeld(props.held), [props.held, ids]);

  if (!live || !ids?.length) return null;
  return <canvas ref={canvas} className="home-gifts" aria-hidden />;
}

/**
 * The stickers on «Сёрфинг Сабспейсов»: one for each gift caught at home and still waiting in the
 * subspaces (three, then two, then one as they are caught there).
 */
export function GiftStickers() {
  const season = useStore(seasonStore);
  const view = useStore(giftsView);
  const flying = useStore(giftsFlying);
  if (!season.photo || !view?.open) return null;
  const shown = view.waiting.filter((g) => !flying.includes(g));
  if (!shown.length) return null;
  return (
    <span className="gift-stickers" aria-hidden>
      {shown.map((g) => (
        <img key={g} className={`gift-sticker gift-sticker-${g}`} src={giftStickerUrl(`gift${g}` as ColorwayId)} alt="" draggable={false} />
      ))}
    </span>
  );
}
