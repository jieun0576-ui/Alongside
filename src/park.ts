import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, CircleGeometry, DodecahedronGeometry, DoubleSide,
  Float32BufferAttribute, Group, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Object3D, PlaneGeometry, RepeatWrapping, SRGBColorSpace, SphereGeometry,
  type Material, type Scene,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BEACH, BOARDWALK, FIRES, GRASS, MAX_TREES, PLAZA, TRAIL_PATH, TRAIL_WIDTH, TREE_GROW_S, inPlaza, insideLoop } from './protocol';

// Toronto's Harbourfront around Sugar Beach, in a soft, detailed low-poly style: a plank boardwalk with a
// granite edge and street lights, wave benches, a rubber running track looping through a lawn with flowers,
// street maples, the pink-and-white sand of Sugar Beach with its umbrellas and Muskoka chairs, a campfire plaza,
// Queens Quay and its towers behind, and the islands across the water.
// Only for looks, apart from `seats`: taps land on the ground boxes in world.ts.
// shortcut: hand-placed shapes; Hoon's OpenStreetMap model can replace this later.

const W = 120; // the ground runs 120 m along the shore, x -60..60
const lambert = (o: ConstructorParameters<typeof MeshLambertMaterial>[0]) => new MeshLambertMaterial(o);

// Seeded, so every phone builds the same park.
function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rand = seeded(7);

// A small canvas texture: a base colour, soft noise, then anything else drawn on top.
function tex(base: string, noise: number, repeat: [number, number], draw?: (c: CanvasRenderingContext2D, n: number) => void) {
  const n = 128;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const c = cv.getContext('2d')!;
  c.fillStyle = base;
  c.fillRect(0, 0, n, n);
  const img = c.getImageData(0, 0, n, n);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (rand() - 0.5) * noise;
    img.data[i] += v;
    img.data[i + 1] += v;
    img.data[i + 2] += v;
  }
  c.putImageData(img, 0, 0);
  draw?.(c, n);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(...repeat);
  return t;
}
const specks = (cols: string[], count: number) => (c: CanvasRenderingContext2D, n: number) => {
  c.globalAlpha = 0.45;
  for (let i = 0; i < count; i++) {
    c.fillStyle = cols[i % cols.length];
    c.fillRect(rand() * n, rand() * n, 1 + rand(), 1 + rand());
  }
  c.globalAlpha = 1;
};

// Bake a little model made of coloured parts into one geometry, its colours kept per vertex,
// so hundreds of copies draw in one go.
type Part = [BufferGeometry, string];
function bake(parts: Part[]) {
  const geos = parts.map(([g, colour]) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    const c = new Color(colour);
    n.setAttribute('color', new Float32BufferAttribute(Array.from({ length: n.getAttribute('position').count }, () => [c.r, c.g, c.b]).flat(), 3));
    return n;
  });
  const m = mergeGeometries(geos)!;
  m.computeVertexNormals();
  return m;
}
// A box part, placed and turned.
function bx(w: number, h: number, d: number, colour: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): Part {
  const g = new BoxGeometry(w, h, d);
  g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  return [g, colour];
}
const baked = lambert({ vertexColors: true });

type Spot = { x: number; y?: number; z: number; s?: number; r?: number };
// Many copies of one shape, drawn in one go, each optionally tinted.
function many(geo: BufferGeometry, mat: Material, spots: Spot[], tint?: (i: number) => Color) {
  const m = new InstancedMesh(geo, mat, spots.length);
  const o = new Object3D();
  spots.forEach((p, i) => {
    o.position.set(p.x, p.y ?? 0, p.z);
    o.scale.setScalar(p.s ?? 1);
    o.rotation.set(0, p.r ?? 0, 0);
    o.updateMatrix();
    m.setMatrixAt(i, o.matrix);
    if (tint) m.setColorAt(i, tint(i));
  });
  return m;
}

