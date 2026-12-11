import { burst, sparkle, rand, clamp, lerp, TAU } from '../core.js';

// ---------------------------------------------------------------------------
// "اجري يا كلب" - a side-view runner.
//
// A cartoon dog runs along a street. Things fall from above: a warning shadow
// and an arrow show exactly where each one will land, so the child moves out of
// the way, and crates and stones stay on the road as obstacles to leap over.
// His body drives the dog: where he stands on screen is where the dog runs, and
// a jump makes it leap. Nothing is ever drawn over the child.
// ---------------------------------------------------------------------------

const DURATION = 60;
const WARN_MS = 1200;      // shadow + arrow before something falls
const FALL_MS = 700;       // how long the drop takes
const WORLD = 0.62;        // road speed, in screen widths per second
const JUMP_H = 0.17;       // leap height, fraction of the screen
const JUMP_T = 0.62;       // seconds in the air
const DOG_W = 0.23;        // dog length, fraction of the screen width
const LANE_LEFT = 0.2;     // where his body can take the dog
const LANE_RIGHT = 0.8;
const FONT = '"SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
const KINDS = ['brick', 'crate', 'stone'];

const g = {
  phase: 'teach',
  phaseAt: 0,
  scroll: 0,
  run: 0,
  dog: { x: 0, y: 0, vy: 0, air: false, squash: 0, stumble: 0 },
  hazards: [],
  obstacles: [],
  dust: [],
  nextAt: 0,
  metres: 0,
  dodges: 0,
  hits: 0,
  flash: 0,
  flashCol: '#ff6b6b',
  shake: 0,
  seen: false,
  framing: 'none',
  seenAt: 0,
  clouds: [],
  hills: [],
  knobs: { approach: 1.8, gap: 0.5, speed: 1 },
  teachRoad: null
};

function knobs(api) {
  return (api.diff && api.diff.dog) || { approach: 1.8, gap: 0.5, speed: 1 };
}

function road(api) {
  const top = api.h * 0.64;
  return { top, h: api.h - top, mid: top + (api.h - top) * 0.42 };
}

function dogSize(api) {
  return Math.min(api.w * DOG_W, api.h * 0.15);
}

function speed(api) {
  return api.w * WORLD * (knobs(api).speed || 1);
}

/* ---------------- the dog ---------------- */
function dogFeet(api) {
  return (g.teachRoad || road(api)).mid - g.dog.y;
}

function startJump(api) {
  if (g.dog.air) return;
  const H = api.h * JUMP_H;
  const T = JUMP_T;
  g.dog.vy = (4 * H) / T;      // v0 for an arc of height H lasting T
  g.dog.air = true;
  api.whoosh && api.whoosh();
  for (let i = 0; i < 6; i++) {
    g.dust.push({ x: g.dog.x + rand(-8, 8), y: dogFeet(api), vx: rand(-40, 10), vy: rand(-30, -8), life: 0.5, max: 0.5, r: rand(3, 6) });
  }
}

function land(api) {
  g.dog.air = false;
  g.dog.y = 0;
  g.dog.vy = 0;
  g.dog.squash = 1;
  for (let i = 0; i < 9; i++) {
    g.dust.push({ x: g.dog.x + rand(-12, 12), y: dogFeet(api), vx: rand(-70, 40), vy: rand(-50, -10), life: 0.55, max: 0.55, r: rand(3, 8) });
  }
  api.tone && api.tone(150, 0.07, 'sine', 0.1, 1);
}

