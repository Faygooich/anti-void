import { Store } from '../utils/emitter';

export interface PlayerListItem {
  id: string;
  name: string;
  isOwner: boolean;
  isSelf: boolean;
}

export interface Bubble {
  id: number;
  /** Anchor key in `ScreenAnchors`. */
  anchor: string;
  text: string;
  until: number;
}

export interface ShownImage {
  url: string;
  until: number;
}

export interface EditorUiState {
  active: boolean;
  selectedId: string | null;
  placing: boolean;
}

/** Screen-space positions of world things (names, bubbles), updated every frame without React. */
export class ScreenAnchors {
  readonly points = new Map<string, { x: number; y: number; visible: boolean }>();
  set(key: string, x: number, y: number, visible: boolean): void {
    const p = this.points.get(key);
    if (p) {
      p.x = x;
      p.y = y;
      p.visible = visible;
    } else this.points.set(key, { x, y, visible });
  }
  delete(key: string): void {
    this.points.delete(key);
  }
}

/** Everything the React HUD shows about the running game. */
export class GameStores {
  readonly players = new Store<PlayerListItem[]>([]);
  readonly interactHint = new Store<string | null>(null);
  readonly bubbles = new Store<Bubble[]>([]);
  readonly image = new Store<ShownImage | null>(null);
  readonly editor = new Store<EditorUiState>({ active: false, selectedId: null, placing: false });
  readonly anchors = new ScreenAnchors();
  /** Bumps on any user input — the HUD uses it to fade out when idle. */
  readonly activity = new Store(0);
}
