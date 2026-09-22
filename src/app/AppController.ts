import { normalizeRoomCode, generateRoomCode } from '../utils/random';
import { createDefaultCharacter } from '../model/character';
import { createEmptySubspace } from '../model/subspace';
import { readSubspace, SubspaceFileError } from '../fileformat/readSubspace';
import { writeSubspace } from '../fileformat/writeSubspace';
import { FILE_EXTENSION } from '../fileformat/format';
import type { MessageKey } from '../i18n/ru';
import type { Params } from '../i18n';
import type { Link } from '../network/link';
import { RoomJoinError, RoomManager, type NetworkSession, type SessionOptions } from '../network/RoomManager';
import { detectSameOriginServer, normalizeServerUrl, probeServer } from '../network/server/ServerConnection';
import { PeerJsSignaling } from '../network/signaling/PeerJsSignaling';
import type { SignalingProvider } from '../network/signaling/SignalingProvider';
import { Persistence, type EditorState, type ServerRoomRecord } from '../storage/Persistence';
import type { CharacterData } from '../types/character';
import type { SubspaceData } from '../types/subspace';
import { downloadBlob, safeFileName } from '../utils/download';
import { Store } from '../utils/emitter';
import type { GameSession } from '../game/GameSession';

/** What the user was on their way to do when the Матия step interrupted them. */
export type Intent = { kind: 'host' } | { kind: 'join'; target: JoinTarget } | { kind: 'home' };

export type JoinTarget =
  | { kind: 'p2p'; code: string }
  | { kind: 'server'; url: string; code: string; ownerToken: string | null }
  | { kind: 'manual'; link: Link };

export type Hosting = 'p2p' | 'server';

export type Screen =
  | { name: 'boot' }
  | { name: 'home' }
  | { name: 'matiaChoice'; intent: Intent }
  | { name: 'editor'; intent: Intent; character: CharacterData; editor: EditorState | null }
  | { name: 'subspaceChoice' }
  | { name: 'join'; prefill: string }
  | { name: 'connecting'; label: MessageKey }
  | { name: 'game'; session: NetworkSession; character: CharacterData };

export type DialogState = { kind: 'draft' } | { kind: 'lastSubspace'; subspace: SubspaceData } | { kind: 'about' } | null;

export type Notify = (key: MessageKey, params?: Params, tone?: 'info' | 'error') => void;

/**
 * The application flow outside React: boot and recovery, Матия creation and loading, hosting
 * (P2P or on a server), joining, saving. Screens only render `screen` and call these methods.
 */
export class AppController {
  readonly screen = new Store<Screen>({ name: 'boot' });
  readonly dialog = new Store<DialogState>(null);
  readonly character = new Store<CharacterData | null>(null);
  /** Code shown right after "Создать сабспейс", used when the room goes live. */
  readonly pendingCode = new Store<string | null>(null);
  readonly hosting = new Store<Hosting>('p2p');
  /** An Anti-void server this page can use (same origin on LAN, or configured). */
  readonly serverUrl = new Store<string | null>(null);
  readonly serverRooms = new Store<ServerRoomRecord[]>([]);
  readonly busy = new Store(false);
  /** The running world, while the game screen is mounted. */
  game: GameSession | null = null;
  persistence!: Persistence;
  private playerId = '';
  private draft: { character: CharacterData; editor: EditorState | null } | null = null;
  private lastSubspace: SubspaceData | null = null;
  /** Replaceable: any SignalingProvider (own PeerServer, WebSocket relay…) can be passed in. */
  constructor(private readonly signaling: SignalingProvider = new PeerJsSignaling()) {}

  private unsubAutosave: (() => void) | null = null;
  notify: Notify = () => undefined;
  defaultName = 'Матия';

  private booting: Promise<void> | null = null;

  /** Idempotent: React StrictMode mounts effects twice in development. */
  boot(): Promise<void> {
    this.booting ??= this.bootOnce();
    return this.booting;
  }

