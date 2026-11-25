import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useApp } from '../../app/App';
import type { AuditItem, ServerBackend } from '../../backend/ServerBackend';
import { useI18n, type MessageKey } from '../../i18n';
import type { ReportItem } from '../../model/reports';
import { isResetKind, isSanctionKind, RESET_KINDS, SANCTION_KINDS, SANCTION_MINUTES } from '../../model/sanctions';
import { isStaffPerm, MODERATOR_PERMS, STAFF_PERMS, type StaffPerm } from '../../model/staffPerms';
import { ADMIN_MODES, SIZE_MAX, SIZE_MIN, type AdminMode } from '../../game/admin/commands';
import { keybinds, primaryLabel } from '../../game/input/keybinds';
import { graphics, roomFps, setShowFps, showFps } from '../../game/graphics';
import { APP_VERSION } from '../../config/app';
import { PROTOCOL_VERSION } from '../../config/net';
import './adminConsole.css';

/**
 * The staff's console, «Консось»: Ctrl+K or the tilde key anywhere opens a floating black window with a command line over
 * whatever screen is up. Deliberately bare: monospace text, no paper, no drawn outlines. Every
 * command goes through the same REST calls as the «Админка» screen, so the server decides what
 * a moderator may do. Players never see it: the key does nothing without a staff account.
 */

type Tone = 'cmd' | 'ok' | 'err' | 'dim' | undefined;
interface Line {
  id: number;
  text: string;
  tone: Tone;
}

const HISTORY_KEY = 'antivoid.adminConsole.history';
const SIZE_KEY = 'antivoid.adminConsole.size';
const SIZE_MIN_W = 360;
const SIZE_MIN_H = 180;

/** Page errors since the tab opened, for `errors` (kept short). */
const pageErrors: string[] = [];
if (typeof window !== 'undefined') {
  const keep = (s: string) => {
    pageErrors.push(`${new Date().toLocaleTimeString()}  ${s}`);
    if (pageErrors.length > 50) pageErrors.shift();
  };
  window.addEventListener('error', (e) => keep(`${e.message}${e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : ''}`));
  window.addEventListener('unhandledrejection', (e) => keep(`unhandled: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`));
}

function loadSize(): { w: number; h: number } | null {
  try {
    const v = JSON.parse(localStorage.getItem(SIZE_KEY) ?? 'null') as { w?: unknown; h?: unknown } | null;
    return v && typeof v.w === 'number' && typeof v.h === 'number' ? { w: v.w, h: v.h } : null;
  } catch {
    return null;
  }
}
function saveSize(size: { w: number; h: number } | null): void {
  try {
    if (size) localStorage.setItem(SIZE_KEY, JSON.stringify(size));
    else localStorage.removeItem(SIZE_KEY);
  } catch {
    /* the size lives for this tab only */
  }
}

/** Any value as text for the console: JSON where it can, cut to a sane length. */
function show(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (typeof v === 'string') return v;
  if (typeof v === 'function') return `[function ${(v as { name?: string }).name ?? ''}]`;
  const seen = new WeakSet<object>();
  let text: string;
  try {
    text =
      JSON.stringify(
        v,
        (_k, x: unknown) => {
          if (typeof x === 'object' && x !== null) {
            if (seen.has(x)) return '[circular]';
            seen.add(x);
            if (x instanceof Map) return Object.fromEntries(x);
            if (x instanceof Set) return [...x];
          }
          return typeof x === 'bigint' ? String(x) : x;
        },
        2,
      ) ?? String(v);
  } catch {
    text = String(v);
  }
  return text.length > 4000 ? text.slice(0, 4000) + `\n... (${text.length} chars)` : text;
}
const HISTORY_MAX = 100;
const LINES_MAX = 600;

function loadHistory(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string').slice(-HISTORY_MAX) : [];
  } catch {
    return [];
  }
}
function saveHistory(h: string[]): void {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(-HISTORY_MAX)));
  } catch {
    /* private window: history lives for this tab only */
  }
}

/** One command's help: how it is written, then what it does (first line goes to the short list). */
interface Doc {
  use: string;
  text: string;
}

/**
 * Every command with its full help, in the order `help` lists them. `up`/`down` are the player's
 * fly keys. The groups only space the short list out.
 */
