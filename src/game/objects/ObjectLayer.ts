import * as THREE from 'three';
import type { SharedSubspaceState } from '../../core/SharedSubspaceState';
import type { WorldOp } from '../../core/ops';
import { isThing, type SubspaceObject, type SurfaceId, type ThingObject } from '../../types/subspace';
import { byId, lockedIn, shownIn, thingsAsShown } from '../../model/tree';
import { objectColliders } from './colliders';
import type { TextureCache } from '../rendering/TextureCache';
import type { Aabb, Footprint } from '../room/collision';
import { BlobShadows } from './BlobShadows';
import { NpcObjectView } from './NpcObjectView';
import { SpatialObjectView } from './SpatialObjectView';
import { WallObjectView } from './WallObjectView';

type AnyView = WallObjectView | SpatialObjectView | NpcObjectView;

const sameBox = (a: Aabb, b: Aabb) => a.minX === b.minX && a.maxX === b.maxX && a.minZ === b.minZ && a.maxZ === b.maxZ;

/** A solid's footprint as a (turned) box; a plain box is one turned by nothing. */
function footprint(b: Aabb): Footprint | undefined {
  if (b.shape) return b.shape;
  return { kind: 'obb', cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, hx: (b.maxX - b.minX) / 2, hz: (b.maxZ - b.minZ) / 2, cos: 1, sin: 0 };
}

/** Whether two objects lie on the same surface close enough that their sprites might overlap. */
function mayOverlap(a: ThingObject, b: ThingObject): boolean {
  // Generous reach: the full diagonal, whatever the anchor or rotation.
  const reach = Math.hypot(a.size.w, a.size.h) * a.scale + Math.hypot(b.size.w, b.size.h) * b.scale;
  if (a.kind === 'wall' && b.kind === 'wall') {
    return a.wallId === b.wallId && (a.part ?? 0) === (b.part ?? 0) && Math.hypot(a.local.x - b.local.x, a.local.y - b.local.y) < reach / 2;
  }
  if (a.kind !== 'wall' && b.kind !== 'wall') {
    return Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z) < reach;
  }
  return false;
}

/** A sprite that turns to the camera: it steps towards the viewer over the ones it overlaps. */
function turnsToCamera(o: ThingObject): boolean {
  return o.kind === 'npc' || (o.kind === 'spatial' && o.billboard !== 'none');
}

/**
 * Keeps one view per object in sync with the Shared Subspace State: creates, updates and
 * removes views as versioned ops arrive, and answers picking/collision questions.
 */
export class ObjectLayer {
  readonly group = new THREE.Group();
  private views = new Map<string, AnyView>();
  private unsubs: (() => void)[] = [];
  private editorMode = false;
  private selected = new Set<string>();

  /** The blots under all the objects, one draw for the lot. */
  private readonly blobs: BlobShadows;
  private readonly blobMatrix = new THREE.Matrix4();

  constructor(
    private readonly textures: TextureCache,
    private readonly state: SharedSubspaceState,
  ) {
    this.blobs = new BlobShadows(textures.shadowTexture());
    this.group.add(this.blobs.mesh);
    this.rebuild();
    this.unsubs.push(
      state.events.on('reset', () => this.rebuild()),
      state.events.on('op', ({ op }) => this.applyOp(op)),
      // Objects edited in place would keep the same list: drop the colliders on every change anyway.
      state.events.on('reset', () => (this.colliderCache = null)),
      state.events.on('op', () => (this.colliderCache = null)),
    );
  }

  /** An NPC object plays an emote. */
  playNpcEmote(objectId: string, emote: string): void {
    const v = this.views.get(objectId);
    if (v instanceof NpcObjectView) v.playEmote(emote);
  }

  private create(obj: ThingObject): AnyView {
    const view =
      obj.kind === 'wall' ? new WallObjectView(this.textures, obj, this.state.subspace.room) : obj.kind === 'npc' ? new NpcObjectView(this.textures, obj) : new SpatialObjectView(this.textures, obj);
    view.editorMode = this.editorMode;
    view.selected = this.selected.has(obj.id);
    this.views.set(obj.id, view);
    this.group.add(view.group);
    return view;
  }

