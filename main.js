import { FilesetResolver, HandLandmarker, PoseLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';
import * as core from './core.js';
import { createPoseTracker } from './pose.js';
import fruit from './games/fruit.js';
import balloons from './games/balloons.js';
import jump from './games/jump.js';
import dog from './games/dog.js';
import counting from './games/count.js';
import mirror from './games/mirror.js';
import letters from './games/letters.js';
import star from './games/star.js';
import draw from './games/draw.js';
import dance from './games/dance.js';
import duel from './games/duel.js';

const VISION_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const POSE_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

const GAMES = [fruit, balloons, jump, dog, counting, mirror, letters, star, draw, dance, duel];

// One plain instruction line per game, shown for the first seconds of a round
// so a child or a parent knows what to do without guessing.
const INSTRUCTIONS = {
  fruit: 'حرّك صبعك على الفواكه عشان تفرقعها',
  balloons: 'حرّك صبعك على البالونات عشان تفرقعها',
  jump: 'ابعد خطوة لورا وخلي جسمك كله في الشاشة. انط لما الحجر ييجي، واتخبى لما الطير ييجي',
  count: 'عدّ الحاجات اللي في الشاشة، وحرّك صبعك للرقم الصح',
  mirror: 'حرّك إيدك والعب بالقبعات والألوان والنجوم',
  letters: 'امشي بصبعك على النقطة اللي بتنور لحد ما تكمّل الحرف',
  star: 'لحق النجمة بإيدك وامسكها',
  draw: 'ارسم بصبعك في الهوا، واختار الأداة من الشريط اللي تحت',
  dance: 'قلّد الأفاتار: بص على الحركة اللي بيعملها واعملها بإيدك أو بجسمك',
};
const INSTRUCTION_MS = 5600;

// Inline SVG icons for the menu cards. Emoji depend on the device's font and
// render as empty boxes on phones and browsers without the right glyphs, so
// every card draws its own icon instead.
const ICON_STYLE = 'width:1em;height:1em;display:block';
const ICONS = {
  fruit: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><path d="M24 15c-6-4-14-1-14 9 0 8 6 14 10 14 2 0 3-1 4-1s2 1 4 1c4 0 10-6 10-14 0-10-8-13-14-9z" fill="#ff4d4d"/><path d="M24 15c0-5 3-8 7-9" stroke="#7bd66b" stroke-width="3" fill="none" stroke-linecap="round"/><ellipse cx="18" cy="21" rx="3" ry="4.5" fill="#fff" opacity=".35"/></svg>',
  balloons: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><ellipse cx="24" cy="18" rx="11" ry="13" fill="#ff4d8d"/><path d="M24 31l-3.5 4h7z" fill="#ff4d8d"/><path d="M24 35c5 3-5 5 0 9" stroke="#fff8ec" stroke-width="2" fill="none" stroke-linecap="round"/><ellipse cx="20" cy="13" rx="3" ry="4" fill="#fff" opacity=".5"/></svg>',
  jump: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><path d="M13 29l4-10 10-4 9 6-2 12-13 4z" fill="#ff9f45"/><path d="M17 21l9 5 5-6" stroke="#a8531a" stroke-width="2.4" fill="none" stroke-linejoin="round" opacity=".55"/><path d="M24 5v8M15 9l4 6M33 9l-4 6" stroke="#ffd23f" stroke-width="3.2" stroke-linecap="round"/></svg>',
  dog: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><path d="M11 27c0-5 4-8 9-8h9l5-5 3 3-3 4 3 3-4 3H20c-4 0-6 2-6 4z" fill="#e8a34a"/><path d="M29 19l4-6 4 2-3 6z" fill="#c9822f"/><path d="M14 30l-4 9M20 30l-2 10M30 30l4 9M36 29l6 8" stroke="#c9822f" stroke-width="3.4" stroke-linecap="round"/><rect x="33" y="15" width="2.6" height="3" rx="1.2" fill="#4a2b12"/><path d="M8 22c-3-2-5-1-6 1" stroke="#c9822f" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M24 4l1.6 3.4 3.4 1.6-3.4 1.6L24 14l-1.6-3.4L19 9l3.4-1.6z" fill="#ffd23f"/></svg>',
  count: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><rect x="7" y="7" width="34" height="34" rx="9" fill="#39b6ff"/><circle cx="18" cy="18" r="3.6" fill="#fff"/><circle cx="30" cy="18" r="3.6" fill="#fff"/><circle cx="24" cy="24" r="3.6" fill="#fff"/><circle cx="18" cy="30" r="3.6" fill="#fff"/><circle cx="30" cy="30" r="3.6" fill="#fff"/></svg>',
  mirror: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><ellipse cx="24" cy="19" rx="12" ry="14" fill="#c084fc"/><ellipse cx="24" cy="19" rx="8" ry="10" fill="#ede9fe" opacity=".8"/><path d="M24 33v10" stroke="#8b5cf6" stroke-width="5.5" stroke-linecap="round"/></svg>',
  letters: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><path d="M33 7l8 8-21 21-10 3 3-10z" fill="#39e0b0"/><path d="M33 7l8 8-4.5 4.5-8-8z" fill="#fff8ec"/><path d="M10 39l3-10 7 7z" fill="#ffd23f"/></svg>',
  star: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><path d="M24 5l6 12.2 13.4 1.9-9.7 9.5 2.3 13.4L24 35.7 12 42l2.3-13.4-9.7-9.5L18 17.2z" fill="#ffd23f"/><path d="M24 12l3.4 7 7.6 1-5.5 5.4 1.3 7.6L24 29.5" fill="#fff" opacity=".3"/></svg>',
  draw: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><path d="M29 7l12 12-16 16-12-12z" fill="#ff4d8d"/><path d="M13 23l12 12-4 6-10-3-3-10z" fill="#ffd23f"/><circle cx="10" cy="38" r="3.4" fill="#39e0b0"/></svg>',
  dance: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><circle cx="24" cy="11" r="6" fill="#ffd9b3"/><path d="M24 18l-5 10 4 3 3-6 3 6 4-3-5-10z" fill="#39b6ff"/><path d="M19 22l-9-6M29 22l9-6" stroke="#ffd9b3" stroke-width="4" stroke-linecap="round"/><path d="M23 31l-4 10M25 31l4 10" stroke="#2b2b6b" stroke-width="4" stroke-linecap="round"/><path d="M40 10l2 4 4 2-4 2-2 4-2-4-4-2 4-2z" fill="#ffd23f"/></svg>',
  duel: '<svg viewBox="0 0 48 48" style="' + ICON_STYLE + '"><path d="M24 4c4 6 7 9 7 15a7 7 0 1 1-14 0c0-6 3-9 7-15z" fill="#39b6ff"/><circle cx="24" cy="19" r="3" fill="#fff8ec"/><path d="M18 30l-4 8M30 30l4 8M24 30v10" stroke="#ff9f45" stroke-width="4" stroke-linecap="round"/><path d="M36 34l8 8M44 34l-8 8" stroke="#ff4d8d" stroke-width="4" stroke-linecap="round"/></svg>'
};


// One table of numbers per level. Every game reads its own slice through
// api.diff, so a level change reaches all of them and stays in one place.
// Multipliers are relative to the medium values the games already use.
const DIFFICULTY = {
  easy: {
    label: 'سهل',
    jump: { approach: 2.4, gap: 0.75, speed: 0.5 },
    dog: { approach: 2.4, gap: 0.75, speed: 0.75 },
    letters: { radius: 1.3, dwell: 1.4 },
    fruit: { hit: 1.25, every: 1.35, speed: 0.75 },
    balloons: { hit: 1.25, every: 1.35 },
    star: { catch: 1.25, speed: 0.7 },
    count: { dwell: 1.35, max: 3 },
    dance: { tolerance: 1.35, windowMs: 6000 },
    duel: { approach: 2.4, gap: 0.85, speed: 0.5 }
  },
  medium: {
    label: 'متوسط',
    jump: { approach: 1.8, gap: 0.5, speed: 1 },
    dog: { approach: 1.8, gap: 0.5, speed: 1 },
    letters: { radius: 1, dwell: 1 },
    fruit: { hit: 1, every: 1, speed: 1 },
    balloons: { hit: 1, every: 1 },
    star: { catch: 1, speed: 1 },
    count: { dwell: 1, max: 4 },
    dance: { tolerance: 1, windowMs: 5000 },
    duel: { approach: 1.8, gap: 0.6, speed: 1 }
  },
  hard: {
    label: 'صعب',
    jump: { approach: 1.35, gap: 0.35, speed: 1.4 },
    dog: { approach: 1.35, gap: 0.35, speed: 1.3 },
    letters: { radius: 0.78, dwell: 0.62 },
    fruit: { hit: 0.8, every: 0.72, speed: 1.3 },
    balloons: { hit: 0.8, every: 0.72 },
    star: { catch: 0.8, speed: 1.35 },
    count: { dwell: 0.7, max: 5 },
    dance: { tolerance: 0.75, windowMs: 4000 },
    duel: { approach: 1.35, gap: 0.4, speed: 1.4 }
  }
};
const LEVELS = ['easy', 'medium', 'hard'];
const LEVEL_KEY = 'hm-level';
let level = 'easy';
try {
  const saved = localStorage.getItem(LEVEL_KEY) || sessionStorage.getItem(LEVEL_KEY);
  if (saved && DIFFICULTY[saved]) level = saved;
} catch (e) { /* private mode */ }

function setLevel(id, quiet) {
  if (!DIFFICULTY[id]) return;
  level = id;
  // saved on the device, so it survives a reload and a relaunch of the app
  try { localStorage.setItem(LEVEL_KEY, id); } catch (e) { /* ignore */ }
  try { sessionStorage.setItem(LEVEL_KEY, id); } catch (e) { /* ignore */ }
  syncLevelUI();
  if (!quiet) toast('الصعوبة: ' + DIFFICULTY[id].label);
}
// the pill inside a round cycles through the levels, so it can be changed
// without leaving the game
function cycleLevel() {
  const i = LEVELS.indexOf(level);
  setLevel(LEVELS[(i + 1) % LEVELS.length]);
}

function styleLevelButtons() {
  const box = document.getElementById('levelBar');
  if (!box) return;
  Array.from(box.children).forEach((b) => {
    const on = b.dataset.level === level;
    b.style.background = on ? 'linear-gradient(90deg,#39e0b0,#ffd23f)' : 'transparent';
    b.style.color = on ? '#170b33' : '#fff8ec';
  });
}

function syncLevelUI() {
  const box = document.getElementById('levelBar');
  if (box) {
    Array.from(box.children).forEach((b) => {
      b.classList.toggle('on', b.dataset.level === level);
      b.setAttribute('aria-pressed', b.dataset.level === level ? 'true' : 'false');
    });
  }
  const pill = document.getElementById('levelPill');
  if (pill) pill.textContent = 'الصعوبة: ' + DIFFICULTY[level].label;
  styleLevelButtons();
}

function buildLevelBar() {
  const menu = document.getElementById('scr-menu');
  if (!menu || document.getElementById('levelBar')) { syncLevelUI(); return; }
  const bar = document.createElement('div');
  bar.id = 'levelBar';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'مستوى الصعوبة');
  bar.style.cssText = 'display:flex;gap:8px;justify-content:center;margin:10px auto 18px;padding:6px;border-radius:999px;background:rgba(23,11,51,.62);width:max-content;max-width:94vw;position:relative;z-index:3;box-shadow:0 6px 18px rgba(0,0,0,.28)';
  LEVELS.forEach((id) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.level = id;
    b.textContent = DIFFICULTY[id].label;
    b.style.cssText = 'border:0;border-radius:999px;padding:11px 22px;min-width:82px;font:inherit;font-weight:900;font-size:18px;background:transparent;color:#fff8ec;cursor:pointer;touch-action:manipulation';
    b.addEventListener('click', () => setLevel(id));
    bar.appendChild(b);
  });
  const grid = document.getElementById('gameGrid');
  menu.insertBefore(bar, grid || null);
  syncLevelUI();
}

