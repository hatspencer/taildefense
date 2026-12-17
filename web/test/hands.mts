// The survivors' hands on what they hold (src/scene/heroes.ts, heroHands.ts): every weapon,
// evolution and pair is posed through its states at 60 Hz, and wherever a hand holds the
// weapon (its grip weight 1) its palm's centre must be on the point it holds and the channel
// its fingers close round along the weapon's axis there. The point held must be on the weapon:
// the gun hand's on the grip, the off hand's on the line from the grip to the fore-end (or the
// scabbard's mouth in Flash Draw, or the second weapon's grip). No hand may turn more than a
// right angle in one frame, in the torso's space or, holding the weapon, against it. Run by `npm run check`.
//
// Exempt: a hand on its way between holds (the grip weight under 1: a reload's trips to the
// pouch, the throw, the taunt, kneeling, held, thrown and down, and the blends into them),
// where it carries something or hangs open, and is posed by its own target only.
import { load } from './bundle.mts';

const { Heroes } = await load<typeof import('../src/scene/heroes.ts')>('scene/heroes.ts');
const { Game } = await load<typeof import('../src/state.ts')>('state.ts');
const P = await load<typeof import('../src/protocol.ts')>('protocol.ts');
const { holdOf } = await load<typeof import('../src/scene/heroMoves.ts')>('scene/heroMoves.ts');
const { palmOf, WRIST } = await load<typeof import('../src/scene/heroHands.ts')>('scene/heroHands.ts');
const { UPPER, K } = await load<typeof import('../src/scene/heroKit.ts')>('scene/heroKit.ts');
// The torso's volume, grown by an arm's radius, in the torso's units (origin at the waist): an
// upright elliptic cylinder 15 cm deep and 20 cm wide from 22 cm below the waist to 42 above.
// How deep a point is inside it, 0 outside.
const inBody = (p: { x: number; y: number; z: number }): number => {
  const e = Math.hypot(p.x / (0.15 * K), p.z / (0.2 * K));
  return Math.max(0, Math.min((1 - e) * 0.15 * K, p.y + 0.22 * K, 0.42 * K - p.y));
};
const THREE = await import('three/webgpu');

const ULNAR_MAX = 82 * Math.PI / 180, RADIAL_MAX = 58 * Math.PI / 180;
const INSIDE = 0.015 / 1.15, PALM = 0.015 / 1.15, AXIS = 15 * Math.PI / 180, ON = 0.012 / 1.15;
let bad = 0;
const fails = new Map<string, string>();
function want(key: string, what: string, ok: boolean): void {
  if (ok) return;
  bad++;
  if (!fails.has(key)) fails.set(key, what);
}

type Player = InstanceType<typeof P.Player>;
interface Phase { name: string; secs: number; set: (p: Player, t: number) => void }
const KATANA = P.KATANA, GREAT = P.GREAT, CROWBAR = P.CROWBAR;

