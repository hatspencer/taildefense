// The page's flags (src/flags.ts): kept by td in a game, and by the browser where there is no
// td (the demo) or it does not answer. Run by `npm run check`.
import { flags, loadFlags } from '../src/flags.ts';

let bad = 0;
function want(what: string, got: unknown, wanted: unknown): void {
  if (got !== wanted) { console.error(`flags: ${what}: ${got}, want ${wanted}`); bad++; }
}

const g = globalThis as unknown as Record<string, unknown>;
const stored = new Map<string, string>();
const storage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); }, removeItem: (k: string) => { stored.delete(k); } };
let blocked = false;
Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { if (blocked) throw new Error('blocked'); return storage; } });

// td, as far as /flags goes: what it was asked, in order, and what it answers.
const asked: string[] = [];
let answer: (method: string) => Promise<unknown> = () => Promise.reject(new Error('no td'));
g.fetch = (url: string, o?: RequestInit) => {
  asked.push(`${o?.method ?? 'GET'} ${url}${o?.body ? ` ${String(o.body)}` : ''}`);
  return answer(o?.method ?? 'GET');
};
const settle = () => new Promise((ok) => { setTimeout(ok, 5); });
const throws = (f: () => unknown): boolean => { try { f(); return false; } catch { return true; } };

// The demo never asks td.
want('a flag never set', flags.getItem('td.pixel'), null);
flags.setItem('td.pixel', 'off');
want('the browser keeps it', stored.get('td.pixel'), 'off');
want('and gives it back', flags.getItem('td.pixel'), 'off');
flags.removeItem('td.pixel');
want('removed', stored.has('td.pixel'), false);
await settle();
want('td asked by the demo', asked.length, 0);
blocked = true;
want('blocked storage throws, as storage does', throws(() => flags.getItem('td.pixel')), true);
blocked = false;

// No answer, a refusal (a tab from an earlier game) and an answer that is not flags.
for (const [what, a] of [
  ['no answer', () => Promise.reject(new Error('gone'))],
  ['a refusal', () => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ 'td.firstrun': '1' }) })],
  ['a page instead', () => Promise.resolve({ ok: true, json: () => Promise.reject(new SyntaxError('<')) })],
] as [string, () => Promise<unknown>][]) {
  answer = a;
  asked.length = 0;
  await loadFlags('tok');
  want(`${what}: nothing seen`, flags.getItem('td.firstrun'), null);
  flags.setItem('td.firstrun', '1');
  want(`${what}: the browser keeps it`, stored.get('td.firstrun'), '1');
  await settle();
  want(`${what}: td asked`, asked.join(', '), 'GET /flags?token=tok');
  stored.clear();
}

// A game: td's flags, not the browser's, and each change goes back to td in order.
stored.set('td.pixel', 'auto');
let free: () => void = () => {};
answer = (m) => m === 'GET'
  ? Promise.resolve({ ok: true, json: () => Promise.resolve({ 'td.pixel': 'off' }) })
  : new Promise((ok) => { free = () => ok({ ok: true }); });
asked.length = 0;
await loadFlags('a b');
want("td's flag", flags.getItem('td.pixel'), 'off');
want('a flag td has not', flags.getItem('td.firstrun'), null);
flags.setItem('td.pixel', '4');
flags.setItem('td.pixel', 'auto');
flags.removeItem('td.pixel');
want('a change shows at once', flags.getItem('td.pixel'), null);
await settle();
want('one write at a time', asked.length, 2);
free(); await settle(); free(); await settle(); free(); await settle();
want('the writes', asked.join(', '), ['GET /flags?token=a%20b',
  'POST /flags?token=a%20b {"key":"td.pixel","value":"4"}',
  'POST /flags?token=a%20b {"key":"td.pixel","value":"auto"}',
  'POST /flags?token=a%20b {"key":"td.pixel","value":""}'].join(', '));
want('the browser is left alone', stored.get('td.pixel'), 'auto');
blocked = true;
want('blocked storage does not matter in a game', flags.getItem('td.pixel'), null);

// A write that fails is not the page's problem, and the next one still goes.
answer = () => Promise.reject(new Error('gone'));
asked.length = 0;
flags.setItem('td.firstrun', '1');
flags.setItem('td.pixel', 'off');
await settle();
want('writes after a failed one', asked.length, 2);
want('the page still has it', flags.getItem('td.firstrun'), '1');

if (bad) process.exit(1);
console.log('flags: ok');
