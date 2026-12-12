import { burst, sparkle, clamp, TAU, getMirror } from '../core.js';

// ---------------------------------------------------------------------------
// "DODGE the X" - two players, one camera, one photo per round.
//
// Rebuilt to match the reference reel exactly. What the reel does, in order:
//   • paper X blocks drop onto each player, right where that player is standing
//   • a 3 - 2 - 1 countdown gives them time to get out from under the X
//   • when the countdown hits zero the game takes a photo of the room
//   • the round's points are read off that photo: an X you are clear of is a
//     dodge, an X still sitting on your body is a hit
//   • the photo is shown back to the players with the X blocks frozen on it and
//     each player's points for that photo underneath
// Five photos in a row, then a winner.
//
// The scoring really is measured on the captured frame: the body box is built
// from the pose landmarks at the moment of the capture, so where the players
// are in the photo is what decides the points. Nothing is saved or sent
// anywhere - the photo lives in memory for the two seconds it is on screen.
// ---------------------------------------------------------------------------

const PHOTOS = 5;          // photos in one game
const GO_MS = 1000;        // the big GO! before the first countdown
const COUNT_MS = 3000;     // 3 - 2 - 1
const SNAP_MS = 2200;      // the photo card stays this long
const DONE_MS = 2800;      // winner card before the app result screen
const TEACH_MS = 16000;    // the card can never trap a child: it moves on alone
const POINTS = 10;         // one X you are clear of
const EXIT_HOLD = 1200;    // hands on head this long leaves the game
const BACKSTOP_MS = 120000;
const COLORS = ['#ff3b3b', '#2f7bff'];
const NAMES = ['اللاعب ١', 'اللاعب ٢'];
const FONT = '"SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';

// landmarks that describe the body itself: nose, shoulders, elbows, wrists,
// hips, knees, ankles
const CORE = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

const g = {
  phase: 'teach',
  phaseAt: 0,
  startedAt: 0,
  scores: [0, 0],
  round: [0, 0],
  photos: 0,
  xs: [],
  lanes: [null, null],
  photo: null,
  photoAt: 0,
  photoNo: 0,
  card: null,
  hint: '',
  hintAt: 0,
  exitHold: 0,
  exits: 0,
  lastNum: 0,
  flashes: [0, 0],
  shake: [0, 0],
  knobs: { xs: 2 },
  captureOk: false
};

// how many X blocks land on each player: the level the app already carries
function knobs(api) {
  const k = (api.diff && api.diff.duel) || {};
  const byLevel = { easy: 1, medium: 2, hard: 3 }[api.level] || 2;
  return { xs: clamp(k.xs || byLevel, 1, 3) };
}

function note(api, text) {
  if (api.now - g.hintAt < 2400) return;
  g.hint = text;
  g.hintAt = api.now;
}

/* ---------------- the teach card ---------------- */
function makeCard() {
  if (g.card || typeof document === 'undefined') return;
  const b = document.createElement('button');
  b.type = 'button';
  b.id = 'duelGo';
  b.textContent = 'فهمت، يلا';
  b.style.cssText = [
    'position:fixed', 'left:50%', 'transform:translateX(-50%)',
    'bottom:calc(120px + env(safe-area-inset-bottom))', 'z-index:9',
    'min-width:min(78vw,320px)', 'padding:18px 26px', 'border:0', 'border-radius:999px',
    'background:linear-gradient(180deg,#ffd23f,#ff9f45)', 'color:#3a1d00',
    'font:900 22px ' + FONT, 'box-shadow:0 10px 26px rgba(0,0,0,.45)',
    'cursor:pointer', 'touch-action:manipulation'
  ].join(';');
  b.addEventListener('click', () => startRound());
  document.body.appendChild(b);
  g.card = b;
}

function dropCard() {
  if (g.card && g.card.parentNode) g.card.parentNode.removeChild(g.card);
  g.card = null;
}

function startRound() {
  dropCard();
  if (g.phase !== 'teach') return;
  g.phase = 'go';
  g.phaseAt = 0;
}

/* ---------------- players ---------------- */
function chestOf(p) {
  if (!p || !p.visible) return null;
  if (p.shoulder && p.hip) return { x: (p.shoulder.x + p.hip.x) / 2, y: (p.shoulder.y + p.hip.y) / 2 };
  return p.shoulder ? { x: p.shoulder.x, y: p.shoulder.y } : null;
}

