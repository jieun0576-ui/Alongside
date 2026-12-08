import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DodecahedronGeometry, DoubleSide,
  ExtrudeGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Object3D, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Shape, SphereGeometry, CatmullRomCurve3,
  TubeGeometry, Vector3,
  type Material, type Scene,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BEACH, BOARDWALK, GRASS, TRAIL_PATH, TRAIL_WIDTH } from './protocol';

// Toronto's Harbourfront around Sugar Beach, in a soft, detailed low-poly style: a plank boardwalk with a
// granite edge and street lights, wave benches, a rubber running track looping through a lawn with flowers,
// street maples, the pink-and-white sand of Sugar Beach with its umbrellas and Muskoka chairs, a dark stone plaza,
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
const nearTrail = (x: number, z: number, r: number) => TRAIL_PATH.some((p) => Math.hypot(p.x - x, p.z - z) < r);
const onBeach = (x: number, z: number, pad = 0) =>
  x > BEACH.minX - pad && x < BEACH.maxX + pad && z > BEACH.minZ - pad && z < BEACH.maxZ + pad;
// The plaza: dark stone tucked into the inland east corner of the beach, its curved edge facing the sand.
const PLAZA_R = 10;
const inPlaza = (x: number, z: number) =>
  (x > BEACH.maxX - PLAZA_R - 3 && x < BEACH.maxX + 4 && z > BEACH.maxZ && z < BEACH.maxZ + 6) ||
  (x > BEACH.maxX && x < BEACH.maxX + 4 && z > BEACH.maxZ - PLAZA_R && z < BEACH.maxZ + 6) ||
  Math.hypot(x - BEACH.maxX, z - BEACH.maxZ) < PLAZA_R;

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
    p.push(bx(0.085, h, 0.025, W, x * 1.05, 0.42 + (h / 2) * Math.cos(0.45), 0.3 + (h / 2) * Math.sin(0.45), 0.45, 0, -x * 0.25));
  }
  for (let i = 0; i < 6; i++) p.push(bx(0.66, 0.025, 0.075, W, 0, 0.42 - i * 0.025, -0.25 + i * 0.1));
  for (const x of [-0.42, 0.42]) {
    p.push(bx(0.15, 0.025, 0.78, W, x, 0.62, -0.08), bx(0.05, 0.62, 0.06, W, x, 0.31, -0.42), bx(0.05, 0.42, 0.06, W, x * 0.85, 0.21, 0.28));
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

// Which plaza design to show while Hoon picks one (A, B, C, C2 or C3); add #plaza=C2 to the address to preview another.
// shortcut: drop the others once one is chosen.
type PlazaStyle = 'A' | 'B' | 'C' | 'C2' | 'C3';
const PLAZA_STYLE = (location.hash.match(/plaza=(A|B|C2|C3|C)/)?.[1] ?? 'A') as PlazaStyle;

// The plaza in the inland east corner of the beach: a quarter circle bulging into the sand, plus a strip on two sides.
function plazaShape(r: number) {
  const cx = BEACH.maxX, cz = BEACH.maxZ, s = new Shape(); // shape space: y = -z
  s.moveTo(cx + 4, -(cz + 6));
  s.lineTo(cx - r - 3, -(cz + 6));
  s.lineTo(cx - r - 3, -cz);
  s.absarc(cx, -cz, r, Math.PI, Math.PI / 2, true);
  s.lineTo(cx + 4, -(cz - r));
  s.lineTo(cx + 4, -(cz + 6));
  return s;
}
// A quarter ring around the plaza's corner, from radius r0 to r1, h tall, its top at y.
function quarterRing(r0: number, r1: number, h: number, y: number) {
  const cx = BEACH.maxX, cz = BEACH.maxZ, s = new Shape();
  s.absarc(cx, -cz, r1, Math.PI, Math.PI / 2, true);
  s.absarc(cx, -cz, r0, Math.PI / 2, Math.PI, false);
  return new ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 24 }).rotateX(-Math.PI / 2).translate(0, y - h, 0);
}
function plaza(style: PlazaStyle) {
  const pr = seeded(99), g = new Group();
  const cx = BEACH.maxX, cz = BEACH.maxZ;
  const slab = (colour: string, joints: string) => {
    const m = new Mesh(new ExtrudeGeometry(plazaShape(PLAZA_R), { depth: 0.08, bevelEnabled: false, curveSegments: 24 }).rotateX(-Math.PI / 2),
      lambert({ map: tex(colour, 10, [0.5, 0.5], (c, n) => {
        c.strokeStyle = joints; c.lineWidth = 1;
        for (let i = 0; i <= n; i += 16) { c.beginPath(); c.moveTo(0, i); c.lineTo(n, i); c.stroke(); c.beginPath(); c.moveTo(i, 0); c.lineTo(i, n); c.stroke(); }
      }) }));
    m.position.y = 0.08; // above the sand's bumps
    return m;
  };
  const inQuarter = () => { const a = Math.PI / 2 + pr() * Math.PI / 2, r = 1.5 + pr() * (PLAZA_R - 2.5); return { x: cx + Math.cos(a) * r, z: cz - Math.sin(a) * r }; };
  if (style === 'A') {
    // Constellation: dark granite pavers, pale stars joined by thin lines, like Sugar Beach's own plaza.
    g.add(slab('#55585e', 'rgba(255,255,255,.07)'));
    const stars = Array.from({ length: 22 }, inQuarter);
    g.add(many(new CylinderGeometry(0.14, 0.14, 0.01, 10), new MeshBasicMaterial({ color: '#e4e5e7' }), stars.map((p) => ({ ...p, y: 0.165, s: 0.6 + pr() * 0.8 }))));
    const line = new MeshBasicMaterial({ color: '#b9bcc2' });
    stars.forEach((p, i) => {
      const q = stars.filter((_, j) => j !== i).sort((u, v) => Math.hypot(u.x - p.x, u.z - p.z) - Math.hypot(v.x - p.x, v.z - p.z))[0];
      const l = Math.hypot(q.x - p.x, q.z - p.z);
      const m = new Mesh(new BoxGeometry(l, 0.005, 0.04), line);
      m.position.set((p.x + q.x) / 2, 0.163, (p.z + q.z) / 2);
      m.rotation.y = -Math.atan2(q.z - p.z, q.x - p.x);
      g.add(m);
    });
  } else if (style === 'B') {
    // Granite terraces: pale stone with two curved stone steps to sit on, facing the sand, and round planters.
    g.add(slab('#a9a49c', 'rgba(60,50,40,.18)'));
    const stone = lambert({ map: tex('#cdc7bd', 10, [2, 2], specks(['#a9a39a', '#e2ddd5'], 800)) });
    g.add(new Mesh(quarterRing(PLAZA_R - 1.4, PLAZA_R - 0.5, 0.25, 0.41), stone), new Mesh(quarterRing(PLAZA_R - 3.4, PLAZA_R - 2.5, 0.25, 0.41), stone));
    const pots = [{ x: cx - 4, z: cz - 3 }, { x: cx - 1.5, z: cz + 2.5 }, { x: cx + 2, z: cz - 1 }];
    g.add(many(new CylinderGeometry(1.1, 1.2, 0.5, 18).translate(0, 0.25, 0), stone, pots.map((p) => ({ ...p, y: 0.16 }))));
    g.add(many(new CylinderGeometry(1, 1, 0.02, 18), lambert({ color: '#5a4636' }), pots.map((p) => ({ ...p, y: 0.67 }))));
    const bush: Spot[] = [];
    pots.forEach((p) => { for (let i = 0; i < 6; i++) bush.push({ x: p.x + (pr() - 0.5) * 1.2, y: 0.85 + pr() * 0.3, z: p.z + (pr() - 0.5) * 1.2, s: 0.35 + pr() * 0.2 }); });
    g.add(many(new IcosahedronGeometry(1, 0), lambert({ color: '#7f9f58', flatShading: true }), bush));
  } else if (style === 'C2') {
    // Splash pad: no pool, just a wet, darker circle flush with the stone and a grid of jets of different heights
    // that people can walk through, with granite blocks around the edge.
    g.add(slab('#4f5257', 'rgba(255,255,255,.06)'));
    const px = cx - 4, pz = cz - 4;
    const wet = new Mesh(new CylinderGeometry(3.6, 3.6, 0.01, 40), lambert({ color: '#3a3d42', emissive: '#14181c' }));
    wet.position.set(px, 0.165, pz);
    g.add(wet);
    const jets: Spot[] = [], drops: Spot[] = [], nozzles: Spot[] = [];
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      if (Math.hypot(i, j) > 2.3) continue;
      const x = px + i * 1.3, z = pz + j * 1.3, s = 0.6 + pr() * 1.2;
      jets.push({ x, y: 0.17, z, s });
      nozzles.push({ x, y: 0.172, z });
      for (let k = 0; k < 5; k++) drops.push({ x: x + (pr() - 0.5) * 0.4 * s, y: 0.17 + s * (0.8 + pr() * 0.3), z: z + (pr() - 0.5) * 0.4 * s, s: 0.6 + pr() * 0.6 });
    }
    const spray = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false });
    g.add(many(new CylinderGeometry(0.03, 0.09, 1, 6).translate(0, 0.5, 0), spray, jets));
    g.add(many(new SphereGeometry(0.05, 6, 4), spray, drops));
    g.add(many(new CylinderGeometry(0.08, 0.08, 0.01, 10), lambert({ color: '#b08d57' }), nozzles));
    const blocks: Spot[] = [];
    for (let i = 0; i < 5; i++) { const a = 0.25 + (i / 4) * (Math.PI - 0.5); blocks.push({ x: px + Math.cos(a) * 4.6, y: 0.16, z: pz + Math.sin(a) * 4.6, r: -Math.atan2(Math.cos(a), -Math.sin(a)) }); }
    g.add(many(new BoxGeometry(1.6, 0.45, 0.6).translate(0, 0.225, 0), lambert({ color: '#c9c3b8' }), blocks));
  } else if (style === 'C3') {
    // Curved water channel: a shallow channel following the plaza's curved edge, with jets arching over it,
    // and a granite ledge along the sand side to sit on.
    g.add(slab('#4f5257', 'rgba(255,255,255,.06)'));
    const stone = lambert({ color: '#c9c3b8' });
    const r0 = PLAZA_R - 3.2, r1 = PLAZA_R - 1.4;
    g.add(new Mesh(quarterRing(r1, PLAZA_R - 0.6, 0.3, 0.46), stone)); // ledge, sand side
    g.add(new Mesh(quarterRing(r0 - 0.4, r0, 0.18, 0.34), stone)); // low inner rim
    g.add(new Mesh(quarterRing(r0, r1, 0.02, 0.3), lambert({ color: '#9fc0d4', emissive: '#2a4a5c' })));
    const arcs = [];
    for (let i = 0; i < 11; i++) {
      const a = Math.PI / 2 + ((i + 0.5) / 11) * (Math.PI / 2);
      const at = (r: number, y: number) => new Vector3(cx + Math.cos(a) * r, y, cz - Math.sin(a) * r);
      arcs.push(new TubeGeometry(new CatmullRomCurve3([at(r0 - 0.2, 0.35), at((r0 + r1) / 2, 1.3), at(r1 - 0.1, 0.3)]), 12, 0.035, 5));
    }
    g.add(new Mesh(mergeGeometries(arcs)!, new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.6, depthWrite: false })));
  } else {
    // Fountain plaza: dark stone, a shallow round pool with a ring of low jets, and granite blocks to sit on around it.
    g.add(slab('#4f5257', 'rgba(255,255,255,.06)'));
    const px = cx - 4, pz = cz - 4;
    const rim = new Mesh(new CylinderGeometry(3.2, 3.3, 0.3, 32), lambert({ color: '#c9c3b8' }));
    rim.position.set(px, 0.31, pz);
    const water = new Mesh(new CylinderGeometry(2.9, 2.9, 0.02, 32), lambert({ color: '#9fc0d4', emissive: '#2a4a5c' }));
    water.position.set(px, 0.47, pz);
    g.add(rim, water);
    const jets: Spot[] = [];
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; jets.push({ x: px + Math.cos(a) * 1.8, y: 0.48, z: pz + Math.sin(a) * 1.8 }); }
    jets.push({ x: px, y: 0.48, z: pz, s: 1.7 });
    const spray = new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, depthWrite: false });
    g.add(many(new ConeGeometry(0.12, 1.1, 8).rotateX(Math.PI).translate(0, 0.55, 0), spray, jets));
    const blocks: Spot[] = [];
    for (let i = 0; i < 5; i++) { const a = 0.25 + (i / 4) * (Math.PI - 0.5); blocks.push({ x: px + Math.cos(a) * 4.4, y: 0.16, z: pz + Math.sin(a) * 4.4, r: -Math.atan2(Math.cos(a), -Math.sin(a)) }); } // on the inland side
    g.add(many(new BoxGeometry(1.6, 0.45, 0.6).translate(0, 0.225, 0), lambert({ color: '#c9c3b8' }), blocks));
  }
  return g;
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
      const e = Math.min(1, (Math.min(x + w / 2, w / 2 - x, z + d / 2, d / 2 - z)) / 1.2);
      pos.setY(i, Math.max(y * e - 0.08 * (1 - e), -0.08));
    }
    g.computeVertexNormals();
    const sandTex = tex('#f1ddd1', 10, [w / 4, d / 4], specks(['#e2c6b6', '#f8e8de', '#d9b8a6'], 1500));
    const sand = new Mesh(g, lambert({ map: sandTex }));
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
    const fp: number[] = [], fc: number[] = [], fuv: number[] = [], fi: number[] = [];
    ring.forEach((r, i) => {
      const out = 1.6 + Math.sin(i * 0.37) * 0.5 + Math.sin(i * 1.3) * 0.25; // ragged outer edge
      for (const [o, alpha] of [[-0.6, 1], [out * 0.45, 0.6], [out, 0]] as const) {
        fp.push(r.x + r.nx * o, 0.012 + 0.004 * alpha, r.z + r.nz * o);
        fc.push(1, 1, 1, alpha);
        fuv.push((r.x + r.nx * o) / 4, (r.z + r.nz * o) / 4);
      }
      const j = (i + 1) % ring.length;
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

  add(plaza(PLAZA_STYLE));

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
  const umbMesh = new InstancedMesh(umbrella(), baked, umbs.length);
  add(umbMesh);
  const chairs = many(muskoka(), baked, chairSpots);

  // Benches and chairs are where people sit: a tap on one sits you there.
  const seats = new Group();
  benches.userData.spots = benchSpots;
  chairs.userData.spots = chairSpots;
  seats.add(benches, chairs);
  scene.add(seats);

  // Street maples across the lawn, clear of the track, the beach and the plaza.
  const trees: { x: number; z: number; s: number; r: number; now: number }[] = [];
  for (let i = 0; i < 400 && trees.length < 80; i++) {
    const x = rand() * 114 - 57, z = GRASS.minZ + 3 + rand() * 44;
    if (onBeach(x, z, 2) || inPlaza(x, z) || nearTrail(x, z, 3.2) || trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) continue;
    trees.push({ x, z, s: 0.85 + rand() * 0.4, r: rand() * Math.PI * 2, now: 1 });
  }
  const treeMesh = new InstancedMesh(maple(), baked, trees.length);
  add(treeMesh);
  // Tall things (trees and umbrellas) between the camera and you sink into the ground, so they never hide you.
  const tall = [
    { mesh: treeMesh, spots: trees },
    { mesh: umbMesh, spots: umbs.map((u) => ({ x: u.x, z: u.z, s: 1, r: u.r ?? 0, now: 1 })) },
  ];
  const o = new Object3D();
  function place(t: (typeof tall)[number]) {
    t.spots.forEach((p, i) => {
      o.position.set(p.x, 0, p.z);
      o.rotation.set(0, p.r, 0);
      o.scale.setScalar(p.s * p.now);
      o.updateMatrix();
      t.mesh.setMatrixAt(i, o.matrix);
    });
    t.mesh.instanceMatrix.needsUpdate = true;
  }
  tall.forEach(place);

  // 6B short lawn with flowers: curved grass tufts and small white, yellow and pink flowers.
  // shortcut: about 1.5 tufts per square metre, spread over the whole lawn; the lawn texture carries the rest.
  {
    const tufts: Spot[] = [], flowers: Spot[] = [];
    while (tufts.length < 7000) {
      const x = rand() * 118 - 59, z = GRASS.minZ + 0.3 + rand() * 47.5;
      if (onBeach(x, z, rand() * 2) || inPlaza(x, z) || nearTrail(x, z, 1.7)) continue; // thinning out by the sand
      tufts.push({ x, z, s: 0.7 + rand() * 0.7, r: rand() * 6 });
      if (tufts.length % 7 === 0) flowers.push({ x: x + 0.1, y: 0.05, z, s: 0.8 + rand() * 0.5 });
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
      for (const t of tall) {
        let moved = false;
        for (const p of t.spots) {
          const goal = p.z > at.z - 1 && p.z < at.z + 11 && Math.abs(p.x - at.x) < 3.5 ? 0 : 1;
          if (p.now === goal) continue;
          p.now = goal > p.now ? Math.min(1, p.now + dt * 3) : Math.max(0, p.now - dt * 3);
          moved = true;
        }
        if (moved) place(t);
      }
    },
  };
}
