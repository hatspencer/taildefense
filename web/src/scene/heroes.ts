import * as THREE from 'three/webgpu';
import { WEAPON_BASE } from '../demo/defs';
import { ART_TIME, Art, Emote, GREAT, KATANA, OWNED_TEMPERED, Order, PF_ALIVE, PF_FIRING, PF_HURT, PF_RELOADING, THROW_FLIGHT, dualIn } from '../protocol';
import { type Game } from '../state';
import { GOGGLES, LENSES, NECK, figure, garment } from './heroFigure';
import { gunParts } from './heroGuns';
import { GROUP, HIP, J_ELBOW, J_HIP, J_SHOULDER, K, TAIL, THIGH, UP, UPPER, WAIST, armZ, legZ } from './heroKit';
import { sayaParts } from './heroBlades';
import { Ball, Cup, Finger, Grip, Open, type HandState, Wide, PROP_GRENADE, WRIST, handParts, handReach, handState, placeHand, propGeos, handsFrame, clearReach } from './heroHands';
import { BLADE, CARRY2, CHIBURI, CHOP, EVO_RATE, HOME_REST, HOME_SWING, HOME_THROUGH, HOME_WOUND, type Hold, MOVES, type Moves, NUKI, P, type Pose, RAISE, RAISED, RELOADS, type Key, SAYA, SKY, SLAM, SMG_CARRY2, T1, T2, ZANSHIN, carryOf, copyPose, easePose, holdOf, homeBack, homeSnap, isAwm, lerpPose, mirror, muzzleOf, pathPose, smooth } from './heroMoves';
import { readLook } from './look';
import { AngleSpring, Spring, turnTowards, wrapAngle } from './rig';
import { litMaterial } from './structs';
import { nightShadowsOnly } from './paint';
import { type Part, box, merge, part, sphere } from './util';
import { color, sin, time, vertexColor } from 'three/tsl';

interface Limb { upper: THREE.Group; lower: THREE.Group }
interface Hero {
  group: THREE.Group; body: THREE.Group; hips: THREE.Group; torso: THREE.Group; head: THREE.Group; tail: THREE.Group | null; pack: THREE.Group;
  legL: Limb; legR: Limb; armL: Limb; armR: Limb;
  gun: THREE.Group; gunMesh: THREE.Mesh | null; spin: THREE.Group | null; glow: THREE.Mesh | null; flash: THREE.Object3D;
  // The hands on the wrists (right, left), a mesh for each shape they close in, what the left
  // carries, and each hand's state: where its palm is meant to be, the axis it closes round, how
  // fully it holds the weapon there (1) and the shape it is in (read by the test).
  hand: THREE.Group[]; shapes: (THREE.Mesh | null)[][]; props: THREE.Mesh[]; hs: HandState[]; palm: THREE.Vector3[]; axis: THREE.Vector3[]; grip: number[]; shape: number[];
  // The turn, in the torso's space, of what each hand holds: the weapon, the second one, or the
  // scabbard (sayaQ, kept by sheathe).
  held: THREE.Quaternion[]; sayaQ: THREE.Quaternion;
  gun2: THREE.Group; dual: boolean; alt: boolean; // the second pistol, SMG or katana, in the left hand; alt: the last shot was its
  evo: number; // the legendary's evolution its blade is dressed for, and a greatsword tempered (+4)
  // A legendary's swings: the count last seen, when the last began, which of its combo it is,
  // and the blade's pose as it eases between them. art: the weapon art last seen; artEnd when
  // it last ended, and which it was.
  swings: number; swingAt: number; combo: number; bp: Pose; bp2: Pose; art: number; artStart: number; artEnd: number; artWas: number; stance: number;
  // from: where the cut under way set out from. tw, twH: the torso's and the hips' twist into a
  // cut. sheath: the katana's pose in its scabbard, in the torso's space, this frame. onSaya: the
  // off hand at the scabbard's mouth (1); free: hanging free in a run (1). saya: the scabbards,
  // at the left hip and, for a pair, the right.
  from: Pose; tw: number; twH: number; sheath: Pose; onSaya: number; free: number; saya: THREE.Group[];
  // When the reload under way began (-1 none), when a grenade was last thrown and the grenade's
  // cooldown last seen, the arms and legs flailing (held or thrown), and the player's own
  // rhythm for the idle life (breath, weight shift, glances, regrips).
  reloadAt: number; throwAt: number; cool1: number; flail: number; wide: number; seed: number;
  shout: THREE.Object3D; stars: THREE.Object3D; goggles: THREE.Object3D; marker: THREE.Object3D; cross: THREE.Object3D; progress: THREE.Object3D;
  look: number; wd: number; ht: number; weapon: number; color: number;
  phase: number; seen: number; down: boolean; pop: number; shotAt: number; crouch: number; downAmt: number; taunt: number; reload: number;
  ready: number; firedAt: number; // the gun up at aim (1) or carried low (0); when it last fired
  sprint: number; leap: number; hurt: boolean; flyAt: number; // when a throw took them off their feet, -1 on them
  x: number; y: number; vx: number; vy: number; legYaw: number; dirSign: number; fresh: boolean;
  leanX: Spring; leanZ: Spring; aim: AngleSpring; flinch: Spring; tailS: Spring; packS: Spring; kick: Spring;
}

// A pose blend towards a goal at rate k per second.
const ease = (v: number, goal: number, k: number, dt: number) => v + (goal - v) * Math.min(1, dt * k);
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

const QB = new THREE.Quaternion();

const V = new THREE.Vector3(), TR = new THREE.Vector3(), TL = new THREE.Vector3(), AR = new THREE.Vector3(), AL = new THREE.Vector3(), SAX = new THREE.Vector3(), PR = new THREE.Vector3(-0.4, -1, -0.6), PL = new THREE.Vector3(-0.2, -1, 0.8);
const AX = new THREE.Vector3(), MAG = new THREE.Vector3(), MOUTH = new THREE.Vector3();
// The room a hand on a weapon keeps from the body, for the forearm behind it.
const CLEAR = 0.06 * K;
const HQ = [0, 0, 0, 0, 0, 0];
const MS = new THREE.Matrix4(), QS = new THREE.Quaternion(), SS = new THREE.Vector3(), ES = new THREE.Euler();

// One low-poly puppet per player, dressed as the look the host dealt them in the player's
// colour. The legs go where the hero goes, stepping in time with the ground covered and
// backpedalling when they shoot behind them; the torso turns to the aim, the arms reach for
// the gun by IK and each gun is carried its own way. Springs lean the body into a run, kick
// it back when hit and swing the hair and pack. Poses: walk, run, sprint, dash, reload, the
// taunt, kneeling to search or revive, and lying downed until someone picks them up.
export class Heroes {
  group = new THREE.Group();
  private heroes = new Map<number, Hero>();
  // Shaded by the night's lights' shadows as creeps are (paint.ts), never the sun's.
  private mat = nightShadowsOnly(litMaterial());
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
  private propGeo = propGeos();
  private serial = 0;
  private q = new THREE.Quaternion();
  private axis = new THREE.Vector3();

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

