// What each structure slot held in the last frame, which the sounds read the next one against
// (sound.ts: built, upgraded, sold or knocked down; coverage.ts: gates, evolutions, traps,
// pylons). A frame's struct arrays grow past 256 slots as a game goes on (protocol.ts reads up
// to the host's maxStructs), so these grow with them: a slot the memory had no room for would
// read as empty every frame, and whatever stands in it would sound newly built twenty times a
// second.

// The struct arrays of a frame that are remembered.
export interface SlotFrame {
  nStructs: number;
  sAlive: ArrayLike<number>; sKind: ArrayLike<number>; sLevel: ArrayLike<number>; sLv: ArrayLike<number>;
  sHp: ArrayLike<number>; sMaxHp: ArrayLike<number>;
  sOpen: ArrayLike<number>; sEvo: ArrayLike<number>; sTrap: ArrayLike<number>;
}

export class Slots {
  // How many slots the last frame had.
  n = 0;
  alive = new Uint8Array(256); kind = new Uint8Array(256); level = new Int32Array(256); hpFrac = new Float32Array(256);
  open = new Uint8Array(256); evo = new Uint8Array(256); trap = new Uint8Array(256);

  // tracks is TURRET_TRACKS: a turret's level counts its tracks' levels too.
  private tracks: number;
  constructor(tracks: number) { this.tracks = tracks; }

  reset(): void { this.n = 0; }

  // levelOf is slot i's level in f: its own and its tracks', which only go up with upgrading.
  levelOf(f: SlotFrame, i: number): number {
    let n = f.sLevel[i];
    for (let k = 0; k < this.tracks; k++) n += f.sLv[i * this.tracks + k];
    return n;
  }

  // held says whether slot i held an alive struct of the kind it holds in f last frame.
  held(f: SlotFrame, i: number): boolean {
    return i < this.n && this.alive[i] === 1 && this.kind[i] === f.sKind[i];
  }

  // built says whether slot i holds an alive struct in f that it did not hold last frame.
  built(f: SlotFrame, i: number): boolean { return f.sAlive[i] === 1 && !this.held(f, i); }

  remember(f: SlotFrame): void {
    const n = f.nStructs;
    this.n = n;
    if (this.alive.length < n) {
      const m = Math.max(n, this.alive.length * 2);
      this.alive = grow(this.alive, m); this.kind = grow(this.kind, m); this.level = grow(this.level, m); this.hpFrac = grow(this.hpFrac, m);
      this.open = grow(this.open, m); this.evo = grow(this.evo, m); this.trap = grow(this.trap, m);
    }
    for (let i = 0; i < n; i++) {
      this.alive[i] = f.sAlive[i]; this.kind[i] = f.sKind[i]; this.level[i] = this.levelOf(f, i);
      this.hpFrac[i] = f.sHp[i] / Math.max(1, f.sMaxHp[i]);
      this.open[i] = f.sOpen[i]; this.evo[i] = f.sEvo[i]; this.trap[i] = f.sTrap[i];
    }
  }
}

function grow<T extends Uint8Array | Int32Array | Float32Array>(a: T, n: number): T {
  const C = a.constructor as new (n: number) => T;
  const b = new C(n);
  b.set(a);
  return b;
}
