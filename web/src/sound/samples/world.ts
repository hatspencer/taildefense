// The base, the pickups, the field and the weather, recorded.
// CC0 recordings (see CREDITS-sfx.md) for the recipes of ../bank.ts, cut and levelled to
// each recipe's loudest 50 ms. 'over' layers them on the recipe's synthesized tail;
// 'replace' plays them instead of it.
// The loops (rain, wind, fire, crickets, rotor) are crossfaded into their own start. MP3
// pads the start with the encoder's delay (1105 samples, LAME header written): a decoder
// that does not trim it leaves a gap each time round, so check, or skip that much.
import { registerSamples } from '../samples';
import hammer0 from './world/hammer_0.mp3';
import hammer1 from './world/hammer_1.mp3';
import hammer2 from './world/hammer_2.mp3';
import hammer3 from './world/hammer_3.mp3';
import hammer4 from './world/hammer_4.mp3';
import upgrade0 from './world/upgrade_0.mp3';
import upgrade1 from './world/upgrade_1.mp3';
import upgrade2 from './world/upgrade_2.mp3';
import crumble0 from './world/crumble_0.mp3';
import crumble1 from './world/crumble_1.mp3';
import crumble2 from './world/crumble_2.mp3';
import crateLand0 from './world/crateLand_0.mp3';
import crateLand1 from './world/crateLand_1.mp3';
import crateLand2 from './world/crateLand_2.mp3';
import coins0 from './world/coins_0.mp3';
import coins1 from './world/coins_1.mp3';
import coins2 from './world/coins_2.mp3';
import coins3 from './world/coins_3.mp3';
import coins4 from './world/coins_4.mp3';
import coins5 from './world/coins_5.mp3';
import lootFound0 from './world/lootFound_0.mp3';
import lootFound1 from './world/lootFound_1.mp3';
import lootFound2 from './world/lootFound_2.mp3';
import lootFound3 from './world/lootFound_3.mp3';
import lootGold0 from './world/lootGold_0.mp3';
import lootGold1 from './world/lootGold_1.mp3';
import lootGold2 from './world/lootGold_2.mp3';
import lootGold3 from './world/lootGold_3.mp3';
import lootGold4 from './world/lootGold_4.mp3';
import lootGold5 from './world/lootGold_5.mp3';
import lootGun0 from './world/lootGun_0.mp3';
import lootGun1 from './world/lootGun_1.mp3';
import lootGun2 from './world/lootGun_2.mp3';
import lootGun3 from './world/lootGun_3.mp3';
import lootGun4 from './world/lootGun_4.mp3';
import lootParts0 from './world/lootParts_0.mp3';
import lootParts1 from './world/lootParts_1.mp3';
import lootParts2 from './world/lootParts_2.mp3';
import lootParts3 from './world/lootParts_3.mp3';
import lootParts4 from './world/lootParts_4.mp3';
import lootParts5 from './world/lootParts_5.mp3';
import lootMed0 from './world/lootMed_0.mp3';
import lootMed1 from './world/lootMed_1.mp3';
import lootMed2 from './world/lootMed_2.mp3';
import lootMed3 from './world/lootMed_3.mp3';
import lootMed4 from './world/lootMed_4.mp3';
import lootCrate0 from './world/lootCrate_0.mp3';
import lootCrate1 from './world/lootCrate_1.mp3';
import lootCrate2 from './world/lootCrate_2.mp3';
import lootCrate3 from './world/lootCrate_3.mp3';
import jackpot0 from './world/jackpot_0.mp3';
import jackpot1 from './world/jackpot_1.mp3';
import medkit0 from './world/medkit_0.mp3';
import medkit1 from './world/medkit_1.mp3';
import medkit2 from './world/medkit_2.mp3';
import step0 from './world/step_0.mp3';
import step1 from './world/step_1.mp3';
import step2 from './world/step_2.mp3';
import step3 from './world/step_3.mp3';
import step4 from './world/step_4.mp3';
import step5 from './world/step_5.mp3';
import frost0 from './world/frost_0.mp3';
import frost1 from './world/frost_1.mp3';
import frost2 from './world/frost_2.mp3';
import ignite0 from './world/ignite_0.mp3';
import sizzle0 from './world/sizzle_0.mp3';
import sizzle1 from './world/sizzle_1.mp3';
import dash0 from './world/dash_0.mp3';
import dash1 from './world/dash_1.mp3';
import dash2 from './world/dash_2.mp3';
import warHorn0 from './world/warHorn_0.mp3';
import warHorn1 from './world/warHorn_1.mp3';
import warHornBoss0 from './world/warHornBoss_0.mp3';
import bell0 from './world/bell_0.mp3';
import bell1 from './world/bell_1.mp3';
import jets0 from './world/jets_0.mp3';
import thunder0 from './world/thunder_0.mp3';
import thunder1 from './world/thunder_1.mp3';
import thunder2 from './world/thunder_2.mp3';
import thunder3 from './world/thunder_3.mp3';
import rain0 from './world/rain_0.mp3';
import wind0 from './world/wind_0.mp3';
import fire0 from './world/fire_0.mp3';
import crickets0 from './world/crickets_0.mp3';
import rotor0 from './world/rotor_0.mp3';