// A flat ribbon following the trail, from `a` to `b` metres to the side of its centre line, at height y.
function ribbon(a: number, b: number, y: number) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let run = 0;
  TRAIL_PATH.forEach((p, i) => {
    const q = TRAIL_PATH[Math.min(i + 1, TRAIL_PATH.length - 1)], o = TRAIL_PATH[Math.max(i - 1, 0)];
    const dx = q.x - o.x, dz = q.z - o.z, l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l, nz = dx / l;
    if (i) run += Math.hypot(p.x - TRAIL_PATH[i - 1].x, p.z - TRAIL_PATH[i - 1].z);
    pos.push(p.x + nx * a, y, p.z + nz * a, p.x + nx * b, y, p.z + nz * b);
    uv.push(run / 3, 0, run / 3, 1);
    if (i) idx.push(2 * i - 2, 2 * i, 2 * i - 1, 2 * i - 1, 2 * i, 2 * i + 1);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// Trail points sorted into 4 m squares, so checking a spot looks only at the few points in the squares around it.
const CELL = 4;
const cells = new Map<string, { x: number; z: number }[]>();
for (const p of TRAIL_PATH) {
  const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
  cells.set(k, [...(cells.get(k) ?? []), p]);
}
function nearTrail(x: number, z: number, r: number) { // r up to CELL
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    if (cells.get(`${cx + i},${cz + j}`)?.some((p) => Math.hypot(p.x - x, p.z - z) < r)) return true;
  }
  return false;
}
const onBeach = (x: number, z: number, pad = 0) =>
  x > BEACH.minX - pad && x < BEACH.maxX + pad && z > BEACH.minZ - pad && z < BEACH.maxZ + pad;
const PLAZA_R = PLAZA.r;

// ---- the models (Hoon's picks from the design sheet: 1C, 2C, 3B, 4B, 5A, 6B, 7C) ----

// 2C wave bench: wooden slats on steel ribs, rising gently to the middle (low enough to sit on all along).
function waveBench() {
  const p: Part[] = [];
  for (let i = 0; i < 18; i++) {
    const x = -1.9 + i * 0.22, u = i / 17, h = 0.38 + Math.sin(u * Math.PI) * 0.09;
    p.push(bx(0.2, 0.04, 0.6, '#a57a52', x, h, 0, 0, 0, Math.cos(u * Math.PI) * 0.12));
    if (i % 3 === 0) p.push(bx(0.04, h, 0.5, '#55555a', x, h / 2, 0), bx(0.12, 0.02, 0.55, '#55555a', x, 0.01, 0));
  }
  return bake(p);
}
// 4B waterfront street light: tapered steel pole, base, arm reaching out over the path, LED head (lit separately).
function streetLight() {
  const pole = new CylinderGeometry(0.06, 0.1, 5, 8).translate(0, 2.6, 0);
  const base = new CylinderGeometry(0.18, 0.2, 0.3, 8).translate(0, 0.15, 0);
  return bake([[pole, '#7c7f85'], [base, '#7c7f85'], bx(0.05, 0.05, 1.1, '#7c7f85', 0, 5.15, -0.5), bx(0.26, 0.09, 0.7, '#7c7f85', 0, 5.1, -1.1)]);
}
// 3B street maple: tall trunk under an oval crown of leaf clumps.
function maple() {
  // The trunk runs up into the crown, and the lowest clumps sit on top of it, so no gap shows between them.
  const p: Part[] = [[new CylinderGeometry(0.09, 0.16, 3.4, 7).translate(0, 1.7, 0), '#7a6350']];
  for (const a of [0, 2.1, 4.2]) {
    const g = new CylinderGeometry(0.03, 0.05, 0.9, 5).translate(0, 0.45, 0).rotateZ(0.7).rotateY(a).translate(0, 2.6, 0);
    p.push([g, '#7a6350']); // branches reaching into the crown
  }
  const greens = ['#6c8f3e', '#86a84e', '#a2b85a', '#759360'];
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2, low = i < 4; // the first few hug the top of the trunk
    const d = low ? 0.35 + rand() * 0.25 : 1.1 * Math.sqrt(rand()), y = low ? 2.95 + rand() * 0.2 : 3.4 + (rand() - 0.35) * 1.6;
    const g = new IcosahedronGeometry(0.45 + rand() * 0.3, 0);
    g.translate(Math.cos(a) * d, y, Math.sin(a) * d);
    p.push([g, greens[i % greens.length]]);
  }
  return bake(p);
}
// 5A Muskoka chair: a fan of slatted back boards, a slanted seat, wide flat arms. Faces the lake (-z), back inland.
function muskoka() {
  const p: Part[] = [];
  const W = '#f7f5f0';
  for (let i = 0; i < 7; i++) {
    const x = -0.3 + i * 0.1, h = 0.85 - Math.abs(i - 3) * 0.05;
    p.push(bx(0.085, h, 0.025, W, x * 1.05, 0.4 + (h / 2) * Math.cos(0.45), 0.3 + (h / 2) * Math.sin(0.45), 0.45, 0, -x * 0.25));
  }
  // The seat slopes back from 0.5 m to 0.4 m, so its middle, where people sit, is at SEAT_Y (0.45 m) like the benches.
  for (let i = 0; i < 6; i++) p.push(bx(0.66, 0.025, 0.075, W, 0, 0.5 - i * 0.02, -0.25 + i * 0.1));
  for (const x of [-0.42, 0.42]) {
    p.push(bx(0.15, 0.025, 0.78, W, x, 0.68, -0.08), bx(0.05, 0.68, 0.06, W, x, 0.34, -0.42), bx(0.05, 0.4, 0.06, W, x * 0.85, 0.2, 0.28));
  }
  return bake(p);
}
// Sugar Beach umbrella: white pole, pink canopy.
function umbrella() {
  return bake([[new CylinderGeometry(0.04, 0.04, 2.5, 6).translate(0, 1.25, 0), '#f7f5f0'], [new ConeGeometry(1.5, 0.5, 10).translate(0, 2.5, 0), '#f2a2c4']]);
}
// 6B grass: a tuft of three thin blades that taper and curve outward.
function tuft() {
  const parts: BufferGeometry[] = [];
  for (let b = 0; b < 3; b++) {
    const h = 0.08 * (0.7 + rand() * 0.6), bend = 0.25 + rand() * 0.35;
    const g = new PlaneGeometry(0.035, h, 1, 3).translate(0, h / 2, 0);
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const t = pos.getY(i) / h;
      pos.setX(i, pos.getX(i) * (1 - t * 0.9));
      pos.setZ(i, t * t * h * bend);
    }
    parts.push(g.rotateY((b / 3) * Math.PI * 2 + rand()));
  }
  const m = mergeGeometries(parts)!;
  m.computeVertexNormals();
  return m;
}

