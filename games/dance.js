import { sparkle, clamp, TAU } from '../core.js';

// ---------------------------------------------------------------------------
// AUDIO
// One place names the source. 'generated' plays a rhythm built with Web Audio
// in code (no recording, nothing to license). Set AUDIO_SRC to 'file' and name
// an mp3 in the repo in AUDIO_FILE to swap the music in: the moves are timed
// against TEMPO and the difficulty window, not against the audio, so nothing
// else changes as long as the track matches the tempo.
// ---------------------------------------------------------------------------
const AUDIO_SRC = 'generated';
const AUDIO_FILE = '';       // e.g. 'dance.mp3'
const TEMPO = 112;           // BPM, the single tempo constant
const BEAT_MS = 60000 / TEMPO;

const MOVES_PER_ROUND = 12;
const HOLD_MS = 600;         // the pose has to be held this long to count
const JUDGE_FROM = 0.35;     // only the last part of the window is judged
const COUNTDOWN_MS = 3000;

const MOVES = [
  { id: 'rightUp', label: 'إيدك اليمين فوق' },
  { id: 'leftUp', label: 'إيدك الشمال فوق' },
  { id: 'bothUp', label: 'الإيدين فوق' },
  { id: 'handsHead', label: 'إيديك على دماغك' },
  { id: 'handsHips', label: 'إيديك على وسطك' },
  { id: 'crouch', label: 'اتخبى تحت' },
  { id: 'jump', label: 'انط لفوق' },
  { id: 'leanLeft', label: 'ميّل شمال' },
  { id: 'leanRight', label: 'ميّل يمين' }
];

// Every move is a whole-body pose: arms, torso lean, hips, knees, head.
// Angles are degrees where 0 is hanging down, 90 is out to the side and 180 is
// straight up. squat/rise move the hips, lean rotates the whole body.
const POSES = {
  idle: { armR: 18, armL: 18, elbowR: 8, elbowL: 8, lean: 0, squat: 0.06, rise: 0, head: 0, hipX: 0, spread: 0.06 },
  rightUp: { armR: 168, armL: 20, elbowR: -8, elbowL: 12, lean: -6, squat: 0.1, rise: 0.05, head: 5, hipX: 0.05, spread: 0.1 },
  leftUp: { armR: 20, armL: 168, elbowR: 12, elbowL: -8, lean: 6, squat: 0.1, rise: 0.05, head: -5, hipX: -0.05, spread: 0.1 },
  bothUp: { armR: 172, armL: 172, elbowR: -6, elbowL: -6, lean: 0, squat: 0.18, rise: 0.16, head: -6, hipX: 0, spread: 0.2 },
  handsHead: { armR: 148, armL: 148, elbowR: 62, elbowL: -62, lean: 0, squat: 0.22, rise: 0, head: 6, hipX: 0, spread: 0.14 },
  handsHips: { armR: 52, armL: 52, elbowR: 74, elbowL: -74, lean: 0, squat: 0.3, rise: 0, head: 3, hipX: 0, spread: 0.24 },
  crouch: { armR: 34, armL: 34, elbowR: 30, elbowL: -30, lean: 12, squat: 1, rise: 0, head: 10, hipX: 0, spread: 0.34 },
  jump: { armR: 176, armL: 176, elbowR: -10, elbowL: -10, lean: -4, squat: 0.05, rise: 1, head: -8, hipX: 0, spread: 0.26 },
  leanLeft: { armR: 128, armL: 12, elbowR: 18, elbowL: 8, lean: -24, squat: 0.2, rise: 0, head: -8, hipX: -0.16, spread: 0.18 },
  leanRight: { armR: 12, armL: 128, elbowR: 8, elbowL: 18, lean: 24, squat: 0.2, rise: 0, head: 8, hipX: 0.16, spread: 0.18 }
};

const g = {
  queue: [],
  index: 0,
  move: null,
  phase: 'ready',      // ready | count | move | done
  phaseAt: 0,
  window: 6000,
  held: 0,
  matched: 0,
  missed: 0,
  score: 0,
  muted: false,
  beat: -1,
  beatStart: 0,
  flash: 0,
  flashOk: true,
  hint: '',
  hintAt: 0,
  cur: { ...POSES.idle },
  target: { ...POSES.idle },
  doneAt: 0,
  tolerance: 1,
  seenBody: false,
  audioEl: null
};

function knobs(api) {
  return (api.diff && api.diff.dance) || { tolerance: 1, windowMs: 5000 };
}

