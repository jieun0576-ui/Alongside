import {
  Group, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, Plane, Raycaster, RingGeometry, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { sandDoodle } from './doodle';
import { seatGlow } from './seatglow';
import { buildWorld, clampToWalk } from './world';
import { connect } from './net';
import { lakeLife } from './lake';
import { stoneAim } from './aim';
import { runTogether } from './run';
import { fireworks } from './fireworks';
import { edgeMarkers } from './edges';
import { HEIGHT, dropLook, fade, makeLook, play, type Look } from './characters';
import { pickCharacter } from './picker';
import { startGuide } from './help';
import { ICONS } from './icons';
import { sparkles } from './hop';
import { hold, sound } from './sounds';
import { seagulls } from './gulls';
import { GLASS } from './style';
import {
  BOARDWALK, BOAT_COLOURS, BOAT_EVERY_MS, CHARACTERS, FIRES, PLANT_EVERY_MS, RUN_PACE, STONE_EVERY_MS, STONE_FLIGHT_MS, pace, STONE_REACH,
  canPlant, inLake, nearBeach, onSand, trailSpot, type Pose, type Runner,
} from './protocol';

const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); // cap for phone GPUs
document.body.appendChild(renderer.domElement);

const { scene, ground, benches, lake, park } = buildWorld();
const life = lakeLife(scene);
const gulls = seagulls(scene);
const stones = stoneAim(scene);
const camera = new PerspectiveCamera(55, 1, 0.1, 300);
const doodle = sandDoodle(park.sand, scene);
const glow = seatGlow(benches[0], scene);

// Everyone, you included, is a character walking toward a goal and maybe sitting there.
// body sits on the ground at their feet; the character model inside it arrives once loaded.
const WALK_SPEED = 1.6; // metres per second, an easy stroll
const SEAT_Y = 0.45; // lifts a sitting character so they rest on the bench seat
// run: set while this person is in a run; `at` is when we heard (performance.now() ms).
type Walker = {
  body: Group; k: number; look?: Look; away: boolean; seated: boolean;
  goal: Pose; arrived: boolean; run?: Runner & { at: number };
  hopUntil?: number; // performance.now() ms: hopping until then
  best: number; stuck: number; // closest they've got to their goal, and seconds of walking since (to notice being stuck)
};

function sit(w: Walker, s: 0 | 1) {
  w.seated = s > 0;
  w.body.position.y = s ? SEAT_Y : 0;
  if (!s) return;
  // On a log by the campfire you face the fire; everywhere else, the lake.
  const p = w.body.position;
  const f = FIRES.find((f) => Math.hypot(p.x - f.x, p.z - f.z) < 4);
  w.body.rotation.y = f ? Math.atan2(f.x - p.x, f.z - p.z) : Math.PI;
}

function addWalker(at: Pose, k: number): Walker {
  const body = new Group();
  body.position.set(at.x, 0, at.z);
  body.rotation.y = Math.PI; // facing the lake
  scene.add(body);
  const w: Walker = { body, k: -1, away: false, seated: false, goal: at, arrived: true, best: 0, stuck: 0 };
  setLook(w, k);
  sit(w, at.s);
  return w;
}

// Swap in character k once its file has loaded (unless they chose again, or left, meanwhile).
function setLook(w: Walker, k: number) {
  if (w.k === k) return;
  w.k = k;
  makeLook(k)
    .then((look) => {
      if (w.k !== k || !w.body.parent) return dropLook(look);
      if (w.look) {
        w.body.remove(w.look.model);
        dropLook(w.look);
      }
      w.look = look;
      w.body.add(look.model);
      fade(look, w.away);
    })
    .catch(() => {}); // shortcut: a character that fails to load stays invisible until they choose again
}

function setGoal(w: Walker, goal: Pose) {
  sit(w, 0);
  w.goal = goal;
  w.arrived = false;
  w.best = Infinity;
}

// Where you've walked on the beach, sent a few times a second so the server wipes the same lines your phone did.
let walk: number[] = [];
let walkSent = 0;
function walked(x: number, z: number) {
  const n = walk.length;
  if (!n || me.arrived || Math.hypot(x - walk[n - 2], z - walk[n - 1]) >= 0.3) walk.push(Math.round(x * 100) / 100, Math.round(z * 100) / 100);
  if (walk.length > n && (walk.length >= 32 || performance.now() - walkSent > 500 || me.arrived)) {
    send({ t: 'wipe', p: walk });
    walk = walk.slice(-2);
    walkSent = performance.now();
  }
}