// A campfire spot: a round gravel clearing with a campfire in the middle, log seats around it, and soft grass
// hills outside, only where `fits` says a whole hill fits. One fills the plaza; another sits in the west of the park.
let gravelMat: Material | undefined, lawnMat: Material | undefined; // made once, so a second spot doesn't move what comes after it
function campfire(PLAZA_X: number, PLAZA_Z: number, fits: (x: number, z: number) => boolean) {
  const g = new Group();
  const ring = (n: number, r: number, rx: number, a0: number): Spot[] =>
    Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * Math.PI * 2; return { x: PLAZA_X + Math.cos(a) * rx, z: PLAZA_Z + Math.sin(a) * r }; });
  const gravel = new Mesh(new CircleGeometry(4.2, 48).rotateX(-Math.PI / 2),
    (gravelMat ??= lambert({ map: tex('#ddd3c4', 16, [1, 1], specks(['#c8bba8', '#efe7dc', '#b9ab97'], 2500)) })));
  gravel.position.set(PLAZA_X, 0.02, PLAZA_Z); // above the sand's fading band
  g.add(gravel);
  // The campfire: a ring of stones, a teepee of logs, and flames that glow without needing lights on.
  const stones = Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * Math.PI * 2; return { x: PLAZA_X + Math.cos(a) * 0.75, y: 0.08, z: PLAZA_Z + Math.sin(a) * 0.75, s: 0.8 + (i % 3) * 0.15, r: i }; });
  g.add(many(new DodecahedronGeometry(0.16, 0).scale(1, 0.7, 1), lambert({ color: '#8a8580', flatShading: true }), stones));
  const bark = lambert({ color: '#6b4a32' });
  g.add(many(new CylinderGeometry(0.06, 0.07, 1, 6).translate(0, 0.5, 0).rotateX(0.45), bark, [0, 1, 2, 3, 4].map((i) => ({ x: PLAZA_X, y: 0.02, z: PLAZA_Z, r: (i / 5) * Math.PI * 2 }))));
  g.add(new Mesh(new CircleGeometry(0.55, 20).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: '#ff8a3c' })).translateX(PLAZA_X).translateY(0.03).translateZ(PLAZA_Z));
  for (const [h, r, c, dx, dz] of [[1.0, 0.32, '#ff7a2e', 0, 0], [0.7, 0.2, '#ffb347', 0.12, 0.08], [0.55, 0.16, '#ffe08a', -0.1, -0.06]] as const) {
    g.add(new Mesh(new ConeGeometry(r, h, 7).translate(0, h / 2, 0), new MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85 })).translateX(PLAZA_X + dx).translateY(0.05).translateZ(PLAZA_Z + dz));
  }
  // Log seats around the fire, lying along the circle.
  const logs = ring(6, 2.6, 2.6, 0.3).map((q, i) => ({ ...q, y: 0.2, r: -((0.3 + (i / 6) * Math.PI * 2) + Math.PI / 2) }));
  const logSeats = many(new CylinderGeometry(0.22, 0.22, 1.6, 10).rotateZ(Math.PI / 2), bark, logs);
  logSeats.userData.spots = logs.map((q) => ({ x: q.x, z: q.z }));
  g.add(many(new CylinderGeometry(0.2, 0.2, 1.61, 10).rotateZ(Math.PI / 2), lambert({ color: '#c9a77c' }), logs.map((q) => ({ ...q, s: 1 })))); // pale cut ends
  // Grass hills around the clearing.
  const hills = ring(6, 6.6, 7.2, 0.6).filter((q) => fits(q.x, q.z));
  const lawn = (lawnMat ??= lambert({ map: tex('#86a466', 12, [1, 1], specks(['#76935a', '#99b47a'], 900)) }));
  g.add(many(new SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(2.6, 0.9, 2.2), lawn, hills.map((q) => ({ ...q, y: 0 }))));
  const blades: Spot[] = [], br = seeded(3);
  for (const m of hills) for (let i = 0; i < 120; i++) {
    const a = br() * Math.PI * 2, d = Math.sqrt(br()) * 0.9;
    blades.push({ x: m.x + Math.cos(a) * d * 2.4, z: m.z + Math.sin(a) * d * 2, y: Math.sqrt(1 - d * d) * 0.8, r: br() * 6 });
  }
  g.add(many(tuft(), lambert({ color: '#7a9460', side: DoubleSide }), blades));
  return { g, logSeats, logs, hills };
}

