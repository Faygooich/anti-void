import type { CSSProperties, ReactNode } from 'react';
import type { ProfileData } from '../../model/profile';
import type { LookParts } from '../../model/look';

/**
 * A drawing editor's template for a picture with rules of its own (an avatar's frame, a panels'
 * 9-slice frame): lines over the canvas that never go into the picture, where paint may go, and
 * the result as it will look, live.
 */
export interface DrawTemplate {
  /** SVG over the canvas, in its pixels (`w` × `h`). */
  guides(w: number, h: number): ReactNode;
  /** Opaque where paint may go; null: anywhere (see DrawingDoc.setGuard). */
  allowed?(w: number, h: number): HTMLCanvasElement | null;
  /** The result, from the drawing as a picture URL (null while nothing is drawn). */
  preview?(picture: string | null, w: number, h: number): ReactNode;
  /** Square sizes offered for the canvas, px. */
  sizes?: readonly number[];
}

const ACCENT = '#7482ee';
const PINK = '#f0a8c8';

function sheet(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'destination-out';
  return { c, g };
}

/** A dashed line one screen pixel thick, white under it so it shows on any colour. */
function Dashed(props: { d: string }) {
  return (
    <>
      <path d={props.d} className="draw-tpl-under" />
      <path d={props.d} className="draw-tpl-line" />
    </>
  );
}

// ---- an avatar's frame ----

/** The frame is drawn `scale` times the avatar: below this it leaves no room to draw, and the template takes 1.2. */
export const FRAME_SCALE_MIN = 1.1;
export const FRAME_SCALE_START = 1.2;
export const frameScaleFor = (scale: number): number => (scale < FRAME_SCALE_MIN ? FRAME_SCALE_START : scale);

/** The avatar's place in a frame picture `w` × `h` drawn `scale` times it: the middle, 1/scale of it. */
function hole(w: number, h: number, scale: number) {
  const hw = w / scale;
  const hh = h / scale;
  return { x: (w - hw) / 2, y: (h - hh) / 2, w: hw, h: hh };
}

function holePath(w: number, h: number, scale: number, round: boolean): string {
  const r = hole(w, h, scale);
  if (!round) return `M${r.x} ${r.y}H${r.x + r.w}V${r.y + r.h}H${r.x}Z`;
  const rx = r.w / 2;
  const ry = r.h / 2;
  const cx = r.x + rx;
  const cy = r.y + ry;
  return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;
}

/** The avatar as the profile shows it: the player's picture (zoomed, moved) or a plain disc, clipped to its shape. */
function AvatarFace(props: { url: string | null; avatar: ProfileData['avatar'] }) {
  const a = props.avatar;
  const origin = `${50 + a.x * 50}% ${50 + a.y * 50}%`;
  return (
    <div className="draw-tpl-face" data-round={a.shape === 'circle' || undefined}>
      {props.url ? (
        <img src={props.url} alt="" draggable={false} style={{ objectPosition: origin, transformOrigin: origin, transform: `scale(${a.zoom})`, imageRendering: a.pixelated ? 'pixelated' : undefined }} />
      ) : null}
    </div>
  );
}

/**
 * An avatar's frame: the avatar's place (its shape, at the profile's «Размер рамки») stays clear,
 * the player's own avatar shows through it while drawing, and the profile's avatar with the frame on.
 */
