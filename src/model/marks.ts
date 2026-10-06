/**
 * The simple marks of a profile's text blocks: **bold**, *italic*, ~~struck~~, and @names that
 * become links inside the game. Parsed into pieces (never HTML), one level deep: marks don't nest,
 * an unclosed one stays as typed.
 */
export type MarkPiece =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'strike'; text: string }
  | { kind: 'mention'; name: string };

// A mark hugs its words: "2 * 3 * 4" is arithmetic, not italic.
const TOKEN = /\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*|~~(?!\s)([^~\n]+?)(?<!\s)~~|\*(?!\s)([^*\n]+?)(?<!\s)\*|@([A-Za-z][A-Za-z0-9_]{2,31})\b/g;

export function parseMarks(text: string): MarkPiece[] {
  const out: MarkPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    // "@" in the middle of a word (an e-mail) is not a link.
    if (m[4] && i > 0 && /[\w.]/.test(text[i - 1]!)) continue;
    if (i > at) out.push({ kind: 'text', text: text.slice(at, i) });
    if (m[1] !== undefined) out.push({ kind: 'bold', text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: 'strike', text: m[2] });
    else if (m[3] !== undefined) out.push({ kind: 'italic', text: m[3] });
    else out.push({ kind: 'mention', name: m[4]!.toLowerCase() });
    at = i + m[0].length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}

export type MentionPiece = { kind: 'text'; text: string } | { kind: 'mention'; name: string };

const MENTION = /@([A-Za-z][A-Za-z0-9_]{2,31})\b/g;

/** Only the @names of any text a player wrote (chat, guestbook, captions): the rest stays as typed. */
export function parseMentions(text: string): MentionPiece[] {
  const out: MentionPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(MENTION)) {
    const i = m.index ?? 0;
    if (i > 0 && /[\w.@]/.test(text[i - 1]!)) continue;
    if (i > at) out.push({ kind: 'text', text: text.slice(at, i) });
    out.push({ kind: 'mention', name: m[1]!.toLowerCase() });
    at = i + m[0].length;
  }
  if (at < text.length) out.push({ kind: 'text', text: text.slice(at) });
  return out;
}
