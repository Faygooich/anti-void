import * as THREE from 'three';
import { withAmbience } from '../ambience/lightingChunk';

/**
 * The soft blots under the room's objects, all of them in one draw. Each object used to draw its own
 * (a call of its own, the room's lamps uploaded again for it): in a room of a few hundred objects
 * that was a third of the frame. They are the same black blot of different strength, and black laid
 * over black comes out the same in any order, so one instanced draw shows exactly what they did.
 */
export class BlobShadows {
  readonly mesh: THREE.InstancedMesh;
  private alpha: THREE.InstancedBufferAttribute;
  private capacity: number;
  private count = 0;

  constructor(texture: THREE.Texture, capacity = 64) {
    this.capacity = capacity;
    this.alpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    this.mesh = new THREE.InstancedMesh(this.geometry(), blobMaterial(texture), capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // The blots lie all over the room: their own sphere would only be a stale guess.
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -0.5;
    this.mesh.count = 0;
  }

  private geometry(): THREE.PlaneGeometry {
    const g = new THREE.PlaneGeometry(1, 1);
    g.setAttribute('avBlobAlpha', this.alpha);
    return g;
  }

  /** Starts a frame's list of blots. */
  begin(): void {
    this.count = 0;
  }

  /** One blot: its place in the object layer and how dark it is. */
  add(matrix: THREE.Matrix4, alpha: number): void {
    if (this.count === this.capacity) this.grow();
    this.mesh.setMatrixAt(this.count, matrix);
    this.alpha.setX(this.count, alpha);
    this.count++;
  }

  /** Done: what was added is drawn. */
  end(): void {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, this.count * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alpha.clearUpdateRanges();
    this.alpha.addUpdateRange(0, this.count);
    this.alpha.needsUpdate = true;
  }

  /** More objects than room for them: twice the room, the old buffers let go. */
  private grow(): void {
    const capacity = this.capacity * 2;
    const matrices = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 16), 16);
    matrices.array.set(this.mesh.instanceMatrix.array);
    matrices.setUsage(THREE.DynamicDrawUsage);
    const alpha = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    alpha.array.set(this.alpha.array);
    alpha.setUsage(THREE.DynamicDrawUsage);
    const old = this.mesh.geometry;
    this.alpha = alpha;
    this.mesh.instanceMatrix = matrices;
    this.mesh.geometry = this.geometry();
    old.dispose();
    this.capacity = capacity;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.removeFromParent();
  }
}

/** The blot's material: lit and fogged as the room, each instance at its own place and strength. */
function blobMaterial(texture: THREE.Texture): THREE.MeshBasicMaterial {
  const m = withAmbience(new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }), (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float avBlobAlpha;\nvarying float vAvBlobAlpha;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAvBlobAlpha = avBlobAlpha;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAvBlobAlpha;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vAvBlobAlpha;');
  });
  const compile = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    compile.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      'vAvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      'vAvWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;',
    );
  };
  m.customProgramCacheKey = ((key) => () => `${key()}|blob`)(m.customProgramCacheKey);
  return m;
}
