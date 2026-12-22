// The ratchet on the survivors' measures (hands.mts, clip.mts, fluid.mts, figures.mts, twist.mts): each
// test's headline numbers against web/test/baseline.json. A measure worse than its baseline by
// more than its tolerance fails the test, in every scene, `report` tags or not; one better says
// so in a line. `./build.sh web-baseline` (TD_BASELINE=update) writes the numbers of today's run
// instead, so the file's diff is the record of what a change did to them. Every measure is
// lower-is-better. A test helper, not a test.
import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('./baseline.json', import.meta.url);
export const RECORD = process.env.TD_BASELINE === 'update';
const HOW = './build.sh web-baseline';

// How much worse than its baseline a measure may get: abs in its own unit, or for a count rel
// of the baseline with a floor (2 % and at least 3).
export interface Tol { abs?: number; rel?: number; floor?: number }
export const MM: Tol = { abs: 0.5 }, DEG: Tol = { abs: 1 }, CM: Tol = { abs: 0.5 }, COUNT: Tol = { rel: 0.02, floor: 3 };
export interface Measure { key: string; value: number; tol: Tol; unit: string }
export const m = (key: string, value: number, unit: string, tol: Tol): Measure => ({ key, value, unit, tol });

type File = Record<string, Record<string, number>>;
function read(): File {
  try { return JSON.parse(readFileSync(FILE, 'utf8')) as File; } catch { return {}; }
}
const round = (v: number, unit: string) => unit === '' ? Math.round(v) : Math.round(v * 100) / 100;
const allow = (base: number, t: Tol) => t.abs ?? Math.max(t.floor ?? 0, (t.rel ?? 0) * base);
const show = (v: number, unit: string) => unit === '' ? `${Math.round(v)}` : `${v.toFixed(unit === 'mm' || unit === 'cm' ? 1 : 0)} ${unit}`;

// Holds section's measures to the file (only those it has: a scene not run is not compared),
// or writes them when recording. full: this run is the one `check` makes, so the file's
// section is replaced when recording and its whole-run keys (those starting `all `) compared;
// otherwise only the per-scene keys are compared and nothing is written. Returns the failures.
export function ratchet(section: string, ms: Measure[], full: boolean): number {
  const file = read(), base = file[section] ?? {};
  if (RECORD) {
    if (!full) { console.log(`${section}: not recorded: the baseline holds the run \`check\` makes, without --full or --scene`); return 0; }
    file[section] = Object.fromEntries(ms.map((x) => [x.key, round(x.value, x.unit)]));
    const out: File = {};
    for (const k of Object.keys(file).sort()) out[k] = file[k];
    writeFileSync(FILE, JSON.stringify(out, null, 1) + '\n');
    console.log(`${section}: ${ms.length} measures recorded in web/test/baseline.json`);
    return 0;
  }
  let bad = 0;
  const better: string[] = [], unknown: string[] = [];
  for (const x of ms) {
    if (!full && x.key.startsWith('all ')) continue;
    const b = base[x.key];
    if (b === undefined) { unknown.push(x.key); continue; }
    const v = round(x.value, x.unit), lim = allow(b, x.tol);
    if (v > b + lim + 1e-9) { bad++; console.log(`${section}: ${x.key} ${show(v, x.unit)}, worse than its baseline ${show(b, x.unit)} by more than ${show(lim, x.unit)}`); }
    else if (v < b - 1e-9) better.push(`${x.key} ${show(b, x.unit)} -> ${show(v, x.unit)}`);
  }
  if (better.length) console.log(`${section}: better than baseline (${better.join(', ')}); run ${HOW} to record`);
  if (unknown.length) console.log(`${section}: ${unknown.length} measures not in the baseline (${unknown.slice(0, 4).join(', ')}${unknown.length > 4 ? ', ...' : ''}); run ${HOW} to record`);
  if (bad) console.log(`${section}: ${bad} measures worse than baseline; if the change is meant, run ${HOW} so the diff shows it`);
  return bad;
}
