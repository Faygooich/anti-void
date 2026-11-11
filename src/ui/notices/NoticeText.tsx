import { MentionText } from '../links/AtLink';

/**
 * A web address: with its scheme, with www., or a domain followed by a path (t.me/name). A bare
 * «word.word» is left alone, it is too often not a link.
 */
const URL_RE = /(?:https?:\/\/[^\s<>"«»]+|www\.[^\s<>"«»]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"«»]*)/gi;
/** Punctuation a sentence puts after a link is not part of it. */
const TRAIL = /[.,!?:;)\]»'"]+$/;
/** **bold**: the admin's form puts the stars round the chosen words. A lone ** stays as it is. */
const BOLD_RE = /\*\*(?=\S)([\s\S]*?\S)\*\*/g;

function parts(text: string): ({ url: string; label: string } | string)[] {
  const out: ({ url: string; label: string } | string)[] = [];
  let at = 0;
  for (const m of text.matchAll(URL_RE)) {
    const raw = m[0].replace(TRAIL, '');
    const start = m.index ?? 0;
    if (start > at) out.push(text.slice(at, start));
    out.push({
      url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}`,
      label: raw.replace(/^https?:\/\//i, '').replace(/\/$/, ''),
    });
    at = start + raw.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/**
 * Puts ** round the chosen words, or takes them off when they already have them. Nothing chosen:
 * a pair of ** with the caret between them.
 */
export function toggleBold(text: string, from: number, to: number): { text: string; from: number; to: number } {
  const sel = text.slice(from, to);
  if (sel.length >= 4 && sel.startsWith('**') && sel.endsWith('**')) {
    return { text: text.slice(0, from) + sel.slice(2, -2) + text.slice(to), from, to: to - 4 };
  }
  if (text.slice(from - 2, from) === '**' && text.slice(to, to + 2) === '**') {
    return { text: text.slice(0, from - 2) + sel + text.slice(to + 2), from: from - 2, to: to - 2 };
  }
  return { text: text.slice(0, from) + '**' + sel + '**' + text.slice(to), from: from + 2, to: to + 2 };
}

/** @names and web addresses as links, with the same pen wave under them. */
function Linked(props: { text: string }) {
  return (
    <>
      {parts(props.text).map((p, i) =>
        typeof p === 'string' ? (
          <MentionText key={i} text={p} />
        ) : (
          <a key={i} className="at-link notice-url" href={p.url} target="_blank" rel="noopener noreferrer" title={p.url}>
            {p.label}
          </a>
        ),
      )}
    </>
  );
}

/** One line of the notice: **bold** pieces, links inside them too. */
function Line(props: { text: string }) {
  const out: React.ReactNode[] = [];
  let at = 0;
  for (const m of props.text.matchAll(BOLD_RE)) {
    const start = m.index ?? 0;
    if (start > at) out.push(<Linked key={`t${at}`} text={props.text.slice(at, start)} />);
    out.push(
      <strong key={`b${start}`} className="notice-bold">
        <Linked text={m[1] ?? ''} />
      </strong>,
    );
    at = start + m[0].length;
  }
  if (at < props.text.length) out.push(<Linked key={`t${at}`} text={props.text.slice(at)} />);
  return <>{out}</>;
}

/**
 * The admin's text. Each line is a paragraph, a new one starts a little lower than the next line
 * of the same paragraph would; **words** are bold.
 */
export function NoticeText(props: { text: string }) {
  return (
    <>
      {props.text.split('\n').map((line, i) => (
        <span key={i} className="notice-par">
          {line.trim() ? <Line text={line} /> : '\u00a0'}
        </span>
      ))}
    </>
  );
}
