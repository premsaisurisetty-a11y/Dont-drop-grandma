import * as THREE from 'three';

/**
 * Floor marker under a carrier: a ring in the team colour plus a shape that differs per slot
 * (Red ▲, Blue ●, Green ■, Yellow ◆) in front of the feet, so players can tell carriers apart
 * without relying on colour. Visual only; the renderer moves it with the player.
 */
export const MARKER_SHAPES = ['triangle', 'circle', 'square', 'diamond'] as const;

function symbol(slot: number): THREE.BufferGeometry {
  const r = 0.085;
  const sh = new THREE.Shape();
  switch (MARKER_SHAPES[slot] ?? 'circle') {
    case 'triangle':
      sh.moveTo(0, r * 1.25);
      sh.lineTo(r * 1.1, -r * 0.7);
      sh.lineTo(-r * 1.1, -r * 0.7);
      break;
    case 'square':
      sh.moveTo(-r * 0.85, -r * 0.85);
      sh.lineTo(r * 0.85, -r * 0.85);
      sh.lineTo(r * 0.85, r * 0.85);
      sh.lineTo(-r * 0.85, r * 0.85);
      break;
    case 'diamond':
      sh.moveTo(0, r * 1.25);
      sh.lineTo(r * 0.95, 0);
      sh.lineTo(0, -r * 1.25);
      sh.lineTo(-r * 0.95, 0);
      break;
    default:
      sh.absarc(0, 0, r, 0, Math.PI * 2, false);
  }
  const g = new THREE.ShapeGeometry(sh, 16);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, -0.5); // in front of the feet (carriers face -Z)
  return g;
}

const geometries = new Map<number, THREE.BufferGeometry[]>();

function shared(slot: number): THREE.BufferGeometry[] {
  let g = geometries.get(slot);
  if (!g) {
    const ring = new THREE.RingGeometry(0.33, 0.39, 40);
    ring.rotateX(-Math.PI / 2);
    g = [ring, symbol(slot)];
    geometries.set(slot, g);
  }
  return g;
}

export function makeTeamMarker(slot: number, color: number): THREE.Group {
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const group = new THREE.Group();
  group.name = `team_marker_${slot}`;
  group.userData.shape = MARKER_SHAPES[slot] ?? 'circle';
  for (const g of shared(slot)) {
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = 1;
    group.add(m);
  }
  return group;
}
