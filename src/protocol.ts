// Shared by the phone and the server. The server trusts nothing a phone sends:
// every message goes through parseClient before anyone else sees it.

// The ground, in metres, from the lake inland: a 5 m boardwalk, then the park with Sugar Beach,
// with the running trail looping through it. 120 m along the shore.
// x runs along the shore (west to east), z toward the lake (negative).
export const BOARDWALK = { minZ: -3, maxZ: 2 };
export const GRASS = { minZ: 2, maxZ: 50 }; // the park; Queens Quay runs behind it
export const BEACH = { minX: 5, maxX: 45, minZ: 8, maxZ: 38 }; // Sugar Beach, 40 x 30 m of sand
// The plaza in the beach's inland east corner: a quarter circle bulging into the sand, plus a strip on two sides.
// Its campfire is at PLAZA.
export const PLAZA = { x: 40.5, z: 35.5, r: 10 };
// Campfires (stone ring, log seats, grass hills around): the plaza's, and one in the west of the park.
export const FIRES = [{ x: PLAZA.x, z: PLAZA.z }, { x: -48, z: 12.5 }];
export const inPlaza = (x: number, z: number) =>
  (x > BEACH.maxX - PLAZA.r - 3 && x < BEACH.maxX + 4 && z > BEACH.maxZ && z < BEACH.maxZ + 6) ||
  (x > BEACH.maxX && x < BEACH.maxX + 4 && z > BEACH.maxZ - PLAZA.r && z < BEACH.maxZ + 6) ||
  Math.hypot(x - BEACH.maxX, z - BEACH.maxZ) < PLAZA.r;
// Where people can walk: everything, kept half a metre in from the edges.
export const WALK = { minX: -58, maxX: 58, minZ: BOARDWALK.minZ + 0.5, maxZ: GRASS.maxZ - 0.5 };
// Where stones can land: the lake in front of the boardwalk.
export const LAKE = { minX: -60, maxX: 60, minZ: -30, maxZ: -3 };
export const STONE_REACH = 20; // metres from where you stand
export const MAX_PEOPLE = 30; // per waterfront, from any mix of Wi-Fi and mobile data (no per-address limit)
export const MAX_MSGS_PER_SEC = 10;
export const BOAT_EVERY_MS = 10_000; // one boat per person per 10 s
export const STONE_EVERY_MS = 1_000;
export const BOAT_LIFE_S = 30 * 60; // boats float away after 30 minutes
export const MAX_BOATS = 50; // oldest drops off first
export const BOAT_DRIFT = 0.05; // metres per second out onto the lake: 90 m in 30 minutes, into the haze
export const STONE_FLIGHT_MS = 800; // a stone's time in the air
export const HIT_REACH = 0.7; // metres: a stone landing this close to a boat hits it
// Run Together
export const RUN_MINUTES = { min: 5, max: 20 }; // the host picks any whole minute in between
export const MAX_RUNNERS = 4;
export const RUN_PACE = 2.5; // metres per second at step 1, the gentlest shaking: an easy jog
export type Effort = 0 | 1 | 2 | 3; // how hard the phone is shaking; 0 = resting
// Each step past 1 adds 1.25 m/s: 2.5, 3.75, 5. Step 1 keeps the old pace, so a phone on the old page still jogs.
export const pace = (m: Effort) => (m ? RUN_PACE + 1.25 * (m - 1) : 0);
export const MOVING_SPREAD = 1.8; // m/s²: how much the phone must shake (spread of readings over 2 s) to count as moving
// Which step a shake is: one step per 1.8 m/s² of spread, up to 3. Near a step's edge it keeps the step it had,
// so a phone shaking right at the edge doesn't flip back and forth.
export function effort(spread: number, was: Effort): Effort {
  const raw = spread / MOVING_SPREAD;
  const next = Math.min(3, Math.floor(raw)) as Effort;
  return next !== was && Math.abs(raw - Math.max(next, was)) < 0.15 ? was : next;
}
// Tree planting: anyone can plant in the park inside the trail loop. 40 trees in all; the 41st takes the oldest's place.
export const MAX_TREES = 40;
export const PLANT_EVERY_MS = 3_000;
export const TREE_GROW_S = 180; // a sapling becomes a full-grown tree in 3 minutes
// Sand doodles: lines drawn on the beach, wiped away where anyone walks over them.
export const MAX_DOODLE = 1500; // line pieces kept; the oldest go first
export const WIPE_M = 0.45; // a walker wipes lines this close to their path
export const AWAY_MS = 60_000; // a runner who loses connection keeps their place this long
// The characters you can be, by number (files in public/characters).
export const CHARACTERS = ['female', 'knight', 'male', 'worker', 'zombie'];

