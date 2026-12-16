// What a find sounds like (src/sound/finds.ts), read off the notes the host announces finds
// with (internal/game/loot.go and the places' searches): each kind of find its own sound, the
// most telling thing in it first, notes that are no find skipped, a chat line never read.
// Run by `npm run check`.
import { findSound, findSounds, findTiers } from '../src/sound/finds.ts';

let bad = 0;
const GUNS = ['Pistol', 'Shotgun', 'SMG', 'Rifle', 'Minigun', 'Rocket launcher', 'Crowbar', 'Railgun', 'Katana', 'Greatsword'];
function want(text: string, sound: string | null, level = 1): void {
  const got = findSound(text, level, GUNS);
  if (got !== sound) { console.error(`finds: "${text}" is ${JSON.stringify(got)}, want ${JSON.stringify(sound)}`); bad++; }
}

want('ann found 14 gold in a ruined house', 'lootGold', 0);
want('ann found 412 gold in a armoured cash van  ·  rare', 'lootGold');
want('ann found a Shotgun in a police cruiser', 'lootGun');
want('ann found an SMG with fire rate 2 in a army truck  ·  rare', 'lootGun');
want('ann found a second pistol: dual pistols in a car wreck', 'lootGun');
want('ann found Shotgun parts (damage → 2) in a pickup truck', 'lootParts', 0);
want('ann found armor (→ 1) in a fire engine, and a medkit', 'lootParts');
want('ann found a dash manual (→ 2) in a camper van  ·  rare', 'lootParts');
want('ann found 80 gold in a ambulance, and patched up with its kit, and a medkit', 'lootMed', 0);
want('ann found 60 gold in a fire engine, and a medkit', 'lootMed', 0);
want('ann found a Rocket launcher in a lair  ·  jackpot', 'jackpot');
want('ann found 712 gold (and 96 for everyone else) in a army truck  ·  jackpot', 'jackpot');
want("ann took what lay on the shrine's altar: a Katana and 300 gold  ·  legendary", 'jackpot');
want("ann emptied the military base's armoury: a Rocket launcher, a Minigun with damage 2, Pistol parts (damage → 2), a medkit  ·  jackpot", 'jackpot');
want('bo raided an overrun outpost: a Rifle, 200 gold, boots (→ 1)  ·  rare', 'lootGun');
want('bo raided an overrun outpost: 310 gold, boots (→ 1), 180 gold  ·  rare', 'lootParts');
want("bo got into the crashed plane's hold: 320 gold, 200 gold", 'lootGold');
want('bo cleaned out the gas station: a Minigun with handling 2 and 150 gold', 'lootGun');
want("bo robbed the cemetery's crypt: 400 gold and SMG parts (special → 3)  ·  rare", 'lootParts');
want('bo turned out the radio bunker: armor (→ 2) and 160 gold  ·  rare', 'lootParts');
want('bo opened the supply crate: +250 gold and full medkits for everyone, and a Shotgun', 'lootCrate');
want('the supply crate is down by the church  ·  stand by it to open it', '');
// Not finds.
want('bo woke a nest in a school bus', null, 2);
want('supply drop inbound: a Huey is bringing a crate in, by the farm', null);
want('the helipad is found, by the base  ·  the evac Huey lands there after wave 20', null);
want('bo: i found a Shotgun in a police cruiser', null, 3);
want('3 searched places out there have something in them again', null, 0);
// A name with a gun in it is not a gun found.
want('Rifle Rick found 30 gold in a car wreck', 'lootGold', 0);

// A frame's notes, in order, one sound for each find among them.
const got = findSounds([
  { level: 2, text: 'bo woke a nest in a school bus' },
  { level: 1, text: 'bo found a Shotgun and 40 gold in a school bus' },
  { level: 3, text: 'ann: nice' },
  { level: 0, text: 'ann found 20 gold in a ruined house' },
], GUNS);
if (got.join() !== 'lootGun,lootGold') { console.error(`finds: a frame's notes are ${got.join()}`); bad++; }

// How good each find was, for its reveal: in the same order, the crate's landing no find.
const tiers = findTiers([
  { level: 0, text: 'ann found 20 gold in a ruined house' },
  { level: 1, text: 'bo found a Shotgun and 40 gold in a school bus' },
  { level: 2, text: 'bo woke a nest in a school bus' },
  { level: 1, text: 'ann found 412 gold in a armoured cash van  ·  rare' },
  { level: 0, text: 'the supply crate is down by the old mill' },
  { level: 1, text: 'ann found a Rocket launcher in a lair  ·  jackpot' },
  { level: 3, text: 'ann: jackpot' },
  { level: 1, text: "ann took what lay on the shrine's altar: a Katana and 300 gold  ·  legendary" },
]);
if (tiers.join() !== '0,1,2,-1,3,3') { console.error(`finds: a frame's tiers are ${tiers.join()}`); bad++; }

if (bad) process.exit(1);
console.log('finds: ok');
