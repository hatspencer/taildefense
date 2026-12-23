import type { Vision } from '../vision';

// The fog of war's texture, a pixel a tile: red what is in sight now, green what was seen
// before, each eased towards the team's sight so its edge drifts rather than snaps. A frame
// passes over only the rows of tiles that are still on their way or whose sight has changed: the
// map is 256,000 tiles, and a survivor walking changes a few dozen rows.
export class SightFade {
  private shown: Float32Array;
  private seen: Float32Array;
  // Per row: 1 while some tile of it has not reached the team's sight.
  private busy: Uint8Array;
  // The version of the sight the rows were last checked against.
  private at: number;

  // px: the texture's RGBA bytes, v.w by v.h, written at once with what v has in sight: the
  // first look is instant, no fade in from black on joining.
  constructor(private v: Pick<Vision, 'w' | 'h' | 'now' | 'seen' | 'version' | 'rowAt'>, private px: Uint8Array) {
    this.shown = Float32Array.from(v.now); this.seen = Float32Array.from(v.seen);
    this.busy = new Uint8Array(v.h); this.at = v.version;
    for (let i = 0; i < v.now.length; i++) {
      px[i * 4] = v.now[i] * 255; px[i * 4 + 1] = v.seen[i] * 255; px[i * 4 + 3] = 255;
    }
  }

  // Moves every tile the share k of its way; reports whether px changed.
  step(k: number): boolean {
    const { w, h, now, seen, rowAt, version } = this.v, { shown: sh, seen: se, px, busy, at } = this;
    let moved = false;
    for (let y = 0; y < h; y++) {
      if (!busy[y] && rowAt[y] <= at) continue;
      let left = 0;
      for (let i = y * w, end = i + w; i < end; i++) {
        const a = sh[i], b = se[i], n = now[i], m = seen[i];
        if (a === n && b === m) continue;
        const na = Math.abs(n - a) < 0.004 ? n : a + (n - a) * k;
        const nb = Math.abs(m - b) < 0.004 ? m : b + (m - b) * k;
        if (na !== n || nb !== m) left = 1;
        // A frame of no time moves nothing, and the row stays busy.
        if (na === a && nb === b) continue;
        sh[i] = na; se[i] = nb;
        px[i * 4] = na * 255; px[i * 4 + 1] = nb * 255;
        moved = true;
      }
      busy[y] = left;
    }
    this.at = version;
    return moved;
  }
}
