import * as THREE from 'three/webgpu';
import CameraControls from 'camera-controls';

CameraControls.install({
  THREE: {
    Vector2: THREE.Vector2, Vector3: THREE.Vector3, Vector4: THREE.Vector4, Quaternion: THREE.Quaternion,
    Matrix4: THREE.Matrix4, Spherical: THREE.Spherical, Box3: THREE.Box3, Sphere: THREE.Sphere,
    Raycaster: THREE.Raycaster,
  },
});

// The picture's three-quarter view: the camera this many degrees above the horizon, through a
// long lens, so the view is close to orthographic: a figure at the top of the screen is drawn
// as one at the bottom is, and walls do not lean.
export const TILT = 42, FOV = 12;
const POLAR = (90 - TILT) * Math.PI / 180;
// A distance, everywhere outside this file, is the view's size: how far a 42° lens would stand
// from the ground for the same picture, as the camera once had. The long lens stands LENS
// times further for it. So zoom levels, the sound's reach and every #cam= keep their meaning.
export const LENS = Math.tan(21 * Math.PI / 180) / Math.tan(FOV / 2 * Math.PI / 180);
const MIN_DIST = 12, MAX_DIST = 75;
// Riding with the evac Huey (ride): every player's view goes to RIDE_DIST from the Huey, the
// same for all, wide of the middle of the wheel's range, over RIDE_GLIDE seconds.
const RIDE_DIST = 54, RIDE_GLIDE = 1.2;
// The closest a lab's close-up goes.
const CLOSE_DIST = 3;
// A standing survivor is this many scene pixels tall at the default zoom, and takes this much
// of the view plane: 1.75 tall seen from TILT, and the top of the head.
export const FIGURE_PX = 40;
const FIGURE_VIEW = 1.75 * Math.cos(TILT * Math.PI / 180) + 0.12;

// Screen shake (what threatens the player: blasts, a slam, the generator hit hard),
// trauma-style: an event adds trauma 0..1, the picture moves by SHAKE_PX scene pixels times
// trauma squared, and trauma drains in SHAKE_DECAY seconds from full. Each tier can push it no
// higher than its own ceiling, so a run of medium ones never adds up to a large one. A move
// of whole scene pixels, never a turn: the picture stays readable and the pixel grid holds.
export const enum Shake { Medium = 0, Large = 1 }
const SHAKE_KICK = [0.6, 0.85], SHAKE_CEIL = [0.7, 0.9];
const SHAKE_PX = 5, SHAKE_DECAY = 0.45;
// An event the player is not caught in counts this much, and fades out with its distance from the
// view's middle: whole within SHAKE_NEAR tiles, nothing past SHAKE_NEAR + SHAKE_FADE.
const SHAKE_OTHER = 0.7, SHAKE_NEAR = 4, SHAKE_FADE = 26;

// The view: camera-controls orbiting a ground point with the tilt locked. Middle drag and
// Alt+wheel turn it, the wheel dollies. Left and right buttons stay free for the game.
// The target follows the hero until the player looks elsewhere (the arrows, the minimap);
// moving the hero again or a Space tap resumes following.
export class CameraRig {
  controls: CameraControls;
  // Follow the hero (until a look elsewhere). locked: follow always, except during a scan.
  follow = true;
  locked = false;
  // scan: looking elsewhere with the arrows, the minimap or a click on the HUD (the generator,
  // a teammate, T's turret). It holds off following and the lock until the hero is moved again (a fresh
  // WASD press or a Space tap calls resume), so a key already held or the lock cannot pull the
  // view back while the player looks.
  scan = false;
  private mapW = 1; private mapH = 1;
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hit = new THREE.Vector3();
  private t = new THREE.Vector3();
  private pending = { x: 0, z: 0 };
  // Screen shake: off with the setting (main.ts, td.shake).
  shakeOn = true;
  private trauma = 0;
  private shaken = new THREE.Vector3();
  private axis = new THREE.Vector3();

  constructor(public cam: THREE.PerspectiveCamera, dom: HTMLElement) {
    cam.fov = FOV;
    cam.updateProjectionMatrix();
    const c = new CameraControls(cam, dom);
    const A = CameraControls.ACTION;
    c.mouseButtons.left = A.NONE;
    c.mouseButtons.right = A.NONE;
    c.mouseButtons.middle = A.ROTATE;
    c.mouseButtons.wheel = A.DOLLY;
    c.touches.one = A.NONE;
    c.touches.two = A.TOUCH_DOLLY_ROTATE;
    c.touches.three = A.NONE;
    c.minPolarAngle = c.maxPolarAngle = POLAR;
    c.minDistance = MIN_DIST * LENS; c.maxDistance = MAX_DIST * LENS;
    c.dollyToCursor = false;
    c.smoothTime = 0.12;
    c.draggingSmoothTime = 0.06;
    c.azimuthRotateSpeed = 0.8;
    c.restThreshold = 0.001;
    c.setLookAt(0, Math.cos(POLAR) * 24 * LENS, Math.sin(POLAR) * 24 * LENS, 0, 0, 0, false);
    this.controls = c;
    // Alt+wheel rotates. Capture phase on window runs before camera-controls' own handler.
    window.addEventListener('wheel', (e) => {
      if (!e.altKey || e.target !== dom) return;
      e.preventDefault(); e.stopPropagation();
      this.rotate(Math.sign(e.deltaY) * 0.18);
    }, { capture: true, passive: false });
  }

