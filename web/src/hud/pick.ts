import type { Controller } from '../controller';
import { OFFER_TIME, OWNED_PICKING, type Player, type Welcome } from '../protocol';
import { kbd, keyboard } from '../keys';
import { el, esc, show } from './dom';
import { focusFirst } from './nav';

// A blades game's first choice: the crowbar, the katana or the greatsword, each with what it
// does on a swing, on F and on Q. It stays up until one is picked; 1, 2 and 3 pick too.
export class BladePick {
  root: HTMLElement;
  private built = false;

  constructor(parent: HTMLElement, private ctl: Controller) {
    const r = el('div', 'window panel pick hidden', parent);
    r.setAttribute('role', 'dialog');
    r.setAttribute('aria-label', 'Choose your blade');
    r.onkeydown = (e) => {
      // The number row by position (keys.ts): AZERTY's & é " are 1 2 3.
      const i = Number(keyboard.name(e)) - 1, k = this.ctl.game.welcome?.startBlades?.[i];
      if (k !== undefined) { e.preventDefault(); e.stopPropagation(); this.pick(k); }
    };
    this.root = r;
  }

  private build(wd: Welcome): void {
    this.built = true;
    this.root.innerHTML = `<h2><span class="tape">Choose your blade</span></h2>
      <p class="muted">No guns in this game. What you start with is yours; the rest is found.</p><div class="blades"></div>`;
    const list = this.root.querySelector('.blades') as HTMLElement;
    // A card a blade: its key and name, its reach and swing, then F and Q on the keys that
    // cast them, and what it can become at the foot, so the three read across alike.
    (wd.startBlades ?? []).forEach((k, i) => {
      const w = wd.weapons[k];
      if (!w) return;
      const b = el('button', `blade${w.legend ? ' legend' : ''}`, list);
      const ab = (key: string, name: string, desc: string) =>
        `<span class="ab">${kbd(key)}<span><b>${esc(name)}:</b> ${esc(desc)}</span></span>`;
      b.innerHTML = `<span class="head"><kbd>${i + 1}</kbd><b class="wname">${esc(w.name)}</b>${w.legend ? '<span class="tag">legendary</span>' : ''}</span>
        <span class="muted small">reach ${w.range} · ${esc(w.special)}</span>
        ${w.art ? ab('F', w.art.name, w.art.desc) : ''}${ab('Q', w.ult.name, w.ult.desc)}
        ${w.evolve?.length ? `<span class="muted small evo">evolves into ${w.evolve.map((e) => esc(e.name)).join(' or ')}</span>` : ''}`;
      b.onclick = () => this.pick(k);
    });
  }

  private pick(k: number): void { this.ctl.send({ op: 'pickBlade', w: k }); }

  update(wd: Welcome, me: Player | undefined): void {
    const on = wd.mode === 'blades' && !!me && (me.owned & OWNED_PICKING) !== 0;
    if (on && !this.built) this.build(wd);
    if (on === this.visible) return;
    show(this.root, on);
    if (on) setTimeout(() => focusFirst(this.root), 0);
  }

  get visible(): boolean { return !this.root.classList.contains('hidden'); }
}

// A find's choice of two weapons (frame offer): each gun's name, the levels it comes with and
// what it is good for, on 1 and 2 or a click. It takes no focus, so WASD and the fight go on
// round it; the bar runs down the OFFER_TIME before the first is taken. The other is left on
// the ground for the team.
export class WeaponOffer {
  root: HTMLElement;
  private cards: HTMLElement;
  private bar: HTMLElement;
  private shown = '';
  private kinds: number[] = [];

  constructor(parent: HTMLElement, private ctl: Controller) {
    const r = el('div', 'offer panel hidden', parent);
    r.setAttribute('role', 'group');
    r.setAttribute('aria-label', 'Choose a weapon');
    el('div', 'muted small', r, 'Found: take one, the other is left for the team');
    this.cards = el('div', 'choices', r);
    this.bar = el('div', 'bar', el('div', 'clock', r));
    this.root = r;
  }

  // Takes the i-th of the two (0 or 1), if they are up.
  pick(i: number): boolean {
    const k = this.kinds[i];
    if (!this.visible || k === undefined) return false;
    this.ctl.pickWeapon(k);
    return true;
  }

  update(wd: Welcome, me: Player | undefined): void {
    const on = !!me && me.offer[0] > 0 && me.offer[1] > 0 && me.offerLeft > 0;
    show(this.root, on);
    if (!on || !me) { this.shown = ''; this.kinds = []; return; }
    this.bar.style.width = `${Math.min(100, me.offerLeft / OFFER_TIME * 100)}%`;
    const key = `${me.offer[0]},${me.offer[1]},${me.offerLv}`;
    if (key === this.shown) return;
    this.shown = key;
    this.kinds = [me.offer[0] - 1, me.offer[1] - 1];
    this.cards.textContent = '';
    this.kinds.forEach((k, i) => {
      const w = wd.weapons[k];
      const b = el('button', 'choice', this.cards);
      b.innerHTML = `<span class="head">${kbd(String(i + 1))}<b class="wname">${esc(w?.name ?? 'Weapon')}</b>${me.offerLv ? `<span class="tag">+${me.offerLv} ${me.offerLv === 1 ? 'level' : 'levels'}</span>` : ''}</span>
        <span class="muted small">${esc(w?.goodFor ?? '')}</span>`;
      b.onclick = () => this.pick(i);
    });
  }

  get visible(): boolean { return !this.root.classList.contains('hidden'); }
}