// Nobody walks through poles, benches, chairs, logs or the fire. A step into one slides along its edge instead,
// turning toward the side the goal is on, so walking straight at it goes around it.
const BODY_R = 0.25;
function slide(w: Walker, ox: number, oz: number) {
  const p = w.body.position;
  for (const b of park.blockers) {
    const r = b.r + BODY_R;
    if ((p.x - b.x) ** 2 + (p.z - b.z) ** 2 >= r * r) continue;
    if (w.goal.s && Math.hypot(w.goal.x - b.x, w.goal.z - b.z) < r) continue; // walking up to sit on this one
    const od = Math.hypot(ox - b.x, oz - b.z) || 1e-6;
    const nx = (ox - b.x) / od, nz = (oz - b.z) / od; // out from its middle
    let mx = p.x - ox, mz = p.z - oz;
    const into = mx * nx + mz * nz;
    if (into >= 0) continue; // already stepping out (getting up from a seat, say)
    const len = Math.hypot(mx, mz);
    const side = (w.goal.x - ox) * -nz + (w.goal.z - oz) * nx >= 0 ? 1 : -1;
    mx += -into * nx - nz * side * len * 0.5;
    mz += -into * nz + nx * side * len * 0.5;
    const k = len / (Math.hypot(mx, mz) || 1);
    p.x = ox + mx * k;
    p.z = oz + mz * k;
  }
}

function step(w: Walker, dt: number) {
  if (w.run) runStep(w, w.run, dt);
  else if (!w.arrived) {
    const p = w.body.position;
    const ox = p.x, oz = p.z;
    const dx = w.goal.x - p.x;
    const dz = w.goal.z - p.z;
    const dist = Math.hypot(dx, dz);
    const stride = WALK_SPEED * dt;
    if (dist > 0.01) w.body.rotation.y = Math.atan2(dx, dz); // face where they're going
    if (dist <= stride) {
      p.x = w.goal.x;
      p.z = w.goal.z;
      w.arrived = true;
      if (w.goal.s) sit(w, w.goal.s);
    } else {
      p.x += (dx / dist) * stride;
      p.z += (dz / dist) * stride;
      slide(w, ox, oz);
      // shortcut: no path finding. Someone who gets no closer for 2 s (boxed in, or their goal is inside something) stops there.
      if (dist < w.best - 0.05) [w.best, w.stuck] = [dist, 0];
      else if ((w.stuck += dt) > 2) {
        w.goal = { x: p.x, z: p.z, s: 0 };
        w.arrived = true;
      }
    }
    doodle.wipeAt(ox, oz, p.x, p.z); // footsteps smooth the sand
    if (w === me && nearBeach(p.x, p.z)) walked(p.x, p.z);
  }
  if (!w.look) return;
  play(w.look, (w.hopUntil ?? 0) > performance.now() ? 'jump' : w.seated ? 'sit' : w.run ? (w.run.m ? 'sprint' : 'idle') : w.arrived ? 'idle' : 'walk');
  w.look.mixer.update(w.run?.m ? (dt * pace(w.run.m)) / RUN_PACE : dt); // legs keep up with the pace
}

// Runners glide to their spot on the trail; it moves on faster the harder their phone shakes.
function runStep(w: Walker, r: Runner & { at: number }, dt: number) {
  const d = r.d + (pace(r.m) * (performance.now() - r.at)) / 1000;
  const spot = trailSpot(d, r.l);
  const p = w.body.position;
  const k = Math.min(1, dt * 4);
  // Facing along the trail as it bends.
  const ahead = trailSpot(d + 0.5, r.l);
  w.body.rotation.y = Math.atan2(ahead.x - spot.x, ahead.z - spot.z);
  p.x += (spot.x - p.x) * k;
  p.z += (spot.z - p.z) * k;
}