  get tx(): number { return this.controls.getTarget(this.t, false).x; }
  get tz(): number { return this.controls.getTarget(this.t, false).z; }
  get yaw(): number { return this.controls.azimuthAngle; }
  get dist(): number { return this.controls.distance / LENS; }

  // The default zoom for a view `rows` scene pixels high: the distance at which a standing
  // survivor is FIGURE_PX of them tall. A bigger window shows more of the world, not bigger
  // figures.
  static restDist(rows: number): number {
    const d = rows * FIGURE_VIEW / FIGURE_PX / (2 * Math.tan(21 * Math.PI / 180));
    return Math.min(MAX_DIST, Math.max(MIN_DIST, d));
  }

  setMap(w: number, h: number): void {
    this.mapW = w; this.mapH = h;
    this.controls.setBoundary(new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(w, 0, h)));
  }

  // Moves the target to (x, z) keeping the camera's angle and distance.
  center(x: number, z: number, smooth = false): void {
    x = Math.min(this.mapW, Math.max(0, x)); z = Math.min(this.mapH, Math.max(0, z));
    void this.controls.moveTo(x, 0, z, smooth);
  }

  // Rides with something h tiles up over (x, z), the evac Huey: it stays in the middle of the
  // picture. The view looks at the ground point behind it that the camera sees it against, not
  // the ground under it, which a climbing Huey would leave for the top of the screen. Past the
  // edge of the map too, as it flies off: the bound comes back with endRide. The view cuts to
  // the Huey as the ride starts and keeps up with it exactly: smoothing would leave it off
  // centre, and trail it more the faster it goes.
  // The zoom glides from the player's own to RIDE_DIST from the Huey, the same framing for
  // every player and window, and the wheel and keys leave it alone (zoom, setDist). The
  // camera stands back by as much as the Huey climbs towards it, so it keeps its size.
  ride(x: number, h: number, z: number): void {
    const tilt = TILT * Math.PI / 180, c = this.controls;
    if (!this.riding) {
      this.riding = true; this.rideFrom = c.distance; this.rideAt = performance.now();
      this.rideStart = c.distance - h / Math.sin(tilt);
      c.setBoundary();
      c.maxDistance = Infinity;
      c.mouseButtons.wheel = CameraControls.ACTION.NONE;
      c.touches.two = CameraControls.ACTION.TOUCH_ROTATE;
    }
    const back = h / Math.tan(tilt), yaw = this.yaw;
    x -= Math.sin(yaw) * back; z -= Math.cos(yaw) * back;
    void c.moveTo(x, 0, z, false);
    const k = Math.min(1, (performance.now() - this.rideAt) / 1000 / RIDE_GLIDE), e = k * k * (3 - 2 * k);
    const d = this.rideStart + (RIDE_DIST * LENS - this.rideStart) * e;
    void c.dollyTo(d + h / Math.sin(tilt), false);
  }

  // The ride is over (the field report is up): the map's bound, the wheel and the player's own
  // zoom come back.
  endRide(): void {
    if (!this.riding) return;
    const c = this.controls;
    this.riding = false;
    this.setMap(this.mapW, this.mapH);
    c.maxDistance = MAX_DIST * LENS;
    c.mouseButtons.wheel = CameraControls.ACTION.DOLLY;
    c.touches.two = CameraControls.ACTION.TOUCH_DOLLY_ROTATE;
    void c.dollyTo(this.rideFrom, false);
  }
  private riding = false;
  private rideAt = 0;
  private rideStart = 0;
  private rideFrom = 0;

  // Called every frame with the hero's position while following.
  track(x: number, z: number): void {
    if (this.scan) return;
    if (this.follow || this.locked) this.center(x, z, true);
  }

  // Looks at (x, z) until the hero is moved again: see scan.
  lookAt(x: number, z: number, smooth = false): void {
    this.scan = true; this.follow = false;
    this.center(x, z, smooth);
  }

  // The hero moved again: the scan is over and the view follows them.
  resume(): void { this.scan = false; this.follow = true; }

  zoom(steps: number): void { if (!this.riding) void this.controls.dolly(-steps * 3 * LENS, true); }
  // close: a lab's close-up, nearer than the game lets the wheel go.
  setDist(d: number, close = false): void {
    if (this.riding) return;
    if (close) this.controls.minDistance = CLOSE_DIST * LENS;
    void this.controls.dollyTo(Math.min(MAX_DIST, Math.max(close ? CLOSE_DIST : MIN_DIST, d)) * LENS, false);
  }
  // The camera's real distance from its target, for what is measured in the scene (the fog).
  get reach(): number { return this.controls.distance; }
  rotate(rad: number): void { void this.controls.rotate(rad, 0, true); }
  setYaw(rad: number): void { void this.controls.rotateAzimuthTo(rad, false); }
  // The lab's side view: looked at from deg above the ground, at a point h up (#tilt).
  labTilt(deg: number, x: number, z: number, h: number): void {
    const c = this.controls;
    c.minPolarAngle = c.maxPolarAngle = (90 - deg) * Math.PI / 180;
    void c.rotatePolarTo(c.minPolarAngle, false); void c.moveTo(x, h, z, false);
  }
  // Turns the view north up by the shorter way round.
  faceNorth(): void {
    const y = this.controls.azimuthAngle;
    void this.controls.rotateAzimuthTo(Math.round(y / (2 * Math.PI)) * 2 * Math.PI, true);
  }

  // Pans along the ground by screen-relative amounts in tiles: dx right, dy up the screen.
  // truck() would move along the tilted view plane and lift the target off the ground. A pan
  // is a scan, locked or not, walking or not: the view stays until the hero is moved again.
  pan(dx: number, dy: number): void {
    this.scan = true; this.follow = false;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    this.pending.x += dx * c - dy * s;
    this.pending.z += -dx * s - dy * c;
  }

  // An event worth a shake of this tier at (x, z); own: the player is caught in it, and feels
  // it whole wherever the view is.
  shake(tier: Shake, x: number, z: number, own = false): void {
    if (!this.shakeOn) return;
    let k = 1;
    if (!own) {
      const d = Math.hypot(x - this.tx, z - this.tz);
      k = SHAKE_OTHER * Math.min(1, Math.max(0, 1 - (d - SHAKE_NEAR) / SHAKE_FADE));
    }
    if (k <= 0) return;
    this.trauma = Math.max(this.trauma, Math.min(SHAKE_CEIL[tier], this.trauma + SHAKE_KICK[tier] * k));
  }

  // Moves the rendered camera by the shake, rows the scene's height in its pixels. Called
  // after the frame's picking and before it is drawn; unshake puts the camera back, so aim,
  // the minimap and the next frame's picking never see it.
  beginShake(dt: number, rows: number): void {
    this.trauma = Math.max(0, this.trauma - dt / SHAKE_DECAY);
    if (!this.shakeOn || this.trauma <= 0) return;
    const t = performance.now() / 1000, a = SHAKE_PX * this.trauma * this.trauma;
    // Two unrelated sums of sines: a tremble, not a regular wobble.
    const ox = Math.round(a * (Math.sin(t * 53.1) + Math.sin(t * 31.7 + 1.3)) / 2);
    const oy = Math.round(a * (Math.sin(t * 47.3 + 2.1) + Math.sin(t * 27.9 + 0.4)) / 2);
    if (!ox && !oy) return;
    const px = 2 * Math.tan(FOV / 2 * Math.PI / 180) * this.controls.distance / Math.max(1, rows);
    const e = this.cam.matrixWorld;
    this.shaken.setFromMatrixColumn(e, 0).multiplyScalar(ox * px);
    this.shaken.add(this.axis.setFromMatrixColumn(e, 1).multiplyScalar(oy * px));
    this.cam.position.add(this.shaken);
    this.cam.updateMatrixWorld();
  }

  endShake(): void {
    if (!this.shaken.lengthSq()) return;
    this.cam.position.sub(this.shaken);
    this.cam.updateMatrixWorld();
    this.shaken.set(0, 0, 0);
  }

  update(dt: number): void {
    if (this.pending.x || this.pending.z) {
      const t = this.controls.getTarget(this.t, true);
      this.center(t.x + this.pending.x, t.z + this.pending.z, false);
      this.pending.x = this.pending.z = 0;
    }
    this.controls.update(dt);
    this.cam.updateMatrixWorld();
  }

  // The ground point (at height h) under a screen pixel, or null when the ray misses.
  groundAt(px: number, py: number, w: number, hgt: number, h = 0, out = new THREE.Vector3()): THREE.Vector3 | null {
    this.setRay(px, py, w, hgt);
    this.plane.constant = -h;
    return this.ray.ray.intersectPlane(this.plane, out);
  }

  setRay(px: number, py: number, w: number, h: number): THREE.Ray {
    this.ndc.set((px / w) * 2 - 1, -(py / h) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.cam);
    return this.ray.ray;
  }

  // The four ground corners of the view, for the minimap (tl, tr, br, bl).
  viewQuad(w: number, h: number): [number, number][] {
    const pts: [number, number][] = [];
    const corners: [number, number][] = [[0, 0], [w, 0], [w, h], [0, h]];
    for (const [x, y] of corners) {
      let p: THREE.Vector3 | null = null;
      for (let yy = y; yy <= h && !p; yy += h / 8) p = this.groundAt(x, yy, w, h, 0, this.hit);
      pts.push(p ? [p.x, p.z] : [this.tx, this.tz]);
    }
    return pts;
  }

  // Ground distance across the view, for sizing the shadow frustum.
  span(): number { return this.dist * 1.15; }
}
