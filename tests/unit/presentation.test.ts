import * as THREE from 'three';
import { AUTO_STEPS } from '../../src/rendering/AutoQuality';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanSettings, defaultSettings, qualityPlan } from '../../src/config/settings';
import { TUNING as T } from '../../src/config/tuning';
import { ACHIEVEMENTS, ProgressManager } from '../../src/storage/ProgressManager';
import { AudioManager, SOUND_RULES, impactGain } from '../../src/audio/AudioManager';
import { AssetManager } from '../../src/rendering/AssetManager';
import { EFFECT_CAP, Effects } from '../../src/rendering/Effects';
import { Simulation } from '../../src/sim/Simulation';
import type { RunStats } from '../../src/core/types';
import { Highlights } from '../../src/ui/Highlights';
import { lobbyNews, slotRows } from '../../src/ui/LobbyScreen';
import { explainNet, explainNotice } from '../../src/ui/NetText';
import { bestLine, resultTiles, starNote } from '../../src/ui/Results';
import { grandmaFace, type FaceMood } from '../../src/ui/GrandmaFace';
import { ICON_NAMES, TEAM_SHAPES, icon, teamBadge } from '../../src/ui/icons';

/** source text, keyed by path */
const PAGE = import.meta.glob<string>('../../index.html', { query: '?raw', import: 'default', eager: true });
const NET = import.meta.glob<string>('../../src/multiplayer/*.ts', { query: '?raw', import: 'default', eager: true });
const UI = import.meta.glob<string>(['../../src/ui/*.ts', '../../src/main.ts'], { query: '?raw', import: 'default', eager: true });
const html = Object.values(PAGE)[0]!;
const stats = (o: Partial<RunStats> = {}): RunStats => ({ time: 83.4, drops: 1, checkpoints: 4, teamwork: 82, stars: 2, cookies: 5, cookiesTotal: 16, maxRage: 20, catches: 1, wigRescues: 0, teamSize: 2, distance: 120, course: 'endless', ...o });

describe('settings', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('are saved and come back', () => {
    const a = new ProgressManager();
    Object.assign(a.data.settings, { sensitivity: 1.6, shake: 0, reducedMotion: 'on', subtitles: false, quality: 'low', autoStep: 3 });
    a.data.volumes.music = 0.1;
    a.save();
    const b = new ProgressManager();
    expect(b.data.settings).toEqual({ sensitivity: 1.6, shake: 0, reducedMotion: 'on', subtitles: false, quality: 'low', autoStep: 3 });
    expect(b.data.volumes.music).toBe(0.1);
  });

  it('survive an older save without them, and a damaged one', () => {
    store.set('ddg.progress.v1', JSON.stringify({ deliveries: 3 }));
    expect(new ProgressManager().data.settings).toEqual(defaultSettings());
    expect(cleanSettings({ sensitivity: 99, shake: 'lots', reducedMotion: 'maybe', subtitles: 1, quality: 'ultra' })).toEqual({ ...defaultSettings(), sensitivity: 2 });
    expect(cleanSettings(null)).toEqual(defaultSettings());
  });

  it('reset keeps records and awards, and the object the audio manager holds', () => {
    const p = new ProgressManager();
    const held = p.data.volumes;
    p.noteDistance(321, 'normal');
    p.unlock('hero');
    held.master = 0.1;
    held.muted = true;
    p.data.settings.quality = 'low';
    p.resetSettings();
    expect(held).toEqual({ master: 0.8, music: 0.6, sfx: 0.9, voice: 0.9, muted: false });
    expect(p.data.volumes).toBe(held);
    expect(p.data.settings).toEqual(defaultSettings());
    expect(p.data.endlessRecords.normal).toBe(321);
    expect(p.data.achievements).toEqual(['hero']);
  });

  it('every graphics level is a different picture, even on an ordinary 1x screen', () => {
    for (const dpr of [1, 1.5, 3]) {
      const seen = (['low', 'medium', 'high'] as const).map((q) => JSON.stringify(qualityPlan(q, dpr)));
      expect(new Set(seen).size).toBe(3);
    }
    expect(qualityPlan('low', 3)).toMatchObject({ ratio: 0.75, shadows: false, fewEffects: true });
    expect(qualityPlan('auto', 3)).toMatchObject({ ratio: 1.75 });
    // only Auto listens to the automatic step
    for (const q of ['low', 'medium', 'high'] as const) for (let step = 0; step < AUTO_STEPS; step++) expect(qualityPlan(q, 3, step)).toEqual(qualityPlan(q, 3));
  });

  it('Auto runs from the best picture down to exactly Low, never up again on the way', () => {
    const steps = Array.from({ length: AUTO_STEPS }, (_, i) => qualityPlan('auto', 3, i));
    expect(steps.at(-1)).toEqual(qualityPlan('low', 3));
    steps.slice(1).forEach((s, i) => {
      expect(s.ratio).toBeLessThan(steps[i]!.ratio);
      expect(s.detail).toBeLessThanOrEqual(steps[i]!.detail);
      expect(s.shadowMap).toBeLessThanOrEqual(steps[i]!.shadowMap);
    });
    expect(qualityPlan('auto', 3, 99)).toEqual(qualityPlan('low', 3)); // a damaged save
  });
});

