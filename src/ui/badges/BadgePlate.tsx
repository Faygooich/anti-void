import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isPhotoBadge, PhotoBadgeArea } from '../photo/PhotoBadgeArea';
import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { ruPluralIndex } from '../../i18n/matia';
import { BADGE_PLATE_MAX, BADGE_TAB_MAX, badgeDesc, badgeName, hangingIds, type BadgeBoard, type BadgeView } from '../../model/badges';
import type { ProfileView } from '../../model/profile';
import { Icon } from '../icons';
import { AtLink } from '../links/AtLink';
import { Dialog } from '../primitives/Dialog';
import { Button } from '../primitives/controls';
import { Pin } from './Pin';
import { autoRot, findSpot, overlaps, pushOut, type PlateSize, type Spot } from './placement';

/** A pin on the plate, px; how far one turns, degrees (as badgePinSchema). */
const PIN = 52;
const ROT_MAX = 45;
/** A press that moved less than this is a click (a card), not a turn of the pin. */
const CLICK_SLOP = 4;

interface Hung extends Spot {
  b: BadgeView;
  r: number;
  rot: number;
}

const clampRot = (r: number) => Math.max(-ROT_MAX, Math.min(ROT_MAX, Math.round(r)));
const round1 = (v: number) => Math.round(v * 10) / 10;

/** A pin's size on the plate, px: the admin sets it per badge («Размер на плашке»). */
const pinPx = (b: BadgeView) => PIN * (b.data.plateSize ?? 1);

/** Where each hanging badge is: where the owner put it, else a free spot picked by its id. */
function layout(badges: readonly BadgeView[], board: BadgeBoard, size: PlateSize): Hung[] {
  const placed: Hung[] = [];
  for (const id of hangingIds(board, badges.map((b) => b.id))) {
    const b = badges.find((x) => x.id === id)!;
    const r = pinPx(b) / 2;
    const saved = board.pins.find((p) => p.id === id);
    const own = saved && { x: saved.x, y: saved.y, r };
    // Saved spots are % of the plate it was arranged on; on a narrower plate they can land on each other, so push them apart.
    const at = own ? (overlaps(own, placed, size) ? (pushOut(own, placed, size) ?? findSpot(id, placed, size, r)) : own) : findSpot(id, placed, size, r);
    if (at) placed.push({ b, x: at.x, y: at.y, r, rot: saved?.rot ?? autoRot(id) });
  }
  return placed;
}

/** The pins of a plate stretched from one height to another, px: each keeps its place in pixels, held inside the plate. */
const stretched = (hung: readonly Hung[], from: number, to: number): Hung[] =>
  hung.map((h) => ({ ...h, y: Math.max(((h.r + 4) / to) * 100, Math.min(100 - ((h.r + 4) / to) * 100, (h.y * from) / to)) }));

/** The plate's height, px: as the owner stretched it (`height`), else the usual one. */
export const PLATE_H = 180;
const PLATE_H_MAX = 800;
/** A phone held upright: the plate is laid out as on a computer and turned a quarter. */
const PORTRAIT_PHONE = '(max-width: 760px) and (orientation: portrait)';
/** The width of the plate on a computer, px: on a phone it becomes the strip's height. */
const PLATE_W_PC = 520;

