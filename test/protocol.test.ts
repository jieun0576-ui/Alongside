import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARDWALK, PLAZA, TRAIL_LEN, boatHit, canPlant, insideLoop, onSand, wipe, boatSpot, cooled, effort, inWalk, pace, parseClient, spend, trailSpot, type Budget,
} from '../src/protocol.ts';

test('accepts a normal move and rounds it', () => {
  assert.deepEqual(parseClient('{"t":"move","x":1.23456,"z":-2,"s":1}'), { t: 'move', x: 1.23, z: -2, s: 1 });
  assert.deepEqual(parseClient('{"t":"move","x":0,"z":3.5,"s":0}'), { t: 'move', x: 0, z: 3.5, s: 0 }); // running trail
  assert.deepEqual(parseClient('{"t":"move","x":0,"z":20,"s":0}'), { t: 'move', x: 0, z: 20, s: 0 }); // grass
});

test('accepts a boat colour and a stone in the lake', () => {
  assert.deepEqual(parseClient('{"t":"boat","c":5}'), { t: 'boat', c: 5 });
  assert.deepEqual(parseClient('{"t":"stone","x":3.456,"z":-8}'), { t: 'stone', x: 3.46, z: -8 });
});

test('rejects anything a phone should not send', () => {
  const bad = [
    'not json',
    '{"t":"chat","x":0,"z":0,"s":0}', // no chat exists
    '{"t":"move","x":0,"z":-10,"s":0}', // walking in the lake
    '{"t":"move","x":1e9,"z":0,"s":0}', // far away
    '{"t":"move","x":0,"z":52,"s":0}', // past the park, on Queens Quay
    '{"t":"move","x":"0","z":0,"s":0}', // wrong type
    '{"t":"move","x":0,"z":0,"s":3}', // not sit / stand
    '{"t":"move","x":0,"z":-2.5,"s":2}', // sitting on the water's edge is gone
    '{"t":"move","x":0,"z":0}', // missing field
    '{"t":"boat","c":6}', // colour not on the list
    '{"t":"boat","c":1.5}',
    '{"t":"boat","c":"#ff0000"}', // no free colours, no text
    '{"t":"stone","x":0,"z":1}', // on the boardwalk, not the lake
    '{"t":"stone","x":0,"z":-500}', // far out
    '{"t":"look","k":5}', // no such character
    '{"t":"look","k":-1}',
    '{"t":"look","k":0.5}',
    'null',
    `{"t":"move","x":0,"z":0,"s":0,"pad":"${'a'.repeat(400)}"}`, // too long
  ];
  for (const raw of bad) assert.equal(parseClient(raw), null, raw);
  assert.equal(parseClient(new ArrayBuffer(8)), null);
});

test('drops extra fields so they never reach other phones', () => {
  assert.deepEqual(parseClient('{"t":"move","x":0,"z":0,"s":0,"id":"x"}'), { t: 'move', x: 0, z: 0, s: 0 });
  assert.deepEqual(parseClient('{"t":"boat","c":0,"words":"hi"}'), { t: 'boat', c: 0 });
});

test('each phone gets 10 messages a second, then waits for the next second', () => {
  let b: Budget | undefined;
  const results: boolean[] = [];
  for (let i = 0; i < 11; i++) {
    const r = spend(b, 5_000 + i); // all within second 5
    b = r.budget;
    results.push(r.ok);
  }
  assert.deepEqual(results, [...Array(10).fill(true), false]);
  assert.equal(spend(b, 6_000).ok, true);
});

test('boats and stones wait for their cool-down', () => {
  assert.equal(cooled(undefined, 0, 10_000), true); // first one is always fine
  assert.equal(cooled(1_000, 10_999, 10_000), false);
  assert.equal(cooled(1_000, 11_000, 10_000), true);
});

test('run messages: only real ids, set durations and motion levels 0-3', () => {
  const id = '123e4567-e89b-12d3-a456-426614174000';
  assert.deepEqual(parseClient('{"t":"raise"}'), { t: 'raise' });
  assert.deepEqual(parseClient(`{"t":"join","id":"${id}"}`), { t: 'join', id });
  assert.deepEqual(parseClient('{"t":"start","d":10}'), { t: 'start', d: 10 });
  assert.deepEqual(parseClient('{"t":"start","d":7}'), { t: 'start', d: 7 });
  assert.deepEqual(parseClient('{"t":"motion","m":1}'), { t: 'motion', m: 1 });
  assert.deepEqual(parseClient('{"t":"motion","m":3}'), { t: 'motion', m: 3 });
  assert.deepEqual(parseClient('{"t":"quit","x":1}'), { t: 'quit' });
  for (const bad of [
    '{"t":"start","d":4}', // shorter than 5 minutes
    '{"t":"start","d":21}', // longer than 20
    '{"t":"start","d":7.5}', // whole minutes only
    '{"t":"join","id":"<b>hi</b>"}', // not an id
    '{"t":"join","id":5}',
    '{"t":"motion","m":4}', // faster than the fastest step
    '{"t":"motion","m":1.5}',
    '{"t":"motion","m":"2"}',
  ]) assert.equal(parseClient(bad), null, bad);
});

