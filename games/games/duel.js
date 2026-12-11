import { burst, sparkle, clamp, rand, TAU } from '../core.js';

// Two players on one screen. Each side of the screen is a lane; a player owns a
// lane by where their hips are. Rockets fall on a lane and must be jumped, the
// X must be ducked. A clean dodge scores a point, a hit costs one, first to 10.

const DURATION = 90;
const TARGET = 10;
const GRACE_MS = 140;
const HIT_LINE = 0.84;
const EXIT = 0.32;
const LANE_X = [0.27, 0.73];
const NAMES = ['اللاعب ١', 'اللاعب ٢'];
const COLORS = ['#39e0b0', '#39b6ff'];

const g = {
  hazards: [],
  scores: [0, 0],
  history: [[], []],
  nextAt: 0,
  flash: [0, 0],
  flashOk: [true, true],
  winner: -1,
  phase: 'play',
  doneAt: 0,
  lanes: [null, null],
  seen: [false, false],
  hint: '',
  hintAt: 0,
  drawn: false,
  knobs: { approach: 1.8, gap: 0.6, speed: 1 }
};

function knobs(api) {
  return (api.diff && api.diff.duel) || { approach: 1.8, gap: 0.6, speed: 1 };
}

function needFor(type) {
  return type === 'rocket' ? 'jump' : 'duck';
}

function remember(lane, now, action) {
  const h = g.history[lane];
  h.push({ t: now, action });
  const cutoff = now - 1500;
  while (h.length && h[0].t < cutoff) h.shift();
}

function heldAround(lane, need, from, to) {
  for (const e of g.history[lane]) {
    if (e.t >= from && e.t <= to && e.action === need) return true;
  }
  return false;
}

function spawn(api) {
  const k = knobs(api);
  const lane = Math.random() < 0.5 ? 0 : 1;
  const type = Math.random() < 0.55 ? 'rocket' : 'x';
  const progress = Math.min(1, (api.elapsed || 0) / 60);
  g.hazards.push({
    lane,
    type,
    t: 0,
    speed: (1 + progress * 0.5) * (k.speed || 1),
    resolved: false,
    dodged: false,
    arriveAt: 0,
    resolveAt: 0,
    x: api.w * LANE_X[lane],
    y: -api.h * 0.2,
    size: 0
  });
  g.nextAt = api.now + (k.gap || 0.6) * 1000 * (1 - 0.25 * progress);
}

function place(hz, api) {
  const w = api.w;
  const h = api.h;
  const a = Math.min(1, hz.t);
  const e = clamp((hz.t - 1) / EXIT, 0, 1);
  const y0 = -0.2 * h;
  const y1 = HIT_LINE * h;
  const y2 = 1.14 * h;
  const y = a < 1 ? y0 + (y1 - y0) * a : y1 + (y2 - y1) * e;
  const base = Math.max(46, h * 0.07);
  return { x: w * LANE_X[hz.lane], y, size: base + base * 0.5 * a };
}

// who owns which lane, from where each player's hips are
function assignLanes(api) {
  const poses = (api.poses || []).filter((p) => p && p.visible && p.hip);
  const mid = api.w / 2;
  const side = [[], []];
  for (const p of poses) side[p.hip.x < mid ? 0 : 1].push(p);
  const lanes = [null, null];
  for (let l = 0; l < 2; l++) {
    if (side[l].length === 1) lanes[l] = side[l][0];
    else if (side[l].length > 1) {
      const cx = api.w * LANE_X[l];
      side[l].sort((a, b) => Math.abs(a.hip.x - cx) - Math.abs(b.hip.x - cx));
      lanes[l] = side[l][0];
      note(api, 'كل لاعب في ناحية: واحد يمين وواحد شمال');
    }
  }
  g.lanes = lanes;
  g.seen = [!!lanes[0], !!lanes[1]];
  if (!poses.length) note(api, 'قفوا قدام الكاميرا عشان نشوفكم');
  else if (poses.length === 1) note(api, 'محتاجين لاعب تاني في الناحية التانية');
  return lanes;
}

function note(api, text) {
  if (api.now - g.hintAt < 2500) return;
  g.hint = text;
  g.hintAt = api.now;
}

