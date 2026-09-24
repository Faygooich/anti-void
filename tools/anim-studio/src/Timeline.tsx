import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import type { ClipEvent, ClipTracks } from '../../../src/game/character/keyed/clip';
import { getTrack, keyTimes, sameRef, snapTime, type Channel, type KeyRef } from './clipEdit';
import { CHANNEL_GROUPS, CHANNEL_LABEL } from './meta';

const LABEL_W = 170;

export interface TimelineProps {
  duration: number;
  /** Walk and run cycles: the ruler counts steps instead of seconds. */
  cycle: boolean;
  step: number;
  tracks: ClipTracks;
  events: readonly ClipEvent[] | null;
  time: number;
  playing: boolean;
  sel: readonly KeyRef[];
  selEvent: number | null;
  /** Where playback is, read every frame while playing. */
  readPlayTime(): number | null;
  onScrub(t: number): void;
  onSelect(refs: KeyRef[], additive: boolean): void;
  /** Moves the selected keys (or the selected event) by `dt`; one drag is one undo step (`drag` id). */
  onMove(dt: number, drag: number): void;
  onSelectEvent(i: number | null): void;
  onMode(ch: Channel): void;
  onRemoveTrack(ch: Channel): void;
  toolbar: ReactNode;
}

let dragSerial = 0;

/**
 * The keyframe timeline: a ruler with the playhead, a row of pose keys (every moment anything is
 * keyed), the events row and the channel groups, each opening into one row per channel.
 */