  clear(): void { for (const h of this.heroes.values()) this.drop(h); this.group.clear(); this.heroes.clear(); }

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
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  private make(id: number, look: number, weapon: number): Hero {
    // A survivor: the player's colour as the main garment, the rest from the look the host
    // dealt them, hung on the joints in pieces.
    const L = readLook(look);
    const c = garment(id);
    const g = new THREE.Group();
    const body = new THREE.Group();
    g.add(body);
    const hips = new THREE.Group(), torso = new THREE.Group();
    hips.rotation.order = torso.rotation.order = 'YXZ';
    torso.position.y = WAIST;
    body.add(hips, torso);
    const F = figure(L, c);
    this.mesh(F.torso, torso, 0, WAIST);
    this.mesh(F.hips, hips);
    const head = new THREE.Group();
    head.position.set(0, NECK - WAIST, 0);
    head.rotation.order = 'YXZ';
    torso.add(head);
    this.mesh(F.head, head, 0, NECK);
    // Night vision goggles, shown once bought.
    const goggles = new THREE.Group();
    goggles.visible = false;
    head.add(goggles);
    this.mesh(GOGGLES, goggles, 0, NECK);
    const lens = new THREE.Mesh(this.lensGeo, this.lensMat);
    lens.position.set(0, -NECK, 0);
    goggles.add(lens);
    let tail: THREE.Group | null = null;
    if (F.tail.length) {
      tail = new THREE.Group();
      tail.position.set(TAIL[0], TAIL[1] - NECK, 0);
      head.add(tail);
      this.mesh(F.tail, tail, TAIL[0], TAIL[1]);
    }
    const pack = new THREE.Group();
    torso.add(pack);
    this.mesh(F.pack, pack, 0, WAIST);

    // Legs: thigh from the hip, shin and boot from the knee.
    const leg = (i: number, z: number): Limb => {
      const upper = new THREE.Group(), lower = new THREE.Group();
      upper.position.set(0, HIP, z);
      lower.position.set(0, -THIGH, 0);
      upper.add(lower);
      hips.add(upper);
      this.mesh(F.thigh[i], upper, 0, HIP, z);
      this.mesh(F.shin[i], lower, 0, HIP - THIGH, z);
      upper.name = i ? 'legR' : 'legL';
      return { upper, lower };
    };
    const lz = legZ(L.body) * K, legL = leg(0, lz), legR = leg(1, -lz);

    // Arms: shoulder and sleeve from the shoulder, forearm and hand from the elbow.
    const sh = armZ(L.body) * K;
    const arm = (i: number, z: number): Limb => {
      const upper = new THREE.Group(), lower = new THREE.Group();
      upper.position.set(0, J_SHOULDER * K - WAIST, z);
      lower.position.set(0, -UPPER, 0);
      upper.add(lower);
      torso.add(upper);
      this.mesh(F.upper[i], upper, 0, J_SHOULDER * K, z);
      this.mesh(F.fore[i], lower, 0, J_ELBOW * K, z);
      return { upper, lower };
    };
    const armL = arm(0, sh), armR = arm(1, -sh);
    // The hands, on the wrists: each shape it closes in, one shown at a time; the right has the
    // taunt's finger, the left what it carries.
    const shapes: (THREE.Mesh | null)[][] = [[], []], hand: THREE.Group[] = [];
    [armR, armL].forEach((a, i) => {
      const g = new THREE.Group();
      g.position.y = -WRIST;
      a.lower.add(g);
      hand.push(g);
      for (const k of i ? [Grip, Wide, Cup, Open, Ball] : [Grip, Wide, Open, Finger]) {
        const m = this.mesh(handParts(i ? 1 : -1, k, L.skin, L.arch.gloves), g)!;
        m.visible = false;
        shapes[i][k] = m;
      }
    });
    const props = this.propGeo.map((geo) => { const m = new THREE.Mesh(geo, this.mat); m.visible = false; m.castShadow = true; hand[1].add(m); return m; });

    const gun = new THREE.Group(), gun2 = new THREE.Group();
    gun2.visible = false;
    torso.add(gun, gun2);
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
    // The katana's scabbards, hung on the hips, shown while it is the weapon in hand.
    const saya: THREE.Group[] = [];
    for (let k = 0; k < 2; k++) {
      const s = new THREE.Group();
      s.rotation.order = 'YZX'; s.visible = false;
      hips.add(s);
      this.mesh(sayaParts(c), s);
      saya.push(s);
    }
    g.scale.setScalar(GROUP);
    // Named for the lab's triangle count and feet (debug.ts).
    g.name = 'hero'; g.userData.id = id;
    this.group.add(g);
    const h: Hero = {
      group: g, body, hips, torso, head, tail, pack, legL, legR, armL, armR, gun, gunMesh: null, spin: null, glow: null, flash, hand, shapes, props, hs: [handState(), handState()], palm: [new THREE.Vector3(), new THREE.Vector3()], axis: [new THREE.Vector3(), new THREE.Vector3()], grip: [0, 0], shape: [Open, Open], held: [new THREE.Quaternion(), new THREE.Quaternion()], sayaQ: new THREE.Quaternion(), gun2, dual: false, alt: false,
      evo: 0, swings: -1, swingAt: -1e9, combo: 0, bp: P(0, 0, 0, 0, 0, 0), bp2: P(0, 0, 0, 0, 0, 0), art: 0, artStart: 0, artEnd: -1e9, artWas: 0, stance: 0,
      from: P(0, 0, 0, 0, 0, 0), tw: 0, twH: 0, sheath: P(0, 0, 0, 0, 0, 0), onSaya: 0, free: 0, saya,
      reloadAt: -1, throwAt: -1e9, cool1: 0, flail: 0, wide: 0, seed: (id * 2.39996) % (Math.PI * 2),
      shout, stars, goggles, marker, cross, progress, look, wd: L.width, ht: L.height, weapon: -1, color: c,
      phase: 0, seen: 0, down: false, pop: 0, shotAt: -1e9, crouch: 0, downAmt: 0, taunt: 0, reload: 0, ready: 0, firedAt: -1e9, sprint: 0, leap: 0, hurt: false, flyAt: -1,
      x: 0, y: 0, vx: 0, vy: 0, legYaw: 0, dirSign: 1, fresh: true,
      leanX: new Spring(2.2, 0.45, 0), leanZ: new Spring(2.2, 0.45, 0), aim: new AngleSpring(4.5, 0.75, 1.6), flinch: new Spring(3, 0.3, 0),
      tailS: new Spring(1.8, 0.25, 0), packS: new Spring(3.5, 0.3, 0), kick: new Spring(9, 0.35, 0),
    };
    this.setWeapon(h, weapon, 0);
    return h;
  }

  private setWeapon(h: Hero, w: number, evo: number): void {
    if (h.weapon === w && h.evo === evo) return;
    if (h.weapon !== w && MOVES[w]) { h.bp = [...MOVES[w].idle]; h.bp2 = mirror(P(0, 0, 0, 0, 0, 0), MOVES[w].idle); }
    h.weapon = w; h.evo = evo;
    if (h.gunMesh) { h.gun.remove(h.gunMesh); h.gunMesh.geometry.dispose(); }
    if (h.spin) { h.gun.remove(h.spin); h.spin.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
    if (h.glow) { h.gun.remove(h.glow); h.glow.geometry.dispose(); h.glow = null; }
    const g = gunParts(w, h.color, evo & 3, (evo & 4) !== 0);
    h.gunMesh = this.mesh(g.body, h.gun);
    if (g.glow.length) {
      h.glow = new THREE.Mesh(merge(g.glow), this.edgeMat);
      h.gun.add(h.glow);
    }
    h.spin = null;
    if (g.spin.length) {
      h.spin = new THREE.Group();
      h.gun.add(h.spin);
      this.mesh(g.spin, h.spin);
    }
    h.flash.position.x = muzzleOf(w, evo);
    h.flash.position.y = w === KATANA ? 0.13 : 0;
    // A blade's pose is turned by heading, then pitch, then roll about its own length.
    h.gun.rotation.order = h.gun2.rotation.order = MOVES[w] ? 'YZX' : 'XYZ';

    h.group.traverse((c) => { c.userData.hl = h.group.userData.hl ?? 0; });
  }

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
    h.alt = false;
    for (const c of [...h.gun2.children]) { h.gun2.remove(c); (c as THREE.Mesh).geometry.dispose(); }
    if (on) {
      const g = gunParts(h.weapon, h.color, h.evo & 3);
      this.mesh(g.body, h.gun2);
      if (g.glow.length) h.gun2.add(new THREE.Mesh(merge(g.glow), this.edgeMat));
    }
    h.group.traverse((c) => { c.userData.hl = h.group.userData.hl ?? 0; });
  }

