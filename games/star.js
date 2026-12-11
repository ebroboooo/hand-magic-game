import { burst, sparkle, rand, TAU } from '../core.js';

const DURATION = 60;
const CATCH_R = 62;

const g = { star: null, trail: [], nextMoveAt: 0, target: null, speed: 1 };

function newSpot(api) {
  const pad = 90;
  return {
    x: rand(pad, Math.max(pad + 1, api.w - pad)),
    y: rand(api.h * 0.22, api.h * 0.72)
  };
}

function place(api) {
  const p = newSpot(api);
  g.star = { x: p.x, y: p.y, r: 34, rot: 0, pulse: 0 };
  g.target = null;
}

export default {
  id: 'star',
  name: 'التقط النجمة',
  emoji: '⭐',
  color: '#ffd23f',
  needs: 'hand',
  duration: DURATION,
  hint: 'لحق النجمة بإيدك',

  init(api) {
    g.trail.length = 0;
    g.nextMoveAt = 0;
    g.speed = 1;
    place(api);
  },

  update(dt, api) {
    const now = api.now;
    g.speed = (1 + api.elapsed / 45) * ((api.diff && api.diff.star && api.diff.star.speed) || 1);

    // the star hops to a new target every so often, easing towards it
    if (!g.target || now > g.nextMoveAt) {
      const p = newSpot(api);
      g.target = p;
      g.nextMoveAt = now + (620 + Math.random() * 700) / g.speed;
    }
    const st = g.star;
    if (g.target) {
      const dx = g.target.x - st.x;
      const dy = g.target.y - st.y;
      const d = Math.hypot(dx, dy);
      if (d < 6) { g.target = null; }
      else {
        const step = Math.min(d, (520 + 380 * g.speed) * dt);
        st.x += (dx / d) * step;
        st.y += (dy / d) * step;
      }
    }
    st.rot += dt * 2.2;
    st.pulse += dt * 6;

    g.trail.push({ x: st.x, y: st.y, life: 1 });
    if (g.trail.length > 16) g.trail.shift();
    for (const t of g.trail) t.life -= dt * 1.6;

    if (Math.random() < 0.55) sparkle(st.x + rand(-14, 14), st.y + rand(-14, 14), { count: 1 });

    const hand = api.hand;
    if (hand && Math.hypot(hand.x - st.x, hand.y - st.y) < CATCH_R * ((api.diff && api.diff.star && api.diff.star.catch) || 1)) {
      api.add(1);
      burst(st.x, st.y, { colors: ['#ffd23f', '#fff8ec', '#ff4d8d'], count: 18, power: 1.2 });
      api.success();
      place(api);
      g.trail.length = 0;
      g.nextMoveAt = 0;
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const vig = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.2, w / 2, h * 0.45, Math.max(w, h) * 0.8);
    vig.addColorStop(0, 'rgba(23,11,51,0)');
    vig.addColorStop(1, 'rgba(23,11,51,.6)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < g.trail.length; i++) {
      const t = g.trail[i];
      const a = Math.max(0, t.life) * (i / g.trail.length) * 0.5;
      if (a <= 0) continue;
      ctx.fillStyle = `rgba(255,210,63,${a})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, 16 * (i / g.trail.length) + 4, 0, TAU);
      ctx.fill();
    }

    const st = g.star;
    const pulse = 1 + Math.sin(st.pulse) * 0.08;
    api.emoji(ctx, '⭐', st.x, st.y, st.r * 2 * pulse, { rot: st.rot, glow: 'rgba(255,210,63,.95)', blur: 30 });

    if (api.hand) api.cursor(ctx, api.hand.x, api.hand.y, '#39e0b0');
  },

  cleanup() {
    g.trail.length = 0;
    g.star = null;
  },

  result(score) {
    const stars = score >= 16 ? 3 : score >= 8 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'إيدك سريعة!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(score),
      unit: 'نجمة'
    };
  }
};
