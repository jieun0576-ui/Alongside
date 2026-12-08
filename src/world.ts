import {
  BackSide, BoxGeometry, CircleGeometry, Color, DirectionalLight, Float32BufferAttribute, Fog, Group, HemisphereLight,
  Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Scene, SphereGeometry,
} from 'three';
import { BOARDWALK, GRASS, WALK } from './protocol';
import { buildPark } from './park';

export function clampToWalk(x: number, z: number) {
  return {
    x: Math.min(WALK.maxX, Math.max(WALK.minX, x)),
    z: Math.min(WALK.maxZ, Math.max(WALK.minZ, z)),
  };
}

const mat = (color: string) => new MeshLambertMaterial({ color });

// A big dome around everything, coloured by height, with the sun and its glow.
function sunsetSky() {
  const g = new Group();
  const dome = new SphereGeometry(250, 32, 16);
  const pos = dome.getAttribute('position');
  const colours: number[] = [];
  const low = new Color('#ffb36b'), mid = new Color('#f09a9a'), high = new Color('#59688f'), c = new Color();
  for (let i = 0; i < pos.count; i++) {
    const h = Math.max(0, pos.getY(i) / 250); // 0 at the horizon, 1 straight up
    if (h < 0.15) c.lerpColors(low, mid, h / 0.15);
    else c.lerpColors(mid, high, Math.min(1, (h - 0.15) / 0.5));
    colours.push(c.r, c.g, c.b);
  }
  dome.setAttribute('color', new Float32BufferAttribute(colours, 3));
  g.add(new Mesh(dome, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false })));
  const disc = (r: number, color: string, opacity: number, y: number, z: number) => {
    const m = new Mesh(new CircleGeometry(r, 32), new MeshBasicMaterial({ color, transparent: true, opacity, fog: false }));
    m.position.set(-25, y, z);
    return m;
  };
  g.add(disc(30, '#ffcf8a', 0.35, 14, -232), disc(11, '#ffe6a6', 1, 14, -230)); // glow, then the sun
  return g;
}

export function buildWorld() {
  const scene = new Scene();
  // Always sunset: the sun sits low over the lake, the sky glows from orange at the horizon to dusk blue.
  const haze = '#f2b48c';
  scene.background = new Color(haze);
  scene.fog = new Fog(haze, 30, 110);
  scene.add(sunsetSky());

  scene.add(new HemisphereLight('#ffe2c4', '#6a6f8f', 1.8));
  const sun = new DirectionalLight('#ffb070', 1.5);
  sun.position.set(-10, 12, -60); // low, from across the lake
  scene.add(sun);

  const lake = new Mesh(new PlaneGeometry(400, 400), mat('#a3a9cc'));
  lake.rotation.x = -Math.PI / 2;
  lake.position.y = -0.3;
  scene.add(lake);

  // The boardwalk and the park, side by side, with their tops at y = 0. Taps land on these two.
  const box = (w: number, h: number, d: number, z: number) => {
    const m = new Mesh(new BoxGeometry(w, h, d), mat('#9fb38a'));
    m.position.set(0, -h / 2, z);
    return m;
  };
  const ground = [box(120, 0.3, BOARDWALK.maxZ - BOARDWALK.minZ, (BOARDWALK.minZ + BOARDWALK.maxZ) / 2), box(120, 0.6, GRASS.maxZ - GRASS.minZ, (GRASS.minZ + GRASS.maxZ) / 2)];
  scene.add(...ground);

  const park = buildPark(scene, ground[0], ground[1]);
  const benches = [park.seats]; // wave benches and Muskoka chairs

  return { scene, ground, benches, lake, park };
}
