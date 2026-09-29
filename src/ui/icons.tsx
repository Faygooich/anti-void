/**
 * The interface's own icons: 16×16, one line weight, round ends — drawn once here instead of
 * borrowing glyphs (✕ ↑ ▶ …) from whatever font the device has. Sized in `em`, so an icon
 * follows the font size of the button it sits in; colour is `currentColor`.
 */
const PATHS = {
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  edit: (
    <>
      <path d="M10.5 3.5l2 2L6 12H4v-2z" />
      <path d="M9 5l2 2" />
    </>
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
  eye: (
    <>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  crown: <path d="M2.5 12.5h11M3 12.5L2.5 5l3.2 2.8L8 3.5l2.3 4.3L13.5 5 13 12.5z" />,
  list: <path d="M5.5 4.5h8M5.5 8h8M5.5 11.5h8M2.5 4.5h.01M2.5 8h.01M2.5 11.5h.01" />,
  shield: <path d="M8 2l5 2v4c0 3-2.2 5.2-5 6-2.8-.8-5-3-5-6V4z" />,
  cake: (
    <>
      <path d="M3 13.5h10V9H3z" />
      <path d="M3 11c1.2 0 1.6-1 2.5-1s1.3 1 2.5 1 1.6-1 2.5-1 1.3 1 2.5 1" />
      <path d="M8 9V6.5M8 4.5c-.6-.6-.6-1.4 0-2 .6.6.6 1.4 0 2z" />
    </>
  ),
  house: (
    <>
      <path d="M2.5 7.5L8 3l5.5 4.5" />
      <path d="M4 6.5v7h8v-7M6.5 13.5V10h3v3.5" />
    </>
  ),
  people: (
    <>
      <circle cx="6" cy="5.5" r="2" />
      <path d="M2.5 13c0-2.2 1.6-3.8 3.5-3.8s3.5 1.6 3.5 3.8" />
      <circle cx="11" cy="6" r="1.6" />
      <path d="M10.6 9.3c1.7 0 3 1.4 3 3.4" />
    </>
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
} as const;

export type IconName = keyof typeof PATHS;

export function Icon(props: { name: IconName; size?: number | string; className?: string }) {
  const size = props.size ?? '1.1em';
  return (
    <svg className={`icon ${props.className ?? ''}`} viewBox="0 0 16 16" width={size} height={size} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[props.name]}
    </svg>
  );
}