function buildLevelPill() {
  const hud = document.getElementById('hud');
  if (!hud || document.getElementById('levelPill')) return;
  // a real button, because a child taps whatever looks like a button: tapping
  // this one moves the running round to the next level
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.id = 'levelPill';
  pill.className = 'pill';
  pill.setAttribute('aria-label', 'غيّر الصعوبة');
  // physical left, not inset-inline-start: in RTL that resolves to right:50% and
  // translateX(-50%) then pushed the pill off the left edge (clipped at 360)
  pill.style.cssText = 'left:50%;right:auto;transform:translateX(-50%);font-size:15px;font-weight:900;padding:8px 16px;opacity:.95;pointer-events:auto;border:1.5px solid rgba(255,210,63,.6);cursor:pointer;touch-action:manipulation';
  pill.addEventListener('click', (e) => { e.stopPropagation(); cycleLevel(); });
  hud.appendChild(pill);
  syncLevelUI();
}

// Introspection hooks for automated tests. Nothing in the shipped page sets
// this flag, so the hooks are inert in normal use.
const TEST = window.__HM_TEST__ === true;

const $ = (id) => document.getElementById(id);
const cam = $('cam');
const canvas = $('stage');
const ctx = canvas.getContext('2d');

const S = {
  phase: 'intro',       // intro | loading | menu | playing | ended | denied | error
  camState: 'idle',     // idle | requesting | live | denied | unavailable
  camError: '',
  w: 0, h: 0, dpr: 1,
  hands: [],
  primary: null,
  lastHandAt: 0,
  pose: null,
  poses: [],
  poseErr: '',
  handReady: false,
  poseReady: false,
  game: null,
  score: 0,
  timeLeft: 0,
  clockHold: 0,
  duration: 60,
  startAt: 0,
  elapsed: 0,
  hintText: 'ارفع إيدك قدام الكاميرا',
  hintOn: false,
  lastVideoTime: -1,
  lastPoseTime: -1,
  frames: 0,
  handsFound: 0,
  toolRects: [],
  hiddenAt: 0,
  lastFrameAt: 0,
  virtual: { hand: null, pose: null, lms: null },
  loadAbort: null,
  stallHit: false,
  lastByteAt: 0,
  pendingGame: null,
  prefetchOff: false,
  prefetchPaused: false
};

let handLandmarker = null;
let poseLandmarker = null;

/* ---------------- viewport ---------------- */
function resize() {
  if (typeof fitMenu === 'function') setTimeout(fitMenu, 0);
  S.dpr = Math.min(window.devicePixelRatio || 1, 2);
  S.w = window.innerWidth;
  S.h = window.innerHeight;
  canvas.width = Math.round(S.w * S.dpr);
  canvas.height = Math.round(S.h * S.dpr);
  canvas.style.width = S.w + 'px';
  canvas.style.height = S.h + 'px';
  ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
  core.setViewport(S.w, S.h, S.dpr);
  if (S.game && S.game.layout) S.game.layout(api);
  if (S.toolSpec) measureTools();
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 250));

/* ---------------- screens ---------------- */
function show(id) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('on'));
  if (id) $(id).classList.add('on');
}
function toast(msg, ms = 4200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('on'), ms);
}

/* ---------------- camera ---------------- */
// Which camera feeds the games: the selfie one by default, or the rear one.
// The choice is remembered, and it decides whether the picture is mirrored and
// which way a landmark maps to the screen, so the controls match what he sees.
let facing = 'user';
try { facing = localStorage.getItem('hm-cam') === 'rear' ? 'environment' : 'user'; } catch (e) {}

function applyCamMode() {
  const front = facing === 'user';
  if (core.setMirror) core.setMirror(front);
  cam.style.transform = front ? 'scaleX(-1)' : 'none';
  const b = document.getElementById('camBtn');
  if (b) {
    b.setAttribute('aria-label', front ? 'الكاميرا الخلفية' : 'الكاميرا الأمامية');
    b.title = front ? 'بدّل للكاميرا الخلفية' : 'بدّل للكاميرا الأمامية';
    b.style.opacity = front ? '1' : '0.85';
  }
}

async function switchCamera() {
  facing = facing === 'user' ? 'environment' : 'user';
  try { localStorage.setItem('hm-cam', facing === 'environment' ? 'rear' : 'front'); } catch (e) {}
  const st = cam.srcObject;
  if (st && st.getTracks) st.getTracks().forEach((t) => { try { t.stop(); } catch (e) {} });
  cam.srcObject = null;
  S.camState = 'idle';
  S.pose = null;
  S.poses = [];
  poseTrackers.forEach((t) => t.reset());
  applyCamMode();
  const ok = await startCamera();
  if (!ok) showDenied();
}

async function startCamera() {
  if (S.camState === 'live') return true;
  S.camState = 'requesting';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    S.camState = 'unavailable';
    S.camError = 'insecure';
    return false;
  }
  const constraints = {
    audio: false,
    video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
  };
  try {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    cam.srcObject = stream;
    cam.setAttribute('playsinline', '');
    cam.muted = true;
    await cam.play().catch(() => {});
    await new Promise((res) => {
      if (cam.readyState >= 2 && cam.videoWidth) return res();
      cam.onloadedmetadata = () => res();
      setTimeout(res, 2500);
    });
    core.setVideoSize(cam.videoWidth, cam.videoHeight);
    applyCamMode();
    S.camState = 'live';
    return true;
  } catch (err) {
    S.camState = 'denied';
    S.camError = (err && err.name) || 'Error';
    return false;
  }
}

