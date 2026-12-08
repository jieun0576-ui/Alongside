// Shared by the phone and the server. The server trusts nothing a phone sends:
// every message goes through parseClient before anyone else sees it.

// The ground, in metres, from the lake inland: boardwalk 5 m, running trail 3 m, grass 30 m.
// x runs along the shore, z toward the lake (negative).
export const BOARDWALK = { minZ: -3, maxZ: 2 };
export const TRAIL = { minZ: 2, maxZ: 5 };
export const GRASS = { minZ: 5, maxZ: 35 };
// Where people can walk: all three, kept half a metre in from the edges.
export const WALK = { minX: -28, maxX: 28, minZ: BOARDWALK.minZ + 0.5, maxZ: GRASS.maxZ - 0.5 };
// Where stones can land: the lake in front of the boardwalk.
export const LAKE = { minX: -40, maxX: 40, minZ: -30, maxZ: -3 };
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
export const AWAY_MS = 60_000; // a runner who loses connection keeps their place this long
// The characters you can be, by number (files in public/characters).
export const CHARACTERS = ['female', 'knight', 'male', 'worker', 'zombie'];

// Floating Thoughts: a boat is only ever one of these colours, never free text.
export const BOAT_COLOURS = ['#f2c6c2', '#f6dfa4', '#bfe0c5', '#b9d4ee', '#d8c8ec', '#fbfaf6'];

// Where someone is heading, and whether they sit down when they get there: 1 on a bench, 2 on the stone edge by the water.
export type Pose = { x: number; z: number; s: 0 | 1 | 2 };
export type Person = Pose & { id: string; k: number }; // k: which character they chose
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
  | { t: 'look'; k: number }; // I'm this character

export type ServerMsg =
  | { t: 'welcome'; id: string; others: Person[]; boats: Boat[]; runners: Runner[]; thumbs: Thumb[] }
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

const num = (v: unknown): v is number => typeof v === 'number';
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

// The trail is run back and forth: metres run -> x along the shore. Pairs run side by side.
export function trailSpot(d: number, lane: number) {
  const len = WALK.maxX - WALK.minX;
  const t = d % (2 * len);
  return { x: t < len ? WALK.minX + t : WALK.maxX - (t - len), z: TRAIL.minZ + 1 + lane }; // lanes 0 and 1: two side by side
}

// The only messages a phone may send. Anything else, or any extra field, is dropped.
export function parseClient(raw: unknown): ClientMsg | null {
  if (typeof raw !== 'string' || raw.length > 100) return null;
  let m: unknown;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const { t, x, z, s, c, id, d } = m as Record<string, unknown>;
  // Each branch rebuilds the object so no extra fields ride along to other phones.
  if (t === 'move' && num(x) && num(z) && inWalk(x, z) && (s === 0 || s === 1 || (s === 2 && z <= WALK.minZ + 0.3))) return { t, x: cm(x), z: cm(z), s };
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