  // Where a legendary's blade (and its pair's) is this frame. A cut runs from wherever the blade
  // was through the target to the follow-through's end on a smooth curve, slow off the chamber
  // and fastest as it passes the target; the hips turn into it first and the chest after them,
  // so the blade comes last. It sticks at the end a beat, then flows on into the next cut's
  // chamber while the survivor keeps attacking. A pair takes turns, the one not cutting held
  // ready.
  private legendPose(h: Hero, m: Moves, now: number, firing: boolean, su: number, after: number, artU: number, running: boolean, dt: number): void {
    const next = h.weapon === GREAT && h.combo === 2 && su >= 0 ? 2 : now - h.swingAt > 1300 ? 0 : (h.combo + 1) % 3;
    const rest = firing ? m.cuts[next].wind : running ? m.run : m.idle;
    let act: Pose = rest, snap = false, k = m.back;
    // The torso's twist and how fast it goes there; the off hand on the scabbard.
    let tw = firing ? m.cuts[next].tw[0] : running ? m.twist[1] : m.twist[0], kt = 8, saya = 0;
    if (h.art === Art.Flash) { act = h.sheath; snap = true; tw = -0.55; kt = 20; saya = 1; }
    else if (h.art === Art.Skyfall) { act = SKY; k = 14 + artU * 30; tw = 0; }
    else if (h.art === Art.Split) {
      // Up in three frames, then hauled back slowly, trembling at the top.
      tw = 0;
      if (artU < 0.15) { act = lerpPose(T1, m.idle, RAISE, Math.ceil(artU / 0.15 * 3) / 3); snap = true; }
      else { act = lerpPose(T1, RAISE, RAISED, (artU - 0.15) / 0.85); act[5] += artU > 0.6 ? Math.sin(now * 0.09) * 0.04 : 0; k = 10; }
    } else if (after >= 0 && h.artWas === Art.Split) {
      // The chop: down in two frames, and held in the ground.
      tw = 0;
      if (after < 0.08) { act = lerpPose(T1, RAISED, CHOP, after < 0.04 ? 0.5 : 1); snap = true; }
      else if (after < 0.75) { act = CHOP; snap = true; }
    } else if (after >= 0 && h.artWas === Art.Flash) {
      // The draw: out of the scabbard and round the front to the right in one stroke, the hips
      // and chest unwinding under it; held there still; the flick; then both hands back on it.
      saya = after < 0.66 ? 1 : 0;
      if (after < 0.12) { act = pathPose(T1, h.sheath, NUKI, ZANSHIN, smooth(after / 0.12)); snap = true; tw = 0.5; kt = 30; }
      else if (after < 0.55) { act = ZANSHIN; snap = true; tw = 0.5; kt = 30; }
      else if (after < 0.66) { act = CHIBURI; k = 45; tw = 0.35; }
    } else if (after >= 0) {
      if (after < 0.6) { act = SLAM; snap = true; tw = 0; }
    } else if (su >= 0) {
      const c = m.cuts[h.combo];
      if (su < m.stick) { act = pathPose(T1, h.from, c.hit, c.end, smooth(su / m.strike) ** m.whip); snap = true; tw = c.tw[1]; kt = 22; }
    }
    const lead = !h.dual || !h.alt;
    if (h.dual) tw *= lead ? 0.6 : -0.6;
    h.tw = ease(h.tw, tw, kt, dt); h.twH = ease(h.twH, tw * 0.55, kt * 1.7, dt);
    h.onSaya = ease(h.onSaya, h.dual ? 0 : saya, 25, dt);
    h.free = ease(h.free, !h.dual && running && !firing && su < 0 && after < 0 && h.art === Art.None ? 1 : 0, 8, dt);
    const pass = h.dual ? (firing ? rest : m.idle) : rest;
    const g1 = lead ? act : pass, g2 = mirror(T2, lead ? pass : act);
    if (snap && lead) copyPose(h.bp, g1); else easePose(h.bp, g1, lead ? k : 12, dt);
    if (h.dual) { if (snap && !lead) copyPose(h.bp2, g2); else easePose(h.bp2, g2, lead ? 12 : k, dt); }
  }

  // The katana's scabbards on the hips, swinging a little behind them with the stride and kicked
  // up at a run, shown while it is the weapon in hand (one a side for a pair); and where the
  // blade would lie sheathed in the left one, in the torso's space, and the mouth the off hand
  // holds.
  private sheathe(h: Hero, ph: number, walk: number, run: number): void {
    // Most of the hips' turn taken back, so a pair stays along the legs, neither splayed nor
    // crossed behind; a run tilts them down against the body's lean.
    const sw = Math.sin(ph) * 0.07 * walk, up = -0.4 * run, turn = h.hips.rotation.y * 0.7;
    for (let k = 0; k < 2; k++) {
      const s = h.saya[k], m = k ? -1 : 1;
      s.position.set(SAYA[0], SAYA[1], SAYA[2] * m);
      s.rotation.set(SAYA[3] * m, (SAYA[4] + sw * m) * m - turn, SAYA[5] + up + sw * 0.5);
      s.updateMatrix();
    }
    h.hips.updateMatrix(); h.torso.updateMatrix();
    MS.copy(h.torso.matrix).invert().multiply(h.hips.matrix).multiply(h.saya[0].matrix);
    MOUTH.set(0.13, 0.02, 0).applyMatrix4(MS);
    // The off hand round the scabbard there, its thumb towards the guard.
    SAX.set(-1, 0, 0).transformDirection(MS);
    MS.decompose(V, QS, SS);
    h.sayaQ.copy(QS);
    ES.setFromQuaternion(QS, 'YZX');
    const o = h.sheath;
    o[0] = V.x; o[1] = V.y; o[2] = V.z; o[3] = ES.x; o[4] = ES.y; o[5] = ES.z;
  }

  setHover(id: number, on: boolean): void {
    const h = this.heroes.get(id);
    if (h) { h.group.userData.hl = on ? 1 : 0; h.group.traverse((c) => { c.userData.hl = on ? 1 : 0; }); }
  }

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
      const alive = (p.flags & PF_ALIVE) !== 0;
      // Standing up again (revived or respawned): a little pop.
      if (h.down && alive) h.pop = 1;
      h.down = !alive;
      // Shielded just after being put back at the base: blinking, and still shooting.
      h.group.visible = !p.aboard && ((p.flags & 1) !== 0 || alive) && !(alive && p.shielded && Math.floor(t * 8) % 2 === 1);
      const x = game.prx[p.id], y = game.pry[p.id], aim = game.paim[p.id];
      // Caught by a mauler or a goliath: held up off the ground, kicking; thrown: arcing high
      // over the throw, tumbling head over heels the way they fly.
      const held = alive && p.held, air = alive && p.airborne;
      if (!air) h.flyAt = -1;
      else if (h.flyAt < 0) h.flyAt = t;

      // A legendary's swings and weapon art, from the counters the frame carries: a new swing
      // goes on to the next cut of the combo if it came soon enough, else starts it over. An art
      // (Worldsplitter's raised blade among them) is timed here from when it was first seen, the
      // frames' progress too coarse to fly by.
      const leg: Moves | null = (alive && !held && !air && MOVES[h.weapon]) || null;
      if (leg) {
        if (h.swings < 0) h.swings = p.swings;
        if (p.art !== h.art) {
          if (p.art !== Art.None) h.artStart = now - p.artFrac * ART_TIME[p.art] * 1000;
          else { h.artEnd = now; h.artWas = h.art; h.swings = p.swings; }
          h.art = p.art;
        }
        if (p.swings !== h.swings) {
          h.swings = p.swings;
          h.combo = now - h.swingAt < 1300 ? (h.combo + 1) % 3 : 0;
          h.swingAt = now;
          if (h.dual) h.alt = !h.alt;
          if (h.dual && h.alt) mirror(h.from, h.bp2); else copyPose(h.from, h.bp);
        }
      } else { h.swings = -1; if (h.weapon !== 6) h.art = Art.None; }
      // The crowbar's Home Run, timed the same way: hr through the wind-up, hs through the swing
      // after it, 0..1; -1 when neither.
      let hr = -1, hs = -1;
      if (!leg && h.weapon === 6) {
        const a = alive ? p.art : Art.None;
        if (a !== h.art) {
          if (a === Art.HomeRun) h.artStart = now - p.artFrac * ART_TIME[Art.HomeRun] * 1000;
          else if (h.art === Art.HomeRun && alive) h.artEnd = now;
          h.art = a;
        }
        if (h.art === Art.HomeRun) hr = clamp01((now - h.artStart) / (ART_TIME[Art.HomeRun] * 1000));
        else if (now - h.artEnd < HOME_SWING) hs = (now - h.artEnd) / HOME_SWING;
      }
      const artU = leg && h.art !== Art.None ? clamp01((now - h.artStart) / (ART_TIME[h.art] * 1000)) : 0;
      const sky = leg !== null && h.art === Art.Skyfall, drawing = leg !== null && h.art === Art.Flash;
      // Progress through the cut under way, and the moments after an art: -1 when none.
      let su = leg ? (now - h.swingAt) / (leg.dur[h.combo] * (h.dual ? 0.7 : 1)) : -1;
      if (su > 1 || h.art !== Art.None) su = -1;
      let after = leg && h.art === Art.None ? (now - h.artEnd) / (h.artWas === Art.Flash ? 700 : h.artWas === Art.Split ? 900 : 650) : -1;
      if (after > 1) after = -1;
      // Worldsplitter: the blade raised, and the chop after it.
      const raised = leg !== null && h.art === Art.Split, chop = after >= 0 && h.artWas === Art.Split;
      let lift = 0;
      if (sky) {
        // Skyfall: high over the leap, turning one whole somersault on the way down.
        lift = 3.4 * 4 * artU * (1 - artU);
        const s = artU * artU * (3 - 2 * artU);
        h.group.quaternion.setFromAxisAngle(this.axis.set(Math.sin(aim), 0, -Math.cos(aim)), s * Math.PI * 2);
      } else if (air) {
        const s = Math.min(1, (t - h.flyAt) / THROW_FLIGHT);
        lift = 9.6 * s * (1 - s);
        const v = Math.hypot(h.vx, h.vy);
        if (v > 0.5) h.group.quaternion.setFromAxisAngle(this.axis.set(h.vy / v, 0, -h.vx / v), s * Math.PI * 1.8);
      } else {
        h.group.quaternion.identity();
        if (held) lift = 1.1 + Math.sin(t * 17) * 0.06;
      }
      h.group.position.set(x, lift, y);