/* ---------------- models ---------------- */
// The pose and hand models are a few megabytes from a CDN. Downloading them used
// to show a spinner with no end: a slow or blocked connection left the app on
// "بنجهّب اللعبة" for a minute and a half. Now the bytes are counted, the bar
// moves for real, there is a cancel button, and a download that stalls gives up
// with a retry instead of hanging.
// A fixed 45-second timeout used to fire in the middle of a healthy download on a
// slow connection: it showed the "needs internet" screen while the bytes were
// still arriving. It is an idle timeout now, it only gives up when nothing has
// arrived for a while, and whatever was already fetched is kept, so a retry
// carries on from where it stopped instead of pulling the 8 MB again.
const IDLE_STALL_MS = 22000;       // no new bytes for this long = a real stall
const VISION_TIMEOUT_MS = 120000;  // the small runtime from the CDN
const COMPILE_TIMEOUT_MS = 60000;  // building the model on this device
const PARTIAL_CACHE = 'hm-partial';

function partialKey(url) { return location.origin + '/__partial/' + encodeURIComponent(url); }

async function readPartial(url) {
  try {
    const c = await caches.open(PARTIAL_CACHE);
    const res = await c.match(partialKey(url));
    if (!res) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.length ? buf : null;
  } catch (e) { return null; }
}

async function writePartial(url, bytes) {
  try {
    const c = await caches.open(PARTIAL_CACHE);
    await c.put(partialKey(url), new Response(bytes.slice(), { headers: { 'content-type': 'application/octet-stream' } }));
  } catch (e) {}
}

async function clearPartial(url) {
  try { const c = await caches.open(PARTIAL_CACHE); await c.delete(partialKey(url)); } catch (e) {}
}

// keep a finished model where the service worker looks for it, so the next game
// and the next visit do not download it again
async function saveFullModel(url, bytes) {
  try {
    const c = await caches.open('hm-models');
    await c.put(new Request(url), new Response(bytes.slice(), { headers: { 'content-type': 'application/octet-stream' } }));
  } catch (e) {}
}

function ensureLoadUI() {
  const scr = $('scr-loading');
  if (!scr || $('loadBar')) return;
  const bar = document.createElement('div');
  bar.id = 'loadBar';
  bar.style.cssText = 'width:min(74vw,320px);height:12px;border-radius:999px;background:rgba(255,255,255,.18);overflow:hidden;margin:6px auto 0';
  const fill = document.createElement('div');
  fill.id = 'loadFill';
  fill.style.cssText = 'height:100%;width:0%;border-radius:999px;background:linear-gradient(90deg,#39e0b0,#ffd23f);transition:width .18s linear';
  bar.appendChild(fill);
  const btn = document.createElement('button');
  btn.id = 'btnCancelLoad';
  btn.type = 'button';
  btn.textContent = 'إلغاء';
  btn.style.cssText = 'margin-top:16px;padding:12px 26px;border:1.5px solid rgba(255,248,236,.5);border-radius:999px;background:transparent;color:#fff8ec;font:800 17px inherit;cursor:pointer;touch-action:manipulation';
  btn.addEventListener('click', () => {
    // the player stopped it on purpose: do not start it again behind the menu
    S.prefetchOff = true;
    if (S.loadAbort) { try { S.loadAbort.abort(); } catch (e) {} }
    openMenu();
  });
  scr.appendChild(bar);
  scr.appendChild(btn);
}

function loadProgress(p, text) {
  ensureLoadUI();
  const fill = $('loadFill');
  const t = $('loadingText');
  const pct = Math.max(0, Math.min(1, p));
  if (fill) fill.style.width = Math.round(pct * 100) + '%';
  if (t && text) t.textContent = text;
  chipPct(pct);
}

// the last stage is the browser building the model on this device: there are no
// bytes to count, so the bar goes to a slow pulse and says it is still working
// instead of sitting still at 94% looking broken
function setIndet(on, text) {
  ensureLoadUI();
  const bar = $('loadBar');
  const fill = $('loadFill');
  const t = $('loadingText');
  if (bar) bar.classList.toggle('indet', !!on);
  if (fill && on) fill.style.width = '100%';
  if (t && text) t.textContent = text;
  clearTimeout(setIndet._t);
  clearInterval(setIndet._iv);
  if (on) {
    // MediaPipe reports nothing while it builds the model on the device, so the
    // only honest number here is how long it has been going
    const started = Date.now();
    setIndet._iv = setInterval(() => {
      const el = $('loadingText');
      const b = $('loadBar');
      if (!el || !b || !b.classList.contains('indet')) return;
      el.textContent = 'بنجهّز الملف… ' + Math.round((Date.now() - started) / 1000) + ' ث';
    }, 1000);
  }
}

function ensureChip() {
  const scr = $('scr-menu');
  if (!scr) return null;
  const old = $('modelChip');
  if (old) return old;
  const chip = document.createElement('div');
  chip.id = 'modelChip';
  chip.style.cssText = 'display:none;align-self:center;margin:0 auto 8px;padding:7px 16px;border-radius:999px;background:rgba(255,255,255,.14);color:#fff8ec;font:700 13px inherit;text-align:center;max-width:90vw';
  const grid = $('gameGrid');
  if (grid && grid.parentNode === scr) scr.insertBefore(chip, grid);
  else scr.appendChild(chip);
  return chip;
}

let chipTimer = 0;
function chipSay(text, hideAfter) {
  const chip = ensureChip();
  if (!chip) return;
  clearTimeout(chipTimer);
  chip.textContent = text;
  chip.style.display = 'block';
  if (hideAfter) chipTimer = setTimeout(() => { chip.style.display = 'none'; }, hideAfter);
}

function chipPct(p) {
  const chip = $('modelChip');
  if (!chip || chip.style.display === 'none') return;
  chip.textContent = 'بنجهّز ملف الألعاب… ' + Math.round(p * 100) + '%';
}

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(label || 'timeout')), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

// Downloads one model file. If an earlier attempt left bytes behind, it asks the
// CDN for the rest of the file (a Range request) and carries on from there, and
// it only gives up when no new byte has arrived for IDLE_STALL_MS.
async function fetchBytes(url, onProgress) {
  const signal = S.loadAbort ? S.loadAbort.signal : undefined;
  // a finished model lives in hm-models, so a second visit or a second game on
  // the same device costs nothing
  try {
    const c = await caches.open('hm-models');
    const hit = await c.match(url);
    if (hit && hit.ok) {
      const all = new Uint8Array(await hit.arrayBuffer());
      if (all.length > 1000000) { if (onProgress) onProgress(all.length, all.length); return all; }
    }
  } catch (e) {}
  const have = await readPartial(url);
  const start = have ? have.length : 0;
  S.stallHit = false;
  S.lastByteAt = Date.now();
  const watchdog = setInterval(() => {
    if (Date.now() - S.lastByteAt > IDLE_STALL_MS) {
      S.stallHit = true;
      if (S.loadAbort) { try { S.loadAbort.abort(); } catch (e) {} }
    }
  }, 1000);
  let buf = null;
  let got = 0;
  let saved = 0;
  try {
    const res = await fetch(url, start > 0 ? { headers: { Range: 'bytes=' + start + '-' }, signal } : { signal });
    if (res.status === 416) {
      // the bytes we kept do not line up with the file any more: start clean
      await clearPartial(url);
      clearInterval(watchdog);
      return fetchBytes(url, onProgress);
    }
    if (!res.ok) throw new Error('model ' + res.status);
    const base = res.status === 206 ? start : 0;
    if (base === 0 && start > 0) await clearPartial(url);
    const total = (Number(res.headers.get('content-length')) || 0) + base;
    buf = new Uint8Array(total || Math.max(start, 4 << 20));
    if (base && have) buf.set(have.subarray(0, base), 0);
    got = base;
    saved = base;
    // a retry shows where it got to straight away, so the bar never drops back to 0
    if (base > 0 && onProgress) onProgress(base, total);
    if (TEST) console.log('[hm] resume at ' + base + ' of ' + total);
    if (!res.body || !res.body.getReader) {
      const all = new Uint8Array(await res.arrayBuffer());
      buf = new Uint8Array(all.length);
      buf.set(all);
      got = all.length;
      if (onProgress) onProgress(got, got);
    } else {
      const reader = res.body.getReader();
      for (;;) {
        const step = await reader.read();
        if (step.done) break;
        const v = step.value;
        if (got + v.length > buf.length) {
          const bigger = new Uint8Array(Math.max(buf.length * 2, got + v.length));
          bigger.set(buf.subarray(0, got), 0);
          buf = bigger;
        }
        buf.set(v, got);
        got += v.length;
        S.lastByteAt = Date.now();
        if (onProgress) onProgress(got, total);
        if (got - saved >= 524288) { saved = got; await writePartial(url, buf.subarray(0, got)); }
      }
    }
    if (total && got < total) {
      await writePartial(url, buf.subarray(0, got));
      throw new Error('model short');
    }
    await clearPartial(url);
    const out = buf.subarray(0, got);
    saveFullModel(url, out);
    return out;
  } catch (e) {
    if (buf && got > saved) await writePartial(url, buf.subarray(0, got));
    throw e;
  } finally {
    clearInterval(watchdog);
  }
}

let handLoadPromise = null;
let poseLoadPromise = null;

