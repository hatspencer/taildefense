// L, held: the way the creeps walk in shown on the ground, the dots and the line placing a
// building shows, at any time; gone on release. input.ts feeds it the presses; main.ts reads
// showRoute each frame.

export class RouteHold {
  on = false;
  private code = ''; // the physical key that set it, so its keyup lets go even if read otherwise

  // A key went down: name is the game's name for it (keys.ts), typing whether the chat has the
  // keyboard or a modifier is down. Auto-repeat changes nothing.
  down(name: string, code: string, repeat: boolean, typing: boolean): void {
    if (name !== 'L' || repeat || typing) return;
    this.on = true; this.code = code;
  }

  // A key came up: L, or the key that set it.
  up(name: string, code: string): void {
    if (name === 'L' || (this.code !== '' && code === this.code)) this.letGo();
  }

  // Leaving the window, Cmd on a Mac: let go as if released.
  letGo(): void { this.on = false; this.code = ''; }
}

// Whether the creeps' way in is drawn this frame: while placing a building, with a gate picked
// out or under the cursor, or with L held.
export const showRoute = (building: boolean, gatePick: boolean, held: boolean): boolean => building || gatePick || held;
