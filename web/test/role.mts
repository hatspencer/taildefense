// A survivor's class on the scoreboard (src/hud/role.ts): every look's low bits name the class
// the page dresses the survivor as (scene/look.ts) with the passive the welcome gives it, the
// demo's welcome (demo/defs.ts ROLES, held to internal/game's texts by internal/web/roles_test.go)
// among them; the card writes the name capitalised; a welcome without the roles still names the
// class, with no passive.
// Run by `npm run check`.
import { load } from './bundle.mts';
import type { Welcome } from '../src/protocol.ts';

const { roleName, roleText } = await load<typeof import('../src/hud/role.ts')>('hud/role.ts');
const { ROLES, demoWelcome } = await load<typeof import('../src/demo/defs.ts')>('demo/defs.ts');
const { readLook } = await load<typeof import('../src/scene/look.ts')>('scene/look.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { bad++; console.error(`role: ${what}`); }
}

const wd = demoWelcome(64, 64);
want(`the demo's welcome has ${wd.roles?.length} classes, want 10`, wd.roles?.length === 10 && wd.roles === ROLES);
const passives = [
  'revives in 40% less time', 'repairs 50% faster', 'guns reach 10% further', 'sprints 30% longer', 'builds for 15% less',
  'medkits heal 50%, carries 4', 'moves 8% faster', '+20 max HP', 'reloads 15% faster', '+10% gold from kills',
];
// All sixteen values of the low bits, with other bits set above them: 10..15 wrap to 0..5.
for (let low = 0; low < 16; low++) {
  const look = low | (0x5a5a5a << 4);
  const arch = readLook(look).arch.name;
  const r = roleText(wd, look, arch);
  want(`look ${low}: ${r.name}, want ${arch}`, r.name === arch);
  want(`look ${low}: ${r.name} ${r.passive}, want ${passives[low % 10]}`, r.passive === passives[low % 10]);
  const cap = arch[0].toUpperCase() + arch.slice(1);
  want(`look ${low}: the card writes ${roleName(r)}, want ${cap}`, roleName(r) === cap);
}
// From a welcome without the roles: the outfit's name, no passive.
const bare = { ...wd, roles: undefined } as Welcome;
const r = roleText(bare, 2, 'hunter');
want(`without roles: ${r.name} "${r.passive}"`, r.name === 'hunter' && r.passive === '' && roleName(r) === 'Hunter');
want('office worker is written Office worker', roleName({ name: 'office worker', passive: '' }) === 'Office worker');

if (bad > 0) process.exit(1);
console.log('role: the ten classes and their passives, on every look');
