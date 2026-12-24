import * as THREE from 'three';
import { TUNING as T } from '../config/tuning';
import type { Simulation } from '../sim/Simulation';

/**
 * In-world danger cues that read at gameplay distance. Each one uses shape and position as well as
 * colour: grip = a ring round the handle that empties, then a "!"; lean = arrows on the floor on the
 * side Grandma is sliding towards; next handle = a bouncing arrow. Visual only.
 */
const SEG = 48;
const GREEN = 0x35c759;
const AMBER = 0xff9f0a;
const RED = 0xe0261c;

/** Pure: how a grip gauge looks for a grip value (tests). */
export function gaugeLook(grip: number): { visible: boolean; color: number; bang: boolean; fill: number } {
  const low = grip < T.feedback.lowGrip;
  return { visible: grip < T.feedback.gripGauge, color: low ? RED : grip < 0.5 ? AMBER : GREEN, bang: low, fill: Math.max(0.04, grip) };
}

function overlay(color: number, opacity = 1): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
}

/** "!" as geometry (no texture): a tapered bar and a dot. */
function bangGeometry(s: number): THREE.BufferGeometry {
  const bar = new THREE.Shape();
  bar.moveTo(-0.16 * s, 0.62 * s);
  bar.lineTo(0.16 * s, 0.62 * s);
  bar.lineTo(0.08 * s, -0.12 * s);
  bar.lineTo(-0.08 * s, -0.12 * s);
  const dot = new THREE.Shape();
  dot.absarc(0, -0.42 * s, 0.15 * s, 0, Math.PI * 2, false);
  return new THREE.ShapeGeometry([bar, dot], 12);
}

function chevronGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape(); // points along +Y before it is laid flat
  s.moveTo(-0.34, 0);
  s.lineTo(0, 0.26);
  s.lineTo(0.34, 0);
  s.lineTo(0.34, 0.17);
  s.lineTo(0, 0.43);
  s.lineTo(-0.34, 0.17);
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2); // +Y → -Z
  return g;
}

interface Gauge {
  root: THREE.Group;
  arc: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  bang: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

export class DangerCues {
  readonly root = new THREE.Group();
  readonly gauges = new Map<string, Gauge>();
  readonly lean = new THREE.Group();
  readonly beacon: THREE.Group;
  private leanMats: THREE.MeshBasicMaterial[] = [];
  private route = new THREE.Group();
  private t = 0;

  /** reduced motion: same shapes and colours, no pulsing (can change while playing) */
  constructor(public still: boolean) {
    this.root.name = 'danger_cues';
    const back = new THREE.CircleGeometry(0.235, 32);
    const arc = new THREE.RingGeometry(0.135, 0.205, SEG, 1, Math.PI / 2, -Math.PI * 2); // empties clockwise from the top
    const bang = bangGeometry(0.2);
    for (const h of T.chair.handles) {
      const root = new THREE.Group();
      const b = new THREE.Mesh(back, overlay(0x2b1840, 0.85));
      const a = new THREE.Mesh(arc.clone(), overlay(GREEN));
      const e = new THREE.Mesh(bang, overlay(0xffffff));
      b.renderOrder = 20;
      a.renderOrder = 21;
      e.renderOrder = 22;
      root.add(b, a, e);
      root.visible = false;
      this.gauges.set(h.id, { root, arc: a, bang: e });
      this.root.add(root);
    }
    const chev = chevronGeometry();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      const c = new THREE.Mesh(chev, m);
      c.position.set(0, 0, -(0.75 + i * 0.36));
      c.renderOrder = 2;
      this.leanMats.push(m);
      this.lean.add(c);
    }
    this.lean.visible = false;
    this.root.add(this.lean);

