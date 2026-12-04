// The HUD: radio, sirens, alarms, recorded. (The countdown's alarm iron is the bank's own.)
// CC0 recordings (see CREDITS-sfx.md) for the recipes of ../bank.ts, cut and levelled to
// each recipe's loudest 50 ms. 'over' layers them on the recipe's synthesized tail;
// 'replace' plays them instead of it.
import { registerSamples } from '../samples';
import ultReady0 from './ui/ultReady_0.mp3';
import ultReady1 from './ui/ultReady_1.mp3';
import error0 from './ui/error_0.mp3';
import error1 from './ui/error_1.mp3';
import tinnitus0 from './ui/tinnitus_0.mp3';
import heart0 from './ui/heart_0.mp3';
import klaxon0 from './ui/klaxon_0.mp3';
import klaxon1 from './ui/klaxon_1.mp3';
import radio0 from './ui/radio_0.mp3';
import radio1 from './ui/radio_1.mp3';
import radio2 from './ui/radio_2.mp3';
import radio3 from './ui/radio_3.mp3';
import sirenWave0 from './ui/sirenWave_0.mp3';
import sirenWave1 from './ui/sirenWave_1.mp3';
import sirenWave2 from './ui/sirenWave_2.mp3';
import sirenWave3 from './ui/sirenWave_3.mp3';
import sirenBoss0 from './ui/sirenBoss_0.mp3';
import sirenClear0 from './ui/sirenClear_0.mp3';
import sirenOver0 from './ui/sirenOver_0.mp3';

// The ultimate charged: a Zippo flicked open and struck.
registerSamples('ultReady', { files: [ultReady0, ultReady1], gain: 1, mode: 'replace' });
// The air-raid sirens: a wave's call, a boss wave's slowed rising tone, the all clear's fall,
// and the end's long wind-down. A wave starts with a town loudspeaker over a held siren, one of
// four picked at random: Prague's recorded siren test (Czech), and three made (Piper, a PA
// chain, the bank's siren under it): a woman in English, a slower man in English, a man in
// German.
registerSamples('sirenWave', { files: [sirenWave0, sirenWave1, sirenWave2, sirenWave3], gain: 1, mode: 'replace' });
registerSamples('sirenBoss', { files: [sirenBoss0], gain: 1, mode: 'replace' });
registerSamples('sirenClear', { files: [sirenClear0], gain: 1, mode: 'replace' });
registerSamples('sirenOver', { files: [sirenOver0], gain: 1, mode: 'replace' });
// A refused order: an error blip over the recipe.
registerSamples('radio_error', { files: [error0, error1], gain: 0.6, mode: 'over' });
// Ears ringing after a slam: a recorded ringing, reversed so it dies away.
registerSamples('tinnitus', { files: [tinnitus0], gain: 0.6, mode: 'over' });
// A heartbeat, nearly down.
registerSamples('heart', { files: [heart0], gain: 1, mode: 'replace' });
// The generator's alarm: a klaxon and a factory buzzer.
registerSamples('klaxon', { files: [klaxon0, klaxon1], gain: 0.6, mode: 'over' });
// The walkie-talkie: a squelch, a roger beep and static under each of the recipe's tones.
for (const name of ['radio_chat', 'radio_here', 'radio_danger', 'radio_loot', 'radio_defend', 'radio_good', 'radio_bad']) {
  registerSamples(name, { files: [radio0, radio1, radio2, radio3], gain: 0.45, mode: 'over', jitter: 0.03 });
}