  private rebuild(): void {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    for (const o of thingsAsShown(this.state.subspace.objects)) this.create(o);
    this.restack();
  }

  /** The object as the room shows it: hidden or locked while a group around it is (groups have no view). */
  private asShown(o: ThingObject): ThingObject {
    if (!o.parent) return o;
    const all = byId(this.state.subspace.objects);
    const visible = shownIn(o, all);
    const locked = lockedIn(o, all);
    return visible === o.visible && locked === !!o.locked ? o : { ...o, visible, ...(locked ? { locked } : {}) };
  }

  /** A group was hidden, locked, taken apart or deleted: what is inside shows anew. */
  private refreshShown(): void {
    for (const o of thingsAsShown(this.state.subspace.objects)) {
      const v = this.views.get(o.id);
      if (v && (v.data.visible !== o.visible || !!v.data.locked !== !!o.locked)) this.showAs(o, false);
    }
  }

  /**
   * Later objects in the list draw in front of earlier ones where they overlap. The layer lifts an
   * object only above the earlier objects on its surface that it could actually overlap, so things
   * lying apart all stay right on the surface. A sprite turning to the camera steps forward only over
   * the earlier such sprites it overlaps: by its place in the whole list, the hundredth object of a
   * room stood half a metre off its spot and swung round it as the camera turned.
   */
  private restack(): void {
    const placed: { o: ThingObject; layer: number; front: number }[] = [];
    for (const o of this.state.subspace.objects) {
      if (!isThing(o)) continue;
      let layer = 0;
      let front = 0;
      for (const p of placed) {
        if (!mayOverlap(p.o, o)) continue;
        layer = Math.max(layer, p.layer + 1);
        if (turnsToCamera(p.o) && turnsToCamera(o)) front = Math.max(front, p.front + 1);
      }
      placed.push({ o, layer, front });
      this.views.get(o.id)?.setStack(front, layer);
    }
  }

  private applyOp(op: WorldOp): void {
    switch (op.op) {
      case 'objectCreate':
        if (!isThing(op.object)) break;
        this.create(this.asShown(op.object));
        this.restack();
        break;
      case 'objectUpdate': {
        if (!isThing(op.object)) {
          this.refreshShown();
          break;
        }
        const object = this.asShown(op.object);
        const view = this.views.get(object.id);
        if (!view || view.data.kind !== object.kind) {
          view?.dispose();
          this.create(object);
        } else if (view instanceof WallObjectView && object.kind === 'wall') view.apply(object);
        else if (view instanceof SpatialObjectView && object.kind === 'spatial') view.apply(object);
        else if (view instanceof NpcObjectView && object.kind === 'npc') view.apply(object);
        // It may have moved to another surface.
        this.restack();
        break;
      }
      case 'objectDelete': {
        const view = this.views.get(op.id);
        // A group gone: what was in it may show again.
        if (!view) {
          this.refreshShown();
          break;
        }
        this.views.delete(op.id);
        view.remove(() => view.dispose());
        this.removing.add(view);
        this.restack();
        break;
      }
      case 'objectMove':
        this.restack();
        break;
      case 'roomUpdate':
        for (const v of this.views.values()) if (v instanceof WallObjectView) v.setRoom(op.room);
        break;
      case 'varSet':
      case 'musicSet':
        break;
    }
  }

  /** Views that are fading out after deletion; still animated until they finish. */
  private removing = new Set<AnyView>();

