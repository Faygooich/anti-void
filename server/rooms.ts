import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, ROOM_CODE_PREFIX } from '../src/config/net';
import { subspaceSchema } from '../src/model/schemas';
import { RoomAuthority } from '../src/network/authority/RoomAuthority';
import type { SubspaceData } from '../src/types/subspace';
import { debounce } from '../src/utils/timing';
import type { FsAssetRepository } from './fsAssets';

interface StoredRoom {
  code: string;
  ownerTokenHash: string;
  version: number;
  createdAt: string;
  subspace: SubspaceData;
}

const storedRoomSchema = z.object({
  code: z.string().regex(/^AV-[0-9A-Z]{6}$/),
  ownerTokenHash: z.string().regex(/^[0-9a-f]{64}$/),
  version: z.number().int().min(0),
  createdAt: z.string(),
  subspace: subspaceSchema,
});

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

function newCode(): string {
  const bytes = randomBytes(ROOM_CODE_LENGTH);
  let code = '';
  for (const b of bytes) code += ROOM_CODE_ALPHABET[b & 31];
  return ROOM_CODE_PREFIX + code;
}

/**
 * Server-hosted subspaces. Each one is a RoomAuthority that keeps running with nobody online
 * and is written to disk after changes, so a room outlives its creator's tab and server restarts.
 */
export class RoomRegistry {
  private rooms = new Map<string, { authority: RoomAuthority; stored: StoredRoom }>();

  constructor(
    private readonly dir: string,
    private readonly assets: FsAssetRepository,
    private readonly maxRooms: number,
    private readonly saveDebounceMs: number,
  ) {}

  get size(): number {
    return this.rooms.size;
  }

  async load(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    for (const file of await readdir(this.dir)) {
      if (!file.endsWith('.json')) continue;
      try {
        const parsed = storedRoomSchema.safeParse(JSON.parse(await readFile(path.join(this.dir, file), 'utf8')));
        if (parsed.success) this.open(parsed.data);
        else console.warn(`skipping ${file}: invalid room file`);
      } catch (err) {
        console.warn(`skipping ${file}:`, err);
      }
    }
  }

  get(code: string): RoomAuthority | undefined {
    return this.rooms.get(code)?.authority;
  }

  /** Creates a room from an uploaded subspace. Returns the code and a fresh owner token. */
  async create(subspace: SubspaceData, existingToken: string | null): Promise<{ code: string; ownerToken: string; authority: RoomAuthority } | null> {
    if (this.rooms.size >= this.maxRooms) return null;
    let code = newCode();
    while (this.rooms.has(code)) code = newCode();
    const ownerToken = existingToken ?? randomBytes(24).toString('hex');
    const stored: StoredRoom = { code, ownerTokenHash: hashToken(ownerToken), version: 0, createdAt: new Date().toISOString(), subspace };
    const authority = this.open(stored);
    await this.save(stored);
    return { code, ownerToken, authority };
  }

  private open(stored: StoredRoom): RoomAuthority {
    const persist = debounce(() => void this.save(stored), this.saveDebounceMs);
    const authority = new RoomAuthority({
      code: stored.code,
      subspace: stored.subspace,
      version: stored.version,
      assets: this.assets,
      checkOwnerToken: (token) => {
        const a = Buffer.from(hashToken(token), 'hex');
        const b = Buffer.from(stored.ownerTokenHash, 'hex');
        return a.length === b.length && timingSafeEqual(a, b);
      },
      onWorldChanged: (subspace, version) => {
        stored.subspace = subspace as SubspaceData;
        stored.version = version;
        persist();
      },
      onPlayersChanged: (n) => console.log(`[${stored.code}] ${n} online`),
      log: (m) => console.log(`[${stored.code}] ${m}`),
    });
    this.rooms.set(stored.code, { authority, stored });
    return authority;
  }

  private async save(stored: StoredRoom): Promise<void> {
    const file = path.join(this.dir, `${stored.code}.json`);
    // Write-then-rename so a crash never leaves a half-written room file.
    await writeFile(file + '.tmp', JSON.stringify(stored));
    await rename(file + '.tmp', file);
  }
}
