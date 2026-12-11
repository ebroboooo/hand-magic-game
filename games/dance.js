import { burst, sparkle, clamp, rand, TAU } from '../core.js';

// ---------------------------------------------------------------------------
// AUDIO
// One place names the source. 'generated' plays a rhythm built with Web Audio
// in code (no recording, nothing to license). Set AUDIO_SRC to 'file' and put
// an mp3 in the repo, then name it in AUDIO_FILE to swap the music in: the
// choreography is defined against TEMPO and beats, not against the audio, so
// nothing else changes as long as the track matches the tempo.
// ---------------------------------------------------------------------------
const AUDIO_SRC = 'generated';
const AUDIO_FILE = '';       // e.g. 'dance.mp3'
const TEMPO = 112;           // BPM, the single tempo constant
const BEAT_MS = 60000 / TEMPO;

const DURATION = 0;          // no clock: the round ends after the last move
const MOVES_PER_ROUND = 12;
const HOLD_MS = 420;         // how long the pose must be held to count
const TARGET = 100;

const MOVES = [
  { id: 'rightUp', label: 'إيدك اليمين فوق', beats: 2 },
  { id: 'leftUp', label: 'إيدك الشمال فوق', beats: 2 },
  { id: 'bothUp', label: 'الإيدين فوق', beats: 2 },
  { id: 'handsHead', label: 'إيديك على دماغك', beats: 2 },
  { id: 'handsHips', label: 'إيديك على وسطك', beats: 2 },
  { id: 'crouch', label: 'اتخبى تحت', beats: 2 },
  { id: 'jump', label: 'انط لفوق', beats: 2 },
  { id: 'leanLeft', label: 'ميّل شمال', beats: 2 },
  { id: 'leanRight', label: 'ميّل يمين', beats: 2 }
];

const g = {
  queue: [],
  index: 0,
  move: null,
  since: 0,
  window: 0,
  held: 0,
  matched: 0,
  missed: 0,
  score: 0,
  phase: 'play',     // play | done
  doneAt: 0,
  beatStart: 0,
  tolerance: 1,
  muted: false,
  beat: -1,
  flash: 0,
  flashOk: true,
  avatar: 0,
  lastPose: null,
  audioEl: null,
  hint: '',
  hintAt: 0
};

function knobs(api) {
  return (api.diff && api.diff.dance) || { tolerance: 1, beats: 6 };
}

function tol(api) { return knobs(api).tolerance || 1; }

/* ---------------- pose tests ---------------- */
function pts(pose) {
  return (pose && pose.points && pose.points.length > 24) ? pose.points : null;
}

function torsoOf(pose) {
  const p = pts(pose);
  if (!p) return 0;
  const sh = (p[11].y + p[12].y) / 2;
  const hip = (p[23].y + p[24].y) / 2;
  return Math.max(24, Math.abs(hip - sh));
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
    const shx = (p[11].x + p[12].x) / 2;
    const hx = (p[23].x + p[24].x) / 2;
    return shx < hx - t * 0.16 * k;
  },
  leanRight: (p, pose, k) => {
    const t = torsoOf(pose);
    const shx = (p[11].x + p[12].x) / 2;
    const hx = (p[23].x + p[24].x) / 2;
    return shx > hx + t * 0.16 * k;
  }
};

function matches(pose, move, api) {
  const p = pts(pose);
  if (!p || !move) return false;
  const fn = MATCH[move.id];
  return fn ? !!fn(p, pose, tol(api)) : false;
}

