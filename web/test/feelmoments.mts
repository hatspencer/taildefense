// The moments (src/feel/moments.ts) read off hand-made frames: nothing on the first frame after
// a welcome or a reconnect, however much differs; then each moment from the change that makes
// it, with its intensity and place. Run by `npm run check`.
import { load } from './bundle.mts';

const { MomentReader } = await load<typeof import('../src/feel/moments.ts')>('feel/moments.ts');
const { Frame } = await load<typeof import('../src/protocol.ts')>('protocol.ts');
type F = InstanceType<typeof Frame>;

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`feelmoments: ${what}`); bad++; }
}

// protocol.ts's numbers, spelled out: const enums do not survive the bundle.
const PF_CONNECTED = 1, PF_ALIVE = 2;
const PHASE_BUILD = 0, PHASE_WAVE = 1, PHASE_OVER = 2;
const EVAC_GONE = 4;
const BLAST_SKYFALL = 18, BLAST_EXPLOSION = 0, BLAST_AIRSTRIKE = 4, BLAST_BUSTER = 22, BLAST_CRIT = 19, BLAST_FROST = 1;
const K_CORE = 1, K_WALL = 3, K_GUN = 5;
const YOU = 2;

// A frame with this player and a teammate, the generator and a wall of theirs and a turret of
// ours, in a wave.
function frame(): F {
  const f = new Frame();
  f.phase = PHASE_WAVE; f.wave = 3; f.nPlayers = 2;
  const me = f.players[0], mate = f.players[1];
  me.id = YOU; me.flags = PF_CONNECTED | PF_ALIVE; me.x = 50; me.y = 50; me.hp = 100; me.maxHp = 100; me.gold = 300; me.kills = 10; me.ult = 0.5;
  mate.id = 3; mate.flags = PF_CONNECTED | PF_ALIVE; mate.x = 60; mate.y = 50; mate.hp = 100; mate.maxHp = 100;
  f.nStructs = 3;
  const s = (i: number, kind: number, x: number, y: number, owner: number) => {
    f.sAlive[i] = 1; f.sKind[i] = kind; f.sX[i] = x; f.sY[i] = y; f.sW[i] = 2; f.sH[i] = 2;
    f.sHp[i] = 1000; f.sMaxHp[i] = 1000; f.sOwner[i] = owner;
  };
  s(0, K_CORE, 49, 49, -1); s(1, K_WALL, 40, 40, 3); s(2, K_GUN, 60, 60, YOU);
  return f;
}
function copy(a: F): F {
  const f = frame();
  f.phase = a.phase; f.wave = a.wave; f.evac = a.evac;
  for (let i = 0; i < 2; i++) Object.assign(f.players[i], { ...a.players[i], levels: a.players[i].levels.slice(), evo: a.players[i].evo.slice(), gear: a.players[i].gear.slice(), abLevel: a.players[i].abLevel.slice() });
  f.nStructs = a.nStructs;
  f.sAlive.set(a.sAlive); f.sGhost.set(a.sGhost); f.sKind.set(a.sKind); f.sHp.set(a.sHp); f.sMaxHp.set(a.sMaxHp); f.sLevel.set(a.sLevel); f.sLv.set(a.sLv); f.sOwner.set(a.sOwner);
  return f;
}

type Got = { m: string; v: number; x?: number; y?: number };
// read gives the moments from base to the frame change() makes of it, after a primed reader.
function read(change: (f: F) => void, base = frame()): Got[] {
  const r = new MomentReader();
  const out: Got[] = [];
  r.read(base, YOU, 50, 50, () => {});
  const f = copy(base);
  change(f);
  r.read(f, YOU, 50, 50, (m, v, x, y) => out.push({ m, v, x, y }));
  return out;
}
const names = (g: Got[]) => g.map((x) => x.m).join(' ');
const one = (what: string, g: Got[], m: string, test: (x: Got) => boolean = () => true) =>
  want(`${what}: got [${names(g)}] ${JSON.stringify(g)}`, g.length === 1 && g[0].m === m && test(g[0]));

