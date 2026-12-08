import {
  BoxGeometry, CircleGeometry, ConeGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, RingGeometry, Scene,
} from 'three';
import { BOAT_COLOURS, BOAT_LIFE_S, MAX_BOATS, boatSpot, type Boat } from './protocol';

export const WATER_Y = -0.28;
const hull = new BoxGeometry(0.5, 0.08, 0.22);
const sail = new ConeGeometry(0.14, 0.3, 3);
const ring = new RingGeometry(0.92, 1, 48);
ring.rotateX(-Math.PI / 2);
// A paper flower: five petals cupped up around a small yellow middle, floating on the water.
const petal = new CircleGeometry(0.2, 12);
petal.rotateX(-Math.PI / 2);
petal.scale(1, 1, 0.5);
petal.translate(0, 0, -0.2);
const middle = new CircleGeometry(0.06, 10);
middle.rotateX(-Math.PI / 2);
middle.translate(0, 0.01, 0);
const middleMat = new MeshLambertMaterial({ color: '#f6dfa4' });
const UNFOLD_S = 1.2;

// Floating Thoughts (paper boats) and Ripple Effect (stones), drawn on the lake.
export function lakeLife(scene: Scene) {
  // bloom: when it started turning into a flower (seconds, on `now`), or undefined while still a boat.
  const boats: { g: Group; flower?: Group; x: number; born: number; n: number; bloom?: number }[] = [];
  const rings: { m: Mesh; start: number }[] = [];
  let now = 0; // seconds, advanced by update()

  function dropBoat(i: number) {
    const b = boats[i];
    scene.remove(b.g);
    (b.g.children[0] as Mesh<BoxGeometry, MeshLambertMaterial>).material.dispose();
    boats.splice(i, 1);
  }

  // Same limit as the server, so every phone shows the same newest 50 boats.
  function addBoat(b: Boat) {
    if (boats.length >= MAX_BOATS) dropBoat(0); // boats arrive oldest first
    const mat = new MeshLambertMaterial({ color: BOAT_COLOURS[b.c] });
    const g = new Group();
    g.add(new Mesh(hull, mat));
    const s = new Mesh(sail, mat);
    s.position.y = 0.17;
    g.add(s);
    scene.add(g);
    boats.push({ g, x: b.x, born: now - b.age, n: b.n });
    if (b.f) bloom(b.n, -UNFOLD_S); // already a flower when you arrive
  }

  // Bloom: the boat folds down and a paper flower of its colour opens in its place, and keeps floating.
  // shortcut: starts `delay` s from now (the stone's flight), not when that exact stone lands.
  function bloom(n: number, delay: number) {
    const b = boats.find((o) => o.n === n);
    if (!b || b.flower) return;
    const mat = (b.g.children[0] as Mesh<BoxGeometry, MeshLambertMaterial>).material;
    const f = new Group();
    for (let i = 0; i < 5; i++) {
      const m = new Mesh(petal, mat);
      m.rotation.set(0.5, (i / 5) * Math.PI * 2, 0, 'YXZ'); // tipped up a little, so it shows from the shore
      f.add(m);
    }
    f.add(new Mesh(middle, middleMat));
    f.scale.setScalar(0.01);
    b.g.add(f);
    b.flower = f;
    b.bloom = now + delay;
  }

  // Three soft rings spreading out; rings from different people simply overlap.
  function ripple(x: number, z: number) {
    for (let i = 0; i < 3; i++) {
      const m = new Mesh(ring, new MeshBasicMaterial({ color: '#eef6fa', transparent: true, depthWrite: false }));
      m.position.set(x, WATER_Y + 0.01, z);
      m.visible = false;
      scene.add(m);
      rings.push({ m, start: now + i * 0.45 });
    }
  }

  function update(dt: number) {
    now += dt;
    for (let i = boats.length - 1; i >= 0; i--) {
      const b = boats[i];
      const age = now - b.born;
      if (age > BOAT_LIFE_S) {
        dropBoat(i);
        continue;
      }
      const p = boatSpot(b.x, age);
      b.g.position.set(p.x, WATER_Y + Math.sin(age * 1.3) * 0.02, p.z);
      b.g.rotation.y = Math.sin(age / 5) * 0.3;
      if (b.flower) {
        // 0 -> 1 over UNFOLD_S: the hull and sail sink flat as the petals open.
        const t = Math.min(1, Math.max(0, (now - b.bloom!) / UNFOLD_S));
        const e = 1 - (1 - t) ** 3;
        b.g.children[0].scale.setScalar(1 - e + 0.001);
        b.g.children[1].scale.setScalar(1 - e + 0.001);
        b.flower.scale.setScalar(0.01 + e);
        b.flower.rotation.y = e * 0.8; // a slow quarter turn as it opens
      }
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      const t = (now - r.start) / 3; // each ring lives 3 s
      if (t < 0) continue;
      if (t > 1) {
        scene.remove(r.m);
        (r.m.material as MeshBasicMaterial).dispose();
        rings.splice(i, 1);
        continue;
      }
      r.m.visible = true;
      r.m.scale.setScalar(0.2 + t * 3.5);
      (r.m.material as MeshBasicMaterial).opacity = 0.7 * (1 - t);
    }
  }

  return { addBoat, bloom, ripple, update };
}
