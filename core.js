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
      // a burst is drawn from the icon table, never with fillText: a text emoji
      // is an empty box on a phone that has no glyph for it
      drawEmoji(ctx, p.emoji, p.x, p.y, p.size * 1.8, { shadow: false, rot: p.rot });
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
  '\u{1F58C}\ufe0f': { f: '#ff9f45', d: 'M20.5 3.5l-9 9 3 3 9-9z', f2: '#ffd23f', d2: 'M11.5 12.5l3 3-6 2.4-1.6-1.6z' },
  '\u{1F3A8}': { f: '#ffd9b3', d: 'M12 3a9 9 0 0 0 0 18c1.6 0 2-1 1.6-2-.5-1.4.4-2.4 1.9-2.4H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3z', f2: '#ff4d8d', d2: 'M8.2 8.2a1.6 1.6 0 1 0 .01 0zM12 6.4a1.6 1.6 0 1 0 .01 0zM7 13a1.6 1.6 0 1 0 .01 0z' },
  '\u{1F3A9}': { f: '#2b2b4a', d: 'M7.5 14V5.4h9V14z', f2: '#4a4a6b', d2: 'M2.6 16.6h18.8v2.2H2.6z' },
  '\u{1F50D}': { s: '#7fc4f2', w: 2.6, d: 'M10.4 4.2a6.2 6.2 0 1 0 0 12.4 6.2 6.2 0 0 0 0-12.4zM15.4 15.4L21 21' },
  '\u{1F5D1}\ufe0f': { f: '#ff6b6b', d: 'M6.5 8h11l-1 12.2h-9z', f2: '#ff9f9f', d2: 'M4.5 5.6h15v2.2h-15zM9.6 3.2h4.8v2H9.6z' },
  '\u{1F507}': { f: '#fff8ec', d: 'M3.4 9.4h3.4L11.4 5v14l-4.6-4.4H3.4z', s: '#ff6b6b', w: 2.4, d2: 'M15.4 9l5.2 6M20.6 9l-5.2 6' },
  '\u{1F50A}': { f: '#fff8ec', d: 'M3.4 9.4h3.4L11.4 5v14l-4.6-4.4H3.4z', s: '#39e0b0', w: 2.4, d2: 'M15 8.4a5 5 0 0 1 0 7.2M18 5.6a9 9 0 0 1 0 12.8' },
  '\u2728': { f: '#ffd23f', d: 'M9 3.4l1.7 4.2 4.2 1.7-4.2 1.7L9 15.2 7.3 11 3.1 9.3l4.2-1.7z', f2: '#fff8ec', d2: 'M17 13l1.1 2.6 2.6 1.1-2.6 1.1L17 20.4l-1.1-2.6-2.6-1.1 2.6-1.1z' },
  '\u274c': { s: '#ff6b6b', w: 3.4, d: 'M6.4 6.4l11.2 11.2M17.6 6.4L6.4 17.6' },
  '\u2705': { s: '#39e0b0', w: 3.2, d: 'M4.4 12.6l4.8 4.8L19.6 7' },
  '\u{1FA9E}': { f: '#c084fc', d: 'M12 2.6c3.4 0 6 2.8 6 6.4S15.4 17 12 17s-6-4.4-6-8 2.6-6.4 6-6.4z', f2: '#ede9fe', d2: 'M8.4 7.4c.9-1.4 2.2-2.2 3.6-2.4-1.6 1-2.6 2.4-3 4zM11.2 17.6h1.6v3.8h-1.6z' },
  '\u{1F590}\ufe0f': { f: '#ffd9b3', d: 'M8.4 13.6V6.2a1.5 1.5 0 0 1 3 0v6M11.4 12V5.2a1.5 1.5 0 0 1 3 0v7M14.4 12.2V7.4a1.5 1.5 0 0 1 3 0v7c0 4.2-2.6 7-6.2 7S6 18.6 6 15.4v-2.8a1.5 1.5 0 0 1 3 0' },
  '\u{1F522}': { f: '#39b6ff', d: 'M4.4 4.4h15.2v15.2H4.4z', f2: '#fff8ec', d2: 'M8 9.6a1.2 1.2 0 1 0 .01 0zM12 9.6a1.2 1.2 0 1 0 .01 0zM16 9.6a1.2 1.2 0 1 0 .01 0zM8 14.4a1.2 1.2 0 1 0 .01 0zM12 14.4a1.2 1.2 0 1 0 .01 0zM16 14.4a1.2 1.2 0 1 0 .01 0z' },
  '\u{1F388}': { f: '#ff4d8d', d: 'M12 3.2c3.4 0 6 2.8 6 6.2s-2.6 6.6-6 6.6-6-3.2-6-6.6 2.6-6.2 6-6.2z', f2: '#fff8ec', d2: 'M11 16.4h2l-.6 1.6h-.8zM12 18c1.6 1-.8 2 .4 3' },
  '\u{1FAA8}': { f: '#9aa3b2', d: 'M4.6 17.4l4-8.4 3.6 2.6 2.8-3 4.4 8.8z', f2: '#79818f', d2: 'M4 19h16v1.8H4z' },
  '\u{1F985}': { f: '#c9822f', d: 'M12 4.4c1.2 2.4 3.4 3.6 7.4 3.4-2 2-4.2 2.8-6 2.8l-1.4 8-1.4-8c-1.8 0-4-.8-6-2.8 4 .2 6.2-1 7.4-3.4z' },
  '\u2b06\ufe0f': { f: '#ffd23f', d: 'M12 3l6.4 7.4h-4.2V21H9.8V10.4H5.6z' },
  '\u2b07\ufe0f': { f: '#ffd23f', d: 'M12 21l-6.4-7.4h4.2V3h4.4v10.6h4.2z' },
  '\u2b06': { f: '#ffd23f', d: 'M12 3l6.4 7.4h-4.2V21H9.8V10.4H5.6z' },
  '\u2b07': { f: '#ffd23f', d: 'M12 21l-6.4-7.4h4.2V3h4.4v10.6h4.2z' },
  '\u{1F57A}': { layers: [
    { d: 'M12 3.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z', s: '#ffd9b3', w: 2.6 },
    { d: 'M12 9.2v5', s: '#39b6ff', w: 3 },
    { d: 'M12 9.8L7 6.2M12 9.8l5-3.6', s: '#ffd9b3', w: 2.4 },
    { d: 'M12 14.2l-3.8 6.4M12 14.2l3.8 6.4', s: '#2b2b6b', w: 3 }
  ] },
  '\u{1F389}': { f: '#ff9f45', d: 'M4 20l3-8 5 5z', f2: '#ff4d8d', d2: 'M13 3.4l1.4 3.4 3.4 1.4-3.4 1.4L13 13l-1.4-3.4L8.2 8.2l3.4-1.4zM19 12l.9 2.1 2.1.9-2.1.9L19 18l-.9-2.1-2.1-.9 2.1-.9z' },
  '\u{1F642}': { f: '#ffd23f', d: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z', f2: '#3a1d00', d2: 'M8.6 9.4a1.2 1.2 0 1 0 .01 0zM15.4 9.4a1.2 1.2 0 1 0 .01 0zM7.8 13.6h8.4c-.6 2.4-2.2 3.8-4.2 3.8s-3.6-1.4-4.2-3.8z' },
  '\u{1F463}': { f: '#ffe0b3', d: 'M7.4 4.6c1.6 0 2.6 1.4 2.6 3.4S9 12 7.4 12 4.8 10 4.8 8s1-3.4 2.6-3.4zM8 13.6c1.6 0 2.4 1.2 2.4 3s-.8 3.4-2.4 3.4-2.4-1.6-2.4-3.4.8-3 2.4-3z', f2: '#ffd9b3', d2: 'M16.6 7.4c1.6 0 2.6 1.4 2.6 3.4S18.2 15 16.6 15 14 13 14 10.8s1-3.4 2.6-3.4zM17.2 16.4c1.6 0 2.4 1.2 2.4 3s-.8 3.4-2.4 3.4-2.4-1.6-2.4-3.4.8-3 2.4-3z' },
  '\u{1F9CD}': { f: '#7fc4f2', d: 'M12 2.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zM8.4 9.4h7.2l-1 6.2H15l1 6h-2.6l-.8-4.6h-1.2L10.6 21.6H8l1-6h-.4z' },
  '\u{1F338}': { f: '#ff8fb1', d: 'M12 8.4c1.2-2.4 4-2.6 4.6-.4.6 2-1.4 3.4-3 3.4 1.6 0 3.6 1.4 3 3.4-.6 2.2-3.4 2-4.6-.4-1.2 2.4-4 2.6-4.6.4-.6-2 1.4-3.4 3-3.4-1.6 0-3.6-1.4-3-3.4.6-2.2 3.4-2 4.6.4z', f2: '#ffd23f', d2: 'M10.6 11.4h2.8v2.8h-2.8z' },

  /* --- content sprites: fruit, count and mirror sets --- */
  '\u{1F34E}': { f: '#ff4d4d', d: 'M12 7.4c-2.8-2-6.8-.8-6.8 4 0 4 3 6.8 5 6.8.9 0 1.3-.5 1.8-.5s.9.5 1.8.5c2 0 5-2.8 5-6.8 0-4.8-4-6-6.8-4z', f2: '#39e0b0', d2: 'M12 7.4c0-2 1.4-3.6 3.4-4 .1 2-1.3 3.6-3.4 4z' },
  '\u{1F34C}': { f: '#ffd23f', d: 'M4.2 13.4c1 4 4.4 6.6 8.6 6.6 4.4 0 7.4-2.6 7.6-6.2-3.4 2.6-11 2.6-16.2-.4z', f2: '#8a5a00', d2: 'M4.2 13.4c.2-1.6.6-2.6 1.4-3.4l1.2 1.6c-.6.8-.9 1.6-1 2.4z' },
  '\u{1F353}': { f: '#ff4d6d', d: 'M12 5l5.4 3.2-1.2 8.6L12 21l-4.2-4.2L6.6 8.2z', f2: '#ffe0e6', d2: 'M9.6 9.4a1 1 0 1 0 .01 0zM14 9.4a1 1 0 1 0 .01 0zM12 13a1 1 0 1 0 .01 0zM9.2 15a.9.9 0 1 0 .01 0zM14.6 15a.9.9 0 1 0 .01 0z' },
  '\u{1F347}': { f: '#a855f7', d: 'M12 8.6a1.7 1.7 0 1 0 .01 0zM9 11a1.7 1.7 0 1 0 .01 0zM15 11a1.7 1.7 0 1 0 .01 0zM12 13.4a1.7 1.7 0 1 0 .01 0zM9.4 15.8a1.7 1.7 0 1 0 .01 0zM14.6 15.8a1.7 1.7 0 1 0 .01 0zM12 18.2a1.6 1.6 0 1 0 .01 0z', f2: '#39e0b0', d2: 'M12 8.6V5.4c0-1 .8-1.8 1.8-2' },
  '\u{1F34A}': { f: '#ff9f45', d: 'M12 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', f2: '#39e0b0', d2: 'M12 5c0-1.4 1-2.4 2.4-2.6M9.4 8.6a3 3 0 0 1 2-1.4' },
  '\u{1F349}': { f: '#ff4d6d', d: 'M3 6a15 15 0 0 0 18 0L12 21z', f2: '#39e0b0', d2: 'M3 6h18c0 1-.2 2-.6 2.8H3.6C3.2 8 3 7 3 6z' },
  '\u{1F34B}': { f: '#ffe066', d: 'M6.6 8.2c2.4-2.4 6.4-2.4 8.8 0s2.4 6.4 0 8.8-6.4 2.4-8.8 0-2.4-6.4 0-8.8z', f2: '#fff8ec', d2: 'M9 10.4a3.4 3.4 0 0 1 2.4-1.4' },
  '\u{1F351}': { f: '#ffb07a', d: 'M12 7.6c-2.6-2-6.6-.8-6.6 4 0 4 3 6.8 5 6.8.8 0 1.2-.5 1.6-.5s.8.5 1.6.5c2 0 5-2.8 5-6.8 0-4.8-4-6-6.6-4z', f2: '#39e0b0', d2: 'M12 7.6c0-2 1.2-3.4 3-3.8-.2 1.8-1.2 3.2-3 3.8z' },
  '\u{1F350}': { f: '#b8e986', d: 'M12 4.6c1.6 0 2.4 1.4 2.4 3.4 2.4 1.2 3.4 3.4 3.4 5.6 0 3.4-2.6 5.8-5.8 5.8S6.2 17 6.2 13.6c0-2.2 1-4.4 3.4-5.6 0-2 .8-3.4 2.4-3.4z', f2: '#6b8f3a', d2: 'M12 4.6c0-1 .6-1.8 1.6-2.2' },
  '\u{1F424}': { f: '#ffd23f', d: 'M12 6a7 7 0 1 0 0 14 7 7 0 0 0 0-14z', f2: '#ff9f45', d2: 'M17.6 12l3.4 1.6-3.4 1.6zM9.6 10.4a1.1 1.1 0 1 0 .01 0zM14 10.4a1.1 1.1 0 1 0 .01 0z' },
  '\u{1F41F}': { f: '#39b6ff', d: 'M3 12c2.6-4 6-6 9.4-6 3 0 5.4 1.6 6.6 4l2-4v12l-2-4c-1.2 2.4-3.6 4-6.6 4C9 18 5.6 16 3 12z', f2: '#170b33', d2: 'M8.4 11a1.1 1.1 0 1 0 .01 0z' },
  '\u{1F697}': { f: '#ff4d6d', d: 'M3.4 15.6c0-1.6.6-2.6 1.8-3l1.6-3.6c.4-.9 1.2-1.4 2.2-1.4h5.6c1 0 1.8.5 2.2 1.4l1.6 3.6c1.2.4 1.8 1.4 1.8 3v2.2h-2.4v-1.6H5.8v1.6H3.4z', f2: '#170b33', d2: 'M6.4 15.4a1.4 1.4 0 1 0 .01 0zM17.6 15.4a1.4 1.4 0 1 0 .01 0z' },
  '\u{1F36A}': { f: '#d9a066', d: 'M12 4.4a7.6 7.6 0 1 0 0 15.2 7.6 7.6 0 0 0 0-15.2z', f2: '#5a3a1a', d2: 'M9 9a1.1 1.1 0 1 0 .01 0zM14 8.4a1.1 1.1 0 1 0 .01 0zM11.4 13.6a1.1 1.1 0 1 0 .01 0zM15.2 13a1 1 0 1 0 .01 0zM9.6 15.4a1 1 0 1 0 .01 0z' },
  '\u{1F451}': { f: '#ffd23f', d: 'M3.4 8l4 3.4L12 5l4.6 6.4 4-3.4-1.6 10H5z', f2: '#ff4d6d', d2: 'M6 15.4h12l-.4 2.6H6.4z' },
  '\u{1F393}': { f: '#2b2b4a', d: 'M12 6l9 3.6-9 3.6-9-3.6z', f2: '#ffd23f', d2: 'M6.4 11.4v4.2c0 1.6 2.6 2.8 5.6 2.8s5.6-1.2 5.6-2.8v-4.2l-5.6 2.2zM19.6 10.6v4.6' },
  '\u{1F9E2}': { f: '#39b6ff', d: 'M4 15.4c0-4 3.2-6.8 7.6-6.8s7.6 2.8 7.6 6.8z', f2: '#2b6fb8', d2: 'M4 15.4h16.4c1.4 0 2.2.6 2.2 1.4s-.8 1.4-2.2 1.4H4z' },
  '\u{1F430}': { f: '#f2f4f8', d: 'M9 12.6C7.6 9.6 7.4 6 8.8 5.2c1.4-.8 2.8 1.6 3.2 4.6M15 12.6c1.4-3 1.6-6.6.2-7.4-1.4-.8-2.8 1.6-3.2 4.6M12 9.6a5.2 5.2 0 1 0 0 10.4 5.2 5.2 0 0 0 0-10.4z', f2: '#ff8fb1', d2: 'M10.4 13.4a1 1 0 1 0 .01 0zM13.6 13.4a1 1 0 1 0 .01 0zM12 15.8a1 1 0 1 0 .01 0z' },
  '\u{1F380}': { f: '#ff4d8d', d: 'M11 12L4 7.4v9.2zM13 12l7-4.6v9.2z', f2: '#ff8fb1', d2: 'M12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8z' },
  '\u{1F920}': { f: '#c9971a', d: 'M6.6 15V7.6c0-1.2.8-2 2-2h6.8c1.2 0 2 .8 2 2V15z', f2: '#ffd23f', d2: 'M6.6 13h10.8v2H6.6zM2.6 15.4h18.8v2.6H2.6z' },
  '\u{1F308}': { layers: [
    { s: '#ff4d4d', w: 2.4, d: 'M2.8 18.6a9.2 9.2 0 0 1 18.4 0' },
    { s: '#ff9f45', w: 2.4, d: 'M5.2 18.6a6.8 6.8 0 0 1 13.6 0' },
    { s: '#39e0b0', w: 2.4, d: 'M7.6 18.6a4.4 4.4 0 0 1 8.8 0' },
    { s: '#7fc4f2', w: 2.4, d: 'M10 18.6a2 2 0 0 1 4 0' }
  ] },
};
export function glyph(ch) { return G[ch] || null; }
// a dark fill inside the gold active chip disappears, so gold-and-dark icons
// get a light twin when the chip is the selected one
const DARK = { '#2b2b4a': '#fff8ec', '#4a4a6b': '#ffd23f', '#8a5a00': '#fff8ec', '#170b33': '#fff8ec', '#5a3a1a': '#fff8ec', '#2b6fb8': '#bfe4ff', '#c9971a': '#ffe9b0', '#79818f': '#e6ebf2' };
function lightFill(f) { return DARK[f] || f; }
export function glyphSvg(ch, size = 22, light = false) {
  const g = G[ch];
  const head = '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true" style="display:block">';
  if (!g) return head + '<circle cx="12" cy="12" r="3.2" fill="currentColor"/></svg>';
  const F = (c) => (light ? lightFill(c || 'currentColor') : (c || 'currentColor'));
  let out = head;
  if (g.layers) {
    for (const L of g.layers) {
      out += '<path d="' + L.d + '" fill="none" stroke="' + (light ? lightFill(L.s) : L.s) + '" stroke-width="' + (L.w || 2) + '" stroke-linecap="round"/>';
    }
    return out + '</svg>';
  }
  if (g.d) out += '<path d="' + g.d + '" fill="' + F(g.f) + '"/>';
  if (g.d2) out += '<path d="' + g.d2 + '" fill="' + F(g.f2 || g.f) + '"/>';
  if (g.s) out += '<path d="' + (g.d2 && !g.d ? g.d2 : g.d) + '" fill="none" stroke="' + (light ? lightFill(g.s) : g.s) + '" stroke-width="' + (g.w || 2) + '" stroke-linecap="round" stroke-linejoin="round"/>';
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
    // Nothing is allowed to fall back to the emoji font any more: on a phone
    // without that glyph it draws as an empty box. An unmapped icon gets a plain
    // drawn dot instead, so no text emoji can reach the screen.
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(2, size * 0.2), 0, TAU);
    ctx.fillStyle = '#ffd23f';
    ctx.fill();
    ctx.restore();
    return;
  }
  const k = size / 24;
  ctx.scale(k, k);
  ctx.translate(-12, -12);
  if (g.layers) {
    for (const L of g.layers) {
      ctx.strokeStyle = L.s;
      ctx.lineWidth = L.w || 2;
      ctx.lineCap = 'round';
      ctx.stroke(new Path2D(L.d));
    }
    ctx.restore();
    return;
  }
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