function setRunner(r: Runner) {
  const w = r.id === myId ? me : others.get(r.id);
  if (!w) return;
  sit(w, 0);
  if (!w.run) {
    // Just started (or came back): carried straight to their place on the trail.
    const spot = trailSpot(r.d, r.l);
    w.body.position.set(spot.x, 0, spot.z);
  }
  w.run = { ...r, at: performance.now() };
  // Lost connection: the avatar waits, faded, until they're back.
  w.away = !!r.a;
  if (w.look) fade(w.look, w.away);
}

// The key that gives you back your place in a run after a lost connection or a reload.
let runKey = '';
try {
  runKey = sessionStorage.getItem('runKey') ?? '';
} catch {
  // storage blocked: reconnecting still works, reloading the page doesn't
}
function saveKey(k: string) {
  runKey = k;
  try {
    sessionStorage.setItem('runKey', k);
  } catch {
    // see above
  }
}

let myId = '';
let runIds: string[] = [];
let allMoving = false;
// Everyone in your run moving at once: a soft chime, then quiet until it happens again.
function checkTogether() {
  const ids = runIds.filter(Boolean);
  const all = ids.length > 1 && ids.every((id) => (id === myId ? me : others.get(id))?.run?.m);
  if (all && !allMoving) run.feel();
  allMoving = all;
}

// The character you were last time, if this phone remembers.
let saved = 0;
try {
  saved = Math.min(Math.max(Number(localStorage.getItem('look')) || 0, 0), CHARACTERS.length - 1);
} catch {
  // storage blocked: you start as the first one
}
const me = addWalker({ x: Math.round(Math.random() * 800 - 400) / 100, z: 1, s: 0 }, saved); // spread arrivals out
const others = new Map<string, Walker>();

function removeOther(id: string) {
  const w = others.get(id);
  if (!w) return;
  scene.remove(w.body);
  if (w.look) dropLook(w.look);
  others.delete(id);
}

const send = connect(
  (m) => {
    if (m.t === 'welcome') {
      for (const id of [...others.keys()]) removeOther(id); // fresh list after a reconnect
      for (const o of m.others) others.set(o.id, addWalker(o, o.k));
      if (m.id !== myId) {
        if (run.running) endMyRun(false); // a new person to the room: that run is over for you
        me.run = undefined;
      }
      myId = m.id;
      m.runners.forEach(setRunner);
      run.onWelcome(m.thumbs);
      park.setTrees(m.trees);
      doodle.load(m.doodle);
      if (!boatsLoaded) m.boats.forEach(life.addBoat); // boats already afloat when you arrive
      else for (const b of m.boats) if (b.f) life.bloom(b.n, -10); // bloomed while you were away: already open
      boatsLoaded = true;
    } else if (m.t === 'join') {
      removeOther(m.id);
      others.set(m.id, addWalker(m, m.k));
    } else if (m.t === 'look') {
      const w = others.get(m.id);
      if (w) setLook(w, m.k);
    } else if (m.t === 'move') {
      const w = others.get(m.id);
      if (w) setGoal(w, { x: m.x, z: m.z, s: m.s });
    } else if (m.t === 'leave') {
      removeOther(m.id);
    } else if (m.t === 'thumb') {
      run.onThumb(m.id, m.host);
    } else if (m.t === 'runner') {
      setRunner(m.r);
      checkTogether();
    } else if (m.t === 'run') {
      runIds = m.ids;
      saveKey(m.k);
      run.onRun(m.ids, m.left, m.k);
      checkTogether();
    } else if (m.t === 'runEnd') {
      const w = m.id === myId ? me : others.get(m.id);
      if (w) {
        // Carried to where the run ended: their spot on the trail, or the shared spot by the water.
        w.run = undefined;
        w.body.position.set(m.x, 0, m.z);
        w.body.rotation.y = Math.PI; // facing the water
        w.goal = { x: m.x, z: m.z, s: 0 };
        w.arrived = true;
        w.away = false;
        if (w.look) fade(w.look, false);
      }
      if (m.id === myId) endMyRun(m.f === 1);
    } else if (m.t === 'tree') {
      park.plant(m.tr.x, m.tr.z, m.tr.age, m.tr.n);
    } else if (m.t === 'draw') {
      doodle.line(m.p);
    } else if (m.t === 'boat') {
      life.addBoat(m.b);
      sound('boat');
    } else if (m.t === 'bloom') {
      life.bloom(m.n, STONE_FLIGHT_MS / 1000); // as the stone lands
      setTimeout(() => sound('boat'), STONE_FLIGHT_MS);
    } else if (m.t === 'ripple') {
      const w = others.get(m.id);
      if (w) stones.fly(w.body.position.clone().setY(HAND_Y), m.x, m.z, () => splash(m.x, m.z));
      else splash(m.x, m.z);
    }
  },
  () => {
    // Tell the room who and where you are as soon as you connect.
    send({ t: 'look', k: me.k });
    send({ t: 'move', ...me.goal });
  },
  () => runKey,
);
let boatsLoaded = false;
const run = runTogether(send, headOf, () => myId);
function endMyRun(together: boolean) {
  runIds = [];
  allMoving = false;
  saveKey('');
  run.onEnd(together);
  if (together) {
    show.start(me.body.position.x);
    sound('firework');
  }
}

