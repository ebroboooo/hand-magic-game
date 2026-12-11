import { burst, rand, clamp, TAU } from '../core.js';

const DURATION = 60;
const APPROACH = 2.5;
const GAP = 0.55;
const WINDOW = 700;   // ms of "recent action" that still counts as a dodge

const g = {
  obj: null,
  nextAt: 0,
  flash: 0,
  flashColor: '#ff4d8d',
  dodges: 0,
  missed: 0,
  shake: 0,
  lastAction: 'stand'
};

function makeObject(api) {
  const type = Math.random() < 0.55 ? 'rock' : 'bird';
  return {
    type,
    t: 0,
    speed: 1 + api.elapsed / 55,
    dodged: false,
    judged: false,
    sway: rand(0, TAU)
  };
}

function judge(api, o) {
  const pose = api.pose;
  const now = api.now;
  let ok = false;
  if (pose && pose.visible) {
    if (o.type === 'rock') ok = now - (pose.lastJumpAt || 0) < WINDOW;
    else ok = now - (pose.lastDuckAt || 0) < WINDOW;
  }
  return ok;
}

export default {
  id: 'jump',
  name: 'اقفز واتفادى',
  emoji: '🪨',
  color: '#ff9f45',
  needs: 'pose',
  duration: DURATION,
  hint: 'ابعد شوية عن الكاميرا عشان نشوف جسمك كله',

  init(api) {
    g.obj = makeObject(api);
    g.nextAt = 0;
    g.flash = 0;
    g.shake = 0;
    g.dodges = 0;
    g.missed = 0;
    g.lastAction = 'stand';
  },

  debug() {
    return { obj: g.obj ? { type: g.obj.type, t: Math.round(g.obj.t * 100) / 100 } : null, dodges: g.dodges, missed: g.missed };
  },

  update(dt, api) {
    if (g.flash > 0) g.flash = Math.max(0, g.flash - dt * 1.6);
    if (g.shake > 0) g.shake = Math.max(0, g.shake - dt * 3);
    if (api.pose) g.lastAction = api.pose.action;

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

      // timing ring shows how close it is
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

      // arrow cue, appears late so it reads as a hint not a spoiler
      if (p > 0.55) {
        const a = clamp((p - 0.55) / 0.2, 0, 1) * (0.65 + Math.sin(api.now / 130) * 0.3);
        ctx.globalAlpha = a;
        api.emoji(ctx, o.type === 'rock' ? '⬆️' : '⬇️',
          x, o.type === 'rock' ? y - size * 0.8 : y + size * 0.8, 64);
        ctx.globalAlpha = 1;
      }
    }

    // posture feedback: shows the child the game can see them
    const act = g.lastAction;
    const bx = w / 2;
    const by = h * 0.93;
    ctx.fillStyle = 'rgba(23,11,51,.7)';
    api.roundRect(ctx, bx - 84, by - 30, 168, 60, 30);
    ctx.fill();
    const label = act === 'jump' ? '⬆️ فوق' : act === 'duck' ? '⬇️ تحت' : '🧍 واقف';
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
