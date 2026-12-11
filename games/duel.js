import { burst, sparkle, clamp, rand, TAU } from '../core.js';

// ---------------------------------------------------------------------------
// "DODGE the X" - two players, one screen.
//
// Rebuilt to match the wooshi Paper Party reference: the camera feed is the
// background of the play area, blocky X blocks fly in from the middle of the
// screen and grow as they come at you, and a player dodges by getting their
// body out of the way - a side step, a duck, a lean, anything that moves the
// chest far enough in the last half second. Red player on the left, blue player
// on the right, each with a score badge at the top, a queue row of the X blocks
// still to come along the bottom, and their own countdown.
// ---------------------------------------------------------------------------

const ROUND_SECONDS = 25;   // per player, shown under the queue row
const POINTS = 10;          // a clean dodge
const PRACTICE_EACH = 3;    // slow, unscored items at the start, labelled تجربة
const GO_MS = 900;          // the big GO! before the numerals
const COUNT_MS = 3000;      // 3 - 2 - 1
const TEACH_MS = 15000;     // the card can never trap a child: it moves on alone
const DONE_MS = 2800;       // "برافو" screen before the app result screen
const QUEUE_SHOW = 7;       // X icons in each queue row
const DODGE_WINDOW = 460;   // ms of recent movement that counts as a dodge
const EXIT_HOLD = 1200;     // hands on head this long leaves the game
const COLORS = ['#ff3b3b', '#2f7bff'];
const NAMES = ['اللاعب ١', 'اللاعب ٢'];
const FONT = '"SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';

const g = {
  phase: 'teach',
  phaseAt: 0,
  doneAt: 0,
  scores: [0, 0],
  hazards: [],
  queue: [[], []],
  nextAt: [0, 0],
  practiceLeft: [PRACTICE_EACH, PRACTICE_EACH],
  lanes: [null, null],
  seen: [false, false],
  trail: [[], []],
  flash: [[0, true], [0, true]],
  shake: [0, 0],
  tally: [[0, 0, 0], [0, 0, 0]],
  hint: '',
  hintAt: 0,
  exitHold: 0,
  exits: 0,
  card: null,
  knobs: { approach: 1.8, gap: 0.6, speed: 1 }
};

function knobs(api) {
  return (api.diff && api.diff.duel) || { approach: 1.8, gap: 0.6, speed: 1 };
}

function note(api, text) {
  if (api.now - g.hintAt < 2400) return;
  g.hint = text;
  g.hintAt = api.now;
}

/* ---------------- the teach card ---------------- */
// A real button, because it has to read "فهمت، يلا" and a child taps it with a
// finger. It removes itself the moment the round starts.
function makeCard() {
  if (g.card || typeof document === 'undefined') return;
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'duelGo';
  b.textContent = 'فهمت، يلا';
  b.style.cssText = [
    'position:fixed', 'left:50%', 'transform:translateX(-50%)',
    'bottom:calc(120px + env(safe-area-inset-bottom))', 'z-index:9',
    'min-width:min(78vw,320px)', 'padding:18px 26px', 'border:0', 'border-radius:999px',
    'background:linear-gradient(180deg,#ffd23f,#ff9f45)', 'color:#3a1d00',
    'font:900 22px ' + FONT, 'box-shadow:0 10px 26px rgba(0,0,0,.45)',
    'cursor:pointer', 'touch-action:manipulation'
  ].join(';');
  b.addEventListener('click', () => startRound());
  document.body.appendChild(b);
  g.card = b;
}

function dropCard() {
  if (g.card && g.card.parentNode) g.card.parentNode.removeChild(g.card);
  g.card = null;
}

function startRound() {
  dropCard();
  if (g.phase !== 'teach') return;
  g.phase = 'go';
  g.phaseAt = 0;
}

