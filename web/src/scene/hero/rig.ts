// A survivor's scene graph: the body hung on its joints in pieces, the build scale (width and
// stature) baked into the pieces and the joints' offsets when it is made, so no group above a
// turning child is scaled unevenly and a forearm or a blade keeps its length as it turns.
// Moved out of Heroes.make (build spec 2.4, F1).
//
// group (GROUP, world) > body (lunge, lean, the pop's uniform squash) > hips (pelvis) > the hips'
//   ball joints > thighs > shins > feet (the ankle, J_ANKLE) ; hips > scabbards
// body > torso (spine, at the waist) > chest (J_CHEST, empty: F2 hangs arms, head and weapons
//   on it), head > tail, goggles ; torso > pack, arms > forearms > hands ; torso > gun, gun2
//
// Units: the figure's metres times K (heroKit), as every pose in heroes.ts is written; the
// group's GROUP scale makes them metres in the world.
import * as THREE from 'three/webgpu';
import { GOGGLES, NECK, type Figure } from '../heroFigure';
import { Ball, Cup, Finger, Grip, Open, Wide, WRIST, handParts } from '../heroHands';
import { HIP, J_ELBOW, J_KNEE, J_SHOULDER, K, TAIL, THIGH, UPPER, WAIST, armZ, legZ } from '../heroKit';
import { type Look } from '../look';
import { sayaParts } from '../heroBlades';
import { type Part, merge } from '../util';
import type { RigInfo } from './types';

// The joints F1 adds, in metres: the ankle above the sole, the chest above the waist (where
// BODY will cut the torso), and how far in from the shoulder its clavicle turns.
export const J_ANKLE = 0.09, J_CHEST = 1.22, CLAV_IN = 0.17;
// The parts of a shin that are the foot: their middle below this (metres).
export const FOOT_TOP = 0.14;

export interface Limb { upper: THREE.Group; lower: THREE.Group }
// hip: the leg's ball joint, turned by LOCO (y the leg's own heading, x its own tilt to the
// side, order YXZ) above what compose writes on the thigh; at rest it is no turn.
export interface Leg extends Limb { foot: THREE.Group; hip: THREE.Group }
export interface Rig {
  group: THREE.Group; body: THREE.Group; hips: THREE.Group; torso: THREE.Group; chest: THREE.Group;
  head: THREE.Group; tail: THREE.Group | null; pack: THREE.Group; goggles: THREE.Group;
  legL: Leg; legR: Leg; armL: Limb; armR: Limb;
  // The hands on the wrists (right, left) and a mesh for each shape they close in; what the
  // left carries.
  hand: THREE.Group[]; shapes: (THREE.Mesh | null)[][]; props: THREE.Mesh[];
  gun: THREE.Group; gun2: THREE.Group; saya: THREE.Group[];
  // The build scale baked in: depth, stature, width (x, y, z of the figure).
  S: THREE.Vector3;
  info: RigInfo;
}
// What a rig is made with: the materials and the geometries every survivor shares.
export interface RigKit { mat: THREE.Material; lensMat: THREE.Material; lensGeo: THREE.BufferGeometry; propGeo: THREE.BufferGeometry[] }

// Splits a figure's shins into shin and foot: the parts whose middle is below FOOT_TOP
// (the boot's sole, toe and lower shaft) go on the ankle. Parts in the figure's units (K).
export function splitFeet(F: Figure): [Part[], Part[]] {
  const out: [Part[], Part[]] = [[], []], b = new THREE.Box3(), c = new THREE.Vector3();
  for (let i = 0; i < 2; i++) {
    const keep: Part[] = [];
    for (const p of F.shin[i]) {
      b.setFromBufferAttribute(p.geo.getAttribute('position') as THREE.BufferAttribute).getCenter(c);
      (c.y < FOOT_TOP * K ? out[i] : keep).push(p);
    }
    F.shin[i] = keep;
  }
  return out;
}

