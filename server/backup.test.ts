import { mkdtemp, mkdir, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  backupCaption, backupFileName, backupKind, dueSlot, filesSince, moscowClock, parseTime, parseTimes, runBackup, slotKey, splitIntoParts,
  type FullBackup,
} from './backup';
import type { AppDatabase } from './db';

const utc = (iso: string) => Date.parse(iso);

describe('daily backup schedule', () => {
  it('uses Moscow time, UTC+3', () => {
    expect(moscowClock(utc('2026-09-27T12:00:00Z'))).toEqual({ day: '2026-09-27', minutes: 15 * 60 });
    expect(moscowClock(utc('2026-09-27T22:30:00Z'))).toEqual({ day: '2026-09-28', minutes: 90 });
  });

  it('reads the slots, the first one full', () => {
    expect(parseTimes('09:00, 21:00')).toEqual([540, 1260]);
    expect(() => parseTimes(' , ')).toThrow();
  });

  it('is due from each slot until it is sent, one backup after a downtime', () => {
    const slots = parseTimes('09:00,21:00');
    expect(dueSlot(utc('2026-09-27T05:59:00Z'), slots, '2026-09-26 21:00')).toBeNull();
    expect(dueSlot(utc('2026-09-27T06:00:00Z'), slots, '2026-09-26 21:00')).toEqual({ day: '2026-09-27', minutes: 540 });
    expect(dueSlot(utc('2026-09-27T12:00:00Z'), slots, '2026-09-27 09:00')).toBeNull();
    expect(dueSlot(utc('2026-09-27T18:05:00Z'), slots, '2026-09-27 09:00')).toEqual({ day: '2026-09-27', minutes: 1260 });
    // Down all day: only the evening slot goes out.
    expect(dueSlot(utc('2026-09-27T19:00:00Z'), slots, '2026-09-26 21:00')).toEqual({ day: '2026-09-27', minutes: 1260 });
    expect(dueSlot(utc('2026-09-27T19:00:00Z'), slots, null)).toEqual({ day: '2026-09-27', minutes: 1260 });
    expect(slotKey('2026-09-27', 540)).toBe('2026-09-27 09:00');
  });

  it('is full in the morning and differential over the same day full', () => {
    const slots = [540, 1260];
    const full: FullBackup = { day: '2026-09-27', minutes: 540, startedAt: 1, fileName: 'x' };
    expect(backupKind('2026-09-27', 540, slots, full)).toEqual({ kind: 'full' });
    expect(backupKind('2026-09-27', 1260, slots, full)).toEqual({ kind: 'diff', base: full });
    // The morning full was missed or never made: the evening one is full instead.
    expect(backupKind('2026-09-28', 1260, slots, full)).toEqual({ kind: 'full' });
    expect(backupKind('2026-09-27', 1260, slots, null)).toEqual({ kind: 'full' });
  });

  it('names the archives by slot and kind', () => {
    expect(backupFileName('2026-09-27', 540, 'full')).toBe('anti-void-2026-09-27-0900-full.zip');
    expect(backupFileName('2026-09-27', 1260, 'diff', 2, 3)).toBe('anti-void-2026-09-27-2100-diff-part2of3.zip');
  });

  it('carries only the files written since the full one', () => {
    const f = (name: string, mtimeMs: number) => ({ name, mtimeMs });
    expect(filesSince([f('a', 5), f('b', 10), f('c', 15)], 10).map((x) => x.name)).toEqual(['b', 'c']);
  });

  it('rejects a malformed time', () => {
    expect(() => parseTime('25:00')).toThrow();
    expect(() => parseTime('3pm')).toThrow();
    expect(parseTime('9:05')).toBe(9 * 60 + 5);
  });
});

describe('splitIntoParts', () => {
  it('keeps each part under the limit, in order', () => {
    const f = (size: number) => ({ size });
    expect(splitIntoParts([f(10), f(30), f(50), f(20), f(90)], 60).map((p) => p.map((x) => x.size))).toEqual([[10, 30], [50], [20], [90]]);
    expect(splitIntoParts([], 60)).toEqual([]);
  });
});

