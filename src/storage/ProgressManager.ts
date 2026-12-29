import type { RunStats } from '../core/types';
import type { Volumes } from '../audio/AudioManager';
import { isDifficulty, type Difficulty } from '../config/difficulty';
import { cleanSettings, defaultSettings, type Settings } from '../config/settings';
import type { IconName } from '../ui/icons';
import type { Lesson } from '../ui/MachineCoach';

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  icon: IconName;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first', name: 'First Delivery', desc: 'Get Grandma to the bingo hall', icon: 'home' },
  { id: 'favourite', name: "Grandma's Favourite", desc: 'Earn 3 stars', icon: 'star' },
  { id: 'nodrop', name: 'No Drop Master', desc: 'Finish without a single drop', icon: 'hands' },
  { id: 'teamwork', name: 'Perfect Teamwork', desc: 'Teamwork score of 90+', icon: 'friends' },
  { id: 'hero', name: 'Emergency Hero', desc: 'Catch a slipping Grandma', icon: 'bolt' },
  { id: 'wig', name: 'Wig Rescuer', desc: "Bring back Grandma's flying wig", icon: 'wig' },
  { id: 'cookies', name: 'Cookie Collector', desc: 'Grab every cookie in one run', icon: 'cookie' },
  { id: 'speedy', name: 'Speedy Delivery', desc: 'Finish the route in under 105 seconds', icon: 'clock' },
  { id: 'zen', name: 'Zero Rage Run', desc: 'Finish without Grandma getting annoyed (rage < 25)', icon: 'calm' },
  { id: 'squad', name: 'Full Squad', desc: 'Finish with a team of four', icon: 'person' },
  { id: 'marathon', name: 'Marathon Gran', desc: 'Carry Grandma 500 m in Endless', icon: 'road' },
  { id: 'ultra', name: 'Ultra Gran', desc: 'Carry Grandma 1,000 m in Endless', icon: 'trophy' },
];

export interface Progress {
  difficulty: Difficulty;
  routeRecords: Partial<Record<Difficulty, { time: number; stars: number }>>;
  /** best Endless distance (m) per difficulty */
  endlessRecords: Partial<Record<Difficulty, number>>;
  /** chosen route; Endless is the default (stored under a new key so older saves don't pin the story route) */
  route: 'story' | 'endless';
  totalCookies: number;
  deliveries: number;
  achievements: string[];
  aiTeammates: number;
  volumes: Volumes;
  settings: Settings;
  /** first-run tutorial: still to do, or finished / skipped */
  tutorial: 'new' | 'done';
  /** how many machines of each family, toy trucks and rows of balls were got past (the first ones come with a tip) */
  machinesMet: Partial<Record<Lesson, number>>;
}

export const defaultVolumes = (): Volumes => ({ master: 0.8, music: 0.6, sfx: 0.9, voice: 0.9, muted: false });

const KEY = 'ddg.progress.v1';

const defaults = (): Progress => ({
  difficulty: 'normal',
  routeRecords: {},
  endlessRecords: {},
  route: 'endless',
  totalCookies: 0,
  deliveries: 0,
  achievements: [],
  aiTeammates: 1,
  tutorial: 'new',
  machinesMet: {},
  volumes: defaultVolumes(),
  settings: defaultSettings(),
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
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Progress>;
        this.data = { ...defaults(), ...saved };
        // saves from before the tutorial existed: anyone who has clearly played doesn't need it
        if (saved.tutorial === undefined && ((saved.deliveries ?? 0) > 0 || (saved.achievements?.length ?? 0) > 0 || (saved.totalCookies ?? 0) > 0 || Object.keys(saved.endlessRecords ?? {}).length > 0))
          this.data.tutorial = 'done';
        if (this.data.tutorial !== 'done') this.data.tutorial = 'new';
      }
      this.data.volumes = { ...defaultVolumes(), ...this.data.volumes };
      this.data.settings = cleanSettings(this.data.settings);
      if (!isDifficulty(this.data.difficulty)) this.data.difficulty = 'normal';
      this.data.routeRecords ??= {};
      this.data.endlessRecords ??= {};
      if (typeof this.data.machinesMet !== 'object' || !this.data.machinesMet) this.data.machinesMet = {};
      if (this.data.route !== 'story') this.data.route = 'endless';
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

  /** Settings screen → "Reset to default": sound, picture and motion. Records and awards are kept. */
  resetSettings(): void {
    Object.assign(this.data.volumes, defaultVolumes()); // the audio manager holds this same object
    this.data.settings = defaultSettings();
    this.save();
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

  finishTutorial(): void {
    this.data.tutorial = 'done';
    this.save();
  }

  /** Endless: keep the best distance even if the run is left early. Returns true if it is a new best. */
  noteDistance(distance: number, difficulty: Difficulty): boolean {
    const dist = Math.floor(distance);
    if (dist <= (this.data.endlessRecords[difficulty] ?? 0)) return false;
    this.data.endlessRecords[difficulty] = dist;
    this.save();
    return true;
  }

  /** Endless: records a finished run; returns new achievements and whether it beat the best distance. */
  recordEndless(s: RunStats, difficulty: Difficulty, bestBefore = this.data.endlessRecords[difficulty] ?? 0): { unlocked: Achievement[]; newBest: boolean; best: number } {
    const d = this.data;
    const dist = s.distance ?? 0;
    d.totalCookies += s.cookies;
    const prev = d.endlessRecords[difficulty] ?? 0;
    const newBest = dist > bestBefore;
    d.endlessRecords[difficulty] = Math.max(prev, dist);
    const ids: string[] = [];
    if (dist >= 500) ids.push('marathon');
    if (dist >= 1000) ids.push('ultra');
    const unlocked = ids.map((id) => this.unlock(id)).filter((a): a is Achievement => !!a);
    this.save();
    return { unlocked, newBest, best: d.endlessRecords[difficulty]! };
  }

  /** Records a finished run; returns newly unlocked achievements and whether it's a new best time. */
  recordWin(s: RunStats, difficulty: Difficulty): { unlocked: Achievement[]; newBest: boolean } {
    const d = this.data;
    d.deliveries++;
    d.totalCookies += s.cookies;
    const record = d.routeRecords[difficulty];
    const newBest = !record || s.time < record.time;
    d.routeRecords[difficulty] = { time: Math.min(record?.time ?? s.time, s.time), stars: Math.max(record?.stars ?? 0, s.stars) };
    const ids: string[] = ['first'];
    if (s.stars === 3) ids.push('favourite');
    if (s.drops === 0) ids.push('nodrop');
    if (s.teamwork >= 90) ids.push('teamwork');
    if (s.cookies === s.cookiesTotal) ids.push('cookies');
    if (s.time < 105) ids.push('speedy');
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