function drawPlayerDot(ctx, api, lane) {
  const pose = g.lanes[lane];
  if (!pose || !pose.shoulder) return;
  ctx.save();
  ctx.globalAlpha = 0.32;
  ctx.fillStyle = COLORS[lane];
  ctx.shadowColor = COLORS[lane];
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(pose.shoulder.x, pose.shoulder.y, 7, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export default {
  id: 'duel',
  name: 'تحدي الاتنين',
  emoji: '🚀',
  color: '#39b6ff',
  needs: 'pose',
  duration: DURATION,
  scored: false,
  hint: 'لاعبين على الشاشة: واحد يمين وواحد شمال',
  instruction: 'لاعبين على شاشة واحدة: انط فوق الصاروخ واتخبى من الإكس. أول واحد يوصل ١٠ يكسب',

  init(api) {
    g.hazards = [];
    g.scores = [0, 0];
    g.history = [[], []];
    g.nextAt = 0;
    g.flash = [0, 0];
    g.winner = -1;
    g.phase = 'play';
    g.doneAt = 0;
    g.lanes = [null, null];
    g.hint = '';
    g.hintAt = 0;
    g.drawn = false;
    g.knobs = knobs(api);
  },

  debug() {
    return {
      phase: g.phase,
      scores: g.scores.slice(),
      winner: g.winner,
      hazards: g.hazards.length,
      live: g.hazards.map((h) => ({ lane: h.lane, type: h.type, t: Math.round(h.t * 100) / 100, resolved: h.resolved })),
      owners: [!!g.lanes[0], !!g.lanes[1]],
      hint: g.hint,
      knobs: g.knobs
    };
  },

  update(dt, api) {
    if (g.flash[0] > 0) g.flash[0] = Math.max(0, g.flash[0] - dt * 1.8);
    if (g.flash[1] > 0) g.flash[1] = Math.max(0, g.flash[1] - dt * 1.8);

    g.knobs = knobs(api);
    const lanes = assignLanes(api);
    for (let l = 0; l < 2; l++) remember(l, api.now, lanes[l] ? lanes[l].action : 'stand');

    if (g.phase === 'win') {
      if (!g.doneAt) g.doneAt = api.now;
      if (api.now - g.doneAt > 2200) { g.doneAt = 0; api.end(); }
      return;
    }

    if (!g.hazards.length || api.now >= g.nextAt) {
      if (api.now >= g.nextAt) spawn(api);
    }

    for (let i = g.hazards.length - 1; i >= 0; i--) {
      const hz = g.hazards[i];
      hz.t += (dt / (knobs(api).approach || 1.8)) * hz.speed;
      const p = place(hz, api);
      hz.x = p.x;
      hz.y = p.y;
      hz.size = p.size;

      if (!hz.arriveAt && hz.t >= 1) {
        hz.arriveAt = api.now;
        hz.resolveAt = api.now + GRACE_MS;
      }
      if (hz.arriveAt && !hz.resolved && api.now >= hz.resolveAt) {
        hz.resolved = true;
        const owner = g.lanes[hz.lane];
        const need = needFor(hz.type);
        if (!owner) {
          // nobody is standing in that lane: nothing to judge, nothing lost
          hz.dodged = true;
        } else if (heldAround(hz.lane, need, hz.arriveAt - 60, hz.arriveAt + GRACE_MS)) {
          hz.dodged = true;
          g.scores[hz.lane] += 1;
          g.flash[hz.lane] = 1;
          g.flashOk[hz.lane] = true;
          sparkle(hz.x, hz.y, { count: 10 });
          api.tone(600 + g.scores[hz.lane] * 18, 0.12, 'triangle', 0.2, 1.4);
          if (g.scores[hz.lane] >= TARGET && g.winner < 0) {
            g.winner = hz.lane;
            g.phase = 'win';
            burst(api.w * LANE_X[hz.lane], api.h * 0.5, { count: 30, power: 1.4 });
            api.success();
          }
        } else {
          g.scores[hz.lane] = Math.max(0, g.scores[hz.lane] - 1);
          g.flash[hz.lane] = 1;
          g.flashOk[hz.lane] = false;
          api.fail();
        }
      }
      if (hz.t >= 1 + EXIT) g.hazards.splice(i, 1);
    }
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;

    const vig = ctx.createLinearGradient(0, 0, 0, h);
    vig.addColorStop(0, 'rgba(23,11,51,.68)');
    vig.addColorStop(1, 'rgba(23,11,51,.82)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);

    // lane divider
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.18)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 12]);
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.12);
    ctx.lineTo(w / 2, h * HIT_LINE);
    ctx.stroke();
    ctx.restore();

    // ground
    const gy = h * HIT_LINE;
    ctx.fillStyle = 'rgba(255,159,69,.22)';
    ctx.fillRect(0, gy, w, h - gy);

    // hazards
    for (const hz of g.hazards) {
      const p = clamp(hz.t, 0, 1);
      const glyph = hz.type === 'rocket' ? '🚀' : '❌';
      ctx.save();
      ctx.strokeStyle = `rgba(255,255,255,${0.18 + p * 0.45})`;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(hz.x, hz.y, hz.size * 0.6, -Math.PI / 2, -Math.PI / 2 + TAU * p);
      ctx.stroke();
      ctx.restore();
      api.emoji(ctx, glyph, hz.x, hz.y, hz.size, {
        rot: hz.type === 'rocket' ? 0.35 : 0,
        glow: p > 0.8 ? 'rgba(255,77,141,.9)' : null,
        blur: 22
      });
      if (p > 0.4) {
        ctx.globalAlpha = clamp((p - 0.4) / 0.2, 0, 1) * 0.9;
        api.emoji(ctx, hz.type === 'rocket' ? '⬆️' : '⬇️', hz.x, hz.y - hz.size * 1.05, 50);
        ctx.globalAlpha = 1;
      }
    }

    // scores + lane labels
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let l = 0; l < 2; l++) {
      const cx = w * LANE_X[l];
      ctx.fillStyle = 'rgba(23,11,51,.8)';
      api.roundRect(ctx, cx - 62, h * 0.045, 124, 62, 22);
      ctx.fill();
      ctx.strokeStyle = COLORS[l];
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = COLORS[l];
      ctx.font = '900 30px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      ctx.fillText(String(g.scores[l]), cx, h * 0.045 + 34);
      ctx.font = '800 13px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      ctx.fillStyle = 'rgba(255,248,236,.85)';
      ctx.fillText(NAMES[l], cx, h * 0.045 - 8 + 4);
      if (!g.seen[l]) {
        ctx.fillStyle = 'rgba(255,210,63,.9)';
        ctx.font = '800 12px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
        ctx.fillText('محتاجين لاعب هنا', cx, h * 0.045 + 74);
      }
    }
    ctx.restore();

    drawPlayerDot(ctx, api, 0);
    drawPlayerDot(ctx, api, 1);

    // first to 10
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,248,236,.7)';
    ctx.font = '800 13px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
    ctx.fillText('أول واحد يوصل ١٠', w / 2, h * 0.045 + 4);
    ctx.restore();

    if (g.hint && api.now - g.hintAt < 2600) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 18px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      const tw = ctx.measureText(g.hint).width;
      ctx.fillStyle = 'rgba(23,11,51,.86)';
      api.roundRect(ctx, w / 2 - (tw + 36) / 2, h * 0.72 - 22, tw + 36, 44, 22);
      ctx.fill();
      ctx.fillStyle = '#fff8ec';
      ctx.fillText(g.hint, w / 2, h * 0.72 + 1);
      ctx.restore();
    }

    if (g.phase === 'win' && g.winner >= 0) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(23,11,51,.86)';
      api.roundRect(ctx, w * 0.1, h * 0.4, w * 0.8, h * 0.16, 26);
      ctx.fill();
      ctx.strokeStyle = COLORS[g.winner];
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = COLORS[g.winner];
      ctx.font = '900 30px "SF Arabic","Geeza Pro","Noto Naskh Arabic",Tahoma,sans-serif';
      ctx.fillText(NAMES[g.winner] + ' كسب!', w / 2, h * 0.48);
      ctx.restore();
    }

    for (let l = 0; l < 2; l++) {
      if (g.flash[l] > 0) {
        ctx.fillStyle = g.flashOk[l] ? `rgba(57,224,176,${g.flash[l] * 0.22})` : `rgba(255,77,141,${g.flash[l] * 0.3})`;
        ctx.fillRect(l === 0 ? 0 : w / 2, 0, w / 2, h);
      }
    }
  },

  cleanup() {
    g.hazards = [];
    g.history = [[], []];
  },

  result(score, api) {
    const a = g.scores[0];
    const b = g.scores[1];
    const win = g.winner >= 0 ? g.winner : (a === b ? -1 : (a > b ? 0 : 1));
    return {
      stars: 3,
      title: win < 0 ? 'تعادل!' : NAMES[win] + ' كسب!',
      big: a + ' - ' + b,
      unit: 'النتيجة'
    };
  }
};
