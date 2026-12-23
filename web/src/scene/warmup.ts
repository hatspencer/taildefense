// The shader warm-up's batches (World.warm), apart from three so a test can run them.

// What an object is hidden and shown by.
export interface Part { visible: boolean; frustumCulled: boolean }

export interface Warmup<T extends Part> {
  parts: readonly T[]; // everything the scene draws
  reps: readonly T[]; // those of them to draw, a few at a time
  draw(): void; // draws the scene once
  frame(): Promise<void>; // waits for the next frame; the game may draw in it
  busy(): boolean; // enough is compiling for now
  onDrawn?(n: number): void; // hears how many of reps are drawn
  signal?: AbortSignal; // no batch is drawn once it is aborted
}

// Draws a few objects at a time on their own, all of them hidden but the batch. The game goes
// on meanwhile and may draw whenever a batch waits for a frame, so each batch puts the scene
// back as it found it before it waits.
export async function warmBatches<T extends Part>(w: Warmup<T>): Promise<void> {
  const { reps, signal } = w;
  // As many objects per frame as fit in about 10 ms of building.
  let batch = 4;
  for (let i = 0; i < reps.length;) {
    while (w.busy() && !signal?.aborted) await w.frame();
    if (signal?.aborted) return;
    const t0 = performance.now();
    drawOnly(w.parts, reps.slice(i, i + batch), w.draw);
    i += batch;
    const dt = performance.now() - t0;
    batch = dt > 14 ? Math.max(1, batch >> 1) : dt < 6 ? Math.min(32, batch * 2) : batch;
    w.onDrawn?.(i);
    await w.frame();
  }
}

// Draws some of the parts, in view or not, and none of the others.
function drawOnly<T extends Part>(parts: readonly T[], some: readonly T[], draw: () => void): void {
  const was = parts.map((o): [T, boolean, boolean] => [o, o.visible, o.frustumCulled]);
  try {
    for (const o of parts) { o.visible = false; o.frustumCulled = false; }
    for (const o of some) o.visible = true;
    draw();
  } finally {
    for (const [o, v, f] of was) { o.visible = v; o.frustumCulled = f; }
  }
}
