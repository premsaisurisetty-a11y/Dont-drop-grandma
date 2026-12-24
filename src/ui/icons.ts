/**
 * The game's own icon set: drawn for this project on a 24 px grid with thick round strokes, so it
 * matches the chunky outlines of the interface and never depends on a platform's emoji.
 * `s` = stroked shape, `f` = filled shape. Colour follows the text (currentColor).
 */
const S = (d: string) => `<path class="s" d="${d}"/>`;
const F = (d: string) => `<path class="f" d="${d}"/>`;

const ICONS = {
  play: F('M7 4.6c0-1.3 1.4-2 2.5-1.3l10 6.7c1 .7 1 2.2 0 2.9l-10 6.8C8.4 20.4 7 19.7 7 18.4z'),
  friends: F('M8.5 11a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM2 19.5c0-4 2.9-6.5 6.5-6.5s6.5 2.5 6.5 6.5z') + S('M16 4.7a3 3 0 0 1 0 5.8M18 13.8c2.4.8 3.8 2.8 3.8 5.5'),
  settings: S('M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z') + S('M12 2.8v2.7M12 18.5v2.7M2.8 12h2.7M18.5 12h2.7M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9'),
  controls: S('M7.5 7h9a5 5 0 0 1 4.9 5.9l-.6 3.3a2.5 2.5 0 0 1-4.3 1.2L14.3 15H9.7l-2.2 2.4a2.5 2.5 0 0 1-4.3-1.2l-.6-3.3A5 5 0 0 1 7.5 7zM8 9.7v3M6.5 11.2h3') + F('M16.2 12.4a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z'),
  trophy: F('M7 3h10v6a5 5 0 0 1-10 0z') + S('M7 5H3.5c0 3 1.3 5 3.8 5.3M17 5h3.5c0 3-1.3 5-3.8 5.3M12 14.5V18M8 20.5h8'),
  heart: F('M12 20.3C6 16.3 3 13 3 9.3A4.7 4.7 0 0 1 12 7a4.7 4.7 0 0 1 9 2.3c0 3.7-3 7-9 11z'),
  heartEmpty: S('M12 19.5C6.5 15.8 4 12.8 4 9.5A4 4 0 0 1 12 8a4 4 0 0 1 8 1.5c0 3.3-2.5 6.3-8 10z'),
  star: F('M12 2.8l2.7 5.7 6.2.8-4.6 4.3 1.2 6.2L12 16.8l-5.5 3 1.2-6.2L3.1 9.3l6.2-.8z'),
  cookie: F('M12 3a9 9 0 1 0 9 9 3.5 3.5 0 0 1-4.3-3.6A3.7 3.7 0 0 1 12.3 4a4 4 0 0 1-.3-1z') + '<g class="cut"><circle cx="8.5" cy="10" r="1.3"/><circle cx="13" cy="13.5" r="1.4"/><circle cx="8.7" cy="15.5" r="1.2"/></g>',
  clock: S('M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 7.5V12l3 2'),
  flag: F('M6 4h11.5l-2.5 4 2.5 4H6z') + S('M6 3.5v17'),
  drop: S('M12 3v9M8 8.5l4 4 4-4') + S('M4 19.5h16') + S('M7.5 16l-1-1M16.5 16l1-1'),
  hands: F('M4 11.5V8.3a1.4 1.4 0 0 1 2.8 0v2.2l.4-4.4a1.4 1.4 0 0 1 2.8.2l-.2 4.2 3.3 4.3c.8 1 .8 2.3 0 3.3L11.5 20H7.2C5.2 18.5 4 15 4 11.5z') + S('M14.5 8.8l1.7-1.7M17 12h2.8M15 5.5L15.5 3'),
  check: S('M4.5 12.8l5 5L19.5 7'),
  cross: S('M6 6l12 12M18 6L6 18'),
  left: F('M16 5v14L5.5 12z'),
  right: F('M8 5v14l10.5-7z'),
  ring: S('M12 19a7 7 0 1 0 0-14 7 7 0 0 0 0 14z'),
  back: S('M11 5l-7 7 7 7M4.5 12H20'),
  retry: S('M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.8 3.3v4.2h-4.2'),
  home: F('M12 3.2l9 7.6c.6.5.2 1.5-.6 1.5H19v6.5c0 1-.7 1.7-1.7 1.7H14.5V15h-5v5.5H6.7c-1 0-1.7-.7-1.7-1.7v-6.5H3.6c-.8 0-1.2-1-.6-1.5z'),
  endless: S('M12 12c-2-3-3.6-4.3-5.5-4.3a4.3 4.3 0 0 0 0 8.6c1.9 0 3.5-1.3 5.5-4.3s3.6-4.3 5.5-4.3a4.3 4.3 0 0 1 0 8.6c-1.9 0-3.5-1.3-5.5-4.3z'),
  bingo: S('M4 5.5h16v13H4zM9.3 5.5v13M14.7 5.5v13M4 12h16') + F('M12 10.2a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17.3 16.8a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8zM6.7 16.8a1.4 1.4 0 1 0 0-2.8 1.4 1.4 0 0 0 0 2.8z'),
  copy: S('M9 8.5h9.5V20H9z') + S('M6 15.5H4.5V4H14v1.5'),
  crown: F('M3.5 7.5l4.6 3.7L12 4.8l3.9 6.4 4.6-3.7-1.7 10.2H5.2z') + S('M6 20.3h12'),
  person: F('M12 11.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c0-4.3 3.3-7 7.5-7s7.5 2.7 7.5 7z'),
  bot: F('M6 8.5h12c1.4 0 2.5 1.1 2.5 2.5v6c0 1.4-1.1 2.5-2.5 2.5H6A2.5 2.5 0 0 1 3.5 17v-6c0-1.4 1.1-2.5 2.5-2.5z') + S('M12 8V4.5') + '<g class="cut"><circle cx="8.7" cy="13.7" r="1.5"/><circle cx="15.3" cy="13.7" r="1.5"/></g>',
  pause: F('M6.5 4.5h3.2v15H6.5zM14.3 4.5h3.2v15h-3.2z'),
  sound: F('M3.5 9.3h3.8L12 5v14l-4.7-4.3H3.5z') + S('M15.5 9.3a4 4 0 0 1 0 5.4M18 6.8a7.5 7.5 0 0 1 0 10.4'),
  mute: F('M3.5 9.3h3.8L12 5v14l-4.7-4.3H3.5z') + S('M16 9.5l5 5M21 9.5l-5 5'),
  info: S('M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 11v5') + F('M12 8.8a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z'),
  lock: F('M5.5 10.5h13v9.5h-13z') + S('M8.3 10V7.5a3.7 3.7 0 0 1 7.4 0V10'),
  bolt: F('M13.5 2.5L5 13.5h5.5L9.5 21.5 19 10h-6z'),
  link: S('M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1'),
  car: F('M5.3 11L7 7c.3-.8 1-1.2 1.8-1.2h6.4c.8 0 1.5.4 1.8 1.2l1.7 4c1.2.3 2 1.2 2 2.5v4H3.3v-4c0-1.3.8-2.2 2-2.5z') + '<g class="cut"><circle cx="7.3" cy="14.3" r="1.3"/><circle cx="16.7" cy="14.3" r="1.3"/></g>' + S('M6.5 18.5v1.5M17.5 18.5v1.5'),
  lorry: F('M2.5 5.5h12v11h-12zM15.7 9h3.2l2.8 3.7v3.8h-6z') + F('M7 20a2.2 2.2 0 1 0 0-4.4A2.2 2.2 0 0 0 7 20zM17.5 20a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z'),
  bike: S('M5.5 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18.5 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM5.5 16l4-5.5h5.5l3.5 5.5M13.5 7H16l1.5 4'),
  wig: F('M4 16.5c-1.5-6 2-12 8-12s9.5 6 8 12c-.8 1.7-2.8 1.5-3.2-.3-.4-2.2-1.3-4-2.3-5-2 1.6-5 2-7 1.5-.3 1.2-.3 2.3-.4 3.5-.3 1.8-2.4 2-3.1.3z') + F('M12 5.5a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z'),
  sneeze: S('M4 9h8.5a2.7 2.7 0 1 0-2.6-3.5M3 13h14a2.7 2.7 0 1 1-2.6 3.5M5 17h5'),
  sway: S('M4 8.5h15M15.5 5l3.5 3.5-3.5 3.5M20 15.5H5M8.5 12L5 15.5 8.5 19'),
  sleep: S('M4.5 5h6l-6 7h6M13 12.5h6l-6 7h6'),
  eye: S('M2.8 12S6 6 12 6s9.2 6 9.2 6-3.2 6-9.2 6-9.2-6-9.2-6z') + F('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z'),
  party: F('M3.5 20.5l5-12 7 7z') + S('M14 8c0-2 1-3.2 3-3.7M16.5 11.5c1.8-.6 3.2-.2 4.2 1M12.5 4.5V3M20 8.5l1-1'),
  road: S('M8 3.5L4 20.5M16 3.5l4 17M12 4.5v2.5M12 11v2.5M12 17.5V20'),
  calm: S('M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM8 13.5c1 1.7 2.4 2.5 4 2.5s3-.8 4-2.5M7.5 9.8h2.3M14.2 9.8h2.3'),
} as const;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export function icon(name: IconName, cls = ''): string {
  return `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${ICONS[name]}</svg>`;
}