function tol(api) { return knobs(api).tolerance || 1; }

/* ---------------- pose tests ---------------- */
function pts(pose) {
  return (pose && pose.points && pose.points.length > 24) ? pose.points : null;
}

function torsoOf(pose) {
  const p = pts(pose);
  if (!p) return 0;
  return Math.max(24, Math.abs(((p[23].y + p[24].y) / 2) - ((p[11].y + p[12].y) / 2)));
}

const MATCH = {
  rightUp: (p, pose, k) => p[16].y < p[12].y - 12 * k && p[15].y > p[11].y,
  leftUp: (p, pose, k) => p[15].y < p[11].y - 12 * k && p[16].y > p[12].y,
  bothUp: (p, pose, k) => p[15].y < p[11].y - 12 * k && p[16].y < p[12].y - 12 * k,
  handsHead: (p, pose, k) => {
    const t = torsoOf(pose);
    return Math.hypot(p[15].x - p[0].x, p[15].y - p[0].y) < t * 0.85 * k
      && Math.hypot(p[16].x - p[0].x, p[16].y - p[0].y) < t * 0.85 * k;
  },
  handsHips: (p, pose, k) => {
    const t = torsoOf(pose);
    return Math.hypot(p[15].x - p[23].x, p[15].y - p[23].y) < t * 0.9 * k
      && Math.hypot(p[16].x - p[24].x, p[16].y - p[24].y) < t * 0.9 * k;
  },
  crouch: (p, pose, k) => (pose.duckAmt || 0) > 0.07 * k,
  jump: (p, pose, k) => (pose.jumpAmt || 0) > 0.11 * k,
  leanLeft: (p, pose, k) => {
    const t = torsoOf(pose);
    return ((p[11].x + p[12].x) / 2) < ((p[23].x + p[24].x) / 2) - t * 0.16 * k;
  },
  leanRight: (p, pose, k) => {
    const t = torsoOf(pose);
    return ((p[11].x + p[12].x) / 2) > ((p[23].x + p[24].x) / 2) + t * 0.16 * k;
  }
};

function matches(pose, move, api) {
  const p = pts(pose);
  if (!p || !move) return false;
  const fn = MATCH[move.id];
  return fn ? !!fn(p, pose, tol(api)) : false;
}

/* ---------------- audio ---------------- */
function startAudio() {
  if (AUDIO_SRC === 'file' && AUDIO_FILE) {
    try {
      g.audioEl = new Audio(AUDIO_FILE);
      g.audioEl.loop = true;
      g.audioEl.volume = 0.5;
      g.audioEl.muted = g.muted;
      g.audioEl.play().catch(() => {});
    } catch (e) { g.audioEl = null; }
  }
}

function stopAudio() {
  if (g.audioEl) { try { g.audioEl.pause(); } catch (e) {} g.audioEl = null; }
}

function playBeat(api, index) {
  if (g.muted) return;
  const inBar = index % 4;
  if (inBar === 0 || inBar === 2) api.tone(92, 0.16, 'sine', 0.34, 0.55);
  if (inBar === 1 || inBar === 3) api.tone(2300, 0.045, 'square', 0.07, 1.0);
  if (inBar === 0) api.tone(196, 0.22, 'triangle', 0.12, 1.0);
}

function tools(api) {
  return [{
    id: 'mute',
    emoji: g.muted ? '🔇' : '🔊',
    label: 'الصوت',
    active: g.muted,
    onTap: () => {
      g.muted = !g.muted;
      if (g.audioEl) g.audioEl.muted = g.muted;
      api.setTools(tools(api));
      api.boop(g.muted ? 300 : 520);
    }
  }];
}

