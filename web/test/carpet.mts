// Replays internal/game/carpet_fixture_test.go's carpet bombing runs (carpet-fixture.json, cast
// with the host's own code) through the page's port in src/carpetline.ts: the line drawn before
// the cast is the line bombed. Run by `npm run check` with Node's own TypeScript type stripping.
import { readFileSync } from 'node:fs';
import { CARPET_DELAY, carpetLine } from '../src/carpetline.ts';

const fx = JSON.parse(readFileSync(new URL('./carpet-fixture.json', import.meta.url), 'utf8')) as {
  blasts: number; length: number; near: number; range: number; w: number; h: number;
  cases: { x: number; y: number; aim: number; tx: number; ty: number; out: [number, number][] }[];
};
let failed = 0;
fx.cases.forEach((c, i) => {
  const got = carpetLine(fx, fx.range, c.x, c.y, c.aim, c.tx, c.ty, fx.w, fx.h);
  if (got.length !== c.out.length || got.some(([x, y], k) => Math.hypot(x - c.out[k][0], y - c.out[k][1]) > 1e-3)) {
    failed++;
    console.error(`case ${i}: port ${JSON.stringify(got)}, host ${JSON.stringify(c.out)}`);
  }
});
// The delay the armory tells is the host's.
const delay = /strikeDelay\s*=\s*([\d.]+)/.exec(readFileSync(new URL('../../internal/game/carpet.go', import.meta.url), 'utf8'))?.[1];
if (Number(delay) !== CARPET_DELAY) { failed++; console.error(`the armory says ${CARPET_DELAY} s to the first blast, the host waits ${delay}`); }
console.log(`carpet: ${fx.cases.length - failed} of ${fx.cases.length} runs as the host bombs them`);
if (failed || !fx.cases.length) process.exit(1);
