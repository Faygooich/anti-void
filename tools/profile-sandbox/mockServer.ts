/**
 * A pretend Anti-void server inside the page: the game's own client talks to it through `fetch`
 * exactly as to the real one (/api/...), so the profile can be tried where no server is reachable
 * (an artifact page). Only what the profile and the main page need is answered; the rest is 404.
 * Everything is kept in this browser (localStorage) and can be reset.
 */
import { PROTOCOL_VERSION } from '../../src/config/net';
import { APP_VERSION } from '../../src/config/app';
import { CONSENT_VERSION } from '../../src/model/consent';
import { createDefaultCharacter } from '../../src/model/character';
import { emptyProfile, profileMatiaIds, profileRoomIds, profileSchema, type ProfileData, type ProfileView, type ShowcaseRoom } from '../../src/model/profile';
import { BUILTIN_PROFILES } from '../../src/model/profiles';
import { STICKER_COOLDOWN_MS, stickerChangesSchema, stickerDraftSchema, STICKERS_HANGING_MAX, type Sticker } from '../../src/model/stickers';
import type { SubspaceSummary } from '../../src/backend/types';
import type { CharacterData } from '../../src/types/character';
import { sha256Hex } from '../../src/utils/hash';

export const OWNER = 'faygooich';
export const GUEST = 'guest_matia';
export type Identity = 'owner' | 'guest';

const STORE = 'anti-void.profile-sandbox.v1';
const ASSETS = 'anti-void.profile-sandbox.assets.v1';
/** Pictures up to this size are kept across reloads; bigger ones live until the page closes. */
const KEEP_BYTES = 400 * 1024;

type StoredSticker = Sticker & { hanging: boolean; ownerName: string };
interface State {
  users: Record<string, { id: string; username: string; createdAt: string; activeMatiaId: string | null }>;
  profiles: Record<string, ProfileData>;
  matias: Record<string, CharacterData[]>;
  rooms: (ShowcaseRoom & { ownerName: string })[];
  stickers: StoredSticker[];
}

const read = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};
const write = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Full or blocked storage: the sandbox still works until the page closes.
  }
};

export function resetSandbox(): void {
  try {
    localStorage.removeItem(STORE);
    localStorage.removeItem(ASSETS);
  } catch {
    // nothing kept anyway
  }
}

const b64 = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** A drawing for the sample stickers. */
async function doodle(kind: 'heart' | 'star'): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = 200;
  const g = c.getContext('2d')!;
  g.lineWidth = 10;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.beginPath();
  if (kind === 'heart') {
    g.moveTo(100, 165);
    g.bezierCurveTo(20, 110, 25, 40, 70, 42);
    g.bezierCurveTo(90, 43, 100, 60, 100, 70);
    g.bezierCurveTo(100, 60, 110, 43, 130, 42);
    g.bezierCurveTo(175, 40, 180, 110, 100, 165);
    g.fillStyle = '#e05a7b';
    g.fill();
    g.strokeStyle = '#2c2a27';
    g.stroke();
  } else {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 36 : 80;
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      g.lineTo(100 + r * Math.cos(a), 104 + r * Math.sin(a));
    }
    g.closePath();
    g.fillStyle = '#e2a33a';
    g.fill();
    g.strokeStyle = '#2c2a27';
    g.stroke();
  }
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