/** Fill every `<i data-icon="name">` in the page's own markup. */
export function hydrateIcons(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('i[data-icon]').forEach((el) => {
    el.outerHTML = icon(el.dataset.icon as IconName);
  });
}

const BADGE = [
  '<path d="M12 3.5L21.5 20h-19z"/>', // triangle
  '<circle cx="12" cy="12" r="9"/>',
  '<rect x="3.8" y="3.8" width="16.4" height="16.4" rx="2"/>',
  '<path d="M12 1.8L22.2 12 12 22.2 1.8 12z"/>', // diamond
];
export const TEAM_NAMES = ['Red', 'Blue', 'Green', 'Yellow'];
export const TEAM_SHAPES = ['triangle', 'circle', 'square', 'diamond'];
const TEAM_HEX = ['#e6463c', '#3c7ee6', '#3cbf5a', '#f2c230'];

/** Team colour AND shape, the same shapes as the floor markers, so nobody has to tell colours apart. */
export function teamBadge(slot: number): string {
  return `<svg class="badge" viewBox="0 0 24 24" role="img" aria-label="${TEAM_NAMES[slot]} ${TEAM_SHAPES[slot]}" fill="${TEAM_HEX[slot]}">${BADGE[slot] ?? BADGE[1]}</svg>`;
}
