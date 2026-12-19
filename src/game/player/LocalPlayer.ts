import { MOVEMENT } from '../../config/player';
import { SNOCUBES } from '../../config/lowerspace';
import { LIMITS } from '../../model/schemas';
import type { Activity, AnimationProfile, EmoteId } from '../../types/character';
import type { MotionState, PlayerState } from '../../types/player';
import type { RoomDimensions } from '../../types/subspace';
import { WALL_IDS } from '../../types/subspace';
import { inShape, partDistance, shapeOf } from '../../model/roomShape';
import { damp } from '../../utils/timing';
import type { Keyboard } from '../input/Keyboard';
import { OOB_NO_RETURN } from '../../config/oob';
import { distanceOutside, keepOut } from '../oob/outOfBounds';
import { groundAt, moveWithCollision, type Aabb } from '../room/collision';

/**
 * The local Матия's body: reads keys, moves relative to the camera, slides along walls and
 * objects, jumps. Velocity eases in and out (a touch of softness, not ice-skating).
 * This is the Local Player State — never part of the shared world.
 */
export class LocalPlayer {
  x: number;
  z: number;
  y = 0;
  vx = 0;
  vz = 0;
  vy = 0;
  facing: 1 | -1 = 1;
  running = false;
  enabled = true;
  emote: EmoteId | null = null;
  /** The emote is a rule's (PlayerState.solo). */
  solo = false;
  /** The emote's key is held: it plays again each time it ends (PlayerState.rep). */
  rep = false;
  /** What the player is busy with in the interface (sent along, so everyone sees the Матия's loop). */
  activity: Activity | null = null;
  /** Object ids the Матия bumped into or stands on this frame (for "touch" triggers). */
  touched: string[] = [];
  /** Height of what the feet rest on right now: 0 on the floor, the top of an object on it. */
  groundY = 0;
  /**
   * Phone controls (joystick or tap-to-walk): a screen-relative direction like the keys give,
   * x to the right and z towards the camera. Keys win whenever any movement key is held.
   */
  touch: { x: number; z: number; run: boolean } | null = null;
  /** The admin's modes: through walls, flying (jump up, flyDown down), the Moon's gravity. */
  mods = { noclip: false, fly: false, moon: false };
  /** The admin's /size, sent along so everyone draws it. */
  scale = 1;
  /**
   * Sat down by a rule at a seat's height (`y`), drawn over the object `over` for everyone; null when
   * standing. The Матия holds the height until the player walks or jumps off.
   */
  seat: { y: number; over: string | null } | null = null;
  /** Seconds spent pressing on with no room to stand (a gap too tight, a solid against a wall). */
  private squeeze = 0;
  /** Out in the void the way back closes (not on the Pages edition, where the void is as it always was). */
  voidWall = false;
  /** The room's ceiling was taken away («Убрать потолок»): nothing stops a jump up there. */
  ceilingOpen = false;
  /**
   * A snocube is carrying her through (Lowerspace): the way, a unit vector, and the way on the level
   * if the ground stops the fall. Nothing she presses counts until it lets go.
   */
  carry: { x: number; y: number; z: number; level: { x: number; z: number }; entry: { x: number; y: number; z: number } } | null = null;
  /** Seconds left of a snocube's fling out: her speed eases off slower meanwhile. */
  fling = 0;
  /** How far from the centre she may ever get, metres (the network's limit for a room; Lowerspace is wider). */
  reach: number = LIMITS.voidCoord;
  /** Gone past the point of no return: an invisible wall now stands between her and the room. */
  private noReturn = false;

  constructor(x: number, z: number) {
    this.x = x;
    this.z = z;
  }

