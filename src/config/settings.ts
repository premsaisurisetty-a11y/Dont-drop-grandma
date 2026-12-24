/** What the player can change on the Settings screen (sound levels live in `Volumes`). Plain data, no DOM. */
export type Quality = 'auto' | 'low' | 'medium' | 'high';
export type MotionSetting = 'auto' | 'on' | 'off';

export interface Settings {
  /** camera speed multiplier for mouse, touch and arrow keys */
  sensitivity: number;
  /** camera shake on bumps and falls, 0..1 */
  shake: number;
  /** 'auto' follows the device's own "reduce motion" setting */
  reducedMotion: MotionSetting;
  /** Grandma's speech bubbles */
  subtitles: boolean;
  /** 'auto' lowers the resolution by itself when frames are slow */
  quality: Quality;
}

export const defaultSettings = (): Settings => ({ sensitivity: 1, shake: 0.5, reducedMotion: 'auto', subtitles: true, quality: 'auto' });

const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Saved settings come from the player's browser: keep what makes sense, replace the rest. */
export function cleanSettings(raw: unknown): Settings {
  const d = defaultSettings();
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  return {
    sensitivity: num(r.sensitivity, 0.3, 2, d.sensitivity),
    shake: num(r.shake, 0, 1, d.shake),
    reducedMotion: oneOf(r.reducedMotion, ['auto', 'on', 'off'], d.reducedMotion),
    subtitles: typeof r.subtitles === 'boolean' ? r.subtitles : d.subtitles,
    quality: oneOf(r.quality, ['auto', 'low', 'medium', 'high'], d.quality),
  };
}

/** What each graphics level means. `auto` starts at the top and lets the frame rate decide the resolution. */
export function qualityPlan(q: Quality, deviceRatio: number): { ratio: number; adapt: boolean; shadows: boolean; shadowMap: number; fewEffects: boolean } {
  const top = Math.min(deviceRatio, 1.75);
  switch (q) {
    case 'low':
      return { ratio: Math.min(0.75, top), adapt: false, shadows: false, shadowMap: 512, fewEffects: true };
    case 'medium':
      return { ratio: Math.min(1, top), adapt: false, shadows: true, shadowMap: 1024, fewEffects: false };
    case 'high':
      return { ratio: top, adapt: false, shadows: true, shadowMap: 2048, fewEffects: false };
    default:
      return { ratio: top, adapt: true, shadows: true, shadowMap: 1024, fewEffects: false };
  }
}
