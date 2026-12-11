import { burst, pick, clamp, TAU } from '../core.js';

const COLORS = ['#ff4d8d', '#ffd23f', '#39e0b0', '#39b6ff', '#c084fc', '#ff9f45', '#ff6b6b'];
const DURATION = 60;
const HIT_R = 40;

const g = { balloons: [], acc: 0 };

function knobs(api) {
  return (api.diff && api.diff.balloons) || { hit: 1, every: 1 };
}

function spawn(api) {
  const r = 30 + Math.random() * 16;
  const gold = Math.random() < 0.12;
  g.balloons.push({
    x: r + 18 + Math.random() * Math.max(40, api.w - 2 * r - 36),
    y: api.h + r + 40,
    vy: -(70 + Math.random() * 55 + api.elapsed * 1.3),
    r,
    color: gold ? '#ffd23f' : pick(COLORS),
    sway: Math.random() * TAU,
    swaySpeed: 1.4 + Math.random() * 1.2,
    swayAmp: 18 + Math.random() * 26,
    gold,
    born: performance.now()
  });
}

function drawBalloon(ctx, b, api) {
  const { x, y, r, color } = b;
  ctx.save();
  // string
  ctx.strokeStyle = 'rgba(255,255,255,.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, y + r * 1.22);
  ctx.quadraticCurveTo(x + Math.sin(b.sway) * 12, y + r * 1.7, x - Math.sin(b.sway) * 8, y + r * 2.2);
  ctx.stroke();
  // knot
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x - 7, y + r * 1.1);
  ctx.lineTo(x + 7, y + r * 1.1);
  ctx.lineTo(x, y + r * 1.28);
  ctx.closePath();
  ctx.fill();
  // body
  const grd = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.15, x, y, r * 1.35);
  grd.addColorStop(0, 'rgba(255,255,255,.85)');
  grd.addColorStop(0.35, color);
  grd.addColorStop(1, api.hexA(color, 0.85));
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.ellipse(x, y, r, r * 1.16, 0, 0, TAU);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,.45)';
  ctx.stroke();
  if (b.gold) {
    ctx.font = `${r}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⭐', x, y);
  }
  ctx.restore();
}

export default {
  id: 'balloons',
  name: 'بالونات',
  emoji: '🎈',
  color: '#ff4d8d',
  needs: 'hand',
  duration: DURATION,
  hint: 'ارفع إيدك وفرقع البالونات',

  init(api) {
    g.balloons.length = 0;
    g.acc = 0;
    spawn(api);
    spawn(api);
  },

  update(dt, api) {
    const hand = api.hand;
    g.acc += dt * 1000;
    const every = Math.max(220, (620 - api.elapsed * 4) * (knobs(api).every || 1));
    if (g.acc >= every) {
      g.acc = 0;
      spawn(api);
      if (Math.random() < 0.3) spawn(api);
    }
    for (let i = g.balloons.length - 1; i >= 0; i--) {
      const b = g.balloons[i];
      b.sway += dt * b.swaySpeed;
      b.y += b.vy * dt;
      const x = b.x + Math.sin(b.sway) * b.swayAmp;
      b.drawX = x;
      if (hand && Math.hypot(hand.x - x, hand.y - b.y) < b.r + HIT_R * (knobs(api).hit || 1)) {
        g.balloons.splice(i, 1);
        api.add(b.gold ? 3 : 1);
        burst(x, b.y, { colors: [b.color, '#fff8ec'], count: 14, power: 1.1 });
        api.pop(b.gold ? 880 : 500 + Math.random() * 220);
        continue;
      }
      if (b.y < -b.r * 3) g.balloons.splice(i, 1);
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const vig = ctx.createLinearGradient(0, h, 0, 0);
    vig.addColorStop(0, 'rgba(23,11,51,.62)');
    vig.addColorStop(0.55, 'rgba(23,11,51,.12)');
    vig.addColorStop(1, 'rgba(23,11,51,.3)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    for (const b of g.balloons) {
      const bb = { ...b, x: b.drawX != null ? b.drawX : b.x };
      drawBalloon(ctx, bb, api);
    }
    if (api.hand) api.cursor(ctx, api.hand.x, api.hand.y, '#ff4d8d');
  },

  cleanup() {
    g.balloons.length = 0;
  },

  result(score) {
    const stars = score >= 26 ? 3 : score >= 13 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'فرقعتها كلها!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(score),
      unit: 'بالونة'
    };
  }
};
