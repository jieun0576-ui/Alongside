import { GLASS, LIGHT_TEXT } from './style';
import { ICONS } from './icons';
import { RUN_MINUTES, effort, type ClientMsg, type Effort, type Thumb } from './protocol';

// Run Together, the phone side: raised thumbs, the host's choices, the time left, and whether you're moving.
// The phone never says how far; it only says how hard it's shaking, in steps 0 (resting) to 3.
const OVERDUE_MS = 3000; // if the room hasn't ended the run this long after time is up, nudge it
const font = `${LIGHT_TEXT}font-size:15px;`;
const pill = `padding:10px 16px;${GLASS}`;
// The sign above someone looking for runners: the same running figure as the sunset button, in white.
const INVITE = ICONS.run.replace('width="26" height="26"', 'width="34" height="34"');
// You, in your own spot on the host's panel.
const PERSON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="#fff"><circle cx="12" cy="7" r="4"/><path d="M4 22c0-5 3.6-8 8-8s8 3 8 8z"/></svg>';
const SUNSET = 'background:radial-gradient(circle at 40% 35%,#ffb36b,#ff7a3d);border:none;box-shadow:0 0 18px #ff8a4a99;';

type Screen = { x: number; y: number } | null; // where someone's head is on screen, or null when off screen

function panel(css: string) {
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;left:16px;right:16px;display:none;gap:8px;flex-wrap:wrap;justify-content:center;align-items:center;${font}${css}`;
  document.body.appendChild(el);
  return el;
}

function button(text: string, onclick: () => void) {
  const b = document.createElement('button');
  b.textContent = text;
  b.style.cssText = pill;
  b.onclick = onclick;
  return b;
}

// shortcut: always shows at least 3 open spots; the room has no fixed size, so they never "run out".
function spots(joined: number) {
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:10px;flex-basis:100%;justify-content:center;';
  for (let i = 0; i < joined + 4; i++) {
    const c = document.createElement('div');
    const filled = i <= joined;
    c.style.cssText = 'width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;' +
      (i === 0 ? 'border:2px solid #ffb36b;background:#ff8a4a66;box-shadow:0 0 12px #ff8a4a88;'
        : filled ? 'border:2px solid #fff;background:#ffffff40;'
          : `border:2px dashed #ffffffc0;background:#ffffff1a;${i === joined + 1 ? 'box-shadow:0 0 0 6px #ffffff14;' : ''}`);
    if (filled) c.innerHTML = PERSON;
    row.append(c);
  }
  return row;
}

const text = (t: string) => Object.assign(document.createElement('span'), { textContent: t });

