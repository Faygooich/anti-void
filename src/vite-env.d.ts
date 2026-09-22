/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Own PeerServer for signaling instead of the public PeerJS cloud. */
  readonly VITE_PEER_HOST?: string;
  readonly VITE_PEER_PORT?: string;
  readonly VITE_PEER_PATH?: string;
  readonly VITE_PEER_SECURE?: string;
  /** Default Anti-void server offered for server-hosted rooms. */
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
