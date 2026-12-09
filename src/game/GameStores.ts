import type { AdminMode } from './admin/commands';
import type { Announcement } from '../network/protocol';
import type { Achievement } from '../types/subspace';
import type { CharacterData } from '../types/character';
import type { PlayerRole } from '../types/player';
import type { HudMode } from '../types/interaction';
import { Store } from '../utils/emitter';

export interface PlayerListItem {
  id: string;
  /** Матия name. */
  name: string;
  /** Account @username (empty without accounts). */
  username: string;
  role: PlayerRole;
  isSelf: boolean;
  /** Server staff, for a small sign (your own comes from your account). */
  rank?: 'admin' | 'moderator';
  /** An invisible admin (staff alone see them, with this mark). */
  hidden?: boolean;
  character: CharacterData;
}

/** A rule's panel at the top of the screen: `since` and `until` are performance.now() ms (until: Infinity = stays). */
export interface Hud {
  key: string;
  /** With its {…} still in: filled in as it is drawn, at `objectId`. */
  label: string;
  objectId?: string;
  mode: HudMode;
  since: number;
  until: number;
}

export interface Bubble {
  id: number;
  /** Anchor key in `ScreenAnchors`. */
  anchor: string;
  text: string;
  until: number;
  /** A line shown at a point of the room rather than over its object. */
  point?: { x: number; y: number; z: number };
}

export interface ShownImage {
  url: string;
  until: number;
  /** Percent of the picture's own size; missing = 100. */
  size?: number;
  /** Percent of the window's width/height from the middle; missing = 0. */
  offsetX?: number;
  offsetY?: number;
  /** A line under the picture; missing = none. */
  caption?: string;
  /** A font reference (as a profile's) and a colour for the caption; missing = the game's own. */
  captionFont?: string;
  captionColor?: string;
}

/** One line of the chat window: someone's message, or a quiet note from the game. */
export interface ChatLine {
  id: string;
  kind: 'chat' | 'system';
  /** Author's Матия name and @username (chat lines). */
  name: string;
  username: string;
  authorId: string;
  /** Chat: the message. System: a message key's params are already applied by the UI. */
  text: string;
  /** System lines: which note it is. */
  system?: 'joined' | 'left' | 'music' | 'muted' | 'staffMuted' | 'chatOff' | 'tooFast' | 'achievement' | AdminNote;
  /** System lines: a second thing they name (an achievement's title). */
  title?: string;
  at: number;
}

/** The admin's own notes about the commands (nobody else sees them). */
export type AdminNote =
  | 'adminOn'
  | 'adminOff'
  | 'adminSize'
  | 'announce'
  | 'adminHelp'
  | 'adminUsage'
  | 'adminUnknown'
  | 'adminGoto'
  | 'adminPulled'
  | 'adminErr_notFound'
  | 'adminErr_self'
  | 'adminErr_staff'
  | 'summoned'
  | 'badgeGiven'
  | 'badgeTaken'
  | 'badgeSame'
  | 'badgeErr'
  | 'adminMoved';

const MUTES_KEY = 'anti-void.chatMutes';

function loadMutes(): Set<string> {
  try {
    const list = JSON.parse(localStorage.getItem(MUTES_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export interface EditorUiState {
  active: boolean;
  /** The one object whose form is open. */
  selectedId: string | null;
  /** The group whose form is open (then no single object is). */
  groupId?: string | null;
  /** Objects picked together with Ctrl+click or «Выбрать несколько», two or more (then neither of the above). */
  multi?: readonly string[];
  /** «Выбрать несколько» is on: a click adds or takes away instead of picking one (for touch). */
  multiMode?: boolean;
  placing: boolean;
  /** Which pick button armed the current pick (null = the object's own "place by click"). */
  pickId: string | null;
  /** What the current pick takes, for the hint: any surface, only the floor, or one surface. */
  pickWhat: PickWhat;
  /** A rule's pipette is armed (its id): the next click on an object picks it instead of selecting it. */
  objectPickId?: string | null;
}

/** `space`: the floor or the top of an object (a spot with a height). */
export type PickWhat = 'any' | 'floor' | 'surface' | 'space';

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
/** Where a Blinkie leads: an @id ("" = not set up yet) and, optionally, the spot to come out at; or out to the main menu. */
export interface PortalRequest {
  handle: string;
  arrival: { x: number; z: number } | null;
  menu?: boolean;
}

export class GameStores {
  readonly players = new Store<PlayerListItem[]>([]);
  /** NPCs whose name shows over their head (anchored as `npc:<id>`). */
  readonly npcNames = new Store<{ id: string; name: string }[]>([]);
  readonly interactHint = new Store<string | null>(null);
  readonly bubbles = new Store<Bubble[]>([]);
  /** Panels at the top of the screen that rules show (a score, a countdown, a progress bar). */
  readonly huds = new Store<Hud[]>([]);
  readonly image = new Store<ShownImage | null>(null);
  readonly editor = new Store<EditorUiState>({ active: false, selectedId: null, placing: false, pickId: null, pickWhat: 'any' });
  readonly anchors = new ScreenAnchors();
  /** How much light the void leaves (1 in the room, towards 0 far out); the names over Матии darken with the picture. Written every frame. */
  readonly voidLight = { value: 1 };
  /** The leaderboard whose card is open (its object id). */
  readonly board = new Store<string | null>(null);
  /** Achievements this player just earned, shown one card at a time at the top. */
  readonly achievementCards = new Store<{ key: number; achievement: Achievement }[]>([]);
  /** Objects whose middle is projected to the screen every frame (as `obj:<id>`), for the signal map. */
  readonly tracked = new Set<string>();
  /** The editor camera is frozen in place. */
  readonly cameraLocked = new Store(false);
  /** Bumps on any user input — the HUD uses it to fade out when idle. */
  readonly activity = new Store(0);
  /** The chat window's lines (only what happened while you were here — nothing is stored). */
  readonly chat = new Store<ChatLine[]>([]);
  /** The admin's modes that are on right now (/noclip, /fly, /moon, /tp). */
  readonly adminModes = new Store<readonly AdminMode[]>([]);
  /** The last admin announcement that arrived (the banner shows it for a while). */
  readonly announcement = new Store<Announcement | null>(null);
  /** People whose chat you hid for yourself (kept in this browser). */
  readonly chatMutes = new Store<Set<string>>(loadMutes());
  /** A room object asked to open the guestbook. */
  readonly guestbookOpen = new Store(0);
  /** A Blinkie wants to take you somewhere (a fresh object each time, so the same one twice still fires). */
  readonly portal = new Store<PortalRequest | null>(null);
  /** The void has let go of the Матия: the app carries her down to Lowerspace. */
  readonly lowerspace = new Store(false);
  /** Looking out of the Матия's eyes, and whether the mouse is held for looking around. */
  readonly firstPerson = new Store(false);
  /** The room's camera is «от первого лица»: there is no stepping out of the eyes. */
  readonly firstPersonOnly = new Store(false);
  /** The room's camera is «свободная»: the HUD shows «К Матии». */
  readonly freeCamera = new Store(false);
  readonly pointerLocked = new Store(false);

  toggleChatMute(id: string): void {
    const next = new Set(this.chatMutes.get());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.chatMutes.set(next);
    try {
      localStorage.setItem(MUTES_KEY, JSON.stringify([...next]));
    } catch {
      /* not critical */
    }
  }
}
