import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChatLine } from '../../../game/GameStores';
import { useI18n } from '../../../i18n';
import { Icon } from '../../icons';
import { prefersReducedMotion } from '../../motion/spring';

/** Where a reader is in a chat log. */
interface Place {
  /** The last line read: what came after it is new. */
  seen: string | null;
  /** Scrolled up: the first line in sight and how far from the log's top it stands. Null at the end. */
  at: { id: string; top: number } | null;
}

/** The place outlives the panel: «Музыка» and the editor take the chat off the page for a while. */
const places = new WeakMap<object, Place>();

/** Closer than this to the end is the end, px. */
const NEAR = 6;
/** How long a smooth glide to the end may take before scrolling is the reader's own again, ms. */
const GLIDE_MS = 700;

const atEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR;
const lineOf = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-line="${CSS.escape(id)}"]`);
/** How far under the log's top a line stands. By offsets: a panel still growing into place skews rects. */
const topOf = (el: HTMLElement, row: HTMLElement) => row.offsetTop - (row.offsetParent === el ? 0 : el.offsetTop + el.clientTop) - el.scrollTop;

/**
 * Keeps a chat log where it was left: it follows the new lines only while it stands at the end.
 * The log's lines carry `data-line`, the log itself takes the returned `ref`.
 */
export function useChatPlace(opts: {
  lines: ChatLine[];
  /** The log is open to be read here. */
  viewing: boolean;
  /** Closed, it still shows the latest lines (a phone's card folded to three of them). */
  feed?: boolean;
  /** Lines that are drawn at all, and of them those that go into the number. */
  shows: (l: ChatLine) => boolean;
  counts: (l: ChatLine) => boolean;
  /** What to remember the place by once the panel is gone. */
  keep?: object;
}) {
  const { lines, viewing, feed = false, keep } = opts;
  const last = lines[lines.length - 1]?.id ?? null;
  const [place, setPlace] = useState<Place>(() => (keep && places.get(keep)) || { seen: last, at: null });
  const now = useRef(place);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const glide = useRef(0);
  const latest = useRef({ last, viewing, feed, lines, keep });
  latest.current = { last, viewing, feed, lines, keep };

  const put = useCallback((next: Place) => {
    const old = now.current;
    now.current = next;
    if (latest.current.keep) places.set(latest.current.keep, next);
    if (old.seen !== next.seen || old.at?.id !== next.at?.id || old.at?.top !== next.at?.top) setPlace(next);
  }, []);

  /** The reader's place as the log stands now: at the end, or by the first line in sight. */
  const read = useCallback(() => {
    if (!el || !el.clientHeight) return;
    const { last, lines } = latest.current;
    if (atEnd(el)) return put({ seen: last, at: null });
    let at: Place['at'] = null;
    let seen = now.current.seen;
    for (const row of el.querySelectorAll<HTMLElement>('[data-line]')) {
      const top = topOf(el, row);
      const bottom = top + row.offsetHeight;
      const id = row.dataset.line!;
      if (!at && bottom > 1) at = { id, top };
      // What has been scrolled into sight is read: the number goes down on the way to the end.
      if (bottom <= el.clientHeight + 2 && lines.findIndex((l) => l.id === id) > lines.findIndex((l) => l.id === seen)) seen = id;
    }
    put({ seen, at });
  }, [el, put]);

  /** After the lines or the log's size change: to the end, or back to the very line it stood on. */
  const settle = useCallback(() => {
    if (!el || !el.clientHeight) return;
    const { last, viewing, feed, lines } = latest.current;
    const { at } = now.current;
    if (!lines.length) return put({ seen: null, at: null });
    if (!viewing || !at) {
      el.scrollTop = el.scrollHeight;
      // A closed card only shows the latest: the place left while reading stays for the next opening.
      if (!at && (viewing || feed)) put({ seen: last, at: null });
      return;
    }
    const row = lineOf(el, at.id);
    // The line it stood on has gone with the oldest: take the place anew.
    if (!row) return read();
    // The place itself is not taken again here, so rounding never adds up into a drift.
    el.scrollTop += topOf(el, row) - at.top;
    if (atEnd(el)) put({ seen: lines[lines.length - 1]!.id, at: null });
  }, [el, put, read]);

  useLayoutEffect(() => {
    settle();
  }, [settle, lines, viewing]);

  useEffect(() => {
    if (!el) return;
    const onScroll = () => {
      if (!latest.current.viewing) return;
      if (performance.now() < glide.current && !atEnd(el)) return;
      glide.current = 0;
      read();
    };
    const takeOver = () => {
      glide.current = 0;
    };
    const sizes = new ResizeObserver(() => settle());
    sizes.observe(el);
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', takeOver, { passive: true });
    el.addEventListener('pointerdown', takeOver);
    return () => {
      sizes.disconnect();
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', takeOver);
      el.removeEventListener('pointerdown', takeOver);
    };
  }, [el, read, settle]);

  const toEnd = useCallback(
    (smooth: boolean) => {
      put({ seen: latest.current.last, at: null });
      if (!el) return;
      const gliding = smooth && !prefersReducedMotion();
      glide.current = gliding ? performance.now() + GLIDE_MS : 0;
      el.scrollTo({ top: el.scrollHeight, behavior: gliding ? 'smooth' : 'auto' });
    },
    [el, put],
  );

  const fresh = lines.slice(lines.findIndex((l) => l.id === place.seen) + 1).filter(opts.shows);
  return {
    ref: setEl,
    /** Scrolled up from the end. */
    away: place.at !== null,
    /** Something has come below the place. */
    more: fresh.length > 0,
    unread: fresh.filter(opts.counts).length,
    toEnd,
    settle,
  };
}

export const countText = (n: number) => (n > 99 ? '99+' : String(n));

/** The round arrow in the corner of a log left scrolled up: down to the new messages. */
export function ChatDown(props: { unread: number; onClick: () => void }) {
  const { t } = useI18n();
  const label = props.unread ? t('chatToNewCount', { count: props.unread }) : t('chatToNew');
  return (
    // The press keeps the field's focus: the keyboard stays up, the field stays open.
    <button type="button" className="btn chat-down" aria-label={label} title={label} onPointerDown={(e) => e.preventDefault()} onClick={props.onClick}>
      <Icon name="down" />
      {props.unread > 0 && <span className="chat-count">{countText(props.unread)}</span>}
    </button>
  );
}
