import { STORAGE } from '../config/storage';
import { characterSchema } from '../model/schemas';
import type { CharacterData } from '../types/character';
import { newId } from '../utils/random';
import { debounce, nowIso, type Debounced } from '../utils/timing';
import { AssetStore } from './AssetStore';
import { openKv, type Kv } from './db';

/** Where the character editor was, so a restored draft reopens on the same step and part. */
export interface EditorState {
  step: 'body' | 'character';
  selectedPart: string;
  /** Where the user was heading when the editor opened (e.g. entering a subspace), as JSON-safe data. */
  intent?: unknown;
}

interface CharacterRecord {
  character: CharacterData;
  editor: EditorState | null;
  savedAt: string;
}

/** The last thing the user was doing, for "continue where I left off". */
export interface LastState {
  screen: 'home' | 'editor' | 'game';
  at: string;
}

const META = {
  playerId: 'playerId',
  lastState: 'lastState',
  serverUrl: 'serverUrl',
} as const;

/**
 * What the app keeps on this device, in IndexedDB: the Матия draft, cached assets, editor state
 * and small metadata (plus the Pages build's own Матии and subspaces, see LocalBackend). Saves are debounced — they follow changes,
 * not individual input events — and flushed when the page is hidden.
 */
export class Persistence {
  readonly assets: AssetStore;
  private readonly saveDraftDebounced: Debounced<[CharacterData, EditorState]>;
  onSaved: ((what: 'draft') => void) | null = null;

  private constructor(readonly kv: Kv) {
    this.assets = new AssetStore(kv);
    this.saveDraftDebounced = debounce((c, e) => void this.saveDraftNow(c, e), STORAGE.characterDebounceMs);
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

  private async loadCharacterRecord(key: string): Promise<{ character: CharacterData; editor: EditorState | null } | null> {
    const rec = await this.kv.get<CharacterRecord>('characters', key);
    if (!rec) return null;
    // Rows written by an older build are re-validated rather than trusted.
    const parsed = characterSchema.safeParse(rec.character);
    return parsed.success ? { character: parsed.data, editor: rec.editor ?? null } : null;
  }

  // ── server ──────────────────────────────────────────────────
  async serverUrl(): Promise<string | null> {
    return (await this.kv.get<string>('meta', META.serverUrl)) ?? null;
  }

  async setServerUrl(url: string): Promise<void> {
    await this.kv.put('meta', META.serverUrl, url);
  }

  // ── last state ──────────────────────────────────────────────
  async setLastState(screen: LastState['screen']): Promise<void> {
    await this.kv.put<LastState>('meta', META.lastState, { screen, at: nowIso() });
  }
}