async function seed(assets: Map<string, { mime: string; bytes: Uint8Array }>): Promise<State> {
  const at = new Date(Date.now() - 40 * 24 * 3600_000).toISOString();
  const owner = { id: 'u_owner', username: OWNER, createdAt: at, activeMatiaId: null as string | null };
  const guest = { id: 'u_guest', username: GUEST, createdAt: at, activeMatiaId: null as string | null };
  const temper = (i: number) => BUILTIN_PROFILES[i % BUILTIN_PROFILES.length]!.id;
  const own = ['Фейга', 'Пушинка', 'Шорох'].map((name, i) => ({ ...createDefaultCharacter(name), profileId: temper(i * 3) }));
  const guests = [{ ...createDefaultCharacter('Гостья'), profileId: temper(5) }];
  owner.activeMatiaId = own[0]!.id;
  guest.activeMatiaId = guests[0]!.id;
  const rooms: State['rooms'] = [
    { id: 's_garden', handle: 'tihiy_sad', name: 'Тихий сад', owner: OWNER, ownerName: OWNER, cover: null, visits: 42, drawings: 7, online: 0 },
    { id: 's_city', handle: 'nochnoy_gorod', name: 'Ночной город', owner: OWNER, ownerName: OWNER, cover: null, visits: 13, drawings: 2, online: 0 },
  ];
  const profile = profileSchema.parse({
    displayName: 'Песочница',
    status: 'Здесь можно трогать всё: это тестовый профиль',
    about: 'Нажми «Редактировать»: имя, статус и «О себе» пишутся прямо на месте, клик по аватарке открывает картинку и рамку, внизу — фон, цвета, плашки и стикеры.\n\nПереключись на «Гость» наверху, чтобы оставить стикер.',
    background: { kind: 'gradient', color: '#fde7ef', color2: '#f6c6d8', angle: 150 },
    colors: { text: '#4a2233', accent: '#d45a86', panel: '#fff6f9', panelOpacity: 0.8 },
    blocks: [
      { id: 'about', type: 'about' },
      { id: 'b_rooms', type: 'rooms', title: '', rooms: rooms.map((r) => ({ id: r.id, note: r.id === 's_garden' ? 'Мой первый сабспейс' : '' })) },
      { id: 'b_matias', type: 'matias', title: '', matias: own.map((m, i) => ({ id: m.id, note: i === 0 ? 'Играю ей чаще всего' : '' })) },
      { id: 'b_stats', type: 'stats', title: '' },
      { id: 'b_text', type: 'text', title: 'Правила', text: 'Оформление: **жирный**, *курсив*, ~~зачёркнутый~~.\nСсылка на игрока: @guest_matia', align: 'left' },
    ],
  });
  const stickers: StoredSticker[] = [];
  for (const [i, kind] of (['heart', 'star'] as const).entries()) {
    const bytes = await doodle(kind);
    const id = await sha256Hex(bytes);
    assets.set(id, { mime: 'image/png', bytes });
    stickers.push({
      id: `st_seed${i}`,
      authorId: guest.id,
      username: GUEST,
      matiaName: 'Гостья',
      drawing: id,
      caption: kind === 'heart' ? 'Какой уютный профиль!' : 'Загляну ещё',
      style: kind === 'heart' ? 'cut' : 'paper',
      place: kind === 'heart' ? { anchor: 'head', x: 0.9, y: 0.55, rot: 12, scale: 0.8 } : { anchor: 'b_text', x: 0.85, y: 0.5, rot: -8, scale: 0.7 },
      pinned: false,
      createdAt: new Date(Date.now() - (2 - i) * 3600_000).toISOString(),
      hanging: true,
      ownerName: OWNER,
    });
  }
  return {
    users: { [OWNER]: owner, [GUEST]: guest },
    profiles: { [OWNER]: profile, [GUEST]: emptyProfile() },
    matias: { [OWNER]: own, [GUEST]: guests },
    rooms,
    stickers,
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}) => json(status, { error, ...extra });