// The body as a box, in screen pixels, from the landmarks that are actually
// being tracked. This is the box the photo is scored against, so it is built
// fresh at the moment of the capture.
function bodyBox(p) {
  if (!p || !p.visible || !p.points || p.points.length < 25) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
  for (const i of CORE) {
    const q = p.points[i];
    if (!q || !(q.visibility > 0.35)) continue;
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
    if (q.x < x0) x0 = q.x;
    if (q.x > x1) x1 = q.x;
    if (q.y < y0) y0 = q.y;
    if (q.y > y1) y1 = q.y;
    n++;
  }
  if (n < 3 || !(x1 - x0 > 10) || !(y1 - y0 > 10)) return null;
  const padX = (x1 - x0) * 0.08 + 5;
  const padY = (y1 - y0) * 0.05 + 5;
  return {
    x0: x0 - padX, y0: y0 - padY, x1: x1 + padX, y1: y1 + padY,
    w: (x1 - x0) + padX * 2, h: (y1 - y0) + padY * 2
  };
}

function assignLanes(api) {
  const poses = (api.poses || []).filter((p) => p && p.visible && p.hip);
  const mid = api.w / 2;
  const prev = g.lanes || [null, null];
  const dist = (a, b) => (a && b ? Math.hypot(a.hip.x - b.hip.x, a.hip.y - b.hip.y) : Infinity);
  const lanes = [null, null];
  const left = poses.slice();
  // a lane keeps the body it had a moment ago, so a side step does not swap the
  // two players across the middle of the screen
  for (let l = 0; l < 2; l++) {
    if (!prev[l]) continue;
    let bi = -1;
    let bd = Infinity;
    left.forEach((p, i) => {
      const d = dist(p, prev[l]);
      if (d < bd) { bd = d; bi = i; }
    });
    if (bi >= 0 && bd < api.w * 0.5) lanes[l] = left.splice(bi, 1)[0];
  }
  for (let l = 0; l < 2; l++) {
    if (lanes[l] || !left.length) continue;
    let idx = left.findIndex((p) => (p.hip.x < mid) === (l === 0));
    if (idx < 0) idx = 0;
    lanes[l] = left.splice(idx, 1)[0];
  }
  g.lanes = lanes;
  if (!poses.length) note(api, 'قفوا قدام الكاميرا عشان نشوفكم');
  else if (poses.length === 1) note(api, 'محتاجين لاعب تاني في الناحية التانية');
  return lanes;
}

