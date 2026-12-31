import { RAPIER } from '../physics/PhysicsWorld';
import type { Simulation, Tracked } from '../sim/Simulation';
import type { Snapshot } from './NetworkProtocol';
import type { GrandmaMood, Quat, Vec3 } from '../core/types';
import type { HandleId } from '../config/tuning';
import type { SurpriseKind } from '../grandma/GrandmaSurprises';
import { moverPose } from '../maps/Movers';
import { platformPose } from '../maps/Platforms';

const HANDLES: HandleId[] = ['FL', 'FR', 'RL', 'RR'];
const MOODS: GrandmaMood[] = ['CALM', 'HAPPY', 'CONFUSED', 'SCARED', 'ANNOYED', 'ANGRY', 'PANICKING', 'SLEEPING', 'CELEBRATING'];
const SURPRISES: SurpriseKind[] = ['sneeze', 'shift', 'reach', 'doze', 'look'];

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
/** Platforms further along the route than this from the chair stand still, so they are not sent (m). */
const PLATFORM_RANGE = 30;
const pose = (p: Vec3, q: Quat) => [r3(p.x), r3(p.y), r3(p.z), r3(q.x), r3(q.y), r3(q.z), r3(q.w)];

/** Host: capture the world for clients. */
export function takeSnapshot(sim: Simulation): Snapshot {
  const c = sim.chair.translation();
  const cq = sim.chair.rotation();
  const cv = sim.chair.linvel();
  const g = sim.grandma;
  const snap: Snapshot = {
    tk: sim.tick,
    rt: r3(sim.realTime),
    ph: sim.phase,
    tm: r2(sim.time),
    mt: r3(sim.moverTime),
    c: [...pose(c, cq), r2(cv.x), r2(cv.y), r2(cv.z)],
    p: sim.players.map((p) => {
      const t = p.body.translation();
      const v = p.body.linvel();
      return [r3(t.x), r3(t.y), r3(t.z), r2(v.x), r2(v.y), r2(v.z), r2(p.facing), p.handle ? HANDLES.indexOf(p.handle) : -1, r2(p.grip), p.stun > 0 ? 1 : p.stumble > 0 ? 2 : 0, p.onGround ? 1 : 0];
    }),
    g: [r2(g.slip), r2(g.slipX), r2(g.slipZ), g.emergency ? 1 : 0, r2(g.emergencyTimer), g.fallen ? 1 : 0, MOODS.indexOf(g.mood), r2(g.lineTimer)],
    w: sim.wig.on ? 1 : 0,
    r: r2(sim.rage.value),
    ti: r2(sim.tiltDeg),
    dh: [r2(sim.downhill.x), r2(sim.downhill.z)],
    ck: sim.cookies.filter((k) => k.taken).map((k) => k.id),
    cc: sim.cookiesCollected,
    co: sim.course === 'endless' ? 1 : 0,
    sd: sim.seed,
    ds: Math.floor(sim.distance),
    ro: sim.runOver ? 1 : 0,
    cp: sim.checkpointIndex,
    dr: sim.drops,
    tt: r2(sim.tantrumTimer),
    su: sim.surprises.current ? SURPRISES.indexOf(sim.surprises.current.kind) : -1,
    cs: r2(sim.chairSpeed),
  };
  const s = sim.surprises.current;
  if (s) snap.sx = [s.phase === 'act' ? 1 : 0, s.dir, r2(s.timer)];
  const near = sim.platforms.list.filter((r) => Math.abs(r.track.p.z - c.z) < PLATFORM_RANGE);
  if (near.length) snap.pl = near.flatMap((r) => [r.id, r4(r.state.a), r.state.phase, r2(r.state.t)]);
  if (sim.platforms.flight) snap.fl = r2(sim.platforms.flight.t);
  if (g.fallen && sim.lastDrop) snap.ld = sim.lastDrop;
  if (g.fallen && g.body) snap.gb = pose(g.body.translation(), g.body.rotation());
  if (sim.wig.body) snap.wb = pose(sim.wig.body.translation(), sim.wig.body.rotation());
  return snap;
}

const setTrack = (t: Tracked, a: number[], b: number[], ia = 0, ib = 0) => {
  t.prevP = { x: a[ia]!, y: a[ia + 1]!, z: a[ia + 2]! };
  t.p = { x: b[ib]!, y: b[ib + 1]!, z: b[ib + 2]! };
  t.prevQ = { x: a[ia + 3]!, y: a[ia + 4]!, z: a[ia + 5]!, w: a[ia + 6]! };
  t.q = { x: b[ib + 3]!, y: b[ib + 4]!, z: b[ib + 5]!, w: b[ib + 6]! };
};

/** A body with no collider that only exists so the renderer has something to follow. */
function ghostBody(sim: Simulation) {
  return sim.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
}

/**
 * Client: mirror the host. `a` and `b` are the two snapshots around the render time;
 * the tracks get a→b so the renderer's interpolation (alpha) blends them.
 */
