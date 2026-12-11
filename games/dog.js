import { burst, sparkle, rand, clamp, lerp, TAU } from '../core.js';

// ---------------------------------------------------------------------------
// "اجري يا كلب" - a three-lane runner seen from behind the dog.
//
// The camera sits behind and above the dog and looks down a road that recedes
// to a vanishing point. Obstacles come toward the camera in three lanes: crates
// and barriers to leap, high bars to slide under, and tall blocks to steer
// around. His body picks the lane, a jump pose leaps, a duck slides.
// ---------------------------------------------------------------------------

const DURATION = 60;
const LANES = [-1, 0, 1];
const LANE_W = 1;
const ROAD_HALF = 1.62;
const DOG_Z = 3.7;         // how far in front of the camera the dog runs
const NEAR_Z = 2.0;        // where the road starts, at the bottom of the screen
const FAR_Z = 58;
const CAM_H = 1.18;        // camera height above the road
const HORIZON = 0.34;      // horizon, fraction of the screen height
const FOCAL = 1.15;        // focal length, times the screen height
const LANE_HOLD = 0.30;    // how far he must lean before the lane changes
const CALIB_MAX_MS = 10000; // the guided stand-in-frame capture is a ceiling
const CALIB_GOOD_MS = 1000; // a full, stable read this long finishes early
const PART_HOLD_MS = 400;   // a body part counts as seen after this long
const PART_VIS = 0.55;      // landmark visibility that counts as seen
const TORSO_MIN = 0.10;     // torso this small means "come closer"
const TORSO_MAX = 0.34;     // torso this big means "step back"
const QUIET_MS = 1000;      // unreadable this long before play says anything
const COIN_R = 0.23;        // coin radius in world units
const COIN_LINE = 5;        // coins in one line
const COIN_GAP = 1.9;       // spacing along the road, so they read as separate
const COIN_EVERY = 2.4;     // seconds between coin lines
const COIN_H = 0.62;        // how high a coin floats over the road
const TARGETS = { easy: 22, medium: 30, hard: 42 };
const SLIDE_ON = 0.28;     // shoulders this far below his own stand, in torsos
const SLIDE_OFF = 0.16;    // and back above this to stand up again (hysteresis)
const SLIDE_HOLD = 0.25;   // seconds the duck must last before it counts
const LANE_DEAD = 0.34;    // dead zone either side of his centre, in torsos
const LANE_HOLD_MS = 180;  // a side must be held this long before the lane moves
const POSE_MIN_VIS = 0.5;  // both shoulders at least this visible to be believed
const JITTER_MAX = 0.34;   // shoulder wobble per frame that means "not reliable"
const DIM_MS = 700;        // low confidence for this long shows the light hint
const JUMP_H = 1.05;       // leap height in world units
const JUMP_T = 0.62;       // seconds in the air
const FONT = '"SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';

const g = {
  phase: 'teach',
  phaseAt: 0,
  scroll: 0,
  run: 0,
  dogX: 0,
  dogY: 0,
  vy: 0,
  air: false,
  slide: 0,
  stumble: 0,
  squash: 0,
  lane: 0,
  obstacles: [],
  dust: [],
  nextAt: 0,
  metres: 0,
  dodges: 0,
  hits: 0,
  flash: 0,
  shake: 0,
  seen: false,
  anyPose: false,
  unread: 0,
  // what his body is doing, measured against his own stand (see readBody)
  cal: {
    progress: 0, good: 0, n: 0, buf: [], msg: '', done: 0,
    hold: { head: 0, shoulders: 0, hips: 0, legs: 0 },
    parts: { head: false, shoulders: false, hips: false, legs: false }
  },
  base: { ok: false, shY: 0, shX: 0, torso: 0 },
  slideOn: false,
  slideHold: 0,
  slideDrop: 0,
  poseOk: false,
  jitter: 0,
  lastShY: null,
  lowLight: false,
  dim: 0,
  laneWant: 1,
  laneAt: 0,
  kind: 'dog',
  pickAt: 0,
  coins: [],
  coinCount: 0,
  target: TARGETS.medium,
  won: false,
  winAt: 0,
  nextCoinAt: 0,
  knobs: { approach: 1.8, gap: 0.5, speed: 1 }
};

function knobs(api) {
  return (api.diff && api.diff.dog) || { approach: 1.8, gap: 0.5, speed: 1 };
}

// His body as the game needs it: heights in units of his own torso, so the
// same duck reads the same on a phone held near or far, tall child or small.
// It also reports which parts of him the pose layer can see right now, and it
// keeps working from the upper body alone when his legs are out of frame.
function ptVis(p) { return p && typeof p.visibility === 'number' ? p.visibility : 1; }
function seenPts(pts, idxs) {
  for (const i of idxs) { if (!pts[i] || ptVis(pts[i]) < PART_VIS) return false; }
  return true;
}
function midY(pts, a, b) { return (pts[a].y + pts[b].y) / 2; }
function midX(pts, a, b) { return (pts[a].x + pts[b].x) / 2; }

function readBody(api) {
  const out = {
    any: false, ok: false, shY: 0, shX: 0, hipY: 0, torso: 0, conf: 0, from: 'none',
    parts: { head: false, shoulders: false, hips: false, legs: false }
  };
  const pose = api.pose;
  if (!pose || !pose.visible) return out;
  out.any = true;
  const w = api.w || 1;
  const h = api.h || 1;
  const pts = pose.points || [];

  // a body given as two summary points (a test stub, or a pose layer that does
  // not hand over landmarks): trust it as a whole body
  if (pts.length < 29) {
    if (pose.shoulder && pose.hip) {
      out.shY = pose.shoulder.y / h;
      out.shX = pose.shoulder.x / w;
      out.hipY = pose.hip.y / h;
      out.torso = out.hipY - out.shY;
      out.conf = pose.confidence == null ? 1 : pose.confidence;
      out.parts = { head: true, shoulders: true, hips: true, legs: true };
      out.from = 'hip';
      out.ok = out.conf >= POSE_MIN_VIS && out.torso >= 0.045;
    }
    return out;
  }

  out.parts.head = seenPts(pts, [0]) || seenPts(pts, [2, 5]);
  out.parts.shoulders = seenPts(pts, [11, 12]);
  out.parts.hips = seenPts(pts, [23, 24]);
  out.parts.legs = seenPts(pts, [25, 26, 27, 28]);
  if (!out.parts.shoulders) return out;

  const shY = midY(pts, 11, 12) / h;
  const shX = midX(pts, 11, 12) / w;
  const noseY = pts[0] ? pts[0].y / h : null;
  const hipY = out.parts.hips ? midY(pts, 23, 24) / h : null;
  const kneeY = seenPts(pts, [25, 26]) ? midY(pts, 25, 26) / h : null;

  // the torso is what every threshold is measured in, so take it from the hips
  // when they are there, then the knees, then the head, in that order
  let torso = 0;
  let from = 'none';
  if (hipY != null && hipY - shY > 0.03) { torso = hipY - shY; from = 'hip'; }
  else if (kneeY != null && kneeY - shY > 0.05) { torso = (kneeY - shY) * 0.53; from = 'knee'; }
  else if (noseY != null && shY - noseY > 0.02) { torso = (shY - noseY) / 0.36; from = 'nose'; }

  out.shY = shY;
  out.shX = shX;
  out.hipY = hipY != null ? hipY : shY + torso;
  out.torso = clamp(torso, 0, 1);
  out.from = from;
  out.conf = Math.min(ptVis(pts[11]), ptVis(pts[12]));
  out.ok = out.torso >= 0.045 && out.conf >= POSE_MIN_VIS;
  return out;
}

// Take the stand we just measured: the last second of a readable body is what
// the round is measured against, not the whole ten seconds he spent shuffling.
function applyCalib() {
  const c = g.cal;
  const n = Math.max(1, c.buf.length);
  let sy = 0;
  let sx = 0;
  let tr = 0;
  for (const b of c.buf) { sy += b.sy; sx += b.sx; tr += b.tr; }
  g.base.shY = sy / n;
  g.base.shX = sx / n;
  g.base.torso = tr / n;
  g.base.ok = c.buf.length >= 12;
}

// Exactly what is missing and what to do about it, one line at a time.
function calibMessage(body) {
  if (!body.any) return 'قف قدام الكاميرا عشان أشوفك';
  if (!body.parts.head && !body.parts.shoulders) return 'قف قدام الكاميرا عشان أشوفك';
  if (!body.parts.shoulders) return 'النور قليل، قرب من الكاميرا';
  if (body.torso < TORSO_MIN) return 'قرب شوية من الكاميرا';
  if (!body.parts.hips && !body.parts.legs) return 'رجلك مش في الكادر، ابعد خطوة';
  if (!body.parts.legs) return 'ابعد خطوة صغيرة عشان تبان رجلك';
  if (body.torso > TORSO_MAX) return 'ابعد خطوة لورا';
  if (!body.parts.head) return 'خلي راسك في الكادر';
  return 'ثبت كده، أنا باخد مقاسك';
}

// A line of coins in one lane, floating over the road: flat, in a gentle arc
// over a jump, or low enough to sweep up while sliding.
function spawnCoins(api) {
  g.nextCoinAt = api.now + (COIN_EVERY * 1000) / Math.max(0.5, g.knobs.speed || 1);
  const order = [0, 1, 2].sort(() => rand(0, 1) - 0.5);
  let lane = -1;
  for (const L of order) {
    if (!g.obstacles.some((o) => o.lane === L && o.z > FAR_Z - 16)) { lane = L; break; }
  }
  if (lane < 0) return;
  const shape = rand(0, 1);
  for (let i = 0; i < COIN_LINE; i++) {
    const t2 = COIN_LINE > 1 ? i / (COIN_LINE - 1) : 0;
    let y = COIN_H;
    if (shape > 0.72) y = COIN_H + Math.sin(t2 * Math.PI) * 0.8;
    else if (shape < 0.2) y = COIN_H * 0.62;
    g.coins.push({ lane, z: FAR_Z + 1 + i * COIN_GAP, y, spin: rand(0, TAU), taken: false });
  }
}

