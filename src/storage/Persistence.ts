import { STORAGE } from '../config/storage';
import { characterSchema, subspaceSchema } from '../model/schemas';
import type { CharacterData } from '../types/character';
import type { SubspaceData } from '../types/subspace';
import { newId } from '../utils/random';
import { debounce, nowIso, type Debounced } from '../utils/timing';
import { AssetStore } from './AssetStore';
import { openKv, type Kv } from './db';

/** Where the character editor was, so a restored draft reopens on the same step and part. */
export interface EditorState {
  step: 'body' | 'character';
  selectedPart: string;
}

interface CharacterRecord {
  character: CharacterData;
  editor: EditorState | null;
  savedAt: string;
}

interface SubspaceRecord {
  subspace: SubspaceData;
  savedAt: string;
}

/** A room this browser created on a server; the token is what lets it edit the room later. */
export interface ServerRoomRecord {
  serverUrl: string;
  code: string;
  ownerToken: string;
  name: string;
  createdAt: string;
}

/** The last thing the user was doing, for "continue where I left off". */
export interface LastState {
  screen: 'home' | 'editor' | 'game';
  at: string;
}

const META = {
  playerId: 'playerId',
  lastSubspaceId: 'lastSubspaceId',
  serverRooms: 'serverRooms',
  lastState: 'lastState',
  serverUrl: 'serverUrl',
  hosting: 'hosting',
} as const;

/**
 * Everything the app keeps on this device, in IndexedDB: the draft and final Матия, the current
 * subspace, assets, editor state and small metadata. Saves are debounced — they follow changes,
 * not individual input events — and flushed when the page is hidden.
 */
export class Persistence {
  readonly assets: AssetStore;
  private readonly saveDraftDebounced: Debounced<[CharacterData, EditorState]>;
  private readonly saveSubspaceDebounced: Debounced<[SubspaceData]>;
  onSaved: ((what: 'draft' | 'subspace') => void) | null = null;

  private constructor(private readonly kv: Kv) {
    this.assets = new AssetStore(kv);
    this.saveDraftDebounced = debounce((c, e) => void this.saveDraftNow(c, e), STORAGE.characterDebounceMs);
    this.saveSubspaceDebounced = debounce((s) => void this.saveSubspaceNow(s), STORAGE.subspaceDebounceMs);
    if (typeof window !== 'undefined') {
      const flush = () => this.flush();
      window.addEventListener('pagehide', flush);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
      });
    }
  }

  static async open(kv?: Kv): Promise<Persistence> {
    return new Persistence(kv ?? (await openKv()));
  }

  get persistent(): boolean {
    return this.kv.persistent;
  }

  flush(): void {
    this.saveDraftDebounced.flush();
    this.saveSubspaceDebounced.flush();
  }

  // ── identity ────────────────────────────────────────────────
  async playerId(): Promise<string> {
    const existing = await this.kv.get<string>('meta', META.playerId);
    if (existing) return existing;
    const id = newId('p_');
    await this.kv.put('meta', META.playerId, id);
    return id;
  }

  // ── Матия ───────────────────────────────────────────────────
  saveDraft(character: CharacterData, editor: EditorState): void {
    this.saveDraftDebounced(character, editor);
  }

  private async saveDraftNow(character: CharacterData, editor: EditorState): Promise<void> {
    await this.kv.put<CharacterRecord>('characters', 'draft', { character, editor, savedAt: nowIso() });
    this.onSaved?.('draft');
  }

  async loadDraft(): Promise<{ character: CharacterData; editor: EditorState | null } | null> {
    return this.loadCharacterRecord('draft');
  }

  async deleteDraft(): Promise<void> {
    this.saveDraftDebounced.cancel();
    await this.kv.delete('characters', 'draft');
  }

  async saveFinalCharacter(character: CharacterData): Promise<void> {
    this.saveDraftDebounced.cancel();
    await this.kv.put<CharacterRecord>('characters', 'final', { character, editor: null, savedAt: nowIso() });
    await this.kv.delete('characters', 'draft');
  }

  async loadFinalCharacter(): Promise<CharacterData | null> {
    return (await this.loadCharacterRecord('final'))?.character ?? null;
  }

  private async loadCharacterRecord(key: string): Promise<{ character: CharacterData; editor: EditorState | null } | null> {
    const rec = await this.kv.get<CharacterRecord>('characters', key);
    if (!rec) return null;
    // Rows written by an older build are re-validated rather than trusted.
    const parsed = characterSchema.safeParse(rec.character);
    return parsed.success ? { character: parsed.data, editor: rec.editor ?? null } : null;
  }

  // ── subspace ────────────────────────────────────────────────
  saveSubspace(subspace: SubspaceData): void {
    this.saveSubspaceDebounced(subspace);
  }

  async saveSubspaceNow(subspace: SubspaceData): Promise<void> {
    await this.kv.put<SubspaceRecord>('subspaces', subspace.id, { subspace, savedAt: nowIso() });
    await this.kv.put('meta', META.lastSubspaceId, subspace.id);
    this.onSaved?.('subspace');
  }

  async loadLastSubspace(): Promise<SubspaceData | null> {
    const id = await this.kv.get<string>('meta', META.lastSubspaceId);
    if (!id) return null;
    const rec = await this.kv.get<SubspaceRecord>('subspaces', id);
    if (!rec) return null;
    const parsed = subspaceSchema.safeParse(rec.subspace);
    return parsed.success ? parsed.data : null;
  }

  // ── server rooms ────────────────────────────────────────────
  async serverRooms(): Promise<ServerRoomRecord[]> {
    return (await this.kv.get<ServerRoomRecord[]>('meta', META.serverRooms)) ?? [];
  }

  async addServerRoom(room: ServerRoomRecord): Promise<void> {
    const rooms = (await this.serverRooms()).filter((r) => !(r.code === room.code && r.serverUrl === room.serverUrl));
    await this.kv.put('meta', META.serverRooms, [room, ...rooms].slice(0, 20));
  }

  async serverUrl(): Promise<string | null> {
    return (await this.kv.get<string>('meta', META.serverUrl)) ?? null;
  }

  async setServerUrl(url: string): Promise<void> {
    await this.kv.put('meta', META.serverUrl, url);
  }

  /** Where the owner last chose to host: this tab (P2P) or a server. */
  async hostingPreference(): Promise<'p2p' | 'server' | null> {
    return (await this.kv.get<'p2p' | 'server'>('meta', META.hosting)) ?? null;
  }

  async setHostingPreference(value: 'p2p' | 'server'): Promise<void> {
    await this.kv.put('meta', META.hosting, value);
  }

  // ── last state ──────────────────────────────────────────────
  async setLastState(screen: LastState['screen']): Promise<void> {
    await this.kv.put<LastState>('meta', META.lastState, { screen, at: nowIso() });
  }
}
