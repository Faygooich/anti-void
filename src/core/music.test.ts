import { describe, expect, it } from 'vitest';
import type { MusicPlayback } from '../types/subspace';
import { endedAgreed, voteEnded } from './music';

describe('guests agreeing that a track ended', () => {
  const pb: MusicPlayback = { trackId: 'a', startedAt: 1000, pausedAt: null };

  it('needs strictly more than half of the players present', () => {
    let votes = voteEnded(null, pb, 'g1');
    expect(endedAgreed(votes, pb, ['g1'])).toBe(true);
    expect(endedAgreed(votes, pb, ['g1', 'g2'])).toBe(false);
    votes = voteEnded(votes, pb, 'g2');
    expect(endedAgreed(votes, pb, ['g1', 'g2'])).toBe(true);
    expect(endedAgreed(votes, pb, ['g1', 'g2', 'g3', 'g4'])).toBe(false);
    // Only the players still here count.
    expect(endedAgreed(votes, pb, ['g2', 'g3', 'g4'])).toBe(false);
    expect(endedAgreed(null, pb, ['g1'])).toBe(false);
    expect(endedAgreed(votes, pb, [])).toBe(false);
  });

  it('forgets reports about an earlier playback', () => {
    const votes = voteEnded(null, pb, 'g1');
    const restarted: MusicPlayback = { ...pb, startedAt: 5000 };
    expect(endedAgreed(votes, restarted, ['g1'])).toBe(false);
    const fresh = voteEnded(votes, restarted, 'g2');
    expect([...fresh.voters]).toEqual(['g2']);
    expect(endedAgreed(fresh, restarted, ['g1', 'g2'])).toBe(false);
    expect(endedAgreed(voteEnded(fresh, { ...restarted, trackId: 'b' }, 'g1'), restarted, ['g1'])).toBe(false);
  });
});