function loadHandModel() {
  if (handLandmarker) return Promise.resolve(handLandmarker);
  if (handLoadPromise) return handLoadPromise;
  const ctrl = S.loadAbort = new AbortController();
  handLoadPromise = (async () => {
    loadProgress(0.05, 'بنجهّب قراية الإيد…');
    // the small runtime and the bytes are fetched side by side, so a slow line
    // does not pay for them one after the other
    const visionP = withTimeout(FilesetResolver.forVisionTasks(VISION_WASM), VISION_TIMEOUT_MS, 'vision');
    visionP.catch(() => {});
    const handBytes = await fetchBytes(HAND_MODEL, (got, total) => {
      const p = 0.05 + (total ? got / total : 0.5) * 0.85;
      loadProgress(p, 'بننزّل ملف الإيد… ' + Math.round(p * 100) + '%');
    });
    const vision = await visionP;
    const opts = (delegate) => ({
      baseOptions: { modelAssetBuffer: handBytes, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.5,
      minHandTrackingConfidence: 0.5,
      minHandPresenceConfidence: 0.5
    });
    loadProgress(0.9, 'بنجهّز الملف…');
    setIndet(true, 'بنجهّز الملف…');
    try {
      handLandmarker = await withTimeout(HandLandmarker.createFromOptions(vision, opts('GPU')), COMPILE_TIMEOUT_MS, 'compile');
    } catch (e) {
      handLandmarker = await withTimeout(HandLandmarker.createFromOptions(vision, opts('CPU')), COMPILE_TIMEOUT_MS, 'compile');
    } finally {
      setIndet(false);
    }
    S.handReady = !!handLandmarker;
    return handLandmarker;
  })().finally(() => { handLoadPromise = null; if (S.loadAbort === ctrl) S.loadAbort = null; });
  return handLoadPromise;
}

function loadPoseModel() {
  if (poseLandmarker) return Promise.resolve(poseLandmarker);
  if (poseLoadPromise) return poseLoadPromise;
  const ctrl = S.loadAbort = new AbortController();
  poseLoadPromise = (async () => {
    loadProgress(0.05, 'بنجهّب قراية الجسم…');
    const visionP = withTimeout(FilesetResolver.forVisionTasks(VISION_WASM), VISION_TIMEOUT_MS, 'vision');
    visionP.catch(() => {});
    const poseBytes = await fetchBytes(POSE_MODEL, (got, total) => {
      const p = 0.05 + (total ? got / total : 0.5) * 0.85;
      loadProgress(p, 'بننزّل ملف الجسم… ' + Math.round(p * 100) + '%');
    });
    const vision = await visionP;
    const opts = (delegate) => ({
      baseOptions: { modelAssetBuffer: poseBytes, delegate },
      runningMode: 'VIDEO',
      numPoses: 2,
      outputSegmentationMasks: false,
      minPoseDetectionConfidence: 0.45,
      minPosePresenceConfidence: 0.45,
      minTrackingConfidence: 0.45
    });
    loadProgress(0.9, 'بنجهّز الملف…');
    setIndet(true, 'بنجهّز الملف…');
    try {
      poseLandmarker = await withTimeout(PoseLandmarker.createFromOptions(vision, opts('GPU')), COMPILE_TIMEOUT_MS, 'compile');
    } catch (e) {
      poseLandmarker = await withTimeout(PoseLandmarker.createFromOptions(vision, opts('CPU')), COMPILE_TIMEOUT_MS, 'compile');
    } finally {
      setIndet(false);
    }
    S.poseReady = !!poseLandmarker;
    return poseLandmarker;
  })().finally(() => { poseLoadPromise = null; if (S.loadAbort === ctrl) S.loadAbort = null; });
  return poseLoadPromise;
}

/* ---------------- detection ---------------- */
const HAND_LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];

function detectHands(now) {
  if (!handLandmarker || cam.readyState < 2 || !cam.videoWidth) return;
  if (cam.currentTime === S.lastVideoTime) return;
  S.lastVideoTime = cam.currentTime;
  let res = null;
  try {
    res = handLandmarker.detectForVideo(cam, now);
  } catch (e) {
    return;
  }
  S.frames++;
  const raw = (res && res.landmarks) || [];
  if (!raw.length) {
    if (performance.now() - S.lastHandAt > 420) {
      S.hands = [];
      S.primary = null;
    }
    return;
  }
  S.handsFound++;
  S.lastHandAt = performance.now();
  S.hands = raw.map((lms) => {
    const pts = lms.map((p) => core.mapPoint(p.x, p.y));
    const tip = pts[8];
    const thumb = pts[4];
    const palm = pts[9];
    return {
      lms,
      points: pts,
      tip,
      thumb,
      palm,
      wrist: pts[0],
      pinch: Math.hypot(tip.x - thumb.x, tip.y - thumb.y),
      x: tip.x,
      y: tip.y,
      visible: true
    };
  });
  S.primary = S.hands[0];
}

const poseTrackers = [createPoseTracker(), createPoseTracker()];

function poseFromLandmarks(lms, p) {
  return {
    visible: true,
    action: p.action,
    jumpAmt: p.jumpAmt,
    duckAmt: p.duckAmt,
    rise: p.rise,
    drop: p.drop,
    peakRise: p.peakRise,
    peakDrop: p.peakDrop,
    reliable: p.reliable !== false,
    framing: p.framing,
    confidence: p.confidence,
    lastJumpAt: p.lastJumpAt,
    lastDuckAt: p.lastDuckAt,
    at: p.at,
    nose: core.mapPoint(lms[0].x, lms[0].y),
    shoulder: core.mapPoint((lms[11].x + lms[12].x) / 2, (lms[11].y + lms[12].y) / 2),
    hip: core.mapPoint((lms[23].x + lms[24].x) / 2, (lms[23].y + lms[24].y) / 2),
    points: lms.map((q) => ({ ...core.mapPoint(q.x, q.y), visibility: typeof q.visibility === 'number' ? q.visibility : 1 }))
  };
}

function detectPose(now) {
  if (!poseLandmarker || cam.readyState < 2 || !cam.videoWidth) return;
  if (cam.currentTime === S.lastPoseTime) return;
  S.lastPoseTime = cam.currentTime;
  let res = null;
  try {
    res = poseLandmarker.detectForVideo(cam, now);
  } catch (e) {
    return;
  }
  const found = (res && res.landmarks) || [];
  if (!found.length) {
    if (S.pose && performance.now() - S.pose.at > 600) {
      S.pose = { ...S.pose, visible: false, action: 'stand', framing: 'none', at: performance.now() };
      S.poses = [];
    }
    return;
  }
  S.poses = found.slice(0, 2).map((lms, i) => {
    const p = poseTrackers[i].step(lms, performance.now());
    return p ? poseFromLandmarks(lms, p) : null;
  }).filter(Boolean);
  S.pose = S.poses[0] || null;
}

/* ---------------- HUD ---------------- */
function hudOn(on) {
  $('hud').classList.toggle('on', on);
  if (!on) {
    $('handHint').classList.remove('on');
    S.hintOn = false;
  }
}
function setScore(n) {
  S.score = n;
  $('score').textContent = String(n);
}
function setTimeUI() {
  if (S.duration <= 0) {
    $('timeBox').style.display = 'none';
    $('barWrap').style.display = 'none';
    return;
  }
  $('timeBox').style.display = '';
  $('barWrap').style.display = '';
  $('secs').textContent = String(Math.ceil(S.timeLeft));
  $('bar').style.width = Math.max(0, (S.timeLeft / S.duration) * 100) + '%';
  $('timeBox').classList.toggle('warn', S.timeLeft <= 10);
}

function renderTools(spec) {
  const wrap = $('tools');
  wrap.innerHTML = '';
  S.toolRects = [];
  S.toolSpec = spec;
  if (!spec || !spec.length) return;
  spec.forEach((t) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tool' + (t.active ? ' on' : '');
    b.setAttribute('aria-label', t.label || '');
    if (t.color) {
      const sw = document.createElement('span');
      sw.className = 'sw';
      sw.style.background = t.color;
      b.appendChild(sw);
    } else {
      b.innerHTML = core.glyphSvg(t.emoji, 26, !!t.active);
    }
    b.addEventListener('click', () => { if (t.onTap) t.onTap(); });
    wrap.appendChild(b);
  });
  measureTools();
}

// hit boxes for dwell-to-select, kept in sync with what is on screen
function measureTools() {
  const wrap = $('tools');
  const spec = S.toolSpec || [];
  S.toolRects = Array.from(wrap.children).map((el, i) => {
    const r = el.getBoundingClientRect();
    return { id: spec[i] ? spec[i].id : '', x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2, spec: spec[i] };
  });
}

function toolAt(x, y) {
  for (const t of S.toolRects) {
    if (Math.hypot(x - t.x, y - t.y) <= t.r + 6) return t;
  }
  return null;
}
function tapTool(id) {
  const t = (S.toolSpec || []).find((s) => s.id === id);
  if (t && t.onTap) t.onTap();
}

