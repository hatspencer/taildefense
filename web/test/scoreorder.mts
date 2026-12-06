// The Tab scoreboard's cards keep their places while it is open (src/hud/mvp.ts heldOrder): a
// give button pressed on teammate A's card still gives to A after kills reorder the standing,
// one who joins meanwhile goes at the end, and the window opened again ranks afresh. The give
// row's amounts and why a press is refused (src/hud/give.ts). Run by `npm run check`.
import { heldOrder, type Standing } from '../src/hud/mvp.ts';
import { giveAmounts, giveRefusal } from '../src/hud/give.ts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`scoreorder: ${what}`); bad++; }
}
const p = (id: number, kills: number, flags = 1): Standing => ({ id, flags, kills, damage: kills * 100 });
const ids = (rs: Standing[]) => rs.map((r) => r.id).join(',');

{
  // Opened: ranked by standing. You are 0, A is 1, B is 2.
  const held: number[] = [];
  let rows = heldOrder([p(0, 10), p(1, 30), p(2, 20)], held);
  want(`opened ranked by standing: ${ids(rows)}`, ids(rows) === '1,2,0');
  const atA = rows.findIndex((r) => r.id === 1);
  // A wave later B and you overtake A: a press on A's place still names A.
  rows = heldOrder([p(0, 45), p(1, 31), p(2, 50)], held);
  want(`a press aimed at A's row gives to A after kills reorder: got ${rows[atA].id}`, rows[atA].id === 1);
  want(`the order held while open: ${ids(rows)}`, ids(rows) === '1,2,0');
  // C joins with more kills than anyone: at the end.
  rows = heldOrder([p(0, 45), p(1, 31), p(2, 50), p(3, 99)], held);
  want(`one who joins goes at the end: ${ids(rows)}`, ids(rows) === '1,2,0,3');
  // B leaves (still in the frame, not connected): keeps the place.
  rows = heldOrder([p(0, 45), p(1, 31), p(2, 50, 0), p(3, 99)], held);
  want(`one who leaves keeps the place: ${ids(rows)}`, ids(rows) === '1,2,0,3');
  // Gone from the frame: dropped, the rest keep their order.
  rows = heldOrder([p(0, 45), p(1, 31), p(3, 99)], held);
  want(`one gone from the frame drops out: ${ids(rows)}`, ids(rows) === '1,0,3');
}
{
  // Closed and opened again: ranked afresh.
  const held: number[] = [];
  heldOrder([p(0, 10), p(1, 30), p(2, 20)], held);
  held.length = 0;
  const rows = heldOrder([p(0, 45), p(1, 31), p(2, 50)], held);
  want(`opened again ranks afresh: ${ids(rows)}`, ids(rows) === '2,0,1');
}
{
  want('the amounts: 50, 250, half', giveAmounts(901).join(',') === '50,250,450');
  want('enough gold: no refusal', giveRefusal(250, 300) === null);
  want('short of gold says so', /not enough gold/.test(giveRefusal(250, 100) ?? ''));
  want('half of nothing says so', (giveRefusal(0, 1) ?? '') !== '');
}
if (bad) process.exit(1);
console.log('scoreorder: ok');
