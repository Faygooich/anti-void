/**
 * Which build this is. `npm run build` makes the server build (accounts, database, rooms on an
 * Anti-void server); `npm run build:pages` makes the GitHub Pages build (everything in the
 * browser, rooms hosted from the owner's tab over WebRTC).
 */
export const IS_PAGES = import.meta.env.VITE_TARGET === 'pages';
