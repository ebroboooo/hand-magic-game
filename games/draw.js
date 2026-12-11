import { sparkle, TAU } from '../core.js';

const COLORS = ['#ffd23f', '#ff4d8d', '#39e0b0', '#39b6ff', '#c084fc'];
const DURATION = 60;
const DWELL = 0.8;

const g = {
  strokes: [],
  color: COLORS[0],
  dwellId: null,
  dwellT: 0,
  last: null
};

function toolbarTop(api) {
  return api.h - 158;
}

function pickColor(api, c) {
  g.color = c;
  g.dwellId = null;
  g.dwellT = 0;
  api.boop(520);
  api.setTools(tools(api));
}

function clear(api) {
  g.strokes.length = 0;
  g.dwellId = null;
  g.dwellT = 0;
  api.pop(300);
  api.setTools(tools(api));
}

function tools(api) {
  const list = COLORS.map((c) => ({
    id: 'col-' + c,
    color: c,
    label: 'لون',
    active: g.color === c,
    onTap: () => pickColor(api, c)
  }));
  list.push({ id: 'clear', emoji: '🗑️', label: 'مسح', onTap: () => clear(api) });
  return list;
}

export default {
  id: 'draw',
  name: 'ارسم في الهوا',
  emoji: '🖌️',
  color: '#c084fc',
  needs: 'hand',
  duration: DURATION,
  scored: false,
  hint: 'حرّك صبعك في الهوا وارسم',
  tools: (api) => tools(api),

  init(api) {
    g.strokes.length = 0;
    g.color = COLORS[0];
    g.dwellId = null;
    g.dwellT = 0;
    g.last = null;
  },

  update(dt, api) {
    const hand = api.hand;
    const top = toolbarTop(api);
    if (!hand) {
      g.last = null;
      g.dwellId = null;
      g.dwellT = 0;
      return;
    }
    const tool = api.toolAt(hand.x, hand.y);
    if (tool) {
      g.last = null;
      if (g.dwellId !== tool.id) {
        g.dwellId = tool.id;
        g.dwellT = 0;
      }
      g.dwellT += dt;
      if (g.dwellT >= DWELL) {
        g.dwellId = null;
        g.dwellT = 0;
        api.tapTool(tool.id);
      }
      return;
    }
    g.dwellId = null;
    g.dwellT = 0;

    if (hand.y > top) { g.last = null; return; }

    const cur = g.strokes[g.strokes.length - 1];
    if (!cur || !g.last) {
      g.strokes.push({ color: g.color, pts: [{ x: hand.x, y: hand.y }] });
    } else {
      const lastPt = cur.pts[cur.pts.length - 1];
      if (Math.hypot(hand.x - lastPt.x, hand.y - lastPt.y) > 2) {
        cur.pts.push({ x: hand.x, y: hand.y });
        if (cur.pts.length > 900) cur.pts.shift();
      }
    }
    g.last = { x: hand.x, y: hand.y };
    if (Math.random() < 0.35) sparkle(hand.x, hand.y, { count: 1, color: g.color });
  },

  draw(ctx, api) {
    const w = api.w;
    const h = api.h;
    ctx.fillStyle = 'rgba(23,11,51,.32)';
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of g.strokes) {
      if (s.pts.length < 2) {
        if (s.pts.length === 1) {
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(s.pts[0].x, s.pts[0].y, 7, 0, TAU);
          ctx.fill();
        }
        continue;
      }
      ctx.strokeStyle = s.color;
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 22;
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.moveTo(s.pts[0].x, s.pts[0].y);
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x, s.pts[i].y);
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(s.pts[0].x, s.pts[0].y);
      for (let i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x, s.pts[i].y);
      ctx.stroke();
    }
    ctx.restore();

    // hint strip above the palette
    ctx.fillStyle = 'rgba(23,11,51,.42)';
    ctx.fillRect(0, h - 158, w, 158);

    if (api.hand) {
      api.cursor(ctx, api.hand.x, api.hand.y, g.color);
      if (g.dwellId && g.dwellT > 0.05) {
        const t = api.toolAt(api.hand.x, api.hand.y);
        if (t) api.ring(ctx, t.x, t.y, t.r + 8, g.dwellT / DWELL, '#ffd23f', 7);
      }
    }
  },

  cleanup() {
    g.strokes.length = 0;
  },

  result() {
    return {
      stars: 0,
      emoji: '🎨',
      title: 'رسمة حلوة!',
      big: '',
      unit: 'الصور بتتمسح لوحدها لما تقفل'
    };
  }
};
