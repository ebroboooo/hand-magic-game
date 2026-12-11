import { burst, pick, rand, clamp, TAU } from '../core.js';

const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const THINGS = ['🍎', '🍓', '🐤', '🐟', '🌸', '🚗', '⭐', '🍪'];
const DURATION = 60;
const DWELL = 0.85;

const g = {
  round: 0,
  mode: 'ask',      // ask | right | wrong
  modeUntil: 0,
  count: 3,
  things: [],
  choices: [],
  emoji: '🍎',
  dwellId: null,
  dwellT: 0,
  correct: 0,
  answered: false
};

function layout(api) {
  const w = api.w;
  const h = api.h;
  const n = g.count;
  const span = Math.min(w * 0.82, n * 74);
  const gap = n > 1 ? span / (n - 1) : 0;
  const startX = w / 2 - span / 2;
  g.things = [];
  for (let i = 0; i < n; i++) {
    g.things.push({
      x: n === 1 ? w / 2 : startX + gap * i,
      y: h * 0.4 + Math.sin(i * 1.7) * 10,
      size: clamp(span / n * 0.95, 40, 66),
      rot: rand(-0.12, 0.12)
    });
  }
  const xs = [0.19, 0.5, 0.81];
  const r = Math.min(46, w * 0.125);
  g.choices.forEach((c, i) => {
    c.x = w * xs[i];
    c.y = h * 0.73;
    c.r = r;
  });
}

// the level numbers, read wherever they are needed: this used to live inside
// newRound and threw a ReferenceError from update and draw
function lvOf(api) {
  return (api.diff && api.diff.count) || { max: 4, dwell: 1 };
}

function newRound(api) {
  g.round++;
  g.mode = 'ask';
  g.answered = false;
  g.dwellId = null;
  g.dwellT = 0;
  g.emoji = pick(THINGS);
  const lv = lvOf(api);
  const maxN = Math.min(lv.max || 4, api.elapsed < 18 ? 4 : 5);
  g.count = 1 + ((Math.random() * maxN) | 0);
  const correct = g.count;
  const set = new Set([correct]);
  const pool = [1, 2, 3, 4, 5].filter((n) => n !== correct);
  while (set.size < 3 && pool.length) {
    set.add(pool.splice((Math.random() * pool.length) | 0, 1)[0]);
  }
  const nums = Array.from(set).sort(() => Math.random() - 0.5);
  g.choices = nums.map((num, i) => ({ id: 'c' + i, num, x: 0, y: 0, r: 46 }));
  layout(api);
}

function answer(api, choice) {
  if (g.answered || g.mode !== 'ask') return;
  g.answered = true;
  if (choice.num === g.count) {
    g.mode = 'right';
    g.correct++;
    api.add(3);
    api.success();
    for (const t of g.things) burst(t.x, t.y, { emoji: null, count: 8, power: 0.9 });
    burst(choice.x, choice.y, { count: 16, power: 1.2 });
  } else {
    g.mode = 'wrong';
    api.fail();
  }
  g.modeUntil = api.now + 1250;
}

export default {
  id: 'count',
  name: 'عدّ واختار',
  emoji: '🔢',
  color: '#39b6ff',
  needs: 'hand',
  duration: DURATION,
  hint: 'عدّ الحاجات وحدد الرقم الصح بإيدك',

  init(api) {
    g.round = 0;
    g.correct = 0;
    newRound(api);
  },

  layout,

  debug() {
    return { count: g.count, mode: g.mode, choices: g.choices.map((c) => ({ id: c.id, num: c.num, x: c.x, y: c.y, r: c.r })) };
  },

  update(dt, api) {
    if (g.mode !== 'ask') {
      if (api.now > g.modeUntil) newRound(api);
      return;
    }
    const hand = api.hand;
    let over = null;
    if (hand) {
      for (const c of g.choices) {
        if (Math.hypot(hand.x - c.x, hand.y - c.y) <= c.r + 14) { over = c; break; }
      }
    }
    if (!over) {
      g.dwellId = null;
      g.dwellT = 0;
      return;
    }
    if (g.dwellId !== over.id) {
      g.dwellId = over.id;
      g.dwellT = 0;
    }
    g.dwellT += dt;
    if (g.dwellT >= DWELL * ((lvOf(api).dwell) || 1)) answer(api, over);
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    const vig = ctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(23,11,51,.78)');
    vig.addColorStop(0.45, 'rgba(23,11,51,.38)');
    vig.addColorStop(1, 'rgba(23,11,51,.82)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    for (const t of g.things) {
      api.emoji(ctx, g.emoji, t.x, t.y, t.size, { rot: t.rot });
    }

    for (const c of g.choices) {
      const isRight = c.num === g.count;
      const showRight = g.mode !== 'ask' && isRight;
      ctx.save();
      const grd = ctx.createRadialGradient(c.x, c.y - c.r * 0.4, c.r * 0.2, c.x, c.y, c.r * 1.25);
      if (showRight) {
        grd.addColorStop(0, 'rgba(57,224,176,.98)');
        grd.addColorStop(1, 'rgba(20,120,95,.92)');
      } else {
        grd.addColorStop(0, 'rgba(255,255,255,.28)');
        grd.addColorStop(1, 'rgba(23,11,51,.72)');
      }
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.r, 0, TAU);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = showRight ? '#fff' : 'rgba(255,255,255,.5)';
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.shadowColor = 'rgba(0,0,0,.5)';
      ctx.shadowBlur = 8;
      ctx.font = `900 ${c.r * 1.75}px "Noto Naskh Arabic","SF Arabic","Geeza Pro",Tahoma,serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(AR[c.num], c.x, c.y + c.r * 0.1);
      ctx.shadowBlur = 0;
      ctx.restore();

      if (g.dwellId === c.id && g.mode === 'ask') {
        api.ring(ctx, c.x, c.y, c.r + 12, g.dwellT / (DWELL * ((lvOf(api).dwell) || 1)), '#ffd23f', 9);
      }
    }

    if (g.mode !== 'ask') {
      const a = clamp((g.modeUntil - api.now) / 1250, 0, 1);
      ctx.globalAlpha = 0.9 * a;
      api.emoji(ctx, g.mode === 'right' ? '🎉' : '🙂', w / 2, h * 0.57, 76);
      ctx.globalAlpha = 1;
    }

    if (api.hand) api.cursor(ctx, api.hand.x, api.hand.y, '#39b6ff');
  },

  cleanup() {
    g.things = [];
    g.choices = [];
  },

  result(score) {
    const right = Math.round(score / 3);
    const stars = right >= 6 ? 3 : right >= 3 ? 2 : 1;
    return {
      stars,
      title: stars === 3 ? 'عدّ زي الفل!' : stars === 2 ? 'حلو أوي!' : 'لعب حلو!',
      big: String(right),
      unit: 'عدّة صح'
    };
  }
};
