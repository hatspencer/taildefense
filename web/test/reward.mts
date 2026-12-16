// The HUD's rewards (src/hud/reward.ts): which finds get the team's banner and who made them,
// the kill streak's count and fade, and the best wave kept per difficulty and game length.
// Run by `npm run check`.
import { bigFind, record, recordKey, Streak, STREAK_GAP } from '../src/hud/reward.ts';

let bad = 0;
function eq(what: string, got: unknown, want: unknown): void {
  if (JSON.stringify(got) !== JSON.stringify(want)) { console.error(`reward: ${what} is ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); bad++; }
}

const NAMES = ['ann', 'ann marie', 'bo'];
eq('a jackpot', bigFind('bo found a Rifle with damage 2 in a army truck  ·  jackpot', 1, NAMES), { rarity: 'jackpot', who: 'bo', what: 'found a Rifle with damage 2 in a army truck' });
eq('the longest name', bigFind('ann marie robbed the cemetery\'s crypt: 300 gold and a Katana  ·  legendary', 1, NAMES)?.who, 'ann marie');
eq('a rare', bigFind('ann found 412 gold in a armoured cash van  ·  rare', 1, NAMES)?.rarity, 'rare');
eq('a good find', bigFind('ann found 14 gold in a ruined house', 1, NAMES), null);
eq('a chat line', bigFind('ann: look  ·  jackpot', 3, NAMES), null);
eq('nobody named', bigFind('someone found a thing  ·  jackpot', 1, NAMES)?.who, '');

const s = new Streak();
s.seen(40, true, 0); // the count as the game starts is no kill
eq('first frame', s.n, 0);
s.seen(41, true, 1);
s.seen(43, true, 1.3); // two in one frame
s.seen(44, false, 1.5); // a turret's: the count moves, the streak does not
eq('a run', s.n, 3);
s.seen(46, true, 1.8);
eq('kept', s.n, 5);
eq('shown', s.shown(1.8), 1);
eq('fading', Math.round(s.shown(1.8 + STREAK_GAP + 0.5) * 100), 50);
eq('gone', s.shown(1.8 + STREAK_GAP + 1.2), 0);
s.seen(47, true, 5);
eq('broken', s.n, 1);
s.seen(3, true, 6); // a restart: the count went down
eq('restart', s.n, 1);

const kept = new Map<string, string>();
const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
const k = recordKey(1, 20);
eq('first game', record(store, k, 7), { before: 0, best: true });
eq('worse', record(store, k, 5), { before: 7, best: false });
eq('beaten', record(store, k, 9), { before: 7, best: true });
eq('kept', kept.get(k), '9');
eq('another length', record(store, recordKey(1, 0), 3), { before: 0, best: true });
eq('no storage', record(null, k, 3), { before: 0, best: true });

if (bad) process.exit(1);
console.log('reward: ok');