// Where someone's head is on screen (for thumbs and runner numbers), or null when they're not in view.
function headOf(id: string) {
  const w = id === myId ? me : others.get(id);
  if (!w) return null;
  const s = onScreen(w.body.position, HEIGHT + 0.2);
  return head.z < 1 ? s : null;
}

// A stone landing: rings on the water and its sound.
function splash(x: number, z: number) {
  life.ripple(x, z);
  sound('ripple');
}

// Finishing together: fireworks over the water.
const show = fireworks(scene);
// Your running partners out of view: small arrows on the screen edge point their way.
const edges = edgeMarkers();

// A small ring where you tapped, fading out over a second.
const tapRing = new RingGeometry(0.18, 0.26, 32);
tapRing.rotateX(-Math.PI / 2);
const tapMark = new Mesh(tapRing, new MeshBasicMaterial({ color: '#fbfaf6', transparent: true, depthWrite: false }));
tapMark.visible = false;
scene.add(tapMark);
let tapAge = 1;

// Ripple Effect: in aim mode you stay put, tap the water to aim, and swipe up from your head to throw.
const NEAR_WATER_Z = -1.2; // the front of the boardwalk, benches included
let aiming = false;
let lastThrow = -Infinity;
const HAND_Y = HEIGHT * 0.75;
const hand = () => me.body.position.clone().setY(HAND_Y);
const head = new Vector3();
let swipeFromHead = false;
function onScreen(at: Vector3, y: number) {
  head.copy(at).setY(y).project(camera);
  return { x: ((head.x + 1) / 2) * innerWidth, y: ((1 - head.y) / 2) * innerHeight };
}
const headOnScreen = () => onScreen(me.body.position, HEIGHT * 0.9);

