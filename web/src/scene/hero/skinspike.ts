// The skinned-hand spike (build spec 2.8, F1): an open hand as one rigidly skinned mesh, every
// corner on one bone with weight 1, its fingers on bones of their own curling on a loop, drawn
// with the survivors' material. #lab=...&skinspike stands it, five times life size, beside the
// lab's middle: does three's skinning draw on this page's pipeline (its shadows, the outline
// pass's normals) on WebGPU and on WebGL2? HANDS chooses skinning or morphs by it.
import * as THREE from 'three/webgpu';
import { Open, handParts } from '../heroHands';
import { merge } from '../util';

export interface Spike { object: THREE.Object3D; update(now: number): void }

export function skinSpike(mat: THREE.Material, x: number, y: number): Spike {
  const geo = merge(handParts(-1, Open, 0xc68a64));
  geo.computeBoundingBox();
  const bb = geo.boundingBox!, pos = geo.getAttribute('position') as THREE.BufferAttribute;
  // The fingers run down the hand's -y from the knuckles; four of them across x.
  const knuckle = bb.min.y + (bb.max.y - bb.min.y) * 0.45, xs = [bb.min.x, bb.max.x];
  const root = new THREE.Bone(), fingers: THREE.Bone[] = [];
  for (let f = 0; f < 4; f++) {
    const b = new THREE.Bone();
    b.position.set(xs[0] + (xs[1] - xs[0]) * (f + 0.5) / 4, knuckle, 0);
    root.add(b); fingers.push(b);
  }
  const idx = new Uint16Array(pos.count * 4), w = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i), vy = pos.getY(i);
    const f = Math.min(3, Math.max(0, Math.floor((vx - xs[0]) / (xs[1] - xs[0]) * 4)));
    // Rigid: one bone, weight 1.
    idx[i * 4] = vy < knuckle ? 1 + f : 0; w[i * 4] = 1;
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(w, 4));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.castShadow = true;
  mesh.add(root);
  mesh.bind(new THREE.Skeleton([root, ...fingers]));
  const g = new THREE.Group();
  g.add(mesh);
  g.scale.setScalar(5);
  g.position.set(x, 1.2, y);
  g.rotation.set(0, Math.PI / 2, 0);
  return {
    object: g,
    update(now: number) {
      const t = now / 1000;
      fingers.forEach((b, i) => b.rotation.set((0.6 + 0.6 * Math.sin(t * 2 + i * 0.5)) * 1.2, 0, 0));
      root.rotation.set(0, Math.sin(t * 0.7) * 0.4, 0);
    },
  };
}