// Floating Thoughts: a boat is only ever one of these colours, never free text.
export const BOAT_COLOURS = ['#f2c6c2', '#f6dfa4', '#bfe0c5', '#b9d4ee', '#d8c8ec', '#fbfaf6'];

// Where someone is heading, and whether they sit down when they get there: 1 on a bench or a beach chair.
export type Pose = { x: number; z: number; s: 0 | 1 };
export type Person = Pose & { id: string; k: number }; // k: which character they chose
// A planted tree: age in seconds when sent; n: its id (when it was planted, ms since 1970).
export type Tree = { x: number; z: number; age: number; n: number };
// age in seconds when sent; n: the boat's id; f = 1 once a stone has turned it into a paper flower.
export type Boat = { x: number; c: number; age: number; n: number; f?: 1 };

// Where someone is in a run: d = metres along the trail when sent, m = how hard they're moving (0 resting, up to 3), l = lane 0 or 1,
// a = 1 while their connection is lost (they keep their place for AWAY_MS).
export type Runner = { id: string; d: number; m: Effort; l: number; a?: 1 };
// A raised thumb: `host` is whose run it is (the host's own thumb has host === id).
export type Thumb = { id: string; host: string };

export type ClientMsg =
  | ({ t: 'move' } & Pose)
  | { t: 'boat'; c: number }
  | { t: 'stone'; x: number; z: number }
  | { t: 'raise' } // raise my thumb: I'm looking for people to run with
  | { t: 'join'; id: string } // tap someone's raised thumb to run with them
  | { t: 'lower' } // lower my thumb (the host lowering it cancels the run for everyone)
  | { t: 'start'; d: number } // host only: start a run of d minutes with whoever joined
  | { t: 'motion'; m: Effort } // how hard my phone is shaking: 0 resting, 1 to 3 faster and faster
  | { t: 'quit' } // leave my run early
  | { t: 'look'; k: number } // I'm this character
  | { t: 'plant'; x: number; z: number } // plant a sapling here
  | { t: 'wipe'; p: number[] } // where I walked on the beach, x0, z0, x1, z1, ...: it wipes the lines there
  | { t: 'draw'; p: number[] }; // a line on the sand through x0, z0, x1, z1, ...

export type ServerMsg =
  // doodle: the lines on the sand as x0, z0, x1, z1 for each piece.
  | { t: 'welcome'; id: string; others: Person[]; boats: Boat[]; runners: Runner[]; thumbs: Thumb[]; trees: Tree[]; doodle: number[] }
  | { t: 'tree'; tr: Tree }
  | { t: 'draw'; p: number[] } // someone drew a line (same shape as the phone sends)
  | ({ t: 'join' } & Person)
  | ({ t: 'move' } & Person)
  | { t: 'leave'; id: string }
  | { t: 'look'; id: string; k: number } // someone chose a character
  | { t: 'boat'; b: Boat }
  | { t: 'ripple'; id: string; x: number; z: number } // id: who threw it, so phones can draw the stone's flight
  | { t: 'bloom'; n: number } // a stone hit boat n and it unfolds into a flower
  | { t: 'thumb'; id: string; host: string | null } // a thumb went up (host) or down (null)
  | { t: 'runner'; r: Runner } // someone started, moved, paused or lost connection in a run (to everyone)
  // To the runners only: ids[n - 1] is runner number n ('' once they've left), ms left,
  // and your own key for getting back in after a lost connection.
  | { t: 'run'; ids: string[]; left: number; k: string }
  // A run ended for this person and they stand here; f = 1 when the time was up (everyone together).
  | { t: 'runEnd'; id: string; x: number; z: number; f: 0 | 1 }
  | { t: 'full' }; // sent just before the server closes a socket it has no room for

export function inWalk(x: number, z: number) {
  return x >= WALK.minX && x <= WALK.maxX && z >= WALK.minZ && z <= WALK.maxZ;
}

export function inLake(x: number, z: number) {
  return x >= LAKE.minX && x <= LAKE.maxX && z >= LAKE.minZ && z <= LAKE.maxZ;
}

