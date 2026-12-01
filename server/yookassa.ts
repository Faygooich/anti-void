/**
 * ЮKassa for «Поддержать игру». The keys live only in the server's env (YOOKASSA_SHOP_ID,
 * YOOKASSA_SECRET), never in the repository. Without them payments are off; SUPPORT_DEMO=1 (a local
 * server only) counts every order as paid at once, so the whole flow can be tried without money.
 *
 * A notification from ЮKassa is never believed as it comes: the payment is asked for again by its id
 * and only its status from that answer counts.
 */
import { randomUUID } from 'node:crypto';

const API = 'https://api.yookassa.ru/v3';

export type PaymentMode = 'live' | 'demo' | 'off';

export function paymentMode(env: NodeJS.ProcessEnv = process.env): PaymentMode {
  if (env.YOOKASSA_SHOP_ID && env.YOOKASSA_SECRET) return 'live';
  if (env.SUPPORT_DEMO === '1') return 'demo';
  return 'off';
}

const auth = (env: NodeJS.ProcessEnv) => `Basic ${Buffer.from(`${env.YOOKASSA_SHOP_ID}:${env.YOOKASSA_SECRET}`).toString('base64')}`;

export interface Payment {
  id: string;
  status: 'pending' | 'waiting_for_capture' | 'succeeded' | 'canceled';
  amount: { value: string; currency: string };
  metadata?: Record<string, string>;
  confirmation?: { type: string; confirmation_url?: string };
}

/**
 * A payment for an order: the player is sent to `confirmation_url` and comes back to `returnUrl`.
 * The order's id rides along in the metadata.
 */
export async function createPayment(o: { orderId: string; amount: number; description: string; returnUrl: string }, env: NodeJS.ProcessEnv = process.env): Promise<Payment> {
  const r = await fetch(`${API}/payments`, {
    method: 'POST',
    headers: { Authorization: auth(env), 'Idempotence-Key': randomUUID(), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      amount: { value: `${o.amount}.00`, currency: 'RUB' },
      capture: true,
      confirmation: { type: 'redirect', return_url: o.returnUrl },
      description: o.description,
      metadata: { orderId: o.orderId },
      // TODO when the shop is approved: check in the ЮKassa cabinet whether a self-employed shop needs a
      // `receipt` here for «Мой налог», or registers the income by itself.
    }),
  });
  if (!r.ok) throw new Error(`yookassa ${r.status}`);
  return (await r.json()) as Payment;
}

/** The payment as ЮKassa has it now. */
export async function getPayment(id: string, env: NodeJS.ProcessEnv = process.env): Promise<Payment> {
  if (!/^[0-9a-f-]{20,64}$/i.test(id)) throw new Error('bad payment id');
  const r = await fetch(`${API}/payments/${id}`, { headers: { Authorization: auth(env) } });
  if (!r.ok) throw new Error(`yookassa ${r.status}`);
  return (await r.json()) as Payment;
}