describe('backupCaption', () => {
  const base = {
    day: '2026-09-27', minutes: 15 * 60, part: 1, parts: 1, fileName: 'anti-void-2026-09-27.zip',
    archiveBytes: 3 * 1024 * 1024, files: 12, dataBytes: 5 * 1024 * 1024,
    stats: { users: 12, matias: 30, subspaces: 8, guestbook: 5 },
    kind: { kind: 'full' } as const,
  };

  it('shows the counts with the change since the last backup', () => {
    const text = backupCaption({ ...base, previous: { users: 10, matias: 31, subspaces: 8, guestbook: 5 } });
    expect(text).toContain('27 сентября 2026, 15:00 МСК');
    expect(text).toContain('Аккаунты — <b>12</b> <i>(+2)</i>');
    expect(text).toContain('Матии — <b>30</b> <i>(−1)</i>');
    expect(text).toContain('Подпространства — <b>8</b>\n');
    expect(text).toContain('3,0 МБ');
  });

  it('keeps later parts short', () => {
    const text = backupCaption({ ...base, previous: null, part: 2, parts: 3 });
    expect(text.split('\n')).toHaveLength(3);
    expect(text).toContain('Часть <b>2</b> из 3');
  });

  it('tells which full backup a differential one goes over', () => {
    const base2 = { day: '2026-09-27', minutes: 540, startedAt: 0, fileName: 'anti-void-2026-09-27-0900-full.zip' };
    const text = backupCaption({ ...base, previous: null, kind: { kind: 'diff', base: base2 } });
    expect(text).toContain('разностный');
    expect(text).toContain('Только новое с полного <code>anti-void-2026-09-27-0900-full.zip</code>');
  });
});

describe('runBackup', () => {
  it('sends everything when full and only the new files over it when differential', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'av-backup-'));
    try {
      await mkdir(path.join(dir, 'assets'));
      const old = path.join(dir, 'assets', 'old');
      await writeFile(old, 'old');
      await writeFile(path.join(dir, 'anti-void.db'), 'live');
      const meta = new Map<string, string>();
      const db = {
        snapshotTo: (file: string) => writeFile(file, 'snapshot'),
        stats: () => ({ users: 1, matias: 1, subspaces: 1, guestbook: 0 }),
        getMeta: (k: string) => meta.get(k) ?? null,
        setMeta: (k: string, v: string) => void meta.set(k, v),
      } as unknown as AppDatabase;
      const sent: { name: string; files: string[]; caption: string }[] = [];
      const send = async (_s: unknown, name: string, bytes: Buffer, caption: string) => {
        const zip = await JSZip.loadAsync(bytes);
        sent.push({ name, files: Object.keys(zip.files).sort(), caption });
      };
      const settings = { token: 't', chatId: 'c', time: '09:00,21:00' };
      const t0 = Date.now();
      await utimes(old, new Date(t0 - 60_000), new Date(t0 - 60_000));
      const full = await runBackup(db, dir, settings, { day: '2026-09-27', minutes: 540 }, { kind: 'full' }, t0, send);
      await writeFile(path.join(dir, 'assets', 'new'), 'new');
      await runBackup(db, dir, settings, { day: '2026-09-27', minutes: 1260 }, { kind: 'diff', base: full }, t0 + 1000, send);

      expect(sent[0]!.name).toBe('anti-void-2026-09-27-0900-full.zip');
      expect(sent[0]!.files).toEqual(expect.arrayContaining(['README.txt', 'anti-void.db', 'assets/old']));
      expect(sent[1]!.name).toBe('anti-void-2026-09-27-2100-diff.zip');
      expect(sent[1]!.files).toContain('assets/new');
      expect(sent[1]!.files).not.toContain('assets/old');
      expect(sent[1]!.files).toContain('anti-void.db');
      expect(sent[1]!.caption).toContain('anti-void-2026-09-27-0900-full.zip');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