// The states every weapon goes through, each from the one before (so the blends are run too).
function phases(w: number): Phase[] {
  const blade = w === KATANA || w === GREAT;
  const out: Phase[] = [
    { name: 'rest', secs: 2, set: () => {} },
    { name: 'aim', secs: 1.5, set: (p) => { p.flags |= P.PF_FIRING; } },
    { name: 'walk', secs: 1.5, set: (p, t) => { p.flags |= P.PF_MOVING; p.x = 10 + t * 1.2; } },
    { name: 'walk firing', secs: 1.5, set: (p, t) => { p.flags |= P.PF_MOVING | P.PF_FIRING; p.x = 10 + t * 1.2; } },
    { name: 'run', secs: 1.5, set: (p, t) => { p.flags |= P.PF_MOVING; p.sprinting = true; p.x = 10 + t * 6; } },
    { name: 'rest again', secs: 1.5, set: () => {} },
  ];
  if (!blade && w !== CROWBAR) out.push({ name: 'reload', secs: 3.2, set: (p, t) => { p.flags |= P.PF_RELOADING; p.reload = 1 - (t % 1.6) / 1.6; } });
  if (blade) {
    out.push({ name: 'combo', secs: 3, set: (p, t) => { p.flags |= P.PF_FIRING; p.swings = Math.floor(t / (w === GREAT ? 0.8 : 0.45)) & 255; } });
    const art = w === KATANA ? P.Art.Flash : P.Art.Skyfall;
    out.push({ name: w === KATANA ? 'flash draw' : 'skyfall', secs: 2.5, set: (p, t) => { const go = t - 0.5, d = P.ART_TIME[art]; if (go >= 0 && go < d) { p.art = art; p.artFrac = go / d; } } });
    if (w === GREAT) out.push({ name: 'worldsplitter', secs: 3, set: (p, t) => { p.owned |= P.OWNED_TEMPERED | P.OWNED_BREAKER; const go = t - 0.5, d = P.ART_TIME[P.Art.Split]; p.swings = go >= d ? 1 : 0; if (go >= 0 && go < d) { p.art = P.Art.Split; p.artFrac = go / d; } } });
  }
  if (w === CROWBAR) {
    out.push({ name: 'swings', secs: 2, set: (p) => { p.flags |= P.PF_FIRING; } });
    out.push({ name: 'home run', secs: 2.5, set: (p, t) => { const go = t - 0.5, d = P.ART_TIME[P.Art.HomeRun]; if (go >= 0 && go < d) { p.art = P.Art.HomeRun; p.artFrac = go / d; } } });
  }
  out.push(
    { name: 'throw', secs: 1.5, set: (p, t) => { p.abCool[1] = t > 0.3 ? 8 - t : 0; } },
    { name: 'taunt', secs: 1.5, set: (p) => { p.emote = P.Emote.Taunt; p.emoteLeft = 1; } },
    { name: 'revive', secs: 1.5, set: (p) => { p.order = P.Order.Revive; p.channel = 0.5; } },
    { name: 'held', secs: 1, set: (p) => { p.held = true; } },
    { name: 'thrown', secs: 1, set: (p, t) => { p.airborne = true; p.x = 10 - t * 3; } },
    { name: 'down', secs: 2, set: (p) => { p.flags = P.PF_CONNECTED; } },
    { name: 'back up', secs: 1.5, set: () => {} },
  );
  return out;
}

// The weapons: every gun and its evolutions, the crowbar and Bonebreaker, the legendaries and
// theirs, and the pairs.
const kits: [string, number, number, number][] = [];
for (let w = 0; w <= 5; w++) for (let e = 0; e <= 2; e++) kits.push([`gun ${w} evo ${e}`, w, e, 0]);
kits.push(['crowbar', CROWBAR, 0, 0], ['bonebreaker', CROWBAR, 1, 0]);
for (let e = 0; e <= 2; e++) kits.push([`katana evo ${e}`, KATANA, e, 0], [`greatsword evo ${e}`, GREAT, e, 0]);
kits.push(['dual pistols', 0, 0, P.OWNED_DUAL], ['dual SMGs', 2, 0, P.OWNED_DUAL_SMG], ['dual katanas', KATANA, 0, P.OWNED_DUAL_KATANA]);

