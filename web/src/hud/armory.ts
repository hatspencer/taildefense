import type { Controller } from '../controller';
import { CROWBAR, GREAT, OWNED_BREAKER, PF_ARMORY, Phase, tempered, weaponKey, type Player, type WeaponDef, type Welcome } from '../protocol';
import { CARPET_DELAY } from '../carpetline';
import { ROLE_NURSE, roleOf } from '../predict';
import { kbd, keyboard } from '../keys';
import { el, esc, fmtGold, patch, show } from './dom';

type Tab = 'weapons' | 'gear' | 'abilities';

// A nurse's medkits (internal/game/roles.go nurseHeal, nurseKits): they heal half her health
// and she carries four, where the welcome's medkit is everyone else's.
const NURSE_HEAL = 0.5, NURSE_KITS = 4;

type Medkit = NonNullable<Welcome['medkit']>;

// medkitOf is the welcome's medkit m as the survivor with look carries it.
export function medkitOf(m: Medkit, look: number): Medkit {
  return roleOf(look) === ROLE_NURSE ? { ...m, heal: NURSE_HEAL, max: NURSE_KITS } : m;
}

// The armory window: weapons and their upgrade tracks, gear and medkits, and abilities.
export class Armory {
  private root: HTMLElement;
  private body: HTMLElement;
  private title: HTMLElement;
  private tab: Tab = 'weapons';
  private key = '';
  private tabs = new Map<Tab, HTMLButtonElement>();

  constructor(parent: HTMLElement, private ctl: Controller) {
    this.root = el('div', 'window panel armory hidden', parent);
    const h = el('h2', '', this.root);
    this.title = el('span', '', h);
    const x = el('button', 'x', h);
    x.innerHTML = `Close ${kbd('C')}`;
    x.onclick = () => ctl.openArmory(false);
    const tabs = el('div', 'tabs', this.root);
    for (const t of ['weapons', 'gear', 'abilities'] as Tab[]) {
      const b = el('button', '', tabs, t[0].toUpperCase() + t.slice(1));
      b.onclick = () => { this.tab = t; this.key = ''; };
      this.tabs.set(t, b);
    }
    this.body = el('div', '', this.root);
  }

  // Turns the window to a tab by name (the demo's #armory=abilities); any other name is let be.
  show(tab: string): void {
    if (this.tabs.has(tab as Tab)) this.tab = tab as Tab;
  }

