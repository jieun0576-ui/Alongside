import { CanvasTexture, Mesh, MeshLambertMaterial, type Object3D } from 'three';
import { BEACH, MAX_DOODLE, WIPE_M, wipe } from './protocol';

// Sand doodles: white-on-black strokes on a canvas that says where the sand is darkened into grooves.
// The grooves are a copy of the sand's own bumpy surface, so they follow it exactly.
const PX = 20; // canvas pixels per metre: a 40 x 30 m beach is 800 x 600
const LINE_M = 0.12;

export function sandDoodle(sand: Mesh, parent: Object3D) {
  const canvas = document.createElement('canvas');
  canvas.width = (BEACH.maxX - BEACH.minX) * PX;
  canvas.height = (BEACH.maxZ - BEACH.minZ) * PX;
  const c = canvas.getContext('2d')!;
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = LINE_M * PX;
  const tex = new CanvasTexture(canvas);
  const grooves = new Mesh(sand.geometry, new MeshLambertMaterial({
    color: '#b8907c', alphaMap: tex, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  grooves.position.copy(sand.position);
  grooves.renderOrder = 1;
  parent.add(grooves);
  const px = (x: number) => (x - BEACH.minX) * PX;
  const py = (z: number) => (z - BEACH.minZ) * PX;
  let dirty = true, since = 0;
  let pieces: number[] = []; // what's drawn, as x0, z0, x1, z1 per piece, kept the same way the server keeps it
  const clear = () => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, canvas.width, canvas.height);
    dirty = true;
  };
  const stroke = (p: number[]) => {
    c.strokeStyle = '#fff';
    c.beginPath();
    c.moveTo(px(p[0]), py(p[1]));
    for (let i = 2; i < p.length; i += 2) c.lineTo(px(p[i]), py(p[i + 1]));
    c.stroke();
    dirty = true;
  };
  // Everything on the sand right now, as line pieces x0, z0, x1, z1 each.
  const load = (all: number[]) => {
    pieces = all.slice();
    clear();
    for (let i = 0; i < pieces.length; i += 4) stroke(pieces.slice(i, i + 4));
  };
  clear();
  return {
    load,
    // A line through x0, z0, x1, z1, ... Past MAX_DOODLE pieces the oldest go, as on the server.
    line(p: number[]) {
      for (let i = 2; i < p.length; i += 2) pieces.push(p[i - 2], p[i - 1], p[i], p[i + 1]);
      if (pieces.length > MAX_DOODLE * 4) load(pieces.slice(-MAX_DOODLE * 4));
      else stroke(p);
    },
    // Someone's feet stepped from (ax, az) to (x, z): the sand there is smooth again.
    wipeAt(ax: number, az: number, x: number, z: number) {
      if (x < BEACH.minX - 1 || x > BEACH.maxX + 1 || z < BEACH.minZ - 1 || z > BEACH.maxZ + 1) return;
      c.fillStyle = '#000';
      c.beginPath();
      c.arc(px(x), py(z), WIPE_M * PX, 0, Math.PI * 2);
      c.fill();
      dirty = true;
      if (pieces.length) pieces = wipe(pieces, [ax, az, x, z]);
    },
    // shortcut: the whole canvas goes to the GPU again when something changed, at most 10 times a second.
    update(dt: number) {
      since += dt;
      if (!dirty || since < 0.1) return;
      tex.needsUpdate = true;
      dirty = false;
      since = 0;
    },
  };
}
