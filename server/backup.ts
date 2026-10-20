/**
 * Backups to a Telegram channel at the BACKUP_TIME slots (Moscow time, "09:00,21:00" by default).
 * The first slot of the day is a full backup: a consistent snapshot of the database (accounts,
 * every Матия, subspaces, guestbooks, bans) plus every uploaded image and music file. The later
 * slots are differential: the database snapshot plus only the files written since the last full
 * one, so a restore always needs exactly two backups, the last full and the newest differential.
 *
 * The Bot API takes files up to 50 MB, so a bigger backup goes out as several standalone zips;
 * unpacking every part of the full backup and then of the differential one into an empty DATA_DIR
 * restores the server.
 */
import { readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import type { AppDatabase } from './db';

/** Moscow has no daylight saving time: always UTC+3. */
const MSK_OFFSET_MS = 3 * 3600_000;
/** Under the Bot API's 50 MB upload limit with room for the zip's own overhead. */
export const PART_LIMIT_BYTES = 45 * 1024 * 1024;
const CHECK_EVERY_MS = 60_000;
const RETRY_AFTER_MS = 30 * 60_000;
const META_LAST_SLOT = 'backup.lastSlot';
const META_LAST_FULL = 'backup.lastFull';
const DEFAULT_TIMES = '09:00,21:00';
const META_LAST_STATS = 'backup.lastStats';
/** Live database files: they go into the backup as the snapshot, never copied as they are. */
const DB_FILE = 'anti-void.db';
const SKIP = new Set([DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`, `${DB_FILE}-journal`]);

export interface BackupSettings {
  token: string;
  chatId: string;
  /** "HH:MM" slots, Moscow time, comma-separated; the first is the full backup. */
  time: string;
}

/** The last full backup, which the differential ones are unpacked over. */
export interface FullBackup {
  day: string;
  minutes: number;
  /** When its snapshot was taken: a differential backup carries the files written since. */
  startedAt: number;
  fileName: string;
}

export type BackupKind = { kind: 'full' } | { kind: 'diff'; base: FullBackup };

/** The Moscow calendar day ("2026-09-27") and minutes since Moscow midnight. */
export function moscowClock(now: number): { day: string; minutes: number } {
  const d = new Date(now + MSK_OFFSET_MS);
  return { day: d.toISOString().slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

export function parseTime(time: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`BACKUP_TIME must be HH:MM, got "${time}"`);
  return Number(m[1]) * 60 + Number(m[2]);
}

/** "09:00,21:00" → [540, 1260], in the given order; the first slot is the full backup. */
export function parseTimes(times: string): number[] {
  const list = times.split(',').map((t) => t.trim()).filter(Boolean).map(parseTime);
  if (!list.length) throw new Error(`BACKUP_TIME must list HH:MM slots, got "${times}"`);
  return list;
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** The slot key stored once a backup is sent: "2026-09-27 21:00". */
export const slotKey = (day: string, minutes: number) => `${day} ${hhmm(minutes)}`;

/**
 * The latest of today's slots that has come and was not sent yet, or null. Only the latest one:
 * after a long downtime one backup goes out, not one per missed slot.
 */
export function dueSlot(now: number, slots: number[], lastSlot: string | null): { day: string; minutes: number } | null {
  const { day, minutes } = moscowClock(now);
  const passed = slots.filter((s) => s <= minutes).sort((a, b) => b - a)[0];
  if (passed === undefined) return null;
  return lastSlot !== null && lastSlot >= slotKey(day, passed) ? null : { day, minutes: passed };
}

/** Full at the day's first slot, and whenever there is no full backup of today to build on. */
export function backupKind(day: string, minutes: number, slots: number[], lastFull: FullBackup | null): BackupKind {
  return minutes === slots[0] || !lastFull || lastFull.day !== day ? { kind: 'full' } : { kind: 'diff', base: lastFull };
}

interface BackupFile {
  /** Path inside the zip, with forward slashes. */
  name: string;
  size: number;
  mtimeMs: number;
  read: () => Promise<Buffer>;
}

/** Splits files into parts of at most `limit` bytes each, keeping their order; the first file always starts part one. */
export function splitIntoParts<T extends { size: number }>(files: T[], limit: number): T[][] {
  const parts: T[][] = [];
  let current: T[] = [];
  let size = 0;
  for (const f of files) {
    if (current.length && size + f.size > limit) {
      parts.push(current);
      current = [];
      size = 0;
    }
    current.push(f);
    size += f.size;
  }
  if (current.length) parts.push(current);
  return parts;
}

async function listFiles(root: string, dir = root): Promise<BackupFile[]> {
  const out: BackupFile[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(root, full)));
    else if (entry.isFile() && !(dir === root && SKIP.has(entry.name))) {
      const st = await stat(full);
      out.push({ name: path.relative(root, full).split(path.sep).join('/'), size: st.size, mtimeMs: st.mtimeMs, read: () => readFile(full) });
    }
  }
  return out;
}

/** Files a differential backup carries: those written since the full one's snapshot (assets are never rewritten in place). */
export function filesSince<T extends { mtimeMs: number }>(files: T[], startedAt: number): T[] {
  return files.filter((f) => f.mtimeMs >= startedAt);
}

const ABOUT = `anti-void.db — база: аккаунты, Матии, подпространства, гостевые книги, баны;
assets/ — загруженные картинки и музыка.`;

function readme(kind: BackupKind): string {
  if (kind.kind === 'full') {
    return `Бекап сервера Анти-пустоты, ПОЛНЫЙ.

Восстановление: остановить сервер, распаковать ВСЕ части этого бекапа в пустую папку данных
(DATA_DIR; на Amvera это /data), затем поверх, с заменой, все части самого свежего разностного
бекапа, сделанного после него (если он есть), и запустить сервер.
${ABOUT}
`;
  }
  return `Бекап сервера Анти-пустоты, РАЗНОСТНЫЙ: свежая база и только файлы, новые с полного
бекапа ${kind.base.fileName}.

Восстановление: остановить сервер, распаковать ВСЕ части полного бекапа ${kind.base.fileName}
в пустую папку данных (DATA_DIR; на Amvera это /data), затем поверх, с заменой, все части этого
бекапа, и запустить сервер.
${ABOUT}
`;
}

export type BackupStats = ReturnType<AppDatabase['stats']>;

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1).replace('.', ',') + ' МБ';

export interface CaptionInput {
  day: string;
  minutes: number;
  stats: BackupStats;
  /** The previous backup's counts, for the "(+2)" next to each. */
  previous: BackupStats | null;
  part: number;
  parts: number;
  fileName: string;
  archiveBytes: number;
  files: number;
  dataBytes: number;
  kind: BackupKind;
}

/** The document's caption, in Telegram's HTML: the full card on the first part, a short line on the rest. */
export function backupCaption(c: CaptionInput): string {
  const [y, m, d] = c.day.split('-').map(Number) as [number, number, number];
  const date = `${d} ${MONTHS[m - 1]} ${y}`;
  const time = hhmm(c.minutes);
  const archive = `📦 <code>${c.fileName}</code> · ${mb(c.archiveBytes)}`;
  if (c.part > 1) return [`🗄 <b>Бекап Анти-пустоты</b> · ${date}`, `Часть <b>${c.part}</b> из ${c.parts}`, archive].join('\n');
  const row = (icon: string, label: string, key: keyof BackupStats) => {
    const delta = c.previous ? c.stats[key] - c.previous[key] : 0;
    return `${icon} ${label} — <b>${c.stats[key]}</b>${delta ? ` <i>(${delta > 0 ? '+' : '−'}${Math.abs(delta)})</i>` : ''}`;
  };
  return [
    `🗄 <b>Бекап Анти-пустоты</b> · ${c.kind.kind === 'full' ? 'полный' : 'разностный'}`,
    `<i>${date}, ${time} МСК</i>`,
    ...(c.kind.kind === 'diff' ? [`🧩 Только новое с полного <code>${c.kind.base.fileName}</code>`] : []),
    '',
    row('👤', 'Аккаунты', 'users'),
    row('🧸', 'Матии', 'matias'),
    row('🌌', 'Подпространства', 'subspaces'),
    row('✍️', 'Записи в гостевых', 'guestbook'),
    '',
    c.parts > 1 ? `${archive} · часть <b>1</b> из ${c.parts}` : archive,
    `🗂 Файлов: <b>${c.files}</b> · ${mb(c.dataBytes)} данных`,
    '',
    c.kind.kind === 'full'
      ? `<blockquote expandable>♻️ <b>Как восстановить</b>
Остановить сервер, распаковать все части этого бекапа в пустую папку данных (на Amvera — <code>/data</code>), поверх с заменой все части самого свежего разностного после него и запустить сервер снова.</blockquote>`
      : `<blockquote expandable>♻️ <b>Как восстановить</b>
Остановить сервер, распаковать все части полного <code>${c.kind.base.fileName}</code> в пустую папку данных (на Amvera — <code>/data</code>), поверх с заменой все части этого и запустить сервер снова.</blockquote>`,
    '#бекап',
  ].join('\n');
}

async function sendDocument(settings: BackupSettings, fileName: string, bytes: Buffer, caption: string): Promise<void> {
  const form = new FormData();
  form.set('chat_id', settings.chatId);
  form.set('caption', caption);
  form.set('parse_mode', 'HTML');
  form.set('document', new Blob([new Uint8Array(bytes)], { type: 'application/zip' }), fileName);
  const res = await fetch(`https://api.telegram.org/bot${settings.token}/sendDocument`, { method: 'POST', body: form });
  const body = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
  if (!body?.ok) throw new Error(`Telegram sendDocument failed: ${res.status} ${body?.description ?? ''}`.trim());
}

type Send = (settings: BackupSettings, fileName: string, bytes: Buffer, caption: string) => Promise<void>;

function readJson<T>(db: AppDatabase, key: string): T | null {
  try {
    return JSON.parse(db.getMeta(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

/** The archive name of one slot: "anti-void-2026-09-27-0900-full.zip", with "-part1of3" when split. */
export function backupFileName(day: string, minutes: number, kind: BackupKind['kind'], part = 1, parts = 1): string {
  return `anti-void-${day}-${hhmm(minutes).replace(':', '')}-${kind}${parts > 1 ? `-part${part}of${parts}` : ''}.zip`;
}

/**
 * Makes one backup of `dataDir` for the slot `day` `minutes` and sends it to the channel: everything
 * when full, otherwise the database and the files written since `kind.base`. Returns the record a
 * full backup leaves for the differential ones.
 */
export async function runBackup(
  db: AppDatabase, dataDir: string, settings: BackupSettings, slot: { day: string; minutes: number }, kind: BackupKind,
  now = Date.now(), send: Send = sendDocument,
): Promise<FullBackup> {
  const { day, minutes } = slot;
  const snapshot = path.join(tmpdir(), `anti-void-backup-${process.pid}-${now}.db`);
  try {
    await db.snapshotTo(snapshot);
    const st = await stat(snapshot);
    const dbFile: BackupFile = { name: DB_FILE, size: st.size, mtimeMs: st.mtimeMs, read: () => readFile(snapshot) };
    const all = await listFiles(dataDir);
    const files = [dbFile, ...(kind.kind === 'full' ? all : filesSince(all, kind.base.startedAt))];
    const parts = splitIntoParts(files, PART_LIMIT_BYTES);
    const stats = db.stats();
    const previous = readJson<BackupStats>(db, META_LAST_STATS);
    const dataBytes = files.reduce((s, f) => s + f.size, 0);

    for (const [i, part] of parts.entries()) {
      const zip = new JSZip();
      if (i === 0) zip.file('README.txt', readme(kind));
      for (const f of part) {
        // Images and music are compressed already; the database and JSON shrink a lot.
        const text = f.name === DB_FILE || f.name.endsWith('.json') || f.name.endsWith('.mime');
        zip.file(f.name, await f.read(), { compression: text ? 'DEFLATE' : 'STORE' });
      }
      const bytes = await zip.generateAsync({ type: 'nodebuffer', compressionOptions: { level: 9 } });
      const fileName = backupFileName(day, minutes, kind.kind, i + 1, parts.length);
      const caption = backupCaption({
        day, minutes, stats, previous, part: i + 1, parts: parts.length, fileName,
        archiveBytes: bytes.length, files: files.length, dataBytes, kind,
      });
      await send(settings, fileName, bytes, caption);
    }
    db.setMeta(META_LAST_STATS, JSON.stringify(stats));
    return { day, minutes, startedAt: now, fileName: backupFileName(day, minutes, 'full') };
  } finally {
    await rm(snapshot, { force: true });
  }
}

/** Reads the BACKUP_* environment; null (backups off) without a bot token and a channel. */
export function backupSettingsFromEnv(env = process.env): BackupSettings | null {
  const token = env.BACKUP_TELEGRAM_TOKEN?.trim();
  const chatId = env.BACKUP_TELEGRAM_CHAT?.trim();
  if (!token || !chatId) return null;
  return { token, chatId, time: env.BACKUP_TIME?.trim() || DEFAULT_TIMES };
}

/** Checks every minute; a slot missed while the server was down (a redeploy at 09:00) is sent on the next start. */
export function startDailyBackup(db: AppDatabase, dataDir: string, settings: BackupSettings): void {
  const slots = parseTimes(settings.time);
  let running = false;
  let retryAt = 0;
  const tick = async () => {
    const now = Date.now();
    const slot = running || now < retryAt ? null : dueSlot(now, slots, db.getMeta(META_LAST_SLOT));
    if (!slot) return;
    running = true;
    const kind = backupKind(slot.day, slot.minutes, slots, readJson<FullBackup>(db, META_LAST_FULL));
    try {
      const full = await runBackup(db, dataDir, settings, slot, kind, now);
      if (kind.kind === 'full') db.setMeta(META_LAST_FULL, JSON.stringify(full));
      db.setMeta(META_LAST_SLOT, slotKey(slot.day, slot.minutes));
      console.log(`Backup ${slotKey(slot.day, slot.minutes)} (${kind.kind}) sent to Telegram`);
    } catch (err) {
      retryAt = now + RETRY_AFTER_MS;
      console.error('Backup failed, retrying in 30 min:', err);
    } finally {
      running = false;
    }
  };
  setInterval(() => void tick(), CHECK_EVERY_MS).unref();
  setTimeout(() => void tick(), 5_000).unref();
  console.log(`  backup:  ${settings.time} МСК (the first full, the rest differential) to Telegram chat ${settings.chatId}`);
}