  update(): void {
    const ctl = this.ctl, me = ctl.me(), wd = ctl.game.welcome;
    const open = ctl.armoryOpen && !!me && !!wd && ctl.game.cur.phase !== Phase.Over;
    show(this.root, open);
    if (!open || !me || !wd) return;
    const at = (me.flags & PF_ARMORY) !== 0;
    const key = [this.tab, at, wd.difficulty.id, Math.floor(me.gold), me.owned, me.cur, me.levels.join(','), me.evo.join(','), me.gear.join(','), me.abLevel.join(','), wd.abilities.map((a) => a.costs.length).join(','), me.medkits, me.flares].join('|');
    if (key === this.key) return;
    this.key = key;
    for (const [t, b] of this.tabs) b.classList.toggle('on', t === this.tab);
    this.title.innerHTML = `<span class="tape">Armory</span><span class="wallet crt">${fmtGold(me.gold)}g</span>`;
    this.title.style.display = 'contents';
    // Gold changes the window nearly every tick in a big wave: it is drawn afresh and patched
    // onto the one on screen, which keeps its buttons, so a click on one still lands.
    const b = el('div', this.body.className);
    if (!at) {
      const away = el('div', 'away', b);
      el('span', '', away, 'You are away from the armory. Browse from here, then walk over to buy and upgrade.');
      const go = el('button', 'primary', away, 'Walk there');
      go.onclick = () => ctl.walkToArmory();
    }
    const gold = me.gold;
    const btn = (parent: HTMLElement, html: string, cost: number, ok: boolean, onclick: () => void, cls = '') => {
      const e = el('button', cls, parent);
      e.innerHTML = html;
      e.disabled = !ok || !at || gold < cost;
      e.onclick = onclick;
      return e;
    };
    const pips = (n: number, max: number) => `<span class="pips">${Array.from({ length: max }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;

    if (this.tab === 'weapons') {
      const t = el('table', '', b);
      t.innerHTML = `<tr><th>Weapon</th><th></th>${wd.tracks.map((n) => `<th>${esc(n)}</th>`).join('')}</tr>`;
      wd.weapons.forEach((w, wi) => {
        const owned = (me.owned & (1 << wi)) !== 0;
        if ((wi === CROWBAR || w.legend) && !owned) return; // never sold
        if (this.ctl.game.welcome?.mode === 'blades' && w.fire !== 'melee') return; // no guns
        const tr = el('tr', w.legend ? 'legend' : '', t);
        tr.dataset.key = `w${wi}`; // rows come and go above it: patch keeps each gun's own
        const n = el('td', '', tr);
        n.innerHTML = w.legend
          ? `<span class="wname">${esc(w.name)}</span> <kbd>${weaponKey(wi)}</kbd>${wi === GREAT && tempered(me.owned) ? ' <span class="legend small">tempered</span>' : ''}<br><span class="muted small">legendary · reach ${w.range} · ${keyboard.label('F')}: ${esc(w.art?.name ?? '')} · ${keyboard.label('Q')}: ${esc(w.ult.name)}</span>`
          : `<span class="wname">${esc(w.name)}</span> <kbd>${weaponKey(wi)}</kbd><br><span class="muted small">${esc(w.fire)} · range ${w.range}${w.art ? ` · ${keyboard.label('F')}: ${esc(w.art.name)}` : ''} · ${keyboard.label('Q')}: ${esc(w.ult.name)}</span>`;
        const act = el('td', '', tr);
        if (!owned) btn(act, `Buy <span class="gold">${fmtGold(w.price)}g</span>`, w.price, true, () => ctl.send({ op: 'buyWeapon', w: wi }), 'primary');
        else if (me.cur === wi) el('span', 'muted', act, 'equipped');
        else { const e = el('button', '', act, 'Equip'); e.onclick = () => ctl.send({ op: 'select', w: wi }); }
        for (let track = 0; track < wd.tracks.length; track++) {
          const td = el('td', '', tr);
          const lvl = me.levels[wi * 4 + track];
          const max = lvl >= wd.maxLevel;
          const cost = w.costs[track]?.[lvl] ?? 0;
          const cur = w.values[track]?.[lvl] ?? '';
          const next = w.values[track]?.[lvl + 1] ?? '';
          const html = max
            ? `<span class="v">${esc(cur)}</span>max ${pips(lvl, wd.maxLevel)}`
            : `<span class="v">${esc(cur)} → ${esc(next)}</span><span class="c">${fmtGold(cost)}g</span> ${pips(lvl, wd.maxLevel)}`;
          btn(td, html, cost, owned && !max, () => ctl.send({ op: 'upgrade', w: wi, track }), 'up');
        }
        if (w.evolve && owned) { tr.classList.add('evolves'); this.legendEvo(t, w, wi, me, btn); }
      });
    } else if (this.tab === 'gear') {
      const t = el('table', '', b);
      t.innerHTML = '<tr><th>Gear</th><th>Each level</th><th>Level</th><th></th></tr>';
      wd.gear.forEach((g, gi) => {
        const lvl = me.gear[gi], max = lvl >= wd.maxLevel, cost = g.costs[lvl] ?? 0;
        const tr = el('tr', '', t);
        el('td', 'wname', tr, g.name);
        el('td', '', tr, g.info);
        el('td', '', tr).innerHTML = `${lvl}/${wd.maxLevel} ${pips(lvl, wd.maxLevel)}`;
        btn(el('td', '', tr), max ? 'max' : `Buy <span class="gold">${fmtGold(cost)}g</span>`, cost, !max, () => ctl.send({ op: 'gear', g: gi }), 'primary');
      });
      if (wd.medkit) {
        const m = medkitOf(wd.medkit, me.look);
        const tr = el('tr', '', t), full = me.medkits >= m.max;
        el('td', 'wname', tr).innerHTML = 'Medkit <kbd>1</kbd>';
        el('td', '', tr, `+${Math.round(m.heal * 100)}% HP over ${m.time}s; a hit cuts it short`);
        el('td', '', tr).innerHTML = `${me.medkits}/${m.max} ${pips(me.medkits, m.max)}`;
        btn(el('td', '', tr), full ? 'full' : `Buy <span class="gold">${fmtGold(m.cost)}g</span>`, m.cost, !full, () => ctl.send({ op: 'buyMedkit' }), 'primary');
      }
      if (wd.flare) {
        const fl = wd.flare, tr = el('tr', '', t), full = me.flares >= fl.max;
        el('td', 'wname', tr).innerHTML = `Flare ${kbd('K')}`;
        el('td', '', tr, `lights ${fl.radius} tiles for ${fl.time}s where you drop it; the wandering dead come to it`);
        el('td', '', tr).innerHTML = `${me.flares}/${fl.max} ${pips(me.flares, fl.max)}`;
        btn(el('td', '', tr), full ? 'full' : `Buy <span class="gold">${fmtGold(fl.cost)}g</span>`, fl.cost, !full, () => ctl.send({ op: 'buyFlare' }), 'primary');
      }
      // Only where there is a night to see through.
      if (wd.goggles && wd.dark) {
        const tr = el('tr', '', t);
        el('td', 'wname', tr, 'Night vision goggles');
        el('td', '', tr, 'see as far by night as by day; worn instead of the flashlight');
        el('td', '', tr, me.goggles ? 'worn' : '');
        btn(el('td', '', tr), me.goggles ? 'worn' : `Buy <span class="gold">${fmtGold(wd.goggles)}g</span>`, wd.goggles, !me.goggles, () => ctl.send({ op: 'buyGoggles' }), 'primary');
      }
    } else {
      const t = el('table', '', b);
      t.innerHTML = '<tr><th>Key</th><th>Ability</th><th>Level</th><th></th></tr>';
      wd.abilities.forEach((a, si) => {
        const tr = el('tr', '', t);
        el('td', '', tr).innerHTML = kbd(a.key);
        if (si === 0) {
          const u = wd.weapons[me.cur]?.ult;
          el('td', '', tr).innerHTML = `<span class="wname">${esc(u?.name ?? a.name)}</span><br><span class="muted">${esc(u?.desc ?? a.desc)} · the equipped weapon's ultimate; fighting fills its meter</span>`;
          el('td', 'muted', tr, `${Math.floor(me.ult * 100)}%`);
          el('td', '', tr);
          return;
        }
        const lvl = me.abLevel[si], max = lvl >= a.costs.length, cost = a.costs[lvl] ?? 0;
        el('td', '', tr).innerHTML = `<span class="wname">${esc(a.name)}</span><br><span class="muted">${esc(a.desc)} · range ${a.range} · cooldown ${a.cool.join('/')}s</span>${a.carpet ? `<br><span class="muted">level ${a.carpet.level}, <b>${esc(a.carpet.name)}</b>: ${esc(a.carpet.desc)} The first lands ${CARPET_DELAY} seconds after the call.</span>` : ''}`;
        el('td', '', tr).innerHTML = `${lvl}/${a.costs.length} ${pips(lvl, a.costs.length)}`;
        btn(el('td', '', tr), max ? 'max' : `${lvl ? 'Upgrade' : 'Learn'} <span class="gold">${fmtGold(cost)}g</span>`, cost, !max, () => ctl.send({ op: 'buyAbility', slot: si }), 'primary');
        if (ctl.carpetHidden(si)) {
          // One level more, not said what: found out in the wilds. It hangs from the airstrike's row,
          // under the same key.
          tr.classList.add('has-next');
          const q = el('tr', 'next', t);
          el('td', '', q).innerHTML = kbd(a.key);
          el('td', '', q).innerHTML = '<span class="wname">???</span><br><span class="muted">something out in the wilds unlocks it</span>';
          el('td', 'muted', q, '???');
          btn(el('td', '', q), 'locked', 0, false, () => {});
        }
      });
    }
    patch(this.body, b);
  }

  // A weapon's evolution, a gun's or a blade's, as a block under its row: the two branches as
  // equal cards, one of them for good, waiting till its tracks add up to evolveAt; once taken,
  // its name and what it does on one line; and for the greatsword, Worldbreaker after it.
  private legendEvo(t: HTMLElement, w: WeaponDef, wi: number, me: Player, btn: Btn): void {
    const wd = this.ctl.game.welcome, at = wd?.tiers?.evolveAt ?? 12, evo = me.evo[wi];
    const box = evoRow(t, wi, wd?.tracks.length ?? 4);
    if (evo) {
      const e = w.evolve![evo - 1];
      taken(box, 'evolved', e.name, e.desc);
      if (w.breaker) this.breaker(box, w, wi, me, btn);
      return;
    }
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += me.levels[wi * 4 + k];
    const cost = w.evoCost ?? 0, ready = sum >= at;
    head(box, 'Evolve', !ready ? `once its tracks add up to ${at}: ${at - sum} level${at - sum === 1 ? '' : 's'} to go`
      : `choose one of the two, for good${me.gold < cost ? `: ${fmtGold(Math.ceil(cost - me.gold))}g short` : ''}`, `${Math.min(sum, at)}/${at}`, ready);
    const row = el('div', 'choices', box);
    w.evolve!.forEach((e, k) => {
      branch(row, btn, e.name, e.desc, cost, ready, me.gold, () => this.ctl.send({ op: 'evolveWeapon', w: wi, branch: k + 1 }));
    });
  }

  // The greatsword's Worldbreaker, once it has evolved: bought once, for a blade with every track
  // at the top (evolveWeapon's branch 3), a card of its own under the evolution it builds on.
  private breaker(box: HTMLElement, w: WeaponDef, wi: number, me: Player, btn: Btn): void {
    const b = w.breaker!, maxLevel = this.ctl.game.welcome?.maxLevel ?? 5;
    if (me.owned & OWNED_BREAKER) { taken(box, 'owned', b.name, b.desc); return; }
    let full = 0;
    for (let k = 0; k < 4; k++) if (me.levels[wi * 4 + k] >= maxLevel) full++;
    head(box, 'Then', full < 4 ? `a one-off upgrade, once every track is at max: ${4 - full} to go`
      : `a one-off upgrade on top of the evolution${me.gold < b.cost ? `: ${fmtGold(Math.ceil(b.cost - me.gold))}g short` : ''}`, `${full}/4 max`, full === 4);
    branch(el('div', 'choices one', box), btn, b.name, b.desc, b.cost, full === 4, me.gold,
      () => this.ctl.send({ op: 'evolveWeapon', w: wi, branch: 3 }));
  }
}