// how many coins a point is worth in each game, so one full round is worth
// about the same everywhere and the single purse means something
const COIN_SCALE = {
  fruit: 1.6, balloons: 1.6, jump: 1.6, star: 1.5,
  letters: 4, count: 2.5, dog: 1, duel: 1,
  draw: 0.07, mirror: 1, dance: 0.35
};

/* ---------------- the purse ----------------
   One coin balance for the whole hub, saved on the device. Any game that
   awards coins feeds it through api.wallet.add(n); the hub and the results
   screen both show the running total. */
const PURSE_KEY = 'hm-coins';
function purseGet() {
  try {
    const v = parseInt(localStorage.getItem(PURSE_KEY) || '0', 10);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch (e) { return 0; }
}
function pursePaint() {
  const n = purseGet();
  // a balance that got mangled on the device (bad string, negative) is repaired
  // to a clean number instead of being carried around
  try {
    const raw = localStorage.getItem(PURSE_KEY);
    if (raw !== null && raw !== String(n)) localStorage.setItem(PURSE_KEY, String(n));
  } catch (e) {}
  const a = $('purseN');
  if (a) a.textContent = String(n);
  return n;
}
function purseAdd(n) {
  const add = Math.max(0, Math.round(Number(n) || 0));
  const total = purseGet() + add;
  try { localStorage.setItem(PURSE_KEY, String(total)); } catch (e) {}
  pursePaint();
  return total;
}

/* ---------------- the body calibration ----------------
   Before a game that reads his body, the child stands still for two seconds and
   the game measures him from the live pose feed: torso length in pixels,
   shoulder width, his standing shoulder height, and the frame he fills. Those
   numbers are what every movement threshold is a fraction of, so the same real
   jump passes whether he stands close to the camera or far from it. The
   measurement is saved on the device, and a fresh one is taken every time,
   because his distance and the light change between games. */
const clamp = core.clamp;
const TAU = core.TAU;
const BODY_KEY = 'hm-body';
const CALIB_MS = 2000;        // how long he stands still
const CALIB_MIN_FRAMES = 8;   // fewer readable frames than this is not a calibration
const CALIB_CONFIRM_MS = 700; // the "took it" beat before play starts

const calib = {
  on: false, ok: false, startedAt: 0, doneAt: 0, tries: 0,
  samples: [], msg: '', saved: null, fresh: null, failMsg: ''
};

function bodyLoad() {
  try {
    const v = JSON.parse(localStorage.getItem(BODY_KEY) || 'null');
    if (v && v.torsoPx > 8 && v.shoulderWPx > 8) return v;
  } catch (e) {}
  return null;
}
function bodySave(b) {
  try { localStorage.setItem(BODY_KEY, JSON.stringify(b)); } catch (e) {}
}

function calibStart() {
  calib.beganAt = performance.now();   // not reset by a retry, only by a new measurement
  calib.on = true;
  calib.ok = false;
  calib.startedAt = 0;
  calib.doneAt = 0;
  calib.samples = [];
  calib.msg = 'قف ثابت قدام الكاميرا';
  calib.failMsg = '';
  calib.saved = bodyLoad();
  calib.fresh = null;
  S.body = null;
  S.calibOn = true;
}

function calibSample(now) {
  const pose = S.pose;
  if (!pose || !pose.visible || pose.reliable === false) return false;
  const pts = pose.points || [];
  const shW = pts.length > 12 ? Math.abs(pts[12].x - pts[11].x) : 0;
  const torso = pose.hip && pose.shoulder ? Math.abs(pose.hip.y - pose.shoulder.y) : 0;
  if (torso < 10 || shW < 10) return false;
  calib.samples.push({
    torsoPx: torso, shoulderWPx: shW,
    baseY: pose.shoulder.y, baseX: pose.shoulder.x,
    conf: pose.confidence == null ? 1 : pose.confidence, at: now
  });
  return true;
}

function calibFinish(now) {
  const n = calib.samples.length;
  if (n < CALIB_MIN_FRAMES) {
    // never start a round on a bad baseline: say so and take it again
    calib.startedAt = 0;
    calib.samples = [];
    calib.tries++;
    calib.failMsg = calib.tries > 1
      ? 'لسه مش شايفك. ابعد خطوة لورا وخلي جسمك كله في الشاشة'
      : 'مش شايفك كويس. ابعد خطوة لورا وجرب تاني';
    return false;
  }
  const med = (arr) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
  const b = {
    torsoPx: Math.round(med(calib.samples.map((s) => s.torsoPx))),
    shoulderWPx: Math.round(med(calib.samples.map((s) => s.shoulderWPx))),
    baseY: Math.round(med(calib.samples.map((s) => s.baseY))),
    baseX: Math.round(med(calib.samples.map((s) => s.baseX))),
    frameW: S.w, frameH: S.h,
    at: Date.now(),
    mode: 'front',
    model: 'mediapipe-pose'
  };
  b.torsoFrac = Math.round((b.torsoPx / S.h) * 1000) / 1000;
  calib.fresh = b;
  calib.ok = true;
  calib.doneAt = now;
  S.body = b;
  bodySave(b);
  try { api.boop && api.boop(660); api.success && api.success(); } catch (e) {}
  return true;
}

const CALIB_GIVEUP_MS = 8000;   // never let a measurement freeze the round

function calibTick(now, ctx, dt) {
  if (!calib.startedAt) calib.startedAt = now;
  // If the camera never gets a usable read, the round must still start and the
  // clock must still run: give up on the measurement and play on the last saved
  // one (the games fall back to their own defaults when there is none).
  if (!calib.ok && calib.beganAt && now - calib.beganAt > CALIB_GIVEUP_MS) {
    calib.on = false;
    S.calibOn = false;
    S.body = calib.saved || bodyLoad() || null;
    S.clockHold = 0;
    S.startAt = performance.now();
    calib.gaveUp = true;
    try { api.toast && api.toast('مش شايف جسمك كويس، يلا نلعب'); } catch (e) {}
    return;
  }
  if (!calib.ok) {
    calibSample(now);
    const p = clamp((now - calib.startedAt) / CALIB_MS, 0, 1);
    calib.msg = calib.failMsg || 'قف ثابت قدام الكاميرا';
    if (p >= 1) calibFinish(now);
    drawCalib(ctx, p);
    return;
  }
  // a short beat that shows it took, then the round starts
  drawCalib(ctx, 1);
  if (now - calib.doneAt > CALIB_CONFIRM_MS) {
    calib.on = false;
    S.calibOn = false;
    S.startAt = performance.now();
    S.clockHold = 0;
  }
}

function drawCalib(ctx, p) {
  const w = S.w;
  const h = S.h;
  ctx.save();
  ctx.fillStyle = 'rgba(10,17,34,.55)';
  ctx.fillRect(0, 0, w, h);
  const cx = w / 2;
  const cy = h * 0.44;
  const r = Math.min(w, h) * 0.16;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,248,236,.22)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.stroke();
  ctx.strokeStyle = calib.ok ? '#39e0b0' : '#ffd23f';
  ctx.beginPath();
  ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * (calib.ok ? 1 : p));
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = calib.ok ? '#39e0b0' : '#ffd23f';
  ctx.font = '900 40px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
  ctx.fillText(calib.ok ? 'تمام' : Math.round(p * 100) + '%', cx, cy);
  // the instruction is the only thing telling him to step back, so it is wrapped
  // to the screen width instead of being clipped at the edges
  const maxW = Math.max(200, w - 40);
  const drawLines = (text, size, weight, color, top) => {
    ctx.font = weight + ' ' + size + 'px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
    const words = String(text).split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const test = line ? line + ' ' + word : word;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; }
      else line = test;
    }
    if (line) lines.push(line);
    ctx.fillStyle = color;
    lines.forEach((ln, i) => ctx.fillText(ln, cx, top + i * (size + 8)));
    return lines.length;
  };
  const n1 = drawLines(calib.ok ? 'قست جسمك' : calib.msg, 22, '800', '#fff8ec', cy + r + 44);
  if (!calib.ok) {
    drawLines('خلي جسمك كله في الشاشة وابعد خطوة لورا', 16, '700', 'rgba(255,248,236,.78)', cy + r + 44 + n1 * 30 + 14);
  }
  ctx.restore();
}

