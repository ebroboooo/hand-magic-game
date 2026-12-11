import { sparkle, TAU, EMOJI_FONT } from '../core.js';

let API = null; // the shared api, so a stamp draws a shape instead of a glyph

const COLORS = ['#ffd23f', '#ff4d8d', '#39e0b0', '#39b6ff', '#c084fc'];
const DURATION = 60;
const DWELL = 0.75;
const SMOOTH_N = 4;
const WIDTH = 14;

const MODES = [
  { id: 'pen', emoji: '✏️', label: 'قلم' },
  { id: 'rainbow', emoji: '🌈', label: 'ألوان' },
  { id: 'stars', emoji: '⭐', label: 'نجوم' },
  { id: 'hats', emoji: '🎩', label: 'قبعات' },
  { id: 'lens', emoji: '🔍', label: 'مكبّر' }
];

const g = {
  strokes: [],
  mode: 'pen',
  colorIdx: 0,
  smooth: [],
  tip: null,
  last: null,
  dwellId: null,
  dwellT: 0,
  layer: null,
  lctx: null,
  lw: 0,
  lh: 0,
  ldpr: 0
};

/* ---------------- the drawing surface ---------------- */
// Strokes live on their own canvas so they survive frame to frame and the
// magnifier can zoom into them.
function ensureLayer(api) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(api.w));
  const h = Math.max(1, Math.round(api.h));
  if (g.layer && g.lw === w && g.lh === h && g.ldpr === dpr) return g.lctx;
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  g.layer = cv;
  g.lctx = c;
  g.lw = w;
  g.lh = h;
  g.ldpr = dpr;
  for (const s of g.strokes) renderStroke(s, 0);
  return c;
}

function clearLayer() {
  if (g.lctx) g.lctx.clearRect(0, 0, g.lw, g.lh);
}

function strokeColor(s, t) {
  if (s.mode === 'rainbow') return `hsl(${Math.round((s.hue + t * 1.7) % 360)}, 95%, 62%)`;
  return s.color;
}

function drawSegment(s, a, b, c) {
  const col = strokeColor(s, s.len || 0);
  c.save();
  c.strokeStyle = col;
  c.shadowColor = col;
  c.shadowBlur = 14;
  c.lineWidth = WIDTH;
  c.beginPath();
  c.moveTo(a.x, a.y);
  c.lineTo(b.x, b.y);
  c.stroke();
  c.shadowBlur = 0;
  c.strokeStyle = 'rgba(255,255,255,.6)';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(a.x, a.y);
  c.lineTo(b.x, b.y);
  c.stroke();
  c.restore();
}

function stampEmoji(c, ch, x, y, size) {
  // drawn through the shared glyph table: never a text character on the canvas
  if (API && API.emoji) API.emoji(c, ch, x, y, size, { shadow: false });
}

// draw a whole stroke again (used when the layer is recreated on a resize)
function renderStroke(s, fromIndex) {
  const c = g.lctx;
  if (!c || !s.pts.length) return;
  if (s.mode === 'lens') return;
  let a = s.pts[Math.max(0, fromIndex - 1)];
  for (let i = Math.max(1, fromIndex); i < s.pts.length; i++) {
    const b = s.pts[i];
    drawSegment(s, a, b, c);
    a = b;
  }
}

/* ---------------- tools ---------------- */
function toolbarTop(api) {
  const rects = api.toolRects || [];
  if (rects.length) {
    let top = Infinity;
    for (const t of rects) top = Math.min(top, t.y - t.r);
    return top - 14;
  }
  return api.h - 158;
}

function tools(api) {
  const list = MODES.map((m) => ({
    id: m.id,
    emoji: m.emoji,
    label: m.label,
    active: g.mode === m.id,
    onTap: () => setMode(api, m.id)
  }));
  list.push({ id: 'clear', emoji: '🗑️', label: 'مسح', onTap: () => clearAll(api) });
  return list;
}

function setMode(api, id) {
  g.mode = id;
  g.dwellId = null;
  g.dwellT = 0;
  g.last = null;
  api.boop(520);
  api.setTools(tools(api));
}

function clearAll(api) {
  g.strokes.length = 0;
  g.smooth.length = 0;
  g.last = null;
  g.dwellId = null;
  g.dwellT = 0;
  clearLayer();
  api.pop(300);
  api.setTools(tools(api));
}

/* ---------------- stroke building ---------------- */
function startStroke(tip) {
  g.colorIdx = (g.colorIdx + 1) % COLORS.length;
  g.strokes.push({
    mode: g.mode,
    color: COLORS[g.colorIdx],
    hue: Math.random() * 360,
    pts: [{ x: tip.x, y: tip.y }],
    len: 0,
    stampAt: 0
  });
  if (g.strokes.length > 220) g.strokes.shift();
}

function addPoint(tip) {
  const s = g.strokes[g.strokes.length - 1];
  if (!s) { startStroke(tip); return; }
  const prev = s.pts[s.pts.length - 1];
  const d = Math.hypot(tip.x - prev.x, tip.y - prev.y);
  if (d < 1.2) return;
  s.pts.push({ x: tip.x, y: tip.y });
  s.len += d;
  if (s.pts.length > 1400) s.pts.shift();
  const c = g.lctx;
  if (!c) return;
  drawSegment(s, prev, tip, c);
  // stamps: a hat or a star left behind along the trail
  const spacing = s.mode === 'hats' ? 58 : 44;
  if ((s.mode === 'hats' || s.mode === 'stars') && s.len - s.stampAt > spacing) {
    s.stampAt = s.len;
    stampEmoji(c, s.mode === 'hats' ? '🎩' : '⭐', tip.x, tip.y, s.mode === 'hats' ? 34 : 26);
  }
}

