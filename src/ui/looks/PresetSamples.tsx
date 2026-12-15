/**
 * The little pictures on the look pickers' tiles, drawn by hand like the rest of the interface: a
 * plate of each panel style with two lines of "text" on it, and a palette as a blot of its paper
 * with a dot of its accent. Every shape has a fixed seed, so a tile looks the same on every render.
 */
import { outlinePath, penStroke, stairPath } from '../sketch/handDrawn';
import type { PanelStyle } from '../../model/profile';

const W = 64;
const H = 38;
type Pt = readonly [number, number];

/** Two short scribbles: what a plate's text looks like from afar. */
function Words(props: { x: number; y: number; w: number; seed: string; ink?: string }) {
  const { x, y, w, seed } = props;
  return (
    <g stroke={props.ink ?? 'var(--ink-soft)'} strokeWidth={1.6} fill="none" strokeLinecap="round">
      <path d={penStroke([[x, y], [x + w, y]], `${seed}-a`)} />
      <path d={penStroke([[x, y + 6], [x + w * 0.62, y + 6]], `${seed}-b`)} />
    </g>
  );
}

/** A pixel plate: a box with every corner one step in, the line a little unsteady. */
const stepped = (x0: number, y0: number, x1: number, y1: number, s: number): Pt[] => [
  [x0 + s, y0], [x1 - s, y0], [x1 - s, y0 + s], [x1, y0 + s], [x1, y1 - s], [x1 - s, y1 - s], [x1 - s, y1],
  [x0 + s, y1], [x0 + s, y1 - s], [x0, y1 - s], [x0, y0 + s], [x0 + s, y0 + s], [x0 + s, y0],
];

