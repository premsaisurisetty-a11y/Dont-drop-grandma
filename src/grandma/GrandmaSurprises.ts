import type { DialogueKey } from './DialogueSystem';

export type SurpriseKind = 'sneeze' | 'shift' | 'reach' | 'doze' | 'look';

export interface SurpriseState {
  kind: SurpriseKind;
  phase: 'warn' | 'act';
  timer: number;
  dir: number; // -1 / +1 side
}

const DEF: Record<SurpriseKind, { warn: number; act: number; warnLine: DialogueKey; actLine: DialogueKey | null }> = {
  sneeze: { warn: 1.1, act: 0.25, warnLine: 'sneezeWarn', actLine: 'sneeze' },
  shift: { warn: 0.9, act: 2.2, warnLine: 'shiftWarn', actLine: null },
  reach: { warn: 0.9, act: 1.8, warnLine: 'reachWarn', actLine: null },
  doze: { warn: 0.8, act: 3.5, warnLine: 'dozeWarn', actLine: null },
  look: { warn: 0.7, act: 0.9, warnLine: 'lookWarn', actLine: null },
};

export interface SurpriseOutput {
  /** torque in chair-local axes (x = pitch, z = roll, y = yaw), N·m */
  torque: { x: number; y: number; z: number };
  /** one-shot local torque impulse */
  impulse: { x: number; y: number; z: number } | null;
  say: DialogueKey | null;
}

/**
 * Grandma's unexpected movements. Always telegraphed (a warning line + HUD icon)
 * before they push the chair, so they stay fair. Pure apart from its own state + rng.
 */
export class GrandmaSurprises {
  current: SurpriseState | null = null;
  private cooldown: number;

  constructor(
    private rng: () => number,
    private minGap = 8,
    private maxGap = 14,
  ) {
    this.cooldown = this.nextGap() * 0.5 + 3;
  }

  private nextGap(): number {
    return this.minGap + this.rng() * (this.maxGap - this.minGap);
  }

  reset(): void {
    this.current = null;
    this.cooldown = this.nextGap();
  }

  /** `strength` grows with rage. `active` = being carried and not in an emergency. */
  update(dt: number, active: boolean, strength: number, reachDir: number): SurpriseOutput {
    const out: SurpriseOutput = { torque: { x: 0, y: 0, z: 0 }, impulse: null, say: null };
    if (!this.current) {
      if (!active) return out;
      this.cooldown -= dt;
      if (this.cooldown > 0) return out;
      const kinds: SurpriseKind[] = ['sneeze', 'shift', 'reach', 'doze', 'look'];
      const kind = kinds[Math.floor(this.rng() * kinds.length)]!;
      const dir = kind === 'reach' ? reachDir || 1 : this.rng() < 0.5 ? -1 : 1;
      this.current = { kind, phase: 'warn', timer: DEF[kind].warn, dir };
      out.say = DEF[kind].warnLine;
      return out;
    }
    const c = this.current;
    c.timer -= dt;
    if (c.phase === 'warn') {
      if (c.timer <= 0) {
        c.phase = 'act';
        c.timer = DEF[c.kind].act;
        out.say = DEF[c.kind].actLine;
        if (c.kind === 'sneeze') out.impulse = { x: -22 * strength, y: 0, z: 0 }; // lurch forward
        if (c.kind === 'look') out.impulse = { x: 0, y: 8 * c.dir * strength, z: -6 * c.dir * strength };
      }
      return out;
    }
    const total = DEF[c.kind].act;
    const k = Math.sin(Math.PI * Math.min(1, 1 - c.timer / total)); // ease in/out
    switch (c.kind) {
      case 'shift':
        out.torque.z = -c.dir * 95 * strength * k; // lean to one side
        break;
      case 'reach':
        out.torque.z = -c.dir * 80 * strength * k;
        out.torque.x = -35 * strength * k;
        break;
      case 'doze':
        out.torque.z = Math.sin((total - c.timer) * 5) * 60 * strength;
        break;
    }
    if (c.timer <= 0) {
      this.current = null;
      this.cooldown = this.nextGap();
    }
    return out;
  }
}