  /** `wallOpacity` tells how visible each surface is: posters fade together with their surface. */
  update(dt: number, camera: THREE.Camera, wallOpacity: (wall: SurfaceId, part: number) => number): void {
    const fadeOf = (v: AnyView) => (v instanceof WallObjectView ? wallOpacity(v.wallId, v.part) : 1);
    for (const v of this.views.values()) v.update(dt, camera, fadeOf(v));
    for (const v of this.removing) {
      v.update(dt, camera, fadeOf(v));
      if (!v.group.parent) this.removing.delete(v);
    }
    this.blobs.begin();
    for (const v of this.drawables()) {
      if (!(v instanceof SpatialObjectView)) continue;
      const alpha = v.blobInto(this.blobMatrix);
      if (alpha > 0) this.blobs.add(this.blobMatrix, alpha);
    }
    this.blobs.end();
  }

  /** The pictures hung on a surface, with that surface (the camera's fader treats them as part of it). */
  *hanging(): Iterable<{ mesh: THREE.Object3D; surface: SurfaceId; part: number }> {
    for (const v of this.views.values()) if (v instanceof WallObjectView && v.data.visible) yield { mesh: v.mesh, surface: v.wallId, part: v.part };
  }

  /** Every view in the scene, fading-out ones included — depth-sorted with the Матии each frame. */
  *drawables(): Iterable<AnyView> {
    yield* this.views.values();
    yield* this.removing;
  }

  setEditorMode(on: boolean): void {
    this.editorMode = on;
    for (const v of this.views.values()) v.editorMode = on;
  }

  /** Tints the picked object — or all of them, for a group or several picked together. */
  setSelected(ids: string | readonly string[] | null): void {
    this.selected = new Set(ids === null ? [] : typeof ids === 'string' ? [ids] : ids);
    for (const v of this.views.values()) v.selected = this.selected.has(v.id);
  }

  /**
   * The editor's transform tool: objects shown as a drag has them, before the room hears of it.
   * Their view goes straight there (no easing, no crouch); the room's next word on them wins.
   */
  preview(objects: readonly SubspaceObject[], land = false): void {
    for (const o of objects) {
      if (!isThing(o)) continue;
      this.showAs(this.asShown(o), true);
      // The drag let go: the crouch of a thing put down by hand.
      if (land) this.views.get(o.id)?.land();
    }
  }

  /** Shows `ids` as the room has them again: a drag called off, or an edit that never came back. */
  unpreview(ids: readonly string[]): void {
    for (const id of ids) {
      const o = this.state.getObject(id);
      if (o && isThing(o)) this.showAs(this.asShown(o), true);
    }
  }

  private showAs(o: SubspaceObject, quiet: boolean): void {
    const view = this.views.get(o.id);
    if (view instanceof WallObjectView && o.kind === 'wall') view.apply(o, quiet);
    else if (view instanceof SpatialObjectView && o.kind === 'spatial') view.apply(o, quiet);
    else if (view instanceof NpcObjectView && o.kind === 'npc') view.apply(o, quiet);
    else return;
    view.settle();
  }

  /** Where an object's picture is this frame: its turning point, its turn, and its drawn width and height. */
  frameOf(id: string, origin: THREE.Vector3, turn: THREE.Quaternion, size: { w: number; h: number }): boolean {
    const v = this.views.get(id);
    if (!v) return false;
    v.mesh.updateWorldMatrix(true, false);
    v.mesh.getWorldPosition(origin);
    v.mesh.getWorldQuaternion(turn);
    size.w = Math.abs(v.mesh.scale.x);
    size.h = Math.abs(v.mesh.scale.y);
    return true;
  }

  playOnce(id: string): void {
    this.views.get(id)?.playOnce();
  }

  /**
   * The object under a ray, if any. Hidden objects are pickable only while editing, and clicks
   * through the transparent parts of a sprite (outside its hitbox) fall through to what's behind.
   * `skipLocked`: a locked object lets the click through as well (picking in the editor).
   */
  pick(raycaster: THREE.Raycaster, skipLocked = false): string | null {
    const meshes: THREE.Object3D[] = [];
    for (const v of this.views.values()) if (v.mesh.visible && (v.data.visible || this.editorMode) && !(skipLocked && v.data.locked)) meshes.push(v.mesh);
    for (const hit of raycaster.intersectObjects(meshes, false)) {
      const id = hit.object.userData.objectId as string | undefined;
      const view = id ? this.views.get(id) : undefined;
      if (view?.hits(hit.point)) return id!;
    }
    return null;
  }

