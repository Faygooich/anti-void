import type { InteractionAction, ObjectTarget } from '../types/interaction';
import type { RoomAmbience, SubspaceObject, ThingObject } from '../types/subspace';

/** How long a recorded move, turn or resize glides, seconds: replayed, it reads as motion, not a jump. */
export const RECORDED_GLIDE = 0.6;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * What the owner did while recording, as steps of a rule: each object that was moved, turned,
 * resized, hidden, faded, switched or lit becomes the steps that do the same to it, and the room's
 * light, fog and particles become the ambience steps. `ruleObject` is the rule's own object (its
 * steps need no "Кому"). An object deleted while recording is read as hidden; new ones are left out.
 */
export function recordedSteps(ruleObject: string, before: readonly SubspaceObject[], after: readonly SubspaceObject[], ambienceBefore: RoomAmbience, ambienceAfter: RoomAmbience): InteractionAction[] {
  const now = new Map(after.map((o) => [o.id, o]));
  const steps: InteractionAction[] = [];
  // A group moved whole (its objects with it) is one step: its objects' same shift goes with it.
  const groupShift = new Map<string, { x: number; y: number; z: number }>();
  for (const was of before) {
    const is = now.get(was.id);
    if (was.kind === 'group' && is?.kind === 'group') groupShift.set(was.id, { x: is.position.x - was.position.x, y: is.position.y - was.position.y, z: is.position.z - was.position.z });
  }
  const carried = (was: SubspaceObject, d: { x: number; y: number; z: number }) => {
    const s = was.parent ? groupShift.get(was.parent) : undefined;
    return !!s && (s.x || s.y || s.z) && near(s.x, d.x) && near(s.y, d.y) && near(s.z, d.z);
  };
  for (const was of before) {
    if (was.kind !== 'group' && was.temp) continue;
    const is = now.get(was.id);
    const target: { target?: ObjectTarget } = was.id === ruleObject ? {} : { target: { kind: 'object', id: was.id } };
    const push = (a: InteractionAction) => steps.push({ ...a, ...target } as InteractionAction);
    if (!is) {
      if (was.visible) push({ type: 'setVisibility', mode: 'off' });
      continue;
    }
    if (was.kind !== 'wall' && is.kind !== 'wall') {
      const p = is.position;
      const q = was.position;
      const moved = !near(p.x, q.x) || !near(p.y, q.y) || !near(p.z, q.z);
      if (moved && !carried(was, { x: p.x - q.x, y: p.y - q.y, z: p.z - q.z })) push({ type: 'moveObject', relative: false, x: round2(p.x), y: round2(p.y), z: round2(p.z), seconds: RECORDED_GLIDE, ease: 'smooth' });
    } else if (was.kind === 'wall' && is.kind === 'wall' && was.wallId === is.wallId && (was.part ?? 0) === (is.part ?? 0)) {
      if (!near(was.local.x, is.local.x) || !near(was.local.y, is.local.y)) push({ type: 'moveObject', relative: false, x: round2(is.local.x), y: round2(is.local.y), z: 0, seconds: RECORDED_GLIDE, ease: 'smooth' });
    }
    if (!near(was.rotation, is.rotation)) push({ type: 'turnObject', relative: false, degrees: round2(is.rotation), seconds: RECORDED_GLIDE, ease: 'smooth' });
    if (!near(was.scale, is.scale)) push({ type: 'resizeObject', multiply: false, scale: round2(is.scale), seconds: RECORDED_GLIDE, ease: 'smooth' });
    if (was.visible !== is.visible) push({ type: 'setVisibility', mode: is.visible ? 'on' : 'off' });
    if (was.enabled !== is.enabled) push({ type: 'setEnabled', mode: is.enabled ? 'on' : 'off' });
    if (was.kind === 'group' || is.kind === 'group') continue;
    if (!near(was.opacity ?? 1, is.opacity ?? 1)) push({ type: 'fadeObject', opacity: round2(is.opacity ?? 1), seconds: RECORDED_GLIDE, ease: 'smooth' });
    const lit = (o: ThingObject) => !!o.glow?.on;
    if (lit(was) !== lit(is) || (lit(is) && was.glow?.color !== is.glow?.color)) push({ type: 'setGlow', mode: lit(is) ? 'on' : 'off', color: lit(is) && was.glow?.color !== is.glow?.color ? is.glow!.color : null, audience: 'all' });
  }
  const fade = 1;
  if (!same(ambienceBefore.light, ambienceAfter.light)) {
    const l = ambienceAfter.light;
    steps.push({ type: 'setLight', brightness: l.brightness, tint: l.tint, vignette: l.vignette, fade, audience: 'all' });
  }
  if (!same(ambienceBefore.fog, ambienceAfter.fog)) {
    const f = ambienceAfter.fog;
    steps.push({ type: 'setFog', mode: f.mode, color: f.color, density: f.density, near: f.near, fade, audience: 'all' });
  }
  if (!same(ambienceBefore.particles, ambienceAfter.particles)) {
    const p = ambienceAfter.particles;
    steps.push({ type: 'setParticles', kind: p.kind, density: p.density, color: p.color, speed: p.speed, wind: p.wind, texture: p.texture, size: p.size, fade, audience: 'all' });
  }
  return steps;
}
