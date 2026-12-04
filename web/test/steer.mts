// When a held WASD steer is sent (steerDue in src/predict.ts, used by src/input.ts): the
// direction is turned onto the map by the camera's yaw, so it changes on every drawn frame
// while the camera turns; the host keeps it only to a 256th of a turn, and a change smaller
// than that is no reason to send. Walking while orbiting the camera at 144 Hz must not send a
// steer each frame. Run by `npm run check`.
import { steerDue, steerTurns } from '../src/predict.ts';

let bad = 0;
const EVERY = 120;
// One second at 144 frames a second, the camera turning a quarter turn in it.
let lastRad = NaN, lastAt = 0, sent = 0, changed = 0, prevTurns = -1;
for (let i = 0; i < 144; i++) {
  const now = 1000 + i * (1000 / 144), rad = 0.3 + (Math.PI / 2) * (i / 144);
  if (steerDue(lastRad, lastAt, rad, now, EVERY)) { sent++; lastRad = rad; lastAt = now; }
  const t = steerTurns(rad);
  if (t !== prevTurns) { changed++; prevTurns = t; }
}
// A quarter turn is 64 of the host's steps: one send each, and nothing besides.
if (sent > changed + Math.ceil(1000 / EVERY)) { console.error(`steer: ${sent} sends in a second of turning, want at most ${changed} + ${Math.ceil(1000 / EVERY)}`); bad++; }
// The first press is sent at once; a held one, unchanged, again after EVERY.
if (!steerDue(NaN, 0, 1, 5, EVERY)) { console.error('steer: the first press is not sent'); bad++; }
if (steerDue(1, 0, 1, EVERY - 1, EVERY)) { console.error('steer: an unchanged steer is sent before EVERY'); bad++; }
if (!steerDue(1, 0, 1, EVERY + 1, EVERY)) { console.error('steer: an unchanged steer is not sent after EVERY'); bad++; }
// A turn of a whole step is sent at once.
if (!steerDue(1, 0, 1 + (2 * Math.PI) / 256, 5, EVERY)) { console.error('steer: a turn of one step is not sent'); bad++; }
if (bad) process.exit(1);
console.log(`steer: ${sent} sends in a second of turning the camera at 144 Hz, ${changed} of the host's steps`);