  private async bootOnce(): Promise<void> {
    this.persistence = await Persistence.open();
    if (!this.persistence.persistent) this.notify('storageUnavailable', undefined, 'error');
    this.playerId = await this.persistence.playerId();
    this.draft = await this.persistence.loadDraft();
    this.character.set(await this.persistence.loadFinalCharacter());
    this.lastSubspace = await this.persistence.loadLastSubspace();
    this.serverRooms.set(await this.persistence.serverRooms());

    const params = new URLSearchParams(location.search);
    const serverParam = params.get('server');
    const configured = serverParam ?? (await this.persistence.serverUrl()) ?? import.meta.env.VITE_SERVER_URL ?? null;
    void this.detectServer(configured);

    const join = params.get('join');
    if (join) this.screen.set({ name: 'join', prefill: join });
    else this.screen.set({ name: 'home' });
    this.showRecovery();
  }

  private async detectServer(configured: string | null): Promise<void> {
    const preference = await this.persistence.hostingPreference();
    const same = await detectSameOriginServer();
    if (same) {
      this.serverUrl.set(same);
      // Served by a LAN/VPS server: hosting there is the natural default.
      this.hosting.set(preference ?? 'server');
      return;
    }
    const url = configured ? normalizeServerUrl(configured) : null;
    if (url && (await probeServer(url))) {
      this.serverUrl.set(url);
      if (preference) this.hosting.set(preference);
    }
  }

  setHosting(value: Hosting): void {
    this.hosting.set(value);
    void this.persistence.setHostingPreference(value);
  }

  async setServerUrl(input: string): Promise<boolean> {
    const url = normalizeServerUrl(input);
    if (!url || !(await probeServer(url))) return false;
    this.serverUrl.set(url);
    await this.persistence.setServerUrl(url);
    return true;
  }

  private showRecovery(): void {
    if (this.draft) this.dialog.set({ kind: 'draft' });
    else if (this.character.get() && this.lastSubspace) this.dialog.set({ kind: 'lastSubspace', subspace: this.lastSubspace });
  }

  closeDialog(): void {
    const d = this.dialog.get();
    this.dialog.set(null);
    // After the draft question, offer the last subspace (one gentle question at a time).
    if (d?.kind === 'draft' && this.character.get() && this.lastSubspace) this.dialog.set({ kind: 'lastSubspace', subspace: this.lastSubspace });
  }

  // ── recovery ────────────────────────────────────────────────
  continueDraft(): void {
    const draft = this.draft;
    this.dialog.set(null);
    if (!draft) return;
    this.screen.set({ name: 'editor', intent: { kind: 'home' }, character: draft.character, editor: draft.editor });
  }

  async deleteDraft(): Promise<void> {
    await this.persistence.deleteDraft();
    this.draft = null;
    this.closeDialog();
  }

  openLastSubspace(): void {
    const s = this.lastSubspace;
    this.dialog.set(null);
    if (!s) return;
    this.pendingCode.set(generateRoomCode());
    void this.openSubspace(s);
  }

  newInsteadOfLast(): void {
    this.dialog.set(null);
    this.startCreateSubspace();
  }

  // ── entry points ────────────────────────────────────────────
  home(): void {
    this.screen.set({ name: 'home' });
  }

  startCreateSubspace(): void {
    // Fresh, random code for every new session — never derived from a saved subspace.
    this.pendingCode.set(generateRoomCode());
    if (this.character.get()) this.screen.set({ name: 'subspaceChoice' });
    else this.screen.set({ name: 'matiaChoice', intent: { kind: 'host' } });
  }

  startJoin(prefill = ''): void {
    this.screen.set({ name: 'join', prefill });
  }

  /** Join by code (P2P, or on the configured server when the page came from one). */
  requestJoin(input: string, via: Hosting): string | null {
    const code = normalizeRoomCode(input);
    if (!code) return 'invalidCode';
    const server = this.serverUrl.get();
    const own = this.serverRooms.get().find((r) => r.code === code && r.serverUrl === server);
    const target: JoinTarget = via === 'server' && server ? { kind: 'server', url: server, code, ownerToken: own?.ownerToken ?? null } : { kind: 'p2p', code };
    this.proceed({ kind: 'join', target });
    return null;
  }

  joinManual(link: Link): void {
    this.proceed({ kind: 'join', target: { kind: 'manual', link } });
  }

