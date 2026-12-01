// The field report's MVP (src/hud/mvp.ts) against mvp-fixture.json, which
// internal/netplay/soundbite_test.go holds the host's port to: the soundbite the host sends is
// the MVP's the report names. Run by `npm run check`.
import { readFileSync } from 'node:fs';
import { mvp, type Standing } from '../src/hud/mvp.ts';

interface Case { name: string; players: Standing[]; mvp: number }
const fx = JSON.parse(readFileSync(new URL('./mvp-fixture.json', import.meta.url), 'utf8')) as { cases: Case[] };

let failed = 0;
for (const c of fx.cases) {
  const got = mvp(c.players)?.id ?? -1;
  if (got !== c.mvp) { console.error(`mvp: ${c.name}: got ${got}, want ${c.mvp}`); failed++; }
}
if (failed) process.exit(1);
console.log(`mvp: ${fx.cases.length} cases`);
