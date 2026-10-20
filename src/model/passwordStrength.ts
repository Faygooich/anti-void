/**
 * How strong a new password is: «Слабый», «Средний» or «Надёжный». The client fills the meter by it
 * and the server refuses a weak one on registration and on a password change (old passwords still
 * log in). Shared, so the meter and the server never disagree.
 */
export type PasswordLevel = 'weak' | 'medium' | 'strong';

/** Shorter than this is weak whatever it is made of. */
export const PASSWORD_MIN = 8;
/** This long with two kinds of characters is strong. */
const PASSWORD_LONG = 12;

/** The passwords everyone tries first; with two kinds of characters they would pass as medium. */
const COMMON = new Set([
  'password1', 'password123', 'qwerty123', 'qwerty1234', '1q2w3e4r', '1q2w3e4r5t', 'qwe123qwe', 'abc12345', 'abcd1234',
  'asdf1234', 'zxcv1234', 'iloveyou1', 'admin123', 'admin1234', 'qazwsx123', 'йцукен123', 'пароль123', 'qwerty12',
]);

/** Lowercase, uppercase, digits and the rest; letters of any script count. */
function kinds(pw: string): number {
  let lower = false;
  let upper = false;
  let digit = false;
  let other = false;
  for (const ch of pw) {
    if (/\d/.test(ch)) digit = true;
    else if (ch.toLowerCase() !== ch.toUpperCase()) {
      if (ch === ch.toLowerCase()) lower = true;
      else upper = true;
    } else other = true;
  }
  return +lower + +upper + +digit + +other;
}

export function passwordLevel(pw: string, username = ''): PasswordLevel {
  const n = [...pw].length;
  const k = kinds(pw);
  const low = pw.toLowerCase();
  const name = username.trim().toLowerCase();
  if (n < PASSWORD_MIN || k < 2 || COMMON.has(low) || (name.length >= 3 && low.includes(name))) return 'weak';
  if (n >= PASSWORD_LONG || k >= 3) return 'strong';
  return 'medium';
}

/** How full the meter is, 0..1: each level has its own stretch and length moves within it. */
export function passwordFill(pw: string, username = ''): number {
  const n = [...pw].length;
  if (!n) return 0;
  const level = passwordLevel(pw, username);
  if (level === 'weak') return 0.06 + 0.26 * Math.min(1, n / PASSWORD_MIN);
  if (level === 'medium') return 0.42 + 0.24 * Math.min(1, (n - PASSWORD_MIN) / (PASSWORD_LONG - PASSWORD_MIN));
  return 0.74 + 0.26 * Math.min(1, (n - PASSWORD_MIN) / 8);
}

/** The longest password hint (Аккаунт → «Подсказка к паролю»). */
export const PASSWORD_HINT_MAX = 60;
