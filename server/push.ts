import webpush from 'web-push';
import { z } from 'zod';
import type { AppDatabase } from './db';

/**
 * The admin's notifications as web pushes: a player who turned «Присылать уведомления на
 * устройство» on gets each new one on that device (PC or phone) even with the site closed, if it is
 * addressed to them (the same audiences as the «#?!» list). The VAPID keys are made once and kept in
 * the database, so subscriptions survive restarts and deploys.
 */

/**
 * The push services browsers use (Chrome and its kin, Firefox, Edge, Safari). The server sends a
 * request to a subscription's endpoint, so it has to be one of these and nothing a player made up
 * (an address inside the hosting's network, for one). PUSH_HOSTS adds more, comma-separated.
 */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', '.push.services.mozilla.com', '.notify.windows.com', '.push.apple.com', ...(process.env.PUSH_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)];

/** Whether a subscription's endpoint is an HTTPS address of a known push service. */
export function pushEndpointOk(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((h) => (h.startsWith('.') ? host.endsWith(h) : host === h));
}

/** What the browser's PushSubscription.toJSON() gives, as much as the server keeps. */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000).refine(pushEndpointOk),
  keys: z.object({ p256dh: z.string().min(16).max(200), auth: z.string().min(8).max(100) }),
});
export type PushSubscriptionJson = z.infer<typeof pushSubscriptionSchema>;

/** How many devices one account keeps; a new one past it pushes the oldest out. */
export const PUSH_DEVICES_MAX = 10;
/** Push services keep an undelivered message up to about four weeks. */
const TTL_MAX_S = 28 * 86_400;
/** The push's own title; the admin's text goes under it. */
const TITLE = 'Анти-пустота';
/** The VAPID «subject»: who to contact about these pushes. */
const SUBJECT = process.env.VAPID_SUBJECT ?? 'https://anti-void.ru';

/** The admin's **bold** has no place in a system notification. */
export const plainNotice = (text: string) => text.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '$1');

export class NoticePush {
  private readonly keys: { publicKey: string; privateKey: string };

  constructor(private readonly db: AppDatabase) {
    this.keys = db.vapidKeys(() => webpush.generateVAPIDKeys());
  }

  get publicKey(): string {
    return this.keys.publicKey;
  }

  /** A new notification, to every subscribed device of everyone it is for. Never throws. */
  async send(notice: { id: string; text: string; expiresAt: number }): Promise<void> {
    // Subscriptions kept before endpoints were checked are looked at here too.
    const subs = this.db.pushSubs().filter((s) => pushEndpointOk(s.endpoint));
    if (!subs.length) return;
    const forUser = new Map<string, boolean>();
    const to = subs.filter((s) => {
      let yes = forUser.get(s.userId);
      if (yes === undefined) forUser.set(s.userId, (yes = this.db.noticesFor(s.userId).some((n) => n.id === notice.id)));
      return yes;
    });
    if (!to.length) return;
    const payload = JSON.stringify({ id: notice.id, title: TITLE, body: plainNotice(notice.text) });
    const TTL = Math.max(60, Math.min(TTL_MAX_S, Math.round((notice.expiresAt - Date.now()) / 1000)));
    let sent = 0;
    let gone = 0;
    for (let i = 0; i < to.length; i += 20) {
      await Promise.all(
        to.slice(i, i + 20).map(async (s) => {
          try {
            await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
              TTL,
              urgency: 'normal',
              vapidDetails: { subject: SUBJECT, publicKey: this.keys.publicKey, privateKey: this.keys.privateKey },
            });
            sent++;
          } catch (e) {
            const code = (e as { statusCode?: number }).statusCode;
            // The browser dropped it (unsubscribed, cleared, uninstalled): forget it.
            if (code === 404 || code === 410) {
              this.db.dropPushSub(s.endpoint);
              gone++;
            } else console.warn(`[push] ${notice.id} to @${s.userId}: ${code ?? ''} ${(e as Error).message}`);
          }
        }),
      );
    }
    console.log(`[push] notification ${notice.id}: sent to ${sent} device(s)${gone ? `, ${gone} gone` : ''}`);
  }
}