/* ---------------- api handed to games ---------------- */
const api = {
  get w() { return S.w; },
  get h() { return S.h; },
  ctx,
  video: cam,
  get hands() { return S.hands; },
  get hand() { return S.primary; },
  get pose() { return S.pose; },
  get camFacing() { return facing; },
  get poses() { return S.poses; },
  get score() { return S.score; },
  get level() { return level; },
  // the numbers from the calibration this round: thresholds are fractions of these
  get body() { return S.body || bodyLoad(); },
  get diff() { return DIFFICULTY[level] || DIFFICULTY.easy; },
  get timeLeft() { return S.timeLeft; },
  get duration() { return S.duration; },
  get elapsed() { return S.elapsed; },
  get now() { return performance.now(); },
  add(n) { setScore(S.score + n); },
  // the shared purse: a game calls api.wallet.add(n) when it awards coins
  wallet: { get: () => purseGet(), add: (n) => purseAdd(n) },
  setScore,
  burst: core.burst,
  sparkle: core.sparkle,
  emoji: core.drawEmoji,
  cursor: core.drawCursor,
  ring: core.drawRing,
  pop: core.pop,
  boop: core.boop,
  success: core.success,
  fail: core.fail,
  whoosh: core.whoosh,
  tone: core.tone,
  hexA: core.hexA,
  roundRect: core.roundRect,
  clamp: core.clamp,
  rand: core.rand,
  pick: core.pick,
  lerp: core.lerp,
  setTools: (spec) => renderTools(spec),
  get toolSpec() { return S.toolSpec; },
  get toolRects() { return S.toolRects; },
  toolAt,
  tapTool,
  hint(text) {
    if (text) { S.hintText = text; $('hintText').textContent = text; }
    else S.hintText = '';
  },
  // hold the round clock: a game calls this while the player lines himself up
  holdClock(on) { S.clockHold = on ? performance.now() : 0; },
  recalibrate() { if (S.game && S.game.recalibrate) S.game.recalibrate(api); },
  toast,
  end: () => endGame(),
  again: () => startGame(S.game),
  menu: () => openMenu()
};

/* ---------------- menu ---------------- */
// Eleven cards do not always fit a short phone screen. Trim the card padding
// until the last row sits fully on screen, so nothing is cut off at the bottom.
function fitMenu() {
  const grid = $('gameGrid');
  if (!grid || !grid.children.length) return;
  grid.querySelectorAll('.card').forEach((c) => {
    c.style.paddingTop = '';
    c.style.paddingBottom = '';
  });
  let guard = 0;
  while (grid.getBoundingClientRect().bottom > window.innerHeight - 2 && guard++ < 14) {
    grid.querySelectorAll('.card').forEach((c) => {
      const cs = getComputedStyle(c);
      const pt = parseFloat(cs.paddingTop) || 16;
      const pb = parseFloat(cs.paddingBottom) || 18;
      c.style.paddingTop = Math.max(3, pt - 2) + 'px';
      c.style.paddingBottom = Math.max(3, pb - 2) + 'px';
    });
  }
}


function buildMenu() {
  const grid = $('gameGrid');
  grid.innerHTML = '';
  GAMES.forEach((g) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'card';
    b.dataset.game = g.id;
    b.style.setProperty('--c', g.color || '#ffd23f');
    // every card gets a drawn icon; the emoji is never used as DOM text
    b.innerHTML = `<span class="e" aria-hidden="true">${ICONS[g.id] || core.glyphSvg(g.emoji, 34)}</span><span class="t">${g.name}</span><span class="b"><span class="spin"></span></span>`;
    b.addEventListener('click', () => startGame(g));
    grid.appendChild(b);
  });
}

function openMenu() {
  if (S.game && S.game.cleanup) { try { S.game.cleanup(api); } catch (e) {} }
  S.game = null;
  S.clockHold = 0;
  const rb0 = $('recalBtn');
  if (rb0) rb0.classList.remove('avail');
  ctx.clearRect(0, 0, S.w, S.h);
  S.phase = 'menu';
  hudOn(false);
  api.setTools(null);
  cam.style.filter = '';
  core.parts.length = 0;
  $('handHint').classList.remove('on');
  pursePaint();
  show('scr-menu');
  fitMenu();
  prefetchModels();
}

/* ---------------- game lifecycle ---------------- */
async function startGame(game) {
  if (!game || S.phase === 'loading') return;
  core.initAudio();
  core.resumeAudio();
  S.pendingGame = game;
  const needPose = game.needs === 'pose';
  const needHand = !needPose;
  const needLoad = (needHand && !S.handReady) || (needPose && !S.poseReady);
  if (needLoad) {
    $('loadingText').textContent = needPose ? 'بنجهّز حركة الجسم…' : 'ثانية واحدة ونجهز الكاميرا';
    S.phase = 'loading';
    show('scr-loading');
  }

  if (S.camState !== 'live') {
    const ok = await startCamera();
    if (!ok) { showDenied(); return; }
  }
  ensureLoadUI();
  // The game the player opened owns the connection. If the menu was still warming
  // the hand model, stop it: two model files on one slow line share the pipe, the
  // percentage jumps between them, and the game ends up slower than its own file.
  if (needPose && !S.poseReady && handLoadPromise) {
    const warming = handLoadPromise;
    S.prefetchPaused = true;
    if (S.loadAbort) { try { S.loadAbort.abort(); } catch (e) {} }
    try { await warming; } catch (e) {}
  }
  try {
    // a pose game reads the body only, so it no longer pulls the 8 MB hand model first
    if (needHand && !S.handReady) await loadHandModel();
    if (needPose && !S.poseReady) await loadPoseModel();
  } catch (e) {
    const msg = String((e && e.message) || e);
    S.poseErr = msg;
    const aborted = (e && e.name === 'AbortError') || msg === 'AbortError';
    const stalled = !!S.stallHit;
    S.stallHit = false;
    // cancelled by the player: the menu is already back, say nothing
    if (aborted && !stalled) return;
    // only a real stall or a real failure reaches the error screen; a slow download
    // that is still moving never does
    if (stalled) {
      showError('النت وقف في نص تنزيل ملف اللعبة. جرّب تاني وهيكمّل من المكان اللي وقف عنده.');
    } else if (msg === 'vision' || msg === 'compile') {
      showError('مش قادرين نجهّز ملف اللعبة على الجهاز ده. جرّب تاني.');
    } else {
      // a dropped connection, a bad status or a cut download: all of them keep
      // what arrived, so trying again carries on instead of starting over
      showError('التنزيل وقف. اتأكد من الإنترنت وجرّب تاني، وهيكمّل من المكان اللي وقف عنده.');
    }
    return;
  }

  // the game has its file now: the hand model the menu wanted can carry on
  if (S.prefetchPaused) { S.prefetchPaused = false; setTimeout(prefetchModels, 1500); }

  if (S.game && S.game.cleanup) { try { S.game.cleanup(api); } catch (e) {} }
  S.game = game;
  poseTrackers.forEach((t) => t.reset());
  S.pose = null;
  S.poses = [];
  S.score = 0;
  S.duration = game.duration ?? 60;
  S.timeLeft = S.duration;
  S.startAt = performance.now();
  S.elapsed = 0;
  S.lastFrameAt = performance.now();
  core.parts.length = 0;
  cam.style.filter = '';
  api.hint(game.hint || 'ارفع إيدك قدام الكاميرا');

  setScore(0);
  setTimeUI();
  $('scoreBox').style.display = game.scored === false ? 'none' : '';

  try {
    game.init(api);
  } catch (e) {
    showError('حصلت مشكلة في اللعبة. جرّب تفتحها تاني.');
    return;
  }
  S.phase = 'playing';
  S.clockHold = 0;
  // games that read his body measure him first: two seconds, every time, before
  // the first shape appears
  if (needPose) calibStart();
  else { S.calibOn = false; S.body = bodyLoad(); }
  const rb = $('recalBtn');
  if (rb) rb.classList.toggle('avail', !!(game && game.hasCalib));
  show(null);
  hudOn(true);
  // after the HUD is on screen, so the tool hit boxes measure for real
  api.setTools(game.tools ? game.tools(api) : null);
}

function defaultResult(score) {
  const stars = score >= 30 ? 3 : score >= 15 ? 2 : 1;
  return {
    stars,
    title: stars === 3 ? 'رائع جداً!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
    big: String(score),
    unit: 'نقطة'
  };
}

