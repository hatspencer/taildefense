import * as THREE from 'three/webgpu';
import { GREAT, KATANA, OWNED_TEMPERED, PF_ALIVE, dualIn } from '../protocol';
import { type Game } from '../state';
import { LENSES, figure, garment } from './heroFigure';
import { gunParts } from './heroGuns';
import { GROUP, toScale } from './heroKit';
import { Ball, Grip, Open, PROP_BELT, PROP_GRENADE, PROP_MAG, PROP_ROCKET, PROP_ROUNDS, PROP_SHELL, PROP_SMG, Wide, handReach, handState, setBuild } from './heroHands';
import { MOVES, isAwm, muzzleOf } from './heroMoves';
import { readLook } from './look';
import { litMaterial } from './structs';
import { PAL } from './palette';
import { type Part, box, cone, cyl, merge, part, sphere } from './util';
import { buildRig } from './hero/rig';
import { type Pipe, compose, pipe, swapping } from './hero/compose';
import { high, pitchTo, stowPitch } from './hero/moves/switch';
import { type DangleState, dangleState } from './hero/dangle';
import { rigOf } from './hero/grips';
import { ShapeHand } from './hero/handRig';
import type { HoldState } from './hero/hold';
import { type InputState, inputState, readInput } from './hero/input';
import { cues, layer, setScale } from './hero/port';
import type { Cues, GaitInfo, GaitRequest, HeroParts, MoveCtx, SolvedPose } from './hero/types';
import { smoother } from './hero/math';
import { color, sin, time, vertexColor, vec3 } from 'three/tsl';

// A survivor: its scene graph (hero/types.ts HeroParts), what the hands' solve keeps and the
// tests read (hero/hold.ts HoldState), the pipeline's memory, and the HUD bits over it. The
// motion itself is in hero/: input.ts reads the frame, the moves in hero/moves pose it,
// compose.ts runs them, hold.ts puts the hands on the weapon (build spec 2).
export interface Hero extends HeroParts, HoldState {
  gunMesh: THREE.Mesh | null; spin: THREE.Group | null; glow: THREE.Mesh | null;
  // The weapon in hand's meshes (kit), and the one switched out of while it is still shown
  // (heroes.ts swaps them SWAP s after the switch, compose.ts).
  kit: THREE.Group | null; oldKit: THREE.Group | null;
  // The weapon switched out of: where it sat in the gun hand then, its main grip, which it was.
  oldQ: THREE.Quaternion; oldInHand: THREE.Vector3; oldGrip: THREE.Vector3; oldGripQ: THREE.Quaternion; oldW: number;
  shapes: (THREE.Mesh | null)[][]; props: THREE.Mesh[]; goggles: THREE.Object3D;
  shout: THREE.Object3D; stars: THREE.Object3D; marker: THREE.Object3D; cross: THREE.Object3D; progress: THREE.Object3D;
  look: number; wd: number; seen: number;
  // Read by the tests: down (not alive), how far down, the off hand on the scabbard.
  down: boolean; downAmt: number; onSaya: number;
  inp: InputState; cue: Cues; pipe: Pipe; dangles: DangleState; ctx: MoveCtx;
}
const gait = (): GaitInfo => ({ phase: 0, speed: 0, run: 0, sprint: 0, planted: [true, true], stepAt: 0, still: 1 });
const req = (): GaitRequest => ({ stance: 0, low: 0, width: 0, lunge: new THREE.Vector3() });
const solved = (): SolvedPose => ({ joints: {}, hand: [{ p: new THREE.Vector3(), q: new THREE.Quaternion() }, { p: new THREE.Vector3(), q: new THREE.Quaternion() }], weapon: { p: new THREE.Vector3(), q: new THREE.Quaternion() }, grip: [0, 0], fingers: [{ curl: [0, 0, 0, 0, 0], spread: 0, thumb: 0 }, { curl: [0, 0, 0, 0, 0], spread: 0, thumb: 0 }] });
const V = new THREE.Vector3(), V2 = new THREE.Vector3(), V3 = new THREE.Vector3(), QT = new THREE.Quaternion();
const M1 = new THREE.Matrix4(), M2 = new THREE.Matrix4(), M3 = new THREE.Matrix4(), Q2 = new THREE.Quaternion();

