import type { GrandmaMood } from '../core/types';

/** A small drawn Grandma (original SVG): stands in for the live 3D portrait, and reacts on the result screens. */
export type FaceMood = GrandmaMood | 'SNEEZE' | 'TANTRUM';

const MOUTH: Partial<Record<FaceMood, string>> = {
  HAPPY: '<path class="ln" d="M40 73q10 10 20 0"/>',
  CELEBRATING: '<path d="M38 70h24q-2 14-12 14T38 70z" fill="#8c2f39"/>',
  CONFUSED: '<path class="ln" d="M42 76q6-5 9 0t8-1"/>',
  SCARED: '<ellipse cx="50" cy="77" rx="6" ry="6" fill="#8c2f39"/>',
  PANICKING: '<ellipse cx="50" cy="77" rx="9" ry="10" fill="#8c2f39"/>',
  ANNOYED: '<path class="ln" d="M42 76h16"/>',
  ANGRY: '<path class="ln" d="M40 79q10-9 20 0"/>',
  TANTRUM: '<path d="M38 82q12-18 24 0z" fill="#8c2f39"/>',
  SLEEPING: '<ellipse cx="50" cy="76" rx="4" ry="3" fill="#8c2f39"/>',
  SNEEZE: '<ellipse cx="50" cy="77" rx="5" ry="8" fill="#8c2f39"/>',
};
const BROW: Partial<Record<FaceMood, [number, number]>> = { ANNOYED: [5, 0], ANGRY: [9, 0], TANTRUM: [11, 0], SCARED: [-7, -4], PANICKING: [-9, -6], CONFUSED: [-6, 0] };

export function grandmaFace(mood: FaceMood = 'CALM'): string {
  const [tilt, lift] = BROW[mood] ?? [0, 0];
  const shut = mood === 'SLEEPING' || mood === 'SNEEZE';
  const eye = (x: number) => (shut ? `<path class="ln" d="M${x - 5} 56q5 4 10 0"/>` : `<circle cx="${x}" cy="56" r="${mood === 'PANICKING' || mood === 'SCARED' ? 4.6 : 3.8}" fill="#2b1840"/>`);
  return `<svg class="gface" viewBox="0 0 100 100" role="img" aria-label="Grandma: ${mood.toLowerCase()}">
<g fill="#d8d3e2" stroke="#2b1840" stroke-width="3"><circle cx="50" cy="15" r="11"/><path d="M18 58c-6-26 12-38 32-38s38 12 32 38c-3 9-9 9-10 1H28c-1 8-7 8-10-1z"/></g>
<path d="M27 50c2-12 12-17 23-17s21 5 23 17c2 25-9 41-23 41S25 75 27 50z" fill="#eab98a" stroke="#2b1840" stroke-width="3"/>
<circle cx="33" cy="69" r="5" fill="#f2644f" opacity=".55"/><circle cx="67" cy="69" r="5" fill="#f2644f" opacity=".55"/>
${eye(39)}${eye(61)}
<g fill="none" stroke="#2b1840" stroke-width="3"><circle cx="39" cy="56" r="9.5"/><circle cx="61" cy="56" r="9.5"/><path d="M48.5 55h3"/></g>
<g stroke="#8f889c" stroke-width="4" stroke-linecap="round"><path d="M32 ${43 + lift}h12" transform="rotate(${tilt} 38 43)"/><path d="M56 ${43 + lift}h12" transform="rotate(${-tilt} 62 43)"/></g>
${MOUTH[mood] ?? '<path class="ln" d="M42 75q8 5 16 0"/>'}</svg>`;
}
