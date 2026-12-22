// What a burning flare puts in sight on the page (src/vision.ts) against the host's: the same
// ground, tile for tile, on the fixture internal/game's TestFlareLightMatchesThePage writes, a
// flare in the open by a house, one inside a house and one at the map's edge. In thick weather
// fog at night, on a map with nobody and nothing else on it. Run by `npm run check`.
import { readFileSync } from 'node:fs';
import { load } from './bundle.mts';

const { Vision } = await load<typeof import('../src/vision.ts')>('vision.ts');
// EffectKind.Flare and Weather.Fog, const enums the bundle does not export.
const FLARE = 10, FOG = 1;
const fix = JSON.parse(readFileSync(new URL('./flare-fixture.json', import.meta.url), 'utf8')) as
  { w: number; h: number; r: number; sites: { kind: number; x: number; y: number; w: number; h: number }[]; flares: [number, number][]; lit: string[] };

let bad = 0;
type Args = Parameters<InstanceType<typeof Vision>['update']>;
const wd = { sites: fix.sites, structs: [], dark: 7, cone: 0, you: 0, buildRadius: 15 } as unknown as Args[1];
const frame = (n: number) => ({
  nPlayers: 0, players: [], nStructs: 0, sAlive: [], weather: FOG, weatherAmt: 1,
  nEffects: n, eKind: fix.flares.map(() => FLARE), eX: fix.flares.map((p) => p[0]), eY: fix.flares.map((p) => p[1]), eR: fix.flares.map(() => fix.r),
}) as unknown as Args[0];
const v = new Vision(fix.w, fix.h, wd);
v.update(frame(fix.flares.length), wd, true, true);
let lit = 0;
for (let y = 0; y < fix.h; y++) {
  for (let x = 0; x < fix.w; x++) {
    const want = fix.lit[y][x] === '#', i = y * fix.w + x;
    if (want) lit++;
    if ((v.now[i] === 1) !== want || (v.seen[i] === 1) !== want || (v.ownNow[i] === 1) !== want) {
      if (bad++ < 5) console.error(`flare: tile ${x},${y}: in sight ${v.now[i]}, found ${v.seen[i]}, on the minimap ${v.ownNow[i]}; the host has it ${want ? 'lit' : 'dark'}`);
    }
  }
}
if (lit < 800) { bad++; console.error(`flare: the fixture lights ${lit} tiles`); }
// Out, the ground is dark again and stays found.
v.update(frame(0), wd, true, true);
if (v.now.some((n) => n !== 0) || v.seen.reduce((a, b) => a + b, 0) !== lit) { bad++; console.error('flare: its light, or not the ground it found, stayed after it went out'); }

if (bad) process.exit(1);
console.log('flare: ok');