// The silent first frame: a reader that has seen nothing, then one reset by a welcome, emit
// nothing for a frame that differs in everything from the last.
{
  const r = new MomentReader();
  const out: Got[] = [];
  const emit = (m: string, v: number) => out.push({ m, v });
  const f = frame();
  f.phase = PHASE_OVER; f.players[0].flags = PF_CONNECTED; f.nBlasts = 1; f.bKind[0] = BLAST_AIRSTRIKE; f.bR[0] = 4; f.bX[0] = 50; f.bY[0] = 50;
  r.read(f, YOU, 50, 50, emit);
  want(`the first frame emitted [${out.map((x) => x.m)}]`, out.length === 0);
  const g = frame();
  g.players[0].hp = 10; g.players[0].gold = 9000;
  r.reset();
  r.read(g, YOU, 50, 50, emit);
  want(`the first frame after a reset emitted [${out.map((x) => x.m)}]`, out.length === 0);
  // And the frame after that reads against it, not the one before the reset.
  const h = copy(g);
  r.read(h, YOU, 50, 50, emit);
  want(`a still frame after the reset emitted [${out.map((x) => x.m)}]`, out.length === 0);
}

one('hurt by a quarter', read((f) => { f.players[0].hp = 75; }), 'hurt', (x) => Math.abs(x.v - 1) < 1e-6 && x.x === 50);
one('hurt a little', read((f) => { f.players[0].hp = 95; }), 'hurt', (x) => Math.abs(x.v - 0.2) < 1e-6);
one('down', read((f) => { f.players[0].flags = PF_CONNECTED; f.players[0].hp = 0; }), 'down');
{
  const b = frame(); b.players[0].flags = PF_CONNECTED; b.players[0].hp = 0;
  one('revived', read((f) => { f.players[0].flags = PF_CONNECTED | PF_ALIVE; f.players[0].hp = 40; }, b), 'revived');
}
one('two kills', read((f) => { f.players[0].kills = 12; }), 'ownKill', (x) => x.v === 1.25);
want('a teammate\'s kill is ours', read((f) => { f.players[1].kills = 5; }).length === 0);
{
  const b = frame(); b.players[0].ult = 1;
  one('the ultimate cast', read((f) => { f.players[0].ult = 0; }, b), 'ultimate');
  want('the ultimate lost going down is a cast', !names(read((f) => { f.players[0].ult = 0; f.players[0].flags = PF_CONNECTED; }, b)).includes('ultimate'));
}
one('gold', read((f) => { f.players[0].gold = 325; }), 'goldGained', (x) => Math.abs(x.v - 0.5) < 1e-6);
one('a weapon track raised', read((f) => { f.players[0].levels[0] = 1; }), 'upgrade');
one('our turret raised', read((f) => { f.sLv[2 * 4] = 1; }), 'upgrade', (x) => x.x === 61 && x.y === 61);
want('a teammate\'s wall raised is our upgrade', read((f) => { f.sLevel[1] = 2; }).length === 0);

// Bosses: one a frame, heavier when the kill was ours; a big creep that is no boss is none.
{
  const g = read((f) => { f.nDeaths = 2; f.dKind[0] = 7; f.dX[0] = 30; f.dY[0] = 31; f.dKind[1] = 10; });
  one('a boss died', g, 'bossKill', (x) => x.v === 1 && x.x === 30 && x.y === 31);
  one('our boss kill', read((f) => { f.nDeaths = 1; f.dKind[0] = 5; f.players[0].bosses = 1; f.players[0].kills = 11; }).filter((x) => x.m === 'bossKill'), 'bossKill', (x) => x.v === 1.5);
  want('a brute is a boss', read((f) => { f.nDeaths = 1; f.dKind[0] = 3; }).length === 0);
}