      // Velocity, smoothed over the frames' steps; a jump (respawn) starts afresh.
      if (h.fresh || Math.abs(x - h.x) + Math.abs(y - h.y) > 3) {
        h.x = x; h.y = y; h.vx = h.vy = 0; h.legYaw = aim; h.fresh = false;
        h.aim.reset(aim);
      }
      const dx = x - h.x, dy = y - h.y, dist = Math.hypot(dx, dy);
      h.x = x; h.y = y;
      const ovx = h.vx, ovy = h.vy;
      if (dt > 0) { h.vx = ease(h.vx, dx / dt, 14, dt); h.vy = ease(h.vy, dy / dt, 14, dt); }
      const speed = Math.hypot(h.vx, h.vy);
      const ax = dt > 0 ? (h.vx - ovx) / dt : 0, ay = dt > 0 ? (h.vy - ovy) / dt : 0;

      const channel = alive && (p.order === Order.Loot || p.order === Order.Revive) && p.channel > 0;
      const reviving = channel && p.order === Order.Revive;
      const taunting = alive && p.emote === Emote.Taunt && p.emoteLeft > 0;
      const firing = alive && (p.flags & PF_FIRING) !== 0;
      const reloading = alive && (p.flags & PF_RELOADING) !== 0;
      h.downAmt = ease(h.downAmt, alive ? 0 : 1, alive ? 14 : 7, dt);
      h.crouch = ease(h.crouch, channel ? 1 : 0, 10, dt);
      h.taunt = ease(h.taunt, taunting ? 1 : 0, 12, dt);
      h.reload = ease(h.reload, reloading && !channel ? 1 : 0, 10, dt);
      // How far through the reload: from the frame where the host sends it, else timed here
      // from its start at the weapon's own length (the bench's survivor reloads for ever).
      if (!reloading) h.reloadAt = -1; else if (h.reloadAt < 0) h.reloadAt = now;
      const rlu = !reloading ? 0 : p.reload > 0 ? 1 - p.reload : ((now - h.reloadAt) / (1000 * (WEAPON_BASE[h.weapon]?.reload || 1.5))) % 1;
      // A grenade thrown: its cooldown jumps up.
      if (alive && p.abCool[1] > h.cool1 + 0.5) h.throwAt = now;
      h.cool1 = p.abCool[1];
      const thr = (now - h.throwAt) / 650, throwing = thr >= 0 && thr < 1 && !h.dual;
      h.flail = ease(h.flail, held || air ? 1 : 0, 12, dt);
      // From reaching up at what holds them to flung wide, over a few frames.
      h.wide = ease(h.wide, air ? 1 : 0, 9, dt);
      // The gun comes up fast to fire and stays up a moment after, then sinks slowly back to how
      // it is carried; halfway up to reload. A crowbar's Home Run, and a legendary, are always up.
      if (firing) h.firedAt = now;
      const up = firing || now - h.firedAt < 1200 || (h.weapon === 6 && h.art === Art.HomeRun) ? 1 : reloading ? 0.6 : 0;
      h.ready = ease(h.ready, up, h.ready < up ? 14 : 2.6, dt);
      h.sprint = ease(h.sprint, alive && p.sprinting && speed > 2 ? 1 : 0, 6, dt);
      // A dash covers metres in a tick; a sprint, even in the best boots, stays well under this.
      h.leap = ease(h.leap, alive && speed > 20 ? 1 : 0, speed > 20 ? 20 : 6, dt);
      h.pop = Math.max(0, h.pop - dt * 2.2);
      // One kick and flash per shot, at the weapon's own rate: a shotgun booms, an SMG chatters.
      if (!firing || leg) h.shotAt = -1e9;
      else if (now - h.shotAt >= 1000 / ((WEAPON_BASE[h.weapon]?.rate ?? 3) * (h.weapon <= 5 ? EVO_RATE[h.weapon * 4 + (h.evo & 3)] ?? 1 : 1))) {
        // The AWM slams back and up hard enough to see from the camera: about 0.1 back and 12°
        // up at the top of the kick; the Hand Cannon and the Slug Gun kick as a shotgun does.
        const awm = isAwm(h.weapon, h.evo), heavy = (h.weapon === 0 || h.weapon === 1) && h.evo === 1;
        h.shotAt = now; h.kick.kick(h.weapon === 1 || h.weapon === 5 || heavy ? 9 : h.weapon === 6 ? -14 : awm ? 26 : 3);
        // Dual pistols fire turn about, the flash at whichever went off.
        if (h.dual) { h.alt = !h.alt; (h.alt ? h.gun2 : h.gun).add(h.flash); }
      }
      const hurt = (p.flags & PF_HURT) !== 0;
      if (hurt && !h.hurt && alive) { h.flinch.kick(7); h.tailS.kick(4); }
      h.hurt = hurt;

      // The legs: towards the way they go, or backpedalling when that is behind the aim; at a
      // standstill they shuffle round once the torso has twisted too far.
      const walk = alive ? clamp01(speed / 1.2) : 0, run = clamp01((speed - 3.2) / 2.5);
      if (speed > 0.4 && alive) {
        const dir = Math.atan2(h.vy, h.vx);
        const back = Math.abs(wrapAngle(dir - aim)) > 1.9;
        h.dirSign = back ? -1 : 1;
        h.legYaw = turnTowards(h.legYaw, back ? dir + Math.PI : dir, dt * 10);
      } else if (Math.abs(wrapAngle(aim - h.legYaw)) > 0.85 || h.crouch > 0.3) {
        const before = h.legYaw;
        h.legYaw = turnTowards(h.legYaw, aim, dt * 7);
        h.phase += Math.abs(wrapAngle(h.legYaw - before)) * 1.4;
      }
      const sk = h.sprint;
      const stepLen = Math.min(1.0 + 0.3 * sk, Math.max(0.36, 0.3 + 0.11 * speed)) * (h.dirSign < 0 ? 0.8 : 1);
      h.phase += h.dirSign * dist / (2 * stepLen) * Math.PI * 2;
      if (speed < 0.2 && alive) {
        // Settle the feet: run the phase on to the nearest stance.
        const k = Math.round(h.phase / Math.PI) * Math.PI;
        h.phase = ease(h.phase, k, 8, dt);
      }
      const ph = h.phase;
      // The stride: the planted leg, straight, sweeps back through exactly the step's length while
      // the body covers it, so the foot stays where it was put; its length in the world is the
      // hip's height. A sprint: a longer stride, the knees driven high and the heels kicked up.
      const legW = J_HIP * h.ht;
      const amp = Math.asin(Math.min(0.8, stepLen / (2 * legW))) * clamp01(speed / 0.3) * (alive ? 1 : 0);
      const bend = (0.75 + 0.8 * run + 0.5 * sk) * Math.max(walk, clamp01(speed / 0.3) * 0.6);
      let thL = Math.sin(ph) * amp, thR = -thL;
      // The knees never lock: a soft flex through the stance, the thigh a touch ahead to keep
      // the foot under the hip.
      let shL = -Math.max(0, Math.cos(ph)) * bend - 0.16 * walk, shR = -Math.max(0, -Math.cos(ph)) * bend - 0.16 * walk;
      thL += 0.08 * walk; thR += 0.08 * walk;
      // Standing: the feet set apart, the weight on the gun side's leg, the other knee bent and
      // its foot a little ahead, the pelvis dropped on that side. With the gun up, a fighting
      // stance: the off foot forward, the gun side's back, both knees bent and the body lower.
      const still = alive ? (1 - clamp01(speed / 0.3)) * (1 - h.crouch) : 0;
      const readyS = h.ready * h.ready * (3 - 2 * h.ready), guard = leg ? 0 : still * readyS;
      thL += 0.4 * still + 0.04 * guard; shL -= 0.5 * still;
      thR += 0.05 * still - 0.2 * guard; shR -= 0.12 * still + 0.3 * guard;
      // Kneeling to search or revive: down on the right knee.
      const cr = h.crouch;
      thL = thL * (1 - cr) + 1.45 * cr; shL = shL * (1 - cr) - 1.5 * cr;
      thR = thR * (1 - cr) - 0.1 * cr; shR = shR * (1 - cr) - 1.55 * cr;
      // A dash: a leap, front knee up and the back leg trailing.
      const lp = h.leap;
      thL = thL * (1 - lp) + 1.0 * lp; shL = shL * (1 - lp) - 1.3 * lp;
      thR = thR * (1 - lp) - 0.55 * lp; shR = shR * (1 - lp) - 0.7 * lp;
      // A legendary's fighting stance: feet apart, the left forward, knees bent; deep and low
      // for Flash Draw and after a cut has landed, knees tucked up through Skyfall, sinking
      // lower and lower under Worldsplitter's raised blade.
      h.stance = ease(h.stance, (leg && (firing || su >= 0 || after >= 0 || h.art !== Art.None)) || hr >= 0 || hs >= 0 ? 1 : 0, 9, dt);
      const st = h.stance * (1 - walk * 0.8), low = drawing ? 1 : raised ? 0.25 + 0.5 * artU : after >= 0 ? Math.min(1, (1 - after) * 2.5) : hr >= 0 ? 0.6 * hr : hs >= 0 ? 0.6 * (1 - hs) : 0;
      thL = thL * (1 - st) + (0.55 + 0.4 * low) * st; shL = shL * (1 - st) - (0.55 + 0.7 * low) * st;
      thR = thR * (1 - st) - (0.5 + 0.35 * low) * st; shR = shR * (1 - st) - (0.35 + 0.3 * low) * st;
      if (sky) { thL = 1.3; shL = -1.8; thR = 1.1; shR = -1.6; }
      // Held up, kicking; thrown, spread and tumbling.
      const fl = h.flail;
      if (fl > 0.01) {
        const kk = held ? Math.sin(t * 15) * 0.55 : 0.35;
        thL = thL * (1 - fl) + (0.35 + kk) * fl; shL = shL * (1 - fl) - (0.7 + 0.4 * Math.max(0, kk)) * fl;
        thR = thR * (1 - fl) + (0.35 - kk) * fl; shR = shR * (1 - fl) - (0.7 + 0.4 * Math.max(0, -kk)) * fl;
      }
      // Down: on the back, one knee drawn up, the other leg out and turned aside. Falling, the
      // knees buckle first and the body tips back after them.
      const buckle = alive ? 0 : Math.sin(Math.min(1, h.downAmt * 1.4) * Math.PI) * (1 - h.downAmt);
      if (!alive) {
        thL = 0.95 + 0.4 * buckle; shL = -1.45 - 0.5 * buckle; thR = 0.12 + 1.2 * buckle; shR = -0.32 - 1.6 * buckle;
      }
      const splay = 0.085 * still * (1 - h.stance) + (alive ? 0 : 0.2);
      h.legL.upper.rotation.set(-splay, 0, thL); h.legL.lower.rotation.set(splay, 0, shL);
      h.legR.upper.rotation.set(splay, 0, thR); h.legR.lower.rotation.set(-splay, 0, shR);