function usePortraitPhone(): boolean {
  const [on, setOn] = useState(() => matchMedia(PORTRAIT_PHONE).matches);
  useEffect(() => {
    const mq = matchMedia(PORTRAIT_PHONE);
    const sync = () => setOn(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return on;
}

/**
 * The board as it is seen now, written out: every hanging pin where it is, every other badge
 * taken off (so taking one off does not bring another in its place; only new ones hang by themselves).
 */
function boardOf(hung: readonly Hung[], all: readonly BadgeView[], tab: readonly string[]): BadgeBoard {
  const pins = hung.map((h) => ({ id: h.b.id, x: round1(h.x), y: round1(h.y), rot: clampRot(h.rot) }));
  return { pins, stowed: all.map((b) => b.id).filter((id) => !pins.some((p) => p.id === id)), tab: [...tab] };
}

/** The admin's and the moderator's badges always stand first in the Tab list by themselves: never starred. */
const tabbable = (b: BadgeView) => b.data.rule.kind !== 'role';

/**
 * The badges block of a profile: its heading, then the plate with pins hanging loosely, never on top of each other. While
 * the owner edits the profile (`onBoard`), a pin is carried (leaning with its speed), turned (the
 * wheel, or the handle of the picked pin) and hung or taken off in the collection; the board is
 * saved with the profile. A click on a pin shows its card.
 */
export function BadgePlate(props: {
  view: ProfileView;
  board: BadgeBoard;
  own: boolean;
  onBoard: ((board: BadgeBoard) => void) | null;
  heading: ReactNode;
  /** The plate's own height, px (null: the usual one). */
  height?: number | null;
  /** While editing: the plate stretched by its bottom edge; the pins keep their place in pixels, so their spots come with it. */
  onHeight?: ((height: number, board: BadgeBoard) => void) | null;
}) {
  const { lang, t } = useI18n();
  const app = useApp();
  const assets = app.persistence?.assets ?? null;
  const { view, board, onBoard } = props;
  const arranging = !!onBoard;
  // The plate's real size: the free spots are worked out in its pixels (it is narrower on a phone).
  const plateRef = useRef<HTMLDivElement>(null);
  const vertical = usePortraitPhone();
  const [box, setBox] = useState({ w: 300, h: 180 });
  // Each pin keeps clear of the others by its own size (set per badge by the admin), not by the biggest one hanging.
  const size: PlateSize = { ...box, pin: PIN };
  /** While the bottom edge is dragged: the height the drag started from and the one it is at now. */
  const [stretch, setStretch] = useState<{ from: number; to: number } | null>(null);
  const laid = layout(view.badges, board, size);
  // While stretching, the pins stay where they were in pixels (their % follow the new height), held inside the plate.
  const hung = stretch ? stretched(laid, stretch.from, stretch.to) : laid;
  const plateH = stretch?.to ?? props.height ?? null;
  const hasPins = hung.length > 0;
  useLayoutEffect(() => {
    const el = plateRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      // Turned a quarter: the plate's own width is the screen's height.
      const w = vertical ? r.height : r.width;
      const h = vertical ? r.width : r.height;
      if (w && h) setBox((b) => (Math.abs(b.w - w) < 1 && Math.abs(b.h - h) < 1 ? b : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasPins, vertical]);
  const [card, setCard] = useState<BadgeView | null>(null);
  const [shelf, setShelf] = useState(false);
  const [full, setFull] = useState(false);
  /** Counted up when a 4th star is asked for: the Tab count's stars shake (a new key replays it). */
  const [tabFull, setTabFull] = useState(0);
  /** The pin last picked while arranging: its turn handle shows. */
  const [picked, setPicked] = useState<string | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null);
  const live = useRef({ hung, laid, onBoard, board });
  live.current = { hung, laid, onBoard, board };
  const commit = (next: Hung[]) => live.current.onBoard?.(boardOf(next, view.badges, live.current.board.tab));
  const moved = (id: string, change: Partial<Hung>) => commit(live.current.hung.map((h) => (h.b.id === id ? { ...h, ...change } : h)));

  // ── carrying a pin ──
  const drag = useRef<{ id: string; el: HTMLElement; at: Spot; vel: Spot; last: Spot; raf: number } | null>(null);
  const swing = () => {
    const d = drag.current;
    if (!d) return;
    d.vel.x *= 0.82;
    d.vel.y *= 0.82;
    const c = (v: number, m: number) => Math.max(-m, Math.min(m, v)).toFixed(1) + 'deg';
    d.el.style.setProperty('--ry', c(d.vel.x * 2.2, 32));
    d.el.style.setProperty('--rx', c(-d.vel.y * 2.2, 32));
    d.el.style.setProperty('--sw', c(d.vel.x * 0.9, 16));
    d.raf = requestAnimationFrame(swing);
  };
  const startDrag = (e: React.PointerEvent<HTMLElement>, h: Hung) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    setPicked(h.b.id);
    drag.current = { id: h.b.id, el, at: { x: h.x, y: h.y }, vel: { x: 0, y: 0 }, last: { x: e.clientX, y: e.clientY }, raf: 0 };
    el.dataset.dragging = '';
    el.style.setProperty('--z', '3');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) drag.current.raf = requestAnimationFrame(swing);
  };
  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    const plate = plateRef.current;
    if (!d || !plate) return;
    d.vel.x += (e.clientX - d.last.x) * 0.35;
    d.vel.y += (e.clientY - d.last.y) * 0.35;
    d.last = { x: e.clientX, y: e.clientY };
    const r = plate.getBoundingClientRect();
    const others = live.current.hung.filter((h) => h.b.id !== d.id);
    const self = live.current.hung.find((h) => h.b.id === d.id);
    // Turned a quarter: the screen's down is the plate's right, the screen's right is the plate's up.
    const px = vertical ? ((e.clientY - r.top) / r.height) * 100 : ((e.clientX - r.left) / r.width) * 100;
    const py = vertical ? (1 - (e.clientX - r.left) / r.width) * 100 : ((e.clientY - r.top) / r.height) * 100;
    const at = pushOut({ x: px, y: py, r: self?.r }, others, { w: vertical ? r.height : r.width, h: vertical ? r.width : r.height, pin: PIN });
    if (!at) return;
    d.at = at;
    d.el.style.setProperty('--x', String(at.x));
    d.el.style.setProperty('--y', String(at.y));
  };
  const drop = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    cancelAnimationFrame(d.raf);
    delete d.el.dataset.dragging;
    for (const k of ['--z', '--sw', '--rx', '--ry']) d.el.style.removeProperty(k);
    moved(d.id, d.at);
  };

  // ── turning: the wheel over a pin (React's wheel listener cannot stop the page scrolling) ──
  useEffect(() => {
    const plate = plateRef.current;
    if (!plate || !arranging) return;
    const onWheel = (e: WheelEvent) => {
      const slot = (e.target as Element).closest<HTMLElement>('[data-badge-pin]');
      const h = slot && live.current.hung.find((x) => x.b.id === slot.dataset.badgePin);
      if (!h) return;
      e.preventDefault();
      moved(h.b.id, { rot: clampRot(h.rot + Math.sign(e.deltaY) * 6) });
    };
    plate.addEventListener('wheel', onWheel, { passive: false });
    return () => plate.removeEventListener('wheel', onWheel);
  });
  /** The handle: the pin turns after the pointer round its centre. */
  const turn = (e: React.PointerEvent<HTMLElement>, h: Hung) => {
    e.stopPropagation();
    e.preventDefault();
    const handle = e.currentTarget;
    const slot = handle.parentElement!;
    handle.setPointerCapture(e.pointerId);
    const r = slot.getBoundingClientRect();
    const angle = (ev: { clientX: number; clientY: number }) => (Math.atan2(ev.clientY - (r.top + r.height / 2), ev.clientX - (r.left + r.width / 2)) * 180) / Math.PI;
    const from = angle(e);
    let rot = h.rot;
    const onMove = (ev: PointerEvent) => {
      rot = clampRot(h.rot + angle(ev) - from);
      slot.style.setProperty('--r', rot + 'deg');
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      moved(h.b.id, { rot });
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  // ── the collection: hang a badge or take it off ──
  const toggle = (b: BadgeView) => {
    const now = live.current.hung;
    if (now.some((h) => h.b.id === b.id)) return commit(now.filter((h) => h.b.id !== b.id));
    const r = pinPx(b) / 2;
    const at = now.length < BADGE_PLATE_MAX ? findSpot(b.id, now, size, r) : null; // free room decides, not a count
    setFull(!at);
    if (at) commit([...now, { b, x: at.x, y: at.y, r, rot: autoRot(b.id) }]);
  };
  /** The star: shown beside the name in the Tab list (up to 3, in the order picked). */
  const tab = board.tab.filter((id) => view.badges.some((b) => b.id === id && tabbable(b)));
  const toggleTab = (b: BadgeView) => {
    const on = tab.includes(b.id);
    if (!on && tab.length >= BADGE_TAB_MAX) setTabFull((n) => n + 1);
    if (on || tab.length < BADGE_TAB_MAX) onBoard?.({ ...board, tab: on ? tab.filter((id) => id !== b.id) : [...tab, b.id] });
  };

  // ── stretching: the plate's bottom edge is pulled up or down ──
  const onHeight = arranging && !vertical ? props.onHeight : null;
  /** No lower than the biggest pin hanging needs (with its margins). */
  const minH = Math.max(100, ...hung.map((h) => h.r * 2 + 16));
  const startStretch = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const from = plateRef.current?.getBoundingClientRect().height ?? box.h;
    const y0 = e.clientY;
    let to = from;
    const onMove = (ev: PointerEvent) => {
      to = Math.round(Math.max(minH, Math.min(PLATE_H_MAX, from + ev.clientY - y0)));
      setStretch({ from, to });
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      setStretch(null);
      if (Math.abs(to - from) < 1) return;
      // From the spots as saved (not the ones already moved for the drag), so they move once.
      onHeight?.(to, boardOf(stretched(live.current.laid, from, to), view.badges, live.current.board.tab));
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  const owners = (n: number) => t((lang === 'ru' ? ruPluralIndex(n) === 0 : n === 1) ? 'badgeOwnersOne' : 'badgeOwnersMany', { n });
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <>
    <div className="bplate-head">
      {props.heading}
      {props.own && view.badges.length > 0 && (
        // A small «...»: the whole collection opens from it, its name is in the hint.
        <Button size="sm" variant="ghost" className="bplate-more" title={t('badgeAll', { n: view.badges.length })} aria-label={t('badgeAll', { n: view.badges.length })} onClick={() => (setFull(false), setTabFull(0), setShelf(true))}>
          ...
        </Button>
      )}
    </div>
    <div ref={plateRef} className="bplate" aria-label={t('profileBadges')} data-arranging={arranging || undefined} data-stretching={stretch ? '' : undefined} data-vertical={vertical || undefined} style={vertical ? { width: plateH ?? PLATE_H, height: PLATE_W_PC, minHeight: 0 } : plateH ? { height: plateH, minHeight: 0 } : undefined}>
      {!hasPins && (
        <div className="bplate-empty">
          <span className="bplate-empty-ring" aria-hidden />
          <span>{t('badgeEmpty')}</span>
          {view.badges.length === 0 && <span className="tiny">{t('badgeEmptyHint')}</span>}
        </div>
      )}
      {hung.map((h) => (
        <span
          key={h.b.id}
          className="bplate-slot"
          data-badge-pin={h.b.id}
          tabIndex={arranging ? -1 : 0}
          role={arranging ? undefined : 'button'}
          aria-label={badgeName(h.b.data, lang)}
          style={{ ['--x' as string]: h.x, ['--y' as string]: h.y, ['--r' as string]: h.rot + 'deg' }}
          onPointerDown={(e) => (arranging ? startDrag(e, h) : (press.current = { x: e.clientX, y: e.clientY }))}
          onPointerMove={arranging ? moveDrag : undefined}
          onPointerUp={arranging ? drop : undefined}
          onPointerCancel={arranging ? drop : undefined}
          onClick={(e) => {
            if (arranging) return;
            const p = press.current;
            press.current = null;
            if (!p || Math.hypot(e.clientX - p.x, e.clientY - p.y) <= CLICK_SLOP) setCard(h.b);
          }}
          onKeyDown={(e) => !arranging && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setCard(h.b))}
        >
          <Pin data={h.b.data} assets={assets} size={pinPx(h.b)} still={arranging} title={arranging ? undefined : `${badgeName(h.b.data, lang)} · ${owners(h.b.owners)}${h.b.data.artist ? ` · ${t('badgeArtistBy')} @${h.b.data.artist}` : ''}`} />
          {arranging && picked === h.b.id && (
            <span className="bplate-turn" title={t('badgeTurn')} onPointerDown={(e) => turn(e, h)}>
              <Icon name="redo" />
            </span>
          )}
        </span>
      ))}
      {onHeight && (
        // The bottom edge: pulled down or up, the plate gets taller or lower.
        <span className="bplate-stretch" role="separator" aria-orientation="horizontal" title={t('badgePlateStretch')} onPointerDown={startStretch} onDoubleClick={() => onHeight(PLATE_H, live.current.board)}>
          <span className="bplate-stretch-grip" aria-hidden>
            <Icon name="stretch" />
          </span>
        </span>
      )}
      <Dialog open={!!card} onClose={() => setCard(null)} label={card ? badgeName(card.data, lang) : undefined} width={340}>
        {card && (
          <div className="bcard">
            <Pin data={card.data} assets={assets} size={150} big />
            <b className="bcard-title">{badgeName(card.data, lang)}</b>
            {badgeDesc(card.data, lang) && <p className="bcard-desc">{badgeDesc(card.data, lang)}</p>}
            {card.note && <p className="bcard-note">{card.note}</p>}
            {isPhotoBadge(card.data) && <PhotoBadgeArea assets={assets} onOpen={() => setCard(null)} />}
            <span className="bcard-meta">
              {t('badgeGot', { date: date(card.gotAt) })} · {owners(card.owners)}
            </span>
            {card.data.artist && (
              // The artist's profile opens in place of the card. The card closes only after the click has reached the link
              // (closing in the capture phase removed the link from the page before its own onClick ran).
              <span className="bcard-meta" onClickCapture={() => setTimeout(() => setCard(null), 0)}>
                {t('badgeArtistBy')} <AtLink name={card.data.artist} user />
              </span>
            )}
          </div>
        )}
      </Dialog>
      <Dialog open={shelf} onClose={() => setShelf(false)} label={t('badgeAll', { n: view.badges.length })} width={500}>
        <div className="bshelf-head">
          <h3 className="h3">{t('badgeAll', { n: view.badges.length })}</h3>
          {arranging && (
            // How many of the 3 are starred, in the same stars as the badges' buttons.
            <span key={tabFull} className="bshelf-count" data-shake={tabFull > 0 || undefined} title={t('badgeTabToggleHint')} aria-label={t('badgeTabCount', { n: tab.length })}>
              {t('badgeTabToggle')}
              {Array.from({ length: BADGE_TAB_MAX }, (_, i) => (
                <Icon key={i} name="star" className={i < tab.length ? 'bshelf-star-on' : undefined} />
              ))}
            </span>
          )}
        </div>
        <p className="tiny pf-muted">{t(arranging ? 'badgeShelfHint' : 'badgeShelfHintView')}</p>
        {full && <p className="tiny">{t('badgePlateFull')}</p>}
        <span className="visually-hidden" aria-live="polite">
          {tabFull > 0 ? t('badgeTabFull') : ''}
        </span>
        <div className="bshelf">
          {view.badges.map((b) => {
            const starred = tab.includes(b.id);
            return (
              <div key={b.id} className="bshelf-cell">
                {/* While arranging, a hanging badge is a chosen plate (lavender, ink line); a tap hangs or takes it off. */}
                <button type="button" className="profile-card bshelf-tile" aria-pressed={arranging ? hung.some((h) => h.b.id === b.id) : undefined} onClick={() => (arranging ? toggle(b) : setCard(b))}>
                  <Pin data={b.data} assets={assets} size={56} still />
                  <span className="bshelf-name">{badgeName(b.data, lang)}</span>
                </button>
                {arranging && tabbable(b) && (
                  <button type="button" className="chip bshelf-tab" aria-pressed={starred} data-dim={(!starred && tab.length >= BADGE_TAB_MAX) || undefined} title={t('badgeTabToggleHint')} onClick={() => toggleTab(b)}>
                    <Icon name="star" /> {t('badgeTabToggle')}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Dialog>
    </div>
    </>
  );
}
