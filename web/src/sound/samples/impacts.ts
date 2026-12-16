// Blows landing, kills, and survivors' voices, recorded.
// CC0 recordings (see CREDITS-sfx.md) for the recipes of ../bank.ts, cut and levelled to
// each recipe's loudest 50 ms. 'over' layers them on the recipe's synthesized tail;
// 'replace' plays them instead of it.
import { registerSamples } from '../samples';
import strike0 from './impacts/strike_0.mp3';
import strike1 from './impacts/strike_1.mp3';
import strike2 from './impacts/strike_2.mp3';
import strike3 from './impacts/strike_3.mp3';
import strike4 from './impacts/strike_4.mp3';
import strike5 from './impacts/strike_5.mp3';
import strike6 from './impacts/strike_6.mp3';
import strikeBig0 from './impacts/strikeBig_0.mp3';
import strikeBig1 from './impacts/strikeBig_1.mp3';
import strikeBig2 from './impacts/strikeBig_2.mp3';
import strikeBig3 from './impacts/strikeBig_3.mp3';
import strikeBig4 from './impacts/strikeBig_4.mp3';
import kill0 from './impacts/kill_0.mp3';
import kill1 from './impacts/kill_1.mp3';
import kill2 from './impacts/kill_2.mp3';
import kill3 from './impacts/kill_3.mp3';
import shoutM0 from './impacts/shout_m_0.mp3';
import shoutM1 from './impacts/shout_m_1.mp3';
import shoutM2 from './impacts/shout_m_2.mp3';
import shoutM3 from './impacts/shout_m_3.mp3';
import shoutM4 from './impacts/shout_m_4.mp3';
import shoutM5 from './impacts/shout_m_5.mp3';
import shoutM6 from './impacts/shout_m_6.mp3';
import shoutM7 from './impacts/shout_m_7.mp3';
import shoutM8 from './impacts/shout_m_8.mp3';
import shoutM9 from './impacts/shout_m_9.mp3';
import shoutM10 from './impacts/shout_m_10.mp3';
import shoutM11 from './impacts/shout_m_11.mp3';
import shoutM12 from './impacts/shout_m_12.mp3';
import shoutM13 from './impacts/shout_m_13.mp3';
import shoutM14 from './impacts/shout_m_14.mp3';
import shoutF0 from './impacts/shout_f_0.mp3';
import shoutF1 from './impacts/shout_f_1.mp3';
import shoutF2 from './impacts/shout_f_2.mp3';
import shoutF3 from './impacts/shout_f_3.mp3';
import shoutF4 from './impacts/shout_f_4.mp3';
import shoutF5 from './impacts/shout_f_5.mp3';
import shoutF6 from './impacts/shout_f_6.mp3';
import shoutF7 from './impacts/shout_f_7.mp3';
import shoutF8 from './impacts/shout_f_8.mp3';
import shoutF9 from './impacts/shout_f_9.mp3';
import shoutF10 from './impacts/shout_f_10.mp3';
import shoutF11 from './impacts/shout_f_11.mp3';
import shoutF12 from './impacts/shout_f_12.mp3';
import shoutF13 from './impacts/shout_f_13.mp3';
import shoutF14 from './impacts/shout_f_14.mp3';
import revivedM0 from './impacts/revived_m_0.mp3';
import revivedM1 from './impacts/revived_m_1.mp3';
import revivedM2 from './impacts/revived_m_2.mp3';
import revivedF0 from './impacts/revived_f_0.mp3';
import revivedF1 from './impacts/revived_f_1.mp3';
import hurtM0 from './impacts/hurt_m_0.mp3';
import hurtM1 from './impacts/hurt_m_1.mp3';
import hurtM2 from './impacts/hurt_m_2.mp3';
import hurtM3 from './impacts/hurt_m_3.mp3';
import hurtM4 from './impacts/hurt_m_4.mp3';
import hurtF0 from './impacts/hurt_f_0.mp3';
import hurtF1 from './impacts/hurt_f_1.mp3';
import hurtF2 from './impacts/hurt_f_2.mp3';
import downM0 from './impacts/down_m_0.mp3';
import downM1 from './impacts/down_m_1.mp3';
import downF0 from './impacts/down_f_0.mp3';
import downF1 from './impacts/down_f_1.mp3';
import downF2 from './impacts/down_f_2.mp3';

// A creep's blow landing: punches.
registerSamples('strike', { files: [strike0, strike1, strike2, strike3, strike4, strike5, strike6], gain: 0.8, mode: 'over', jitter: 0.06 });
// A big one's blow: heavy punches, slowed.
registerSamples('strikeBig', { files: [strikeBig0, strikeBig1, strikeBig2, strikeBig3, strikeBig4], gain: 0.85, mode: 'over', jitter: 0.05 });
// Your shot killing something: a soft knock (no jitter: the game raises its pitch with a streak).
registerSamples('kill', { files: [kill0, kill1, kill2, kill3], gain: 0.6, mode: 'over' });
// A survivor's taunt, spoken (Piper TTS, see CREDITS-sfx.md), a man's or a woman's: take 0
// "Fuck you!", 1 "I like turtles!", 2 "What is your name?", 3 "'Cause I'm a creep, I'm a
// weirdo..." (sung), 4 "Star Warz is overrated!", 5 "Brother, eww!", 6 "Stop right there, criminal
// scum!", 7 "I declare bankruptcy!", 8 "Put that cookie down!", 9 "It's Britney, bitch!",
// 10 "Merry Christmas, you filthy animal!", 11 "English, motherfucker, do you speak it?",
// 12 "Back to the lobby, Bobby!", 13 "Loot or shoot, that is the question.",
// 14 "Boom, headshot!";
// taunt.ts says which (TAUNT_LINES counts them).
registerSamples('shout_m', { files: [shoutM0, shoutM1, shoutM2, shoutM3, shoutM4, shoutM5, shoutM6, shoutM7, shoutM8, shoutM9, shoutM10, shoutM11, shoutM12, shoutM13, shoutM14], gain: 1, mode: 'replace', jitter: 0.04 });
registerSamples('shout_f', { files: [shoutF0, shoutF1, shoutF2, shoutF3, shoutF4, shoutF5, shoutF6, shoutF7, shoutF8, shoutF9, shoutF10, shoutF11, shoutF12, shoutF13, shoutF14], gain: 1, mode: 'replace', jitter: 0.04 });
// A survivor back up: a gasp for air.
registerSamples('revived_m', { files: [revivedM0, revivedM1, revivedM2], gain: 1, mode: 'replace', jitter: 0.03 });
registerSamples('revived_f', { files: [revivedF0, revivedF1], gain: 1, mode: 'replace', jitter: 0.03 });
// A survivor hit.
registerSamples('hurt_m', { files: [hurtM0, hurtM1, hurtM2, hurtM3, hurtM4], gain: 1, mode: 'replace', jitter: 0.04 });
registerSamples('hurt_f', { files: [hurtF0, hurtF1, hurtF2], gain: 1, mode: 'replace', jitter: 0.04 });
// A survivor going down.
registerSamples('down_m', { files: [downM0, downM1], gain: 1, mode: 'replace', jitter: 0.03 });
registerSamples('down_f', { files: [downF0, downF1, downF2], gain: 1, mode: 'replace', jitter: 0.03 });