      // The body: as low as the planted leg, straight and slanted, puts the hip (lowest with both
      // feet down, highest passing over the foot), and a spring off the ground at a run; kneeling
      // low, the pop on standing up.
      const bob = -(J_HIP * K) * h.ht * (1 - Math.cos(amp * Math.sin(ph))) * (1 - h.leap) + walk * (0.05 * run + 0.03 * sk) * (1 - Math.abs(Math.sin(ph)));
      const popY = h.pop > 0 ? Math.sin((1 - h.pop) * Math.PI) * 0.35 : 0;
      // A cut steps into it, the follow-through with a hop before it comes down.
      // Worldsplitter's chop steps in hard and stays there.
      const lunge = su >= 0 ? leg!.lunge[h.combo] * (su < leg!.stick ? smooth(su / (leg!.strike * 0.8)) : 1 - (su - leg!.stick) / (1 - leg!.stick)) : chop ? 0.4 * Math.min(1, after / 0.05) * (after < 0.75 ? 1 : (1 - after) / 0.25) : hr >= 0 ? -0.08 * hr : hs >= 0 ? (0.24 * homeSnap(hs) - 0.08) * (1 - homeBack(hs)) : 0;
      const hop = su >= 0 && h.weapon === GREAT && h.combo === 2 && su < 0.2 ? Math.sin(su / 0.2 * Math.PI) * 0.35 : 0;
      // The blade landing: the body sinks under it while it sticks, then heaves to haul it back.
      const land = su >= 0 ? leg!.heavy * (su < leg!.strike * 0.7 ? 0 : su < leg!.stick ? 1 : Math.max(0, 1 - (su - leg!.stick) / 0.15)) : 0;
      const heave = su >= 0 && su > leg!.stick ? leg!.heavy * Math.sin((su - leg!.stick) / (1 - leg!.stick) * Math.PI) : 0;
      h.body.position.y = -0.08 * land - 0.35 * buckle + 0.035 * walk * (1 - h.leap) + bob + popY - cr * 0.39 + lp * 0.15 + h.downAmt * 0.2 - st * 0.11 - low * 0.27 + hop - 0.035 * guard;
      h.body.position.x = Math.cos(aim) * lunge; h.body.position.z = Math.sin(aim) * lunge;
      // Lean: into the run and into the turn (towards the acceleration), overshooting a
      // little on stopping; lying back when downed.
      const lean = 0.035 + 0.03 * h.sprint;
      let lx = h.vx * lean + ax * 0.012, lz = h.vy * lean + ay * 0.012;
      const lm = Math.hypot(lx, lz);
      if (lm > 0.42) { lx *= 0.42 / lm; lz *= 0.42 / lm; }
      lx = h.leanX.update(dt, alive ? lx + lp * Math.cos(h.legYaw) * 0.25 : 0);
      lz = h.leanZ.update(dt, alive ? lz + lp * Math.sin(h.legYaw) * 0.25 : 0);
      const dn = h.downAmt;
      const dn2 = dn * dn;
      lx = lx * (1 - dn) - Math.cos(aim) * 1.5 * dn2; lz = lz * (1 - dn) - Math.sin(aim) * 1.5 * dn2;
      const la = Math.hypot(lx, lz);
      if (la > 1e-4) { AX.set(lz / la, 0, -lx / la); h.body.quaternion.setFromAxisAngle(AX, la); } else h.body.quaternion.identity();
      // Width and stature, inside each half's own turn so a twist does not shear them.
      const sq = h.pop > 0 ? 1 + Math.sin(h.pop * Math.PI * 2) * 0.12 * h.pop : 1;
      const thick = 1 + (h.wd - 1) * 0.6;
      h.hips.scale.set(thick / Math.sqrt(sq), sq * h.ht, h.wd / Math.sqrt(sq));
      h.torso.scale.copy(h.hips.scale);
      h.torso.position.y = WAIST * h.hips.scale.y;