function docs(ru: boolean, up: string, down: string): { group: string; items: Record<string, Doc> }[] {
  const shut = SANCTION_KINDS.filter((k) => k !== 'mute').join(' ');
  const L = (r: string, e: string) => (ru ? r : e);
  return [
    {
      group: L('смотреть', 'look'),
      items: {
        stats: { use: 'stats', text: L('Цифры сайта: кто играет, сколько комнат открыто, активные и новые за неделю, сколько ждёт жалоб и поддержки.', 'Site numbers: who plays, open rooms, active and new this week, waiting complaints and support notes.') },
        who: { use: L('who [ник]', 'who [nick]'), text: L('Игроки, найденные по части ника (без ника: первые по списку).\n● значит сейчас онлайн: в сабспейсе или на сайте. Дальше роль, где он (или когда был), время за неделю, бан и наказания с остатком срока.\nПример: who kot', 'Players found by part of the nick (no nick: the first of the list).\n● means online now: in a subspace or on the site. Then the role, where, time this week, a ban and sanctions with the time left.\nExample: who kot') },
        online: { use: 'online', text: L('Только те, кто сейчас онлайн (в сабспейсах или на сайте), в том же виде, что и who.', 'Only those online now (in subspaces or on the site), shown as by who.') },
        subs: { use: L('subs [запрос]', 'subs [query]'), text: L('Сабспейсы по названию, @id или нику владельца.\n●N значит внутри N игроков. Дальше @id, название, владелец, доступ (+pw: с паролем), число объектов и кто внутри.\nПример: subs кот', 'Subspaces by name, @id or owner nick.\n●N means N players inside. Then @id, name, owner, access (+pw: with a password), objects and who is inside.\nExample: subs cat') },
        hist: { use: L('hist @ник', 'hist @nick'), text: L('Где и когда игрок был за последние 30 дней, по дням: время входа и выхода, сколько пробыл, где.\nЗакрытые сабспейсы видны по имени только админу.\nПример: hist @kotokrot', 'Where and when the player was over the last 30 days, by day: in and out, how long, where.\nHidden subspaces are named for the admin only.\nExample: hist @kotokrot') },
        undo: { use: 'undo N', text: L('Отменить запись N из последнего log. Отменяются только записи с пометкой [undo].', 'Undo entry N of the last log. Only entries marked [undo] can be undone.') },
        log: { use: 'log', text: L('Журнал сотрудников за две недели, новые сверху, с номерами.\n[undo] значит запись можно отменить: undo N.', 'The staff log of two weeks, newest first, numbered.\n[undo] means it can be undone: undo N.') },
        staff: { use: 'staff', text: L('Модераторы и их права: +право есть, -права нет. Менять: perm.', 'Moderators and their rights: +has it, -has not. Change with perm.') },
      },
    },
    {
      group: L('жалобы и поддержка', 'complaints and support'),
      items: {
        reports: { use: 'reports [all]', text: L('Жалобы, которые ждут, с номерами 1, 2, 3...\nВ каждой: когда, от кого, о чём (гостевая, чат, Матия, сабспейс), содержимое и пояснение.\nall: показать разобранные.\nНомера нужны для done, reopen и rm.', 'Waiting complaints, numbered 1, 2, 3...\nEach: when, from whom, about what (guestbook, chat, Matia, subspace), the content and the note.\nall: show the dealt-with ones.\nThe numbers are for done, reopen and rm.') },
        support: { use: 'support [all]', text: L('Обращения в поддержку, так же как reports.', 'Support notes, as reports.') },
        done: { use: 'done N', text: L('Пометить жалобу или обращение N из последнего списка (reports или support) как разобранное.\nПример: done 2', 'Mark complaint or note N of the last list (reports or support) as dealt with.\nExample: done 2') },
        reopen: { use: 'reopen N', text: L('Вернуть разобранное N в ожидающие (номер из reports all или support all).', 'Put dealt-with N back to waiting (the number from reports all or support all).') },
        rm: { use: 'rm N', text: L('Убрать из гостевой запись, на которую жалоба N. Только для жалоб на гостевую.', 'Take down the guestbook entry complaint N is about. Guestbook complaints only.') },
      },
    },
    {
      group: L('игроки', 'players'),
      items: {
        kick: { use: L('kick @ник', 'kick @nick'), text: L('Вывести игрока из всех сабспейсов, где он сейчас. Зайти снова он сможет.', 'Take the player out of every subspace they are in now. They can come back.') },
        warn: { use: L('warn @ник причина', 'warn @nick reason'), text: L('Предупреждение: игрок увидит его с причиной и нажмёт «Понял». Причина обязательна.\nПример: warn @pyx не спамь в гостевых', 'A warning: the player sees it with the reason and presses «Got it». The reason is required.\nExample: warn @pyx no spam in guestbooks') },
        mute: { use: L('mute @ник срок [причина]', 'mute @nick term [reason]'), text: L(`Запретить писать в чат на срок.\nСрок: ${SANCTION_MINUTES.map(termText).join(', ')} (других сервер не принимает).\nСнять раньше: unshut @ник mute.\nПример: mute @kotokrot 1h оскорбления`, `No chat for a time.\nTerm: ${SANCTION_MINUTES.map(termText).join(', ')} (the server takes no others).\nLift early: unshut @nick mute.\nExample: mute @kotokrot 1h insults`) },
        shut: { use: L('shut @ник что срок [причина]', 'shut @nick what term [reason]'), text: L(`Закрыть игроку одну вещь на срок.\nЧто: ${shut}\n  guestbook: гостевые, drawings: рисунки и стикеры, nick: смена ника, public: публичные сабспейсы.\nСрок: ${SANCTION_MINUTES.map(termText).join(', ')}.\nПример: shut @pyx guestbook 1w спам`, `Shut one thing for the player for a time.\nWhat: ${shut}\n  guestbook: guestbooks, drawings: drawings and stickers, nick: changing the nick, public: public subspaces.\nTerm: ${SANCTION_MINUTES.map(termText).join(', ')}.\nExample: shut @pyx guestbook 1w spam`) },
        unshut: { use: L('unshut @ник что', 'unshut @nick what'), text: L(`Снять наказание раньше срока. Что: ${SANCTION_KINDS.join(' ')}.\nПример: unshut @kotokrot mute`, `Lift a sanction early. What: ${SANCTION_KINDS.join(' ')}.\nExample: unshut @kotokrot mute`) },
        ban: { use: L('ban @ник срок [ip] [причина]', 'ban @nick term [ip] [reason]'), text: L('Заблокировать аккаунт.\nСрок: число с буквой: m минуты, h часы, d дни, w недели, mo месяцы; f навсегда. Без буквы: минуты.\nip: заблокировать и адрес, с которого он заходил (новые аккаунты с него не создать).\nОтменить: unban или undo в журнале.\nПримеры: ban @pyx 1d спам · ban @pyx f ip обход бана', 'Ban the account.\nTerm: a number and a letter: m minutes, h hours, d days, w weeks, mo months; f forever. No letter: minutes.\nip: ban the address they came from too (no new accounts from it).\nUndo: unban or undo in the log.\nExamples: ban @pyx 1d spam · ban @pyx f ip ban evasion') },
        unban: { use: L('unban @ник', 'unban @nick'), text: L('Снять бан (и бан по адресу, если был).', 'Lift the ban (and the address ban, if any).') },
        rename: { use: L('rename @ник [причина]', 'rename @nick [reason]'), text: L('Забрать ник: при следующем заходе игрок должен будет выбрать новый.', 'Take the nick away: on the next visit the player has to pick a new one.') },
        reset: { use: L('reset @ник что [причина]', 'reset @nick what [reason]'), text: L(`Сбросить часть облика игрока. Что: ${RESET_KINDS.join(' ')}\n  avatar: аватар, frame: рамка, profile: профиль, matia: имя Матии.\nПример: reset @pyx avatar неприличная картинка`, `Reset a part of the player's look. What: ${RESET_KINDS.join(' ')}\n  avatar: avatar, frame: frame, profile: profile, matia: the Matia's name.\nExample: reset @pyx avatar indecent picture`) },
        mod: { use: L('mod @ник', 'mod @nick'), text: L('Сделать модератором с готовым набором прав (всё, кроме удаления сабспейсов). Только админ.', 'Make a moderator with the ready set of rights (all but deleting subspaces). Admin only.') },
        unmod: { use: L('unmod @ник', 'unmod @nick'), text: L('Снять модератора. Только админ.', 'Take the moderator role away. Admin only.') },
        perm: { use: L('perm @ник +право -право | reset', 'perm @nick +right -right | reset'), text: L(`Права модератора: + даёт, - забирает, сколько угодно за раз; reset возвращает готовый набор.\nПрава: ${STAFF_PERMS.join(' ')}.\nПример: perm @sonya_v +deleteSubspace -kick`, `A moderator's rights: + gives, - takes, any number at once; reset puts the ready set back.\nRights: ${STAFF_PERMS.join(' ')}.\nExample: perm @sonya_v +deleteSubspace -kick`) },
        badge: { use: L('badge give|take @ник id', 'badge give|take @nick id'), text: L('Выдать или снять значок. id видно на экране «Админка», во вкладке «Значки».\nПример: badge give @vasilek tutorial', 'Give or take a badge. The id is on the «Admin» screen, «Badges» tab.\nExample: badge give @vasilek tutorial') },
      },
    },
    {
      group: L('сабспейсы и переходы', 'subspaces and travel'),
      items: {
        go: { use: L('go @сабспейс', 'go @subspace'), text: L('Войти в сабспейс по @id, откуда угодно.', 'Enter a subspace by @id, from anywhere.') },
        goto: { use: L('goto @ник', 'goto @nick'), text: L('К игроку: в комнате админ попадает к нему в любой сабспейс, даже закрытый (ответ сервера придёт в чат).\nВне комнаты: вход в сабспейс, где он сейчас.', 'To a player: in a room the admin gets to them in any subspace, even a hidden one (the server answers in the chat).\nOutside a room: enter the subspace they are in.') },
        pull: { use: L('pull @ник', 'pull @nick'), text: L('Перенести игрока к себе, в свой сабспейс. Только админ, только в комнате. Модераторов и админов не переносит.', 'Bring the player to your subspace. Admin only, in a room only. Moderators and admins are not moved.') },
        sayall: { use: L('sayall текст', 'sayall text'), text: L('Объявление во всех сабспейсах сразу: крупная плашка сверху у каждого игрока. Работает откуда угодно, и из главного меню. Только админ.\nПример: sayall Через пять минут перезагрузка', 'An announcement in every subspace at once: a big banner on top for every player. Works from anywhere, the main menu too. Admin only.\nExample: sayall Restart in five minutes') },
        del: { use: L('del @сабспейс', 'del @subspace'), text: L('Удалить сабспейс навсегда. Первый раз покажет, что удаляется, и попросит повторить ту же команду.', 'Delete a subspace forever. The first time it shows what goes and asks to repeat the same command.') },
      },
    },
    {
      group: L('в комнате (только админ)', 'in a room (admin only)'),
      items: {
        fly: { use: 'fly', text: L(`Полёт, вкл/выкл: ${up} вверх, ${down} вниз.`, `Flight on/off: ${up} up, ${down} down.`) },
        noclip: { use: 'noclip', text: L('Сквозь стены и за край комнаты, вкл/выкл.', 'Through walls and past the edge of the room, on/off.') },
        moon: { use: 'moon', text: L('Лунная гравитация, вкл/выкл.', 'Moon gravity, on/off.') },
        tp: { use: 'tp', text: L('Телепорт кликом по полу, вкл/выкл (Alt+клик работает и без него).', 'Teleport by clicking the floor, on/off (Alt+click works without it).') },
        hide: { use: 'hide', text: L('Невидимка, вкл/выкл: другие игроки тебя не видят.', 'Invisible on/off: other players don\'t see you.') },
        size: { use: 'size [0.3-4]', text: L('Размер своей Матии, от 0.3 до 4. Без числа: обычный.\nПример: size 2', 'Your Matia\'s size, 0.3 to 4. No number: normal.\nExample: size 2') },
        modes: { use: 'modes', text: L('Что из fly, noclip, moon, tp, hide сейчас включено и какой размер.', 'Which of fly, noclip, moon, tp, hide are on and the size.') },
        say: { use: L('say текст', 'say text'), text: L('Объявление всем в этом сабспейсе: крупная плашка сверху.', 'An announcement to this subspace: a big banner on top.') },
        summon: { use: 'summon', text: L('Позвать Церетэла в этот сабспейс.', 'Call Cereteel into this subspace.') },
      },
    },
    {
      group: L('отладка и тесты', 'debug and tests'),
      items: {
        info: { use: 'info', text: L('Версии клиента, протокола и сервера, когда сервер запущен, сколько на нём комнат и игроков. Первое, что смотреть, если клиент и сервер не сходятся.', 'Versions of the client, the protocol and the server, when the server started, its rooms and players. The first thing to look at when client and server disagree.') },
        where: { use: 'where', text: L('Где ты: экран, сабспейс (id, @id, название), свой id в комнате, пинг.', 'Where you are: the screen, the subspace (id, @id, name), your id in the room, the ping.') },
        pos: { use: 'pos', text: L('Координаты своей Матии x, y, z (для move и для e2e-тестов).', 'Your Matia\'s x, y, z (for move and for e2e tests).') },
        move: { use: 'move x z', text: L('Поставить свою Матию в точку x, z (в пределах комнаты). Только админ, только в комнате.\nПример: move 0 1.5', 'Put your Matia at x, z (inside the room). Admin only, in a room only.\nExample: move 0 1.5') },
        players: { use: 'players', text: L('Кто в этой комнате: id, ник, имя Матии, роль в комнате, пинг; * это ты, (hidden) невидимка.', 'Who is in this room: id, nick, Matia name, room role, ping; * is you, (hidden) invisible.') },
        perf: { use: 'perf', text: L('Производительность: FPS, уровень графики, вызовы отрисовки и треугольники за кадр, текстуры и геометрии в памяти, размер холста и pixel ratio, ядра и память устройства.', 'Performance: FPS, graphics level, draw calls and triangles per frame, textures and geometries in memory, canvas size and pixel ratio, cores and device memory.') },
        fps: { use: 'fps', text: L('Показать или спрятать счётчик FPS в углу (та же галочка, что в настройках графики).', 'Show or hide the FPS counter in the corner (the same switch as in the graphics settings).') },
        errors: { use: 'errors', text: L('Ошибки страницы с момента открытия вкладки (до 50 последних), с файлом и строкой.', 'Page errors since the tab opened (the last 50), with the file and line.') },
        e2e: { use: 'e2e', text: L('Открыть window.__antiVoid (контроллер игры) без перезагрузки с ?e2e. Нужен скриптам e2e.\nДальше в DevTools: __antiVoid.game.teleport(0, 1), __antiVoid.screen.get() и т. п.', 'Expose window.__antiVoid (the game controller) without reloading with ?e2e. Needed by e2e scripts.\nThen in DevTools: __antiVoid.game.teleport(0, 1), __antiVoid.screen.get() etc.') },
        js: { use: L('js выражение', 'js expression'), text: L('Выполнить JavaScript в странице и показать результат (JSON). Доступны app (контроллер), game (комната или null), api (админский API).\nМожно await. Несколько операторов: через ; и с return.\nПримеры: js game.selfPosition() · js app.screen.get().name · js await api.adminStats()', 'Run JavaScript in the page and show the result (JSON). In scope: app (the controller), game (the room or null), api (the admin API).\nawait works. Several statements: with ; and return.\nExamples: js game.selfPosition() · js app.screen.get().name · js await api.adminStats()') },
        copy: { use: 'copy [all]', text: L('Скопировать в буфер вывод последней команды (all: весь вывод), чтобы вставить в Claude Code или в баг.', 'Copy the last command\'s output (all: the whole output) to the clipboard, to paste into Claude Code or a bug report.') },
        storage: { use: 'storage', text: L('Что игра хранит в этом браузере (localStorage): ключи и размер.', 'What the game keeps in this browser (localStorage): keys and sizes.') },
        reload: { use: 'reload', text: L('Перезагрузить страницу.', 'Reload the page.') },
        win: { use: 'win WxH | reset', text: L('Размер окна консоли в пикселях. Ещё его можно тянуть за правый нижний угол, размер запоминается.\nreset: обычный размер.\nПример: win 1100x700', 'The console window size in pixels. It can also be dragged by the bottom right corner; the size is kept.\nreset: the default size.\nExample: win 1100x700') },
      },
    },
    {
      group: L('консоль', 'console'),
      items: {
        help: { use: L('help [команда]', 'help [command]'), text: L('Список команд. С командой (или «команда help», «команда ?»): подробно о ней.\nПример: help ban · ban help', 'The list of commands. With a command (or «command help», «command ?»): all about it.\nExample: help ban · ban help') },
        admin: { use: 'admin', text: L('Открыть экран «Админка».', 'Open the «Admin» screen.') },
        clear: { use: 'clear', text: L('Очистить вывод (или Ctrl+L).', 'Clear the output (or Ctrl+L).') },
      },
    },
  ];
}

