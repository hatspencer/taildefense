// Small inline SVG icons for the ability slots, by slot (and on Q by the weapon whose ultimate it
// is), never by the ability's name: a weapon art on F still shows the dash's arrow. Drawn on a
// 32 box with square caps and crisp edges in the HUD's muted palette, so they read as pixel art
// at slot size (26 to 44 px): bold shapes, and few of them.
const S = (body: string, col: string) =>
  `<svg viewBox="0 0 32 32" width="34" height="34" fill="none" stroke="${col}" stroke-width="2.5" stroke-linecap="square" stroke-linejoin="miter" shape-rendering="crispEdges">${body}</svg>`;

// Shift, F and V: the grenade, the dash (or the weapon art in hand) and the airstrike.
const GRENADE = S('<circle cx="15" cy="19" r="8" fill="#3b4428"/><path d="M13 11h5v-3h-5zM18 9l6-3"/><path d="M11 18h8M15 14v10" stroke-width="1.5"/>', '#a8b874');
const DASH = S('<path d="M13 11h7V4l10 12-10 12v-7h-7z" fill="#2f5a52"/><path d="M2 9h6M4 16h5M2 23h6" stroke-width="3"/>', '#6cc4ac');
const STRIKE = S('<path d="M16 3v12M10 9l6 6 6-6"/><circle cx="16" cy="23" r="6" fill="#4a1c12"/><path d="M8 23h-4M28 23h-4M16 31v-2"/>', '#c85a3c');
export const TAUNT_ICON = S('<path d="M5 13h5l11-6v18l-11-6h-5z" fill="#4a2a1c"/><path d="M10 19l2 7h3l-1-7"/><path d="M25 11l3-2M26 16h4M25 21l3 2" stroke-width="2"/>', '#d98a62');

// Q: one icon per weapon's ultimate, indexed as Ultimates is, all of one family: a gold glyph of
// what it does inside gold corner brackets, which no other slot has.
const U = (body: string) =>
  S(`<path d="M1 5V1h4M27 1h4v4M31 27v4h-4M5 31H1v-4" stroke="#d8a82a" stroke-width="2.5"/>${body}`, '#f0c040');
const ULTS = [
  // Dead Eye: an eye, its pupil the mark.
  U('<path d="M3 16c6-9 20-9 26 0-6 9-20 9-26 0z" fill="#4a3410" stroke-width="3"/><rect x="12" y="12" width="8" height="8" fill="#e8502c" stroke="none"/>'),
  // Dragon's breath: a flame.
  U('<path d="M16 3c2 6 9 8 9 16a9 9 0 0 1-18 0c0-5 2-7 5-9 0 3 1 6 3 6-1-5 0-9 1-13z" fill="#8a3410" stroke-width="3"/><path d="M16 28a4 4 0 0 1-4-4c0-3 2-4 4-7 2 3 4 4 4 7a4 4 0 0 1-4 4z" fill="#f0c040" stroke="none"/>'),
  // Run and gun: a lightning bolt, for the speed and the rate.
  U('<path d="M20 2L8 18h8l-4 12 13-17h-8z" fill="#8a6010" stroke-width="2.5"/>'),
  // Railgun: a beam through the coils.
  U('<path d="M6 8h4v16H6zM14 8h4v16h-4zM22 8h4v16h-4z" fill="#6a4a10"/><path d="M2 16h28" stroke="#f4e6b0" stroke-width="4"/>'),
  // Overdrive: the minigun's barrels end on, red-hot.
  U('<circle cx="16" cy="16" r="12" fill="#b8381f" stroke-width="3"/><path d="M14 6h4v4h-4zM22 11h4v4h-4zM22 18h4v4h-4zM14 22h4v4h-4zM6 18h4v4H6zM6 11h4v4H6zM14 14h4v4h-4z" fill="#2a1a08" stroke="none"/>'),
  // Cluster MIRV: one shell splitting into bomblets.
  U('<path d="M12 3h8v9h-8z" fill="#8a6010"/><path d="M16 13v7M13 13l-6 7M19 13l6 7" stroke-width="2"/><path d="M4 21h6v6H4zM13 22h6v6h-6zM22 21h6v6h-6z" fill="#e8502c" stroke="none"/>'),
  // Berserk: crossed crowbars.
  U('<path d="M5 27L24 6l3 4M27 27L8 6 5 10" stroke-width="4"/>'),
  // Crimson Tempest: a crimson sweep.
  U('<path d="M3 24C6 8 22 3 30 7 20 8 12 14 9 28z" fill="#b8381f" stroke="#e8502c" stroke-width="2.5"/><path d="M19 20h4v4h-4zM25 14h3v3h-3z" fill="#e8502c" stroke="none"/>'),
  // Worldsplitter: the blade driven into cracking ground.
  U('<path d="M13 2h6v18h-6z" fill="#8a6010"/><path d="M8 7h16" stroke-width="3"/><path d="M2 21h28" stroke-width="2.5"/><path d="M16 22l-4 4 2 3M17 22l5 6M8 22l-3 5M24 22l4 4" stroke="#e8502c" stroke-width="2.5"/>'),
];