export function runTogether(send: (m: ClientMsg) => void, headOf: (id: string) => Screen, myId: () => string) {
  const raise = button('', () => {
    unlock();
    send({ t: 'raise' });
  });
  raise.innerHTML = ICONS.run;
  raise.ariaLabel = 'Up for a run?';
  // The sunset button: a warm round button at the bottom left (the bottom right is for boats and stones),
  // with a soft glow that slowly breathes.
  raise.style.cssText += 'position:fixed;left:16px;bottom:64px;width:64px;height:64px;padding:0;display:flex;' +
    'align-items:center;justify-content:center;background:#ff8a5c;border:none;';
  raise.querySelector('svg')!.setAttribute('width', '30');
  raise.querySelector('svg')!.setAttribute('height', '30');
  raise.animate(
    [{ boxShadow: '0 0 0 4px #ff8a5c55,0 0 0 10px #ff8a5c22,0 6px 16px #0004' },
      { boxShadow: '0 0 0 9px #ff8a5c44,0 0 0 18px #ff8a5c18,0 6px 16px #0004' }],
    { duration: 1600, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' },
  );
  document.body.appendChild(raise);
  const lobby = panel('bottom:120px;');
  const timer = panel('top:16px;');
  const toast = panel('top:76px;pointer-events:none;'); // below the timer
  const fallback = button("I'm resting", () => setMoving(moving ? 0 : 1)); // for phones without a motion sensor: an easy jog
  const clock = text('');
  clock.style.padding = '10px 4px';
  const quit = button('Leave run', () => send({ t: 'quit' }));

  // Thumbs in the air, and runner numbers (only shown to the runners themselves).
  const thumbs = new Map<string, { host: string; el: HTMLButtonElement; x: number; y: number; placed: boolean }>();
  const numbers: HTMLSpanElement[] = [];
  let runIds: string[] = [];

  // When my run ends, by this page's clock (performance.now() ms), or 0 when not running. Kept as an end
  // time, not a countdown, so the timer keeps going while you're on another page or app.
  let endAt = 0;
  let nudged = false;
  let key = '';
  let duration = 10;
  // The host's time bar: any whole minute from 5 to 20. Made once, so a redraw never interrupts a drag.
  const length = document.createElement('label');
  length.style.cssText = 'display:flex;align-items:center;gap:10px;flex-basis:100%;justify-content:center;';
  const slider = Object.assign(document.createElement('input'), {
    type: 'range', min: String(RUN_MINUTES.min), max: String(RUN_MINUTES.max), step: '1', value: String(duration),
  });
  slider.ariaLabel = 'Run length in minutes';
  slider.style.cssText = 'flex:1;max-width:220px;accent-color:#fff;height:28px;';
  const minutes = text(`${duration} min`);
  minutes.style.cssText = 'min-width:52px;text-align:right;';
  slider.oninput = () => {
    duration = Number(slider.value);
    minutes.textContent = `${duration} min`;
  };
  length.append(slider, minutes);
  let moving: Effort = 0;
  let picked = 0; // when the step was last worked out, so it changes at most twice a second
  let audio: AudioContext | null = null;
  let wake: { release(): Promise<void> } | null = null;
  let sensed = false;
  let samples: { t: number; a: number }[] = [];

  function say(t: string) {
    toast.textContent = t;
    toast.style.display = 'flex';
    setTimeout(() => (toast.style.display = 'none'), 4000);
  }

  // iOS only lets a page read motion, and play sound, after a tap; so both are asked for on the taps that lead to a run.
  function unlock() {
    const DM = typeof DeviceMotionEvent === 'undefined'
      ? undefined
      : (DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> });
    DM?.requestPermission?.().catch(() => {});
    audio ??= new AudioContext();
  }

  function setMoving(m: Effort) {
    if (m === moving || !endAt) return;
    moving = m;
    fallback.textContent = m ? "I'm moving" : "I'm resting";
    send({ t: 'motion', m });
  }

  // Moving = the phone has been shaking for the last 2 seconds, the way it does in a pocket while jogging;
  // the harder it shakes, the faster you go.
  addEventListener('devicemotion', (e) => {
    const g = e.accelerationIncludingGravity;
    if (!endAt || !g || g.x === null) return;
    sensed = true;
    fallback.style.display = 'none';
    const t = e.timeStamp;
    samples.push({ t, a: Math.hypot(g.x!, g.y!, g.z!) });
    samples = samples.filter((s) => t - s.t < 2000);
    if (samples.length < 10 || t - picked < 500) return;
    picked = t;
    const mean = samples.reduce((n, s) => n + s.a, 0) / samples.length;
    const spread = Math.sqrt(samples.reduce((n, s) => n + (s.a - mean) ** 2, 0) / samples.length);
    setMoving(effort(spread, moving));
  });

  // Keep the screen on during a run; a locked phone stops the page.
  async function keepAwake() {
    try {
      wake = (await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<typeof wake> } })
        .wakeLock?.request('screen')) ?? null;
    } catch {
      // not allowed or not supported: the run still works while the screen stays on
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (endAt && document.visibilityState === 'visible') keepAwake();
  });

  // A soft two-note chime (and a short buzz where phones allow it) when everyone in the run is moving.
  function feel() {
    navigator.vibrate?.([60, 80, 60]);
    if (!audio) return;
    const now = audio.currentTime;
    for (const [i, f] of [660, 880].entries()) {
      const o = audio.createOscillator();
      const v = audio.createGain();
      o.frequency.value = f;
      v.gain.setValueAtTime(0.0001, now + i * 0.18);
      v.gain.exponentialRampToValueAtTime(0.15, now + i * 0.18 + 0.03);
      v.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.6);
      o.connect(v).connect(audio.destination);
      o.start(now + i * 0.18);
      o.stop(now + i * 0.18 + 0.7);
    }
  }

  // What I see at the bottom while my thumb is up: the host's choices, or a way to step out.
  function showLobby() {
    const mine = thumbs.get(myId());
    raise.style.display = mine || endAt ? 'none' : 'flex'; // flex keeps the icon centred
    if (!mine) return void (lobby.style.display = 'none');
    if (mine.host === myId()) {
      const joined = [...thumbs.values()].filter((t) => t.host === myId()).length - 1;
      // "Open spots": you plus empty circles that fill as people join, so the gap invites company.
      // Start lights up once someone joins; running alone stays one tap away as a small link.
      const start = button('Start', () => joined && send({ t: 'start', d: duration }));
      start.style.cssText += SUNSET + (joined ? '' : 'opacity:.45;');
      const alone = button('or run alone', () => send({ t: 'start', d: duration }));
      alone.style.cssText = `${font}font-size:13px;background:none;border:none;opacity:.8;text-decoration:underline;` +
        'text-underline-offset:3px;flex-basis:100%;padding:2px;';
      lobby.replaceChildren(
        spots(joined),
        Object.assign(text('Spots fill as people tap your runner'), { style: 'flex-basis:100%;text-align:center;font-size:13px;' }),
        length,
        start,
        button('Cancel', () => send({ t: 'lower' })),
        ...(joined ? [] : [alone]),
      );
    } else {
      lobby.replaceChildren(text('Waiting for the host to start'), button('Leave', () => send({ t: 'lower' })));
    }
    lobby.style.display = 'flex';
  }

  function setThumb(id: string, host: string | null) {
    const t = thumbs.get(id);
    if (!host) {
      t?.el.remove();
      thumbs.delete(id);
    } else if (t) {
      t.host = host;
    } else {
      const el = document.createElement('button');
      el.innerHTML = INVITE;
      el.ariaLabel = 'Up for a run?';
      el.style.cssText = 'position:fixed;width:40px;height:40px;padding:0;border:none;background:none;' +
        'filter:drop-shadow(0 0 3px #0006);display:none;';
      // Tap someone's thumb to join their run; tap your own to lower it.
      el.onclick = () => {
        const me = myId();
        const mine = thumbs.get(me);
        if (id === me) return send({ t: 'lower' });
        if (!mine && !endAt) {
          unlock();
          send({ t: 'join', id: thumbs.get(id)!.host });
        }
      };
      document.body.appendChild(el);
      thumbs.set(id, { host, el, x: 0, y: 0, placed: false });
    }
    showLobby();
  }

  return {
    raise, // the guide points at it
    get running() {
      return endAt > 0;
    },
    key: () => key,
    feel,
    onThumb: setThumb,

    // A fresh connection: start from the room's list of raised thumbs.
    onWelcome(list: Thumb[]) {
      for (const id of [...thumbs.keys()]) setThumb(id, null);
      for (const t of list) setThumb(t.id, t.host);
      showLobby();
    },

    // You're in a run (or someone joined, left or came back).
    onRun(ids: string[], msLeft: number, k: string) {
      if (!endAt) {
        showHowTo();
        keepAwake();
        samples = [];
        sensed = false;
        moving = 0;
        fallback.textContent = "I'm resting";
        fallback.style.display = 'none';
        setTimeout(() => {
          if (endAt && !sensed) fallback.style.display = 'inline-block';
        }, 3000);
      }
      endAt = performance.now() + msLeft;
      nudged = false;
      key = k;
      runIds = ids;
      for (const n of numbers.splice(0)) n.remove();
      for (const [i] of ids.entries()) {
        const n = text(String(i + 1));
        n.style.cssText = `position:fixed;display:none;width:24px;height:24px;border-radius:50%;background:#00000080;` +
          `text-align:center;line-height:24px;pointer-events:none;${font}`;
        document.body.appendChild(n);
        numbers.push(n);
      }
      timer.replaceChildren(clock, fallback, quit);
      timer.style.display = 'flex';
      showLobby();
    },

    onEnd(together: boolean) {
      endAt = 0;
      key = '';
      runIds = [];
      for (const n of numbers.splice(0)) n.remove();
      timer.style.display = 'none';
      fallback.style.display = 'none';
      wake?.release().catch(() => {});
      wake = null;
      say(together ? 'Time is up. You all made it here together.' : 'You left the run');
      showLobby();
    },

    update(dt: number) {
      // Thumbs ride above heads; a joiner's thumb drifts over to gather beside the host's.
      const groups = new Map<string, number>();
      for (const [id, t] of thumbs) {
        const order = id === t.host ? 0 : (groups.get(t.host) ?? 0) + 1;
        if (id !== t.host) groups.set(t.host, order);
        const anchor = headOf(t.host);
        const own = headOf(id);
        if (!anchor || !own) {
          t.el.style.display = 'none';
          continue;
        }
        const side = order % 2 ? -1 : 1;
        const tx = anchor.x - 20 + side * Math.ceil(order / 2) * 30;
        const ty = anchor.y - 44;
        if (!t.placed) Object.assign(t, { x: own.x - 20, y: own.y - 44, placed: true });
        const k = 1 - Math.exp(-3 * dt);
        t.x += (tx - t.x) * k;
        t.y += (ty - t.y) * k;
        t.el.style.display = 'block';
        t.el.style.transform = `translate(${t.x}px,${t.y}px)`;
        t.el.style.left = t.el.style.top = '0';
      }
      // Runner numbers: identifiers, not ranks.
      numbers.forEach((n, i) => {
        const at = runIds[i] ? headOf(runIds[i]) : null;
        n.style.display = at ? 'block' : 'none';
        if (at) n.style.transform = `translate(${at.x - 12}px,${at.y - 34}px)`;
        n.style.left = n.style.top = '0';
      });
      if (!endAt) return;
      const left = Math.max(0, endAt - performance.now());
      const s = Math.ceil(left / 1000);
      clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      // The room ends the run on its own; if that's late, any message makes it finish.
      if (!nudged && performance.now() - endAt > OVERDUE_MS) {
        nudged = true;
        send({ t: 'motion', m: moving });
      }
    },
  };
}

