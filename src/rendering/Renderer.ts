import * as THREE from 'three';
import type { Simulation, SimPlayer, Tracked } from '../sim/Simulation';
import type { StaticBox } from '../maps/GrandmaHouse';
import { TUNING as T } from '../config/tuning';
import { makeBall, makeCar, makeChair, makeCookie, makeDoor, makeGrandma, makeLamp, makeLooseWig, makePlayer, makeTruck, type GrandmaModel, type PlayerModel } from './Models';
import { NEIGHBORHOOD, ROAD_HALF_WIDTH, CROSSWALK_HALF_WIDTH } from '../maps/Neighborhood';
import { crossingGap } from '../maps/Movers';
import type { CheckpointDef, MoverDef } from '../maps/GrandmaHouse';
import type { Road } from '../maps/Neighborhood';
import type { ChunkDef } from '../maps/Endless';
import { ENDLESS_HALF, distanceAt } from '../maps/Endless';
import type { Cookie, MoverRuntime } from '../sim/Simulation';

/** Free GPU memory of an object tree that is being thrown away. */
function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
      const map = (m as THREE.MeshBasicMaterial).map;
      if (map) map.dispose();
      m.dispose();
    }
  });
}

const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);
const segmentDirection = new THREE.Vector3();
const handlePoint = new THREE.Vector3();
const wrist = new THREE.Vector3();
const elbow = new THREE.Vector3();

