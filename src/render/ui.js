/* 雀阵前线 - 画布 UI 框架：即时模式控件 / 字体 / 输入 / 提示 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});

  const FONT = {
    ui: '"Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif',
    deco: '"KaiTi","STKaiti","SimSun",serif',
  };

  const P = {
    ink: '#14110e',
    ink2: '#1b1611',
    panel: '#231c16',
    panel2: '#2b231b',
    panel3: '#33291f',
    line: '#4a3c2c',
    line2: '#65523c',
    ivory: '#f2e7d2',
    dim: '#a89680',
    dim2: '#9a8a76',
    gold: '#d8ab4e',
    goldDim: '#8a6a26',
    jade: '#59b894',
    jadeDim: '#2f6b55',
    crimson: '#c9503c',
    crimsonDim: '#7d2a20',
    blue: '#5b8cb8',
    blueDim: '#31536e',
    purple: '#8b6ba8',
    ghost: '#a9c4d4',
    white: '#fff8ec',
  };

  const UI = {
    W: 1280,
    H: 800,
    portrait: false,
    P,
    FONT,
    dpr: 1,
    canvas: null,
    ctx: null,
    input: {
      x: -1,
      y: -1,
      pressX: -1,
      pressY: -1,
      down: false,
      pressed: false,
      released: false,
      rightPressed: false,
      rightClick: false,
      wheel: 0,
      keys: {},
      keyPressed: {},
    },
    hot: [],
    hoverAny: false,
    time: 0,
    frameNo: 0,
    baseCursor: 'default',
    toasts: [],
    mouseHide: 0,
  };

  function sfx(name, opts) {
    if (MJF.Sfx && MJF.Sfx.play) {
      try {
        MJF.Sfx.play(name, opts);
      } catch (e) {
        /* 音效失败不影响游戏 */
      }
    }
  }
  UI.sfx = sfx;

  /* 大数字格式化：1234 → 1.2k，1234567 → 1.2m，9.3e9 → 9.3b
   * v1.24：无尽后期伤害/金币会到千亿级，直接写出来满屏都是数字，玩家要求缩写。 */
  function num(v) {
    const n = Number(v);
    if (!isFinite(n)) return '0';
    const neg = n < 0 ? '-' : '';
    const a = Math.abs(n);
    if (a < 1000) return neg + String(Math.round(a));
    const units = [
      [1e12, 't'],
      [1e9, 'b'],
      [1e6, 'm'],
      [1e3, 'k'],
    ];
    let i = 0;
    while (i < units.length - 1 && a < units[i][0]) i++;
    let s = (a / units[i][0]).toFixed(1);
    // 999.96k 会进位成 1000.0k，往上一档
    if (Number(s) >= 1000 && i > 0) {
      i -= 1;
      s = (a / units[i][0]).toFixed(1);
    }
    return neg + s + units[i][1];
  }
  UI.num = num;

  /* ---------- 基础绘制 ---------- */
  function roundRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
  UI.roundRect = roundRect;

  UI.text = function (str, x, y, opts) {
    opts = opts || {};
    const ctx = UI.ctx;
    const size = opts.size || 16;
    const font = opts.font || FONT.ui;
    const weight = opts.weight || 'normal';
    ctx.save();
    ctx.font = weight + ' ' + size + 'px ' + font;
    ctx.fillStyle = opts.color || P.ivory;
    ctx.textAlign = opts.align || 'left';
    ctx.textBaseline = opts.baseline || 'middle';
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    let s = String(str);
    if (opts.maxWidth) {
      while (ctx.measureText(s).width > opts.maxWidth && s.length > 1) {
        s = s.slice(0, -2) + '…';
      }
    }
    if (opts.shadow) {
      ctx.shadowColor = opts.shadow;
      ctx.shadowBlur = opts.shadowBlur || 8;
    }
    ctx.fillText(s, x, y);
    ctx.restore();
  };

  UI.measure = function (str, size, font, weight) {
    const ctx = UI.ctx;
    ctx.save();
    ctx.font = (weight || 'normal') + ' ' + (size || 16) + 'px ' + (font || FONT.ui);
    const w = ctx.measureText(String(str)).width;
    ctx.restore();
    return w;
  };

  UI.wrap = function (str, maxWidth, size, font) {
    const ctx = UI.ctx;
    ctx.save();
    ctx.font = 'normal ' + (size || 16) + 'px ' + (font || FONT.ui);
    const out = [];
    let line = '';
    for (const ch of String(str)) {
      if (ch === '\n') {
        out.push(line);
        line = '';
        continue;
      }
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        out.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) out.push(line);
    ctx.restore();
    return out;
  };

  UI.panel = function (x, y, w, h, opts) {
    opts = opts || {};
    const ctx = UI.ctx;
    ctx.save();
    roundRect(ctx, x, y, w, h, opts.r || 10);
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, opts.top || '#2a2219');
    g.addColorStop(1, opts.bottom || '#1d1712');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = opts.border || P.line;
    ctx.lineWidth = opts.lw || 1.5;
    ctx.stroke();
    if (opts.glow) {
      ctx.strokeStyle = opts.glow;
      ctx.lineWidth = 1;
      roundRect(ctx, x + 2, y + 2, w - 4, h - 4, (opts.r || 10) - 2);
      ctx.globalAlpha = 0.35;
      ctx.stroke();
    }
    ctx.restore();
  };

  UI.hit = function (x, y, w, h) {
    const i = UI.input;
    const inside = i.x >= x && i.x <= x + w && i.y >= y && i.y <= y + h;
    if (inside) UI.hoverAny = true;
    return inside;
  };

  // 按钮：返回本帧是否被点击
  UI.button = function (x, y, w, h, label, opts) {
    opts = opts || {};
    const ctx = UI.ctx;
    UI.hot.push({ x, y, w, h, label: String(label) });
    const hovered = !opts.disabled && UI.hit(x, y, w, h);
    const pressed = hovered && UI.input.down;
    let top = opts.top || '#3a2f23';
    let bottom = opts.bottom || '#241d16';
    if (opts.primary) {
      top = hovered ? '#e0b75c' : '#c79a41';
      bottom = hovered ? '#a97d2b' : '#8f6820';
    } else if (hovered) {
      top = '#4a3c2b';
      bottom = '#2c241a';
    }
    if (opts.disabled) {
      top = '#241f19';
      bottom = '#1b1712';
    }
    const off = pressed ? 1 : 0;
    ctx.save();
    roundRect(ctx, x, y + off, w, h, opts.r || 8);
    const g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = opts.disabled ? '#3a3128' : opts.primary ? '#f0cf8a' : '#6b5942';
    ctx.lineWidth = opts.primary ? 2 : 1.4;
    ctx.stroke();
    ctx.restore();
    const tcol = opts.disabled ? '#6a5f52' : opts.primary ? '#20180d' : hovered ? P.white : P.ivory;
    const mainDy = opts.sub ? -8 : 0;
    UI.text(label, x + w / 2, y + h / 2 + off + (opts.dy || 0) + mainDy, {
      size: opts.size || 17,
      color: tcol,
      align: 'center',
      weight: opts.weight || 'bold',
      font: opts.font,
    });
    if (opts.sub) {
      UI.text(opts.sub, x + w / 2, y + h - 10 + off, {
        size: 11,
        color: opts.disabled ? '#5c5246' : opts.primary ? '#3c2a10' : P.dim,
        align: 'center',
      });
    }
    if (hovered && UI.input.pressed && !opts.disabled) {
      sfx('click');
      return true;
    }
    return false;
  };

  UI.iconButton = function (x, y, s, icon, opts) {
    opts = opts || {};
    UI.hot.push({ x, y, w: s, h: s, label: 'icon:' + icon });
    const hovered = UI.hit(x, y, s, s);
    const ctx = UI.ctx;
    ctx.save();
    roundRect(ctx, x, y, s, s, 7);
    ctx.fillStyle = opts.active ? '#5a4321' : hovered ? '#3b3024' : '#241d16';
    ctx.fill();
    ctx.strokeStyle = opts.active ? P.gold : '#4a3c2c';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    ctx.restore();
    if (MJF.Sprites && MJF.Sprites.drawIcon) {
      MJF.Sprites.drawIcon(ctx, icon, x + s / 2, y + s / 2, s * 0.56, { color: opts.active ? P.gold : hovered ? P.ivory : P.dim });
    } else {
      UI.text(icon, x + s / 2, y + s / 2, { size: s * 0.4, align: 'center', color: P.ivory });
    }
    if (hovered && UI.input.pressed && !opts.disabled) {
      sfx('click');
      return true;
    }
    return false;
  };

  UI.bar = function (x, y, w, h, pct, opts) {
    opts = opts || {};
    const ctx = UI.ctx;
    const p = Math.max(0, Math.min(1, pct));
    ctx.save();
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = opts.bg || '#1a1510';
    ctx.fill();
    if (p > 0) {
      roundRect(ctx, x, y, Math.max(h, w * p), h, h / 2);
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, opts.color2 || opts.color || P.jade);
      g.addColorStop(1, opts.color || P.jade);
      ctx.fillStyle = g;
      ctx.fill();
    }
    ctx.strokeStyle = opts.border || 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.stroke();
    ctx.restore();
    if (opts.text) {
      UI.text(opts.text, x + w / 2, y + h / 2, { size: opts.size || 12, color: opts.textColor || '#f0e6d2', align: 'center', weight: 'bold' });
    }
  };

  UI.chip = function (x, y, label, opts) {
    opts = opts || {};
    const size = opts.size || 12;
    const w = UI.measure(label, size) + (opts.padX || 10) * 2;
    const h = opts.h || 22;
    const ctx = UI.ctx;
    ctx.save();
    roundRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = opts.bg || 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = opts.border || 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    UI.text(label, x + w / 2, y + h / 2, { size, color: opts.color || P.ivory, align: 'center' });
    return w;
  };

  UI.toast = function (msg, kind) {
    // 同一句话同时只保留一条（避免重复提示叠在一起）
    for (let i = 0; i < UI.toasts.length; i++) {
      if (UI.toasts[i].msg === String(msg)) {
        UI.toasts[i].t = 0;
        UI.toasts[i].ttl = Math.max(UI.toasts[i].ttl, 2.6);
        return;
      }
    }
    UI.toasts.push({ msg: String(msg), kind: kind || 'info', t: 0, ttl: 2.6 });
    if (UI.toasts.length > 4) UI.toasts.shift();
  };

  UI.drawToasts = function (dt, startY) {
    const ctx = UI.ctx;
    // 默认画在棋盘下沿（手牌栏上方），不遮挡棋盘内容
    let y = startY != null ? startY : (MJF.Renderer && MJF.Renderer.L ? (UI.portrait ? MJF.Renderer.L.handY - 46 : MJF.Renderer.L.boardY + MJF.Renderer.L.cellH * MJF.Renderer.L.rows + 10) : 108);
    for (let i = UI.toasts.length - 1; i >= 0; i--) {
      const t = UI.toasts[i];
      t.t += dt;
      t.ttl -= dt;
      if (t.ttl <= 0) {
        UI.toasts.splice(i, 1);
        continue;
      }
      const a = Math.min(1, t.ttl * 2) * Math.min(1, t.t * 6);
      const w = Math.min(560, UI.measure(t.msg, 15) + 40);
      ctx.save();
      ctx.globalAlpha = a;
      roundRect(ctx, 300 - w / 2, y, w, 34, 8);
      ctx.fillStyle = 'rgba(22,18,14,0.92)';
      ctx.fill();
      ctx.strokeStyle = t.kind === 'bad' ? P.crimson : t.kind === 'good' ? P.jade : P.line2;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      UI.text(t.msg, 300, y + 17, { size: 15, color: t.kind === 'bad' ? '#e8a08e' : t.kind === 'good' ? '#9fe0c4' : P.ivory, align: 'center' });
      ctx.restore();
      y += 40;
    }
  };

  /* ---------- 画布与缩放 ---------- */
  UI.setup = function (canvas) {
    UI.canvas = canvas;
    UI.ctx = canvas.getContext('2d');
    UI.resize();
    window.addEventListener('resize', UI.resize);
    UI.bindInput(canvas);
  };

  UI.resize = function () {
    const canvas = UI.canvas;
    if (!canvas) return;
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    /* v1.28：竖屏布局
     * 逻辑分辨率按窗口方向切换：横屏 1280×800（原版），竖屏 800×1280。
     * 竖屏下渲染器会换成「棋盘在上、手牌居中、面板做成标签页」的布局。 */
    const portrait = winH > winW * 1.15;
    if (portrait !== UI.portrait) {
      UI.portrait = portrait;
      // v1.30.2：竖屏逻辑宽度收到 640（原来 800），同样屏幕下缩放从 0.45 提到 0.56，字更大
      UI.W = portrait ? 640 : 1280;
      UI.H = portrait ? Math.max(1024, Math.min(1700, Math.round(640 * (winH / Math.max(1, winW))))) : 800;
      if (MJF.Renderer && MJF.Renderer.applyLayout) MJF.Renderer.applyLayout(portrait);
    }
    const scale = Math.min(winW / UI.W, winH / UI.H);
    const cssW = Math.floor(UI.W * scale);
    const cssH = Math.floor(UI.H * scale);
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    canvas.style.left = Math.floor((winW - cssW) / 2) + 'px';
    canvas.style.top = Math.floor((winH - cssH) / 2) + 'px';
    const dpr = Math.min(2.5, (window.devicePixelRatio || 1) * Math.max(1, scale));
    UI.dpr = dpr;
    canvas.width = Math.round(UI.W * dpr);
    canvas.height = Math.round(UI.H * dpr);
    const ctx = UI.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
  };

  /* v1.27：移动端触摸支持
   * 用 Pointer Events 统一处理鼠标 / 触摸：
   *   · 单指按下 = 鼠标左键（拖拽、点击）
   *   · 单指长按 480ms（没有移动）= 右键（拆一张 / 收回）
   *   · 双指拖动 = 滚轮（图鉴、遗物列表翻页）
   * 所有触摸都会 preventDefault，避免页面滚动 / 双击缩放。 */
  UI.touch = false;

  UI.bindInput = function (canvas) {
    const toLocal = (e) => {
      const rect = canvas.getBoundingClientRect();
      const sx = UI.W / rect.width;
      const sy = UI.H / rect.height;
      return { x: (e.clientX - rect.left) * sx, y: (e.clientY - rect.top) * sy };
    };
    const pointers = new Map(); // id -> { x, y, type }
    let longTimer = null;
    let pressX = 0;
    let pressY = 0;
    let moved = false;
    let scrolling = false;
    let scrollLastY = 0;

    const clearLong = () => {
      if (longTimer) {
        clearTimeout(longTimer);
        longTimer = null;
      }
    };

    const endPress = (released) => {
      clearLong();
      if (scrolling) {
        scrolling = false;
        scrollLastY = 0;
        return;
      }
      UI.input.down = false;
      if (released) UI.input.released = true;
    };

    canvas.addEventListener('pointermove', (e) => {
      const p = toLocal(e);
      const rec = pointers.get(e.pointerId);
      if (rec) {
        rec.x = p.x;
        rec.y = p.y;
      }
      if (e.pointerType === 'touch') {
        // 双指拖动 = 滚动
        if (pointers.size >= 2) {
          if (!scrolling) {
            scrolling = true;
            moved = true;
            clearLong();
            UI.input.down = false;
            UI.input.pressed = false;
          }
          const ys = [];
          pointers.forEach((v) => ys.push(v.y));
          const avgY = ys.reduce((a, b) => a + b, 0) / ys.length;
          if (scrollLastY) UI.input.wheel -= (avgY - scrollLastY) / 26; // 手指上滑 = 向下翻
          scrollLastY = avgY;
        }
        if (!moved && (Math.abs(p.x - pressX) > 8 || Math.abs(p.y - pressY) > 8)) {
          moved = true;
          clearLong();
        }
      }
      UI.input.x = p.x;
      UI.input.y = p.y;
      UI.mouseHide = 0;
    });

    canvas.addEventListener('pointerdown', (e) => {
      const p = toLocal(e);
      pointers.set(e.pointerId, { x: p.x, y: p.y, type: e.pointerType });
      UI.input.x = p.x;
      UI.input.y = p.y;
      UI.mouseHide = 0;
      if (e.pointerType === 'touch') {
        UI.touch = true;
        e.preventDefault();
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch (err) {
          /* ignore */
        }
      }
      if (e.button === 2) {
        UI.input.rightPressed = true;
        UI.input.rightClick = true;
        return;
      }
      // 第二根手指按下 → 进入滚动模式，取消点击/拖拽
      if (pointers.size >= 2) {
        scrolling = true;
        moved = true;
        clearLong();
        UI.input.down = false;
        UI.input.pressed = false;
        const ys = [];
        pointers.forEach((v) => ys.push(v.y));
        scrollLastY = ys.reduce((a, b) => a + b, 0) / ys.length;
        return;
      }
      UI.input.down = true;
      UI.input.pressed = true;
      UI.input.pressX = p.x;
      UI.input.pressY = p.y;
      pressX = p.x;
      pressY = p.y;
      moved = false;
      if (MJF.Sfx && MJF.Sfx.init) MJF.Sfx.init();
      if (e.pointerType === 'touch') {
        clearLong();
        // 长按 → 右键（拆一张 / 收回），按下期间不移动才算
        longTimer = setTimeout(() => {
          if (!moved && !scrolling) {
            UI.input.rightPressed = true;
            UI.input.rightClick = true;
            UI.input.pressed = false;
            UI.input.down = false;
          }
          longTimer = null;
        }, 480);
      }
    });

    const onUp = (e) => {
      pointers.delete(e.pointerId);
      if (e.button === 2) {
        UI.input.rightPressed = false;
        return;
      }
      if (e.pointerType === 'touch' && e.preventDefault) e.preventDefault();
      endPress(true);
    };
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', (e) => {
      pointers.delete(e.pointerId);
      endPress(false);
    });
    // 指针移出画布后松手也要收到（用 window 兜底）
    window.addEventListener('pointerup', (e) => {
      if (pointers.has(e.pointerId)) onUp(e);
    });
    window.addEventListener('pointercancel', (e) => {
      if (pointers.has(e.pointerId)) {
        pointers.delete(e.pointerId);
        endPress(false);
      }
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('wheel', (e) => {
      UI.input.wheel += Math.sign(e.deltaY);
      e.preventDefault();
    }, { passive: false });
    window.addEventListener('keydown', (e) => {
      UI.input.keys[e.key.toLowerCase()] = true;
      UI.input.keyPressed[e.key.toLowerCase()] = true;
      if (MJF.Sfx && MJF.Sfx.init) MJF.Sfx.init();
      if (e.key === ' ') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      UI.input.keys[e.key.toLowerCase()] = false;
    });
    // 触摸兜底：阻止页面滚动 / 双击缩放（pointer 事件已经 preventDefault，这里再保险一层）
    const stop = (e) => {
      if (e.touches && e.touches.length >= 1) e.preventDefault();
    };
    canvas.addEventListener('touchstart', stop, { passive: false });
    canvas.addEventListener('touchmove', stop, { passive: false });
  };

  UI.beginFrame = function () {
    UI.frameNo++;
    UI.hot.length = 0;
    UI.hoverAny = false;
    UI.ctx.setTransform(UI.dpr, 0, 0, UI.dpr, 0, 0);
    UI.ctx.clearRect(0, 0, UI.W, UI.H);
  };

  UI.endFrame = function () {
    UI.input.pressed = false;
    UI.input.released = false;
    UI.input.rightPressed = false;
    UI.input.rightClick = false;
    UI.input.wheel = 0;
    UI.input.keyPressed = {};
    UI.canvas.style.cursor = UI.hoverAny ? 'pointer' : UI.baseCursor || 'default';
  };

  UI.key = function (k) {
    return !!UI.input.keyPressed[k.toLowerCase()];
  };
  UI.keyDown = function (k) {
    return !!UI.input.keys[k.toLowerCase()];
  };

  MJF.UI = UI;
})(typeof globalThis !== 'undefined' ? globalThis : this);
