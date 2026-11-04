import * as THREE from 'three';
import { graphicsPref } from '../graphics';
import { ambienceUniforms } from './lightingChunk';

/**
 * «Тени» → «Быстрые» («Настройки графики»): a Матия near a lamp lays her own silhouette on the floor,
 * stretched away from the lamp. The room has no real lights, so this is the old planar trick: every
 * part of the figure is drawn once more, flattened onto the floor from the lamp's point, in a
 * see-through dark. The figure is a flat card turned to the camera; for the shadow it is turned to
 * the lamp instead, so a lamp at her side still gets her whole outline, not a thin line.
 *
 * Overlapping parts must not darken twice: the shadow marks the stencil where it has drawn and never
 * draws there again (one ref for every Матия, so two shadows crossing stay one shade too).
 */

/**
 * How dark the shadow gets at most (a lamp right by her in a dark room), how weak is not worth
 * drawing, how far above her head a lamp is taken to be at least (m), how long the shadow may get
 * (times her height: a lamp on the floor would throw it across the room) and how much lighter its far end is.
 */
const SHADOW = { opacity: 0.42, least: 0.02, above: 0.35, stretch: 1.4, fadeFar: 0.65 } as const;

/** Drawn after the room's standing things and floor things, before faded walls (RoomView: 10). */
const SHADOW_ORDER = 9.9;
/** Height of the shadow over the floor under her (m): above rugs and decals lying there. */
const SHADOW_LIFT = 0.03;

/** Half the room's width and depth: the shadow stops where the floor ends (RoomView sets it). */
const room = { value: new THREE.Vector2(1e4, 1e4) };

export function setShadowRoom(width: number, depth: number): void {
  room.value.set(width / 2, depth / 2);
}

/**
 * The flattening leaves w ≠ 1, which three's own alpha test and clipping planes do not expect: the
 * part's picture is cut at half its alpha before the shadow's opacity, every pixel of the shadow is
 * one shade (the stencil keeps it so), and what falls past the walls is dropped by hand.
 */
function shadowShader(shader: { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string }, own: { feet: THREE.IUniform; reach: THREE.IUniform }): void {
  Object.assign(shader.uniforms, { avShadowRoom: room, avShadowFeet: own.feet, avShadowReach: own.reach });
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vShadowWorld;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 avShadowAt = modelMatrix * vec4(transformed, 1.0);\nvShadowWorld = avShadowAt.xyz / avShadowAt.w;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vShadowWorld;\nuniform vec2 avShadowRoom;\nuniform vec3 avShadowFeet;\nuniform float avShadowReach;')
    .replace(
      '#include <alphatest_fragment>',
      `if (diffuseColor.a < 0.5 * opacity || abs(vShadowWorld.x) > avShadowRoom.x || abs(vShadowWorld.z) > avShadowRoom.y) discard;\ndiffuseColor.a = opacity * (1.0 - ${SHADOW.fadeFar.toFixed(2)} * smoothstep(0.0, avShadowReach, distance(vShadowWorld.xz, avShadowFeet.xz)));`,
    );
}