export default {
  id: 'draw',
  name: 'ارسم في الهوا',
  emoji: '🖌️',
  color: '#c084fc',
  needs: 'hand',
  duration: DURATION,
  scored: false,
  hint: 'حرّك صبعك في الهوا وارسم',
  instruction: 'ارسم بصبعك في الهوا، واختار الأداة من الشريط اللي تحت',
  tools: (api) => tools(api),

  init(api) {
    API = api;
    g.strokes.length = 0;
    g.mode = 'pen';
    g.colorIdx = 0;
    g.smooth.length = 0;
    g.tip = null;
    g.last = null;
    g.dwellId = null;
    g.dwellT = 0;
    ensureLayer(api);
    clearLayer();
  },

  debug() {
    return {
      mode: g.mode,
      strokes: g.strokes.length,
      points: g.strokes.reduce((n, s) => n + s.pts.length, 0),
      tip: g.tip ? { x: Math.round(g.tip.x), y: Math.round(g.tip.y) } : null,
      layer: g.layer ? { w: g.lw, h: g.lh } : null
    };
  },

  update(dt, api) {
    const hand = api.hand;
    if (!hand) {
      g.smooth.length = 0;
      g.last = null;
      g.dwellId = null;
      g.dwellT = 0;
      return;
    }

    // smooth the fingertip so the line is a line, not a scribble
    g.smooth.push({ x: hand.x, y: hand.y });
    if (g.smooth.length > SMOOTH_N) g.smooth.shift();
    let sx = 0, sy = 0;
    for (const p of g.smooth) { sx += p.x; sy += p.y; }
    const tip = { x: sx / g.smooth.length, y: sy / g.smooth.length };
    g.tip = tip;

    // dwell on a toolbar button to pick it
    const tool = api.toolAt(tip.x, tip.y);
    if (tool) {
      g.last = null;
      if (g.dwellId !== tool.id) { g.dwellId = tool.id; g.dwellT = 0; }
      g.dwellT += dt;
      if (g.dwellT >= DWELL) {
        g.dwellId = null;
        g.dwellT = 0;
        api.tapTool(tool.id);
      }
      return;
    }
    g.dwellId = null;
    g.dwellT = 0;

    if (g.mode === 'lens') { g.last = null; return; }
    if (tip.y > toolbarTop(api) + 20) { g.last = null; return; }

    if (!g.last) startStroke(tip);
    else addPoint(tip);
    g.last = tip;

    if (Math.random() < 0.3) sparkle(tip.x, tip.y, { count: 1, color: g.mode === 'rainbow' ? `hsl(${Math.round((g.strokes.length * 47) % 360)},95%,62%)` : '#ffd23f' });
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const top = toolbarTop(api);
    const c = ensureLayer(api);

    ctx.fillStyle = 'rgba(23,11,51,.3)';
    ctx.fillRect(0, 0, w, h);

    // soft strip behind the palette so the buttons read against the camera
    ctx.fillStyle = 'rgba(23,11,51,.42)';
    ctx.fillRect(0, top, w, h - top);

    if (g.layer) ctx.drawImage(g.layer, 0, 0, w, h);

    // magnifier: a zoomed look at the drawing under the fingertip
    if (g.mode === 'lens' && g.tip && g.layer) {
      const R = Math.min(w, h) * 0.24;
      const zoom = 2.2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(g.tip.x, g.tip.y, R, 0, TAU);
      ctx.clip();
      ctx.fillStyle = 'rgba(23,11,51,.55)';
      ctx.fillRect(g.tip.x - R, g.tip.y - R, R * 2, R * 2);
      ctx.translate(g.tip.x, g.tip.y);
      ctx.scale(zoom, zoom);
      ctx.translate(-g.tip.x, -g.tip.y);
      ctx.drawImage(g.layer, 0, 0, w, h);
      ctx.restore();
      ctx.save();
      ctx.lineWidth = 10;
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.shadowColor = 'rgba(255,210,63,.85)';
      ctx.shadowBlur = 24;
      ctx.beginPath();
      ctx.arc(g.tip.x, g.tip.y, R, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    if (g.tip && api.hand) {
      api.cursor(ctx, g.tip.x, g.tip.y, g.mode === 'rainbow' ? '#39b6ff' : '#c084fc');
      const t = api.toolAt(g.tip.x, g.tip.y);
      if (t && g.dwellId && g.dwellT > 0.05) {
        api.ring(ctx, t.x, t.y, t.r + 8, g.dwellT / DWELL, '#ffd23f', 7);
      }
    }
  },

  cleanup() {
    g.strokes.length = 0;
    g.smooth.length = 0;
    g.tip = null;
    g.last = null;
    clearLayer();
  },

  result(score, api) {
    const strokes = (g.strokes || []).length;
    const points = (g.strokes || []).reduce((n, s) => n + (s.pts ? s.pts.length : 0), 0);
    return {
      stars: points >= 400 ? 3 : points >= 150 ? 2 : 1,
      title: 'رسمة حلوة!',
      coinBase: points,
      big: String(strokes),
      unit: 'خط رسمتهم',
      lines: [
        { label: 'خطوط', value: String(strokes) },
        { label: 'نقط', value: String(points) }
      ]
    };
  }
};
