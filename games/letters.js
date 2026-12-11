import { burst, rand, clamp, TAU } from '../core.js';

const FONT = '"Noto Naskh Arabic","SF Arabic","Geeza Pro","Noto Sans Arabic",Tahoma,serif';
const LETTERS = ['ا', 'ب', 'ت', 'ث', 'ج', 'ح', 'خ', 'د', 'ذ', 'ر', 'ز', 'س', 'ش',
  'ص', 'ض', 'ط', 'ظ', 'ع', 'غ', 'ف', 'ق', 'ك', 'ل', 'م', 'ن', 'ه', 'و', 'ي'];
const DURATION = 60;
const TARGET_DOTS = 34;
const TOUCH_R = 36;

const cache = new Map();
const g = {
  queue: [],
  letter: null,
  dots: [],
  lit: 0,
  box: { x: 0, y: 0, w: 0, h: 0 },
  done: false,
  doneAt: 0
};

function buildLetter(ch) {
  if (cache.has(ch)) return cache.get(ch);
  const S = 460;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.clearRect(0, 0, S, S);
  c.fillStyle = '#000';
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
  const filled = [];
  let minX = S, minY = S, maxX = 0, maxY = 0;
  for (let y = 0; y < S; y += 3) {
    for (let x = 0; x < S; x += 3) {
      if (data[(y * S + x) * 4 + 3] > 140) {
        filled.push({ x, y });
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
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
    dots
  };
  cache.set(ch, entry);
  return entry;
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
  const prev = g.dots;
  g.dots = entry.dots.map((d, i) => ({
    x: g.box.x + d.u * g.box.w,
    y: g.box.y + d.v * g.box.h,
    lit: prev.length === entry.dots.length ? !!prev[i].lit : false,
    pulse: prev.length === entry.dots.length ? prev[i].pulse : Math.random() * TAU
  }));
  g.lit = g.dots.filter((d) => d.lit).length;
}

function nextLetter(api) {
  if (!g.queue.length) {
    g.queue = LETTERS.slice().sort(() => Math.random() - 0.5);
  }
  const ch = g.queue.pop();
  g.letter = buildLetter(ch);
  g.done = false;
  fitBox(api);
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
    nextLetter(api);
  },

  layout: fitBox,

  debug() {
    return {
      letter: g.letter ? g.letter.ch : null,
      lit: g.lit,
      total: g.dots.length,
      done: g.done,
      box: g.box,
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
    if (!hand) return;
    for (const d of g.dots) {
      if (!d.lit && Math.hypot(hand.x - d.x, hand.y - d.y) < TOUCH_R) {
        d.lit = true;
        g.lit++;
        api.tone(500 + g.lit * 12, 0.1, 'sine', 0.14, 1.5);
        api.sparkle(d.x, d.y, { count: 3 });
      }
    }
    if (g.lit >= Math.ceil(g.dots.length * 0.9)) {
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
    const vig = ctx.createRadialGradient(w / 2, h * 0.42, Math.min(w, h) * 0.2, w / 2, h * 0.42, Math.max(w, h) * 0.8);
    vig.addColorStop(0, 'rgba(23,11,51,.55)');
    vig.addColorStop(1, 'rgba(23,11,51,.82)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    const e = g.letter;
    if (e) {
      // faint glyph behind the dots so the shape still reads
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.drawImage(e.canvas, e.src.x, e.src.y, e.src.w, e.src.h, g.box.x, g.box.y, g.box.w, g.box.h);
      ctx.restore();
    }

    for (const d of g.dots) {
      if (d.lit) {
        ctx.fillStyle = 'rgba(57,224,176,.95)';
        ctx.shadowColor = 'rgba(57,224,176,.9)';
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 12, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
      } else {
        const p = 1 + Math.sin(d.pulse) * 0.12;
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.beginPath();
        ctx.arc(d.x, d.y, 11 * p, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,210,63,.75)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(d.x, d.y, 16 * p, 0, TAU);
        ctx.stroke();
      }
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

    if (g.done) {
      const a = clamp(1 - (api.now - g.doneAt) / 900, 0, 1);
      ctx.globalAlpha = a;
      api.emoji(ctx, '🎉', w / 2, h * 0.62, 78);
      ctx.globalAlpha = 1;
    }

    if (api.hand) api.cursor(ctx, api.hand.x, api.hand.y, '#39e0b0');
  },

  cleanup() {
    g.dots = [];
    g.letter = null;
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
