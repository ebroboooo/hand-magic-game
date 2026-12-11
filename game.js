import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const FORCE_DENIED = params.get('cam') === 'denied';

const $ = (id) => document.getElementById(id);
const cam = $('cam');
const canvas = $('stage');
const ctx = canvas.getContext('2d');

const DURATION = 60;
const FRUITS = ['🍎', '🍌', '🍓', '🍇', '🍊', '⭐', '🎈', '🍉', '🍋', '🫧'];

const S = {
  phase: 'start',          // start | loading | playing | ended | denied | error
  score: 0,
  timeLeft: DURATION,
  objects: [],
  particles: [],
  hand: { x: 0, y: 0, visible: false },
  virtualHand: null,       // test only
  trail: [],
  lastHandAt: 0,
  frames: 0,
  handsFound: 0,
  fps: 0,
  modelReady: false,
  camState: 'idle',        // idle | requesting | live | denied | unavailable
  camError: '',
  w: 0, h: 0, dpr: 1,
  spawnEvery: 700,
  nextSpawnAt: 0,
  startAt: 0,
  endAt: 0,
  lastVideoTime: -1,
  lastFrameAt: 0,
  running: false
};

let landmarker = null;
let audioCtx = null;
let spawnTimer = 0;

/* ---------- viewport ---------- */
function resize() {
  S.dpr = Math.min(window.devicePixelRatio || 1, 2);
  S.w = window.innerWidth;
  S.h = window.innerHeight;
  canvas.width = Math.round(S.w * S.dpr);
  canvas.height = Math.round(S.h * S.dpr);
  canvas.style.width = S.w + 'px';
  canvas.style.height = S.h + 'px';
  ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
}
window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 250));
resize();

/* ---------- screens ---------- */
function show(id) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('on'));
  if (id) $(id).classList.add('on');
  $('hud').classList.toggle('on', S.phase === 'playing');
}
function toast(msg, ms = 4200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('on'), ms);
}

/* ---------- sound ---------- */
function initAudio() {
  if (audioCtx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (AC) audioCtx = new AC();
}
function pop(freq) {
  if (!audioCtx) return;
  if (audioCtx.state === 'suspended') audioCtx.resume();
  const t = audioCtx.currentTime;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(freq * 1.9, t + 0.09);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(g).connect(audioCtx.destination);
  o.start(t);
  o.stop(t + 0.18);
}

/* ---------- camera ---------- */
async function startCamera() {
  S.camState = 'requesting';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    S.camState = 'unavailable';
    S.camError = 'insecure';
    return false;
  }
  const constraints = {
    audio: false,
    video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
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
    S.camState = 'live';
    return true;
  } catch (err) {
    S.camState = 'denied';
    S.camError = (err && err.name) || 'Error';
    return false;
  }
}
/* ---------- model ---------- */
async function loadModel() {
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.5,
    minHandTrackingConfidence: 0.5,
    minHandPresenceConfidence: 0.5
  });
  try {
    landmarker = await HandLandmarker.createFromOptions(vision, opts('GPU'));
  } catch (e) {
    landmarker = await HandLandmarker.createFromOptions(vision, opts('CPU'));
  }
  S.modelReady = !!landmarker;
}