function poseSegment(part: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3): void {
  segmentDirection.subVectors(to, from);
  part.position.addVectors(from, to).multiplyScalar(0.5);
  part.scale.y = Math.max(0.001, segmentDirection.length());
  part.quaternion.setFromUnitVectors(up, segmentDirection.normalize());
}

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
  private movers = new Map<MoverRuntime, { obj: THREE.Object3D; cord: THREE.Line | null }>();
  private cookies = new Map<Cookie, THREE.Group>();
  /** Everything that belongs to the current course (rebuilt when the course changes). */
  private levelRoot = new THREE.Group();
  private builtVersion = -1;
  private chunkGroups = new Map<number, THREE.Group>();
  private looseWig = makeLooseWig();
  private cpFlags = new Map<CheckpointDef, THREE.MeshStandardMaterial>();
  private crossingLights = new Map<Road, THREE.MeshBasicMaterial>();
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

    this.scene.add(this.levelRoot);
    this.buildCourse();

    this.scene.add(this.chair);
    this.scene.add(this.grandma.root);
    this.syncPlayers();
    this.looseWig.visible = false;
    this.scene.add(this.looseWig);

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
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }
  private sun: THREE.DirectionalLight;

  private buildBox(b: StaticBox): THREE.Object3D {
    const [hx, hy, hz] = b.half;
    const g = new THREE.Group();
    g.position.set(...b.pos);
    if (b.rotX) g.rotation.x = b.rotX;
    const m =
      b.kind === 'puddle'
        ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.85 })
        : new THREE.MeshStandardMaterial({ color: b.color, roughness: 0.85 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2), m);
    box.receiveShadow = true;
    box.castShadow = !['floor', 'wall', 'rug', 'puddle', 'grass', 'paving', 'fence'].includes(b.kind);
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
      const width = (2 * hx - 0.5) / 4;
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Mesh(new THREE.BoxGeometry(width - 0.04, 0.23, 1), cush);
        c.position.set((i - 1.5) * width, hy + 0.1, 0.06);
        c.castShadow = true;
        g.add(c);
      }
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.4, hz * 2), m);
        arm.position.set(side * (hx - 0.14), hy + 0.18, 0);
        arm.castShadow = true;
        g.add(arm);
      }
      const back = new THREE.Mesh(new THREE.BoxGeometry(hx * 2, 0.7, 0.3), m);
      back.position.set(0, hy + 0.3, -hz + 0.15);
      back.castShadow = true;
      g.add(back);
    }
    if (b.kind === 'shelf') {
      const colors = [0xe74c3c, 0x3498db, 0xf1c40f, 0x9b59b6, 0x2ecc71];
      for (let i = 0; i < 9; i++) {
        const bk = new THREE.Mesh(
          new THREE.BoxGeometry(0.12 + (i % 3) * 0.04, 0.35 + (i % 4) * 0.05, 0.5),
          new THREE.MeshStandardMaterial({ color: colors[i % colors.length]! }),
        );
        bk.position.set(-hx + (i + 0.5) * (2 * hx / 9), hy + 0.18 + (i % 4) * 0.025, 0);
        bk.castShadow = true;
        g.add(bk);
      }
    }
    if (b.kind === 'counter') {
      const top = new THREE.Mesh(new THREE.BoxGeometry(hx * 2 + 0.08, 0.06, hz * 2 + 0.08), new THREE.MeshStandardMaterial({ color: 0x8fb3c9, roughness: 0.3 }));
      top.position.y = hy + 0.03;
      g.add(top);
      const pots = [0xe74c3c, 0xf1c40f, 0x2ecc71];
      for (let i = 0; i < 3; i++) {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.14, 0.22, 12), new THREE.MeshStandardMaterial({ color: pots[i]! }));
        pot.position.set(0, hy + 0.17, -hz + 1 + i * (hz - 0.5));
        pot.castShadow = true;
        g.add(pot);
      }
    }
    if (b.kind === 'planter') {
      const leaves = new THREE.MeshStandardMaterial({ color: 0x457c52 });
      for (let i = 0; i < 6; i++) {
        const plant = new THREE.Mesh(new THREE.IcosahedronGeometry(0.46, 0), leaves);
        plant.position.set((i - 2.5) * hx / 3, hy + 0.22, 0);
        plant.scale.set(1.3, 1 + (i % 3) * 0.23, 0.9);
        plant.castShadow = true;
        g.add(plant);
      }
    }
    if (b.kind === 'stall') {
      const wood = new THREE.MeshStandardMaterial({ color: 0x785044 });
      const stripe = new THREE.MeshStandardMaterial({ color: 0xffedcc });
      for (const x of [-hx + 0.13, hx - 0.13]) {
        for (const z of [-hz + 0.15, hz - 0.15]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, 1.54, 0.13), wood);
          post.position.set(x, hy + 0.72, z);
          g.add(post);
        }
      }
      for (let i = 0; i < 8; i++) {
        const panel = new THREE.Mesh(new THREE.BoxGeometry(hx / 4 + 0.018, 0.16, hz * 2.15), i % 2 ? stripe : m);
        panel.position.set((i - 3.5) * hx / 4, hy + 1.51, 0);
        panel.castShadow = true;
        g.add(panel);
      }
    }
    if (b.kind === 'puddle') {
      // a toppled milk carton at the edge of the spill
      const carton = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.55), new THREE.MeshStandardMaterial({ color: 0x5fa8ff }));
      carton.position.set(hx - 0.4, 0.15, -hz + 0.6);
      carton.rotation.y = 0.6;
      carton.castShadow = true;
      g.add(carton);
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

  private buildLivingRoomRunner(): void {
    const route = this.sim.level.livingRoom.runner;
    for (const [width, y, color] of [[1.45, 0.015, 0xf0be78], [1.32, 0.018, 0x9f3653]] as const) {
      const vertices: number[] = [];
      const indices: number[] = [];
      route.forEach(([x, z], i) => {
        vertices.push(x - width, y, z, x + width, y, z);
        if (i > 0) {
          const j = (i - 1) * 2;
          indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
        }
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const rug = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 1 }));
      rug.receiveShadow = true;
      this.levelRoot.add(rug);
    }

    const chevron = new THREE.Shape();
    chevron.moveTo(-0.32, 0);
    chevron.lineTo(0, 0.27);
    chevron.lineTo(0.32, 0);
    chevron.lineTo(0.32, -0.13);
    chevron.lineTo(0, 0.13);
    chevron.lineTo(-0.32, -0.13);
    chevron.closePath();
    const geometry = new THREE.ShapeGeometry(chevron);
    geometry.rotateX(-Math.PI / 2);
    const stitch = new THREE.MeshBasicMaterial({ color: 0xffda95 });
    for (let i = 1; i < route.length; i++) {
      const [fromX, fromZ] = route[i - 1]!;
      const [toX, toZ] = route[i]!;
      const arrow = new THREE.Mesh(geometry, stitch);
      arrow.position.set((fromX + toX) / 2, 0.023, (fromZ + toZ) / 2);
      arrow.rotation.y = Math.atan2(fromX - toX, fromZ - toZ);
      this.levelRoot.add(arrow);
    }
  }

  private buildDecor(): void {
    // windows (emissive panes) along the walls for colour
    const pane = new THREE.MeshBasicMaterial({ color: 0xbfe6ff });
    const windowTrim = new THREE.MeshBasicMaterial({ color: 0xffecd7 });
    const windowFrame = new THREE.PlaneGeometry(2.16, 1.26);
    const mullion = new THREE.PlaneGeometry(0.055, 1.1);
    const crossbar = new THREE.PlaneGeometry(2, 0.055);
    for (const z of [-6, -18, -36, -44, -52, -62, -70]) {
      for (const x of [-5.99, 5.99]) {
        const w = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.1), pane);
        w.position.set(x, 1.9, z);
        w.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
        this.levelRoot.add(w);
        if (z >= -18) {
          const frame = new THREE.Mesh(windowFrame, windowTrim);
          const upright = new THREE.Mesh(mullion, windowTrim);
          const bar = new THREE.Mesh(crossbar, windowTrim);
          frame.position.z = -0.002;
          upright.position.z = bar.position.z = 0.002;
          w.add(frame, upright, bar);
        }
      }
    }
    // front door
    const door = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 0.12), new THREE.MeshStandardMaterial({ color: 0x3fae5a }));
    door.position.set(2.62, 1.3, -75.05);
    door.rotation.y = Math.PI / 2;
    this.levelRoot.add(door);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), new THREE.MeshStandardMaterial({ color: 0xffd34d, metalness: 0.7 }));
    knob.position.set(2.53, 1.2, -75.83);
    this.levelRoot.add(knob);
    // standing lamp near start
    const lamp = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.8), new THREE.MeshStandardMaterial({ color: 0x555555 }));
    pole.position.y = 0.9;
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.4, 16, 1, true), new THREE.MeshStandardMaterial({ color: 0xffe9a8, side: THREE.DoubleSide }));
    shade.position.y = 1.9;
    lamp.add(pole, shade);
    lamp.position.set(-5, 0, 2.5);
    this.levelRoot.add(lamp);
  }

  private buildNeighborhood(parent: THREE.Object3D = this.levelRoot, roads: Road[] = this.sim.level.roads, scenery = true): void {
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x484e5c });
    const white = new THREE.MeshBasicMaterial({ color: 0xfff2d6 });
    const yellow = new THREE.MeshBasicMaterial({ color: 0xeab75a });
    const post = new THREE.MeshStandardMaterial({ color: 0x323947 });
    const surface = (width: number, depth: number, x: number, z: number, y: number, material: THREE.Material) => {
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material);
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(x, y, z);
      plane.receiveShadow = true;
      parent.add(plane);
    };
    for (const road of roads) {
      surface(48, ROAD_HALF_WIDTH * 2, 0, road.z, 0.021, asphalt);
      for (const side of [-1, 1]) {
        surface(48, 0.115, 0, road.z + side * (ROAD_HALF_WIDTH - 0.17), 0.025, white);
        for (let x = 4.4; x < 23; x += 3) surface(1.5, 0.09, x * side, road.z, 0.025, yellow);
      }
      for (let i = -3; i <= 3; i++) surface(0.34, ROAD_HALF_WIDTH * 1.79, i * CROSSWALK_HALF_WIDTH / 3, road.z, 0.028, white);
      const bulb = new THREE.MeshBasicMaterial({ color: 0xf25651 });
      this.crossingLights.set(road, bulb);
      for (const z of [road.z - 4.3, road.z + 4.3]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 1.6, 8), post);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.4, 0.27), post);
        const light = new THREE.Mesh(new THREE.SphereGeometry(0.126, 10, 8), bulb);
        pole.position.set(2.47, 0.8, z);
        head.position.set(2.47, 1.64, z);
        light.position.set(2.47, 1.66, z + 0.13);
        parent.add(pole, head, light);
      }
    }
    if (!scenery) return;
    const bark = new THREE.MeshStandardMaterial({ color: 0x87684b });
    const leaves = new THREE.MeshStandardMaterial({ color: 0x4e9466 });
    const trunkGeometry = new THREE.CylinderGeometry(0.13, 0.22, 1.8, 7);
    const leafGeometry = new THREE.IcosahedronGeometry(1.23, 1);
    for (const z of [-82, -91, -113, -122, -133, -145, -173, -181, -202, -214]) {
      for (const side of [-1, 1]) {
        const x = side * (7.1 + (Math.abs(z) % 3) * 0.47);
        const trunk = new THREE.Mesh(trunkGeometry, bark);
        const crown = new THREE.Mesh(leafGeometry, leaves);
        trunk.position.set(x, 0.9, z);
        crown.position.set(x, 2.25, z);
        crown.scale.y = 1.26;
        crown.castShadow = true;
        parent.add(trunk, crown);
      }
    }
    const signCanvas = document.createElement('canvas');
    signCanvas.width = 512;
    signCanvas.height = 128;
    const ctx = signCanvas.getContext('2d')!;
    ctx.fillStyle = '#42283d';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#f5c56b';
    ctx.lineWidth = 8;
    ctx.strokeRect(11, 11, 490, 106);
    ctx.fillStyle = '#fff0cf';
    ctx.font = '900 60px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BINGO HALL', 256, 65);
    const signTexture = new THREE.CanvasTexture(signCanvas);
    signTexture.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.8), new THREE.MeshBasicMaterial({ map: signTexture }));
    sign.position.set(0, 2.8, NEIGHBORHOOD.endZ + 0.1);
    const doors = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.55, 0.12), new THREE.MeshStandardMaterial({ color: 0x664076 }));
    doors.position.set(0, 1.275, NEIGHBORHOOD.endZ + 0.13);
    parent.add(sign, doors);
  }

  private buildCheckpointAndFinish(): void {
    for (const cp of this.sim.level.checkpoints) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      pole.position.set(-5.4, 1.1, cp.z);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), new THREE.MeshStandardMaterial({ color: 0xff5e5e, side: THREE.DoubleSide }));
      flag.position.set(-4.92, 1.9, cp.z);
      this.levelRoot.add(pole, flag);
      this.cpFlags.set(cp, flag.material as THREE.MeshStandardMaterial);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(12, 0.25), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.012, cp.z);
      this.levelRoot.add(line);
    }
    const fin = new THREE.Mesh(
      new THREE.PlaneGeometry(8, this.sim.level.finishZ - NEIGHBORHOOD.endZ),
      new THREE.MeshBasicMaterial({ color: 0x7cff8a, transparent: true, opacity: 0.25 }),
    );
    fin.rotation.x = -Math.PI / 2;
    fin.position.set(0, 0.029, (this.sim.level.finishZ + NEIGHBORHOOD.endZ) / 2);
    this.levelRoot.add(fin);
  }

  private makeMover(d: MoverDef): { obj: THREE.Object3D; cord: THREE.Line | null } {
    let obj: THREE.Object3D;
    if (d.model === 'truck' && 'box' in d.shape) obj = makeTruck(d.shape.box);
    else if (d.model === 'car') obj = makeCar(d.color);
    else if (d.model === 'door' && 'box' in d.shape) obj = makeDoor(d.shape.box, d.color);
    else if (d.model === 'lamp' && 'ball' in d.shape) obj = makeLamp(d.shape.ball, d.color);
    else obj = makeBall('ball' in d.shape ? d.shape.ball : 0.4, d.color);
    this.scene.add(obj);
    let cord: THREE.Line | null = null;
    if (d.motion.type === 'pendulum') {
      cord = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0x333333 }));
      this.scene.add(cord);
    }
    return { obj, cord };
  }

  /** (Re)build the meshes of the current course. Endless chunks are added by syncCourse(). */
  private buildCourse(): void {
    for (const child of [...this.levelRoot.children]) {
      this.levelRoot.remove(child);
      disposeTree(child);
    }
    this.chunkGroups.clear();
    this.cpFlags.clear();
    this.crossingLights.clear();
    const sim = this.sim;
    if (sim.course === 'story') {
      for (const b of sim.level.boxes) if (b.kind !== 'boundary') this.levelRoot.add(this.buildBox(b));
      this.buildLivingRoomRunner();
      this.buildDecor();
      this.buildNeighborhood();
      this.buildCheckpointAndFinish();
      this.scene.background = new THREE.Color(0xfde3c8);
      (this.scene.fog as THREE.Fog).color.set(0xfde3c8);
    } else {
      this.scene.background = new THREE.Color(0xbfe3f2);
      (this.scene.fog as THREE.Fog).color.set(0xbfe3f2);
    }
    this.builtVersion = sim.levelVersion;
  }

  /** Rebuild after a course switch; add/remove endless chunk meshes as the sim streams them. */
  private syncCourse(): void {
    const sim = this.sim;
    if (this.builtVersion !== sim.levelVersion) this.buildCourse();
    if (sim.course !== 'endless') return;
    for (const [idx, chunk] of sim.chunks) if (!this.chunkGroups.has(idx)) this.buildChunk(chunk);
    for (const [idx, group] of this.chunkGroups)
      if (!sim.chunks.has(idx)) {
        this.levelRoot.remove(group);
        disposeTree(group);
        this.chunkGroups.delete(idx);
        for (const [cp] of this.cpFlags) if (cp.z <= group.userData.z0 && cp.z > group.userData.z1) this.cpFlags.delete(cp);
      }
  }

  private buildChunk(c: ChunkDef): void {
    const g = new THREE.Group();
    g.userData = { z0: c.z0, z1: c.z1 };
    for (const b of c.boxes) if (b.kind !== 'boundary') g.add(this.buildBox(b));
    if (c.roads.length) this.buildNeighborhood(g, c.roads, false);
    // scenery outside the fences
    const bark = new THREE.MeshStandardMaterial({ color: 0x87684b });
    const leaves = new THREE.MeshStandardMaterial({ color: c.theme.name === 'Seaside Walk' ? 0x5aa37f : 0x4e9466 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x323947 });
    const glow = new THREE.MeshBasicMaterial({ color: 0xfff2b0 });
    for (const d of c.decor) {
      const o = new THREE.Group();
      o.position.set(d.x, 0, d.z);
      o.scale.setScalar(d.scale);
      if (d.kind === 'tree') {
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.22, 1.8, 7), bark);
        trunk.position.y = 0.9;
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.23, 1), leaves);
        crown.position.y = 2.25;
        crown.scale.y = 1.26;
        crown.castShadow = true;
        o.add(trunk, crown);
      } else if (d.kind === 'bush') {
        const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.75, 1), leaves);
        bush.position.y = 0.45;
        bush.scale.y = 0.7;
        o.add(bush);
      } else {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 3, 8), metal);
        pole.position.y = 1.5;
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), glow);
        bulb.position.y = 3.05;
        o.add(pole, bulb);
      }
      g.add(o);
    }
    // checkpoint flag + distance board
    if (c.checkpoint) {
      const cp = c.checkpoint;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      pole.position.set(-(ENDLESS_HALF - 0.6), 1.1, cp.z);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.55), new THREE.MeshStandardMaterial({ color: 0xff5e5e, side: THREE.DoubleSide }));
      flag.position.set(-(ENDLESS_HALF - 1.08), 1.9, cp.z);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(ENDLESS_HALF * 2, 0.25), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6 }));
      line.rotation.x = -Math.PI / 2;
      line.position.set(0, 0.03, cp.z);
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 96;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#2b1840';
      ctx.fillRect(0, 0, 256, 96);
      ctx.fillStyle = '#ffd34d';
      ctx.font = '900 54px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.round(distanceAt(c.z0))} m`, 128, 50);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ map: tex }));
      board.position.set(ENDLESS_HALF - 0.9, 1.7, cp.z);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.4), metal);
      post.position.set(ENDLESS_HALF - 0.9, 0.7, cp.z - 0.02);
      g.add(pole, flag, line, board, post);
      this.cpFlags.set(cp, flag.material as THREE.MeshStandardMaterial);
    }
    this.levelRoot.add(g);
    this.chunkGroups.set(c.index, g);
  }

  /** Keep previously used carriers around when the selected team size changes. */
  private syncPlayers(): void {
    const sim = this.sim;
    while (this.players.length < sim.players.length) {
      const p = sim.players[this.players.length]!;
      const m = makePlayer(p.id, p.color);
      this.players.push(m);
      this.scene.add(m.root);
    }
    this.players.forEach((model, i) => (model.root.visible = i < sim.players.length));
  }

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
    this.syncPlayers();
    sim.players.forEach((p, i) => this.updatePlayer(p, this.players[i]!, alpha));

    // course + endless chunks
    this.syncCourse();

    // moving hazards (created/removed as endless chunks stream in and out)
    const liveMovers = new Set<MoverRuntime>();
    sim.movers.forEach((m) => {
      liveMovers.add(m);
      let r = this.movers.get(m);
      if (!r) {
        r = this.makeMover(m.def);
        this.movers.set(m, r);
      }
      lerpTrack(m.track, alpha, _p, _q);
      r.obj.position.copy(_p);
      r.obj.quaternion.copy(_q);
      if (m.def.model === 'truck') r.obj.rotation.y = m.v.x > 0 ? 0 : Math.PI;
      if (m.def.model === 'ball') r.obj.rotation.z = -_p.x / 0.45; // roll
      if (r.cord && m.def.motion.type === 'pendulum') {
        const pos = r.cord.geometry.attributes.position as THREE.BufferAttribute;
        pos.setXYZ(0, ...m.def.motion.pivot);
        pos.setXYZ(1, _p.x, _p.y + 0.3, _p.z);
        pos.needsUpdate = true;
      }
    });
    for (const [m, r] of this.movers)
      if (!liveMovers.has(m)) {
        this.scene.remove(r.obj);
        disposeTree(r.obj);
        if (r.cord) {
          this.scene.remove(r.cord);
          disposeTree(r.cord);
        }
        this.movers.delete(m);
      }
    // cookies spin and bob until collected
    const liveCookies = new Set<Cookie>();
    sim.cookies.forEach((c, i) => {
      liveCookies.add(c);
      let m = this.cookies.get(c);
      if (!m) {
        m = makeCookie();
        m.position.set(c.x, 0.55, c.z);
        this.scene.add(m);
        this.cookies.set(c, m);
      }
      m.visible = !c.taken;
      m.rotation.y = this.t * 2 + i;
      m.position.y = 0.6 + Math.sin(this.t * 3 + i) * 0.08;
    });
    for (const [c, m] of this.cookies)
      if (!liveCookies.has(c)) {
        this.scene.remove(m);
        disposeTree(m);
        this.cookies.delete(c);
      }
    // flying wig
    const w = sim.wig;
    this.grandma.wig.visible = w.on;
    this.looseWig.visible = !!w.track;
    if (w.track) {
      lerpTrack(w.track, alpha, _p, _q);
      this.looseWig.position.copy(_p);
      this.looseWig.quaternion.copy(_q);
    }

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
    for (const [cp, f] of this.cpFlags) f.color.setHex(sim.level.checkpoints.indexOf(cp) <= sim.checkpointIndex ? 0x4cd964 : 0xff5e5e);
    for (const road of sim.level.roads) {
      const light = this.crossingLights.get(road);
      if (!light) continue;
      const clear = crossingGap(road, sim.moverTime, sim.trafficScale) >= T.traffic.crossingSeconds;
      light.color.setHex(clear ? 0x62ea8e : 0xf25651);
    }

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
    const velocity = p.body.linvel();
    const stride = Math.min(1, Math.hypot(velocity.x, velocity.z) / T.player.walkSpeed);
    const cycle = Math.sin(this.t * 12 + p.id * Math.PI / 2);
    m.body.position.y = p.onGround ? Math.abs(cycle) * stride * 0.028 : 0;
    m.body.rotation.z = p.stun > 0 ? Math.sin(this.t * 30) * 0.4 : 0;
    m.head.rotation.z = cycle * stride * 0.04;
    m.legs[0].rotation.x = p.onGround ? cycle * stride * 0.65 : 0.32;
    m.legs[1].rotation.x = p.onGround ? -cycle * stride * 0.65 : -0.28;

    const grip = p.handle && T.chair.handles.find((h) => h.id === p.handle);
    if (grip) {
      this.chair.localToWorld(handlePoint.set(grip.x, 0, grip.z));
      m.body.worldToLocal(handlePoint);
    }
    m.arms.forEach(({ shoulder, upper, forearm, hand }, i) => {
      const side = i === 0 ? -1 : 1;
      if (grip) {
        wrist.copy(handlePoint);
        wrist.x += side * 0.056;
        wrist.y += 0.022;
      } else {
        wrist.set(shoulder.x + side * 0.032, -0.31, -side * cycle * stride * 0.15);
      }
      wrist.sub(shoulder).clampLength(0, 0.7).add(shoulder);
      elbow.lerpVectors(shoulder, wrist, 0.48);
      elbow.x += side * 0.055;
      elbow.y -= grip ? 0.096 : 0.01;
      poseSegment(upper, shoulder, elbow);
      poseSegment(forearm, elbow, wrist);
      hand.position.copy(wrist);
    });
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
    const blink = t % 4.2;
    m.eyes.scale.y = mood === 'SLEEPING' ? 0.08 : blink < 0.16 ? 1 - 0.92 * Math.sin((blink / 0.16) * Math.PI) : 1;
    const ms = m.mouth.scale;
    ms.y += (mouthOpen * 0.5 - ms.y) * k;
    m.armL.rotation.z += (-armUp * 0.8 - m.armL.rotation.z) * k;
    m.armR.rotation.z += (armUp * 0.8 - m.armR.rotation.z) * k;
    m.armL.rotation.x = -armUp * 0.3;
    m.armR.rotation.x = -armUp * 0.3;
    m.head.position.x = Math.sin(t * 40) * shake;
    m.head.rotation.z = mood === 'SLEEPING' ? 0.35 : Math.sin(t * 1.3) * 0.05;
    const tantrum = this.sim.tantrumTimer > 0;
    m.slipper.visible = tantrum;
    if (tantrum) {
      m.armR.rotation.z = 2.4;
      m.armR.rotation.x = Math.sin(t * 22) * 1.4;
      m.browL.rotation.z = -0.6;
      m.browR.rotation.z = 0.6;
    }
    m.zzz.visible = mood === 'SLEEPING' || this.sim.surprises.current?.kind === 'doze';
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
    if (this.sim.course === 'endless') {
      desired.x = THREE.MathUtils.clamp(desired.x, -(ENDLESS_HALF - 0.4), ENDLESS_HALF - 0.4);
      desired.z = Math.min(desired.z, 6.6);
    } else {
      const cameraWidth = pp.z > NEIGHBORHOOD.startZ ? 5.6 : NEIGHBORHOOD.halfWidth - 0.4;
      desired.x = THREE.MathUtils.clamp(desired.x, -cameraWidth, cameraWidth);
      desired.z = THREE.MathUtils.clamp(desired.z, NEIGHBORHOOD.endZ + 0.6, 3.6);
    }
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
