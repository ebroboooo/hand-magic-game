import { sparkle, rand, pick, TAU } from '../core.js';

const HATS = ['🎩', '👑', '🎓', '🧢', '🐰', '🎀', '🤠'];
const EFFECTS = [
  { id: 'hats', emoji: '🎩', label: 'قبعات' },
  { id: 'colors', emoji: '🌈', label: 'ألوان' },
  { id: 'lens', emoji: '🔍', label: 'مكبّر' },
  { id: 'sparkles', emoji: '✨', label: 'بريق' }
];

const g = { effect: 'hats', t: 0, hats: new Map() };

function tools(api) {
  return EFFECTS.map((e) => ({
    id: e.id,
    emoji: e.emoji,
    label: e.label,
    active: g.effect === e.id,
    onTap: () => setEffect(api, e.id)
  }));
}

function setEffect(api, id) {
  g.effect = id;
  g.looks = (g.looks || 0) + 1;
  api.video.style.filter = id === 'colors'
    ? 'hue-rotate(0deg) saturate(1.7) contrast(1.05)'
    : '';
  api.boop(480);
  api.setTools(tools(api));
}

function coverRect(api) {
  const vw = api.video.videoWidth || 1280;
  const vh = api.video.videoHeight || 720;
  const scale = Math.max(api.w / vw, api.h / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  return { dx: (api.w - dw) / 2, dy: (api.h - dh) / 2, dw, dh };
}

function drawLens(ctx, api, x, y, R, zoom) {
  if (api.video.readyState < 2) return;
  const { dx, dy, dw, dh } = coverRect(api);
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, R, 0, TAU);
  ctx.clip();
  ctx.translate(api.w, 0);
  ctx.scale(-1, 1);
  const cx = api.w - x;
  ctx.translate(cx, y);
  ctx.scale(zoom, zoom);
  ctx.translate(-cx, -y);
  try {
    ctx.drawImage(api.video, dx, dy, dw, dh);
  } catch (e) { /* video not ready */ }
  ctx.restore();

  ctx.save();
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.shadowColor = 'rgba(255,210,63,.85)';
  ctx.shadowBlur = 24;
  ctx.beginPath();
  ctx.arc(x, y, R, 0, TAU);
  ctx.stroke();
  ctx.restore();
}

export default {
  id: 'mirror',
  name: 'المراية السحرية',
  emoji: '🪞',
  color: '#c084fc',
  needs: 'hand',
  duration: 45,
  scored: false,
  hint: 'ارفع إيدك وحرّكها قدام الكاميرا',
  tools: (api) => tools(api),

  init(api) {
    g.looks = 0;
    g.t = 0;
    g.hats.clear();
    setEffect(api, 'hats');
  },

  update(dt, api) {
    g.t += dt;
    if (g.effect === 'colors') {
      api.video.style.filter = `hue-rotate(${Math.round(g.t * 90) % 360}deg) saturate(1.7) contrast(1.05)`;
    }
    if (g.effect === 'sparkles') {
      for (const hd of api.hands) {
        if (Math.random() < 0.9) sparkle(hd.tip.x, hd.tip.y, { count: 2 });
      }
    }
    // a hat per hand, sticky to the finger
    for (const hd of api.hands) {
      const key = Math.round(hd.tip.x / 4) + ':' + Math.round(hd.tip.y / 4);
      if (!g.hats.has(key)) g.hats.set(key, pick(HATS));
    }
    if (g.hats.size > 12) g.hats.clear();
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;

    if (g.effect === 'colors') {
      const t = g.t;
      for (let i = 0; i < 3; i++) {
        const hue = (t * 60 + i * 120) % 360;
        const x = w / 2 + Math.cos(t * 0.6 + i * 2.1) * w * 0.34;
        const y = h / 2 + Math.sin(t * 0.5 + i * 1.7) * h * 0.3;
        const grd = ctx.createRadialGradient(x, y, 0, x, y, Math.min(w, h) * 0.45);
        grd.addColorStop(0, `hsla(${hue}, 100%, 62%, .28)`);
        grd.addColorStop(1, 'hsla(0,0%,0%,0)');
        ctx.fillStyle = grd;
        ctx.fillRect(0, 0, w, h);
      }
    }

    if (g.effect === 'lens') {
      for (const hd of api.hands) {
        drawLens(ctx, api, hd.tip.x, hd.tip.y, Math.min(w, h) * 0.26, 2.1);
      }
      if (!api.hands.length) {
        ctx.fillStyle = 'rgba(23,11,51,.35)';
        ctx.fillRect(0, 0, w, h);
      }
    }

    if (g.effect === 'hats') {
      const hats = Array.from(g.hats.values());
      api.hands.forEach((hd, i) => {
        const hat = hats[i % Math.max(1, hats.length)] || '🎩';
        const bob = Math.sin(g.t * 3 + i) * 5;
        api.emoji(ctx, hat, hd.tip.x, hd.tip.y - 66 + bob, 92, { rot: Math.sin(g.t * 2 + i) * 0.1, shadow: true });
      });
    }

    for (const hd of api.hands) {
      api.cursor(ctx, hd.tip.x, hd.tip.y, g.effect === 'colors' ? '#39b6ff' : '#c084fc');
    }

    if (!api.hands.length) {
      ctx.globalAlpha = 0.55;
      api.emoji(ctx, '🖐️', w / 2, h * 0.5, 96);
      ctx.globalAlpha = 1;
    }
  },

  cleanup() {
    g.hats.clear();
  },

  result(score, api) {
    const looks = (g.looks || 0);
    return {
      stars: looks >= 6 ? 3 : looks >= 3 ? 2 : 1,
      title: 'كانت مراية سحرية!',
      coinBase: looks,
      big: '',
      unit: 'شوفت نفسك ' + looks + ' مرة',
      lines: [{ label: 'مرات', value: String(looks) }]
    };
  }
};