function endGame(opts) {
  if (S.phase !== 'playing') return;
  const early = !!(opts && opts.early);
  S.phase = 'ended';
  S.clockHold = 0;
  hudOn(false);
  api.setTools(null);
  cam.style.filter = '';
  const g = S.game;
  let res;
  try {
    res = (g && g.result) ? g.result(S.score, api) : defaultResult(S.score);
  } catch (e) {
    res = defaultResult(S.score);
  }
  // A star has to be earned: a round that scored nothing shows no stars at all,
  // however generous the game's own thresholds are.
  const zeroRound = !(Number(S.score) > 0) &&
    !(res.coins != null && Number(res.coins) > 0) &&
    !(res.coinBase != null && Number(res.coinBase) > 0);
  if (zeroRound) res = { ...res, stars: 0, title: 'مفيش نقط المرة دي' };
  // stars as inline SVG: no emoji anywhere in the UI
  const starPath = 'M12 2.6l2.9 6 6.6.9-4.8 4.6 1.2 6.6L12 17.6 6.1 20.7l1.2-6.6L2.5 9.5l6.6-.9z';
  let starHtml = '';
  for (let i = 0; i < (res.stars || 0); i++) {
    starHtml += '<svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path d="' + starPath + '" fill="#ffd23f"/></svg>';
  }
  $('endStars').innerHTML = starHtml;
  $('endTitle').textContent = res.title || 'خلصنا!';
  $('endScore').textContent = res.big != null ? String(res.big) : String(S.score);
  $('endScore').style.display = res.big === '' ? 'none' : '';
  $('endUnit').textContent = res.unit || '';
  const badge = $('endBadge');
  if (badge) {
    badge.textContent = res.badge || '';
    badge.style.display = res.badge ? '' : 'none';
  }
  const stats = $('endStats');
  if (stats) {
    stats.innerHTML = '';
    (res.lines || []).forEach((ln) => {
      const row = document.createElement('div');
      row.className = 'row';
      const k = document.createElement('span');
      k.textContent = ln.label;
      const v = document.createElement('b');
      v.textContent = ln.value;
      row.appendChild(k);
      row.appendChild(v);
      stats.appendChild(row);
    });
  }
  // ---- coins for the shared purse ----
  // A game can report its own coin count (the runner does, they are real coins on
  // the road). Every other game earns one coin for each thing it already scores,
  // so the purse is fed by all of them without touching how they play. A game
  // with no scoring earns nothing and writes nothing.
  let earned;
  if (res.coins != null && Number.isFinite(Number(res.coins))) {
    earned = Math.min(30, Math.max(0, Math.round(Number(res.coins))));
  } else if (res.coinBase != null && Number.isFinite(Number(res.coinBase))) {
    // games that keep their own counter (draw, mirror) report it here: the score
    // HUD stays hidden, and the one scale table still decides the payout
    const scale = COIN_SCALE[(g && g.id) || ''] || 1;
    earned = Math.min(30, Math.max(0, Math.round(Number(res.coinBase) * scale)));
  } else if (g && g.scored === false) {
    earned = 0;
  } else {
    // one scale per game, so a full round is worth roughly 20 to 30 coins
    // whatever the game counts internally (dance scores out of 100, letters 5)
    const scale = COIN_SCALE[(g && g.id) || ''] || 1;
    earned = Math.min(30, Math.max(0, Math.round((Number(S.score) || 0) * scale)));
  }
  // A finished round never pays less than 20 and never more than 30: the cap
  // above is the ceiling, this is the floor. A round the player left early
  // (endNow, or a game that reports its own partial count) can still pay less.
  // A round that ran to its own end (the clock, or the game finishing itself)
  // pays at least 20; a round the player walked out of early pays only what it
  // earned. The early flag is set by the test hook and by the home button.
  const paysCoins = !!(g && (g.scored !== false || res.coins != null || res.coinBase != null));
  // A round that scored nothing earns nothing: the floor is for a real round
  // that was played, not for standing in front of the camera doing nothing.
  const scoredSomething = (Number(S.score) || 0) > 0 ||
    (res.coins != null && Number(res.coins) > 0) ||
    (res.coinBase != null && Number(res.coinBase) > 0);
  // Coins follow what was actually scored. There is no floor for turning up: a
  // weak round pays a few, a good one pays up to 30, and nothing pays nothing.
  if (!scoredSomething) earned = 0;
  else if (!paysCoins) earned = 0;

  const total = earned > 0 ? purseAdd(earned) : purseGet();
  const hasCoinRow = (res.lines || []).some((ln) => String(ln.label || '').indexOf('كوين') >= 0);
  // a game that writes its own coin line must show the number that is actually
  // paid, not the raw one it computed before the cap and the floor
  if (stats && hasCoinRow) {
    Array.from(stats.children).forEach((row) => {
      const k = row.querySelector('span');
      if (k && k.textContent.indexOf('كوين') >= 0) {
        const v = row.querySelector('b');
        if (v) v.textContent = earned > 0 ? '+' + earned + ' كوين' : 'مفيش';
      }
    });
  }
  if (stats && !hasCoinRow) {
    const row = document.createElement('div');
    row.className = 'row';
    const k = document.createElement('span');
    k.textContent = 'كوين الجولة';
    const v = document.createElement('b');
    v.textContent = earned > 0 ? '+' + earned + ' كوين' : 'مفيش';
    row.appendChild(k);
    row.appendChild(v);
    stats.appendChild(row);
  }
  const pl = $('endPurse');
  if (pl) {
    pl.textContent = earned > 0
      ? 'المحفظة: ' + total + ' كوين (+' + earned + ' النهارده)'
      : 'المحفظة: ' + total + ' كوين';
  }
  pursePaint();
  const pb = $('btnPick');
  if (pb) pb.style.display = g && g.hasChars ? '' : 'none';
  show('scr-end');
}

function showDenied() {
  S.phase = 'denied';
  hudOn(false);
  const lead = $('deniedText');
  if (S.camError === 'NotFoundError') lead.innerHTML = 'مفيش كاميرا متاحة على الجهاز ده.';
  else if (S.camError === 'NotReadableError') lead.innerHTML = 'الكاميرا مشغولة في تطبيق تاني. اقفله وجرّب تاني.';
  else if (S.camError === 'insecure') lead.innerHTML = 'اللينك لازم يكون HTTPS. افتح اللينك من جديد.';
  else lead.innerHTML = 'الألعاب بتشتغل بحركة جسمك، فمحتاجة تشوف الكاميرا.<br>دوس على علامة الكاميرا اللي في شريط المتصفح فوق، واختار <b>«سماح»</b>، وبعدين دوس «حاول تاني».';
  show('scr-denied');
}

function showError(msg) {
  S.phase = 'error';
  hudOn(false);
  if (msg) $('errText').textContent = msg;
  show('scr-error');
}

async function begin() {
  if (S.phase === 'loading') return;
  core.initAudio();
  core.resumeAudio();
  S.phase = 'loading';
  $('loadingText').textContent = 'ثانية واحدة ونجهز الكاميرا';
  show('scr-loading');
  const camOk = await startCamera();
  if (!camOk) { showDenied(); return; }
  // the menu itself needs nothing but the camera: the model file is fetched behind
  // it, so the wait overlaps with choosing a game instead of coming before the menu
  openMenu();
  prefetchModels();
}

// Every game reads a hand or a body out of the camera, and that is what the model
// file is for, so no game can run without it. What can happen is the download
// running while the player is still picking, which is what this does.
function prefetchModels() {
  if (S.handReady || handLoadPromise || S.prefetchOff) return;
  const conn = navigator.connection || {};
  if (conn.saveData) return;
  if (/(^|-)2g$/.test(String(conn.effectiveType || ''))) return;
  if (navigator.onLine === false) return;
  ensureChip();
  chipSay('بنجهّز ملف الألعاب… 0%', 0);
  loadHandModel()
    .then(() => chipSay('ملف الألعاب جاهز', 2600))
    .catch((e) => {
      const aborted = e && (e.name === 'AbortError' || String(e.message) === 'AbortError');
      if (aborted && !S.stallHit) { const chip = $('modelChip'); if (chip) chip.style.display = 'none'; return; }
      chipSay('مش عارفين نجهّز الألعاب دلوقتي — دوس أي لعبة وجرّب تاني', 9000);
    });
}

/* ---------------- instruction banner ---------------- */
function wrapLines(ctx, text, maxW) {
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > maxW) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function drawInstruction(ctx) {
  if (S.phase !== 'playing' || !S.game) return;
  const text = S.game.instruction || INSTRUCTIONS[S.game.id];
  if (!text) return;
  const age = S.elapsed * 1000;
  if (age > INSTRUCTION_MS) return;
  const alpha = age > INSTRUCTION_MS - 700 ? (INSTRUCTION_MS - age) / 700 : 1;
  ctx.save();
  ctx.globalAlpha = core.clamp(alpha, 0, 1);
  ctx.font = '800 21px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxW = Math.min(S.w * 0.88, 560);
  const lines = wrapLines(ctx, text, maxW - 48);
  const lh = 29;
  let textW = 0;
  for (const l of lines) textW = Math.max(textW, ctx.measureText(l).width);
  const boxW = Math.min(maxW, textW + 48);
  const boxH = lines.length * lh + 28;
  const x = S.w / 2 - boxW / 2;
  const y = Math.max(70, S.h * 0.11);
  ctx.fillStyle = 'rgba(23,11,51,.84)';
  core.roundRect(ctx, x, y, boxW, boxH, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,210,63,.6)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#fff8ec';
  lines.forEach((l, i) => ctx.fillText(l, S.w / 2, y + 14 + lh / 2 + i * lh));
  ctx.restore();
}