/* ---------- coordinates ---------- */
// Landmarks are in unmirrored video space. The <video> is CSS-mirrored and
// object-fit: cover, so map through the cover crop and flip x.
function mapPoint(nx, ny) {
  const vw = cam.videoWidth || 1280;
  const vh = cam.videoHeight || 720;
  const scale = Math.max(S.w / vw, S.h / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const dx = (S.w - dw) / 2;
  const dy = (S.h - dh) / 2;
  return { x: (1 - nx) * dw + dx, y: ny * dh + dy };
}

/* ---------- objects ---------- */
function spawn() {
  const r = 34 + Math.random() * 16;
  const fromTop = Math.random() < 0.72;
  const x = 40 + Math.random() * (S.w - 80);
  const speed = 110 + Math.random() * 90 + (DURATION - S.timeLeft) * 1.6;
  const emoji = FRUITS[(Math.random() * FRUITS.length) | 0];
  const o = {
    x,
    y: fromTop ? -r * 2 : S.h + r * 2,
    vx: (Math.random() - 0.5) * 60,
    vy: fromTop ? speed : -speed * 0.85,
    r,
    emoji,
    rot: (Math.random() - 0.5) * 0.5,
    vr: (Math.random() - 0.5) * 2.2,
    sway: Math.random() * Math.PI * 2,
    gold: emoji === '⭐'
  };
  S.objects.push(o);
}

function burst(x, y, emoji) {
  for (let i = 0; i < 14; i++) {
    const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.4;
    const sp = 90 + Math.random() * 210;
    S.particles.push({
      x, y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      life: 1,
      size: 4 + Math.random() * 7,
      color: ['#ffd23f', '#ff4d8d', '#39e0b0', '#39b6ff', '#fff8ec'][(Math.random() * 5) | 0]
    });
  }
  S.particles.push({ x, y, vx: 0, vy: 0, life: 1, size: 30, color: '#fff', emoji });
}

function updateObjects(dt) {
  const hitR = 46;
  const hand = S.hand;
  for (let i = S.objects.length - 1; i >= 0; i--) {
    const o = S.objects[i];
    o.sway += dt * 2.4;
    o.x += (o.vx + Math.sin(o.sway) * 46) * dt;
    o.y += o.vy * dt;
    o.rot += o.vr * dt;
    if (o.x < o.r) { o.x = o.r; o.vx = Math.abs(o.vx); }
    if (o.x > S.w - o.r) { o.x = S.w - o.r; o.vx = -Math.abs(o.vx); }

    if (hand.visible) {
      const d = Math.hypot(hand.x - o.x, hand.y - o.y);
      if (d < o.r + hitR) {
        S.objects.splice(i, 1);
        const gain = o.gold ? 3 : 1;
        S.score += gain;
        $('score').textContent = String(S.score);
        burst(o.x, o.y, o.emoji);
        pop(o.gold ? 900 : 420 + Math.random() * 260);
        continue;
      }
    }
    if (o.y > S.h + o.r * 2.5 || o.y < -o.r * 2.5) S.objects.splice(i, 1);
  }
  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.life -= dt * 1.7;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 340 * dt;
    p.vx *= 0.98;
    if (p.life <= 0) S.particles.splice(i, 1);
  }
}

/* ---------- draw ---------- */
function draw() {
  ctx.clearRect(0, 0, S.w, S.h);

  // soft vignette so the shapes read over the video
  const g = ctx.createRadialGradient(S.w / 2, S.h / 2, Math.min(S.w, S.h) * 0.25, S.w / 2, S.h / 2, Math.max(S.w, S.h) * 0.75);
  g.addColorStop(0, 'rgba(23,11,51,0)');
  g.addColorStop(1, 'rgba(23,11,51,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S.w, S.h);

  for (const o of S.objects) {
    ctx.save();
    ctx.translate(o.x, o.y);
    ctx.rotate(o.rot);
    ctx.font = `${o.r * 2.05}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = o.gold ? 'rgba(255,210,63,.95)' : 'rgba(0,0,0,.45)';
    ctx.shadowBlur = o.gold ? 26 : 14;
    ctx.fillText(o.emoji, 0, 0);
    ctx.restore();
  }

  for (const p of S.particles) {
    ctx.globalAlpha = Math.max(0, p.life);
    if (p.emoji) {
      ctx.font = `${p.size * 1.8}px "Apple Color Emoji","Segoe UI Emoji",serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.emoji, p.x, p.y);
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  if (S.hand.visible && S.trail.length > 1) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < S.trail.length; i++) {
      const a = i / S.trail.length;
      ctx.strokeStyle = `rgba(255,210,63,${a * 0.85})`;
      ctx.lineWidth = 4 + a * 16;
      ctx.beginPath();
      ctx.moveTo(S.trail[i - 1].x, S.trail[i - 1].y);
      ctx.lineTo(S.trail[i].x, S.trail[i].y);
      ctx.stroke();
    }
    const grd = ctx.createRadialGradient(S.hand.x, S.hand.y, 0, S.hand.x, S.hand.y, 56);
    grd.addColorStop(0, 'rgba(255,255,255,.9)');
    grd.addColorStop(0.4, 'rgba(255,210,63,.55)');
    grd.addColorStop(1, 'rgba(255,210,63,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(S.hand.x, S.hand.y, 56, 0, Math.PI * 2);
    ctx.fill();
  }
}
/* ---------- detection ---------- */
function detect() {
  if (!landmarker || cam.readyState < 2 || !cam.videoWidth) return;
  if (cam.currentTime === S.lastVideoTime) return;
  S.lastVideoTime = cam.currentTime;
  let res = null;
  try {
    res = landmarker.detectForVideo(cam, performance.now());
  } catch (e) {
    return;
  }
  S.frames++;
  const hands = (res && res.landmarks) || [];
  if (hands.length) {
    S.handsFound++;
    const tip = hands[0][8];
    const p = mapPoint(tip.x, tip.y);
    S.hand.x = p.x;
    S.hand.y = p.y;
    S.hand.visible = true;
    S.lastHandAt = performance.now();
    S.trail.push({ x: p.x, y: p.y });
    if (S.trail.length > 9) S.trail.shift();
  } else if (performance.now() - S.lastHandAt > 450) {
    S.hand.visible = false;
    S.trail.length = 0;
  }
}

