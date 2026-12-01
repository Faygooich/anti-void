import { describe, expect, it } from 'vitest';
import type { SupportOrderView } from '../../model/support';
import { waitingRows } from './SupportWaiting';

const order = (o: Partial<SupportOrderView>): SupportOrderView => ({
  id: 'so_x',
  username: 'ann',
  amount: 300,
  anon: false,
  hideAmount: false,
  drawing: null,
  stickerRemoved: false,
  paidAt: '2026-12-01T10:00:00.000Z',
  badgeGivenAt: null,
  ...o,
});

describe('«Ждут «Благодарность»»', () => {
  it('puts a player once with all the payments not answered, longest waiting first', () => {
    const rows = waitingRows([
      order({ id: 'a', username: 'ann', amount: 300, paidAt: '2026-12-01T10:00:00.000Z', drawing: 'd1' }),
      order({ id: 'b', username: 'bob', amount: 50, paidAt: '2026-11-30T10:00:00.000Z', anon: true }),
      order({ id: 'c', username: 'ann', amount: 500, paidAt: '2026-11-29T10:00:00.000Z', drawing: 'd2', stickerRemoved: true }),
      order({ id: 'd', username: 'cid', amount: 100, badgeGivenAt: '2026-12-01T11:00:00.000Z' }),
    ]);
    expect(rows.map((r) => [r.username, r.total, r.count, r.anon, r.drawings])).toEqual([
      ['ann', 800, 2, false, ['d1']],
      ['bob', 50, 1, true, []],
    ]);
  });
});