function drawCoin(ctx, api, c) {
  const p = proj(api, laneX(c.lane), c.y, c.z);
  const r = p.s * COIN_R;
  if (r < 1) return;
  const w = r * (0.3 + 0.7 * Math.abs(Math.cos(c.spin)));
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 1.7, r * 1.55, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#f0a92b';
  ctx.beginPath();
  ctx.ellipse(0, 0, w, r, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffd964';
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.7, r * 0.76, 0, 0, TAU);
  ctx.fill();
  if (w > 3.2) {
    ctx.fillStyle = '#e08f16';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.4);
    ctx.lineTo(w * 0.4, 0);
    ctx.lineTo(0, r * 0.4);
    ctx.lineTo(-w * 0.4, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// The picker: one row of six cards, each with the character from behind and
// its name, the one he plays as drawn with a green edge.
function pickRects(api) {
  const w = api.w;
  const h = api.h;
  const margin = 10;
  const gap = 6;
  const n = CHARS.length;
  const cw = (w - margin * 2 - gap * (n - 1)) / n;
  const ch = Math.min(106, cw * 1.8);
  const y = h * 0.4;
  return CHARS.map((c, i) => ({ id: c.id, name: c.name, x: margin + i * (cw + gap), y, w: cw, h: ch }));
}

function camX() {
  return g.dogX * 0.75;
}

function focal(api) {
  return api.h * FOCAL;
}

function horizonY(api) {
  return api.h * HORIZON;
}

// world point -> screen point, plus the pixels-per-world-unit at that depth
function proj(api, X, Y, Z) {
  const z = Math.max(Z, 0.7);
  const s = focal(api) / z;
  return { x: api.w / 2 + (X - camX()) * s, y: horizonY(api) + (CAM_H - Y) * s, s };
}

function laneX(lane) {
  return LANES[lane] * LANE_W;
}

/* ---------------- obstacles ---------------- */
// kinds: crate and barrier are low (leap them), bar is high (slide under),
// block is tall and fills a lane (steer around it)
const KINDS = [
  { kind: 'crate', h: 0.62, w: 0.62, score: true },
  { kind: 'barrier', h: 0.5, w: 0.9, score: true },
  { kind: 'gate', h: 1.45, w: 0.95, gap: 1.05, score: true },
  { kind: 'block', h: 1.5, w: 0.92, score: true }
];

function pickKind(api) {
  const k = knobs(api);
  const r = Math.random();
  if (r < 0.3) return KINDS[0];
  if (r < 0.5) return KINDS[1];
  if (r < 0.75) return KINDS[2];
  return KINDS[3];
}

function spawn(api) {
  const k = knobs(api);
  const count = Math.random() < 0.35 ? 2 : 1;
  const used = [];
  for (let i = 0; i < count; i++) {
    let lane = Math.floor(Math.random() * 3);
    let guard = 0;
    while (used.indexOf(lane) >= 0 && guard++ < 6) lane = Math.floor(Math.random() * 3);
    used.push(lane);
    const spec = pickKind(api);
    g.obstacles.push({
      lane,
      z: FAR_Z + rand(0, 6),
      spec,
      w: spec.w,
      h: spec.h,
      resolved: false,
      passed: false,
      hit: false
    });
  }
  g.nextAt = api.now + Math.max(700, (k.gap || 0.5) * 2800);
}

/* ---------------- the dog ---------------- */
function startJump(api) {
  if (g.air) return;
  g.air = true;
  g.vy = (4 * JUMP_H) / JUMP_T;
  api.whoosh && api.whoosh();
  dust(api, 7, 1);
}

function dust(api, n, spread) {
  const p = proj(api, g.dogX, g.dogY, DOG_Z);
  for (let i = 0; i < n; i++) {
    g.dust.push({
      x: p.x + rand(-14, 14) * spread,
      y: p.y - rand(0, 6),
      vx: rand(-60, 60) * spread,
      vy: rand(-70, -12),
      life: 0.5,
      max: 0.5,
      r: rand(3, 7) * (p.s / 230)
    });
  }
}

// One leg, hip -> knee -> paw, with the knee bending on the forward swing.
function dogLeg(ctx, api, hx, hy, phase, len1, len2, width, col, paw) {
  const swing = Math.sin(phase) * 0.55;
  const bend = Math.max(0, Math.cos(phase)) * 0.75 + 0.08;
  const kneeX = hx + Math.sin(swing) * len1;
  const kneeY = hy + Math.cos(swing) * len1;
  const shinA = swing - bend;
  const footX = kneeX + Math.sin(shinA) * len2;
  const footY = kneeY + Math.cos(shinA) * len2;
  ctx.strokeStyle = col;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(kneeX, kneeY);
  ctx.lineTo(footX, footY);
  ctx.stroke();
  if (paw) {
    ctx.save();
    ctx.translate(footX, footY);
    ctx.rotate(-shinA * 0.6);
    ctx.fillStyle = paw;
    api.roundRect(ctx, -width * 0.75, -width * 0.3, width * 1.5, width * 0.75, width * 0.35);
    ctx.fill();
    ctx.restore();
  }
  return { x: footX, y: footY };
}

// ---- the cast: six original characters, one skeleton ----
// Every one is drawn by the same function with a different coat, ears, tail and
// a couple of extras, so a new character cannot drift out of sync with the run,
// jump, slide and blink that the dog already has.
const CHARS = [
  { id: 'dog', name: 'كلب', body: '#e8a34a', dark: '#c9822f', light: '#ffe0b3', head: '#e8a34a', accent: '#ff4d6d', ears: 'flop', tail: 'side' },
  { id: 'cat', name: 'قطة', body: '#9aa3b2', dark: '#79818f', light: '#f2f4f8', head: '#9aa3b2', accent: '#ff8fb1', ears: 'point', tail: 'curl', whiskers: true },
  { id: 'fox', name: 'ثعلب', body: '#e2723a', dark: '#b8501f', light: '#ffe8d6', head: '#e2723a', accent: '#ffd23f', ears: 'bigpoint', tail: 'bushy' },
  { id: 'boy', name: 'ولد', body: '#4aa3e8', dark: '#2f7cba', light: '#ffe6c8', head: '#e8b98a', accent: '#ffffff', ears: 'none', tail: 'none', hair: '#3b2a20' },
  { id: 'robot', name: 'روبوت', body: '#a8bccd', dark: '#7d93a6', light: '#39e0b0', head: '#c3d3df', accent: '#39e0b0', ears: 'none', tail: 'none', antenna: true, visor: true },
  { id: 'dino', name: 'ديناصور', body: '#3fbf7f', dark: '#2f9b63', light: '#c8f0d8', head: '#3fbf7f', accent: '#ffd23f', ears: 'none', tail: 'thick', spikes: true }
];

function charCfg(kind) {
  for (const c of CHARS) if (c.id === kind) return c;
  return CHARS[0];
}

// Which character he plays as, remembered between rounds and sessions.
const CHAR_KEY = 'hm-char';
function loadChar() {
  try {
    const v = localStorage.getItem(CHAR_KEY);
    return v && charCfg(v).id === v ? v : null;
  } catch (e) { return null; }
}
function saveChar(id) {
  try { localStorage.setItem(CHAR_KEY, id); } catch (e) {}
}

// The character, drawn from behind at a given point and scale. Shared by the
// game, the teach card and the picker so they are always the same animal.
function charBody(ctx, api, x, y, s, st) {
  const C = charCfg(st.kind);
  const slide = clamp(st.slide || 0, 0, 1);
  const air = !!st.air;
  const stumble = st.stumble || 0;
  const squash = st.squash || 0;
  const prep = clamp(st.prep || 0, 0, 1);
  const ph = st.ph || 0;
  const t = st.t || 0;
  const look = st.lookTurn || 0;
  const blink = !!st.blink;
  const airStretch = air ? clamp((st.vy || 0) / 8, -0.4, 0.5) : 0;

  const fur = C.body;
  const furDark = C.dark;
  const cream = C.light;
  const headCol = C.head || C.body;
  const ink = '#4a2b12';

  ctx.save();
  ctx.translate(x, y);
  if (stumble > 0) ctx.rotate(Math.sin(t * 34) * 0.16 * stumble);

  const bobY = air ? 0 : Math.sin(ph * 2) * s * 0.035;
  ctx.translate(0, bobY);

  const sy = (1 - slide * 0.5) * (1 - prep * 0.24) * (1 - squash * 0.2 + Math.max(0, airStretch) * 0.16);
  const sx = (1 + slide * 0.24) * (1 + prep * 0.14) * (1 + squash * 0.14 - Math.max(0, airStretch) * 0.1);
  ctx.scale(sx, sy);

  const bodyW = s * 0.72;
  const bodyH = s * 0.6;
  const bodyY = -bodyH - s * 0.2;

  // spikes go behind everything, so they read as a back ridge
  if (C.spikes) {
    ctx.fillStyle = furDark;
    for (let i = 0; i < 4; i++) {
      const sy2 = bodyY + bodyH * (0.18 + i * 0.2);
      ctx.beginPath();
      ctx.moveTo(-bodyW * 0.1, sy2);
      ctx.lineTo(0, sy2 - s * 0.1);
      ctx.lineTo(bodyW * 0.1, sy2);
      ctx.closePath();
      ctx.fill();
    }
  }

  if (slide > 0.25) {
    ctx.save();
    ctx.strokeStyle = cream;
    ctx.lineWidth = s * 0.13;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * s * 0.2, bodyY + bodyH * 0.7);
      ctx.lineTo(side * s * 0.34, -s * 0.06);
      ctx.stroke();
    }
    ctx.strokeStyle = furDark;
    ctx.lineWidth = s * 0.14;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * s * 0.22, bodyY + bodyH * 0.95);
      ctx.lineTo(side * s * 0.06, -s * 0.04);
      ctx.stroke();
    }
    ctx.restore();
  } else if (air) {
    dogLeg(ctx, api, -bodyW * 0.28, bodyY + bodyH * 0.8, -0.9, s * 0.3, s * 0.3, s * 0.15, furDark, cream);
    dogLeg(ctx, api, bodyW * 0.28, bodyY + bodyH * 0.8, -1.5, s * 0.3, s * 0.3, s * 0.15, furDark, cream);
  } else {
    dogLeg(ctx, api, -bodyW * 0.28, bodyY + bodyH * 0.82, ph, s * 0.3, s * 0.3, s * 0.15, furDark, cream);
    dogLeg(ctx, api, bodyW * 0.28, bodyY + bodyH * 0.82, ph + Math.PI, s * 0.3, s * 0.3, s * 0.15, furDark, cream);
  }

  // tail behind the body
  if (C.tail === 'side' || C.tail === 'curl' || C.tail === 'bushy' || C.tail === 'thick') {
    const wagA = Math.sin(ph * 1.7) * 0.3 + Math.sin(ph * 0.8) * 0.1;
    ctx.save();
    ctx.translate(bodyW * 0.3, bodyY + bodyH * 0.6);
    ctx.rotate(-0.8 + wagA);
    ctx.lineCap = 'round';
    if (C.tail === 'bushy' || C.tail === 'thick') {
      ctx.strokeStyle = furDark;
      ctx.lineWidth = s * (C.tail === 'bushy' ? 0.24 : 0.19);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(s * 0.14, -s * 0.22, s * 0.06, -s * 0.4);
      ctx.stroke();
      ctx.strokeStyle = cream;
      ctx.lineWidth = s * 0.12;
      ctx.beginPath();
      ctx.moveTo(s * 0.09, -s * 0.3);
      ctx.lineTo(s * 0.06, -s * 0.41);
      ctx.stroke();
    } else if (C.tail === 'curl') {
      ctx.strokeStyle = furDark;
      ctx.lineWidth = s * 0.11;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(s * 0.12, -s * 0.24, s * 0.02, -s * 0.4);
      ctx.quadraticCurveTo(-s * 0.04, -s * 0.5, s * 0.02, -s * 0.52);
      ctx.stroke();
    } else {
      ctx.strokeStyle = furDark;
      ctx.lineWidth = s * 0.13;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(s * 0.11, -s * 0.2, s * 0.06, -s * 0.36);
      ctx.stroke();
      ctx.strokeStyle = cream;
      ctx.lineWidth = s * 0.11;
      ctx.beginPath();
      ctx.moveTo(s * 0.07, -s * 0.28);
      ctx.lineTo(s * 0.06, -s * 0.37);
      ctx.stroke();
    }
    ctx.restore();
  }

  // the body
  ctx.fillStyle = fur;
  api.roundRect(ctx, -bodyW / 2, bodyY, bodyW, bodyH, bodyH * 0.42);
  ctx.fill();
  // a lighter strip down the back, so the rump reads as a shape and not a panel
  ctx.fillStyle = 'rgba(255,255,255,.16)';
  api.roundRect(ctx, -bodyW * 0.12, bodyY + bodyH * 0.16, bodyW * 0.24, bodyH * 0.6, bodyH * 0.16);
  ctx.fill();
  if (C.visor) {
    // a robot's panel lines, so it reads as a machine from behind
    ctx.strokeStyle = 'rgba(23,11,51,.35)';
    ctx.lineWidth = Math.max(1.5, s * 0.02);
    ctx.beginPath();
    ctx.moveTo(-bodyW * 0.26, bodyY + bodyH * 0.34);
    ctx.lineTo(bodyW * 0.26, bodyY + bodyH * 0.34);
    ctx.moveTo(-bodyW * 0.26, bodyY + bodyH * 0.68);
    ctx.lineTo(bodyW * 0.26, bodyY + bodyH * 0.68);
    ctx.stroke();
  }

  if (slide < 0.25) {
    // front legs, mostly hidden under the chest: two short stubs that step
    for (const side of [-1, 1]) {
      const step = Math.sin(ph + (side > 0 ? Math.PI : 0) + 0.6);
      const px = side * bodyW * 0.19;
      const py = bodyY + bodyH * 0.96 + Math.max(0, step) * s * 0.05;
      ctx.fillStyle = furDark;
      api.roundRect(ctx, px - s * 0.05, py, s * 0.1, s * 0.17, s * 0.045);
      ctx.fill();
      ctx.fillStyle = cream;
      api.roundRect(ctx, px - s * 0.055, py + s * 0.11, s * 0.11, s * 0.07, s * 0.035);
      ctx.fill();
    }
  }

  const headR = s * 0.28;
  const headY = bodyY - headR * 0.55 + Math.sin(ph * 2 + 0.7) * s * 0.018;
  ctx.save();
  ctx.translate(0, headY);
  if (look) ctx.rotate(look);

  // ears that stick up go behind the head
  if (C.ears === 'point' || C.ears === 'bigpoint') {
    const big = C.ears === 'bigpoint';
    for (const side of [-1, 1]) {
      const flap = Math.sin(ph * 1.25 + (side > 0 ? Math.PI * 0.85 : 0)) * 0.12 + (air ? -0.12 : 0);
      ctx.save();
      ctx.translate(side * headR * (big ? 0.72 : 0.62), -headR * (big ? 0.78 : 0.66));
      ctx.rotate(side * (0.16 + flap));
      ctx.fillStyle = furDark;
      ctx.beginPath();
      ctx.moveTo(-headR * (big ? 0.3 : 0.24), headR * 0.1);
      ctx.lineTo(0, -headR * (big ? 0.95 : 0.62));
      ctx.lineTo(headR * (big ? 0.3 : 0.24), headR * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  ctx.fillStyle = headCol;
  api.roundRect(ctx, -headR, -headR, headR * 2, headR * 1.9, headR * 0.75);
  ctx.fill();

  // hanging ears (dog)
  if (C.ears === 'flop') {
    for (const side of [-1, 1]) {
      const flap = Math.sin(ph * 1.25 + (side > 0 ? Math.PI * 0.85 : 0)) * 0.32 + (air ? -0.4 : 0) + (slide > 0.25 ? side * 0.5 : 0);
      ctx.save();
      ctx.translate(side * headR * 0.85, -headR * 0.75);
      ctx.rotate(side * (0.35 + flap));
      ctx.fillStyle = furDark;
      api.roundRect(ctx, -headR * 0.26, 0, headR * 0.52, headR * 0.95, headR * 0.24);
      ctx.fill();
      ctx.restore();
    }
  }

  // hair (boy)
  if (C.hair) {
    ctx.fillStyle = C.hair;
    api.roundRect(ctx, -headR * 0.96, -headR * 1.0, headR * 1.92, headR * 0.72, headR * 0.34);
    ctx.fill();
    ctx.fillStyle = C.hair;
    api.roundRect(ctx, -headR * 0.3, -headR * 1.06, headR * 0.6, headR * 0.3, headR * 0.14);
    ctx.fill();
  }

  // antenna (robot)
  if (C.antenna) {
    ctx.strokeStyle = C.dark;
    ctx.lineWidth = Math.max(2, s * 0.035);
    ctx.beginPath();
    ctx.moveTo(0, -headR * 0.95);
    ctx.lineTo(0, -headR * 1.55);
    ctx.stroke();
    ctx.fillStyle = C.accent;
    api.roundRect(ctx, -headR * 0.14, -headR * 1.72, headR * 0.28, headR * 0.22, headR * 0.09);
    ctx.fill();
  }

  // visor (robot): a light band across the head
  if (C.visor) {
    ctx.fillStyle = 'rgba(57,224,176,.85)';
    api.roundRect(ctx, -headR * 0.72, -headR * 0.34, headR * 1.44, headR * 0.34, headR * 0.15);
    ctx.fill();
  }

  // whiskers (cat)
  if (C.whiskers) {
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.lineWidth = Math.max(1.2, s * 0.016);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.moveTo(side * headR * 0.86, headR * (0.1 + i * 0.22));
        ctx.lineTo(side * headR * 1.5, headR * (0.04 + i * 0.26));
        ctx.stroke();
      }
    }
  }

  if (Math.abs(look) > 0.1) {
    const ex = (look > 0 ? 1 : -1) * headR * 0.55;
    ctx.fillStyle = ink;
    if (blink) {
      api.roundRect(ctx, ex - headR * 0.16, -headR * 0.42, headR * 0.32, headR * 0.09, headR * 0.04);
      ctx.fill();
    } else {
      api.roundRect(ctx, ex - headR * 0.13, -headR * 0.52, headR * 0.26, headR * 0.3, headR * 0.13);
      ctx.fill();
      ctx.fillStyle = '#fff8ec';
      api.roundRect(ctx, ex - headR * 0.05, -headR * 0.46, headR * 0.1, headR * 0.1, headR * 0.05);
      ctx.fill();
    }
  }

  if (C.accent) {
    ctx.fillStyle = C.accent;
    api.roundRect(ctx, -headR * 0.85, headR * 0.55, headR * 1.7, headR * 0.32, headR * 0.14);
    ctx.fill();
  }
  ctx.restore();

  if (slide > 0.35) {
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.35 * slide) + ')';
    ctx.lineWidth = Math.max(2, s * 0.05);
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const ly = bodyY + bodyH * (0.25 + i * 0.28);
      const len = s * (0.5 + i * 0.18);
      ctx.beginPath();
      ctx.moveTo(-bodyW * 0.6 - len * 0.4, ly);
      ctx.lineTo(-bodyW * 0.6 - len, ly);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawDog(ctx, api, t) {
  const p = proj(api, g.dogX, g.dogY, DOG_Z);
  const s = p.s * 0.5;

  const sh = proj(api, g.dogX, 0, DOG_Z);
  ctx.save();
  ctx.globalAlpha = 0.34 - clamp(g.dogY, 0, 1) * 0.18;
  ctx.fillStyle = '#101a2e';
  ctx.beginPath();
  ctx.ellipse(sh.x, sh.y, s * 0.5, s * 0.16, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  charBody(ctx, api, p.x, p.y, s, {
    kind: g.kind,
    slide: g.slide,
    air: g.air,
    stumble: g.stumble,
    squash: g.squash,
    prep: g.prep > 0 ? 1 : 0,
    vy: g.vy,
    ph: g.run * (g.air ? 5 : 12),
    lookTurn: g.lookTurn || 0,
    blink: !!g.blink,
    t
  });
}

/* ---------------- scene ---------------- */
function drawSky(ctx, api) {
  const w = api.w;
  const h = api.h;
  const sky = ctx.createLinearGradient(0, 0, 0, h * HORIZON + 10);
  sky.addColorStop(0, '#1f5fd0');
  sky.addColorStop(0.6, '#69b6ef');
  sky.addColorStop(1, '#cfeaff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h * HORIZON + 12);

  const sg = ctx.createRadialGradient(w * 0.72, h * 0.14, 4, w * 0.72, h * 0.14, h * 0.26);
  sg.addColorStop(0, 'rgba(255,246,196,.9)');
  sg.addColorStop(0.4, 'rgba(255,240,170,.28)');
  sg.addColorStop(1, 'rgba(255,240,170,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, h * HORIZON + 12);

  // distant skyline, shifting a little with the camera so it feels alive
  const baseY = h * HORIZON + 4;
  const shift = -camX() * w * 0.05;
  ctx.fillStyle = '#7ea9d8';
  for (let i = 0; i < 12; i++) {
    const bw = w * 0.09;
    const bx = ((i * w * 0.11 + shift) % (w * 1.32) + w * 1.32) % (w * 1.32) - w * 0.16;
    const bh = h * (0.03 + ((i * 7) % 5) * 0.012);
    ctx.fillRect(bx, baseY - bh, bw, bh);
  }
  ctx.fillStyle = '#5f8fc4';
  for (let i = 0; i < 9; i++) {
    const bw = w * 0.13;
    const bx = ((i * w * 0.17 + shift * 1.6) % (w * 1.5) + w * 1.5) % (w * 1.5) - w * 0.2;
    const bh = h * (0.02 + ((i * 3) % 4) * 0.009);
    ctx.fillRect(bx, baseY - bh, bw, bh);
  }
}

function roadQuad(ctx, api, x1, x2, z1, z2, y1, y2, fill) {
  const a = proj(api, x1, y1, z1);
  const b = proj(api, x2, y1, z1);
  const c = proj(api, x2, y2, z2);
  const d = proj(api, x1, y2, z2);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawRoad(ctx, api) {
  const w = api.w;
  const h = api.h;

  // ground plane beyond the road
  ctx.fillStyle = '#8ec97f';
  ctx.fillRect(0, h * HORIZON, w, h - h * HORIZON);

  // the road itself
  const nearL = proj(api, -ROAD_HALF, 0, NEAR_Z);
  const nearR = proj(api, ROAD_HALF, 0, NEAR_Z);
  const farL = proj(api, -ROAD_HALF, 0, FAR_Z);
  const farR = proj(api, ROAD_HALF, 0, FAR_Z);
  const rg = ctx.createLinearGradient(0, farL.y, 0, nearL.y);
  rg.addColorStop(0, '#6a7280');
  rg.addColorStop(1, '#41474f');
  ctx.beginPath();
  ctx.moveTo(nearL.x, nearL.y);
  ctx.lineTo(nearR.x, nearR.y);
  ctx.lineTo(farR.x, farR.y);
  ctx.lineTo(farL.x, farL.y);
  ctx.closePath();
  ctx.fillStyle = rg;
  ctx.fill();

  // lane dividers, dashed and scrolling toward the camera
  const dash = 1.5;
  const gap = 1.4;
  const span = dash + gap;
  const off = g.scroll % span;
  ctx.fillStyle = 'rgba(255,246,205,.85)';
  for (const dx of [-0.5, 0.5]) {
    for (let i = 0; i < 22; i++) {
      const z1 = NEAR_Z + i * span - off;
      const z2 = z1 + dash;
      if (z2 < NEAR_Z || z1 > FAR_Z) continue;
      roadQuad(ctx, api, dx - 0.035, dx + 0.035, Math.max(z1, NEAR_Z), Math.min(z2, FAR_Z), 0.001, 0.001, 'rgba(255,246,205,.85)');
    }
  }

  // side rails: a face and a top edge, plus posts
  for (const side of [-1, 1]) {
    const x = side * (ROAD_HALF + 0.06);
    const inner = side * (ROAD_HALF - 0.02);
    const nb = proj(api, x, 0, NEAR_Z);
    const nt = proj(api, x, 0.6, NEAR_Z);
    const fb = proj(api, x, 0, FAR_Z);
    const ft = proj(api, x, 0.6, FAR_Z);
    ctx.beginPath();
    ctx.moveTo(nb.x, nb.y);
    ctx.lineTo(nt.x, nt.y);
    ctx.lineTo(ft.x, ft.y);
    ctx.lineTo(fb.x, fb.y);
    ctx.closePath();
    ctx.fillStyle = '#cfd6df';
    ctx.fill();
    const nb2 = proj(api, inner, 0.6, NEAR_Z);
    const fb2 = proj(api, inner, 0.6, FAR_Z);
    ctx.beginPath();
    ctx.moveTo(nt.x, nt.y);
    ctx.lineTo(nb2.x, nb2.y);
    ctx.lineTo(fb2.x, fb2.y);
    ctx.lineTo(ft.x, ft.y);
    ctx.closePath();
    ctx.fillStyle = '#9fb0c4';
    ctx.fill();
    // posts
    const postSpan = 3.2;
    const poff = g.scroll % postSpan;
    for (let i = 0; i < 12; i++) {
      const z = NEAR_Z + i * postSpan - poff;
      if (z < NEAR_Z || z > FAR_Z) continue;
      const b = proj(api, x, 0, z);
      const tp = proj(api, x, 0.72, z);
      ctx.strokeStyle = '#8ea2ba';
      ctx.lineWidth = Math.max(2, 3 * (b.s / 300));
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(tp.x, tp.y);
      ctx.stroke();
    }
  }
}

function drawObstacle(ctx, api, o) {
  const x = laneX(o.lane);
  const z = o.z;
  const halfW = o.w * 0.5;
  const hTop = o.h;
  const zBack = z + 0.85;

  const nearL = proj(api, x - halfW, 0, z);
  const nearR = proj(api, x + halfW, 0, z);
  const nearTL = proj(api, x - halfW, hTop, z);
  const nearTR = proj(api, x + halfW, hTop, z);
  const farTL = proj(api, x - halfW, hTop, zBack);
  const farTR = proj(api, x + halfW, hTop, zBack);
  const farB = proj(api, x, 0, zBack);

  // ground shadow
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = '#0d1626';
  ctx.beginPath();
  ctx.ellipse(nearL.x + (nearR.x - nearL.x) / 2, (nearL.y + nearR.y) / 2, Math.abs(nearR.x - nearL.x) * 0.6, Math.abs(nearR.y - nearL.y) * 0.5 + 4, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  // front face
  ctx.beginPath();
  ctx.moveTo(nearL.x, nearL.y);
  ctx.lineTo(nearR.x, nearR.y);
  ctx.lineTo(nearTR.x, nearTR.y);
  ctx.lineTo(nearTL.x, nearTL.y);
  ctx.closePath();

  if (o.spec.kind === 'crate') {
    ctx.fillStyle = '#c98b3f';
    ctx.fill();
    ctx.strokeStyle = '#8f5f26';
    ctx.lineWidth = Math.max(2, (nearR.x - nearL.x) * 0.05);
    ctx.stroke();
    // plank lines
    const midY = (nearTL.y + nearL.y) / 2;
    ctx.beginPath();
    ctx.moveTo(nearL.x + 2, midY);
    ctx.lineTo(nearR.x - 2, midY);
    ctx.stroke();
  } else if (o.spec.kind === 'barrier') {
    ctx.fillStyle = '#e0b13c';
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(nearL.x, nearL.y);
    ctx.lineTo(nearR.x, nearR.y);
    ctx.lineTo(nearTR.x, nearTR.y);
    ctx.lineTo(nearTL.x, nearTL.y);
    ctx.closePath();
    ctx.clip();
    ctx.strokeStyle = '#2b2f3a';
    ctx.lineWidth = Math.max(3, (nearR.x - nearL.x) * 0.12);
    for (let i = -6; i < 12; i++) {
      const bx = nearL.x + i * (nearR.x - nearL.x) * 0.22;
      ctx.beginPath();
      ctx.moveTo(bx, nearL.y);
      ctx.lineTo(bx + (nearR.x - nearL.x) * 0.3, nearTL.y);
      ctx.stroke();
    }
    ctx.restore();
  } else if (o.spec.kind === 'gate') {
    // slim side posts, an overhead beam with a slow spinning roller, and a clear
    // open gap underneath so it reads as something to slide under
    const postW = Math.max(2.5, Math.abs(nearR.x - nearL.x) * 0.09);
    const gapH = o.spec.gap || 1.05;
    const beamTop = proj(api, x, hTop, z);
    const beamTL = proj(api, x - halfW, hTop, z);
    const beamTR = proj(api, x + halfW, hTop, z);
    const beamBL = proj(api, x - halfW, gapH, z);
    const beamBR = proj(api, x + halfW, gapH, z);

    ctx.fillStyle = '#c7d0da';
    ctx.fillRect(nearL.x - postW * 0.5, beamTop.y, postW, nearL.y - beamTop.y);
    ctx.fillRect(nearR.x - postW * 0.5, beamTop.y, postW, nearR.y - beamTop.y);

    ctx.beginPath();
    ctx.moveTo(beamTL.x, beamTL.y);
    ctx.lineTo(beamTR.x, beamTR.y);
    ctx.lineTo(beamBR.x, beamBR.y);
    ctx.lineTo(beamBL.x, beamBL.y);
    ctx.closePath();
    const bg = ctx.createLinearGradient(0, beamTL.y, 0, beamBL.y);
    bg.addColorStop(0, '#2fbf71');
    bg.addColorStop(1, '#1f8f55');
    ctx.fillStyle = bg;
    ctx.fill();

    const faceH = Math.abs(beamBL.y - beamTL.y);
    const rollH = faceH * 0.4;
    const rollY = beamBL.y;
    ctx.save();
    ctx.beginPath();
    ctx.rect(beamTL.x, rollY, beamTR.x - beamTL.x, rollH);
    ctx.clip();
    ctx.fillStyle = '#7ef0d0';
    ctx.fillRect(beamTL.x, rollY, beamTR.x - beamTL.x, rollH);
    ctx.strokeStyle = '#1f8f55';
    ctx.lineWidth = Math.max(2, rollH * 0.22);
    const spin = ((api.now / 140) % 1) * (rollH * 1.6);
    for (let sx2 = beamTL.x - rollH * 2; sx2 < beamTR.x + rollH * 2; sx2 += rollH * 1.1) {
      ctx.beginPath();
      ctx.moveTo(sx2 + spin, rollY);
      ctx.lineTo(sx2 + spin - rollH * 0.7, rollY + rollH);
      ctx.stroke();
    }
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.22 + 0.1 * Math.sin(api.now / 260);
    ctx.fillStyle = '#7ef0d0';
    ctx.beginPath();
    ctx.ellipse((nearL.x + nearR.x) / 2, (nearL.y + nearR.y) / 2, Math.abs(nearR.x - nearL.x) * 0.42, Math.abs(nearR.y - nearL.y) * 0.3 + 3, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    const arS = Math.max(3, Math.min(faceH * 0.19, Math.abs(beamTR.x - beamTL.x) * 0.1));
    const arX = (beamTL.x + beamTR.x) / 2;
    const arY = beamTL.y + faceH * 0.3;
    ctx.fillStyle = '#f4fffb';
    ctx.strokeStyle = '#1f8f55';
    ctx.lineWidth = Math.max(1.5, arS * 0.2);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(arX, arY + arS * 1.5);
    ctx.lineTo(arX - arS, arY + arS * 0.2);
    ctx.lineTo(arX - arS * 0.4, arY + arS * 0.2);
    ctx.lineTo(arX - arS * 0.4, arY - arS * 0.9);
    ctx.lineTo(arX + arS * 0.4, arY - arS * 0.9);
    ctx.lineTo(arX + arS * 0.4, arY + arS * 0.2);
    ctx.lineTo(arX + arS, arY + arS * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    // tall block, like a train carriage
    const g3 = ctx.createLinearGradient(0, nearTL.y, 0, nearL.y);
    g3.addColorStop(0, '#5b6b9c');
    g3.addColorStop(1, '#35406b');
    ctx.fillStyle = g3;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.25)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // a window band so it reads as a solid vehicle, not a wall
    const wy = nearTL.y + (nearL.y - nearTL.y) * 0.18;
    ctx.fillStyle = 'rgba(160,220,255,.55)';
    ctx.fillRect(nearL.x + (nearR.x - nearL.x) * 0.12, wy, (nearR.x - nearL.x) * 0.76, Math.abs(nearL.y - nearTL.y) * 0.2);
  }

  // top face
  ctx.beginPath();
  ctx.moveTo(nearTL.x, nearTL.y);
  ctx.lineTo(nearTR.x, nearTR.y);
  ctx.lineTo(farTR.x, farTR.y);
  ctx.lineTo(farTL.x, farTL.y);
  ctx.closePath();
  ctx.fillStyle = o.spec.kind === 'crate' ? '#e0a35a' : o.spec.kind === 'barrier' ? '#f0c95f' : o.spec.kind === 'gate' ? '#3ad08a' : '#c8394a';
  ctx.fill();

  // side face, gives the box its depth
  ctx.beginPath();
  ctx.moveTo(nearR.x, nearR.y);
  ctx.lineTo(farB.x + (farTR.x - nearR.x) * 0.2, farB.y);
  ctx.lineTo(farTR.x, farTR.y);
  ctx.lineTo(nearTR.x, nearTR.y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(0,0,0,.18)';
  ctx.fill();
}

/* ---------------- early cues ---------------- */
function arrowUp(ctx, x, y, s, col) {
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.lineTo(x + s * 0.8, y);
  ctx.lineTo(x + s * 0.32, y);
  ctx.lineTo(x + s * 0.32, y + s * 1.1);
  ctx.lineTo(x - s * 0.32, y + s * 1.1);
  ctx.lineTo(x - s * 0.32, y);
  ctx.lineTo(x - s * 0.8, y);
  ctx.closePath();
  ctx.fill();
}

function arrowDown(ctx, x, y, s, col) {
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(x, y + s);
  ctx.lineTo(x + s * 0.8, y);
  ctx.lineTo(x + s * 0.32, y);
  ctx.lineTo(x + s * 0.32, y - s * 1.1);
  ctx.lineTo(x - s * 0.32, y - s * 1.1);
  ctx.lineTo(x - s * 0.32, y);
  ctx.lineTo(x - s * 0.8, y);
  ctx.closePath();
  ctx.fill();
}

function chevron(ctx, x, y, s, dir, col) {
  ctx.strokeStyle = col;
  ctx.lineWidth = Math.max(3, s * 0.42);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < 2; i++) {
    const ox = x + dir * i * s * 0.9;
    ctx.beginPath();
    ctx.moveTo(ox - dir * s * 0.4, y - s * 0.7);
    ctx.lineTo(ox + dir * s * 0.4, y);
    ctx.lineTo(ox - dir * s * 0.4, y + s * 0.7);
    ctx.stroke();
  }
}

function drawCue(ctx, api, o) {
  const kind = o.spec.kind;
  const top = proj(api, laneX(o.lane), o.h, o.z);
  // the cue grows as the thing gets closer, so a far cue never covers a near one
  const s = clamp(top.s * 0.22, 4, 30);
  const near = clamp((FAR_Z - o.z) / 22, 0, 1);
  ctx.save();
  ctx.globalAlpha = 0.3 + 0.7 * near;
  const cx = top.x;
  const cy = top.y - s * 1.3;
  if (kind === 'gate') {
    arrowDown(ctx, cx, cy, s * 0.8, '#38e8ff');
    if (o.z < 11) {
      const rp = proj(api, laneX(o.lane), 0, o.z);
      charBody(ctx, api, rp.x, rp.y, clamp(rp.s * 0.24, 10, 30), { kind: g.kind, slide: 1, ph: 1.2, t: api.now / 1000 });
    }
  } else if (kind === 'block') {
    chevron(ctx, cx - s * 0.85, cy, s * 0.8, -1, '#ffd23f');
    chevron(ctx, cx + s * 0.85, cy, s * 0.8, 1, '#ffd23f');
  } else {
    arrowUp(ctx, cx, cy, s * 0.85, '#ffd23f');
  }
  ctx.restore();
}

/* ---------------- module ---------------- */
export default {
  id: 'dog',
  name: 'اجري يا كلب',
  emoji: '',
  color: '#7fc4f2',
  needs: 'pose',
  duration: DURATION,
  hasCalib: true,
  hasChars: true,
  quietHint: true,
  hint: 'قف قدام الكاميرا عشان أشوفك',
  instruction: '',

  init(api) {
    const saved = loadChar();
    const forcePick = !!this.pickOnStart;
    this.pickOnStart = false;
    g.kind = saved || 'dog';
    g.pickAt = 0;
    g.phase = (!saved || forcePick) ? 'pick' : 'teach';
    g.phaseAt = 0;
    g.scroll = 0;
    g.run = 0;
    g.dogX = 0;
    g.dogY = 0;
    g.vy = 0;
    g.air = false;
    g.slide = 0;
    g.stumble = 0;
    g.squash = 0;
    g.squash2 = 0;
    g.prep = 0;
    g.lastStep = 0;
    g.lookTurn = 0;
    g.blink = false;
    g.nextLook = 0;
    g.blinkAt = 0;
    g.lane = 1;
    g.obstacles = [];
    g.dust = [];
    g.nextAt = 0;
    g.metres = 0;
    g.dodges = 0;
    g.hits = 0;
    g.flash = 0;
    g.shake = 0;
    g.seen = false;
    g.anyPose = false;
    g.unread = 0;
    g.cal = {
      progress: 0, good: 0, n: 0, buf: [], msg: '', done: 0,
      hold: { head: 0, shoulders: 0, hips: 0, legs: 0 },
      parts: { head: false, shoulders: false, hips: false, legs: false }
    };
    g.base = { ok: false, shY: 0, shX: 0, torso: 0 };
    g.slideOn = false;
    g.slideHold = 0;
    g.slideDrop = 0;
    g.poseOk = false;
    g.jitter = 0;
    g.lastShY = null;
    g.lowLight = false;
    g.dim = 0;
    g.laneWant = 1;
    g.laneAt = 0;
    g.coins = [];
    g.coinCount = 0;
    g.target = TARGETS[api.level] || TARGETS.medium;
    g.won = false;
    g.winAt = 0;
    g.nextCoinAt = 0;
    g.knobs = knobs(api);
    // the clock waits while he gets into frame: the stand check is setup, not
    // part of his round
    if (api.holdClock) api.holdClock(true);
  },

  debug(api) {
    return {
      phase: g.phase,
      metres: Math.round(g.metres),
      dodges: g.dodges,
      hits: g.hits,
      score: api.score,
      lane: g.lane,
      kind: g.kind,
      coins: g.coinCount,
      target: g.target,
      won: g.won,
      coinList: g.coins.map((c) => ({ lane: c.lane, z: Math.round(c.z * 10) / 10 })),
      dogX: Math.round(g.dogX * 100) / 100,
      dogY: Math.round(g.dogY * 100) / 100,
      air: g.air,
      slide: Math.round(g.slide * 100) / 100,
      slideOn: g.slideOn,
      drop: Math.round(g.slideDrop * 100) / 100,
      jitter: Math.round(g.jitter * 100) / 100,
      poseOk: g.poseOk,
      lowLight: g.lowLight,
      base: g.base.ok ? { shY: Math.round(g.base.shY * 1000) / 1000, torso: Math.round(g.base.torso * 1000) / 1000 } : null,
      unread: Math.round(g.unread),
      calib: g.phase === 'calib'
        ? {
          progress: Math.round((g.cal.progress || 0) * 100) / 100,
          n: g.cal.n,
          good: Math.round(g.cal.good),
          done: !!g.cal.done,
          msg: g.cal.msg,
          parts: { ...g.cal.parts }
        }
        : null,
      obstacles: g.obstacles.map((o) => ({ kind: o.spec.kind, lane: o.lane, z: Math.round(o.z * 10) / 10, hit: !!o.hit, passed: !!o.passed })),
      knobs: g.knobs
    };
  },

  update(dt, api) {
    g.phaseAt += dt * 1000;
    // the picker and the teach card are reading time, not playing: the round
    // clock waits, so choosing a character never costs him part of his minute
    if ((g.phase === 'pick' || g.phase === 'teach') && api.holdClock) api.holdClock(true);
    if (g.phase === 'pick') {
      g.pickAt += dt;
      return;
    }
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.7);
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 2.6);
    if (g.squash > 0) g.squash = Math.max(0, g.squash - dt * 5);
    if (g.stumble > 0) g.stumble = Math.max(0, g.stumble - dt * 1.1);
    g.knobs = knobs(api);

    const pose = api.pose;
    const body = readBody(api);
    g.seen = !!(pose && pose.visible);
    g.anyPose = body.any;
    g.poseOk = body.ok;
    g.unread = body.ok ? 0 : g.unread + dt * 1000;

    // ---- the guided stand check: he lines himself up in the frame while the
    // checklist fills. Ten seconds is the ceiling, a good read finishes early.
    if (g.phase === 'calib') {
      g.scroll += dt * 3;
      g.run += dt * 0.6;
      g.slide = Math.max(0, g.slide - dt * 6);
      const c = g.cal;
      let full = true;
      for (const k of ['head', 'shoulders', 'hips', 'legs']) {
        c.hold[k] = body.parts[k] ? Math.min(PART_HOLD_MS, c.hold[k] + dt * 1000) : Math.max(0, c.hold[k] - dt * 1600);
        c.parts[k] = c.hold[k] >= PART_HOLD_MS;
        if (!c.parts[k]) full = false;
      }
      c.good = full ? c.good + dt * 1000 : Math.max(0, c.good - dt * 900);
      if (body.ok) {
        c.n += 1;
        c.buf.push({ sy: body.shY, sx: body.shX, tr: body.torso });
        if (c.buf.length > 40) c.buf.shift();
      }
      c.progress = clamp(g.phaseAt / CALIB_MAX_MS, 0, 1);
      c.msg = calibMessage(body);

      if (!c.done) {
        const enough = c.buf.length >= 12;
        if ((c.good >= CALIB_GOOD_MS && enough) || (g.phaseAt >= CALIB_MAX_MS && enough)) {
          applyCalib();
          c.done = api.now;
          api.boop && api.boop(660);
          api.success && api.success();
        } else if (g.phaseAt >= CALIB_MAX_MS + 2000) {
          // ten seconds and still nothing usable: start anyway, and leave the
          // slide switched off until he is readable
          if (enough) applyCalib(); else g.base.ok = false;
          c.done = api.now;
        }
      } else if (api.now - c.done > 800) {
        g.phase = 'play';
        g.phaseAt = 0;
        g.nextAt = api.now + 600;
        if (api.holdClock) api.holdClock(false);
      }
      return;
    }

    if (g.phase === 'play') {
      // how far his shoulders are below his own stand, in torso heights
      const drop = g.base.ok && body.ok ? (body.shY - g.base.shY) / body.torso : 0;
      g.slideDrop = drop;

      // landmarks that jump around mean the camera is guessing: believe nothing
      if (body.ok) {
        if (g.lastShY != null) {
          const d = Math.abs(body.shY - g.lastShY) / body.torso;
          g.jitter += (d - g.jitter) * 0.25;
        }
        g.lastShY = body.shY;
      } else {
        g.jitter = 0;
        g.lastShY = null;
      }
      const steady = body.ok && g.jitter < JITTER_MAX;
      g.lowLight = !body.ok || g.jitter >= JITTER_MAX;
      g.dim = g.lowLight ? g.dim + dt * 1000 : 0;

      // the slide: a real drop, held, with hysteresis, and standing by default
      if (!steady) {
        g.slideHold = 0;
        g.slideOn = false;
      } else if (!g.slideOn) {
        g.slideHold = drop > SLIDE_ON ? g.slideHold + dt * 1000 : 0;
        if (g.slideHold >= SLIDE_HOLD * 1000) g.slideOn = true;
      } else if (drop < SLIDE_OFF) {
        g.slideOn = false;
        g.slideHold = 0;
      }
      g.slide = g.slideOn ? Math.min(1, g.slide + dt * 11) : Math.max(0, g.slide - dt * 5);

      // let the stand drift with small shifts (the phone tilted a little, he
      // settled lower), but never while a duck is in progress, so a held
      // posture cannot stay a duck for the whole round
      if (steady && !g.slideOn && Math.abs(drop) < SLIDE_OFF) {
        // only the height drifts: his side of the screen is the lane, so the
        // centre has to stay where he calibrated it
        const k = clamp(dt * 0.9, 0, 0.06);
        g.base.shY += (body.shY - g.base.shY) * k;
        g.base.torso += (body.torso - g.base.torso) * k;
      }

      // the lane: his side of his own centre, dead zone in the middle, and a
      // side has to be held before the lane moves
      if (steady) {
        const off = ((body.shX - g.base.shX) * api.w) / Math.max(1, body.torso * api.h);
        const want = off < -LANE_DEAD ? 0 : off > LANE_DEAD ? 2 : 1;
        if (want !== g.laneWant) {
          g.laneWant = want;
          g.laneAt = api.now;
        }
        if (g.laneWant !== g.lane && api.now - g.laneAt >= LANE_HOLD_MS) {
          g.lane = g.laneWant;
          api.boop && api.boop(g.lane === 1 ? 440 : 520);
        }
      }
      g.dogX = lerp(g.dogX, laneX(g.lane), clamp(dt * 9, 0, 1));

      if (pose && pose.action === 'jump' && !g.air && g.prep <= 0 && g.dogY <= 0.01) g.prep = 0.1;
    }

    // a small crouch first, so the leap has anticipation
    if (g.prep > 0) {
      g.prep -= dt;
      if (g.prep <= 0 && !g.air && g.dogY <= 0.01) startJump(api);
    }
    if (g.squash2 > 0) {
      g.squash2 -= dt;
      if (g.squash2 <= 0) g.squash = 0.5;
    }

    if (g.air) {
      const gr = (8 * JUMP_H) / (JUMP_T * JUMP_T);
      g.vy -= gr * dt;
      g.dogY += g.vy * dt;
      if (g.dogY <= 0) {
        g.dogY = 0;
        g.vy = 0;
        g.air = false;
        g.squash = 1;
        g.squash2 = 0.13;
        dust(api, 9, 1.2);
        api.tone && api.tone(150, 0.07, 'sine', 0.09, 1);
      }
    }

    if (g.phase === 'teach') {
      g.scroll += dt * 3;
      g.run += dt;
      if (g.phaseAt > 3000) {
        g.phase = 'calib';
        g.phaseAt = 0;
        g.cal = {
          progress: 0, good: 0, n: 0, buf: [], msg: '', done: 0,
          hold: { head: 0, shoulders: 0, hips: 0, legs: 0 },
          parts: { head: false, shoulders: false, hips: false, legs: false }
        };
      }
      return;
    }

    const sp = 8.4 * (g.knobs.speed || 1) * (g.stumble > 0 ? 0.55 : 1);
    g.scroll += sp * dt;
    g.run += dt;
    g.metres += sp * dt * 1.6;

    // a puff of dust on each footfall, not on a timer
    const stepPhase = g.run * 12;
    if (!g.air && g.slide < 0.3 && g.dogY <= 0.01 && g.stumble <= 0) {
      const step = Math.floor(stepPhase / Math.PI);
      if (step !== g.lastStep) {
        g.lastStep = step;
        dust(api, 1, 0.55);
      }
    }

    // a glance to the side now and then, with a blink, so it feels alive
    if (api.now > g.nextLook) {
      g.lookUntil = api.now + 720;
      g.nextLook = api.now + rand(3200, 5600);
      g.blinkAt = api.now + 500;
    }
    g.lookTurn = api.now < (g.lookUntil || 0) ? Math.sin(((g.lookUntil - api.now) / 720) * Math.PI) * 0.32 : 0;
    g.blink = !!g.blinkAt && api.now > g.blinkAt && api.now < g.blinkAt + 130;

    for (let i = g.dust.length - 1; i >= 0; i--) {
      const d = g.dust[i];
      d.life -= dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vy += 180 * dt;
      if (d.life <= 0) g.dust.splice(i, 1);
    }

    if (api.now >= g.nextAt) spawn(api);
    if (api.now >= g.nextCoinAt) spawnCoins(api);

    for (let i = g.coins.length - 1; i >= 0; i--) {
      const c = g.coins[i];
      c.z -= sp * dt;
      c.spin += dt * 7;
      if (!c.taken && Math.abs(laneX(c.lane) - g.dogX) < 0.55 && Math.abs(c.z - DOG_Z) < 0.62) {
        c.taken = true;
        g.coinCount += 1;
        // the HUD counter is the coin count, so it moves as he collects
        if (api.setScore) api.setScore(g.coinCount);
        api.tone && api.tone(1240, 0.05, 'sine', 0.05, 1);
        const p = proj(api, laneX(c.lane), c.y, c.z);
        sparkle(p.x, p.y, { count: 4 });
        if (!g.won && g.coinCount >= g.target) {
          g.won = true;
          g.winAt = api.now;
          api.success && api.success();
          burst(api.w / 2, api.h * 0.4, { count: 22 });
        }
      }
      if (c.taken || c.z < NEAR_Z - 1) g.coins.splice(i, 1);
    }

    // obstacles come toward the camera
    for (let i = g.obstacles.length - 1; i >= 0; i--) {
      const o = g.obstacles[i];
      o.z -= sp * dt;
      if (!o.resolved && o.z <= DOG_Z + 0.35 && o.z >= DOG_Z - 1.1) {
        const sameLane = Math.abs(laneX(o.lane) - g.dogX) < 0.55;
        if (sameLane) {
          o.resolved = true;
          let clear = false;
          if (o.spec.kind === 'gate') clear = g.slide > 0.45 && g.dogY < 0.25;
          else if (o.spec.kind === 'block') clear = false;
          else clear = g.dogY > o.h * 0.85;
          if (clear) {
            o.passed = true;
            g.dodges += 1;
            // dodges are counted for the result card, not as the headline number
            g.dodges += 0;
            api.success && api.success();
            sparkle(proj(api, laneX(o.lane), o.h, o.z).x, proj(api, laneX(o.lane), o.h, o.z).y, { count: 7 });
          } else {
            o.hit = true;
            g.hits += 1;
            g.flash = 1;
            g.shake = 1;
            g.stumble = 1;
            api.fail && api.fail();
            dust(api, 10, 1.4);
          }
        } else {
          o.resolved = true;
          o.passed = true;
        }
      }
      if (o.z < NEAR_Z - 1.5) g.obstacles.splice(i, 1);
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const t = api.now / 1000;

    ctx.save();
    if (g.shake > 0) {
      ctx.translate(Math.sin(api.now / 18) * 14 * g.shake, Math.sin(api.now / 13) * 5 * g.shake);
    }

    drawSky(ctx, api);
    drawRoad(ctx, api);

    // obstacles and coins, farthest first so nearer things cover them
    const sorted = g.obstacles.slice().sort((a, b) => b.z - a.z);
    const items = [];
    for (const o of g.obstacles) if (o.z >= NEAR_Z - 1 && o.z <= FAR_Z + 8) items.push({ z: o.z, o });
    for (const c of g.coins) if (c.z >= NEAR_Z - 1 && c.z <= FAR_Z + 12) items.push({ z: c.z, c });
    items.sort((a, b) => b.z - a.z);
    for (const it of items) {
      if (it.o) drawObstacle(ctx, api, it.o);
      else drawCoin(ctx, api, it.c);
    }

    // what to do with each obstacle, announced from far away: only the nearest
    // thing in a lane gets a cue, so a far cue never lands on a near object
    const cueFor = [null, null, null];
    for (const o of sorted) {
      if (o.z < DOG_Z + 2.2 || o.z > FAR_Z + 8) continue;
      const cur = cueFor[o.lane];
      if (!cur || o.z < cur.z) cueFor[o.lane] = o;
    }
    for (const o of cueFor) if (o) drawCue(ctx, api, o);

    // dust behind the dog
    for (const d of g.dust) {
      ctx.globalAlpha = clamp(d.life / d.max, 0, 1) * 0.55;
      ctx.fillStyle = '#d9cbb0';
      api.roundRect(ctx, d.x - d.r, d.y - d.r * 0.7, d.r * 2, d.r * 1.4, d.r * 0.7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    if (g.phase !== 'teach' && g.phase !== 'pick') drawDog(ctx, api, t);

    ctx.restore();

    // ---- hud ----
    const pillY = Math.max(88, h * 0.105);
    if (g.phase === 'play') {
      ctx.save();
      ctx.fillStyle = 'rgba(16,26,46,.62)';
      api.roundRect(ctx, 14, pillY, 128, 40, 20);
      ctx.fill();
      ctx.fillStyle = '#fff8ec';
      ctx.font = '800 17px ' + FONT;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(Math.round(g.metres) + ' متر', 14 + 112, pillY + 21);
      ctx.restore();

      // which camera is feeding the game, so the toggle is visible at a glance
      if (api.camFacing) {
        const rear = api.camFacing === 'environment';
        const label = rear ? 'كاميرا خلفية' : 'كاميرا أمامية';
        ctx.save();
        ctx.font = '800 14px ' + FONT;
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(16,26,46,.62)';
        api.roundRect(ctx, 14, pillY + 48, tw + 28, 32, 16);
        ctx.fill();
        ctx.fillStyle = rear ? '#39e0b0' : 'rgba(255,248,236,.9)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 14 + (tw + 28) / 2, pillY + 65);
        ctx.restore();
      }

      // coins, and the round target he is chasing
      const coinX = 150;
      ctx.save();
      ctx.font = '800 17px ' + FONT;
      ctx.fillStyle = 'rgba(16,26,46,.62)';
      api.roundRect(ctx, coinX, pillY, 98, 40, 20);
      ctx.fill();
      ctx.fillStyle = '#f0a92b';
      ctx.beginPath();
      ctx.ellipse(coinX + 25, pillY + 20, 8.5, 12, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffd964';
      ctx.beginPath();
      ctx.ellipse(coinX + 25, pillY + 20, 5, 7.5, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#fff8ec';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(g.coinCount), coinX + 86, pillY + 21);
      ctx.restore();

      const tpY = pillY + 88;
      ctx.save();
      ctx.font = '800 15px ' + FONT;
      const tLabel = 'اجمع ' + g.target + ' كوين';
      const tW = ctx.measureText(tLabel).width;
      const tpW = Math.max(178, tW + 34);
      ctx.fillStyle = 'rgba(16,26,46,.62)';
      api.roundRect(ctx, 14, tpY, tpW, 48, 16);
      ctx.fill();
      ctx.fillStyle = g.won ? '#39e0b0' : '#fff8ec';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(g.won ? 'خلصت التحدي!' : tLabel, 14 + tpW - 16, tpY + 16);
      const barW = tpW - 32;
      ctx.fillStyle = 'rgba(255,248,236,.18)';
      api.roundRect(ctx, 30, tpY + 31, barW, 9, 4.5);
      ctx.fill();
      const tFill = clamp(g.coinCount / g.target, 0, 1);
      ctx.fillStyle = g.won ? '#39e0b0' : '#ffd23f';
      api.roundRect(ctx, 30, tpY + 31, Math.max(6, barW * tFill), 9, 4.5);
      ctx.fill();
      ctx.restore();

      // a short win moment when the target lands
      if (g.won && api.now - g.winAt < 1900) {
        const k = clamp((api.now - g.winAt) / 1900, 0, 1);
        ctx.save();
        ctx.globalAlpha = 1 - k * 0.55;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(16,26,46,.72)';
        const bw = Math.min(w - 60, 250);
        api.roundRect(ctx, (w - bw) / 2, h * 0.34 - 30, bw, 60, 20);
        ctx.fill();
        ctx.strokeStyle = '#39e0b0';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#39e0b0';
        ctx.font = '900 22px ' + FONT;
        ctx.fillText('كسبت ' + g.target + ' كوين!', w / 2, h * 0.34);
        ctx.restore();
      }

      // what the game thinks his body is doing, so a wrong read is visible
      const laneWord = g.lane === 0 ? 'شمال' : g.lane === 2 ? 'يمين' : 'وسط';
      const chips = [
        { text: g.slideOn ? 'نايم' : 'واقف', col: g.slideOn ? '#39e0b0' : '#fff8ec' },
        { text: laneWord, col: '#fff8ec' }
      ];
      let chipY = h - 222;
      ctx.save();
      ctx.font = '800 17px ' + FONT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      let chipW = 74;
      for (const c of chips) {
        const tw = ctx.measureText(c.text).width;
        chipW = Math.max(74, tw + 34);
        ctx.fillStyle = 'rgba(16,26,46,.74)';
        api.roundRect(ctx, 14, chipY, chipW, 38, 19);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,248,236,.22)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = c.col;
        ctx.fillText(c.text, 14 + chipW / 2, chipY + 20);
        chipY += 46;
      }
      // how far his shoulders are below his own stand, against the slide line
      const mw = chipW;
      const mh = 10;
      const mv = clamp((g.slideDrop || 0) / (SLIDE_ON * 1.4), 0, 1);
      ctx.fillStyle = 'rgba(16,26,46,.66)';
      api.roundRect(ctx, 14, chipY + 4, mw, mh, 5);
      ctx.fill();
      ctx.fillStyle = g.slideOn ? '#39e0b0' : '#7fc4f2';
      api.roundRect(ctx, 14, chipY + 4, Math.max(6, mw * mv), mh, 5);
      ctx.fill();
      ctx.restore();

      // no nagging: once he is calibrated the game plays on whatever it can see,
      // legs or no legs. A hint only shows if the body has been unreadable for
      // a whole second, and it sits in the HUD slot, never as a big overlay.
      const msg = g.unread > QUIET_MS
        ? (g.anyPose ? 'النور وحش شوية، قرب من الكاميرا' : 'قف قدام الكاميرا')
        : null;
      if (msg) {
        ctx.save();
        ctx.font = '800 17px ' + FONT;
        const tw = ctx.measureText(msg).width;
        ctx.fillStyle = 'rgba(16,26,46,.72)';
        api.roundRect(ctx, w / 2 - (tw + 40) / 2, pillY, tw + 40, 40, 20);
        ctx.fill();
        ctx.fillStyle = '#ffd23f';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(msg, w / 2, pillY + 21);
        ctx.restore();
      }
    }

    if (g.flash > 0) {
      ctx.fillStyle = api.hexA('#ff6b6b', g.flash * 0.3);
      ctx.fillRect(0, 0, w, h);
    }

    if (g.phase === 'teach') this.drawTeach(ctx, api);
    if (g.phase === 'calib') this.drawCalib(ctx, api);
    if (g.phase === 'pick') this.drawPick(ctx, api);
  },

  // Who he plays as: six cards in a row, the chosen one edged in green.
  drawPick(ctx, api) {
    const w = api.w;
    const h = api.h;
    const F = FONT;
    ctx.save();
    ctx.fillStyle = 'rgba(10,17,34,.9)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.075, 30)) + 'px ' + F;
    ctx.fillText('مين ييجي معاك؟', w / 2, h * 0.235);
    ctx.fillStyle = 'rgba(255,248,236,.8)';
    ctx.font = '800 ' + Math.round(Math.min(w * 0.042, 16)) + 'px ' + F;
    ctx.fillText('دوس على اللي يعجبك', w / 2, h * 0.285);

    for (const c of pickRects(api)) {
      const sel = c.id === g.kind;
      ctx.fillStyle = sel ? 'rgba(57,224,176,.16)' : 'rgba(16,26,46,.85)';
      api.roundRect(ctx, c.x, c.y, c.w, c.h, 14);
      ctx.fill();
      ctx.strokeStyle = sel ? '#39e0b0' : 'rgba(255,248,236,.22)';
      ctx.lineWidth = sel ? 3 : 1.5;
      ctx.stroke();
      charBody(ctx, api, c.x + c.w / 2, c.y + c.h * 0.64, c.w * 0.44, {
        kind: c.id, ph: g.pickAt * 3.4, t: g.pickAt, slide: 0, air: false, blink: false
      });
      // a dark strip behind the name, so it never sits on the character's feet
      ctx.fillStyle = 'rgba(10,17,34,.78)';
      api.roundRect(ctx, c.x + 3, c.y + c.h - 25, c.w - 6, 22, 9);
      ctx.fill();
      ctx.fillStyle = sel ? '#39e0b0' : '#fff8ec';
      ctx.font = '800 ' + Math.round(Math.min(c.w * 0.25, 13)) + 'px ' + F;
      ctx.fillText(c.name, c.x + c.w / 2, c.y + c.h - 14);
    }
    ctx.restore();
  },

  // The stand check: a dim silhouette shows where his body needs to be, a
  // checklist says which parts the camera can see right now, and one line says
  // exactly what to do about whatever is missing.
  drawCalib(ctx, api) {
    const w = api.w;
    const h = api.h;
    const c = g.cal;
    const F = FONT;
    const seenCol = '#39e0b0';

    ctx.save();
    ctx.fillStyle = 'rgba(10,17,34,.88)';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.075, 30)) + 'px ' + F;
    ctx.fillText('قف في النص', w / 2, h * 0.135);
    ctx.fillStyle = 'rgba(255,248,236,.8)';
    ctx.font = '800 ' + Math.round(Math.min(w * 0.042, 16)) + 'px ' + F;
    ctx.fillText('باخد مقاس جسمك عشان اللعبة تفهمك', w / 2, h * 0.175);

    // ---- the silhouette: where the head, shoulders, hips and feet need to be
    const bx = w * 0.36;
    const top = h * 0.225;
    const headH = h * 0.075;
    const shY = h * 0.325;
    const hipY = h * 0.505;
    const ankleY = h * 0.755;
    const shW = w * 0.115;
    const hipW = w * 0.085;
    const on = (k) => (c.parts[k] ? seenCol : 'rgba(255,248,236,.3)');
    const fillFor = (k) => (c.parts[k] ? 'rgba(57,224,176,.18)' : 'rgba(255,248,236,.06)');
    const strokeFor = (k) => (c.parts[k] ? seenCol : 'rgba(255,248,236,.3)');

    // legs first, so the torso sits over them
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(7, w * 0.022);
    for (const side of [-1, 1]) {
      ctx.strokeStyle = strokeFor('legs');
      ctx.beginPath();
      ctx.moveTo(bx + side * hipW * 0.7, hipY);
      ctx.lineTo(bx + side * hipW * 0.55, ankleY);
      ctx.stroke();
      ctx.fillStyle = fillFor('legs');
      api.roundRect(ctx, bx + side * hipW * 0.55 - w * 0.035, ankleY - 4, w * 0.07, h * 0.022, 6);
      ctx.fill();
      ctx.strokeStyle = strokeFor('legs');
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineWidth = Math.max(7, w * 0.022);
    }

    // torso from shoulders to hips
    ctx.beginPath();
    ctx.moveTo(bx - shW, shY);
    ctx.lineTo(bx + shW, shY);
    ctx.lineTo(bx + hipW, hipY);
    ctx.lineTo(bx - hipW, hipY);
    ctx.closePath();
    ctx.fillStyle = fillFor(c.parts.hips || c.parts.shoulders ? (c.parts.hips ? 'hips' : 'shoulders') : 'x');
    ctx.fill();
    ctx.strokeStyle = strokeFor(c.parts.hips ? 'hips' : 'shoulders');
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // arms: short and angled out, so they never read as a second pair of legs
    ctx.lineWidth = Math.max(5, w * 0.015);
    ctx.strokeStyle = 'rgba(255,248,236,.22)';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(bx + side * shW, shY + h * 0.008);
      ctx.lineTo(bx + side * shW * 1.42, hipY - h * 0.055);
      ctx.stroke();
    }

    // head
    const hw = headH * 0.82;
    ctx.fillStyle = fillFor('head');
    api.roundRect(ctx, bx - hw / 2, top, hw, headH, headH * 0.34);
    ctx.fill();
    ctx.strokeStyle = strokeFor('head');
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // ---- the checklist, one row per part, right to left
    const rows = [
      { k: 'head', t: 'الراس' },
      { k: 'shoulders', t: 'الكتفين' },
      { k: 'hips', t: 'الوسط' },
      { k: 'legs', t: 'الرجلين' }
    ];
    const rowY = h * 0.285;
    const rowGap = h * 0.082;
    ctx.textAlign = 'right';
    ctx.font = '800 ' + Math.round(Math.min(w * 0.05, 19)) + 'px ' + F;
    rows.forEach((r, i) => {
      const y = rowY + i * rowGap;
      const done = !!c.parts[r.k];
      const bxs = w - 22 - 26;
      ctx.fillStyle = done ? 'rgba(57,224,176,.22)' : 'rgba(255,248,236,.08)';
      api.roundRect(ctx, bxs, y - 13, 26, 26, 8);
      ctx.fill();
      ctx.strokeStyle = done ? seenCol : 'rgba(255,248,236,.28)';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (done) {
        ctx.strokeStyle = seenCol;
        ctx.lineWidth = 3.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(bxs + 7, y + 1);
        ctx.lineTo(bxs + 11, y + 6);
        ctx.lineTo(bxs + 19, y - 6);
        ctx.stroke();
      }
      ctx.fillStyle = done ? '#fff8ec' : 'rgba(255,248,236,.5)';
      ctx.fillText(r.t, bxs - 10, y);
    });

    // ---- how the hold is going, and the ceiling he has left
    const bw = Math.min(w - 64, 300);
    const bxp = (w - bw) / 2;
    const byp = h * 0.815;
    const holdFill = clamp(c.good / CALIB_GOOD_MS, 0, 1);
    ctx.fillStyle = 'rgba(255,248,236,.16)';
    api.roundRect(ctx, bxp, byp, bw, 12, 6);
    ctx.fill();
    if (holdFill > 0) {
      ctx.fillStyle = seenCol;
      api.roundRect(ctx, bxp, byp, Math.max(10, bw * holdFill), 12, 6);
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.font = '800 ' + Math.round(Math.min(w * 0.045, 17)) + 'px ' + F;
    if (c.done) {
      ctx.fillStyle = seenCol;
      ctx.font = '900 ' + Math.round(Math.min(w * 0.09, 34)) + 'px ' + F;
      ctx.fillText('تمام!', w / 2, h * 0.885);
      // a tick over the whole figure
      ctx.strokeStyle = seenCol;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bx - w * 0.06, hipY - h * 0.03);
      ctx.lineTo(bx - w * 0.01, hipY + h * 0.03);
      ctx.lineTo(bx + w * 0.09, hipY - h * 0.08);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#fff8ec';
      const left = Math.max(0, Math.ceil((CALIB_MAX_MS - g.phaseAt) / 1000));
      ctx.fillText(c.msg || 'قف قدام الكاميرا', w / 2, h * 0.885);
      ctx.fillStyle = 'rgba(255,248,236,.55)';
      ctx.font = '800 ' + Math.round(Math.min(w * 0.038, 14)) + 'px ' + F;
      ctx.fillText('لسه ' + left + ' ثانية', w / 2, h * 0.925);
    }
    ctx.restore();
  },

  drawTeach(ctx, api) {
    const w = api.w;
    const h = api.h;
    const F = FONT;
    ctx.save();
    ctx.fillStyle = 'rgba(10,17,34,.95)';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.085, 34)) + 'px ' + F;
    ctx.fillText('إزاي تلعب', w / 2, h * 0.13);

    // Two columns: the picture on the right, its label on the left, one row each.
    const colRight = w * 0.95;
    const colLeft = w * 0.06;
    const labelRight = w * 0.56;
    const rows = [h * 0.31, h * 0.5, h * 0.68];

    const label = (text, y, size) => {
      let px = size;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = '800 ' + px + 'px ' + F;
      let guard = 0;
      while (ctx.measureText(text).width > labelRight - colLeft && px > 11 && guard++ < 20) {
        px -= 1;
        ctx.font = '800 ' + px + 'px ' + F;
      }
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(text, labelRight, y);
    };

    // row 1: three lanes from above, the dog in the middle, arrows either side
    const laneW = w * 0.088;
    const laneH = h * 0.082;
    const midX = colRight - laneW * 1.75;
    const y1 = rows[0];
    for (let i = 0; i < 3; i++) {
      const x = midX + (i - 1) * laneW * 1.06;
      ctx.fillStyle = i === 1 ? '#5c6472' : '#464d59';
      api.roundRect(ctx, x - laneW / 2, y1 - laneH / 2, laneW, laneH, 6);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,246,205,.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    charBody(ctx, api, midX, y1 + laneH * 0.46, laneW * 0.5, { kind: g.kind, ph: 0.7, t: api.now / 1000, slide: 0, air: false });
    ctx.strokeStyle = '#39e0b0';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    for (const side of [-1, 1]) {
      const ax = midX + side * laneW * 1.85;
      const ay = y1;
      ctx.beginPath();
      ctx.moveTo(ax - side * 7, ay);
      ctx.lineTo(ax + side * 7, ay);
      ctx.moveTo(ax + side * 2, ay - 5);
      ctx.lineTo(ax + side * 7, ay);
      ctx.lineTo(ax + side * 2, ay + 5);
      ctx.stroke();
    }
    label('اتحرك يمين وشمال تغيّر الحارة', y1, Math.min(w * 0.043, 16));

    // row 2: a crate with an up arrow
    const y2 = rows[1];
    const cw = w * 0.11;
    const cxp = colRight - cw * 0.8;
    ctx.fillStyle = '#c98b3f';
    api.roundRect(ctx, cxp - cw / 2, y2 - cw * 0.32, cw, cw * 0.64, 5);
    ctx.fill();
    ctx.strokeStyle = '#8f5f26';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cxp - cw / 2 + 2, y2);
    ctx.lineTo(cxp + cw / 2 - 2, y2);
    ctx.moveTo(cxp - cw * 0.18, y2 - cw * 0.32 + 2);
    ctx.lineTo(cxp - cw * 0.18, y2);
    ctx.moveTo(cxp + cw * 0.18, y2);
    ctx.lineTo(cxp + cw * 0.18, y2 + cw * 0.32 - 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 5;
    const axp = cxp - cw * 1.15;
    ctx.beginPath();
    ctx.moveTo(axp, y2 + cw * 0.45);
    ctx.lineTo(axp, y2 - cw * 0.42);
    ctx.moveTo(axp - 6, y2 - cw * 0.28);
    ctx.lineTo(axp, y2 - cw * 0.46);
    ctx.lineTo(axp + 6, y2 - cw * 0.28);
    ctx.stroke();
    label('انط فوق الصندوق', y2, Math.min(w * 0.043, 16));

    // row 3: a gate with a down arrow
    const y3 = rows[2];
    const gw = w * 0.11;
    const gxp = colRight - gw * 0.8;
    const postW = Math.max(4, gw * 0.1);
    ctx.fillStyle = '#8d93a1';
    ctx.fillRect(gxp - gw / 2, y3 - gw * 0.5, postW, gw);
    ctx.fillRect(gxp + gw / 2 - postW, y3 - gw * 0.5, postW, gw);
    ctx.fillStyle = '#2fbf71';
    api.roundRect(ctx, gxp - gw / 2, y3 - gw * 0.5, gw, gw * 0.22, 3);
    ctx.fill();
    ctx.fillStyle = '#e8a34a';
    api.roundRect(ctx, gxp - gw * 0.34, y3 + gw * 0.24, gw * 0.68, gw * 0.16, gw * 0.08);
    ctx.fill();
    ctx.strokeStyle = '#39b6ff';
    ctx.lineWidth = 5;
    const adp = gxp - gw * 1.15;
    ctx.beginPath();
    ctx.moveTo(adp, y3 - gw * 0.45);
    ctx.lineTo(adp, y3 + gw * 0.4);
    ctx.moveTo(adp - 6, y3 + gw * 0.26);
    ctx.lineTo(adp, y3 + gw * 0.44);
    ctx.lineTo(adp + 6, y3 + gw * 0.26);
    ctx.stroke();
    label('انزل تحت البوابة', y3, Math.min(w * 0.043, 16));

    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,248,236,.9)';
    ctx.font = '800 ' + Math.round(Math.min(w * 0.042, 16)) + 'px ' + F;
    ctx.fillText('جسمك هو اللي بيحرّك ' + charCfg(g.kind).name, w / 2, h * 0.83);
    ctx.restore();
  },

  // A tap on the picker. main.js forwards stage taps for games that want them.
  tap(x, y, api) {
    if (g.phase !== 'pick') return;
    for (const c of pickRects(api)) {
      if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
        this.pick(c.id, api);
        return;
      }
    }
  },

  // Choose a character. Remembered, and it starts the round if he was picking.
  pick(kind, api) {
    g.kind = charCfg(kind).id;
    saveChar(g.kind);
    if (api && api.boop) api.boop(620);
    if (g.phase === 'pick') {
      g.phase = 'teach';
      g.phaseAt = 0;
    }
  },

  chars() { return CHARS.map((c) => c.id); },

  // Re-run the stand check mid-round, from the button in the HUD: no restart,
  // no lost score, and the clock waits while he lines up again.
  recalibrate(api) {
    g.phase = 'calib';
    g.phaseAt = 0;
    g.cal = {
      progress: 0, good: 0, n: 0, buf: [], msg: '', done: 0,
      hold: { head: 0, shoulders: 0, hips: 0, legs: 0 },
      parts: { head: false, shoulders: false, hips: false, legs: false }
    };
    g.base = { ok: false, shY: 0, shX: 0, torso: 0 };
    g.slideOn = false;
    g.slideHold = 0;
    g.slideDrop = 0;
    g.slide = 0;
    g.laneWant = g.lane;
    g.lastShY = null;
    g.jitter = 0;
    g.unread = 0;
    g.obstacles = [];
    g.nextAt = 0;
    if (api && api.holdClock) api.holdClock(true);
  },

  cleanup(api) {
    g.obstacles = [];
    g.dust = [];
    if (api && api.holdClock) api.holdClock(false);
  },

  // The round is judged on the coin target, not on the distance score, so a
  // child always has something to win. Coins are a clean number, ready to be
  // persisted later without changing this shape.
  result(score) {
    const coins = g.coinCount;
    const target = g.target;
    const won = coins >= target;
    const stars = won ? 3 : coins >= Math.round(target * 0.6) ? 2 : 1;
    return {
      stars,
      coins,
      title: won ? 'كسبت التحدي!' : stars === 2 ? 'قربت أوي!' : 'لعب حلو!',
      big: String(coins),
      unit: 'كوين',
      badge: won ? 'كسبت ' + target + ' كوين' : '',
      lines: [
        { label: 'كوين', value: coins + ' من ' + target },
        { label: 'مسافة', value: Math.round(g.metres) + ' متر' },
        { label: 'عوائق عدّيتها', value: String(g.dodges) }
      ]
    };
  }
};