// Tap (not drag) picks where to go.
const raycaster = new Raycaster();
const down = new Vector2();
// Sand doodles: while drawing, a finger dragged over the sand draws a line instead of walking.
let drawing = false;
const sandLevel = new Plane(new Vector3(0, 1, 0), -0.09);
let stroke: number[] = []; // points drawn and not yet sent; its first point is the last one sent
let sentAt = 0;
function sandPoint(e: PointerEvent) {
  raycaster.setFromCamera(new Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
  const at = raycaster.ray.intersectPlane(sandLevel, new Vector3());
  // Only on the sand, and around where you stand (the server allows 8 m).
  return at && onSand(at.x, at.z) && Math.hypot(at.x - me.goal.x, at.z - me.goal.z) < 7.5 ? at : null;
}
function sendStroke() {
  if (stroke.length >= 4) send({ t: 'draw', p: stroke.map((v) => Math.round(v * 100) / 100) });
  stroke = stroke.slice(-2);
  sentAt = performance.now();
}
renderer.domElement.addEventListener('pointermove', (e) => {
  if (!drawing || !stroke.length) return;
  const at = sandPoint(e);
  const [lx, lz] = stroke.slice(-2);
  if (!at || Math.hypot(at.x - lx, at.z - lz) > 1.5) { // off the sand: the line ends here
    sendStroke();
    stroke = [];
    return;
  }
  if (Math.hypot(at.x - lx, at.z - lz) < 0.15) return;
  doodle.line([lx, lz, at.x, at.z]);
  stroke.push(at.x, at.z);
  if (stroke.length >= 32 || performance.now() - sentAt > 150) sendStroke();
});
renderer.domElement.addEventListener('pointerdown', (e) => {
  down.set(e.clientX, e.clientY);
  if (drawing) {
    const at = sandPoint(e);
    stroke = at ? [at.x, at.z] : [];
    sentAt = performance.now();
  }
  const h = headOnScreen();
  swipeFromHead = aiming && Math.hypot(e.clientX - h.x, e.clientY - h.y) < 80;
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (swipeFromHead && down.y - e.clientY > 40) return throwStone();
  if (drawing) {
    sendStroke();
    stroke = [];
    return; // no walking while drawing
  }
  if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) return;
  raycaster.setFromCamera(
    new Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1),
    camera,
  );
  if (run.running) return; // while running, your phone's motion moves you, not taps
  const hit = raycaster.intersectObjects([...benches, ...ground, lake], true)[0];
  if (!hit) return;
  if (aiming) {
    // You can't walk while aiming; only taps on the water count, within reach.
    if (hit.object !== lake) return;
    // A tap too far out aims at the farthest you can throw, in the same direction.
    const p = me.goal; // measured the same way as the server does: from where you're heading
    const d = Math.hypot(hit.point.x - p.x, hit.point.z - p.z);
    const k = Math.min(1, (STONE_REACH - 0.5) / d);
    const x = p.x + (hit.point.x - p.x) * k;
    const z = p.z + (hit.point.z - p.z) * k;
    if (inLake(x, z)) stones.aim(hand(), x, z);
    return;
  }
  if (hit.object === lake) return;
  let obj: Object3D | null = hit.object;
  while (obj && !benches.includes(obj as Group)) obj = obj.parent;
  // Seats are drawn many to a mesh: sit on the one that was tapped.
  const p = obj ? (hit.object.userData.spots?.[hit.instanceId ?? -1] ?? hit.point) : hit.point;
  setGoal(me, { ...clampToWalk(p.x, p.z), s: obj ? 1 : 0 });
  send({ t: 'move', ...me.goal });
  tapMark.position.set(me.goal.x, 0.01, me.goal.z);
  tapAge = 0;
  guide?.walked();
});

function throwStone() {
  const now = performance.now();
  if (now - lastThrow < STONE_EVERY_MS) return; // same pace the server allows
  lastThrow = now;
  const { x, z } = stones.target;
  send({ t: 'stone', x, z });
  stones.throwStone(() => splash(x, z));
  guide?.used();
}

// The buttons only appear once you're standing or sitting by the water.
const tools = document.createElement('div');
tools.style.cssText = 'position:fixed;right:16px;bottom:64px;display:none;gap:10px;';
const pill = 'border:none;border-radius:999px;';
const button = (icon: string, label: string) => {
  const b = document.createElement('button');
  b.innerHTML = icon;
  b.ariaLabel = label;
  b.style.cssText = `${GLASS}width:52px;height:52px;padding:0;display:flex;align-items:center;justify-content:center;`;
  return b;
};
const stoneButton = button(ICONS.stone, 'Throw a stone');
const boatButton = button(ICONS.boat, 'Release a boat');
// In the park inside the trail and on the beach, the boat button's place holds planting or drawing instead.
const plantButton = button(ICONS.plant, 'Plant a tree');
const drawButton = button(ICONS.draw, 'Draw in the sand');
// After a boat or a tree, the button waits: see-through, filling back up from the bottom to show how far along.
function coolDown(b: HTMLButtonElement, ms: number) {
  b.disabled = true;
  const mask = 'linear-gradient(to top, #000 50%, #0003 50%) 0 0 / 100% 200%';
  b.style.setProperty('mask', mask);
  b.style.setProperty('-webkit-mask', mask);
  const fill = [{ maskPosition: '0 0', webkitMaskPosition: '0 0' }, { maskPosition: '0 100%', webkitMaskPosition: '0 100%' }];
  b.animate(fill, { duration: ms });
  setTimeout(() => {
    b.disabled = false;
    b.style.removeProperty('mask');
    b.style.removeProperty('-webkit-mask');
  }, ms);
}
plantButton.onclick = () => {
  // A step in front of you, or right where you stand if that's not lawn.
  const p = me.body.position, a = me.body.rotation.y;
  const ahead = { x: p.x + Math.sin(a), z: p.z + Math.cos(a) };
  const at = canPlant(ahead.x, ahead.z) ? ahead : p;
  send({ t: 'plant', x: Math.round(at.x * 100) / 100, z: Math.round(at.z * 100) / 100 }); // it grows when the room sends it back
  coolDown(plantButton, PLANT_EVERY_MS);
};
drawButton.onclick = () => setDrawing(!drawing);
function setDrawing(on: boolean) {
  drawing = on;
  stroke = [];
  drawButton.innerHTML = on ? ICONS.done : ICONS.draw;
  drawButton.ariaLabel = on ? 'Done' : 'Draw in the sand';
}
// While aiming, a white arrow keeps rising from your head: swipe up here to throw.
const arrow = document.createElement('div');
arrow.innerHTML = '<svg width="28" height="44" viewBox="0 0 28 44" fill="none" stroke="#fff" stroke-width="4" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="M14 41V5M3 15 14 4l11 11"/></svg>';
arrow.style.cssText = 'position:fixed;display:none;pointer-events:none;filter:drop-shadow(0 0 3px #0005);';
arrow.firstElementChild!.animate(
  [{ transform: 'translateY(10px)', opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: 'translateY(-40px)', opacity: 0 }],
  { duration: 1400, iterations: Infinity, easing: 'ease-out' },
);

