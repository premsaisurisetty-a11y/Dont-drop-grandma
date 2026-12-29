import { TUNING } from './tuning';

/** The same shape as TUNING.impact, with plain numbers, so other sets can be tried (src/dev/ImpactPresets.ts). */
type Loose<T> = { readonly [K in keyof T]: T[K] extends number ? number : T[K] extends boolean ? boolean : Loose<T[K]> };
export type Impact = Loose<typeof TUNING.impact>;

/** What the game ships with. */
export const SHIPPED_IMPACT: Impact = TUNING.impact;
