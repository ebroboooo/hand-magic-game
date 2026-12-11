import { burst, clamp, TAU } from '../core.js';

const FONT = '"Noto Naskh Arabic","SF Arabic","Geeza Pro","Noto Sans Arabic",Tahoma,serif';
const LETTERS = ['ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش',
  'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي'];
const DURATION = 60;
const TARGET_DOTS = 24;   // fewer, bigger dots read as a path on a phone screen
const SMOOTH_N = 5;       // frames of fingertip smoothing
const DWELL_MS = 480;     // hold near the next dot this long and it is taken
const FORGET_HAND_MS = 320;

const cache = new Map();
const g = {
  queue: [],
  letter: null,
  dots: [],
  dotsEntry: null,        // which letter g.dots belongs to, so lit flags are only
  lit: 0,                 // carried across a re-layout of the SAME letter
  box: { x: 0, y: 0, w: 0, h: 0 },
  done: false,
  doneAt: 0,
  smooth: [],
  tip: null,
  path: [],
  hint: null,
  lastHandAt: 0,
  awayMs: 0,
  showHint: false,
  hitR: 0,
  dwellR: 0,
  lastAccept: null,       // where the fingertip was when it took the last dot
  minStep: 18,            // how far it must travel from there before another counts
  idx: 0                  // the next dot along the letter's own stroke order
};

function buildLetter(ch) {
  if (cache.has(ch)) return cache.get(ch);
  const S = 460;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.clearRect(0, 0, S, S);
  c.fillStyle = '#eafff7';
  c.textAlign = 'center';
  c.textBaseline = 'middle';

  let size = 300;
  c.font = `900 ${size}px ${FONT}`;
  let m = c.measureText(ch);
  let bw = (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) || size * 0.5;
  let bh = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) || size * 0.9;
  const k = Math.min((S * 0.84) / bw, (S * 0.84) / bh);
  size = Math.max(60, Math.round(size * k));
  c.font = `900 ${size}px ${FONT}`;
  m = c.measureText(ch);
  bw = (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) || size * 0.5;
  bh = (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) || size * 0.9;
  c.fillText(ch, S / 2, S / 2);

  const data = c.getImageData(0, 0, S, S).data;
  const inside = new Uint8Array(S * S);
  let minX = S, minY = S, maxX = 0, maxY = 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (data[(y * S + x) * 4 + 3] > 140) {
        inside[y * S + x] = 1;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  // distance from every inside pixel to the edge (chamfer 3-4): the deepest
  // pixels sit on the middle of the stroke, which is the line a child traces
  const INF = 1e9;
  const dist = new Float32Array(S * S);
  for (let i = 0; i < dist.length; i++) dist[i] = inside[i] ? INF : 0;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      if (!inside[i]) continue;
      let v = dist[i];
      if (x > 0) v = Math.min(v, dist[i - 1] + 1);
      if (y > 0) v = Math.min(v, dist[i - S] + 1);
      if (x > 0 && y > 0) v = Math.min(v, dist[i - S - 1] + 1.4142);
      if (x < S - 1 && y > 0) v = Math.min(v, dist[i - S + 1] + 1.4142);
      dist[i] = v;
    }
  }
  for (let y = S - 1; y >= 0; y--) {
    for (let x = S - 1; x >= 0; x--) {
      const i = y * S + x;
      if (!inside[i]) continue;
      let v = dist[i];
      if (x < S - 1) v = Math.min(v, dist[i + 1] + 1);
      if (y < S - 1) v = Math.min(v, dist[i + S] + 1);
      if (x < S - 1 && y < S - 1) v = Math.min(v, dist[i + S + 1] + 1.4142);
      if (x > 0 && y < S - 1) v = Math.min(v, dist[i + S - 1] + 1.4142);
      dist[i] = v;
    }
  }
  let maxDist = 0;
  for (let y = 0; y < S; y += 3) {
    for (let x = 0; x < S; x += 3) {
      if (inside[y * S + x] && dist[y * S + x] > maxDist) maxDist = dist[y * S + x];
    }
  }
  let filled = [];
  for (const keep of [0.62, 0.5, 0.38, 0.25, 0]) {
    filled = [];
    const floor = maxDist * keep;
    for (let y = 0; y < S; y += 3) {
      for (let x = 0; x < S; x += 3) {
        const i = y * S + x;
        if (inside[i] && dist[i] >= floor) filled.push({ x, y });
      }
    }
    if (filled.length >= TARGET_DOTS * 3) break;
  }
  if (!filled.length) {
    filled.push({ x: S / 2, y: S / 2 });
    minX = maxX = S / 2;
    minY = maxY = S / 2;
  }

  // greedy farthest-point sampling gives dots spread over the whole glyph
  const dots = [];
  if (filled.length) {
    let startIdx = 0;
    for (let i = 0; i < filled.length; i++) {
      if (filled[i].y < filled[startIdx].y) startIdx = i;
    }
    const chosen = [filled[startIdx]];
    const dist = filled.map((p) => Math.hypot(p.x - chosen[0].x, p.y - chosen[0].y));
    while (chosen.length < TARGET_DOTS) {
      let best = -1;
      let bestD = -1;
      for (let i = 0; i < filled.length; i++) {
        if (dist[i] > bestD) { bestD = dist[i]; best = i; }
      }
      if (best < 0 || bestD <= 0) break;
      const p = filled[best];
      chosen.push(p);
      for (let i = 0; i < filled.length; i++) {
        const d = Math.hypot(filled[i].x - p.x, filled[i].y - p.y);
        if (d < dist[i]) dist[i] = d;
      }
    }
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    for (const p of chosen) {
      dots.push({ u: (p.x - minX) / w, v: (p.y - minY) / h });
    }
  }

  const entry = {
    ch,
    canvas: cv,
    src: { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) },
    dots: orderAlongPath(dots)
  };
  cache.set(ch, entry);
  return entry;
}