stoneButton.onclick = () => setAiming(!aiming);
function setAiming(on: boolean) {
  aiming = on;
  stoneButton.innerHTML = aiming ? ICONS.done : ICONS.stone;
  stoneButton.ariaLabel = aiming ? 'Done' : 'Throw a stone';
  boatButton.style.display = aiming ? 'none' : 'flex'; // 'flex' keeps the icon centred ('' would drop it)
  arrow.style.display = aiming ? 'block' : 'none';
  palette.style.display = 'none';
  if (aiming) stones.aim(hand(), me.body.position.x, -8); // start straight out in front of you
  else stones.hide();
}

// Floating Thoughts: pick a colour and let a paper boat go. No words, only colour.
const palette = document.createElement('div');
palette.style.cssText = 'position:fixed;right:16px;bottom:16px;display:none;gap:10px;'; // just below the buttons
for (const [i, colour] of BOAT_COLOURS.entries()) {
  const dot = document.createElement('button');
  dot.ariaLabel = `Boat colour ${i + 1}`;
  dot.style.cssText = `width:36px;height:36px;padding:0;background:${colour};box-shadow:0 0 0 2px #fff8;${pill}`;
  dot.onclick = () => {
    send({ t: 'boat', c: i }); // the boat appears when the room sends it back to everyone
    guide?.used();
    palette.style.display = 'none';
    coolDown(boatButton, BOAT_EVERY_MS); // one boat per 10 s, same as the server allows
  };
  palette.appendChild(dot);
}
boatButton.onclick = () => (palette.style.display = palette.style.display === 'flex' ? 'none' : 'flex');
tools.append(boatButton, plantButton, drawButton, stoneButton);
document.body.append(palette, tools, arrow);

let nearWater = false;
let place: 'water' | 'park' | 'beach' | null = null;
function showTools() {
  // No boats, stones, trees or drawing during a run; a run that starts mid-aim or mid-drawing ends those.
  if (run.running && aiming) setAiming(false);
  if (run.running && drawing) setDrawing(false);
  const p = me.body.position, still = me.arrived && !run.running;
  nearWater = !run.running && (aiming || (still && p.z <= NEAR_WATER_Z));
  const now = nearWater ? 'water' : drawing || (still && onSand(p.x, p.z)) ? 'beach' : still && canPlant(p.x, p.z) ? 'park' : null;
  if (now === place) return;
  place = now;
  tools.style.display = now ? 'flex' : 'none';
  boatButton.style.display = now === 'water' && !aiming ? 'flex' : 'none';
  plantButton.style.display = now === 'park' ? 'flex' : 'none';
  drawButton.style.display = now === 'beach' ? 'flex' : 'none';
  stoneButton.style.visibility = now === 'water' ? 'visible' : 'hidden'; // keeps its place, so the others stay where the boat is
  if (now !== 'water') palette.style.display = 'none';
}