// body outline of the dog: a rounded body, a head, four legs and a wagging tail
function drawDog(ctx, api, t) {
  const s = dogSize(api);
  const feet = dogFeet(api);
  const x = g.dog.x;
  const air = g.dog.air;
  const stumble = g.dog.stumble;
  const runRate = air ? 4 : 11;
  const ph = g.run * runRate;
  const bob = air ? 0 : Math.sin(ph * 2) * s * 0.03;
  const squash = g.dog.squash;
  const stretch = air ? clamp(g.dog.vy / (api.h * JUMP_H * 8), -0.5, 0.5) : 0;
  const sy = 1 - squash * 0.22 + Math.max(0, stretch) * 0.18;
  const sx = 1 + squash * 0.16 - Math.max(0, stretch) * 0.12;

  const fur = '#e8a34a';
  const furDark = '#c9822f';
  const cream = '#ffe0b3';
  const ink = '#4a2b12';

  ctx.save();
  ctx.translate(x, feet + bob);
  if (stumble > 0) ctx.rotate(Math.sin(t * 30) * 0.12 * stumble);
  ctx.scale(sx, sy);

  const bodyH = s * 0.44;
  const bodyY = -bodyH * 0.62;
  const bodyL = -s * 0.42;
  const bodyR = s * 0.3;

  // tail, wagging with the run
  ctx.strokeStyle = furDark;
  ctx.lineWidth = s * 0.11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(bodyL + s * 0.02, bodyY + s * 0.02);
  const wag = Math.sin(ph * 1.7) * s * 0.24;
  ctx.quadraticCurveTo(bodyL - s * 0.2, bodyY - s * 0.1 + wag * 0.5, bodyL - s * 0.3, bodyY - s * 0.34 + wag);
  ctx.stroke();

  // legs: two per side, alternating, each with a knee
  const legY = bodyY + bodyH * 0.35;
  const swing = Math.sin(ph);
  for (const [lx, phase] of [[bodyL + s * 0.08, 1], [bodyR - s * 0.02, 1], [bodyL + s * 0.2, -1], [bodyR - s * 0.14, -1]]) {
    const a = (air ? (phase > 0 ? 0.9 : 0.2) : swing * phase) * 0.9;
    const kneeX = lx + Math.sin(a) * s * 0.14;
    const kneeY = legY + s * 0.2;
    const footX = kneeX + Math.sin(a * 1.4) * s * 0.1;
    const footY = kneeY + s * 0.24;
    ctx.strokeStyle = furDark;
    ctx.lineWidth = s * 0.1;
    ctx.beginPath();
    ctx.moveTo(lx, legY);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(footX, footY);
    ctx.stroke();
    ctx.strokeStyle = cream;
    ctx.lineWidth = s * 0.09;
    ctx.beginPath();
    ctx.moveTo(footX - s * 0.02, footY);
    ctx.lineTo(footX + s * 0.08, footY);
    ctx.stroke();
  }

  // body
  ctx.fillStyle = fur;
  api.roundRect(ctx, bodyL, bodyY, bodyR - bodyL, bodyH, bodyH * 0.45);
  ctx.fill();
  // chest patch
  ctx.fillStyle = cream;
  api.roundRect(ctx, bodyR - s * 0.2, bodyY + bodyH * 0.24, s * 0.2, bodyH * 0.5, bodyH * 0.24);
  ctx.fill();

  // head
  const headX = bodyR - s * 0.02;
  const headY = bodyY - s * 0.1;
  const headR = s * 0.19;
  ctx.fillStyle = fur;
  ctx.beginPath();
  ctx.moveTo(headX - headR, headY);
  ctx.quadraticCurveTo(headX - headR * 0.6, headY - headR * 1.5, headX + headR * 0.5, headY - headR * 1.15);
  ctx.quadraticCurveTo(headX + headR * 1.5, headY - headR * 0.5, headX + headR * 1.1, headY + headR * 0.5);
  ctx.quadraticCurveTo(headX + headR * 0.2, headY + headR * 1.1, headX - headR, headY);
  ctx.fill();

  // snout
  ctx.fillStyle = cream;
  ctx.beginPath();
  ctx.moveTo(headX + headR * 0.2, headY + headR * 0.1);
  ctx.lineTo(headX + headR * 1.7, headY + headR * 0.15);
  ctx.quadraticCurveTo(headX + headR * 1.9, headY + headR * 0.6, headX + headR * 0.9, headY + headR * 0.75);
  ctx.lineTo(headX + headR * 0.1, headY + headR * 0.7);
  ctx.fill();
  // nose
  ctx.fillStyle = ink;
  api.roundRect(ctx, headX + headR * 1.5, headY + headR * 0.18, headR * 0.4, headR * 0.34, headR * 0.16);
  ctx.fill();

  // ear, flapping with the run and with the jump
  const earFlap = Math.sin(ph * 1.2) * 0.35 + (air ? -0.5 : 0);
  ctx.save();
  ctx.translate(headX - headR * 0.1, headY - headR * 0.85);
  ctx.rotate(earFlap);
  ctx.fillStyle = furDark;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-headR * 0.9, headR * 0.2, -headR * 0.55, headR * 1.1);
  ctx.quadraticCurveTo(headR * 0.1, headR * 0.7, 0, 0);
  ctx.fill();
  ctx.restore();

  // eye
  ctx.fillStyle = ink;
  api.roundRect(ctx, headX + headR * 0.35, headY - headR * 0.35, headR * 0.28, headR * 0.34, headR * 0.14);
  ctx.fill();

  ctx.restore();
}

