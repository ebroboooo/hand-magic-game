import { burst, rand, clamp, TAU } from '../core.js';

const DURATION = 60;
const APPROACH = 2.6;
const GAP = 0.6;
const WINDOW = 950;   // ms a recent jump/duck still counts as a dodge

const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24],
  [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [23, 25], [24, 26]];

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
  framing: 'none'
};

function makeObject(api) {
  const type = Math.random() < 0.55 ? 'rock' : 'bird';
  return {
    type,
    t: 0,
    speed: 1 + (api.elapsed || 0) / 55,
    dodged: false,
    judged: false,
    sway: rand(0, TAU)
  };
}

// a dodge counts if the child is in the right pose right now, or was in it a
// moment ago, so holding the pose through the arrival also works
function judge(api, o) {
  const pose = api.pose;
  if (!pose || !pose.visible) return false;
  const now = api.now;
  if (o.type === 'rock') return pose.action === 'jump' || now - (pose.lastJumpAt || 0) < WINDOW;
  return pose.action === 'duck' || now - (pose.lastDuckAt || 0) < WINDOW;
}

function drawSkeleton(ctx, api, pose) {
  const pts = pose.points || [];
  if (pts.length < 25) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(57,224,176,.9)';
  ctx.shadowColor = 'rgba(57,224,176,.85)';
  ctx.shadowBlur = 18;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [a, b] of BONES) {
    const p = pts[a];
    const q = pts[b];
    if (!p || !q) continue;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }
  const sw = pts[11] && pts[12] ? Math.hypot(pts[11].x - pts[12].x, pts[11].y - pts[12].y) : 0;
  if (pts[0] && sw > 10) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, sw * 0.62, 0, TAU);
    ctx.stroke();
  }
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(255,255,255,.95)';
  for (const i of [0, 11, 12, 15, 16, 23, 24, 27, 28]) {
    const p = pts[i];
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 7, 0, TAU);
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

