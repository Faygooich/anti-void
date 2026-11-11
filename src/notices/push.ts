import type { ServerBackend } from '../backend/ServerBackend';

/**
 * «Присылать уведомления на устройство»: the admin's notifications as web pushes on this device (the
 * service worker public/sw.js shows them, server/push.ts sends them). A device is on for one account:
 * the browser's subscription plus a note of whose it is (another account signed in here sees it off).
 *
 * - unsupported: the browser has no web push (or the iPhone's Safari outside the home screen: ios);
 * - denied: notifications are blocked for the site in the browser, only its settings can undo it.
 */
export type PushState = 'unsupported' | 'ios' | 'denied' | 'off' | 'on';

const NOTE = (accountId: string) => `anti-void.push.${accountId}`;
/** The message a click on a push sends to an open tab (public/sw.js). */
export const NOTICES_OPEN_MESSAGE = 'anti-void:notices-open';
/** The message a push that came sends to every open tab (public/sw.js): load the list again. */
export const NOTICE_NEW_MESSAGE = 'anti-void:notice-new';

const note = {
  get(accountId: string): string | null {
    try {
      return localStorage.getItem(NOTE(accountId));
    } catch {
      return null;
    }
  },
  set(accountId: string, endpoint: string | null) {
    try {
      if (endpoint) localStorage.setItem(NOTE(accountId), endpoint);
      else localStorage.removeItem(NOTE(accountId));
    } catch {
      /* nothing kept */
    }
  },
};

/** iPhone and iPad (an iPad says it is a Mac, but has touch). */
export const isIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Opened from the home screen as an app. */
export const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** The site's service worker, registered now if it was not yet (it is only registered in production builds). */
async function worker(): Promise<ServiceWorkerRegistration> {
  const had = await navigator.serviceWorker.getRegistration('/');
  if (!had) await navigator.serviceWorker.register('/sw.js');
  return navigator.serviceWorker.ready;
}

async function current(): Promise<PushSubscription | null> {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** What can be told at once, without asking the browser for its subscription (pushState says for sure). */
export function pushStateNow(accountId: string): PushState {
  if (!supported()) return isIos() && !isStandalone() ? 'ios' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && note.get(accountId) ? 'on' : 'off';
}

export async function pushState(accountId: string): Promise<PushState> {
  if (!supported()) return isIos() && !isStandalone() ? 'ios' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const sub = await current().catch(() => null);
  return sub && Notification.permission === 'granted' && note.get(accountId) === sub.endpoint ? 'on' : 'off';
}

const bytes = (b64url: string) => {
  const s = atob((b64url + '='.repeat((4 - (b64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const sameKey = (a: ArrayBuffer | null, b: Uint8Array) => {
  if (!a || a.byteLength !== b.length) return false;
  const x = new Uint8Array(a);
  return x.every((v, i) => v === b[i]);
};

/** Asks the browser (its own question about notifications) and subscribes this device. */
export async function pushOn(backend: ServerBackend, accountId: string): Promise<PushState> {
  const asked = await Notification.requestPermission();
  if (asked !== 'granted') return asked === 'denied' ? 'denied' : 'off';
  const reg = await worker();
  const key = bytes(await backend.pushKey());
  let sub = await reg.pushManager.getSubscription();
  // Made with another server key: no use any more.
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => undefined);
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await backend.pushSubscribe(sub.toJSON());
  note.set(accountId, sub.endpoint);
  return 'on';
}

export async function pushOff(backend: ServerBackend, accountId: string): Promise<PushState> {
  const sub = await current().catch(() => null);
  if (sub) {
    await backend.pushUnsubscribe(sub.endpoint).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  }
  note.set(accountId, null);
  return 'off';
}

/** Signing out: this device stops getting that account's pushes (the browser's subscription stays for the next one). */
export async function pushForget(backend: ServerBackend, accountId: string): Promise<void> {
  if (!supported() || !note.get(accountId)) return;
  const sub = await current().catch(() => null);
  if (sub) await backend.pushUnsubscribe(sub.endpoint).catch(() => undefined);
  note.set(accountId, null);
}
