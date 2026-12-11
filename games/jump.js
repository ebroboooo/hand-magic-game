import { burst, rand, clamp, TAU } from '../core.js';

// اقفز واتفادى: four moves, and the shape always comes from the side that makes
// the move obvious. A thing rising from the floor means jump, one falling from
// the sky means duck, one flying in from the left means step right, one from the
// right means step left. The arrow on the shape points the way to move, so the
// hard level reads the same as the easy one, just faster.

const DURATION = 60;
const APPROACH = 1.8;    // seconds a shape takes to travel in at full size
const EXIT = 0.32;       // seconds it keeps travelling past the child
const GAP = 0.62;        // seconds between shapes
const GRACE_MS = 150;    // the pose is read this long after arrival too
const LEAN_BAND = 0.07;  // screen widths the body must move to count as a step
const JUMP_PASS = 0.16;  // shoulder or head rise, in torso heights, that is a real jump
const DUCK_PASS = 0.09;  // body drop that is a real duck
// the same three moves as fractions of HIS OWN measured body, from the
// calibration: torso length for up and down, shoulder width for the steps
const JUMP_FRAC = 0.16;
const DUCK_FRAC = 0.09;
const LEAN_FRAC = 0.35;
// the check is a window, not an instant: it opens this long before the shape
// reaches him and closes this long after. A harder level tightens the window,
// it never demands a bigger or longer movement.
const WINDOW = {
  easy: { pre: 460, post: 380 },
  medium: { pre: 340, post: 280 },
  hard: { pre: 250, post: 220 }
};
function winFor(api) {
  return WINDOW[(api && api.level) || 'medium'] || WINDOW.medium;
}

// keyed by the move itself, so nothing can drift out of step with the arrow
const KINDS = {
  jump: { from: 'below', arrow: 'up', color: '#39e0b0', shapes: ['ball', 'fish', 'bubble'] },
  duck: { from: 'above', arrow: 'down', color: '#ff9f45', shapes: ['rock', 'brick', 'bird'] },
  right: { from: 'left', arrow: 'right', color: '#7fc4f2', shapes: ['car', 'ball', 'bee'] },
  left: { from: 'right', arrow: 'left', color: '#c084fc', shapes: ['car', 'ball', 'bee'] }
};
const NEEDS = ['jump', 'duck', 'right', 'left'];

const g = {
  obj: null,
  nextAt: 0,
  flash: 0,
  flashColor: '#ff4d8d',
  dodges: 0,
  missed: 0,
  shake: 0,
  lastAction: 'stand',
  seen: 0,
  framing: 'none',
  history: [],
  baseX: null,
  body: null,
  leanPeak: 0,
  lastNeed: '',
  bag: {}
};

function knobs(api) {
  return (api.diff && api.diff.jump) || { approach: APPROACH, gap: GAP, speed: 1 };
}

function pickNeed() {
  // never the same move twice in a row, and every move gets its turn
  const pool = NEEDS.filter((k) => k !== g.lastNeed);
  return pool[Math.floor(Math.random() * pool.length)];
}

function pickShape(need) {
  // a bag per move, so the three shapes take turns instead of repeating
  if (!g.bag[need] || !g.bag[need].length) {
    const s = KINDS[need].shapes.slice();
    for (let i = s.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = s[i]; s[i] = s[j]; s[j] = t;
    }
    g.bag[need] = s;
  }
  return g.bag[need].pop();
}

function makeObject(api, forceNeed) {
  const need = forceNeed || pickNeed();
  const kind = KINDS[need];
  const progress = Math.min(1, (api.elapsed || 0) / 45);
  const k = knobs(api);
  g.lastNeed = need;
  return {
    need,
    shape: pickShape(need),
    from: kind.from,
    arrow: kind.arrow,
    color: kind.color,
    t: 0,
    speed: (1 + progress * 0.7) * (k.speed || 1),
    sway: rand(0, TAU),
    dodged: false,
    resolved: false,
    arriveAt: 0,
    resolveAt: 0,
    x: 0,
    y: 0,
    size: 0,
    peakRise: 0,
    peakDrop: 0,
    peakLean: 0,
    peakLeanPx: 0,
    seenFrames: 0,
    blindFrames: 0,
    openAt: 0,
    closeAt: 0,
    winPre: 0,
    winPost: 0
  };
}

