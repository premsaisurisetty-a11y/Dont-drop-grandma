import type { RunStats } from '../core/types';
import type { Volumes } from '../audio/AudioManager';

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  icon: string;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', name: 'First Delivery', desc: 'Get Grandma to the front door', icon: '📦' },
  { id: 'favourite', name: "Grandma's Favourite", desc: 'Earn 3 stars', icon: '⭐' },
  { id: 'nodrop', name: 'No Drop Master', desc: 'Finish without a single drop', icon: '🧤' },
  { id: 'teamwork', name: 'Perfect Teamwork', desc: 'Teamwork score of 90+', icon: '🤝' },
  { id: 'hero', name: 'Emergency Hero', desc: 'Catch a slipping Grandma', icon: '🦸' },
  { id: 'wig', name: 'Wig Rescuer', desc: "Bring back Grandma's flying wig", icon: '💇' },
  { id: 'cookies', name: 'Cookie Collector', desc: 'Grab every cookie in one run', icon: '🍪' },
  { id: 'speedy', name: 'Speedy Delivery', desc: 'Finish in under 45 seconds', icon: '⚡' },
  { id: 'zen', name: 'Zero Rage Run', desc: 'Finish without Grandma getting annoyed (rage < 25)', icon: '😇' },
  { id: 'squad', name: 'Full Squad', desc: 'Finish with a team of four', icon: '👨‍👩‍👧‍👦' },
];

export interface Progress {
  bestTime: number | null;
  bestStars: number;
  totalCookies: number;
  deliveries: number;
  achievements: string[];
  aiTeammates: number;
  volumes: Volumes;
}

const KEY = 'ddg.progress.v1';

const defaults = (): Progress => ({
  bestTime: null,
  bestStars: 0,
  totalCookies: 0,
  deliveries: 0,
  achievements: [],
  aiTeammates: 1,
  volumes: { master: 0.8, music: 0.6, sfx: 0.9, voice: 0.9, muted: false },
});

/**
 * Local-only progress (no accounts). localStorage can be missing or throw
 * (private mode, sandboxed frames), so every access is guarded and the game
 * keeps working from memory if storage is unavailable.
 */
export class ProgressManager {
  data: Progress;

  constructor() {
    this.data = defaults();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = { ...defaults(), ...JSON.parse(raw) };
      this.data.volumes = { ...defaults().volumes, ...this.data.volumes };
    } catch {
      /* storage unavailable */
    }
  }

  save(): void {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* storage unavailable */
    }
  }

  /** Unlocks an achievement; returns it if it is new. */
  unlock(id: string): Achievement | null {
    if (this.data.achievements.includes(id)) return null;
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (!a) return null;
    this.data.achievements.push(id);
    this.save();
    return a;
  }

  /** Records a finished run; returns newly unlocked achievements and whether it's a new best time. */
  recordWin(s: RunStats): { unlocked: Achievement[]; newBest: boolean } {
    const d = this.data;
    d.deliveries++;
    d.totalCookies += s.cookies;
    d.bestStars = Math.max(d.bestStars, s.stars);
    const newBest = d.bestTime === null || s.time < d.bestTime;
    if (newBest) d.bestTime = s.time;
    const ids: string[] = ['first'];
    if (s.stars === 3) ids.push('favourite');
    if (s.drops === 0) ids.push('nodrop');
    if (s.teamwork >= 90) ids.push('teamwork');
    if (s.cookies === s.cookiesTotal) ids.push('cookies');
    if (s.time < 45) ids.push('speedy');
    if (s.maxRage < 25) ids.push('zen');
    if (s.teamSize === 4) ids.push('squad');
    const unlocked = ids.map((id) => this.unlock(id)).filter((a): a is Achievement => !!a);
    this.save();
    return { unlocked, newBest };
  }
}

/** Pure star/score helpers live in the sim; this module only remembers things. */
export const formatTime = (t: number): string => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};
