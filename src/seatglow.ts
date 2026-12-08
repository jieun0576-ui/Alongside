import { BackSide, InstancedMesh, Matrix4, MeshBasicMaterial, type BufferGeometry, type Group, type Object3D } from 'three';

// A thin light outline around the seats near you that nobody is sitting on: tap one to sit there.
// Each outline is the seat's own shape, puffed out a little and drawn inside-out, so only its rim shows.
const NEAR_M = 7;
const PUFF_M = 0.04;

function shell(geo: BufferGeometry) {
  const g = geo.clone();
  const pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pos.getX(i) + nor.getX(i) * PUFF_M, pos.getY(i) + nor.getY(i) * PUFF_M, pos.getZ(i) + nor.getZ(i) * PUFF_M);
  }
  return g;
}

export function seatGlow(seats: Group, parent: Object3D) {
  const mat = new MeshBasicMaterial({ color: '#fff4cf', side: BackSide, transparent: true, opacity: 0.9 });
  const sets = (seats.children as InstancedMesh[]).map((m) => {
    const glow = new InstancedMesh(shell(m.geometry), mat, m.count);
    glow.count = 0;
    glow.frustumCulled = false; // its bounds would be the first seat's only
    parent.add(glow);
    return { m, glow, spots: m.userData.spots as { x: number; z: number }[] };
  });
  const mtx = new Matrix4();
  let since = 1;
  return {
    // at: where you are; taken: where people sit; show: false while running and the like.
    update(dt: number, at: { x: number; z: number }, taken: { x: number; z: number }[], show: boolean) {
      since += dt;
      if (since < 0.2) return;
      since = 0;
      for (const { m, glow, spots } of sets) {
        let k = 0;
        if (show) {
          spots.forEach((s, i) => {
            if (Math.hypot(s.x - at.x, s.z - at.z) > NEAR_M) return;
            if (taken.some((t) => Math.hypot(t.x - s.x, t.z - s.z) < 0.3)) return;
            m.getMatrixAt(i, mtx);
            glow.setMatrixAt(k++, mtx);
          });
        }
        if (k !== glow.count || k) {
          glow.count = k;
          glow.instanceMatrix.needsUpdate = true;
        }
      }
    },
  };
}