  get grounded(): boolean {
    return this.vy <= 0 && this.y - this.groundY < 1e-3;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  get motion(): MotionState {
    // Carried through a snocube she floats, whatever her feet are doing.
    if (this.carry || !this.grounded) return 'jump';
    if (this.speed < 0.05) return 'idle';
    return this.running ? 'run' : 'walk';
  }

  teleport(x: number, z: number): void {
    this.noReturn = false;
    this.carry = null;
    this.x = x;
    this.z = z;
    this.vx = 0;
    this.vz = 0;
    this.seat = null;
  }

  /** A rule's «Сесть или лечь здесь»: up at the seat's height (0 = the floor), over the object it sits on. */
  sit(y: number, over: string | null): void {
    this.seat = y > 0 || over ? { y: Math.max(0, y), over } : null;
    if (this.seat) {
      this.y = this.groundY = this.seat.y;
      this.vy = 0;
    }
  }

  update(dt: number, keys: Keyboard, cameraYaw: number, profile: AnimationProfile, room: RoomDimensions, boxes: readonly Aabb[], bodyHeight: number): void {
    if (this.carry) return this.carried(dt, keys, cameraYaw);
    let ix = 0;
    let iz = 0;
    if (this.enabled) {
      if (keys.isDown('left')) ix -= 1;
      if (keys.isDown('right')) ix += 1;
      if (keys.isDown('up')) iz -= 1;
      if (keys.isDown('down')) iz += 1;
    }
    const touch = this.enabled && ix === 0 && iz === 0 ? this.touch : null;
    if (touch) {
      ix = touch.x;
      iz = touch.z;
    }
    const len = Math.hypot(ix, iz);
    // Diagonals are normalised: holding W+D is not faster than W.
    if (len > 0) {
      ix /= len;
      iz /= len;
    }
    // On a seat: it stays up there, still, until the player walks off it.
    if (this.seat && len > 0) this.seat = null;
    if (this.seat) {
      this.vx = this.vz = this.vy = 0;
      this.y = this.groundY = this.seat.y;
      this.touched = [];
      this.running = false;
      return;
    }
    this.running = this.enabled && (keys.isDown('run') || (touch !== null && len > 0 && touch.run));
    const speed = MOVEMENT.walkSpeed * profile.walkSpeed * (this.running ? MOVEMENT.runMultiplier : 1);
    // Screen-relative: "up" walks away from the camera.
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    const tx = (ix * cos + iz * sin) * speed;
    const tz = (-ix * sin + iz * cos) * speed;
    const rate = len > 0 ? MOVEMENT.acceleration : MOVEMENT.deceleration;
    // Flung out of a snocube: the speed it gave goes off slowly at first.
    this.fling = Math.max(0, this.fling - dt);
    const k = damp(this.fling > 0 ? rate * 0.15 : rate, dt);
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;
    if (Math.abs(this.vx) < 1e-3) this.vx = 0;
    if (Math.abs(this.vz) < 1e-3) this.vz = 0;

    const { noclip, fly, moon } = this.mods;
    // Objects stop the body only where their heights overlap: jump over them, walk under them.
    // Through walls nothing stops it; it only stays where the network can still say where it is.
    const inRoom = (x: number, z: number) => inShape(room, x, z);
    const wasOut = !inRoom(this.x, this.z);
    const body = { y: this.y, height: bodyHeight };
    const free = { free: this.reach - 1 };
    let moved = noclip
      ? { x: this.clampWorld(this.x + this.vx * dt), z: this.clampWorld(this.z + this.vz * dt), touched: [] as string[], stuck: false }
      : moveWithCollision(this.x, this.z, this.vx * dt, this.vz * dt, MOVEMENT.radius, room, boxes, body, wasOut ? free : {});
    // Out in the void the room does not hold her; walking back into its walls throws her in, as a glitch would.
    let jumped = false;
    if (!noclip && wasOut && inRoom(moved.x, moved.z)) {
      moved = moveWithCollision(moved.x, moved.z, 0, 0, MOVEMENT.radius, room, boxes, body);
      this.vx = this.vz = 0;
      jumped = true;
    }
    // No room to stand and still pressing on: after a second the squeeze pops her out through the nearest wall.
    this.squeeze = moved.stuck && len > 0 ? this.squeeze + dt : 0;
    if (this.squeeze >= SQUEEZE_SECONDS) {
      const out = squeezeOut(moved.x, moved.z, room);
      this.squeeze = 0;
      if (out) {
        moved = { x: out.x, z: out.z, touched: [], stuck: false };
        this.vx = this.vz = 0;
        jumped = true;
      }
    }
    // Far enough out there is no way back: an invisible wall behind her, at that distance from the room.
    if (this.voidWall && !noclip) {
      if (distanceOutside(moved.x, moved.z, room) >= OOB_NO_RETURN) this.noReturn = true;
      const kept = this.noReturn ? keepOut(moved.x, moved.z, room, OOB_NO_RETURN) : null;
      if (kept) moved = { ...moved, x: kept.x, z: kept.z };
    }
    // Slide along what stopped her: she keeps the speed she really made, so a diagonal wall does not stall her.
    // Only ever less of her own speed, never more: an object gliding or turning into her moves her by
    // where it is, it does not fling her (a push taken as her own speed ran her on ahead of it).
    if (dt > 0 && !jumped) {
      if (Math.abs(moved.x - (this.x + this.vx * dt)) > 1e-4) this.vx = keptSpeed(this.vx, (moved.x - this.x) / dt);
      if (Math.abs(moved.z - (this.z + this.vz * dt)) > 1e-4) this.vz = keptSpeed(this.vz, (moved.z - this.z) / dt);
    }
    this.x = moved.x;
    this.z = moved.z;

    // Stand on the floor or on top of an object; fall when walking off its edge.
    const ground = groundAt(this.x, this.z, this.y, MOVEMENT.radius, noclip ? [] : boxes);
    if (fly) {
      // Hanging in the air: up and down ease in like walking does.
      const up = this.enabled ? (keys.isDown('jump') ? 1 : 0) - (keys.isDown('flyDown') ? 1 : 0) : 0;
      const ty = up * FLY_SPEED * (this.running ? MOVEMENT.runMultiplier : 1);
      this.vy += (ty - this.vy) * damp(up ? MOVEMENT.acceleration : MOVEMENT.deceleration, dt);
      if (Math.abs(this.vy) < 1e-3) this.vy = 0;
      this.y = Math.max(ground.y, this.y + this.vy * dt);
      if (this.y === ground.y && this.vy < 0) this.vy = 0;
    } else if (this.vy > 0 || this.y > ground.y + 1e-3) {
      this.vy -= MOVEMENT.gravity * (moon ? MOON_GRAVITY : 1) * dt;
      this.y += this.vy * dt;
      if (this.y <= ground.y && this.vy <= 0) {
        this.y = ground.y;
        this.vy = 0;
      }
    } else {
      // Resting — or stepping up onto something low.
      this.y = ground.y;
      this.vy = 0;
    }
    // The ceiling stops a jump — unless it was taken away: then there is only the sky (the walls still
    // hold her at any height, see moveWithCollision).
    const ceiling = noclip || this.ceilingOpen ? LIMITS.worldCoord - 1 : Math.max(0, room.height - bodyHeight);
    if (this.y > ceiling) {
      this.y = ceiling;
      this.vy = Math.min(0, this.vy);
    }
    this.groundY = ground.y;
    this.touched = ground.id && this.grounded ? [...moved.touched, ground.id] : moved.touched;

    // Facing follows the screen-space horizontal direction of travel.
    const screenX = this.vx * cos - this.vz * sin;
    if (Math.abs(screenX) > 0.3) this.facing = screenX > 0 ? 1 : -1;
  }

  /** Bends the way through a snocube a little towards the keys (screen-relative, jump up, run down). */
  private steer(dt: number, keys: Keyboard, cameraYaw: number): void {
    const c = this.carry!;
    if (!this.enabled) return;
    let ix = 0;
    let iz = 0;
    let iy = 0;
    if (keys.isDown('left')) ix -= 1;
    if (keys.isDown('right')) ix += 1;
    if (keys.isDown('up')) iz -= 1;
    if (keys.isDown('down')) iz += 1;
    if (keys.isDown('jump')) iy += 1;
    if (keys.isDown('run')) iy -= 1;
    if (this.touch && !ix && !iz) {
      ix = this.touch.x;
      iz = this.touch.z;
    }
    if (!ix && !iz && !iy) return;
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    const want = { x: ix * cos + iz * sin, y: iy, z: -ix * sin + iz * cos };
    const wl = Math.hypot(want.x, want.y, want.z);
    // Towards the wanted way by at most the turn rate this frame.
    const dot = Math.max(-1, Math.min(1, (c.x * want.x + c.y * want.y + c.z * want.z) / wl));
    const angle = Math.acos(dot);
    if (angle < 1e-3) return;
    const t = Math.min(1, (SNOCUBES.steerRate * dt) / angle);
    let nx = c.x + (want.x / wl - c.x) * t;
    let ny = c.y + (want.y / wl - c.y) * t;
    let nz = c.z + (want.z / wl - c.z) * t;
    let n = Math.hypot(nx, ny, nz);
    if (n < 1e-4) return;
    nx /= n;
    ny /= n;
    nz /= n;
    // Never round and back: no further than steerMax from the way she came in.
    const e = c.entry;
    const off = Math.acos(Math.max(-1, Math.min(1, nx * e.x + ny * e.y + nz * e.z)));
    if (off > SNOCUBES.steerMax) {
      const back = (off - SNOCUBES.steerMax) / off;
      nx += (e.x - nx) * back;
      ny += (e.y - ny) * back;
      nz += (e.z - nz) * back;
      n = Math.hypot(nx, ny, nz);
      nx /= n;
      ny /= n;
      nz /= n;
    }
    this.carry = { ...c, x: nx, y: ny, z: nz };
  }

  /** Through a snocube at its own slow pace; the ground below Lowerspace turns a fall into a glide. */
  private carried(dt: number, keys: Keyboard, cameraYaw: number): void {
    this.steer(dt, keys, cameraYaw);
    const c = this.carry!;
    if (this.y <= 0 && c.y < 0) {
      const h = Math.hypot(c.x, c.z);
      const flat = h > 0.05 ? { x: c.x / h, z: c.z / h } : c.level;
      this.carry = { ...c, x: flat.x, y: 0, z: flat.z };
    }
    const way = this.carry!;
    const speed = SNOCUBES.carrySpeed;
    this.vx = way.x * speed;
    this.vy = way.y * speed;
    this.vz = way.z * speed;
    this.x = this.clampWorld(this.x + this.vx * dt);
    this.z = this.clampWorld(this.z + this.vz * dt);
    this.y = Math.max(0, this.y + this.vy * dt);
    this.groundY = 0;
    this.running = false;
    this.touched = [];
    if (Math.abs(this.vx) > 0.05) this.facing = this.vx > 0 ? 1 : -1;
  }

  jump(): void {
    if (this.carry) return;
    // Jumping off a seat: from its height.
    this.seat = null;
    // Flying, the held key lifts instead.
    if (this.enabled && this.grounded && !this.mods.fly) this.vy = MOVEMENT.jumpVelocity * (this.mods.moon ? MOON_JUMP : 1);
  }

  /** The admin's teleport: anywhere, walls or not — only the network's limits apply. */
  teleportFree(x: number, z: number): void {
    this.teleport(this.clampWorld(x), this.clampWorld(z));
  }

  /** Positions past the reach can't be sent. */
  private clampWorld(v: number): number {
    return Math.max(-(this.reach - 1), Math.min(this.reach - 1, v));
  }

  snapshot(): PlayerState {
    return {
      position: { x: round(this.x), y: round(this.y), z: round(this.z) },
      velocity: { x: round(this.vx), y: round(this.vy), z: round(this.vz) },
      facing: this.facing,
      motion: this.motion,
      emote: this.emote,
      ...(this.emote && this.solo ? { solo: true } : {}),
      ...(this.emote && this.rep ? { rep: true } : {}),
      ...(this.scale !== 1 ? { scale: this.scale } : {}),
      ...(this.activity ? { activity: this.activity } : {}),
      ...(this.seat?.over ? { over: this.seat.over } : {}),
    };
  }
}

/** Pressing into a tight spot this long squeezes the Матия out through a wall: the old out-of-bounds, kept on purpose. */
const SQUEEZE_SECONDS = 1;
/** The squeeze only reaches a wall this close to the body. */
const SQUEEZE_REACH = 2;

/** Where the nearest wall (any stretch of it) would put the body just outside the room, or null when no wall is near. */
function squeezeOut(x: number, z: number, room: RoomDimensions): { x: number; z: number } | null {
  const gap = MOVEMENT.radius + 0.1;
  const shape = shapeOf(room);
  let best: { d: number; x: number; z: number } | null = null;
  for (const side of WALL_IDS) {
    for (const p of shape.parts[side]) {
      const d = partDistance(p, x, z);
      if (best && d >= best.d) continue;
      // Straight through the wall at the nearest point of it, a little past it.
      const ns = side === 'north' || side === 'south';
      const along = Math.min(p.to, Math.max(p.from, ns ? x : z));
      const out = side === 'north' || side === 'west' ? p.line - gap : p.line + gap;
      best = ns ? { d, x: along, z: out } : { d, x: out, z: along };
    }
  }
  return best && best.d <= SQUEEZE_REACH ? { x: best.x, z: best.z } : null;
}

/** Admin flight speed, m/s (the run key makes it faster, as on foot). */
const FLY_SPEED = 3;
/** On the Moon a jump floats: much weaker gravity, a slightly stronger push. */
const MOON_GRAVITY = 0.25;
const MOON_JUMP = 1.15;

/** The speed she keeps along one axis after a collision: what she really made, but no more than her own and never backwards. */
const keptSpeed = (own: number, made: number) => (own > 0 ? Math.max(0, Math.min(own, made)) : own < 0 ? Math.min(0, Math.max(own, made)) : 0);


/** Centimetre precision is plenty and keeps movement messages small. */
const round = (v: number) => Math.round(v * 100) / 100;
