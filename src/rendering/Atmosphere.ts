import * as THREE from 'three';

/**
 * Lightweight sky + light mood (no post-processing): a gradient sky dome that follows the camera,
 * fog matching the horizon, and hemisphere/sun colours that blend from Grandma's warm indoor light
 * to a bright afternoon outside. Purely visual; reads nothing but where the camera/chair is.
 */
export interface Mood {
  skyTop: number;
  horizon: number;
  ground: number;
  hemiSky: number;
  hemiGround: number;
  hemi: number;
  sunColor: number;
  sun: number;
  fogNear: number;
  fogFar: number;
}

export const MOODS: Record<'indoor' | 'outdoor', Mood> = {
  indoor: { skyTop: 0xf6cfa8, horizon: 0xfde3c8, ground: 0xf3d6b4, hemiSky: 0xfff1de, hemiGround: 0xc49a78, hemi: 1.7, sunColor: 0xfff0dc, sun: 2.0, fogNear: 28, fogFar: 72 },
  outdoor: { skyTop: 0x6fb9ea, horizon: 0xd9edf5, ground: 0xcfe0c0, hemiSky: 0xe8f4ff, hemiGround: 0x9e8a62, hemi: 1.55, sunColor: 0xfff2d8, sun: 2.45, fogNear: 34, fogFar: 92 },
};

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // always at the far plane
}`;
const FRAG = /* glsl */ `
uniform vec3 top;
uniform vec3 horizon;
uniform vec3 ground;
varying vec3 vDir;
void main() {
  float h = vDir.y;
  vec3 c = h > 0.0 ? mix(horizon, top, pow(smoothstep(0.0, 0.75, h), 0.8)) : mix(horizon, ground, smoothstep(0.0, -0.2, h));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const _a = new THREE.Color();
const _b = new THREE.Color();

export class Atmosphere {
  readonly dome: THREE.Mesh;
  private uniforms = { top: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, ground: { value: new THREE.Color() } };
  /** current indoor amount (0 = outdoors, 1 = inside the house) */
  indoor = -1;

  constructor(
    private scene: THREE.Scene,
    private hemi: THREE.HemisphereLight,
    private sun: THREE.DirectionalLight,
  ) {
    const material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), material);
    this.dome.name = 'sky dome';
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    scene.add(this.dome);
    scene.background = null;
    this.set(0);
  }

  /** Blend between the outdoor (0) and indoor (1) mood. Cheap; only does work when the amount changes. */
  set(indoor: number): void {
    const t = Math.min(1, Math.max(0, indoor));
    if (Math.abs(t - this.indoor) < 1e-3) return;
    this.indoor = t;
    const a = MOODS.outdoor;
    const b = MOODS.indoor;
    const mix = (x: number, y: number, out: THREE.Color) => out.setHex(x).lerp(_b.setHex(y), t);
    mix(a.skyTop, b.skyTop, this.uniforms.top.value);
    mix(a.horizon, b.horizon, this.uniforms.horizon.value);
    mix(a.ground, b.ground, this.uniforms.ground.value);
    const fog = this.scene.fog as THREE.Fog | null;
    if (fog) {
      fog.color.copy(this.uniforms.horizon.value);
      fog.near = a.fogNear + (b.fogNear - a.fogNear) * t;
      fog.far = a.fogFar + (b.fogFar - a.fogFar) * t;
    }
    mix(a.hemiSky, b.hemiSky, this.hemi.color);
    mix(a.hemiGround, b.hemiGround, this.hemi.groundColor);
    this.hemi.intensity = a.hemi + (b.hemi - a.hemi) * t;
    mix(a.sunColor, b.sunColor, this.sun.color);
    this.sun.intensity = a.sun + (b.sun - a.sun) * t;
    _a.set(0); // keep the scratch colours referenced (no allocations per frame)
  }

  /** Keep the dome centred on the camera. */
  follow(camera: THREE.Camera): void {
    this.dome.position.copy(camera.position);
  }

  dispose(): void {
    this.dome.geometry.dispose();
    (this.dome.material as THREE.Material).dispose();
    this.dome.removeFromParent();
  }
}