/* ---------------- hazards ---------------- */
function spawnHazard(api) {
  const r = road(api);
  const kind = KINDS[Math.floor(Math.random() * KINDS.length)];
  const size = Math.min(api.w * 0.13, api.h * 0.075);
  const x = rand(api.w * 0.14, api.w * 0.86);
  const k = knobs(api);
  g.hazards.push({
    kind,
    x,
    size,
    state: 'warn',
    bornAt: api.now,
    fallAt: api.now + WARN_MS * (k.approach ? clamp(1.5 / k.approach, 0.7, 1.4) : 1),
    fallMs: FALL_MS / (k.speed || 1),
    y: 0,
    resolved: false,
    stays: kind !== 'brick'
  });
  g.nextAt = api.now + Math.max(900, (k.gap || 0.5) * 2600);
}

function landHazard(api, hz) {
  const r = road(api);
  hz.state = 'landed';
  hz.y = r.mid;
  const half = hz.size * 0.5;
  const dogHalf = dogSize(api) * 0.22;
  const under = Math.abs(g.dog.x - hz.x) < half + dogHalf;
  if (under) {
    hz.resolved = true;
    hz.hit = true;
    g.hits += 1;
    g.flash = 1;
    g.flashCol = '#ff6b6b';
    g.shake = 1;
    g.dog.stumble = 1;
    api.fail && api.fail();
    for (let i = 0; i < 10; i++) {
      g.dust.push({ x: hz.x + rand(-14, 14), y: r.mid, vx: rand(-80, 80), vy: rand(-90, -20), life: 0.5, max: 0.5, r: rand(3, 7) });
    }
  } else {
    hz.resolved = true;
    g.dodges += 1;
    api.add(1);
    api.success && api.success();
    sparkle(hz.x, r.mid - 10, { count: 8 });
  }
  if (hz.stays) {
    g.obstacles.push({ x: hz.x, w: hz.size, h: hz.size * (hz.kind === 'crate' ? 1.0 : 0.72), kind: hz.kind, resolved: false });
  } else {
    for (let i = 0; i < 8; i++) {
      g.dust.push({ x: hz.x + rand(-10, 10), y: r.mid - 6, vx: rand(-90, 90), vy: rand(-100, -20), life: 0.45, max: 0.45, r: rand(2, 5) });
    }
  }
  hz.doneAt = api.now;
}