/* ---------------- a photo ---------------- */
function capture(api) {
  const cam = api.video;
  const w = api.w;
  const h = api.h;
  if (!g.photo) {
    g.photo = document.createElement('canvas');
  }
  const c = g.photo;
  c.width = Math.max(2, Math.round(w));
  c.height = Math.max(2, Math.round(h));
  const pctx = c.getContext('2d');
  pctx.clearRect(0, 0, c.width, c.height);
  const vw = cam && cam.videoWidth;
  const vh = cam && cam.videoHeight;
  if (!vw || !vh || cam.readyState < 2) {
    g.captureOk = false;
    return false;
  }
  // same object-fit: cover crop the live picture uses, and the same mirroring
  const scale = Math.max(w / vw, h / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const dx = (w - dw) / 2;
  const dy = (h - dh) / 2;
  pctx.save();
  if (getMirror()) {
    pctx.translate(w, 0);
    pctx.scale(-1, 1);
  }
  try {
    pctx.drawImage(cam, dx, dy, dw, dh);
  } catch (e) {
    g.captureOk = false;
    pctx.restore();
    return false;
  }
  pctx.restore();
  g.captureOk = true;
  return true;
}

// The body the photo is judged on: nose, shoulders and hips, i.e. the trunk a
// player can actually move out of the way. Built at the moment of the capture.
function trunkBox(p) {
  if (!p || !p.visible || !p.points || p.points.length < 25) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, n = 0;
  for (const i of [0, 11, 12, 23, 24]) {
    const q = p.points[i];
    if (!q || !(q.visibility > 0.35)) continue;
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
    if (q.x < x0) x0 = q.x;
    if (q.x > x1) x1 = q.x;
    if (q.y < y0) y0 = q.y;
    if (q.y > y1) y1 = q.y;
    n++;
  }
  if (n < 3 || !(x1 - x0 > 8) || !(y1 - y0 > 8)) return null;
  return { x0: x0 - 4, y0: y0 - 4, x1: x1 + 4, y1: y1 + 4, w: (x1 - x0) + 8, h: (y1 - y0) + 8 };
}

// How much of the X the trunk is still under in the photo. The X is fixed where
// it landed, so any real overlap means the player did not get out of it: the
// picture and the score have to say the same thing.
function trunkUnderX(box, x) {
  if (!box) return 0;
  const s = x.size;
  const ax0 = x.x - s / 2, ax1 = x.x + s / 2;
  const ay0 = x.y - s / 2, ay1 = x.y + s / 2;
  const ix = Math.min(ax1, box.x1) - Math.max(ax0, box.x0);
  const iy = Math.min(ay1, box.y1) - Math.max(ay0, box.y0);
  if (ix <= 0 || iy <= 0) return 0;
  return (ix * iy) / (s * s);
}

/* ---------------- one countdown ---------------- */
function readyPlayers() {
  return g.lanes.filter((p) => trunkBox(p)).length;
}

function beginCycle(api) {
  // A countdown with one body on screen can never score: wait for the second
  // player instead of running 3-2-1 into a 0-0 round.
  if (readyPlayers() < 2) {
    g.phase = 'wait';
    g.phaseAt = 0;
    g.xs = [];
    note(api, 'محتاجين لاعب تاني في الناحية التانية');
    return;
  }
  g.round = [0, 0];
  g.xs = [];
  const count = g.knobs.xs;
  const size = clamp(Math.min(api.w * 0.34, api.h * 0.18), 96, 190);
  const mid = api.w / 2;
  for (let l = 0; l < 2; l++) {
    const box = bodyBox(g.lanes[l]);
    const chest = chestOf(g.lanes[l]);
    // the X lands on the chest: that is the spot the photo is judged on, so the
    // block the player sees is exactly the block that can catch them
    const base = chest
      ? { x: chest.x, y: chest.y }
      : box ? { x: (box.x0 + box.x1) / 2, y: box.y0 + box.h * 0.3 }
      : { x: mid * (l === 0 ? 0.5 : 1.5), y: api.h * 0.5 };
    const spread = size * 0.78;
    for (let i = 0; i < count; i++) {
      const off = count === 1 ? 0 : (i - (count - 1) / 2) * spread;
      g.xs.push({
        lane: l,
        x: clamp(base.x + off + (Math.random() - 0.5) * size * 0.14, size * 0.55, api.w - size * 0.55),
        y: clamp(base.y + (Math.random() - 0.5) * size * 0.16, size * 0.6, api.h - size * 0.6),
        size,
        rot: (Math.random() - 0.5) * 0.22,
        hit: false,
        escaped: false,
        judged: false
      });
    }
  }
  g.phase = 'count';
  g.phaseAt = 0;
  g.lastNum = 0;
  api.boop && api.boop(430);
}

function judge(api) {
  capture(api);
  g.photoNo += 1;
  g.photoAt = api.now;
  for (let l = 0; l < 2; l++) {
    const box = trunkBox(g.lanes[l]);
    let dodged = 0;
    let hit = 0;
    for (const x of g.xs) {
      if (x.lane !== l) continue;
      x.judged = true;
      if (!box) { x.escaped = false; x.hit = false; continue; }
      if (trunkUnderX(box, x) > 0.05) { x.hit = true; hit++; } else { x.escaped = true; dodged++; }
    }
    g.round[l] = dodged * POINTS;
    g.scores[l] += g.round[l];
    if (box) {
      if (hit) { g.flashes[l] = 1; g.shake[l] = 1; }
      else if (dodged) { g.flashes[l] = -1; }
    }
    if (dodged && !hit) {
      sparkle(api.w * (l === 0 ? 0.27 : 0.73), api.h * 0.42, { count: 10 });
      api.tone && api.tone(520 + l * 90, 0.14, 'triangle', 0.2, 1.35);
    } else if (hit) {
      api.fail && api.fail();
    }
  }
  if (g.round[0] + g.round[1] > 0) api.success && api.success();
  g.phase = 'snap';
  g.phaseAt = 0;
}

/* ---------------- drawing bits ---------------- */
function stripeBlock(ctx, x, y, size, rot, face, cross, alpha) {
  const s = size;
  const r = Math.max(4, s * 0.2);
  const border = Math.max(3, s * 0.15);
  ctx.save();
  ctx.globalAlpha = alpha == null ? 1 : alpha;
  ctx.translate(x, y);
  ctx.rotate(rot || 0);
  // the striped hazard border, drawn as a clipped hatch
  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-s / 2, -s / 2, s, s, r);
  else ctx.rect(-s / 2, -s / 2, s, s);
  ctx.clip();
  ctx.fillStyle = '#f4f1e6';
  ctx.fillRect(-s / 2, -s / 2, s, s);
  ctx.strokeStyle = '#2b3f6e';
  ctx.lineWidth = Math.max(2, s * 0.07);
  for (let i = -s; i < s * 2; i += Math.max(6, s * 0.16)) {
    ctx.beginPath();
    ctx.moveTo(-s / 2 + i, -s / 2);
    ctx.lineTo(-s / 2 + i - s, s / 2);
    ctx.stroke();
  }
  ctx.restore();
  // the paper face
  const ix = -s / 2 + border;
  const iy = -s / 2 + border;
  const is = s - border * 2;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(ix, iy, is, is, Math.max(2, r * 0.55));
  else ctx.rect(ix, iy, is, is);
  ctx.fillStyle = face || '#2a4fa8';
  ctx.fill();
  // the X itself
  ctx.strokeStyle = cross || '#ff5fa2';
  ctx.lineWidth = Math.max(4, s * 0.15);
  ctx.lineCap = 'round';
  const k = is * 0.3;
  ctx.beginPath();
  ctx.moveTo(-k, -k);
  ctx.lineTo(k, k);
  ctx.moveTo(k, -k);
  ctx.lineTo(-k, k);
  ctx.stroke();
  ctx.restore();
}