    this.beacon = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.34, 4), overlay(0xffd34d));
    cone.rotation.x = Math.PI;
    const rim = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.44, 4), overlay(0x2b1840));
    rim.rotation.x = Math.PI;
    rim.renderOrder = 23;
    cone.renderOrder = 24;
    this.beacon.add(rim, cone);
    this.beacon.visible = false;
    this.root.add(this.beacon);

    // the tutorial's painted route round the planter
    const paint = new THREE.MeshBasicMaterial({ color: 0xff7a2e, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const pts: [number, number][] = [[0.4, -2.6], [1.7, -4], [3, -5.4], [3.6, -7], [3.6, -8.6], [2.9, -10.2], [1.6, -11.6]];
    pts.forEach(([x, z], i) => {
      const [nx, nz] = pts[i + 1] ?? [0.3, -13];
      const m = new THREE.Mesh(chev, paint);
      m.position.set(x, 0.03, z);
      m.rotation.y = Math.atan2(-(nx - x), -(nz - z));
      m.scale.setScalar(1.25);
      this.route.add(m);
    });
    this.route.visible = false;
    this.root.add(this.route);
  }

  update(dt: number, sim: Simulation, chair: THREE.Object3D, camera: THREE.Camera): void {
    this.t += dt;
    const wave = this.still ? 0 : Math.sin(this.t * Math.PI * 3); // 1.5 beats a second: urgent, never strobing
    const playing = sim.phase === 'playing';

    for (const h of T.chair.handles) {
      const g = this.gauges.get(h.id)!;
      const p = playing ? sim.players.find((q) => q.handle === h.id) : undefined;
      const look = p ? gaugeLook(p.grip) : null;
      g.root.visible = !!look?.visible;
      if (!look || !p || !look.visible) continue;
      chair.localToWorld(g.root.position.set(h.x, 0.5, h.z + Math.sign(h.z) * 0.12));
      g.root.quaternion.copy(camera.quaternion);
      g.arc.geometry.setDrawRange(0, Math.max(1, Math.round(SEG * look.fill)) * 6);
      g.arc.material.color.setHex(look.color);
      g.bang.visible = look.bang;
      const mine = p.id === sim.localIndex ? 1.3 : 1;
      g.root.scale.setScalar(mine * (look.bang ? 1.12 + 0.12 * wave : 1));
    }

    // which way is she going? arrows on the floor on that side
    const slip = sim.grandma.slip;
    const danger = Math.max((sim.tiltDeg - T.feedback.leanStart) / 16, (slip - 0.3) / 0.5);
    const on = playing && danger > 0 && !sim.grandma.fallen && Math.hypot(sim.downhill.x, sim.downhill.z) > 0;
    this.lean.visible = on;
    if (on) {
      const q = chair.quaternion;
      const yaw = Math.atan2(2 * (q.w * q.y + q.x * q.z), 1 - 2 * (q.y * q.y + q.x * q.x));
      this.lean.position.set(chair.position.x, Math.max(0.03, chair.position.y - 0.92), chair.position.z);
      this.lean.rotation.y = yaw + Math.atan2(-sim.downhill.x, -sim.downhill.z);
      const shown = danger > 0.66 ? 3 : danger > 0.33 ? 2 : 1; // more arrows = worse
      this.lean.children.forEach((c, i) => {
        c.visible = i < shown;
        this.leanMats[i]!.color.setHex(danger > 0.66 ? RED : AMBER);
        this.leanMats[i]!.opacity = 0.75 + 0.2 * wave;
      });
      this.lean.scale.setScalar(1 + 0.25 * Math.min(1, danger));
    }

    // where to go when you're not holding on
    const me = sim.human;
    let target: string | null = null;
    if (playing && !me.handle && !sim.grandma.fallen) {
      const mp = me.track.p;
      let bd = Infinity;
      for (const h of T.chair.handles) {
        if (!sim.isHandleFree(h.id)) continue;
        const w = sim.handleWorld(h.id);
        const d = Math.hypot(w.x - mp.x, w.z - mp.z);
        if (d < bd) {
          bd = d;
          target = h.id;
        }
      }
      if (sim.tutorial && sim.isHandleFree('RL')) target = 'RL';
    }
    this.beacon.visible = !!target;
    if (target) {
      const h = T.chair.handles.find((x) => x.id === target)!;
      chair.localToWorld(this.beacon.position.set(h.x, 0, h.z));
      this.beacon.position.y += 0.75 + (this.still ? 0 : 0.12 * Math.sin(this.t * 5));
      this.beacon.rotation.y = this.still ? 0 : this.t * 1.5;
    }

    const step = sim.tutorial?.step;
    this.route.visible = sim.course === 'endless' && (step === 'team' || step === 'turn');
  }
}