const luma = (c: THREE.Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

const tmpA = new THREE.Vector3();
const tmpM = new THREE.Matrix4();
const tmpT = new THREE.Matrix4();

interface ShadowPart {
  source: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

export class LampShadow {
  private readonly parts: ShadowPart[] = [];
  /** Floor projection from the lamp × the turn of the card towards it, worked out once per drawn frame. */
  private readonly matrix = new THREE.Matrix4();
  private readonly lamp = new THREE.Vector3();
  private strength = 0;
  private builtFor = -1;
  /** Where her feet are and how far her shadow reaches now (the shader lightens it towards its end). */
  private readonly feet = { value: new THREE.Vector3() };
  private readonly reach = { value: 1 };
  /** Onion skins and the like: no shadow while she is see-through. */
  solid = true;

  /**
   * `root`: the figure's feet (the floor under her). `card`: the group that turns the figure to the
   * camera. `sources`: her parts, each casting. `top`: the world height of her highest point now.
   */
  constructor(
    private readonly root: THREE.Object3D,
    private readonly card: THREE.Object3D,
    sources: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[],
    private readonly top: () => number,
  ) {
    for (const source of sources) {
      // Both sides: flattened, a part may lie face down as the camera sees it.
      const material = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      material.onBeforeCompile = (shader) => shadowShader(shader, { feet: this.feet, reach: this.reach });
      material.stencilWrite = true;
      material.stencilRef = 1;
      material.stencilFunc = THREE.NotEqualStencilFunc;
      material.stencilZPass = THREE.ReplaceStencilOp;
      // Shares the part's geometry, so its bend and its frame's UVs come along.
      const mesh = new THREE.Mesh(source.geometry, material);
      mesh.name = `lampShadow:${source.name}`;
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      // Its bounds are the part's own, not where the shadow lands.
      mesh.frustumCulled = false;
      // After everything standing in the room (their depth hides the shadow behind them) and after
      // whatever lies on the floor (a rug, a decal: the shadow falls over it), before faded walls (10).
      mesh.renderOrder = SHADOW_ORDER;
      // Lifted over things lying on the floor and pulled a little towards the eye, so they never cover it.
      material.polygonOffset = true;
      material.polygonOffsetFactor = -1;
      material.polygonOffsetUnits = -4;
      mesh.visible = false;
      mesh.onBeforeRender = (renderer) => this.place(renderer, mesh, source);
      root.add(mesh);
      this.parts.push({ source, mesh });
    }
  }

  /** Once a frame, before drawing: which lamp, how strong, which parts. */
  update(): void {
    this.strength = this.solid && graphicsPref('shadows') === 'fast' ? this.pickLamp() : 0;
    const on = this.strength > SHADOW.least;
    for (const { source, mesh } of this.parts) {
      const map = source.material.map;
      // A part whose picture is not here yet would cast a plain rectangle.
      mesh.visible = on && source.visible && !!map?.image;
      if (!mesh.visible) continue;
      if (mesh.material.map !== map) {
        if (!mesh.material.map !== !map) mesh.material.needsUpdate = true;
        mesh.material.map = map;
      }
      mesh.material.opacity = SHADOW.opacity * this.strength * source.material.opacity;
    }
  }

  /**
   * The lamp that lights her most, by the same falloff the room's light uses, and how much it
   * stands out over the room's own light (by day a lamp barely casts).
   */
  private pickLamp(): number {
    const u = ambienceUniforms;
    const n = u.avLampCount.value;
    if (!n) return 0;
    const feet = this.root.getWorldPosition(this.feet.value);
    tmpA.copy(feet);
    tmpA.y += 0.6;
    let best = 0;
    let at = -1;
    for (let i = 0; i < n; i++) {
      const pos = u.avLampPos.value[i]!;
      const k = Math.max(0, 1 - pos.distanceTo(tmpA) / Math.max(1e-3, u.avLampRadius.value[i]!));
      const lit = k * k * luma(u.avLampColor.value[i]!);
      if (lit > best) {
        best = lit;
        at = i;
      }
    }
    if (at < 0) return 0;
    this.lamp.copy(u.avLampPos.value[at]!);
    // A lamp low beside her would throw the shadow to the horizon: it is taken high enough above her
    // head for the shadow to stay within SHADOW.stretch of her height (tip = away · height / (lamp - height)).
    const top = this.top();
    const tall = Math.max(0.1, top - feet.y);
    const away = Math.hypot(this.lamp.x - feet.x, this.lamp.z - feet.z);
    this.lamp.y = Math.max(this.lamp.y, top + Math.max(SHADOW.above, away / SHADOW.stretch));
    this.reach.value = Math.max(0.3, (away * tall) / (this.lamp.y - top) + 0.2);
    return Math.min(1, best / (best + luma(u.avAmbient.value) + 0.05));
  }

  /** Runs right before a shadow part is drawn: matrices are fresh by then. */
  private place(renderer: THREE.WebGLRenderer, mesh: THREE.Mesh, source: THREE.Object3D): void {
    const frame = renderer.info.render.frame;
    if (frame !== this.builtFor) {
      this.builtFor = frame;
      this.build();
    }
    mesh.matrixWorld.multiplyMatrices(this.matrix, source.matrixWorld);
  }

  private build(): void {
    const feet = this.root.getWorldPosition(tmpA);
    // Turn the card about the feet until it faces the lamp.
    const e = this.card.matrixWorld.elements;
    const cardYaw = Math.atan2(e[8]!, e[10]!);
    const lampYaw = Math.atan2(this.lamp.x - feet.x, this.lamp.z - feet.z);
    const turn = tmpM.makeTranslation(feet.x, 0, feet.z).multiply(tmpT.makeRotationY(lampYaw - cardYaw)).multiply(tmpT.makeTranslation(-feet.x, 0, -feet.z));
    // Flatten onto the floor under her feet (y = h) from the lamp's point, just over what lies there.
    const h = feet.y + SHADOW_LIFT;
    const L = this.lamp;
    const d = L.y - h;
    this.matrix.set(
      d, -L.x, 0, L.x * h,
      0, d - L.y, 0, L.y * h,
      0, -L.z, d, L.z * h,
      0, -1, 0, d + h,
    ).multiply(turn);
  }

  dispose(): void {
    for (const { mesh } of this.parts) {
      mesh.material.dispose();
      mesh.removeFromParent();
    }
    this.parts.length = 0;
  }
}
