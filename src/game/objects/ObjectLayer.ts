import * as THREE from 'three';
import type { SharedSubspaceState } from '../../core/SharedSubspaceState';
import type { WorldOp } from '../../core/ops';
import type { SubspaceObject } from '../../types/subspace';
import type { TextureCache } from '../rendering/TextureCache';
import type { Aabb } from '../room/collision';
import { SpatialObjectView } from './SpatialObjectView';
import { WallObjectView } from './WallObjectView';

type AnyView = WallObjectView | SpatialObjectView;

/**
 * Keeps one view per object in sync with the Shared Subspace State: creates, updates and
 * removes views as versioned ops arrive, and answers picking/collision questions.
 */
export class ObjectLayer {
  readonly group = new THREE.Group();
  private views = new Map<string, AnyView>();
  private unsubs: (() => void)[] = [];
  private editorMode = false;
  private selectedId: string | null = null;

  constructor(
    private readonly textures: TextureCache,
    private readonly state: SharedSubspaceState,
  ) {
    this.rebuild();
    this.unsubs.push(
      state.events.on('reset', () => this.rebuild()),
      state.events.on('op', ({ op }) => this.applyOp(op)),
    );
  }

  private create(obj: SubspaceObject): AnyView {
    const view = obj.kind === 'wall' ? new WallObjectView(this.textures, obj, this.state.subspace.room) : new SpatialObjectView(this.textures, obj);
    view.editorMode = this.editorMode;
    view.selected = obj.id === this.selectedId;
    this.views.set(obj.id, view);
    this.group.add(view.group);
    return view;
  }

  private rebuild(): void {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    for (const o of this.state.subspace.objects) this.create(o);
  }

  private applyOp(op: WorldOp): void {
    switch (op.op) {
      case 'objectCreate':
        this.create(op.object);
        break;
      case 'objectUpdate': {
        const view = this.views.get(op.object.id);
        if (!view || view.data.kind !== op.object.kind) {
          view?.dispose();
          this.create(op.object);
        } else if (view instanceof WallObjectView && op.object.kind === 'wall') view.apply(op.object);
        else if (view instanceof SpatialObjectView && op.object.kind === 'spatial') view.apply(op.object);
        break;
      }
      case 'objectDelete': {
        const view = this.views.get(op.id);
        if (!view) break;
        this.views.delete(op.id);
        view.remove(() => view.dispose());
        this.removing.add(view);
        break;
      }
      case 'roomUpdate':
        for (const v of this.views.values()) if (v instanceof WallObjectView) v.setRoom(op.room);
        break;
      case 'varSet':
        break;
    }
  }

  /** Views that are fading out after deletion; still animated until they finish. */
  private removing = new Set<AnyView>();

  update(dt: number, camera: THREE.Camera): void {
    for (const v of this.views.values()) v.update(dt, camera);
    for (const v of this.removing) {
      v.update(dt, camera);
      if (!v.group.parent) this.removing.delete(v);
    }
  }

  setEditorMode(on: boolean): void {
    this.editorMode = on;
    for (const v of this.views.values()) v.editorMode = on;
  }

  setSelected(id: string | null): void {
    this.selectedId = id;
    for (const v of this.views.values()) v.selected = v.id === id;
  }

  playOnce(id: string): void {
    this.views.get(id)?.playOnce();
  }

  /** The object under a ray, if any (hidden objects are pickable only while editing). */
  pick(raycaster: THREE.Raycaster): string | null {
    const meshes: THREE.Object3D[] = [];
    for (const v of this.views.values()) if (v.mesh.visible && (v.data.visible || this.editorMode)) meshes.push(v.mesh);
    const hit = raycaster.intersectObjects(meshes, false)[0];
    return (hit?.object.userData.objectId as string | undefined) ?? null;
  }

  /** Solid footprints of spatial objects for Матия collision. */
  colliders(): Aabb[] {
    const out: Aabb[] = [];
    for (const o of this.state.subspace.objects) {
      if (o.kind !== 'spatial' || !o.collision.enabled || !o.visible) continue;
      const hw = (o.collision.width * o.scale) / 2;
      const hd = (o.collision.depth * o.scale) / 2;
      if (hw <= 0 || hd <= 0) continue;
      out.push({ minX: o.position.x - hw, maxX: o.position.x + hw, minZ: o.position.z - hd, maxZ: o.position.z + hd, id: o.id });
    }
    return out;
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
    this.group.removeFromParent();
  }
}
