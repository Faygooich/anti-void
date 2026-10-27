/**
 * The admin's chat commands: `/fly`, `/goto @nick` and so on. Only the site admin's chat is
 * read this way — for everyone else a line starting with "/" is ordinary chat.
 */

/** Modes the admin switches on and off; they live only in this tab. */
export const ADMIN_MODES = ['noclip', 'fly', 'moon', 'tp'] as const;
export type AdminMode = (typeof ADMIN_MODES)[number];

/** Every command, in the order `/help` lists them. */
export const ADMIN_COMMANDS = ['help', ...ADMIN_MODES, 'size', 'hide', 'goto', 'pull', 'say', 'sayall', 'summon', 'badge'] as const;
export type AdminCommandName = (typeof ADMIN_COMMANDS)[number];

export const SIZE_MIN = 0.3;
export const SIZE_MAX = 4;

export type AdminCommand =
  | { kind: 'help' }
  | { kind: 'mode'; mode: AdminMode }
  | { kind: 'size'; scale: number }
  | { kind: 'hide' }
  | { kind: 'summon' }
  /** /badge give|take @name id: a badge given or taken (the admin's own REST call, see GameSession). */
  | { kind: 'badge'; on: boolean; username: string; id: string }
  | { kind: 'goto' | 'pull'; username: string }
  | { kind: 'say'; text: string; all: boolean }
  /** A known command with arguments it can't take: show how it's written. */
  | { kind: 'usage'; name: AdminCommandName }
  | { kind: 'unknown'; name: string };

const isName = (s: string): s is AdminCommandName => (ADMIN_COMMANDS as readonly string[]).includes(s);
const isMode = (s: string): s is AdminMode => (ADMIN_MODES as readonly string[]).includes(s);

/** Reads a chat line; null when it isn't a command at all (doesn't start with "/"). */
export function parseCommand(line: string): AdminCommand | null {
  const text = line.trim();
  if (!text.startsWith('/')) return null;
  const [head = '', ...rest] = text.slice(1).split(/\s+/);
  const name = head.toLowerCase();
  const arg = rest.join(' ');
  if (!isName(name)) return { kind: 'unknown', name };
  if (name === 'help') return { kind: 'help' };
  if (isMode(name)) return arg ? { kind: 'usage', name } : { kind: 'mode', mode: name };
  if (name === 'hide') return arg ? { kind: 'usage', name } : { kind: 'hide' };
  if (name === 'summon') return arg ? { kind: 'usage', name } : { kind: 'summon' };
  if (name === 'size') {
    if (!arg) return { kind: 'size', scale: 1 };
    const scale = Number(arg.replace(',', '.'));
    if (!Number.isFinite(scale) || scale < SIZE_MIN || scale > SIZE_MAX) return { kind: 'usage', name };
    return { kind: 'size', scale };
  }
  if (name === 'badge') {
    const [how = '', who = '', id = '', ...extra] = rest;
    const username = who.replace(/^@+/, '').toLowerCase();
    if ((how !== 'give' && how !== 'take') || !username || !/^[a-z0-9-]{1,40}$/.test(id) || extra.length) return { kind: 'usage', name };
    return { kind: 'badge', on: how === 'give', username, id };
  }
  if (name === 'goto' || name === 'pull') {
    const username = arg.replace(/^@+/, '').toLowerCase();
    if (!username || /\s/.test(username)) return { kind: 'usage', name };
    return { kind: name, username };
  }
  if (!arg) return { kind: 'usage', name };
  return { kind: 'say', text: arg, all: name === 'sayall' };
}
