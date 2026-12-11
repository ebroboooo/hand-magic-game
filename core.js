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

/* ---------------- drawn icons, never text glyphs ----------------
   A phone with no emoji font draws an empty box where an emoji character is,
   which is what he kept seeing. Every icon here is vector path data on a 24x24
   grid, used twice: as inline <svg> for HUD buttons, and through Path2D on the
   canvas for the games that used to draw an emoji character. */
const G = {
  '\u2b50': { f: '#ffd23f', d: 'M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.6L12 17.6 6.1 20.7l1.2-6.6L2.5 9.5l6.6-.9z' },
  '\u270f\ufe0f': { f: '#ffd23f', d: 'M4 20l1.6-5.2L16.2 4.2l3.6 3.6L9.2 18.4z', f2: '#8a5a00', d2: 'M4 20l1.6-5.2 3.6 3.6z' },
  '\U0001f58c\ufe0f': { f: '#ff9f45', d: 'M20.5 3.5l-9 9 3 3 9-9z', f2: '#ffd23f', d2: 'M11.5 12.5l3 3-6 2.4-1.6-1.6z' },
  '\U0001f3a8': { f: '#ffd9b3', d: 'M12 3a9 9 0 0 0 0 18c1.6 0 2-1 1.6-2-.5-1.4.4-2.4 1.9-2.4H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3z', f2: '#ff4d8d', d2: 'M8.2 8.2a1.6 1.6 0 1 0 .01 0zM12 6.4a1.6 1.6 0 1 0 .01 0zM7 13a1.6 1.6 0 1 0 .01 0z' },
  '\U0001f308': { s: '#ff4d4d', w: 2.6, d: 'M3.2 18a8.8 8.8 0 0 1 17.6 0' },
  '\U0001f3a9': { f: '#2b2b4a', d: 'M7.5 14V5.4h9V14z', f2: '#4a4a6b', d2: 'M2.6 16.6h18.8v2.2H2.6z' },
  '\U0001f50d': { s: '#7fc4f2', w: 2.6, d: 'M10.4 4.2a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4zM15.4 15.4L21 21' },
  '\U0001f5d1\ufe0f': { f: '#ff6b6b', d: 'M6.5 8h11l-1 12.2h-9z', f2: '#ff9f9f', d2: 'M4.5 5.6h15v2.2h-15zM9.6 3.2h4.8v2H9.6z' },
  '\U0001f507': { f: '#fff8ec', d: 'M3.4 9.4h3.4L11.4 5v14l-4.6-4.4H3.4z', s: '#ff6b6b', w: 2.4, d2: 'M15.4 9l5.2 6M20.6 9l-5.2 6' },
  '\U0001f50a': { f: '#fff8ec', d: 'M3.4 9.4h3.4L11.4 5v14l-4.6-4.4H3.4z', s: '#39e0b0', w: 2.4, d2: 'M15 8.4a5 5 0 0 1 0 7.2M18 5.6a9 9 0 0 1 0 12.8' },
  '\u2728': { f: '#ffd23f', d: 'M9 3.4l1.7 4.2 4.2 1.7-4.2 1.7L9 15.2 7.3 11 3.1 9.3l4.2-1.7z', f2: '#fff8ec', d2: 'M17 13l1.1 2.6 2.6 1.1-2.6 1.1L17 20.4l-1.1-2.6-2.6-1.1 2.6-1.1z' },
  '\u274c': { s: '#ff6b6b', w: 3.4, d: 'M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6' },
  '\u2705': { s: '#39e0b0', w: 3.2, d: 'M4.4 12.6l4.8 4.8L19.6 7' },
  '\U0001fa9e': { f: '#c084fc', d: 'M12 2.6c3.4 0 6 2.8 6 6.4S15.4 17 12 17s-6-4.4-6-8 2.6-6.4 6-6.4z', f2: '#ede9fe', d2: 'M8.4 7.4c.9-1.4 2.2-2.2 3.6-2.4-1.6 1-2.6 2.4-3 4zM11.2 17.6h1.6v3.8h-1.6z' },
  '\U0001f590\ufe0f': { f: '#ffd9b3', d: 'M8.4 13.6V6.2a1.5 1.5 0 0 1 3 0v6M11.4 12V5.2a1.5 1.5 0 0 1 3 0v7M14.4 12.2V7.4a1.5 1.5 0 0 1 3 0v7c0 4.2-2.6 7-6.2 7S6 18.6 6 15.4v-2.8a1.5 1.5 0 0 1 3 0' },
  '\U0001f522': { f: '#39b6ff', d: 'M4.4 4.4h15.2v15.2H4.4z', f2: '#fff8ec', d2: 'M8 9.6a1.2 1.2 0 1 0 .01 0zM12 9.6a1.2 1.2 0 1 0 .01 0zM16 9.6a1.2 1.2 0 1 0 .01 0zM8 14.4a1.2 1.2 0 1 0 .01 0zM12 14.4a1.2 1.2 0 1 0 .01 0zM16 14.4a1.2 1.2 0 1 0 .01 0z' },
  '\U0001f388': { f: '#ff4d8d', d: 'M12 3.2c3.4 0 6 2.8 6 6.2s-2.6 6.6-6 6.6-6-3.2-6-6.6 2.6-6.2 6-6.2z', f2: '#fff8ec', d2: 'M11 16.4h2l-.6 1.6h-.8zM12 18c1.6 1-.8 2 .4 3' },
  '\U0001faa8': { f: '#9aa3b2', d: 'M4.6 17.4l4-8.4 3.6 2.6 2.8-3 4.4 8.8z', f2: '#79818f', d2: 'M4 19h16v1.8H4z' },
  '\U0001f985': { f: '#c9822f', d: 'M12 4.4c1.2 2.4 3.4 3.6 7.4 3.4-2 2-4.2 2.8-6 2.8l-1.4 8-1.4-8c-1.8 0-4-.8-6-2.8 4 .2 6.2-1 7.4-3.4z' },
  '\u2b06\ufe0f': { f: '#ffd23f', d: 'M12 3l6.4 7.4h-4.2V21H9.8V10.4H5.6z' },
  '\u2b07\ufe0f': { f: '#ffd23f', d: 'M12 21l-6.4-7.4h4.2V3h4.4v10.6h4.2z' },
  '\u2b06': { f: '#ffd23f', d: 'M12 3l6.4 7.4h-4.2V21H9.8V10.4H5.6z' },
  '\u2b07': { f: '#ffd23f', d: 'M12 21l-6.4-7.4h4.2V3h4.4v10.6h4.2z' },
  '\U0001f389': { f: '#ff9f45', d: 'M4 20l3-8 5 5z', f2: '#ff4d8d', d2: 'M13 3.4l1.4 3.4 3.4 1.4-3.4 1.4L13 13l-1.4-3.4L8.2 8.2l3.4-1.4zM19 12l.9 2.1 2.1.9-2.1.9L19 18l-.9-2.1-2.1-.9 2.1-.9z' },
  '\U0001f642': { f: '#ffd23f', d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', f2: '#3a1d00', d2: 'M8.6 9.4a1.2 1.2 0 1 0 .01 0zM15.4 9.4a1.2 1.2 0 1 0 .01 0zM7.8 13.6h8.4c-.6 2.4-2.2 3.8-4.2 3.8s-3.6-1.4-4.2-3.8z' },
  '\U0001f463': { f: '#ffe0b3', d: 'M7.4 4.6c1.6 0 2.6 1.4 2.6 3.4S9 12 7.4 12 4.8 10 4.8 8s1-3.4 2.6-3.4zM8 13.6c1.6 0 2.4 1.2 2.4 3s-.8 3.4-2.4 3.4-2.4-1.6-2.4-3.4.8-3 2.4-3z', f2: '#ffd9b3', d2: 'M16.6 7.4c1.6 0 2.6 1.4 2.6 3.4S18.2 15 16.6 15 14 13 14 10.8s1-3.4 2.6-3.4zM17.2 16.4c1.6 0 2.4 1.2 2.4 3s-.8 3.4-2.4 3.4-2.4-1.6-2.4-3.4.8-3 2.4-3z' },
  '\U0001f9cd': { f: '#7fc4f2', d: 'M12 2.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM8.4 9.4h7.2l-1 6.2H15l1 6h-2.6l-.8-4.6h-1.2L10.6 21.6H8l1-6h-.4z' },
  '\U0001f338': { f: '#ff8fb1', d: 'M12 8.4c1.2-2.4 4-2.6 4.6-.4.6 2-1.4 3.4-3 3.4 1.6 0 3.6 1.4 3 3.4-.6 2.2-3.4 2-4.6-.4-1.2 2.4-4 2.6-4.6.4-.6-2 1.4-3.4 3-3.4-1.6 0-3.6-1.4-3-3.4.6-2.2 3.4-2 4.6.4z', f2: '#ffd23f', d2: 'M10.6 11.4h2.8v2.8h-2.8z' }
};
export function glyph(ch) { return G[ch] || null; }
export function glyphSvg(ch, size = 22) {
  const g = G[ch];
  const head = '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true" style="display:block">';
  if (!g) return head + '<circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>';
  let out = head;
  if (g.d) out += '<path d="' + g.d + '" fill="' + (g.f || 'currentColor') + '"/>';
  if (g.d2) out += '<path d="' + g.d2 + '" fill="' + (g.f2 || g.f || 'currentColor') + '"/>';
  if (g.s) out += '<path d="' + (g.d2 && !g.d ? g.d2 : g.d) + '" fill="none" stroke="' + g.s + '" stroke-width="' + (g.w || 2) + '" stroke-linecap="round" stroke-linejoin="round"/>';
  return out + '</svg>';
}

export function drawEmoji(ctx, ch, x, y, size, opt = {}) {
  const g = G[ch];
  ctx.save();
  ctx.translate(x, y);
  if (opt.rot) ctx.rotate(opt.rot);
  if (opt.alpha != null) ctx.globalAlpha = opt.alpha;
  if (opt.glow) {
    ctx.shadowColor = opt.glow;
    ctx.shadowBlur = opt.blur ?? 22;
  } else if (opt.shadow !== false) {
    ctx.shadowColor = 'rgba(0,0,0,.45)';
    ctx.shadowBlur = 12;
    ctx.shadowOffsetY = 4;
  }
  if (!g) {
    // not mapped yet: keep the old text rendering so a game's content does not
    // turn into blank dots. The list of what is still unmapped is in the plan.
    ctx.font = `${size}px ${EMOJI_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, 0, 0);
    ctx.restore();
    return;
  }
  const k = size / 24;
  ctx.scale(k, k);
  ctx.translate(-12, -12);
  if (g.d) { ctx.fillStyle = g.f || '#fff8ec'; ctx.fill(new Path2D(g.d)); }
  if (g.d2) { ctx.fillStyle = g.f2 || g.f || '#fff8ec'; ctx.fill(new Path2D(g.d2)); }
  if (g.s) {
    ctx.strokeStyle = g.s;
    ctx.lineWidth = g.w || 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(new Path2D((g.d2 && !g.d) ? g.d2 : g.d));
  }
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