// The dots come out of the sampler in "farthest point" order, which jumps around
// the glyph. Read them as a stroke instead: start at the top and always step to
// the nearest dot not yet used, so dot n+1 is genuinely the next one to draw.
function orderAlongPath(dots) {
  if (dots.length < 3) return dots;
  let start = 0;
  for (let i = 1; i < dots.length; i++) if (dots[i].v < dots[start].v) start = i;
  const out = [dots[start]];
  const left = dots.filter((_, i) => i !== start);
  while (left.length) {
    const last = out[out.length - 1];
    let bi = 0;
    let bd = Infinity;
    for (let i = 0; i < left.length; i++) {
      const d = Math.hypot(left[i].u - last.u, left[i].v - last.v);
      if (d < bd) { bd = d; bi = i; }
    }
    out.push(left.splice(bi, 1)[0]);
  }
  return out;
}

// A finger is not a mouse: sizes come from the screen, not from a pixel constant.
// hit   - how close the fingertip has to be for a dot to be taken straight away
// dwell - a wider ring where holding still for DWELL_MS also takes the dot
function knobs(api) {
  return (api.diff && api.diff.letters) || { radius: 1, dwell: 1 };
}

function radii(api) {
  const m = Math.min(api.w || 1, api.h || 1);
  const k = knobs(api);
  const hit = clamp(m * 0.085, 34, 100) * (k.radius || 1);
  return { hit, dwell: hit * 1.45, dot: clamp(m * 0.03, 11, 22) };
}

function dwellMs(api) {
  return DWELL_MS * ((knobs(api).dwell) || 1);
}

function fitBox(api) {
  const entry = g.letter;
  if (!entry) return;
  const maxW = api.w * 0.8;
  const maxH = api.h * 0.44;
  const ar = entry.src.w / entry.src.h;
  let bw = maxW;
  let bh = bw / ar;
  if (bh > maxH) { bh = maxH; bw = bh * ar; }
  // keep very thin letters readable
  bw = Math.max(bw, 60);
  g.box = { x: api.w / 2 - bw / 2, y: api.h * 0.44 - bh / 2, w: bw, h: bh };
  // only the same letter keeps its lit dots (a resize mid-letter); a new letter
  // always starts dark, otherwise it would be born already finished
  const keep = g.dotsEntry === entry && g.dots.length === entry.dots.length ? g.dots : null;
  g.dots = entry.dots.map((d, i) => ({
    x: g.box.x + d.u * g.box.w,
    y: g.box.y + d.v * g.box.h,
    lit: keep ? !!keep[i].lit : false,
    pulse: keep ? keep[i].pulse : Math.random() * TAU,
    dwell: 0
  }));
  g.dotsEntry = entry;
  g.lit = g.dots.filter((d) => d.lit).length;
  g.idx = 0;
  while (g.idx < g.dots.length && g.dots[g.idx].lit) g.idx++;
  if (!g.hint || g.hint.lit || !g.dots.includes(g.hint)) {
    // before the hand arrives, point at the dot nearest the bottom of the shape
    let best = null;
    let bd = Infinity;
    for (const d of g.dots) {
      if (d.lit) continue;
      const dd = Math.hypot(d.x - (g.box.x + g.box.w / 2), d.y - (g.box.y + g.box.h));
      if (dd < bd) { bd = dd; best = d; }
    }
    g.hint = best;
  }
  const R = radii(api);
  g.hitR = R.hit;
  g.dwellR = R.dwell;
  // how far the fingertip must travel before another dot counts, as a share of
  // the spacing between this letter's own dots (not a fixed pixel count, so it
  // works the same on a small phone and a big one)
  let sp = 0;
  for (let i = 0; i < g.dots.length; i++) {
    let best = Infinity;
    for (let j = 0; j < g.dots.length; j++) {
      if (i === j) continue;
      const dd = Math.hypot(g.dots[i].x - g.dots[j].x, g.dots[i].y - g.dots[j].y);
      if (dd < best) best = dd;
    }
    if (best < Infinity) sp += best;
  }
  sp = g.dots.length > 1 ? sp / g.dots.length : 24;
  g.minStep = clamp(sp * 0.5, 10, 34);
}