/** Installs the pretend server for this identity; resolves once it is ready. */
export async function installMockServer(identity: Identity): Promise<void> {
  const assets = new Map<string, { mime: string; bytes: Uint8Array }>();
  for (const [id, a] of Object.entries(read<Record<string, { mime: string; b64: string }>>(ASSETS) ?? {})) assets.set(id, { mime: a.mime, bytes: unb64(a.b64) });
  let state = read<State>(STORE);
  if (!state) {
    state = await seed(assets);
    saveAssets();
  }
  const s = state;
  const save = () => write(STORE, s);
  save();
  function saveAssets() {
    const kept: Record<string, { mime: string; b64: string }> = {};
    for (const [id, a] of assets) if (a.bytes.length <= KEEP_BYTES) kept[id] = { mime: a.mime, b64: b64(a.bytes) };
    write(ASSETS, kept);
  }

  const me = () => s.users[identity === 'owner' ? OWNER : GUEST]!;
  // «Правила» + «Согласие» already accepted, so the sandbox opens on the profile, not the consent window.
  const serverUser = () => ({ id: me().id, username: me().username, activeMatiaId: me().activeMatiaId, role: 'user' as const, consent: CONSENT_VERSION });
  const summary = (r: State['rooms'][number]): SubspaceSummary => ({
    id: r.id,
    handle: r.handle,
    name: r.name,
    owner: r.ownerName,
    access: 'public',
    hasPassword: false,
    objectCount: 12,
    drawings: r.drawings,
    visits: r.visits,
    modifiedAt: new Date().toISOString(),
    online: 0,
    openWhenAway: true,
    ownerOnline: false,
    role: r.ownerName === me().username ? 'owner' : 'guest',
    cover: r.cover,
  });
  const hanging = (owner: string) => s.stickers.filter((x) => x.ownerName === owner && x.hanging).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const plain = ({ hanging: _h, ownerName: _o, ...rest }: StoredSticker): Sticker => rest;

  async function answer(method: string, path: string, req: Request): Promise<Response> {
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    const body = async () => (await req.json().catch(() => null)) as unknown;
    if (parts[0] === 'info') return json(200, { app: 'anti-void', version: APP_VERSION, proto: PROTOCOL_VERSION, rooms: 0 });
    if (parts[0] === 'auth') return parts[1] === 'logout' ? json(200, { ok: true }) : json(200, { token: `sandbox-${identity}`, user: serverUser() });
    if (parts[0] === 'guestbook') return json(200, { entries: [] });
    if (parts[0] === 'assets' && parts[1]) {
      const a = assets.get(parts[1]);
      if (method === 'PUT') {
        const bytes = new Uint8Array(await req.arrayBuffer());
        assets.set(parts[1], { mime: req.headers.get('Content-Type') ?? 'application/octet-stream', bytes });
        saveAssets();
        return json(200, { ok: true });
      }
      if (!a) return new Response(null, { status: 404 });
      return new Response(method === 'HEAD' ? null : new Blob([a.bytes], { type: a.mime }), { status: 200, headers: { 'Content-Type': a.mime } });
    }
    if (parts[0] === 'resolve' && parts[1]) {
      const name = parts[1].replace(/^@+/, '').toLowerCase();
      if (s.users[name]) return json(200, { kind: 'user', username: name });
      const room = s.rooms.find((r) => r.handle === name);
      return room ? json(200, { kind: 'room', id: room.id, handle: room.handle }) : err(404, 'notFound');
    }
    if (parts[0] === 'matias') {
      const list = (s.matias[me().username] ??= []);
      if (method === 'GET') return json(200, { matias: list.map((character) => ({ character })) });
      if (method === 'PUT' && parts[1]) {
        const { character } = (await body()) as { character: CharacterData };
        s.matias[me().username] = [...list.filter((m) => m.id !== character.id), character];
        save();
        return json(200, { ok: true });
      }
      if (method === 'DELETE' && parts[1]) {
        s.matias[me().username] = list.filter((m) => m.id !== parts[1]);
        save();
        return json(200, { ok: true });
      }
    }
    if (parts[0] === 'subspaces') {
      if (method === 'GET' && !parts[1]) return json(200, { mine: s.rooms.filter((r) => r.ownerName === me().username).map(summary), shared: [], public: s.rooms.map(summary) });
      if (method === 'PUT' && parts[2] === 'cover') {
        const room = s.rooms.find((r) => r.id === parts[1]);
        if (!room || room.ownerName !== me().username) return err(403, 'forbidden');
        room.cover = ((await body()) as { asset: string | null }).asset;
        save();
        return json(200, { ok: true });
      }
      return err(404, 'roomNotFound');
    }
    if (parts[0] === 'me') {
      if (!parts[1] && method === 'GET') return json(200, { user: serverUser() });
      if (!parts[1] && method === 'PUT') {
        me().activeMatiaId = ((await body()) as { activeMatiaId: string | null }).activeMatiaId;
        save();
        return json(200, { user: serverUser() });
      }
      if (parts[1] === 'notices') return json(200, { renamed: [], staff: [], mustRename: false, badges: [], username: me().username, jail: null });
      if (parts[1] === 'profile' && method === 'PUT') {
        const parsed = profileSchema.safeParse(await body());
        if (!parsed.success) return err(400, 'invalid');
        const profile = parsed.data;
        for (const b of profile.blocks) if (b.type === 'rooms') b.rooms = b.rooms.filter((r) => s.rooms.some((o) => o.id === r.id && o.ownerName === me().username));
        const own = new Set((s.matias[me().username] ?? []).map((m) => m.id));
        for (const b of profile.blocks) if (b.type === 'matias') b.matias = b.matias.filter((m) => own.has(m.id));
        s.profiles[me().username] = profile;
        save();
        return json(200, { profile });
      }
      if (parts[1] === 'stickers') {
        if (parts[2] === 'archive') return json(200, { stickers: s.stickers.filter((x) => x.ownerName === me().username && !x.hanging).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(plain) });
        const parsed = stickerChangesSchema.safeParse(await body());
        if (!parsed.success) return err(400, 'invalid');
        const mine = s.stickers.filter((x) => x.ownerName === me().username);
        const next = mine.filter((x) => !parsed.data.removed.includes(x.id)).map((x) => {
          const c = parsed.data.changed.find((o) => o.id === x.id);
          return c ? { ...x, place: c.place, pinned: c.pinned, hanging: c.hanging } : x;
        });
        if (next.filter((x) => x.hanging).length > STICKERS_HANGING_MAX) return err(400, 'tooMany');
        s.stickers = [...s.stickers.filter((x) => x.ownerName !== me().username), ...next];
        save();
        return json(200, { stickers: hanging(me().username).map(plain) });
      }
    }
    if (parts[0] === 'users' && parts[1]) {
      const name = parts[1].replace(/^@+/, '').toLowerCase();
      const owner = s.users[name];
      if (!owner) return err(404, 'notFound');
      if (parts[2] === 'profile') {
        const profile = s.profiles[name] ?? emptyProfile();
        const rooms: ProfileView['rooms'] = {};
        for (const id of profileRoomIds(profile)) {
          const r = s.rooms.find((o) => o.id === id);
          if (r) rooms[id] = { id: r.id, handle: r.handle, name: r.name, owner: r.owner, cover: r.cover, visits: r.visits, drawings: r.drawings, online: 0 };
        }
        const wanted = new Set(profileMatiaIds(profile));
        const list = s.matias[name] ?? [];
        const view: ProfileView = {
          username: name,
          createdAt: owner.createdAt,
          role: 'user',
          matia: list.find((m) => m.id === owner.activeMatiaId) ?? null,
          profile,
          rooms,
          matias: Object.fromEntries(list.filter((m) => wanted.has(m.id)).map((m) => [m.id, m])),
          activeMatiaId: owner.activeMatiaId,
          stickers: hanging(name).map(plain),
          stats: {
            rooms: s.rooms.filter((r) => r.ownerName === name).length,
            guests: s.rooms.filter((r) => r.ownerName === name).reduce((n, r) => n + r.visits, 0),
            drawings: s.rooms.filter((r) => r.ownerName === name).reduce((n, r) => n + r.drawings, 0),
            stickers: s.stickers.filter((x) => x.ownerName === name && x.authorId !== owner.id).length,
            playedSeconds: name === OWNER ? 37 * 3600 + 1200 : 5400,
            matias: list.length,
          },
          achievements: [],
          // The sandbox has no badges: the plate shows its empty state to the owner.
          badges: [],
        };
        return json(200, view);
      }
      if (parts[2] === 'stickers') {
        const own = name === me().username;
        if (method === 'POST') {
          const parsed = stickerDraftSchema.safeParse(await body());
          if (!parsed.success) return err(400, 'invalid');
          if (!own && !(s.profiles[name] ?? emptyProfile()).stickers.open) return err(403, 'closed');
          const last = Math.max(0, ...s.stickers.filter((x) => x.ownerName === name && x.authorId === me().id).map((x) => Date.parse(x.createdAt)));
          if (!own && last && Date.now() - last < STICKER_COOLDOWN_MS) return err(429, 'tooFast', { retryAt: last + STICKER_COOLDOWN_MS });
          const matia = (s.matias[me().username] ?? []).find((m) => m.id === me().activeMatiaId);
          const sticker: StoredSticker = {
            id: `st_${Math.random().toString(36).slice(2, 12)}`,
            authorId: me().id,
            username: me().username,
            matiaName: matia?.name ?? '',
            ...parsed.data,
            pinned: false,
            createdAt: new Date().toISOString(),
            hanging: true,
            ownerName: name,
          };
          s.stickers.push(sticker);
          const up = hanging(name);
          const archived: string[] = [];
          for (const h of up) {
            if (up.length - archived.length <= STICKERS_HANGING_MAX) break;
            if (h.pinned || h.id === sticker.id) continue;
            archived.push(h.id);
          }
          for (const x of s.stickers) if (archived.includes(x.id)) x.hanging = false;
          save();
          return json(200, { sticker: plain(sticker), archived });
        }
        if (method === 'DELETE' && parts[3]) {
          const x = s.stickers.find((o) => o.id === parts[3] && o.ownerName === name);
          if (!x) return err(404, 'notFound');
          if (!own && x.authorId !== me().id) return err(403, 'forbidden');
          s.stickers = s.stickers.filter((o) => o !== x);
          save();
          return json(200, { ok: true });
        }
      }
    }
    return err(404, 'notFound');
  }

  const real = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return real(input, init);
    // A moment of network, so the game's "loading" states show as they would.
    await new Promise((r) => setTimeout(r, 60));
    return answer(req.method.toUpperCase(), url.pathname.slice('/api'.length) + url.search.replace(/\?.*/, ''), req);
  };
}