describe('results', () => {
  it('show the simulation’s own numbers', () => {
    const e = Object.fromEntries(resultTiles(stats(), null).map((t) => [t.label, t.value]));
    expect(e).toEqual({ time: '1:23.4', drop: '1', cookies: '5', checkpoints: '4', teamwork: '82%', catch: '1' });
    const s = Object.fromEntries(resultTiles(stats({ course: 'story', drops: 0, catches: 2 }), 8).map((t) => [t.label, t.value]));
    expect(s).toMatchObject({ drops: '0', cookies: '5/16', checkpoints: '4/8', catches: '2' });
  });

  it('explain the star rule the simulation really uses', async () => {
    const sim = await Simulation.create({ course: 'story' });
    const rate = (drops: number, time: number) => {
      sim.drops = drops;
      sim.time = time;
      return sim.runStats();
    };
    const three = rate(0, T.stars.threeStarTime - 1);
    expect(three.stars).toBe(3);
    expect(starNote(three)).toContain('1:55');
    const slow = rate(0, T.stars.threeStarTime + 1);
    expect(slow.stars).toBe(2);
    expect(starNote(slow)).toMatch(/^So close/);
    expect(rate(3, 60).stars).toBe(1);
    expect(starNote(rate(3, 60))).toMatch(/2 drops or fewer/);
  });

  it('compare with the best before the run', () => {
    expect(bestLine(116.8, 80)).toBe('36 m further than your old best of 80 m');
    expect(bestLine(60, 80)).toBe('Your best is 80 m. 20 m to go!');
    expect(bestLine(80, 80)).toMatch(/Exactly/);
    expect(bestLine(30, 0)).toMatch(/first record/);
    expect(bestLine(0, 0)).toBe('');
  });
});

describe('best moment', () => {
  const make = async (course: 'story' | 'endless' = 'endless') => {
    const sim = await Simulation.create({ course });
    return { sim, h: new Highlights(sim) };
  };

  it('is nothing at all when nothing happened', async () => {
    const { sim, h } = await make();
    sim.distance = 12;
    h.update();
    expect(h.best()).toBeNull();
  });

  it('prefers the rarest thing that really happened, with its real numbers', async () => {
    const { sim, h } = await make();
    sim.distance = 60;
    sim.events.emit('nearMiss', { what: 'lorry' });
    expect(h.best()!.text).toBe('A lorry missed you by a whisker at 60 m');
    sim.distance = 74;
    sim.events.emit('caught', { timeLeft: 0.21, lastSecond: true, practice: false });
    expect(h.best()!.text).toBe('Caught Grandma with 0.2 s to spare at 74 m');
  });

  it('ignores the tutorial’s practice catch, and a wig a bot brought back', async () => {
    const { sim, h } = await make();
    sim.events.emit('caught', { timeLeft: 0.1, lastSecond: true, practice: true });
    sim.events.emit('wig', { state: 'back' });
    expect(h.best()).toBeNull();
  });

  it('counts the longest stretch between drops, not the whole run', async () => {
    const { sim, h } = await make();
    sim.distance = 100;
    sim.events.emit('fall', { cause: 'tilt' } as never);
    sim.distance = 190;
    expect(h.best()!.text).toBe('100 m without a single drop');
    sim.distance = 230;
    expect(h.best()!.text).toBe('130 m without a single drop');
  });

  it('starts again with a new run', async () => {
    const { sim, h } = await make();
    sim.time = 50;
    h.update();
    sim.events.emit('wig', { state: 'rescued' });
    expect(h.best()!.text).toMatch(/wig/);
    sim.time = 0;
    h.update();
    expect(h.best()).toBeNull();
  });
});

