// L held shows the creeps' way in (src/routehold.ts, fed by src/input.ts): down sets it,
// auto-repeat changes nothing, up clears it (by name or by the key that set it), leaving the
// window or Cmd lets go, and a press while the chat is typed or with a modifier sets nothing.
// showRoute: build mode, a gate picked, L held, or none. Run by `npm run check`.
import { RouteHold, showRoute } from '../src/routehold.ts';

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { console.error(`routehold: ${what}`); bad++; }
}

{
  const h = new RouteHold();
  want('off at first', !h.on);
  h.down('L', 'KeyL', false, false);
  want('L down holds it', h.on);
  h.down('L', 'KeyL', true, false);
  want('a repeat keeps it held', h.on);
  h.up('K', 'KeyK');
  want('another key up leaves it held', h.on);
  h.up('L', 'KeyL');
  want('L up lets go', !h.on);
  h.down('L', 'KeyL', true, false);
  want('a repeat alone does not hold it', !h.on);
}
{
  // The key that set it, read as something else on keyup (a layout learnt meanwhile).
  const h = new RouteHold();
  h.down('L', 'KeyP', false, false);
  h.up('R', 'KeyP');
  want('the same key up lets go whatever it is read as', !h.on);
}
{
  const h = new RouteHold();
  h.down('L', 'KeyL', false, false);
  h.letGo();
  want('blur or Cmd lets go', !h.on);
  h.up('L', 'KeyL');
  want('a late keyup after letting go is harmless', !h.on);
}
{
  const h = new RouteHold();
  h.down('L', 'KeyL', false, true);
  want('typing in the chat does not hold it', !h.on);
  h.down('M', 'KeyM', false, false);
  want('another key does not hold it', !h.on);
}

want('build mode shows it', showRoute(true, false, false));
want('a gate picked shows it', showRoute(false, true, false));
want('L held shows it', showRoute(false, false, true));
want('none: hidden', !showRoute(false, false, false));

if (bad) process.exit(1);
console.log('routehold: ok');
