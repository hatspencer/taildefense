// The walls' buffers (WallSet in src/scene/structs.ts) while their region is out of sight: three
// uploads a buffer's pending ranges only when it draws the mesh, so every change made since must
// still be pending then. Run by `npm run check`.
import type { BufferAttribute, Group, InstancedMesh, Material } from 'three/webgpu';
import { load } from './bundle.mts';

const { WallSet } = await load<typeof import('../src/scene/structs.ts')>('scene/structs.ts');

let bad = 0;
function want(what: string, ok: boolean): void {
  if (!ok) { bad++; console.error(`walls: ${what}`); }
}

const POST = 0;
// A wall: its tile along the row, and its size, which its level sets (one a 32-bit float holds exactly).
interface Wall { x: number; s: number }

// A row of walls in one region, and the GPU's copy of their buffer as three keeps it (updateAttribute
// in WebGPUAttributeUtils and in the WebGL 2 fallback's WebGLAttributeUtils): the whole buffer at the
// first draw, then the pending ranges when the version moved, or all of it when there are none.
class Row {
  walls: Wall[] = Array.from({ length: 12 }, (_, x) => ({ x, s: 1 }));
  private meshes: InstancedMesh[] = [];
  private set: InstanceType<typeof WallSet>;
  private gpu = new Float32Array(0);
  private version = -1;
  sent = 0;

  constructor() {
    // Only what WallSet asks of its group.
    const group = { add: (m: InstancedMesh) => { this.meshes.push(m); }, remove: () => { throw new Error('the row outgrew its mesh'); } };
    this.set = new WallSet(group as unknown as Group, {} as Material);
    this.sync();
    this.draw();
    // three clears no range at the first draw, so the first one goes up again with the next change.
    this.walls[0].s = 1.25; this.sync(); this.draw();
  }

  get mesh(): InstancedMesh { return this.meshes[0]; }
  get buf(): BufferAttribute { return this.mesh.instanceMatrix; }

  sync(): void {
    this.set.begin();
    for (const w of this.walls) {
      const [a, o] = this.set.put(POST, w.x + 0.5, 0.5);
      a.fill(0, o, o + 16);
      a[o] = a[o + 5] = a[o + 10] = w.s; a[o + 12] = w.x + 0.5; a[o + 14] = 0.5; a[o + 15] = 1;
    }
    this.set.end();
  }

  draw(): void {
    const b = this.buf, a = b.array as Float32Array;
    this.sent = 0;
    if (this.version < 0) this.gpu = a.slice();
    else if (this.version !== b.version) {
      const ranges = b.updateRanges.length ? b.updateRanges : [{ start: 0, count: a.length }];
      for (const r of ranges) { this.gpu.set(a.subarray(r.start, r.start + r.count), r.start); this.sent += r.count; }
      b.clearUpdateRanges();
    }
    this.version = b.version;
  }

  // The walls the GPU would draw are the walls that stand.
  right(): boolean {
    return this.mesh.count === this.walls.length
      && this.walls.every((w, i) => this.gpu[i * 16] === w.s && this.gpu[i * 16 + 12] === w.x + 0.5);
  }
  covers(i: number): boolean {
    return this.buf.updateRanges.some((r) => r.start <= i * 16 && r.start + r.count > i * 16);
  }
}

{
  const r = new Row();
  want('a row of walls is drawn', r.right());
  r.walls[5].s = 1.5; r.sync(); r.draw();
  want('a change in sight is drawn', r.right());
  want('a change in sight sends that wall, not the row', r.sent > 0 && r.sent <= 16);
}
{
  const r = new Row();
  r.walls[1].s = 1.5; r.sync();
  r.walls[10].s = 1.5; r.sync();
  want('two changes with no draw between them are both pending', r.covers(1) && r.covers(10));
  r.draw();
  want('two walls upgraded out of sight are drawn upgraded', r.right());
}
{
  const r = new Row();
  r.walls.splice(3, 1); r.sync();
  r.walls[r.walls.length - 1].s = 1.5; r.sync();
  r.draw();
  want('a wall destroyed out of sight is gone, and the rest stand', r.right());
}
{
  const r = new Row();
  for (let i = 0; i < 500; i++) { r.walls[1 + i % 9].s = 1 + i / 1024; r.sync(); }
  want('ranges do not pile up out of sight', r.buf.updateRanges.length <= 32);
  want('many changes leave the walls they did not touch', !r.covers(0) && !r.covers(11));
  r.draw();
  want('many changes out of sight are all drawn', r.right());
  r.walls[4].s = 2; r.sync(); r.draw();
  want('the next change in sight is drawn', r.right());
}

if (bad) process.exit(1);
console.log('walls: every change made out of sight goes up when the region is drawn again, and the pending ranges stay few');
