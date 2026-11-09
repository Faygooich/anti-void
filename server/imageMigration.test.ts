import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { KISS_DRAWING } from '../src/tutorial/kiss';
import { type ImageMigrationDeps, runImageMigration } from './imageMigration';

const OLD = 'b'.repeat(64);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...new Array<number>(96).fill(0)]);

let dir = '';
afterEach(() => rm(dir, { recursive: true, force: true }));

interface Cell {
  table: string;
  column: string;
  rowid: number;
  text: string;
  subspaceId: string | null;
}

async function setup(live: Set<string>, output: Uint8Array | null = new Uint8Array(10)) {
  dir = await mkdtemp(path.join(tmpdir(), 'image-'));
  for (const id of [OLD, KISS_DRAWING]) await writeFile(path.join(dir, id), PNG);
  const meta = new Map<string, string>();
  const cells: Cell[] = [
    { table: 'subspaces', column: 'data', rowid: 1, text: `{"a":"${OLD}"}`, subspaceId: 'r1' },
    { table: 'guestbook_entries', column: 'drawing', rowid: 2, text: OLD, subspaceId: null },
    { table: 'profile_stickers', column: 'drawing', rowid: 3, text: KISS_DRAWING, subspaceId: null },
  ];
  const touched: string[] = [];
  const put: string[] = [];
  const deps: ImageMigrationDeps = {
    db: {
      assetTextCells: () => cells.map((c) => ({ ...c })),
      setTextCell: (table, column, rowid, text) => void (cells.find((c) => c.table === table && c.rowid === rowid && c.column === column)!.text = text),
      getMeta: (k) => meta.get(k) ?? null,
      setMeta: (k, v) => void meta.set(k, v),
    },
    assets: { dir, has: async (id) => (touched.push(id), true), put: async (id) => void put.push(id) },
    liveIds: () => live,
    compress: async () => output,
  };
  return { deps, cells, touched, put };
}

describe('image migration', () => {
  it('follows a picture into every table and refreshes the original', async () => {
    const s = await setup(new Set());
    await runImageMigration(s.deps);
    expect(s.put).toHaveLength(1);
    expect(s.cells[0]!.text).toContain(s.put[0]!);
    expect(s.cells[1]!.text).toBe(s.put[0]);
    expect(s.touched).toEqual([OLD]);
  });

  it('never touches a file the code knows by its id', async () => {
    const s = await setup(new Set());
    await runImageMigration(s.deps);
    expect(s.cells[2]!.text).toBe(KISS_DRAWING);
  });

  it('leaves an open room for a later pass, but not the other tables', async () => {
    const live = new Set(['r1']);
    const s = await setup(live);
    expect((await runImageMigration(s.deps)).waiting).toBe(1);
    expect(s.cells[0]!.text).toContain(OLD);
    expect(s.cells[1]!.text).not.toBe(OLD);
    live.clear();
    expect((await runImageMigration(s.deps)).waiting).toBe(0);
    expect(s.cells[0]!.text).not.toContain(OLD);
  });

  it('keeps a picture that would not shrink enough', async () => {
    const s = await setup(new Set(), new Uint8Array(95));
    await runImageMigration(s.deps);
    expect(s.cells[1]!.text).toBe(OLD);
  });
});
