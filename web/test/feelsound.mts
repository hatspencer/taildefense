// The feel player's sound channel (src/sound/feedback.ts) against the recipes (src/feel) and
// the bank (src/sound/bank.ts): every sound name a recipe plays is either answered by sound.ts
// or listed as heard already, never both; every bank sound the channel or a button's press
// plays is in the bank; each renders as short as it is meant to be, so a run of them stays a
// run and not a wash; and no sound feedback carries a range (sound.ts places it, once).
// Run by `npm run check`.
import { load } from './bundle.mts';

const rec = await load<typeof import('../src/feel/recipes.ts')>('feel/recipes.ts');
const fb = await load<typeof import('../src/sound/feedback.ts')>('sound/feedback.ts');
const bank = await load<typeof import('../src/sound/bank.ts')>('sound/bank.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`feelsound: ${what}`); bad++; }
}

// The longest each may be once rendered and trimmed, in seconds.
const LONGEST: Record<string, number> = {
  bossFall: 1.3, crit: 0.15, knockWood: 0.2, knockMetal: 0.35, settle: 0.45, goldTick: 0.15, ultCast: 0.9,
  uiClick: 0.06, uiRefused: 0.12,
};

const named = new Set<string>();
for (const m of rec.MOMENTS) {
  for (const f of rec.RECIPES[m].feedbacks) {
    if (f.kind !== 'sound') continue;
    named.add(f.name);
    const played = f.name in fb.FEEL_SOUNDS, heard = fb.FEEL_HEARD.has(f.name);
    want(`${m}'s sound '${f.name}' is neither played nor listed as heard`, played || heard);
    want(`${m}'s sound '${f.name}' is both played and listed as heard`, !(played && heard));
    want(`${m}'s sound '${f.name}' has a range, which place() would apply twice`, f.range === undefined);
  }
}
for (const n of Object.keys(fb.FEEL_SOUNDS)) want(`'${n}' is played but no recipe names it`, named.has(n));
for (const n of fb.FEEL_HEARD) want(`'${n}' is listed as heard but no recipe names it`, named.has(n));

for (const n of [...Object.values(fb.FEEL_SOUNDS).flat(), ...fb.PRESS_SOUNDS]) {
  const r = bank.RECIPES[n];
  want(`'${n}' is not in the bank`, !!r);
  if (!r) continue;
  for (let v = 0; v < r[0]; v++) {
    const { d, rate } = bank.render(n, v, 48000);
    let pk = 0;
    for (const x of d) pk = Math.max(pk, Math.abs(x));
    want(`'${n}' #${v} is ${(d.length / rate).toFixed(2)} s, over ${LONGEST[n]} s`, d.length / rate <= (LONGEST[n] ?? 0) + 1e-3);
    want(`'${n}' #${v} peaks at ${pk.toFixed(2)}`, pk > 0.3 && pk <= 0.97);
  }
}

if (bad) { console.error(`feelsound: ${bad} failed`); process.exit(1); }
console.log('feelsound: ok');
