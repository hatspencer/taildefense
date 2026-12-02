// The demo and the lab, bundled apart as demo.js: main.ts loads it only for #demo and #lab, so
// a real game never downloads it. The debug hooks (window.tdDebug: triangle counts, feet on
// the ground) come with it, for tools/shot.py.
import { DemoHost } from './demo/host';
import { siteView } from './demo/places';
import { installDebug } from './debug';
import { Lab } from './lab';
import { SoundLab } from './soundlab';

const tdDemo = { DemoHost, Lab, SoundLab, siteView };
export type TdDemo = typeof tdDemo;
(window as unknown as { tdDemo: TdDemo }).tdDemo = tdDemo;
installDebug();
