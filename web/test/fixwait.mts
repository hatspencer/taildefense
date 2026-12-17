// Rebuild all's team-wide wait as the page says it (src/hud/fixwait.ts): the seconds rounded
// up as the host rounds them, a refusal while it runs and none once it is over. Run by
// `npm run check`.
import { coreRefusal, coreWaitTitle, fixClock, fixLeft, fixRefusal, fixWaitSecs, fixWaitTitle } from '../src/hud/fixwait.ts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`fixwait: ${what}`); bad++; }
}

want('ready at 0', fixWaitSecs(0) === 0 && fixRefusal(0) === null);
want('ready below 0', fixWaitSecs(-1) === 0 && fixRefusal(-1) === null);
want(`a tenth left is a second: ${fixWaitSecs(0.1)}`, fixWaitSecs(0.1) === 1);
want(`42.5 is 43s: ${fixWaitSecs(42.5)}`, fixWaitSecs(42.5) === 43);
// The wire's tenths come in as float32-ish fractions: 42.0000001 is still 42.
want(`a whole number stays: ${fixWaitSecs(42 + 1e-9)}`, fixWaitSecs(42 + 1e-9) === 42);
want(`Hard's whole wait: ${fixWaitSecs(120)}`, fixWaitSecs(120) === 120);
want(`the refusal, as the host's: ${fixRefusal(41.2)}`, fixRefusal(41.2) === 'rebuild all is ready in 42s');
want(`the title names the wait: ${fixWaitTitle(9.9)}`, fixWaitTitle(9.9).endsWith('ready in 10s'));
// The top bar's clock, counted down between frames.
want(`0:42: ${fixClock(41.3)}`, fixClock(41.3) === '0:42');
want(`3:00: ${fixClock(180)}`, fixClock(180) === '3:00');
want(`1:05: ${fixClock(65)}`, fixClock(65) === '1:05');
want(`0:00 when ready: ${fixClock(0)}`, fixClock(0) === '0:00');
want(`half a second after a frame: ${fixLeft(10, 0.5)}`, fixLeft(10, 0.5) === 9.5);
want(`never below 0: ${fixLeft(0.2, 3)}`, fixLeft(0.2, 3) === 0);
// A draw whose clock reads a little before the frame came (a frame callback's timestamp)
// must not turn ready back into a countdown, nor lengthen one.
want(`ready stays ready a frame early: ${fixLeft(0, -0.016)}`, fixLeft(0, -0.016) === 0 && fixWaitSecs(fixLeft(0, -0.016)) === 0);
want(`a countdown does not grow a frame early: ${fixLeft(10, -0.5)}`, fixLeft(10, -0.5) === 10);
// The generator's repair wait after a hit, said as the host says it.
want('the generator is ready at 0', coreRefusal(0) === null);
want(`the generator's refusal, as the host's: ${coreRefusal(3.2)}`, coreRefusal(3.2) === 'the generator is under attack: repair in 4s');
want(`the generator's whole wait: ${coreRefusal(5)}`, coreRefusal(5) === 'the generator is under attack: repair in 5s');
want(`its title names the wait: ${coreWaitTitle(0.4)}`, coreWaitTitle(0.4).includes(' 1s '));

if (bad) process.exit(1);
console.log('fixwait: ok');
