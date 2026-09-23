/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Own PeerServer for signaling instead of the public PeerJS cloud. */
  readonly VITE_PEER_HOST?: string;
  readonly VITE_PEER_PORT?: string;
  readonly VITE_PEER_PATH?: string;
  readonly VITE_PEER_SECURE?: string;
  /** Default Anti-void server (server build). */
  readonly VITE_SERVER_URL?: string;
  /** `pages` for the GitHub Pages (P2P, no server) build. */
  readonly VITE_TARGET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