function crown(ctx, x, y, w) {
  const h = w * 0.72;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath();
  ctx.moveTo(-w / 2, h / 2);
  ctx.lineTo(-w / 2, -h / 4);
  ctx.lineTo(-w / 6, h * 0.08);
  ctx.lineTo(0, -h / 2);
  ctx.lineTo(w / 6, h * 0.08);
  ctx.lineTo(w / 2, -h / 4);
  ctx.lineTo(w / 2, h / 2);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#ff9f45';
  ctx.fillRect(-w / 2, h / 2 - h * 0.14, w, h * 0.14);
  ctx.restore();
}

function badge(ctx, x, y, w, h, value, color, align) {
  const r = h * 0.42;
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = Math.max(2, h * 0.07);
  ctx.stroke();
  ctx.fillStyle = '#fff8ec';
  ctx.font = '900 ' + Math.round(h * 0.62) + 'px ' + FONT;
  ctx.textAlign = align || 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(value), x + w / 2, y + h * 0.54);
  ctx.restore();
}

function drawBadges(ctx, api) {
  const w = api.w;
  const h = api.h;
  const bw = Math.min(w * 0.27, 120);
  const bh = bw * 0.56;
  const top = Math.max(10, h * 0.022);
  badge(ctx, w * 0.035, top, bw, bh, g.scores[0], COLORS[0]);
  badge(ctx, w - w * 0.035 - bw, top, bw, bh, g.scores[1], COLORS[1]);
  ctx.save();
  ctx.font = '800 ' + Math.round(bh * 0.3) + 'px ' + FONT;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,248,236,.92)';
  ctx.textAlign = 'center';
  ctx.fillText(NAMES[0], w * 0.035 + bw / 2, top + bh + bh * 0.28);
  ctx.fillText(NAMES[1], w - w * 0.035 - bw / 2, top + bh + bh * 0.28);
  ctx.restore();
}

// The strip of X tiles: one per photo still to come. It sits in its own band
// above the app's control buttons (they own the bottom 66px), so no tile can be
// covered by the avatar, camera or fullscreen button, on a tall phone or a short
// one. The count is written out too, so it reads without counting tiles.
function drawQueue(ctx, api) {
  const w = api.w;
  const h = api.h;
  const s = clamp(w * 0.042, 14, 20);
  const gap = s * 0.3;
  const total = PHOTOS;
  const left = Math.max(0, total - g.photos);
  const y = Math.max(h * 0.78, h - 104);
  const per = Math.ceil(total / 2);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 ' + Math.round(clamp(w * 0.036, 12, 15)) + 'px ' + FONT;
  ctx.fillStyle = 'rgba(255,248,236,.85)';
  // the fifth photo ends the round, so the queue is never seen empty: there is no
  // "no photos left" state to draw
  if (left) ctx.fillText('فاضل ' + left + ' صور', w / 2, y - s * 1.35);
  ctx.restore();
  for (let i = 0; i < total; i++) {
    const lane = i < per ? 0 : 1;
    const k = i < per ? i : i - per;
    const rowW = per * s + (per - 1) * gap;
    const x0 = lane === 0 ? w * 0.5 - gap - rowW : w * 0.5 + gap;
    const x = x0 + k * (s + gap) + s / 2;
    const on = i >= g.photos;
    stripeBlock(ctx, x, y, s, 0, on ? '#2a4fa8' : 'rgba(43,63,110,.32)',
      on ? '#ff5fa2' : 'rgba(255,255,255,.4)', on ? 1 : 0.45);
  }
}