      // Hips follow the legs, with a swing of the pelvis; the torso follows the aim on a
      // spring that snaps a little ahead, twisting back against the stride.
      // The pelvis turns with the leg swinging forward and drops on its side, the shoulders turn
      // against it (less with the gun up, which stays on the aim).
      // Idle life, at rest and only then, each player to their own rhythm: the weight shifted
      // from leg to leg now and then, a glance round, and the gun's grip shifted.
      const life = still * (1 - h.ready) * (1 - h.reload) * (alive ? 1 : 0), sd = h.seed;
      const shift = Math.max(-1, Math.min(1, Math.sin(t * (0.15 + 0.02 * sd) + sd) * 2.5)) * life;
      const gl = Math.sin(t * (0.27 + 0.03 * sd) + sd * 3), glance = Math.sign(gl) * Math.max(0, Math.abs(gl) - 0.55) / 0.45 * life;
      const regrip = Math.max(0, Math.sin(t * (0.8 + 0.1 * sd) + sd * 5)) ** 12 * life;
      if (!leg) { h.tw = ease(h.tw, 0, 10, dt); h.twH = ease(h.twH, 0, 10, dt); h.onSaya = h.free = 0; }
      h.hips.rotation.set(Math.sin(ph) * 0.05 * walk + 0.07 * still + 0.03 * shift, -h.legYaw + Math.sin(ph) * (0.14 + 0.06 * run) * walk + 0.08 * still + h.twH, 0);
      // Breath: the chest rising and falling, slow at rest.
      const breath = Math.sin(t * 1.6 + h.color) * 0.018 * (alive ? 1 : 0.4);
      // An angle spring: its goal is unwrapped against the goal before, never against its own
      // output, which could step the goal a whole turn and set the torso spinning (spring.ts).
      const ay2 = h.aim.update(dt, aim);
      const flinch = h.flinch.update(dt, 0);
      const kick = h.kick.update(dt, 0);
      const shoulderKick = kick * (h.weapon >= 1 && h.weapon <= 5 ? 0.06 : 0.02);
      const throwTw = throwing ? (thr < 0.35 ? -0.45 * smooth(thr / 0.35) : -0.45 + 0.8 * smooth((thr - 0.35) / 0.2)) * (1 - smooth((thr - 0.6) / 0.4)) : 0;
      const tn = h.taunt;
      const jab = Math.max(0, Math.sin(t * 7)) * 0.18;
      const shoutLean = tn * (0.1 + jab * 0.5);
      // A blade's swing turns the shoulders after it and bends the survivor into the cut.
      // Home Run coils the shoulders away from the aim, then unwinds them past it.
      const coil = hr >= 0 ? 0.95 * hr * hr * (3 - 2 * hr) : hs >= 0 ? (0.95 - 2.2 * homeSnap(hs)) * (1 - homeBack(hs)) : 0;
      const bowCut = su >= 0 ? leg!.cuts[h.combo].bow * smooth(su / leg!.strike) * (su < leg!.stick ? 1 : 1 - (su - leg!.stick) / (1 - leg!.stick)) : 0;
      const twist = leg ? h.tw : coil, bow = leg ? bowCut + 0.14 * land - 0.12 * heave + lunge * 0.9 + low * 0.35 - (raised ? 0.75 * artU : 0) + (chop ? 0.3 : 0) : low * 0.3;
      // Aiming a long gun turns the off shoulder towards the target (the hold is turned back to
      // match); at rest the head turns a little aside.
      const rd = leg ? 1 : readyS, rest = 1 - rd;
      const blade = leg ? 0 : (BLADE[h.weapon] ?? 0) * rd;
      h.torso.rotation.set(-Math.sin(ph) * 0.045 * walk - 0.06 * still - 0.035 * shift, -ay2 - Math.sin(ph) * 0.1 * walk * (1 - 0.6 * rd) + twist + blade + shoulderKick + throwTw, breath - 0.05 * walk - cr * 0.2 + flinch * 0.6 + kick * 0.15 - shoutLean - lp * 0.25 - h.sprint * 0.12 - bow);
      h.head.rotation.set(0, -wrapAngle(aim - ay2) * 0.6 - blade * 0.9 + 0.22 * rest * still + 0.75 * glance - shoulderKick - throwTw * 0.8, -flinch * 0.5 + 0.04 * Math.sin(2 * ph) * walk + cr * 0.35 + (alive ? 0 : 0.3) + 0.06 * rest - 0.35 * h.reload - breath * 0.5);
      h.head.rotation.x = 0.05 * still + Math.sin(ph) * 0.03 * walk;
      if (h.tail) {
        const goal = -0.35 * Math.min(speed, 5) / 5 - 0.12 * Math.abs(Math.sin(2 * ph)) * walk;
        h.tail.rotation.z = h.tailS.update(dt, goal - flinch * 0.4);
      }
      h.pack.position.y = (h.packS.update(dt, bob + popY) - bob - popY) * 0.8;

      // The gun where its hold puts it: kicked back by each shot, carried low at a sprint,
      // canted to the side for a reload.
      const hold = holdOf(h.weapon, h.evo);
      const rl = h.reload, sp = h.sprint * (1 - rl);
      if (leg) {
        if (h.weapon === KATANA) this.sheathe(h, ph, walk, run);
        this.legendPose(h, leg, now, firing, su, after, artU, sp > 0.5 || run > 0.5, dt);
        h.gun.position.set(h.bp[0], h.bp[1], h.bp[2]); h.gun.rotation.set(h.bp[3], h.bp[4], h.bp[5]);
        if (h.dual) { h.gun2.position.set(h.bp2[0], h.bp2[1], h.bp2[2]); h.gun2.rotation.set(h.bp2[3], h.bp2[4], h.bp2[5]); h.gun2.updateMatrix(); }
      } else if (h.weapon === 6 && hr >= 0) {
        // Home Run wound back: the bar laid over the shoulder, its head hanging out behind,
        // shaking once it is all the way back.
        const e = hr * hr * (3 - 2 * hr), shake = hr > 0.7 ? Math.sin(now * 0.11) * 0.05 : 0;
        const q = HQ;
        for (let j = 0; j < 6; j++) q[j] = HOME_REST[j] + (HOME_WOUND[j] - HOME_REST[j]) * e;
        h.gun.position.set(hold.at[0] + q[0], hold.at[1] + q[1], hold.at[2] + q[2]);
        h.gun.rotation.set(q[3], q[4], q[5] + shake);
      } else if (h.weapon === 6 && hs >= 0) {
        // The swing: round and level in three frames, held out flat where it finished, then
        // eased back to the shoulder.
        const s = homeSnap(hs), b = homeBack(hs);
        const q = HQ;
        for (let j = 0; j < 6; j++) { const th = HOME_WOUND[j] + (HOME_THROUGH[j] - HOME_WOUND[j]) * s; q[j] = th + (HOME_REST[j] - th) * b; }
        h.gun.position.set(hold.at[0] + q[0], hold.at[1] + q[1], hold.at[2] + q[2]);
        h.gun.rotation.set(q[3], q[4], q[5]);
      } else if (h.weapon === 6) {
        // The crowbar is held up at the right shoulder, ready, tipped out a little; each swing
        // chops it down and across in front, fast, then lifts it back.
        const u = (now - h.shotAt) / 420;
        const sw = u < 0 || u >= 1 ? 0 : u < 0.25 ? Math.sin((u / 0.25) * Math.PI / 2) : 1 - (u - 0.25) / 0.75;
        h.gun.position.set(hold.at[0] + sw * 0.18 - sp * 0.04, hold.at[1] - sw * 0.06 - sp * 0.06, hold.at[2] + sw * 0.22);
        h.gun.rotation.set(-0.35 + sw * 0.75, -sw * 0.5, 1.05 - sw * 2.0 + sp * 0.3);
      } else if (h.dual) {
        // One in each hand, held out apart, each kicking when it fires.
        const k1 = h.alt ? kick * 0.3 : kick, k2 = h.alt ? kick : kick * 0.3;
        h.gun.position.set(hold.at[0] - k1 * 0.25 - sp * 0.06, hold.at[1] - sp * 0.1 - rl * 0.06, -0.17 + sp * 0.05);
        h.gun.rotation.set(rl * 0.7, sp * 0.35 + 0.08, k1 * 0.6 - sp * 0.55 - rl * 0.3);
        h.gun2.position.set(hold.at[0] - k2 * 0.25 - sp * 0.06, hold.at[1] - sp * 0.1 - rl * 0.06, 0.17 - sp * 0.05);
        h.gun2.rotation.set(-rl * 0.7, -sp * 0.35 - 0.08, k2 * 0.6 - sp * 0.55 - rl * 0.3);
        h.gun2.updateMatrix();
      } else {
        // Reloading: canted the gun's own way, brought in to the chest, shoved as a magazine
        // seats or the action is worked.
        const R = RELOADS[isAwm(h.weapon, h.evo) ? 3 : h.weapon], tl = R ? R.tilt : NO_TILT;
        let jolt = 0;
        if (R && rl > 0.01) for (const j of R.jolt) jolt = Math.max(jolt, 1 - Math.abs(rlu - j) / 0.05);
        jolt *= rl;
        h.gun.position.set(hold.at[0] - kick * 0.25 - sp * 0.06 + rl * 0.05, hold.at[1] - sp * 0.1 - rl * 0.12 + jolt * 0.015, hold.at[2] + sp * 0.05 + rl * 0.06);
        // The minigun's weight stays at the hip in a run, neither turned across the body nor tipped.
        const mg = h.weapon === 4;
        h.gun.rotation.set(rl * tl[0], sp * (mg ? 0.1 : 0.35) + rl * tl[1], kick * 0.6 - sp * (mg ? 0.2 : 0.55) - rl * tl[2] + jolt * 0.06);
      }
      // The aimed pose turned back against the torso's blade, then lowered towards the carry;
      // a gun hanging in one hand swings a little with the stride.
      const C = carryOf(h.weapon, h.evo, h.dual), C2 = h.weapon === 2 ? SMG_CARRY2 : CARRY2, swing = Math.sin(ph) * walk * rest;
      if (!leg) {
        if (blade) { QB.setFromAxisAngle(UP, -blade); h.gun.position.applyQuaternion(QB); h.gun.quaternion.premultiply(QB); }
        if (rest > 0.001) {
          V.copy(C.at); if (C.free) V.x += swing * 0.05;
          h.gun.position.lerp(V, rest); h.gun.quaternion.slerp(C.q, rest);
          if (h.dual) { V.copy(C2.at); V.x -= swing * 0.05; h.gun2.position.lerp(V, rest); h.gun2.quaternion.slerp(C2.q, rest); h.gun2.updateMatrix(); }
        }
      }
      h.gun.updateMatrix();
      // A legendary has no muzzle: its flash is the glint at the point, as Flash Draw is about to
      // cut, as Skyfall comes down and as Worldsplitter's blade is about to.
      h.flash.visible = leg ? (drawing && artU > 0.45 && Math.floor(now / 60) % 2 === 0) || (sky && artU > 0.7) || (raised && artU > 0.5 && Math.floor(now / 50) % 2 === 0)
        : h.weapon !== 6 && !isAwm(h.weapon, h.evo) && now - h.shotAt < (h.weapon === 1 ? 70 : 45);
      if (h.spin) h.spin.rotation.x += dt * (firing ? 40 : 0);