// What the off hand carries for a moment (out.prop, heroHands PROP_*): a grenade, a pistol's
// magazine, a shotshell, an SMG's curved magazine, a rifle's magazine, the minigun's ammunition
// box, a rocket. In the hand's space: the fist closes round x (towards the thumb and the
// index), the palm's centre handReach down y from the wrist. A magazine runs through the fist,
// its feed lips out past the index, so it leads into the well; drawn half again over life size,
// as the hands are, to read at game zoom. Blued steel, brass and olive, as the guns are.
const PROP_UP = 1.5;
function heldProps(): THREE.BufferGeometry[] {
  const BL = 0x3a3d3e, ED = 0x6e7068, BR = 0xa07c3a, HULL = 0x8e3220, OL = PAL.olive;
  const at = (shape: number, ps: Part[]) => {
    const g = merge(toScale(ps)); g.scale(PROP_UP, PROP_UP, PROP_UP); g.translate(0, -handReach(shape), 0); return g;
  };
  // A magazine of length l, width w (the hand's z) and depth d (its y), its base at x0: the
  // body, the floor plate, the top round's brass at the lips.
  const mag = (l: number, w: number, d: number, x0: number, c = BL): Part[] => [
    part(box(l, d, w), c, x0 + l / 2, 0, 0),
    part(box(0.008, d + 0.006, w + 0.004), ED, x0 - 0.002, 0, 0),
    part(box(0.012, d * 0.55, w * 0.6), BR, x0 + l + 0.004, 0, 0),
  ];
  const geos: THREE.BufferGeometry[] = [];
  geos[PROP_GRENADE] = at(Ball, [part(sphere(0.03, 6, 4), OL, 0, 0, 0, 0, 0, 0, 1.15, 1, 1),
    part(box(0.014, 0.012, 0.014), ED, 0.038, 0, 0), part(box(0.006, 0.05, 0.012), ED, 0.03, -0.018, 0.012, 0, 0, 0.3)]);
  geos[PROP_MAG] = at(Grip, mag(0.09, 0.022, 0.03, -0.035));
  geos[PROP_SHELL] = at(Grip, [part(cyl(0.012, 0.012, 0.055, 6), HULL, 0.012, 0, 0, 0, 0, Math.PI / 2), part(cyl(0.0125, 0.0125, 0.016, 6), BR, -0.022, 0, 0, 0, 0, Math.PI / 2)]);
  // The SMG's: two straight pieces bent forward along its depth, as its curve reads.
  geos[PROP_SMG] = at(Grip, [part(box(0.075, 0.03, 0.022), 0x2e302f, 0.0, 0, 0), part(box(0.07, 0.03, 0.022), 0x2e302f, 0.068, 0.012, 0, 0, 0, 0.32),
    part(box(0.008, 0.036, 0.026), ED, -0.04, 0, 0), part(box(0.012, 0.016, 0.014), BR, 0.105, 0.026, 0, 0, 0, 0.32)]);
  geos[PROP_ROUNDS] = at(Grip, mag(0.11, 0.022, 0.04, -0.04, 0x2e302e));
  // The minigun's box held by its lid's edge, hanging below the fist, a tail of belt out of it.
  geos[PROP_BELT] = at(Grip, [part(box(0.1, 0.075, 0.06), OL, 0.0, -0.05, 0), part(box(0.1, 0.012, 0.064), PAL.oliveDark, 0.0, -0.012, 0),
    part(box(0.03, 0.05, 0.012), BR, 0.06, -0.03, 0, 0, 0, -0.5)]);
  geos[PROP_ROCKET] = at(Wide, [part(cyl(0.036, 0.036, 0.2, 6, 'none'), OL, 0.04, 0, 0, 0, 0, Math.PI / 2), part(cone(0.036, 0.1, 6), PAL.oliveDark, 0.19, 0, 0, 0, 0, -Math.PI / 2),
    part(box(0.05, 0.1, 0.006), PAL.oliveDark, -0.075, 0, 0), part(box(0.05, 0.006, 0.1), PAL.oliveDark, -0.075, 0, 0)]);
  return geos;
}
// The magazine or box a reload lets fall, in the world: a pool of DROPS for every survivor, each
// falling from the gun, bouncing once off the ground and gone after DROP_LIFE s.
const DROPS = 8, DROP_LIFE = 1.2, GRAV = 9.8;
// The longest the weapon switched out of stays in hand (s), the new one hidden meanwhile.
const OLD_MAX = 0.4;
interface Drop { m: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; t: number }

