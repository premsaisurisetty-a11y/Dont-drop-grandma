import * as THREE from 'three';
import type { Simulation, SimPlayer, Tracked } from '../sim/Simulation';
import type { StaticBox } from '../maps/GrandmaHouse';
import { TUNING as T } from '../config/tuning';
import { makeChair, makeGrandma, makePlayer, makeTruck, type GrandmaModel, type PlayerModel } from './Models';

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

function lerpTrack(t: Tracked, alpha: number, outP: THREE.Vector3, outQ: THREE.Quaternion): void {
  outP.set(
    t.prevP.x + (t.p.x - t.prevP.x) * alpha,
    t.prevP.y + (t.p.y - t.prevP.y) * alpha,
    t.prevP.z + (t.p.z - t.prevP.z) * alpha,
  );
  outQ.set(t.prevQ.x, t.prevQ.y, t.prevQ.z, t.prevQ.w);
  _q2.set(t.q.x, t.q.y, t.q.z, t.q.w);
  outQ.slerp(_q2, alpha);
}

/** Renders the simulation. Reads sim state only; never writes to it. */
export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
  camYaw = 0;
  camPitch = 0.42;
  private camPos = new THREE.Vector3(0, 5, 9);
  private camLook = new THREE.Vector3();
  private chair = makeChair();
  private grandma: GrandmaModel = makeGrandma();
  private players: PlayerModel[] = [];
  private truck: THREE.Group;
  private cpFlag = new THREE.Group();
  private handleMarkers: THREE.Mesh[] = [];
  readonly grandmaHeadWorld = new THREE.Vector3();
  private pixelRatioCap: number;
  private t = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private sim: Simulation,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.pixelRatioCap = Math.min(window.devicePixelRatio, 1.75);
    this.renderer.setPixelRatio(this.pixelRatioCap);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene.background = new THREE.Color(0xfde3c8);
    this.scene.fog = new THREE.Fog(0xfde3c8, 30, 70);

    const hemi = new THREE.HemisphereLight(0xfff4e0, 0xb58a6a, 1.6);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(6, 14, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -12;
    sc.right = 12;
    sc.top = 12;
    sc.bottom = -12;
    sc.near = 1;
    sc.far = 40;
    sun.shadow.bias = -0.0008;
    this.scene.add(sun, sun.target);
    this.sun = sun;

    for (const b of sim.level.boxes) this.scene.add(this.buildBox(b));
    this.buildDecor();

    this.scene.add(this.chair);
    this.scene.add(this.grandma.root);
    for (const p of sim.players) {
      const m = makePlayer(p.color, T.player.radius, T.player.halfHeight);
      this.players.push(m);
      this.scene.add(m.root);
    }
    this.truck = makeTruck(sim.level.truck.half);
    this.scene.add(this.truck);

    // handle markers (glow when a handle is free and you're close)
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(
        new THREE.TorusGeometry(0.16, 0.025, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
      );
      m.rotation.x = Math.PI / 2;
      this.handleMarkers.push(m);
      this.scene.add(m);
    }
    this.buildCheckpointAndFinish();
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }
  private sun: THREE.DirectionalLight;

  private buildBox(b: StaticBox): THREE.Object3D {
    const [hx, hy, hz] = b.half;
    const g = new THREE.Group();
    g.position.set(...b.pos);
    const m = new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.85 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), m);
    box.receiveShadow = true;
    box.castShadow = b.kind !== 'floor' && b.kind !== 'wall' && b.kind !== 'rug';
    g.add(box);
    if (b.kind === 'floor') {
      // floorboards
      const lines = new THREE.Group();
      const lm = new THREE.MeshBasicMaterial({ color: 0xcfa775 });
      for (let x = -6; x <= 6; x += 0.8) {
        const l = new THREE.Mesh(new THREE.PlaneGeometry(0.03, hz * 2), lm);
        l.rotation.x = -Math.PI / 2;
        l.position.set(x, hy + 0.002, 0);
        lines.add(l);
      }
      g.add(lines);
    }
    if (b.kind === 'wall') {
      // wainscoting stripe
      const s = new THREE.Mesh(
        new THREE.BoxGeometry(hx * 2 + 0.02, 0.9, hz * 2 + 0.02),
        new THREE.MeshStandardMaterial({ color: 0xc98aa1, roughness: 0.9 }),
      );
      s.position.y = -hy + 0.45;
      g.add(s);
    }
    if (b.kind === 'sofa') {
      const cush = new THREE.MeshStandardMaterial({ color: 0x8fdcb8, roughness: 1 });
      for (let i = -2; i <= 2; i++) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.25, 0.9), cush);
        c.position.set(i * 1.3, hy + 0.1, -0.05);
        c.castShadow = true;
        g.add(c);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 0.7, 0.3), m);
      back.position.set(0, hy + 0.3, hz - 0.15);
      back.castShadow = true;
      g.add(back);
    }
    if (b.kind === 'shelf') {
      const colors = [0xe74c3c, 0x3498db, 0xf1c40f, 0x9b59b6, 0x2ecc71];
      for (let i = 0; i < 18; i++) {
        const bk = new THREE.Mesh(
          new THREE.BoxGeometry(0.12 + (i % 3) * 0.04, 0.35 + (i % 4) * 0.05, 0.5),
          new THREE.MeshStandardMaterial({ color: colors[i % colors.length]! }),
        );
        bk.position.set(-hx + 0.3 + i * 0.36, hy + 0.18 + (i % 4) * 0.025, 0);
        bk.castShadow = true;
        g.add(bk);
      }
    }
    if (b.kind === 'hurdle') {
      const yarn = [0xe74c3c, 0x3498db, 0xf1c40f, 0x9b59b6, 0x2ecc71, 0xff7fbf];
      for (let i = 0; i < 12; i++) {
        const ball = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 12, 10),
          new THREE.MeshStandardMaterial({ color: yarn[i % yarn.length]!, roughness: 1 }),
        );
        ball.position.set(-hx + 0.5 + i * 1.0, hy + 0.08, 0);
        ball.castShadow = true;
        g.add(ball);
      }
    }
    return g;
  }

  private buildDecor(): void {
    // windows (emissive panes) along the walls for colour
    const pane = new THREE.MeshBasicMaterial({ color: 0xbfe6ff });
    for (const z of [-6, -18, -30, -40]) {
      for (const x of [-5.99, 5.99]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.1), pane);
        w.position.set(x, 1.9, z);
        w.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
        this.scene.add(w);
      }
    }
    // front door
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 0.12), new THREE.MeshStandardMaterial({ color: 0x3fae5a }));
    door.position.set(0, 1.3, -43.95);
    this.scene.add(door);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffd34d, metalness: 0.7 }));
    knob.position.set(0.8, 1.2, -43.85);
    this.scene.add(knob);
    // standing lamp near start
    const lamp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8), new THREE.MeshStandardMaterial({ color: 0x555555 }));
    pole.position.y = 0.9;
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.4, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xffe9a8, side: THREE.DoubleSide }));
    shade.position.y = 1.9;
    lamp.add(pole, shade);
    lamp.position.set(-5, 0, 2.5);
    this.scene.add(lamp);
  }

  private buildCheckpointAndFinish(): void {
    const cp = this.sim.level.checkpoints[0];
    if (cp) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      pole.position.set(-5.4, 1.1, cp.z);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), new THREE.MeshStandardMaterial({ color: 0xff5e5e, side: THREE.DoubleSide }));
      flag.position.set(-4.92, 1.9, cp.z);
      this.cpFlag.add(pole, flag);
      this.scene.add(this.cpFlag);
      this.cpFlagMat = flag.material as THREE.MeshStandardMaterial;
      const line = new THREE.Mesh(new THREE.PlaneGeometry(12, 0.25), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.012, cp.z);
      this.scene.add(line);
    }
    const fin = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 44 + this.sim.level.finishZ),
      new THREE.MeshBasicMaterial({ color: 0x7cff8a, transparent: true, opacity: 0.25 }),
    );
    fin.rotation.x = -Math.PI / 2;
    fin.position.set(0, 0.015, (this.sim.level.finishZ - 44) / 2);
    this.scene.add(fin);
  }
  private cpFlagMat: THREE.MeshStandardMaterial | null = null;

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(alpha: number, dt: number): void {
    this.t += dt;
    const sim = this.sim;

    // chair
    lerpTrack(sim.chairTrack, alpha, _p, _q);
    this.chair.position.copy(_p);
    this.chair.quaternion.copy(_q);
    const chairP = _p.clone();
    const chairQ = _q.clone();

    // grandma
    const g = sim.grandma;
    const gm = this.grandma;
    if (g.fallen && g.track) {
      lerpTrack(g.track, alpha, _p, _q);
      gm.root.position.copy(_p);
      gm.root.quaternion.copy(_q);
      gm.root.position.y -= 0.35;
    } else {
      const pose = sim.grandmaSeatPose({ p: chairP, q: chairQ });
      gm.root.position.set(pose.p.x, pose.p.y, pose.p.z);
      gm.root.quaternion.set(pose.q.x, pose.q.y, pose.q.z, pose.q.w);
      // lean away from the slide like she's hanging on
      gm.root.rotateZ(-g.slipX * g.slip * 0.5);
      gm.root.rotateX(g.slipZ * g.slip * 0.5);
    }
    this.animateGrandma(dt);
    gm.head.getWorldPosition(this.grandmaHeadWorld);

    // players
    sim.players.forEach((p, i) => this.updatePlayer(p, this.players[i]!, alpha));

    // truck
    lerpTrack(sim.truckTrack, alpha, _p, _q);
    this.truck.position.copy(_p);
    this.truck.rotation.y = sim.truckVelocityX() > 0 ? 0 : Math.PI;

    // handle markers: show free handles near the human
    const me = sim.human;
    const mp = me.body.translation();
    T.chair.handles.forEach((h, i) => {
      const m = this.handleMarkers[i]!;
      const w = sim.handleWorld(h.id);
      const free = sim.isHandleFree(h.id);
      const near = Math.hypot(w.x - mp.x, w.z - mp.z) < T.player.grabRange + 0.5;
      m.visible = free && !me.handle && near && (sim.phase === 'playing' || sim.phase === 'ready');
      m.position.set(w.x, w.y + 0.02, w.z);
      const s = 1 + Math.sin(this.t * 6) * 0.15;
      m.scale.set(s, s, s);
    });
    if (this.cpFlagMat) this.cpFlagMat.color.setHex(sim.checkpointIndex >= 0 ? 0x4cd964 : 0xff5e5e);

    this.updateCamera(dt);
    // shadow camera follows the action
    this.sun.position.set(chairP.x + 6, 14, chairP.z + 6);
    this.sun.target.position.set(chairP.x, 0, chairP.z);
    this.renderer.render(this.scene, this.camera);
  }

  private updatePlayer(p: SimPlayer, m: PlayerModel, alpha: number): void {
    lerpTrack(p.track, alpha, _p, _q);
    m.root.position.copy(_p);
    // smooth facing
    let cur = m.root.rotation.y;
    let d = p.facing - cur;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    cur += d * 0.25;
    m.root.rotation.y = cur;
    const v = p.body.linvel();
    const sp = Math.hypot(v.x, v.z);
    const bob = p.onGround ? Math.abs(Math.sin(this.t * 12)) * Math.min(1, sp / 3) * 0.08 : 0;
    m.body.position.y = bob;
    m.body.rotation.z = p.stun > 0 ? Math.sin(this.t * 30) * 0.4 : 0;
    if (p.handle) {
      // arms reach forward to the handle
      m.armL.rotation.x = -1.2;
      m.armR.rotation.x = -1.2;
    } else {
      const swing = Math.sin(this.t * 10) * Math.min(1, sp / 3) * 0.8;
      m.armL.rotation.x = swing;
      m.armR.rotation.x = -swing;
    }
  }

  private animateGrandma(dt: number): void {
    const g = this.sim.grandma;
    const m = this.grandma;
    const t = this.t;
    const mood = g.mood;
    let brow = 0;
    let mouthOpen = 0.4;
    let armUp = 0;
    let shake = 0;
    switch (mood) {
      case 'HAPPY':
      case 'CELEBRATING':
        brow = 0.25;
        mouthOpen = 0.9;
        armUp = mood === 'CELEBRATING' ? 2.6 + Math.sin(t * 12) * 0.4 : 0;
        break;
      case 'ANNOYED':
        brow = -0.3;
        mouthOpen = 0.25;
        break;
      case 'ANGRY':
        brow = -0.55;
        mouthOpen = 0.6;
        shake = 0.04;
        armUp = 1.2 + Math.sin(t * 14) * 0.6; // shaking a fist
        break;
      case 'SCARED':
        brow = 0.45;
        mouthOpen = 1.4;
        armUp = 0.9;
        break;
      case 'PANICKING':
        brow = 0.6;
        mouthOpen = 1.8;
        armUp = 2.2 + Math.sin(t * 25) * 0.7;
        shake = 0.05;
        break;
      case 'SLEEPING':
        brow = 0;
        mouthOpen = 0.2;
        break;
      case 'CONFUSED':
        brow = 0.3;
        mouthOpen = 0.5;
        break;
    }
    const k = Math.min(1, dt * 10);
    m.browL.rotation.z += (brow - m.browL.rotation.z) * k;
    m.browR.rotation.z += (-brow - m.browR.rotation.z) * k;
    m.browL.position.y = 0.13 + Math.abs(brow) * 0.03 * Math.sign(brow);
    m.browR.position.y = m.browL.position.y;
    const ms = m.mouth.scale;
    ms.y += (mouthOpen * 0.5 - ms.y) * k;
    m.armL.rotation.z += (-armUp * 0.8 - m.armL.rotation.z) * k;
    m.armR.rotation.z += (armUp * 0.8 - m.armR.rotation.z) * k;
    m.armL.rotation.x = -armUp * 0.3;
    m.armR.rotation.x = -armUp * 0.3;
    m.head.position.x = Math.sin(t * 40) * shake;
    m.head.rotation.z = mood === 'SLEEPING' ? 0.35 : Math.sin(t * 1.3) * 0.05;
    m.zzz.visible = mood === 'SLEEPING';
    if (m.zzz.visible) m.zzz.position.y = 1.2 + ((t * 0.5) % 0.4);
    // wig pops up on big jumps/falls
    const lift = g.fallen ? 0.25 : Math.max(0, this.sim.chair.linvel().y - 2) * 0.05;
    m.wig.position.y += (lift - m.wig.position.y) * k;
  }

  private updateCamera(dt: number): void {
    const me = this.sim.human;
    const pp = me.track.p;
    const c = this.sim.chairTrack.p;
    const target = new THREE.Vector3(pp.x * 0.55 + c.x * 0.45, 1.0, pp.z * 0.55 + c.z * 0.45);
    const dist = 6.6;
    const off = new THREE.Vector3(
      Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist,
      Math.sin(this.camPitch) * dist + 0.6,
      Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist,
    );
    const desired = target.clone().add(off);
    // keep the camera inside the room
    desired.x = Math.max(-5.6, Math.min(5.6, desired.x));
    desired.z = Math.max(-43.4, Math.min(3.6, desired.z));
    const k = 1 - Math.exp(-dt * 8);
    this.camPos.lerp(desired, k);
    this.camLook.lerp(target, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  /** Adaptive resolution: drop pixel ratio when frames are slow. */
  adaptQuality(fps: number): void {
    const cur = this.renderer.getPixelRatio();
    if (fps < 45 && cur > 0.75) this.renderer.setPixelRatio(Math.max(0.75, cur - 0.25));
    else if (fps > 58 && cur < this.pixelRatioCap) this.renderer.setPixelRatio(Math.min(this.pixelRatioCap, cur + 0.25));
  }

  worldToScreen(v: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * window.innerWidth, y: (-p.y * 0.5 + 0.5) * window.innerHeight, visible: p.z < 1 };
  }
}
