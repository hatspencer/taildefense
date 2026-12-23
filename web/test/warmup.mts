// The shader warm-up's batches (src/scene/warmup.ts): each draws its own few objects and
// nothing else, and the scene is as the game left it whenever the game may draw: between two
// batches, after a stop and after an error. Run by `npm run check`.
import { warmBatches, type Part } from '../src/scene/warmup.ts';

let bad = 0;
function want(what: string, got: unknown, wanted: unknown): void {
  if (got !== wanted) { console.error(`warmup: ${what}: ${got}, want ${wanted}`); bad++; }
}

// A scene of n objects, every third hidden and every fourth never culled to start with. Every
// second one is drawn for its kind.
function scene(n: number) {
  const parts: Part[] = Array.from({ length: n }, (_, i) => ({ visible: i % 3 !== 0, frustumCulled: i % 4 !== 0 }));
  return { parts, reps: parts.filter((_, i) => i % 2 === 0) };
}
const state = (parts: Part[]) => parts.map((o) => `${o.visible ? 'v' : '-'}${o.frustumCulled ? 'c' : '-'}`).join(' ');
// How many objects are not as they were.
const moved = (parts: Part[], was: string) => { const w = was.split(' '); return state(parts).split(' ').filter((s, i) => s !== w[i]).length; };
const tick = () => new Promise<void>((ok) => { setTimeout(ok, 0); });
// Fails rather than hangs when the batches do not end.
const ends = (p: Promise<void>) => Promise.race([p.then(() => 'ended', (e: Error) => e.message), new Promise((ok) => { setTimeout(ok, 500, 'still running'); })]);

{
  const { parts, reps } = scene(200), was = state(parts), seen: Part[] = [];
  let stray = 0, culled = 0, most = 0, off = 0, frames = 0, told = 0;
  want('a whole warm-up', await ends(warmBatches({
    parts, reps, busy: () => false,
    draw: () => {
      const shown = parts.filter((o) => o.visible);
      stray += shown.filter((o) => !reps.includes(o)).length;
      culled += shown.filter((o) => o.frustumCulled).length;
      most = Math.max(most, shown.length);
      seen.push(...shown);
    },
    frame: () => { frames++; if (moved(parts, was)) off++; return tick(); },
    onDrawn: (n) => { told = n; },
  })), 'ended');
  want('objects drawn that no batch asked for', stray, 0);
  want('objects drawn that culling could drop', culled, 0);
  want('each kind drawn once', seen.length === reps.length && new Set(seen).size === reps.length, true);
  want('at most 32 objects a batch', most <= 32, true);
  want('more than one batch', frames > 1, true);
  want('the last count covers every kind', told >= reps.length, true);
  want('frames between batches with the scene not as it was', off, 0);
  want('objects hidden or shown after a whole warm-up', moved(parts, was), 0);
}
{
  // The game goes on between batches: what it shows or hides meanwhile holds.
  const { parts, reps } = scene(40);
  let was = '';
  want('a warm-up under a running game', await ends(warmBatches({
    parts, reps, busy: () => false, draw: () => {},
    frame: () => { if (!was) { parts[0].visible = true; parts[1].visible = false; was = state(parts); } return tick(); },
  })), 'ended');
  want('objects not as the game left them meanwhile', moved(parts, was), 0);
}
{
  // The compiles hang, as in a tab put in the background, until the page gives up waiting.
  const { parts, reps } = scene(200), was = state(parts), stop = new AbortController();
  let draws = 0, frames = 0, atStop = -1;
  want('a hung warm-up told to stop', await ends(warmBatches({
    parts, reps, signal: stop.signal,
    busy: () => draws >= 2,
    draw: () => { draws++; },
    frame: () => { if (++frames === 6) { stop.abort(); atStop = moved(parts, was); } return tick(); },
  })), 'ended');
  want('objects hidden or shown as it is told to stop', atStop, 0);
  want('objects hidden or shown after the stop', moved(parts, was), 0);
  want('batches drawn', draws, 2);
}
{
  // Stopped with compiles still moving: not one batch more.
  const { parts, reps } = scene(200), was = state(parts), stop = new AbortController();
  let draws = 0;
  want('a slow warm-up told to stop', await ends(warmBatches({
    parts, reps, signal: stop.signal, busy: () => false, draw: () => { draws++; },
    frame: () => { stop.abort(); return tick(); },
  })), 'ended');
  want('batches drawn before the stop', draws, 1);
  want('objects hidden or shown after the stop between batches', moved(parts, was), 0);
}
{
  const { parts, reps } = scene(200), was = state(parts);
  let draws = 0;
  want('a draw that throws', await ends(warmBatches({
    parts, reps, busy: () => false, frame: tick,
    draw: () => { if (++draws === 2) throw new Error('no shader'); },
  })), 'no shader');
  want('objects hidden or shown after an error', moved(parts, was), 0);
}

if (bad) process.exit(1);
console.log('warmup: ok');
process.exit(0);
