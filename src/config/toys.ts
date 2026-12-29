import { TUNING } from './tuning';

/** The same shape as TUNING.toys, with plain numbers, so other sets can be tried (src/dev/ToyPresets.ts). */
type Loose<T> = { readonly [K in keyof T]: T[K] extends number ? number : T[K] extends boolean ? boolean : Loose<T[K]> };
export type Toys = Loose<typeof TUNING.toys>;
export type ToyKind = 'truck' | 'ball';

/** What the game ships with. */
export const SHIPPED_TOYS: Toys = TUNING.toys;