/* ---------------- players ---------------- */
function chestOf(p) {
  if (!p || !p.visible) return null;
  if (p.shoulder && p.hip) {
    return { x: (p.shoulder.x + p.hip.x) / 2, y: (p.shoulder.y + p.hip.y) / 2 };
  }
  return p.shoulder ? { x: p.shoulder.x, y: p.shoulder.y } : null;
}

function assignLanes(api) {
  const poses = (api.poses || []).filter((p) => p && p.visible && p.hip);
  const mid = api.w / 2;
  const prev = g.lanes || [null, null];
  const dist = (a, b) => (a && b ? Math.hypot(a.hip.x - b.hip.x, a.hip.y - b.hip.y) : Infinity);
  const lanes = [null, null];

  // A lane keeps the body it had a moment ago, so a big side step does not swap
  // the two players over the middle of the screen.
  const left = poses.slice();
  for (let l = 0; l < 2; l++) {
    if (!prev[l]) continue;
    let bi = -1;
    let bd = Infinity;
    left.forEach((p, i) => {
      const d = dist(p, prev[l]);
      if (d < bd) { bd = d; bi = i; }
    });
    if (bi >= 0 && bd < api.w * 0.5) lanes[l] = left.splice(bi, 1)[0];
  }
  for (let l = 0; l < 2; l++) {
    if (lanes[l] || !left.length) continue;
    let idx = left.findIndex((p) => (p.hip.x < mid) === (l === 0));
    if (idx < 0) idx = 0;
    lanes[l] = left.splice(idx, 1)[0];
  }

  if (lanes[0] && lanes[1] && Math.abs(lanes[0].hip.x - lanes[1].hip.x) < api.w * 0.12) {
    note(api, 'كل لاعب في ناحية: واحد شمال وواحد يمين');
  }
  g.lanes = lanes;
  g.seen = [!!lanes[0], !!lanes[1]];
  if (!poses.length) note(api, 'قفوا قدام الكاميرا عشان نشوفكم');
  else if (poses.length === 1) note(api, 'محتاجين لاعب تاني في الناحية التانية');
  return lanes;
}

function remember(lane, now) {
  const c = chestOf(g.lanes[lane]);
  if (!c) return;
  const tr = g.trail[lane];
  tr.push({ t: now, x: c.x, y: c.y });
  const cutoff = now - 1400;
  while (tr.length && tr[0].t < cutoff) tr.shift();
}

// how far the chest travelled in the last DODGE_WINDOW ms
function movedBy(lane, now) {
  const tr = g.trail[lane];
  if (tr.length < 3) return null;
  const last = tr[tr.length - 1];
  let base = tr[0];
  for (const p of tr) if (p.t <= now - DODGE_WINDOW) base = p;
  return Math.hypot(last.x - base.x, last.y - base.y);
}

function dodgeThresh(api) {
  return Math.max(34, api.h * 0.055);
}

/* ---------------- hazards ---------------- */
function interval(api, practice) {
  const k = knobs(api);
  const base = clamp((k.gap || 0.6) * 2600, 800, 2400);
  return base * (practice ? 1.7 : 1);
}

function plan(api, lane, from) {
  const q = g.queue[lane];
  const practice = g.practiceLeft[lane] > 0;
  const at = from + interval(api, practice);
  q.push({ at, practice });
  if (practice) g.practiceLeft[lane] -= 1;
  return at;
}

function fillQueue(api, lane) {
  let last = g.queue[lane].length ? g.queue[lane][g.queue[lane].length - 1].at : api.now;
  while (g.queue[lane].length < QUEUE_SHOW) last = plan(api, lane, last);
  g.nextAt[lane] = g.queue[lane][0].at;
}

function spawn(api, lane, entry) {
  const k = knobs(api);
  const owner = g.lanes[lane];
  const chest = chestOf(owner);
  const aim = chest || { x: api.w * (lane === 0 ? 0.27 : 0.73), y: api.h * 0.56 };
  const dur = (k.approach || 1.8) * 1000 * (entry.practice ? 1.6 : 1) / (k.speed || 1);
  g.tally[lane][0] += 1;
  g.hazards.push({
    lane,
    bornAt: api.now,
    dur,
    aim,
    practice: entry.practice,
    resolved: false,
    dodged: false,
    hit: false
  });
}