/** Every command name, for Tab (worked out on first use: docs() needs termText, defined below). */
const commandNames = () => docs(true, '', '').flatMap((g) => Object.keys(g.items));

/** "30", "30m", "2h", "1d", "1w", "1mo", "f" → minutes; null = forever; undefined = not a term. */
export function parseTerm(s: string): number | null | undefined {
  if (/^(f|forever|inf|навсегда|нав)$/i.test(s)) return null;
  const m = /^(\d+(?:[.,]\d+)?)(m|min|м|мин|h|ч|d|д|w|н|нед|mo|мес)?$/i.exec(s);
  if (!m) return undefined;
  const n = parseFloat(m[1]!.replace(',', '.'));
  const u = (m[2] ?? 'm').toLowerCase();
  const mult = /^(m|min|м|мин)$/.test(u) ? 1 : /^(h|ч)$/.test(u) ? 60 : /^(d|д)$/.test(u) ? 1440 : /^(w|н|нед)$/.test(u) ? 10080 : 43200;
  const min = Math.round(n * mult);
  return min >= 1 ? min : undefined;
}

const termText = (min: number) => (min % 10080 === 0 ? `${min / 10080}w` : min % 1440 === 0 ? `${min / 1440}d` : min % 60 === 0 ? `${min / 60}h` : `${min}m`);
const nickOf = (s: string | undefined) => (s ?? '').replace(/^@+/, '').toLowerCase();
const pad = (s: string, n: number) => (s.length >= n ? s + ' ' : s + ' '.repeat(n - s.length));