/* ---------------- main loop ---------------- */
function loop(ts) {
  requestAnimationFrame(loop);
  const dt = Math.max(0, Math.min((ts - (S.lastFrameAt || ts)) / 1000, 0.05));
  S.lastFrameAt = ts;

  if (S.phase === 'playing' && S.game) {
    const now = performance.now();
    if (TEST && S.virtual.hand) {
      S.primary = {
        x: S.virtual.hand.x, y: S.virtual.hand.y, visible: true,
        tip: { x: S.virtual.hand.x, y: S.virtual.hand.y },
        palm: { x: S.virtual.hand.x, y: S.virtual.hand.y },
        points: [], pinch: 40
      };
      S.hands = [S.primary];
      S.lastHandAt = now;
    } else if (S.game.needs !== 'pose') {
      // only run the model this game actually uses: pose games skip hand
      // tracking entirely, which keeps the frame rate up on a phone
      detectHands(now);
    }
    if (S.game.needs === 'pose') {
      if (TEST && S.virtual.lms) {
        const found = S.virtual.lms.slice(0, 2);
        S.poses = found.map((lms, i) => {
          const p = poseTrackers[i].step(lms, now);
          return p ? poseFromLandmarks(lms, p) : null;
        }).filter(Boolean);
        S.pose = S.poses[0] || null;
      } else if (TEST && S.virtual.pose) {
        const a = S.virtual.pose.action;
        const prev = S.pose ? S.pose.action : 'stand';
        S.pose = {
          visible: true,
          action: a,
          jumpAmt: a === 'jump' ? 0.6 : 0,
          duckAmt: a === 'duck' ? 0.6 : 0,
          lastJumpAt: a === 'jump' && prev !== 'jump' ? now : (S.pose ? S.pose.lastJumpAt : 0),
          lastDuckAt: a === 'duck' && prev !== 'duck' ? now : (S.pose ? S.pose.lastDuckAt : 0),
          at: now,
          nose: { x: S.w / 2, y: S.h * 0.3 },
          shoulder: { x: S.w / 2, y: S.h * 0.45 },
          hip: { x: S.w / 2, y: S.h * 0.62 },
          points: []
        };
      } else {
        detectPose(now);
      }
    }

    if (S.clockHold) S.startAt = now - S.elapsed * 1000;
    else S.elapsed = (now - S.startAt) / 1000;
    S.fps = Math.round((1 / Math.max(dt, 0.001)));
    if (S.duration > 0) {
      S.timeLeft = Math.max(0, S.duration - S.elapsed);
      setTimeUI();
    }

    ctx.clearRect(0, 0, S.w, S.h);
    if (S.calibOn) {
      // the round clock waits and no shape appears until he is measured
      S.clockHold = now;
      calibTick(now, ctx, dt);
    } else {
      try {
        S.game.update(dt, api);
        S.game.draw(ctx, api);
      } catch (e) {
        if (TEST) console.error(e);
      }
    }
    core.updateParts(dt);
    core.drawParts(ctx);
    // the teach card waits until he is measured, so the calibration screen is clean
    if (!S.calibOn) drawInstruction(ctx);

    const missing = S.game.needs === 'pose'
      ? !(S.pose && S.pose.visible)
      : !S.primary;
    const showHint = missing && !S.game.quietHint && now - S.startAt > 2200;
    if (showHint !== S.hintOn) {
      S.hintOn = showHint;
      $('handHint').classList.toggle('on', showHint);
      if (showHint && S.hintText) $('hintText').textContent = S.hintText;
    }

    if (S.duration > 0 && S.timeLeft <= 0) endGame();
  } else if (S.phase === 'menu') {
    ctx.clearRect(0, 0, S.w, S.h);
    core.updateParts(dt);
  } else if (S.phase === 'ended') {
    core.updateParts(dt);
  } else {
    core.updateParts(dt);
  }
}

/* ---------------- fullscreen ---------------- */
async function goFullscreen() {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
  if (fn) {
    try { await fn.call(el); return; } catch (e) { /* fall through */ }
  }
  toast('على الآيفون: من سفاري دوس زر المشاركة (المربع اللي فيه سهم لفوق) واختار «ملء الشاشة»، أو اعرض الشاشة على التلفزيون بـ AirPlay.', 7000);
}

/* ---------------- wiring ---------------- */
$('btnStart').addEventListener('click', begin);
$('btnAgain').addEventListener('click', () => startGame(S.game));
$('btnMenu').addEventListener('click', openMenu);
$('btnRetryCam').addEventListener('click', () => { S.camState = 'idle'; begin(); });
$('btnRetryLoad').addEventListener('click', () => {
  // retry the game that failed: the model download picks up from the bytes it kept
  S.camState = S.camState === 'live' ? 'live' : 'idle';
  if (S.pendingGame) startGame(S.pendingGame); else begin();
});
$('fsBtn').addEventListener('click', goFullscreen);
$('homeBtn').addEventListener('click', openMenu);
$('camBtn').addEventListener('click', () => switchCamera());
$('recalBtn').addEventListener('click', () => { if (S.game && S.game.recalibrate) S.game.recalibrate(api); });
$('btnPick').addEventListener('click', () => {
  if (!S.game) return;
  S.game.pickOnStart = true;
  startGame(S.game);
});
// a game can take taps on the stage (the character picker does).
// #stage is pointer-events:none so the video behind it stays visible, which means
// the canvas never receives events itself: listen on the document and let taps
// through, skipping anything that is a real control.
document.addEventListener('pointerdown', (e) => {
  if (!S.game || !S.game.tap) return;
  if (e.target && e.target.closest && e.target.closest('button, a, input, select, textarea, label')) return;
  const r = canvas.getBoundingClientRect();
  const x = (e.clientX - r.left) * (S.w / (r.width || 1));
  const y = (e.clientY - r.top) * (S.h / (r.height || 1));
  try { S.game.tap(x, y, api); } catch (err) { if (TEST) console.error(err); }
});
$('camBtn').style.insetInlineStart = '76px';
applyCamMode();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    S.hiddenAt = performance.now();
  } else if (S.hiddenAt && S.phase === 'playing') {
    // do not lose the round to a phone call or an app switch
    S.startAt += performance.now() - S.hiddenAt;
    S.hiddenAt = 0;
  }
});

/* ---------------- test hooks ---------------- */
if (TEST) {
  window.__hm = {
    snapshot() {
      return {
        phase: S.phase,
        score: S.score,
        timeLeft: Math.round(S.timeLeft * 10) / 10,
        duration: S.duration,
        game: S.game ? S.game.id : null,
        handReady: S.handReady,
        poseReady: S.poseReady,
        camState: S.camState,
        camError: S.camError,
        video: { w: cam.videoWidth, h: cam.videoHeight, ready: cam.readyState, t: cam.currentTime },
        detectionFrames: S.frames,
        fps: S.fps,
        handsFound: S.handsFound,
        hand: S.primary ? { x: Math.round(S.primary.x), y: Math.round(S.primary.y) } : null,
        pose: S.pose ? { visible: S.pose.visible, action: S.pose.action } : null,
        viewport: { w: S.w, h: S.h, dpr: S.dpr },
        dir: document.documentElement.getAttribute('dir'),
        lang: document.documentElement.lang,
        visibleScreen: (document.querySelector('.screen.on') || {}).id || null,
        hint: $('handHint').classList.contains('on') ? $('hintText').textContent : null,
        tools: S.toolRects.map((t) => ({ id: t.id, x: Math.round(t.x), y: Math.round(t.y), r: Math.round(t.r) })),
        toolAtHand: S.primary ? ((toolAt(S.primary.x, S.primary.y) || {}).id || null) : null,
        games: GAMES.map((g) => ({ id: g.id, name: g.name, emoji: g.emoji, needs: g.needs, duration: g.duration }))
      };
    },
    start(id) {
      const g = GAMES.find((x) => x.id === id);
      if (g) return startGame(g);
      return null;
    },
    menu: () => openMenu(),
    setHand(x, y) { S.virtual.hand = { x, y }; },
    clearHand() { S.virtual.hand = null; },
    setPose(action) { S.virtual.pose = action ? { action } : null; },
    // drive the real pose pipeline from synthetic landmarks (up to two bodies)
    setLandmarks(arr) { S.virtual.lms = (arr || []).slice(0, 2); return S.virtual.lms.length; },
    clearLandmarks() { S.virtual.lms = null; },
    endNow: () => endGame({ early: true }),
    setLevel: (id) => setLevel(id),
    body: () => S.body || bodyLoad(),
    calib: () => ({ on: !!S.calibOn, ok: calib.ok, tries: calib.tries, samples: calib.samples.length, msg: calib.msg, saved: calib.saved, fresh: calib.fresh }),
    // a test can ask the running game for a specific cue (the jump game's moves)
    spawnMove: (kind) => (S.game && S.game.spawn ? S.game.spawn(api, kind) : null),
    again: () => startGame(S.game),
    tapTool: (id) => tapTool(id),
    debugState: () => (S.game && S.game.debug ? S.game.debug(api) : null),
    // a test can ask the running game to show a specific letter
    forceLetter: (ch) => (S.game && S.game.setLetter ? S.game.setLetter(ch, api) : null),
    timeLeft(sec) { S.startAt = performance.now() - (S.duration - sec) * 1000; },
    begin: () => begin()
  };
}

/* ---------------- boot ---------------- */
resize();
buildMenu();
fitMenu();
buildLevelBar();
buildLevelPill();
requestAnimationFrame(loop);