describe('lobby', () => {
  const human = (peer: string, ready = true) => ({ kind: 'human' as const, peer, name: peer, ready });

  it('says who is who without relying on colour', () => {
    const rows = slotRows([human('a'), human('b', false)], 3, 'b', 'a');
    expect(rows.map((r) => r.kind)).toEqual(['player', 'you', 'bot', 'empty']);
    expect(rows[0]).toMatchObject({ host: true, sub: 'Friend, host', state: 'ready' });
    expect(rows[1]).toMatchObject({ host: false, sub: 'You', state: 'waiting' });
    expect(new Set(TEAM_SHAPES).size).toBe(4);
    expect(new Set([0, 1, 2, 3].map((i) => teamBadge(i).replace(/fill="#\w+"|aria-label="[^"]+"/g, ''))).size).toBe(4); // four different shapes
  });

  it('announces arrivals and departures', () => {
    const me = human('me');
    expect(lobbyNews([], [me], 'me')).toBe('');
    expect(lobbyNews([me], [me, human('b')], 'me')).toBe('A friend joined!');
    expect(lobbyNews([me, human('b')], [me], 'me')).toBe('A friend left.');
    expect(lobbyNews([], [human('h'), me], 'me')).toBe(''); // you walking in is not news to you
  });

  it('turns every message the transports can send into plain words', () => {
    const raw: string[] = [];
    for (const src of Object.values(NET)) {
      for (const m of src.matchAll(/new Error\((['"`])(.+?)\1\)/g)) raw.push(m[2]!);
      for (const m of src.matchAll(/type: 'error', message: (['"`])(.+?)\1/g)) raw.push(m[2]!);
      for (const m of src.matchAll(/reason: (['"`])(.+?)\1/g)) raw.push(m[2]!);
    }
    expect(raw.length).toBeGreaterThan(15);
    const unknown = raw.filter((t) => explainNet(t).text.startsWith('Something went wrong'));
    expect(unknown).toEqual([]);
    for (const t of raw) expect(explainNet(t).text).not.toMatch(/NAT|WebRTC|signal|\$\{/);
    expect(explainNet('Host disconnected — leave the room to start a new game').over).toBe(true);
    expect(explainNet('Room ABCD not found').over).toBe(false);
    // the host's words and the relay's own
    for (const t of ['This room is full', 'Room K2BLL is full']) expect(explainNet(t)).toEqual({ text: 'That room is already full.', over: false });
  });

  it('words host migration and bot takeovers', () => {
    expect(explainNotice("The host left — you're the host now!")).toBe('The host left. You’re the host now!');
    expect(explainNotice('The host left — a new host is taking over')).toMatch(/taking over/);
    expect(explainNotice('Host disconnected…')).toMatch(/Finding a new one/);
    expect(explainNotice('Blue Player left — Blue Bot takes over')).toBe('Blue Player left. Blue Bot takes over');
    expect(explainNotice('Green Player joined!')).toBe('Green Player joined!');
  });
});

describe('effects', () => {
  it('never grow past their pools, however much happens', () => {
    const fx = new Effects();
    const buffers = [fx.blobs.mesh.instanceMatrix.array, fx.flats.mesh.instanceMatrix.array];
    for (let i = 0; i < 400; i++) {
      fx.dust(0, 0, 0, 3, 3);
      fx.impact(0, 1, 0, 1);
      fx.cookie(0, 1, 0);
      fx.confetti(0, 1, 0, 70);
      fx.update(1 / 60);
      expect(fx.blobs.count).toBeLessThanOrEqual(EFFECT_CAP.full);
      expect(fx.flats.count).toBeLessThanOrEqual(EFFECT_CAP.full);
    }
    expect([fx.blobs.mesh.instanceMatrix.array, fx.flats.mesh.instanceMatrix.array]).toEqual(buffers);
    fx.setLow(true);
    fx.update(1 / 60);
    expect(fx.active).toBeLessThanOrEqual(EFFECT_CAP.low * 2);
    for (let i = 0; i < 200; i++) fx.update(1 / 30);
    expect(fx.active).toBe(0);
    expect(fx.blobs.mesh.visible || fx.flats.mesh.visible).toBe(false); // nothing to draw when nothing happens
  });

  it('keep the numbers finite and above the floor', () => {
    const fx = new Effects();
    fx.impact(1, 0.3, 2, 1);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 20; i++) {
      fx.update(0.1);
      for (let k = 0; k < fx.blobs.count; k++) {
        fx.blobs.mesh.getMatrixAt(k, m);
        expect(m.elements.every(Number.isFinite)).toBe(true);
        expect(m.elements[13]).toBeGreaterThan(0);
      }
    }
  });

  it('reduced motion: nothing flies, and the catch is still marked', () => {
    const fx = new Effects();
    fx.still = true;
    fx.dust(0, 0, 0, 3, 3);
    fx.confetti(0, 1, 0, 70);
    fx.cookie(0, 1, 0);
    expect(fx.active).toBe(0);
    fx.caught(0, 0);
    fx.update(0.1);
    const s = fx.ring.scale.x;
    fx.update(0.1);
    expect(fx.ring.visible).toBe(true);
    expect(fx.ring.scale.x).toBe(s);
  });
});

describe('menu cast', () => {
  it('gives its GPU memory back: releasing a character disposes its own skeleton', () => {
    const make = () => {
      const bone = new THREE.Bone();
      const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
      mesh.add(bone);
      mesh.bind(new THREE.Skeleton([bone]));
      return mesh;
    };
    const am = new AssetManager([{ id: 'someone', url: null, fallback: make } as never]);
    const inst = am.instance('someone');
    const freed = vi.spyOn((inst.object as THREE.SkinnedMesh).skeleton, 'dispose');
    am.release(inst);
    expect(freed).toHaveBeenCalledOnce();
  });
});

describe('sound mix', () => {
  /** just enough Web Audio to count what is started and how loud */
  const fakeAudio = () => {
    const peaks: number[] = [];
    const param = () => ({ value: 1, setValueAtTime() {}, setTargetAtTime(this: { value: number }, v: number) { this.value = v; }, exponentialRampToValueAtTime(v: number) { peaks.push(v); } });
    const quiet = () => ({ ...param(), exponentialRampToValueAtTime() {} });
    const node = () => ({ connect: (n: unknown) => n, start() {}, stop() {}, gain: param(), frequency: quiet(), Q: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
    class Ctx {
      currentTime = 1;
      state = 'running';
      sampleRate = 100;
      destination = {};
      createGain = node; createOscillator = node; createBufferSource = node; createBiquadFilter = node; createDynamicsCompressor = node;
      createBuffer = () => ({ getChannelData: () => new Float32Array(100) });
      suspend = async () => void (this.state = 'suspended');
      resume = async () => void (this.state = 'running');
    }
    vi.stubGlobal('window', { AudioContext: Ctx, setInterval: () => 1 });
    const a = new AudioManager({ master: 0.8, music: 0.6, sfx: 0.9, voice: 0.9, muted: false });
    a.unlock();
    const raw = a as unknown as { ctx: Ctx; master: { gain: { value: number } }; bus: Record<string, { gain: { value: number } }> };
    return { a, ctx: raw.ctx, raw, peaks };
  };
  afterEach(() => vi.unstubAllGlobals());

  it('does not machine-gun: repeats and overlapping horns are dropped', () => {
    const { a, ctx } = fakeAudio();
    for (let i = 0; i < 10; i++) a.play('thud');
    expect(a.played.thud).toBe(1);
    a.play('horn_car');
    a.play('horn_lorry');
    expect(a.played.horn_lorry).toBeUndefined();
    ctx.currentTime += SOUND_RULES.horn_lorry!.gap + 0.01;
    a.play('horn_lorry');
    expect(a.played.horn_lorry).toBe(1);
  });

  it('a hard bump is louder than a brush', () => {
    expect(impactGain(1)).toBeLessThan(0.4);
    expect(impactGain(6)).toBe(1);
    const { a, ctx, peaks } = fakeAudio();
    const loud = (gain: number) => {
      peaks.length = 0;
      ctx.currentTime += 5;
      a.play('thud', { gain });
      return Math.max(...peaks);
    };
    expect(loud(1)).toBeGreaterThan(loud(0.3) * 2);
  });

  it('a sound the browser refuses does not leave the next ones quiet', () => {
    const { a, ctx, peaks } = fakeAudio();
    const make = ctx.createOscillator;
    ctx.createOscillator = () => {
      throw new Error('refused');
    };
    expect(() => a.play('checkpoint', { gain: 0.01 })).toThrow();
    ctx.createOscillator = make;
    ctx.currentTime += 5;
    peaks.length = 0;
    a.play('checkpoint');
    expect(Math.max(...peaks)).toBeGreaterThan(0.05);
  });

  it('mute, volume, pause and the danger dip all reach the speakers', () => {
    const { a, raw } = fakeAudio();
    const music = raw.bus.music!.gain.value;
    a.setPaused(true);
    expect(raw.bus.music!.gain.value).toBeLessThan(music / 2);
    expect(raw.bus.voice!.gain.value).toBe(0);
    a.setPaused(false);
    a.duck(true);
    expect(raw.bus.music!.gain.value).toBeLessThan(music / 2);
    a.duck(false);
    a.setVolumes({ sfx: 0.2 });
    expect(raw.bus.sfx!.gain.value).toBe(0.2);
    a.setVolumes({ muted: true });
    expect(raw.master.gain.value).toBe(0);
    a.setVolumes({ muted: false });
    expect(raw.master.gain.value).toBe(0.8);
  });

  it('is silent in a hidden tab, and a stray key cannot wake it', () => {
    const { a, ctx } = fakeAudio();
    a.sleep(true);
    expect(ctx.state).toBe('suspended');
    a.unlock();
    a.play('thud');
    expect(ctx.state).toBe('suspended');
    expect(a.played.thud).toBeUndefined();
    a.sleep(false);
    expect(ctx.state).toBe('running');
  });
});

describe('icons', () => {
  it('everything the page and the awards ask for exists', () => {
    const used = [...html.matchAll(/data-icon="(\w+)"/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(20);
    for (const n of [...used, ...ACHIEVEMENTS.map((a) => a.icon)]) expect(ICON_NAMES).toContain(n);
    for (const n of ICON_NAMES) expect(icon(n)).toMatch(/aria-hidden="true"/);
  });

  it('Grandma has a drawn face for every mood', () => {
    const moods: FaceMood[] = ['CALM', 'HAPPY', 'CONFUSED', 'SCARED', 'ANNOYED', 'ANGRY', 'PANICKING', 'SLEEPING', 'CELEBRATING', 'SNEEZE', 'TANTRUM'];
    expect(new Set(moods.map(grandmaFace)).size).toBe(moods.length);
  });

  it('no emoji are left in the interface: they look different on every device', () => {
    const files = { ...PAGE, ...UI };
    expect(Object.keys(files).length).toBeGreaterThan(10);
    for (const [f, text] of Object.entries(files)) {
      const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(code.match(/\p{Extended_Pictographic}/gu) ?? [], f).toEqual([]);
    }
  });
});