// One low-poly puppet per player, dressed as the look the host dealt them in the player's
// colour. The legs go where the hero goes, stepping in time with the ground covered and
// backpedalling when they shoot behind them; the torso turns to the aim, the arms reach for
// the gun by IK and each gun is carried its own way. Springs lean the body into a run, kick
// it back when hit and swing the hair and pack. Poses: walk, run, sprint, dash, reload, the
// taunt, kneeling to search or revive, and lying downed until someone picks them up.
export class Heroes {
  group = new THREE.Group();
  private heroes = new Map<number, Hero>();
  private mat = litMaterial();
  // A dropped magazine's: its colours lifted toward worn steel, so at the game's zoom it reads
  // as a thing falling and lying, not a speck of the ground's own dark.
  private dropMat = ((m) => { m.colorNode = vertexColor().rgb.mul(0.55).add(vec3(0.36, 0.35, 0.31)); return m; })(litMaterial());
  // Night vision goggles' lenses: a faint green glow, lit or not.
  private lensMat = new THREE.MeshBasicNodeMaterial({ color: 0x8cff6a });
  private lensGeo = merge(LENSES);
  private flashMat = new THREE.MeshBasicNodeMaterial({ color: 0xffe08a, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  private bubbleMat = new THREE.MeshBasicNodeMaterial({ color: 0xf4efe0 });
  private starMat = new THREE.MeshBasicNodeMaterial({ color: 0xffe060 });
  private shoutMat = new THREE.MeshBasicNodeMaterial({ color: 0xd8281c });
  private markerMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  private crossMat = new THREE.MeshBasicNodeMaterial();
  private progMat = new THREE.MeshBasicNodeMaterial({ color: 0x60ff90, transparent: true, opacity: 0.55, depthWrite: false });
  // A legendary's edge: its own colour, unlit, breathing a little.
  private edgeMat = new THREE.MeshBasicNodeMaterial();
  private bubbleGeo: THREE.BufferGeometry; private shoutGeo: THREE.BufferGeometry;
  private starGeo = merge([part(box(0.13, 0.04, 0.04), 0, 0, 0, 0), part(box(0.04, 0.13, 0.04), 0, 0, 0, 0), part(box(0.04, 0.04, 0.13), 0, 0, 0, 0)]);
  private ringGeo: THREE.BufferGeometry; private discGeo: THREE.BufferGeometry; private crossGeo: THREE.BufferGeometry;
  // What a hand carries for a moment, shared by every survivor.
  private propGeo = heldProps();
  private drops: Drop[] = [];
  private nextDrop = 0;
  private serial = 0;
  private q = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const pulse = sin(time.mul(5)).mul(0.2).add(0.5);
    this.markerMat.colorNode = color(0x50ff80).mul(pulse);
    this.edgeMat.colorNode = vertexColor().rgb.mul(sin(time.mul(3.1)).mul(0.18).add(1.05));
    this.markerMat.fog = false;
    this.crossMat.colorNode = color(0x70ff90).mul(sin(time.mul(5)).mul(0.2).add(1.1));
    // A blocky speech bubble with a red "!" on it, a ground ring and a floating "+".
    this.bubbleGeo = merge([part(box(0.44, 0.5, 0.04), 0, 0, 0, 0), part(box(0.34, 0.6, 0.04), 0, 0, 0, 0), part(box(0.1, 0.12, 0.04), 0, -0.1, -0.3, 0, 0, 0, 0.6)]);
    this.shoutGeo = merge([part(box(0.09, 0.26, 0.06), 0, 0, 0.07, 0.01), part(box(0.09, 0.09, 0.06), 0, 0, -0.17, 0.01)]);
    const ring = new THREE.RingGeometry(0.44, 0.52, 20); ring.rotateX(-Math.PI / 2);
    this.ringGeo = ring;
    const disc = new THREE.CircleGeometry(0.6, 20); disc.rotateX(-Math.PI / 2);
    this.discGeo = disc;
    this.crossGeo = merge([part(box(0.36, 0.11, 0.11), 0), part(box(0.11, 0.36, 0.11), 0)]);
  }

  clear(): void { for (const h of this.heroes.values()) this.drop(h); this.group.clear(); this.heroes.clear(); this.drops = []; this.nextDrop = 0; }

  // A survivor gone, or remade in a new look: out of the scene, and the geometries merged for
  // it alone freed (its body, its guns, the finger, the flash), not the ones every survivor shares.
  private drop(h: Hero): void {
    this.group.remove(h.group);
    const shared = new Set([this.lensGeo, this.bubbleGeo, this.shoutGeo, this.starGeo, this.ringGeo, this.discGeo, this.crossGeo, ...this.propGeo]);
    h.group.traverse((o) => { const g = (o as THREE.Mesh).geometry; if (g && !shared.has(g)) g.dispose(); });
  }

  private mesh(parts: Part[], parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Mesh | null {
    if (!parts.length) return null;
    const geo = merge(parts);
    geo.translate(-x, -y, -z);
    const m = new THREE.Mesh(geo, this.mat);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  private make(id: number, look: number, weapon: number): Hero {
    // A survivor: the player's colour as the main garment, the rest from the look the host
    // dealt them, hung on the joints in pieces.
    const L = readLook(look);
    const c = garment(id);
    const F = figure(L, c);
    const R = buildRig(id, L, F, c, { mat: this.mat, lensMat: this.lensMat, lensGeo: this.lensGeo, propGeo: this.propGeo });
    const { group: g, body, hips, torso, chest, head, tail, pack, goggles, legL, legR, armL, armR, hand, shapes, props, gun, gun2, saya, S, info } = R;
    const dsh = info.shoulder.map((v) => v.clone().divide(S));
    const flash = new THREE.Mesh(sphere(0.14, 6, 4), this.flashMat);
    flash.scale.set(1.6, 0.8, 0.8);
    gun.add(flash);
    const shout = new THREE.Group();
    shout.add(new THREE.Mesh(this.bubbleGeo, this.bubbleMat), new THREE.Mesh(this.shoutGeo, this.shoutMat));
    shout.visible = false;
    g.add(shout);
    // Stunned by a slam: stars wheeling round the head.
    const stars = new THREE.Group();
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2, s = new THREE.Mesh(this.starGeo, this.starMat);
      s.position.set(Math.cos(a) * 0.38, 0, Math.sin(a) * 0.38);
      stars.add(s);
    }
    stars.visible = false;
    g.add(stars);
    const marker = new THREE.Mesh(this.ringGeo, this.markerMat);
    marker.position.y = 0.03; marker.renderOrder = 4; marker.visible = false;
    const progress = new THREE.Mesh(this.discGeo, this.progMat);
    progress.position.y = 0.025; progress.renderOrder = 4; progress.visible = false;
    const cross = new THREE.Mesh(this.crossGeo, this.crossMat);
    cross.visible = false;
    g.add(marker, progress, cross);
    g.scale.setScalar(GROUP);
    this.group.add(g);
    const inp = inputState(id), cue = cues(), out = layer();
    const h = {
      group: g, body, hips, torso, chest, head, tail, pack, legL, legR, armL, armR, S, info, dsh, gun, gunMesh: null, spin: null, glow: null, kit: null, oldKit: null, oldQ: new THREE.Quaternion(), oldInHand: new THREE.Vector3(), oldGrip: new THREE.Vector3(), oldGripQ: new THREE.Quaternion(), oldW: -1, flash, hand, shapes, props, gun2, dual: false, saya,
      hs: [handState(), handState()], palm: [new THREE.Vector3(), new THREE.Vector3()], axis: [new THREE.Vector3(), new THREE.Vector3()], grip: [0, 0], shape: [Open, Open],
      held: [new THREE.Quaternion(), new THREE.Quaternion()], rigs: [new ShapeHand(hand[0], shapes[0]), new ShapeHand(hand[1], shapes[1])],
      evo: 0, seed: inp.inp.seed, shout, stars, goggles, marker, cross, progress, look, wd: L.width, ht: L.height, weapon: -1, color: c, seen: 0, down: false, downAmt: 0, onSaya: 0,
      inp, cue, dangles: dangleState(),
    } as unknown as Hero;
    h.ctx = { in: inp.inp, rig: info, weapon: rigOf(weapon, 0), gait: gait(), req: req(), cur: solved(), cue, h, cam: this.q };
    h.pipe = pipe(h.ctx, out);
    this.setWeapon(h, weapon, 0);
    return h;
  }

  private setWeapon(h: Hero, w: number, evo: number): void {
    if (h.weapon === w && h.evo === evo) return;
    // The weapon switched out of stays in the gun hand a moment (compose.ts SWAP), going down
    // with it (goingDown). One switched out of before is gone now.
    if (h.oldKit) this.freeKit(h, h.oldKit);
    h.oldKit = null;
    if (h.kit && h.weapon >= 0) {
      h.oldGrip.copy(rigOf(h.weapon, h.evo).grips.main!.p); h.oldGripQ.copy(rigOf(h.weapon, h.evo).grips.main!.q);
      // Last frame's turn, and its grip in the hand's space: where the hand holds it on.
      h.gun.updateWorldMatrix(true, false); h.hand[0].updateWorldMatrix(true, false);
      h.oldQ.copy(h.gun.quaternion);
      h.oldInHand.copy(h.oldGrip).applyMatrix4(h.gun.matrixWorld).applyMatrix4(M1.copy(h.hand[0].matrixWorld).invert());
      h.oldW = h.weapon;
      h.oldKit = h.kit;
    } else if (h.kit) this.freeKit(h, h.kit);
    h.weapon = w; h.evo = evo; h.ctx.weapon = rigOf(w, evo);
    const kit = h.kit = new THREE.Group();
    h.gun.add(kit);
    const g = gunParts(w, h.color, evo & 3, (evo & 4) !== 0);
    h.gunMesh = this.mesh(g.body, kit);
    h.glow = null;
    if (g.glow.length) {
      h.glow = new THREE.Mesh(merge(g.glow), this.edgeMat);
      kit.add(h.glow);
    }
    h.spin = null;
    if (g.spin.length) {
      h.spin = new THREE.Group();
      kit.add(h.spin);
      this.mesh(g.spin, h.spin);
    }
    h.flash.position.x = muzzleOf(w, evo);
    h.flash.position.y = w === KATANA ? 0.13 : 0;
    // A blade's pose is turned by heading, then pitch, then roll about its own length.
    h.gun.rotation.order = h.gun2.rotation.order = MOVES[w] ? 'YZX' : 'XYZ';

    h.group.traverse((c) => { c.userData.hl = h.group.userData.hl ?? 0; });
  }
  // The weapon switched out of, until the swap, at full size. From a gun to a gun, the new one
  // (hidden) is carried to the stow place with the hand on its grip (moves/switch.ts): the old one rides
  // in its frame, grip on grip, so the two are one at the swap. From or to a blade or the
  // crowbar, the hand leaves the old grip: the old one's grip kept in the hand wherever the hand goes,
  // its turn as it was against the body, pitched about the grip as the stow holds it. (Put
  // towards the new grip instead, it came out of the hand and stood in the air; turned with the
  // hand, a greatsword swept through the body.) Worked in the gun's parent's space, then taken
  // into the gun's: the kit is its child.
  private goingDown(h: Hero, now: number): void {
    const kit = h.oldKit!, g = h.gun;
    kit.scale.setScalar(1);
    if (!high(h.weapon) && !high(h.oldW)) {
      const ng = h.ctx.weapon.grips.main!;
      kit.quaternion.copy(h.oldGripQ).invert().premultiply(ng.q);
      kit.position.copy(ng.p).sub(V.copy(h.oldGrip).applyQuaternion(kit.quaternion));
      return;
    }
    const len = h.pipe.swLen, t = Math.max(0, now - h.pipe.swAt) / 1000, k = smoother(Math.min(1, t / len));
    h.hand[0].updateWorldMatrix(true, false);
    V.set(1, 0, 0).applyQuaternion(h.oldQ);
    QT.copy(h.oldQ).premultiply(Q2.setFromAxisAngle(V3.set(0, 0, 1), pitchTo(V, stowPitch(h.oldW, h.weapon)) * k));
    // The grip in the hand, in the parent's space; the weapon's origin from it.
    V2.copy(h.oldInHand).applyMatrix4(h.hand[0].matrixWorld).applyMatrix4(M1.copy(g.parent!.matrixWorld).invert());
    V2.sub(V.copy(h.oldGrip).multiply(g.scale).applyQuaternion(QT));
    g.updateMatrix();
    M2.compose(V2, QT, g.scale);
    M3.copy(g.matrix).invert().multiply(M2).decompose(kit.position, kit.quaternion, kit.scale);
  }
  // A weapon's meshes out of the hand and freed.
  private freeKit(h: Hero, kit: THREE.Group): void {
    h.gun.remove(kit);
    kit.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }

  // Every survivor's record, for the lab's &bones and the tests (read only).
  records(): IterableIterator<Hero> { return this.heroes.values(); }

  // Where the AWM's muzzle is, for the survivor standing at (x, y) with one in hand: the effects
  // draw its flash there, soft, instead of the hero's own flash mesh. Null if nobody is.
  awmMuzzle(x: number, y: number, out: THREE.Vector3): THREE.Vector3 | null {
    for (const h of this.heroes.values()) {
      if (!isAwm(h.weapon, h.evo)) continue;
      const p = h.group.position;
      if ((p.x - x) ** 2 + (p.z - y) ** 2 > 0.36) continue;
      h.group.updateWorldMatrix(true, true);
      return h.flash.getWorldPosition(out);
    }
    return null;
  }

  // A second pistol, SMG or katana in the left hand, once found.
  private setDual(h: Hero, on: boolean): void {
    const kind = on ? h.weapon * 4 + h.evo + 1 : 0;
    if ((h.dual ? h.gun2.userData.kind : 0) === kind) return;
    h.dual = on;
    h.gun2.userData.kind = kind;
    h.gun.add(h.flash);
    h.cue.alt = false;
    for (const c of [...h.gun2.children]) { h.gun2.remove(c); (c as THREE.Mesh).geometry.dispose(); }
    if (on) {
      const g = gunParts(h.weapon, h.color, h.evo & 3);
      this.mesh(g.body, h.gun2);
      if (g.glow.length) h.gun2.add(new THREE.Mesh(merge(g.glow), this.edgeMat));
    }
    h.group.traverse((c) => { c.userData.hl = h.group.userData.hl ?? 0; });
  }

  setHover(id: number, on: boolean): void {
    const h = this.heroes.get(id);
    if (h) { h.group.userData.hl = on ? 1 : 0; h.group.traverse((c) => { c.userData.hl = on ? 1 : 0; }); }
  }

  // Each survivor's frame: read, posed by the moves (hero/compose.ts), then the HUD bits.
  update(game: Game, now: number, dt: number, cam?: THREE.Camera): void {
    const f = game.cur;
    const serial = ++this.serial;
    const t = now / 1000;
    if (cam) this.q.copy(cam.quaternion);
    for (let i = 0; i < f.nPlayers; i++) {
      const p = f.players[i];
      let h = this.heroes.get(p.id);
      if (h && h.look !== p.look) { this.drop(h); h = undefined; }
      if (!h) { h = this.make(p.id, p.look, p.cur); this.heroes.set(p.id, h); }
      this.setWeapon(h, p.cur, p.evo[p.cur] + (p.cur === GREAT && (p.owned & OWNED_TEMPERED) !== 0 ? 4 : 0));
      this.setDual(h, dualIn(p.owned, p.cur));
      h.seen = serial;
      setScale(h.S); setBuild(h.S);
      const alive = (p.flags & PF_ALIVE) !== 0;
      // Shielded just after being put back at the base: blinking, and still shooting.
      h.group.visible = !p.aboard && ((p.flags & 1) !== 0 || alive) && !(alive && p.shielded && Math.floor(t * 8) % 2 === 1);
      readInput(h.inp, p, game.prx[p.id], game.pry[p.id], game.paim[p.id], h.weapon, h.evo, h.dual, now, dt);
      const out = compose(h.pipe, h.ctx, h, h.dangles), q = h.cue;
      h.down = !alive; h.downAmt = q.down; h.onSaya = q.onSaya;
      if (h.spin) h.spin.rotation.x += out.show.spin;
      for (let j = 0; j < h.props.length; j++) h.props[j].visible = j === out.prop;
      // A switch: the old weapon shown until the swap, then the new one (compose.ts).
      // While the switch keeps the new one hidden in its stow frame, the old one stays in hand
      // (at most OLD_MAX s), so the hand is never empty between the two.
      if (h.oldKit) {
        const at = (h.oldKit.userData.at as number | undefined) ?? (h.oldKit.userData.at = now);
        const old = swapping(h.pipe, now) || (!!out.weapon.hide && now - at < OLD_MAX * 1000);
        h.oldKit.visible = old; h.kit!.visible = !old;
        // (The flash hangs on the new one's muzzle: drawn on the old one, it floated in the air.)
        if (old) { h.gun.visible = out.show.weapon; h.flash.visible = false; }
        if (old) this.goingDown(h, now); else { this.freeKit(h, h.oldKit); h.oldKit = null; }
      }
      for (const e of out.events) if (e.kind === 'drop') this.dropProp(h, e.prop);
      h.saya[0].visible = h.weapon === KATANA; h.saya[1].visible = h.saya[0].visible && h.dual;
      const tn = q.taunt, pump = out.events.reduce((a, e) => (e.kind === 'pump' ? e.amount : a), 0);
      // The shout bubble faces the camera.
      h.shout.visible = tn > 0.05;
      if (!h.shout.visible) h.shout.userData.on = false;
      if (h.shout.visible) {
        // Beside the head, wherever the taunt leans it, clear of the name over it and of the
        // weapon raised: on the side away from the weapon as the screen shows it (its grip and
        // its muzzle). It changes side only when the weapon is clearly on the other, and at once:
        // eased across, it passed over the face.
        V.set(1, 0, 0).applyQuaternion(this.q);
        const hl = Math.hypot(V.x, V.z) || 1;
        // (getWorldPosition brings each chain's matrices up to date itself: the whole figure's
        // are left alone, as the clip test reads them stale between its own updates.)
        h.head.getWorldPosition(V2);
        const side = h.gun.getWorldPosition(V3).sub(V2).dot(V) + h.flash.getWorldPosition(V3).sub(V2).dot(V);
        const was = h.shout.userData.on ? h.shout.userData.want : side > 0 ? -1 : 1;
        const want = side > 0.12 ? -1 : side < -0.12 ? 1 : was;
        h.shout.userData.want = want;
        const off = 0.82 * want;
        h.shout.userData.on = true;
        h.group.updateWorldMatrix(false, false);
        h.group.worldToLocal(V2);
        h.shout.position.set(V2.x + off * V.x / hl, Math.max(1.78, V2.y + 0.3) + Math.sin(t * 6) * 0.04, V2.z + off * V.z / hl);
        h.shout.quaternion.copy(this.q);
        h.shout.scale.setScalar(0.6 + tn * 0.45 + pump * 0.12);
      }
      // Night vision goggles, worn at night.
      h.goggles.visible = p.goggles && !!game.welcome?.dark;
      h.stars.visible = alive && p.stunned && !p.held && !p.airborne;
      if (h.stars.visible) {
        h.stars.position.set(0, 1.75 + Math.sin(t * 7) * 0.04, 0);
        h.stars.rotation.set(0, t * 5, 0);
      }
      // Downed: just a small flat ring on the ground; the HUD label draws the cross, countdown
      // and revive progress above them, so nothing 3D floats up into it.
      const down = !alive && (p.flags & 1) !== 0;
      h.marker.visible = down; h.cross.visible = false; h.progress.visible = false;
      if (down) {
        const s = 1 + 0.06 * Math.sin(t * 5);
        h.marker.scale.set(s, 1, s);
      }
    }
    for (const [id, h] of this.heroes) if (h.seen !== serial) { this.drop(h); this.heroes.delete(id); }
    this.fall(dt);
  }

  // A reload's old magazine let go: from the gun's magazine well (its main grip if it has
  // none), turned as it sat in the gun, falling with a little spin.
  private dropProp(h: Hero, prop: number): void {
    const geo = this.propGeo[prop];
    if (!geo || !h.group.visible) return;
    let d = this.drops[this.nextDrop];
    if (!d) {
      d = { m: new THREE.Mesh(geo, this.dropMat), v: new THREE.Vector3(), spin: new THREE.Vector3(), t: 0 };
      d.m.castShadow = true;
      this.group.add(d.m); this.drops[this.nextDrop] = d;
    }
    this.nextDrop = (this.nextDrop + 1) % DROPS;
    const rig = rigOf(h.weapon, h.evo), g = rig.grips.magwell ?? rig.grips.feed ?? rig.grips.main!;
    h.gun.updateWorldMatrix(true, false);
    d.m.geometry = geo;
    d.m.position.copy(g.p).applyMatrix4(h.gun.matrixWorld);
    // The magazine's length along the gun's down (it runs along x in the hand), its lips up.
    h.gun.getWorldQuaternion(d.m.quaternion).multiply(QT.setFromAxisAngle(V.set(0, 0, 1), -Math.PI / 2));
    // The hand's offset from the palm undone: the prop's geometry sits at the palm's centre.
    d.m.position.addScaledVector(V.set(0, 1, 0).applyQuaternion(d.m.quaternion), handReach(Grip) * GROUP);
    d.m.scale.setScalar(GROUP);
    // Flicked out away from the body and a little up, so it shows an arc before it lands.
    h.group.getWorldPosition(V2); V2.subVectors(d.m.position, V2).setY(0);
    if (V2.lengthSq() < 1e-6) V2.set(1, 0, 0);
    V2.setLength(0.9);
    d.v.set(V2.x + (Math.random() - 0.5) * 0.3, 1.1, V2.z + (Math.random() - 0.5) * 0.3);
    d.spin.set((Math.random() - 0.5) * 6, 0, 4 + Math.random() * 3);
    d.t = DROP_LIFE; d.m.visible = true;
  }
  // The dropped ones fall, bounce once off the ground, lie a moment and are gone.
  private fall(dt: number): void {
    for (const d of this.drops) {
      if (d.t <= 0) continue;
      d.t -= dt;
      if (d.t <= 0) { d.m.visible = false; continue; }
      d.v.y -= GRAV * dt;
      d.m.position.addScaledVector(d.v, dt);
      if (d.m.position.y < 0.02) {
        d.m.position.y = 0.02;
        if (d.v.y < -1) { d.v.y *= -0.25; d.v.x *= 0.5; d.v.z *= 0.5; d.spin.multiplyScalar(0.4); } else { d.v.set(0, 0, 0); d.spin.set(0, 0, 0); }
      }
      d.m.rotation.x += d.spin.x * dt; d.m.rotation.z += d.spin.z * dt;
    }
  }
}