function sizeAt(api, t) {
  const base = clamp(api.h * 0.185, 96, 200);
  return base * (0.2 + 0.8 * clamp(t, 0, 1.3));
}

function posAt(api, hz, t) {
  const cx = api.w / 2;
  const cy = api.h * 0.46;
  const p = clamp(t, 0, 1);
  const e = p * p * (3 - 2 * p) * 0.3 + p * 0.7;
  return { x: cx + (hz.aim.x - cx) * e, y: cy + (hz.aim.y - cy) * e };
}

/* ---------------- drawing bits ---------------- */
function stripeBlock(ctx, x, y, size, rot, alpha, tint) {
  const s = size;
  const r = Math.max(4, s * 0.2);
  const border = Math.max(3, s * 0.16);
  ctx.save();
  ctx.globalAlpha = alpha == null ? 1 : alpha;
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  // striped hazard border
  ctx.save();
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(-s / 2, -s / 2, s, s, r) : ctx.rect(-s / 2, -s / 2, s, s);
  ctx.clip();
  ctx.fillStyle = tint || '#f2f6ff';
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.strokeStyle = '#16233f';
  ctx.lineWidth = Math.max(2, s * 0.075);
  for (let i = -s; i < s * 2; i += Math.max(6, s * 0.17)) {
    ctx.beginPath();
    ctx.moveTo(-s / 2 + i, -s / 2);
    ctx.lineTo(-s / 2 + i - s, s / 2);
    ctx.stroke();
  }
  ctx.restore();
  // navy face
  ctx.beginPath();
  const ir = Math.max(2, r * 0.6);
  const ix = -s / 2 + border;
  const iy = -s / 2 + border;
  const is = s - border * 2;
  ctx.roundRect ? ctx.roundRect(ix, iy, is, is, ir) : ctx.rect(ix, iy, is, is);
  const grd = ctx.createLinearGradient(0, -s / 2, 0, s / 2);
  grd.addColorStop(0, '#2a4fa8');
  grd.addColorStop(1, '#16296b');
  ctx.fillStyle = grd;
  ctx.fill();
  // the pink X
  ctx.strokeStyle = '#ff5fa2';
  ctx.lineWidth = Math.max(4, s * 0.15);
  ctx.lineCap = 'round';
  const k = s * 0.23;
  ctx.beginPath();
  ctx.moveTo(-k, -k);
  ctx.lineTo(k, k);
  ctx.moveTo(k, -k);
  ctx.lineTo(-k, k);
  ctx.stroke();
  ctx.restore();
}

function figure(ctx, x, hipY, torso, lean, armOut, color) {
  const shY = hipY - torso;
  const headR = torso * 0.3;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(4, torso * 0.16);
  ctx.lineCap = 'round';
  ctx.translate(x + lean, 0);
  ctx.beginPath();
  ctx.moveTo(0, hipY);
  ctx.lineTo(0, shY);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, shY - headR * 1.15, headR, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, shY + torso * 0.12);
  ctx.lineTo(-torso * armOut, shY + torso * 0.5);
  ctx.moveTo(0, shY + torso * 0.12);
  ctx.lineTo(torso * armOut, shY + torso * 0.5);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, hipY);
  ctx.lineTo(-torso * 0.26, hipY + torso * 0.62);
  ctx.moveTo(0, hipY);
  ctx.lineTo(torso * 0.26, hipY + torso * 0.62);
  ctx.stroke();
  ctx.restore();
}

