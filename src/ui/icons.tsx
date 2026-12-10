/**
 * The interface's own icons: 16×16, one line weight, round ends — drawn once here instead of
 * borrowing glyphs (✕ ↑ ▶ …) from whatever font the device has. Sized in `em`, so an icon
 * follows the font size of the button it sits in; colour is `currentColor`.
 */
import { decorStore } from '../app/season';
import { winterIcon } from './season/seasonArt';
import { useStore } from './hooks';

const PATHS = {
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  plus: <path d="M8 3v10M3 8h10" />,
  more: (
    <>
      <circle cx="3.5" cy="8" r=".55" />
      <circle cx="8" cy="8" r=".55" />
      <circle cx="12.5" cy="8" r=".55" />
    </>
  ),
  // Objects in a room: a box (the subspace cards' count).
  cube: <path d="M8 2.4l5.2 2.6v6L8 13.6 2.8 11V5zM2.8 5L8 7.6 13.2 5M8 7.6v6" />,
  // The pencil's box is (4..12.5, 3.5..12): moved a quarter unit so its middle is the middle of the grid, as it sits in round signs.
  edit: (
    <g transform="translate(-.25 .25)">
      <path d="M10.5 3.5l2 2L6 12H4v-2z" />
      <path d="M9 5l2 2" />
    </g>
  ),
  undo: (
    <>
      <path d="M5 6.5h5a3 3 0 010 6H7" />
      <path d="M7.5 4L5 6.5 7.5 9" />
    </>
  ),
  redo: (
    <>
      <path d="M11 6.5H6a3 3 0 000 6h3" />
      <path d="M8.5 4L11 6.5 8.5 9" />
    </>
  ),
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  down: <path d="M8 3v10M4 9l4 4 4-4" />,
  left: <path d="M13 8H3M7 4L3 8l4 4" />,
  right: <path d="M3 8h10M9 4l4 4-4 4" />,
  chevron: <path d="M6 3.5L10.5 8 6 12.5" />,
  chevronUp: <path d="M3.5 10L8 5.5l4.5 4.5" />,
  chevronDown: <path d="M3.5 6L8 10.5 12.5 6" />,
  stretch: <path d="M8 2.5v11M5.2 5.2L8 2.5l2.8 2.7M5.2 10.8L8 13.5l2.8-2.7" />,
  grip: (
    <>
      <circle cx="6" cy="4" r=".6" />
      <circle cx="10" cy="4" r=".6" />
      <circle cx="6" cy="8" r=".6" />
      <circle cx="10" cy="8" r=".6" />
      <circle cx="6" cy="12" r=".6" />
      <circle cx="10" cy="12" r=".6" />
    </>
  ),
  cover: (
    <>
      <rect x="2.5" y="3.5" width="11" height="9" rx="1" />
      <path d="M2.5 10l3-3 3 3 2-2 3 3" />
    </>
  ),
  pixels: (
    <>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
      <path d="M2.5 6.2h11M2.5 9.8h11M6.2 2.5v11M9.8 2.5v11" />
    </>
  ),
  settings: (
    <>
      <circle cx="8" cy="8" r="1.9" />
      <path d="M12.32 6.41L14.05 6.65L14.05 9.35L12.32 9.59L12.17 9.93L13.24 11.32L11.32 13.24L9.93 12.17L9.59 12.32L9.35 14.05L6.65 14.05L6.41 12.32L6.07 12.17L4.68 13.24L2.76 11.32L3.83 9.93L3.68 9.59L1.95 9.35L1.95 6.65L3.68 6.41L3.83 6.07L2.76 4.68L4.68 2.76L6.07 3.83L6.41 3.68L6.65 1.95L9.35 1.95L9.59 3.68L9.93 3.83L11.32 2.76L13.24 4.68L12.17 6.07Z" strokeWidth="1.3" />
    </>
  ),
  play: <path d="M5 3.5v9l7-4.5z" />,
  pause: <path d="M5.5 3.5v9M10.5 3.5v9" />,
  prev: <path d="M4 3.5v9M12 3.5v9L6 8z" />,
  next: <path d="M12 3.5v9M4 3.5v9L10 8z" />,
  note: (
    <>
      <path d="M6 12V4l6-1.5V10" />
      <circle cx="4.5" cy="12" r="1.5" />
      <circle cx="10.5" cy="10" r="1.5" />
    </>
  ),
  crayon: (
    <>
      <path d="M3 13l1-3 6.5-6.5 2 2L6 12z" />
      <path d="M9.5 4.5l2 2" />
    </>
  ),
  // A magnifier: the search of «Мои Матии».
  search: (
    <>
      <circle cx="7" cy="7" r="4.4" />
      <path d="m10.3 10.3 3.4 3.4" />
    </>
  ),
  eye: (
    <>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  // The same eye shut: a lid and three lashes (a hidden object in the editor's list).
  eyeClosed: (
    <>
      <path d="M1.8 7c1.7 2.4 3.8 3.6 6.2 3.6s4.5-1.2 6.2-3.6" />
      <path d="M4.3 9.4L3.2 11M8 10.6v1.9M11.7 9.4l1.1 1.6" />
    </>
  ),
  lock: (
    <>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.3" />
      <path d="M5.5 7V5a2.5 2.5 0 015 0v2M8 9.6v1.3" />
    </>
  ),
  // The shackle let up and swung open.
  unlock: (
    <>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.3" />
      <path d="M5.5 7V4.6a2.5 2.5 0 014.8-1M8 9.6v1.3" />
    </>
  ),
  crown: <path d="M2.5 12.5h11M3 12.5L2.5 5l3.2 2.8L8 3.5l2.3 4.3L13.5 5 13 12.5z" />,
  list: <path d="M5.5 4.5h8M5.5 8h8M5.5 11.5h8M2.5 4.5h.01M2.5 8h.01M2.5 11.5h.01" />,
  shield: <path d="M8 2l5 2v4c0 3-2.2 5.2-5 6-2.8-.8-5-3-5-6V4z" />,
  star: <path d="M8 2.3l1.75 3.55 3.9.57-2.83 2.75.67 3.88L8 11.22l-3.49 1.83.67-3.88L2.35 6.42l3.9-.57z" />,
  cake: (
    <>
      <path d="M3 13.5h10V9H3z" />
      <path d="M3 11c1.2 0 1.6-1 2.5-1s1.3 1 2.5 1 1.6-1 2.5-1 1.3 1 2.5 1" />
      <path d="M8 9V6.5M8 4.5c-.6-.6-.6-1.4 0-2 .6.6.6 1.4 0 2z" />
    </>
  ),
  // house and people are drawn 3..13.5 / 3.5..13 high: a quarter unit up puts their middle on the grid's (badges are round).
  house: (
    <g transform="translate(0 -.25)">
      <path d="M2.5 7.5L8 3l5.5 4.5" />
      <path d="M4 6.5v7h8v-7M6.5 13.5V10h3v3.5" />
    </g>
  ),
  people: (
    <g transform="translate(0 -.25)">
      <circle cx="6" cy="5.5" r="2" />
      <path d="M2.5 13c0-2.2 1.6-3.8 3.5-3.8s3.5 1.6 3.5 3.8" />
      <circle cx="11" cy="6" r="1.6" />
      <path d="M10.6 9.3c1.7 0 3 1.4 3 3.4" />
    </g>
  ),
  pin: (
    <>
      <path d="M6 2.5h4M7 2.5v4L4.5 9h7L9 6.5v-4" />
      <path d="M8 9v4.5" />
    </>
  ),
  drawing: (
    <>
      <rect x="2" y="2" width="12" height="12" rx="2" />
      <path d="M4.7 10.3c1.1-2 2.1-3 3.1-1.7.9 1.2 1.9.4 3.5-2.3" />
    </>
  ),
  palette: (
    <>
      <path d="M8 2.5c-3.1 0-5.5 2.4-5.5 5.4s2.4 5.6 5.2 5.6c1 0 1.5-.6 1.3-1.4-.2-.9.3-1.7 1.2-1.7h1.6c1.6 0 2.7-1.1 2.7-2.6 0-3-2.9-5.3-6.5-5.3z" />
      <circle cx="5.3" cy="7.6" r=".5" />
      <circle cx="7.3" cy="5.2" r=".5" />
      <circle cx="10.3" cy="5.6" r=".5" />
    </>
  ),
  grid: <path d="M2.5 2.5h11v11h-11zM6.2 2.5v11M9.8 2.5v11M2.5 6.2h11M2.5 9.8h11" />,
  expand: <path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9" />,
  collapse: <path d="M13.5 2.5L9.5 6.5M9.5 3.5v3h3M2.5 13.5l4-4M3.5 9.5h3v3" />,
  chat: <path d="M3 3.5h10a1 1 0 011 1v6a1 1 0 01-1 1H7.5l-3 2.5v-2.5H3a1 1 0 01-1-1v-6a1 1 0 011-1z" />,
  image: (
    <>
      <path d="M2.5 3.5h11v9h-11z" />
      <path d="M2.5 11l3.5-3.5 3 3 1.5-1.5 3 3" />
      <circle cx="10.5" cy="6" r="1" />
    </>
  ),
  camera: (
    <>
      <path d="M2 5h3l1.2-2h3.6L11 5h3v8H2z" />
      <circle cx="8" cy="8.8" r="2.4" />
    </>
  ),
  // The drawing editor's tools.
  pixelPen: (
    <>
      <path d="M2.5 13.5h3v-3h3v-3h3v-3h2" />
      <path d="M2.5 13.5v-3h3" />
    </>
  ),
  marker: (
    <>
      <path d="M6 10l5.5-5.5 2 2L8 12z" />
      <path d="M6 10l-1.5 3.5L8 12" />
      <path d="M9.5 13.5h4" />
    </>
  ),
  // Icons to pick for a brush of one's own: an ink drop, a pen nib, a feather, a roller, a sparkle.
  brushInk: (
    <>
      <path d="M8 2.5c-1.8 2.8-3.8 5-3.8 7.2A3.8 3.8 0 0 0 8 13.5a3.8 3.8 0 0 0 3.8-3.8c0-2.2-2-4.4-3.8-7.2z" />
      <path d="M6.3 10a1.8 1.8 0 0 0 1.4 1.6" />
    </>
  ),
  brushNib: (
    <>
      <path d="M8 2.5l3.5 4.5L8 13.5 4.5 7z" />
      <path d="M8 13.5V9" />
      <circle cx="8" cy="7.6" r=".9" />
    </>
  ),
  brushFeather: (
    <>
      <path d="M3 13.5L11 5.5" />
      <path d="M4.6 11.9c-.6-3.6 1.6-7.6 8.9-9.4-1 6.9-5 9.6-8.9 9.4z" />
      <path d="M7.4 9.6l2.3.4M9.3 7.4l2 .2" />
    </>
  ),
  brushRoller: (
    <>
      <path d="M3 3.5h8.5v3H3z" />
      <path d="M11.5 5h1.5v3H7.5v2.5" />
      <path d="M6.5 10.5h2v3h-2z" />
    </>
  ),
  brushSparkle: <path d="M8 2.5c.5 3 2 4.5 5 5-3 .5-4.5 2-5 5-.5-3-2-4.5-5-5 3-.5 4.5-2 5-5z" />,
  softBrush: (
    <>
      <path d="M13.5 2.5L8.5 7.5" />
      <path d="M8.5 7.5c-1.6-.7-3.4.2-3.7 1.9-.3 1.7-1 2.8-2.3 3.6 2.4.5 4.8-.1 5.9-1.7.8-1.2.9-2.6.1-3.8z" />
    </>
  ),
  eraser: (
    <>
      <path d="M3 10.3l6.3-6.3a1.4 1.4 0 012 0l2 2a1.4 1.4 0 010 2L7.6 13.7H5.4z" />
      <path d="M5.6 7.7l3.7 3.7M7.6 13.7h6" />
    </>
  ),
  line: (
    <>
      <path d="M4.2 11.8l7.6-7.6" />
      <circle cx="3.3" cy="12.7" r="1.2" />
      <circle cx="12.7" cy="3.3" r="1.2" />
    </>
  ),
  shapes: (
    <>
      <path d="M2.5 7h6v6.5h-6z" />
      <circle cx="10.5" cy="5.5" r="3" />
    </>
  ),
  rect: <path d="M3 4h10v8H3z" />,
  ellipse: <ellipse cx="8" cy="8" rx="5.5" ry="4" />,
  bucket: (
    <>
      <path d="M7 2.8l5 5-4.3 4.3a1.4 1.4 0 01-2 0L2.8 9.2a1.4 1.4 0 010-2z" />
      <path d="M2.6 8.2H12" />
      <path d="M13.5 10.2c.7 1 1.1 1.7 1.1 2.2a1.1 1.1 0 01-2.2 0c0-.5.4-1.2 1.1-2.2z" />
    </>
  ),
  pipette: (
    <>
      <path d="M9.4 4.1l2-2a1.6 1.6 0 012.4 2.4l-2 2" />
      <path d="M8.2 3.9l3.9 3.9M10.8 6.5l-6 6-2.3.6.6-2.3 6-6" />
    </>
  ),
  // The drawing editor's selection: a dashed frame, a lasso's dashed loop with its rope, a magic wand with a spark.
  selRect: <path d="M2.8 3.8h10.4v8.4H2.8z" strokeDasharray="2.4 1.9" />,
  lasso: (
    <>
      <path d="M8 2.8c3 0 5.4 1.4 5.4 3.4S11 9.6 8 9.6 2.6 8.2 2.6 6.2 5 2.8 8 2.8z" strokeDasharray="2.2 1.8" />
      <path d="M5.2 9.2c-.9.9-.8 2.3.3 2.8.9.4 1 1.3.3 2.1" />
    </>
  ),
  wand: (
    <>
      <path d="M2.8 13.2l7-7" />
      <path d="M11.8 2v1.8M11.8 6.6v1.8M8.6 5.2h1.8M13.2 5.2h1.8" />
    </>
  ),
  check: <path d="M3.5 8.5l3 3 6-7" />,
  // Kinds of object in the editor's list: a picture hung on a nail (wall), a box standing in the room (spatial).
  kindWall: (
    <>
      <path d="M5.5 6L8 3l2.5 3" />
      <rect x="3" y="6" width="10" height="7.5" rx="1.2" />
      <path d="M5.2 11.6l2-2.1 1.5 1.4 1.3-1 1.6 1.7" />
    </>
  ),
  kindSpatial: (
    <>
      <path d="M8 2.4l5.3 2.9v5.6L8 13.7l-5.3-2.8V5.3z" />
      <path d="M2.8 5.4L8 8.2l5.2-2.8M8 8.2v5.4" />
    </>
  ),
  // A group: a paper folder with its tab, shut and open.
  folder: (
    <>
      <path d="M2.4 4.2h4l1.4 1.6h5.8v7.4H2.4z" />
      <path d="M2.4 7.4h11.2" />
    </>
  ),
  folderOpen: (
    <>
      <path d="M2.4 13V4.2h4l1.4 1.6h5v1.9" />
      <path d="M2.4 13l2.2-5.3h9.6L12 13z" />
    </>
  ),
  // An NPC: one figure, a head over a body.
  kindNpc: (
    <>
      <circle cx="8" cy="4.6" r="2.2" />
      <path d="M3.8 13.6c.1-2.9 1.9-4.9 4.2-4.9s4.1 2 4.2 4.9" />
    </>
  ),
  // A slightly leaning stroke and a dot under it: drawn by hand, not the font's «!».
  alert: (
    <>
      <path d="M8.4 3.2L7.8 9.6" />
      <path d="M7.6 12.7h.1" />
    </>
  ),
  copy: (
    <>
      <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.5" />
      <path d="M10.5 5.5V4A1.5 1.5 0 009 2.5H4A1.5 1.5 0 002.5 4v5A1.5 1.5 0 004 10.5h1.5" />
    </>
  ),
  trash: (
    <>
      <path d="M3 4.5h10M6.5 4.5V3h3v1.5" />
      <path d="M4.5 4.5l.6 8a1 1 0 001 .9h3.8a1 1 0 001-.9l.6-8" />
    </>
  ),
  // Two objects and the signal going from one to the other.
  signals: (
    <>
      <circle cx="3.5" cy="12" r="1.5" />
      <circle cx="12.5" cy="4" r="1.5" />
      <path d="M4.6 10.6C5.8 7 7.6 5.4 10.4 4.6M8.4 3.6l2 1-1 2" />
    </>
  ),
  // A paper plane, for the game's Telegram channel.
  plane: (
    <>
      <path d="M13.8 2.4L2.3 7.1l4.1 1.5L8 13.4l2.1-3 3.4 2.4z" />
      <path d="M6.4 8.6l7.4-6.2" />
    </>
  ),
  heart: <path d="M8 13C5 11 2.5 8.8 2.5 6.1c0-1.7 1.3-2.9 2.8-2.9 1.2 0 2.1.7 2.7 1.7.6-1 1.5-1.7 2.7-1.7 1.5 0 2.8 1.2 2.8 2.9C13.5 8.8 11 11 8 13z" />,
  link: (
    <>
      <path d="M6.8 9.2l2.4-2.4" />
      <path d="M7.6 4.9l1-1a2.3 2.3 0 013.3 3.3l-1 1M8.4 11.1l-1 1a2.3 2.3 0 01-3.3-3.3l1-1" />
    </>
  ),
  // An arrow leaving a box.
  share: (
    <>
      <path d="M8 10V2.5M5.2 5L8 2.3 10.8 5" />
      <path d="M4.5 7.5H4A1.5 1.5 0 002.5 9v3A1.5 1.5 0 004 13.5h8a1.5 1.5 0 001.5-1.5V9A1.5 1.5 0 0012 7.5h-.5" />
    </>
  ),
  // The transform tool: a cross of arrows, the way the handles stand on an object.
  transform: (
    <>
      <path d="M8 1.8v3.6M8 10.6v3.6M1.8 8h3.6M10.6 8h3.6" />
      <path d="M6.3 3.4L8 1.8l1.7 1.6M6.3 12.6L8 14.2l1.7-1.6M3.4 6.3L1.8 8l1.6 1.7M12.6 6.3L14.2 8l-1.6 1.7" />
      <circle cx="8" cy="8" r="1.5" />
    </>
  ),
  // The colliders' view: a box drawn through, the way their frames stand in the room.
  collider: (
    <>
      <path d="M2.5 6.2h7.3v7.3H2.5zM2.5 6.2L5.6 3h7.3M9.8 6.2L12.9 3v7.3l-3.1 3.2" />
      <path d="M5.6 3v.01" />
    </>
  ),
  // A complaint's flag: a pole and a pennant, drawn in one stroke.
  flag: <path d="M4.5 14V2.5M4.5 3h7.2l-1.6 2.6 1.6 2.6H4.5" />,
  // The «i» of a help badge: a pen stroke with a dot over it (its ring is the badge's own outline).
  info: <path d="M8.2 7.1c-.1 1.6-.4 3-.5 4.6M8.3 4.6v.05" />,
} as const;

export type IconName = keyof typeof PATHS;

export function Icon(props: { name: IconName; size?: number | string; className?: string }) {
  const size = props.size ?? '1.1em';
  // The season's hand-drawn version, when the author has drawn it: the same size and colour (a mask
  // over currentColor), so it is white on ink buttons and the player's colour in the editor as before.
  const art = winterIcon(useStore(decorStore), props.name);
  if (art) {
    const box = typeof size === 'number' ? `${size}px` : size;
    return <span className={`icon icon-art ${props.className ?? ''}`} aria-hidden style={{ width: box, height: box, ['--icon-art' as string]: `url("${art}")` }} />;
  }
  return (
    <svg className={`icon ${props.className ?? ''}`} viewBox="0 0 16 16" width={size} height={size} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[props.name]}
    </svg>
  );
}