function errText(e: unknown): string {
  if (e && typeof e === 'object' && 'code' in e && typeof (e as { code: unknown }).code === 'string') return (e as { code: string }).code;
  return e instanceof Error ? e.message : String(e);
}

export function AdminConsole() {
  const app = useApp();
  const { t, lang } = useI18n();
  const ru = lang === 'ru';
  const tr = useCallback((r: string, en: string) => (ru ? r : en), [ru]);
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(loadSize);
  const box = useRef<HTMLDivElement>(null);
  const linesNow = useRef<Line[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const out = useRef<HTMLDivElement>(null);
  const history = useRef<string[]>(loadHistory());
  const hi = useRef(history.current.length);
  const nextId = useRef(1);
  const lastReports = useRef<ReportItem[]>([]);
  const lastLog = useRef<AuditItem[]>([]);
  const pendingDelete = useRef<string | null>(null);
  const nicks = useRef(new Set<string>());

  const print = useCallback((text: string, tone?: Tone) => {
    linesNow.current = [...linesNow.current, ...text.split('\n').map((l) => ({ id: nextId.current++, text: l, tone }))].slice(-LINES_MAX);
    setLines(linesNow.current);
  }, []);

  // Ctrl+K (Cmd+K on a Mac) or the tilde key (the one under Esc, «Ё» on a Russian layout) toggles
  // it for the staff; for everyone else the keys are left alone.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrlK = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK';
      const tilde = !e.ctrlKey && !e.metaKey && !e.altKey && e.code === 'Backquote';
      if (!ctrlK && !tilde) return;
      if (!app.adminApi()) return;
      if (tilde) {
        // The tilde never steals a letter from a text field; in the console's own line it closes
        // it only while the line is empty (a command may contain a backtick).
        const el = e.target as HTMLElement | null;
        const typing = !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
        if (typing && !(el === input.current && !(el as HTMLInputElement).value)) return;
        if (e.repeat) return;
      }
      e.preventDefault();
      e.stopPropagation();
      setOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [app]);

  useEffect(() => {
    if (!open) return;
    if (lines.length === 0) print(tr('Консось. help - список команд, Esc, Ctrl+K или ~ - закрыть.', 'Console. help lists the commands, Esc, Ctrl+K or ~ closes it.'), 'dim');
    requestAnimationFrame(() => input.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The window is resized by its corner (CSS resize); the new size is kept for the next time.
  useEffect(() => {
    const el = box.current;
    if (!open || !el) return;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      }
      saveSize({ w: Math.round(el.offsetWidth), h: Math.round(el.offsetHeight) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  useEffect(() => {
    const el = out.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, open]);

  // The account may lose the staff role (or the streamer mode may switch on) while it is open.
  const api = app.adminApi();
  if (!api && open) setOpen(false);

  const when = (ms: number) => new Date(ms).toLocaleString(ru ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const ago = (ms: number) => {
    const min = Math.floor((Date.now() - ms) / 60_000);
    if (min < 60) return tr(`${Math.max(min, 0)} мин назад`, `${Math.max(min, 0)} min ago`);
    if (min < 1440) return tr(`${Math.floor(min / 60)} ч назад`, `${Math.floor(min / 60)} h ago`);
    return tr(`${Math.floor(min / 1440)} дн назад`, `${Math.floor(min / 1440)} d ago`);
  };
  const dur = (ms: number) => {
    const m = Math.max(1, Math.round(ms / 60_000));
    return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  };

  async function findUser(a: ServerBackend, raw: string | undefined) {
    const nick = nickOf(raw);
    if (!nick) throw new Error(tr('нужен @ник', 'a @nick is needed'));
    const { users } = await a.adminUsers(nick);
    const u = users.find((x) => x.username.toLowerCase() === nick);
    if (!u) throw new Error(tr(`нет игрока @${nick}`, `no player @${nick}`));
    return u;
  }

  function reportLine(r: ReportItem, i: number): string {
    const tg = r.target;
    const place = (h: string | null) => (h ? `@${h}` : tr('главная', 'home'));
    const about =
      tg.kind === 'guestbook' ? `[${tr('гостевая', 'guestbook')} ${place(tg.roomHandle)}] @${tg.username}: «${tg.text}»`
      : tg.kind === 'chat' ? `[${tr('чат', 'chat')} ${place(tg.roomHandle)}] @${tg.username}: «${tg.text}»${tg.confirmed === false ? ` (${tr('сервер этой реплики не видел', 'the server did not see this line')})` : ''}`
      : tg.kind === 'matia' ? `[${tr('матия', 'matia')} «${tg.matiaName}»] @${tg.username}`
      : tg.kind === 'subspace' ? `[${tr('сабспейс', 'subspace')} «${tg.name}» @${tg.handle}] @${tg.owner}`
      : '';
    const done = r.done ? `  (${tr('разобрал(а)', 'done by')} @${r.done.by})` : '';
    return `${pad(`${i + 1}.`, 4)}${when(r.createdAt)}  ${tr('от', 'from')} @${r.from.username}${done}\n    ${about}${about ? '\n    ' : ''}${r.text || tr('(без пояснений)', '(no text)')}`;
  }

  const docList = () => docs(ru, primaryLabel('jump', lang, keybinds.get()) ?? '-', primaryLabel('flyDown', lang, keybinds.get()) ?? '-');
  /** The short list: each command's form and the first line of its help. */
  const help = () =>
    docList()
      .map((g) => `${g.group}\n` + Object.values(g.items).map((d) => `  ${pad(d.use, 34)}${d.text.split('\n')[0]}`).join('\n'))
      .join('\n') + tr('\n\nПодробно о команде: help команда, или команда help. Tab дописывает команду или @ник, ↑↓ прошлые команды.', '\n\nAll about a command: help command, or command help. Tab completes a command or @nick, ↑↓ earlier commands.');
  /** The full help of one command, or null when there is no such command. */
  const helpOf = (name: string) => {
    for (const g of docList()) {
      const d = g.items[name.toLowerCase()];
      if (d) return `${d.use}\n${d.text}`;
    }
    return null;
  };

  async function exec(a: ServerBackend, line: string): Promise<void> {
    const words = line.trim().split(/\s+/);
    const cmd = (words[0] ?? '').toLowerCase();
    const args = words.slice(1);
    const rest = (from: number) => args.slice(from).join(' ');
    const ok = (s: string) => print(s, 'ok');
    const n = (s: string | undefined, list: unknown[]) => {
      const i = Number(s) - 1;
      if (!Number.isInteger(i) || i < 0 || i >= list.length) throw new Error(tr('нет такого номера в последнем списке', 'no such number in the last list'));
      return i;
    };
    const sanctionTerm = (s: string | undefined) => {
      const m = parseTerm(s ?? '');
      if (!m || !(SANCTION_MINUTES as readonly number[]).includes(m)) throw new Error(tr(`срок: ${SANCTION_MINUTES.map(termText).join(' ')}`, `term: ${SANCTION_MINUTES.map(termText).join(' ')}`));
      return m;
    };
    if (cmd !== 'del') pendingDelete.current = null;
    /** The game in a room with the admin's powers on, or a clear «why not». */
    const room = () => {
      const g = app.game;
      if (!g) throw new Error(tr('это работает только в комнате', 'this works in a room only'));
      if (!g.adminPowers) throw new Error(tr('только для админа (и не в режиме стримера)', 'admin only (and not in the streamer mode)'));
      return g;
    };

    // «ban help», «ban ?» and «help ban»: all about that command.
    const asked = cmd === 'help' || cmd === '?' ? args[0] : args[0] === 'help' || args[0] === '?' ? cmd : undefined;
    if (asked !== undefined) {
      const text = helpOf(asked);
      if (!text) throw new Error(tr(`не знаю «${asked}», набери help`, `unknown «${asked}», type help`));
      return print(text, 'dim');
    }

    switch (cmd) {
      case '':
        return;
      case 'help':
      case '?':
        print(help(), 'dim');
        return;
      case 'clear':
      case 'cls':
        linesNow.current = [];
        setLines([]);
        return;
      case 'admin':
        setOpen(false);
        app.openAdmin();
        return;
      case 'stats': {
        const s = await a.adminStats();
        print(tr(`сейчас играют: ${s.playersOnline} · на сайте: ${s.siteOnline} · комнат: ${s.liveRooms} · играли за неделю: ${s.activeUsers} · новых за неделю: ${s.newUsers}\nвсего: ${s.users} игроков, ${s.subspaces} сабспейсов · ждут: жалоб ${s.reports.complaints}, поддержки ${s.reports.support}`, `playing: ${s.playersOnline} · on the site: ${s.siteOnline} · rooms: ${s.liveRooms} · active this week: ${s.activeUsers} · new this week: ${s.newUsers}\ntotal: ${s.users} players, ${s.subspaces} subspaces · waiting: complaints ${s.reports.complaints}, support ${s.reports.support}`));
        return;
      }
      case 'who':
      case 'online': {
        const { users } = await a.adminUsers(cmd === 'who' ? rest(0).replace(/^@+/, '') : '');
        const list = cmd === 'online' ? users.filter((u) => u.playingIn.length > 0 || u.onSite) : users;
        for (const u of users) nicks.current.add(u.username);
        if (!list.length) return print(tr('никого', 'nobody'), 'dim');
        const placeOf = (p: (typeof list)[number]['playingIn'][number]) => (p.lower ? 'Lowerspace' : p.deleted ? tr('удалённом', 'deleted') : p.hidden ? tr('закрытом', 'hidden') : `@${p.handle}`);
        print(
          list
            .map((u) => {
              const seen = Math.max(u.lastSiteAt ?? 0, u.lastPlayedAt ?? 0);
              const where = u.playingIn.length ? tr('в ', 'in ') + u.playingIn.map(placeOf).join(', ') : u.onSite ? tr('на сайте', 'on the site') : seen ? ago(seen) : '-';
              const role = u.role === 'user' ? '' : t(`staff_${u.role}` as MessageKey);
              const marks = [u.ban ? `${tr('БАН', 'BAN')}${u.ban.until ? ` ${tr('до', 'till')} ${when(u.ban.until)}` : ''}: ${u.ban.reason}` : '', ...u.sanctions.map((s) => `${s.kind} ${dur(s.until - Date.now())}`)].filter(Boolean).join(' · ');
              return `${u.playingIn.length || u.onSite ? '●' : ' '} ${pad('@' + u.username, 18)}${pad(role, 11)}${pad(where, 22)}${u.weekMs ? pad(tr('нед ', 'wk ') + dur(u.weekMs), 12) : pad('', 12)}${marks}`;
            })
            .join('\n'),
        );
        return;
      }
      case 'subs': {
        const list = await a.adminSubspaces(rest(0).replace(/^@+/, ''));
        if (!list.length) return print(tr('ничего', 'nothing'), 'dim');
        print(list.map((s) => `${s.online ? pad('●' + s.online, 4) : '    '}${pad('@' + s.handle, 16)}${pad(s.name, 24)}${pad('@' + s.owner, 16)}${pad(t(`access_${s.access}` as MessageKey) + (s.hasPassword ? ' +pw' : ''), 18)}${s.objectCount}${tr(' об.', ' obj')}${s.players?.length ? '  ' + s.players.map((p) => '@' + p).join(' ') : ''}`).join('\n'));
        return;
      }
      case 'reports':
      case 'support': {
        const { reports } = await a.adminReports(cmd === 'reports' ? 'complaints' : 'support', args[0] === 'all');
        lastReports.current = reports;
        if (!reports.length) return print(tr('пусто', 'empty'), 'dim');
        print(reports.map(reportLine).join('\n'));
        return;
      }
      case 'done':
      case 'reopen': {
        const r = lastReports.current[n(args[0], lastReports.current)]!;
        await a.adminReportDone(r.id, cmd === 'done');
        return ok(cmd === 'done' ? tr(`разобрано: ${args[0]}`, `done: ${args[0]}`) : tr(`возвращено: ${args[0]}`, `reopened: ${args[0]}`));
      }
      case 'rm': {
        const r = lastReports.current[n(args[0], lastReports.current)]!;
        if (r.target.kind !== 'guestbook') throw new Error(tr('это не запись гостевой', 'not a guestbook entry'));
        await a.adminReportRemove(r.id);
        return ok(tr('запись убрана', 'entry taken down'));
      }
      case 'log': {
        const log = await a.adminLog();
        lastLog.current = log;
        if (!log.length) return print(tr('пусто', 'empty'), 'dim');
        print(log.map((e, i) => `${pad(`${i + 1}.`, 4)}${when(e.at)}  @${e.staffName} ${t(`log_${e.action}` as MessageKey)} ${e.target}${e.detail ? ` (${e.detail})` : ''}${e.undoneAt !== null ? tr('  [отменено]', '  [undone]') : e.undoable ? '  [undo]' : ''}`).join('\n'));
        return;
      }
      case 'undo': {
        const e = lastLog.current[n(args[0], lastLog.current)]!;
        await a.adminUndo(e.id);
        return ok(tr(`отменено: ${t(`log_${e.action}` as MessageKey)} ${e.target}`, `undone: ${t(`log_${e.action}` as MessageKey)} ${e.target}`));
      }
      case 'staff': {
        const staff = await a.adminStaff();
        if (!staff.length) return print(tr('модераторов нет', 'no moderators'), 'dim');
        print(staff.map((m) => `${pad('@' + m.username, 18)}${STAFF_PERMS.map((p) => (m.perms.includes(p) ? '+' : '-') + p).join(' ')}`).join('\n'));
        return;
      }
      case 'perm': {
        const nick = nickOf(args[0]);
        const m = (await a.adminStaff()).find((x) => x.username.toLowerCase() === nick);
        if (!m) throw new Error(tr(`@${nick} не модератор`, `@${nick} is not a moderator`));
        if (args[1] === 'reset') {
          await a.adminSetPerms(m.id, null);
          return ok(tr(`@${m.username}: готовый набор`, `@${m.username}: the ready set`) + ` ${MODERATOR_PERMS.map((p) => '+' + p).join(' ')}`);
        }
        const set = new Set<StaffPerm>(m.perms);
        for (const w of args.slice(1)) {
          const p = w.slice(1);
          if ((w[0] !== '+' && w[0] !== '-') || !isStaffPerm(p)) throw new Error(tr(`права: ${STAFF_PERMS.join(' ')}`, `rights: ${STAFF_PERMS.join(' ')}`));
          if (w[0] === '+') set.add(p);
          else set.delete(p);
        }
        const perms = STAFF_PERMS.filter((p) => set.has(p));
        await a.adminSetPerms(m.id, perms);
        return ok(`@${m.username}: ${STAFF_PERMS.map((p) => (perms.includes(p) ? '+' : '-') + p).join(' ')}`);
      }
      case 'hist': {
        const u = await findUser(a, args[0]);
        const plays = await a.adminPlays(u.id);
        if (!plays.length) return print(tr('за 30 дней ни одного захода', 'no visits in 30 days'), 'dim');
        const time = (ms: number) => new Date(ms).toLocaleTimeString(ru ? 'ru-RU' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
        let day = '';
        const out: string[] = [];
        for (const p of plays) {
          const d = new Date(p.startedAt).toLocaleDateString(ru ? 'ru-RU' : 'en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
          if (d !== day) out.push((day = d));
          const place = p.place.lower ? 'Lowerspace' : p.place.deleted ? tr('(удалён)', '(deleted)') : p.place.hidden ? tr('(закрытый)', '(hidden)') : `@${p.place.handle}`;
          out.push(`   ${time(p.startedAt)}-${p.endedAt === null ? tr('сейчас', 'now ') : time(p.endedAt)}  ${pad(dur((p.endedAt ?? Date.now()) - p.startedAt), 9)}${place}`);
        }
        print(out.join('\n'));
        return;
      }
      case 'go': {
        const h = nickOf(args[0]);
        if (!h) throw new Error(tr('нужен @сабспейс', 'a @subspace is needed'));
        setOpen(false);
        app.visit(`@${h}`);
        return;
      }
      case 'goto': {
        const g = app.game;
        // In a room the admin goes through the server: to any subspace, hidden ones too.
        if (g?.adminPowers) {
          const nick = nickOf(args[0]);
          if (!nick) throw new Error(tr('нужен @ник', 'a @nick is needed'));
          g.adminTravel('goto', nick);
          return ok(tr(`идём к @${nick} (ответ сервера будет в чате)`, `going to @${nick} (the server answers in the chat)`));
        }
        const u = await findUser(a, args[0]);
        const p = u.playingIn.find((x) => x.id && !x.deleted && !x.lower);
        if (!p?.id) throw new Error(tr(`@${u.username} сейчас не в сабспейсе`, `@${u.username} is not in a subspace now`));
        setOpen(false);
        app.visit(p.id);
        return;
      }
      case 'pull': {
        const nick = nickOf(args[0]);
        if (!nick) throw new Error(tr('нужен @ник', 'a @nick is needed'));
        room().adminTravel('pull', nick);
        return ok(tr(`зовём @${nick} к себе (ответ сервера будет в чате)`, `bringing @${nick} over (the server answers in the chat)`));
      }
      case 'fly':
      case 'noclip':
      case 'moon':
      case 'tp': {
        const on = room().adminToggleMode(cmd as AdminMode);
        return ok(`${cmd}: ${on ? tr('вкл', 'on') : tr('выкл', 'off')}`);
      }
      case 'hide': {
        const on = room().adminToggleHidden();
        return ok(on ? tr('невидимка: вкл', 'invisible: on') : tr('невидимка: выкл', 'invisible: off'));
      }
      case 'size': {
        const scale = args[0] ? Number(args[0].replace(',', '.')) : 1;
        if (!Number.isFinite(scale) || scale < SIZE_MIN || scale > SIZE_MAX) throw new Error(tr(`размер от ${SIZE_MIN} до ${SIZE_MAX}`, `size ${SIZE_MIN} to ${SIZE_MAX}`));
        room().adminSize(scale);
        return ok(tr(`размер: ×${scale}`, `size: ×${scale}`));
      }
      case 'modes': {
        const g = room();
        const on = g.adminModesNow();
        return print(ADMIN_MODES.map((m) => `${on.includes(m) ? '+' : '-'}${m}`).join(' '));
      }
      case 'say': {
        if (!rest(0)) throw new Error(tr('нужен текст', 'text is needed'));
        room().adminSay(rest(0), false);
        return ok(tr('объявлено здесь', 'announced here'));
      }
      // Through the server, not through a room: it works from the main menu too (the server
      // refuses anyone but an admin).
      case 'sayall': {
        if (!rest(0)) throw new Error(tr('нужен текст', 'text is needed'));
        if (a.account.role !== 'admin') throw new Error(tr('только для админа', 'admin only'));
        await a.adminAnnounce(rest(0));
        return ok(tr('объявлено во всех сабспейсах', 'announced in every subspace'));
      }
      case 'summon':
        room().adminSummon();
        return ok(tr('Церетэл позван', 'Cereteel called'));
      case 'kick': {
        const u = await findUser(a, args[0]);
        await a.adminKick(u.id);
        return ok(tr(`@${u.username} выгнан(а)`, `@${u.username} kicked`));
      }
      case 'ban': {
        const u = await findUser(a, args[0]);
        const term = parseTerm(args[1] ?? '');
        if (term === undefined) throw new Error(tr('срок: 30m 2h 1d 1w 1mo f', 'term: 30m 2h 1d 1w 1mo f'));
        const ip = args[2]?.toLowerCase() === 'ip';
        const reason = rest(ip ? 3 : 2);
        await a.adminBan(u.id, reason, term, ip);
        return ok(tr(`@${u.username} заблокирован(а) ${term === null ? 'навсегда' : 'на ' + termText(term)}${ip ? ' + ip' : ''}`, `@${u.username} banned ${term === null ? 'forever' : 'for ' + termText(term)}${ip ? ' + ip' : ''}`));
      }
      case 'unban': {
        const u = await findUser(a, args[0]);
        await a.adminUnban(u.id);
        return ok(tr(`@${u.username} разблокирован(а)`, `@${u.username} unbanned`));
      }
      case 'warn': {
        const u = await findUser(a, args[0]);
        if (!rest(1)) throw new Error(tr('нужна причина', 'a reason is needed'));
        await a.adminWarn(u.id, rest(1));
        return ok(tr(`@${u.username} предупреждён(а)`, `@${u.username} warned`));
      }
      case 'mute': {
        const u = await findUser(a, args[0]);
        const m = sanctionTerm(args[1]);
        await a.adminMute(u.id, rest(2), m);
        return ok(tr(`@${u.username} без чата на ${termText(m)}`, `@${u.username} muted for ${termText(m)}`));
      }
      case 'shut': {
        const u = await findUser(a, args[0]);
        const kind = args[1] ?? '';
        if (!isSanctionKind(kind) || kind === 'mute') throw new Error(tr('что: ', 'what: ') + SANCTION_KINDS.filter((k) => k !== 'mute').join(' '));
        const m = sanctionTerm(args[2]);
        await a.adminRestrict(u.id, kind, rest(3), m);
        return ok(`@${u.username}: ${kind} ${tr('закрыто на', 'shut for')} ${termText(m)}`);
      }
      case 'unshut': {
        const u = await findUser(a, args[0]);
        const kind = args[1] ?? '';
        if (!isSanctionKind(kind)) throw new Error(tr('что: ', 'what: ') + SANCTION_KINDS.join(' '));
        await a.adminUnrestrict(u.id, kind);
        return ok(`@${u.username}: ${kind} ${tr('снято', 'lifted')}`);
      }
      case 'rename': {
        const u = await findUser(a, args[0]);
        await a.adminRename(u.id, rest(1));
        return ok(tr(`@${u.username} сменит ник при следующем заходе`, `@${u.username} will have to pick a new nick`));
      }
      case 'reset': {
        const u = await findUser(a, args[0]);
        const what = args[1] ?? '';
        if (!isResetKind(what)) throw new Error(tr('что: ', 'what: ') + RESET_KINDS.join(' '));
        await a.adminReset(u.id, what, rest(2));
        return ok(`@${u.username}: ${what} ${tr('сброшено', 'reset')}`);
      }
      case 'mod':
      case 'unmod': {
        const u = await findUser(a, args[0]);
        await a.adminSetModerator(u.id, cmd === 'mod');
        return ok(cmd === 'mod' ? tr(`@${u.username} теперь модератор`, `@${u.username} is a moderator now`) : tr(`@${u.username} больше не модератор`, `@${u.username} is no longer a moderator`));
      }
      case 'del': {
        const h = nickOf(args[0]);
        if (!h) throw new Error(tr('нужен @сабспейс', 'a @subspace is needed'));
        const s = (await a.adminSubspaces(h)).find((x) => x.handle.toLowerCase() === h);
        if (!s) throw new Error(tr(`нет сабспейса @${h}`, `no subspace @${h}`));
        if (args[1] !== 'yes' && pendingDelete.current !== s.id) {
          pendingDelete.current = s.id;
          return print(tr(`удалить «${s.name}» @${s.handle} (@${s.owner}, ${s.objectCount} об.) навсегда? повтори: del @${s.handle}`, `delete «${s.name}» @${s.handle} (@${s.owner}, ${s.objectCount} obj) forever? repeat: del @${s.handle}`), 'err');
        }
        pendingDelete.current = null;
        await app.adminDeleteSubspace(s.id);
        return ok(tr(`@${s.handle} удалён`, `@${s.handle} deleted`));
      }
      case 'badge': {
        const how = args[0];
        const nick = nickOf(args[1]);
        const id = args[2] ?? '';
        if ((how !== 'give' && how !== 'take') || !nick || !id) throw new Error('badge give|take @nick id');
        const changed = await a.adminGrantBadge(id, nick, how === 'give');
        return changed ? ok(how === 'give' ? tr(`@${nick} получил(а) ${id}`, `@${nick} got ${id}`) : tr(`у @${nick} снят ${id}`, `${id} taken from @${nick}`)) : print(tr('ничего не поменялось', 'nothing changed'), 'dim');
      }
      case 'info': {
        const r = (await fetch(`${a.url}/api/info`, { cache: 'no-store' }).then((x) => x.json())) as Record<string, unknown>;
        print(`client ${APP_VERSION} · proto ${PROTOCOL_VERSION}\nserver ${String(r.version)} · proto ${String(r.proto)}${r.proto !== PROTOCOL_VERSION ? tr('  (НЕ СХОДИТСЯ)', '  (MISMATCH)') : ''} · ${tr('запущен', 'started')} ${r.started ? when(Date.parse(String(r.started))) : '?'}\nrooms ${String(r.rooms)} · online ${String(r.online)} · users ${String(r.users)} · subspaces ${String(r.subspaces)}`);
        return;
      }
      case 'where': {
        const g = app.game;
        const sc = app.screen.get().name;
        if (!g) return print(`screen ${sc}`);
        const r = g.session.client.room.get();
        const me = g.session.client.selfId;
        const ping = g.session.client.pings.get()[me];
        print(`screen ${sc}\nroom ${r.id} @${r.handle} «${r.name}»\nself ${me}${ping !== undefined ? ` · ping ${ping} ms` : ''}`);
        return;
      }
      case 'pos': {
        const g = app.game;
        if (!g) throw new Error(tr('это работает только в комнате', 'this works in a room only'));
        const p = g.selfPosition();
        return print(`x ${p.x.toFixed(2)}  y ${p.y.toFixed(2)}  z ${p.z.toFixed(2)}`);
      }
      case 'move': {
        const x = Number(args[0]?.replace(',', '.'));
        const z = Number(args[1]?.replace(',', '.'));
        if (!Number.isFinite(x) || !Number.isFinite(z)) throw new Error('move x z');
        const g = room();
        g.teleport(x, z);
        const p = g.selfPosition();
        return ok(`x ${p.x.toFixed(2)}  z ${p.z.toFixed(2)}`);
      }
      case 'players': {
        const g = app.game;
        if (!g) throw new Error(tr('это работает только в комнате', 'this works in a room only'));
        const pings = g.session.client.pings.get();
        print(g.stores.players.get().map((p) => `${p.isSelf ? '*' : ' '} ${pad(p.id, 14)}${pad(p.username ? '@' + p.username : '-', 18)}${pad(p.name, 18)}${pad(p.role + (p.rank ? '/' + p.rank : ''), 16)}${pings[p.id] !== undefined ? `${pings[p.id]} ms` : ''}${p.hidden ? ' (hidden)' : ''}`).join('\n') || tr('никого', 'nobody'));
        return;
      }
      case 'perf': {
        const g = app.game;
        const nav = navigator as Navigator & { deviceMemory?: number };
        const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
        const out = [`fps ${roomFps.get() ?? '-'} · ${tr('графика', 'graphics')} ${graphics.get().level} · dpr ${devicePixelRatio} · ${tr('ядер', 'cores')} ${nav.hardwareConcurrency ?? '?'}${nav.deviceMemory ? ` · ${nav.deviceMemory} GB` : ''}${mem ? ` · heap ${Math.round(mem.usedJSHeapSize / 1048576)} MB` : ''}`];
        if (g) {
          const r = g.engine.renderer;
          const c = r.domElement;
          out.push(`calls ${r.info.render.calls} · triangles ${r.info.render.triangles} · textures ${r.info.memory.textures} · geometries ${r.info.memory.geometries} · programs ${r.info.programs?.length ?? '?'}`, `canvas ${c.width}x${c.height} (css ${c.clientWidth}x${c.clientHeight})`);
        } else out.push(tr('(вне комнаты: только общее)', '(outside a room: the basics only)'));
        return print(out.join('\n'));
      }
      case 'fps': {
        const on = !showFps.get();
        setShowFps(on);
        return ok(`fps: ${on ? tr('вкл', 'on') : tr('выкл', 'off')}`);
      }
      case 'errors':
        return print(pageErrors.length ? pageErrors.join('\n') : tr('ошибок нет', 'no errors'), pageErrors.length ? 'err' : 'dim');
      case 'e2e':
        (window as unknown as { __antiVoid: unknown }).__antiVoid = app;
        return ok(tr('window.__antiVoid готов', 'window.__antiVoid is set'));
      case 'js': {
        const code = line.trim().slice(2).trim();
        if (!code) throw new Error('js expression');
        type Run = (app: unknown, game: unknown, api: unknown) => Promise<unknown>;
        let fn: Run;
        try {
          // The js command runs the admin's own code in the admin's own tab, on purpose.
          // eslint-disable-next-line no-new-func
          fn = new Function('app', 'game', 'api', `return (async () => (${code}))()`) as Run;
        } catch {
          // eslint-disable-next-line no-new-func
          fn = new Function('app', 'game', 'api', `return (async () => { ${code} })()`) as Run;
        }
        return print(show(await fn(app, app.game, a)));
      }
      case 'copy': {
        const all = linesNow.current;
        const cmds = all.map((l, i) => (l.tone === 'cmd' ? i : -1)).filter((i) => i >= 0);
        // The output between the command before «copy» and «copy» itself.
        const from = args[0] === 'all' ? 0 : (cmds[cmds.length - 2] ?? 0);
        const to = cmds[cmds.length - 1] ?? all.length;
        const text = all.slice(from, to).map((l) => l.text).join('\n');
        try {
          await navigator.clipboard.writeText(text);
          return ok(tr(`скопировано строк: ${to - from}`, `copied lines: ${to - from}`));
        } catch {
          throw new Error(tr('браузер не дал скопировать: выдели текст мышью', 'the browser refused: select the text with the mouse'));
        }
      }
      case 'storage': {
        const rows: string[] = [];
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k) rows.push(`${pad(k, 44)}${(localStorage.getItem(k) ?? '').length} B`);
          }
        } catch {
          throw new Error(tr('хранилище недоступно', 'storage is not available'));
        }
        return print(rows.sort().join('\n') || tr('пусто', 'empty'));
      }
      case 'reload':
        location.reload();
        return;
      case 'win': {
        if (args[0] === 'reset') {
          setSize(null);
          saveSize(null);
          return ok(tr('обычный размер', 'default size'));
        }
        const m = /^(\d+)[x×*](\d+)$/i.exec(args[0] ?? '');
        if (!m) throw new Error('win WxH | reset');
        const next = { w: Math.max(SIZE_MIN_W, Math.min(Number(m[1]), innerWidth)), h: Math.max(SIZE_MIN_H, Math.min(Number(m[2]), innerHeight)) };
        setSize(next);
        saveSize(next);
        return ok(`${next.w}x${next.h}`);
      }
      default:
        throw new Error(tr(`не знаю «${cmd}», набери help`, `unknown «${cmd}», type help`));
    }
  }

  async function submit() {
    const line = value;
    setValue('');
    if (line.trim()) {
      const h = history.current;
      if (h[h.length - 1] !== line) h.push(line);
      saveHistory(h);
    }
    hi.current = history.current.length;
    print('> ' + line, 'cmd');
    const a = app.adminApi();
    if (!a) return;
    setBusy(true);
    try {
      await exec(a, line);
    } catch (e) {
      const code = errText(e);
      print(code === 'forbidden' ? tr('нельзя: нет права', 'not allowed') : code === 'invalid' ? tr('сервер не принял: проверь аргументы', 'the server refused: check the arguments') : code, 'err');
    } finally {
      setBusy(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }

  function complete() {
    const m = /^(\S*)$|^(.*\s)(@?)(\S*)$/.exec(value);
    if (!m) return;
    if (m[1] !== undefined) {
      const hits = commandNames().filter((c) => c.startsWith(m[1]!.toLowerCase()));
      if (hits.length === 1) setValue(hits[0] + ' ');
      else if (hits.length > 1) print(hits.join('  '), 'dim');
      return;
    }
    const head = m[2]!;
    const part = m[4]!.toLowerCase();
    const hits = [...nicks.current].filter((n) => n.toLowerCase().startsWith(part));
    if (hits.length === 1) setValue(`${head}@${hits[0]} `);
    else if (hits.length > 1) print(hits.map((n) => '@' + n).join('  '), 'dim');
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    // Keys typed here are the console's: the game and other windows never see them.
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!busy) void submit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      complete();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (hi.current > 0) setValue(history.current[--hi.current] ?? '');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (hi.current < history.current.length - 1) setValue(history.current[++hi.current] ?? '');
      else {
        hi.current = history.current.length;
        setValue('');
      }
    } else if (e.key === 'l' && e.ctrlKey) {
      e.preventDefault();
      linesNow.current = [];
      setLines([]);
    }
  }

  // Dragged by its title bar; the place is kept while the tab lives.
  function onDragStart(e: ReactPointerEvent<HTMLDivElement>) {
    if ((e.target as HTMLElement).closest('button')) return;
    const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    const dx = e.clientX - box.left;
    const dy = e.clientY - box.top;
    const move = (ev: PointerEvent) => setPos({ x: Math.min(Math.max(0, ev.clientX - dx), innerWidth - 80), y: Math.min(Math.max(0, ev.clientY - dy), innerHeight - 40) });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  if (!open || !api) return null;
  return (
    <div ref={box} className="admin-console" role="dialog" aria-label={tr('Консось', 'Console')} style={{ ...(pos ? { left: pos.x, top: pos.y, transform: 'none' } : {}), ...(size ? { width: size.w, height: size.h } : {}) }} onKeyDown={(e) => e.stopPropagation()} onPointerDown={() => input.current?.focus({ preventScroll: true })}>
      <div className="admin-console-bar" onPointerDown={onDragStart}>
        <span>@{api.account.username} · {api.account.role}{busy ? ' · …' : ''}</span>
        <span className="grow" />
        <span>Ctrl+K · ~</span>
        <button type="button" aria-label={t('close')} onClick={() => setOpen(false)}>
          ×
        </button>
      </div>
      <div className="admin-console-out" ref={out} onPointerDown={(e) => e.stopPropagation()}>
        {lines.map((l) => (
          <div key={l.id} className={l.tone ? `t-${l.tone}` : undefined}>
            {l.text || ' '}
          </div>
        ))}
      </div>
      <div className="admin-console-in">
        <span>&gt;</span>
        <input ref={input} value={value} spellCheck={false} autoComplete="off" autoCapitalize="off" aria-label={tr('Команда', 'Command')} placeholder="help" onChange={(e) => setValue(e.target.value)} onKeyDown={onKeyDown} />
      </div>
    </div>
  );
}