/* ---------------- module ---------------- */
export default {
  id: 'duel',
  name: 'تحدي الاتنين',
  emoji: '❌',
  color: '#ff3b3b',
  needs: 'pose',
  // The app clock is the backstop: teach + go + countdown + a 25s round + the
  // bravo card is about 34s, so the round always ends by 38s even if tracking
  // never resolves and the game's own timers never get their cue.
  duration: 38,
  scored: false,
  instruction: '',
  hint: 'لاعبين على الشاشة: واحد شمال وواحد يمين',

  init(api) {
    g.phase = 'teach';
    g.phaseAt = 0;
    g.doneAt = 0;
    g.scores = [0, 0];
    g.hazards = [];
    g.queue = [[], []];
    g.nextAt = [0, 0];
    g.practiceLeft = [PRACTICE_EACH, PRACTICE_EACH];
    g.lanes = [null, null];
    g.seen = [false, false];
    g.trail = [[], []];
    g.flash = [[0, true], [0, true]];
    g.shake = [0, 0];
    g.tally = [[0, 0, 0], [0, 0, 0]];
    g.hint = '';
    g.hintAt = 0;
    g.exitHold = 0;
    g.exits = 0;
    g.knobs = knobs(api);
    if (api.setTools) api.setTools(null);
    makeCard();
  },

  debug(api) {
    const playing = g.phase === 'play';
    return {
      phase: g.phase,
      scores: g.scores.slice(),
      tally: g.tally.map((t) => t.slice()),
      hazards: g.hazards.length,
      queue: [g.queue[0].length, g.queue[1].length],
      practiceLeft: g.practiceLeft.slice(),
      owners: [!!g.lanes[0], !!g.lanes[1]],
      seen: g.seen.slice(),
      timeLeft: Math.max(0, ROUND_SECONDS - (playing ? (api.now - g.playAt) / 1000 : 0)),
      roundSeconds: ROUND_SECONDS,
      dodgeThresh: dodgeThresh(api),
      card: !!g.card,
      exits: g.exits,
      exitHold: Math.round(g.exitHold),
      hint: g.hint,
      knobs: g.knobs
    };
  },

  update(dt, api) {
    g.knobs = knobs(api);
    g.phaseAt += dt * 1000;
    for (let l = 0; l < 2; l++) {
      if (g.flash[l][0] > 0) g.flash[l][0] = Math.max(0, g.flash[l][0] - dt * 1.6);
      if (g.shake[l] > 0) g.shake[l] = Math.max(0, g.shake[l] - dt * 2.2);
    }

    const lanes = assignLanes(api);
    for (let l = 0; l < 2; l++) remember(l, api.now);

    // hands on head leaves the game, like the reference
    let holding = false;
    for (const p of (api.poses || [])) {
      if (!p || !p.visible || !p.points || p.points.length < 25 || !p.nose) continue;
      const lw = p.points[15];
      const rw = p.points[16];
      if (lw && rw && lw.y < p.nose.y - 4 && rw.y < p.nose.y - 4) holding = true;
    }
    g.exitHold = holding ? g.exitHold + dt * 1000 : Math.max(0, g.exitHold - dt * 2200);
    if (g.exitHold >= EXIT_HOLD) {
      g.exitHold = 0;
      g.exits += 1;
      dropCard();
      if (api.menu) api.menu();
      return;
    }

    if (g.phase === 'teach') {
      if (g.phaseAt > TEACH_MS) startRound();
      return;
    }
    if (g.phase === 'go') {
      if (g.phaseAt >= GO_MS) {
        g.phase = 'count';
        g.phaseAt = 0;
        for (let l = 0; l < 2; l++) { g.queue[l] = []; fillQueue(api, l); }
        api.boop && api.boop(520);
      }
      return;
    }
    if (g.phase === 'count') {
      if (g.phaseAt >= COUNT_MS) {
        g.phase = 'play';
        g.phaseAt = 0;
        g.playAt = api.now;
        for (let l = 0; l < 2; l++) { g.queue[l] = []; fillQueue(api, l); }
        api.success && api.success();
      }
      return;
    }
    if (g.phase === 'done') {
      if (api.now - g.doneAt > DONE_MS) api.end();
      return;
    }

    // ---- play ----
    for (let l = 0; l < 2; l++) {
      if (!g.queue[l].length) fillQueue(api, l);
      while (g.queue[l].length && g.queue[l][0].at <= api.now) {
        spawn(api, l, g.queue[l].shift());
      }
      fillQueue(api, l);
    }

    for (let i = g.hazards.length - 1; i >= 0; i--) {
      const hz = g.hazards[i];
      const t = (api.now - hz.bornAt) / hz.dur;
      if (!hz.resolved && t >= 1) {
        hz.resolved = true;
        const owner = g.lanes[hz.lane];
        const moved = movedBy(hz.lane, api.now);
        const thresh = dodgeThresh(api);
        if (!owner || moved === null) {
          hz.dodged = true; // nobody there to judge: nothing won, nothing lost
        } else if (moved >= thresh) {
          hz.dodged = true;
          g.tally[hz.lane][1] += 1;
          if (!hz.practice) {
            g.scores[hz.lane] += POINTS;
            api.tone && api.tone(560 + Math.min(600, g.scores[hz.lane] * 2), 0.11, 'triangle', 0.18, 1.3);
          }
          g.flash[hz.lane] = [1, true];
          sparkle(hz.aim.x, hz.aim.y, { count: hz.practice ? 5 : 9 });
        } else {
          hz.hit = true;
          g.tally[hz.lane][2] += 1;
          g.flash[hz.lane] = [1, false];
          g.shake[hz.lane] = 1;
          if (!hz.practice) api.fail && api.fail();
        }
      }
      if (t > 1.18) g.hazards.splice(i, 1);
    }

    if (api.now - g.playAt >= ROUND_SECONDS * 1000) {
      g.phase = 'done';
      g.doneAt = api.now;
      dropCard();
      burst(api.w / 2, api.h * 0.42, { count: 34, power: 1.5 });
      api.success && api.success();
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const F = FONT;

    // ---- the live camera feed, tinted blue like the reference ----
    ctx.fillStyle = 'rgba(58,124,255,.30)';
    ctx.fillRect(0, 0, w, h);
    const glow = ctx.createRadialGradient(w / 2, h * 0.42, h * 0.05, w / 2, h * 0.5, h * 0.75);
    glow.addColorStop(0, 'rgba(160,205,255,.16)');
    glow.addColorStop(1, 'rgba(12,32,90,.42)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    if (g.phase === 'teach') {
      this.drawTeach(ctx, api);
      return;
    }

    // ---- hazards ----
    for (const hz of g.hazards) {
      const t = (api.now - hz.bornAt) / hz.dur;
      const p = posAt(api, hz, t);
      const size = sizeAt(api, t);
      const rot = (hz.lane === 0 ? -1 : 1) * 0.12 * (1 - clamp(t, 0, 1));
      const alpha = t > 1 ? clamp(1 - (t - 1) / 0.18, 0, 1) : 1;
      const sh = g.shake[hz.lane] * 8 * Math.sin(api.now / 26);
      stripeBlock(ctx, p.x + sh, p.y, size, rot, alpha, COLORS[hz.lane]);
      if (hz.practice && t < 1) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(255,210,63,.95)';
        ctx.font = '900 ' + Math.round(clamp(size * 0.19, 11, 18)) + 'px ' + F;
        ctx.textAlign = 'center';
        ctx.fillText('تجربة', p.x + sh, p.y - size * 0.62);
        ctx.restore();
      }
      if (t >= 1) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = hz.dodged ? 'rgba(57,224,176,.95)' : 'rgba(255,90,120,.95)';
        ctx.lineWidth = 6;
        const rr = size * (0.6 + (t - 1) * 2.2);
        ctx.beginPath();
        ctx.arc(p.x, p.y, rr, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }
    }

    // ---- score badges + logo, top centre ----
    const by = Math.max(52, h * 0.082);
    for (let l = 0; l < 2; l++) {
      const cx = w * (l === 0 ? 0.315 : 0.685);
      const bw = Math.min(w * 0.24, 128);
      const bh = Math.max(48, h * 0.062);
      const hit = g.flash[l][0];
      ctx.save();
      ctx.shadowColor = COLORS[l];
      ctx.shadowBlur = 16 + hit * 22;
      ctx.fillStyle = COLORS[l];
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(cx - bw / 2, by - bh / 2, bw, bh, bh * 0.34)
        : ctx.rect(cx - bw / 2, by - bh / 2, bw, bh);
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 ' + Math.round(bh * 0.62) + 'px ' + F;
      ctx.fillText(String(g.scores[l]), cx, by + 2);
      ctx.restore();
    }
    // logo chip between the badges
    ctx.save();
    const lw = Math.min(w * 0.15, 78);
    ctx.fillStyle = 'rgba(255,255,255,.94)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(w / 2 - lw / 2, by - lw * 0.34, lw, lw * 0.68, lw * 0.2)
      : ctx.rect(w / 2 - lw / 2, by - lw * 0.34, lw, lw * 0.68);
    ctx.fill();
    ctx.fillStyle = '#1b2a5e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 ' + Math.round(lw * 0.34) + 'px ' + F;
    ctx.fillText('حركة', w / 2, by + 1);
    ctx.restore();

    // round bar under the badges
    const played = g.phase === 'play' ? clamp((api.now - g.playAt) / (ROUND_SECONDS * 1000), 0, 1) : 0;
    const barW = w * 0.86;
    const barX = (w - barW) / 2;
    const barY = by + Math.max(30, h * 0.042);
    ctx.save();
    ctx.fillStyle = 'rgba(9,18,48,.5)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(barX, barY, barW, 9, 5) : ctx.rect(barX, barY, barW, 9);
    ctx.fill();
    const grd = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grd.addColorStop(0, '#ff3b3b');
    grd.addColorStop(1, '#2f7bff');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(barX, barY, Math.max(0, barW * (1 - played)), 9, 5)
      : ctx.rect(barX, barY, barW * (1 - played), 9);
    ctx.fill();
    ctx.restore();

    // ---- queue rows + per-player countdown, along the bottom ----
    const qy = h * 0.79;
    const icon = Math.max(14, Math.min(26, w * 0.055));
    for (let l = 0; l < 2; l++) {
      const q = g.queue[l];
      const step = icon * 1.26;
      for (let i = 0; i < Math.min(QUEUE_SHOW, q.length); i++) {
        const x = l === 0 ? w * 0.035 + icon / 2 + i * step : w * 0.965 - icon / 2 - i * step;
        const dim = q[i].practice ? 0.62 : 1;
        stripeBlock(ctx, x, qy, icon, 0, dim, COLORS[l]);
      }
      // countdown number
      const secs = g.phase === 'play'
        ? Math.max(0, Math.ceil(ROUND_SECONDS - (api.now - g.playAt) / 1000))
        : ROUND_SECONDS;
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 ' + Math.round(Math.max(26, h * 0.045)) + 'px ' + F;
      ctx.fillStyle = COLORS[l];
      ctx.shadowColor = 'rgba(0,0,0,.5)';
      ctx.shadowBlur = 8;
      ctx.fillText(String(secs), w * (l === 0 ? 0.17 : 0.83), qy + icon * 1.75);
      ctx.restore();
      // the label that says what to do with the incoming X
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 ' + Math.round(Math.max(11, Math.min(15, w * 0.033))) + 'px ' + F;
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.fillText('ابعد جسمك عن الإكس', w * (l === 0 ? 0.24 : 0.76), qy - icon * 1.15);
      ctx.restore();
      if (!g.seen[l]) {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '800 12px ' + F;
        ctx.fillStyle = 'rgba(255,210,63,.95)';
        ctx.fillText('محتاجين لاعب هنا', w * (l === 0 ? 0.17 : 0.83), qy + icon * 2.9);
        ctx.restore();
      }
    }

    // ---- players' own body markers, so they can see who is who ----
    for (let l = 0; l < 2; l++) {
      const pose = g.lanes[l];
      const c = chestOf(pose);
      if (!c) continue;
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = COLORS[l];
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 16, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // ---- hands-on-head exit chip, under the round bar on the left ----
    ctx.save();
    const chipW = Math.min(w * 0.44, 180);
    const chipH = 32;
    const chipY = barY + 16;
    ctx.fillStyle = 'rgba(9,18,48,.55)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(10, chipY, chipW, chipH, 11) : ctx.rect(10, chipY, chipW, chipH);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(28, chipY + chipH / 2, 8, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(20, chipY + chipH / 2 - 8);
    ctx.lineTo(20, chipY + chipH / 2 - 13);
    ctx.moveTo(36, chipY + chipH / 2 - 8);
    ctx.lineTo(36, chipY + chipH / 2 - 13);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.92)';
    ctx.font = '800 12px ' + F;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('إيدك على دماغك تخرج', 10 + chipW - 10, chipY + chipH / 2 + 1);
    if (g.exitHold > 0) {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(28, chipY + chipH / 2, 11, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(g.exitHold / EXIT_HOLD, 0, 1));
      ctx.stroke();
    }
    ctx.restore();

    // ---- flashes ----
    for (let l = 0; l < 2; l++) {
      const f = g.flash[l][0];
      if (f <= 0) continue;
      ctx.fillStyle = g.flash[l][1]
        ? 'rgba(57,224,176,' + (f * 0.22) + ')'
        : 'rgba(255,70,110,' + (f * 0.26) + ')';
      ctx.fillRect(l === 0 ? 0 : w / 2, 0, w / 2, h);
    }

    // ---- note ----
    if (g.hint && api.now - g.hintAt < 2600) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 17px ' + F;
      const tw = ctx.measureText(g.hint).width;
      ctx.fillStyle = 'rgba(9,18,48,.86)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(w / 2 - (tw + 34) / 2, h * 0.63, tw + 34, 42, 21)
        : ctx.rect(w / 2 - (tw + 34) / 2, h * 0.63, tw + 34, 42);
      ctx.fill();
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(g.hint, w / 2, h * 0.63 + 22);
      ctx.restore();
    }

    // ---- GO! and the numerals ----
    if (g.phase === 'go' || g.phase === 'count') {
      const k = g.phase === 'go'
        ? 1
        : Math.max(1, 3 - Math.floor(g.phaseAt / 1000));
      const frac = g.phase === 'go'
        ? clamp(g.phaseAt / GO_MS, 0, 1)
        : (g.phaseAt % 1000) / 1000;
      const scale = 1 + 0.35 * Math.sin(Math.PI * clamp(frac, 0, 1));
      ctx.save();
      ctx.translate(w / 2, h * 0.44);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 ' + Math.round(Math.min(w * 0.3, 150)) + 'px ' + F;
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(9,18,48,.75)';
      ctx.strokeText(String(k), 0, 0);
      ctx.fillStyle = g.phase === 'go' ? '#ff3b3b' : '#fff8ec';
      ctx.fillText(String(k), 0, 0);
      ctx.restore();
      if (g.phase === 'count') {
        ctx.save();
        ctx.textAlign = 'center';
        ctx.font = '800 20px ' + F;
        ctx.fillStyle = 'rgba(255,255,255,.95)';
        ctx.fillText('استعد… ابعد جسمك عن الإكس', w / 2, h * 0.62);
        ctx.restore();
      }
    }

    // ---- done: good job ----
    if (g.phase === 'done') {
      const a = g.scores[0];
      const b = g.scores[1];
      const win = a === b ? -1 : (a > b ? 0 : 1);
      ctx.save();
      ctx.fillStyle = 'rgba(9,18,48,.9)';
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(w * 0.07, h * 0.3, w * 0.86, h * 0.34, 26)
        : ctx.rect(w * 0.07, h * 0.3, w * 0.86, h * 0.34);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffd23f';
      ctx.font = '900 ' + Math.round(Math.min(w * 0.1, 40)) + 'px ' + F;
      ctx.fillText('برافو!', w / 2, h * 0.37);
      ctx.font = '900 ' + Math.round(Math.min(w * 0.09, 34)) + 'px ' + F;
      ctx.fillStyle = COLORS[0];
      ctx.fillText(NAMES[0] + ': ' + a, w / 2, h * 0.46);
      ctx.fillStyle = COLORS[1];
      ctx.fillText(NAMES[1] + ': ' + b, w / 2, h * 0.53);
      ctx.fillStyle = '#fff8ec';
      ctx.font = '800 ' + Math.round(Math.min(w * 0.06, 24)) + 'px ' + F;
      ctx.fillText(win < 0 ? 'تعادل!' : NAMES[win] + ' كسب!', w / 2, h * 0.6);
      ctx.restore();
    }
  },

  drawTeach(ctx, api) {
    const w = api.w;
    const h = api.h;
    const F = FONT;
    ctx.save();
    ctx.fillStyle = 'rgba(9,18,48,.82)';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.085, 34)) + 'px ' + F;
    ctx.fillText('إزاي تلعب', w / 2, h * 0.1);

    // the illustration: an X flying in, the child stepping aside
    const cyc = (api.now % 2400) / 2400;
    const fly = clamp(cyc / 0.75, 0, 1);
    const ix = w * 0.82 - (w * 0.82 - w * 0.52) * fly;
    const iy = h * 0.34;
    const figX = w * 0.34;
    const side = fly > 0.62 ? (fly - 0.62) / 0.38 : 0;
    figure(ctx, figX - side * w * 0.12, h * 0.44, h * 0.13, 0, 0.5 + side * 0.5, '#fff8ec');
    stripeBlock(ctx, ix, iy, Math.min(w * 0.26, 110) * (0.5 + fly * 0.5), -0.1, 1);
    // the arrow that says "get out of the way"
    ctx.strokeStyle = 'rgba(57,224,176,.95)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(figX - w * 0.02, h * 0.42);
    ctx.lineTo(figX - w * 0.16, h * 0.42);
    ctx.moveTo(figX - w * 0.12, h * 0.39);
    ctx.lineTo(figX - w * 0.16, h * 0.42);
    ctx.lineTo(figX - w * 0.12, h * 0.45);
    ctx.stroke();

    ctx.fillStyle = '#fff8ec';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.058, 22)) + 'px ' + F;
    ctx.fillText('الإكس جاي عليك', w / 2, h * 0.56);
    ctx.font = '800 ' + Math.round(Math.min(w * 0.048, 18)) + 'px ' + F;
    ctx.fillStyle = 'rgba(255,248,236,.92)';
    ctx.fillText('ابعد جسمك على الجنب أو انزل', w / 2, h * 0.62);
    ctx.fillText('أي حركة بعيدة عن الإكس = نقطة', w / 2, h * 0.665);
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('كل واحد بيجيب نقط في ناحيته', w / 2, h * 0.72);
    ctx.restore();
  },

  cleanup() {
    dropCard();
    g.hazards = [];
    g.queue = [[], []];
    g.trail = [[], []];
  },

  result(score, api) {
    const a = g.scores[0];
    const b = g.scores[1];
    const win = a === b ? -1 : (a > b ? 0 : 1);
    const best = Math.max(a, b);
    const stars = best >= 14 ? 3 : best >= 8 ? 2 : 1;
    return {
      stars,
      coins: Math.round(best * 1.5),
      title: win < 0 ? 'تعادل!' : NAMES[win] + ' كسب!',
      big: a + ' - ' + b,
      unit: 'النتيجة',
      lines: [
        { label: 'كوين', value: String(Math.round(best * 1.5)) },
        { label: 'أحسن نتيجة', value: String(best) }
      ]
    };
  }
};