// Building: hammer blows on wood.
registerSamples('hammer', { files: [hammer0, hammer1, hammer2, hammer3, hammer4], gain: 1, mode: 'replace', jitter: 0.05 });
// An upgrade: a power tool run up under the recipe's impact gun.
registerSamples('upgrade', { files: [upgrade0, upgrade1, upgrade2], gain: 0.6, mode: 'over', jitter: 0.04 });
// A building destroyed: wood breaking.
registerSamples('crumble', { files: [crumble0, crumble1, crumble2], gain: 0.8, mode: 'over', jitter: 0.05 });
// A supply crate landing: heavy wood.
registerSamples('crateLand', { files: [crateLand0, crateLand1, crateLand2], gain: 0.8, mode: 'over', jitter: 0.04 });
// Paying: coins handled, dropped, and counted out on a desk and a table, the brightest
// dulled.
registerSamples('coins', { files: [coins0, coins1, coins2, coins3, coins4, coins5], gain: 1, mode: 'replace', jitter: 0.05 });
// A find: a bag unzipped, dug through and zipped shut.
registerSamples('lootFound', { files: [lootFound0, lootFound1, lootFound2, lootFound3], gain: 1, mode: 'replace', jitter: 0.03 });
// What a find held (../finds.ts), the same close, dry hands as the bag: gold a coin pouch
// handled and shaken, a purse of change, coins bounced in a pocket after the bag; a gun a bolt
// worked, a pistol picked up off a table and racked, a slide racked after the bag; parts a
// toolbox rummaged, nuts and bolts dropped in a can, a spanner set down; a medical kit a
// pouch unzipped or velcro torn open and pills rattled; a supply crate a crowbar prying
// squeaking boards or drawing nails, then a plank or the lid dropped.
registerSamples('lootGold', { files: [lootGold0, lootGold1, lootGold2, lootGold3, lootGold4, lootGold5], gain: 1, mode: 'replace', jitter: 0.05 });
registerSamples('lootGun', { files: [lootGun0, lootGun1, lootGun2, lootGun3, lootGun4], gain: 1, mode: 'replace', jitter: 0.03 });
registerSamples('lootParts', { files: [lootParts0, lootParts1, lootParts2, lootParts3, lootParts4, lootParts5], gain: 1, mode: 'replace', jitter: 0.05 });
registerSamples('lootMed', { files: [lootMed0, lootMed1, lootMed2, lootMed3, lootMed4], gain: 1, mode: 'replace', jitter: 0.04 });
registerSamples('lootCrate', { files: [lootCrate0, lootCrate1, lootCrate2, lootCrate3], gain: 1, mode: 'replace', jitter: 0.03 });
// A jackpot: a bag unzipped and a heap of coins poured out onto a table.
registerSamples('jackpot', { files: [jackpot0, jackpot1], gain: 1, mode: 'replace', jitter: 0.02 });
// A medkit: cloth and a belt.
registerSamples('medkit', { files: [medkit0, medkit1, medkit2], gain: 1, mode: 'replace', jitter: 0.04 });
// A survivor's footstep: boots on gritty gravel.
registerSamples('step', { files: [step0, step1, step2, step3, step4, step5], gain: 1, mode: 'replace', jitter: 0.08 });
// A frost blast: ice spells.
registerSamples('frost', { files: [frost0, frost1, frost2], gain: 0.7, mode: 'over', jitter: 0.04 });
// Fire catching: a fire whoosh.
registerSamples('ignite', { files: [ignite0], gain: 0.7, mode: 'over', jitter: 0.04 });
// Burning: acid sizzle.
registerSamples('sizzle', { files: [sizzle0, sizzle1], gain: 0.7, mode: 'over', jitter: 0.04 });
// A dash: a shoe pushing off and skidding.
registerSamples('dash', { files: [dash0, dash1, dash2], gain: 1, mode: 'replace', jitter: 0.06 });
// The dead's war horn as a wave comes: a ram's horn, slowed; a boss wave's slowed further.
registerSamples('warHorn', { files: [warHorn0, warHorn1], gain: 1, mode: 'replace', jitter: 0.02 });
registerSamples('warHornBoss', { files: [warHornBoss0], gain: 1, mode: 'replace' });
// The bell: a tolling bell and a church bell.
registerSamples('bell', { files: [bell0, bell1], gain: 1, mode: 'replace', jitter: 0.02 });
// The jets of an airstrike: a recorded flyby.
registerSamples('jets', { files: [jets0], gain: 0.7, mode: 'over', jitter: 0.02 });
// Lightning: thunder claps rolling away.
registerSamples('thunder', { files: [thunder0, thunder1, thunder2, thunder3], gain: 1, mode: 'replace', jitter: 0.05 });
// Loop: heavy rain (crossfaded into its own start). The weather's loops play in the game, not
// only the lab: ../synth.ts loop takes them.
registerSamples('rain', { files: [rain0], gain: 1, mode: 'replace' });
// Loop: winter wind, darker than the recipe and so lifted to its loudness.
registerSamples('wind', { files: [wind0], gain: 1.3, mode: 'replace' });
// Loop: a fire crackling.
registerSamples('fire', { files: [fire0], gain: 1, mode: 'replace' });
// Loop: crickets at night.
registerSamples('crickets', { files: [crickets0], gain: 0.7, mode: 'replace' });
// Loop: a helicopter's rotor under the recipe's Huey.
registerSamples('rotor', { files: [rotor0], gain: 0.7, mode: 'over' });