/* ---------------- the photo card ---------------- */
function drawPhotoCard(ctx, api, done) {
  const w = api.w;
  const h = api.h;
  // the whole screen becomes the photo, so the live picture is not showing
  ctx.save();
  if (g.photo && g.captureOk) {
    ctx.drawImage(g.photo, 0, 0, w, h);
  } else {
    ctx.fillStyle = '#12224a';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.fillStyle = 'rgba(9,18,48,.42)';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // the paper photo: white border, blue edge, a little rotation
  const fw = w * 0.88;
  const fh = h * 0.6;
  const fx = (w - fw) / 2;
  const fy = h * 0.16;
  ctx.save();
  ctx.translate(fx + fw / 2, fy + fh / 2);
  ctx.rotate(-0.014);
  ctx.shadowColor = 'rgba(0,0,0,.5)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = '#f7f3e8';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(-fw / 2, -fh / 2, fw, fh, 10);
  else ctx.rect(-fw / 2, -fh / 2, fw, fh);
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.strokeStyle = '#2f6bd8';
  ctx.lineWidth = Math.max(4, w * 0.014);
  ctx.stroke();

  // the picture inside the paper
  const pad = Math.max(10, w * 0.032);
  const ix = -fw / 2 + pad;
  const iy = -fh / 2 + pad;
  const iw = fw - pad * 2;
  const ih = fh - pad * 2;
  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(ix, iy, iw, ih, 6);
  else ctx.rect(ix, iy, iw, ih);
  ctx.clip();
  if (g.photo && g.captureOk) ctx.drawImage(g.photo, 0, 0, w, h, ix, iy, iw, ih);
  else {
    ctx.fillStyle = '#1b2f63';
    ctx.fillRect(ix, iy, iw, ih);
    ctx.fillStyle = 'rgba(255,248,236,.8)';
    ctx.font = '800 ' + Math.round(iw * 0.055) + 'px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('الكاميرا مش شغالة', 0, 0);
  }
  // the X blocks frozen where they landed
  for (const x of g.xs) {
    const px = ix + (x.x / w) * iw;
    const py = iy + (x.y / h) * ih;
    const ps = x.size * (iw / w);
    const landed = x.judged;
    stripeBlock(ctx, px, py, ps, x.rot,
      landed ? (x.hit ? '#d92b2b' : '#2f6bd8') : '#2a4fa8',
      landed ? (x.hit ? '#fff8ec' : '#ffd23f') : '#ff5fa2',
      landed ? 1 : 0.55);
  }
  ctx.restore();
  ctx.restore();

  // the count of the photo and each player's points for it
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,248,236,.9)';
  ctx.font = '800 ' + Math.round(Math.min(w * 0.045, 18)) + 'px ' + FONT;
  ctx.fillText('الصورة ' + g.photoNo + ' من ' + PHOTOS, w / 2, fy - h * 0.045);

  const py = fy + fh + h * 0.075;
  const fs = Math.round(Math.min(w * 0.14, 56));
  ctx.font = '900 ' + fs + 'px ' + FONT;
  ctx.fillStyle = COLORS[0];
  ctx.fillText(String(g.round[0]), w * 0.33, py);
  ctx.fillStyle = COLORS[1];
  ctx.fillText(String(g.round[1]), w * 0.67, py);

  ctx.font = '800 ' + Math.round(Math.min(w * 0.04, 16)) + 'px ' + FONT;
  ctx.fillStyle = 'rgba(255,248,236,.92)';
  const say = (l) => {
    const box = trunkBox(g.lanes[l]);
    if (!box) return 'مش شايفينك';
    const hits = g.xs.filter((x) => x.lane === l && x.hit).length;
    return hits ? 'اتضربت ' + hits : 'عدّيت كله';
  };
  ctx.fillStyle = 'rgba(255,248,236,.92)';
  ctx.fillText(say(0), w * 0.33, py + fs * 0.72);
  ctx.fillText(say(1), w * 0.67, py + fs * 0.72);
  ctx.restore();

  if (done) {
    // winner card on top of the last photo
    const win = g.scores[0] === g.scores[1] ? -1 : (g.scores[0] > g.scores[1] ? 0 : 1);
    ctx.save();
    ctx.fillStyle = 'rgba(9,18,48,.82)';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(w * 0.08, h * 0.6, w * 0.84, h * 0.2, 22);
    else ctx.rect(w * 0.08, h * 0.6, w * 0.84, h * 0.2);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.075, 32)) + 'px ' + FONT;
    ctx.fillText(win < 0 ? 'تعادل!' : NAMES[win] + ' كسب!', w / 2, h * 0.665);
    ctx.fillStyle = '#fff8ec';
    ctx.font = '800 ' + Math.round(Math.min(w * 0.05, 20)) + 'px ' + FONT;
    ctx.fillText(g.scores[0] + '  -  ' + g.scores[1], w / 2, h * 0.735);
    if (win >= 0) crown(ctx, w * (win === 0 ? 0.33 : 0.67), h * 0.6 - h * 0.02, Math.min(w * 0.16, 70));
    ctx.restore();
  }
}