export function buildPark(scene: Scene, boardwalk: Mesh, grass: Mesh) {
  rand = seeded(7);
  const park = new Group();
  const add = (o: Object3D) => park.add(o);

  // Boardwalk planks and the grass lawn texture on the ground boxes.
  const planks = tex('#c9a27e', 10, [W / 0.6, 1], (c, n) => {
    c.fillStyle = '#b48c69';
    for (let x = 0; x < n; x += 32) c.fillRect(x, 0, 3, n);
  });
  boardwalk.material = lambert({ map: planks });
  grass.material = lambert({ map: tex('#86a466', 12, [W / 6, 8], specks(['#76935a', '#99b47a', '#6f8a55'], 900)) });

  // Granite edge along the water; mooring posts west of the beach, a white railing in front of it.
  const granite = lambert({ map: tex('#bdb6ac', 12, [40, 1], specks(['#9a948c', '#d6d1ca'], 1200)) });
  const edge = new Mesh(new BoxGeometry(W, 0.36, 0.3), granite);
  edge.position.set(0, -0.12, BOARDWALK.minZ + 0.15);
  add(edge);
  const posts: Spot[] = [];
  for (let x = -54; x < BEACH.minX - 6; x += 9) posts.push({ x, y: 0.2, z: BOARDWALK.minZ + 0.15 });
  add(many(new CylinderGeometry(0.12, 0.14, 0.4, 8), lambert({ color: '#5a5754' }), posts));
  const rail = lambert({ color: '#efefed' });
  const railX0 = BEACH.minX - 5, railX1 = BEACH.maxX + 5;
  const top = new Mesh(new BoxGeometry(railX1 - railX0, 0.05, 0.05), rail);
  top.position.set((railX0 + railX1) / 2, 1, BOARDWALK.minZ + 0.2);
  add(top);
  const railPosts: Spot[] = [];
  for (let x = railX0; x <= railX1; x += 2.5) railPosts.push({ x, z: BOARDWALK.minZ + 0.2 });
  add(many(new BoxGeometry(0.05, 1, 0.05).translate(0, 0.5, 0), rail, railPosts));

  // Street lights along the inland edge of the boardwalk, arms reaching over it; their heads glow.
  const lights: Spot[] = [];
  for (let x = -54; x <= 54; x += 12) lights.push({ x, z: BOARDWALK.maxZ - 0.3 });
  add(many(streetLight(), baked, lights));
  add(many(new BoxGeometry(0.22, 0.02, 0.6).translate(0, 5.05, -1.1), new MeshBasicMaterial({ color: '#ffe3a8' }), lights));

  // Wave benches facing the lake, between the lights.
  const benchSpots: Spot[] = [];
  for (let x = -48; x <= 48; x += 12) benchSpots.push({ x, z: -1.8 });
  const benches = many(waveBench(), baked, benchSpots);

  // 1C rubber running track: a closed loop with two lanes, white lines and low white curbs, and a start line.
  const track = lambert({ side: DoubleSide, map: tex('#c8623f', 18, [1, 1], specks(['#a74d30', '#e07a55', '#8e3f26'], 2500)) });
  const half = TRAIL_WIDTH / 2;
  add(new Mesh(ribbon(-half, half, 0.03), track));
  const white = lambert({ color: '#f6f3ee', side: DoubleSide });
  for (const o of [-half + 0.08, 0, half - 0.08]) add(new Mesh(ribbon(o - 0.03, o + 0.03, 0.035), white));
  for (const o of [-half - 0.12, half]) add(new Mesh(ribbon(o, o + 0.12, 0.06), white));
  const s0 = TRAIL_PATH[0], s1 = TRAIL_PATH[1];
  const start = new Mesh(new BoxGeometry(0.12, 0.01, TRAIL_WIDTH), white);
  start.position.set(s0.x, 0.036, s0.z);
  start.rotation.y = -Math.atan2(s1.z - s0.z, s1.x - s0.x);
  add(start);

  let sandMesh: Mesh | undefined;
  // 7C Sugar Beach: pale pink-white sand, gently uneven, with a few trails of footprints and rake lines at the back.
  {
    const w = BEACH.maxX - BEACH.minX, d = BEACH.maxZ - BEACH.minZ;
    const g = new PlaneGeometry(w, d, 100, 75).rotateX(-Math.PI / 2);
    const prints: [number, number][] = [];
    for (let k = 0; k < 4; k++) {
      let x = rand() * w - w / 2, z = d / 2 - 1, a = -Math.PI / 2 + (rand() - 0.5);
      for (let i = 0; i < 40; i++) {
        a += (rand() - 0.5) * 0.3;
        x += Math.cos(a) * 0.35;
        z += Math.sin(a) * 0.35;
        prints.push([x + (i % 2 ? 0.12 : -0.12) * Math.sin(a), z - (i % 2 ? 0.12 : -0.12) * Math.cos(a)]);
      }
    }
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      let y = Math.sin(x * 0.35) * Math.cos(z * 0.3) * 0.03 + Math.sin(x * 1.7 + z) * 0.01;
      for (const [px, pz] of prints) {
        const q = ((x - px) / 0.18) ** 2 + ((z - pz) / 0.18) ** 2;
        if (q < 1) y -= 0.03 * (1 - q);
      }
      if (z > d / 2 - 3) y += Math.sin(z * 18) * 0.012; // raked along the back
      // The last metre slopes down to the lawn, so the sand has no hard step at its edge.
      // The same slope runs along the plaza's curved edge, and inside the plaza the sand sinks under the lawn.
      const dp = Math.hypot(x + (BEACH.minX + BEACH.maxX) / 2 - BEACH.maxX, z + (BEACH.minZ + BEACH.maxZ) / 2 - BEACH.maxZ) - PLAZA_R;
      const e = Math.min(1, (Math.min(x + w / 2, w / 2 - x, z + d / 2, d / 2 - z, dp)) / 1.2);
      pos.setY(i, dp <= 0 ? -0.4 : Math.max(y * e - 0.08 * (1 - e), -0.08));
    }
    g.computeVertexNormals();
    const sandTex = tex('#f1ddd1', 10, [w / 4, d / 4], specks(['#e2c6b6', '#f8e8de', '#d9b8a6'], 1500));
    const sand = new Mesh(g, lambert({ map: sandTex }));
    sandMesh = sand;
    sand.position.set((BEACH.minX + BEACH.maxX) / 2, 0.09, (BEACH.minZ + BEACH.maxZ) / 2); // high enough that no dip shows the grass
    add(sand);
    // Around the sand, a ragged band about 2 m wide where it thins out into the grass: sand-coloured, fading to clear.
    const ring: { x: number; z: number; nx: number; nz: number }[] = [];
    const corners: [number, number, number][] = [[w / 2, -d / 2, -Math.PI / 2], [w / 2, d / 2, 0], [-w / 2, d / 2, Math.PI / 2], [-w / 2, -d / 2, Math.PI]];
    corners.forEach(([cx, cz, a0], k) => {
      const [nx0, nz0] = [corners[(k + 3) % 4][0], corners[(k + 3) % 4][1]]; // previous corner: walk the side to this one
      const len = Math.hypot(cx - nx0, cz - nz0);
      for (let t = 0; t < len; t += 0.5) {
        const u = t / len;
        ring.push({ x: nx0 + (cx - nx0) * u, z: nz0 + (cz - nz0) * u, nx: Math.cos(a0), nz: Math.sin(a0) });
      }
      for (let j = 0; j <= 6; j++) { const a = a0 + (j / 6) * (Math.PI / 2); ring.push({ x: cx, z: cz, nx: Math.cos(a), nz: Math.sin(a) }); }
    });
    const ox = (BEACH.minX + BEACH.maxX) / 2, oz = (BEACH.minZ + BEACH.maxZ) / 2;
    const closed = ring.length;
    // The plaza's curved edge gets the same band, fading from the sand into the plaza's lawn.
    for (let a = Math.PI; a <= Math.PI * 1.5 + 0.001; a += Math.PI / 64) {
      ring.push({ x: BEACH.maxX - ox + Math.cos(a) * PLAZA_R, z: BEACH.maxZ - oz + Math.sin(a) * PLAZA_R, nx: -Math.cos(a), nz: -Math.sin(a) });
    }
    const fp: number[] = [], fc: number[] = [], fuv: number[] = [], fi: number[] = [];
    ring.forEach((r, i) => {
      const out = 1.6 + Math.sin(i * 0.37) * 0.5 + Math.sin(i * 1.3) * 0.25; // ragged outer edge
      for (const [o, alpha] of [[-0.6, 1], [out * 0.45, 0.6], [out, 0]] as const) {
        fp.push(r.x + r.nx * o, 0.012 + 0.004 * alpha, r.z + r.nz * o);
        fc.push(1, 1, 1, alpha);
        fuv.push((r.x + r.nx * o) / 4, (r.z + r.nz * o) / 4);
      }
      const j = i < closed ? (i + 1) % closed : i + 1;
      if (j >= ring.length || (i < closed && [i, j].some((n) => inPlaza(ring[n].x + ox, ring[n].z + oz)))) return; // no band inside the plaza
      for (let k = 0; k < 2; k++) fi.push(i * 3 + k, j * 3 + k, i * 3 + k + 1, i * 3 + k + 1, j * 3 + k, j * 3 + k + 1);
    });
    const fg = new BufferGeometry();
    fg.setAttribute('position', new Float32BufferAttribute(fp, 3));
    fg.setAttribute('color', new Float32BufferAttribute(fc, 4));
    fg.setAttribute('uv', new Float32BufferAttribute(fuv, 2));
    fg.setIndex(fi);
    fg.computeVertexNormals();
    const fringe = new Mesh(fg, lambert({ map: sandTex.clone(), vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide }));
    fringe.material.map!.repeat.set(1, 1);
    fringe.position.copy(sand.position).setY(0);
    add(fringe);
  }

  // The plaza's campfire, then one in the west of the park, its hills kept clear of the track.
  const fire = campfire(PLAZA.x, PLAZA.z, (x, z) => inPlaza(x, z) && inPlaza(x + 2, z) && inPlaza(x - 2, z));
  add(fire.g);
  const west = campfire(FIRES[1].x, FIRES[1].z, (x, z) => insideLoop(x, z) && TRAIL_PATH.every((p) => Math.hypot(p.x - x, p.z - z) > TRAIL_WIDTH / 2 + 3));
  add(west.g);

  // About 30 pink umbrellas in loose rows, two Muskoka chairs under each, facing the lake.
  const umbs: Spot[] = [], chairSpots: Spot[] = [];
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 7; col++) {
      const x = BEACH.minX + 3 + col * 5.6 + (row % 2) * 2.4 + (rand() - 0.5) * 1.6;
      const z = BEACH.minZ + 3 + row * 5.4 + (rand() - 0.5) * 1.6;
      if (x > BEACH.maxX - 2 || inPlaza(x, z) || umbs.length >= 30) continue;
      umbs.push({ x, z, r: rand() * 3 });
      for (const side of [-0.6, 0.6]) chairSpots.push({ x: x + side, z: z + 0.3, r: (rand() - 0.5) * 0.5 });
    }
  }
  add(many(umbrella(), baked, umbs));
  const chairs = many(muskoka(), baked, chairSpots);

  // Benches and chairs are where people sit: a tap on one sits you there.
  const seats = new Group();
  benches.userData.spots = benchSpots;
  chairs.userData.spots = chairSpots;
  seats.add(benches, chairs, fire.logSeats, west.logSeats);
  scene.add(seats);

  // Things nobody walks through: circles (x, z, radius) around poles, benches, chairs, logs and the fire.
  const blockers: { x: number; z: number; r: number }[] = FIRES.map((f) => ({ ...f, r: 1 }));
  for (const l of lights) blockers.push({ x: l.x, z: l.z, r: 0.25 });
  for (const u of umbs) blockers.push({ x: u.x, z: u.z, r: 0.2 });
  for (const b of benchSpots) for (const dx of [-1.5, -0.5, 0.5, 1.5]) blockers.push({ x: b.x + dx, z: b.z, r: 0.45 });
  for (const c of chairSpots) blockers.push({ x: c.x, z: c.z - 0.05, r: 0.55 }); // the whole chair, arms included
  // The grass hills (2.6 x 2.2 m ovals): one big circle in the middle and a smaller one toward each end.
  for (const h of [...fire.hills, ...west.hills]) blockers.push({ x: h.x, z: h.z, r: 2.1 }, { x: h.x - 1.1, z: h.z, r: 1.5 }, { x: h.x + 1.1, z: h.z, r: 1.5 });
  for (const l of [...fire.logs, ...west.logs]) {
    const a = l.r!; // the log lies along its local x
    for (const k of [-0.45, 0.45]) blockers.push({ x: l.x + Math.cos(a) * k, z: l.z - Math.sin(a) * k, r: 0.35 });
  }

  // Street maples across the lawn, clear of the track, the beach and the plaza.
  const trees: { x: number; z: number; s: number; r: number; now: number }[] = [];
  for (let i = 0; i < 400 && trees.length < 80; i++) {
    const x = rand() * 114 - 57, z = GRASS.minZ + 3 + rand() * 44;
    if (onBeach(x, z, 2) || inPlaza(x, z) || nearTrail(x, z, 3.2) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) continue;
    trees.push({ x, z, s: 0.85 + rand() * 0.4, r: rand() * Math.PI * 2, now: 1 });
  }
  // The park inside the loop starts with no trees: people plant them. Its last MAX_TREES slots are for those.
  const wild = trees.filter((t) => !insideLoop(t.x, t.z));
  trees.length = 0;
  trees.push(...wild);
  const firstSlot = trees.length;
  for (let i = 0; i < MAX_TREES; i++) trees.push({ x: 0, z: -100, s: 0, r: i * 2.4, now: 1 });
  // Planted trees, oldest first: slot in the tree mesh, planted at (performance.now() ms), id.
  const planted: { slot: number; at: number; n: number }[] = [];
  const placed = new Object3D();
  // Trees between the camera and you fade to see-through (they keep their size), so they never hide you.
  // Each tree has its own `fade`, read by the material to scale its alpha.
  const fade = new InstancedBufferAttribute(new Float32Array(trees.length).fill(1), 1);
  const treeGeo = maple();
  treeGeo.setAttribute('fade', fade);
  const treeMat = lambert({ vertexColors: true, transparent: true });
  treeMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute float fade;\nvarying float vFade;\nvoid main() {\n  vFade = fade;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'varying float vFade;\nvoid main() {')
      .replace('#include <opaque_fragment>', 'diffuseColor.a *= vFade;\n#include <opaque_fragment>');
  };
  const treeMesh = many(treeGeo, treeMat, trees.map((t) => ({ x: t.x, z: t.z, s: t.s, r: t.r })));
  add(treeMesh);

  // 6B short lawn with flowers: curved grass tufts and small white, yellow and pink flowers.
  // shortcut: about one tuft per square metre, spread over the whole lawn; the lawn texture carries the rest.
  {
    const tufts: Spot[] = [], flowers: Spot[] = [];
    while (tufts.length < 5000) {
      const x = rand() * 118 - 59, z = GRASS.minZ + 0.3 + rand() * 47.5;
      if (onBeach(x, z, rand() * 2) || FIRES.some((f) => Math.hypot(x - f.x, z - f.z) < 4.6) || nearTrail(x, z, 1.7)) continue; // thinning out by the sand
      tufts.push({ x, z, s: 0.8 + rand() * 0.8, r: rand() * 6 });
      if (tufts.length % 5 === 0) flowers.push({ x: x + 0.1, y: 0.05, z, s: 0.8 + rand() * 0.5 });
    }
    const greens = ['#6f8f4f', '#88a862', '#7a9460', '#9ab874'].map((c) => new Color(c));
    add(many(tuft(), lambert({ color: '#ffffff', side: DoubleSide }), tufts, (i) => greens[i % 4]));
    const blooms = ['#ffffff', '#f5e06b', '#d9a3d9', '#ffffff'].map((c) => new Color(c));
    add(many(new SphereGeometry(0.03, 6, 4).scale(1, 0.6, 1), lambert({ color: '#ffffff' }), flowers, (i) => blooms[i % 4]));
  }

  // Queens Quay behind the park, and plain towers along it in beige, glass blue and grey.
  const road = new Mesh(new BoxGeometry(W, 0.1, 6), lambert({ map: tex('#6d6a6f', 16, [20, 1]) }));
  road.position.set(0, 0, GRASS.maxZ + 3);
  add(road);
  const dashes: Spot[] = [];
  for (let x = -59; x < 60; x += 3) dashes.push({ x, y: 0.06, z: GRASS.maxZ + 3 });
  add(many(new BoxGeometry(1.2, 0.01, 0.12), white, dashes));
  {
    const cols = ['#d8c3a0', '#7fa3c4', '#9a9ca3', '#c9b48e', '#6f90b3', '#b3b5bb'];
    let x = -62, i = 0;
    while (x < 60) {
      const w = 10 + rand() * 9, d = 12 + rand() * 8, h = 18 + rand() * 60;
      const b = new Mesh(new BoxGeometry(w - 1.5, h, d), lambert({ color: cols[i++ % cols.length] }));
      b.position.set(x + w / 2, h / 2, GRASS.maxZ + 7 + d / 2);
      add(b);
      x += w;
    }
  }

  // The islands across the bay: long, low and green, with trees.
  const islands = lambert({ color: '#8fa883', flatShading: true });
  for (const [x, w] of [[-45, 50], [20, 70]]) {
    const isl = new Mesh(new BoxGeometry(w, 1.2, 14), islands);
    isl.position.set(x, 0, -75);
    add(isl);
  }
  const far: Spot[] = [];
  for (let x = -68; x < 55; x += 2.5 + rand() * 2) far.push({ x, y: 1.4, z: -72 - rand() * 6, s: 1.2 + rand() });
  add(many(new DodecahedronGeometry(1.1, 0), lambert({ color: '#7c9873', flatShading: true }), far));

  scene.add(park);

  return {
    seats,
    update(at: { x: number; z: number }, dt: number) {
      let changed = false;
      trees.forEach((t, i) => {
        const goal = t.z > at.z - 1 && t.z < at.z + 11 && Math.abs(t.x - at.x) < 3.5 ? 0.25 : 1;
        if (t.now === goal) return;
        t.now = goal > t.now ? Math.min(goal, t.now + dt * 3) : Math.max(goal, t.now - dt * 3);
        fade.setX(i, t.now);
        changed = true;
      });
      if (changed) fade.needsUpdate = true;
      // Saplings grow into full trees over TREE_GROW_S, easing in at the end.
      const now = performance.now();
      let grew = false;
      for (const p of planted) {
        const t = trees[p.slot], u = Math.min(1, (now - p.at) / 1000 / TREE_GROW_S);
        const s = 0.12 + 0.88 * (1 - (1 - u) ** 2);
        if (t.s === s) continue;
        t.s = s;
        placed.position.set(t.x, 0, t.z);
        placed.rotation.set(0, t.r, 0);
        placed.scale.setScalar(s);
        placed.updateMatrix();
        treeMesh.setMatrixAt(p.slot, placed.matrix);
        grew = true;
      }
      if (grew) treeMesh.instanceMatrix.needsUpdate = true;
    },
    // All planted trees as the server has them (on arriving or coming back): any others are gone.
    setTrees(list: { x: number; z: number; age: number; n: number }[]) {
      const hidden = new Object3D();
      hidden.scale.setScalar(0);
      hidden.updateMatrix();
      for (const p of planted) treeMesh.setMatrixAt(p.slot, hidden.matrix);
      treeMesh.instanceMatrix.needsUpdate = true;
      planted.length = 0;
      for (const t of list) this.plant(t.x, t.z, t.age, t.n);
    },
    // A tree planted `age` seconds ago. Past MAX_TREES, the oldest one goes.
    plant(x: number, z: number, age: number, n: number) {
      if (planted.some((p) => p.n === n)) return;
      const used = new Set(planted.map((p) => p.slot));
      let slot = firstSlot;
      while (used.has(slot) && slot < firstSlot + MAX_TREES) slot++;
      if (slot === firstSlot + MAX_TREES) slot = planted.shift()!.slot;
      Object.assign(trees[slot], { x, z, s: -1, r: n % 6.28 });
      planted.push({ slot, at: performance.now() - age * 1000, n });
    },
    blockers,
    sand: sandMesh!,
  };
}