/* ---------------- round flow ---------------- */
function pickQueue() {
  const pool = MOVES.slice();
  const out = [];
  for (let i = 0; i < MOVES_PER_ROUND; i++) {
    if (!pool.length) pool.push(...MOVES);
    out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return out;
}

function setPhase(p, api) {
  g.phase = p;
  g.phaseAt = api.now;
}

function startMove(api) {
  g.move = g.queue[g.index];
  g.window = knobs(api).windowMs || 5000;
  g.held = 0;
  g.target = POSES[g.move.id] || POSES.idle;
  setPhase('move', api);
}

function nextMove(api) {
  g.index++;
  if (g.index >= g.queue.length) { finish(api); return; }
  startMove(api);
}

function finish(api) {
  setPhase('done', api);
  g.doneAt = api.now;
  g.move = null;
  g.target = POSES.idle;
  const total = Math.max(1, g.queue.length);
  g.score = Math.round((g.matched / total) * 100);
  api.setScore(g.score);
  if (g.matched >= total * 0.7) api.success(); else api.boop(320);
  stopAudio();
}

/* ---------------- avatar ---------------- */
function ease(a, b, t) { return a + (b - a) * t; }

function easePose(api, dt) {
  const k = Math.min(1, dt * 7);
  for (const key of Object.keys(POSES.idle)) {
    const target = g.target[key] != null ? g.target[key] : POSES.idle[key];
    g.cur[key] = ease(g.cur[key], target, k);
  }
}

function limb(ctx, x, y, angle, len, sgn, width, color) {
  const r = (angle * Math.PI) / 180;
  const x2 = x + sgn * Math.sin(r) * len;
  const y2 = y + Math.cos(r) * len;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  return { x: x2, y: y2 };
}

function drawFigure(ctx, api, t) {
  const w = api.w;
  const h = api.h;
  const s = Math.min(w, h) * 0.105;
  const idle = Math.sin(t * 2.1);
  const idle2 = Math.sin(t * 1.3 + 1);
  const p = g.cur;
  const lean = (p.lean || 0) + idle * 2.2;
  const squat = p.squat || 0;
  const rise = p.rise || 0;
  const bob = idle2 * 0.04 + (p.head || 0) * 0.004;
  const hipX = api.w / 2 + (p.hipX || 0) * s;
  const hipY = h * 0.3 + s * 0.5 + squat * s * 0.72 - rise * s * 0.62;

  const skin = '#ffd9b3';
  const suit = '#39b6ff';
  const pants = '#2b2b6b';
  const shoe = '#ff9f45';

  ctx.save();
  ctx.translate(hipX, hipY);
  ctx.rotate((lean * Math.PI) / 180);

  // legs: hips -> knees -> feet, knees bend with the squat
  const thigh = s * 0.62;
  const shin = s * 0.62;
  for (const side of [-1, 1]) {
    const hx = side * s * (0.2 + (p.spread || 0) * 0.12);
    // knees splay out to the side as the child squats, feet stay under the body
    const thighAngle = side * (6 + (p.spread || 0) * 30 + squat * 32);
    const knee = limb(ctx, hx, 0, thighAngle, thigh, 1, s * 0.26, pants);
    const shinAngle = side * (4 + (p.spread || 0) * 20);
    const foot = limb(ctx, knee.x, knee.y, shinAngle, shin, 1, s * 0.22, pants);
    ctx.fillStyle = shoe;
    ctx.beginPath();
    ctx.ellipse(foot.x + side * s * 0.06, foot.y + s * 0.05, s * 0.16, s * 0.09, 0, 0, TAU);
    ctx.fill();
  }

  // torso
  const shoulderY = -s * 1.12;
  ctx.fillStyle = suit;
  api.roundRect(ctx, -s * 0.34, shoulderY, s * 0.68, s * 1.2, s * 0.24);
  ctx.fill();

  // head
  const headY = shoulderY - s * 0.5 + bob * s;
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, headY, s * 0.4, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#170b33';
  ctx.beginPath();
  ctx.arc(-s * 0.13, headY - s * 0.05, s * 0.055, 0, TAU);
  ctx.arc(s * 0.13, headY - s * 0.05, s * 0.055, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#170b33';
  ctx.lineWidth = s * 0.045;
  ctx.beginPath();
  ctx.arc(0, headY + s * 0.06, s * 0.14, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();

  // arms: shoulder -> elbow -> hand, big enough to read at phone size
  const upper = s * 0.52;
  const fore = s * 0.52;
  for (const side of [-1, 1]) {
    const sx = side * s * 0.34;
    const armAngle = side > 0 ? p.armR : p.armL;
    const elbowAngle = side > 0 ? p.elbowR : p.elbowL;
    const elbow = limb(ctx, sx, shoulderY + s * 0.12, armAngle, upper, side, s * 0.2, skin);
    const hand = limb(ctx, elbow.x, elbow.y, armAngle + elbowAngle, fore, side, s * 0.18, skin);
    ctx.fillStyle = shoe;
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, s * 0.13, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export default {
  id: 'dance',
  name: 'اترقص زي الأفاتار',
  emoji: '🕺',
  color: '#ffd23f',
  needs: 'pose',
  duration: 0,
  scored: true,
  hint: 'ابعد خطوة عشان نشوف جسمك، وقلّد الأفاتار',
  instruction: 'بص على الأفاتار واعمل نفس الحركة. خد وقتك، وعندك عدّاد لكل حركة',
  tools: (api) => tools(api),

  init(api) {
    g.queue = pickQueue();
    g.index = 0;
    g.matched = 0;
    g.missed = 0;
    g.score = 0;
    g.flash = 0;
    g.beat = -1;
    g.beatStart = 0;
    g.hint = '';
    g.hintAt = 0;
    g.doneAt = 0;
    g.move = null;
    g.cur = { ...POSES.idle };
    g.target = { ...POSES.idle };
    g.tolerance = tol(api);
    g.window = knobs(api).windowMs || 5000;
    g.seenBody = false;
    setPhase('ready', api);
    startAudio();
  },

  debug(api) {
    return {
      phase: g.phase,
      index: g.index,
      total: g.queue.length,
      move: g.move ? g.move.id : null,
      matched: g.matched,
      missed: g.missed,
      score: g.score,
      windowMs: g.window,
      remainingMs: g.phase === 'move' ? Math.max(0, Math.round(g.window - (api.now - g.phaseAt))) : null,
      heldMs: Math.round(g.held),
      tolerance: g.tolerance,
      muted: g.muted,
      beat: g.beat,
      audio: AUDIO_SRC,
      tempo: TEMPO,
      roundMs: g.queue.length * (knobs(api).windowMs || 5000) + COUNTDOWN_MS,
      body: !!(api.pose && api.pose.visible)
    };
  },

  update(dt, api) {
    g.tolerance = tol(api);
    easePose(api, dt);
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 2);

    const pose = api.pose;
    const seen = !!(pose && pose.visible);
    g.seenBody = seen;

    // the beat runs once the dancing starts, on the same grid either way
    if (g.phase === 'move' || g.phase === 'done') {
      const beat = Math.floor((api.now - g.beatStart) / BEAT_MS);
      if (beat !== g.beat) { g.beat = beat; playBeat(api, beat); }
    }

    if (g.phase === 'ready') {
      if (seen) {
        setPhase('count', api);
        api.pop(520);
      }
      return;
    }

    if (g.phase === 'count') {
      const left = COUNTDOWN_MS - (api.now - g.phaseAt);
      if (left <= 0) {
        g.beatStart = api.now;
        g.beat = -1;
        startMove(api);
      }
      return;
    }

    if (g.phase === 'done') {
      if (g.doneAt && api.now - g.doneAt > 2600) { g.doneAt = 0; api.end(); }
      return;
    }

    // phase === 'move'
    if (!seen) {
      // body lost: hold the clock rather than punishing the child
      g.phaseAt += dt * 1000;
      g.hint = 'قف قدام الكاميرا عشان نكمّل';
      g.hintAt = api.now;
      return;
    }

    const elapsed = api.now - g.phaseAt;
    const judged = elapsed > g.window * JUDGE_FROM;
    const ok = judged && matches(pose, g.move, api);
    if (ok) g.held += dt * 1000;
    else g.held = Math.max(0, g.held - dt * 500);

    if (g.held >= HOLD_MS) {
      g.matched++;
      g.flash = 1;
      g.flashOk = true;
      sparkle(api.w / 2, api.h * 0.3, { count: 10 });
      api.tone(660, 0.12, 'triangle', 0.2, 1.4);
      api.setScore(Math.round((g.matched / Math.max(1, g.queue.length)) * 100));
      nextMove(api);
      return;
    }

    if (elapsed > g.window) {
      g.missed++;
      g.flash = 1;
      g.flashOk = false;
      g.hint = 'جرّب الحركة اللي بعدها';
      g.hintAt = api.now;
      api.fail();
      nextMove(api);
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const t = api.now / 1000;

    const vig = ctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(23,11,51,.5)');
    vig.addColorStop(1, 'rgba(23,11,51,.82)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.globalAlpha = 0.3;
    const glow = ctx.createRadialGradient(w / 2, h * 0.3, 10, w / 2, h * 0.3, Math.min(w, h) * 0.55);
    glow.addColorStop(0, '#ffd23f');
    glow.addColorStop(1, 'rgba(255,210,63,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h * 0.6);
    ctx.restore();

    const center = (text, y, size, color) => {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${size}px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif`;
      ctx.fillStyle = color || '#fff8ec';
      ctx.fillText(text, w / 2, y);
      ctx.restore();
    };

    if (g.phase === 'done') {
      center(String(g.score), h * 0.36, 64);
      center('من ١٠٠', h * 0.44, 22, '#ffd23f');
      return;
    }

    // the avatar holds the pose the child has to copy
    drawFigure(ctx, api, t);

    if (g.phase === 'ready') {
      const total = Math.round((g.queue.length * (knobs(api).windowMs || 5000) + COUNTDOWN_MS) / 1000);
      center(g.seenBody ? 'ثانية واحدة…' : 'قف قدام الكاميرا عشان نبدأ', h * 0.5, 24);
      center(`${g.queue.length} حركة · حوالي ${total} ثانية`, h * 0.57, 19, 'rgba(255,248,236,.8)');
      return;
    }

    if (g.phase === 'count') {
      const left = COUNTDOWN_MS - (api.now - g.phaseAt);
      const n = Math.max(1, Math.ceil(left / 1000));
      center('استعد', h * 0.44, 26, '#ffd23f');
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.65 * ((left % 1000) / 1000);
      center(String(n), h * 0.56, 96);
      ctx.restore();
      return;
    }

    // phase === 'move': name + countdown bar for the whole window
    if (g.move) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 28px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      const tw = ctx.measureText(g.move.label).width;
      const bw = Math.min(w * 0.9, tw + 52);
      const by = h * 0.45;
      ctx.fillStyle = 'rgba(23,11,51,.84)';
      api.roundRect(ctx, w / 2 - bw / 2, by - 30, bw, 60, 30);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,210,63,.8)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(g.move.label, w / 2, by + 1);
      ctx.restore();

      const left = clamp(1 - (api.now - g.phaseAt) / g.window, 0, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,.2)';
      api.roundRect(ctx, w * 0.12, h * 0.52, w * 0.76, 16, 8);
      ctx.fill();
      ctx.fillStyle = left > 0.35 ? '#39e0b0' : '#ffd23f';
      api.roundRect(ctx, w * 0.12, h * 0.52, Math.max(16, w * 0.76 * left), 16, 8);
      ctx.fill();
      // the last stretch is the part that counts
      ctx.strokeStyle = 'rgba(255,255,255,.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(w * 0.12 + w * 0.76 * JUDGE_FROM, h * 0.52 - 4);
      ctx.lineTo(w * 0.12 + w * 0.76 * JUDGE_FROM, h * 0.52 + 20);
      ctx.stroke();
      ctx.restore();

      // hold progress
      if (g.held > 0) {
        ctx.save();
        ctx.fillStyle = 'rgba(57,224,176,.9)';
        api.roundRect(ctx, w * 0.12, h * 0.56, Math.max(8, w * 0.76 * clamp(g.held / HOLD_MS, 0, 1)), 8, 4);
        ctx.fill();
        ctx.restore();
      }
    }

    // progress dots
    ctx.save();
    const n = Math.max(1, g.queue.length);
    const dotR = Math.min(9, (w * 0.8) / (n * 2.6));
    const startX = w / 2 - ((n - 1) * dotR * 2.4) / 2;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * dotR * 2.4, h * 0.63, dotR, 0, TAU);
      ctx.fillStyle = i < g.index ? '#39e0b0' : 'rgba(255,255,255,.3)';
      ctx.fill();
    }
    ctx.restore();

    if (g.hint && api.now - g.hintAt < 2400) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 20px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      const tw = ctx.measureText(g.hint).width;
      ctx.fillStyle = 'rgba(23,11,51,.88)';
      api.roundRect(ctx, w / 2 - (tw + 40) / 2, h * 0.71 - 24, tw + 40, 48, 24);
      ctx.fill();
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(g.hint, w / 2, h * 0.71 + 1);
      ctx.restore();
    }

    if (g.flash > 0) {
      ctx.fillStyle = g.flashOk ? `rgba(57,224,176,${g.flash * 0.28})` : `rgba(255,77,141,${g.flash * 0.2})`;
      ctx.fillRect(0, 0, w, h);
    }
  },

  cleanup() {
    stopAudio();
    setPhase('done', { now: 0 });
  },

  result(score) {
    const stars = score >= 80 ? 3 : score >= 55 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'رقّاص شاطر!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(score),
      unit: 'من ١٠٠'
    };
  }
};
