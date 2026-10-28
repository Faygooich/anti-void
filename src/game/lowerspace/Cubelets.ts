import { CUBELETS } from '../../config/lowerspace';
import { cubeletAtRest, cubeletById, cubeletsAround, kickCubelet, stepCubelet, type CubeletBody, type CubeletState, type Snocube } from '../../model/lowerspace';
import type { CubeletSnap } from '../../network/protocol';

/** Snocubelets are drawn this far round the player, metres. */
const DRAW_RADIUS = 150;
/** The world round the player is gone over again after this many metres. */
const REBUILD_AFTER = 16;
/** How fast one tumbles for each m/s it flies, radians per second. */
const TUMBLE = 1.1;

/**
 * The snocubelets on this screen (D61-D64). Most lie where the world put them; those the server says
 * moved are wherever it says, flying on between its words by the same rules. A kick by the own Матия
 * shows at once (the server's word follows and wins).
 */
export class Cubelets {
  private home: Snocube[] = [];
  private homeAt: { x: number; z: number } | null = null;
  private readonly moved = new Map<string, CubeletState>();
  /** How each one is turned: round the vertical and tipped over. */
  private readonly turn = new Map<string, { yaw: number; roll: number }>();

  /** The server's word: these are here now and fly so. */
  heard(list: readonly CubeletSnap[]): void {
    for (const c of list) {
      const known = this.moved.get(c.id);
      const home = known ? null : cubeletById(c.id);
      if (!known && !home) continue;
      const st = known ?? cubeletAtRest(home!);
      st.x = c.x;
      st.y = c.y;
      st.z = c.z;
      st.vx = c.vx;
      st.vy = c.vy;
      st.vz = c.vz;
      st.awake = c.vx !== 0 || c.vy !== 0 || c.vz !== 0;
      this.moved.set(c.id, st);
    }
  }

  /** One frame: the own Матия may kick some; the flying ones fly on. What to draw, and where. */
  update(dt: number, body: CubeletBody): { cube: Snocube; roll: number }[] {
    if (!this.homeAt || Math.hypot(body.x - this.homeAt.x, body.z - this.homeAt.z) > REBUILD_AFTER) {
      this.homeAt = { x: body.x, z: body.z };
      this.home = cubeletsAround(body.x, body.z, DRAW_RADIUS);
    }
    const reach = CUBELETS.size.max + CUBELETS.body.radius + 0.5;
    for (const h of this.home) {
      if (this.moved.has(h.id) || Math.hypot(h.x - body.x, h.z - body.z) > reach) continue;
      const st = cubeletAtRest(h);
      if (kickCubelet(st, body)) this.moved.set(h.id, st);
    }
    const out: { cube: Snocube; roll: number }[] = [];
    for (const st of this.moved.values()) {
      if (Math.hypot(st.x - body.x, st.z - body.z) <= reach) kickCubelet(st, body);
      stepCubelet(st, dt);
      if (Math.hypot(st.x - body.x, st.z - body.z) > DRAW_RADIUS) continue;
      const home = cubeletById(st.id);
      if (!home) continue;
      const t = this.turn.get(st.id) ?? { yaw: home.yaw, roll: 0 };
      if (st.awake) {
        const speed = Math.hypot(st.vx, st.vy, st.vz);
        t.yaw += Math.hypot(st.vx, st.vz) * TUMBLE * 0.6 * dt;
        t.roll += speed * TUMBLE * dt;
      } else {
        // Lying still, it settles flat on a face.
        const flat = Math.round(t.roll / (Math.PI / 2)) * (Math.PI / 2);
        t.roll += (flat - t.roll) * Math.min(1, dt * 6);
      }
      this.turn.set(st.id, t);
      out.push({ cube: { ...home, x: st.x, y: st.y, z: st.z, yaw: t.yaw }, roll: t.roll });
    }
    for (const h of this.home) if (!this.moved.has(h.id)) out.push({ cube: h, roll: 0 });
    return out;
  }
}
