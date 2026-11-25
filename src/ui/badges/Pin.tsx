import { useStore } from '../hooks';
import { seasonStore } from '../../app/season';
import { atLeast } from '../../model/season';
import { seasonArt } from '../season/seasonArt';
import { useRef } from 'react';
import type { BadgeData } from '../../model/badges';
import { useAssetUrl } from '../../editor/useAssetUrl';
import type { AssetStore } from '../../storage/AssetStore';
import { pinArt } from './pinArt';
import { usePinGL } from './pinGL';
import './badges.css';

/** The pin's height and the eye's distance, in pin diameters (the same as --depth and the perspective in badges.css). */
const DEPTH = 0.09;
const EYE = 8;
/** How far out the face stays flat, and how much it bulges in the middle over the rolled edge's height. */
const FLAT = 0.72;
const CROWN = 0.15;
/**
 * The face of a pinback button: nearly flat with a slight crown, rolling down only near the edge
 * where the film wraps round the shell. Each layer is a smaller round window (r, share of the
 * radius) onto the same full-size picture, lifted to its height (h, share of the depth); it is
 * shrunk back by as much as the perspective enlarges it, so the picture lines up across the layers
 * (no doubled, blurry edge). The window is a rounded box, not a clip-path: Firefox cuts a clip-path
 * on a turned 3D layer with straight edges.
 */
const dome = (shoulder: number, crown: number[]) =>
  [
    ...Array.from({ length: shoulder }, (_, i) => {
      const a = ((i + 1) / shoulder) * (Math.PI / 2);
      return { r: FLAT + (1 - FLAT) * Math.cos(a), h: Math.sin(a) };
    }),
    ...crown.map((r) => ({ r, h: 1 + CROWN * (1 - (r / FLAT) ** 2) })),
  ].map((l) => ({
    ...l,
    /** The window, inset into the pin... */
    inset: `${((1 - l.r) * 50).toFixed(3)}%`,
    /** ...and the picture inside it pushed back out to the pin's full size. */
    out: `${((-(1 - l.r) / (2 * l.r)) * 100).toFixed(3)}%`,
    lift: `translateZ(calc(var(--depth) * ${l.h.toFixed(3)})) scale(${(1 - (DEPTH * l.h) / EYE).toFixed(4)})`,
  }));
/** The glint lies between 0.54 and 0.68 of the radius: just over the dome there (the crown ring of 0.6 is at 1.046). */
const GLINT_H = 1.05;
const GLINT_LIFT = `translateZ(calc(var(--depth) * ${GLINT_H})) scale(${(1 - (DEPTH * GLINT_H) / EYE).toFixed(4)})`;
/** A big pin seen alone (the award scene, a card, the admin's preview) gets the smooth dome. */
const DOME_FINE = dome(14, [0.6, 0.46, 0.32, 0.18]);
/** Many small ones on a plate get a light one: the same from the front, half the layers to draw. */
const DOME_LIGHT = dome(6, [0.5, 0.25]);
/** How far a held pin turns: past this its side would show the dome's layers. */
const MAX_TURN = 40;
/** Its shadow by its size (badges.css): small on a plate, larger in a card, none in the air (the award scene). */
const shadowFor = (size: number): 's' | 'm' | 'l' => (size <= 80 ? 's' : size <= 170 ? 'm' : 'l');