  rejoinServerRoom(room: ServerRoomRecord): void {
    this.proceed({ kind: 'join', target: { kind: 'server', url: room.serverUrl, code: room.code, ownerToken: room.ownerToken } });
  }

  /** Run an intent — but a Матия comes first. */
  private proceed(intent: Intent): void {
    if (!this.character.get()) {
      this.screen.set({ name: 'matiaChoice', intent });
      return;
    }
    if (intent.kind === 'host') {
      if (!this.pendingCode.get()) this.pendingCode.set(generateRoomCode());
      this.screen.set({ name: 'subspaceChoice' });
    }
    else if (intent.kind === 'join') void this.join(intent.target);
    else this.home();
  }

  // ── Матия ───────────────────────────────────────────────────
  createMatia(intent: Intent): void {
    const base = this.character.get();
    const character = base ? structuredClone(base) : createDefaultCharacter(this.defaultName);
    this.screen.set({ name: 'editor', intent, character, editor: null });
  }

  saveDraft(character: CharacterData, editor: EditorState): void {
    this.persistence.saveDraft(character, editor);
  }

  async loadMatiaFile(file: File, intent: Intent): Promise<void> {
    const result = await this.readFile(file);
    if (!result) return;
    if (!result.character) {
      this.notify('fileInvalid', { detail: 'character.json' }, 'error');
      return;
    }
    await this.persistence.saveFinalCharacter(result.character);
    this.character.set(result.character);
    if (result.subspace) {
      await this.persistence.saveSubspaceNow(result.subspace);
      this.lastSubspace = result.subspace;
    }
    this.notify('matiaLoaded');
    this.proceed(intent);
  }

  /** "Подняться в свой сабспейс": save → build .subspace → download → continue. */
  async finishMatia(character: CharacterData, intent: Intent): Promise<void> {
    this.busy.set(true);
    try {
      const final = { ...character, modifiedAt: new Date().toISOString() };
      await this.persistence.saveFinalCharacter(final);
      this.character.set(final);
      this.draft = null;
      const blob = await writeSubspace({ type: 'character', character: final, subspace: null, version: 1, assets: this.persistence.assets });
      downloadBlob(blob, `${safeFileName(final.name, 'matia')}${FILE_EXTENSION}`);
      const game = this.screen.get();
      if (intent.kind === 'home' && game.name !== 'game') this.proceed({ kind: 'host' });
      else this.proceed(intent);
    } finally {
      this.busy.set(false);
    }
  }

  // ── subspace ────────────────────────────────────────────────
  createNewSubspace(): void {
    const name = this.character.get()?.name ?? this.defaultName;
    void this.openSubspace(createEmptySubspace(name));
  }

  async loadSubspaceFile(file: File): Promise<void> {
    const result = await this.readFile(file);
    if (!result) return;
    if (!result.subspace) {
      this.notify('fileNoSubspace', undefined, 'error');
      return;
    }
    if (!this.character.get() && result.character) {
      await this.persistence.saveFinalCharacter(result.character);
      this.character.set(result.character);
    }
    await this.openSubspace(result.subspace);
  }

  private async readFile(file: File) {
    try {
      const result = await readSubspace(file, this.persistence.assets);
      if (result.missingAssets) this.notify('fileMissingAssets', { count: result.missingAssets });
      return result;
    } catch (err) {
      if (err instanceof SubspaceFileError) {
        if (err.code === 'newer') this.notify('fileNewer', { v: err.detail }, 'error');
        else if (err.code === 'corrupt') this.notify('fileCorrupt', undefined, 'error');
        else this.notify('fileInvalid', { detail: err.detail }, 'error');
      } else this.notify('fileCorrupt', undefined, 'error');
      return null;
    }
  }

  private sessionOptions(): SessionOptions {
    const character = this.character.get();
    if (!character) throw new Error('no Matia');
    return { hello: { playerId: this.playerId, character }, assets: this.persistence.assets };
  }