  /** The last colliders and the object list they were built from (the state replaces the list on every change). */
  private colliderCache: { objects: readonly SubspaceObject[]; boxes: readonly Aabb[] } | null = null;

  /**
   * Solid footprints of spatial objects for Матия collision (and "touch" triggers). Built once per
   * change of the world, not every frame; callers must not modify the result.
   */
  colliders(): readonly Aabb[] {
    const objects = this.state.subspace.objects;
    let boxes: readonly Aabb[];
    if (this.colliderCache?.objects === objects) boxes = this.colliderCache.boxes;
    else {
      const out: Aabb[] = [];
      for (const o of thingsAsShown(objects)) if (o.kind === 'spatial') out.push(...objectColliders(o));
      this.colliderCache = { objects, boxes: out };
      boxes = out;
    }
    // An object on its way (a rule's glide, a turn, a spring settling, a walk): its solids follow the
    // picture frame by frame, not jump ahead to where it will end up.
    let turning: Map<string, Aabb[]> | null = null;
    for (const v of this.views.values()) {
      const shown = v instanceof SpatialObjectView ? v.shownNow() : null;
      if (shown === null) continue;
      (turning ??= new Map()).set(shown.id, this.withWas(shown.id, objectColliders(shown), boxes));
    }
    // Stopped ones forget where they were.
    for (const id of this.moving.keys()) if (!turning?.has(id)) this.moving.delete(id);
    if (!turning) return boxes;
    const t = turning;
    return [...boxes.filter((b) => !t.has(b.id!)), ...[...t.values()].flat()];
  }

  /** Solids of objects on their way: as they stand now and as they stood the frame before. */
  private readonly moving = new Map<string, { now: Aabb[]; before: Aabb[] }>();

  /**
   * Gives each solid of a moving object its footprint from the frame before (asked several times
   * in one frame, the pose stays the same and so does the "before"). The first frame of a move
   * starts from where the object stood still.
   */
  private withWas(id: string, now: Aabb[], still: readonly Aabb[]): Aabb[] {
    const seen = this.moving.get(id);
    const same = seen && seen.now.length === now.length && seen.now.every((b, i) => sameBox(b, now[i]!));
    const before = same ? seen.before : (seen?.now ?? still.filter((b) => b.id === id));
    this.moving.set(id, { now, before });
    if (before.length !== now.length) return now;
    return now.map((b, i) => ({ ...b, was: footprint(before[i]!) }));
  }

  /** The middle of an object's picture in world space (where a lamp shines from). */
  centerOf(id: string, target: THREE.Vector3): boolean {
    const v = this.views.get(id);
    if (!v) return false;
    this.box.setFromObject(v.mesh);
    if (this.box.isEmpty()) return false;
    this.box.getCenter(target);
    return true;
  }

  meshOf(id: string): THREE.Mesh | undefined {
    return this.views.get(id)?.mesh;
  }

  private readonly box = new THREE.Box3();

  /** Over an NPC's head, where its name hangs; false while it is not seen. */
  npcHead(id: string, target: THREE.Vector3): boolean {
    const v = this.views.get(id);
    if (!(v instanceof NpcObjectView) || !(v.data.visible || this.editorMode)) return false;
    v.headPoint(target);
    return true;
  }

  /** Top-centre of an object in world space (anchor for speech bubbles). */
  topOf(id: string, target: THREE.Vector3): boolean {
    const v = this.views.get(id);
    if (!v) return false;
    v.mesh.geometry.computeBoundingBox();
    const box = new THREE.Box3().setFromObject(v.mesh);
    target.set((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2);
    return true;
  }

  dispose(): void {
    for (const u of this.unsubs) u();
    for (const v of this.views.values()) v.dispose();
    for (const v of this.removing) v.dispose();
    this.views.clear();
    this.blobs.dispose();
    this.group.removeFromParent();
  }
}