export function buildRig(id: number, L: Look, F: Figure, color: number, kit: RigKit): Rig {
  const thick = 1 + (L.width - 1) * 0.6, ht = L.height, wd = L.width;
  const S = new THREE.Vector3(thick, ht, wd);
  // The arms' length: the mean of the three, about what an arm stretched to under the uneven
  // scale this replaces, out in front, across and down (a wide build reaches across further).
  const al = (thick + ht + wd) / 3, SA = new THREE.Vector3(thick, al, wd);
  // A piece's parts merged, moved so its pivot (in the figure's units) is the origin, and
  // grown by the build scale s about it.
  const mesh = (parts: Part[], parent: THREE.Object3D, px = 0, py = 0, pz = 0, s: THREE.Vector3 | null = S): THREE.Mesh | null => {
    if (!parts.length) return null;
    const geo = merge(parts);
    geo.translate(-px, -py, -pz);
    if (s) geo.scale(s.x, s.y, s.z);
    const m = new THREE.Mesh(geo, kit.mat);
    m.castShadow = true;
    parent.add(m);
    return m;
  };
  // A joint's offset from its parent's, given in the figure's units, as built.
  const at = (o: THREE.Object3D, x: number, y: number, z: number) => o.position.set(x * thick, y * ht, z * wd);

  const g = new THREE.Group(), body = new THREE.Group();
  g.add(body);
  const hips = new THREE.Group(), torso = new THREE.Group();
  hips.rotation.order = torso.rotation.order = 'YXZ';
  at(torso, 0, WAIST, 0);
  body.add(hips, torso);
  mesh(F.torso, torso, 0, WAIST);
  mesh(F.hips, hips);
  const chest = new THREE.Group();
  chest.name = 'chest';
  at(chest, 0, J_CHEST * K - WAIST, 0);
  torso.add(chest);
  const head = new THREE.Group();
  at(head, 0, NECK - WAIST, 0);
  head.rotation.order = 'YXZ'; head.name = 'head';
  torso.add(head);
  mesh(F.head, head, 0, NECK);
  // Night vision goggles, shown once bought; the lenses a material of their own.
  const goggles = new THREE.Group();
  goggles.visible = false;
  head.add(goggles);
  mesh(GOGGLES, goggles, 0, NECK);
  const lensGeo = kit.lensGeo.clone();
  lensGeo.translate(0, -NECK, 0); lensGeo.scale(S.x, S.y, S.z);
  goggles.add(new THREE.Mesh(lensGeo, kit.lensMat));
  let tail: THREE.Group | null = null;
  if (F.tail.length) {
    tail = new THREE.Group();
    at(tail, TAIL[0], TAIL[1] - NECK, 0);
    head.add(tail);
    mesh(F.tail, tail, TAIL[0], TAIL[1]);
  }
  const pack = new THREE.Group();
  torso.add(pack);
  mesh(F.pack, pack, 0, WAIST);

  // Legs: thigh from the hip, shin from the knee, the boot from the ankle.
  const feet = splitFeet(F);
  const ank = J_ANKLE * K;
  const leg = (i: number, z: number): Leg => {
    const upper = new THREE.Group(), lower = new THREE.Group(), foot = new THREE.Group();
    at(upper, 0, HIP, z); at(lower, 0, -THIGH, 0); at(foot, 0, ank - (HIP - THIGH), 0);
    upper.add(lower); lower.add(foot);
    // The hip's ball joint turns about the hip; the thigh keeps its own offset in the hips
    // (what poses a leg from its parts reads it there).
    const hip = new THREE.Group(), back = new THREE.Group();
    hip.position.copy(upper.position); back.position.copy(upper.position).negate();
    hip.rotation.order = 'YXZ';
    hips.add(hip); hip.add(back); back.add(upper);
    mesh(F.thigh[i], upper, 0, HIP, z);
    mesh(F.shin[i], lower, 0, HIP - THIGH, z);
    mesh(feet[i], foot, 0, ank, z);
    upper.name = i ? 'legR' : 'legL'; foot.name = i ? 'footR' : 'footL';
    return { upper, lower, foot, hip };
  };
  const lz = legZ(L.body) * K, legL = leg(0, lz), legR = leg(1, -lz);

  // Arms: shoulder and sleeve from the shoulder, forearm from the elbow, al long.
  const sh = armZ(L.body) * K;
  const arm = (i: number, z: number): Limb => {
    const upper = new THREE.Group(), lower = new THREE.Group();
    at(upper, 0, J_SHOULDER * K - WAIST, z); lower.position.set(0, -UPPER * al, 0);
    upper.add(lower);
    torso.add(upper);
    mesh(F.upper[i], upper, 0, J_SHOULDER * K, z, SA);
    mesh(F.fore[i], lower, 0, J_ELBOW * K, z, SA);
    return { upper, lower };
  };
  const armL = arm(0, sh), armR = arm(1, -sh);
  // The hands, on the wrists, at their own size (as the weapons they hold): each shape it
  // closes in, one shown at a time; the left has the taunt's finger and what it carries.
  const shapes: (THREE.Mesh | null)[][] = [[], []], hand: THREE.Group[] = [];
  [armR, armL].forEach((a, i) => {
    const h = new THREE.Group();
    h.position.set(0, -WRIST * al, 0);
    a.lower.add(h);
    hand.push(h);
    for (const k of i ? [Grip, Wide, Cup, Open, Ball, Finger] : [Grip, Wide, Open]) {
      const m = mesh(handParts(i ? 1 : -1, k, L.skin, L.arch.gloves), h, 0, 0, 0, null)!;
      m.visible = false;
      shapes[i][k] = m;
      // The taunt's finger hand drawn larger than life, so it reads from the camera.
      if (k === Finger) m.scale.setScalar(1.4);
    }
  });
  const props = kit.propGeo.map((geo) => { const m = new THREE.Mesh(geo, kit.mat); m.visible = false; m.castShadow = true; hand[1].add(m); return m; });

  const gun = new THREE.Group(), gun2 = new THREE.Group();
  gun2.visible = false;
  torso.add(gun, gun2);
  // The katana's scabbards, hung on the hips, at their own size.
  const saya: THREE.Group[] = [];
  for (let k = 0; k < 2; k++) {
    const s = new THREE.Group();
    s.rotation.order = 'YZX'; s.visible = false;
    hips.add(s);
    mesh(sayaParts(color), s, 0, 0, 0, null);
    saya.push(s);
  }

  const v = (o: THREE.Object3D) => o.position.clone();
  const clav = (o: THREE.Object3D) => { const p = o.position.clone(); p.z -= Math.sign(p.z) * CLAV_IN * K * wd; return p; };
  const fb = new THREE.Box3();
  for (const p of feet[0]) fb.union(new THREE.Box3().setFromBufferAttribute(p.geo.getAttribute('position') as THREE.BufferAttribute));
  const info: RigInfo = {
    shoulder: [v(armR.upper), v(armL.upper)], hip: [v(legR.upper), v(legL.upper)],
    upper: UPPER * al, fore: WRIST * al, thigh: THIGH * ht, shin: (J_KNEE * K - ank) * ht, ankleH: ank * ht,
    hasChest: false, height: ht, width: wd, clav: [clav(armR.upper), clav(armL.upper)],
    waist: torso.position.y, chestY: chest.position.y, footLen: fb.isEmpty() ? 0.3 * K : (fb.max.x - fb.min.x) * thick,
  };
  g.name = 'hero'; g.userData.id = id;
  return { group: g, body, hips, torso, chest, head, tail, pack, goggles, legL, legR, armL, armR, hand, shapes, props, gun, gun2, saya, S, info };
}