// The icon of ability slot 0 to 3; weapon is, for Q, the weapon whose ultimate it is. One icon
// for every ultimate would be `return ULTS[0]` on the slot 0 line.
export function abilityIcon(slot: number, weapon: number): string {
  if (slot === 0) return ULTS[weapon] ?? ULTS[0];
  return [GRENADE, DASH, STRIKE][slot - 1] ?? '';
}

// Weather glyphs for the top bar, 16px, by weather kind (0 clear .. 4 snow, 5 drizzle, 6 thunder shower, 7 heavy snow).
const W = (body: string) =>
  `<svg viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges">${body}</svg>`;
const WEATHER = [
  W('<rect x="5" y="5" width="6" height="6" fill="#e0a63a"/><path d="M8 1v2M8 13v2M1 8h2M13 8h2M3 3h1v1H3zM12 3h1v1h-1zM3 12h1v1H3zM12 12h1v1h-1z" stroke="#e0a63a" fill="#e0a63a"/>'),
  W('<path d="M2 4h10M4 7h11M1 10h9M5 13h9" stroke="#a8a690" stroke-width="2"/>'),
  W('<path d="M3 3h9v2h2v3H2V5h1z" fill="#8a9298"/><path d="M4 10v2M8 11v2M12 10v2M6 13v2M10 14v1" stroke="#5fb09a" stroke-width="1.5"/>'),
  W('<path d="M3 2h9v2h2v3H2V4h1z" fill="#6a6f74"/><path d="M8 7l-3 4h3l-2 4 5-6H8l2-2z" fill="#f4c25c"/>'),
  W('<path d="M8 3v10M3 8h10M5 5l6 6M11 5l-6 6" stroke="#d9d1b3" stroke-width="1.5"/><rect x="7" y="7" width="2" height="2" fill="#2d3123"/>'),
  W('<path d="M3 4h9v2h2v3H2V6h1z" fill="#9aa2a6"/><path d="M5 11v1M10 12v1M7 14v1" stroke="#5fb09a" stroke-width="1.5"/>'),
  W('<path d="M3 3h9v2h2v3H2V5h1z" fill="#8a9298"/><path d="M9 8l-2 3h2l-1 3 3-4H9l1-2z" fill="#f4c25c"/><path d="M4 10v2M12 10v2" stroke="#5fb09a" stroke-width="1.5"/>'),
  W('<path d="M3 2h9v2h2v3H2V4h1z" fill="#9aa2a6"/><path d="M4 9h1v1H4zM9 9h1v1H9zM6 11h1v1H6zM12 11h1v1h-1zM3 13h1v1H3zM8 13h1v1H8zM11 14h1v1h-1z" fill="#eef2f6" stroke="#eef2f6"/>'),
];

export function weatherIcon(kind: number): string {
  return WEATHER[kind] ?? WEATHER[0];
}
