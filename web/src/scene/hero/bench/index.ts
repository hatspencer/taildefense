// The bench scenes (build spec 2.6): scripts of a Player's fields over time, run the same by the
// lab (#lab=hb&scene=NAME), test/clip.mts, test/fluid.mts and test/hands.mts. One file a
// package, each owned by its package (build spec 3); this list is F2's and frozen:
//   today.ts   F1   today's motion as hands.mts played it (report)
//   port.ts    F2   the port's reference scenes, port-* (report)
//   loco.ts LOCO, guns.ts GUNS, reload.ts RELOAD, katana.ts KATANA, great.ts GREAT,
//   crowbar.ts CROWBAR, react.ts REACT, taunt.ts TAUNT, body.ts BODY, hands.ts HANDS,
//   grips.ts GRIPGEO, twist.ts TWIST.
// script.ts holds what scenes are written with (F2).
import { scenes as body } from './body';
import { scenes as crowbar } from './crowbar';
import { scenes as great } from './great';
import { scenes as grips } from './grips';
import { scenes as guns } from './guns';
import { scenes as hands } from './hands';
import { scenes as katana } from './katana';
import { scenes as katanas } from './katanas';
import { scenes as loco } from './loco';
import { scenes as port } from './port';
import { scenes as react } from './react';
import { scenes as reload } from './reload';
import type { NamedScene } from './script';
import { scenes as taunt } from './taunt';
import { scenes as today } from './today';
import { scenes as twist } from './twist';

export { BENCH_LOOK, benchFrame, type NamedScene } from './script';

// Every scene, today's first (the lab opens on the first).
export const SCENES: NamedScene[] = [...today, ...port, ...loco, ...guns, ...reload, ...katana, ...katanas, ...great, ...crowbar, ...react, ...taunt, ...body, ...hands, ...grips, ...twist];
export const sceneByName = (name: string): NamedScene | undefined => SCENES.find((s) => s.name === name);
