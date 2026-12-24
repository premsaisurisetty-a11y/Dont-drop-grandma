import type { Volumes } from '../audio/AudioManager';
import type { MotionSetting, Quality, Settings } from '../config/settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export interface SettingsActions {
  /** the values shown on the screen are the live, saved objects */
  volumes: () => Volumes;
  settings: () => Settings;
  setVolume: (v: Partial<Volumes>) => void;
  setSetting: (s: Partial<Settings>) => void;
  reset: () => void;
  click: () => void;
}

/** Settings: every control changes the game at once and is saved on this device. */
export class SettingsScreen {
  constructor(private actions: SettingsActions) {
    for (const k of ['master', 'music', 'sfx', 'voice'] as const) this.slider(`vol-${k}`, (v) => actions.setVolume({ [k]: v }));
    this.slider('set-shake', (v) => actions.setSetting({ shake: v }));
    this.slider('set-sensitivity', (v) => actions.setSetting({ sensitivity: v }));
    $<HTMLInputElement>('set-mute').onchange = (e) => actions.setVolume({ muted: (e.target as HTMLInputElement).checked });
    $<HTMLInputElement>('set-subtitles').onchange = (e) => {
      actions.click();
      actions.setSetting({ subtitles: (e.target as HTMLInputElement).checked });
    };
    this.radios('quality', (v) => actions.setSetting({ quality: v as Quality }));
    this.radios('motion', (v) => actions.setSetting({ reducedMotion: v as MotionSetting }));
    $('btn-settings-reset').onclick = () => {
      actions.reset();
      actions.click();
      this.refresh();
    };
    this.refresh();
  }

  private slider(id: string, set: (v: number) => void): void {
    const el = $<HTMLInputElement>(id);
    el.oninput = () => {
      set(Number(el.value));
      this.paint(el);
    };
    el.onchange = () => this.actions.click(); // hear the new level once you let go
  }

  private radios(name: string, set: (v: string) => void): void {
    for (const el of document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`))
      el.onchange = () => {
        this.actions.click();
        set(el.value);
      };
  }

  private paint(el: HTMLInputElement): void {
    const v = Number(el.value);
    const lo = Number(el.min);
    const hi = Number(el.max);
    el.style.setProperty('--v', `${((v - lo) / (hi - lo)) * 100}%`);
    const text = el.id === 'set-sensitivity' ? `${v.toFixed(1)}×` : `${Math.round(v * 100)}%`;
    (el.nextElementSibling as HTMLOutputElement).value = text;
    el.setAttribute('aria-valuetext', text);
  }

  /** Show the current values (after a reset, or the M key). */
  refresh(): void {
    const v = this.actions.volumes();
    const s = this.actions.settings();
    const put = (id: string, n: number) => {
      const el = $<HTMLInputElement>(id);
      el.value = String(n);
      this.paint(el);
    };
    for (const k of ['master', 'music', 'sfx', 'voice'] as const) put(`vol-${k}`, v[k]);
    put('set-shake', s.shake);
    put('set-sensitivity', s.sensitivity);
    $<HTMLInputElement>('set-mute').checked = v.muted;
    $<HTMLInputElement>('set-subtitles').checked = s.subtitles;
    $<HTMLInputElement>(`quality-${s.quality}`).checked = true;
    $<HTMLInputElement>(`motion-${s.reducedMotion}`).checked = true;
  }
}
