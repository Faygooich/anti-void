import { useEffect, useRef, useState } from 'react';
import type { BadgeData } from '../../model/badges';
import { useAssetUrl } from '../../editor/useAssetUrl';
import type { AssetStore } from '../../storage/AssetStore';
import { pinArt } from './pinArt';
import './badges.css';

/** The pin's height and the eye's distance, in pin diameters (the same as --depth and the perspective in badges.css). */
const DEPTH = 0.09;
const EYE = 8;
/** How much narrower the rolled edge gets toward the back (share of the radius). */
const ROLL = 0.06;
/**
 * A pinback button as a flat face on top of its rolled edge. The picture is only on the face:
 * when it lay on every ring of a stepped dome, a turned pin came apart into rings and stripes
 * (each ring showed the picture at its own height, and Firefox let them show through each other).
 * The edge under the face is a stack of plain discs (r, share of the radius) in one tone, narrowing
 * a little toward the back; each is lifted to its height (h, share of the depth) and shrunk back by
 * as much as the perspective enlarges it, so from the front all of it hides behind the face.
 */
const edge = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const h = i / n;
    return { r: 1 - ROLL * (1 - h) ** 2, h };
  }).map((l) => ({ inset: `${((1 - l.r) * 50).toFixed(3)}%`, lift: lift(l.h) }));
const lift = (h: number) => `translateZ(calc(var(--depth) * ${h.toFixed(3)})) scale(${(1 - (DEPTH * h) / EYE).toFixed(4)})`;
/** A big pin seen alone (the award scene, a card, the admin's preview) gets a smooth edge... */
const EDGE_FINE = edge(14);
/** ...many small ones on a plate a light one: the same from the front, fewer discs to draw. */
const EDGE_LIGHT = edge(6);
const FACE_LIFT = lift(1);
/** How far a held pin turns. */
const MAX_TURN = 40;
/**
 * The edge's tone: the colour round the picture's rim, as the film wraps round the side of a real
 * pin. Worked out once per picture on a tiny canvas; null until then (or if the picture can't be read).
 */
const edgeTones = new Map<string, string | null>();
function edgeToneOf(src: string): Promise<string | null> {
  if (edgeTones.has(src)) return Promise.resolve(edgeTones.get(src)!);
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      let tone: string | null = null;
      try {
        const n = 32;
        const c = document.createElement('canvas');
        c.width = c.height = n;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, n, n);
        const px = g.getImageData(0, 0, n, n).data;
        let r = 0, gr = 0, b = 0, w = 0;
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const d = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2);
            if (d < 0.82 || d > 1) continue;
            const k = (y * n + x) * 4;
            const a = px[k + 3]! / 255;
            r += px[k]! * a;
            gr += px[k + 1]! * a;
            b += px[k + 2]! * a;
            w += a;
          }
        if (w > 0) tone = `rgb(${Math.round(r / w)} ${Math.round(gr / w)} ${Math.round(b / w)})`;
      } catch {
        tone = null;
      }
      edgeTones.set(src, tone);
      done(tone);
    };
    img.onerror = () => {
      edgeTones.set(src, null);
      done(null);
    };
    img.src = src;
  });
}
function useEdgeTone(src: string | undefined): string | null {
  const [tone, setTone] = useState<string | null>(() => (src ? (edgeTones.get(src) ?? null) : null));
  useEffect(() => {
    if (!src) return;
    let live = true;
    void edgeToneOf(src).then((t) => live && setTone(t));
    return () => {
      live = false;
    };
  }, [src]);
  return tone;
}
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
  const src = url ?? (id ? undefined : pinArt(data.fallback));
  const rimUrl = useAssetUrl(props.assets as AssetStore, props.assets ? data.rimImage : null);
  const backUrl = useAssetUrl(props.assets as AssetStore, props.assets ? data.backImage : null);
  const tone = useEdgeTone(src);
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
      style={{ ['--s' as string]: typeof props.size === 'number' ? `${props.size}px` : (props.size ?? '52px'), ['--rim' as string]: data.rim, ['--rim-img' as string]: rimUrl ? `url(${rimUrl})` : 'none', ['--edge' as string]: tone ?? data.rim }}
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
        <span className="bpin-tilt">
          <span className="bpin-front">
            <span className="bpin-ink" />
            {(props.big ? EDGE_FINE : EDGE_LIGHT).map((l) => (
              <span key={l.inset} className="bpin-edge" style={{ inset: l.inset, transform: l.lift }} />
            ))}
            <span className="bpin-layer" style={{ transform: FACE_LIFT }}>
              <span className="bpin-face">
                <img src={src} alt="" draggable={false} />
                {data.finish === 'riso' && <img className="bpin-riso" src={src} alt="" draggable={false} />}
                <span className="bpin-glare" />
              </span>
              <span className="bpin-dome" />
            </span>
          </span>
          {/* An uploaded back is the whole back, its pin drawn in the picture. */}
          <span className="bpin-back" style={backUrl ? { background: `url(${backUrl}) center / cover` } : undefined} />
        </span>
      </span>
    </span>
  );
}
