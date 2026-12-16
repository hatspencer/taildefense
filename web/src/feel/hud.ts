// The HUD's side of the feedback system: the 'hud' channel's named effects and the recipes'
// large flashes, played by the HUD (hud/hud.ts, drawn by hud/juice.ts). main.ts attaches it once;
// docs/game-feel.md, "The HUD", says what each moment does there.
import type { Hud } from '../hud/hud';
import type { FeelPlayer } from './core';

export function attachHud(p: FeelPlayer, hud: Hud): () => void {
  // SCREEN_SHAKE at 0 or prefers-reduced-motion stills the HUD too.
  hud.juice.motion = () => p.motion();
  const offHud = p.on('hud', (fb, amount, ctx) => {
    switch (fb.name) {
      case 'goldGained': hud.fxGold(amount); break;
      case 'ownKill': hud.fxKill(amount); break;
      case 'hurt': hud.fxHurt(amount); break;
      case 'coreHurt': hud.fxCore(amount); break;
      case 'upgrade': hud.fxUpgrade(); break;
      case 'ultimate': hud.fxUltimate(); break;
      case 'bossKill': hud.fxBoss(amount, ctx.x, ctx.y); break;
      case 'waveStart': case 'waveClear': case 'victory': case 'defeat': hud.fxAnnounce(); break;
    }
  });
  const offFlash = p.on('flash', (fb, alpha) => hud.juice.flash(fb.color, alpha, fb.ms));
  return () => { offHud(); offFlash(); };
}