const V = new THREE.Vector3(), AX = new THREE.Vector3(), G = new THREE.Vector3(), F = new THREE.Vector3(), Q = new THREE.Quaternion(), GQ = new THREE.Quaternion();
const BV = new THREE.Vector3(), deepest = new Map<string, number>();
let worstBody = 0, worstPalm = 0, worstAxis = 0, worstDev = 0, worstRad = 0, frames = 0, gripped = 0;
const devAt = new Map<string, number>(), radAt = new Map<string, number>();
const only = process.argv[process.argv.indexOf('report') + 1];
for (const [name, w, evo, dual] of kits) {
  if (process.argv.includes('report') && only && !name.startsWith(only)) continue;
  const scene = new THREE.Scene(), heroes = new Heroes(scene as never), game = new Game();
  const p = new P.Player();
  game.cur.players[0] = p; game.cur.nPlayers = 1;
  let now = 1000;
  const last = [new THREE.Quaternion(), new THREE.Quaternion()], was = [0, 0], wasOn = [false, false];
  let first = true;
  for (const ph of phases(w)) {
    for (let t = 0; t < ph.secs; t += 1 / 60) {
      p.id = 0; p.look = 0x2468ace1; p.cur = w; p.owned = (1 << w) | dual; p.evo.fill(0); p.evo[w] = evo;
      p.flags = P.PF_CONNECTED | P.PF_ALIVE; p.x = 10; p.y = 10; p.aim = 0; p.sprinting = false; p.held = false; p.airborne = false;
      p.order = P.Order.Idle; p.channel = 0; p.emote = P.Emote.None; p.emoteLeft = 0; p.reload = 0; p.abCool[1] = 0; p.art = P.Art.None; p.artFrac = 0;
      ph.set(p, t);
      game.prx[0] = p.x; game.pry[0] = p.y; game.paim[0] = p.aim;
      now += 1000 / 60;
      heroes.update(game as never, now, 1 / 60);
      const h = (heroes as unknown as { heroes: Map<number, any> }).heroes.get(0);
      frames++;
      const arms = [h.armR, h.armL];
      for (let i = 0; i < 2; i++) {
        const key = `${name}, ${ph.name}, ${i ? 'off' : 'gun'} hand`;
        const hand = h.hand[i];
        // The arm whole: the forearm hung on the elbow and the hand on the wrist at their lengths,
        // nothing scaled; the elbow and the forearm outside the body.
        const arm = arms[i];
        want(key + ' chain', 'the arm is broken at the elbow or the wrist', Math.abs(arm.lower.position.y + UPPER) < 1e-6 && Math.abs(hand.position.y + WRIST) < 1e-6 &&
          Math.abs(arm.lower.position.x) + Math.abs(arm.lower.position.z) + Math.abs(hand.position.x) + Math.abs(hand.position.z) < 1e-6 &&
          [arm.upper, arm.lower, hand].every((o: any) => Math.abs(o.scale.x - 1) + Math.abs(o.scale.y - 1) + Math.abs(o.scale.z - 1) < 1e-6));
        arm.upper.updateMatrix(); arm.lower.updateMatrix();
        let deep = 0;
        for (let k = 0; k <= 4; k++) { BV.set(0, -WRIST * k / 4, 0).applyMatrix4(arm.lower.matrix).applyMatrix4(arm.upper.matrix); deep = Math.max(deep, inBody(BV)); }
        worstBody = Math.max(worstBody, deep);
        const at = (k: number) => BV.set(0, -WRIST * k, 0).applyMatrix4(arm.lower.matrix).applyMatrix4(arm.upper.matrix).toArray().map((v: number) => (v * 1.15).toFixed(2)).join(',');
        // The deepest frame for each, so the message shows the worst.
        want(key + ' body', '', deep <= INSIDE);
        if (deep > INSIDE && deep > (deepest.get(key) ?? 0)) { deepest.set(key, deep); fails.set(key + ' body', `elbow or forearm ${(deep * 115).toFixed(1)} cm inside the body (elbow ${at(0)}, wrist ${at(1)})`); }
        // No flip: the hand's turn in the torso's space from one frame to the next.
        arms[i].upper.updateMatrix(); arms[i].lower.updateMatrix(); hand.updateMatrix();
        Q.copy(arms[i].upper.quaternion).multiply(arms[i].lower.quaternion).multiply(hand.quaternion);
        // A hand holding the weapon in both frames, against the weapon (a blade may snap round
        // in a frame or two, and the hands with it).
        const on = h.grip[i] >= 0.999 && was[i] >= 0.999;
        if (on) Q.premultiply(GQ.copy(h.held?.[i] ?? (i && h.dual ? h.gun2 : h.gun).quaternion).invert());
        if (on !== wasOn[i]) last[i].copy(Q);
        wasOn[i] = on; was[i] = h.grip[i];
        if (!first) want(key + ' flips', `turns ${(Q.angleTo(last[i]) * 180 / Math.PI).toFixed(0)}° in a frame (t ${t.toFixed(2)}, grip ${h.grip[i].toFixed(2)}, shape ${h.shape[i]}, axis ${h.axis[i].toArray().map((x: number) => x.toFixed(2))}, y ${h.hs[i].y.toArray().map((x: number) => x.toFixed(2))})`, Q.angleTo(last[i]) < Math.PI / 2);
        last[i].copy(Q);
        if (h.grip[i] < 0.999 || !h.gun.visible) continue;
        gripped++;
        palmOf(arms[i].upper, arms[i].lower, hand, h.shape[i], V, AX);
        const d = V.distanceTo(h.palm[i]), a = Math.acos(Math.min(1, Math.abs(AX.dot(h.axis[i]))));
        worstPalm = Math.max(worstPalm, d); worstAxis = Math.max(worstAxis, a);
        const dev = h.hs[i].dev;
        if (dev > worstDev) worstDev = dev;
        if (-dev > worstRad) worstRad = -dev;
        devAt.set(key, Math.max(devAt.get(key) ?? 0, dev));
        // The wrist bends no further sideways than a wrist can, with some slack for the blades'
        // fastest swings: towards the little finger, towards the thumb.
        want(key + ' wrist', `wrist bent ${(Math.abs(dev) * 180 / Math.PI).toFixed(0)}° towards the ${dev < 0 ? 'little finger' : 'thumb'}`, dev > -ULNAR_MAX && dev < RADIAL_MAX);
        radAt.set(key, Math.max(radAt.get(key) ?? 0, -dev));
        want(key, `palm ${(d * 115).toFixed(1)} cm off its hold (grip ${h.grip[i].toFixed(3)}, reach ${(h.hs[i].reach * 115).toFixed(1)}, saya ${h.onSaya.toFixed(2)})`, d <= PALM);
        want(key + ' axis', `channel ${(a * 180 / Math.PI).toFixed(0)}° off the axis`, a <= AXIS);
        // The point held is on the weapon.
        const hd = holdOf(h.weapon, h.evo), gun = i && h.dual ? h.gun2 : h.gun;
        gun.updateMatrix();
        G.set(...hd.grip).applyMatrix4(gun.matrix);
        if (i === 0 || h.dual) want(key + ' on', `holds ${(h.palm[i].distanceTo(G) * 115).toFixed(1)} cm off the grip`, h.palm[i].distanceTo(G) <= ON);
        else if (h.onSaya < 0.01) {
          F.set(...hd.fore).applyMatrix4(gun.matrix);
          const line = new THREE.Line3(F.clone(), G.clone()), c = line.closestPointToPoint(h.palm[i], true, new THREE.Vector3());
          want(key + ' on', `holds ${(c.distanceTo(h.palm[i]) * 115).toFixed(1)} cm off the gun`, c.distanceTo(h.palm[i]) <= ON);
        }
      }
      first = false;
    }
  }
}
for (const [k, v] of fails) console.error(`hands: ${k}: ${v}`);
const deg = (r: number) => (r * 180 / Math.PI).toFixed(0);
if (process.argv.includes("report")) {
  console.log(`hands: ${frames} frames, ${gripped} hands holding; forearm in the body ${(worstBody * 115).toFixed(1)} cm, worst palm ${(worstPalm * 115).toFixed(2)} cm, channel ${deg(worstAxis)}°, wrist to the thumb ${deg(worstDev)}°, to the little finger ${deg(worstRad)}°`);
  for (const [k, v] of [...devAt].sort((a, b) => b[1] - a[1]).filter((e) => e[1] > 0.35)) console.log(`  radial ${deg(v)}° ${k}`);
  for (const [k, v] of [...radAt].sort((a, b) => b[1] - a[1]).filter((e) => e[1] > 0.8)) console.log(`  ulnar ${deg(v)}° ${k}`);
}
if (bad) { console.error(`hands: ${bad} failures`); process.exit(1); }
console.log(`hands: every hand on what it holds through ${frames} frames (forearms at most ${(worstBody * 115).toFixed(1)} cm into the body, wrist at most ${deg(worstRad)}° to the little finger, ${deg(worstDev)}° to the thumb)`);
