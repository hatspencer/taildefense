// The page's game state (src/state.ts) across a host's restart. Run by `npm run check`.
import { load } from './bundle.mts';

const { Game } = await load<typeof import('../src/state.ts')>('state.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { bad++; console.error(`state: ${what}`); }
}

// A restart's welcome forgets the creeps the last game's thermal sight left past nCreeps: until
// the new game's first frame, whatever walks nCreeps + nThermal (the interpolation, the creeps'
// renderer, the labels) would otherwise draw the old game's creeps.
const g = new Game();
const welcome = { t: 'welcome', w: 8, h: 8, tickRate: 20, sites: [] } as unknown as Parameters<typeof g.reset>[0];
g.reset(welcome);
g.cur.nCreeps = 2;
g.nThermal = 3;
g.reset(welcome);
want(`after a restart nCreeps ${g.cur.nCreeps} and nThermal ${g.nThermal}, want 0 and 0`, g.cur.nCreeps === 0 && g.nThermal === 0);

if (bad > 0) process.exit(1);
console.log("state: a restart forgets the last game's creeps");