export function avatarFrameTemplate(opts: { avatar: ProfileData['avatar']; avatarUrl: string | null; scale: number; labels: { hole: string; preview: string } }): DrawTemplate {
  const scale = frameScaleFor(opts.scale);
  const round = opts.avatar.shape === 'circle';
  return {
    guides(w, h) {
      const r = hole(w, h, scale);
      const d = holePath(w, h, scale, round);
      const font = Math.max(6, Math.round(w / 18));
      return (
        <>
          <defs>
            <clipPath id="draw-tpl-hole">
              <path d={d} />
            </clipPath>
          </defs>
          {opts.avatarUrl ? (
            <image href={opts.avatarUrl} x={r.x} y={r.y} width={r.w} height={r.h} preserveAspectRatio="xMidYMid slice" clipPath="url(#draw-tpl-hole)" opacity="0.55" />
          ) : (
            <>
              <path d={d} fill={ACCENT} opacity="0.12" />
              <text x={w / 2} y={h / 2} fontSize={font} textAnchor="middle" dominantBaseline="middle" className="draw-tpl-text">
                {opts.labels.hole}
              </text>
            </>
          )}
          <Dashed d={d} />
        </>
      );
    },
    allowed(w, h) {
      const { c, g } = sheet(w, h);
      g.fill(new Path2D(holePath(w, h, scale, round)));
      return c;
    },
    preview(picture) {
      return (
        <div className="draw-tpl-preview">
          <span className="tiny muted">{opts.labels.preview}</span>
          <div className="draw-tpl-avatars">
            {[112, 48].map((size) => (
              <div key={size} className="draw-tpl-avatar" style={{ width: size, height: size }}>
                <AvatarFace url={opts.avatarUrl} avatar={opts.avatar} />
                {picture && <img className="draw-tpl-frame" src={picture} alt="" draggable={false} style={{ width: `${scale * 100}%`, height: `${scale * 100}%` }} />}
              </div>
            ))}
          </div>
        </div>
      );
    },
  };
}

// ---- a panels' 9-slice frame ----

/** The corners of a template panel frame: a third of its side. */
export const panelSlice = (side: number): number => Math.max(1, Math.round(side / 3));
export const PANEL_SIZES = [24, 48, 96] as const;
export const PANEL_START = 48;

/**
 * A panels' frame, cut in 9: the corners (a third of the side) stay as drawn, the edges stretch.
 * The cut lines show over the canvas; the middle is free to draw when the look fills the panel with
 * it, kept clear when not. The preview shows a wide and a small panel, as the look draws them.
 */
export function panelFrameTemplate(opts: { image: LookParts['panels']['image']; labels: { middle: string; preview: string; text: string } }): DrawTemplate {
  const img = opts.image;
  return {
    sizes: PANEL_SIZES,
    guides(w, h) {
      const s = Math.min(panelSlice(w), panelSlice(h));
      const corners = [
        [0, 0],
        [w - s, 0],
        [0, h - s],
        [w - s, h - s],
      ];
      const font = Math.max(3, Math.round(w / 14));
      return (
        <>
          {corners.map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x} y={y} width={s} height={s} fill={PINK} opacity="0.22" />
          ))}
          {!img.fill && (
            <>
              <rect x={s} y={s} width={w - 2 * s} height={h - 2 * s} fill={ACCENT} opacity="0.1" />
              <text x={w / 2} y={h / 2} fontSize={font} textAnchor="middle" dominantBaseline="middle" className="draw-tpl-text">
                {opts.labels.middle}
              </text>
            </>
          )}
          <Dashed d={`M${s} 0V${h}M${w - s} 0V${h}M0 ${s}H${w}M0 ${h - s}H${w}`} />
        </>
      );
    },
    allowed: img.fill
      ? undefined
      : (w, h) => {
          const s = Math.min(panelSlice(w), panelSlice(h));
          const { c, g } = sheet(w, h);
          g.fillRect(s, s, w - 2 * s, h - 2 * s);
          return c;
        },
    preview(picture, w, h) {
      const s = Math.min(panelSlice(w), panelSlice(h));
      const style: CSSProperties = picture
        ? {
            borderStyle: 'solid',
            borderWidth: img.width,
            borderImageSource: `url(${picture})`,
            borderImageSlice: `${s}${img.fill ? ' fill' : ''}`,
            borderImageWidth: `${img.width}px`,
            borderImageRepeat: img.repeat,
            imageRendering: img.pixelated ? 'pixelated' : undefined,
          }
        : {};
      return (
        <div className="draw-tpl-preview">
          <span className="tiny muted">{opts.labels.preview}</span>
          <div className="draw-tpl-panels">
            <div className="draw-tpl-panel draw-tpl-panel-wide" style={style}>
              <span className="small">{opts.labels.text}</span>
            </div>
            <div className="draw-tpl-panel draw-tpl-panel-small" style={style}>
              <span className="small">{opts.labels.text}</span>
            </div>
          </div>
        </div>
      );
    },
  };
}
