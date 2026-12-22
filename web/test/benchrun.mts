// Plays bench scenes (src/scene/hero/bench) on the real survivors in Node, as the page would:
// a Heroes with one survivor, stepped at a fixed rate. A test helper, not a test.
import { load } from './bundle.mts';

export const { Heroes } = await load<typeof import('../src/scene/heroes.ts')>('scene/heroes.ts');
export const { Game } = await load<typeof import('../src/state.ts')>('state.ts');
export const P = await load<typeof import('../src/protocol.ts')>('protocol.ts');
export const B = await load<typeof import('../src/scene/hero/bench/index.ts')>('scene/hero/bench/index.ts');
export const C = await load<typeof import('../src/scene/hero/clip.ts')>('scene/hero/clip.ts');
export const THREE = await import('three/webgpu');

type Scene = import('../src/scene/hero/bench/index.ts').NamedScene;
type Player = InstanceType<typeof P.Player>;
// The survivor's record (heroes.ts Hero), read as the tests need it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type HeroRec = any;

export interface Stage {
  heroes: InstanceType<typeof Heroes>; game: InstanceType<typeof Game>; players: Player[];
  now: number;
}
// A stage with n survivors (ids 0..n-1), side by side 3 m apart.
export function stage(n = 1): Stage {
  const scene = new THREE.Scene(), heroes = new Heroes(scene as never), game = new Game();
  const players: Player[] = [];
  for (let i = 0; i < n; i++) { const p = new P.Player(); game.cur.players[i] = p; players.push(p); }
  game.cur.nPlayers = n;
  return { heroes, game, players, now: 1000 };
}
export const heroOf = (s: Stage, id = 0): HeroRec => (s.heroes as unknown as { heroes: Map<number, HeroRec> }).heroes.get(id);

// One frame of scene sc at t seconds for every survivor on the stage, dt seconds on.
export function step(s: Stage, sc: Scene, t: number, dt: number): void {
  s.players.forEach((p, i) => {
    B.benchFrame(p, sc, t, i);
    p.y += i * 3;
    s.game.prx[i] = p.x; s.game.pry[i] = p.y; s.game.paim[i] = p.aim;
  });
  s.now += dt * 1000;
  s.heroes.update(s.game as never, s.now, dt);
}

// Plays scene sc at hz from its start for secs (its length by default), calling each(t, frame)
// after every frame.
export function play(s: Stage, sc: Scene, hz: number, each: (t: number, frame: number) => void, secs = sc.secs, from = 0): void {
  const n = Math.round(secs * hz);
  for (let f = 0; f < n; f++) { const t = from + f / hz; step(s, sc, t, 1 / hz); each(t, f); }
}

// The survivor's pieces as the clip test reads them.
export function clipBody(h: HeroRec): import('../src/scene/hero/clip.ts').ClipBody {
  return {
    hands: [h.hand[0], h.hand[1]], fores: [h.armR.lower, h.armL.lower],
    weapons: [h.gun, h.gun2, ...h.saya], inHand: [0, h.dual ? 1 : h.onSaya > 0.01 ? 2 : 0],
    torso: h.torso, head: h.head, thighs: [h.legL.upper, h.legR.upper], shins: [h.legL.lower, h.legR.lower],
    feet: [h.legL.foot, h.legR.foot], skip: new Set(h.props),
  };
}

// Selects scenes by the command line: `--scene NAME` (a prefix), `--full` for every one, else
// the quick list.
export function pick(quick: string[]): Scene[] {
  const a = process.argv, i = a.indexOf('--scene');
  if (i >= 0) return B.SCENES.filter((s) => s.name.startsWith(a[i + 1]));
  if (a.includes('--full')) return B.SCENES;
  return B.SCENES.filter((s) => quick.includes(s.name));
}