/* ---------------- drawing: scene ---------------- */
function drawSky(ctx, api) {
  const w = api.w;
  const h = api.h;
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.7);
  sky.addColorStop(0, '#2b6fd6');
  sky.addColorStop(0.55, '#7fc4f2');
  sky.addColorStop(1, '#d6f0ff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h * 0.7);

  // sun glow, no hard shape
  const sg = ctx.createRadialGradient(w * 0.78, h * 0.16, 4, w * 0.78, h * 0.16, h * 0.3);
  sg.addColorStop(0, 'rgba(255,246,196,.95)');
  sg.addColorStop(0.35, 'rgba(255,240,170,.35)');
  sg.addColorStop(1, 'rgba(255,240,170,0)');
  ctx.fillStyle = sg;
  ctx.fillRect(0, 0, w, h * 0.7);

  // clouds, slowest parallax
  ctx.fillStyle = 'rgba(255,255,255,.88)';
  const span = w * 1.6;
  for (const c of g.clouds) {
    const x = ((c.x - g.scroll * 0.16) % span + span) % span - w * 0.3;
    const y = c.y;
    const s = c.s;
    ctx.beginPath();
    ctx.moveTo(x - s, y);
    ctx.quadraticCurveTo(x - s * 0.7, y - s * 0.55, x - s * 0.15, y - s * 0.3);
    ctx.quadraticCurveTo(x + s * 0.3, y - s * 0.75, x + s * 0.75, y - s * 0.2);
    ctx.quadraticCurveTo(x + s * 1.15, y - s * 0.1, x + s, y + s * 0.22);
    ctx.lineTo(x - s, y + s * 0.22);
    ctx.closePath();
    ctx.fill();
  }
}

function drawHills(ctx, api) {
  const w = api.w;
  const h = api.h;
  const baseY = h * 0.62;
  const span = w * 1.4;
  // far hills
  ctx.fillStyle = '#8fc98a';
  for (let i = 0; i < 3; i++) {
    const x = ((i * span * 0.5 - g.scroll * 0.3) % span + span) % span - w * 0.4;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.5, baseY);
    ctx.quadraticCurveTo(x, baseY - h * 0.19, x + w * 0.5, baseY);
    ctx.closePath();
    ctx.fill();
  }
  // near trees and houses, a bit faster
  const step = w * 0.3;
  for (let i = -1; i < 8; i++) {
    const x = ((i * step - g.scroll * 0.55) % (step * 7) + step * 7) % (step * 7) - step;
    const tall = (i % 3 === 0);
    if (tall) {
      ctx.fillStyle = '#6bb36a';
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.lineTo(x + step * 0.16, baseY - h * 0.13);
      ctx.lineTo(x + step * 0.32, baseY);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#8b5a2b';
      ctx.fillRect(x + step * 0.13, baseY - h * 0.02, step * 0.06, h * 0.02);
    } else {
      ctx.fillStyle = '#f3d6b0';
      ctx.fillRect(x, baseY - h * 0.1, step * 0.26, h * 0.1);
      ctx.fillStyle = '#d98b6a';
      ctx.beginPath();
      ctx.moveTo(x - step * 0.02, baseY - h * 0.1);
      ctx.lineTo(x + step * 0.13, baseY - h * 0.155);
      ctx.lineTo(x + step * 0.28, baseY - h * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(90,140,190,.55)';
      ctx.fillRect(x + step * 0.06, baseY - h * 0.075, step * 0.05, step * 0.05);
    }
  }
}

function drawRoad(ctx, api) {
  const w = api.w;
  const h = api.h;
  const r = road(api);

  // verge
  ctx.fillStyle = '#7fbf6d';
  ctx.fillRect(0, r.top - h * 0.03, w, h * 0.03);

  // asphalt
  const roadG = ctx.createLinearGradient(0, r.top, 0, h);
  roadG.addColorStop(0, '#5a5f6b');
  roadG.addColorStop(1, '#3d424c');
  ctx.fillStyle = roadG;
  ctx.fillRect(0, r.top, w, r.h);

  // kerb
  ctx.fillStyle = '#cfd6df';
  ctx.fillRect(0, r.top, w, h * 0.012);

  // dashed centre line, scrolling
  const dashW = w * 0.11;
  const gapW = w * 0.08;
  ctx.fillStyle = 'rgba(255,240,190,.85)';
  const span = dashW + gapW;
  const off = ((-g.scroll) % span + span) % span;
  for (let x = off - span; x < w + span; x += span) {
    ctx.fillRect(x, r.mid + r.h * 0.28, dashW, h * 0.012);
  }
}