// where the shape is on screen right now. t < 1 is the approach, 1..1+EXIT is it
// travelling past the child before it goes.
function place(o, api) {
  const w = api.w;
  const h = api.h;
  const a = Math.min(1, o.t);
  const e = clamp((o.t - 1) / EXIT, 0, 1);
  const base = Math.max(88, h * 0.115);
  const size = base + base * 0.45 * a;
  if (o.from === 'below') {
    const y0 = h * 1.14;
    const y1 = h * 0.80;
    const y2 = h * 0.24;
    const y = a < 1 ? y0 + (y1 - y0) * a : y1 + (y2 - y1) * e;
    return { x: w / 2 + Math.sin(o.sway + a * 2.6) * w * 0.05, y, size };
  }
  if (o.from === 'above') {
    const y0 = -h * 0.16;
    const y1 = h * 0.34;
    const y2 = h * 0.94;
    const y = a < 1 ? y0 + (y1 - y0) * a : y1 + (y2 - y1) * e;
    return { x: w / 2 + Math.sin(o.sway + a * 2.6) * w * 0.05, y, size };
  }
  if (o.from === 'left') {
    const x0 = -w * 0.22;
    const x1 = w * 0.5;
    const x2 = w * 1.2;
    const x = a < 1 ? x0 + (x1 - x0) * a : x1 + (x2 - x1) * e;
    return { x, y: h * 0.56 + Math.sin(o.sway + a * 3.2) * h * 0.02, size };
  }
  const x0 = w * 1.22;
  const x1 = w * 0.5;
  const x2 = -w * 0.2;
  const x = a < 1 ? x0 + (x1 - x0) * a : x1 + (x2 - x1) * e;
  return { x, y: h * 0.56 + Math.sin(o.sway + a * 3.2) * h * 0.02, size };
}

function remember(now, action) {
  g.history.push({ t: now, action });
  const cutoff = now - 1500;
  while (g.history.length && g.history[0].t < cutoff) g.history.shift();
}

// was the right move held around the moment the shape arrived?
function heldAround(need, from, to) {
  for (const h of g.history) {
    if (h.t >= from && h.t <= to && h.action === need) return true;
  }
  return false;
}

/* ---------------- the four arrows ----------------
   One closed polygon per direction: the tip is at the far end in the direction
   of the move, the shaft runs back from it. Drawn filled with a dark edge so it
   reads on any shape colour, at any size. */
function arrowPath(ctx, dir, cx, cy, len) {
  const half = len / 2;
  const head = len * 0.44;          // length of the head
  const w = len * 0.3;              // half width of the head
  const shaft = len * 0.16;         // half width of the shaft
  ctx.beginPath();
  if (dir === 'up' || dir === 'down') {
    const s = dir === 'up' ? -1 : 1;         // where the tip points, in screen y
    const tip = cy + s * half;
    const base = cy + s * (half - head);
    const tail = cy - s * half;
    ctx.moveTo(cx, tip);
    ctx.lineTo(cx - w, base);
    ctx.lineTo(cx - shaft, base);
    ctx.lineTo(cx - shaft, tail);
    ctx.lineTo(cx + shaft, tail);
    ctx.lineTo(cx + shaft, base);
    ctx.lineTo(cx + w, base);
  } else {
    const s = dir === 'right' ? 1 : -1;      // where the tip points, in screen x
    const tip = cx + s * half;
    const base = cx + s * (half - head);
    const tail = cx - s * half;
    ctx.moveTo(tip, cy);
    ctx.lineTo(base, cy - w);
    ctx.lineTo(base, cy - shaft);
    ctx.lineTo(tail, cy - shaft);
    ctx.lineTo(tail, cy + shaft);
    ctx.lineTo(base, cy + shaft);
    ctx.lineTo(base, cy + w);
  }
  ctx.closePath();
}

function drawArrow(ctx, dir, x, y, size, color, weight) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  arrowPath(ctx, dir, x, y, size);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = Math.max(2, (weight || 8) * 0.4);
  ctx.strokeStyle = 'rgba(23,11,51,.9)';
  ctx.stroke();
  ctx.restore();
}

/* ---------------- the shapes themselves ----------------
   Each one is drawn to read as the thing it is at phone size: a car has a
   cabin, windows, wheels and a headlight; a bird has wings, a beak and an eye;
   a ball has panel seams. Everything gets a dark edge so it stands out from the
   scene without a container around it. */