      // Hands: on the gun, unless kneeling, taunting or down. The weapon goes where the hand can
      // hold it: a grip out of the arm's reach brings the gun in to the hand, and a fore-end out of
      // the other arm's reach has that hand slide back along the gun to where it can hold it, so
      // no pose, recoil or sway leaves the gun floating. Each hand closes round its point along
      // the weapon's own axis there; gR and gL: how fully each holds it (the rest of the way it
      // is off doing something else, in a shape of its own, oR and oL).
      const wR = handReach(hold.gs), wL = handReach(h.dual ? hold.gs : hold.fs);
      if (!(leg && h.art === Art.Flash)) reachGun(h.gun, hold.grip, h.armR.upper.position, wR);
      TR.set(...hold.grip).applyMatrix4(h.gun.matrix); AR.set(...hold.ga).transformDirection(h.gun.matrix);
      let gR = 1, gL = 1, oR = Open, oL = Open, prop = -1;
      if (h.dual) {
        reachGun(h.gun2, hold.grip, h.armL.upper.position, wL);
        TL.set(...hold.grip).applyMatrix4(h.gun2.matrix); AL.set(...hold.ga).transformDirection(h.gun2.matrix);
      } else { reachFore(TL, h.gun, hold, h.armL.upper.position, wL); AL.set(...hold.fa).transformDirection(h.gun.matrix); }
      // The katana's off hand: on the scabbard's mouth through Flash Draw, the thumb on the
      // guard; hanging free in a run.
      if (leg && h.free > 0.001) { TL.lerp(V.set(0.06 - Math.sin(ph) * walk * 0.07, -0.04 + Math.abs(Math.sin(ph)) * 0.02, h.armL.upper.position.z + 0.08), h.free); toward(AL, 1, 0, -0.3, h.free); gL *= 1 - h.free; }
      // It lets go of the hilt on its way to the scabbard and back, so it turns there free.
      if (leg && h.onSaya > 0.001) { TL.lerp(MOUTH, h.onSaya); toward(AL, SAX.x, SAX.y, SAX.z, h.onSaya); gL *= Math.abs(1 - 2 * h.onSaya); if (h.onSaya > 0.5) oL = Grip; }
      // The off hand, free while a one-handed thing is carried: hanging, swinging against the
      // stride.
      if (!leg && !h.dual && C.free && rest > 0.001) { TL.lerp(V.set(0.07 - swing * 0.14, -0.02 + Math.abs(swing) * 0.03, h.armL.upper.position.z + 0.035), rest); toward(AL, 1, 0, 0, rest); gL *= 1 - rest; }
      // Idle: the off hand shifting its hold on a long gun now and then.
      if (!leg && !h.dual && !C.free && regrip > 0.01) { TL.y += 0.035 * regrip; gL *= 1 - regrip; }
      const R = !leg && !h.dual && rl > 0.01 ? RELOADS[isAwm(h.weapon, h.evo) ? 3 : h.weapon] : undefined;
      if (R) {
        // The reload's own action, its hands from key to key, off the hold between them; what
        // the off hand fetches in it from the pouch until it is in.
        MAG.copy(TL);
        if (R.gun) { TR.lerp(keyAt(V, R.gun, rlu, h.gun, MAG, TR), rl); gR *= 1 - rl * offHold(R.gun, rlu, 3); }
        TL.lerp(keyAt(V, R.off, rlu, h.gun, MAG, TR), rl);
        gL *= 1 - rl * offHold(R.off, rlu, 2);
        toward(AL, 1, 0, 0, rl * (1 - offHold(R.off, rlu, 1)));
        if (rl > 0.5) for (const [u0, u1] of R.carry) if (rlu >= u0 && rlu < u1) prop = R.prop;
      }
      if (throwing) {
        // A grenade lobbed in the off hand: drawn back high behind the shoulder, over the top
        // and away, the arm following through across the body; in the hand until it goes.
        const u = thr;
        if (u < 0.35) V.set(-0.14, 0.58, 0.3).sub(TL).multiplyScalar(smooth(u / 0.35)).add(TL);
        else if (u < 0.5) V.set(-0.14, 0.58, 0.3).lerp(AX.set(0.36, 0.5, 0.12), smooth((u - 0.35) / 0.15));
        else if (u < 0.7) V.set(0.36, 0.5, 0.12).lerp(AX.set(0.3, 0.02, -0.04), smooth((u - 0.5) / 0.2));
        else V.set(0.3, 0.02, -0.04).lerp(TL, smooth((u - 0.7) / 0.3));
        TL.copy(V);
        const off = u < 0.15 ? smooth(u / 0.15) : 1 - smooth((u - 0.7) / 0.3);
        toward(AL, 0.6, 0.8, 0, off); gL *= 1 - off;
        if (u < 0.47) { prop = PROP_GRENADE; oL = Ball; }
      }
      if (fl > 0.01) {
        // Held, reaching up at what holds them; thrown, the arms thrown wide.
        const sh = held ? Math.sin(t * 11) * 0.05 : 0, wd = h.wide;
        TR.lerp(V.set(0.2 - 0.18 * wd, 0.62 + sh - 0.32 * wd, -0.18 - 0.28 * wd), fl);
        TL.lerp(V.set(0.2 - 0.18 * wd, 0.62 - sh - 0.32 * wd, 0.18 + 0.28 * wd), fl);
        toward(AR, 1, 0, 0, fl); toward(AL, 1, 0, 0, fl); gR *= 1 - fl; gL *= 1 - fl;
      }
      if (cr > 0.01) {
        // Kneeling: the hands flat on the ground or the patient, the thumbs in.
        const rum = reviving ? Math.max(0, Math.sin(t * 12)) * 0.07 : Math.sin(t * 13) * 0.08;
        const rx = reviving ? 0.42 : 0.4, ry = reviving ? -0.33 + rum : -0.38;
        TR.lerp(V.set(rx, ry - (reviving ? 0 : rum), reviving ? -0.03 : -0.13), cr);
        TL.lerp(V.set(rx, ry + (reviving ? 0 : rum), reviving ? 0.03 : 0.13), cr);
        toward(AR, 0.3, 0, 1, cr); toward(AL, 0.3, 0, -1, cr); gR *= 1 - cr; gL *= 1 - cr;
      }
      if (tn > 0.01) {
        // The taunt: the fist up, its back to the aim, the finger up out of it; the other hand
        // on the hip.
        TR.lerp(V.set(0.14, 0.86 + jab * 0.3, -0.32), tn);
        TL.lerp(V.set(0.22, 0.04, 0.28), tn);
        toward(AR, 0, 0, -1, tn); toward(AL, 1, 0, 0, tn); gR *= 1 - tn; gL *= 1 - tn;
        if (tn > 0.5) oR = Finger;
      }
      if (dn > 0.01) {
        TR.lerp(V.set(0.16, 0.3, -0.06), dn);
        TL.lerp(V.set(0.42 + Math.sin(t * 1.3) * 0.04, 0.32 + Math.sin(t * 2.1) * 0.05, 0.22), dn);
        toward(AR, 1, 0, 0, dn); toward(AL, 1, 0, 0, dn); gR *= 1 - dn; gL *= 1 - dn;
      }
      // What the off hand carries, it closes round.
      if (prop >= 0 && oL === Open) oL = prop === 6 ? hold.fs : hold.gs;
      const sR = gR >= 0.5 ? hold.gs : oR, sL = gL >= 0.5 ? (h.dual ? hold.gs : hold.fs) : oL;
      // Nothing held inside the body: a weapon whose grip or hilt a pose puts in the chest or
      // the belly comes forward until the hands and forearms on it are clear.
      {
        const pR = gR > 0.5 ? clearReach(TR, h.armR.upper.position, CLEAR) : 0, pL = gL > 0.5 && h.onSaya < 0.5 ? clearReach(TL, h.armL.upper.position, CLEAR) : 0;
        if (h.dual) { h.gun.position.x += pR; TR.x += pR; h.gun2.position.x += pL; TL.x += pL; h.gun2.updateMatrix(); }
        else { const push = Math.max(pR, pL); h.gun.position.x += push; TR.x += push * Math.min(1, gR); TL.x += push * Math.min(1, gL); }
        h.gun.updateMatrix();
      }
      handsFrame(h.hs[0], dt); handsFrame(h.hs[1], dt);
      const qR = h.held[0].copy(h.gun.quaternion), qL = h.held[1].copy(h.onSaya > 0.5 ? h.sayaQ : h.dual ? h.gun2.quaternion : h.gun.quaternion);
      placeHand(h.armR.upper, h.armR.lower, h.hand[0], h.hs[0], TR, AR, gR, sR, PR, qR);
      // A gun hand at the end of its reach takes the gun with it, and the off hand follows.
      // (In Flash Draw that eases the blade a little out of its scabbard, as the thumb does.)
      for (let k = 0; k < 4 && gR > 0.99 && h.hs[0].reach > 0.001; k++) {
        V.subVectors(TR, h.armR.upper.position).setLength(-h.hs[0].reach * 1.3);
        h.gun.position.add(V); h.gun.updateMatrix(); TR.add(V);
        if (!h.dual && gL > 0.99 && h.onSaya < 0.01) TL.add(V);
        placeHand(h.armR.upper, h.armR.lower, h.hand[0], h.hs[0], TR, AR, gR, sR, PR, qR);
      }
      placeHand(h.armL.upper, h.armL.lower, h.hand[1], h.hs[1], TL, AL, gL, sL, PL, qL);
      // An off hand short of what it holds on a handle (a blade's hilt, the crowbar's tape, a
      // second gun's grip) takes the thing with it, and a two-handed one takes the gun hand along.
      const handle = h.dual || leg !== null || h.weapon === 6;
      for (let k = 0; k < 4 && handle && gL > 0.99 && h.onSaya < 0.01 && h.hs[1].reach > 0.001; k++) {
        const g = h.dual ? h.gun2 : h.gun;
        V.subVectors(TL, h.armL.upper.position).setLength(-h.hs[1].reach * 1.3);
        g.position.add(V); g.updateMatrix(); TL.add(V);
        if (!h.dual) { TR.add(V); if (gR > 0.99) placeHand(h.armR.upper, h.armR.lower, h.hand[0], h.hs[0], TR, AR, gR, sR, PR, qR); }
        placeHand(h.armL.upper, h.armL.lower, h.hand[1], h.hs[1], TL, AL, gL, sL, PL, qL);
      }
      // An off hand short of the fore-end slides back along the gun towards the grip.
      for (let k = 0; k < 3 && !handle && gL > 0.99 && h.onSaya < 0.01 && h.hs[1].reach > 0.001; k++) {
        V.set(...hold.grip).applyMatrix4(h.gun.matrix).sub(TL);
        V.setLength(Math.min(V.length(), h.hs[1].reach * 1.5));
        TL.add(V);
        placeHand(h.armL.upper, h.armL.lower, h.hand[1], h.hs[1], TL, AL, gL, sL, PL, qL);
      }
      h.palm[0].copy(TR); h.palm[1].copy(TL); h.axis[0].copy(AR); h.axis[1].copy(AL);
      h.grip[0] = gR; h.grip[1] = gL; h.shape[0] = sR; h.shape[1] = sL;
      for (let i = 0; i < 2; i++) { const ms = h.shapes[i], k = h.shape[i]; for (let j = 0; j < ms.length; j++) if (ms[j]) ms[j]!.visible = j === k; }
      for (let j = 0; j < h.props.length; j++) h.props[j].visible = j === prop;
      // Put away the moment the hands leave it, so it is never seen hanging in the air.
      h.gun.visible = cr < 0.12 && tn < 0.12 && dn < 0.12 && fl < 0.3;
      h.gun2.visible = h.dual && h.gun.visible;
      h.saya[0].visible = h.weapon === KATANA; h.saya[1].visible = h.saya[0].visible && h.dual;

