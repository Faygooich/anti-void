import { NET } from '../config/net';
import type { PlayerState } from '../types/player';

interface Snapshot {
  t: number;
  state: PlayerState;
}

const MAX_SNAPSHOTS = 24;

/**
 * Smooths a remote Матия's movement: snapshots arrive ~12 times a second with jitter, and we
 * render slightly in the past (NET.interpolationDelayMs) blending between the two surrounding
 * snapshots. If packets stop, we extrapolate briefly along the last velocity, then hold.
 */
export class InterpolationBuffer {
  private snaps: Snapshot[] = [];

  push(state: PlayerState, receivedAt: number): void {
    this.snaps.push({ t: receivedAt, state });
    if (this.snaps.length > MAX_SNAPSHOTS) this.snaps.shift();
  }

  get latest(): PlayerState | null {
    return this.snaps[this.snaps.length - 1]?.state ?? null;
  }

  sample(now: number): { x: number; y: number; z: number; vx: number; vz: number } | null {
    const n = this.snaps.length;
    if (!n) return null;
    const renderT = now - NET.interpolationDelayMs;
    const first = this.snaps[0]!;
    if (renderT <= first.t) return pos(first.state);
    for (let i = n - 1; i > 0; i--) {
      const a = this.snaps[i - 1]!;
      const b = this.snaps[i]!;
      if (renderT >= a.t && renderT <= b.t) {
        const k = b.t > a.t ? (renderT - a.t) / (b.t - a.t) : 1;
        return {
          x: a.state.position.x + (b.state.position.x - a.state.position.x) * k,
          y: a.state.position.y + (b.state.position.y - a.state.position.y) * k,
          z: a.state.position.z + (b.state.position.z - a.state.position.z) * k,
          vx: b.state.velocity.x,
          vz: b.state.velocity.z,
        };
      }
    }
    const last = this.snaps[n - 1]!;
    const ahead = Math.min(NET.maxExtrapolationMs, renderT - last.t) / 1000;
    const p = pos(last.state);
    return { ...p, x: p.x + last.state.velocity.x * ahead, z: p.z + last.state.velocity.z * ahead };
  }
}

function pos(s: PlayerState) {
  return { x: s.position.x, y: s.position.y, z: s.position.z, vx: s.velocity.x, vz: s.velocity.z };
}