function nextLetter(api) {
  if (!g.queue.length) {
    g.queue = LETTERS.slice().sort(() => Math.random() - 0.5);
  }
  const ch = g.queue.pop();
  g.letter = buildLetter(ch);
  g.done = false;
  g.path = [];
  g.hint = null;
  g.lastAccept = null;
  g.idx = 0;
  fitBox(api);
}

function take(d, api) {
  if (d.lit) return;
  d.lit = true;
  d.dwell = 0;
  g.lit++;
  g.path.push({ x: d.x, y: d.y });
  api.tone(500 + g.lit * 14, 0.1, 'sine', 0.14, 1.5);
  api.sparkle(d.x, d.y, { count: 3 });
}

export default {
  id: 'letters',
  name: 'صل الحروف',
  emoji: '✏️',
  color: '#39e0b0',
  needs: 'hand',
  duration: DURATION,
  hint: 'امشي بصبعك على النقط ووصل الحرف',

  init(api) {
    g.queue = LETTERS.slice().sort(() => Math.random() - 0.5);
    g.smooth = [];
    g.path = [];
    g.tip = null;
    g.hint = null;
    g.dotsEntry = null;
    g.lastAccept = null;
    g.idx = 0;
    nextLetter(api);
  },

  layout: fitBox,

  // a test can put one letter on screen (ا, ر, ض …) instead of the shuffled queue
  setLetter(ch, api) {
    g.queue = [];
    g.letter = buildLetter(ch);
    g.done = false;
    g.path = [];
    g.hint = null;
    g.lastAccept = null;
    g.idx = 0;
    fitBox(api);
  },

  debug(api) {
    return {
      letter: g.letter ? g.letter.ch : null,
      lit: g.lit,
      total: g.dots.length,
      done: g.done,
      box: g.box,
      tip: g.tip ? { x: Math.round(g.tip.x), y: Math.round(g.tip.y) } : null,
      next: g.hint ? g.dots.indexOf(g.hint) : -1,
      hitRadius: Math.round(g.hitR),
      dwellRadius: Math.round(g.dwellR),
      knobs: knobs(api),
      showHint: g.showHint,
      hintText: g.hintText || null,
      dots: g.dots.map((d) => ({ x: Math.round(d.x), y: Math.round(d.y), lit: d.lit }))
    };
  },

  update(dt, api) {
    for (const d of g.dots) d.pulse += dt * 2.4;
    if (g.done) {
      if (api.now - g.doneAt > 900) nextLetter(api);
      return;
    }
    const hand = api.hand;
    if (!hand) {
      if (g.smooth.length && api.now - g.lastHandAt > FORGET_HAND_MS) {
        g.smooth.length = 0;
        g.tip = null;
      }
      g.awayMs = api.now - g.lastHandAt;
      g.showHint = g.awayMs > 1600;
      g.hintText = 'ارفع صباعك قدام الكاميرا';
      return;
    }
    g.lastHandAt = api.now;

    // small moving average so hand tremor does not throw the aim off
    g.smooth.push({ x: hand.x, y: hand.y });
    if (g.smooth.length > SMOOTH_N) g.smooth.shift();
    let sx = 0, sy = 0;
    for (const p of g.smooth) { sx += p.x; sy += p.y; }
    const tip = { x: sx / g.smooth.length, y: sy / g.smooth.length };
    g.tip = tip;

    const R = radii(api);
    g.hitR = R.hit;
    g.dwellR = R.dwell;

    // Progress follows the letter's own stroke order: the dot to light next is
    // dots[idx], and the finger may reach at most two dots ahead of it, so a fast
    // trace still finishes and a jump can never skip the whole letter.
    const JUMP = 1;
    g.hint = g.dots[g.idx] || null;
    const nearD = g.hint ? Math.hypot(tip.x - g.hint.x, tip.y - g.hint.y) : Infinity;

    // gentle nudge when the fingertip is nowhere near the next dot, so the
    // child is never left guessing. Progress is never touched here.
    if (nearD > R.hit * 2.1) g.awayMs += dt * 1000;
    else g.awayMs = 0;
    if (g.awayMs > 700) {
      g.showHint = true;
      g.hintText = nearD > R.hit * 4 ? 'حاول تاني وامشي على النقط' : 'قرّب صباعك من النقطة اللي بتنور';
    } else {
      g.showHint = false;
    }

    // A dot is taken only by a finger that is MOVING: it has to travel minStep
    // away from the spot where it took the last one. A resting fingertip never
    // advances, and the dot it sits on is the only one it can ever light.
    const moved = !g.lastAccept ||
      Math.hypot(tip.x - g.lastAccept.x, tip.y - g.lastAccept.y) >= g.minStep;
    let pick = -1;
    let pickD = Infinity;
    const end = Math.min(g.dots.length, g.idx + 1 + JUMP);
    // the expected dot always wins when the finger is inside its radius, so a
    // normal trace lights every dot in order instead of skipping the one behind
    const dIdx = g.dots[g.idx];
    if (dIdx && !dIdx.lit) {
      const dist = Math.hypot(tip.x - dIdx.x, tip.y - dIdx.y);
      if (dist <= R.hit) { pick = g.idx; pickD = dist; }
    }
    if (pick < 0) {
      for (let i = g.idx + 1; i < end; i++) {
        const d = g.dots[i];
        if (d.lit) continue;
        const dist = Math.hypot(tip.x - d.x, tip.y - d.y);
        if (dist <= R.hit && dist < pickD) { pickD = dist; pick = i; }
      }
    }
    if (pick >= 0 && moved) {
      take(g.dots[pick], api);
      g.lastAccept = { x: tip.x, y: tip.y };
      g.idx = pick + 1;
      while (g.idx < g.dots.length && g.dots[g.idx].lit) g.idx++;
    }

    // sitting on a dot without moving: tell him what to do instead of taking it
    if (!moved && nearD <= R.hit) {
      g.showHint = true;
      g.hintText = 'حرّك صباعك على النقط';
    }

    if (g.idx >= g.dots.length) {
      // a fast finger can pass a dot: fill the letter so it always finishes whole
      for (const d of g.dots) d.lit = true;
      g.lit = g.dots.length;
      g.done = true;
      g.doneAt = api.now;
      api.add(5);
      api.success();
      burst(api.w / 2, api.h * 0.42, { count: 26, power: 1.3 });
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const R = radii(api);
    g.hitR = R.hit;
    g.dwellR = R.dwell;
    const vig = ctx.createRadialGradient(w / 2, h * 0.42, Math.min(w, h) * 0.2, w / 2, h * 0.42, Math.max(w, h) * 0.8);
    vig.addColorStop(0, 'rgba(23,11,51,.55)');
    vig.addColorStop(1, 'rgba(23,11,51,.82)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    const e = g.letter;
    if (e) {
      // faint glyph behind the dots so the shape still reads
      ctx.save();
      ctx.globalAlpha = 0.16;
      ctx.drawImage(e.canvas, e.src.x, e.src.y, e.src.w, e.src.h, g.box.x, g.box.y, g.box.w, g.box.h);
      ctx.restore();
    }

    // the trail the child has already drawn
    if (g.path.length > 1) {
      ctx.save();
      // a soft band first so the traced part reads as filled, not just dotted
      ctx.strokeStyle = 'rgba(57,224,176,.28)';
      ctx.lineWidth = Math.max(18, R.dot * 1.9);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(g.path[0].x, g.path[0].y);
      for (let i = 1; i < g.path.length; i++) ctx.lineTo(g.path[i].x, g.path[i].y);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(57,224,176,.7)';
      ctx.lineWidth = Math.max(10, R.dot * 1.15);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(g.path[0].x, g.path[0].y);
      for (let i = 1; i < g.path.length; i++) ctx.lineTo(g.path[i].x, g.path[i].y);
      ctx.stroke();
      ctx.restore();
    }

    for (const d of g.dots) {
      if (d.lit) {
        ctx.fillStyle = 'rgba(57,224,176,.95)';
        ctx.shadowColor = 'rgba(57,224,176,.9)';
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(d.x, d.y, R.dot, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else if (d === g.hint) {
        // next dot: bigger, glowing, with a halo so it is obvious where to go
        const p = 1 + Math.sin(d.pulse * 1.6) * 0.1;
        const gr = R.dot * 2.7 * p;
        const halo = ctx.createRadialGradient(d.x, d.y, R.dot * 0.4, d.x, d.y, gr);
        halo.addColorStop(0, 'rgba(255,210,63,.8)');
        halo.addColorStop(0.55, 'rgba(255,210,63,.35)');
        halo.addColorStop(1, 'rgba(255,210,63,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(d.x, d.y, gr, 0, TAU);
        ctx.fill();
        ctx.fillStyle = '#fff8ec';
        ctx.shadowColor = 'rgba(255,210,63,.95)';
        ctx.shadowBlur = 22;
        ctx.beginPath();
        ctx.arc(d.x, d.y, R.dot * 1.35, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = Math.max(5, R.dot * 0.45);
        ctx.beginPath();
        ctx.arc(d.x, d.y, R.dot * 2.0, 0, TAU);
        ctx.stroke();
        if (d.dwell > 0) {
          api.ring(ctx, d.x, d.y, R.dot * 2.4, d.dwell / (dwellMs(api) / 1000), '#ffd23f', Math.max(4, R.dot * 0.3));
        }
      } else {
        const p = 1 + Math.sin(d.pulse) * 0.1;
        ctx.fillStyle = 'rgba(255,255,255,.85)';
        ctx.beginPath();
        ctx.arc(d.x, d.y, R.dot * 0.85 * p, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,.35)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(d.x, d.y, R.dot * 1.25 * p, 0, TAU);
        ctx.stroke();
      }
    }

    // guide line from the fingertip to the dot it wants next
    if (g.hint && g.tip && !g.done) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,210,63,.35)';
      ctx.lineWidth = 3;
      ctx.setLineDash([9, 11]);
      ctx.beginPath();
      ctx.moveTo(g.tip.x, g.tip.y);
      ctx.lineTo(g.hint.x, g.hint.y);
      ctx.stroke();
      ctx.restore();
    }

    const total = Math.max(1, g.dots.length);
    const pct = g.lit / total;
    const bw = w * 0.62;
    const bx = w / 2 - bw / 2;
    const by = h * 0.74;
    ctx.fillStyle = 'rgba(255,255,255,.18)';
    api.roundRect(ctx, bx, by, bw, 14, 7);
    ctx.fill();
    ctx.fillStyle = '#39e0b0';
    api.roundRect(ctx, bx, by, Math.max(14, bw * pct), 14, 7);
    ctx.fill();

    if (g.showHint && !g.done) {
      const text = g.hintText || 'قرّب صباعك من النقطة اللي بتنور';
      ctx.save();
      ctx.font = '800 19px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(text).width;
      const bw = Math.min(w * 0.9, tw + 40);
      const by = h * 0.64;
      ctx.fillStyle = 'rgba(23,11,51,.86)';
      api.roundRect(ctx, w / 2 - bw / 2, by - 24, bw, 48, 24);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,210,63,.7)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(text, w / 2, by + 1);
      ctx.restore();
    }

    if (g.done) {
      const a = clamp(1 - (api.now - g.doneAt) / 900, 0, 1);
      ctx.globalAlpha = a;
      api.emoji(ctx, '🎉', w / 2, h * 0.62, 78);
      ctx.globalAlpha = 1;
    }

    if (g.tip && api.hand) api.cursor(ctx, g.tip.x, g.tip.y, '#39e0b0');
  },

  cleanup() {
    g.dots = [];
    g.dotsEntry = null;
    g.letter = null;
    g.path = [];
    g.hint = null;
    g.smooth = [];
    g.tip = null;
    g.lit = 0;
    g.awayMs = 0;
    g.showHint = false;
  },

  result(score) {
    const n = Math.round(score / 5);
    const stars = n >= 5 ? 3 : n >= 3 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'كاتب حروف شاطر!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(n),
      unit: 'حرف'
    };
  }
};