export default {
  id: 'jump',
  name: 'اقفز واتفادى',
  emoji: '🪨',
  color: '#ff9f45',
  needs: 'pose',
  duration: DURATION,
  hint: 'ابعد خطوة لورا عشان نشوف جسمك كله',
  instruction: 'ابعد خطوة لورا وخلي جسمك كله في الشاشة. انط لما الحجر ييجي، واتخبى لما الطير ييجي',

  init(api) {
    g.obj = makeObject(api);
    g.nextAt = 0;
    g.flash = 0;
    g.shake = 0;
    g.dodges = 0;
    g.missed = 0;
    g.lastAction = 'stand';
    g.seen = 0;
    g.framing = 'none';
  },

  debug() {
    return {
      obj: g.obj ? { type: g.obj.type, t: Math.round(g.obj.t * 100) / 100 } : null,
      dodges: g.dodges,
      missed: g.missed,
      action: g.lastAction,
      framing: g.framing,
      seenFrames: g.seen
    };
  },

  update(dt, api) {
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.6);
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 3);

    const pose = api.pose;
    if (pose && pose.visible) {
      g.seen++;
      g.lastAction = pose.action;
      g.framing = pose.framing || 'good';
    } else {
      g.seen = 0;
      g.framing = 'none';
      g.lastAction = 'stand';
    }

    if (!g.obj) {
      if (api.now >= g.nextAt) g.obj = makeObject(api);
      return;
    }
    const o = g.obj;
    o.t += (dt / APPROACH) * o.speed;

    if (!o.judged && o.t > 0.72) {
      if (judge(api, o)) o.dodged = true;
    }
    if (o.t >= 1) {
      o.judged = true;
      const ok = o.dodged || judge(api, o);
      if (ok) {
        g.dodges++;
        api.add(1);
        api.success();
        const y = o.type === 'rock' ? api.h * 0.76 : api.h * 0.3;
        burst(api.w / 2, y, { count: 16, power: 1.1 });
      } else {
        g.missed++;
        g.flash = 1;
        g.flashColor = o.type === 'rock' ? '#ff9f45' : '#ff4d8d';
        g.shake = 1;
        api.fail();
      }
      g.obj = null;
      g.nextAt = api.now + GAP * 1000;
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

    // the body outline is the proof the camera can see the child
    const pose = api.pose;
    if (pose && pose.visible) drawSkeleton(ctx, api, pose);

    // ground band, so a rock reads as something on the floor
    const gy = h * 0.86;
    const gg = ctx.createLinearGradient(0, gy, 0, h);
    gg.addColorStop(0, 'rgba(255,159,69,.0)');
    gg.addColorStop(1, 'rgba(255,159,69,.35)');
    ctx.fillStyle = gg;
    ctx.fillRect(0, gy, w, h - gy);
    ctx.strokeStyle = 'rgba(255,210,63,.55)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(w, gy);
    ctx.stroke();

    const o = g.obj;
    if (o) {
      const p = clamp(o.t, 0, 1);
      const size = 86 + p * 78;
      const x = w / 2 + Math.sin(o.sway + p * 4) * (o.type === 'bird' ? 26 : 6);
      const y = o.type === 'rock'
        ? h * 0.78 - p * 18
        : h * 0.34 + Math.sin(o.sway + p * 5) * 14;
      const glyph = o.type === 'rock' ? '🪨' : '🦅';

      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${0.25 + p * 0.5})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(x, y, size * 0.62, -Math.PI / 2, -Math.PI / 2 + TAU * p);
      ctx.stroke();
      ctx.restore();

      api.emoji(ctx, glyph, x, y, size, {
        rot: o.type === 'bird' ? Math.sin(p * 6) * 0.12 : 0,
        glow: p > 0.8 ? 'rgba(255,77,141,.9)' : null,
        blur: 26
      });

      if (p > 0.5) {
        const a = clamp((p - 0.5) / 0.2, 0, 1) * (0.65 + Math.sin(api.now / 130) * 0.3);
        ctx.globalAlpha = a;
        api.emoji(ctx, o.type === 'rock' ? '⬆️' : '⬇️',
          x, o.type === 'rock' ? y - size * 0.8 : y + size * 0.8, 64);
        ctx.globalAlpha = 1;
      }
    }

    // live "I can see you" badge, plus what to do if not. The opening
    // instruction banner already covers this, so wait for it to fade.
    const f = g.framing;
    const badgeY = Math.max(106, h * 0.125);
    if (api.elapsed > 5.8) {
      if (f === 'good') badge(ctx, api, 'أشوفك ✅', '#39e0b0', badgeY);
      else if (f === 'close' || f === 'partial') badge(ctx, api, 'ابعد شوية لورا 👣', '#ffd23f', badgeY);
      else badge(ctx, api, 'قف قدام الكاميرا 🧍', '#ff9f45', badgeY);
    }

    // posture feedback: what the game thinks the body is doing right now
    const act = g.lastAction;
    const bx = w / 2;
    const by = h * 0.93;
    ctx.fillStyle = 'rgba(23,11,51,.7)';
    api.roundRect(ctx, bx - 92, by - 30, 184, 60, 30);
    ctx.fill();
    const label = act === 'jump' ? '⬆️ نطيت' : act === 'duck' ? '⬇️ اتخبيت' : '🧍 واقف';
    ctx.fillStyle = act === 'jump' ? '#39e0b0' : act === 'duck' ? '#39b6ff' : '#fff';
    ctx.font = '800 24px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx, by + 2);

    ctx.restore();

    if (g.flash > 0) {
      ctx.fillStyle = api.hexA(g.flashColor, g.flash * 0.35);
      ctx.fillRect(0, 0, w, h);
    }
  },

  cleanup() {
    g.obj = null;
  },

  result(score) {
    const stars = score >= 12 ? 3 : score >= 7 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'نطاط شاطر!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(score),
      unit: 'تفاديت'
    };
  }
};
