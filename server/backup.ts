/**
 * Daily backup to a Telegram channel: once a day at BACKUP_TIME (Moscow time) the whole data
 * directory — a consistent snapshot of the database (accounts, every Матия, subspaces, guestbooks,
 * bans) plus the uploaded images and music — is zipped and sent by the bot as documents.
 *
 * The Bot API takes files up to 50 MB, so a bigger backup goes out as several standalone zips;
 * unpacking every part of one day into an empty DATA_DIR restores the server.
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
const META_LAST_DAY = 'backup.lastDay';
const META_LAST_STATS = 'backup.lastStats';
/** Live database files: they go into the backup as the snapshot, never copied as they are. */
const DB_FILE = 'anti-void.db';
const SKIP = new Set([DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`, `${DB_FILE}-journal`]);

export interface BackupSettings {
  token: string;
  chatId: string;
  /** "HH:MM", Moscow time. */
  time: string;
}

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

/** A backup is due once today's time has come and today's backup has not been sent yet. */
export function backupDue(now: number, atMinutes: number, lastDay: string | null): boolean {
  const { day, minutes } = moscowClock(now);
  return minutes >= atMinutes && lastDay !== day;
}

interface BackupFile {
  /** Path inside the zip, with forward slashes. */
  name: string;
  size: number;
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
      out.push({ name: path.relative(root, full).split(path.sep).join('/'), size: (await stat(full)).size, read: () => readFile(full) });
    }
  }
  return out;
}

const README = `Бекап сервера Анти-пустоты.

Восстановление: остановить сервер, распаковать ВСЕ части этого дня в пустую папку данных
(DATA_DIR; на Amvera это /data) и запустить сервер. anti-void.db — база: аккаунты, Матии,
подпространства, гостевые книги, баны; assets/ — загруженные картинки и музыка.
`;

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
}

/** The document's caption, in Telegram's HTML: the full card on the first part, a short line on the rest. */
export function backupCaption(c: CaptionInput): string {
  const [y, m, d] = c.day.split('-').map(Number) as [number, number, number];
  const date = `${d} ${MONTHS[m - 1]} ${y}`;
  const time = `${String(Math.floor(c.minutes / 60)).padStart(2, '0')}:${String(c.minutes % 60).padStart(2, '0')}`;
  const archive = `📦 <code>${c.fileName}</code> · ${mb(c.archiveBytes)}`;
  if (c.part > 1) return [`🗄 <b>Бекап Анти-пустоты</b> · ${date}`, `Часть <b>${c.part}</b> из ${c.parts}`, archive].join('\n');
  const row = (icon: string, label: string, key: keyof BackupStats) => {
    const delta = c.previous ? c.stats[key] - c.previous[key] : 0;
    return `${icon} ${label} — <b>${c.stats[key]}</b>${delta ? ` <i>(${delta > 0 ? '+' : '−'}${Math.abs(delta)})</i>` : ''}`;
  };
  return [
    `🗄 <b>Бекап Анти-пустоты</b>`,
    `<i>${date}, ${time} МСК</i>`,
    '',
    row('👤', 'Аккаунты', 'users'),
    row('🧸', 'Матии', 'matias'),
    row('🌌', 'Подпространства', 'subspaces'),
    row('✍️', 'Записи в гостевых', 'guestbook'),
    '',
    c.parts > 1 ? `${archive} · часть <b>1</b> из ${c.parts}` : archive,
    `🗂 Файлов: <b>${c.files}</b> · ${mb(c.dataBytes)} данных`,
    '',
    `<blockquote expandable>♻️ <b>Как восстановить</b>\nОстановить сервер, распаковать все части этого дня в пустую папку данных (на Amvera — <code>/data</code>) и запустить сервер снова.</blockquote>`,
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

function readPrevious(db: AppDatabase): BackupStats | null {
  try {
    return JSON.parse(db.getMeta(META_LAST_STATS) ?? 'null') as BackupStats | null;
  } catch {
    return null;
  }
}

/** Makes one backup of `dataDir` and sends it to the channel. */
export async function runBackup(db: AppDatabase, dataDir: string, settings: BackupSettings, now = Date.now()): Promise<void> {
  const { day, minutes } = moscowClock(now);
  const snapshot = path.join(tmpdir(), `anti-void-backup-${process.pid}-${now}.db`);
  try {
    await db.snapshotTo(snapshot);
    const dbFile: BackupFile = { name: DB_FILE, size: (await stat(snapshot)).size, read: () => readFile(snapshot) };
    const files = [dbFile, ...(await listFiles(dataDir))];
    const parts = splitIntoParts(files, PART_LIMIT_BYTES);
    const stats = db.stats();
    const previous = readPrevious(db);
    const dataBytes = files.reduce((s, f) => s + f.size, 0);

    for (const [i, part] of parts.entries()) {
      const zip = new JSZip();
      if (i === 0) zip.file('README.txt', README);
      for (const f of part) {
        // Images and music are compressed already; the database and JSON shrink a lot.
        const text = f.name === DB_FILE || f.name.endsWith('.json') || f.name.endsWith('.mime');
        zip.file(f.name, await f.read(), { compression: text ? 'DEFLATE' : 'STORE' });
      }
      const bytes = await zip.generateAsync({ type: 'nodebuffer', compressionOptions: { level: 9 } });
      const fileName = `anti-void-${day}${parts.length > 1 ? `-part${i + 1}of${parts.length}` : ''}.zip`;
      const caption = backupCaption({
        day, minutes, stats, previous, part: i + 1, parts: parts.length, fileName,
        archiveBytes: bytes.length, files: files.length, dataBytes,
      });
      await sendDocument(settings, fileName, bytes, caption);
    }
    db.setMeta(META_LAST_STATS, JSON.stringify(stats));
  } finally {
    await rm(snapshot, { force: true });
  }
}

/** Reads the BACKUP_* environment; null (backups off) without a bot token and a channel. */
export function backupSettingsFromEnv(env = process.env): BackupSettings | null {
  const token = env.BACKUP_TELEGRAM_TOKEN?.trim();
  const chatId = env.BACKUP_TELEGRAM_CHAT?.trim();
  if (!token || !chatId) return null;
  return { token, chatId, time: env.BACKUP_TIME?.trim() || '15:00' };
}

/** Checks every minute; a backup missed while the server was down (a redeploy at 15:00) is sent on the next start. */
export function startDailyBackup(db: AppDatabase, dataDir: string, settings: BackupSettings): void {
  const at = parseTime(settings.time);
  let running = false;
  let retryAt = 0;
  const tick = async () => {
    const now = Date.now();
    if (running || now < retryAt || !backupDue(now, at, db.getMeta(META_LAST_DAY))) return;
    running = true;
    try {
      await runBackup(db, dataDir, settings, now);
      db.setMeta(META_LAST_DAY, moscowClock(now).day);
      console.log(`Backup ${moscowClock(now).day} sent to Telegram`);
    } catch (err) {
      retryAt = now + RETRY_AFTER_MS;
      console.error('Backup failed, retrying in 30 min:', err);
    } finally {
      running = false;
    }
  };
  setInterval(() => void tick(), CHECK_EVERY_MS).unref();
  setTimeout(() => void tick(), 5_000).unref();
  console.log(`  backup:  daily at ${settings.time} МСК to Telegram chat ${settings.chatId}`);
}