/* ---------- main loop ---------- */
function loop(ts) {
  requestAnimationFrame(loop);
  const dt = Math.min((ts - (S.lastFrameAt || ts)) / 1000, 0.05);
  S.lastFrameAt = ts;

  if (S.phase !== 'playing') {
    draw();
    return;
  }

  detect();
  if (S.virtualHand) {
    S.hand.x = S.virtualHand.x;
    S.hand.y = S.virtualHand.y;
    S.hand.visible = true;
    S.lastHandAt = performance.now();
    S.trail.push({ x: S.hand.x, y: S.hand.y });
    if (S.trail.length > 9) S.trail.shift();
  }

  const left = Math.max(0, DURATION - (performance.now() - S.startAt) / 1000);
  S.timeLeft = left;
  $('secs').textContent = String(Math.ceil(left));
  $('bar').style.width = (left / DURATION) * 100 + '%';
  $('timeBox').classList.toggle('warn', left <= 10);

  spawnTimer += dt * 1000;
  const every = Math.max(360, 700 - (DURATION - left) * 5.2);
  if (spawnTimer >= every) {
    spawnTimer = 0;
    spawn();
    if (Math.random() < 0.25) spawn();
  }

  updateObjects(dt);
  draw();

  const noHand = performance.now() - S.lastHandAt > 2400;
  $('handHint').classList.toggle('on', noHand);

  if (left <= 0) endGame();
}

/* ---------- game lifecycle ---------- */
function beginPlay() {
  S.score = 0;
  S.objects.length = 0;
  S.particles.length = 0;
  S.trail.length = 0;
  S.timeLeft = DURATION;
  S.startAt = performance.now();
  S.lastHandAt = performance.now();
  S.spawnEvery = 700;
  spawnTimer = 0;
  S.virtualHand = null;
  S.phase = 'playing';
  $('score').textContent = '0';
  $('secs').textContent = String(DURATION);
  $('bar').style.width = '100%';
  $('timeBox').classList.remove('warn');
  $('handHint').classList.remove('on');
  show(null);
  $('hud').classList.add('on');
  $('fsBtn').classList.add('on');
  for (let i = 0; i < 2; i++) spawn();
}

function endGame() {
  S.phase = 'ended';
  $('hud').classList.remove('on');
  $('handHint').classList.remove('on');
  const score = S.score;
  $('endScore').textContent = String(score);
  const stars = score >= 30 ? 3 : score >= 15 ? 2 : 1;
  $('endStars').textContent = '⭐'.repeat(stars);
  $('endTitle').textContent = stars === 3 ? 'رائع جداً!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!';
  show('scr-end');
}

