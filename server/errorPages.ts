/**
 * The pages a browser gets when something is off: a path that isn't there (404), a request it
 * shouldn't make (400/403), a failure on our side (500). Self-contained HTML in the game's look —
 * no scripts or files from the server, so they work whatever state it is in. The "updating" page
 * shown while Amvera restarts the server is public/updating.html (served by the service worker).
 */

type Lang = 'ru' | 'en';

interface Copy {
  title: string;
  text: string;
  action: string;
}

const COPY: Record<number, Record<Lang, Copy>> = {
  400: {
    ru: { title: 'Странная ссылка', text: 'В адресе что-то сломалось, и мы не поняли, куда вы хотели попасть.', action: 'На главную' },
    en: { title: 'An odd link', text: 'Something in the address is broken, so we could not tell where you were heading.', action: 'Home' },
  },
  403: {
    ru: { title: 'Сюда нельзя', text: 'Эта часть Анти-пустоты закрыта.', action: 'На главную' },
    en: { title: 'Not this way', text: 'This part of Anti-void is closed.', action: 'Home' },
  },
  404: {
    ru: { title: 'Здесь пустота', text: 'Такой страницы нет — даже в Анти-пустоте. Возможно, ссылка устарела или в ней опечатка.', action: 'На главную' },
    en: { title: 'Only void here', text: 'There is no such page — not even in Anti-void. The link may be old or mistyped.', action: 'Home' },
  },
  500: {
    ru: { title: 'Что-то сломалось', text: 'У нас на сервере что-то пошло не так. Попробуйте ещё раз через минуту.', action: 'Обновить' },
    en: { title: 'Something broke', text: 'Something went wrong on our server. Please try again in a minute.', action: 'Reload' },
  },
};

/** Russian unless the browser clearly prefers another language. */
export function pickLang(acceptLanguage: string | undefined): Lang {
  const first = (acceptLanguage ?? '').split(',')[0]?.trim().toLowerCase() ?? '';
  // Nothing, or "*": any language will do.
  if (!/^[a-z]{2}/.test(first)) return 'ru';
  return first.startsWith('ru') || first.startsWith('uk') || first.startsWith('be') || first.startsWith('kk') ? 'ru' : 'en';
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The 404 text for anti-void.ru/@name when there is neither such a player nor such a subspace. */
const NO_NAME: Record<Lang, (name: string) => string> = {
  ru: (name) => `Нет ни игрока, ни сабспейса @${name}. Возможно, его переименовали или в ссылке опечатка.`,
  en: (name) => `There is no player or subspace @${name}. It may have been renamed, or the link is mistyped.`,
};

export function errorPage(status: number, lang: Lang, missingName?: string): string {
  const base = (COPY[status] ?? COPY[500]!)[lang];
  const copy = missingName ? { ...base, text: NO_NAME[lang](missingName) } : base;
  const reload = status >= 500;
  const href = reload ? '' : '/';
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${status} · ${escape(copy.title)} · Анти-пустота</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>${PAGE_CSS}</style>
</head>
<body>
<main class="card">
  <div class="void" aria-hidden="true"><span></span></div>
  <p class="code">${status}</p>
  <h1>${escape(copy.title)}</h1>
  <p class="text">${escape(copy.text)}</p>
  <a class="btn" href="${href}"${reload ? ' onclick="location.reload();return false"' : ''}>${escape(copy.action)}</a>
</main>
</body>
</html>`;
}

/** Shared with public/updating.html: the game's colours, Manrope when it is installed. */
export const PAGE_CSS = `
:root{--bg:#f4f3f0;--ink:#2c2a27;--muted:#938d85;--line:rgba(44,42,39,.09);--accent:#7482ee;--accent-soft:rgba(116,130,238,.14)}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:var(--bg);color:var(--ink);font:15px/1.55 'Manrope Variable','Manrope',system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
body{display:grid;place-items:center;min-height:100vh;padding:24px 16px}
.card{width:min(440px,100%);text-align:center;display:flex;flex-direction:column;align-items:center;gap:10px}
.void{width:112px;height:112px;margin-bottom:10px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 50% 40%,#fff 0,#fbfaf8 45%,rgba(255,255,255,0) 70%)}
.void span{width:54px;height:54px;border-radius:50%;border:1.5px solid var(--line);box-shadow:0 10px 34px rgba(46,38,30,.07);animation:breathe 3.6s cubic-bezier(.45,0,.55,1) infinite}
.code{margin:0;font-size:13px;font-weight:600;letter-spacing:.14em;color:var(--muted)}
h1{margin:0;font-size:clamp(28px,6vw,38px);font-weight:300;letter-spacing:-.01em}
.text{margin:0 0 12px;color:#5d5953;max-width:36ch}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 22px;border-radius:999px;background:var(--ink);color:#fff;text-decoration:none;font-weight:600;transition:transform .2s cubic-bezier(.22,.8,.28,1)}
.btn:hover{transform:translateY(-1.5px)}
.btn:active{transform:scale(.97)}
.btn:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
@keyframes breathe{0%,100%{transform:scale(.92);border-color:var(--line)}50%{transform:scale(1.04);border-color:var(--accent-soft)}}
@media (prefers-reduced-motion:reduce){.void span{animation:none}}
`;
