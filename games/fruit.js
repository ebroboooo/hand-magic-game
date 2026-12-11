import { burst, pick, clamp } from '../core.js';

const FRUITS = ['🍎', '🍌', '🍓', '🍇', '🍊', '🍉', '🍋', '🍑', '🍐'];
const GOLD = '⭐';
const DURATION = 60;
const HIT_R = 46;

const g = {
  objects: [],
  trail: [],
  spawnAcc: 0,
  hitR: HIT_R
};

function knobs(api) {
  return (api.diff && api.diff.fruit) || { hit: 1, every: 1, speed: 1 };
}

function spawn(api) {
  const r = 34 + Math.random() * 16;
  const fromTop = Math.random() < 0.72;
  const x = 40 + Math.random() * Math.max(60, api.w - 80);
  const speed = (110 + Math.random() * 90 + api.elapsed * 1.6) * (knobs(api).speed || 1);
  const gold = Math.random() < 0.1;
  g.objects.push({
    x,
    y: fromTop ? -r * 2 : api.h + r * 2,
    vx: (Math.random() - 0.5) * 60,
    vy: fromTop ? speed : -speed * 0.85,
    r,
    emoji: gold ? GOLD : pick(FRUITS),
    rot: (Math.random() - 0.5) * 0.5,
    vr: (Math.random() - 0.5) * 2.2,
    sway: Math.random() * Math.PI * 2,
    gold
  });
}

export default {
  id: 'fruit',
  name: 'فرقع الفواكه',
  emoji: '🍎',
  color: '#ff6b6b',
  needs: 'hand',
  duration: DURATION,
  hint: 'ارفع إيدك قدام الكاميرا وفرقع الفواكه',

  init(api) {
    g.objects.length = 0;
    g.trail.length = 0;
    g.spawnAcc = 0;
    spawn(api);
    spawn(api);
  },

  update(dt, api) {
    const hand = api.hand;
    g.spawnAcc += dt * 1000;
    const every = Math.max(240, (680 - api.elapsed * 5.2) * (knobs(api).every || 1));
    if (g.spawnAcc >= every) {
      g.spawnAcc = 0;
      spawn(api);
      if (Math.random() < 0.28) spawn(api);
    }

    for (let i = g.objects.length - 1; i >= 0; i--) {
      const o = g.objects[i];
      o.sway += dt * 2.4;
      o.x += (o.vx + Math.sin(o.sway) * 46) * dt;
      o.y += o.vy * dt;
      o.rot += o.vr * dt;
      if (o.x < o.r) { o.x = o.r; o.vx = Math.abs(o.vx); }
      if (o.x > api.w - o.r) { o.x = api.w - o.r; o.vx = -Math.abs(o.vx); }

      if (hand && Math.hypot(hand.x - o.x, hand.y - o.y) < o.r + HIT_R * (knobs(api).hit || 1)) {
        g.objects.splice(i, 1);
        api.add(o.gold ? 3 : 1);
        burst(o.x, o.y, { emoji: o.emoji, emojiSize: o.r, count: 12 });
        api.pop(o.gold ? 900 : 420 + Math.random() * 260);
        continue;
      }
      if (o.y > api.h + o.r * 2.5 || o.y < -o.r * 2.5) g.objects.splice(i, 1);
    }

    if (hand) {
      g.trail.push({ x: hand.x, y: hand.y });
      if (g.trail.length > 9) g.trail.shift();
    } else if (g.trail.length) {
      g.trail.length = 0;
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const vig = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.75);
    vig.addColorStop(0, 'rgba(23,11,51,0)');
    vig.addColorStop(1, 'rgba(23,11,51,0.55)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    for (const o of g.objects) {
      api.emoji(ctx, o.emoji, o.x, o.y, o.r * 2.05, {
        rot: o.rot,
        glow: o.gold ? 'rgba(255,210,63,.95)' : null,
        blur: 26
      });
    }

    if (g.trail.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < g.trail.length; i++) {
        const a = i / g.trail.length;
        ctx.strokeStyle = `rgba(255,210,63,${a * 0.85})`;
        ctx.lineWidth = 4 + a * 16;
        ctx.beginPath();
        ctx.moveTo(g.trail[i - 1].x, g.trail[i - 1].y);
        ctx.lineTo(g.trail[i].x, g.trail[i].y);
        ctx.stroke();
      }
    }
    if (api.hand) api.cursor(ctx, api.hand.x, api.hand.y, '#ffd23f');
  },

  cleanup() {
    g.objects.length = 0;
    g.trail.length = 0;
  },

  result(score) {
    const stars = score >= 30 ? 3 : score >= 15 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'رائع جداً!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(score),
      unit: 'فاكهة'
    };
  }
};