function drawShape(ctx, shape, x, y, s, rot, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  const r = s * 0.5;
  const ink = 'rgba(23,11,51,.88)';
  const edge = Math.max(2, s * 0.045);
  ctx.shadowColor = 'rgba(0,0,0,.45)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (shape === 'ball') {
    const grd = ctx.createRadialGradient(-r * 0.32, -r * 0.38, r * 0.1, 0, 0, r);
    grd.addColorStop(0, '#fff8ec');
    grd.addColorStop(0.5, color);
    grd.addColorStop(1, '#2b6fb8');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    ctx.stroke();
    // panel seams, so it reads as a ball and not a dot
    ctx.beginPath();
    ctx.moveTo(-r * 0.62, -r * 0.62);
    ctx.quadraticCurveTo(0, 0, r * 0.62, r * 0.62);
    ctx.moveTo(r * 0.62, -r * 0.62);
    ctx.quadraticCurveTo(0, 0, -r * 0.62, r * 0.62);
    ctx.strokeStyle = 'rgba(23,11,51,.45)';
    ctx.lineWidth = Math.max(1.6, s * 0.03);
    ctx.stroke();
  } else if (shape === 'rock') {
    ctx.fillStyle = '#9aa3b2';
    ctx.beginPath();
    const pts = 9;
    for (let i = 0; i < pts; i++) {
      const a = (i / pts) * TAU;
      const rr = r * (0.76 + ((i * 37) % 10) / 34);
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.3, -r * 0.32, r * 0.24, r * 0.16, -0.5, 0, TAU);
    ctx.fill();
  } else if (shape === 'brick') {
    ctx.fillStyle = '#c9822f';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-r, -r * 0.72, r * 2, r * 1.44, r * 0.18);
    else ctx.rect(-r, -r * 0.72, r * 2, r * 1.44);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(23,11,51,.4)';
    ctx.lineWidth = Math.max(1.6, s * 0.035);
    ctx.beginPath();
    ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
    ctx.moveTo(0, -r * 0.72); ctx.lineTo(0, 0);
    ctx.moveTo(-r * 0.5, 0); ctx.lineTo(-r * 0.5, r * 0.72);
    ctx.moveTo(r * 0.5, 0); ctx.lineTo(r * 0.5, r * 0.72);
    ctx.stroke();
  } else if (shape === 'bird') {
    const flap = Math.sin(performance.now() / 110) * 0.3;
    ctx.fillStyle = color;
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    // a swept wing on each side, drawn behind the body
    ctx.beginPath();
    ctx.moveTo(-r * 0.08, r * 0.02);
    ctx.quadraticCurveTo(-r * 0.72, -r * (0.55 + flap), -r * 1.08, r * 0.16);
    ctx.quadraticCurveTo(-r * 0.6, r * 0.16, -r * 0.08, r * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r * 0.08, r * 0.02);
    ctx.quadraticCurveTo(r * 0.72, -r * (0.55 + flap), r * 1.08, r * 0.16);
    ctx.quadraticCurveTo(r * 0.6, r * 0.16, r * 0.08, r * 0.24);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // body over the wings
    ctx.beginPath();
    ctx.ellipse(0, r * 0.12, r * 0.58, r * 0.42, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
    // head, beak, eye
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(r * 0.42, -r * 0.28, r * 0.3, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(r * 0.68, -r * 0.3);
    ctx.lineTo(r * 1.12, -r * 0.18);
    ctx.lineTo(r * 0.68, -r * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#170b33';
    ctx.beginPath();
    ctx.arc(r * 0.5, -r * 0.34, r * 0.07, 0, TAU);
    ctx.fill();
  } else if (shape === 'fish') {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.92, r * 0.6, 0, 0, TAU);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.82, 0);
    ctx.lineTo(-r * 1.42, -r * 0.5);
    ctx.lineTo(-r * 1.42, r * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.1, -r * 0.55);
    ctx.lineTo(r * 0.2, -r * 0.9);
    ctx.lineTo(r * 0.3, -r * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff8ec';
    ctx.beginPath();
    ctx.arc(r * 0.5, -r * 0.12, r * 0.15, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#170b33';
    ctx.beginPath();
    ctx.arc(r * 0.53, -r * 0.12, r * 0.07, 0, TAU);
    ctx.fill();
  } else if (shape === 'bubble') {
    ctx.fillStyle = 'rgba(127,196,242,.5)';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.beginPath();
    ctx.arc(-r * 0.32, -r * 0.36, r * 0.19, 0, TAU);
    ctx.fill();
  } else if (shape === 'car') {
    const bw = r * 1.15, bh = r * 0.5;
    // cabin
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-bw * 0.52, -bh * 0.1);
    ctx.lineTo(-bw * 0.24, -bh * 0.95);
    ctx.lineTo(bw * 0.3, -bh * 0.95);
    ctx.lineTo(bw * 0.58, -bh * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    ctx.stroke();
    // windows
    ctx.fillStyle = 'rgba(255,248,236,.85)';
    ctx.beginPath();
    ctx.moveTo(-bw * 0.4, -bh * 0.18);
    ctx.lineTo(-bw * 0.2, -bh * 0.8);
    ctx.lineTo(-bw * 0.02, -bh * 0.8);
    ctx.lineTo(-bw * 0.02, -bh * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(bw * 0.06, -bh * 0.18);
    ctx.lineTo(bw * 0.06, -bh * 0.8);
    ctx.lineTo(bw * 0.24, -bh * 0.8);
    ctx.lineTo(bw * 0.42, -bh * 0.18);
    ctx.closePath();
    ctx.fill();
    // body
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(-bw, -bh * 0.2, bw * 2, bh * 1.05, bh * 0.34);
    else ctx.rect(-bw, -bh * 0.2, bw * 2, bh * 1.05);
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    ctx.stroke();
    // headlight
    ctx.fillStyle = '#ffe066';
    ctx.beginPath();
    ctx.ellipse(bw * 0.84, bh * 0.22, bh * 0.18, bh * 0.14, 0, 0, TAU);
    ctx.fill();
    // wheels
    ctx.fillStyle = '#170b33';
    ctx.beginPath();
    ctx.arc(-bw * 0.56, bh * 0.86, bh * 0.42, 0, TAU);
    ctx.arc(bw * 0.56, bh * 0.86, bh * 0.42, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#b8c2d0';
    ctx.beginPath();
    ctx.arc(-bw * 0.56, bh * 0.86, bh * 0.17, 0, TAU);
    ctx.arc(bw * 0.56, bh * 0.86, bh * 0.17, 0, TAU);
    ctx.fill();
  } else if (shape === 'bee') {
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.92, r * 0.58, 0, 0, TAU);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = ink;
    ctx.lineWidth = edge;
    ctx.stroke();
    ctx.fillStyle = '#170b33';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.ellipse(i * r * 0.4, 0, r * 0.09, r * 0.55, 0, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,248,236,.75)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.12, -r * 0.58, r * 0.4, r * 0.2, -0.45, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(r * 0.26, -r * 0.56, r * 0.3, r * 0.16, 0.45, 0, TAU);
    ctx.fill();
    // stinger and eye
    ctx.fillStyle = '#170b33';
    ctx.beginPath();
    ctx.moveTo(-r * 0.92, 0);
    ctx.lineTo(-r * 1.2, r * 0.16);
    ctx.lineTo(-r * 0.92, r * 0.26);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.6, -r * 0.14, r * 0.1, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function badge(ctx, api, text, color, y) {
  ctx.save();
  ctx.font = '800 22px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width;
  const bw = tw + 44;
  const bh = 50;
  ctx.fillStyle = 'rgba(23,11,51,.82)';
  api.roundRect(ctx, api.w / 2 - bw / 2, y - bh / 2, bw, bh, 25);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillText(text, api.w / 2, y + 1);
  ctx.restore();
}

const MOVE_LABEL = { jump: 'نطيت', duck: 'اتخبيت', right: 'يمين', left: 'شمال', stand: 'واقف' };
const MOVE_COLOR = { jump: '#39e0b0', duck: '#39b6ff', right: '#7fc4f2', left: '#c084fc', stand: '#fff8ec' };

export default {
  id: 'jump',
  name: 'اقفز واتفادى',
  emoji: '🪨',
  color: '#ff9f45',
  needs: 'pose',
  duration: DURATION,
  hint: 'ابعد خطوة لورا عشان نشوف جسمك كله',
  instruction: 'الشكل بييجي من الناحية اللي لازم تتحرك ناحيتها. طلع من تحت؟ انط لفوق. نزل من فوق؟ اتخبى. جه من الشمال؟ اتحرك يمين. جه من اليمين؟ اتحرك شمال. السهم اللي على الشكل بيقولك تروح فين',

  init(api) {
    g.body = (api && api.body) || null;
    g.obj = null;
    g.nextAt = 0;
    g.flash = 0;
    g.shake = 0;
    g.dodges = 0;
    g.missed = 0;
    g.lastAction = 'stand';
    g.seen = 0;
    g.framing = 'none';
    g.history = [];
    g.baseX = null;
    g.leanPeak = 0;
    g.lastNeed = '';
    g.bag = {};
  },

  debug(api) {
    return {
      obj: g.obj ? {
        need: g.obj.need,
        shape: g.obj.shape,
        from: g.obj.from,
        arrow: g.obj.arrow,
        t: Math.round(g.obj.t * 1000) / 1000,
        x: Math.round(g.obj.x),
        y: Math.round(g.obj.y),
        size: Math.round(g.obj.size),
        resolved: g.obj.resolved,
        dodged: g.obj.dodged,
        skipped: !!g.obj.skipped,
        peakRise: Math.round(g.obj.peakRise * 1000) / 1000,
        peakDrop: Math.round(g.obj.peakDrop * 1000) / 1000,
        peakLean: Math.round(g.obj.peakLean * 1000) / 1000,
        peakLeanPx: Math.round(g.obj.peakLeanPx),
        body: g.body ? { torsoPx: g.body.torsoPx, shoulderWPx: g.body.shoulderWPx, baseY: g.body.baseY, baseX: g.body.baseX } : null,
        passPx: g.body ? { jump: Math.round(JUMP_FRAC * g.body.torsoPx), duck: Math.round(DUCK_FRAC * g.body.torsoPx), step: Math.round(LEAN_FRAC * g.body.shoulderWPx) } : null,
        seenFrames: g.obj.seenFrames,
        blindFrames: g.obj.blindFrames,
        window: { pre: g.obj.winPre, post: g.obj.winPost, openAt: g.obj.openAt }
      } : null,
      windowForLevel: winFor(api),
      dodges: g.dodges,
      missed: g.missed,
      action: g.lastAction,
      framing: g.framing,
      seenFrames: g.seen,
      knobs: knobs(api),
      needs: NEEDS.slice(),
      kinds: NEEDS.map((k) => ({ need: k, from: KINDS[k].from, arrow: KINDS[k].arrow, shapes: KINDS[k].shapes.slice() }))
    };
  },

  // a test can ask for a specific move instead of waiting for one
  spawn(api, need) {
    g.obj = makeObject(api, need);
    const p = place(g.obj, api);
    g.obj.x = p.x;
    g.obj.y = p.y;
    g.obj.size = p.size;
    return g.obj.need;
  },

  update(dt, api) {
    // The round always uses the body measured FOR THIS ROUND. init() runs before
    // the calibration, so caching api.body there meant the round ran on the
    // previous measurement. Read the live one every frame instead.
    if (api && api.body) g.body = api.body;
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.6);
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 3);

    const pose = api.pose;
    let action = 'stand';
    let leanNow = 0;
    if (pose && pose.visible) {
      g.seen++;
      g.framing = pose.framing || 'good';
      if (pose.action === 'jump' || pose.action === 'duck') {
        action = pose.action;
        g.baseX = null;      // a jump or a duck is not a step: start the step reference again
      } else if (pose.shoulder && api.w) {
        const x = pose.shoulder.x / api.w;
        if (g.baseX == null) g.baseX = x;
        const dx = x - g.baseX;
        leanNow = Math.abs(dx);
        if (dx > LEAN_BAND) action = 'right';
        else if (dx < -LEAN_BAND) action = 'left';
        else g.baseX += (x - g.baseX) * 0.005;  // drift with him, slowly, so a real step is never absorbed
      }
    } else {
      g.seen = 0;
      g.framing = 'none';
      g.baseX = null;
    }
    g.lastAction = action;
    // the biggest sideways move seen recently, so one clear step counts even if
    // he steps back to the middle straight after
    if (leanNow > g.leanPeak) g.leanPeak = leanNow;
    else g.leanPeak = Math.max(0, g.leanPeak - 0.002);
    remember(api.now, action);

    if (!g.obj) {
      if (api.now >= g.nextAt) {
        g.obj = makeObject(api);
        const p0 = place(g.obj, api);
        g.obj.x = p0.x;
        g.obj.y = p0.y;
        g.obj.size = p0.size;
      }
      return;
    }

    const o = g.obj;
    o.t += (dt / (knobs(api).approach || APPROACH)) * o.speed;
    const p = place(o, api);
    o.x = p.x;
    o.y = p.y;
    o.size = p.size;

    // ---- the fairness window ----
    // The check is not a single frame. It opens a moment before the shape
    // reaches him and closes a moment after it passes, and it remembers the
    // strongest move seen anywhere inside it. One clean jump is enough, it does
    // not have to be held, and a frame where the body is not tracked is ignored
    // rather than counted against him.
    const win = winFor(api);
    const perT = ((knobs(api).approach || APPROACH) * 1000) / Math.max(0.2, o.speed);
    const msToGo = (1 - o.t) * perT;
    if (!o.openAt && msToGo <= win.pre) {
      o.openAt = api.now;
      o.winPre = win.pre;
      o.winPost = win.post;
    }
    if (o.openAt && !o.resolved) {
      const reliable = !!(pose && pose.visible && pose.reliable !== false);
      if (reliable) {
        o.seenFrames++;
        const b = g.body;
        if (b && b.torsoPx > 8 && pose.shoulder) {
          // pixels moved from his own measured standing pose, so distance from
          // the camera does not change what counts
          o.peakRise = Math.max(o.peakRise, b.baseY - pose.shoulder.y);
          o.peakDrop = Math.max(o.peakDrop, pose.shoulder.y - b.baseY);
          if (b.shoulderWPx > 8) {
            o.peakLeanPx = Math.max(o.peakLeanPx, Math.abs(pose.shoulder.x - b.baseX));
          }
        } else {
          const pr = Number(pose.peakRise);
          const pd = Number(pose.peakDrop);
          if (Number.isFinite(pr)) o.peakRise = Math.max(o.peakRise, pr);
          if (Number.isFinite(pd)) o.peakDrop = Math.max(o.peakDrop, pd);
        }
        if (g.leanPeak > o.peakLean) o.peakLean = g.leanPeak;
      } else {
        o.blindFrames++;
      }
      if ((o.t - 1) * perT >= win.post) {
        o.resolved = true;
        const b = g.body;
        const usePx = !!(b && b.torsoPx > 8);
        const jumpPass = usePx ? JUMP_FRAC * b.torsoPx : JUMP_PASS;
        const duckPass = usePx ? DUCK_FRAC * b.torsoPx : DUCK_PASS;
        const leanPass = usePx && b.shoulderWPx > 8 ? LEAN_FRAC * b.shoulderWPx : LEAN_BAND;
        let ok;
        if (o.need === 'jump') ok = o.peakRise >= jumpPass;
        else if (o.need === 'duck') ok = o.peakDrop >= duckPass;
        else ok = usePx && b.shoulderWPx > 8 ? o.peakLeanPx >= leanPass : o.peakLean >= leanPass;
        if (ok) {
          o.dodged = true;
          g.dodges++;
          api.add(1);
          api.success();
          burst(o.x, o.y, { count: 16, power: 1.1 });
        } else if (o.seenFrames <= 2) {
          // the camera never really saw him inside the window: not his miss, so
          // it neither scores nor fails
          o.skipped = true;
        } else {
          g.missed++;
          g.flash = 1;
          g.flashColor = o.color;
          g.shake = 1;
          api.fail();
        }
      }
    }


    if (o.t >= 1 + EXIT) {
      const progress = Math.min(1, (api.elapsed || 0) / 45);
      g.obj = null;
      g.nextAt = api.now + (knobs(api).gap || GAP) * 1000 * (1 - 0.3 * progress);
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    ctx.save();
    if (g.shake > 0) {
      ctx.translate(Math.sin(api.now / 22) * 10 * g.shake, 0);
    }

    const vig = ctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(23,11,51,.7)');
    vig.addColorStop(0.5, 'rgba(23,11,51,.15)');
    vig.addColorStop(1, 'rgba(23,11,51,.72)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    const o = g.obj;

    // the side the shape comes from glows, so the origin reads before the shape
    // arrives: floor for jump, sky for duck, left for right, right for left
    if (o && o.t < 0.75) {
      const a = 1 - clamp(o.t / 0.75, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.25 + a * 0.55;
      let grd;
      if (o.from === 'below') {
        grd = ctx.createLinearGradient(0, h, 0, h * 0.62);
        grd.addColorStop(0, o.color);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(0, h * 0.62, w, h * 0.38);
      } else if (o.from === 'above') {
        grd = ctx.createLinearGradient(0, 0, 0, h * 0.38);
        grd.addColorStop(0, o.color);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(0, 0, w, h * 0.38);
      } else if (o.from === 'left') {
        grd = ctx.createLinearGradient(0, 0, w * 0.42, 0);
        grd.addColorStop(0, o.color);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(0, 0, w * 0.42, h);
      } else {
        grd = ctx.createLinearGradient(w, 0, w * 0.58, 0);
        grd.addColorStop(0, o.color);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(w * 0.58, 0, w * 0.42, h);
      }
      ctx.restore();
    }

    if (o) {
      const p = clamp(o.t, 0, 1);
      const rot = o.from === 'left' || o.from === 'right' ? 0 : Math.sin(p * 6) * 0.08;

      drawShape(ctx, o.shape, o.x, o.y, o.size, rot, o.color);

      // the arrow sits above the shape like a road sign, never on top of it, so
      // the car still reads as a car and the bird as a bird
      const hard = api.level === 'hard';
      const signH = o.size * (hard ? 0.62 : 0.46);
      const signW = signH * 1.24;
      // the sign sits on the side the shape is heading for, so it stays in frame
      // and its position agrees with the arrow inside it
      const gap = o.size * 0.62 + signH * 0.62;
      let signX = o.x;
      let signY = o.y;
      if (o.arrow === 'down') signY = o.y + gap;
      else if (o.arrow === 'up') signY = o.y - gap;
      else if (o.arrow === 'right') signX = o.x + gap;
      else signX = o.x - gap;
      const alpha = clamp((o.t - 0.12) / 0.18, 0, 1);
      if (alpha > 0) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = 'rgba(23,11,51,.82)';
        api.roundRect(ctx, signX - signW / 2, signY - signH / 2, signW, signH, signH * 0.34);
        ctx.fill();
        ctx.strokeStyle = o.color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        drawArrow(ctx, o.arrow, signX, signY, signH * 0.66, o.color, signH * 0.2);
        ctx.restore();
      }
    }

    // one small dot where the body is, and nothing drawn over the child
    const pose = api.pose;
    if (pose && pose.visible && pose.shoulder) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = '#39e0b0';
      ctx.shadowColor = 'rgba(57,224,176,.8)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(pose.shoulder.x, pose.shoulder.y, 8, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    const f = g.framing;
    const badgeY = Math.max(106, h * 0.125);
    if (api.elapsed > 5.8) {
      if (f === 'good') badge(ctx, api, 'أشوفك', '#39e0b0', badgeY);
      else if (f === 'close' || f === 'partial') badge(ctx, api, 'ابعد شوية لورا', '#ffd23f', badgeY);
      else badge(ctx, api, 'قف قدام الكاميرا', '#ff9f45', badgeY);
    }

    const act = g.lastAction;
    const bx = w / 2;
    const by = Math.max(150, h * 0.2);
    ctx.fillStyle = 'rgba(23,11,51,.7)';
    api.roundRect(ctx, bx - 108, by - 30, 216, 60, 30);
    ctx.fill();
    ctx.fillStyle = MOVE_COLOR[act] || '#fff8ec';
    ctx.font = '800 24px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(MOVE_LABEL[act] || 'واقف', bx, by + 2);

    ctx.restore();

    if (g.flash > 0) {
      ctx.fillStyle = api.hexA(g.flashColor, g.flash * 0.35);
      ctx.fillRect(0, 0, w, h);
    }
  },

  cleanup() {
    g.obj = null;
    g.history = [];
    g.baseX = null;
  },

  result(score) {
    const stars = score >= 14 ? 3 : score >= 8 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'نطاط شاطر!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(score),
      unit: 'تفاديت'
    };
  }
};
