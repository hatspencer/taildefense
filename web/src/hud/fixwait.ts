// Rebuild all's team-wide wait (World.FixWait), and the generator's repair wait after a hit
// (World.CoreFixWait): how the page says them, on its own so
// test/fixwait.mts can load it. No imports: Node runs the test on this file as it is.

// fixWaitSecs is the wait in whole seconds, rounded up as the host rounds it; 0 when ready.
export function fixWaitSecs(wait: number): number { return wait > 0 ? Math.ceil(wait - 1e-6) : 0; }

// fixRefusal is why Rebuild all cannot be pressed now, as the host would say it (World.FixAll),
// or null when the team's wait is over.
export function fixRefusal(wait: number): string | null {
  const s = fixWaitSecs(wait);
  return s > 0 ? `rebuild all is ready in ${s}s` : null;
}

// coreRefusal is why the generator cannot be repaired now, as the host would say it
// (World.OrderRepair), or null once its last hit is old enough (the frame's coreWait).
export function coreRefusal(wait: number): string | null {
  const s = fixWaitSecs(wait);
  return s > 0 ? `the generator is under attack: repair in ${s}s` : null;
}

// coreWaitTitle is the tip on the generator's Repair button while it waits.
export function coreWaitTitle(wait: number): string {
  return `The generator was hit: it can be repaired in ${fixWaitSecs(wait)}s if nothing hits it again`;
}

// fixWaitTitle is the tip on a Rebuild button while the team waits.
export function fixWaitTitle(wait: number): string {
  return `The team rebuilt recently: rebuild all is ready in ${fixWaitSecs(wait)}s`;
}

// fixClock is the wait as the top bar's rebuild section counts it down, minutes and seconds
// (0:42, 3:00).
export function fixClock(wait: number): string {
  const s = fixWaitSecs(wait);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// fixLeft is the wait now, counted down from the last frame's fixWait by the seconds since it
// came, as the bar's other clocks are. It only counts down: a draw stamped before the frame
// arrived (sinceFrame below 0) adds nothing, so a team that is ready stays ready.
export function fixLeft(fixWait: number, sinceFrame: number): number {
  return fixWait > 0 ? Math.max(0, fixWait - Math.max(0, sinceFrame)) : 0;
}