export function Timeline(p: TimelineProps) {
  const laneRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const headRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = laneRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(50, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // While playing, the playhead follows the stage without re-rendering React every frame.
  const readRef = useRef(p.readPlayTime);
  readRef.current = p.readPlayTime;
  useEffect(() => {
    if (!p.playing) return;
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const t = readRef.current();
      if (t !== null && headRef.current) headRef.current.style.left = `${LABEL_W + (t / p.duration) * width}px`;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [p.playing, p.duration, width]);

  const x = (t: number) => (t / p.duration) * width;
  const timeAt = (clientX: number) => {
    const r = laneRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(p.duration, snapTime(((clientX - r.left) / r.width) * p.duration, p.step)));
  };

  const scrub = (e: RPointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    p.onScrub(timeAt(e.clientX));
    const move = (ev: PointerEvent) => p.onScrub(timeAt(ev.clientX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Click selects; dragging moves the selection by whole snap steps. */
  const grab = (e: RPointerEvent, refs: KeyRef[] | null, event: number | null) => {
    e.stopPropagation();
    if (event !== null) p.onSelectEvent(event);
    else if (refs) {
      const all = refs.every((r) => p.sel.some((s) => sameRef(s, r)));
      if (!all || e.shiftKey) p.onSelect(refs, e.shiftKey);
    }
    const drag = ++dragSerial;
    const x0 = e.clientX;
    let applied = 0;
    const move = (ev: PointerEvent) => {
      const dt = snapTime(((ev.clientX - x0) / width) * p.duration, p.step);
      if (dt !== applied) {
        p.onMove(dt - applied, drag);
        applied = dt;
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const isSel = (refs: KeyRef[]) => refs.length > 0 && refs.every((r) => p.sel.some((s) => sameRef(s, r)));

  const diamonds = (channels: readonly Channel[], cls = '') =>
    keyTimes({ scalars: {}, limbs: {}, ...pick(p.tracks, channels) }).map((t) => {
      const refs = channels.filter((ch) => getTrack(p.tracks, ch)?.keys.some((k) => Math.abs(k.t - t) < 1e-3)).map((ch) => ({ ch, t }));
      return (
        <span
          key={t}
          className={`key ${cls}${isSel(refs) ? ' sel' : ''}`}
          style={{ left: x(t) }}
          title={`${t.toFixed(2)}`}
          onPointerDown={(e) => grab(e, refs, null)}
        />
      );
    });

  const ticks: ReactNode[] = [];
  if (p.cycle) {
    for (let i = 0; i <= 8; i++) ticks.push(<span key={i} className={`tick${i % 4 === 0 ? ' major' : ''}`} style={{ left: x(i / 8) }}>{i % 4 === 0 ? (i === 4 ? 'шаг 2' : i === 0 ? 'шаг 1' : '') : ''}</span>);
  } else {
    const every = p.duration > 6 ? 1 : p.duration > 2.5 ? 0.5 : 0.25;
    for (let t = 0; t <= p.duration + 1e-6; t += every / 5) {
      const major = Math.abs(t / every - Math.round(t / every)) < 1e-6;
      ticks.push(<span key={t.toFixed(3)} className={`tick${major ? ' major' : ''}`} style={{ left: x(t) }}>{major ? `${Number(t.toFixed(2))}с` : ''}</span>);
    }
  }

  return (
    <div className="timeline">
      <div className="tl-toolbar">{p.toolbar}</div>
      <div className="tl-body">
        <div className="tl-row ruler">
          <div className="tl-label">{p.cycle ? 'цикл из двух шагов' : `${p.duration.toFixed(2)} с`}</div>
          <div className="tl-lane" ref={laneRef} onPointerDown={scrub}>
            {ticks}
          </div>
        </div>
        <div className="tl-row pose-row">
          <div className="tl-label">Поза</div>
          <div className="tl-lane" onPointerDown={scrub}>
            {diamonds(ALL, 'pose')}
          </div>
        </div>
        {p.events && (
          <div className="tl-row">
            <div className="tl-label">События FX</div>
            <div className="tl-lane" onPointerDown={scrub}>
              {p.events.map((ev, i) => (
                <span
                  key={i}
                  className={`event${p.selEvent === i ? ' sel' : ''}`}
                  style={{ left: x(ev.t) }}
                  onPointerDown={(e) => grab(e, null, i)}
                  title={ev.fx.kind === 'glyph' ? ev.fx.text : 'круги'}
                >
                  {ev.fx.kind === 'glyph' ? ev.fx.text : '◎'}
                </span>
              ))}
            </div>
          </div>
        )}
        {CHANNEL_GROUPS.map((g) => {
          const used = g.channels.filter((ch) => getTrack(p.tracks, ch));
          const isOpen = open[g.title] ?? false;
          return (
            <div key={g.title}>
              <div className="tl-row group">
                <div className="tl-label">
                  <button type="button" className="ghost twisty" onClick={() => setOpen((o) => ({ ...o, [g.title]: !isOpen }))}>
                    {isOpen ? '▾' : '▸'} {g.title}
                  </button>
                  {used.length > 0 && <small>{used.length}</small>}
                </div>
                <div className="tl-lane" onPointerDown={scrub}>
                  {diamonds(g.channels)}
                </div>
              </div>
              {isOpen &&
                used.map((ch) => {
                  const track = getTrack(p.tracks, ch)!;
                  return (
                    <div key={ch} className="tl-row channel">
                      <div className="tl-label">
                        <span>{CHANNEL_LABEL[ch]}</span>
                        <button type="button" className="ghost mode" title="set: ставит значение · add: добавляет к базовой анимации" onClick={() => p.onMode(ch)}>
                          {track.mode === 'set' ? '=' : '+'}
                        </button>
                        <button type="button" className="ghost mode" title="Удалить дорожку" onClick={() => p.onRemoveTrack(ch)}>
                          ×
                        </button>
                      </div>
                      <div className="tl-lane" onPointerDown={scrub}>
                        {diamonds([ch])}
                      </div>
                    </div>
                  );
                })}
            </div>
          );
        })}
        <div className="playhead" ref={headRef} style={{ left: LABEL_W + x(p.time) }} />
      </div>
    </div>
  );
}

const ALL = CHANNEL_GROUPS.flatMap((g) => g.channels);

function pick(tracks: ClipTracks, channels: readonly Channel[]): Partial<ClipTracks> {
  const out: ClipTracks = { scalars: {}, limbs: {} };
  for (const ch of channels) {
    const t = getTrack(tracks, ch);
    if (!t) continue;
    if (ch in tracks.limbs) (out.limbs as Record<string, unknown>)[ch] = t;
    else (out.scalars as Record<string, unknown>)[ch] = t;
  }
  return out;
}
