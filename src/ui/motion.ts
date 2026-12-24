import type { MotionSetting } from '../config/settings';

/** True when the device asks for less motion: cues keep their colour and shape but stop pulsing. */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The game's own setting wins; 'auto' follows the device. */
export function wantsStill(setting: MotionSetting): boolean {
  return setting === 'auto' ? prefersReducedMotion() : setting === 'on';
}