function drawBrick(ctx, api, x, y, s, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  const bw = s * 1.15;
  const bh = s * 0.72;
  ctx.fillStyle = '#b4462f';
  api.roundRect(ctx, -bw / 2, -bh / 2, bw, bh, s * 0.08);
  ctx.fill();
  // mortar lines, so it reads as a brick and not a block
  ctx.strokeStyle = 'rgba(255,220,200,.5)';
  ctx.lineWidth = s * 0.05;
  ctx.beginPath();
  ctx.moveTo(-bw / 2, 0);
  ctx.lineTo(bw / 2, 0);
  ctx.moveTo(0, -bh / 2);
  ctx.lineTo(0, 0);
  ctx.moveTo(-bw * 0.25, 0);
  ctx.lineTo(-bw * 0.25, bh / 2);
  ctx.moveTo(bw * 0.25, 0);
  ctx.lineTo(bw * 0.25, bh / 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.18)';
  api.roundRect(ctx, -bw / 2 + s * 0.06, -bh / 2 + s * 0.06, bw - s * 0.12, bh * 0.28, s * 0.05);
  ctx.fill();
  ctx.restore();
}

function drawCrate(ctx, api, x, y, s, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  ctx.fillStyle = '#c98b3f';
  api.roundRect(ctx, -s / 2, -s / 2, s, s, s * 0.08);
  ctx.fill();
  ctx.strokeStyle = '#8f5f26';
  ctx.lineWidth = s * 0.07;
  ctx.beginPath();
  ctx.moveTo(-s / 2 + s * 0.08, -s / 2 + s * 0.08);
  ctx.lineTo(s / 2 - s * 0.08, s / 2 - s * 0.08);
  ctx.moveTo(s / 2 - s * 0.08, -s / 2 + s * 0.08);
  ctx.lineTo(-s / 2 + s * 0.08, s / 2 - s * 0.08);
  ctx.stroke();
  ctx.strokeStyle = '#8f5f26';
  ctx.lineWidth = s * 0.09;
  api.roundRect(ctx, -s / 2, -s / 2, s, s, s * 0.08);
  ctx.stroke();
  ctx.restore();
}

