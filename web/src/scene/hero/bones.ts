// The lab's &bones: drawn over every survivor, through the body: a dot on each joint (pelvis,
// spine, chest, head, shoulders, elbows, wrists, hips, knees, ankles), 3 cm axes on each hand
// and on the weapon's grip (x red, y green, z blue), and each foot's dot green while it is
// planted (moving under 0.3 m/s) and red while it swings. The arms' solve (hold.ts) draws too:
// each elbow's swivel pole (magenta, 12 cm from the elbow the way the solve chose), each grip
// frame (a cyan bar 16 cm along the axis the hand closes round, through the palm's target, white
// while the hand holds it fully) and each proxy capsule the forearms keep out of (orange). The
// solve's marks are 1.6 cm thick, to read at the lab's dist=3.
import * as THREE from 'three/webgpu';
import type { Hero } from '../heroes';

const DOT = new THREE.SphereGeometry(0.018, 6, 4);
const mat = (color: number) => { const m = new THREE.MeshBasicNodeMaterial({ color, depthTest: false, depthWrite: false }); m.fog = false; return m; };
const JOINT = mat(0xffe040), PLANTED = mat(0x30ff60), SWING = mat(0xff3030);
// 3 cm axes as thin bars (lines are a pixel wide at best under the page's pixel grid).
const BAR = [new THREE.BoxGeometry(0.03, 0.004, 0.004).translate(0.015, 0, 0), new THREE.BoxGeometry(0.004, 0.03, 0.004).translate(0, 0.015, 0),
  new THREE.BoxGeometry(0.004, 0.004, 0.03).translate(0, 0, 0.015)];
const AXIS = [mat(0xff3030), mat(0x30ff60), mat(0x4080ff)];
function axes(): THREE.Group {
  const g = new THREE.Group();
  BAR.forEach((b, i) => { const m = new THREE.Mesh(b, AXIS[i]); m.renderOrder = 10; g.add(m); });
  return g;
}

// A bar of length 1 along y from its base, set between two points by scale and turn.
const STICK = new THREE.BoxGeometry(0.016, 1, 0.016).translate(0, 0.5, 0);
const TUBE = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).translate(0, 0.5, 0);
const POLE = mat(0xff40ff), GRIP = mat(0x30e0ff), HELD = mat(0xffffff), PROXY = mat(0xff9020);
PROXY.transparent = true; PROXY.opacity = 0.6;
const UP = new THREE.Vector3(0, 1, 0);
function between(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
  const d = TMP.subVectors(b, a), l = d.length();
  m.position.copy(a); m.scale.set(r, Math.max(l, 1e-4), r);
  m.quaternion.setFromUnitVectors(UP, l > 1e-6 ? d.multiplyScalar(1 / l) : UP);
}
const TMP = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3();

interface Drawn { joints: THREE.Mesh[]; feet: THREE.Mesh[]; axes: THREE.Group[]; last: THREE.Vector3[]; poles: THREE.Mesh[]; grips: THREE.Mesh[]; caps: THREE.Mesh[] }

export class Bones {
  group = new THREE.Group();
  private drawn = new Map<Hero, Drawn>();
  private v = new THREE.Vector3(); private q = new THREE.Quaternion();
  private bar: ((m: THREE.Material, g?: THREE.BufferGeometry) => THREE.Mesh) | null = null;
  constructor(scene: THREE.Scene) { scene.add(this.group); this.group.renderOrder = 10; }

  update(heroes: Iterable<Hero>, dt: number): void {
    const seen = new Set<Hero>();
    for (const h of heroes) {
      seen.add(h);
      let d = this.drawn.get(h);
      if (!d) {
        const dot = (m: THREE.Material) => { const x = new THREE.Mesh(DOT, m); x.renderOrder = 10; this.group.add(x); return x; };
        const bar = (m: THREE.Material, g: THREE.BufferGeometry = STICK) => { const x = new THREE.Mesh(g, m); x.renderOrder = 10; this.group.add(x); return x; };
        d = { joints: Array.from({ length: 14 }, () => dot(JOINT)), feet: [dot(PLANTED), dot(PLANTED)], axes: [], last: [new THREE.Vector3(), new THREE.Vector3()],
          poles: [bar(POLE), bar(POLE)], grips: [bar(GRIP), bar(GRIP)], caps: [] };
        this.bar = bar;
        for (let i = 0; i < 3; i++) { const a = axes(); this.group.add(a); d.axes.push(a); }
        this.drawn.set(h, d);
      }
      const on = h.group.visible;
      h.group.updateWorldMatrix(true, true);
      const chest = h.torso.getObjectByName('chest') ?? h.torso;
      [h.hips, h.torso, chest, h.head, h.armR.upper, h.armL.upper, h.armR.lower, h.armL.lower, h.hand[0], h.hand[1],
        h.legR.upper, h.legL.upper, h.legR.lower, h.legL.lower].forEach((o, i) => {
        o.getWorldPosition(d!.joints[i].position); d!.joints[i].visible = on;
      });
      [h.legR.foot, h.legL.foot].forEach((o, i) => {
        o.getWorldPosition(this.v);
        const m = d!.feet[i], v = dt > 0 ? this.v.distanceTo(d!.last[i]) / dt : 0;
        if (dt > 0) m.material = v < 0.3 ? PLANTED : SWING;
        m.position.copy(this.v); d!.last[i].copy(this.v); m.visible = on;
      });
      // The solve's own: in the space the arms hang in, scaled by the build.
      const sp = h.armR.upper.parent ?? h.group, arms = h.arms, k = 1 / h.S.x;
      for (let i = 0; i < 2; i++) {
        const pm = d.poles[i], gm = d.grips[i], st = arms?.[i];
        pm.visible = gm.visible = on && !!st;
        if (!st) continue;
        A.copy(st.elbow); B.copy(st.elbow).addScaledVector(st.pole, 0.12 * k);
        between(pm, A.applyMatrix4(sp.matrixWorld), B.applyMatrix4(sp.matrixWorld), 1);
        A.copy(h.palm[i]).addScaledVector(h.axis[i], -0.08 * k); B.copy(h.palm[i]).addScaledVector(h.axis[i], 0.08 * k);
        between(gm, A.applyMatrix4(sp.matrixWorld), B.applyMatrix4(sp.matrixWorld), 1);
        gm.material = h.grip[i] >= 0.999 ? HELD : GRIP; gm.visible = on && h.grip[i] > 0.001;
      }
      const caps = h.caps ?? [];
      while (d.caps.length < caps.length) d.caps.push(this.bar!(PROXY, TUBE));
      d.caps.forEach((m, j) => {
        const c = caps[j];
        m.visible = on && !!c;
        if (!c) return;
        between(m, A.copy(c.a).applyMatrix4(sp.matrixWorld), B.copy(c.b).applyMatrix4(sp.matrixWorld), c.r * sp.matrixWorld.getMaxScaleOnAxis());
      });
      [h.hand[0], h.hand[1], h.gun].forEach((o, i) => {
        const a = d!.axes[i];
        o.getWorldPosition(a.position); o.getWorldQuaternion(this.q); a.quaternion.copy(this.q);
        a.visible = on && (i < 2 || h.gun.visible);
      });
    }
    for (const [h, d] of this.drawn) if (!seen.has(h)) {
      for (const o of [...d.joints, ...d.feet, ...d.axes, ...d.poles, ...d.grips, ...d.caps]) this.group.remove(o);
      this.drawn.delete(h);
    }
  }
}