// At the start of a run: a little figure jogging in place with a phone in hand, for a few seconds.
function showHowTo() {
  const card = document.createElement('div');
  card.style.cssText =
    'position:fixed;z-index:5;left:50%;top:50%;transform:translate(-50%,-50%);padding:18px 26px 14px;border-radius:24px;' +
    'background:#fbfaf6e8;pointer-events:none;text-align:center;font:600 15px Quicksand,system-ui,sans-serif;color:#4d3a2a;';
  card.innerHTML = `<svg width="96" height="120" viewBox="0 0 96 120" fill="none" stroke="#4d3a2a" stroke-width="6"
    stroke-linecap="round" stroke-linejoin="round">
    <style>
      .bob { animation: bob .5s ease-in-out infinite alternate; }
      .legA { transform-origin: 48px 70px; animation: leg .5s ease-in-out infinite alternate; }
      .legB { transform-origin: 48px 70px; animation: leg .5s ease-in-out infinite alternate-reverse; }
      @keyframes bob { from { transform: translateY(0) } to { transform: translateY(-5px) } }
      @keyframes leg { from { transform: rotate(-25deg) } to { transform: rotate(25deg) } }
    </style>
    <g class="legA"><path d="M48 70 L44 92 L48 112"/></g>
    <g class="legB"><path d="M48 70 L52 92 L48 112"/></g>
    <g class="bob">
      <circle cx="48" cy="16" r="10"/>
      <path d="M48 28 V70"/>
      <path d="M48 38 L30 52 L40 64"/>
      <path d="M48 38 L64 50 L70 40"/>
      <rect x="64" y="22" width="14" height="22" rx="3" fill="#4d3a2a" stroke-width="3"/>
    </g>
  </svg><div style="margin-top:6px">Move with your phone</div>`;
  document.body.appendChild(card);
  card.animate([{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: 4500 })
    .onfinish = () => card.remove();
}
