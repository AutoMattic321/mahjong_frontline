/* 雀阵前线 · 程序化美术模块
 * 纯 Canvas 2D 矢量绘制：麻将牌面 / 敌人 / 图标 / 阵门 / 棋盘格。
 * 无外部资源（图片、字体文件、网络），经典 script，挂在 MJF.Sprites。
 *
 * 所有公开函数：入参坐标做有限数校验；内部 save/restore，不污染调用方状态；
 * 未知 code / name / typeId 只画占位图形，不抛异常。
 */
(function (root) {
  'use strict';

  const MJF = (root.MJF = root.MJF || {});
  const TAU = Math.PI * 2;

  /* ============================================================
   * 全局调色板（美术唯一色源，尽量只用这里的颜色）
   * ============================================================ */
  const PALETTE = {
    ink: '#14110e',
    panel: '#241d17',
    border: '#4a3c2c',
    inkLine: '#1a1410',
    ivory: '#f2e7d2',
    dim: '#a89680',
    gold: '#d8ab4e',
    goldDark: '#8a6a26',
    jade: '#59b894',
    jadeDark: '#2f6b55',
    crimson: '#c9503c',
    crimsonDark: '#7d2a20',
    blue: '#5b8cb8',
    blueDark: '#31536e',
    purple: '#8b6ba8',
    ghost: '#a9c4d4',
    tileFace: '#f6efe0',
    tileEdge: '#d8c9ac',
    tileSide: '#b5a184',
    pathTint: '#3a2f24'
  }

  /* ============================================================
   * 真实麻将牌素材（公有领域 CC0）
   * 来源：github.com/FluffyStuff/riichi-mahjong-tiles
   * 600x800 PNG，按 code 索引；未加载成功时全部回退到程序化绘制
   * ============================================================ */
  const TILE_IMG = {};
  const TILE_IMG_STATE = { tried: false, loaded: 0, total: 0 };

  // 预渲染缓存：加载完成后把每张牌画进离屏 canvas，之后直接用 canvas 当源。
  // 好处：drawImage 不再有「加载边界」的不确定性，也避免每帧重复解码。
  const TILE_CANVAS = {};
  const TILE_PRERENDER = { done: false, w: 300, h: 400 };

  function prerenderTiles() {
    if (TILE_PRERENDER.done) return;
    const doc = root.document;
    if (!doc || typeof doc.createElement !== 'function') return;
    let ready = 0;
    let total = 0;
    for (const k of Object.keys(TILE_IMG)) {
      total++;
      const img = TILE_IMG[k];
      if (img && img.complete && img.naturalWidth > 0) ready++;
    }
    if (ready < total || total === 0) return; // 还没全部就绪

    for (const k of Object.keys(TILE_IMG)) {
      const img = TILE_IMG[k];
      if (!img) continue;
      try {
        const cv = doc.createElement('canvas');
        cv.width = TILE_PRERENDER.w;
        cv.height = TILE_PRERENDER.h;
        const c2 = cv.getContext('2d');
        c2.drawImage(img, 0, 0, TILE_PRERENDER.w, TILE_PRERENDER.h);
        TILE_CANVAS[k] = cv;
      } catch (e) {
        /* 单张失败就跳过，回退到程序化绘制 */
      }
    }
    TILE_PRERENDER.done = true;
  }

  // 幂等：第一次调用时创建并开始加载全部牌图
  function ensureTilesLoaded() {
    if (TILE_IMG_STATE.tried) {
      // 已开始加载：每次调用都试着推进预渲染
      if (!TILE_PRERENDER.done) prerenderTiles();
      return;
    }
      TILE_IMG_STATE.tried = true;
      TILE_IMG_STATE.allReady = false;
      const codes = [];
      for (const su of ['m', 'p', 's']) for (let n = 1; n <= 9; n++) codes.push(su + n);
      for (let n = 1; n <= 7; n++) codes.push('z' + n);
      codes.push('back', 'face');
      TILE_IMG_STATE.total = codes.length;
      const doc = root.document;
      if (doc && typeof doc.createElement === 'function') {
        for (const c of codes) {
          const img = doc.createElement('img');
          img.onload = () => {
            TILE_IMG_STATE.loaded++;
            // 全部就绪后标记，供上层决定是否重绘
            if (TILE_IMG_STATE.loaded >= TILE_IMG_STATE.total) {
              TILE_IMG_STATE.allReady = true;
              prerenderTiles();
            }
          };
          img.onerror = () => {
            TILE_IMG[c] = null;
          };
          // 单文件版会把素材内联成 window.MJF_TILE_DATA，优先用内联数据，
          // 否则走相对路径（开发目录直接打开 index.html 时）
          const inline = root.MJF_TILE_DATA;
          img.src = inline && inline[c] ? inline[c] : 'assets/tiles/' + c + '.png';
          TILE_IMG[c] = img;
        }
      }
  }

  // 取可用的牌面（优先预渲染 canvas，其次原图）
  function tileImage(code) {
    ensureTilesLoaded();
    const cv = TILE_CANVAS[code];
    if (cv) return cv;
    const img = TILE_IMG[code];
    if (!img) return null;
    if (!img.complete || img.naturalWidth <= 0) return null;
    return img;
  }

  // 是否所有素材都已就绪（用于决定能否安全用图片绘制）
  function allTilesReady() {
    ensureTilesLoaded();
    for (const k of Object.keys(TILE_IMG)) {
      const img = TILE_IMG[k];
      if (img && img.complete && img.naturalWidth > 0) continue;
      return false;
    }
    return true;
  }

  // 素材加载状态（供调试与 UI 判断用）
  function tileLoadState() {
    ensureTilesLoaded();
    return {
      tried: TILE_IMG_STATE.tried,
      loaded: TILE_IMG_STATE.loaded,
      total: TILE_IMG_STATE.total,
      allReady: !!TILE_IMG_STATE.allReady,
    };
  }

  const ENEMY_IDS = [
    'paper', 'rat', 'turtle', 'split', 'mini',
    'jammer', 'mirage', 'shuffle', 'breaker', 'thirteen'
  ];

  /* ============================================================
   * 基础工具：数值、颜色、路径
   * ============================================================ */

  // 有限数守卫：NaN / Infinity / 非 number 一律回落默认值
  function fin(v, d) {
    return typeof v === 'number' && v === v && v !== Infinity && v !== -Infinity ? v : d;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function cl01(v) {
    const n = fin(v, 0);
    return n < 0 ? 0 : n > 1 ? 1 : n;
  }

  // 取 0..1 参数，undefined/null 用默认值
  function param01(v, d) {
    if (v === undefined || v === null) return d;
    return cl01(v);
  }

  // 颜色向白色混合（受击白闪）。按 0.1 档缓存，避免每帧大量字符串拼接。
  let _mixCache = Object.create(null);
  let _mixCount = 0;
  function lighten(hex, f) {
    if (f <= 0.02) return hex;
    if (typeof hex !== 'string' || (hex.length !== 7 && hex.length !== 4) || hex.charAt(0) !== '#') return hex;
    const step = Math.round(cl01(f) * 10) / 10;
    const key = hex + '@' + step;
    const hit = _mixCache[key];
    if (hit !== undefined) return hit;
    let r, g, b;
    if (hex.length === 7) {
      r = parseInt(hex.slice(1, 3), 16);
      g = parseInt(hex.slice(3, 5), 16);
      b = parseInt(hex.slice(5, 7), 16);
    } else {
      r = parseInt(hex.charAt(1) + hex.charAt(1), 16);
      g = parseInt(hex.charAt(2) + hex.charAt(2), 16);
      b = parseInt(hex.charAt(3) + hex.charAt(3), 16);
    }
    if (r !== r || g !== g || b !== b) return hex;
    const out = 'rgb(' + Math.round(r + (255 - r) * step) + ',' +
      Math.round(g + (255 - g) * step) + ',' + Math.round(b + (255 - b) * step) + ')';
    if (_mixCount > 400) {
      _mixCache = Object.create(null);
      _mixCount = 0;
    }
    _mixCache[key] = out;
    _mixCount++;
    return out;
  }

  // 受击白闪取色：fl=0 原色，fl=1 纯白
  function fc(hex, fl) {
    return fl > 0.02 ? lighten(hex, fl) : hex;
  }

  // 圆角矩形路径（不 beginPath 之外的状态改动）
  function rrect(ctx, x, y, w, h, r) {
    if (!(w > 0) || !(h > 0)) return false;
    const lim = Math.min(w, h) * 0.5;
    let rad = fin(r, 0);
    if (rad < 0) rad = 0;
    if (rad > lim) rad = lim;
    ctx.beginPath();
    if (rad < 0.6) {
      ctx.rect(x, y, w, h);
      return true;
    }
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.arcTo(x + w, y, x + w, y + rad, rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
    ctx.lineTo(x + rad, y + h);
    ctx.arcTo(x, y + h, x, y + h - rad, rad);
    ctx.lineTo(x, y + rad);
    ctx.arcTo(x, y, x + rad, y, rad);
    ctx.closePath();
    return true;
  }

  function circlePath(ctx, cx, cy, r) {
    if (!(r > 0)) return false;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    return true;
  }

  function ellipsePath(ctx, cx, cy, rx, ry, rot) {
    if (!(rx > 0) || !(ry > 0)) return false;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, fin(rot, 0), 0, TAU);
    return true;
  }

  // 三角形箭头（用于方向提示、图标箭头）
  function arrowHead(ctx, x, y, dx, dy, s, color) {
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const ux = dx / len, uy = dy / len;
    ctx.beginPath();
    ctx.moveTo(x + ux * s, y + uy * s);
    ctx.lineTo(x - uy * s * 0.72, y + ux * s * 0.72);
    ctx.lineTo(x + uy * s * 0.72, y - ux * s * 0.72);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  /* ============================================================
   * 麻将牌：牌码解析 / 布局表
   * ============================================================ */

  const NUM_CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONOR_CH = ['', '東', '南', '西', '北', '中', '發', '白'];
  const FLOWER_CH = ['', '春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

  // 'm1'..'m9' / 'p1'..'p9' / 's1'..'s9' / 'z1'..'z7' / 'f1'..'f8'
  function parseTileCode(code) {
    if (typeof code !== 'string' || code.length < 2) return null;
    const s = code.charAt(0).toLowerCase();
    const n = parseInt(code.slice(1), 10);
    if (!isFinite(n) || n < 1) return null;
    if (s === 'm' || s === 'p' || s === 's') return n <= 9 ? { s: s, n: n } : null;
    if (s === 'z') return n <= 7 ? { s: s, n: n } : null;
    if (s === 'f') return n <= 8 ? { s: s, n: n } : null;
    return null;
  }

  /* ============================================================
   * 麻将牌 · 牌体（立体）+ 真实牌面
   * 牌面坐标系：drawTileFace 收到的是「面中心为原点」的 ctx，
   * fw/fh 是牌面（不含右下厚度）的宽高，lvl 为细节档位 1/2/3。
   * ============================================================ */

  // 牌面油墨（尽量贴近真牌印色）
  const TILE_INK = '#1b1409';       // 印章深墨
  const HONOR_BLUE = '#1c3554';     // 东南西北：深靛
  const HONOR_RED = '#a8291b';      // 中：朱红
  const HONOR_GREEN = '#175a3c';    // 發：墨绿
  const PLATE_WHITE = '#fbf5e7';    // 筒心白
  const BAMBOO = '#3f9c66';         // 竹青
  const BAMBOO_L = '#86cfa1';       // 竹节高光
  const BAMBOO_D = '#1c6242';       // 竹端深绿
  // 字体链：KaiTi 在 Windows 上真实存在（已验证），Kaiti SC 会回退到 sans-serif，
  // 所以楷体优先、宋体兜底，绝不把 sans-serif 放进链里。
  const KAI_FONT = '"KaiTi","STKaiti","SimSun","Songti SC",serif';

  // 筒子配色：[主色, 暗色]，0 蓝 / 1 红 / 2 绿
  const PIP_COLS = [
    ['#2f6f9e', '#1b4767'],
    ['#b5382c', '#7a1d15'],
    ['#2f8a5e', '#175a3c']
  ];

  // 筒子点位：[u, v, r, 色号]；u/v 为 0..1 面内坐标，r 占短边比例
  const PIN_LAYOUT = {
    2: [0.5, 0.275, 0.205, 1, 0.5, 0.725, 0.205, 2],
    3: [0.26, 0.245, 0.175, 0, 0.5, 0.5, 0.175, 1, 0.74, 0.755, 0.175, 0],
    4: [0.29, 0.285, 0.19, 0, 0.71, 0.285, 0.19, 0,
        0.29, 0.715, 0.19, 0, 0.71, 0.715, 0.19, 0],
    5: [0.235, 0.235, 0.152, 0, 0.765, 0.235, 0.152, 0, 0.5, 0.5, 0.172, 1,
        0.235, 0.765, 0.152, 0, 0.765, 0.765, 0.152, 0],
    6: [0.30, 0.18, 0.145, 2, 0.70, 0.18, 0.145, 2,
        0.30, 0.50, 0.145, 2, 0.70, 0.50, 0.145, 2,
        0.30, 0.82, 0.145, 2, 0.70, 0.82, 0.145, 2],
    7: [0.235, 0.135, 0.100, 1, 0.5, 0.30, 0.100, 1, 0.765, 0.135, 0.100, 1,
        0.31, 0.60, 0.100, 2, 0.69, 0.60, 0.100, 2,
        0.31, 0.855, 0.100, 2, 0.69, 0.855, 0.100, 2],
    8: [0.32, 0.135, 0.113, 0, 0.68, 0.135, 0.113, 0,
        0.32, 0.378, 0.113, 0, 0.68, 0.378, 0.113, 0,
        0.32, 0.622, 0.113, 0, 0.68, 0.622, 0.113, 0,
        0.32, 0.865, 0.113, 0, 0.68, 0.865, 0.113, 0],
    9: [0.208, 0.19, 0.106, 0, 0.5, 0.19, 0.106, 0, 0.792, 0.19, 0.106, 0,
        0.208, 0.50, 0.106, 1, 0.5, 0.50, 0.106, 1, 0.792, 0.50, 0.106, 1,
        0.208, 0.81, 0.106, 0, 0.5, 0.81, 0.106, 0, 0.792, 0.81, 0.106, 0]
  };

  // 条子竹棍：[u, v, len]，len 为棍长占面高比例
  const SOU_LAYOUT = {
    2: [0.5, 0.275, 0.40, 0.5, 0.725, 0.40],
    3: [0.5, 0.215, 0.34, 0.29, 0.735, 0.40, 0.71, 0.735, 0.40],
    4: [0.30, 0.275, 0.36, 0.70, 0.275, 0.36, 0.30, 0.725, 0.36, 0.70, 0.725, 0.36],
    5: [0.25, 0.245, 0.28, 0.75, 0.245, 0.28, 0.5, 0.5, 0.30,
        0.25, 0.755, 0.28, 0.75, 0.755, 0.28],
    6: [0.30, 0.175, 0.245, 0.70, 0.175, 0.245,
        0.30, 0.50, 0.245, 0.70, 0.50, 0.245,
        0.30, 0.825, 0.245, 0.70, 0.825, 0.245],
    7: [0.5, 0.115, 0.16,
        0.20, 0.40, 0.21, 0.50, 0.40, 0.21, 0.80, 0.40, 0.21,
        0.20, 0.74, 0.21, 0.50, 0.74, 0.21, 0.80, 0.74, 0.21],
    8: [0.33, 0.135, 0.20, 0.67, 0.135, 0.20,
        0.33, 0.375, 0.20, 0.67, 0.375, 0.20,
        0.33, 0.62, 0.20, 0.67, 0.62, 0.20,
        0.33, 0.865, 0.20, 0.67, 0.865, 0.20],
    9: [0.208, 0.19, 0.22, 0.5, 0.19, 0.22, 0.792, 0.19, 0.22,
        0.208, 0.50, 0.22, 0.5, 0.50, 0.22, 0.792, 0.50, 0.22,
        0.208, 0.81, 0.22, 0.5, 0.81, 0.22, 0.792, 0.81, 0.22]
  };

  /* ---------------- 印章式楷体字 ---------------- */
  // 楷体字形实测墨迹度量（em，锚点为 textBaseline:'middle'）。
  // w/h = 墨迹宽高占 em 比例；cy = 墨迹中心相对锚点偏移，用于光学居中。
  const GLYPH_M = {
    一: { w: 0.890, h: 0.165, cy: -0.013 },
    二: { w: 0.900, h: 0.555, cy: -0.003 },
    三: { w: 0.940, h: 0.665, cy: 0.003 },
    四: { w: 0.835, h: 0.645, cy: 0.007 },
    五: { w: 0.930, h: 0.710, cy: 0.005 },
    六: { w: 0.855, h: 0.705, cy: 0.007 },
    七: { w: 0.830, h: 0.725, cy: -0.028 },
    八: { w: 0.910, h: 0.590, cy: 0.005 },
    九: { w: 0.880, h: 0.765, cy: -0.028 },
    萬: { w: 0.765, h: 0.935, cy: -0.003 },
    万: { w: 0.850, h: 0.760, cy: 0.020 },
    東: { w: 0.865, h: 0.935, cy: 0.003 },
    南: { w: 0.770, h: 0.915, cy: 0.003 },
    西: { w: 0.810, h: 0.780, cy: 0.010 },
    北: { w: 0.870, h: 0.800, cy: -0.015 },
    中: { w: 0.695, h: 0.925, cy: 0.018 },
    發: { w: 0.925, h: 0.890, cy: -0.005 },
    白: { w: 0.670, h: 0.815, cy: -0.013 }
  };
  const GM_DEF = { w: 0.90, h: 0.90, cy: 0 };

  // 印章式楷体字。bold 用同色描边加粗笔画，近似真牌「印上去」的厚度；
  // optical=true 时按墨迹中心对齐（真正的视觉居中）。
  function sealText(ctx, ch, cx, cy, px, color, bold, optical) {
    const size = Math.max(1, Math.round(px));
    const m = GLYPH_M[ch] || GM_DEF;
    const ay = optical ? cy - m.cy * size : cy;
    ctx.font = '700 ' + size + 'px ' + KAI_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(ch, cx, ay);
    if (bold && size >= 18) {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(0.6, size * 0.045);
      ctx.lineJoin = 'round';
      ctx.strokeText(ch, cx, ay);
    }
  }

  // 统一 em 号排字（真牌上所有数字/字牌都是同一字号）：
  // 取整组里最高的字定字号，保证 一 不会被撑得比 九 还大；
  // 再逐个按墨迹中心光学居中。
  const DIGITS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONORS = ['東', '南', '西', '北', '中', '發', '白'];

  function groupSize(chars, maxW, maxH) {
    let maxHInk = 0, maxWInk = 0;
    for (let i = 0; i < chars.length; i++) {
      const m = GLYPH_M[chars[i]] || GM_DEF;
      if (m.h > maxHInk) maxHInk = m.h;
      if (m.w > maxWInk) maxWInk = m.w;
    }
    let size = maxH / (maxHInk || 0.9);
    const wLim = maxW / (maxWInk || 0.9);
    if (size > wLim) size = wLim;
    return size;
  }

  function groupText(ctx, ch, cx, cy, size, color, bold) {
    sealText(ctx, ch, cx, cy, size, color, bold, true);
  }

  /* ---------------- 牌面：万子 ---------------- */
  function faceMan(ctx, n, fw, fh, lvl) {
    const aw = fw * 0.84;
    const ah = fh * 0.88;
    const num = NUM_CN[n] || '?';
    if (lvl <= 1) {
      // 极小尺寸：数字 + 极小的「万」两层，保证「五万」不会和「五筒」混淆
      // （走的是手牌构成条 24x34 这种尺寸，以前只有数字）
      const sz = groupSize(DIGITS, aw * 1.00, ah * 0.56);
      groupText(ctx, num, 0, -ah * 0.17, sz, TILE_INK, false);
      const szW = groupSize(['万'], aw * 0.66, ah * 0.22);
      groupText(ctx, '万', 0, ah * 0.30, szW, TILE_INK, false);
      return;
    }
    if (lvl === 2) {
      // 中等：数字 + 小号「万」，两层重心合计居中
      const szN = groupSize(DIGITS, aw * 0.96, ah * 0.42);
      groupText(ctx, num, 0, -ah * 0.215, szN, TILE_INK, false);
      const szW = groupSize(['万'], aw * 0.80, ah * 0.30);
      groupText(ctx, '万', 0, ah * 0.275, szW, TILE_INK, false);
      return;
    }
    // 完整：上部「数字」占上部 45% 高度，下部「萬」略小
    const szN2 = groupSize(DIGITS, aw * 0.98, ah * 0.44);
    groupText(ctx, num, 0, -ah * 0.245, szN2, TILE_INK, true);
    const szW2 = groupSize(['萬'], aw * 0.86, ah * 0.36);
    groupText(ctx, '萬', 0, ah * 0.240, szW2, TILE_INK, true);
  }

  /* ---------------- 牌面：筒子 ---------------- */
  // 一个筒子：实心外圈 + 白心 + 内点（真实筒子的三层层次）。
  // 环宽 / 内点半径都有下限，低于下限就退成实心圆 —— 否则小尺寸下
  // 细环会被抗锯齿切碎成散点，看起来像脏点而不是点数。
  function drawPip(ctx, cx, cy, r, ci, lvl) {
    if (!(r > 0.35)) return;
    const col = PIP_COLS[ci][0];
    const dark = PIP_COLS[ci][1];
    const hole = r * 0.62;
    const ringW = r - hole;
    const dotR = hole * 0.46;
    const canRing = lvl >= 2 && r >= 3.4 && ringW >= 1.15;
    if (!canRing) {
      // 实心圆：小尺寸下唯一稳定的形态
      circlePath(ctx, cx, cy, r);
      ctx.fillStyle = col;
      ctx.fill();
      return;
    }
    circlePath(ctx, cx, cy, r);
    ctx.fillStyle = col;
    ctx.fill();
    circlePath(ctx, cx, cy, hole);
    ctx.fillStyle = PLATE_WHITE;
    ctx.fill();
    if (dotR >= 1.5) {
      circlePath(ctx, cx, cy, dotR);
      ctx.fillStyle = col;
      ctx.fill();
    }
    if (lvl >= 3 && r > 4.2) {
      circlePath(ctx, cx, cy, r);
      ctx.strokeStyle = dark;
      ctx.lineWidth = Math.max(0.6, r * 0.09);
      ctx.stroke();
      // 左上高光弧：圆环立刻有体积
      ctx.save();
      ctx.globalAlpha *= 0.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.82, Math.PI * 1.05, Math.PI * 1.5);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.7, r * 0.15);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 一筒：红蓝同心大圆环（真牌一筒的标志性图案）
  function pipSingle(ctx, base, lvl) {
    const r = base * 0.335;
    if (r < 1.2) return;
    // 环宽随半径放大：小尺寸细环会被抗锯齿抹平，必须按可用像素给宽度
    const w1 = Math.max(r * 0.26, Math.min(r * 0.40, 1.5));
    const w2 = Math.max(r * 0.20, Math.min(r * 0.34, 1.3));
    const inner = r - w1 - r * 0.06;
    const hole = inner - w2;
    if (lvl <= 1 || r < 4.4 || hole < 1.0) {
      // 极小：外红实心 + 内蓝实心，仍读得出「同心」两色
      circlePath(ctx, 0, 0, r);
      ctx.fillStyle = PIP_COLS[1][0];
      ctx.fill();
      circlePath(ctx, 0, 0, r * 0.52);
      ctx.fillStyle = PIP_COLS[0][0];
      ctx.fill();
      if (r >= 3) {
        circlePath(ctx, 0, 0, r * 0.20);
        ctx.fillStyle = PLATE_WHITE;
        ctx.fill();
      }
      return;
    }
    circlePath(ctx, 0, 0, r);
    ctx.fillStyle = PIP_COLS[1][0];                 // 外红环
    ctx.fill();
    circlePath(ctx, 0, 0, r - w1);
    ctx.fillStyle = PLATE_WHITE;
    ctx.fill();
    circlePath(ctx, 0, 0, inner);
    ctx.fillStyle = PIP_COLS[0][0];                 // 内蓝环
    ctx.fill();
    circlePath(ctx, 0, 0, hole);
    ctx.fillStyle = PLATE_WHITE;
    ctx.fill();
    const dotR = hole * 0.56;
    if (dotR >= 1.0) {
      circlePath(ctx, 0, 0, dotR);
      ctx.fillStyle = PIP_COLS[1][0];
      ctx.fill();
    }
    if (lvl >= 3) {
      circlePath(ctx, 0, 0, r);
      ctx.strokeStyle = PIP_COLS[1][1];
      ctx.lineWidth = Math.max(0.6, r * 0.055);
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha *= 0.45;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.88, Math.PI * 1.08, Math.PI * 1.5);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.7, r * 0.12);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 间距守卫：把每个绘制项的半径压到「与最近邻不粘连」的范围内。
  // gapPx 是最小可见空隙（像素），不是固定比例 —— 比例守卫会在大尺寸下
  // 把本来该有 8px 半径的筒子压到 5px，小尺寸反而该压。
  // items: [{x, y}]，返回与 items 同序的允许半径数组。
  function spacingRadii(items, hardCap, gapPx) {
    const n = items.length;
    const g = gapPx === undefined ? 1 : gapPx;
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      let d = Infinity;
      for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const dx = items[i].x - items[j].x;
        const dy = items[i].y - items[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < d) d = dist;
      }
      const lim = d === Infinity ? hardCap : d * 0.5 - g;
      out[i] = lim < hardCap ? lim : hardCap;
    }
    return out;
  }

  function facePin(ctx, n, fw, fh, lvl) {
    const aw = fw * 0.86;
    const ah = fh * 0.90;
    const base = Math.min(aw, ah);
    if (n === 1) {
      pipSingle(ctx, base, lvl);
      return;
    }
    const lay = PIN_LAYOUT[n];
    if (!lay) return;
    // 先算全部圆心，再用间距守卫压半径
    const pts = [];
    for (let i = 3; i < lay.length; i += 4) {
      pts.push({
        x: -aw / 2 + lay[i - 3] * aw,
        y: -ah / 2 + lay[i - 2] * ah,
        r: lay[i - 1] * base,
        c: lay[i]
      });
    }
    // 先算全部圆心，再用间距守卫压半径。
    // 空隙按「像素」给：大尺寸留 1.6px 细缝即可，小尺寸必须留更宽的缝。
    const gapPx = lvl >= 3 ? 1.6 : lvl === 2 ? 1.1 : 0.5;
    const caps = spacingRadii(pts, base * 0.34, gapPx);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      let r = p.r;
      if (r > caps[i]) r = caps[i];
      if (r < (lvl <= 1 ? 0.7 : 0.9)) continue;
      drawPip(ctx, p.x, p.y, r, p.c, lvl);
    }
  }

  /* ---------------- 牌面：条子 ---------------- */
  // 一根竹棍：两端深绿，柱体有圆柱高光，中段红箍
  function drawBamboo(ctx, cx, cy, bw, bh, lvl) {
    if (!(bw > 0.4) || !(bh > 0.8)) return;
    const hw = bw / 2;
    const hh = bh / 2;
    const rad = Math.min(hw * 0.85, bh * 0.30);
    if (lvl <= 1 || bw < 2.4 || bh < 6) {
      rrect(ctx, cx - hw, cy - hh, bw, bh, rad);
      ctx.fillStyle = BAMBOO;
      ctx.fill();
      return;
    }
    // 柱体：左暗右亮再收暗，圆柱感
    const g = ctx.createLinearGradient(cx - hw, 0, cx + hw, 0);
    g.addColorStop(0, BAMBOO_D);
    g.addColorStop(0.36, BAMBOO_L);
    g.addColorStop(0.62, BAMBOO);
    g.addColorStop(1, BAMBOO_D);
    rrect(ctx, cx - hw, cy - hh, bw, bh, rad);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#123a26';
    ctx.lineWidth = Math.max(0.5, bw * 0.11);
    ctx.stroke();
    ctx.save();
    rrect(ctx, cx - hw, cy - hh, bw, bh, rad);
    ctx.clip();
    const cap = Math.max(0.9, bh * 0.15);
    ctx.fillStyle = BAMBOO_D;
    ctx.fillRect(cx - hw, cy - hh, bw, cap);
    ctx.fillRect(cx - hw, cy + hh - cap, bw, cap);
    if (lvl >= 3 && bh > 9) {
      // 中段偏下的红箍
      const bandH = Math.max(1.1, bh * 0.13);
      ctx.fillStyle = '#b5382c';
      ctx.fillRect(cx - hw, cy + bh * 0.02, bw, bandH);
    }
    ctx.restore();
  }

  // 一条：竹雀（绿身、红冠、竹尾）。小尺寸退化为「一只鸟的剪影」而不是一堆细节。
  function drawSparrow(ctx, aw, ah) {
    const s = Math.min(aw, ah);
    const lw = clamp(s * 0.030, 0.8, 2.2);
    const bodyC = BAMBOO;
    const darkC = BAMBOO_D;
    const redC = '#b5382c';
    const tiny = s < 24;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (tiny) {
      // 极小：实心鸟剪影（头 + 身 + 尾 + 喙），靠外形认，不靠细节
      ctx.beginPath();
      ctx.moveTo(aw * 0.12, ah * 0.46);          // 尾根
      ctx.lineTo(-aw * 0.46, ah * 0.30);         // 尾尖
      ctx.lineTo(-aw * 0.10, ah * 0.06);
      ctx.quadraticCurveTo(-aw * 0.28, ah * 0.02, -aw * 0.10, -ah * 0.16);
      ctx.quadraticCurveTo(aw * 0.10, -ah * 0.30, aw * 0.22, -ah * 0.24);
      ctx.lineTo(aw * 0.50, -ah * 0.16);         // 喙
      ctx.lineTo(aw * 0.24, -ah * 0.08);
      ctx.quadraticCurveTo(aw * 0.26, ah * 0.20, aw * 0.12, ah * 0.46);
      ctx.closePath();
      ctx.fillStyle = bodyC;
      ctx.fill();
      ctx.strokeStyle = '#123a26';
      ctx.lineWidth = Math.max(0.7, s * 0.035);
      ctx.stroke();
      // 红冠保一个记认点
      circlePath(ctx, aw * 0.16, -ah * 0.235, Math.max(1.0, s * 0.095));
      ctx.fillStyle = redC;
      ctx.fill();
      ctx.restore();
      return;
    }

    // 尾羽（三根后掠）
    ctx.strokeStyle = darkC;
    ctx.lineWidth = clamp(s * 0.075, 1.2, 5);
    ctx.beginPath();
    ctx.moveTo(-aw * 0.12, ah * 0.10);
    ctx.lineTo(-aw * 0.50, -ah * 0.02);
    ctx.moveTo(-aw * 0.12, ah * 0.12);
    ctx.lineTo(-aw * 0.46, ah * 0.16);
    if (s >= 30) {
      ctx.moveTo(-aw * 0.12, ah * 0.14);
      ctx.lineTo(-aw * 0.38, ah * 0.30);
    }
    ctx.stroke();

    // 身体
    ellipsePath(ctx, 0, ah * 0.10, aw * 0.29, ah * 0.235, -0.22);
    ctx.fillStyle = bodyC;
    ctx.fill();
    ctx.strokeStyle = '#123a26';
    ctx.lineWidth = lw;
    ctx.stroke();

    // 翅（深绿 + 两道红羽）
    ctx.save();
    ellipsePath(ctx, 0, ah * 0.10, aw * 0.29, ah * 0.235, -0.22);
    ctx.clip();
    ellipsePath(ctx, -aw * 0.03, ah * 0.16, aw * 0.17, ah * 0.10, 0.32);
    ctx.fillStyle = darkC;
    ctx.fill();
    if (s >= 26) {
      ctx.strokeStyle = redC;
      ctx.lineWidth = Math.max(0.9, s * 0.028);
      ctx.beginPath();
      ctx.moveTo(-aw * 0.16, ah * 0.20);
      ctx.lineTo(aw * 0.10, ah * 0.14);
      ctx.moveTo(-aw * 0.14, ah * 0.27);
      ctx.lineTo(aw * 0.08, ah * 0.22);
      ctx.stroke();
    }
    ctx.restore();

    // 头
    circlePath(ctx, aw * 0.235, -ah * 0.155, aw * 0.165);
    ctx.fillStyle = bodyC;
    ctx.fill();
    ctx.strokeStyle = '#123a26';
    ctx.lineWidth = lw;
    ctx.stroke();

    // 红冠
    ctx.beginPath();
    ctx.moveTo(aw * 0.15, -ah * 0.30);
    ctx.lineTo(aw * 0.20, -ah * 0.43);
    ctx.lineTo(aw * 0.27, -ah * 0.30);
    ctx.closePath();
    ctx.fillStyle = redC;
    ctx.fill();

    // 喙
    ctx.beginPath();
    ctx.moveTo(aw * 0.36, -ah * 0.185);
    ctx.lineTo(aw * 0.56, -ah * 0.115);
    ctx.lineTo(aw * 0.355, -ah * 0.065);
    ctx.closePath();
    ctx.fillStyle = '#d9942f';
    ctx.fill();
    ctx.strokeStyle = '#6d4413';
    ctx.lineWidth = Math.max(0.6, lw * 0.7);
    ctx.stroke();

    // 眼
    if (s >= 20) {
      circlePath(ctx, aw * 0.275, -ah * 0.185, Math.max(1, aw * 0.032));
      ctx.fillStyle = TILE_INK;
      ctx.fill();
      if (s >= 34) {
        circlePath(ctx, aw * 0.287, -ah * 0.196, Math.max(0.5, aw * 0.011));
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }

    // 爪
    if (s >= 24) {
      ctx.strokeStyle = '#6d4413';
      ctx.lineWidth = Math.max(0.9, s * 0.026);
      ctx.beginPath();
      ctx.moveTo(aw * 0.02, ah * 0.30);
      ctx.lineTo(aw * 0.02, ah * 0.44);
      ctx.moveTo(aw * 0.17, ah * 0.28);
      ctx.lineTo(aw * 0.17, ah * 0.44);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(aw * 0.02, ah * 0.44);
      ctx.lineTo(-aw * 0.07, ah * 0.50);
      ctx.moveTo(aw * 0.02, ah * 0.44);
      ctx.lineTo(aw * 0.10, ah * 0.50);
      ctx.moveTo(aw * 0.17, ah * 0.44);
      ctx.lineTo(aw * 0.09, ah * 0.50);
      ctx.moveTo(aw * 0.17, ah * 0.44);
      ctx.lineTo(aw * 0.25, ah * 0.50);
      ctx.stroke();
    }

    ctx.restore();
  }

  function faceSou(ctx, n, fw, fh, lvl) {
    const aw = fw * 0.86;
    const ah = fh * 0.90;
    if (n === 1) {
      drawSparrow(ctx, aw, ah);
      return;
    }
    const lay = SOU_LAYOUT[n];
    if (!lay) return;
    // 先收集全部棍位，再按「与最近邻的间距」压长度/宽度。
    // 小尺寸下固定比例会让两根棍子粘成一根，点数就丢了。
    const pts = [];
    for (let i = 2; i < lay.length; i += 3) {
      pts.push({
        x: -aw / 2 + lay[i - 2] * aw,
        y: -ah / 2 + lay[i - 1] * ah,
        len: lay[i] * ah
      });
    }
    const gapPxB = lvl >= 3 ? 1.6 : lvl === 2 ? 1.1 : 0.5;
    const caps = spacingRadii(pts, ah * 0.42, gapPxB);
    const cols = n >= 7 ? 3 : 2;
    const maxBw = (aw * 0.94) / cols * 0.78;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      // 长度不超过「最近邻间距 - 缝宽」，保证棍间有缝
      let len = p.len;
      const cap = caps[i] * 2;
      if (len > cap) len = cap;
      if (len < 2) continue;
      // 细长：宽度取长度的 42%，受列距约束，并设下限免成针
      let bw = len * 0.42;
      if (bw > maxBw) bw = maxBw;
      if (bw < Math.min(maxBw, len * 0.30)) bw = Math.min(maxBw, len * 0.30);
      if (bw < 1.5) bw = 1.5;
      drawBamboo(ctx, p.x, p.y, bw, len, lvl);
    }
  }

  /* ---------------- 牌面：字牌 ---------------- */
  function faceHonor(ctx, n, fw, fh, lvl) {
    const aw = fw * 0.80;
    const ah = fh * 0.86;
    if (n === 7) {
      // 白板：空心双线蓝框（真实麻将就是这样），但必须够粗才认得出。
      // 之前框线只有 s*0.08，小尺寸下墨迹占比不到 1%，看起来是一块空白牌面。
      const s = Math.min(aw, ah) * 0.86;
      const r = s * 0.055;
      ctx.strokeStyle = HONOR_BLUE;
      // 外框加粗到 13%，并设下限 1.8px
      ctx.lineWidth = clamp(s * 0.13, 1.8, 5.2);
      rrect(ctx, -s / 2, -s / 2, s, s, r);
      ctx.stroke();
      if (lvl >= 2) {
        const s2 = s * 0.68;
        ctx.lineWidth = clamp(s * 0.065, 1.2, 2.8);
        rrect(ctx, -s2 / 2, -s2 / 2, s2, s2, r * 0.8);
        ctx.stroke();
      } else {
        // 极小尺寸：只保留外框已经够辨识，再点一个中心小方块加强
        const d = s * 0.18;
        ctx.fillStyle = HONOR_BLUE;
        rrect(ctx, -d / 2, -d / 2, d, d, d * 0.22);
        ctx.fill();
      }
      return;
    }
    let color = HONOR_BLUE;
    if (n === 5) color = HONOR_RED;
    else if (n === 6) color = HONOR_GREEN;
    if (lvl <= 1) {
      // 极小：单字吃满，笔画不描边（会糊）
      const sz = groupSize(HONORS, aw * 1.00, ah * 0.74);
      groupText(ctx, HONOR_CH[n], 0, 0, sz, color, false);
      return;
    }
    // 字牌统一 em 号：東 与 中 的笔画高度不同，但字号必须一样
    const sz = groupSize(HONORS, aw * 0.98, ah * (lvl >= 3 ? 0.84 : 0.80));
    groupText(ctx, HONOR_CH[n], 0, 0, sz, color, lvl >= 3);
  }

  /* ---------------- 牌面：花牌（癞子） ----------------
   * 上游 CC0 素材库（FluffyStuff/riichi-mahjong-tiles）只有 34 种基础牌 +
   * 牌背 + 空白面，**没有花牌**，所以按玩家族兄提供的实拍照片重画。
   *
   * v1.13 按照片实测的版式重写（之前的版本版式是错的）：
   *   ┌───────────────┐
   *   │ 1        春   │  ← 序号与花名**并排**在顶部，不是花名居中
   *   │   ╭──────╮    │
   *   │   │ 毛笔花枝 │  │  ← 勾线填色，不是实心色块
   *   │   ╰──────╯    │
   *   └───────────────┘
   * 两张一组的细节（照照片）：
   *   · 春夏秋冬：序号在**左上**，蓝黑色；花名在右上，红色
   *   · 梅兰竹菊：花名在**左上**，红色；序号在右上，绿色
   *   · 画法一律是「深色勾线 + 浅填色」，笔触有粗细变化
   * ================================================================ */

  // 勾线色 / 填色（照照片：叶墨绿勾线浅绿填，花暗红勾线朱红填）
  const FL_LEAF_LINE = '#17361f';
  const FL_LEAF_FILL = '#4d8f5c';
  const FL_LEAF_DEEP = '#2b6440';
  const FL_RED_LINE = '#8c1f14';
  const FL_RED_FILL = '#d4482f';
  const FL_BLUE_LINE = '#1b2f63';
  const FL_BLUE_FILL = '#3b5aa8';
  const FL_SEQ_DAO = '#1c2b3a'; // 春夏秋冬的序号：蓝黑
  const FL_SEQ_ZHU = '#1e5a3a'; // 梅兰竹菊的序号：绿
  const FL_NAME_RED = '#c0271a';

  // 每张花牌的元数据：序号位置、序号颜色、画法
  const FLOWER_ART = {
    1: { name: '春', seq: 'left', seqColor: FL_SEQ_DAO, art: 'chun' },
    2: { name: '夏', seq: 'left', seqColor: FL_SEQ_DAO, art: 'xia' },
    3: { name: '秋', seq: 'left', seqColor: FL_SEQ_DAO, art: 'qiu' },
    4: { name: '冬', seq: 'left', seqColor: FL_SEQ_DAO, art: 'dong' },
    5: { name: '梅', seq: 'right', seqColor: FL_SEQ_ZHU, art: 'mei' },
    6: { name: '蘭', seq: 'right', seqColor: FL_SEQ_ZHU, art: 'lan' },
    7: { name: '竹', seq: 'right', seqColor: FL_SEQ_ZHU, art: 'zhu' },
    8: { name: '菊', seq: 'right', seqColor: FL_SEQ_ZHU, art: 'ju' },
  };

  const LEAF_GREEN = '#1e5a3a';
  const STEM_GREEN = '#2d6b45';
  const PETAL_RED = '#c0392b';
  const PETAL_BLUE = '#3457a0';

  /* ---- 毛笔勾线的基础笔法 ----
   * 照片里的花枝是「深色轮廓线 + 内部浅色」的画法，所以这里统一：
   *   1) 先描粗一点的深色轮廓
   *   2) 再填浅色
   *   小尺寸（lvl<=1）直接实心填，否则勾线会糊成一团。 */

  // 闭合路径：fill + outline
  function flShape(ctx, pathFn, fill, line, lw, solid) {
    ctx.beginPath();
    pathFn(ctx);
    if (fill) {
      ctx.fillStyle = solid ? line : fill;
      ctx.fill();
    }
    if (!solid && lw > 0) {
      ctx.strokeStyle = line;
      ctx.lineWidth = lw;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
  }

  // 一段有粗细变化的枝条（毛笔感：中段粗两端细）
  function flStroke(ctx, pts, w, color, solid) {
    ctx.strokeStyle = solid ? color : color;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].length === 4) ctx.quadraticCurveTo(pts[i][0], pts[i][1], pts[i][2], pts[i][3]);
      else if (pts[i].length === 2) ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();
  }

  /* 多段折线枝条：pts 是 [[x,y],[cx,cy,x2,y2],...] 形式
   * 与 flStroke 的区别：这里的点序列是「若干段三次起止」，每段独立描。
   * 花牌几何里用的是「先 moveTo 再一串 quadraticCurveTo」，用这个更顺手。 */
  function flStrokeW(ctx, pts, w, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (p.length === 4) ctx.quadraticCurveTo(p[0], p[1], p[2], p[3]);
      else ctx.lineTo(p[0], p[1]);
    }
    ctx.stroke();
  }

  // 柳叶形叶片（照片里大量出现）：从 (x,y) 沿 ang 方向伸出，长 len
  function flLeaf(ctx, x, y, len, ang, w, solid, lw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const fn = (c) => {
      c.moveTo(0, 0);
      c.quadraticCurveTo(len * 0.42, -w, len, 0);
      c.quadraticCurveTo(len * 0.42, w, 0, 0);
      c.closePath();
    };
    flShape(ctx, fn, FL_LEAF_FILL, FL_LEAF_LINE, lw || Math.max(0.7, len * 0.055), solid);
    ctx.restore();
  }

  /* 带勾线的叶片：外轮廓深色描边、内部浅色填充，叶尖带一点回勾（毛笔感）。
   * 比 flLeaf 更像照片里的画法。 */
  function flLeafLine(ctx, x, y, len, ang, w, solid, lw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const fn = (c) => {
      c.moveTo(0, 0);
      // 上缘：先鼓后收，叶尖略回
      c.bezierCurveTo(len * 0.30, -w * 1.05, len * 0.72, -w * 0.85, len, -w * 0.10);
      // 叶尖小勾
      c.quadraticCurveTo(len * 1.06, 0, len, w * 0.10);
      // 下缘
      c.bezierCurveTo(len * 0.72, w * 0.85, len * 0.30, w * 1.05, 0, 0);
      c.closePath();
    };
    flShape(ctx, fn, FL_LEAF_FILL, FL_LEAF_LINE, Math.max(0.8, lw * 0.85), solid);
    // 中脉
    if (!solid) {
      ctx.beginPath();
      ctx.moveTo(len * 0.06, 0);
      ctx.lineTo(len * 0.92, 0);
      ctx.strokeStyle = 'rgba(23,54,31,0.55)';
      ctx.lineWidth = Math.max(0.5, lw * 0.45);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* 单枚尖花瓣：从 (x,y) 沿 ang 方向伸出，淡红色勾线是照片里的红花画法 */
  function flPetal(ctx, x, y, hw, len, ang, fill, solid, lw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    const fn = (c) => {
      c.moveTo(0, -hw);
      c.bezierCurveTo(len * 0.42, -hw * 1.15, len * 0.86, -hw * 0.60, len, 0);
      c.bezierCurveTo(len * 0.86, hw * 0.60, len * 0.42, hw * 1.15, 0, hw);
      c.quadraticCurveTo(-hw * 0.30, 0, 0, -hw);
      c.closePath();
    };
    flShape(ctx, fn, fill, FL_RED_LINE, Math.max(0.7, lw * 0.80), solid);
    ctx.restore();
  }

  // 圆盘状花（春的茶花 / 冬的单花）：同心环 + 花心
  function flRoundBlooms(ctx, cx, cy, r, solid, lw) {
    // 外圈花瓣（波浪边）
    flShape(ctx, (c) => {
      const n = 9;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * TAU - Math.PI / 2;
        const rr = r * (i % 2 === 0 ? 1 : 0.86);
        const px = cx + Math.cos(a) * rr;
        const py = cy + Math.sin(a) * rr;
        if (i === 0) c.moveTo(px, py);
        else c.lineTo(px, py);
      }
      c.closePath();
    }, FL_RED_FILL, FL_RED_LINE, lw, solid);
    if (!solid) {
      // 内圈
      circlePath(ctx, cx, cy, r * 0.58);
      ctx.strokeStyle = FL_RED_LINE;
      ctx.lineWidth = lw * 0.9;
      ctx.stroke();
      // 花心
      circlePath(ctx, cx, cy, r * 0.26);
      ctx.fillStyle = FL_RED_FILL;
      ctx.fill();
      ctx.strokeStyle = FL_RED_LINE;
      ctx.lineWidth = lw * 0.8;
      ctx.stroke();
    }
  }

  // 五瓣小花（梅）
  function flPlumBloom(ctx, cx, cy, r, solid, lw) {
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * TAU) / 5;
      flShape(ctx, (c) => {
        c.arc(cx + Math.cos(a) * r * 0.62, cy + Math.sin(a) * r * 0.62, r * 0.52, 0, TAU);
      }, FL_RED_FILL, FL_RED_LINE, lw * 0.7, solid);
    }
    circlePath(ctx, cx, cy, r * 0.30);
    ctx.fillStyle = solid ? FL_RED_LINE : '#f2c86a';
    ctx.fill();
  }

  /* ---- 8 种花枝（照片逐个对应）----
   * 坐标系：原点在花枝区域中心，R = 区域半边长 */
  /* 8 种花枝几何（按照片逐张对照）
   * 坐标系：原点在花枝区域中心，R 为区域半边长。
   * 照片的共同特征：
   *   · 主线从牌面中下往斜上方走，叶/花都长在线上，不是飘在空中的碎块
   *   · 线条粗细统一偏粗，色深墨绿；花是暗红勾线 + 朱红填
   *   · 花枝整体是「一大团」，不是散点 */
  const FLOWER_DRAW = {
    // 春：一朵同心环茶花 + 下垂主枝 + 两片大叶（照片里叶在花下方两侧）
    春(ctx, R, solid, lw) {
      // 主枝：从花底往下，末端向右勾
      flStrokeW(ctx, [
        [-R * 0.10, -R * 0.05, R * 0.02, R * 0.45],
        [R * 0.10, R * 0.62, R * 0.30, R * 0.86],
      ], R * 0.14, FL_LEAF_DEEP);
      // 左下大叶（尖朝左）
      flLeafLine(ctx, R * 0.02, R * 0.52, R * 0.56, Math.PI * 0.86, R * 0.17, solid, lw);
      // 右下叶（尖朝右）
      flLeafLine(ctx, R * 0.10, R * 0.30, R * 0.56, Math.PI * 0.10, R * 0.17, solid, lw);
      // 花
      flRoundBlooms(ctx, -R * 0.16, -R * 0.42, R * 0.44, solid, lw);
    },

    // 夏：一条向左卷的大藤 + 中间一朵尖头莲苞 + 下方两片卷叶
    夏(ctx, R, solid, lw) {
      // 卷藤：从左下起，绕一圈到右
      ctx.beginPath();
      ctx.moveTo(-R * 0.72, R * 0.30);
      ctx.quadraticCurveTo(-R * 0.86, -R * 0.50, -R * 0.20, -R * 0.72);
      ctx.quadraticCurveTo(R * 0.34, -R * 0.86, R * 0.40, -R * 0.26);
      ctx.quadraticCurveTo(R * 0.44, R * 0.10, R * 0.02, R * 0.02);
      ctx.strokeStyle = FL_LEAF_DEEP;
      ctx.lineWidth = R * 0.13;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      // 莲苞：三瓣叠置，尖朝右上
      for (const [dx, dy, sc, ang, fill] of [
        [-R * 0.20, R * 0.10, 1.00, -0.55, FL_RED_FILL],
        [R * 0.02, R * 0.16, 0.86, -0.15, '#e0604a'],
        [-R * 0.10, R * 0.26, 0.72, -0.75, '#e87a63'],
      ]) {
        flPetal(ctx, dx, dy, R * 0.34 * sc, R * 0.46 * sc, ang, fill, solid, lw);
      }
      // 右下两片大卷叶
      flStrokeW(ctx, [[R * 0.34, R * 0.36, R * 0.72, R * 0.44, R * 0.86, R * 0.76]], R * 0.11, FL_LEAF_DEEP);
      flLeafLine(ctx, R * 0.30, R * 0.52, R * 0.54, Math.PI * 0.16, R * 0.16, solid, lw);
      flLeafLine(ctx, R * 0.06, R * 0.62, R * 0.52, Math.PI * 0.86, R * 0.16, solid, lw);
    },

    // 秋：绿藤从右下绕上来 + 藤上小叶 + 中央一对红色果荚（照片里果荚在正中间）
    秋(ctx, R, solid, lw) {
      // 主藤：左下起，向上绕到右上（照片是一条 S 形藤）
      flStrokeW(ctx, [
        [-R * 0.62, R * 0.34, -R * 0.30, -R * 0.10],
        [-R * 0.10, -R * 0.50, R * 0.06, -R * 0.66],
        [R * 0.20, -R * 0.80, R * 0.40, -R * 0.62],
      ], R * 0.125, FL_LEAF_DEEP);
      // 藤上的小叶（沿藤左右交替，尖端朝外，照片里叶是小而多的）
      flLeafLine(ctx, -R * 0.56, R * 0.26, R * 0.34, Math.PI * 1.12, R * 0.10, solid, lw);
      flLeafLine(ctx, -R * 0.40, R * 0.06, R * 0.32, Math.PI * 0.10, R * 0.095, solid, lw);
      flLeafLine(ctx, -R * 0.22, -R * 0.28, R * 0.30, Math.PI * 1.08, R * 0.09, solid, lw);
      flLeafLine(ctx, R * 0.04, -R * 0.58, R * 0.28, Math.PI * 0.08, R * 0.085, solid, lw);
      // 中央一对果荚（红，一大一小，大的带颗粒）
      flShape(ctx, (c) => c.arc(-R * 0.14, R * 0.30, R * 0.28, 0, TAU), FL_RED_FILL, FL_RED_LINE, lw * 1.3, solid);
      flShape(ctx, (c) => c.arc(R * 0.26, R * 0.26, R * 0.22, 0, TAU), FL_RED_FILL, FL_RED_LINE, lw * 1.2, solid);
      if (!solid) {
        ctx.fillStyle = FL_RED_LINE;
        for (const [gx, gy] of [[-0.22, 0.22], [-0.06, 0.20], [-0.16, 0.36], [-0.02, 0.36], [-0.12, 0.48]]) {
          circlePath(ctx, gx * R, gy * R, R * 0.035);
          ctx.fill();
        }
      }
      // 底部两片托叶
      flLeafLine(ctx, -R * 0.34, R * 0.56, R * 0.46, Math.PI * 1.04, R * 0.14, solid, lw);
      flLeafLine(ctx, R * 0.10, R * 0.50, R * 0.42, Math.PI * 0.02, R * 0.13, solid, lw);
      // 右下勾藤
      ctx.beginPath();
      ctx.moveTo(R * 0.24, R * 0.62);
      ctx.quadraticCurveTo(R * 0.62, R * 0.70, R * 0.50, R * 0.44);
      ctx.strokeStyle = FL_LEAF_DEEP;
      ctx.lineWidth = R * 0.105;
      ctx.lineCap = 'round';
      ctx.stroke();
    },

    // 冬：左上单朵环花 + 右侧一丛密集下垂草叶（照片里草叶最多，占满下半张）
    冬(ctx, R, solid, lw) {
      // 右侧草丛：5~6 根，从上部垂到下部，密集成丛（照片特征）
      const blades = [
        [R * 0.16, -R * 0.50, R * 0.52, R * 0.06, R * 0.24, R * 0.92],
        [R * 0.26, -R * 0.34, R * 0.74, R * 0.18, R * 0.52, R * 0.88],
        [R * 0.38, -R * 0.22, R * 0.90, R * 0.32, R * 0.78, R * 0.78],
        [R * 0.06, -R * 0.16, R * 0.34, R * 0.44, R * 0.04, R * 0.90],
        [R * 0.44, -R * 0.06, R * 0.66, R * 0.52, R * 0.44, R * 0.86],
      ];
      for (const [x0, y0, cx, cy, x1, y1] of blades) {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.strokeStyle = FL_LEAF_DEEP;
        ctx.lineWidth = R * 0.10;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      // 两个卷须（照片里草叶间有小圈）
      for (const [sx, sy, ex, ey, c1x, c1y] of [
        [R * 0.46, R * 0.58, R * 0.66, R * 0.40, R * 0.76, R * 0.62],
        [R * 0.10, R * 0.66, R * 0.26, R * 0.54, R * 0.34, R * 0.72],
      ]) {
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(c1x, c1y, ex, ey);
        ctx.strokeStyle = FL_LEAF_DEEP;
        ctx.lineWidth = R * 0.085;
        ctx.stroke();
      }
      // 左侧花茎 + 花
      flStrokeW(ctx, [[-R * 0.54, -R * 0.06, -R * 0.50, R * 0.36, -R * 0.36, R * 0.66]], R * 0.10, FL_LEAF_DEEP);
      flLeafLine(ctx, -R * 0.48, R * 0.40, R * 0.30, Math.PI * 1.05, R * 0.09, solid, lw * 0.85);
      flRoundBlooms(ctx, -R * 0.54, -R * 0.38, R * 0.32, solid, lw);
    },

    // 梅：斜枝从右上到左下 + 沿枝的密集五瓣花 + 小刺叶
    梅(ctx, R, solid, lw) {
      // 主干
      flStrokeW(ctx, [
        [R * 0.56, -R * 0.88, R * 0.30, -R * 0.40],
        [R * 0.16, -R * 0.16, -R * 0.20, R * 0.40],
        [-R * 0.26, R * 0.50, -R * 0.54, R * 0.90],
      ], R * 0.115, FL_LEAF_DEEP);
      // 分枝
      flStrokeW(ctx, [[R * 0.24, -R * 0.30, -R * 0.20, -R * 0.46, -R * 0.58, -R * 0.62]], R * 0.075, FL_LEAF_DEEP);
      flStrokeW(ctx, [[-R * 0.10, R * 0.24, R * 0.30, R * 0.16, R * 0.62, R * 0.34]], R * 0.070, FL_LEAF_DEEP);
      // 沿枝梅花
      for (const [fx, fy, fr] of [
        [-0.56, -0.60, 0.155], [-0.26, -0.34, 0.170], [0.04, -0.20, 0.150],
        [-0.06, 0.26, 0.165], [0.40, 0.26, 0.150], [-0.40, 0.60, 0.155],
        [0.20, -0.02, 0.130],
      ]) {
        flPlumBloom(ctx, fx * R, fy * R, fr * R, solid, lw);
      }
      // 枝头小刺
      for (const [sx, sy, sa] of [[-0.62, -0.66, -1.0], [0.66, -0.86, -1.4], [0.66, 0.36, 0.5]]) {
        flLeafLine(ctx, sx * R, sy * R, R * 0.22, sa, R * 0.055, solid, lw * 0.7);
      }
    },

    // 蘭：扇形长叶 + 蓝色兰花 + 红色小花苞（照片里花在叶中偏右）
    蘭(ctx, R, solid, lw) {
      // 长叶：从底部一点散开
      const blades = [
        [-R * 0.06, R * 0.94, -R * 0.30, R * 0.10, -R * 0.52, -R * 0.78],
        [-R * 0.02, R * 0.94, R * 0.30, R * 0.14, R * 0.44, -R * 0.66],
        [-R * 0.06, R * 0.94, -R * 0.56, R * 0.30, -R * 0.78, -R * 0.06],
        [-R * 0.02, R * 0.94, R * 0.60, R * 0.34, R * 0.84, R * 0.06],
        [-R * 0.08, R * 0.94, -R * 0.20, R * 0.40, -R * 0.18, -R * 0.30],
      ];
      for (const [x0, y0, cx, cy, x1, y1] of blades) {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.quadraticCurveTo(cx, cy, x1, y1);
        ctx.strokeStyle = FL_LEAF_DEEP;
        ctx.lineWidth = R * 0.115;
        ctx.lineCap = 'round';
        ctx.stroke();
      }
      // 蓝花（五瓣尖瓣）
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i - 2) * 0.62;
        flPetal(
          ctx,
          R * 0.14 + Math.cos(a) * R * 0.16,
          R * 0.32 + Math.sin(a) * R * 0.16,
          R * 0.14, R * 0.22, a, FL_BLUE_FILL, solid, lw * 0.9
        );
      }
      // 红色小花苞（下方偏右）
      flPetal(ctx, R * 0.36, R * 0.70, R * 0.16, R * 0.22, 0.9, FL_RED_FILL, solid, lw * 0.9);
      flPetal(ctx, R * 0.48, R * 0.60, R * 0.12, R * 0.18, 1.2, '#e0604a', solid, lw * 0.8);
    },

    // 竹：斜竿带节 + 竿上成簇尖叶
    竹(ctx, R, solid, lw) {
      // 竹竿（左下到右上），分三节留小缝
      const segs = [
        [[-R * 0.52, R * 0.90], [-R * 0.18, R * 0.44]],
        [[-R * 0.10, R * 0.34], [R * 0.22, -R * 0.14]],
        [[R * 0.30, -R * 0.24], [R * 0.52, -R * 0.80]],
      ];
      for (const [[x0, y0], [x1, y1]] of segs) {
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.strokeStyle = FL_LEAF_DEEP;
        ctx.lineWidth = R * 0.20;
        ctx.lineCap = 'round';
        ctx.stroke();
        if (!solid) {
          // 浅色芯：让竿像竹竿而不是木棍
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.strokeStyle = FL_LEAF_FILL;
          ctx.lineWidth = R * 0.075;
          ctx.stroke();
        }
      }
      // 竿上的簇叶（照片里叶从节处长出，成扇形）
      const clusters = [
        [-R * 0.14, R * 0.40, [-2.6, -2.15, -0.55, -0.15]],
        [R * 0.26, -R * 0.20, [-2.75, -2.25, -0.35, 0.10]],
        [R * 0.50, -R * 0.72, [-2.5, -0.7]],
      ];
      for (const [cx, cy, angs] of clusters) {
        for (const a of angs) {
          flLeafLine(ctx, cx, cy, R * 0.46, a, R * 0.105, solid, lw * 0.95);
        }
      }
    },

    // 菊：蓝色尖瓣菊（一大朵偏左）+ 右侧长叶
    菊(ctx, R, solid, lw) {
      const cx = -R * 0.22;
      const cy = -R * 0.10;
      // 外层长尖瓣
      for (let layer = 2; layer >= 0; layer--) {
        const n = [12, 9, 6][layer];
        const sc = [1, 0.72, 0.46][layer];
        const col = [FL_BLUE_FILL, '#4c6cc0', '#5f7dd0'][layer];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + layer * 0.4;
          flPetal(ctx, cx + Math.cos(a) * R * 0.16 * sc, cy + Math.sin(a) * R * 0.16 * sc,
            R * 0.13 * sc, R * 0.40 * sc, a, col, solid, lw * 0.85);
        }
      }
      circlePath(ctx, cx, cy, R * 0.10);
      ctx.fillStyle = solid ? FL_BLUE_LINE : '#e8c76a';
      ctx.fill();
      // 茎
      flStrokeW(ctx, [[cx + R * 0.06, R * 0.20, R * 0.02, R * 0.60, R * 0.30, R * 0.92]], R * 0.10, FL_LEAF_DEEP);
      // 右侧长叶
      flLeafLine(ctx, R * 0.30, R * 0.42, R * 0.62, -1.05, R * 0.14, solid, lw);
      flLeafLine(ctx, R * 0.16, R * 0.66, R * 0.52, -0.35, R * 0.12, solid, lw);
      flLeafLine(ctx, cx - R * 0.10, R * 0.44, R * 0.44, Math.PI * 1.06, R * 0.11, solid, lw);
    },
  };

  function faceFlower(ctx, n, fw, fh, lvl) {
    const art = FLOWER_ART[n] || FLOWER_ART[1];
    const aw = fw * 0.92;
    const ah = fh * 0.94;
    const solid = lvl <= 1; // 极小尺寸：纯实心，勾线会糊
    // 照片里的花枝笔触很粗（约牌宽的 4~5%），勾线占比高才像毛笔
    const lw = Math.max(0.7, Math.min(aw, ah) * 0.042);

    ctx.save();
    // 牌面留白（照片的花牌就是纯白，只有很淡的边框）
    if (lvl >= 2) {
      rrect(ctx, -aw / 2, -ah / 2, aw, ah, Math.min(aw, ah) * 0.05);
      ctx.strokeStyle = 'rgba(70,110,80,0.22)';
      ctx.lineWidth = Math.max(0.6, Math.min(aw, ah) * 0.018);
      ctx.stroke();
    }

    // ---- 顶部：序号 + 花名「并排」 ----
    // 照片里两者顶边基本齐平，序号略小；春夏秋冬序号在左，梅兰竹菊在右。
    const nameSize = ah * (lvl >= 3 ? 0.175 : 0.20);
    const seqSize = ah * (lvl >= 3 ? 0.150 : 0.175);
    const topY = -ah * 0.40;
    if (lvl >= 2) {
      const seqCh = String(n > 4 ? n - 4 : n);
      const nameW = nameSize * 0.95;
      const seqW = seqSize * 0.62;
      const gap = aw * 0.06;
      if (art.seq === 'left') {
        const seqX = -aw * 0.40;
        drawFlowerDigit(ctx, seqCh, seqX, topY, seqSize, art.seqColor, solid);
        sealText(ctx, art.name, seqX + seqW + gap + nameW * 0.4, topY, nameSize, FL_NAME_RED, false, true);
      } else {
        const nameX = -aw * 0.40;
        sealText(ctx, art.name, nameX + nameW * 0.4, topY, nameSize, FL_NAME_RED, false, true);
        drawFlowerDigit(ctx, seqCh, aw * 0.36, topY, seqSize, art.seqColor, solid);
      }
    }

    // ---- 花枝（照片里几乎占满花名以下的全部牌面）----
    const drawFn = FLOWER_DRAW[art.name];
    if (drawFn) {
      ctx.save();
      // 顶部文字约占到 -ah*0.26，花枝区域从那里往下到牌底。
      // 区域中心 ah*0.20、半径 min(aw,ah)*0.52 —— 照着照片的比例取大。
      ctx.translate(0, ah * 0.20);
      const R = Math.min(aw, ah) * 0.52;
      drawFn(ctx, R, solid, lw);
      ctx.restore();
    }

    ctx.restore();
  }

  // 花牌顶部序号：照片里是普通的印刷数字（不是书法字），带衬线感
  function drawFlowerDigit(ctx, ch, cx, cy, size, color, solid) {
    ctx.save();
    ctx.font = '700 ' + Math.round(size) + 'px ' + KAI_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (solid) {
      ctx.fillStyle = color;
      ctx.fillText(ch, cx, cy);
    } else {
      // 细描边让数字在白底上更扎实（照片里数字是印上去的深色）
      ctx.lineWidth = Math.max(0.7, size * 0.09);
      ctx.strokeStyle = color;
      ctx.strokeText(ch, cx, cy);
      ctx.fillStyle = color;
      ctx.fillText(ch, cx, cy);
    }
    ctx.restore();
  }


  function drawUnknownTileFace(ctx, fw, fh, lvl) {
    const s = Math.min(fw, fh);
    if (lvl >= 2) {
      ctx.save();
      ctx.setLineDash([Math.max(2, s * 0.09), Math.max(2, s * 0.07)]);
      rrect(ctx, -fw / 2 + s * 0.13, -fh / 2 + s * 0.13, fw - s * 0.26, fh - s * 0.26, s * 0.1);
      ctx.strokeStyle = PALETTE.dim;
      ctx.lineWidth = Math.max(1, s * 0.045);
      ctx.stroke();
      ctx.restore();
    }
    sealText(ctx, '?', 0, 0, s * 0.62, PALETTE.dim, false);
  }

  function drawTileFace(ctx, p, fw, fh, lvl) {
    if (!p) {
      drawUnknownTileFace(ctx, fw, fh, lvl);
      return;
    }
    if (p.s === 'm') faceMan(ctx, p.n, fw, fh, lvl);
    else if (p.s === 'p') facePin(ctx, p.n, fw, fh, lvl);
    else if (p.s === 's') faceSou(ctx, p.n, fw, fh, lvl);
    else if (p.s === 'z') faceHonor(ctx, p.n, fw, fh, lvl);
    else if (p.s === 'f') faceFlower(ctx, p.n, fw, fh, lvl);
    else drawUnknownTileFace(ctx, fw, fh, lvl);
  }

  /* ---------------- 牌背：玉青斜纹 + 回纹 ---------------- */
  // 注意坐标：调用方（drawTile）的牌面从 (0,0) 画到 (fw,fh)，不是以原点为中心。
  // 这里统一先平移到牌面中心，画完再恢复，才不会出现「牌背溢出 + 露出侧面」。
  function drawTileBack(ctx, fw, fh, rr, lw, lvl) {
    if (fw < 3 || fh < 3) return;
    ctx.save();
    ctx.translate(fw / 2, fh / 2);
    rrect(ctx, -fw / 2, -fh / 2, fw, fh, rr * 0.98);
    ctx.clip();

    // 底：玉青渐变
    const g = ctx.createLinearGradient(-fw / 2, -fh / 2, fw / 2, fh / 2);
    g.addColorStop(0, '#3a8471');
    g.addColorStop(0.5, '#2b6a5a');
    g.addColorStop(1, '#1a463c');
    ctx.fillStyle = g;
    ctx.fillRect(-fw / 2, -fh / 2, fw, fh);

    // 斜纹
    const step = Math.max(2.6, fw * 0.13);
    const s = Math.min(fw, fh);
    ctx.strokeStyle = 'rgba(196,244,224,0.13)';
    ctx.lineWidth = Math.max(1, s * 0.032);
    ctx.beginPath();
    for (let x = -fw - fh; x < fw + fh; x += step) {
      ctx.moveTo(x, -fh / 2);
      ctx.lineTo(x + fh, fh / 2);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(8,26,22,0.13)';
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.beginPath();
    for (let x = -fw - fh + step * 0.5; x < fw + fh; x += step) {
      ctx.moveTo(x, -fh / 2);
      ctx.lineTo(x + fh, fh / 2);
    }
    ctx.stroke();

    // 回纹内框
    if (lvl >= 2 && s > 22) {
      const ins = Math.max(2, s * 0.11);
      ctx.strokeStyle = 'rgba(216,171,78,0.42)';
      ctx.lineWidth = Math.max(0.9, s * 0.028);
      rrect(ctx, -fw / 2 + ins, -fh / 2 + ins, fw - ins * 2, fh - ins * 2, rr * 0.6);
      ctx.stroke();
      if (lvl >= 3 && s > 44) {
        // 四角回纹小钩
        ctx.lineWidth = Math.max(0.9, s * 0.022);
        const k = Math.max(3, s * 0.09);
        const x0 = -fw / 2 + ins;
        const y0 = -fh / 2 + ins;
        const x1 = fw / 2 - ins;
        const y1 = fh / 2 - ins;
        ctx.beginPath();
        ctx.moveTo(x0 + k, y0); ctx.lineTo(x0, y0); ctx.lineTo(x0, y0 + k);
        ctx.moveTo(x1 - k, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + k);
        ctx.moveTo(x0, y1 - k); ctx.lineTo(x0, y1); ctx.lineTo(x0 + k, y1);
        ctx.moveTo(x1, y1 - k); ctx.lineTo(x1, y1); ctx.lineTo(x1 - k, y1);
        ctx.stroke();
      }
    }

    // 中央玉牌（小菱形 + 金点）
    const ds = Math.min(fw, fh) * 0.19;
    if (ds > 3.2) {
      ctx.beginPath();
      ctx.moveTo(0, -ds);
      ctx.lineTo(ds, 0);
      ctx.lineTo(0, ds);
      ctx.lineTo(-ds, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(216,171,78,0.30)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,214,150,0.75)';
      ctx.lineWidth = Math.max(0.8, s * 0.024);
      ctx.stroke();
      if (ds > 8) {
        circlePath(ctx, 0, 0, ds * 0.26);
        ctx.fillStyle = 'rgba(248,232,190,0.9)';
        ctx.fill();
      }
    }

    // 上缘高光 / 下缘暗部
    const hg = ctx.createLinearGradient(0, -fh / 2, 0, -fh / 2 + fh * 0.26);
    hg.addColorStop(0, 'rgba(210,255,240,0.16)');
    hg.addColorStop(1, 'rgba(210,255,240,0)');
    ctx.fillStyle = hg;
    ctx.fillRect(-fw / 2, -fh / 2, fw, fh * 0.26);
    const bg = ctx.createLinearGradient(0, fh * 0.7, 0, fh / 2);
    bg.addColorStop(0, 'rgba(4,18,14,0)');
    bg.addColorStop(1, 'rgba(4,18,14,0.35)');
    ctx.fillStyle = bg;
    ctx.fillRect(-fw / 2, fh * 0.36, fw, fh * 0.14);

    ctx.restore();
    ctx.strokeStyle = 'rgba(48,36,24,0.9)';
    ctx.lineWidth = lw;
    rrect(ctx, -fw / 2, -fh / 2, fw, fh, rr * 0.98);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------- 组合角标：小圆点 + 单字 ---------------- */
  const BADGE_CH = { pair: '双', run: '顺', triplet: '刻', quad: '杠' };
  function drawBadge(ctx, kind, w, h) {
    if (w < 24) return;
    // 直径硬上限 = 牌宽 30%（含描边）。描边向外各占 lw/2，所以半径要按
    // 「0.30w/2 - lw」扣掉，否则含描边的实际外接圆会超 30%。
    const lwB = clamp(w * 0.022, 0.8, 1.5);
    const br = Math.min(w * 0.15 - lwB, 9.2);
    if (br < 3.2) return;
    const off = clamp(w * 0.035, 0.7, 2.2);
    const bx = w - br - off - lwB * 0.5;
    const by = br + off + lwB * 0.5;
    // 底：金圆 + 深描边
    circlePath(ctx, bx, by, br);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,15,10,0.92)';
    ctx.lineWidth = lwB;
    ctx.stroke();
    circlePath(ctx, bx, by, br * 0.74);
    ctx.strokeStyle = 'rgba(120,88,30,0.55)';
    ctx.lineWidth = clamp(br * 0.11, 0.5, 1.1);
    ctx.stroke();
    const ch = BADGE_CH[kind];
    if (ch && br >= 5.0) {
      // 单字：按墨迹框塞进圆内（0.86 直径），不越出圆
      const m = GLYPH_M[ch] || GM_DEF;
      const sz = Math.min((br * 1.72) / m.h, (br * 1.72) / m.w);
      sealText(ctx, ch, bx, by, sz, '#241a0c', false, true);
    } else {
      circlePath(ctx, bx, by, br * 0.32);
      ctx.fillStyle = '#241a0c';
      ctx.fill();
    }
  }

  /* ============================================================
   * 1) 麻将牌
   * 立体结构（真实麻将牌的样子）：
   *   1. 厚实体（右下偏暗，作为侧面厚度）
   *   2. 象牙白牌面（左上对齐，压住 82% 厚度）
   *   3. 上缘一道亮高光 + 右缘一道侧光（塑料/骨料的反射）
   *   4. 面与体之间一条细内的阴影缝
   * ============================================================ */
  function drawTile(ctx, code, x, y, w, h, opts) {
    if (!ctx || typeof ctx.save !== 'function') return;
    x = fin(x, 0);
    y = fin(y, 0);
    w = fin(w, 26);
    h = fin(h, 34);
    if (w < 2 || h < 2) return;
    opts = opts || {};

    // —— 优先使用真实麻将牌素材（公有领域）——
    // 注意：必须先触发加载（幂等），否则 TILE_IMG 始终为空，
    // 会永久回退到程序化绘制
    ensureTilesLoaded();
    const wantCode = opts.faceDown ? 'back' : normalizedCodeForImage(code);
    const realImg = wantCode ? tileImage(wantCode) : null;
    if (realImg) {
      ctx.save();
      if (opts.alpha != null) ctx.globalAlpha *= opts.alpha;
      // 圆角裁剪，保持牌的观感
      const r = Math.min(w, h) * 0.08;
      const lift = fin(opts.lift, 0);
      const dx = x;
      const dy = y + lift;
      // 素材是透明背景的矢量图，先铺一层象牙白牌体（真实麻将的底色），
      // 否则在深色棋盘上会露出底下的黑，显得牌面发黑
      rrect(ctx, dx, dy, w, h, r);
      const faceGrad = ctx.createLinearGradient(dx, dy, dx, dy + h);
      faceGrad.addColorStop(0, '#fdf8ec');
      faceGrad.addColorStop(0.7, '#f4ebd8');
      faceGrad.addColorStop(1, '#dccfae');
      ctx.fillStyle = faceGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(58,44,26,0.6)';
      ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.013);
      ctx.stroke();
      if (opts.glow) {
        ctx.shadowColor = opts.glow;
        ctx.shadowBlur = fin(opts.glowSize, Math.min(w, h) * 0.18);
      }
      // 符号本身再内缩 6%，四周留出牌面留白（真实麻将牌的白边）
      const inset = Math.min(w, h) * 0.06;
      ctx.drawImage(realImg, dx + inset, dy + inset, w - inset * 2, h - inset * 2);
      ctx.restore();
      if (opts.dim) {
        ctx.save();
        ctx.globalAlpha = param01(opts.dim);
        ctx.fillStyle = '#0d0b08';
        rrect(ctx, dx, dy, w, h, r);
        ctx.fill();
        ctx.restore();
      }
      if (opts.selected) {
        ctx.save();
        ctx.strokeStyle = '#ffe08a';
        ctx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.04);
        rrect(ctx, dx + 1, dy + 1, w - 2, h - 2, r);
        ctx.stroke();
        ctx.restore();
      }
      if (opts.badge) { ctx.save(); ctx.translate(dx, dy); drawBadge(ctx, opts.badge, w, h); ctx.restore(); }
      return;
    }

  // 图片索引：花牌/未知 code 一律用空白牌面兜底
  function normalizedCodeForImage(code) {
    const c = typeof code === 'string' ? code : '';
    // 只有真正有这张牌的素材时才算命中；否则返回 null 让调用方回退到程序化绘制。
    //
    // 两个例外：
    //   1) 花牌（f1~f8）素材库里没有（设计文档要求「基础牌库没有」），必须程序化绘制
    //   2) 白板（z7）素材是一张纯空白牌面（2014 字节），在屏幕上完全不可辨认，
    //      改用「空心双线蓝框」的程序化绘制 —— 真实麻将白板本来就是这个样子
    if (c === 'z7') return null;
    if (TILE_IMG[c] !== undefined) return c;
    return null;
  }

    const lift = fin(opts.lift, 0);
    const dim = cl01(opts.dim);
    const glow = typeof opts.glow === 'string' && opts.glow ? opts.glow : null;
    const selected = !!opts.selected;
    const badge = typeof opts.badge === 'string' ? opts.badge : null;
    const faceDown = !!opts.faceDown;
    const hover = !!opts.hover;

    // 细节档位：1 极小 / 2 中等 / 3 完整
    const lvl = w >= 44 ? 3 : w >= 26 ? 2 : 1;
    const small = lvl === 1;

    ctx.save();
    ctx.translate(x, y + lift);

    // 尺寸比例
    const edge = clamp(w * 0.08, 1.2, 6.5);        // 侧面厚度
    const rr = clamp(w * 0.08, 1.6, 8);            // 圆角 ≈ 边长 8%
    const fw = w - edge;
    const fh = h - edge;
    if (!(fw > 1) || !(fh > 1)) {
      ctx.restore();
      return;
    }
    const lw = clamp(Math.min(w, h) * 0.016, 1, 2); // 细描边 1~2px
    const s = Math.min(fw, fh);

    // 抬起落影
    if (lift < -2) {
      ctx.save();
      ctx.globalAlpha *= clamp(-lift / 16, 0.1, 0.34);
      ellipsePath(ctx, w * 0.5, -lift + h * 0.95, w * 0.42, Math.max(1.6, h * 0.055));
      ctx.fillStyle = '#0b0806';
      ctx.fill();
      ctx.restore();
    }

    // 外发光
    if (glow) {
      const gs = clamp(fin(opts.glowSize, w * 0.12), 1, w * 0.5);
      ctx.save();
      ctx.shadowColor = glow;
      ctx.shadowBlur = gs * 2.2;
      ctx.globalAlpha *= 0.55;
      rrect(ctx, 0.5, 0.5, w - 1, h - 1, rr);
      ctx.fillStyle = glow;
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha *= 0.85;
      rrect(ctx, -lw, -lw, w + lw * 2, h + lw * 2, rr + lw);
      ctx.strokeStyle = glow;
      ctx.lineWidth = clamp(w * 0.035, 1.2, 3);
      ctx.stroke();
      ctx.restore();
    }

    // ---- 1. 厚实体（侧面）----
    rrect(ctx, 0, 0, w, h, rr);
    ctx.fillStyle = PALETTE.tileSide;
    ctx.fill();
    // 右侧暗边：让厚度朝右下，光源在左上
    ctx.save();
    rrect(ctx, 0, 0, w, h, rr);
    ctx.clip();
    const sg = ctx.createLinearGradient(0, 0, w, 0);
    sg.addColorStop(0, 'rgba(255,250,235,0)');
    sg.addColorStop(0.62, 'rgba(255,250,235,0)');
    sg.addColorStop(1, 'rgba(90,68,42,0.30)');
    ctx.fillStyle = sg;
    ctx.fillRect(0, 0, w, h);
    const sg2 = ctx.createLinearGradient(0, 0, 0, h);
    sg2.addColorStop(0, 'rgba(255,250,235,0)');
    sg2.addColorStop(0.6, 'rgba(255,250,235,0)');
    sg2.addColorStop(1, 'rgba(74,54,32,0.34)');
    ctx.fillStyle = sg2;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
    rrect(ctx, 0.5, 0.5, w - 1, h - 1, rr);
    ctx.strokeStyle = 'rgba(26,19,12,0.92)';
    ctx.lineWidth = lw;
    ctx.stroke();

    // ---- 2. 牌面 ----
    const faceY = 0;
    if (faceDown) {
      drawTileBack(ctx, fw, fh, rr * 0.94, lw, lvl);
    } else {
      // 象牙白牌面：极轻的斜向渐变，避免纯白死板
      rrect(ctx, 0, faceY, fw, fh, rr * 0.94);
      const fg = ctx.createLinearGradient(0, 0, fw * 0.7, fh);
      fg.addColorStop(0, '#fdf8ec');
      fg.addColorStop(0.55, PALETTE.tileFace);
      fg.addColorStop(1, '#ece0c8');
      ctx.fillStyle = fg;
      ctx.fill();

      // 面内细节（裁剪在牌面内）
      ctx.save();
      rrect(ctx, 0, faceY, fw, fh, rr * 0.94);
      ctx.clip();

      // 上缘高光：厚实一条，读作塑料反射
      const hg = ctx.createLinearGradient(0, 0, 0, Math.max(2, fh * 0.20));
      hg.addColorStop(0, 'rgba(255,255,255,0.92)');
      hg.addColorStop(0.55, 'rgba(255,255,255,0.30)');
      hg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hg;
      ctx.fillRect(0, 0, fw, Math.max(2, fh * 0.20));

      // 左缘高光（窄）
      const lg = ctx.createLinearGradient(0, 0, Math.max(1.5, fw * 0.10), 0);
      lg.addColorStop(0, 'rgba(255,255,255,0.55)');
      lg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, Math.max(1.5, fw * 0.10), fh);

      // 右下内阴影：把牌面压出厚度
      const rg = ctx.createLinearGradient(fw * 0.72, fh * 0.72, fw, fh);
      rg.addColorStop(0, 'rgba(120,96,62,0)');
      rg.addColorStop(1, 'rgba(120,96,62,0.17)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, fw, fh);

      // 牌面内容（中心原点）
      ctx.save();
      ctx.translate(fw / 2, fh / 2 + fh * 0.005);
      if (lvl === 1) ctx.translate(0, fh * 0.01);
      if (code) drawTileFace(ctx, parseTileCode(code), fw, fh, lvl);
      else drawUnknownTileFace(ctx, fw, fh, lvl);
      ctx.restore();

      ctx.restore();

      // 面与体之间的阴影缝
      if (!small) {
        ctx.save();
        rrect(ctx, 0, faceY, fw, fh, rr * 0.94);
        ctx.strokeStyle = 'rgba(70,52,30,0.34)';
        ctx.lineWidth = Math.max(1, lw * 0.9);
        ctx.stroke();
        ctx.restore();
      }
      rrect(ctx, 0.4, 0.4, fw - 0.8, fh - 0.8, rr * 0.94);
      ctx.strokeStyle = 'rgba(30,22,14,0.9)';
      ctx.lineWidth = lw;
      ctx.stroke();
      void s;
    }

    // 变暗
    if (dim > 0) {
      ctx.save();
      rrect(ctx, 0, 0, w, h, rr);
      ctx.clip();
      ctx.fillStyle = 'rgba(14,11,8,' + (0.60 * dim).toFixed(3) + ')';
      ctx.fillRect(-1, -1, w + 2, h + 2);
      ctx.restore();
    }

    // hover：极淡金边，不抢牌面
    if (hover) {
      ctx.save();
      rrect(ctx, -0.5, -0.5, w + 1, h + 1, rr + 0.5);
      ctx.strokeStyle = 'rgba(240,207,138,0.75)';
      ctx.lineWidth = clamp(w * 0.024, 1, 2);
      ctx.stroke();
      ctx.restore();
    }

    // 组合角标
    if (badge) drawBadge(ctx, badge, w, h);

    // 选中描边
    if (selected) {
      ctx.save();
      const off = clamp(w * 0.04, 1.4, 2.6);
      rrect(ctx, -off, -off, w + off * 2, h + off * 2, rr + off);
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = clamp(w * 0.042, 1.8, 2.8);
      ctx.stroke();
      if (w >= 40) {
        const c = Math.max(3, w * 0.085);
        ctx.strokeStyle = PALETTE.ivory;
        ctx.lineWidth = clamp(w * 0.016, 1, 1.5);
        ctx.beginPath();
        const l = -off;
        const r = w + off;
        const b = h + off;
        ctx.moveTo(l, l + c); ctx.lineTo(l, l); ctx.lineTo(l + c, l);
        ctx.moveTo(r - c, l); ctx.lineTo(r, l); ctx.lineTo(r, l + c);
        ctx.moveTo(r, b - c); ctx.lineTo(r, b); ctx.lineTo(r - c, b);
        ctx.moveTo(l + c, b); ctx.lineTo(l, b); ctx.lineTo(l, b - c);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  /* ============================================================
   * 2) 敌人（俯视，中心点 + 大致直径）
   * ============================================================ */

  /* ============================================================
   * 2) 敌人
   * 统一美术语言：中国志怪 / 皮影纸偶
   *   - 一律「粗墨轮廓 + 大色块 + 一到两层细节 + 一个高亮记认点」
   *   - 轮廓朝向明确，40px 也能靠剪影认出
   *   - 所有细节分层用 R 做门槛，小尺寸不会糊成一团黑
   * ============================================================ */

  const INK = 'rgba(16,12,9,0.92)';
  const INK_SOFT = 'rgba(16,12,9,0.55)';

  // 统一的描边封装
  function inkLine(ctx, w) {
    ctx.strokeStyle = INK;
    ctx.lineWidth = w;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
  }

  function bodyLine(R, k) {
    return clamp(R * (k === undefined ? 0.052 : k), 1, 3.4);
  }

  /* ---------------- 纸偶 paper ---------------- */
  function ePaper(ctx, R, t, fl) {
    const lw = bodyLine(R);
    const paper = fc('#f4ead4', fl);
    const paperDim = fc('#cfc0a1', fl);
    const fold = fc('#a8916c', fl);
    const cr = fc('#c23a2c', fl);
    const gold = fc('#d8ab4e', fl);
    const bob = Math.sin(t * 1.9) * R * 0.055;
    const hi = R >= 18;
    const tiny = R < 13;

    ctx.save();
    ctx.translate(0, bob);

    // 背后的纸影：同一剪影右偏，读作「一层纸叠一层」
    ctx.save();
    ctx.globalAlpha *= 0.32;
    ctx.translate(R * 0.07, R * 0.05);
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.70);
    ctx.lineTo(R * 0.27, -R * 0.40);
    ctx.lineTo(R * 0.30, -R * 0.06);
    ctx.lineTo(R * 0.48, R * 0.76);
    ctx.lineTo(-R * 0.48, R * 0.76);
    ctx.lineTo(-R * 0.30, -R * 0.06);
    ctx.lineTo(-R * 0.27, -R * 0.40);
    ctx.closePath();
    ctx.fillStyle = '#3d2f1f';
    ctx.fill();
    ctx.restore();

    // 腿（细纸柱）—— 太小时省略
    if (!tiny) {
      inkLine(ctx, Math.max(1, lw * 0.8));
      ctx.beginPath();
      ctx.moveTo(-R * 0.17, R * 0.70);
      ctx.lineTo(-R * 0.21, R * 0.96);
      ctx.moveTo(R * 0.17, R * 0.70);
      ctx.lineTo(R * 0.21, R * 0.96);
      ctx.stroke();
    }

    // 长袍：A 字，纸灯形的硬折面
    ctx.beginPath();
    ctx.moveTo(-R * 0.42, R * 0.02);
    ctx.lineTo(-R * 0.19, -R * 0.10);
    ctx.lineTo(R * 0.19, -R * 0.10);
    ctx.lineTo(R * 0.42, R * 0.02);
    ctx.lineTo(R * 0.48, R * 0.76);
    ctx.lineTo(-R * 0.48, R * 0.76);
    ctx.closePath();
    ctx.fillStyle = paper;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();

    // 折面阴影：右半压暗 + 中央折痕
    if (R >= 12) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-R * 0.42, R * 0.02);
      ctx.lineTo(-R * 0.19, -R * 0.10);
      ctx.lineTo(R * 0.19, -R * 0.10);
      ctx.lineTo(R * 0.42, R * 0.02);
      ctx.lineTo(R * 0.48, R * 0.76);
      ctx.lineTo(-R * 0.48, R * 0.76);
      ctx.closePath();
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.10);
      ctx.lineTo(R * 0.48, R * 0.76);
      ctx.lineTo(0, R * 0.76);
      ctx.closePath();
      ctx.fillStyle = paperDim;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.08);
      ctx.lineTo(0, R * 0.74);
      ctx.strokeStyle = fold;
      ctx.lineWidth = Math.max(0.8, lw * 0.6);
      ctx.stroke();
      if (hi) {
        ctx.beginPath();
        ctx.moveTo(-R * 0.30, R * 0.10);
        ctx.lineTo(-R * 0.36, R * 0.74);
        ctx.moveTo(R * 0.30, R * 0.10);
        ctx.lineTo(R * 0.36, R * 0.74);
        ctx.strokeStyle = fold;
        ctx.lineWidth = Math.max(0.7, lw * 0.45);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 袖：左右下垂的折纸三角，带纸剪锯齿袖口 —— 小尺寸省略，避免糊成一团
    if (!tiny) {
      for (let s = -1; s <= 1; s += 2) {
        ctx.beginPath();
        ctx.moveTo(s * R * 0.34, R * 0.00);
        ctx.lineTo(s * R * 0.76, R * 0.16);
        ctx.lineTo(s * R * 0.62, R * 0.34);
        ctx.lineTo(s * R * 0.70, R * 0.46);
        ctx.lineTo(s * R * 0.36, R * 0.40);
        ctx.closePath();
        ctx.fillStyle = paperDim;
        ctx.fill();
        inkLine(ctx, lw * 0.85);
        ctx.stroke();
      }
    }

    // 头：八角纸片（不是圆，纸偶要有硬边）
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.72);
    ctx.lineTo(R * 0.20, -R * 0.62);
    ctx.lineTo(R * 0.28, -R * 0.40);
    ctx.lineTo(R * 0.19, -R * 0.16);
    ctx.lineTo(0, -R * 0.08);
    ctx.lineTo(-R * 0.19, -R * 0.16);
    ctx.lineTo(-R * 0.28, -R * 0.40);
    ctx.lineTo(-R * 0.20, -R * 0.62);
    ctx.closePath();
    ctx.fillStyle = paper;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();
    if (R >= 14) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.72);
      ctx.lineTo(R * 0.20, -R * 0.62);
      ctx.lineTo(R * 0.28, -R * 0.40);
      ctx.lineTo(R * 0.19, -R * 0.16);
      ctx.lineTo(0, -R * 0.08);
      ctx.closePath();
      ctx.fillStyle = paperDim;
      ctx.fill();
      ctx.restore();
    }

    // 额头朱红符纸（竖条 + 金朱符文）—— 这张符是纸偶唯一的记忆点，小尺寸也必须保留
    const cw = R * (tiny ? 0.28 : 0.22);
    const ch = R * (tiny ? 0.38 : 0.30);
    const cyTop = -R * (tiny ? 0.74 : 0.70);
    rrect(ctx, -cw / 2, cyTop, cw, ch, cw * 0.10);
    ctx.fillStyle = cr;
    ctx.fill();
    inkLine(ctx, Math.max(0.7, lw * 0.45));
    ctx.stroke();
    if (R >= 16) {
      ctx.strokeStyle = gold;
      ctx.lineWidth = Math.max(1, R * 0.032);
      ctx.beginPath();
      ctx.moveTo(0, cyTop + ch * 0.20);
      ctx.lineTo(0, cyTop + ch * 0.80);
      ctx.moveTo(-cw * 0.26, cyTop + ch * 0.36);
      ctx.lineTo(cw * 0.26, cyTop + ch * 0.36);
      ctx.moveTo(-cw * 0.22, cyTop + ch * 0.64);
      ctx.lineTo(cw * 0.22, cyTop + ch * 0.64);
      ctx.stroke();
    }

    // 眼：纸人惯用的两道斜切口
    if (R >= 9) {
      ctx.strokeStyle = fc('#2a2318', fl);
      ctx.lineWidth = Math.max(1.1, R * (R >= 22 ? 0.045 : 0.07));
      ctx.beginPath();
      ctx.moveTo(-R * 0.19, -R * 0.34);
      ctx.lineTo(-R * 0.05, -R * 0.26);
      ctx.moveTo(R * 0.19, -R * 0.34);
      ctx.lineTo(R * 0.05, -R * 0.26);
      ctx.stroke();
    }

    ctx.restore();
  }

  /* ---------------- 急行鼠 rat ---------------- */
  // 身体剪影（供本体 + 残影复用），ox 为水平位移
  function ratBodyPath(ctx, R, ox, sc) {
    ctx.save();
    ctx.translate(ox, 0);
    ctx.scale(sc, sc);
    ctx.beginPath();
    ctx.moveTo(-R * 0.62, R * 0.10);
    ctx.quadraticCurveTo(-R * 0.66, -R * 0.26, -R * 0.24, -R * 0.28);
    ctx.quadraticCurveTo(R * 0.18, -R * 0.30, R * 0.46, R * 0.02);
    ctx.quadraticCurveTo(R * 0.54, R * 0.34, R * 0.10, R * 0.42);
    ctx.quadraticCurveTo(-R * 0.34, R * 0.48, -R * 0.62, R * 0.10);
    ctx.closePath();
    ctx.restore();
  }

  function eRat(ctx, R, t, fl) {
    const lw = bodyLine(R, 0.048);
    const fur = fc('#8d7a63', fl);
    const furD = fc('#5b4c3b', fl);
    const furL = fc('#b3a088', fl);
    const step = Math.sin(t * 12) * R * 0.05;
    const hi = R >= 16;

    ctx.save();
    ctx.translate(0, Math.sin(t * 12) * R * 0.012);

    // 速度残影（两层，越远越淡）
    for (let i = 2; i >= 1; i--) {
      ctx.save();
      ctx.globalAlpha *= i === 2 ? 0.13 : 0.22;
      ratBodyPath(ctx, R, -R * (0.30 + i * 0.26), 1 - i * 0.05);
      ctx.fillStyle = furD;
      ctx.fill();
      ctx.restore();
    }
    // 速度线
    ctx.save();
    ctx.globalAlpha *= 0.42;
    ctx.strokeStyle = '#c9d8dd';
    ctx.lineWidth = Math.max(0.9, R * 0.042);
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const y = -R * 0.16 + i * R * 0.24;
      ctx.moveTo(-R * (1.18 + (i % 2) * 0.18), y);
      ctx.lineTo(-R * 0.74, y);
    }
    ctx.stroke();
    ctx.restore();

    // 尾巴：从尾根甩到身后，末端细
    const tw = Math.sin(t * 7) * R * 0.12;
    ctx.strokeStyle = furD;
    ctx.lineWidth = clamp(R * 0.085, 1.2, 3.4);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-R * 0.60, R * 0.16);
    ctx.bezierCurveTo(-R * 0.95, R * 0.30 + tw, -R * 1.20, R * 0.02 + tw, -R * 1.36, -R * 0.24 + tw);
    ctx.stroke();
    ctx.lineWidth = clamp(R * 0.045, 0.8, 2);
    ctx.beginPath();
    ctx.moveTo(-R * 1.24, -R * 0.12 + tw);
    ctx.lineTo(-R * 1.40, -R * 0.26 + tw);
    ctx.stroke();

    // 后腿（蹬地）
    inkLine(ctx, Math.max(1, lw * 1.15));
    ctx.beginPath();
    ctx.moveTo(-R * 0.42, R * 0.30);
    ctx.lineTo(-R * 0.62, R * 0.56 + step * 0.3);
    ctx.lineTo(-R * 0.52, R * 0.74);
    ctx.moveTo(-R * 0.16, R * 0.34);
    ctx.lineTo(-R * 0.20, R * 0.62 - step * 0.3);
    ctx.lineTo(-R * 0.08, R * 0.74);
    ctx.stroke();

    // 身体
    ratBodyPath(ctx, R, 0, 1);
    ctx.fillStyle = fur;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();
    // 背脊暗带 + 腹部亮
    if (R >= 13) {
      ctx.save();
      ratBodyPath(ctx, R, 0, 1);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(-R * 0.66, -R * 0.10);
      ctx.quadraticCurveTo(0, -R * 0.36, R * 0.52, -R * 0.02);
      ctx.lineTo(R * 0.52, -R * 0.34);
      ctx.lineTo(-R * 0.66, -R * 0.34);
      ctx.closePath();
      ctx.fillStyle = furD;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(0, R * 0.34, R * 0.42, R * 0.14, 0, 0, TAU);
      ctx.fillStyle = furL;
      ctx.fill();
      ctx.restore();
    }

    // 前腿
    inkLine(ctx, Math.max(1, lw * 1.05));
    ctx.beginPath();
    ctx.moveTo(R * 0.22, R * 0.32);
    ctx.lineTo(R * 0.30, R * 0.60 - step * 0.3);
    ctx.lineTo(R * 0.44, R * 0.74);
    ctx.moveTo(R * 0.42, R * 0.26);
    ctx.lineTo(R * 0.56, R * 0.54 + step * 0.3);
    ctx.lineTo(R * 0.70, R * 0.72);
    ctx.stroke();

    // 头（前伸，吻部上翘）
    ctx.save();
    ctx.translate(R * 0.58, -R * 0.06);
    // 耳
    ctx.beginPath();
    ctx.moveTo(-R * 0.02, -R * 0.20);
    ctx.quadraticCurveTo(-R * 0.14, -R * 0.44, R * 0.10, -R * 0.34);
    ctx.closePath();
    ctx.fillStyle = furD;
    ctx.fill();
    inkLine(ctx, Math.max(0.8, lw * 0.7));
    ctx.stroke();
    // 头颅 + 吻
    ctx.beginPath();
    ctx.moveTo(-R * 0.22, -R * 0.12);
    ctx.quadraticCurveTo(R * 0.04, -R * 0.26, R * 0.20, -R * 0.06);
    ctx.lineTo(R * 0.46, R * 0.02);
    ctx.lineTo(R * 0.20, R * 0.14);
    ctx.quadraticCurveTo(-R * 0.04, R * 0.22, -R * 0.22, R * 0.12);
    ctx.closePath();
    ctx.fillStyle = fur;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();
    // 鼻尖
    circlePath(ctx, R * 0.40, R * 0.03, Math.max(0.8, R * 0.038));
    ctx.fillStyle = fc('#241c14', fl);
    ctx.fill();
    // 眼（凶相：小圆 + 斜眉）
    circlePath(ctx, R * 0.06, -R * 0.07, Math.max(1, R * 0.052));
    ctx.fillStyle = fc('#241c14', fl);
    ctx.fill();
    if (R >= 15) {
      ctx.strokeStyle = fc('#241c14', fl);
      ctx.lineWidth = Math.max(1, R * 0.03);
      ctx.beginPath();
      ctx.moveTo(-R * 0.02, -R * 0.17);
      ctx.lineTo(R * 0.15, -R * 0.11);
      ctx.stroke();
    }
    // 须
    if (hi) {
      ctx.strokeStyle = 'rgba(40,30,20,0.7)';
      ctx.lineWidth = Math.max(0.6, R * 0.018);
      ctx.beginPath();
      ctx.moveTo(R * 0.36, R * 0.02);
      ctx.lineTo(R * 0.72, -R * 0.10);
      ctx.moveTo(R * 0.36, R * 0.07);
      ctx.lineTo(R * 0.70, R * 0.12);
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore();
  }

  /* ---------------- 铁甲龟 turtle ---------------- */
  const TURTLE_LEGS = [[-0.60, 0.42], [0.46, 0.44], [-0.62, 0.02], [0.48, 0.02]];

  function eTurtle(ctx, R, t, fl) {
    const lw = bodyLine(R, 0.058);
    const shell = fc('#25503c', fl);
    const shellD = fc('#163325', fl);
    const plate = fc('#4d8a68', fl);
    const metal = fc('#9aa7a0', fl);
    const gold = fc('#d8ab4e', fl);
    const slow = Math.sin(t * 1.0) * R * 0.018;
    const hi = R >= 16;

    ctx.save();
    ctx.translate(0, slow);

    // 四足（短粗，带爪）
    ctx.fillStyle = shell;
    inkLine(ctx, lw * 0.85);
    for (let i = 0; i < TURTLE_LEGS.length; i++) {
      const lx = TURTLE_LEGS[i][0] * R;
      const ly = TURTLE_LEGS[i][1] * R;
      const swing = Math.sin(t * 1.6 + i * 1.7) * R * 0.02;
      rrect(ctx, lx, ly, R * 0.28, R * 0.24, R * 0.09);
      ctx.fill();
      ctx.stroke();
      // 爪尖
      if (hi) {
        ctx.beginPath();
        const dx = lx < 0 ? -R * 0.17 : R * 0.28;
        ctx.moveTo(lx + dx, ly + R * 0.06);
        ctx.lineTo(lx + dx + (lx < 0 ? -R * 0.06 : R * 0.06), ly + R * 0.06 + swing);
        ctx.lineTo(lx + dx, ly + R * 0.14);
        ctx.closePath();
        ctx.fillStyle = metal;
        ctx.fill();
      }
    }

    // 尾
    ctx.beginPath();
    ctx.moveTo(-R * 0.72, R * 0.20);
    ctx.lineTo(-R * 0.94, R * 0.30);
    ctx.lineTo(-R * 0.70, R * 0.36);
    ctx.closePath();
    ctx.fillStyle = shellD;
    ctx.fill();
    inkLine(ctx, Math.max(0.8, lw * 0.7));
    ctx.stroke();

    // 头（伸出，带铁额甲）
    ctx.save();
    ctx.translate(R * 0.68, R * 0.08);
    ellipsePath(ctx, 0, 0, R * 0.24, R * 0.19, -0.08);
    ctx.fillStyle = shellD;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();
    // 额甲
    ctx.beginPath();
    ctx.moveTo(-R * 0.18, -R * 0.10);
    ctx.lineTo(R * 0.16, -R * 0.14);
    ctx.lineTo(R * 0.06, R * 0.02);
    ctx.lineTo(-R * 0.18, R * 0.02);
    ctx.closePath();
    ctx.fillStyle = metal;
    ctx.fill();
    ctx.strokeStyle = INK_SOFT;
    ctx.lineWidth = Math.max(0.6, lw * 0.5);
    ctx.stroke();
    // 金眼
    circlePath(ctx, R * 0.06, -R * 0.02, Math.max(1, R * 0.045));
    ctx.fillStyle = gold;
    ctx.fill();
    ctx.restore();

    // 龟壳（拱形，不是正圆）
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-R * 0.84, R * 0.20);
    ctx.quadraticCurveTo(-R * 0.86, -R * 0.44, -R * 0.30, -R * 0.58);
    ctx.quadraticCurveTo(R * 0.10, -R * 0.66, R * 0.44, -R * 0.44);
    ctx.quadraticCurveTo(R * 0.86, -R * 0.18, R * 0.80, R * 0.20);
    ctx.quadraticCurveTo(R * 0.30, R * 0.40, -R * 0.30, R * 0.36);
    ctx.closePath();
    ctx.fillStyle = shell;
    ctx.fill();

    // 壳内金属瓦片
    ctx.save();
    ctx.clip();
    const cols = [-0.40, 0.02, 0.44];
    const rows = [-0.30, 0.02, 0.30];
    for (let ci = 0; ci < 3; ci++) {
      for (let ri = 0; ri < 3; ri++) {
        const px = cols[ci] * R;
        const py = rows[ri] * R;
        const isCenter = ci === 1 && ri === 1;
        rrect(ctx, px - R * 0.19, py - R * 0.135, R * 0.38, R * 0.27, R * 0.055);
        ctx.fillStyle = isCenter ? plate : (ci + ri) % 2 ? shellD : plate;
        ctx.globalAlpha *= 0.92;
        ctx.fill();
        ctx.globalAlpha /= 0.92;
        ctx.strokeStyle = 'rgba(10,26,18,0.75)';
        ctx.lineWidth = Math.max(0.7, lw * 0.5);
        ctx.stroke();
        // 瓦片上缘高光 + 铆钉
        if (hi) {
          ctx.beginPath();
          ctx.moveTo(px - R * 0.16, py - R * 0.10);
          ctx.lineTo(px + R * 0.16, py - R * 0.10);
          ctx.strokeStyle = 'rgba(180,230,200,0.30)';
          ctx.lineWidth = Math.max(0.8, R * 0.022);
          ctx.stroke();
          circlePath(ctx, px - R * 0.13, py + R * 0.085, Math.max(0.7, R * 0.022));
          ctx.fillStyle = 'rgba(216,171,78,0.85)';
          ctx.fill();
          circlePath(ctx, px + R * 0.13, py + R * 0.085, Math.max(0.7, R * 0.022));
          ctx.fill();
        }
      }
    }
    // 壳面弧度阴影（上亮下暗）
    const dg = ctx.createLinearGradient(0, -R * 0.6, 0, R * 0.4);
    dg.addColorStop(0, 'rgba(190,235,205,0.16)');
    dg.addColorStop(0.55, 'rgba(0,0,0,0)');
    dg.addColorStop(1, 'rgba(4,16,10,0.35)');
    ctx.fillStyle = dg;
    ctx.fillRect(-R, -R, R * 2, R * 2);
    ctx.restore();

    inkLine(ctx, lw);
    ctx.beginPath();
    ctx.moveTo(-R * 0.84, R * 0.20);
    ctx.quadraticCurveTo(-R * 0.86, -R * 0.44, -R * 0.30, -R * 0.58);
    ctx.quadraticCurveTo(R * 0.10, -R * 0.66, R * 0.44, -R * 0.44);
    ctx.quadraticCurveTo(R * 0.86, -R * 0.18, R * 0.80, R * 0.20);
    ctx.quadraticCurveTo(R * 0.30, R * 0.40, -R * 0.30, R * 0.36);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // 壳缘尖钉
    if (hi) {
      ctx.fillStyle = metal;
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(0.6, lw * 0.45);
      const spikes = [-0.66, -0.16, 0.34, 0.72];
      for (let i = 0; i < spikes.length; i++) {
        const sx = spikes[i] * R;
        const sy = R * 0.31 - Math.abs(spikes[i]) * R * 0.05;
        ctx.beginPath();
        ctx.moveTo(sx - R * 0.05, sy);
        ctx.lineTo(sx, sy + R * 0.13);
        ctx.lineTo(sx + R * 0.05, sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /* ---------------- 分裂兽 / 小分裂兽 ---------------- */
  // 分裂兽：一大团（上窄下宽），带中央分裂缝
  function slimePath(ctx, R, t, breathe, squash, segs) {
    const n = segs || 10;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i / n) * TAU;
      const wob = 1 + Math.sin(t * 3.0 + i * 1.9) * 0.055;
      const x = Math.cos(a) * R * 0.82 * wob * breathe;
      // 上窄下宽：越靠下越胖
      const fat = 1 + Math.max(0, Math.sin(a)) * 0.14;
      const y = Math.sin(a) * R * 0.72 * wob * squash * fat + R * 0.05;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  // 小分裂兽：两个并排的小团（刚分裂出来的两半），剪影与分裂兽完全不同
  function slimePairPath(ctx, R, t, breathe, squash, which) {
    const n = 9;
    const side = which ? 1 : -1;
    const cx = side * R * 0.30;
    const cr = R * 0.42;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (i / n) * TAU;
      const wob = 1 + Math.sin(t * 3.4 + i * 2.1 + side) * 0.07;
      const x = cx + Math.cos(a) * cr * wob * breathe;
      const y = Math.sin(a) * cr * 0.92 * wob * squash + R * 0.16;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function eSlime(ctx, R, t, fl, isMini) {
    const lw = bodyLine(R, isMini ? 0.06 : 0.055);
    const body = fc(isMini ? '#b04a72' : '#8e3260', fl);
    const bodyD = fc(isMini ? '#7a2b4e' : '#5a1c3c', fl);
    const core = fc('#ff6b7a', fl);
    const core2 = fc('#c0304f', fl);
    const breathe = 1 + Math.sin(t * 2.5) * 0.055;
    const squash = 1 / breathe;
    const hi = R >= 15;

    ctx.save();

    if (isMini) {
      // ---- 小分裂兽：两个并排的核团，中间一道暗缝 ----
      ctx.save();
      ctx.globalAlpha *= 0.26;
      slimePairPath(ctx, R * 1.07, t, breathe, squash, 0);
      ctx.fillStyle = body;
      ctx.fill();
      slimePairPath(ctx, R * 1.07, t, breathe, squash, 1);
      ctx.fill();
      ctx.restore();

      for (let side = 0; side <= 1; side++) {
        slimePairPath(ctx, R, t, breathe, squash, side);
        ctx.fillStyle = side ? body : bodyD;
        ctx.fill();
        inkLine(ctx, lw);
        ctx.stroke();
      }

      // 两半各一颗核 + 各一只眼
      ctx.save();
      slimePairPath(ctx, R, t, breathe, squash, 0);
      ctx.clip();
      circlePath(ctx, -R * 0.30, R * 0.12, R * 0.14);
      ctx.fillStyle = core;
      ctx.fill();
      ctx.restore();
      ctx.save();
      slimePairPath(ctx, R, t, breathe, squash, 1);
      ctx.clip();
      circlePath(ctx, R * 0.30, R * 0.12, R * 0.14);
      ctx.fillStyle = core;
      ctx.fill();
      ctx.restore();
      // 高光
      ctx.save();
      ctx.globalAlpha *= 0.40;
      ellipsePath(ctx, -R * 0.38, R * 0.02, R * 0.11, R * 0.06, -0.5);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ellipsePath(ctx, R * 0.22, R * 0.02, R * 0.11, R * 0.06, -0.5);
      ctx.fill();
      ctx.restore();
      if (hi) {
        for (let s = -1; s <= 1; s += 2) {
          ellipsePath(ctx, s * R * 0.30, R * 0.04, R * 0.05, R * 0.068, 0);
          ctx.fillStyle = fc('#2a0d18', fl);
          ctx.fill();
        }
      } else {
        circlePath(ctx, -R * 0.30, R * 0.04, Math.max(0.7, R * 0.065));
        ctx.fillStyle = fc('#2a0d18', fl);
        ctx.fill();
        circlePath(ctx, R * 0.30, R * 0.04, Math.max(0.7, R * 0.065));
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    // ---- 分裂兽：单一大团 + 中央分裂缝 ----
    ctx.save();
    ctx.globalAlpha *= 0.24;
    slimePath(ctx, R * 1.06, t, breathe, squash, 10);
    ctx.fillStyle = body;
    ctx.fill();
    ctx.restore();

    slimePath(ctx, R, t, breathe, squash, 10);
    ctx.fillStyle = body;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();

    // 体内两颗核 + 分裂缝
    ctx.save();
    slimePath(ctx, R, t, breathe, squash, 10);
    ctx.clip();
    const swing = Math.sin(t * 2.0) * R * 0.05;
    circlePath(ctx, -R * 0.20 + swing, -R * 0.02, R * 0.15);
    ctx.fillStyle = core;
    ctx.fill();
    ctx.save();
    ctx.globalAlpha *= 0.5;
    circlePath(ctx, -R * 0.20 + swing, -R * 0.02, R * 0.24);
    ctx.strokeStyle = core;
    ctx.lineWidth = Math.max(1, lw * 0.5);
    ctx.stroke();
    ctx.restore();
    circlePath(ctx, R * 0.24 - swing, R * 0.10, R * 0.10);
    ctx.fillStyle = core2;
    ctx.fill();

    // 分裂缝：把身体一分为二
    const gap = R * (0.03 + 0.012 * (0.5 + 0.5 * Math.sin(t * 2.4)));
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.80);
    ctx.quadraticCurveTo(gap * 2, 0, 0, R * 0.82);
    ctx.strokeStyle = core2;
    ctx.lineWidth = Math.max(1, R * 0.055);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,190,200,0.55)';
    ctx.lineWidth = Math.max(0.6, R * 0.022);
    ctx.stroke();

    ctx.save();
    ctx.globalAlpha *= 0.42;
    ellipsePath(ctx, -R * 0.26, -R * 0.30, R * 0.19, R * 0.10, -0.55);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalAlpha *= 0.20;
    ellipsePath(ctx, R * 0.16, R * 0.42, R * 0.26, R * 0.09, 0);
    ctx.fillStyle = '#ffd9e2';
    ctx.fill();
    ctx.restore();
    ctx.restore();

    // 眼
    if (hi) {
      for (let s = -1; s <= 1; s += 2) {
        ellipsePath(ctx, s * R * 0.17, -R * 0.34, R * 0.055, R * 0.075, 0);
        ctx.fillStyle = fc('#2a0d18', fl);
        ctx.fill();
      }
    } else {
      circlePath(ctx, -R * 0.16, -R * 0.34, Math.max(0.7, R * 0.07));
      ctx.fillStyle = fc('#2a0d18', fl);
      ctx.fill();
      circlePath(ctx, R * 0.16, -R * 0.34, Math.max(0.7, R * 0.07));
      ctx.fill();
    }

    ctx.restore();
  }

  /* ---------------- 干扰者 jammer ---------------- */
  function eJammer(ctx, R, t, fl) {
    const baseA = ctx.globalAlpha;
    const lw = bodyLine(R, 0.05);
    const mask = fc('#6d7d8c', fl);
    const maskD = fc('#3d4c5a', fl);
    const maskL = fc('#93a5b3', fl);
    const iv = fc('#e6eef2', fl);
    const glow = fc('#7fbcd8', fl);
    const bob = Math.sin(t * 1.6) * R * 0.05;
    const hi = R >= 15;

    ctx.save();
    // 向外扩散的声波
    for (let i = 0; i < 3; i++) {
      const p = (t * 0.4 + i / 3) % 1;
      ctx.globalAlpha = baseA * (1 - p) * 0.34;
      circlePath(ctx, 0, 0, R * (0.62 + p * 1.02));
      ctx.strokeStyle = glow;
      ctx.lineWidth = Math.max(0.8, R * 0.04 * (1 - p) + 0.4);
      ctx.stroke();
    }
    ctx.globalAlpha = baseA;
    ctx.translate(0, bob);

    // 灵体下身（渐隐的锥形）
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-R * 0.34, R * 0.18);
    ctx.quadraticCurveTo(-R * 0.30, R * 0.72, -R * 0.10, R * 0.96);
    ctx.quadraticCurveTo(0, R * 0.80, R * 0.10, R * 0.96);
    ctx.quadraticCurveTo(R * 0.30, R * 0.72, R * 0.34, R * 0.18);
    ctx.closePath();
    ctx.globalAlpha = baseA * 0.42;
    ctx.fillStyle = mask;
    ctx.fill();
    ctx.globalAlpha = baseA;
    ctx.restore();

    // 飘带
    for (let i = -1; i <= 1; i++) {
      const ph = t * 2.0 + i * 1.3;
      ctx.beginPath();
      ctx.moveTo(i * R * 0.20, R * 0.22);
      ctx.bezierCurveTo(
        i * R * 0.20 + Math.sin(ph) * R * 0.20, R * 0.52,
        i * R * 0.30 + Math.sin(ph + 1) * R * 0.24, R * 0.78,
        i * R * 0.18 + Math.sin(ph + 2) * R * 0.20, R * 1.02
      );
      ctx.strokeStyle = fc('#5c9fbd', fl);
      ctx.lineWidth = clamp(R * 0.075, 1.2, 3.2);
      ctx.lineCap = 'round';
      ctx.stroke();
      if (hi) {
        ctx.strokeStyle = 'rgba(180,225,240,0.55)';
        ctx.lineWidth = clamp(R * 0.026, 0.7, 1.4);
        ctx.stroke();
      }
    }

    // 面具（上宽下尖，带额脊）
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.72);
    ctx.lineTo(R * 0.42, -R * 0.36);
    ctx.lineTo(R * 0.40, R * 0.08);
    ctx.quadraticCurveTo(R * 0.26, R * 0.44, 0, R * 0.60);
    ctx.quadraticCurveTo(-R * 0.26, R * 0.44, -R * 0.40, R * 0.08);
    ctx.lineTo(-R * 0.42, -R * 0.36);
    ctx.closePath();
    ctx.fillStyle = mask;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();

    // 面具左半暗面
    if (R >= 12) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.72);
      ctx.lineTo(R * 0.42, -R * 0.36);
      ctx.lineTo(R * 0.40, R * 0.08);
      ctx.quadraticCurveTo(R * 0.26, R * 0.44, 0, R * 0.60);
      ctx.closePath();
      ctx.fillStyle = maskD;
      ctx.fill();
      ctx.restore();
    }

    // 额脊（一道亮线，皮影味）
    ctx.strokeStyle = maskL;
    ctx.lineWidth = Math.max(1, R * 0.032);
    ctx.beginPath();
    ctx.moveTo(-R * 0.30, -R * 0.44);
    ctx.quadraticCurveTo(0, -R * 0.58, R * 0.30, -R * 0.44);
    ctx.stroke();

    // 眼：空洞的斜切槽
    for (let s = -1; s <= 1; s += 2) {
      ctx.save();
      ctx.translate(s * R * 0.185, -R * 0.16);
      ctx.rotate(s * 0.26);
      rrect(ctx, -R * 0.135, -R * 0.052, R * 0.27, R * 0.104, R * 0.045);
      ctx.fillStyle = fc('#111a20', fl);
      ctx.fill();
      if (hi) {
        rrect(ctx, -R * 0.115, -R * 0.030, R * 0.16, R * 0.032, R * 0.016);
        ctx.fillStyle = 'rgba(150,205,230,0.75)';
        ctx.fill();
      }
      ctx.restore();
    }

    // 口：竖缝 + 两道横齿
    ctx.strokeStyle = fc('#111a20', fl);
    ctx.lineWidth = clamp(R * 0.05, 1, 2.4);
    ctx.beginPath();
    ctx.moveTo(0, R * 0.06);
    ctx.lineTo(0, R * 0.36);
    ctx.stroke();
    if (hi) {
      ctx.lineWidth = clamp(R * 0.026, 0.8, 1.4);
      ctx.beginPath();
      ctx.moveTo(-R * 0.11, R * 0.16);
      ctx.lineTo(R * 0.11, R * 0.16);
      ctx.moveTo(-R * 0.09, R * 0.26);
      ctx.lineTo(R * 0.09, R * 0.26);
      ctx.stroke();
    }
    // 面具上的朱砂记
    if (hi) {
      circlePath(ctx, 0, -R * 0.44, R * 0.035);
      ctx.fillStyle = fc('#b5382c', fl);
      ctx.fill();
    }
    void iv;

    ctx.restore();
  }

  /* ---------------- 迷雾妖 mirage ---------------- */
  const MIRAGE_BLOBS = [
    [0, -0.48, 0.30], [-0.26, -0.10, 0.30], [0.26, -0.08, 0.28],
    [0, 0.10, 0.40], [-0.30, 0.40, 0.26], [0.28, 0.42, 0.24],
    [0, 0.56, 0.30]
  ];

  function eMirage(ctx, R, t, fl) {
    const baseA = ctx.globalAlpha;
    const fog = fc('#b9d2dc', fl);
    const fogD = fc('#7d9aa8', fl);
    const drift = Math.sin(t * 0.85) * R * 0.05;
    const hi = R >= 14;

    ctx.save();
    ctx.translate(drift, Math.cos(t * 0.7) * R * 0.035);

    // 人形剪影：肩宽、下摆散开，边缘用多层低 alpha 虚化
    for (let k = 0; k < 3; k++) {
      const spread = 1 + k * 0.10;
      ctx.save();
      ctx.globalAlpha = baseA * (0.30 - k * 0.08);
      ctx.beginPath();
      ctx.moveTo(0, -R * 0.74);
      ctx.quadraticCurveTo(R * 0.22, -R * 0.78, R * 0.26, -R * 0.54);
      ctx.quadraticCurveTo(R * 0.44, -R * 0.40, R * 0.42, -R * 0.02);
      ctx.quadraticCurveTo(R * 0.56, R * 0.52, R * 0.30, R * 0.86);
      ctx.quadraticCurveTo(0, R * 0.94, -R * 0.30, R * 0.86);
      ctx.quadraticCurveTo(-R * 0.56 * spread, R * 0.52, -R * 0.42, -R * 0.02);
      ctx.quadraticCurveTo(-R * 0.44, -R * 0.40, -R * 0.26, -R * 0.54);
      ctx.quadraticCurveTo(-R * 0.22, -R * 0.78, 0, -R * 0.74);
      ctx.closePath();
      ctx.fillStyle = k === 0 ? fog : fogD;
      ctx.fill();
      ctx.restore();
    }

    // 雾团（进一步柔化边缘）
    for (let i = 0; i < MIRAGE_BLOBS.length; i++) {
      const b = MIRAGE_BLOBS[i];
      const w = 1 + Math.sin(t * 1.2 + i * 1.1) * 0.10;
      ctx.save();
      ctx.globalAlpha = baseA * (0.11 + (i % 3) * 0.02);
      circlePath(ctx, b[0] * R + Math.sin(t * 0.8 + i) * R * 0.035, b[1] * R, b[2] * R * w);
      ctx.fillStyle = fog;
      ctx.fill();
      ctx.restore();
    }

    // 两个亮眼（唯一的高对比点）
    ctx.save();
    ctx.globalAlpha = baseA * 0.92;
    for (let s = -1; s <= 1; s += 2) {
      ellipsePath(ctx, s * R * 0.115, -R * 0.44, R * 0.055, R * 0.032, s * 0.16);
      ctx.fillStyle = fc('#eaf7ff', fl);
      ctx.fill();
    }
    ctx.restore();
    if (hi) {
      // 眼下的冷光
      ctx.save();
      ctx.globalAlpha = baseA * 0.22;
      ellipsePath(ctx, 0, -R * 0.40, R * 0.24, R * 0.14, 0);
      ctx.fillStyle = '#cfeaff';
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  /* ---------------- 洗牌妖 shuffle（首领） ---------------- */
  function eShuffle(ctx, R, t, fl) {
    const baseA = ctx.globalAlpha;
    const lw = bodyLine(R, 0.05);
    const gold = fc('#d8ab4e', fl);
    const goldD = fc('#95701f', fl);
    const goldL = fc('#f2d99a', fl);
    const iv = fc('#f4ead4', fl);
    const cr = fc('#b5382c', fl);
    const hi = R >= 20;

    ctx.save();
    // 光环
    ctx.save();
    ctx.globalAlpha = baseA * (0.14 + 0.08 * Math.sin(t * 2.2));
    circlePath(ctx, 0, 0, R * 1.02);
    ctx.fillStyle = gold;
    ctx.fill();
    ctx.restore();

    // 收拢在头顶的旋转小牌（先画，让人物压住）
    const tw = R * 0.21;
    const th = R * 0.28;
    for (let i = 0; i < 5; i++) {
      const a = t * 0.85 + (i * TAU) / 5;
      const px = Math.cos(a) * R * 0.84;
      const py = -R * 0.70 + Math.sin(a) * R * 0.20;
      const depth = Math.sin(a) * 0.5 + 0.5;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.cos(a) * 0.55);
      ctx.globalAlpha = baseA * (0.55 + depth * 0.45);
      // 小牌：象牙面 + 深描边 + 一个点数
      rrect(ctx, -tw / 2, -th / 2, tw, th, tw * 0.16);
      ctx.fillStyle = iv;
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(0.8, R * 0.022);
      ctx.stroke();
      // 小牌上的点：红 / 蓝交替
      const dotC = i % 2 ? fc('#2f6f9e', fl) : cr;
      circlePath(ctx, 0, -th * 0.14, tw * 0.15);
      ctx.fillStyle = dotC;
      ctx.fill();
      circlePath(ctx, 0, th * 0.18, tw * 0.11);
      ctx.fillStyle = dotC;
      ctx.globalAlpha *= 0.8;
      ctx.fill();
      ctx.restore();
    }

    // 袍：下摆张开的巫祝长袍
    ctx.beginPath();
    ctx.moveTo(-R * 0.30, -R * 0.06);
    ctx.quadraticCurveTo(-R * 0.36, R * 0.46, -R * 0.60, R * 0.86);
    ctx.quadraticCurveTo(0, R * 0.96, R * 0.60, R * 0.86);
    ctx.quadraticCurveTo(R * 0.36, R * 0.46, R * 0.30, -R * 0.06);
    ctx.closePath();
    ctx.fillStyle = gold;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();

    // 袍的暗面 + 金纹
    if (R >= 13) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-R * 0.30, -R * 0.06);
      ctx.quadraticCurveTo(-R * 0.36, R * 0.46, -R * 0.60, R * 0.86);
      ctx.quadraticCurveTo(0, R * 0.96, R * 0.60, R * 0.86);
      ctx.quadraticCurveTo(R * 0.36, R * 0.46, R * 0.30, -R * 0.06);
      ctx.closePath();
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(R * 0.02, -R * 0.06);
      ctx.quadraticCurveTo(R * 0.10, R * 0.50, R * 0.34, R * 0.92);
      ctx.lineTo(R * 0.70, R * 0.92);
      ctx.lineTo(R * 0.70, -R * 0.10);
      ctx.closePath();
      ctx.fillStyle = goldD;
      ctx.fill();
      // 下摆回纹
      ctx.globalAlpha *= 0.65;
      ctx.strokeStyle = goldL;
      ctx.lineWidth = Math.max(0.8, R * 0.02);
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-R * 0.44 + i * R * 0.34, R * 0.80);
        ctx.lineTo(-R * 0.40 + i * R * 0.34, R * 0.66);
        ctx.lineTo(-R * 0.28 + i * R * 0.34, R * 0.66);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 腰带
    rrect(ctx, -R * 0.32, R * 0.20, R * 0.64, R * 0.12, R * 0.03);
    ctx.fillStyle = cr;
    ctx.fill();
    inkLine(ctx, Math.max(0.8, lw * 0.6));
    ctx.stroke();

    // 宽袖（两只，向两侧张开）
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(s * R * 0.24, -R * 0.02);
      ctx.quadraticCurveTo(s * R * 0.72, R * 0.02, s * R * 0.86, R * 0.30);
      ctx.quadraticCurveTo(s * R * 0.72, R * 0.46, s * R * 0.46, R * 0.30);
      ctx.quadraticCurveTo(s * R * 0.32, R * 0.16, s * R * 0.24, -R * 0.02);
      ctx.closePath();
      ctx.fillStyle = goldL;
      ctx.fill();
      inkLine(ctx, lw * 0.85);
      ctx.stroke();
      // 袖口金边
      if (hi) {
        ctx.beginPath();
        ctx.quadraticCurveTo(s * R * 0.72, R * 0.44, s * R * 0.48, R * 0.30);
        ctx.strokeStyle = cr;
        ctx.lineWidth = Math.max(0.9, R * 0.03);
        ctx.stroke();
      }
      // 手
      circlePath(ctx, s * R * 0.82, R * 0.34, R * 0.075);
      ctx.fillStyle = iv;
      ctx.fill();
      inkLine(ctx, Math.max(0.7, lw * 0.5));
      ctx.stroke();
    }

    // 头
    circlePath(ctx, 0, -R * 0.34, R * 0.235);
    ctx.fillStyle = iv;
    ctx.fill();
    inkLine(ctx, lw * 0.9);
    ctx.stroke();
    // 面：朱砂纹 + 眼
    if (R >= 12) {
      ctx.strokeStyle = cr;
      ctx.lineWidth = Math.max(0.9, R * 0.030);
      ctx.beginPath();
      ctx.moveTo(-R * 0.10, -R * 0.34);
      ctx.lineTo(R * 0.10, -R * 0.34);
      ctx.moveTo(-R * 0.07, -R * 0.40);
      ctx.lineTo(-R * 0.07, -R * 0.28);
      ctx.moveTo(R * 0.07, -R * 0.40);
      ctx.lineTo(R * 0.07, -R * 0.28);
      ctx.stroke();
    }
    if (R >= 9) {
      for (let s = -1; s <= 1; s += 2) {
        circlePath(ctx, s * R * 0.085, -R * 0.40, Math.max(0.9, R * 0.032));
        ctx.fillStyle = fc('#2a2318', fl);
        ctx.fill();
      }
    }
    // 冠：三尖
    ctx.beginPath();
    ctx.moveTo(-R * 0.26, -R * 0.50);
    ctx.lineTo(-R * 0.20, -R * 0.78);
    ctx.lineTo(-R * 0.06, -R * 0.58);
    ctx.lineTo(0, -R * 0.82);
    ctx.lineTo(R * 0.06, -R * 0.58);
    ctx.lineTo(R * 0.20, -R * 0.78);
    ctx.lineTo(R * 0.26, -R * 0.50);
    ctx.closePath();
    ctx.fillStyle = goldD;
    ctx.fill();
    inkLine(ctx, Math.max(0.8, lw * 0.7));
    ctx.stroke();

    ctx.restore();
  }

  /* ---------------- 断牌兽 breaker（首领） ---------------- */
  function eBreaker(ctx, R, t, fl) {
    const lw = bodyLine(R, 0.055);
    const stone = fc('#5c4530', fl);
    const stoneD = fc('#3a2a1c', fl);
    const stoneL = fc('#7d6146', fl);
    const gold = fc('#ffcf6b', fl);
    const bone = fc('#cfc0a4', fl);
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);
    const hi = R >= 18;

    ctx.save();
    // 双拳砸地
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(s * R * 0.52, R * 0.30);
      ctx.lineTo(s * R * 0.88, R * 0.44);
      ctx.lineTo(s * R * 0.90, R * 0.84);
      ctx.lineTo(s * R * 0.60, R * 0.88);
      ctx.lineTo(s * R * 0.48, R * 0.58);
      ctx.closePath();
      ctx.fillStyle = stoneD;
      ctx.fill();
      inkLine(ctx, lw);
      ctx.stroke();
      // 指节
      if (hi) {
        ctx.strokeStyle = 'rgba(20,14,10,0.7)';
        ctx.lineWidth = Math.max(0.8, lw * 0.5);
        ctx.beginPath();
        for (let i = 0; i < 3; i++) {
          const yy = R * (0.60 + i * 0.10);
          ctx.moveTo(s * R * 0.62, yy);
          ctx.lineTo(s * R * 0.88, yy + R * 0.02);
        }
        ctx.stroke();
      }
    }

    // 躯干（石块拼接，多边形硬边）
    ctx.beginPath();
    ctx.moveTo(-R * 0.36, -R * 0.50);
    ctx.lineTo(-R * 0.62, -R * 0.24);
    ctx.lineTo(-R * 0.56, R * 0.22);
    ctx.lineTo(-R * 0.30, R * 0.56);
    ctx.lineTo(R * 0.30, R * 0.56);
    ctx.lineTo(R * 0.56, R * 0.22);
    ctx.lineTo(R * 0.62, -R * 0.24);
    ctx.lineTo(R * 0.36, -R * 0.50);
    ctx.closePath();
    ctx.fillStyle = stone;
    ctx.fill();
    inkLine(ctx, lw);
    ctx.stroke();

    // 石面分块
    if (R >= 13) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-R * 0.36, -R * 0.50);
      ctx.lineTo(-R * 0.62, -R * 0.24);
      ctx.lineTo(-R * 0.56, R * 0.22);
      ctx.lineTo(-R * 0.30, R * 0.56);
      ctx.lineTo(R * 0.30, R * 0.56);
      ctx.lineTo(R * 0.56, R * 0.22);
      ctx.lineTo(R * 0.62, -R * 0.24);
      ctx.lineTo(R * 0.36, -R * 0.50);
      ctx.closePath();
      ctx.clip();
      // 右侧暗块
      ctx.beginPath();
      ctx.moveTo(R * 0.04, -R * 0.52);
      ctx.lineTo(R * 0.64, -R * 0.26);
      ctx.lineTo(R * 0.60, R * 0.58);
      ctx.lineTo(R * 0.16, R * 0.58);
      ctx.closePath();
      ctx.fillStyle = stoneD;
      ctx.fill();
      // 石块缝
      ctx.strokeStyle = 'rgba(18,12,8,0.55)';
      ctx.lineWidth = Math.max(0.7, R * 0.016);
      ctx.beginPath();
      ctx.moveTo(-R * 0.50, -R * 0.10);
      ctx.lineTo(-R * 0.20, R * 0.02);
      ctx.lineTo(-R * 0.34, R * 0.34);
      ctx.moveTo(R * 0.30, -R * 0.12);
      ctx.lineTo(R * 0.42, R * 0.18);
      ctx.stroke();
      ctx.restore();
    }

    // 肩甲
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(s * R * 0.28, -R * 0.52);
      ctx.lineTo(s * R * 0.68, -R * 0.40);
      ctx.lineTo(s * R * 0.60, -R * 0.14);
      ctx.lineTo(s * R * 0.32, -R * 0.22);
      ctx.closePath();
      ctx.fillStyle = stoneL;
      ctx.fill();
      inkLine(ctx, lw * 0.85);
      ctx.stroke();
    }

    // 双角（向上外弯）
    ctx.fillStyle = bone;
    inkLine(ctx, lw * 0.85);
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(s * R * 0.26, -R * 0.54);
      ctx.quadraticCurveTo(s * R * 0.58, -R * 0.86, s * R * 0.30, -R * 1.02);
      ctx.quadraticCurveTo(s * R * 0.44, -R * 0.80, s * R * 0.10, -R * 0.56);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 发光裂纹
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = gold;
    ctx.shadowBlur = 7 + pulse * 10;
    ctx.strokeStyle = gold;
    ctx.lineWidth = clamp(R * 0.030, 1.1, 2.6);
    ctx.globalAlpha *= 0.60 + pulse * 0.40;
    ctx.beginPath();
    ctx.moveTo(-R * 0.30, -R * 0.28);
    ctx.lineTo(-R * 0.12, R * 0.02);
    ctx.lineTo(-R * 0.24, R * 0.26);
    ctx.lineTo(-R * 0.06, R * 0.54);
    ctx.moveTo(R * 0.16, -R * 0.34);
    ctx.lineTo(R * 0.30, R * 0.00);
    ctx.lineTo(R * 0.20, R * 0.30);
    ctx.moveTo(-R * 0.48, R * 0.06);
    ctx.lineTo(-R * 0.38, R * 0.18);
    ctx.stroke();
    ctx.restore();

    // 眼（两团火）
    ctx.save();
    ctx.shadowColor = gold;
    ctx.shadowBlur = 6 + pulse * 10;
    ctx.fillStyle = gold;
    for (let s = -1; s <= 1; s += 2) {
      ctx.beginPath();
      ctx.moveTo(s * R * 0.05, -R * 0.26);
      ctx.lineTo(s * R * 0.24, -R * 0.20);
      ctx.lineTo(s * R * 0.06, -R * 0.13);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 獠牙
    if (hi) {
      ctx.fillStyle = bone;
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(0.7, lw * 0.5);
      for (let i = -2; i <= 2; i++) {
        const x = i * R * 0.105;
        ctx.beginPath();
        ctx.moveTo(x - R * 0.035, R * 0.40);
        ctx.lineTo(x, R * 0.54);
        ctx.lineTo(x + R * 0.035, R * 0.40);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /* ---------------- 十三面相 thirteen（终极首领） ---------------- */
  // 7 张小面具：[dx, dy, rot]
  const THIRTEEN_MASKS = [
    [-0.36, -0.44, 0.14], [0.00, -0.52, -0.04], [0.36, -0.44, -0.14],
    [-0.40, 0.06, -0.10], [0.40, 0.06, 0.10],
    [-0.26, 0.48, -0.06], [0.26, 0.48, 0.06]
  ];

  function eThirteen(ctx, R, t, fl) {
    const baseA = ctx.globalAlpha;
    const lw = bodyLine(R, 0.045);
    const wall = fc('#5c1a1c', fl);
    const wallD = fc('#3a0f12', fl);
    const cr = fc('#c0302c', fl);
    const iv = fc('#efe0c6', fl);
    const gold = fc('#d8ab4e', fl);
    const breath = 1 + Math.sin(t * 1.6) * 0.022;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.1);
    const hi = R >= 20;

    ctx.save();
    ctx.scale(breath, breath);

    // 后面血色的光
    ctx.save();
    ctx.globalAlpha = baseA * (0.16 + pulse * 0.16);
    circlePath(ctx, 0, 0, R * 1.06);
    ctx.fillStyle = cr;
    ctx.fill();
    ctx.restore();

    // 面具墙（宽扁的墙：横宽 > 竖高，与洗牌妖的竖长人形剪影拉开）
    ctx.save();
    ctx.shadowColor = cr;
    ctx.shadowBlur = 9 + pulse * 12;
    ctx.beginPath();
    ctx.moveTo(-R * 1.00, R * 0.56);
    ctx.lineTo(-R * 1.00, -R * 0.30);
    ctx.quadraticCurveTo(-R * 0.96, -R * 0.74, -R * 0.44, -R * 0.80);
    ctx.lineTo(R * 0.44, -R * 0.80);
    ctx.quadraticCurveTo(R * 0.96, -R * 0.74, R * 1.00, -R * 0.30);
    ctx.lineTo(R * 1.00, R * 0.56);
    ctx.closePath();
    ctx.fillStyle = wall;
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.moveTo(-R * 1.00, R * 0.56);
    ctx.lineTo(-R * 1.00, -R * 0.30);
    ctx.quadraticCurveTo(-R * 0.96, -R * 0.74, -R * 0.44, -R * 0.80);
    ctx.lineTo(R * 0.44, -R * 0.80);
    ctx.quadraticCurveTo(R * 0.96, -R * 0.74, R * 1.00, -R * 0.30);
    ctx.lineTo(R * 1.00, R * 0.56);
    ctx.closePath();
    inkLine(ctx, lw);
    ctx.stroke();

    // 墙面暗色竖纹
    if (R >= 13) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-R * 1.00, R * 0.56);
      ctx.lineTo(-R * 1.00, -R * 0.30);
      ctx.quadraticCurveTo(-R * 0.96, -R * 0.74, -R * 0.44, -R * 0.80);
      ctx.lineTo(R * 0.44, -R * 0.80);
      ctx.quadraticCurveTo(R * 0.96, -R * 0.74, R * 1.00, -R * 0.30);
      ctx.lineTo(R * 1.00, R * 0.56);
      ctx.closePath();
      ctx.clip();
      ctx.fillStyle = wallD;
      ctx.beginPath();
      ctx.moveTo(R * 0.20, -R * 0.84);
      ctx.lineTo(R * 1.06, -R * 0.84);
      ctx.lineTo(R * 1.06, R * 0.60);
      ctx.lineTo(R * 0.44, R * 0.60);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 边框金钉
    if (hi) {
      ctx.fillStyle = gold;
      const nails = [-0.82, -0.28, 0.28, 0.82];
      for (let i = 0; i < nails.length; i++) {
        circlePath(ctx, nails[i] * R, R * 0.50, Math.max(0.8, R * 0.026));
        ctx.fill();
        circlePath(ctx, nails[i] * R, -R * 0.74 + Math.abs(nails[i]) * R * 0.10, Math.max(0.8, R * 0.024));
        ctx.fill();
      }
    }

    // 张开的嘴（横缝 + 上下齿），让「面具墙」有吞噬感
    if (hi) {
      ctx.beginPath();
      ctx.moveTo(-R * 0.42, R * 0.34);
      ctx.quadraticCurveTo(0, R * 0.20, R * 0.42, R * 0.34);
      ctx.quadraticCurveTo(0, R * 0.52, -R * 0.42, R * 0.34);
      ctx.closePath();
      ctx.fillStyle = fc('#200608', fl);
      ctx.fill();
      ctx.strokeStyle = cr;
      ctx.lineWidth = Math.max(1, R * 0.022);
      ctx.stroke();
      ctx.fillStyle = iv;
      for (let i = -3; i <= 3; i++) {
        const tx = i * R * 0.105;
        const ty = R * 0.34;
        ctx.beginPath();
        ctx.moveTo(tx - R * 0.026, ty);
        ctx.lineTo(tx, ty + R * 0.055);
        ctx.lineTo(tx + R * 0.026, ty);
        ctx.closePath();
        ctx.fill();
      }
    }

    // 七张小面具拼成一张大脸
    const mw = R * 0.36;
    const mh = R * 0.46;
    for (let i = 0; i < THIRTEEN_MASKS.length; i++) {
      const m = THIRTEEN_MASKS[i];
      const wob = Math.sin(t * 1.4 + i * 1.2) * 0.028;
      ctx.save();
      ctx.translate(m[0] * R, m[1] * R);
      ctx.rotate(m[2] + wob);
      rrect(ctx, -mw / 2, -mh / 2, mw, mh, mw * 0.24);
      ctx.fillStyle = iv;
      ctx.fill();
      inkLine(ctx, Math.max(0.8, lw * 0.55));
      ctx.stroke();
      // 面具的斜眼
      ctx.fillStyle = cr;
      for (let e = -1; e <= 1; e += 2) {
        ctx.beginPath();
        ctx.moveTo(e * mw * 0.09, -mh * 0.14);
        ctx.lineTo(e * mw * 0.38, -mh * 0.04);
        ctx.lineTo(e * mw * 0.09, mh * 0.05);
        ctx.closePath();
        ctx.fill();
      }
      // 朱口
      if (hi) {
        ctx.beginPath();
        ctx.moveTo(-mw * 0.16, mh * 0.22);
        ctx.quadraticCurveTo(0, mh * 0.30, mw * 0.16, mh * 0.22);
        ctx.strokeStyle = cr;
        ctx.lineWidth = Math.max(0.8, R * 0.018);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 中央主眼：缓慢张合 + 竖瞳
    const eyeOpen = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.9));
    ctx.save();
    ctx.shadowColor = cr;
    ctx.shadowBlur = 8 + pulse * 14;
    ctx.globalAlpha = baseA * (0.55 + eyeOpen * 0.45);
    ellipsePath(ctx, 0, -R * 0.02, R * 0.13, R * (0.025 + 0.10 * eyeOpen), 0);
    ctx.fillStyle = cr;
    ctx.fill();
    if (hi) {
      ellipsePath(ctx, 0, -R * 0.02, R * 0.035, R * (0.02 + 0.09 * eyeOpen), 0);
      ctx.fillStyle = fc('#2a0708', fl);
      ctx.fill();
    }
    ctx.restore();

    ctx.restore();
  }

  /* ---------------- 未知敌人占位 ---------------- */
  function eUnknown(ctx, R, t, fl) {
    const lw = bodyLine(R, 0.05);
    const dash = Math.sin(t * 2) * 0.1 + 0.9;
    ctx.save();
    ctx.setLineDash([R * 0.16, R * 0.1]);
    circlePath(ctx, 0, 0, R * 0.62 * dash);
    ctx.fillStyle = fc(PALETTE.panel, fl);
    ctx.fill();
    ctx.strokeStyle = fc(PALETTE.dim, fl);
    ctx.lineWidth = lw;
    ctx.stroke();
    ctx.restore();
    sealText(ctx, '?', 0, R * 0.02, R * 0.86, fc(PALETTE.dim, fl), false);
  }

  /* ---------------- v0.8 新增敌人 ---------------- */

  // 炮仗鬼：圆滚滚的红色爆弹鬼，头顶点着火药引线
  function eBomber(ctx, R, t, fl) {
    const bob = Math.sin(t * 4) * R * 0.03;
    ctx.save();
    ctx.translate(0, bob);
    // 身体：鼓起的圆
    ctx.beginPath();
    ctx.ellipse(0, R * 0.12, R * 0.72, R * 0.68, 0, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(-R * 0.2, R * -0.1, R * 0.1, 0, R * 0.12, R * 0.8);
    g.addColorStop(0, '#e06850');
    g.addColorStop(1, '#a03024');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#5a1810';
    ctx.lineWidth = Math.max(1, R * 0.055);
    ctx.stroke();
    // 引线
    ctx.beginPath();
    ctx.moveTo(R * 0.08, -R * 0.52);
    ctx.quadraticCurveTo(R * 0.34, -R * 0.86, R * 0.12, -R * 1.02);
    ctx.strokeStyle = '#7a5a3a';
    ctx.lineWidth = Math.max(1, R * 0.05);
    ctx.stroke();
    // 火花
    const sp = 0.6 + 0.4 * Math.sin(t * 9);
    circlePath(ctx, R * 0.12, -R * 1.02, R * 0.14 * sp);
    ctx.fillStyle = '#ffd85a';
    ctx.fill();
    // 怒眼
    ctx.fillStyle = '#2a0e08';
    circlePath(ctx, -R * 0.24, R * 0.02, R * 0.09);
    ctx.fill();
    circlePath(ctx, R * 0.24, R * 0.02, R * 0.09);
    ctx.fill();
    // 咬牙
    ctx.beginPath();
    ctx.moveTo(-R * 0.22, R * 0.34);
    ctx.lineTo(R * 0.22, R * 0.34);
    ctx.strokeStyle = '#2a0e08';
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.stroke();
    ctx.restore();
  }

  // 盾牌兵：方正的铁甲，正面一块大盾
  function eShieldman(ctx, R, t, fl) {
    ctx.save();
    // 身体
    ctx.beginPath();
    ctx.moveTo(-R * 0.52, R * 0.76);
    ctx.lineTo(-R * 0.52, -R * 0.22);
    ctx.quadraticCurveTo(-R * 0.56, -R * 0.72, 0, -R * 0.76);
    ctx.quadraticCurveTo(R * 0.56, -R * 0.72, R * 0.52, -R * 0.22);
    ctx.lineTo(R * 0.52, R * 0.76);
    ctx.closePath();
    ctx.fillStyle = '#6a7a8a';
    ctx.fill();
    ctx.strokeStyle = '#2e3a44';
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.stroke();
    // 头盔
    ctx.beginPath();
    ctx.ellipse(0, -R * 0.52, R * 0.36, R * 0.30, 0, Math.PI, 0);
    ctx.fillStyle = '#8a9aa8';
    ctx.fill();
    ctx.stroke();
    // 面罩缝隙
    ctx.beginPath();
    ctx.moveTo(-R * 0.26, -R * 0.46);
    ctx.lineTo(R * 0.26, -R * 0.46);
    ctx.strokeStyle = '#1e2830';
    ctx.lineWidth = Math.max(1, R * 0.08);
    ctx.stroke();
    // 大盾（在前面）
    ctx.beginPath();
    ctx.moveTo(-R * 0.40, -R * 0.30);
    ctx.lineTo(R * 0.40, -R * 0.30);
    ctx.lineTo(R * 0.34, R * 0.52);
    ctx.lineTo(0, R * 0.76);
    ctx.lineTo(-R * 0.34, R * 0.52);
    ctx.closePath();
    const sg = ctx.createLinearGradient(-R * 0.4, 0, R * 0.4, 0);
    sg.addColorStop(0, '#9ab0c0');
    sg.addColorStop(0.5, '#c8d8e4');
    sg.addColorStop(1, '#7a90a0');
    ctx.fillStyle = sg;
    ctx.fill();
    ctx.strokeStyle = '#3a4a56';
    ctx.lineWidth = Math.max(1, R * 0.055);
    ctx.stroke();
    // 盾面十字
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.22);
    ctx.lineTo(0, R * 0.56);
    ctx.moveTo(-R * 0.26, R * 0.08);
    ctx.lineTo(R * 0.26, R * 0.08);
    ctx.strokeStyle = 'rgba(60,80,96,0.65)';
    ctx.lineWidth = Math.max(1, R * 0.045);
    ctx.stroke();
    ctx.restore();
  }

  // 唤牌鬼：阴影法师，长袍 + 悬浮的牌
  function eSummoner(ctx, R, t, fl) {
    const float = Math.sin(t * 2.2) * R * 0.05;
    ctx.save();
    ctx.translate(0, float);
    // 长袍
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.56);
    ctx.quadraticCurveTo(-R * 0.62, -R * 0.2, -R * 0.72, R * 0.82);
    ctx.lineTo(R * 0.72, R * 0.82);
    ctx.quadraticCurveTo(R * 0.62, -R * 0.2, 0, -R * 0.56);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -R * 0.56, 0, R * 0.82);
    g.addColorStop(0, '#9a7ab0');
    g.addColorStop(1, '#4a3060');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#2a1840';
    ctx.lineWidth = Math.max(1, R * 0.055);
    ctx.stroke();
    // 兜帽
    ctx.beginPath();
    ctx.ellipse(0, -R * 0.54, R * 0.34, R * 0.30, 0, Math.PI, 0);
    ctx.fillStyle = '#6b4a86';
    ctx.fill();
    ctx.stroke();
    // 阴影脸 + 发光的眼
    ctx.beginPath();
    ctx.ellipse(0, -R * 0.44, R * 0.22, R * 0.20, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#14081e';
    ctx.fill();
    const glow = 0.6 + 0.4 * Math.sin(t * 5);
    ctx.save();
    ctx.shadowColor = '#c8a0ff';
    ctx.shadowBlur = R * 0.3 * glow;
    circlePath(ctx, -R * 0.09, -R * 0.45, R * 0.05);
    ctx.fillStyle = '#d8b0ff';
    ctx.fill();
    circlePath(ctx, R * 0.09, -R * 0.45, R * 0.05);
    ctx.fill();
    ctx.restore();
    // 悬浮的三张牌
    for (let i = 0; i < 3; i++) {
      const a = t * 1.4 + (i * Math.PI * 2) / 3;
      const px = Math.cos(a) * R * 0.86;
      const py = Math.sin(a) * R * 0.34 - R * 0.1;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(Math.sin(a) * 0.4);
      ctx.fillStyle = '#f0e6d0';
      ctx.strokeStyle = '#8a7a5a';
      ctx.lineWidth = Math.max(0.8, R * 0.025);
      const tw = R * 0.20;
      const th = R * 0.28;
      ctx.fillRect(-tw / 2, -th / 2, tw, th);
      ctx.strokeRect(-tw / 2, -th / 2, tw, th);
      ctx.restore();
    }
    ctx.restore();
  }

  // 贪食者：圆滚滚的大肚鬼，抱着一堆金币
  function eGourmand(ctx, R, t, fl) {
    const bob = Math.sin(t * 2.4) * R * 0.04;
    ctx.save();
    ctx.translate(0, bob);
    // 大肚子
    ctx.beginPath();
    ctx.ellipse(0, R * 0.18, R * 0.78, R * 0.70, 0, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(-R * 0.22, R * 0.0, R * 0.1, 0, R * 0.18, R * 0.85);
    g.addColorStop(0, '#c8a860');
    g.addColorStop(1, '#7a5a20');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#3e2c08';
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.stroke();
    // 嘴（大张）
    ctx.beginPath();
    ctx.ellipse(0, R * 0.30, R * 0.30, R * 0.20, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#2a1a08';
    ctx.fill();
    // 牙
    ctx.fillStyle = '#f0e8d0';
    for (const dx of [-0.18, -0.06, 0.06, 0.18]) {
      ctx.beginPath();
      ctx.moveTo(R * dx - R * 0.05, R * 0.14);
      ctx.lineTo(R * dx + R * 0.05, R * 0.14);
      ctx.lineTo(R * dx, R * 0.28);
      ctx.closePath();
      ctx.fill();
    }
    // 贪婪的小眼
    ctx.fillStyle = '#2a1a08';
    circlePath(ctx, -R * 0.28, -R * 0.16, R * 0.085);
    ctx.fill();
    circlePath(ctx, R * 0.28, -R * 0.16, R * 0.085);
    ctx.fill();
    // 怀中金币
    for (let i = 0; i < 3; i++) {
      const cx = -R * 0.4 + i * R * 0.4;
      const cy = R * 0.62 + Math.sin(t * 3 + i) * R * 0.04;
      circlePath(ctx, cx, cy, R * 0.13);
      ctx.fillStyle = '#e8c860';
      ctx.fill();
      ctx.strokeStyle = '#8a6a20';
      ctx.lineWidth = Math.max(0.8, R * 0.025);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 照妖镜：巨大铜镜，镜面泛光
  function eMirror(ctx, R, t, fl) {
    const float = Math.sin(t * 1.6) * R * 0.04;
    ctx.save();
    ctx.translate(0, float);
    // 镜框（八角）
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 8;
      const rr = R * 0.94;
      const px = Math.cos(a) * rr;
      const py = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    const fg = ctx.createRadialGradient(0, 0, R * 0.3, 0, 0, R);
    fg.addColorStop(0, '#d8b060');
    fg.addColorStop(1, '#8a6a28');
    ctx.fillStyle = fg;
    ctx.fill();
    ctx.strokeStyle = '#4a3610';
    ctx.lineWidth = Math.max(1.4, R * 0.07);
    ctx.stroke();
    // 镜面
    circlePath(ctx, 0, 0, R * 0.70);
    const mg = ctx.createRadialGradient(-R * 0.2, -R * 0.2, R * 0.05, 0, 0, R * 0.72);
    mg.addColorStop(0, '#f4f8ff');
    mg.addColorStop(0.45, '#a8c0d8');
    mg.addColorStop(1, '#4a6a8a');
    ctx.fillStyle = mg;
    ctx.fill();
    ctx.strokeStyle = '#3a4a5a';
    ctx.lineWidth = Math.max(1, R * 0.045);
    ctx.stroke();
    // 镜面反光弧
    ctx.save();
    ctx.globalAlpha *= 0.6;
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.52, -Math.PI * 0.9, -Math.PI * 0.35);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.2, R * 0.07);
    ctx.stroke();
    ctx.restore();
    // 中心竖眼
    ctx.beginPath();
    ctx.ellipse(0, 0, R * 0.20, R * 0.30, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(20,30,50,0.85)';
    ctx.fill();
    const pulse = 0.55 + 0.45 * Math.sin(t * 3);
    circlePath(ctx, 0, 0, R * 0.10 * pulse + R * 0.05);
    ctx.fillStyle = '#ffd85a';
    ctx.fill();
    ctx.restore();
  }

  /* ===== v1.8 新增敌人的程序化外形 ===== */

  // 锁阵卒：方头石像鬼，胸口一枚锁形徽记
  function eWarden(ctx, R, t, fl) {
    const bob = Math.sin(t * 2 + 1) * R * 0.03;
    ctx.save();
    ctx.translate(0, bob);
    // 方形身体
    rrect(ctx, -R * 0.62, -R * 0.55, R * 1.24, R * 1.3, R * 0.18);
    const g = ctx.createLinearGradient(0, -R * 0.55, 0, R * 0.75);
    g.addColorStop(0, '#8a7a68');
    g.addColorStop(1, '#4a3e32');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#2a2018';
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.stroke();
    // 锁孔
    circlePath(ctx, 0, R * 0.18, R * 0.16);
    ctx.fillStyle = '#1a1410';
    ctx.fill();
    rrect(ctx, -R * 0.06, R * 0.24, R * 0.12, R * 0.22, R * 0.04);
    ctx.fill();
    // 铁链
    ctx.strokeStyle = '#9a8a72';
    ctx.lineWidth = Math.max(1, R * 0.055);
    for (let i = 0; i < 3; i++) {
      const cx = -R * 0.5 + i * R * 0.5;
      ctx.beginPath();
      ctx.arc(cx, -R * 0.62, R * 0.1, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 眼缝
    ctx.fillStyle = '#ff9a6a';
    rrect(ctx, -R * 0.34, -R * 0.34, R * 0.68, R * 0.1, R * 0.05);
    ctx.fill();
    ctx.restore();
  }

  // 续命怪：绿色灯笼形，头顶漂浮治疗光环
  function eHealer(ctx, R, t, fl) {
    const bob = Math.sin(t * 2.2) * R * 0.05;
    ctx.save();
    ctx.translate(0, bob);
    ctx.beginPath();
    ctx.ellipse(0, R * 0.1, R * 0.62, R * 0.72, 0, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(-R * 0.2, -R * 0.2, R * 0.1, 0, R * 0.1, R * 0.8);
    g.addColorStop(0, '#b8e8c8');
    g.addColorStop(1, '#3a7a58');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#1e4a34';
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.stroke();
    // 治疗十字（脉动）
    const p = 0.6 + 0.4 * Math.sin(t * 3);
    ctx.globalAlpha = 0.5 + 0.45 * p;
    ctx.fillStyle = '#eafff2';
    rrect(ctx, -R * 0.08, -R * 0.30, R * 0.16, R * 0.56, R * 0.04);
    ctx.fill();
    rrect(ctx, -R * 0.28, -R * 0.10, R * 0.56, R * 0.16, R * 0.04);
    ctx.fill();
    ctx.globalAlpha = 1;
    // 头顶光环
    ctx.strokeStyle = 'rgba(160,255,200,' + (0.35 + 0.25 * p) + ')';
    ctx.lineWidth = Math.max(1, R * 0.05);
    ctx.beginPath();
    ctx.ellipse(0, -R * 0.72, R * 0.38, R * 0.12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /* ---------------- 疫鬼 plague（v1.22：中毒） ----------------
   * 兜帽小幽灵 + 周围漂浮的绿色毒气：一眼能看出「别让它贴上」 */
  function ePlague(ctx, R, t, fl) {
    const bob = Math.sin(t * 2.6) * R * 0.05;
    ctx.save();
    ctx.translate(0, bob);
    // 毒气泡泡（先画，被身体压住一部分）
    for (let i = 0; i < 3; i++) {
      const a = t * 1.4 + (i * Math.PI * 2) / 3;
      const px = Math.cos(a) * R * 0.72;
      const py = Math.sin(a * 1.3) * R * 0.5 + R * 0.12;
      ctx.globalAlpha = 0.28 + 0.18 * Math.sin(t * 2 + i);
      ctx.fillStyle = '#8ed860';
      circlePath(ctx, px, py, R * (0.12 + 0.03 * (i % 2)));
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 兜帽斗篷
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.78);
    ctx.quadraticCurveTo(R * 0.68, -R * 0.30, R * 0.58, R * 0.50);
    ctx.quadraticCurveTo(0, R * 0.80, -R * 0.58, R * 0.50);
    ctx.quadraticCurveTo(-R * 0.68, -R * 0.30, 0, -R * 0.78);
    const g = ctx.createRadialGradient(-R * 0.2, -R * 0.3, R * 0.08, 0, 0, R * 0.9);
    g.addColorStop(0, '#b8d888');
    g.addColorStop(1, '#3f6a2e');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#22381a';
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.stroke();
    // 帽檐阴影里的两点眼
    ctx.fillStyle = '#e8ffb0';
    circlePath(ctx, -R * 0.18, -R * 0.30, R * 0.06);
    ctx.fill();
    circlePath(ctx, R * 0.18, -R * 0.30, R * 0.06);
    ctx.fill();
    // 滴落的毒液
    ctx.fillStyle = 'rgba(140,220,90,0.85)';
    ctx.beginPath();
    ctx.moveTo(-R * 0.06, R * 0.26);
    ctx.quadraticCurveTo(R * 0.02, R * 0.46 + Math.sin(t * 3) * R * 0.04, R * 0.09, R * 0.30);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /* ---------------- 吸血蝠 vampire（v1.22：吸血） ---------------- */
  function eVampire(ctx, R, t, fl) {
    const flap = Math.sin(t * 7) * 0.35;
    ctx.save();
    // 翅膀（左右镜像）
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(s, 1);
      ctx.beginPath();
      ctx.moveTo(R * 0.12, -R * 0.16);
      ctx.quadraticCurveTo(R * 0.62, -R * 0.58 + flap * R * 0.5, R * 1.0, -R * 0.08);
      ctx.quadraticCurveTo(R * 0.66, R * 0.12 + flap * R * 0.3, R * 0.12, R * 0.22);
      ctx.closePath();
      ctx.fillStyle = '#5a1c2c';
      ctx.fill();
      ctx.strokeStyle = '#2a0a12';
      ctx.lineWidth = Math.max(1, R * 0.05);
      ctx.stroke();
      ctx.restore();
    }
    // 身体
    ctx.beginPath();
    ctx.ellipse(0, R * 0.06, R * 0.3, R * 0.36, 0, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(-R * 0.1, -R * 0.14, R * 0.05, 0, R * 0.06, R * 0.42);
    g.addColorStop(0, '#a8384f');
    g.addColorStop(1, '#4a1020');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#2a0a12';
    ctx.lineWidth = Math.max(1, R * 0.055);
    ctx.stroke();
    // 耳朵
    ctx.fillStyle = '#5a1c2c';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * R * 0.10, -R * 0.34);
      ctx.lineTo(s * R * 0.26, -R * 0.62);
      ctx.lineTo(s * R * 0.30, -R * 0.28);
      ctx.closePath();
      ctx.fill();
    }
    // 眼睛（金色，微光）
    ctx.fillStyle = '#ffd85a';
    circlePath(ctx, -R * 0.11, -R * 0.10, R * 0.055);
    ctx.fill();
    circlePath(ctx, R * 0.11, -R * 0.10, R * 0.055);
    ctx.fill();
    // 獠牙
    ctx.fillStyle = '#f4ead4';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * R * 0.06, R * 0.18);
      ctx.lineTo(s * R * 0.12, R * 0.32);
      ctx.lineTo(s * R * 0.16, R * 0.18);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // 刺甲虫：圆甲 + 一圈尖刺
  function eSpiker(ctx, R, t, fl) {
    const spin = t * 0.6;
    ctx.save();
    // 尖刺
    for (let i = 0; i < 10; i++) {
      const a = spin + (i * Math.PI * 2) / 10;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * R * 0.62, Math.sin(a) * R * 0.58 + R * 0.05);
      ctx.lineTo(Math.cos(a + 0.16) * R * 0.9, Math.sin(a + 0.16) * R * 0.84 + R * 0.05);
      ctx.lineTo(Math.cos(a - 0.16) * R * 0.9, Math.sin(a - 0.16) * R * 0.84 + R * 0.05);
      ctx.closePath();
      ctx.fillStyle = '#6a4a3a';
      ctx.fill();
    }
    // 甲壳
    ctx.beginPath();
    ctx.ellipse(0, R * 0.08, R * 0.62, R * 0.6, 0, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(-R * 0.2, -R * 0.16, R * 0.08, 0, R * 0.08, R * 0.66);
    g.addColorStop(0, '#c09080');
    g.addColorStop(1, '#6a4030');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#2e1c14';
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.stroke();
    // 分节线
    ctx.strokeStyle = 'rgba(40,24,18,0.7)';
    ctx.lineWidth = Math.max(1, R * 0.04);
    ctx.beginPath();
    ctx.moveTo(0, -R * 0.5);
    ctx.lineTo(0, R * 0.66);
    ctx.stroke();
    // 眼
    ctx.fillStyle = '#ffd85a';
    circlePath(ctx, -R * 0.2, -R * 0.1, R * 0.06);
    ctx.fill();
    circlePath(ctx, R * 0.2, -R * 0.1, R * 0.06);
    ctx.fill();
    ctx.restore();
  }

  // 牌霸：最终首领，黑色重甲 + 头顶牌冠
  function eTyrant(ctx, R, t, fl) {
    const bob = Math.sin(t * 1.6) * R * 0.03;
    ctx.save();
    ctx.translate(0, bob);
    // 披风
    ctx.beginPath();
    ctx.moveTo(-R * 0.8, -R * 0.3);
    ctx.quadraticCurveTo(-R * 1.05, R * 0.5, -R * 0.5, R * 0.86);
    ctx.lineTo(R * 0.5, R * 0.86);
    ctx.quadraticCurveTo(R * 1.05, R * 0.5, R * 0.8, -R * 0.3);
    ctx.closePath();
    ctx.fillStyle = '#5a2a4a';
    ctx.fill();
    ctx.strokeStyle = '#2a1020';
    ctx.lineWidth = Math.max(1, R * 0.06);
    ctx.stroke();
    // 躯干
    ctx.beginPath();
    ctx.ellipse(0, R * 0.1, R * 0.58, R * 0.66, 0, 0, Math.PI * 2);
    const g = ctx.createRadialGradient(-R * 0.18, -R * 0.14, R * 0.08, 0, R * 0.1, R * 0.7);
    g.addColorStop(0, '#8a5a7a');
    g.addColorStop(1, '#3a1a2e');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#1a0a14';
    ctx.lineWidth = Math.max(1, R * 0.07);
    ctx.stroke();
    // 胸口牌纹
    ctx.fillStyle = '#f2e7d2';
    rrect(ctx, -R * 0.14, -R * 0.1, R * 0.28, R * 0.4, R * 0.05);
    ctx.fill();
    ctx.fillStyle = '#9a2a3a';
    rrect(ctx, -R * 0.07, 0, R * 0.14, R * 0.2, R * 0.03);
    ctx.fill();
    // 牌冠
    ctx.fillStyle = '#d8ab4e';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * R * 0.3 - R * 0.1, -R * 0.6);
      ctx.lineTo(i * R * 0.3, -R * 0.92);
      ctx.lineTo(i * R * 0.3 + R * 0.1, -R * 0.6);
      ctx.closePath();
      ctx.fill();
    }
    // 眼
    const p = 0.6 + 0.4 * Math.sin(t * 4);
    ctx.fillStyle = 'rgba(255,90,90,' + p + ')';
    circlePath(ctx, -R * 0.2, -R * 0.34, R * 0.08);
    ctx.fill();
    circlePath(ctx, R * 0.2, -R * 0.34, R * 0.08);
    ctx.fill();
    ctx.restore();
  }

  const ENEMY_BODY = {
    paper: ePaper,
    rat: eRat,
    turtle: eTurtle,
    split: function (ctx, R, t, fl) { eSlime(ctx, R, t, fl, false); },
    mini: function (ctx, R, t, fl) { eSlime(ctx, R, t, fl, true); },
    jammer: eJammer,
    mirage: eMirage,
    shuffle: eShuffle,
    breaker: eBreaker,
    thirteen: eThirteen,
    bomber: eBomber,
    shieldman: eShieldman,
    summoner: eSummoner,
    mirror: eMirror,
    gourmand: eGourmand,
    // v1.8 新增
    warden: function (ctx, R, t, fl) { eWarden(ctx, R, t, fl); },
    healer: function (ctx, R, t, fl) { eHealer(ctx, R, t, fl); },
    spiker: function (ctx, R, t, fl) { eSpiker(ctx, R, t, fl); },
    // v1.22
    plague: function (ctx, R, t, fl) { ePlague(ctx, R, t, fl); },
    vampire: function (ctx, R, t, fl) { eVampire(ctx, R, t, fl); },
    tyrant: function (ctx, R, t, fl) { eTyrant(ctx, R, t, fl); },
  };

  // 每种敌人本体的上沿高度（相对 R），用于把血条贴在头顶
  const ENEMY_TOP = {
    bomber: 1.02, shieldman: 0.80, summoner: 0.90, mirror: 0.96, gourmand: 0.90,
    paper: 0.76, rat: 0.48, turtle: 0.68, split: 0.80, mini: 0.80,
    jammer: 0.78, mirage: 0.78, shuffle: 0.92, breaker: 1.02, thirteen: 0.98,
    warden: 0.78, healer: 0.92, spiker: 0.78, tyrant: 1.06,
    plague: 0.86, vampire: 0.92
  };

  const BOSS_IDS = { shuffle: 1, breaker: 1, thirteen: 1, mirror: 1, tyrant: 1 };

  // 白闪覆盖用的剪影范围：[半宽, 半高, 中心y偏移]，单位都是 R。
  // 偏心/横长的敌人必须单独给，否则中心圆覆盖不到身体。
  const ENEMY_EXTENT = {
    warden: [0.70, 0.74, 0.06],
    healer: [0.68, 0.78, 0.04],
    spiker: [0.92, 0.88, 0.06],
    plague: [0.70, 0.80, 0.04],
    vampire: [1.00, 0.70, 0.02],
    tyrant: [0.92, 0.96, 0.04],
    bomber: [0.78, 0.82, 0.1],
    shieldman: [0.62, 0.82, 0.0],
    summoner: [0.78, 0.84, 0.1],
    mirror: [0.96, 0.96, 0.0],
    gourmand: [0.82, 0.82, 0.16],
    paper: [0.56, 0.92, 0.10],
    rat: [0.86, 0.52, 0.14],
    turtle: [0.86, 0.60, 0.02],
    split: [0.88, 0.82, 0.06],
    mini: [0.80, 0.56, 0.18],
    jammer: [0.66, 0.92, 0.04],
    mirage: [0.62, 0.94, 0.04],
    shuffle: [0.92, 1.00, 0.02],
    breaker: [0.94, 0.96, 0.04],
    thirteen: [1.02, 0.84, 0.02]
  };

  function drawEnemy(ctx, typeId, cx, cy, size, time, opts) {
    if (!ctx || typeof ctx.save !== 'function') return;
    cx = fin(cx, 0);
    cy = fin(cy, 0);
    size = Math.abs(fin(size, 40));
    time = fin(time, 0);
    opts = opts || {};
    const R = size * 0.5;
    if (R < 1) return;

    const alpha = param01(opts.alpha, 1);
    if (alpha <= 0.002) return;
    const spawn = param01(opts.spawn, 1);
    if (spawn <= 0.002) return;
    const flash = cl01(opts.flash);
    const facing = fin(opts.facing, 1) < 0 ? -1 : 1;
    const scale = clamp(fin(opts.scale, 1), 0.01, 8);
    const id = typeof typeId === 'string' ? typeId : '';
    const boss = opts.boss === undefined ? !!BOSS_IDS[id] : !!opts.boss;
    const body = ENEMY_BODY[id] || eUnknown;

    // 出场：缓出放大 + 淡入
    const sp = spawn >= 1 ? 1 : 1 - Math.pow(1 - spawn, 3);
    const k = scale * (0.4 + 0.6 * sp);
    const fade = spawn >= 1 ? 1 : clamp(0.25 + spawn * 0.75, 0, 1);

    ctx.save();
    ctx.globalAlpha = ctx.globalAlpha * alpha * fade;
    ctx.translate(cx, cy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 地面投影（漂浮类不画）
    if (id !== 'jammer' && id !== 'mirage') {
      ellipsePath(ctx, 0, R * 0.88 * k, R * 0.56 * k, R * 0.15 * k);
      ctx.fillStyle = 'rgba(8,6,4,0.40)';
      ctx.fill();
    }

    // 首领底环
    if (boss) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
      ctx.save();
      ctx.globalAlpha *= 0.30 + pulse * 0.22;
      circlePath(ctx, 0, R * 0.12 * k, R * 1.04 * k);
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = clamp(R * 0.045, 1.4, 4);
      ctx.stroke();
      ctx.restore();
    }

    // 本体
    ctx.save();
    ctx.scale(facing * k, k);
    body(ctx, R, time, flash);
    ctx.restore();

    // 受击白闪：整体轮廓覆盖（委托给敌人自身的剪影半径表）。
    // 不能只画中心一个圆 —— 鼠/龟/断牌兽的身体是偏心的，中心圆会漏掉大半。
    if (flash > 0.02) {
      const ex = ENEMY_EXTENT[id];
      const ew = (ex ? ex[0] : 1.0) * R * k;
      const eh = (ex ? ex[1] : 1.0) * R * k;
      const ey = (ex ? ex[2] : 0.0) * R * k;
      ctx.save();
      ctx.globalAlpha = ctx.globalAlpha * flash * 0.62;
      ellipsePath(ctx, 0, ey, ew, eh, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    }

    // 血条（不随朝向翻转，贴在各自本体的上沿）
    if (opts.hpRatio !== undefined && opts.hpRatio !== null && opts.bossBar !== false && opts.hpBar !== false) {
      const ratio = clamp(fin(opts.hpRatio, 1), 0, 1);
      const bw = R * k * (boss ? 2.05 : 1.7);
      const bh = Math.max(3, R * k * (boss ? 0.15 : 0.12));
      const topFrac = ENEMY_TOP[id] !== undefined ? ENEMY_TOP[id] : 0.82;
      const top = boss ? Math.max(topFrac, 1.04) : topFrac;
      const by = -R * k * top - Math.max(4, R * k * 0.12) - bh;
      ctx.save();
      rrect(ctx, -bw / 2, by, bw, bh, bh * 0.4);
      ctx.fillStyle = PALETTE.panel;
      ctx.fill();
      ctx.strokeStyle = PALETTE.border;
      ctx.lineWidth = Math.max(1, bh * 0.22);
      ctx.stroke();
      rrect(ctx, -bw / 2 + 1.4, by + 1.4, bw - 2.8, Math.max(1, bh - 2.8), Math.max(0.4, (bh - 2.8) * 0.4));
      ctx.fillStyle = 'rgba(8,6,5,0.92)';
      ctx.fill();
      if (ratio > 0.001) {
        const col = ratio > 0.5 ? PALETTE.jade : ratio > 0.25 ? PALETTE.gold : PALETTE.crimson;
        const iw = Math.max(0.6, (bw - 3) * ratio);
        rrect(ctx, -bw / 2 + 1.5, by + 1.5, iw, Math.max(1, bh - 3), Math.max(0.4, (bh - 3) * 0.4));
        ctx.fillStyle = flash > 0.02 ? fc(col, flash) : col;
        ctx.fill();
      }
      rrect(ctx, -bw / 2, by, bw, bh, bh * 0.4);
      ctx.strokeStyle = PALETTE.inkLine;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  /* ============================================================
   * 3) 图标（遗物 / UI）
   * 每个绘制函数：c = ctx，h = 半边长，col = 主色，lw = 线宽
   * 坐标系以中心为原点，范围 -h..h
   * ============================================================ */

  const ICONS = {
    // 金币：方孔钱
    gold: function (c, h, col, lw) {
      const r = h * 0.86;
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.rect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);
      c.fillStyle = col;
      c.fill('evenodd');
      c.strokeStyle = col;
      c.lineWidth = lw * 0.85;
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.stroke();
      c.beginPath();
      c.rect(-r * 0.3, -r * 0.3, r * 0.6, r * 0.6);
      c.stroke();
    },
    // 生命：血滴
    hp: function (c, h, col) {
      const r = h * 0.84;
      c.beginPath();
      c.moveTo(0, -r);
      c.bezierCurveTo(r * 0.55, -r * 0.3, r * 0.72, r * 0.18, 0, r * 0.8);
      c.bezierCurveTo(-r * 0.72, r * 0.18, -r * 0.55, -r * 0.3, 0, -r);
      c.fillStyle = col;
      c.fill();
    },
    heart: function (c, h, col) {
      const r = h * 0.82;
      c.beginPath();
      c.moveTo(0, r * 0.92);
      c.bezierCurveTo(-r * 1.28, -r * 0.1, -r * 0.6, -r * 1.06, 0, -r * 0.42);
      c.bezierCurveTo(r * 0.6, -r * 1.06, r * 1.28, -r * 0.1, 0, r * 0.92);
      c.fillStyle = col;
      c.fill();
    },
    sword: function (c, h, col, lw) {
      c.fillStyle = col;
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(h * 0.64, -h * 0.74);
      c.lineTo(h * 0.26, -h * 0.3);
      c.lineTo(-h * 0.2, h * 0.24);
      c.lineTo(-h * 0.46, -h * 0.02);
      c.lineTo(0, -h * 0.48);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(-h * 0.54, h * 0.16);
      c.lineTo(-h * 0.14, h * 0.56);
      c.stroke();
      c.beginPath();
      c.moveTo(-h * 0.34, h * 0.34);
      c.lineTo(-h * 0.62, h * 0.62);
      c.stroke();
      c.beginPath();
      c.arc(-h * 0.64, h * 0.64, lw * 0.85, 0, TAU);
      c.fill();
    },
    shield: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(0, -h * 0.84);
      c.lineTo(h * 0.7, -h * 0.52);
      c.lineTo(h * 0.62, h * 0.18);
      c.quadraticCurveTo(h * 0.4, h * 0.66, 0, h * 0.86);
      c.quadraticCurveTo(-h * 0.4, h * 0.66, -h * 0.62, h * 0.18);
      c.lineTo(-h * 0.7, -h * 0.52);
      c.closePath();
      c.stroke();
      c.beginPath();
      c.moveTo(0, -h * 0.46);
      c.lineTo(0, h * 0.56);
      c.stroke();
    },
    speed: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 1.1;
      c.lineCap = 'round';
      for (let i = -1; i <= 1; i++) {
        const x = i * h * 0.48;
        c.beginPath();
        c.moveTo(x - h * 0.2, -h * 0.52);
        c.lineTo(x + h * 0.14, 0);
        c.lineTo(x - h * 0.2, h * 0.52);
        c.stroke();
      }
    },
    pause: function (c, h, col) {
      c.fillStyle = col;
      rrect(c, -h * 0.46, -h * 0.62, h * 0.32, h * 1.24, h * 0.07);
      c.fill();
      rrect(c, h * 0.14, -h * 0.62, h * 0.32, h * 1.24, h * 0.07);
      c.fill();
    },
    play: function (c, h, col) {
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(-h * 0.44, -h * 0.66);
      c.lineTo(h * 0.66, 0);
      c.lineTo(-h * 0.44, h * 0.66);
      c.closePath();
      c.fill();
    },
    fast: function (c, h, col) {
      c.fillStyle = col;
      for (let i = -1; i <= 1; i += 2) {
        c.beginPath();
        c.moveTo(i * h * 0.62 - h * 0.16, -h * 0.58);
        c.lineTo(i * h * 0.62 + h * 0.34, 0);
        c.lineTo(i * h * 0.62 - h * 0.16, h * 0.58);
        c.closePath();
        c.fill();
      }
    },
    refresh: function (c, h, col, lw) {
      const r = h * 0.66;
      c.strokeStyle = col;
      c.lineWidth = lw * 1.05;
      c.lineCap = 'round';
      const a0 = -Math.PI * 0.3;
      const a1 = Math.PI * 1.24;
      c.beginPath();
      c.arc(0, 0, r, a0, a1);
      c.stroke();
      const ax = Math.cos(a0) * r;
      const ay = Math.sin(a0) * r;
      arrowHead(c, ax, ay, -Math.sin(a0), Math.cos(a0), h * 0.26, col);
    },
    lock: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 1.05;
      c.beginPath();
      c.arc(0, -h * 0.28, h * 0.38, Math.PI, 0);
      c.stroke();
      c.fillStyle = col;
      rrect(c, -h * 0.62, -h * 0.2, h * 1.24, h * 0.94, h * 0.14);
      c.fill();
      c.fillStyle = PALETTE.ink;
      c.beginPath();
      c.arc(0, h * 0.18, h * 0.1, 0, TAU);
      c.fill();
      c.beginPath();
      c.rect(-h * 0.045, h * 0.2, h * 0.09, h * 0.3);
      c.fill();
    },
    check: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 1.5;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-h * 0.64, h * 0.04);
      c.lineTo(-h * 0.16, h * 0.54);
      c.lineTo(h * 0.7, -h * 0.56);
      c.stroke();
    },
    cross: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 1.5;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-h * 0.54, -h * 0.54);
      c.lineTo(h * 0.54, h * 0.54);
      c.moveTo(h * 0.54, -h * 0.54);
      c.lineTo(-h * 0.54, h * 0.54);
      c.stroke();
    },
    arrowRight: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 1.15;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(-h * 0.68, 0);
      c.lineTo(h * 0.55, 0);
      c.stroke();
      arrowHead(c, h * 0.6, 0, 1, 0, h * 0.4, col);
    },
    skull: function (c, h, col) {
      const r = h * 0.66;
      c.beginPath();
      c.arc(0, -h * 0.1, r, 0, TAU);
      c.rect(-r * 0.46, r * 0.4, r * 0.92, r * 0.66);
      c.rect(-r * 0.68, -r * 0.5, r * 0.46, r * 0.46);
      c.rect(r * 0.22, -r * 0.5, r * 0.46, r * 0.46);
      c.fillStyle = col;
      c.fill('evenodd');
      c.strokeStyle = col;
      c.lineWidth = Math.max(1, h * 0.05);
      c.beginPath();
      c.moveTo(0, r * 0.42);
      c.lineTo(0, r * 0.88);
      c.stroke();
    },
    crown: function (c, h, col) {
      c.beginPath();
      c.moveTo(-h * 0.78, h * 0.5);
      c.lineTo(-h * 0.78, -h * 0.36);
      c.lineTo(-h * 0.36, h * 0.02);
      c.lineTo(0, -h * 0.64);
      c.lineTo(h * 0.36, h * 0.02);
      c.lineTo(h * 0.78, -h * 0.36);
      c.lineTo(h * 0.78, h * 0.5);
      c.closePath();
      c.fillStyle = col;
      c.fill();
      c.save();
      c.globalAlpha *= 0.45;
      c.strokeStyle = PALETTE.ink;
      c.lineWidth = Math.max(1, h * 0.06);
      c.beginPath();
      c.moveTo(-h * 0.78, h * 0.22);
      c.lineTo(h * 0.78, h * 0.22);
      c.stroke();
      c.restore();
    },
    star: function (c, h, col) {
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 === 0 ? h * 0.88 : h * 0.38;
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.fillStyle = col;
      c.fill();
    },
    target: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 0.95;
      for (let i = 1; i <= 2; i++) {
        c.beginPath();
        c.arc(0, 0, h * 0.28 * i + h * 0.12, 0, TAU);
        c.stroke();
      }
      c.fillStyle = col;
      c.beginPath();
      c.arc(0, 0, h * 0.15, 0, TAU);
      c.fill();
      c.lineWidth = lw * 0.85;
      c.beginPath();
      c.moveTo(0, -h * 0.92); c.lineTo(0, -h * 0.68);
      c.moveTo(0, h * 0.68); c.lineTo(0, h * 0.92);
      c.moveTo(-h * 0.92, 0); c.lineTo(-h * 0.68, 0);
      c.moveTo(h * 0.68, 0); c.lineTo(h * 0.92, 0);
      c.stroke();
    },
    wall: function (c, h, col) {
      // v1.21b：原来砖块从 -2.1h 排到 +0.33h，整个图标偏左、左边直接冲出头像圈。
      // 现在每行 3 块并整体居中（错缝行只偏移半块），最宽处 ±0.88h，稳在图标框内。
      const bw = h * 0.6;
      const bh = h * 0.32;
      const start = -(2 * bw + bw * 0.92) / 2;
      for (let r = 0; r < 3; r++) {
        const y = -h * 0.55 + r * bh * 1.15;
        const off = r % 2 ? bw * 0.5 : 0;
        for (let i = 0; i <= 2; i++) {
          const x = start + i * bw + off * 0.5;
          rrect(c, x, y, bw * 0.92, bh, h * 0.05);
          c.fillStyle = col;
          c.fill();
        }
      }
    },
    triple: function (c, h, col) {
      c.fillStyle = col;
      for (let i = -1; i <= 1; i++) {
        rrect(c, i * h * 0.52 - h * 0.16, -h * 0.66, h * 0.32, h * 1.32, h * 0.07);
        c.fill();
      }
    },
    double: function (c, h, col) {
      // 两条并排的竖条（雀匠兄弟用），左右对称
      c.fillStyle = col;
      for (const s of [-1, 1]) {
        rrect(c, s * h * 0.36 - h * 0.27, -h * 0.66, h * 0.54, h * 1.32, h * 0.09);
        c.fill();
      }
    },
    moon: function (c, h, col) {
      c.beginPath();
      c.arc(0, 0, h * 0.82, 0, TAU);
      c.arc(h * 0.4, -h * 0.12, h * 0.7, 0, TAU);
      c.fillStyle = col;
      c.fill('evenodd');
    },
    box: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.rect(-h * 0.78, -h * 0.34, h * 1.56, h * 1.12);
      c.stroke();
      c.beginPath();
      c.moveTo(-h * 0.78, -h * 0.34);
      c.lineTo(-h * 0.5, -h * 0.78);
      c.lineTo(h * 0.5, -h * 0.78);
      c.lineTo(h * 0.78, -h * 0.34);
      c.stroke();
      c.beginPath();
      c.moveTo(-h * 0.3, -h * 0.34);
      c.lineTo(-h * 0.3, h * 0.78);
      c.moveTo(h * 0.3, -h * 0.34);
      c.lineTo(h * 0.3, h * 0.78);
      c.stroke();
      c.save();
      c.globalAlpha *= 0.35;
      c.fillStyle = col;
      c.beginPath();
      c.rect(-h * 0.78, -h * 0.34, h * 1.56, h * 1.12);
      c.fill();
      c.restore();
    },
    tag: function (c, h, col, lw) {
      c.save();
      c.rotate(-Math.PI * 0.25);
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.rect(-h * 0.72, -h * 0.46, h * 1.44, h * 0.92);
      c.stroke();
      c.fillStyle = col;
      c.beginPath();
      c.arc(-h * 0.42, 0, h * 0.13, 0, TAU);
      c.fill();
      c.beginPath();
      c.moveTo(-h * 0.16, -h * 0.2);
      c.lineTo(h * 0.4, -h * 0.2);
      c.stroke();
      c.restore();
    },
    coin: function (c, h, col) {
      c.fillStyle = col;
      for (let i = 0; i < 3; i++) {
        const y = h * 0.42 - i * h * 0.26;
        c.beginPath();
        c.ellipse(0, y, h * 0.74, h * 0.2, 0, 0, TAU);
        c.fill();
        if (i > 0) c.fillRect(-h * 0.74, y, h * 1.48, h * 0.26);
      }
    },
    cup: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(-h * 0.72, -h * 0.34);
      c.lineTo(h * 0.72, -h * 0.34);
      c.quadraticCurveTo(h * 0.58, h * 0.46, 0, h * 0.5);
      c.quadraticCurveTo(-h * 0.58, h * 0.46, -h * 0.72, -h * 0.34);
      c.stroke();
      c.beginPath();
      c.moveTo(-h * 0.4, h * 0.5);
      c.lineTo(h * 0.4, h * 0.5);
      c.moveTo(-h * 0.28, h * 0.78);
      c.lineTo(h * 0.28, h * 0.78);
      c.stroke();
      c.save();
      c.globalAlpha *= 0.75;
      c.lineWidth = lw * 0.8;
      c.beginPath();
      c.moveTo(-h * 0.16, -h * 0.48);
      c.quadraticCurveTo(-h * 0.34, -h * 0.66, -h * 0.1, -h * 0.82);
      c.moveTo(h * 0.24, -h * 0.5);
      c.quadraticCurveTo(h * 0.06, -h * 0.68, h * 0.3, -h * 0.84);
      c.stroke();
      c.restore();
    },
    book: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(0, -h * 0.5);
      c.quadraticCurveTo(-h * 0.46, -h * 0.74, -h * 0.86, -h * 0.56);
      c.lineTo(-h * 0.86, h * 0.6);
      c.quadraticCurveTo(-h * 0.46, h * 0.42, 0, h * 0.66);
      c.quadraticCurveTo(h * 0.46, h * 0.42, h * 0.86, h * 0.6);
      c.lineTo(h * 0.86, -h * 0.56);
      c.quadraticCurveTo(h * 0.46, -h * 0.74, 0, -h * 0.5);
      c.closePath();
      c.stroke();
      c.beginPath();
      c.moveTo(0, -h * 0.5);
      c.lineTo(0, h * 0.66);
      c.stroke();
      c.save();
      c.globalAlpha *= 0.6;
      c.lineWidth = lw * 0.7;
      c.beginPath();
      c.moveTo(-h * 0.64, -h * 0.28);
      c.lineTo(-h * 0.2, -h * 0.24);
      c.moveTo(-h * 0.64, h * 0.02);
      c.lineTo(-h * 0.2, h * 0.06);
      c.stroke();
      c.restore();
    },
    scroll: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.rect(-h * 0.7, -h * 0.46, h * 1.4, h * 0.92);
      c.stroke();
      c.fillStyle = col;
      c.beginPath();
      c.arc(-h * 0.7, 0, h * 0.16, 0, TAU);
      c.fill();
      c.beginPath();
      c.arc(h * 0.7, 0, h * 0.16, 0, TAU);
      c.fill();
      c.save();
      c.globalAlpha *= 0.7;
      c.lineWidth = lw * 0.72;
      c.beginPath();
      c.moveTo(-h * 0.42, -h * 0.24);
      c.lineTo(h * 0.42, -h * 0.24);
      c.moveTo(-h * 0.42, 0);
      c.lineTo(h * 0.28, 0);
      c.moveTo(-h * 0.42, h * 0.24);
      c.lineTo(h * 0.42, h * 0.24);
      c.stroke();
      c.restore();
    },
    seal: function (c, h, col, lw) {
      rrect(c, -h * 0.74, -h * 0.74, h * 1.48, h * 1.48, h * 0.1);
      c.fillStyle = col;
      c.fill();
      c.save();
      c.globalAlpha *= 0.85;
      c.strokeStyle = PALETTE.ink;
      c.lineWidth = lw * 0.9;
      c.beginPath();
      c.moveTo(-h * 0.34, -h * 0.34);
      c.lineTo(h * 0.34, -h * 0.34);
      c.moveTo(-h * 0.18, -h * 0.34);
      c.lineTo(-h * 0.18, h * 0.2);
      c.lineTo(h * 0.34, h * 0.2);
      c.moveTo(-h * 0.34, h * 0.44);
      c.lineTo(h * 0.34, h * 0.44);
      c.stroke();
      c.restore();
    },
    flag: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 1.1;
      c.beginPath();
      c.moveTo(-h * 0.56, -h * 0.84);
      c.lineTo(-h * 0.56, h * 0.84);
      c.stroke();
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(-h * 0.56, -h * 0.78);
      c.lineTo(h * 0.72, -h * 0.5);
      c.lineTo(-h * 0.56, -h * 0.14);
      c.closePath();
      c.fill();
    },
    flower: function (c, h, col) {
      c.fillStyle = col;
      const r = h * 0.34;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * TAU) / 5;
        c.beginPath();
        c.ellipse(Math.cos(a) * r * 1.1, Math.sin(a) * r * 1.1, r * 0.72, r * 0.46, a, 0, TAU);
        c.fill();
      }
      c.beginPath();
      c.arc(0, 0, r * 0.5, 0, TAU);
      c.fillStyle = PALETTE.ink;
      c.fill();
    },
    wind: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 1.05;
      c.lineCap = 'round';
      for (let i = -1; i <= 1; i++) {
        const y = i * h * 0.42;
        c.beginPath();
        c.moveTo(-h * 0.82, y);
        c.quadraticCurveTo(h * 0.2, y - h * 0.26, h * 0.62, y + h * 0.06);
        c.stroke();
        c.beginPath();
        c.arc(h * 0.5, y + h * 0.16, h * 0.13, Math.PI * 1.1, Math.PI * 2.1);
        c.stroke();
      }
    },
    dragon: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 1.7;
      c.lineCap = 'round';
      // 盘曲的龙身（S 形）
      c.beginPath();
      c.moveTo(-h * 0.72, h * 0.62);
      c.bezierCurveTo(-h * 0.18, h * 0.94, h * 0.56, h * 0.42, h * 0.1, h * 0.0);
      c.bezierCurveTo(-h * 0.28, -h * 0.36, h * 0.06, -h * 0.78, h * 0.52, -h * 0.6);
      c.stroke();
      // 头
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(h * 0.4, -h * 0.74);
      c.lineTo(h * 0.9, -h * 0.52);
      c.lineTo(h * 0.38, -h * 0.36);
      c.closePath();
      c.fill();
      // 角与须
      c.lineWidth = lw * 0.95;
      c.beginPath();
      c.moveTo(h * 0.44, -h * 0.72);
      c.lineTo(h * 0.24, -h * 0.98);
      c.moveTo(h * 0.6, -h * 0.64);
      c.lineTo(h * 0.5, -h * 0.96);
      c.moveTo(h * 0.86, -h * 0.5);
      c.lineTo(h * 0.98, -h * 0.24);
      c.stroke();
      // 尾鳍
      c.beginPath();
      c.moveTo(-h * 0.72, h * 0.62);
      c.lineTo(-h * 0.96, h * 0.34);
      c.moveTo(-h * 0.72, h * 0.62);
      c.lineTo(-h * 0.9, h * 0.9);
      c.stroke();
    },
    tile: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      rrect(c, -h * 0.58, -h * 0.78, h * 1.16, h * 1.56, h * 0.14);
      c.stroke();
      c.save();
      c.globalAlpha *= 0.55;
      rrect(c, -h * 0.58, -h * 0.78, h * 1.16, h * 1.56, h * 0.14);
      c.fillStyle = col;
      c.fill();
      c.restore();
      c.strokeStyle = col;
      c.beginPath();
      c.arc(0, -h * 0.24, h * 0.2, 0, TAU);
      c.stroke();
      c.beginPath();
      c.arc(0, h * 0.24, h * 0.2, 0, TAU);
      c.stroke();
      c.beginPath();
      c.moveTo(-h * 0.1, h * 0.24);
      c.lineTo(h * 0.1, h * 0.24);
      c.stroke();
    },
    spark: function (c, h, col) {
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8;
        const rr = i % 2 === 0 ? h * 0.9 : h * 0.28;
        const x = Math.cos(a) * rr;
        const y = Math.sin(a) * rr;
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.fillStyle = col;
      c.fill();
    },
    hourglass: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      // 上下盖
      c.beginPath();
      c.moveTo(-h * 0.82, -h * 0.82);
      c.lineTo(h * 0.82, -h * 0.82);
      c.moveTo(-h * 0.82, h * 0.82);
      c.lineTo(h * 0.82, h * 0.82);
      c.stroke();
      // 沙漏轮廓
      c.beginPath();
      c.moveTo(-h * 0.58, -h * 0.68);
      c.lineTo(h * 0.58, -h * 0.68);
      c.lineTo(-h * 0.58, h * 0.68);
      c.lineTo(h * 0.58, h * 0.68);
      c.closePath();
      c.stroke();
      // 上沙 / 下沙
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(-h * 0.18, -h * 0.62);
      c.lineTo(h * 0.18, -h * 0.62);
      c.lineTo(0, -h * 0.28);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(-h * 0.38, h * 0.24);
      c.lineTo(h * 0.38, h * 0.24);
      c.lineTo(0, h * 0.66);
      c.closePath();
      c.fill();
    },
    shop: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.rect(-h * 0.74, -h * 0.16, h * 1.48, h * 0.9);
      c.stroke();
      c.beginPath();
      c.moveTo(-h * 0.86, -h * 0.16);
      c.lineTo(-h * 0.7, -h * 0.7);
      c.lineTo(h * 0.7, -h * 0.7);
      c.lineTo(h * 0.86, -h * 0.16);
      c.closePath();
      c.stroke();
      c.beginPath();
      for (let i = -1; i <= 1; i++) {
        c.moveTo(i * h * 0.34 - h * 0.17, -h * 0.16);
        c.quadraticCurveTo(i * h * 0.34, h * 0.02, i * h * 0.34 + h * 0.17, -h * 0.16);
      }
      c.stroke();
      c.beginPath();
      c.moveTo(-h * 0.2, h * 0.74);
      c.lineTo(-h * 0.2, h * 0.26);
      c.lineTo(h * 0.2, h * 0.26);
      c.lineTo(h * 0.2, h * 0.74);
      c.stroke();
    },
    hand: function (c, h, col) {
      c.fillStyle = col;
      // 掌
      rrect(c, -h * 0.5, -h * 0.04, h * 1.0, h * 0.64, h * 0.2);
      c.fill();
      // 四指
      const fx = [-0.36, -0.12, 0.12, 0.36];
      const fl = [0.56, 0.7, 0.66, 0.54];
      for (let i = 0; i < 4; i++) {
        rrect(c, fx[i] * h - h * 0.1, -h * fl[i], h * 0.2, h * (fl[i] + 0.24), h * 0.1);
        c.fill();
      }
      // 拇指
      c.save();
      c.translate(-h * 0.44, h * 0.22);
      c.rotate(-0.95);
      rrect(c, -h * 0.11, -h * 0.08, h * 0.24, h * 0.44, h * 0.11);
      c.fill();
      c.restore();
    },
    grid: function (c, h, col, lw) {
      c.strokeStyle = col;
      c.lineWidth = lw * 0.95;
      const s = h * 0.66;
      for (let i = 0; i < 4; i++) {
        const x = -h * 0.84 + (i % 2) * (s + h * 0.32);
        const y = -h * 0.84 + ((i / 2) | 0) * (s + h * 0.32);
        rrect(c, x, y, s, s, h * 0.08);
        c.stroke();
      }
    }
  };

  const ICON_COLOR = {
    gold: PALETTE.gold,
    coin: PALETTE.gold,
    crown: PALETTE.gold,
    star: PALETTE.gold,
    spark: PALETTE.gold,
    flower: PALETTE.gold,
    hp: PALETTE.crimson,
    heart: PALETTE.crimson,
    cross: PALETTE.crimson,
    seal: PALETTE.crimson,
    check: PALETTE.jade,
    shield: PALETTE.blue,
    moon: PALETTE.ghost,
    cup: PALETTE.ivory,
    hourglass: PALETTE.dim
  };

  function drawIcon(ctx, name, cx, cy, size, opts) {
    if (!ctx || typeof ctx.save !== 'function') return;
    cx = fin(cx, 0);
    cy = fin(cy, 0);
    size = Math.abs(fin(size, 32));
    if (size < 2) return;
    opts = opts || {};
    const alpha = param01(opts.alpha, 1);
    if (alpha <= 0.002) return;
    const col = typeof opts.color === 'string' && opts.color ? opts.color : (ICON_COLOR[name] || PALETTE.ivory);
    const lw = clamp(fin(opts.lineWidth, size * 0.085), 1, size * 0.22);
    const h = size * 0.5;

    ctx.save();
    ctx.globalAlpha = ctx.globalAlpha * alpha;
    ctx.translate(cx, cy);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = lw;

    const painter = ICONS[name];
    if (typeof painter === 'function') {
      painter(ctx, h, col, lw);
    } else {
      // 未知图标：问号圆
      ctx.beginPath();
      ctx.arc(0, 0, h * 0.86, 0, TAU);
      ctx.fillStyle = 'rgba(20,17,14,0.4)';
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.font = 'bold ' + Math.max(7, Math.round(h * 1.05)) + 'px "KaiTi","STKaiti",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = col;
      ctx.fillText('?', 0, h * 0.04);
    }

    ctx.restore();
  }

  /* ============================================================
   * 4) 保护点阵门
   * ============================================================ */
  function drawGate(ctx, cx, cy, w, h, time, opts) {
    if (!ctx || typeof ctx.save !== 'function') return;
    cx = fin(cx, 0);
    cy = fin(cy, 0);
    w = Math.abs(fin(w, 120));
    h = Math.abs(fin(h, 64));
    if (w < 6 || h < 6) return;
    opts = opts || {};
    const hp = param01(opts.hpRatio, 1);
    const flash = cl01(opts.hitFlash);
    const t = fin(time, 0);
    const lw = clamp(Math.min(w, h) * 0.045, 1.5, 3.2);
    const rr = Math.min(w, h) * 0.18;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);

    ctx.save();
    ctx.translate(cx, cy);

    // 基座
    rrect(ctx, -w / 2, -h / 2, w, h, rr);
    ctx.fillStyle = PALETTE.panel;
    ctx.fill();
    ctx.strokeStyle = PALETTE.inkLine;
    ctx.lineWidth = lw;
    ctx.stroke();

    // 内凹
    const ix = w * 0.07;
    const iy = h * 0.10;
    rrect(ctx, -w / 2 + ix, -h / 2 + iy, w - ix * 2, h - iy * 2, rr * 0.6);
    ctx.fillStyle = 'rgba(10,8,6,0.55)';
    ctx.fill();

    // 城门格栅
    const barTop = -h / 2 + h * 0.24;
    const barBot = h / 2 - h * 0.30;
    const barH = barBot - barTop;
    if (barH > 4) {
      // 横向板条
      ctx.save();
      ctx.globalAlpha *= 0.6;
      for (let i = 1; i <= 2; i++) {
        const sy = barTop + (barH * i) / 3 - barH * 0.035;
        rrect(ctx, -w * 0.38, sy, w * 0.76, Math.max(2, barH * 0.07), h * 0.02);
        ctx.fillStyle = PALETTE.border;
        ctx.fill();
      }
      ctx.restore();
      for (let i = 0; i < 4; i++) {
        const bx = -w * 0.34 + i * w * 0.226;
        const bw = Math.max(2, w * 0.055);
        ctx.save();
        ctx.globalAlpha *= 0.55;
        rrect(ctx, bx - bw / 2, barTop, bw, barH, bw * 0.35);
        ctx.fillStyle = PALETTE.tileSide;
        ctx.fill();
        ctx.restore();
        rrect(ctx, bx - bw / 2, barTop, bw, barH, bw * 0.35);
        ctx.strokeStyle = PALETTE.inkLine;
        ctx.lineWidth = Math.max(1, lw * 0.45);
        ctx.stroke();
      }
    }
    // 横梁
    rrect(ctx, -w * 0.4, barTop - h * 0.1, w * 0.8, Math.max(2, h * 0.075), h * 0.03);
    ctx.fillStyle = PALETTE.border;
    ctx.fill();
    ctx.strokeStyle = PALETTE.inkLine;
    ctx.lineWidth = Math.max(1, lw * 0.5);
    ctx.stroke();

    // 中央玉印
    const mr = Math.min(w, h) * 0.21;
    ctx.save();
    ctx.shadowColor = hp > 0.35 ? PALETTE.jade : PALETTE.crimson;
    ctx.shadowBlur = 6 + pulse * 10 + flash * 14;
    circlePath(ctx, 0, -h * 0.02, mr);
    ctx.fillStyle = hp > 0.35 ? PALETTE.jadeDark : PALETTE.crimsonDark;
    ctx.fill();
    ctx.restore();
    circlePath(ctx, 0, -h * 0.02, mr);
    ctx.strokeStyle = PALETTE.inkLine;
    ctx.lineWidth = lw * 0.9;
    ctx.stroke();
    circlePath(ctx, 0, -h * 0.02, mr * 0.66);
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = Math.max(1, lw * 0.5);
    ctx.stroke();
    // 印文（三笔）
    ctx.save();
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = clamp(mr * 0.16, 1, 2.4);
    ctx.beginPath();
    ctx.moveTo(-mr * 0.3, -mr * 0.14);
    ctx.lineTo(mr * 0.3, -mr * 0.14);
    ctx.moveTo(0, -mr * 0.32);
    ctx.lineTo(0, mr * 0.3);
    ctx.moveTo(-mr * 0.26, mr * 0.3);
    ctx.lineTo(mr * 0.26, mr * 0.3);
    ctx.stroke();
    ctx.restore();

    // 生命条
    const bw = w * 0.78;
    const bh = Math.max(3, h * 0.115);
    const by = h / 2 - h * 0.2;
    rrect(ctx, -bw / 2, by, bw, bh, bh * 0.42);
    ctx.fillStyle = 'rgba(12,10,8,0.85)';
    ctx.fill();
    if (hp > 0.001) {
      const col = hp > 0.5 ? PALETTE.jade : hp > 0.25 ? PALETTE.gold : PALETTE.crimson;
      const iw = Math.max(0.8, (bw - 2) * hp);
      rrect(ctx, -bw / 2 + 1, by + 1, iw, Math.max(1, bh - 2), Math.max(0.4, (bh - 2) * 0.42));
      ctx.fillStyle = col;
      ctx.fill();
    }
    // 刻度
    ctx.save();
    ctx.globalAlpha *= 0.35;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) {
      const sx = -bw / 2 + (bw * i) / 5;
      ctx.beginPath();
      ctx.moveTo(sx, by);
      ctx.lineTo(sx, by + bh);
      ctx.stroke();
    }
    ctx.restore();
    rrect(ctx, -bw / 2, by, bw, bh, bh * 0.42);
    ctx.strokeStyle = PALETTE.inkLine;
    ctx.lineWidth = 1;
    ctx.stroke();

    // 破损裂纹
    if (hp < 0.42) {
      ctx.save();
      ctx.globalAlpha *= 0.5 + (1 - hp) * 0.5;
      ctx.strokeStyle = PALETTE.crimson;
      ctx.lineWidth = clamp(Math.min(w, h) * 0.02, 1, 2);
      ctx.beginPath();
      ctx.moveTo(-w * 0.44, -h * 0.4);
      ctx.lineTo(-w * 0.32, -h * 0.1);
      ctx.lineTo(-w * 0.4, h * 0.12);
      ctx.moveTo(w * 0.42, -h * 0.34);
      ctx.lineTo(w * 0.3, -h * 0.04);
      ctx.lineTo(w * 0.38, h * 0.2);
      ctx.stroke();
      ctx.restore();
    }

    // 受击白闪
    if (flash > 0.01) {
      ctx.save();
      rrect(ctx, -w / 2, -h / 2, w, h, rr);
      ctx.globalAlpha *= flash * 0.62;
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha *= flash;
      rrect(ctx, -w / 2, -h / 2, w, h, rr);
      ctx.strokeStyle = PALETTE.crimson;
      ctx.lineWidth = lw * 2;
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }

  /* ============================================================
   * 5) 棋盘格底
   * ============================================================ */
  function drawCell(ctx, x, y, w, h, opts) {
    if (!ctx || typeof ctx.save !== 'function') return;
    x = fin(x, 0);
    y = fin(y, 0);
    w = Math.abs(fin(w, 40));
    h = Math.abs(fin(h, 40));
    if (w < 3 || h < 3) return;
    opts = opts || {};
    const kind = opts.kind || 'empty';
    const state = opts.state || 'none';
    const hover = !!opts.hover;
    const t = fin(opts.t, 0);
    const isPath = kind === 'path' || kind === 'pathStart' || kind === 'pathEnd';

    ctx.save();
    ctx.translate(x, y);
    const rr = Math.min(w, h) * 0.16;

    // 底
    ctx.save();
    rrect(ctx, 0, 0, w, h, rr);
    ctx.globalAlpha *= isPath ? (hover ? 0.9 : 0.72) : (hover ? 0.55 : 0.34);
    ctx.fillStyle = isPath ? PALETTE.pathTint : PALETTE.panel;
    ctx.fill();
    ctx.restore();

    // 内描边
    const inset = Math.max(1.5, Math.min(w, h) * 0.075);
    ctx.save();
    ctx.globalAlpha *= isPath ? 0.5 : 0.32;
    rrect(ctx, inset, inset, w - inset * 2, h - inset * 2, rr * 0.7);
    ctx.strokeStyle = PALETTE.border;
    ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.028);
    ctx.stroke();
    ctx.restore();

    // 路径标识：流动的双箭头，方向由 opts.dir 决定（right/down/left/up，默认向下）
    if (isPath && opts.arrows !== false) {
      const dirAng = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[opts.dir || 'down'];
      const m = Math.min(w, h);
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.rotate(dirAng);
      ctx.globalAlpha *= 0.18;
      ctx.strokeStyle = PALETTE.ivory;
      ctx.lineWidth = Math.max(1.5, m * 0.055);
      ctx.lineJoin = 'round';
      const s = m * 0.12;
      for (let i = 0; i < 2; i++) {
        const cx = -m * 0.16 + i * m * 0.24;
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.6, -s);
        ctx.lineTo(cx + s * 0.5, 0);
        ctx.lineTo(cx - s * 0.6, s);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 出怪点 / 终点
    if (kind === 'pathStart') {
      ctx.save();
      ctx.globalAlpha *= 0.85;
      const s = Math.min(w, h) * 0.22;
      ctx.beginPath();
      ctx.moveTo(w * 0.5 - s, h * 0.5 - s * 0.9);
      ctx.lineTo(w * 0.5 + s, h * 0.5 - s * 0.9);
      ctx.lineTo(w * 0.5, h * 0.5 + s * 0.3);
      ctx.closePath();
      ctx.fillStyle = PALETTE.crimson;
      ctx.fill();
      ctx.strokeStyle = PALETTE.inkLine;
      ctx.lineWidth = Math.max(1, Math.min(w, h) * 0.022);
      ctx.stroke();
      ctx.restore();
    } else if (kind === 'pathEnd') {
      ctx.save();
      ctx.globalAlpha *= 0.8;
      const s = Math.min(w, h) * 0.24;
      rrect(ctx, w * 0.5 - s, h * 0.5 - s, s * 2, s * 2, s * 0.3);
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = Math.max(1.2, Math.min(w, h) * 0.03);
      ctx.stroke();
      ctx.restore();
    }

    // hover
    if (hover) {
      ctx.save();
      ctx.globalAlpha *= 0.55;
      rrect(ctx, 0.5, 0.5, w - 1, h - 1, rr);
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = Math.max(1.2, Math.min(w, h) * 0.032);
      ctx.stroke();
      ctx.restore();
    }

    // 状态
    if (state === 'valid' || state === 'invalid' || state === 'merge') {
      const col = state === 'valid' ? PALETTE.jade : state === 'invalid' ? PALETTE.crimson : PALETTE.gold;
      const lwid = Math.max(1.6, Math.min(w, h) * 0.045);
      ctx.save();
      rrect(ctx, 0, 0, w, h, rr);
      ctx.globalAlpha *= state === 'merge' ? 0.22 + 0.08 * Math.sin(t * 4) : 0.16;
      ctx.fillStyle = col;
      ctx.fill();
      ctx.restore();
      ctx.save();
      rrect(ctx, lwid / 2, lwid / 2, w - lwid, h - lwid, rr);
      ctx.strokeStyle = col;
      ctx.lineWidth = lwid;
      ctx.setLineDash([Math.max(3, w * 0.14), Math.max(3, w * 0.09)]);
      ctx.lineDashOffset = -t * 24;
      ctx.stroke();
      ctx.restore();
      if (state === 'merge') {
        ctx.save();
        const cs = Math.min(w, h) * 0.1;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.6, Math.min(w, h) * 0.035);
        ctx.beginPath();
        ctx.moveTo(w * 0.5 - cs, h * 0.5);
        ctx.lineTo(w * 0.5 + cs, h * 0.5);
        ctx.moveTo(w * 0.5, h * 0.5 - cs);
        ctx.lineTo(w * 0.5, h * 0.5 + cs);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  /* ============================================================
   * 导出
   * ============================================================ */
  MJF.Sprites = {
    tileLoadState,
    VERSION: '1.0.0',
    PALETTE: PALETTE,
    ENEMY_IDS: ENEMY_IDS,
    drawTile: drawTile,
    drawEnemy: drawEnemy,
    drawIcon: drawIcon,
    drawGate: drawGate,
    drawCell: drawCell
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