      // The shout bubble faces the camera.
      h.shout.visible = tn > 0.05;
      if (h.shout.visible) {
        h.shout.position.set(0, 1.95 + Math.sin(t * 6) * 0.04, 0);
        h.shout.quaternion.copy(this.q);
        h.shout.scale.setScalar(0.6 + tn * 0.5 + jab * 0.5);
      }
      // Night vision goggles, worn at night.
      h.goggles.visible = p.goggles && !!game.welcome?.dark;
      h.stars.visible = alive && p.stunned && !held && !air;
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
  }
}

// How far from the shoulder a palm can be, the hand w from the wrist, in the torso's units: the
// arm a little short of straight, the wrist set back from the palm mostly across the reach.
const reach = (w: number) => UPPER + WRIST + 0.75 * w - 0.006;
const RG = new THREE.Vector3(), RF = new THREE.Vector3();
// Moves a gun (its matrix in the torso's space) so its grip is within the arm's reach of the
// shoulder at sh.
function reachGun(g: THREE.Object3D, grip: [number, number, number], sh: THREE.Vector3, w: number): void {
  RG.set(...grip).applyMatrix4(g.matrix);
  const d = RG.distanceTo(sh), REACH = reach(w);
  if (d <= REACH) return;
  RF.subVectors(RG, sh).multiplyScalar(REACH / d - 1);
  g.position.add(RF);
  g.updateMatrix();
}
// The support hand's hold on a gun: its fore-end, or the nearest point back along the gun
// towards the grip that the arm from the shoulder at sh reaches.
function reachFore(out: THREE.Vector3, g: THREE.Object3D, hd: Hold, sh: THREE.Vector3, w: number): void {
  const REACH = reach(w);
  out.set(...hd.fore).applyMatrix4(g.matrix);
  if (out.distanceTo(sh) <= REACH) return;
  RG.set(...hd.grip).applyMatrix4(g.matrix);
  RF.copy(out);
  let lo = 0, hi = 1;
  for (let i = 0; i < 8; i++) {
    const m = (lo + hi) / 2;
    out.lerpVectors(RF, RG, m);
    if (out.distanceTo(sh) <= REACH) hi = m; else lo = m;
  }
  out.lerpVectors(RF, RG, hi);
}

const NO_TILT: [number, number, number] = [0.7, 0, 0.3];
const KA = new THREE.Vector3(), KB = new THREE.Vector3();
// A key's point in the torso's space: on the gun (metres), in the torso, the hand's hold, the grip.
function keyPoint(out: THREE.Vector3, k: Key, g: THREE.Object3D, hold: THREE.Vector3, grip: THREE.Vector3): THREE.Vector3 {
  if (k[1] === 0) return out.set(k[2] * K, k[3] * K, k[4] * K).applyMatrix4(g.matrix);
  if (k[1] === 1) return out.set(k[2], k[3], k[4]);
  return out.copy(k[1] === 2 ? hold : grip);
}
// Where a reload's keys put a hand at u, eased from one key to the next.
function keyAt(out: THREE.Vector3, keys: Key[], u: number, g: THREE.Object3D, hold: THREE.Vector3, grip: THREE.Vector3): THREE.Vector3 {
  let i = 0;
  while (i < keys.length - 2 && u >= keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], span = b[0] - a[0];
  const x = span > 0 ? Math.min(1, Math.max(0, (u - a[0]) / span)) : 1;
  keyPoint(KA, a, g, hold, grip); keyPoint(KB, b, g, hold, grip);
  return out.copy(KA).lerp(KB, x * x * (3 - 2 * x));
}

// Turns axis a towards (x, y, z) by u, kept unit.
function toward(a: THREE.Vector3, x: number, y: number, z: number, u: number): void {
  if (u <= 0) return;
  a.lerp(TW.set(x, y, z).normalize(), Math.min(1, u)).normalize();
}
const TW = new THREE.Vector3();
// How far off its hold a hand is at u through a reload's keys: 0 at the keys of the given space
// (2 the off hand's hold, 3 the grip, 1 the pouch), 1 at the others, eased between them.
function offHold(keys: Key[], u: number, space: number): number {
  let i = 0;
  while (i < keys.length - 2 && u >= keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], span = b[0] - a[0];
  const x = span > 0 ? Math.min(1, Math.max(0, (u - a[0]) / span)) : 1;
  const oa = a[1] === space ? 0 : 1, ob = b[1] === space ? 0 : 1;
  return oa + (ob - oa) * x * x * (3 - 2 * x);
}
