// Moves the three.js camera by the camera feel's offset (shake.ts) for the draw, and puts it back
// exactly after: picking, hover, the build ghost, casts, the minimap and the rig all see the
// camera the rig left. The labels are drawn before it goes back, so they stay on their heads. Allocates nothing.
import * as THREE from 'three/webgpu';
import { snap } from './shake';

export class CameraOffset {
  private saved = new THREE.Vector3();
  private moved = false;
  private r = new THREE.Vector3(); private u = new THREE.Vector3(); private f = new THREE.Vector3();

  // apply moves cam by o: o.sx, o.sy scene pixels on the screen (right, up), o.mx, o.my on the
  // map's axes, turned to the screen's here. scenePx: CSS pixels to a scene pixel; reach: the
  // camera's distance from the ground point it looks at; h: the view's height in CSS pixels.
  apply(cam: THREE.PerspectiveCamera, o: { sx: number; sy: number; mx: number; my: number }, scenePx: number, reach: number, h: number): void {
    if (o.sx === 0 && o.sy === 0 && o.mx === 0 && o.my === 0) return;
    cam.updateMatrixWorld();
    const e = cam.matrixWorld.elements;
    this.r.set(e[0], e[1], e[2]);
    this.u.set(e[4], e[5], e[6]);
    // The screen's up on the ground: the camera's forward (-z) laid flat.
    this.f.set(-e[8], 0, -e[10]);
    const fl = this.f.length();
    if (fl > 1e-6) this.f.multiplyScalar(1 / fl);
    // The map's (x, y) is the world's (x, z).
    const sx = snap(o.sx + o.mx * this.r.x + o.my * this.r.z);
    const sy = snap(o.sy + o.mx * this.f.x + o.my * this.f.z);
    if (sx === 0 && sy === 0) return;
    const perPx = 2 * Math.tan(cam.fov * Math.PI / 360) * reach / Math.max(1, h / scenePx);
    this.saved.copy(cam.position);
    cam.position.addScaledVector(this.r, sx * perPx).addScaledVector(this.u, sy * perPx);
    cam.updateMatrixWorld();
    this.moved = true;
  }

  // restore puts the camera back where apply found it.
  restore(cam: THREE.PerspectiveCamera): void {
    if (!this.moved) return;
    cam.position.copy(this.saved);
    cam.updateMatrixWorld();
    this.moved = false;
  }
}