export function PanelStyleSample(props: { style: PanelStyle }) {
  const s = props.style;
  const seed = `pf-sample-${s}`;
  const box = outlinePath({ w: W - 6, h: H - 6, radius: s === 'notebook' ? 4 : s === 'retro' ? 2 : s === 'sketch' || s === 'outline2' ? 12 : 9, seed });
  const plate = (
    <g transform="translate(3 3)">
      <path d={box} fill="var(--surface-solid)" stroke="var(--ink)" strokeWidth={1.3} />
    </g>
  );
  return (
    <svg className="pf-sample" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden>
      {s === 'sketch' && (
        <>
          <g transform="translate(3 3)">
            <path d={box} fill="var(--surface-solid)" stroke="var(--ink-soft)" strokeWidth={1} />
          </g>
          <Words x={12} y={15} w={36} seed={seed} />
        </>
      )}
      {s === 'modern' && (
        <>
          {/* The plain box it is: ruled corners, no pen, next to «Набросок». */}
          <rect x={3.5} y={3.5} width={W - 7} height={H - 7} rx={9} fill="var(--surface-solid)" stroke="var(--ink)" strokeWidth={1.2} />
          <Words x={12} y={15} w={36} seed={seed} />
        </>
      )}
      {s === 'pixel' && (
        <>
          <path d={penStroke(stepped(5, 5, W - 5, H - 5, 4), seed)} fill="var(--surface-solid)" stroke="var(--ink)" strokeWidth={2.4} strokeLinejoin="round" />
          <Words x={13} y={16} w={34} seed={seed} />
        </>
      )}
      {s === 'retro' && (
        <>
          {plate}
          <g stroke="var(--ink)" fill="none" strokeLinecap="round">
            <path d={penStroke([[4, 12], [W - 4, 12]], `${seed}-bar`)} strokeWidth={1.2} />
            <path d={penStroke([[W - 12, 6], [W - 8, 9.5]], `${seed}-x1`)} strokeWidth={1.2} />
            <path d={penStroke([[W - 12, 9.5], [W - 8, 6]], `${seed}-x2`)} strokeWidth={1.2} />
          </g>
          <Words x={11} y={20} w={38} seed={seed} />
        </>
      )}
      {s === 'notebook' && (
        <>
          {plate}
          <g stroke="var(--line-strong)" strokeWidth={0.8} fill="none">
            {[12, 19, 26].map((y) => <path key={y} d={penStroke([[5, y], [W - 5, y]], `${seed}-r${y}`)} />)}
          </g>
          <path d={penStroke([[14, 5], [14, H - 5]], `${seed}-margin`)} stroke="#c95c5c" strokeWidth={1} fill="none" opacity={0.75} />
          <Words x={19} y={15} w={32} seed={seed} />
        </>
      )}
      {s === 'outline' && (
        <>
          <g transform="translate(3 3)">
            <path d={box} fill="none" stroke="var(--ink)" strokeWidth={2.2} />
          </g>
          <Words x={12} y={15} w={36} seed={seed} />
        </>
      )}
      {s === 'pixel2' && (
        <g shapeRendering="crispEdges">
          {/* Crisp cells, corners two steps in, a pixel shadow. */}
          <path d={stairPath(6, 6, W - 4, H - 4, 3)} fill="var(--line-strong)" />
          <path d={stairPath(3, 3, W - 7, H - 7, 3)} fill="var(--surface-solid)" />
          <path d={stairPath(3, 3, W - 7, H - 7, 3) + stairPath(6, 6, W - 10, H - 10, 3)} fill="var(--ink)" fillRule="evenodd" />
          <Words x={12} y={15} w={34} seed={seed} />
        </g>
      )}
      {s === 'retro2' && (
        <g shapeRendering="crispEdges">
          {/* A little window of old Windows: grey, bevelled, a navy title bar with a close box. */}
          <rect x={3} y={3} width={W - 6} height={H - 6} fill="#0a0a0a" />
          <rect x={3} y={3} width={W - 7} height={H - 7} fill="#fff" />
          <rect x={4} y={4} width={W - 8} height={H - 8} fill="#808080" />
          <rect x={4} y={4} width={W - 9} height={H - 9} fill="#c0c0c0" />
          <rect x={6} y={6} width={W - 12} height={8} fill="url(#pf-retro2-bar)" />
          <rect x={W - 13} y={7} width={6} height={6} fill="#c0c0c0" />
          <path d={`M${W - 12} 8l4 4m0 -4l-4 4`} stroke="#000" strokeWidth={1} shapeRendering="auto" />
          <defs>
            <linearGradient id="pf-retro2-bar">
              <stop offset="0" stopColor="#000080" />
              <stop offset="1" stopColor="#1084d0" />
            </linearGradient>
          </defs>
          <Words x={11} y={21} w={38} seed={seed} ink="#000" />
        </g>
      )}
      {s === 'outline2' && (
        <>
          <g transform="translate(3 3)">
            <path d={box} fill="none" stroke="var(--ink)" strokeWidth={2.4} />
          </g>
          <Words x={12} y={15} w={36} seed={seed} />
        </>
      )}
      {s === 'none' && (
        <>
          <g transform="translate(3 3)">
            <path d={box} fill="none" stroke="var(--line-strong)" strokeWidth={1.1} strokeDasharray="3 3.5" />
          </g>
          <Words x={12} y={15} w={36} seed={seed} ink="var(--ink)" />
        </>
      )}
    </svg>
  );
}

const SW = 26;

/** A palette: a blot of its paper with a smaller blot of its accent on it. */
export function PaletteSwatch(props: { id: string; paper: string; accent: string }) {
  const seed = `pf-palette-${props.id}`;
  return (
    <svg className="pf-swatch" viewBox={`0 0 ${SW} ${SW}`} width={SW} height={SW} aria-hidden>
      <path d={outlinePath({ w: SW - 2, h: SW - 2, radius: SW / 2, seed })} fill={props.paper} stroke="var(--ink)" strokeWidth={1.2} />
      <g transform="translate(13 12)">
        <path d={outlinePath({ w: 12, h: 12, radius: 6, seed: `${seed}-dab` })} fill={props.accent} stroke="var(--ink)" strokeWidth={1} />
      </g>
    </svg>
  );
}
