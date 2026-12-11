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
const CALIB_MS = 2000;     // he stands still this long and we learn his stand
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
  framing: 'none',
  seenAt: 0,
  // what his body is doing, measured against his own stand (see readBody)
  cal: { n: 0, sy: 0, sx: 0, tr: 0, progress: 0 },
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
  knobs: { approach: 1.8, gap: 0.5, speed: 1 }
};

function knobs(api) {
  return (api.diff && api.diff.dog) || { approach: 1.8, gap: 0.5, speed: 1 };
}

// His body as the game needs it: heights in units of his own torso, so the
// same duck reads the same on a phone held near or far, tall child or small.
function readBody(api) {
  const out = { ok: false, shY: 0, shX: 0, hipY: 0, torso: 0, conf: 0 };
  const pose = api.pose;
  if (!pose || !pose.visible) return out;
  const w = api.w || 1;
  const h = api.h || 1;
  const pts = pose.points || [];
  let shY, shX, hipY;
  if (pts.length >= 25 && pts[11] && pts[12] && pts[23] && pts[24]) {
    shY = (pts[11].y + pts[12].y) / 2 / h;
    shX = (pts[11].x + pts[12].x) / 2 / w;
    hipY = (pts[23].y + pts[24].y) / 2 / h;
  } else if (pose.shoulder && pose.hip) {
    shY = pose.shoulder.y / h;
    shX = pose.shoulder.x / w;
    hipY = pose.hip.y / h;
  } else {
    return out;
  }
  out.shY = shY;
  out.shX = shX;
  out.hipY = hipY;
  out.torso = hipY - shY;
  out.conf = pose.confidence == null ? 1 : pose.confidence;
  out.ok = out.conf >= POSE_MIN_VIS && out.torso >= 0.03;
  return out;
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

// The dog, drawn from behind at a given point and scale. Shared by the game and
// the teach card so the icon is the same animal.
function dogBody(ctx, api, x, y, s, st) {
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

  const fur = '#e8a34a';
  const furDark = '#c9822f';
  const cream = '#ffe0b3';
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

  ctx.fillStyle = fur;
  api.roundRect(ctx, -bodyW / 2, bodyY, bodyW, bodyH, bodyH * 0.42);
  ctx.fill();
  // a lighter strip down the back, so the rump reads as fur and not a flat panel
  ctx.fillStyle = 'rgba(255,224,179,.26)';
  api.roundRect(ctx, -bodyW * 0.12, bodyY + bodyH * 0.16, bodyW * 0.24, bodyH * 0.6, bodyH * 0.16);
  ctx.fill();

  // tail: out to the side of the rump, swinging with a wide wag
  const wagA = Math.sin(ph * 1.7) * 0.3 + Math.sin(ph * 0.8) * 0.1;
  ctx.save();
  ctx.translate(bodyW * 0.3, bodyY + bodyH * 0.6);
  ctx.rotate(-0.8 + wagA);
  ctx.lineCap = 'round';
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
  ctx.restore();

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
  ctx.fillStyle = fur;
  api.roundRect(ctx, -headR, -headR, headR * 2, headR * 1.9, headR * 0.75);
  ctx.fill();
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
  ctx.fillStyle = '#ff4d6d';
  api.roundRect(ctx, -headR * 0.85, headR * 0.55, headR * 1.7, headR * 0.32, headR * 0.14);
  ctx.fill();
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

  dogBody(ctx, api, p.x, p.y, s, {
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
      dogBody(ctx, api, rp.x, rp.y, clamp(rp.s * 0.24, 10, 30), { slide: 1, ph: 1.2, t: api.now / 1000 });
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
  hint: 'ابعد خطوة لورا عشان نشوف جسمك كله',
  instruction: '',

  init(api) {
    g.phase = 'teach';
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
    g.framing = 'none';
    g.seenAt = 0;
    g.cal = { n: 0, sy: 0, sx: 0, tr: 0, progress: 0 };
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
    g.knobs = knobs(api);
  },

  debug(api) {
    return {
      phase: g.phase,
      metres: Math.round(g.metres),
      dodges: g.dodges,
      hits: g.hits,
      score: api.score,
      lane: g.lane,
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
      calib: g.phase === 'calib' ? { progress: Math.round((g.cal.progress || 0) * 100) / 100, n: g.cal.n } : null,
      obstacles: g.obstacles.map((o) => ({ kind: o.spec.kind, lane: o.lane, z: Math.round(o.z * 10) / 10, hit: !!o.hit, passed: !!o.passed })),
      knobs: g.knobs
    };
  },

  update(dt, api) {
    g.phaseAt += dt * 1000;
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.7);
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 2.6);
    if (g.squash > 0) g.squash = Math.max(0, g.squash - dt * 5);
    if (g.stumble > 0) g.stumble = Math.max(0, g.stumble - dt * 1.1);
    g.knobs = knobs(api);

    const pose = api.pose;
    const body = readBody(api);
    g.seen = !!(pose && pose.visible);
    g.poseOk = body.ok;
    if (g.seen) {
      g.framing = pose.framing || 'good';
      g.seenAt = api.now;
    } else if (api.now - g.seenAt > 1400) {
      g.framing = 'none';
    }

    // ---- his stand: two seconds of standing still, so the slide can be a
    // measured drop from it instead of a guess
    if (g.phase === 'calib') {
      g.scroll += dt * 3;
      g.run += dt * 0.6;
      g.slide = Math.max(0, g.slide - dt * 6);
      if (body.ok) {
        g.cal.n += 1;
        g.cal.sy += body.shY;
        g.cal.sx += body.shX;
        g.cal.tr += body.torso;
      }
      g.cal.progress = clamp(g.phaseAt / CALIB_MS, 0, 1);
      const need = Math.round((CALIB_MS / 1000) * 15);
      if (g.phaseAt >= CALIB_MS && g.cal.n >= need) {
        g.base.shY = g.cal.sy / g.cal.n;
        g.base.shX = g.cal.sx / g.cal.n;
        g.base.torso = g.cal.tr / g.cal.n;
        g.base.ok = true;
        g.phase = 'play';
        g.phaseAt = 0;
        g.nextAt = api.now + 700;
        api.boop && api.boop(660);
      } else if (g.phaseAt >= CALIB_MS * 2.4) {
        // he never stood clear: play anyway, but never guess a slide
        g.base.ok = false;
        g.phase = 'play';
        g.phaseAt = 0;
        g.nextAt = api.now + 700;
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
      if (g.phaseAt > 3000) { g.phase = 'calib'; g.phaseAt = 0; g.cal = { n: 0, sy: 0, sx: 0, tr: 0, progress: 0 }; }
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
            api.add(1);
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

    // obstacles, farthest first so nearer ones cover them
    const sorted = g.obstacles.slice().sort((a, b) => b.z - a.z);
    for (const o of sorted) {
      if (o.z < NEAR_Z - 1 || o.z > FAR_Z + 8) continue;
      drawObstacle(ctx, api, o);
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

    if (g.phase !== 'teach') drawDog(ctx, api, t);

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

      const msg = g.framing === 'none' ? 'قف قدام الكاميرا'
        : g.framing !== 'good' ? 'ابعد شوية لورا'
          : (g.lowLight && g.dim > DIM_MS ? 'النور وحش شوية، قرب من الكاميرا' : null);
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
  },

  // The stand check: he holds still, a ring fills, and the bar shows the
  // shoulder height that got captured, so he can see it took.
  drawCalib(ctx, api) {
    const w = api.w;
    const h = api.h;
    const prog = clamp(g.cal.progress || 0, 0, 1);
    const shNow = g.cal.n ? g.cal.sy / g.cal.n : 0;
    ctx.save();
    ctx.fillStyle = 'rgba(10,17,34,.55)';
    ctx.fillRect(0, 0, w, h);
    const pw = Math.min(w - 44, 330);
    const ph = 306;
    const px = (w - pw) / 2;
    const py = h * 0.17;
    ctx.fillStyle = 'rgba(16,26,46,.95)';
    api.roundRect(ctx, px, py, pw, ph, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(127,196,242,.4)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 30px ' + FONT;
    ctx.fillText('قف مستقيم', w / 2, py + 44);
    ctx.fillStyle = 'rgba(255,248,236,.85)';
    ctx.font = '800 16px ' + FONT;
    ctx.fillText('ثبت ثانيتين وأنا أقيس طولك', w / 2, py + 80);

    const r = 52;
    const ccx = w / 2;
    const ccy = py + 158;
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,248,236,.16)';
    ctx.beginPath();
    ctx.arc(ccx, ccy, r, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = prog >= 1 ? '#39e0b0' : '#7fc4f2';
    ctx.beginPath();
    ctx.arc(ccx, ccy, r, -Math.PI / 2, -Math.PI / 2 + TAU * prog);
    ctx.stroke();
    ctx.fillStyle = '#fff8ec';
    ctx.font = '900 24px ' + FONT;
    ctx.fillText(Math.round(prog * 100) + '%', ccx, ccy);

    const bw = pw - 64;
    const bx = px + 32;
    const by = py + 232;
    ctx.fillStyle = 'rgba(255,248,236,.16)';
    api.roundRect(ctx, bx, by, bw, 14, 7);
    ctx.fill();
    if (g.cal.n) {
      ctx.fillStyle = '#39e0b0';
      api.roundRect(ctx, bx, by, Math.max(8, bw * clamp(shNow, 0, 1)), 14, 7);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,248,236,.82)';
    ctx.font = '800 14px ' + FONT;
    ctx.fillText(g.cal.n ? 'كتفك عند ' + Math.round(shNow * 100) + '% من الكادر' : 'مش شايفك، قرب من الكاميرا', w / 2, by + 34);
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
    dogBody(ctx, api, midX, y1 + laneH * 0.46, laneW * 0.5, { ph: 0.7, t: api.now / 1000, slide: 0, air: false });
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
    ctx.fillStyle = '#c8394a';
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
    ctx.fillText('جسمك هو اللي بيحرّك الكلب', w / 2, h * 0.83);
    ctx.restore();
  },

  cleanup() {
    g.obstacles = [];
    g.dust = [];
  },

  result(score) {
    const stars = score >= 14 ? 3 : score >= 8 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'عدّاء شاطر!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(score),
      unit: 'نقطة'
    };
  }
};
