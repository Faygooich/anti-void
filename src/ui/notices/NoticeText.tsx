import { Fragment } from 'react';
import { MentionText } from '../links/AtLink';

/**
 * A web address: with its scheme, with www., or a domain followed by a path (t.me/name). A bare
 * «word.word» is left alone, it is too often not a link.
 */
const URL_RE = /(?:https?:\/\/[^\s<>"«»]+|www\.[^\s<>"«»]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"«»]*)/gi;
/** Punctuation a sentence puts after a link is not part of it. */
const TRAIL = /[.,!?:;)\]»'"]+$/;

function parts(text: string): ({ url: string; label: string } | string)[] {
  const out: ({ url: string; label: string } | string)[] = [];
  let at = 0;
  for (const m of text.matchAll(URL_RE)) {
    const raw = m[0].replace(TRAIL, '');
    const start = m.index ?? 0;
    if (start > at) out.push(text.slice(at, start));
    out.push({ url: /^https?:\/\//i.test(raw) ? raw : `https://${raw}`, label: raw.replace(/^https?:\/\//i, '').replace(/\/$/, '') });
    at = start + raw.length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** The admin's text: @names and web addresses are links, with the same pen wave under them. */
export function NoticeText(props: { text: string }) {
  return (
    <>
      {parts(props.text).map((p, i) =>
        typeof p === 'string' ? (
          <MentionText key={i} text={p} />
        ) : (
          <Fragment key={i}>
            <a className="at-link notice-url" href={p.url} target="_blank" rel="noopener noreferrer" title={p.url}>
              {p.label}
            </a>
          </Fragment>
        ),
      )}
    </>
  );
}