type Btn = (parent: HTMLElement, html: string, cost: number, ok: boolean, onclick: () => void, cls?: string) => HTMLButtonElement;

// The row under a weapon that holds its evolution block, across the whole table. The block is
// kept out of the table's sizing, so its text wraps to the columns and never widens them.
function evoRow(t: HTMLElement, wi: number, tracks: number): HTMLElement {
  const tr = el('tr', 'evo', t), td = el('td', '', tr);
  tr.dataset.key = `evo${wi}`;
  td.colSpan = 2 + tracks;
  return el('div', 'evob', td);
}

// The block's heading: what it is, what it waits for, and how far along that is.
function head(box: HTMLElement, label: string, note: string, prog: string, ready: boolean): void {
  el('div', `evh${ready ? ' ready' : ''}`, box).innerHTML =
    `<span class="lbl">${esc(label)}</span><span class="note">${esc(note)}</span><span class="prog">${esc(prog)}</span>`;
}

// One branch to buy, as a card: its name and cost over what it does.
function branch(row: HTMLElement, btn: Btn, name: string, desc: string, cost: number, ok: boolean, gold: number, onclick: () => void): void {
  const b = btn(row, `<span class="bh"><b>${esc(name)}</b><span class="c">${fmtGold(cost)}g</span></span><span class="d">${esc(desc)}</span>`,
    cost, ok, onclick, 'branch');
  b.classList.toggle('short', ok && gold < cost);
}

// What the weapon has taken, compact: a tag, its name and what it does.
function taken(box: HTMLElement, tag: string, name: string, desc: string): void {
  el('div', 'taken', box).innerHTML = `<span class="tag">${esc(tag)}</span><span><b class="legend">${esc(name)}</b> <span class="muted">${esc(desc)}</span></span>`;
}
