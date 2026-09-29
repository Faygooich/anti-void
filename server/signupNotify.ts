/**
 * Pings a Telegram chat with the username whenever someone registers. Configured through
 * SIGNUP_TELEGRAM_TOKEN / SIGNUP_TELEGRAM_CHAT — silently off without both.
 */

export interface SignupNotifySettings {
  token: string;
  chatId: string;
}

/** Reads the SIGNUP_TELEGRAM_* environment; null (notifications off) without a bot token and a chat. */
export function signupNotifySettingsFromEnv(env = process.env): SignupNotifySettings | null {
  const token = env.SIGNUP_TELEGRAM_TOKEN?.trim();
  const chatId = env.SIGNUP_TELEGRAM_CHAT?.trim();
  if (!token || !chatId) return null;
  return { token, chatId };
}

/** Fire-and-forget: a failed or slow Telegram call must never hold up or fail registration. */
export function notifyNewSignup(settings: SignupNotifySettings, username: string): void {
  const text = `🆕 Новый игрок: ${username}`;
  fetch(`https://api.telegram.org/bot${settings.token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: settings.chatId, text }),
  })
    .then(async (res) => {
      if (!res.ok) console.error('Signup notify failed:', res.status, await res.text().catch(() => ''));
    })
    .catch((err) => console.error('Signup notify failed:', err));
}
