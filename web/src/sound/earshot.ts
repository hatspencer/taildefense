// How loud a sound d tiles from the listener is, with the camera dist tiles from the ground:
// loud at its source, reach how far it carries (1 a usual sound's), far how far off it sounds
// (0..1, for the distance filter). null past earshot, seven times its reference distance: not
// heard at all. Sound.place adds the pan.
export function earshot(d: number, dist: number, loud: number, reach = 1): { vol: number; far: number } | null {
  const ref = (7 + dist * 0.3) * reach;
  if (d > ref * 7) return null;
  // Zoomed far out, the whole map is quieter: the ears go up with the camera.
  const zoom = 1 - 0.35 * Math.min(1, Math.max(0, (dist - 12) / 63));
  return { vol: loud * zoom / (1 + Math.pow(d / ref, 1.4)), far: Math.min(1, d / (ref * 5)) };
}