function drawStone(ctx, api, x, y, s, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  ctx.fillStyle = '#8d93a1';
  ctx.beginPath();
  ctx.moveTo(-s * 0.5, s * 0.32);
  ctx.lineTo(-s * 0.42, -s * 0.12);
  ctx.lineTo(-s * 0.1, -s * 0.42);
  ctx.lineTo(s * 0.28, -s * 0.3);
  ctx.lineTo(s * 0.5, s * 0.05);
  ctx.lineTo(s * 0.34, s * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.22)';
  ctx.beginPath();
  ctx.moveTo(-s * 0.1, -s * 0.42);
  ctx.lineTo(s * 0.28, -s * 0.3);
  ctx.lineTo(s * 0.02, -s * 0.1);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawThing(ctx, api, kind, x, y, s, rot) {
  if (kind === 'crate') drawCrate(ctx, api, x, y, s, rot);
  else if (kind === 'stone') drawStone(ctx, api, x, y, s, rot);
  else drawBrick(ctx, api, x, y, s, rot);
}

function drawWarning(ctx, api, hz, t) {
  const r = road(api);
  const pulse = 0.55 + 0.45 * Math.sin(t * 9);
  // shadow exactly where it will land
  ctx.save();
  ctx.globalAlpha = 0.3 + 0.25 * pulse;
  ctx.fillStyle = '#1b1030';
  ctx.beginPath();
  ctx.ellipse(hz.x, r.mid + hz.size * 0.1, hz.size * 0.55, hz.size * 0.2, 0, 0, TAU);
  ctx.fill();
  ctx.restore();
  // arrow pointing down at the spot
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = '#ffd23f';
  const ax = hz.x;
  const ay = r.mid - hz.size * 1.5 - Math.sin(t * 8) * 5;
  const as = hz.size * 0.34;
  ctx.beginPath();
  ctx.moveTo(ax, ay + as * 1.1);
  ctx.lineTo(ax - as, ay - as * 0.5);
  ctx.lineTo(ax - as * 0.38, ay - as * 0.5);
  ctx.lineTo(ax - as * 0.38, ay - as * 1.6);
  ctx.lineTo(ax + as * 0.38, ay - as * 1.6);
  ctx.lineTo(ax + as * 0.38, ay - as * 0.5);
  ctx.lineTo(ax + as, ay - as * 0.5);
  ctx.closePath();
  ctx.fill();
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
    g.dog = { x: api.w * 0.5, y: 0, vy: 0, air: false, squash: 0, stumble: 0 };
    g.hazards = [];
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
    g.knobs = knobs(api);
    g.clouds = [
      { x: api.w * 0.1, y: api.h * 0.12, s: api.w * 0.11 },
      { x: api.w * 0.55, y: api.h * 0.2, s: api.w * 0.08 },
      { x: api.w * 1.1, y: api.h * 0.09, s: api.w * 0.13 },
      { x: api.w * 1.5, y: api.h * 0.24, s: api.w * 0.07 }
    ];
  },

  debug(api) {
    return {
      phase: g.phase,
      metres: Math.round(g.metres),
      dodges: g.dodges,
      hits: g.hits,
      score: api.score,
      dog: { x: Math.round(g.dog.x), y: Math.round(g.dog.y), air: g.dog.air },
      hazards: g.hazards.map((h) => ({ kind: h.kind, state: h.state, x: Math.round(h.x), resolved: !!h.resolved, hit: !!h.hit })),
      obstacles: g.obstacles.map((o) => ({ kind: o.kind, x: Math.round(o.x), resolved: !!o.resolved })),
      knobs: g.knobs
    };
  },

  update(dt, api) {
    g.phaseAt += dt * 1000;
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.6);
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 2.6);
    if (g.dog.squash > 0) g.dog.squash = Math.max(0, g.dog.squash - dt * 5);
    if (g.dog.stumble > 0) g.dog.stumble = Math.max(0, g.dog.stumble - dt * 1.1);
    g.knobs = knobs(api);

    // the child drives the dog: his place on screen is the dog's place on the road
    const pose = api.pose;
    g.seen = !!(pose && pose.visible);
    if (g.seen) {
      g.framing = pose.framing || 'good';
      g.seenAt = api.now;
      if (pose.shoulder) {
        const t = clamp((pose.shoulder.x / api.w - 0.5) / 0.42, -1, 1);
        const target = api.w * lerp(LANE_LEFT, LANE_RIGHT, (t + 1) / 2);
        g.dog.x = lerp(g.dog.x, target, clamp(dt * 6, 0, 1));
      }
      if (pose.action === 'jump' && !g.dog.air && g.dog.stumble <= 0) startJump(api);
    } else if (api.now - g.seenAt > 1400) {
      g.framing = 'none';
    }

    // jump arc
    if (g.dog.air) {
      const gr = (8 * api.h * JUMP_H) / (JUMP_T * JUMP_T);
      g.dog.vy -= gr * dt;
      g.dog.y += g.dog.vy * dt;
      if (g.dog.y <= 0) land(api);
    }

    if (g.phase === 'teach') {
      g.scroll += speed(api) * dt * 0.35;
      g.run += dt;
      if (g.phaseAt > 3000) { g.phase = 'play'; g.phaseAt = 0; g.nextAt = api.now + 900; }
      return;
    }

    // world moves
    const sp = speed(api) * (g.dog.stumble > 0 ? 0.55 : 1);
    g.scroll += sp * dt;
    g.run += dt;
    g.metres += (sp * dt) / 28;

    // distance points: one for every 100 metres survived
    g.distPoints = g.distPoints || 0;
    const wantDist = Math.floor(g.metres / 100);
    if (wantDist > g.distPoints) {
      api.add(wantDist - g.distPoints);
      g.distPoints = wantDist;
    }

    // a little dust at the feet on every step
    if (!g.dog.air && g.dog.stumble <= 0 && api.now - (g.stepAt || 0) > 165) {
      g.stepAt = api.now;
      const ds = dogSize(api);
      g.dust.push({ x: g.dog.x - ds * 0.34, y: dogFeet(api), vx: rand(-34, -8), vy: rand(-20, -4), life: 0.32, max: 0.32, r: rand(2, 4) });
    }

    // dust
    for (let i = g.dust.length - 1; i >= 0; i--) {
      const d = g.dust[i];
      d.life -= dt;
      d.x += (d.vx - sp * 0.3) * dt;
      d.y += d.vy * dt;
      d.vy += 240 * dt;
      if (d.life <= 0) g.dust.splice(i, 1);
    }

    // spawn
    if (!g.hazards.length && api.now >= g.nextAt) spawnHazard(api);

    // hazards
    const r = road(api);
    for (let i = g.hazards.length - 1; i >= 0; i--) {
      const hz = g.hazards[i];
      if (hz.state === 'warn' && api.now >= hz.fallAt) {
        hz.state = 'fall';
        hz.fallStart = api.now;
      }
      if (hz.state === 'fall') {
        const t = clamp((api.now - hz.fallStart) / hz.fallMs, 0, 1);
        hz.y = lerp(-api.h * 0.1, r.mid - hz.size * 0.4, t * t);
        if (t >= 1) landHazard(api, hz);
      }
      if (hz.state === 'landed' && api.now - hz.doneAt > 420) g.hazards.splice(i, 1);
    }

    // obstacles on the road
    for (let i = g.obstacles.length - 1; i >= 0; i--) {
      const o = g.obstacles[i];
      o.x -= sp * dt;
      if (!o.resolved) {
        const near = Math.abs(o.x - g.dog.x) < o.w * 0.5 + dogSize(api) * 0.2;
        const above = g.dog.y > o.h * 0.75;   // the dog is in the air over it
        if (near && !above) {
          o.resolved = true;
          g.hits += 1;
          g.flash = 1;
          g.flashCol = '#ff6b6b';
          g.shake = 1;
          g.dog.stumble = 1;
          api.fail && api.fail();
        } else if (near && above) {
          o.resolved = true;
          g.dodges += 1;
          api.add(1);
          api.success && api.success();
        }
      }
      if (o.x < -o.w) g.obstacles.splice(i, 1);
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const t = api.now / 1000;

    ctx.save();
    if (g.shake > 0) ctx.translate(Math.sin(api.now / 18) * 12 * g.shake, Math.sin(api.now / 13) * 4 * g.shake);

    drawSky(ctx, api);
    drawHills(ctx, api);
    drawRoad(ctx, api);

    const r = road(api);

    // obstacles already on the road
    for (const o of g.obstacles) {
      drawThing(ctx, api, o.kind, o.x, r.mid - o.h * 0.5, o.w, 0);
    }

    // dust behind the dog
    for (const d of g.dust) {
      ctx.globalAlpha = clamp(d.life / d.max, 0, 1) * 0.6;
      ctx.fillStyle = '#d9cbb0';
      api.roundRect(ctx, d.x - d.r, d.y - d.r * 0.7, d.r * 2, d.r * 1.4, d.r * 0.7);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // falling hazards and their warnings
    for (const hz of g.hazards) {
      if (hz.state === 'warn') drawWarning(ctx, api, hz, t);
      else if (hz.state === 'fall') {
        const t2 = clamp((api.now - hz.fallStart) / hz.fallMs, 0, 1);
        drawWarning(ctx, api, hz, t);
        // motion streak above the falling object
        ctx.save();
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(hz.x - hz.size * 0.1, hz.y - hz.size * 1.5, hz.size * 0.2, hz.size * 1.2);
        ctx.restore();
        drawThing(ctx, api, hz.kind, hz.x, hz.y, hz.size, Math.sin(t2 * 6) * 0.18);
      } else if (hz.state === 'landed') {
        const fade = clamp(1 - (api.now - hz.doneAt) / 420, 0, 1);
        ctx.globalAlpha = fade;
        drawThing(ctx, api, hz.kind, hz.x, hz.y, hz.size, 0.2);
        ctx.globalAlpha = 1;
      }
    }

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
    }

    // framing help, only when the camera cannot see him properly
    if (g.phase === 'play' && g.framing !== 'good') {
      const msg = g.framing === 'none' ? 'قف قدام الكاميرا' : 'ابعد شوية لورا';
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

    if (g.flash > 0) {
      ctx.fillStyle = api.hexA(g.flashCol, g.flash * 0.3);
      ctx.fillRect(0, 0, w, h);
    }

    if (g.phase === 'teach') this.drawTeach(ctx, api);
  },

  drawTeach(ctx, api) {
    const w = api.w;
    const h = api.h;
    const F = FONT;
    ctx.save();
    ctx.fillStyle = 'rgba(10,17,34,.86)';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.085, 34)) + 'px ' + F;
    ctx.fillText('إزاي تلعب', w / 2, h * 0.17);

    const stripY = h * 0.5;
    const stripH = h * 0.07;
    ctx.fillStyle = '#4a4f5b';
    ctx.fillRect(w * 0.06, stripY, w * 0.88, stripH);
    ctx.fillStyle = '#cfd6df';
    ctx.fillRect(w * 0.06, stripY, w * 0.88, h * 0.008);

    const bs = Math.min(w * 0.13, 54);
    const bx = w * 0.7;
    ctx.save();
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = '#0b1020';
    ctx.beginPath();
    ctx.ellipse(bx, stripY + stripH * 0.55, bs * 0.6, bs * 0.2, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    drawBrick(ctx, api, bx, h * 0.31, bs, 0.1);
    ctx.save();
    ctx.fillStyle = '#ffd23f';
    const as = bs * 0.38;
    const ay = h * 0.42;
    ctx.beginPath();
    ctx.moveTo(bx, ay + as * 1.2);
    ctx.lineTo(bx - as, ay);
    ctx.lineTo(bx - as * 0.38, ay);
    ctx.lineTo(bx - as * 0.38, ay - as * 1.4);
    ctx.lineTo(bx + as * 0.38, ay - as * 1.4);
    ctx.lineTo(bx + as * 0.38, ay);
    ctx.lineTo(bx + as, ay);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const keepX = g.dog.x;
    const keepRun = g.run;
    const keepAir = g.dog.air;
    g.dog.x = w * 0.32;
    g.dog.air = false;
    g.dog.y = 0;
    g.run = 0.18;
    g.teachRoad = { top: stripY, mid: stripY + stripH * 0.5, h: stripH };
    drawDog(ctx, api, api.now / 1000);
    g.teachRoad = null;
    g.dog.x = keepX;
    g.run = keepRun;
    g.dog.air = keepAir;

    ctx.save();
    ctx.strokeStyle = '#39e0b0';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.44, stripY - h * 0.09);
    ctx.lineTo(w * 0.16, stripY - h * 0.09);
    ctx.moveTo(w * 0.24, stripY - h * 0.09 - h * 0.028);
    ctx.lineTo(w * 0.16, stripY - h * 0.09);
    ctx.lineTo(w * 0.24, stripY - h * 0.09 + h * 0.028);
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = '#fff8ec';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.055, 21)) + 'px ' + F;
    ctx.fillText('حاجة بتقع من فوق', w / 2, h * 0.63);
    ctx.font = '800 ' + Math.round(Math.min(w * 0.046, 17)) + 'px ' + F;
    ctx.fillStyle = 'rgba(255,248,236,.92)';
    ctx.fillText('ابعد عن مكان الوقعة بالظل اللي على الأرض', w / 2, h * 0.685);
    ctx.fillText('وانط فوق الصندوق اللي على الطريق', w / 2, h * 0.725);
    ctx.restore();
  },

  cleanup() {
    g.hazards = [];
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