/* ---------------- audio ---------------- */
function startAudio(api) {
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

// a plain four-on-the-floor beat, generated with Web Audio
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

/* ---------------- round ---------------- */
function pickQueue() {
  const pool = MOVES.slice();
  const out = [];
  for (let i = 0; i < MOVES_PER_ROUND; i++) {
    if (!pool.length) pool.push(...MOVES);
    out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return out;
}

function nextMove(api) {
  if (g.index >= g.queue.length) { finish(api); return; }
  g.move = g.queue[g.index];
  g.since = api.now;
  g.window = Math.max(1200, g.move.beats * BEAT_MS * (1 + (1 - tol(api)) * 0.25));
  g.held = 0;
}

function finish(api) {
  g.phase = 'done';
  g.doneAt = api.now;
  g.move = null;
  const total = Math.max(1, g.queue.length);
  g.score = Math.round((g.matched / total) * TARGET);
  api.setScore(g.score);
  if (g.matched >= total * 0.7) api.success(); else api.boop(320);
  stopAudio();
}

/* ---------------- avatar ---------------- */
function drawAvatar(ctx, api, moveId, t) {
  const w = api.w;
  const h = api.h;
  const cx = w / 2;
  const cy = h * 0.25;
  const s = Math.min(w, h) * 0.075;
  const k = Math.sin(t * 3) * 0.04;
  const lean = moveId === 'leanLeft' ? -0.28 : moveId === 'leanRight' ? 0.28 : 0;
  const crouch = moveId === 'crouch' ? 0.65 : moveId === 'jump' ? 1.25 : 1;

  ctx.save();
  ctx.translate(cx, cy + (1 - crouch) * s * 0.9);
  ctx.rotate(lean);
  ctx.scale(1, crouch);
  const skin = '#ffd9b3';
  const suit = '#39b6ff';
  // legs
  ctx.strokeStyle = '#2b2b6b';
  ctx.lineWidth = s * 0.22;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-s * 0.18, s * 0.5); ctx.lineTo(-s * 0.3, s * 1.1);
  ctx.moveTo(s * 0.18, s * 0.5); ctx.lineTo(s * 0.3, s * 1.1);
  ctx.stroke();
  // body
  ctx.fillStyle = suit;
  api.roundRect(ctx, -s * 0.32, -s * 0.2, s * 0.64, s * 0.8, s * 0.2);
  ctx.fill();
  // head
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, -s * 0.62, s * 0.4, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#170b33';
  ctx.beginPath();
  ctx.arc(-s * 0.13, -s * 0.68, s * 0.06, 0, TAU);
  ctx.arc(s * 0.13, -s * 0.68, s * 0.06, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#170b33';
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  ctx.arc(0, -s * 0.56, s * 0.14, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  // arms: where they point is the whole instruction
  const arm = (side, angle) => {
    const x0 = side * s * 0.3;
    const y0 = -s * 0.1;
    const x1 = x0 + Math.sin(angle) * s * 0.75;
    const y1 = y0 - Math.cos(angle) * s * 0.75;
    ctx.strokeStyle = skin;
    ctx.lineWidth = s * 0.2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.fillStyle = '#ff9f45';
    ctx.beginPath();
    ctx.arc(x1, y1, s * 0.14, 0, TAU);
    ctx.fill();
  };
  const up = 0.15, down = 2.6, head = 2.95, hip = 2.35;
  if (moveId === 'rightUp') { arm(1, up); arm(-1, down); }
  else if (moveId === 'leftUp') { arm(-1, up); arm(1, down); }
  else if (moveId === 'bothUp') { arm(-1, up); arm(1, up); }
  else if (moveId === 'handsHead') { arm(-1, head); arm(1, head); }
  else if (moveId === 'handsHips') { arm(-1, hip); arm(1, hip); }
  else if (moveId === 'crouch') { arm(-1, 2.2); arm(1, 2.2); }
  else if (moveId === 'jump') { arm(-1, 0.9); arm(1, 0.9); }
  else { arm(-1, down + k); arm(1, down - k); }
  ctx.restore();
}

export default {
  id: 'dance',
  name: 'اترقص زي الأفاتار',
  emoji: '🕺',
  color: '#ffd23f',
  needs: 'pose',
  duration: DURATION,
  scored: true,
  hint: 'ابعد خطوة عشان نشوف جسمك، وقلّد الأفاتار',
  instruction: 'بص على الأفاتار اللي فوق واعمل نفس الحركة. خلي جسمك كله في الشاشة',
  tools: (api) => tools(api),

  init(api) {
    g.queue = pickQueue();
    g.index = 0;
    g.matched = 0;
    g.missed = 0;
    g.score = 0;
    g.phase = 'play';
    g.flash = 0;
    g.beat = -1;
    g.beatStart = api.now;
    g.doneAt = 0;
    g.tolerance = tol(api);
    g.hint = '';
    g.hintAt = 0;
    startAudio(api);
    nextMove(api);
  },

  debug() {
    return {
      phase: g.phase,
      index: g.index,
      total: g.queue.length,
      move: g.move ? g.move.id : null,
      matched: g.matched,
      missed: g.missed,
      score: g.score,
      tolerance: g.tolerance,
      muted: g.muted,
      beat: g.beat,
      audio: AUDIO_SRC,
      tempo: TEMPO
    };
  },

  update(dt, api) {
    // beat grid: a fixed tempo, so it works the same whether the sound is
    // generated here or comes from an audio file
    const beat = Math.floor((api.now - g.beatStart) / BEAT_MS);
    if (beat !== g.beat) {
      g.beat = beat;
      playBeat(api, beat);
    }
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 2);

    if (g.phase === 'done') {
      if (g.doneAt && api.now - g.doneAt > 2600) { g.doneAt = 0; api.end(); }
      return;
    }
    g.tolerance = tol(api);

    const pose = api.pose;
    g.lastPose = pose;
    const ok = pose && pose.visible && matches(pose, g.move, api);
    if (ok) g.held += dt * 1000;
    else g.held = Math.max(0, g.held - dt * 600);

    if (g.held >= HOLD_MS) {
      g.matched++;
      g.index++;
      g.flash = 1;
      g.flashOk = true;
      api.sparkle(api.w / 2, api.h * 0.3, { count: 8 });
      api.tone(660, 0.12, 'triangle', 0.2, 1.4);
      api.setScore(Math.round((g.matched / Math.max(1, g.queue.length)) * TARGET));
      nextMove(api);
      return;
    }

    if (api.now - g.since > g.window) {
      g.missed++;
      g.index++;
      g.flash = 1;
      g.flashOk = false;
      g.hint = 'قرّب إيدك زي الأفاتار وحاول تاني';
      g.hintAt = api.now;
      api.fail();
      nextMove(api);
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const vig = ctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(23,11,51,.55)');
    vig.addColorStop(1, 'rgba(23,11,51,.8)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // stage
    ctx.save();
    ctx.globalAlpha = 0.25;
    const glow = ctx.createRadialGradient(w / 2, h * 0.25, 10, w / 2, h * 0.25, Math.min(w, h) * 0.5);
    glow.addColorStop(0, '#ffd23f');
    glow.addColorStop(1, 'rgba(255,210,63,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h * 0.5);
    ctx.restore();

    if (g.phase === 'done') {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff8ec';
      ctx.font = '900 64px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      ctx.fillText(String(g.score), w / 2, h * 0.34);
      ctx.font = '800 22px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      ctx.fillText('من ١٠٠', w / 2, h * 0.42);
      ctx.restore();
      return;
    }

    drawAvatar(ctx, api, g.move ? g.move.id : null, api.now / 1000);

    // the move to copy, in words, under the avatar
    if (g.move) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 26px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      const tw = ctx.measureText(g.move.label).width;
      const bw = tw + 48;
      const by = h * 0.43;
      ctx.fillStyle = 'rgba(23,11,51,.82)';
      api.roundRect(ctx, w / 2 - bw / 2, by - 28, bw, 56, 28);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,210,63,.75)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(g.move.label, w / 2, by + 1);
      ctx.restore();

      // how long is left for this move
      const p = clamp((api.now - g.since) / g.window, 0, 1);
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,.2)';
      api.roundRect(ctx, w * 0.15, h * 0.5, w * 0.7, 12, 6);
      ctx.fill();
      ctx.fillStyle = '#ffd23f';
      api.roundRect(ctx, w * 0.15, h * 0.5, Math.max(12, w * 0.7 * (1 - p)), 12, 6);
      ctx.fill();
      ctx.restore();
    }

    // progress: one tick per move
    ctx.save();
    const n = Math.max(1, g.queue.length);
    const dotR = Math.min(9, (w * 0.8) / (n * 2.6));
    const startX = w / 2 - ((n - 1) * dotR * 2.4) / 2;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * dotR * 2.4, h * 0.59, dotR, 0, TAU);
      ctx.fillStyle = i < g.index ? '#39e0b0' : 'rgba(255,255,255,.3)';
      ctx.fill();
    }
    ctx.restore();

    // gentle prompt after a miss
    if (g.hint && api.now - g.hintAt < 2200) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 20px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      ctx.fillStyle = 'rgba(23,11,51,.86)';
      const tw = ctx.measureText(g.hint).width;
      api.roundRect(ctx, w / 2 - (tw + 40) / 2, h * 0.68 - 24, tw + 40, 48, 24);
      ctx.fill();
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(g.hint, w / 2, h * 0.68 + 1);
      ctx.restore();
    }

    if (g.flash > 0) {
      ctx.fillStyle = g.flashOk ? `rgba(57,224,176,${g.flash * 0.3})` : `rgba(255,77,141,${g.flash * 0.22})`;
      ctx.fillRect(0, 0, w, h);
    }

    if (api.hand) api.cursor(ctx, api.hand.x, api.hand.y, '#ffd23f');
  },

  cleanup() {
    stopAudio();
    g.phase = 'done';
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
