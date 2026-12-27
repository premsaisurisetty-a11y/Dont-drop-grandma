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
  /** 'auto' picks a level by itself from how fast frames arrive */
  quality: Quality;
  /** where 'auto' settled last time on this device, so the next visit starts there (0 = best) */
  autoStep: number;
}

export const defaultSettings = (): Settings => ({ sensitivity: 1, shake: 0.5, reducedMotion: 'auto', subtitles: true, quality: 'auto', autoStep: 0 });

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
    autoStep: Math.round(num(r.autoStep, 0, 4, d.autoStep)),
  };
}

/** What a graphics level looks like. Pictures only: nothing here may reach the simulation. */
export interface QualityPlan {
  /** drawing resolution per CSS pixel */
  ratio: number;
  shadows: boolean;
  shadowMap: number;
  fewEffects: boolean;
  /**
   * A decorative prop is left out once it is further away than its own size times this, about
   * 800 / detail pixels on a 1080-line screen. Never applied to anything you can bump into.
   */
  detail: number;
}

/** What each graphics level means. `auto` moves between the steps below by itself (src/rendering/AutoQuality.ts). */
export function qualityPlan(q: Quality, deviceRatio: number, autoStep = 0): QualityPlan {
  const top = Math.min(deviceRatio, 1.75);
  const low: QualityPlan = { ratio: Math.min(0.75, top), shadows: false, shadowMap: 512, fewEffects: true, detail: 40 };
  const medium: QualityPlan = { ratio: Math.min(1, top), shadows: true, shadowMap: 1024, fewEffects: false, detail: 80 };
  switch (q) {
    case 'low':
      return low;
    case 'medium':
      return medium;
    case 'high':
      return { ratio: top, shadows: true, shadowMap: 2048, fewEffects: false, detail: 160 };
    default:
      return [
        { ...medium, ratio: top, detail: 110 },
        { ...medium, ratio: Math.min(1.25, top) },
        medium,
        { ...medium, ratio: Math.min(0.8, top), shadowMap: 512, fewEffects: true, detail: 55 },
        low,
      ][autoStep] ?? low;
  }
}
