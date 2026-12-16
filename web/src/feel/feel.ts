// The page's feedback system in one object: the player (core.ts) with the recipes, the camera's
// shake, kick and hold (shake.ts) attached, and the moments read off each frame (moments.ts).
// main.ts makes one and exposes it as window.td.feel; docs/game-feel.md is its guide.
import type { Frame } from '../protocol';
import { FeelPlayer } from './core';
import { MomentReader } from './moments';
import { CameraFeel } from './shake';

export class Feel {
  readonly player: FeelPlayer;
  readonly cam: CameraFeel;
  readonly moments = new MomentReader();
  private emit = (m: Parameters<FeelPlayer['play']>[0], intensity: number, x?: number, y?: number) => {
    this.player.play(m, { intensity, x, y });
  };

  constructor(now: () => number = () => performance.now(), random: () => number = Math.random) {
    this.player = new FeelPlayer(now, random);
    this.cam = new CameraFeel(this.player);
    this.cam.attach();
  }

  // A welcome, the first or after a reconnect: the next frame plays nothing, and what was
  // playing stops.
  reset(): void {
    this.moments.reset();
    this.player.reset();
    this.cam.reset();
  }

  // onFrame reads a frame's moments for player you; vx, vy is the view's target.
  onFrame(f: Frame, you: number, vx: number, vy: number): void {
    this.moments.read(f, you, vx, vy, this.emit);
  }

  // The F3 line: the trauma, a hold under way, and the last moments played, newest first.
  readout(now: number): string {
    return `feel  trauma ${this.cam.trauma.t.toFixed(2)}${this.cam.hold.holding(now) ? ' hold' : ''} · ${this.player.readout()}`;
  }
}
