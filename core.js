// Shared helpers: viewport mapping, sound, particles, drawing bits.
// Kept separate so game modules can import it without importing the app shell.

export const view = { w: 0, h: 0, dpr: 1 };
const vid = { w: 1280, h: 720 };

export function setViewport(w, h, dpr) {
  view.w = w; view.h = h; view.dpr = dpr;
}
export function setVideoSize(w, h) {
  if (w > 0) vid.w = w;
  if (h > 0) vid.h = h;
}

// Landmarks arrive in unmirrored video space. With the selfie camera the
// <video> is CSS-mirrored, so x is flipped; with the rear camera it is not.
let mirror = true;
export function setMirror(v) { mirror = !!v; }
export function getMirror() { return mirror; }

// Map a landmark through the object-fit: cover crop, flipping x when mirrored.
export function mapPoint(nx, ny) {
  const vw = vid.w, vh = vid.h;
  const scale = Math.max(view.w / vw, view.h / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const dx = (view.w - dw) / 2;
  const dy = (view.h - dh) / 2;
  return { x: (mirror ? 1 - nx : nx) * dw + dx, y: ny * dh + dy };
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];
export const lerp = (a, b, t) => a + (b - a) * t;
export const TAU = Math.PI * 2;
export const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",serif';

/* ---------------- sound ---------------- */
let ac = null;
export function initAudio() {
  if (ac) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) { try { ac = new AC(); } catch (e) { ac = null; } }
}
export function resumeAudio() {
  if (ac && ac.state === 'suspended') ac.resume().catch(() => {});
}
export function tone(freq, dur = 0.16, type = 'sine', vol = 0.28, bend = 1.9) {
  if (!ac) return;
  resumeAudio();
  const t = ac.currentTime;
  const o = ac.createOscillator();
  const g = ac.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * bend), t + dur * 0.65);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur + 0.03);
}
export const pop = (f = 520) => tone(f, 0.16, 'sine', 0.3, 1.9);
export const boop = (f = 380) => tone(f, 0.2, 'triangle', 0.26, 1.6);
export function success() {
  [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.19, 'triangle', 0.22, 1.15), i * 90));
}
export function fail() {
  tone(240, 0.24, 'sawtooth', 0.13, 0.55);
}
export function whoosh() {
  tone(180, 0.28, 'sine', 0.12, 3.2);
}

/* ---------------- particles ---------------- */
export const parts = [];
const CONFETTI = ['#ffd23f', '#ff4d8d', '#39e0b0', '#39b6ff', '#fff8ec', '#c084fc'];

export function burst(x, y, opt = {}) {
  const n = opt.count ?? 14;
  const power = opt.power ?? 1;
  const colors = opt.colors || CONFETTI;
  for (let i = 0; i < n; i++) {
    const a = (TAU * i) / n + Math.random() * 0.5;
    const sp = (90 + Math.random() * 210) * power;
    parts.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 1,
      decay: 1.7,
      size: 4 + Math.random() * 7,
      color: pick(colors),
      grav: 340,
      rot: Math.random() * TAU,
      vr: rand(-8, 8),
      emoji: null
    });
  }
  if (opt.emoji) {
    parts.push({ x, y, vx: 0, vy: -40, life: 1, decay: 1.6, size: opt.emojiSize || 30,
      color: '#fff', grav: 60, rot: 0, vr: 0, emoji: opt.emoji });
  }
}

export function sparkle(x, y, opt = {}) {
  const n = opt.count ?? 1;
  for (let i = 0; i < n; i++) {
    parts.push({
      x: x + rand(-8, 8), y: y + rand(-8, 8),
      vx: rand(-40, 40), vy: rand(-70, -10),
      life: 1, decay: rand(1.1, 2),
      size: rand(2, 5.5),
      color: opt.color || pick(['#fff8ec', '#ffd23f', '#ffd6ff']),
      grav: -20, rot: 0, vr: 0, emoji: null
    });
  }
}

export function updateParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt * p.decay;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.grav * dt;
    p.vx *= 0.98;
    p.rot += p.vr * dt;
  }
}

export function drawParts(ctx) {
  for (const p of parts) {
    ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
    if (p.emoji) {
      ctx.font = `${p.size * 1.8}px ${EMOJI_FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.emoji, p.x, p.y);
    } else {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      const s = p.size * Math.max(0.2, p.life);
      ctx.fillRect(-s / 2, -s / 2, s, s * 1.4);
      ctx.restore();
    }
  }
  ctx.globalAlpha = 1;
}

/* ---------------- drawing ---------------- */
export function drawEmoji(ctx, ch, x, y, size, opt = {}) {
  ctx.save();
  ctx.translate(x, y);
  if (opt.rot) ctx.rotate(opt.rot);
  if (opt.alpha != null) ctx.globalAlpha = opt.alpha;
  ctx.font = `${size}px ${EMOJI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (opt.glow) {
    ctx.shadowColor = opt.glow;
    ctx.shadowBlur = opt.blur ?? 22;
  } else if (opt.shadow !== false) {
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
  }
  ctx.fillText(ch, 0, 0);
  ctx.restore();
}

// progress ring used for dwell-to-select
export function drawRing(ctx, x, y, r, p, color = '#ffd23f', width = 8) {
  ctx.save();
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.stroke();
  if (p > 0) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * Math.min(1, p));
    ctx.stroke();
  }
  ctx.restore();
}

// soft fingertip cursor
export function drawCursor(ctx, x, y, color = '#ffd23f', pulse = 1) {
  const r = 26 * pulse;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, 'rgba(255,255,255,.92)');
  g.addColorStop(0.35, hexA(color, 0.6));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = hexA(color, 0.85);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(x, y, 13, 0, TAU);
  ctx.stroke();
}

export function hexA(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