// On the beach or just beside it: where footsteps can wipe lines.
export const nearBeach = (x: number, z: number) => x > BEACH.minX - 1 && x < BEACH.maxX + 1 && z > BEACH.minZ - 1 && z < BEACH.maxZ + 1;
// Doodles only on the sand, kept a little in from its edges and off the plaza.
export function onSand(x: number, z: number) {
  return x > BEACH.minX + 0.5 && x < BEACH.maxX - 0.5 && z > BEACH.minZ + 0.5 && z < BEACH.maxZ - 0.5 && !inPlaza(x, z);
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const cm = (v: number) => Math.round(v * 100) / 100;
// Ids are the server's own random UUIDs.
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v);

// Where a boat is on the lake, `age` seconds after it was let go from shore spot x.
// Phones draw boats here and the server checks stone hits here, so both agree.
export function boatSpot(x: number, age: number) {
  return { x: x + Math.sin(age / 7 + x) * 0.6, z: -3.5 - age * BOAT_DRIFT };
}

// The boat a stone landing at (x, z) hits: the nearest within HIT_REACH, or undefined. Flowers stay flowers.
export function boatHit<B extends { x: number; born: number; f?: 1 }>(boats: B[], x: number, z: number, landMs: number) {
  let best: B | undefined;
  let bestD = HIT_REACH;
  for (const b of boats) {
    if (b.f) continue;
    const p = boatSpot(b.x, (landMs - b.born) / 1000);
    const d = Math.hypot(p.x - x, p.z - z);
    if (d <= bestD) [best, bestD] = [b, d];
  }
  return best;
}

// The running trail: one closed loop, along the shore, around the east end of Sugar Beach, back west behind it
// and winding through the park. These are its bends; a smooth curve runs through them.
const BENDS: [number, number][] = [
  [-52, 5], [-30, 4.4], [-8, 4.9], [15, 4.4], [40, 4.7], [53, 8], [54, 25], [52, 45], [30, 47.5], [10, 44],
  [-4, 36], [-16, 42], [-30, 34], [-40, 40], [-54, 30], [-55, 14],
];
// The loop as many short straight pieces (a closed Catmull-Rom curve), and the distance along it at each point.
export const TRAIL_PATH: { x: number; z: number }[] = [];
const along: number[] = [];
for (let i = 0; i < BENDS.length; i++) {
  const [a, b, c, d] = [-1, 0, 1, 2].map((k) => BENDS[(i + k + BENDS.length) % BENDS.length]);
  for (let j = 0; j < 24; j++) {
    const t = j / 24, t2 = t * t, t3 = t2 * t;
    const f = (p: number, q: number, r: number, s: number) =>
      0.5 * (2 * q + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t2 + (3 * q - p - 3 * r + s) * t3);
    TRAIL_PATH.push({ x: f(a[0], b[0], c[0], d[0]), z: f(a[1], b[1], c[1], d[1]) });
  }
}
TRAIL_PATH.push(TRAIL_PATH[0]);
TRAIL_PATH.forEach((p, i) => along.push(i ? along[i - 1] + Math.hypot(p.x - TRAIL_PATH[i - 1].x, p.z - TRAIL_PATH[i - 1].z) : 0));
export const TRAIL_LEN = along[along.length - 1]; // about 290 m a lap
export const TRAIL_WIDTH = 3;