export default {
  id: 'duel',
  name: 'تحدي الاتنين',
  emoji: '❌',
  color: '#ff3b3b',
  needs: 'pose',
  // The game runs on photos, not on a clock, so the app clock is off. The game
  // ends itself after five photos, with a backstop in case anything stalls.
  duration: 0,
  scored: false,
  instruction: '',
  hint: 'لاعبين على الشاشة: واحد شمال وواحد يمين',

  init(api) {
    g.phase = 'teach';
    g.phaseAt = 0;
    g.startedAt = api.now;
    g.scores = [0, 0];
    g.round = [0, 0];
    g.photos = 0;
    g.xs = [];
    g.lanes = [null, null];
    g.photoAt = 0;
    g.photoNo = 0;
    g.captureOk = false;
    g.hint = '';
    g.hintAt = 0;
    g.exitHold = 0;
    g.exits = 0;
    g.lastNum = 0;
    g.flashes = [0, 0];
    g.shake = [0, 0];
    g.knobs = knobs(api);
    if (api.setTools) api.setTools(null);
    makeCard();
  },

  debug() {
    return {
      phase: g.phase,
      scores: g.scores.slice(),
      round: g.round.slice(),
      photos: g.photos,
      photoNo: g.photoNo,
      xs: g.xs.length,
      hits: g.xs.filter((x) => x.hit).length,
      escaped: g.xs.filter((x) => x.escaped).length,
      owners: [!!g.lanes[0], !!g.lanes[1]],
      captureOk: g.captureOk,
      xsList: g.xs.map((x) => ({ lane: x.lane, x: Math.round(x.x), y: Math.round(x.y), s: Math.round(x.size), hit: x.hit })),
      trunk: g.lanes.map((p) => { const b = trunkBox(p); return b ? { x0: Math.round(b.x0), y0: Math.round(b.y0), x1: Math.round(b.x1), y1: Math.round(b.y1) } : null; }),
      boxes: g.lanes.map((p) => { const b = bodyBox(p); return b ? { x0: Math.round(b.x0), y0: Math.round(b.y0), x1: Math.round(b.x1), y1: Math.round(b.y1) } : null; }),
      xsPerPlayer: g.knobs.xs,
      card: !!g.card,
      exits: g.exits,
      hint: g.hint
    };
  },

  update(dt, api) {
    g.knobs = knobs(api);
    g.phaseAt += dt * 1000;
    for (let l = 0; l < 2; l++) {
      if (g.flashes[l] !== 0) g.flashes[l] *= 0.9;
      if (g.shake[l] > 0) g.shake[l] = Math.max(0, g.shake[l] - dt * 2.2);
    }

    assignLanes(api);

    // hands on head leaves the game, like the reference
    let holding = false;
    for (const p of (api.poses || [])) {
      if (!p || !p.visible || !p.points || p.points.length < 25 || !p.nose) continue;
      const lw = p.points[15];
      const rw = p.points[16];
      if (lw && rw && lw.y < p.nose.y - 4 && rw.y < p.nose.y - 4) holding = true;
    }
    g.exitHold = holding ? g.exitHold + dt * 1000 : Math.max(0, g.exitHold - dt * 2200);
    if (g.exitHold >= EXIT_HOLD) {
      g.exitHold = 0;
      g.exits += 1;
      dropCard();
      if (api.menu) api.menu();
      return;
    }

    if (g.phase !== 'teach' && api.now - g.startedAt > BACKSTOP_MS) {
      g.phase = 'done';
      g.phaseAt = 0;
      dropCard();
      return;
    }

    if (g.phase === 'teach') {
      if (g.phaseAt > TEACH_MS) startRound();
      return;
    }

    if (g.phase === 'go') {
      if (g.phaseAt >= GO_MS) beginCycle(api);
      return;
    }

    if (g.phase === 'wait') {
      if (readyPlayers() >= 2) beginCycle(api);
      return;
    }

    if (g.phase === 'count') {
      if (readyPlayers() < 2) {
        g.phase = 'wait';
        g.phaseAt = 0;
        g.xs = [];
        note(api, 'محتاجين لاعب تاني في الناحية التانية');
        return;
      }
      const n = Math.max(1, Math.ceil((COUNT_MS - g.phaseAt) / 1000));
      if (n !== g.lastNum) {
        g.lastNum = n;
        api.tone && api.tone(n === 1 ? 720 : 480, 0.12, 'triangle', 0.2, 1.2);
      }
      if (g.phaseAt >= COUNT_MS) judge(api);
      return;
    }

    if (g.phase === 'snap') {
      if (g.phaseAt >= SNAP_MS) {
        g.photos += 1;
        if (g.photos >= PHOTOS) {
          g.phase = 'done';
          g.phaseAt = 0;
          const win = g.scores[0] === g.scores[1] ? -1 : (g.scores[0] > g.scores[1] ? 0 : 1);
          burst(api.w / 2, api.h * 0.35, { count: 40, power: 1.5 });
          if (win >= 0) burst(api.w * (win === 0 ? 0.3 : 0.7), api.h * 0.35, { count: 22, power: 1.2 });
          api.success && api.success();
        } else {
          beginCycle(api);
        }
      }
      return;
    }

    if (g.phase === 'done') {
      if (g.phaseAt >= DONE_MS) api.end();
      return;
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const F = FONT;

    if (g.phase === 'snap' || g.phase === 'done') {
      drawPhotoCard(ctx, api, g.phase === 'done');
      return;
    }

    if (g.phase === 'teach') {
      this.drawTeach(ctx, api);
      return;
    }

    // ---- the live screen: X blocks sitting on the players ----
    drawBadges(ctx, api);
    drawQueue(ctx, api);

    const aim = g.phase === 'count' ? 1 : 0;
    for (const x of g.xs) {
      // a small pop when it lands on the player, then a slow bob
      const age = g.phaseAt / 1000;
      const pop = clamp(0.55 + age * 2.4, 0.55, 1);
      const bob = Math.sin(api.now / 260 + x.x) * 0.03;
      ctx.save();
      if (g.shake[x.lane] > 0) ctx.translate((Math.random() - 0.5) * 8 * g.shake[x.lane], 0);
      stripeBlock(ctx, x.x, x.y, x.size * pop * (1 + bob), x.rot, '#2a4fa8', '#ff5fa2', aim ? 1 : 0.8);
      ctx.restore();
    }

    if (g.phase === 'wait') {
      ctx.save();
      ctx.fillStyle = 'rgba(9,18,48,.55)';
      ctx.fillRect(0, 0, w, h);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff8ec';
      ctx.font = '900 ' + Math.round(Math.min(w * 0.075, 30)) + 'px ' + F;
      ctx.fillText('مستنيين اللاعب التاني', w / 2, h * 0.42);
      ctx.font = '800 ' + Math.round(Math.min(w * 0.05, 20)) + 'px ' + F;
      ctx.fillStyle = 'rgba(255,248,236,.9)';
      ctx.fillText('واحد شمال وواحد يمين قدام الكاميرا', w / 2, h * 0.49);
      ctx.fillStyle = 'rgba(255,248,236,.72)';
      ctx.font = '800 ' + Math.round(Math.min(w * 0.042, 17)) + 'px ' + F;
      ctx.fillText('العدّ مش هيبدأ غير لما نشوف الاتنين', w / 2, h * 0.545);
      ctx.restore();
      return;
    }

    if (g.phase === 'go') {
      const k = clamp(g.phaseAt / GO_MS, 0, 1);
      const scale = 1 + 0.25 * Math.sin(Math.PI * k);
      ctx.save();
      ctx.translate(w / 2, h * 0.42);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 ' + Math.round(Math.min(w * 0.34, 170)) + 'px ' + F;
      ctx.lineWidth = 12;
      ctx.strokeStyle = 'rgba(9,18,48,.8)';
      ctx.strokeText('يلا!', 0, 0);
      ctx.fillStyle = '#ffd23f';
      ctx.fillText('يلا!', 0, 0);
      ctx.restore();
      return;
    }

    if (g.phase === 'count') {
      const num = Math.max(1, Math.ceil((COUNT_MS - g.phaseAt) / 1000));
      const frac = ((COUNT_MS - g.phaseAt) % 1000) / 1000;
      const scale = 1 + 0.3 * Math.sin(Math.PI * clamp(frac, 0, 1));
      ctx.save();
      ctx.translate(w / 2, h * 0.4);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 ' + Math.round(Math.min(w * 0.3, 150)) + 'px ' + F;
      ctx.lineWidth = 11;
      ctx.strokeStyle = 'rgba(9,18,48,.75)';
      ctx.strokeText(String(num), 0, 0);
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(String(num), 0, 0);
      ctx.restore();

      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '800 ' + Math.round(Math.min(w * 0.05, 20)) + 'px ' + F;
      ctx.fillStyle = 'rgba(255,255,255,.96)';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(9,18,48,.55)';
      const line = 'ابعد جسمك عن الإكس… بنصوّرك كمان لحظة';
      ctx.strokeText(line, w / 2, Math.min(h * 0.72, h - 150));
      ctx.fillText(line, w / 2, Math.min(h * 0.72, h - 150));
      ctx.restore();
    }

    if (g.hint && api.now - g.hintAt < 2200) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '800 ' + Math.round(Math.min(w * 0.048, 19)) + 'px ' + F;
      ctx.fillStyle = 'rgba(255,248,236,.95)';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(9,18,48,.6)';
      ctx.strokeText(g.hint, w / 2, h * 0.62);
      ctx.fillText(g.hint, w / 2, h * 0.62);
      ctx.restore();
    }
  },

  drawTeach(ctx, api) {
    const w = api.w;
    const h = api.h;
    const F = FONT;
    ctx.save();
    ctx.fillStyle = 'rgba(9,18,48,.84)';
    ctx.fillRect(0, 0, w, h);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.085, 34)) + 'px ' + F;
    ctx.fillText('إزاي تلعب', w / 2, h * 0.1);

    // the illustration: the X sitting on the player, then the countdown
    const cyc = (api.now % 3200) / 3200;
    const landed = clamp(cyc / 0.35, 0, 1);
    const dodge = cyc > 0.55 ? clamp((cyc - 0.55) / 0.3, 0, 1) : 0;
    const figY = h * 0.42 + dodge * h * 0.05;
    ctx.save();
    ctx.strokeStyle = '#fff8ec';
    ctx.fillStyle = '#fff8ec';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    const torso = h * 0.12;
    const fx = w * 0.5 - dodge * w * 0.14;
    ctx.beginPath();
    ctx.moveTo(fx, figY + torso);
    ctx.lineTo(fx, figY);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(fx, figY - torso * 0.34, torso * 0.28, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fx, figY);
    ctx.lineTo(fx - torso * 0.55, figY + torso * 0.45);
    ctx.moveTo(fx, figY);
    ctx.lineTo(fx + torso * 0.55, figY + torso * 0.45);
    ctx.moveTo(fx, figY + torso);
    ctx.lineTo(fx - torso * 0.3, figY + torso * 1.6);
    ctx.moveTo(fx, figY + torso);
    ctx.lineTo(fx + torso * 0.3, figY + torso * 1.6);
    ctx.stroke();
    ctx.restore();
    stripeBlock(ctx, w * 0.5, figY + torso * 0.1 - dodge * h * 0.05,
      Math.min(w * 0.3, 120) * (0.6 + landed * 0.4), -0.1, '#2a4fa8', '#ff5fa2', 0.9);

    ctx.fillStyle = '#fff8ec';
    ctx.font = '900 ' + Math.round(Math.min(w * 0.058, 22)) + 'px ' + F;
    ctx.fillText('الإكس بينزل عليك', w / 2, h * 0.6);
    ctx.font = '800 ' + Math.round(Math.min(w * 0.048, 18)) + 'px ' + F;
    ctx.fillStyle = 'rgba(255,248,236,.92)';
    ctx.fillText('عندك ٣ ثواني تبعد جسمك', w / 2, h * 0.655);
    ctx.fillText('وبعدها بناخد صورة ونحسب النقط', w / 2, h * 0.7);
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('عدّيت الإكس = ١٠ نقط، لمسك = صفر', w / 2, h * 0.755);
    ctx.fillStyle = 'rgba(255,248,236,.8)';
    ctx.font = '800 ' + Math.round(Math.min(w * 0.042, 16)) + 'px ' + F;
    ctx.fillText('٥ صور وكل واحد بيجيب نقط في ناحيته', w / 2, h * 0.805);
    ctx.restore();
  },

  cleanup() {
    dropCard();
    g.xs = [];
    g.photo = null;
  },

  result(score, api) {
    const a = g.scores[0];
    const b = g.scores[1];
    const win = a === b ? -1 : (a > b ? 0 : 1);
    const best = Math.max(a, b);
    const stars = best >= 100 ? 3 : best >= 60 ? 2 : 1;
    return {
      stars,
      coins: Math.round(best / 10),
      title: win < 0 ? 'تعادل!' : NAMES[win] + ' كسب!',
      big: a + ' - ' + b,
      unit: 'النتيجة',
      lines: [
        { label: 'صور', value: String(g.photos) },
        { label: 'أحسن نتيجة', value: String(best) }
      ]
    };
  }
};