test('shaking harder means a faster step, without flipping at the edges', () => {
  assert.equal(effort(1.0, 0), 0); // barely moving
  assert.equal(effort(2.5, 0), 1);
  assert.equal(effort(4.5, 1), 2);
  assert.equal(effort(20, 0), 3); // capped at 3
  assert.equal(effort(3.65, 1), 1); // just past the 1→2 edge: stays 1
  assert.equal(effort(3.55, 2), 2); // just below it: stays 2
  assert.equal(effort(3.0, 2), 1); // clearly below: drops
  assert.deepEqual([0, 1, 2, 3].map((m) => pace(m as 0 | 1 | 2 | 3)), [0, 2.5, 3.75, 5]); // step 1 = the old pace
});

test('the trail is a closed loop inside the walkable area', () => {
  assert.ok(TRAIL_LEN > 250 && TRAIL_LEN < 330);
  const a = trailSpot(0, 0), b = trailSpot(TRAIL_LEN, 0);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.01); // one lap brings you back
  for (let d = 0; d < TRAIL_LEN; d += 1) for (let l = 0; l < 2; l++) {
    const p = trailSpot(d, l);
    assert.ok(inWalk(p.x, p.z), `${d} ${l}`);
    assert.ok(p.z > BOARDWALK.maxZ + 0.5); // never on the boardwalk
  }
  const l0 = trailSpot(10, 0), l1 = trailSpot(10, 1);
  assert.ok(Math.abs(Math.hypot(l0.x - l1.x, l0.z - l1.z) - 1.4) < 0.05); // lanes side by side
});

test('accepts a character choice', () => {
  assert.deepEqual(parseClient('{"t":"look","k":0}'), { t: 'look', k: 0 });
  assert.deepEqual(parseClient('{"t":"look","k":4,"name":"x"}'), { t: 'look', k: 4 });
});

test('a stone hits the nearest boat where it will be on landing, and misses past reach', () => {
  const boats = [{ x: 0, born: 0 }, { x: 0, born: 20_000 }];
  const at = boatSpot(0, 60); // the older boat, 60 s out
  assert.equal(boatHit(boats, at.x, at.z, 60_000), boats[0]);
  assert.equal(boatHit(boats, at.x + 0.5, at.z, 60_000), boats[0]);
  assert.equal(boatHit(boats, at.x + 2, at.z, 60_000), undefined);
  const young = boatSpot(0, 40);
  assert.equal(boatHit(boats, young.x, young.z, 60_000), boats[1]);
  assert.equal(boatHit([{ x: 0, born: 0, f: 1 as const }], at.x, at.z, 60_000), undefined); // already a flower
});

test('trees grow only on the lawn inside the loop', () => {
  assert.ok(insideLoop(0, 20) && canPlant(0, 20)); // the middle of the park
  assert.ok(!insideLoop(0, -1) && !canPlant(0, -1)); // the boardwalk
  assert.ok(!canPlant(20, 20)); // the beach
  assert.ok(!canPlant(PLAZA.x, PLAZA.z)); // the plaza
  const t = trailSpot(100, 0);
  assert.ok(!canPlant(t.x, t.z)); // the track
  assert.deepEqual(parseClient('{"t":"plant","x":0.123,"z":20}'), { t: 'plant', x: 0.12, z: 20 });
  assert.equal(parseClient('{"t":"plant","x":20,"z":20}'), null);
});

test('doodles: only short lines on the sand', () => {
  assert.ok(onSand(20, 20) && !onSand(0, 20) && !onSand(PLAZA.x, PLAZA.z));
  assert.deepEqual(parseClient('{"t":"draw","p":[20,20,20.5,20.123]}'), { t: 'draw', p: [20, 20, 20.5, 20.12] });
  const bad = [
    '{"t":"draw","p":[20,20]}', // one point is no line
    '{"t":"draw","p":[20,20,20.5]}', // odd
    '{"t":"draw","p":[20,20,0,20]}', // off the sand
    '{"t":"draw","p":[20,20,23,20]}', // a jump
    '{"t":"draw","p":[20,20,"a",20]}',
    `{"t":"draw","p":[${Array(34).fill(20).join(',')}]}`, // too many points
  ];
  for (const raw of bad) assert.equal(parseClient(raw), null, raw);
});

test('walking wipes the lines along the way, and only those', () => {
  const pieces = [10, 10, 10.2, 10, 20, 20, 20.2, 20];
  assert.deepEqual(wipe(pieces, [9, 10, 12, 10]), [20, 20, 20.2, 20]);
  assert.deepEqual(wipe(pieces, [0, 0, 1, 1]), pieces);
  assert.deepEqual(wipe(pieces, [5, 5, 15, 5, 20.1, 19.8]), [10, 10, 10.2, 10]); // a bent walk, ending by the second line
  assert.deepEqual(wipe(pieces, [20.1, 20]), [10, 10, 10.2, 10]); // one footstep
  assert.deepEqual(parseClient('{"t":"wipe","p":[20,20,20.5,20]}'), { t: 'wipe', p: [20, 20, 20.5, 20] });
  assert.deepEqual(parseClient('{"t":"wipe","p":[4.5,20]}'), { t: 'wipe', p: [4.5, 20] }); // stepping off the sand
  assert.equal(parseClient('{"t":"wipe","p":[0,20]}'), null); // nowhere near the beach
  assert.equal(parseClient('{"t":"wipe","p":[20,20,25,20]}'), null); // a jump
});