// Inside the trail loop (even-odd rule over its points).
export function insideLoop(x: number, z: number) {
  let inside = false;
  for (let i = 0, j = TRAIL_PATH.length - 1; i < TRAIL_PATH.length; j = i++) {
    const a = TRAIL_PATH[i], b = TRAIL_PATH[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
// Where a tree can grow: the lawn inside the loop, clear of the track, the beach and the plaza.
export function canPlant(x: number, z: number) {
  if (!insideLoop(x, z) || inPlaza(x, z) || FIRES.some((f) => Math.hypot(f.x - x, f.z - z) < 8)) return false;
  if (x > BEACH.minX - 1.5 && x < BEACH.maxX + 1.5 && z > BEACH.minZ - 1.5 && z < BEACH.maxZ + 1.5) return false;
  return TRAIL_PATH.every((p) => Math.hypot(p.x - x, p.z - z) > TRAIL_WIDTH / 2 + 1);
}

// Line pieces (x0, z0, x1, z1, ...) with none within WIPE_M of a walk through x0, z0, x1, z1, ... (one point is a footstep).
export function wipe(pieces: number[], walk: number[]) {
  const near = (mx: number, mz: number) => {
    for (let j = 0; j < walk.length; j += 2) {
      const ax = walk[j], az = walk[j + 1], bx = walk[j + 2] ?? ax, bz = walk[j + 3] ?? az;
      const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((mx - ax) * dx + (mz - az) * dz) / len2));
      if (Math.hypot(ax + dx * t - mx, az + dz * t - mz) < WIPE_M) return true;
    }
    return false;
  };
  const out: number[] = [];
  for (let i = 0; i < pieces.length; i += 4) {
    if (!near((pieces[i] + pieces[i + 2]) / 2, (pieces[i + 1] + pieces[i + 3]) / 2)) out.push(pieces[i], pieces[i + 1], pieces[i + 2], pieces[i + 3]);
  }
  return out;
}

// Metres run -> where on the loop. Pairs run side by side: lane 0 on the inside of the lane line, lane 1 outside.
export function trailSpot(d: number, lane: number) {
  const s = ((d % TRAIL_LEN) + TRAIL_LEN) % TRAIL_LEN;
  let lo = 0, hi = along.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (along[mid] <= s) lo = mid;
    else hi = mid;
  }
  const a = TRAIL_PATH[lo], b = TRAIL_PATH[hi];
  const len = along[hi] - along[lo] || 1;
  const t = (s - along[lo]) / len;
  const side = lane ? 0.7 : -0.7; // to the right of the way you're running, or the left
  return { x: a.x + (b.x - a.x) * t - ((b.z - a.z) / len) * side, z: a.z + (b.z - a.z) * t + ((b.x - a.x) / len) * side };
}

// The only messages a phone may send. Anything else, or any extra field, is dropped.
export function parseClient(raw: unknown): ClientMsg | null {
  if (typeof raw !== 'string' || raw.length > 400) return null; // room for a short line on the sand
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const { t, x, z, s, c, id, d } = m as Record<string, unknown>;
  // Each branch rebuilds the object so no extra fields ride along to other phones.
  if (t === 'move' && num(x) && num(z) && inWalk(x, z) && (s === 0 || s === 1)) return { t, x: cm(x), z: cm(z), s };
  if (t === 'boat' && Number.isInteger(c) && (c as number) >= 0 && (c as number) < BOAT_COLOURS.length) {
    return { t, c: c as number };
  }
  if (t === 'stone' && num(x) && num(z) && inLake(x, z)) return { t, x: cm(x), z: cm(z) };
  if (t === 'raise' || t === 'lower') return { t };
  if (t === 'join' && isId(id)) return { t, id };
  if (t === 'start' && Number.isInteger(d) && (d as number) >= RUN_MINUTES.min && (d as number) <= RUN_MINUTES.max) return { t, d: d as number };
  const e = (m as Record<string, unknown>).m;
  if (t === 'motion' && (e === 0 || e === 1 || e === 2 || e === 3)) return { t, m: e };
  if (t === 'quit') return { t };
  if (t === 'plant' && num(x) && num(z) && canPlant(x, z)) return { t, x: cm(x), z: cm(z) };
  // A line on the sand: 2 to 16 points, each within 1.5 m of the one before. A walk: 1 to 16 points, on or beside the beach.
  const p = (m as Record<string, unknown>).p;
  if ((t === 'draw' || t === 'wipe') && Array.isArray(p) && p.length >= (t === 'draw' ? 4 : 2) && p.length <= 32 && p.length % 2 === 0 && p.every(num)) {
    const q = (p as number[]).map(cm);
    for (let i = 0; i < q.length; i += 2) {
      if (!(t === 'draw' ? onSand : nearBeach)(q[i], q[i + 1])) return null;
      if (i && Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]) > 1.5) return null;
    }
    return { t, p: q };
  }
  const k = (m as Record<string, unknown>).k;
  if (t === 'look' && Number.isInteger(k) && (k as number) >= 0 && (k as number) < CHARACTERS.length) {
    return { t, k: k as number };
  }
  return null;
}

// Per-phone message budget: at most MAX_MSGS_PER_SEC in each clock second.
export type Budget = { second: number; count: number };
export function spend(b: Budget | undefined, nowMs: number): { budget: Budget; ok: boolean } {
  const second = Math.floor(nowMs / 1000);
  const count = b && b.second === second ? b.count + 1 : 1;
  return { budget: { second, count }, ok: count <= MAX_MSGS_PER_SEC };
}

// True when enough time has passed since the last boat or stone.
export function cooled(last: number | undefined, nowMs: number, everyMs: number) {
  return last === undefined || nowMs - last >= everyMs;
}