// Bumping into someone: both hop with sparkles between them, then each phone steps its own character aside.
// Every phone checks every pair, so people watching see the hop too.
const BUMP_M = 0.6;
const HOP_MS = 1000;
const hops = sparkles(scene);
const bumped = new Map<string, number>(); // pair → when they last hopped, so it happens once per meeting
function bumps() {
  const all: [string, Walker][] = [[myId, me], ...others];
  const now = performance.now();
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [ia, a] = all[i];
      const [ib, b] = all[j];
      if ([a, b].some((w) => w.run || w.seated || w.away || !w.arrived)) continue;
      const dx = a.body.position.x - b.body.position.x;
      const dz = a.body.position.z - b.body.position.z;
      if (Math.hypot(dx, dz) > BUMP_M) continue;
      const pair = ia < ib ? ia + ib : ib + ia;
      if (now - (bumped.get(pair) ?? -Infinity) < 4000) continue;
      bumped.set(pair, now);
      a.hopUntil = b.hopUntil = now + HOP_MS;
      hops.at((a.body.position.x + b.body.position.x) / 2, (a.body.position.z + b.body.position.z) / 2);
      if (a !== me) continue; // only step your own character aside, away from the other
      const side = dx ? Math.sign(dx) : ia < ib ? -1 : 1;
      setTimeout(() => {
        if (!me.arrived || me.seated || me.run) return; // you've already moved on
        setGoal(me, { ...clampToWalk(me.body.position.x + side * 0.9, me.body.position.z), s: 0 });
        send({ t: 'move', ...me.goal });
      }, HOP_MS);
    }
  }
}

const camGoal = new Vector3();
function update(dt: number) {
  step(me, dt);
  park.update(me.body.position, dt);
  gulls.update(dt);
  // The lake: loudest at the water's edge, fading to a murmur 20 m inland.
  hold('wave', true, 0.15 + 0.85 * Math.min(1, Math.max(0, 1 - (me.body.position.z - BOARDWALK.minZ) / 20)));
  hold('walk', me.run ? me.run.m > 0 : !me.arrived, 1.6); // your own footsteps while you walk or run
  life.update(dt);
  stones.update(dt);
  run.update(dt);
  show.update(dt);
  // Only the people in your run, each shown by their runner number.
  edges.update(
    runIds.flatMap((id, i) => (others.has(id) ? [{ id, at: others.get(id)!.body.position, label: String(i + 1) }] : [])),
    camera,
  );
  showTools();
  doodle.update(dt);
  const taken = [me, ...others.values()].filter((w) => w.goal.s && !w.run).map((w) => w.goal);
  glow.update(dt, me.body.position, taken, !run.running && !aiming && !drawing);
  bumps();
  hops.update(dt);
  guide?.update(nearWater, me.arrived);
  if (aiming) {
    const h = headOnScreen();
    arrow.style.left = `${h.x - 14}px`;
    arrow.style.top = `${h.y - 44}px`;
  }
  tapAge += dt;
  tapMark.visible = tapAge < 1;
  (tapMark.material as MeshBasicMaterial).opacity = 0.8 * (1 - tapAge);
  for (const w of others.values()) step(w, dt);
  // Camera eases along behind you, looking out over the lake.
  // While aiming it steps to the side, so the stone's arc can be seen.
  if (aiming) camGoal.set(me.body.position.x + 6, 5, me.body.position.z + 7);
  else camGoal.set(me.body.position.x, 6, me.body.position.z + 10);
  camera.position.lerp(camGoal, 1 - Math.exp(-3 * dt));
  camera.lookAt(me.body.position.x, 0, me.body.position.z - 5);
}

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.fov = camera.aspect < 1 ? 70 : 55; // phones held upright need a wider view
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

let guide: ReturnType<typeof startGuide> | undefined; // the step-by-step tips after choosing

// First thing on opening: choose who you'll be, while the waterfront carries on behind.
camera.position.set(me.body.position.x, 6, me.body.position.z + 10);
pickCharacter(
  saved,
  (k) => setLook(me, k),
  (k) => {
    send({ t: 'look', k });
    guide = startGuide(() => onScreen(new Vector3(me.body.position.x, 0, BOARDWALK.minZ), 0), run.raise);
    try {
      localStorage.setItem('look', String(k));
    } catch {
      // storage blocked: you'll choose again next time
    }
  },
);
let last = 0;
renderer.setAnimationLoop((t) => {
  const dt = Math.min((t - last) / 1000, 0.1); // clamp so a paused tab doesn't jump
  last = t;
  update(dt);
  renderer.render(scene, camera);
});
