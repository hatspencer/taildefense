// HANDS' bench scenes (build spec 3.10). Created by F2, owned by HANDS. hands-presets plays the
// hand shapes today's moves use, one after another: open at rest, the pistol's grip and the
// cupped off hand, a fore-end, the grenade, the taunt's finger. Then it lines up every finger
// preset on the off hand (handRig.ts PRESETS), held out by the taunt stopped
// at its middle, the pistol kept in the other.
import * as P from '../../../protocol';
import { PRESETS, type PresetName, benchPose, benchWrist } from '../handRig';
import { type NamedScene, type Phase, fire, phased, scene, taunt } from './script';

const D = Math.PI / 180;
const WRIST: [string, number, number][] = [['flex60', 60, 0], ['ext60', -60, 0], ['radial25', 0, 25], ['ulnar60', 0, -60], ['flex60-ulnar60', 60, -60], ['ext60-radial25', -60, 25]];
// The taunt held at its middle: the off arm out in front, still, for each preset.
const HOLD = 0.8;
const lineUp: Phase[] = (Object.keys(PRESETS) as PresetName[]).map((n) => ({
  name: `preset ${n}`, secs: 0.8, set: (p) => { benchWrist(0, 0); p.emote = P.Emote.Taunt; p.emoteLeft = HOLD; benchPose(PRESETS[n]); },
}));

export const scenes: NamedScene[] = [
  phased('hands-presets', 'hands', { weapon: 0 }, ['report'], [
    { name: 'open', secs: 1, set: () => benchPose(null) },
    { name: 'grip and cup', secs: 1, set: (p, t) => { benchPose(null); fire(p, t); } },
    { name: 'wide', secs: 1, set: (p) => { p.cur = P.RIFLE; p.owned |= 1 << P.RIFLE; p.flags |= P.PF_FIRING; } },
    { name: 'ball', secs: 0.6, set: (p, t) => { p.abCool[1] = t > 0.05 ? 8 - t : 0; } },
    { name: 'finger', secs: 1.6, set: taunt },
    ...lineUp,
  ]),
  // Each preset alone, held as long as the scene runs: hands-p-fist and so on.
  ...(Object.keys(PRESETS) as PresetName[]).map((n) => scene(`hands-p-${n}`, 'hands', { weapon: 0 }, 2, ['report'], (p) => {
    p.emote = P.Emote.Taunt; p.emoteLeft = HOLD; benchWrist(0, 0); benchPose(PRESETS[n]);
  })),
  // The cuff's sweep: the held-out fist's wrist bent as far as the arm's solver bends one
  // (flex and extend 60 degrees, towards the thumb 25, the little finger 60), and two at once.
  ...WRIST.map(([n, f, r]) => scene(`hands-wrist-${n}`, 'hands', { weapon: 0 }, 2, ['report'], (p) => {
    p.emote = P.Emote.Taunt; p.emoteLeft = HOLD; benchWrist(f * D, r * D); benchPose(PRESETS.fist);
  })),
  // Each of look.ts's ten outfits on a rifle, a middle skin: hands-arch-0 to hands-arch-9.
  ...Array.from({ length: 10 }, (_, a) => scene(`hands-arch-${a}`, 'hands', { weapon: P.RIFLE, look: a | (4 << 4) | (1 << 20) }, 1.2, ['report'],
    (p, t) => { benchWrist(0, 0); if (t < 0.05) p.flags |= P.PF_FIRING; })),
  // Bare hands at the darkest and the lightest skin (the office worker, sleeves rolled, on a
  // rifle): hands-skin-0 and hands-skin-7.
  ...[0, 7].map((k) => scene(`hands-skin-${k}`, 'hands', { weapon: P.RIFLE, look: 9 | (k << 4) | (1 << 20) }, 1.2, ['report'],
    (p, t) => { benchWrist(0, 0); if (t < 0.05) p.flags |= P.PF_FIRING; })),
];