  async openSubspace(subspace: SubspaceData): Promise<void> {
    const character = this.character.get();
    if (!character) return this.screen.set({ name: 'matiaChoice', intent: { kind: 'host' } });
    await this.persistence.saveSubspaceNow(subspace);
    this.lastSubspace = subspace;
    this.screen.set({ name: 'connecting', label: 'signalingConnecting' });
    try {
      const server = this.serverUrl.get();
      let session: NetworkSession;
      if (this.hosting.get() === 'server' && server) {
        session = await RoomManager.hostServer(server, subspace, this.sessionOptions());
        if (session.ownerToken) {
          await this.persistence.addServerRoom({ serverUrl: server, code: session.code.get(), ownerToken: session.ownerToken, name: subspace.name, createdAt: new Date().toISOString() });
          this.serverRooms.set(await this.persistence.serverRooms());
        }
      } else {
        session = await RoomManager.hostP2P(subspace, this.sessionOptions(), this.signaling, this.pendingCode.get() ?? undefined);
      }
      this.pendingCode.set(null);
      this.enterGame(session, character);
    } catch (err) {
      this.failJoin(err);
    }
  }

  private async join(target: JoinTarget): Promise<void> {
    const character = this.character.get();
    if (!character) return;
    this.screen.set({ name: 'connecting', label: 'connecting' });
    try {
      let session: NetworkSession;
      if (target.kind === 'p2p') session = await RoomManager.joinP2P(target.code, this.sessionOptions(), this.signaling);
      else if (target.kind === 'server') session = await RoomManager.joinServer(target.url, target.code, this.sessionOptions(), target.ownerToken);
      else session = await RoomManager.joinOverLink(target.link, '', this.sessionOptions(), 'p2p', null);
      this.enterGame(session, character);
    } catch (err) {
      this.failJoin(err, target.kind !== 'manual' ? target.code : '');
    }
  }

  private failJoin(err: unknown, code = ''): void {
    const c = err instanceof RoomJoinError ? err.code : 'unreachable';
    const map: Partial<Record<typeof c, MessageKey>> = {
      roomNotFound: 'roomNotFound',
      roomFull: 'roomFull',
      version: 'versionMismatch',
      timeout: 'hostNotResponding',
      signalingFailed: 'signalingFailed',
      unreachable: 'hostNotResponding',
    };
    this.notify(map[c] ?? 'somethingWrong', { code }, 'error');
    this.screen.set(code ? { name: 'join', prefill: code } : { name: 'home' });
  }

  private enterGame(session: NetworkSession, character: CharacterData): void {
    // The owner keeps a local copy of the world, saved after every change.
    if (session.role === 'owner') {
      const state = session.client.state;
      const save = () => this.persistence.saveSubspace(state.subspace as SubspaceData);
      this.unsubAutosave?.();
      const a = state.events.on('op', save);
      const b = state.events.on('reset', save);
      this.unsubAutosave = () => {
        a();
        b();
      };
    }
    const offClosed = session.client.events.on('closed', () => {
      offClosed();
      this.notify(session.role === 'guest' ? 'hostLeft' : 'connectionLost', undefined, 'error');
      this.leaveGame();
    });
    void this.persistence.setLastState('game');
    this.screen.set({ name: 'game', session, character });
  }

  leaveGame(): void {
    const s = this.screen.get();
    this.unsubAutosave?.();
    this.unsubAutosave = null;
    this.persistence.flush();
    if (s.name === 'game') s.session.close();
    this.home();
  }

  async saveSubspaceToFile(session: NetworkSession): Promise<void> {
    const subspace = session.client.state.subspace as SubspaceData;
    const blob = await writeSubspace({
      type: 'subspace',
      character: this.character.get(),
      subspace,
      version: session.client.state.version,
      assets: this.persistence.assets,
    });
    downloadBlob(blob, `${safeFileName(subspace.name, 'subspace')}${FILE_EXTENSION}`);
    this.notify('savedToFile');
  }

  async replaceSubspaceFromFile(session: NetworkSession, file: File): Promise<void> {
    const result = await this.readFile(file);
    if (!result) return;
    if (!result.subspace) return this.notify('fileNoSubspace', undefined, 'error');
    session.client.replaceRoom(result.subspace);
    this.notify('fileLoaded');
  }
}
