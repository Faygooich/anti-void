import { openDB, type IDBPDatabase } from 'idb';
import { STORAGE } from '../config/storage';

export const STORES = ['assets', 'characters', 'subspaces', 'meta', 'matias'] as const;
export type StoreName = (typeof STORES)[number];

/** Key–value access to one object store. */
export interface Kv {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put<T>(store: StoreName, key: string, value: T): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  keys(store: StoreName): Promise<string[]>;
  readonly persistent: boolean;
}

class IdbKv implements Kv {
  readonly persistent = true;
  constructor(private readonly db: IDBPDatabase) {}
  get<T>(store: StoreName, key: string): Promise<T | undefined> {
    return this.db.get(store, key) as Promise<T | undefined>;
  }
  async put<T>(store: StoreName, key: string, value: T): Promise<void> {
    await this.db.put(store, value, key);
  }
  delete(store: StoreName, key: string): Promise<void> {
    return this.db.delete(store, key);
  }
  async keys(store: StoreName): Promise<string[]> {
    return (await this.db.getAllKeys(store)).map(String);
  }
}

/** Used when IndexedDB is blocked; the game still works, it just forgets on reload. */
class MemoryKv implements Kv {
  readonly persistent = false;
  private data = new Map<string, Map<string, unknown>>();
  private store(name: StoreName): Map<string, unknown> {
    let s = this.data.get(name);
    if (!s) this.data.set(name, (s = new Map()));
    return s;
  }
  async get<T>(store: StoreName, key: string): Promise<T | undefined> {
    return this.store(store).get(key) as T | undefined;
  }
  async put<T>(store: StoreName, key: string, value: T): Promise<void> {
    this.store(store).set(key, value);
  }
  async delete(store: StoreName, key: string): Promise<void> {
    this.store(store).delete(key);
  }
  async keys(store: StoreName): Promise<string[]> {
    return [...this.store(store).keys()];
  }
}

export async function openKv(): Promise<Kv> {
  try {
    const db = await openDB(STORAGE.dbName, STORAGE.dbVersion, {
      upgrade(database) {
        // Out-of-line keys everywhere: values stay plain data, keys are ours.
        for (const name of STORES) if (!database.objectStoreNames.contains(name)) database.createObjectStore(name);
      },
    });
    return new IdbKv(db);
  } catch (err) {
    console.warn('IndexedDB unavailable, using memory storage', err);
    return new MemoryKv();
  }
}

export function memoryKv(): Kv {
  return new MemoryKv();
}
