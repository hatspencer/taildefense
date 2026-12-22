// The moves (build spec 3) and the order each phase runs them in (types.ts Move). F2 fixes the
// list and the orders; a package changes only its own moves.
//
// Who owns which file: LOCO loco.ts; GUNS guns.ts; RELOAD reload.ts, switch.ts; KATANA
// katana.ts, katanas.ts; GREAT great.ts; CROWBAR crowbar.ts; REACT react.ts; TAUNT taunt.ts
// (the taunt and the throw). F2 blade.ts (frozen; copy it to change it).
import type { Move } from '../types';
import { crowbar } from './crowbar';
import { great } from './great';
import { gunHold, gunReady, recoil } from './guns';
import { katana } from './katana';
import { katanas } from './katanas';
import { loco } from './loco';
import { down, react } from './react';
import { reload } from './reload';
import { weaponSwitch } from './switch';
import { taunt, throwMove } from './taunt';

type AnyMove = Move<unknown>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const m = (...a: Move<any>[]) => a as AnyMove[];

// Every move, in the order their states are kept.
export const ALL = m(loco, react, down, gunHold, gunReady, recoil, reload, weaponSwitch, katana, katanas, great, crowbar, taunt, throwMove);
// prepare: a move after the ones whose cues it reads (the blades before recoil and gunReady,
// the throw before the taunt, the taunt before gunReady).
export const PREPARE = m(loco, react, katana, katanas, great, crowbar, gunHold, reload, throwMove, taunt, gunReady, recoil, weaponSwitch);
// update: by prio, lowest first, so a higher one blends what a lower one wrote.
export const UPDATE = [...ALL].sort((a, b) => a.prio - b.prio);
// weapon: the weapon's pose, then a pair's second put away for the taunt.
export const WEAPON = m(katana, katanas, great, crowbar, gunHold, reload, weaponSwitch, taunt, throwMove, react);
// hands: off the weapon in today's order (a blade's free hand, a gun's, the reload, the throw,
// held and kneeling, the taunt, down).
export const HANDS = m(katana, great, gunHold, crowbar, reload, weaponSwitch, throwMove, react, taunt, down);