export function applySnapshots(sim: Simulation, a: Snapshot, b: Snapshot): void {
  // same course + seed as the host? (endless chunks are generated locally from the seed)
  const course = b.co ? 'endless' : 'story';
  if (sim.course !== course || (course === 'endless' && sim.seed !== b.sd)) sim.setCourse(course, b.sd);
  if (course === 'endless') sim.streamCourse(b.c[2]!);
  if (a.co !== b.co || a.sd !== b.sd) a = b;
  // chair
  setTrack(sim.chairTrack, a.c, b.c);
  sim.chair.setTranslation({ x: b.c[0]!, y: b.c[1]!, z: b.c[2]! }, false);
  sim.chair.setRotation({ x: b.c[3]!, y: b.c[4]!, z: b.c[5]!, w: b.c[6]! }, false);
  sim.chair.setLinvel({ x: b.c[7]!, y: b.c[8]!, z: b.c[9]! }, false);
  // players
  sim.players.forEach((p, i) => {
    const pa = a.p[i] ?? b.p[i];
    const pb = b.p[i];
    if (!pa || !pb) return;
    p.track.prevP = { x: pa[0]!, y: pa[1]!, z: pa[2]! };
    p.track.p = { x: pb[0]!, y: pb[1]!, z: pb[2]! };
    p.body.setTranslation(p.track.p, false);
    p.body.setLinvel({ x: pb[3]!, y: pb[4]!, z: pb[5]! }, false);
    p.facing = pb[6]!;
    p.handle = pb[7]! >= 0 ? HANDLES[pb[7]!]! : null;
    p.grip = pb[8]!;
    p.stun = pb[9] === 1 ? 0.1 : 0;
    p.stumble = pb[9] === 2 ? 0.1 : 0;
    p.onGround = !!pb[10];
  });
  // hazards: pure function of the hazard clock
  sim.moverTime = b.mt;
  sim.prevMoverTime = a.mt;
  for (const m of sim.movers) {
    const pa = moverPose(m.def, a.mt, sim.paceOf(m.def));
    const pb = moverPose(m.def, b.mt, sim.paceOf(m.def));
    const wrapped = m.def.motion.type === 'traffic' && Math.abs(pa.p.x - pb.p.x) > m.def.motion.length / 2;
    m.track.prevP = wrapped ? pb.p : pa.p;
    m.track.prevQ = pa.q;
    m.track.p = pb.p;
    m.track.q = pb.q;
    m.v = pb.v;
  }
  // platforms: what the host's look like. The bodies follow too, so that whoever takes over as host starts from the right place
  for (const r of sim.platforms.list) {
    const at = (s: Snapshot) => {
      const i = s.pl ? s.pl.findIndex((v, k) => k % 4 === 0 && v === r.id) : -1;
      return i < 0 ? null : { a: s.pl![i + 1]!, phase: s.pl![i + 2]!, t: s.pl![i + 3]! };
    };
    const [now, was] = [at(b), at(a)];
    if (!now) continue;
    const gates = r.state.phase !== now.phase;
    r.state = now;
    sim.platforms.place(r);
    r.prevA = was?.a ?? now.a;
    const from = platformPose(r.def, r.prevA);
    const dt = Math.max(0.01, b.rt - a.rt);
    r.prevV = r.v;
    r.v = r.def.type === 'ferry' ? { x: (r.track.p.x - from.p.x) / dt, y: (r.track.p.y - from.p.y) / dt, z: (r.track.p.z - from.p.z) / dt } : r.v;
    r.track.prevP = from.p;
    r.track.prevQ = from.q;
    if (gates) sim.platforms.setGates(r);
  }
  sim.platforms.flying = b.fl ?? null;
  // grandma + world state
  const g = sim.grandma;
  [g.slip, g.slipX, g.slipZ] = [b.g[0]!, b.g[1]!, b.g[2]!];
  g.emergency = !!b.g[3];
  g.emergencyTimer = b.g[4]!;
  g.fallen = !!b.g[5];
  g.mood = MOODS[b.g[6]!] ?? 'CALM';
  g.lineTimer = b.g[7]!;
  if (b.gb) {
    if (!g.body) {
      g.body = ghostBody(sim);
      g.track = { body: g.body, p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, prevP: { x: 0, y: 0, z: 0 }, prevQ: { x: 0, y: 0, z: 0, w: 1 } };
    }
    setTrack(g.track!, a.gb ?? b.gb, b.gb);
  } else if (g.body) {
    sim.world.removeRigidBody(g.body);
    g.body = null;
    g.track = null;
  }
  const w = sim.wig;
  w.on = !!b.w;
  if (b.wb) {
    if (!w.body) {
      w.body = ghostBody(sim);
      w.track = { body: w.body, p: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 }, prevP: { x: 0, y: 0, z: 0 }, prevQ: { x: 0, y: 0, z: 0, w: 1 } };
    }
    setTrack(w.track!, a.wb ?? b.wb, b.wb);
  } else if (w.body) {
    sim.world.removeRigidBody(w.body);
    w.body = null;
    w.track = null;
  }
  sim.rage.value = b.r;
  sim.tiltDeg = b.ti;
  sim.downhill = { x: b.dh[0]!, z: b.dh[1]! };
  const taken = new Set(b.ck);
  for (const k of sim.cookies) k.taken = taken.has(k.id);
  sim.cookiesCollected = b.cc;
  sim.distance = b.ds;
  sim.runOver = !!b.ro;
  sim.checkpointIndex = b.cp;
  sim.drops = b.dr;
  sim.tantrumTimer = b.tt;
  sim.surprises.current = b.su >= 0 ? { kind: SURPRISES[b.su]!, phase: b.sx?.[0] ? 'act' : 'warn', timer: b.sx?.[2] ?? 1, dir: b.sx?.[1] ?? 1 } : null;
  if (b.ld) sim.lastDrop = b.ld;
  sim.chairSpeed = b.cs;
  sim.time = b.tm;
  sim.phase = b.ph as Simulation['phase'];
  sim.tick = b.tk;
}

/** Approximate size of a snapshot on the wire, for the performance notes and tests. */
export const snapshotBytes = (s: Snapshot) => JSON.stringify({ t: 'SNAP', s }).length;