function showDenied() {
  S.phase = 'denied';
  $('hud').classList.remove('on');
  $('fsBtn').classList.remove('on');
  show('scr-denied');
}

function showError(msg) {
  S.phase = 'error';
  $('hud').classList.remove('on');
  if (msg) $('errText').textContent = msg;
  show('scr-error');
}

async function startGame() {
  if (S.phase === 'loading' || S.phase === 'playing') return;
  initAudio();
  S.phase = 'loading';
  show('scr-loading');

  if (FORCE_DENIED) {
    showDenied();
    return;
  }

  if (S.camState !== 'live') {
    const ok = await startCamera();
    if (!ok) {
      showDenied();
      if (S.camError && S.camError !== 'NotAllowedError' && S.camError !== 'PermissionDeniedError') {
        const t = $('scr-denied').querySelector('.lead');
        if (S.camError === 'NotFoundError') t.innerHTML = 'مفيش كاميرا متاحة على الجهاز ده.';
        else if (S.camError === 'NotReadableError') t.innerHTML = 'الكاميرا مشغولة في تطبيق تاني. اقفله وجرّب تاني.';
        else if (S.camError === 'insecure') t.innerHTML = 'اللينك لازم يكون HTTPS. افتح اللينك من جديد.';
      }
      return;
    }
  }

  if (!S.modelReady) {
    try {
      await loadModel();
    } catch (e) {
      showError('اتأكد إن فيه إنترنت، وبعدين دوس «حاول تاني».');
      return;
    }
  }
  beginPlay();
}

/* ---------- fullscreen ---------- */
async function goFullscreen() {
  const el = document.documentElement;
  const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
  if (fn) {
    try {
      await fn.call(el);
      return;
    } catch (e) { /* fall through to the hint */ }
  }
  toast('على الآيفون: من سفاري دوس زر المشاركة ⬆️ واختار «ملء الشاشة»، أو اعرض الشاشة على التلفزيون بـ AirPlay.', 7000);
}

/* ---------- wiring ---------- */
$('btnStart').addEventListener('click', startGame);
$('btnAgain').addEventListener('click', startGame);
$('btnRetryCam').addEventListener('click', () => {
  S.camState = 'idle';
  startGame();
});
$('btnRetryLoad').addEventListener('click', () => {
  S.modelReady = false;
  startGame();
});
$('fsBtn').addEventListener('click', goFullscreen);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && S.phase === 'playing') {
    // do not lose the whole round to a phone call or app switch
    S.startAt += performance.now() - S.lastFrameAt;
  }
});

/* ---------- test hooks ---------- */
window.__game = {
  snapshot() {
    return {
      phase: S.phase,
      score: S.score,
      timeLeft: Math.round(S.timeLeft * 10) / 10,
      objects: S.objects.length,
      particles: S.particles.length,
      modelReady: S.modelReady,
      camState: S.camState,
      camError: S.camError,
      video: { w: cam.videoWidth, h: cam.videoHeight, ready: cam.readyState, t: cam.currentTime },
      detectionFrames: S.frames,
      handsFound: S.handsFound,
      handVisible: S.hand.visible,
      hand: { x: Math.round(S.hand.x), y: Math.round(S.hand.y) },
      viewport: { w: S.w, h: S.h },
      dir: document.documentElement.getAttribute('dir'),
      lang: document.documentElement.lang,
      visibleScreen: (document.querySelector('.screen.on') || {}).id || null
    };
  }
};

if (TEST) {
  window.__game.start = () => startGame();
  window.__game.spawnAt = (x, y) => {
    S.objects.push({ x, y, vx: 0, vy: 0, r: 40, emoji: '🍎', rot: 0, vr: 0, sway: 0, gold: false });
  };
  window.__game.setHand = (x, y) => { S.virtualHand = { x, y }; };
  window.__game.clearHand = () => { S.virtualHand = null; };
  window.__game.endNow = () => endGame();
}

/* ---------- boot ---------- */
requestAnimationFrame(loop);
