import { MOVEMENT } from '../../config/player';
import { LIMITS } from '../../model/schemas';
import type { Activity, AnimationProfile, EmoteId } from '../../types/character';
import type { MotionState, PlayerState } from '../../types/player';
import type { RoomDimensions } from '../../types/subspace';
import { damp } from '../../utils/timing';
import type { Keyboard } from '../input/Keyboard';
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
    if (!this.grounded) return 'jump';
    if (this.speed < 0.05) return 'idle';
    return this.running ? 'run' : 'walk';
  }

  teleport(x: number, z: number): void {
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
    const k = damp(rate, dt);
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;
    if (Math.abs(this.vx) < 1e-3) this.vx = 0;
    if (Math.abs(this.vz) < 1e-3) this.vz = 0;

    const { noclip, fly, moon } = this.mods;
    // Objects stop the body only where their heights overlap: jump over them, walk under them.
    // Through walls nothing stops it; it only stays where the network can still say where it is.
    const inRoom = (x: number, z: number) => Math.abs(x) <= room.width / 2 && Math.abs(z) <= room.depth / 2;
    const wasOut = !inRoom(this.x, this.z);
    const body = { y: this.y, height: bodyHeight };
    const free = { free: LIMITS.worldCoord - 1 };
    let moved = noclip
      ? { x: clampWorld(this.x + this.vx * dt), z: clampWorld(this.z + this.vz * dt), touched: [] as string[], stuck: false }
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
    // Slide along what stopped her: she keeps the speed she really made, so a diagonal wall does not stall her.
    if (dt > 0 && !jumped) {
      if (Math.abs(moved.x - (this.x + this.vx * dt)) > 1e-4) this.vx = (moved.x - this.x) / dt;
      if (Math.abs(moved.z - (this.z + this.vz * dt)) > 1e-4) this.vz = (moved.z - this.z) / dt;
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
    // The ceiling stops a jump.
    const ceiling = noclip ? LIMITS.worldCoord - 1 : Math.max(0, room.height - bodyHeight);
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

  jump(): void {
    // Jumping off a seat: from its height.
    this.seat = null;
    // Flying, the held key lifts instead.
    if (this.enabled && this.grounded && !this.mods.fly) this.vy = MOVEMENT.jumpVelocity * (this.mods.moon ? MOON_JUMP : 1);
  }

  /** The admin's teleport: anywhere, walls or not — only the network's limits apply. */
  teleportFree(x: number, z: number): void {
    this.teleport(clampWorld(x), clampWorld(z));
  }

  snapshot(): PlayerState {
    return {
      position: { x: round(this.x), y: round(this.y), z: round(this.z) },
      velocity: { x: round(this.vx), y: round(this.vy), z: round(this.vz) },
      facing: this.facing,
      motion: this.motion,
      emote: this.emote,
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

/** Where the nearest wall would put the body just outside the room, or null when no wall is near. */
function squeezeOut(x: number, z: number, room: RoomDimensions): { x: number; z: number } | null {
  const gap = MOVEMENT.radius + 0.1;
  const sides = [
    { d: room.width / 2 - x, x: room.width / 2 + gap, z },
    { d: x + room.width / 2, x: -room.width / 2 - gap, z },
    { d: room.depth / 2 - z, x, z: room.depth / 2 + gap },
    { d: z + room.depth / 2, x, z: -room.depth / 2 - gap },
  ];
  const best = sides.reduce((a, b) => (b.d < a.d ? b : a));
  return best.d <= SQUEEZE_REACH ? { x: best.x, z: best.z } : null;
}

/** Admin flight speed, m/s (the run key makes it faster, as on foot). */
const FLY_SPEED = 3;
/** On the Moon a jump floats: much weaker gravity, a slightly stronger push. */
const MOON_GRAVITY = 0.25;
const MOON_JUMP = 1.15;

/** Positions past this can't be sent (the schema's limit). */
const clampWorld = (v: number) => Math.max(-(LIMITS.worldCoord - 1), Math.min(LIMITS.worldCoord - 1, v));

/** Centimetre precision is plenty and keeps movement messages small. */
const round = (v: number) => Math.round(v * 100) / 100;