/** One badge as a pin; leans after the pointer (a held mouse or a finger keeps it), unless `still` (its slot moves it). */
export function Pin(props: { data: BadgeData; assets: AssetStore | null; size?: number | string; big?: boolean; title?: string; still?: boolean }) {
  const { data } = props;
  const ref = useRef<HTMLSpanElement>(null);
  // The small picture only where it is enough for the screen's pixels; else the 512 px one (sharp).
  const cssSize = typeof props.size === 'number' ? props.size : 52;
  const px = cssSize * (window.devicePixelRatio || 1);
  const id = (props.big || px > 64 ? data.image : data.thumb) ?? data.image;
  const url = useAssetUrl(props.assets as AssetStore, props.assets ? id : null);
  // While its own picture loads it shows nothing (not the drawn stand-in for a blink).
  // The New Year badge «2027» wears the author's picture (src/content/season/badges/ny2027.png) until
  // an admin uploads another one.
  const own = data.rule.kind === 'event' && data.rule.event === 'ny2027' ? seasonArt('badges/ny2027') : null;
  const src = url ?? (id ? undefined : (own ?? pinArt(data.fallback)));
  // A big pin is drawn as one smooth dome (pinGL.ts): the rings, turned, came apart at the edge.
  const glRef = useRef<HTMLCanvasElement>(null);
  const smooth = usePinGL(ref, glRef, !!props.big, src, data.finish);
  const rimUrl = useAssetUrl(props.assets as AssetStore, props.assets ? data.rimImage : null);
  // From 1.12 the usual tinplate back in the author's winter version (an uploaded back still wins).
  const winterBack = atLeast(useStore(seasonStore), 'winter') ? seasonArt('site/pin-back-winter') : null;
  const backUrl = useAssetUrl(props.assets as AssetStore, props.assets ? data.backImage : null);
  const tilt = (cx: number, cy: number) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (cx - r.left) / r.width - 0.5;
    const y = (cy - r.top) / r.height - 0.5;
    const g = (v: number) => `${Math.max(-1, Math.min(1, -v * 2))}px`;
    const turn = (v: number) => `${Math.max(-MAX_TURN, Math.min(MAX_TURN, v * 22))}deg`;
    el.style.setProperty('--ry', turn(x));
    el.style.setProperty('--rx', turn(-y));
    el.style.setProperty('--tx', g(x));
    el.style.setProperty('--ty', g(y));
    // How far it leans (0..1): velvet shows its sheen by it.
    el.style.setProperty('--lean', Math.min(1, Math.hypot(x, y) * 1.6).toFixed(3));
  };
  const untilt = () => ['--rx', '--ry', '--tx', '--ty', '--lean'].forEach((k) => ref.current?.style.removeProperty(k));
  return (
    <span
      ref={ref}
      className="bpin"
      data-fin={data.finish}
      data-shadow={shadowFor(cssSize)}
      data-loading={src ? undefined : ''}
      title={props.title}
      style={{ ['--s' as string]: typeof props.size === 'number' ? `${props.size}px` : (props.size ?? '52px'), ['--rim' as string]: data.rim, ['--rim-img' as string]: rimUrl ? `url(${rimUrl})` : 'none' }}
      {...(props.still
        ? {}
        : {
            onPointerDown: (e: React.PointerEvent<HTMLSpanElement>) => e.pointerType !== 'touch' && e.currentTarget.setPointerCapture(e.pointerId),
            onPointerMove: (e: React.PointerEvent<HTMLSpanElement>) => e.pointerType !== 'touch' && tilt(e.clientX, e.clientY),
            onPointerUp: untilt,
            onPointerLeave: (e: React.PointerEvent<HTMLSpanElement>) => !e.currentTarget.hasPointerCapture(e.pointerId) && untilt(),
            onTouchMove: (e: React.TouchEvent<HTMLSpanElement>) => tilt(e.touches[0]!.clientX, e.touches[0]!.clientY),
            onTouchEnd: untilt,
          })}
    >
      {/*
        The body: the 3D pin seen in perspective. No filter on it: a filter on a turning 3D pin is
        redrawn every frame (the award scene and the admin's preview fell to 10 fps in Firefox).
        The toon outline is an ink disc behind the face, turning with it; the shadow a soft disc that stays.
      */}
      <span className="bpin-body">
        <span className="bpin-shade" />
        {props.big && <canvas key={`${src}|${data.finish}`} ref={glRef} className="bpin-gl" />}
        <span className="bpin-tilt">
          <span className="bpin-front">
            {!smooth && <span className="bpin-ink" />}
            {!smooth && (
              <span className="bpin-face">
                <img src={src} alt="" draggable={false} />
                {data.finish === 'riso' && <img className="bpin-riso" src={src} alt="" draggable={false} />}
              </span>
            )}
            {!smooth &&
              (props.big ? DOME_FINE : DOME_LIGHT).map((l) => (
                <span key={l.r} className="bpin-layer" style={{ ['--t' as string]: (l.h / (1 + CROWN)).toFixed(3), inset: l.inset, transform: l.lift }}>
                  <span className="bpin-face" style={{ inset: l.out }}>
                    <img src={src} alt="" draggable={false} />
                    {data.finish === 'riso' && <img className="bpin-riso" src={src} alt="" draggable={false} />}
                  </span>
                </span>
              ))}
            {/* The glint, whole, on the dome where it lies (not cut into the rings: a ring's edge drew a seam along it). */}
            <span className="bpin-shine" style={{ transform: GLINT_LIFT }}>
              <span className="bpin-glare" />
            </span>
            {!smooth && <span className="bpin-dome" />}
          </span>
          {/* An uploaded back is the whole back, its pin drawn in the picture. */}
          <span className="bpin-back" style={backUrl ? { background: `url(${backUrl}) center / cover` } : winterBack ? { background: `url(${winterBack}) center / cover` } : undefined} />
        </span>
      </span>
    </span>
  );
}
