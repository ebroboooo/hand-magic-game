import { burst, rand, clamp, TAU } from '../core.js';

const DURATION = 60;
const APPROACH = 1.8;    // seconds a hazard takes to travel in at full size
const EXIT = 0.3;        // seconds it keeps travelling past the player
const GAP = 0.5;         // seconds between hazards (shrinks a little over a round)
const GRACE_MS = 140;    // the pose is read this long after arrival too
const HIT_LINE = 0.84;   // fraction of the screen height where it reaches you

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
  history: []
};

function knobs(api) {
  return (api.diff && api.diff.jump) || { approach: APPROACH, gap: GAP, speed: 1 };
}

function makeObject(api) {
  const type = Math.random() < 0.55 ? 'rock' : 'bird';
  const progress = Math.min(1, (api.elapsed || 0) / 45);
  const k = knobs(api);
  return {
    type,
    t: 0,
    speed: (1 + progress * 0.7) * (k.speed || 1),
    sway: rand(0, TAU),
    dodged: false,
    resolved: false,
    arriveAt: 0,
    resolveAt: 0,
    x: 0,
    y: 0,
    size: 0
  };
}

// where the hazard is on screen right now. t < 1 is the approach, 1..1+EXIT is
// it travelling past the player before it despawns.
function place(o, api) {
  const w = api.w;
  const h = api.h;
  const a = Math.min(1, o.t);
  const e = clamp((o.t - 1) / EXIT, 0, 1);
  const base = Math.max(56, h * 0.085);
  if (o.type === 'rock') {
    const y0 = -0.18 * h;
    const y1 = HIT_LINE * h;
    const y2 = 1.12 * h;
    const y = a < 1 ? y0 + (y1 - y0) * a : y1 + (y2 - y1) * e;
    const x = w / 2 + Math.sin(o.sway + a * 3) * w * 0.07;
    return { x, y, size: base + base * 0.55 * a };
  }
  const x0 = w + w * 0.3;
  const x1 = w * 0.5;
  const x2 = -w * 0.35;
  const x = a < 1 ? x0 + (x1 - x0) * a : x1 + (x2 - x1) * e;
  const y = h * 0.3 + Math.sin(o.sway + a * 4) * h * 0.035;
  return { x, y, size: base * 0.9 + base * 0.3 * a };
}

function needFor(type) {
  return type === 'rock' ? 'jump' : 'duck';
}

function remember(now, action) {
  g.history.push({ t: now, action });
  const cutoff = now - 1500;
  while (g.history.length && g.history[0].t < cutoff) g.history.shift();
}

// was the right pose held around the moment the hazard arrived?
function heldAround(need, from, to) {
  for (const h of g.history) {
    if (h.t >= from && h.t <= to && h.action === need) return true;
  }
  return false;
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
  },

  debug(api) {
    return {
      obj: g.obj ? {
        type: g.obj.type,
        t: Math.round(g.obj.t * 1000) / 1000,
        x: Math.round(g.obj.x),
        y: Math.round(g.obj.y),
        size: Math.round(g.obj.size),
        resolved: g.obj.resolved,
        dodged: g.obj.dodged
      } : null,
      dodges: g.dodges,
      missed: g.missed,
      action: g.lastAction,
      framing: g.framing,
      seenFrames: g.seen,
      knobs: knobs(api)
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
    remember(api.now, g.lastAction);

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

    // arrival: decide a little after the moment of arrival so a reaction at
    // the exact moment still counts
    if (!o.arriveAt && o.t >= 1) {
      o.arriveAt = api.now;
      o.resolveAt = api.now + GRACE_MS;
    }
    if (o.arriveAt && !o.resolved && api.now >= o.resolveAt) {
      o.resolved = true;
      const need = needFor(o.type);
      const ok = heldAround(need, o.arriveAt - 60, o.arriveAt + GRACE_MS);
      if (ok) {
        o.dodged = true;
        g.dodges++;
        api.add(1);
        api.success();
        burst(api.w / 2, o.type === 'rock' ? api.h * 0.7 : api.h * 0.3, { count: 16, power: 1.1 });
      } else {
        g.missed++;
        g.flash = 1;
        g.flashColor = o.type === 'rock' ? '#ff9f45' : '#ff4d8d';
        g.shake = 1;
        api.fail();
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

    // ground band, so a rock reads as something falling toward the floor
    const gy = h * HIT_LINE;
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
      const x = o.x;
      const y = o.y;
      const size = o.size;
      const glyph = o.type === 'rock' ? '🪨' : '🦅';

      // a soft shadow on the floor that grows as the rock gets close, so the
      // approach reads as movement even when the emoji is small
      if (o.type === 'rock') {
        const near = clamp(p, 0, 1);
        ctx.save();
        ctx.globalAlpha = 0.12 + near * 0.25;
        ctx.fillStyle = '#000';
        ctx.beginPath();
        ctx.ellipse(x, gy + 6, size * (0.25 + near * 0.35), size * 0.12, 0, 0, TAU);
        ctx.fill();
        ctx.restore();
      }

      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${0.2 + p * 0.5})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(x, y, size * 0.62, -Math.PI / 2, -Math.PI / 2 + TAU * p);
      ctx.stroke();
      ctx.restore();

      api.emoji(ctx, glyph, x, y, size, {
        rot: o.type === 'bird' ? Math.sin(p * 8) * 0.18 : Math.sin(p * 6) * 0.06,
        glow: p > 0.8 ? 'rgba(255,77,141,.9)' : null,
        blur: 26
      });

      if (p > 0.45) {
        const a = clamp((p - 0.45) / 0.2, 0, 1) * (0.65 + Math.sin(api.now / 130) * 0.3);
        ctx.globalAlpha = a;
        api.emoji(ctx, o.type === 'rock' ? '⬆️' : '⬇️',
          x, o.type === 'rock' ? y + size * 0.95 : y - size * 0.9, 62);
        ctx.globalAlpha = 1;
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
      if (f === 'good') badge(ctx, api, 'أشوفك ✅', '#39e0b0', badgeY);
      else if (f === 'close' || f === 'partial') badge(ctx, api, 'ابعد شوية لورا 👣', '#ffd23f', badgeY);
      else badge(ctx, api, 'قف قدام الكاميرا 🧍', '#ff9f45', badgeY);
    }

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
    g.history = [];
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