// Blasts: the one explosion that counts most at the view; the nearest crit. A frost
// blast is no explosion, nor is a shot's shell or rocket, however big.
{
  const g = read((f) => {
    f.nBlasts = 4;
    f.bKind[0] = BLAST_SKYFALL; f.bR[0] = 3; f.bX[0] = 52; f.bY[0] = 50;    // lighter, close
    f.bKind[1] = BLAST_AIRSTRIKE; f.bR[1] = 4; f.bX[1] = 200; f.bY[1] = 50;  // heavier, far
    f.bKind[2] = BLAST_CRIT; f.bX[2] = 70; f.bY[2] = 50;
    f.bKind[3] = BLAST_CRIT; f.bX[3] = 55; f.bY[3] = 50;
  });
  want(`the blasts gave [${names(g)}]`, names(g) === 'explosion crit');
  want(`the explosion that counts ${JSON.stringify(g[0])}`, g[0].x === 52 && g[0].v === 0.9);
  want(`the crit ${JSON.stringify(g[1])}`, g[1].x === 55);
  for (const k of [BLAST_EXPLOSION, BLAST_BUSTER]) want(`a shot's blast (${k}) is a moment`, read((f) => { f.nBlasts = 1; f.bKind[0] = k; f.bR[0] = 4; f.bX[0] = 50; f.bY[0] = 50; }).length === 0);
  want('frost exploded', read((f) => { f.nBlasts = 1; f.bKind[0] = BLAST_FROST; f.bR[0] = 3; }).length === 0);
}

// Structures: built (ours heavier), hurt, knocked down (not sold), and the generator hurt.
{
  one('a teammate built', read((f) => { f.nStructs = 4; f.sAlive[3] = 1; f.sKind[3] = K_WALL; f.sX[3] = 10; f.sY[3] = 10; f.sW[3] = 1; f.sH[3] = 1; f.sHp[3] = 100; f.sMaxHp[3] = 100; f.sOwner[3] = 3; }), 'structBuilt', (x) => x.v === 0.5 && x.x === 10.5);
  one('we built', read((f) => { f.nStructs = 4; f.sAlive[3] = 1; f.sKind[3] = K_GUN; f.sHp[3] = 100; f.sMaxHp[3] = 100; f.sOwner[3] = YOU; }), 'structBuilt', (x) => x.v === 1);
  one('the wall hurt', read((f) => { f.sHp[1] = 900; }), 'structHurt', (x) => Math.abs(x.v - 0.5) < 1e-6 && x.x === 41);
  // Damaged and left alone, at every share of its health: the remembered one is a float32.
  for (let hp = 1; hp < 1000; hp++) {
    const b = frame(); b.sHp[1] = hp;
    if (read(() => {}, b).length) { want(`a wall standing at ${hp}/1000 was hurt again`, false); break; }
  }
  one('the wall knocked down', read((f) => { f.sAlive[1] = 0; f.sGhost[1] = 1; f.sHp[1] = 0; }), 'structLost');
  want('a wall sold is lost', read((f) => { f.sAlive[1] = 0; f.sGhost[1] = 0; }).length === 0);
  one('the generator hurt', read((f) => { f.sHp[0] = 990; }), 'coreHurt', (x) => Math.abs(x.v - 0.3) < 1e-6 && x.x === 50);
  one('the generator hurt hard', read((f) => { f.sHp[0] = 900; }), 'coreHurt', (x) => x.v === 1.5);
}

// The phase: a wave starts (a boss wave heavier), is cleared, the game is won or lost.
{
  const build = frame(); build.phase = PHASE_BUILD; build.wave = 9;
  one('a boss wave', read((f) => { f.phase = PHASE_WAVE; f.wave = 10; }, build), 'waveStart', (x) => x.v === 1.5);
  one('a wave cleared', read((f) => { f.phase = PHASE_BUILD; }), 'waveClear');
  one('lost', read((f) => { f.phase = PHASE_OVER; }), 'defeat');
  one('out on the Huey', read((f) => { f.phase = PHASE_OVER; f.evac = EVAC_GONE; f.players[0].aboard = true; }), 'victory');
  one('left behind', read((f) => { f.phase = PHASE_OVER; f.evac = EVAC_GONE; f.players[1].aboard = true; }), 'defeat');
}

// A still frame says nothing.
want(`a frame like the last gave [${names(read(() => {}))}]`, read(() => {}).length === 0);

if (bad > 0) process.exit(1);
console.log('feelmoments: the first frame is silent, and every moment comes from its change');
