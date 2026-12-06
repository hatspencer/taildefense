import type { Welcome } from '../protocol';
import { roleOf } from '../predict';

// A survivor's class, as the scoreboard shows it: the archetype dealt with the outfit and the
// one passive it carries, both from the welcome (internal/game/roles.go). The name is the one
// the page dresses the survivor in (scene/look.ts), in the same order.
export interface RoleText { name: string; passive: string }

// The class of a survivor with this look; the passive is '' from a welcome without the roles.
export function roleText(wd: Welcome, look: number, name: string): RoleText {
  const r = wd.roles?.[roleOf(look)];
  return { name: r?.name ?? name, passive: r?.passive ?? '' };
}

// The class's name as the card writes it, capitalised: Student, Office worker.
export function roleName(r: RoleText): string {
  return r.name.charAt(0).toUpperCase() + r.name.slice(1);
}
