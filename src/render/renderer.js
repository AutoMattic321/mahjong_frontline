/* 雀阵前线 - 主渲染器（全部内容绘制在单一画布上） */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const UI = MJF.UI;
  const P = UI.P;
  const T = MJF.Tiles;
  const C = MJF.Combos;
  const Content = MJF.Content;

  const LAYOUT_LANDSCAPE = {
    cellW: 90,
    cellH: 132,
    boardX: 24,
    boardY: 78,
    cols: 8,
    rows: 4,
    gateW: 52,
    panelX: 808,
    panelY: 64,
    panelW: 448,
    panelH: 528,
    handY: 628,
    handH: 162,
    handTileW: 58,
    handTileH: 80,
    handTileGap: 12,
    handStartX: 28,
  };
  /* v1.28 竖屏：800×1280
   * 顶栏 0-96，棋盘 94-578，手牌 584-742，标签页面板 750-1272 */
  const LAYOUT_PORTRAIT = {
    cellW: 66,
    cellH: 104,
    boardX: 12,
    boardY: 420,
    cols: 8,
    rows: 4,
    gateW: 40,
    panelX: 0,
    panelY: 0,
    panelW: 500,
    panelH: 400,
    handY: 0,
    handH: 128,
    handTileW: 38,
    handTileH: 54,
    handTileGap: 5,
    handStartX: 10,
  };

  const L = Object.assign({}, LAYOUT_LANDSCAPE);

  const R = {
    L,
    t: 0,
    fx: [],
    particles: [],
    shake: 0,
    flash: 0,
    huFlash: 0,
    ghostPulse: 0,
    bgCache: null,
    dmgAcc: {},
  };

  /* v1.30：竖屏纵向分区（从上到下）
   *   安全区 → 顶栏 → 遗物 → 手牌构成 → 地图（居中）→ 牌市/战况 → 手牌 */
  /* v1.35：竖屏分区按屏幕高度等比分配（适配 16:9 ~ 21:9 各种机型）
   *   · 顶部安全区：给刘海/状态栏留距离，按高度 3% 算（30~52）
   *   · 各面板高度按比例给，再夹到可用区间；剩下的都给地图 */
  R.portraitMetrics = function () {
    const H = UI.H;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
    const SAFE = clamp(H * 0.028, 28, 46);
    const topbarH = clamp(H * 0.095, 100, 140);
    const relicsY = SAFE + topbarH + 6;
    const relicsH = clamp(H * 0.088, 96, 140);
    const yakuY = relicsY + relicsH + 6;
    // 「手牌构成」内容会随场上牌数变多（牌面 + 两行提示），高度给足
    const yakuH = clamp(H * 0.135, 165, 200);
    // 底部：牌市（小）在最下，手牌（大）在它上面
    const shopH = clamp(H * 0.17, 212, 242);
    const shopY = H - shopH - 8;
    const handH = clamp(H * 0.145, 158, 205);
    const handY = shopY - 6 - handH;
    const midTop = yakuY + yakuH + 6;
    const midBot = handY - 6;
    const avail = Math.max(200, midBot - midTop);
    // v1.41：格宽先定，格高按长宽比夹住（横屏是 90×132 ≈ 1:1.47），避免又窄又高
    const cellW = Math.max(48, Math.min(62, Math.floor((UI.W - 24 - 20 - 40) / 8)));
    const cellMaxH = Math.min(116, Math.round(cellW * 1.45));
    const cellH = clamp((avail - 24) / 4, 56, cellMaxH);
    const boardH = cellH * 4;
    const boardY = Math.round(midTop + 12 + (avail - 24 - boardH) / 2);
    // 面板缩放：字号整体放大
    const scale = 1.32;
    const panelW = Math.min(480, Math.floor((UI.W - 8) / scale));
    const tx = Math.round((UI.W - panelW * scale) / 2);
    return { SAFE, topbarH, relicsY, relicsH, yakuY, yakuH, shopY, shopH, handY, handH, cellW, cellH, boardY, scale, panelW, tx };
  };

  R.applyLayout = function (portrait) {
    Object.assign(L, portrait ? LAYOUT_PORTRAIT : LAYOUT_LANDSCAPE);
    if (portrait) {
      const m = R.portraitMetrics();
      L.boardY = m.boardY;
      L.cellH = m.cellH;
      // 棋盘整体（含右侧门）水平居中
      L.cellW = m.cellW;
      L.boardX = Math.max(10, Math.round((UI.W - (L.cellW * L.cols + 20 + L.gateW)) / 2) + 10);
      L.panelW = m.panelW;
      L.handY = m.handY;
      L.handH = m.handH;
      L.panelH = m.shopH;
    }
    R.bgCache = null;
  };
  R.LAYOUT_PORTRAIT = LAYOUT_PORTRAIT;
  R.LAYOUT_LANDSCAPE = LAYOUT_LANDSCAPE;

  /* ================= 坐标 ================= */
  R.cellX = (c) => L.boardX + c * L.cellW;
  R.cellY = (r) => L.boardY + r * L.cellH;
  R.cellCenter = (r, c) => ({ x: L.boardX + c * L.cellW + L.cellW / 2, y: L.boardY + r * L.cellH + L.cellH / 2 });
  R.cellAt = function (x, y) {
    const c = Math.floor((x - L.boardX) / L.cellW);
    const r = Math.floor((y - L.boardY) / L.cellH);
    if (c < 0 || c >= L.cols || r < 0 || r >= L.rows) return null;
    return { r, c };
  };
  R.handTileRect = function (i) {
    const x = L.handStartX + i * (L.handTileW + L.handTileGap);
    return { x, y: L.handY + (UI.portrait ? 50 : 28), w: L.handTileW, h: L.handTileH };
  };
  R.handIndexAt = function (x, y, count) {
    for (let i = count - 1; i >= 0; i--) {
      const r = R.handTileRect(i);
      if (x >= r.x && x <= r.x + r.w && y >= r.y - 10 && y <= r.y + r.h) return i;
    }
    return -1;
  };

  /* ================= 背景 ================= */
  function buildBackground() {
    // 一次性生成水墨噪点底图
    const c = document.createElement('canvas');
    c.width = UI.W;
    c.height = UI.H;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(UI.W * 0.45, UI.H * 0.42, 80, UI.W * 0.5, UI.H * 0.5, UI.W * 0.78);
    grad.addColorStop(0, '#241d16');
    grad.addColorStop(0.55, '#1a1510');
    grad.addColorStop(1, '#0e0b09');
    g.fillStyle = grad;
    g.fillRect(0, 0, UI.W, UI.H);
    // 纸纹
    for (let i = 0; i < 3200; i++) {
      const x = Math.random() * UI.W;
      const y = Math.random() * UI.H;
      const a = Math.random() * 0.045;
      g.fillStyle = Math.random() > 0.5 ? 'rgba(230,210,170,' + a + ')' : 'rgba(0,0,0,' + a * 1.6 + ')';
      g.fillRect(x, y, 1 + Math.random() * 2, 1);
    }
    // 暗角
    const vg = g.createRadialGradient(UI.W / 2, UI.H / 2, UI.H * 0.35, UI.W / 2, UI.H / 2, UI.H * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = vg;
    g.fillRect(0, 0, UI.W, UI.H);
    R.bgCache = c;
  }

  R.drawBackground = function () {
    if (!R.bgCache) buildBackground();
    UI.ctx.drawImage(R.bgCache, 0, 0, UI.W, UI.H);
  };

  /* ================= 顶栏 ================= */
  /* v1.30：竖屏顶栏（两行，顶部留安全区）
   *   第一行：回合 / 幕 / 金币 / 大号菜单键
   *   第二行：保护点 / 部署 / 手牌 / 暂停 / 速度 */
  R.drawTopbarPortrait = function (game) {
    const ctx = UI.ctx;
    const run = game.run;
    const m = R.portraitMetrics();
    const SAFE = m.SAFE;
    const H = m.topbarH;
    ctx.save();
    ctx.fillStyle = 'rgba(16,12,9,0.86)';
    ctx.fillRect(0, 0, UI.W, SAFE + H);
    ctx.strokeStyle = 'rgba(120,96,60,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, SAFE + H + 0.5);
    ctx.lineTo(UI.W, SAFE + H + 0.5);
    ctx.stroke();
    ctx.restore();

    // 第一行
    const row1 = SAFE + Math.round(H * 0.2);
    UI.text('雀阵前线', 20, row1 + 2, { size: 22, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    if (!run) return;
    const actName = ['一', '二', '三'][run.act - 1] || '—';
    UI.text(run.endless ? '无尽' : '第' + actName + '幕', 116, row1 - 12, { size: 11.5, color: P.dim });
    UI.text(run.endless ? '回合 ' + run.round : run.round + ' / ' + run.totalRounds, 116, row1 + 8, { size: 20, color: P.ivory, weight: 'bold' });
    const rd = run.roundDef;
    UI.text(rd.name, 250, row1, { size: 13, color: rd.boss ? P.crimson : rd.elite ? P.gold : P.dim, maxWidth: 150 });

    // 金币：贴着菜单左侧，数字再长也不会被菜单压住
    const goldX = UI.W - 62 - 14 - 8 - UI.measure(UI.num(run.gold), 20, null, 'bold');
    if (MJF.Sprites && MJF.Sprites.drawIcon) MJF.Sprites.drawIcon(ctx, 'coin', goldX - 24, row1, 20);
    UI.text(UI.num(run.gold), goldX, row1, { size: 20, color: P.gold, weight: 'bold' });

    // 大号菜单键（离顶部远一点，手指好点）
    const menuX = UI.W - 62;
    const menuY = SAFE + 6;
    if (UI.hot) UI.hot.push({ x: menuX, y: menuY, w: 52, h: 52, label: '菜单' });
    const hovered = UI.hit(menuX, menuY, 52, 52);
    UI.roundRect(ctx, menuX, menuY, 52, 52, 12);
    ctx.fillStyle = hovered ? '#3b3024' : '#2a2219';
    ctx.fill();
    ctx.strokeStyle = hovered ? P.gold : P.line2;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    UI.text('菜单', menuX + 26, menuY + 26, { size: 15, color: hovered ? P.gold : P.ivory, align: 'center', weight: 'bold' });
    if (hovered && UI.input.pressed) game.openMenu();

    // 第二行
    const row2 = SAFE + Math.round(H * 0.62);
    const hpPct = run.protectHp / run.protectMaxHp;
    UI.text('保护点', 20, row2 - 12, { size: 13, color: P.dim });
    UI.bar(20, row2 - 2, 200, 16, hpPct, {
      color: hpPct > 0.5 ? P.jade : hpPct > 0.25 ? P.gold : P.crimson,
      text: UI.num(run.protectHp) + ' / ' + UI.num(run.protectMaxHp),
      size: 10.5,
    });
    UI.text('部署 ' + run.usedSlots() + '/' + run.deploySlots, 226, row2 - 12, { size: 14, color: run.usedSlots() >= run.deploySlots ? P.gold : P.dim });
    UI.text('手牌 ' + run.hand.length + '/' + run.handSize, 226, row2 + 8, { size: 14, color: P.dim });

    if (UI.iconButton(392, row2 - 8, 36, 'pause', { active: game.paused })) game.togglePause();
    const speeds = [1, 2, 4, 8];
    speeds.forEach((s, i) => {
      const x = 438 + i * 46;
      const active = game.speed === s;
      const hov = UI.hit(x, row2 - 10, 40, 32);
      ctx.save();
      UI.roundRect(ctx, x, row2 - 10, 38, 30, 7);
      ctx.fillStyle = active ? '#5a4321' : hov ? '#3b3024' : '#241d16';
      ctx.fill();
      ctx.strokeStyle = active ? P.gold : '#4a3c2c';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
      UI.text(s + '×', x + 19, row2 + 5, { size: 14.5, color: active ? P.gold : P.dim, align: 'center', weight: 'bold' });
      if (hov && UI.input.pressed) {
        game.speed = s;
        UI.sfx('click');
      }
    });
  };

  R.drawTopbar = function (game) {
    if (UI.portrait) return R.drawTopbarPortrait(game);
    const ctx = UI.ctx;
    const run = game.run;
    ctx.save();
    ctx.fillStyle = 'rgba(16,12,9,0.78)';
    ctx.fillRect(0, 0, UI.W, 56);
    ctx.strokeStyle = 'rgba(120,96,60,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 56.5);
    ctx.lineTo(UI.W, 56.5);
    ctx.stroke();
    ctx.restore();

    // 标题
    UI.text('雀阵前线', 24, 29, { size: 26, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    UI.text('v' + (MJF.VERSION || '0.1'), 138, 33, { size: 11.5, color: P.dim2 });

    if (!run) return;
    // 幕与回合（无尽模式只显示回合数，不显示虚假上限）
    const actName = ['一', '二', '三'][run.act - 1] || '—';
    UI.text(run.endless ? '无尽模式' : '第' + actName + '幕', 250, 20, { size: 12, color: P.dim });
    UI.text(run.endless ? '回合 ' + run.round : '回合 ' + run.round + '/' + run.totalRounds, 250, 38, { size: 17, color: P.ivory, weight: 'bold' });
    const rd = run.roundDef;
    UI.text(rd.name, 372, 20, { size: 14, color: rd.boss ? P.crimson : rd.elite ? P.gold : P.dim });
    // 本回合敌军构成（v1.22：无尽后期可能 8 群 × 几十只，改成摘要，避免被 238px 截断）
    const comp = {};
    for (const wv of rd.waves) comp[wv.type] = (comp[wv.type] || 0) + wv.count;
    const types = Object.keys(comp);
    const total = types.reduce((a, k) => a + comp[k], 0);
    const names = types.map((k) => (Content.ENEMIES[k] ? Content.ENEMIES[k].name : k));
    let compStr;
    if (types.length <= 3) {
      compStr = types.map((k, i) => names[i] + '×' + comp[k]).join(' ');
    } else {
      compStr = '共 ' + UI.num(total) + ' 敌 · ' + names.slice(0, 2).join('/') + ' 等 ' + types.length + ' 种';
    }
    UI.text(rd.boss ? '首领战 · ' + compStr : compStr, 372, 38, {
      size: 11.5,
      color: rd.boss ? '#e8a08e' : P.dim2,
      maxWidth: 238,
    });

    // 保护点
    const hpPct = run.protectHp / run.protectMaxHp;
    UI.text('保护点', 620, 20, { size: 12, color: P.dim });
    UI.bar(620, 30, 200, 16, hpPct, { color: hpPct > 0.5 ? P.jade : hpPct > 0.25 ? P.gold : P.crimson, text: UI.num(run.protectHp) + ' / ' + UI.num(run.protectMaxHp), size: 11 });

    // 金币
    if (MJF.Sprites && MJF.Sprites.drawIcon) MJF.Sprites.drawIcon(ctx, 'coin', 862, 30, 22);
    else UI.text('金', 862, 30, { size: 16, color: P.gold, align: 'center' });
    UI.text(UI.num(run.gold), 880, 30, { size: 19, color: P.gold, weight: 'bold' });

    // 席位/手牌
    UI.text('部署 ' + run.usedSlots() + '/' + run.deploySlots, 960, 20, { size: 12, color: run.usedSlots() >= run.deploySlots ? P.gold : P.dim });
    UI.text('手牌 ' + run.hand.length + '/' + run.handSize, 960, 38, { size: 12, color: P.dim });

    // 控制按钮
    const bx = 1040;
    if (UI.iconButton(bx, 12, 32, 'pause', { active: game.paused })) game.togglePause();
    // v1.21：玩家反馈「无尽后面出怪要很久，加个 8 倍速」——现在是 1/2/4/8 四档
    const speeds = [1, 2, 4, 8];
    speeds.forEach((s, i) => {
      const x = bx + 40 + i * 34;
      const active = game.speed === s;
      const ctx2 = UI.ctx;
      const hovered = UI.hit(x, 12, 28, 32);
      ctx2.save();
      UI.roundRect(ctx2, x, 12, 28, 32, 6);
      ctx2.fillStyle = active ? '#5a4321' : hovered ? '#3b3024' : '#241d16';
      ctx2.fill();
      ctx2.strokeStyle = active ? P.gold : '#4a3c2c';
      ctx2.lineWidth = 1.2;
      ctx2.stroke();
      ctx2.restore();
      UI.text(s + '×', x + 14, 28, { size: 14, color: active ? P.gold : P.dim, align: 'center', weight: 'bold' });
      if (hovered && UI.input.pressed) {
        game.speed = s;
        UI.sfx('click');
      }
    });
    // 菜单（v1.17：移到最右上角；图鉴与音量都在菜单里）
    const menuX = 1232;
    if (UI.iconButton(menuX, 12, 32, 'hand', {})) game.openMenu();
    // 快捷键提示贴在菜单按钮下面（原来在右下角，玩家反映找不到）
    {
      const kw = UI.measure('Esc', 10.5) + 10;
      UI.roundRect(ctx, menuX + 16 - kw / 2, 47, kw, 15, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(216,171,78,0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
      UI.text('Esc', menuX + 16, 54.5, { size: 10.5, color: P.dim, align: 'center' });
    }
  };

  /* ================= 棋盘 ================= */
  function pathCellSet(map) {
    const set = {};
    for (const p of map.paths) for (const cell of p) set[cell[0] + ',' + cell[1]] = true;
    return set;
  }

  R.drawBoard = function (game) {
    const ctx = UI.ctx;
    const run = game.run;
    const map = run.map;
    const onPath = pathCellSet(map);
    const battle = game.battle;

    // 棋盘底板
    UI.panel(L.boardX - 10, L.boardY - 10, L.cellW * L.cols + 20 + L.gateW, L.cellH * L.rows + 20, {
      r: 14,
      top: '#241d16',
      bottom: '#191410',
      border: '#4a3c2c',
      lw: 2,
    });

    for (let r = 0; r < L.rows; r++) {
      for (let c = 0; c < L.cols; c++) {
        const x = R.cellX(c);
        const y = R.cellY(r);
        const isPath = !!onPath[r + ',' + c];
        const hover = game.hover && game.hover.r === r && game.hover.c === c;
        ctx.save();
        if (MJF.Sprites && MJF.Sprites.drawCell) {
          MJF.Sprites.drawCell(ctx, x + 3, y + 3, L.cellW - 6, L.cellH - 6, {
            kind: isPath ? 'path' : 'empty',
            hover,
            state: game.cellState ? game.cellState(r, c) : 'none',
            dir: 'right',
            t: R.t,
          });
        } else {
          ctx.fillStyle = isPath ? '#332a1f' : '#221b15';
          UI.roundRect(ctx, x + 3, y + 3, L.cellW - 6, L.cellH - 6, 6);
          ctx.fill();
          ctx.strokeStyle = 'rgba(90,74,52,0.35)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        // 敌人路径：土色走廊 + 虚线边
        if (isPath) {
          ctx.globalAlpha = 0.5;
          UI.roundRect(ctx, x + 8, y + 5, L.cellW - 16, L.cellH - 10, 5);
          ctx.fillStyle = 'rgba(150,92,54,0.30)';
          ctx.fill();
          ctx.globalAlpha = 0.55;
          ctx.setLineDash([7, 6]);
          ctx.strokeStyle = 'rgba(224,170,110,0.5)';
          ctx.lineWidth = 1.4;
          ctx.stroke();
          ctx.setLineDash([]);
        }
        // 场外格：更淡的描边，表示可自由布阵
        if (!isPath) {
          ctx.globalAlpha = 0.5;
          UI.roundRect(ctx, x + 6, y + 5, L.cellW - 12, L.cellH - 10, 5);
          ctx.strokeStyle = 'rgba(110,92,68,0.28)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    // 悬停空格提示
    if (game.hover && !game.dragTile && !game.dragUnit) {
      const u = run.unitAt(game.hover.r, game.hover.c);
      if (!u) {
        const isPath = !!onPath[game.hover.r + ',' + game.hover.c];
        if (isPath) {
          R.setTooltip('路中格', ['在敌人路径上：生命 +25%、防御 +30%', '可阻挡敌人前进，但会被攻击'], P.crimson);
        } else {
          R.setTooltip('场外格', ['不在路径上：攻击 +20%、射程 +0.5', '不会被敌人攻击，适合放输出组合'], P.jade);
        }
      }
    }
    // 列分隔线
    for (let c = 1; c < L.cols; c++) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = '#6b5942';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(L.boardX + c * L.cellW, L.boardY + 6);
      ctx.lineTo(L.boardX + c * L.cellW, L.boardY + L.cellH * L.rows - 6);
      ctx.stroke();
      ctx.restore();
    }

    // 路径箭头（指示敌人前进方向）
    const paths = map.paths;
    for (let pi = 0; pi < paths.length; pi++) {
      const path = paths[pi];
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const ax = L.boardX + a[1] * L.cellW + L.cellW / 2;
        const ay = L.boardY + a[0] * L.cellH + L.cellH / 2;
        const bx = L.boardX + b[1] * L.cellW + L.cellW / 2;
        const by = L.boardY + b[0] * L.cellH + L.cellH / 2;
        const mx = ax + (bx - ax) * 0.5;
        const my = ay + (by - ay) * 0.5;
        const ang = Math.atan2(by - ay, bx - ax);
        ctx.save();
        ctx.globalAlpha = 0.26 + 0.07 * Math.sin(R.t * 2 + i * 0.7);
        ctx.translate(mx, my);
        ctx.rotate(ang);
        ctx.fillStyle = '#f0d9a8';
        ctx.beginPath();
        ctx.moveTo(9, 0);
        ctx.lineTo(-6, 7);
        ctx.lineTo(-6, -7);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    // 保护点阵门（画在棋盘右侧，每个 gate 对应一行）
    const gates = map.gates || [];
    for (let i = 0; i < gates.length; i++) {
      const g = gates[i];
      const gw = L.gateW - 6;
      const gh = Math.min(L.cellH - 16, 96);
      const cx = L.boardX + L.cols * L.cellW + L.gateW / 2 + 4;
      const cy = L.boardY + g[0] * L.cellH + L.cellH / 2;
      const hpRatio = run.protectHp / run.protectMaxHp;
      const col = hpRatio > 0.5 ? P.jade : hpRatio > 0.25 ? P.gold : P.crimson;
      ctx.save();
      // 从路径末端到阵门的连线
      ctx.globalAlpha = 0.35;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(L.boardX + L.cols * L.cellW - 2, cy);
      ctx.lineTo(cx - gw / 2, cy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      // 墙体
      UI.roundRect(ctx, cx - gw / 2, cy - gh / 2, gw, gh, 5);
      const gg = ctx.createLinearGradient(cx - gw / 2, cy, cx + gw / 2, cy);
      gg.addColorStop(0, '#4a4238');
      gg.addColorStop(1, '#2a241d');
      ctx.fillStyle = gg;
      ctx.fill();
      ctx.strokeStyle = '#6b5942';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      // 城门横纹
      ctx.globalAlpha = 0.5;
      ctx.strokeStyle = '#1a1410';
      ctx.lineWidth = 1;
      for (let k = 1; k < 4; k++) {
        const y = cy - gh / 2 + (gh * k) / 4;
        ctx.beginPath();
        ctx.moveTo(cx - gw / 2 + 3, y);
        ctx.lineTo(cx + gw / 2 - 3, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      // 护盾徽记
      ctx.beginPath();
      ctx.moveTo(cx, cy - 13);
      ctx.lineTo(cx + 9, cy - 9);
      ctx.lineTo(cx + 9, cy + 3);
      ctx.lineTo(cx, cy + 13);
      ctx.lineTo(cx - 9, cy + 3);
      ctx.lineTo(cx - 9, cy - 9);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.92;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // 旗（向右飘）
      const flap = Math.sin(R.t * 3 + i) * 3;
      ctx.strokeStyle = '#8a7a62';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx + gw / 2 - 6, cy - gh / 2 + 6);
      ctx.lineTo(cx + gw / 2 - 6, cy - gh / 2 - 12);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(cx + gw / 2 - 6, cy - gh / 2 - 12);
      ctx.lineTo(cx + gw / 2 + 6 + flap, cy - gh / 2 - 9);
      ctx.lineTo(cx + gw / 2 - 6, cy - gh / 2 - 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // 出怪点标记（棋盘左边缘）
    for (let pi = 0; pi < paths.length; pi++) {
      const s = paths[pi][0];
      const cx = L.boardX + 12;
      const cy = L.boardY + s[0] * L.cellH + L.cellH / 2;
      ctx.save();
      ctx.globalAlpha = 0.5 + 0.3 * Math.sin(R.t * 3 + pi);
      ctx.strokeStyle = P.crimson;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 9, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  
    // 双路覆盖提示：构筑阶段用淡金点标出「能同时打到两条路」的格子
    if (game.mode === 'prep' && run._dualCells) {
      const pulse = 0.35 + 0.25 * Math.sin((game.time || 0) * 2.4);
      ctx.save();
      ctx.globalAlpha = pulse;
      for (const cell of run._dualCells) {
        const occ = run.grid[cell[0]][cell[1]];
        if (occ) continue; // 已有牌就不提示
        const px = R.L.boardX + cell[1] * R.L.cellW + R.L.cellW / 2;
        const py = R.L.boardY + cell[0] * R.L.cellH + R.L.cellH - 14;
        ctx.beginPath();
        ctx.arc(px, py, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#d8ab4e';
        ctx.fill();
      }
      ctx.restore();
    }
};

  /* ================= 单位 ================= */
  const KIND_LABEL = { pair: '对', run: '顺', triplet: '刻', quad: '杠', single: '' };
  const KIND_COLOR = { pair: P.blue, run: P.jade, triplet: P.gold, quad: P.crimson, single: '#6b5942' };

  // 格子里的牌尺寸（横向组合：牌横向挨着排）
  // 牌尺寸：格子内留出一圈空隙（左右各 9px、上下各 14px），
  // 否则牌面贴着格子边会显得臃肿拥挤
  R.tileSize = function () {
    const padX = 9;
    const padY = 14;
    const w = L.cellW - padX * 2;
    const h = Math.min(L.cellH - padY * 2, w / 0.75);
    return { w, h };
  };

  function unitBounds(unit) {
    const cols = unit.cells.map((x) => x.c);
    const left = Math.min.apply(null, cols);
    const right = Math.max.apply(null, cols);
    const row = unit.cells[0].r;
    return {
      x: R.cellX(left) + 4,
      y: R.cellY(row) + 6,
      w: (right - left + 1) * L.cellW - 8,
      h: L.cellH - 12,
    };
  }
  R.unitBounds = unitBounds;

  R.unitTooltip = function (u, game) {
    const st = u.stats;
    const tags = (u.tags || []).join(' · ');
    const lines = [
      '攻击 ' + Math.round(st.atk) + ' · 攻速 ' + st.aspd.toFixed(2) + '/s · 射程 ' + st.range.toFixed(1),
      '生命 ' + Math.round(u.maxHp || st.hp) + ' · 防御 ' + Math.round(st.def) + ' / 法抗 ' + Math.round(st.mres),
      '阻挡 ' + st.block + ' · 目标 ' + (st.targets || 1) + ' · 破甲 ' + Math.round((st.pen || 0) * 100) + '%',
    ];
    if (tags) lines.push('特性：' + tags);
    const dps = C.estimateDps({ stats: st }, 22);
    lines.push('估算 DPS ' + dps + '（对护甲 22 目标）');
    lines.push((u.onPath ? '位于路中：生命/防御加成' : '位于场外：攻击/射程加成') + ' · 占 ' + C.KINDS[u.kind].slots + ' 席');

    // 伤害拆解（v1.8：玩家反馈「伤害计算不清晰」）
    const battle = game && game.battle;
    if (battle && battle.explainDamage) {
      // 战斗中用场上最强的一个敌人做样本，把每一步摊开
      let sample = null;
      let bestHp = -1;
      for (const e of battle.enemies) {
        if (!e.alive) continue;
        if (e.hp > bestHp) {
          bestHp = e.hp;
          sample = e;
        }
      }
      if (sample) {
        const ex = battle.explainDamage(u, sample);
        lines.push('—— 对「' + sample.name + '」单次伤害 ' + ex.final + ' ——');
        for (const s of ex.steps) {
          lines.push('  ' + s.label + ' ' + s.value + (s.note ? '  (' + s.note + ')' : ''));
        }
      }
    } else {
      const mt = st.dmgType === 'magic' ? '法抗' : '护甲';
      lines.push('伤害公式：攻击 × 100/(100+' + mt + '×(1-穿透)) × 胡牌倍率 × 各增伤');
    }
    R.setTooltip(u.name, lines, u.kind === 'quad' ? P.crimson : u.kind === 'single' ? P.dim : P.gold);
  };
  R.drawUnits = function (game) {
    const ctx = UI.ctx;
    const battle = game.battle;
    const run = game.run;
    const baseUnits = battle ? battle.units : run.units;

    R.heldTile = game.dragTile || (game.selectedHand >= 0 && run.hand[game.selectedHand] ? run.hand[game.selectedHand] : null);
    // 计算「可杠目标」：手里/拖着的这张牌，场上有同款刻子就能杠
    R.kanHint = null;
    if (R.heldTile && !battle) {
      const code = T.codeOf(R.heldTile);
      const hits = run.units.filter((u2) => u2.kind === 'triplet' && T.codeOf(u2.tiles[0]) === code);
      if (hits.length) R.kanHint = hits;
    }
    for (const u of baseUnits) {
      const b = unitBounds(u);
      const kind = u.kind;
      const col = KIND_COLOR[kind] || P.dim;
      const dying = battle && u.dead;
      const disabled = battle && u.disabled > 0;
      const dragging = game.dragUnit && game.dragUnit.id === u.id;

      ctx.save();
      if (dying) ctx.globalAlpha = 0.25;
      else if (dragging) ctx.globalAlpha = 0.35;
      // 组合底板
      if (kind !== 'single') {
        UI.roundRect(ctx, b.x, b.y, b.w, b.h, 9);
        const g = ctx.createLinearGradient(b.x, b.y, b.x, b.y + b.h);
        g.addColorStop(0, 'rgba(255,255,255,0.07)');
        g.addColorStop(1, 'rgba(0,0,0,0.25)');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.globalAlpha = (dying ? 0.25 : 1) * (0.55 + 0.25 * Math.sin(R.t * 1.6));
        ctx.lineWidth = 1.6;
        UI.roundRect(ctx, b.x, b.y, b.w, b.h, 9);
        ctx.stroke();
        ctx.globalAlpha = dying ? 0.25 : 1;
      }
      // 路径/场外加成标记
      if (kind === 'single') {
        UI.roundRect(ctx, b.x, b.y, b.w, b.h, 9);
        ctx.fillStyle = 'rgba(255,255,255,0.03)';
        ctx.fill();
      }
      ctx.restore();

      // 牌面
      const ts = R.tileSize();
      const tileW = ts.w;
      const tileH = ts.h;
      // 杠：4 张牌压缩进 3 格 —— 中间格叠放两张（错位重叠），让「四张合一」一眼可见
      const quadPair = u.kind === 'quad' && u.cells.length === 3;
      for (let i = 0; i < u.cells.length; i++) {
        const cell = u.cells[i];
        const tile = u.tiles[i] || u.tiles[0];
        const cx = R.cellX(cell.c) + L.cellW / 2;
        const cy = R.cellY(cell.r) + L.cellH / 2;
        const selected = game.selectedUnit && game.selectedUnit.id === u.id;
        // 中间格是否有第二张（杠的第 4 张）
        const hasStack = quadPair && i === 1 && u.tiles.length >= 4;
        if (hasStack) {
          const t2 = u.tiles[3] || tile;
          // 底层：向左上错位（v1.11：缩小到 0.86 并内收，避免右/下边缘被裁掉）
          if (MJF.Sprites && MJF.Sprites.drawTile) {
            MJF.Sprites.drawTile(ctx, T.codeOf(t2), cx - tileW / 2 - 4, cy - tileH / 2 - 4, tileW * 0.88, tileH * 0.88, { dim: 0.22 });
          }
        }
        if (MJF.Sprites && MJF.Sprites.drawTile) {
          // 上层牌向左上偏移（而不是右下），保证始终落在格内
          const off = hasStack ? -3 : 0;
          const shrink = hasStack ? 0.9 : 1;
          const tw2 = tileW * shrink;
          const th2 = tileH * shrink;
          MJF.Sprites.drawTile(ctx, T.codeOf(tile), cx - tw2 / 2 + off, cy - th2 / 2 + off, tw2, th2, {
            glow: selected ? '#f0cf8a' : null,
            // 组合类型由右上角圆标统一表示，牌面不再重复画 badge（反馈：两处标志意义不明）
            dim: disabled ? 0.55 : 0,
          });
          // 叠放提示：右上角小角标「4」
          if (hasStack) {
            ctx.save();
            ctx.globalAlpha = 0.92;
            ctx.fillStyle = '#c9503c';
            ctx.beginPath();
            ctx.arc(cx + tw2 / 2 - 4, cy - th2 / 2 + 10, 7.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
            UI.text('4', cx + tw2 / 2 - 4, cy - th2 / 2 + 10.5, { size: 11.5, color: '#fff', align: 'center', weight: 'bold' });
          }
        } else {
          ctx.save();
          ctx.fillStyle = '#f6efe0';
          UI.roundRect(ctx, cx - tileW / 2, cy - tileH / 2, tileW, tileH, 5);
          ctx.fill();
          ctx.strokeStyle = '#1a1410';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          UI.text(T.nameOf(tile), cx, cy, { size: 18, color: '#23303a', align: 'center', weight: 'bold' });
          ctx.restore();
        }
      }

      // 单位信息条（血量 / 状态）
      if (battle) {
        const hpPct = Math.max(0, u.hp / u.maxHp);
        if (hpPct < 0.999 || u.shield > 0) {
          const bw = Math.min(72, b.w - 16);
          UI.bar(b.x + (b.w - bw) / 2, b.y + b.h - 5, bw, 5, hpPct, { color: hpPct > 0.5 ? P.jade : hpPct > 0.25 ? P.gold : P.crimson });
          if (u.shield > 0) {
            UI.bar(b.x + (b.w - bw) / 2, b.y + b.h - 9, bw, 3, Math.min(1, u.shield / (u.maxHp * 0.35)), { color: P.blue });
          }
        }
        if (disabled) {
          ctx.save();
          ctx.globalAlpha = 0.75;
          ctx.strokeStyle = P.purple;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(b.x + b.w / 2, b.y + b.h / 2, Math.min(b.w, b.h) * 0.34, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
          UI.text('封', b.x + b.w / 2, b.y + b.h / 2, { size: 20, color: P.purple, align: 'center', weight: 'bold' });
        }
        if (u.flash > 0) {
          ctx.save();
          ctx.globalAlpha = u.flash * 0.5;
          ctx.fillStyle = '#ffffff';
          UI.roundRect(ctx, b.x, b.y, b.w, b.h, 9);
          ctx.fill();
          ctx.restore();
        }
      }

      // 拿牌时高亮可与之组合的牌
      if (R.heldTile && !battle) {
        const held = T.codeOf(R.heldTile);
        const canPair = u.tiles.some((t) => T.codeOf(t) === held && u.kind !== 'quad');
        const canRun = u.tiles.some((t) => {
          if (t.s !== R.heldTile.s || t.s === 'z') return false;
          return Math.abs(t.n - R.heldTile.n) <= 2;
        });
        if (canPair || canRun) {
          const pulse = 0.55 + 0.35 * Math.sin(R.t * 5);
          ctx.save();
          ctx.globalAlpha = pulse;
          ctx.strokeStyle = canPair ? '#ffe08a' : '#8ff0c8';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([6, 4]);
          UI.roundRect(ctx, b.x - 2, b.y - 2, b.w + 4, b.h + 4, 10);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      // 悬停提示
      if (game.hover && !game.dragTile && !game.dragUnit) {
        const hit = u.cells.some((cell) => cell.r === game.hover.r && cell.c === game.hover.c);
        if (hit) R.unitTooltip(u, game);
      }
      // 「可杠」提示：拖着一张牌时，若场上有同款刻子，则该刻子微微闪光
      if (R.kanHint && !battle) {
        const hitKan = R.kanHint.some((u2) => u2.id === u.id);
        if (hitKan) {
          const pulse = 0.5 + 0.5 * Math.sin(R.t * 5);
          ctx.save();
          ctx.globalAlpha = 0.30 + 0.42 * pulse;
          ctx.strokeStyle = '#ffd76a';
          ctx.lineWidth = 3;
          ctx.shadowColor = '#ffd76a';
          ctx.shadowBlur = 14 + pulse * 12;
          UI.roundRect(ctx, b.x - 2, b.y - 2, b.w + 4, b.h + 4, 10);
          ctx.stroke();
          ctx.restore();
          UI.text('可杠', b.x + b.w / 2, b.y - 8, {
            size: 12,
            color: '#ffe08a',
            align: 'center',
            weight: 'bold',
            shadow: 'rgba(0,0,0,0.9)',
            shadowBlur: 5,
          });
        }
      }

      // 选中高亮：明显的金色描边 + 四角标记
      if (game.selectedUnit && game.selectedUnit.id === u.id && !battle) {
        const pulse2 = 0.75 + 0.25 * Math.sin(R.t * 6);
        ctx.save();
        ctx.globalAlpha = pulse2;
        ctx.strokeStyle = '#ffe08a';
        ctx.lineWidth = 3;
        UI.roundRect(ctx, b.x - 3, b.y - 3, b.w + 6, b.h + 6, 10);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffe08a';
        const m = 7;
        const cs = 10;
        const corners = [
          [b.x - 3, b.y - 3, 1, 1],
          [b.x + b.w + 3, b.y - 3, -1, 1],
          [b.x - 3, b.y + b.h + 3, 1, -1],
          [b.x + b.w + 3, b.y + b.h + 3, -1, -1],
        ];
        for (const [cx, cy, dx, dy] of corners) {
          ctx.fillRect(cx - 2, cy - 2, m * dx, 4);
          ctx.fillRect(cx - 2, cy - 2, 4, m * dy);
        }
        ctx.restore();
      }

      // 组合角标
      if (kind !== 'single') {
        const label = KIND_LABEL[kind];
        ctx.save();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(b.x + b.w - 9, b.y + 9, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();
        UI.text(label, b.x + b.w - 9, b.y + 9.5, { size: 11, color: '#1a1410', align: 'center', weight: 'bold' });
      }
    }
  };

  /* ================= 敌人 ================= */
  R.drawEnemies = function (game) {
    const battle = game.battle;
    if (!battle) return;
    const ctx = UI.ctx;
    // 裁剪到棋盘内，避免敌人叠到顶栏
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.boardX - 6, L.boardY - 4, L.cellW * L.cols + L.gateW + 14, L.cellH * L.rows + 8);
    ctx.clip();
    for (const e of battle.enemies) {
      if (!e.alive) continue;
      const p = battle.posOf(e);
      const x = L.boardX + p.x * L.cellW;
      const y = L.boardY + p.y * L.cellH;
      let size = (e.def.radius || 0.32) * L.cellW * 3.5 * (0.55 + 0.45 * e.spawnT);
      // 首领按层级放大：小首领 2.0 格、断牌兽 2.3 格、终盘 2.7 格（普通兵约 1.2 格）
      if (e.boss) {
        const cap = e.finalBoss ? L.cellW * 2.7 : e.typeId === 'breaker' ? L.cellW * 2.3 : L.cellW * 2.0;
        size = Math.min(size, cap);
      }
      if (MJF.Sprites && MJF.Sprites.drawEnemy) {
        MJF.Sprites.drawEnemy(ctx, e.typeId, x, y, size, R.t, {
          flash: e.flash,
          hpRatio: e.hp / e.maxHp,
          boss: e.boss,
          bossBar: false,
          spawn: e.spawnT,
          alpha: 1,
        });
      } else {
        ctx.save();
        ctx.fillStyle = e.def.tint || '#999';
        ctx.beginPath();
        ctx.arc(x, y, size * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      // 血条（非首领）
      if (!e.boss) {
        const bw = Math.max(30, size * 0.62);
        const pct = Math.max(0, e.hp / e.maxHp);
        if (pct < 0.999) {
          UI.bar(x - bw / 2, y - size * 0.46 - 6, bw, 4, pct, {
            color: pct > 0.5 ? '#c0503c' : pct > 0.25 ? '#c98a3c' : '#8a2a20',
            bg: 'rgba(0,0,0,0.55)',
          });
        }
      }
      // 悬停敌人：显示它的机制与应对（v1.8：玩家反馈敌方机制不可见）
      if (UI.input.x >= x - size * 0.5 && UI.input.x <= x + size * 0.5 && UI.input.y >= y - size * 0.5 && UI.input.y <= y + size * 0.5) {
        const mech = Content.enemyMechanics ? Content.enemyMechanics(e.typeId) : [];
        const tl = [
          '生命 ' + Math.round(e.hp) + ' / ' + e.maxHp + ' · 护甲 ' + Math.round(e.armor) + ' / 法抗 ' + Math.round(e.mres),
          '移动速度 ' + e.speed.toFixed(2) + ' · 漏怪扣 ' + (e.finalBoss ? '全部' : e.leak) + ' 点',
        ];
        if (mech.length) {
          for (const m of mech) {
            tl.push('机制：' + m.what);
            tl.push('应对：' + m.counter);
          }
        } else {
          tl.push('无特殊机制，靠输出堆过去');
        }
        R.setTooltip(e.name, tl, e.boss ? P.crimson : e.kind === 'elite' ? P.gold : P.ivory);
      }
      // 状态标记
      if (e.status.stun > 0) {
        UI.text('★', x, y - size * 0.45, { size: 14, color: '#ffe08a', align: 'center' });
      }
      if (e.status.slowT > 0) {
        ctx.save();
        ctx.globalAlpha = 0.45;
        ctx.strokeStyle = P.blue;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(x, y, size * 0.42, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      if (e.shield > 0) {
        ctx.save();
        ctx.globalAlpha = 0.4 + 0.2 * Math.sin(R.t * 6);
        ctx.strokeStyle = '#9fd8ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, y, size * 0.46, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
    // 首领血条：画在棋盘上方（boardY 之上），绝不盖住第 0 行单位
    const boss = battle.enemies.find((e) => e.boss && e.alive);
    if (boss) {
      const w = L.cellW * L.cols - 24;
      const x = L.boardX + 12;
      const y = L.boardY - 12;
      ctx.save();
      ctx.globalAlpha = 0.85;
      UI.roundRect(ctx, x - 6, y - 14, w + 12, 34, 8);
      ctx.fillStyle = 'rgba(12,9,7,0.82)';
      ctx.fill();
      ctx.restore();
      UI.text(boss.name, x + w / 2, y - 6, { size: 11, color: '#ffb8a8', align: 'center', weight: 'bold' });
      UI.bar(x, y, w, 9, boss.hp / boss.maxHp, { color: P.crimson, bg: 'rgba(0,0,0,0.6)' });
    }
  };

  /* ================= 特效 ================= */
  R.spawnBurst = function (x, y, color, n, spread, size) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = Math.random() * (spread || 90) + 20;
      R.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 20,
        life: 0.4 + Math.random() * 0.5,
        t: 0,
        color,
        size: (size || 3) * (0.6 + Math.random() * 0.8),
      });
    }
  };

  R.consumeBattleFx = function (game) {
    const battle = game.battle;
    if (!battle || !battle.fx.length) return;
    const ctx = UI.ctx;
    if (!ctx) return;
    for (const f of battle.fx) {
      if (f.t === 'boom') {
        // v1.21：这块原来读 f.age（从没被赋值过），所以爆炸特效一直是 NaN、根本没画出来。
        // 改成走 R.fx 的 ring，正常淡出。
        const p = R.cellCenter(f.y, f.x);
        const rad = (f.r || 1.8) * L.cellW;
        R.fx.push({ kind: 'ring', x: p.x, y: p.y, r: rad, color: '#ffcf6a', t: 0, life: 0.38 });
        R.spawnBurst(p.x, p.y, '#ffd85a', 14, 140, 3);
      } else if (f.t === 'chain') {
        // 弹射 / 溢出伤害的连线
        const a = R.cellCenter(f.y0, f.x0);
        const b2 = R.cellCenter(f.y1, f.x1);
        R.fx.push({
          kind: 'line',
          x0: a.x,
          y0: a.y,
          x1: b2.x,
          y1: b2.y,
          color: f.overkill ? '#ffb070' : f.kind === 'magic' ? '#9ad8ff' : '#ffe0a0',
          width: f.overkill ? 3.6 : 2.2,
          t: 0,
          life: 0.24,
        });
      } else if (f.t === 'reflect') {
        const a = R.cellCenter(f.y, f.x);
        const b2 = R.cellCenter(f.y2, f.x2);
        R.fx.push({ kind: 'line', x0: a.x, y0: a.y, x1: b2.x, y1: b2.y, color: '#9ac8ff', width: 2.6, t: 0, life: 0.32 });
      } else if (f.t === 'dmg') {
        const x = L.boardX + f.x * L.cellW;
        const y = L.boardY + f.y * L.cellH;
        // 同一敌人短时间内的伤害合并成一个数字，避免刷屏
        const key = f.id != null ? 'e' + f.id : 'p' + Math.round(f.x * 10) + ':' + Math.round(f.y * 10);
        let acc = R.dmgAcc[key];
        if (!acc) acc = R.dmgAcc[key] = { v: 0, x, y, kind: f.kind, crit: false, timer: 0 };
        acc.v += f.v;
        acc.x = x;
        acc.y = y;
        acc.kind = f.kind;
        acc.crit = acc.crit || f.crit;
        acc.timer = 0;
        R.spawnBurst(x, y, f.kind === 'magic' ? '#6fa8d8' : '#e8c070', 2, 50, 2.2);
      } else if (f.t === 'shot') {
        /* v1.21：玩家反馈「子弹做的有点小且缺乏变化」。
         * 现在弹道按组合类型走不同贴图：飞刀 / 炸弹 / 激光 / 符纸 / 光柱 / 冲击波。 */
        const fallback = f.kind === 'magic' ? 'bolt' : f.big ? 'heavy' : 'arrow';
        const bullet = f.bullet || fallback;
        R.fx.push({
          kind: bullet,
          x0: L.boardX + f.x0 * L.cellW,
          y0: L.boardY + f.y0 * L.cellH,
          x1: L.boardX + f.x1 * L.cellW,
          y1: L.boardY + f.y1 * L.cellH,
          t: 0,
          life: bullet === 'bomb' ? 0.26 : bullet === 'laser' ? 0.13 : bullet === 'talisman' ? 0.22 : 0.18,
          color: f.kind === 'magic' ? '#a6d8ff' : '#ffd98a',
          width: f.big ? 3.6 : 2.2,
          big: !!f.big,
        });
      } else if (f.t === 'death') {
        const x = L.boardX + f.x * L.cellW;
        const y = L.boardY + f.y * L.cellH;
        const color = f.boss ? '#ffb060' : f.kind === 'elite' ? '#d8c070' : '#c88a70';
        R.spawnBurst(x, y, color, f.boss ? 34 : 12, f.boss ? 190 : 110, f.boss ? 4 : 2.6);
        if (f.boss) R.shake = Math.max(R.shake, 16);
      } else if (f.t === 'leak') {
        R.shake = Math.max(R.shake, f.boss ? 18 : 8);
        R.flash = Math.max(R.flash, 0.55);
        const x = L.boardX + f.x * L.cellW;
        const y = L.boardY + f.y * L.cellH;
        R.fx.push({ kind: 'text', x, y, vy: -50, t: 0, life: 1.1, text: '-' + f.v, color: '#ff8a72', size: 22 });
      } else if (f.t === 'spawn') {
        const x = L.boardX + f.x * L.cellW;
        const y = L.boardY + f.y * L.cellH;
        R.spawnBurst(x, y, '#7a6a52', 6, 40, 2);
      } else if (f.t === 'hu') {
        R.huFlash = 1;
        R.shake = Math.max(R.shake, 12);
        UI.sfx('hu');
      } else if (f.t === 'huHit') {
        const x = L.boardX + f.x * L.cellW;
        const y = L.boardY + f.y * L.cellH;
        R.spawnBurst(x, y, '#ffe08a', 10, 120, 3);
      } else if (f.t === 'nuke') {
        R.flash = Math.max(R.flash, 0.35);
      } else if (f.t === 'disable') {
        const x = L.boardX + f.x * L.cellW;
        const y = L.boardY + f.y * L.cellH;
        R.spawnBurst(x, y, '#b48ad8', 14, 70, 2.6);
      } else if (f.t === 'unitDeath') {
        const x = L.boardX + f.x * L.cellW;
        const y = L.boardY + f.y * L.cellH;
        R.spawnBurst(x, y, '#f2e7d2', 16, 120, 3);
        R.shake = Math.max(R.shake, 8);
        UI.sfx('kill');
        UI.toast('组合单位阵亡，胡牌被动摇！', 'bad');
      } else if (f.t === 'end') {
        if (f.win) {
          UI.sfx('win');
        } else {
          UI.sfx('lose');
        }
      } else if (f.t === 'wave') {
        UI.sfx('wave');
      } else if (f.t === 'miss') {
        const x = L.boardX + f.x * L.cellW;
        const y = L.boardY + f.y * L.cellH;
        R.fx.push({ kind: 'text', x, y, vy: -30, t: 0, life: 0.5, text: '闪避', color: '#8ea6b8', size: 12 });
      } else if (f.t === 'shield') {
        const x = L.boardX + (f.x || 0) * L.cellW;
        const y = L.boardY + (f.y || 0) * L.cellH;
        R.fx.push({ kind: 'ring', x, y, t: 0, life: 0.5, r: 40, color: '#9fd8ff' });
      } else if (f.t === 'heal') {
        const x = L.boardX + (f.x || 0) * L.cellW;
        const y = L.boardY + (f.y || 0) * L.cellH;
        R.fx.push({ kind: 'text', x, y, vy: -40, t: 0, life: 0.8, text: '+' + (f.v || 0), color: '#8fe0b0', size: 14 });
        R.fx.push({ kind: 'ring', x, y, t: 0, life: 0.5, r: 44, color: '#8fe0b0' });
      } else if (f.t === 'enrage') {
        R.shake = Math.max(R.shake, 12);
        R.flash = Math.max(R.flash, 0.4);
      }
    }
    battle.fx.length = 0;
  };

  R.updateFx = function (dt) {
    // 伤害数字聚合：每 0.22 秒把同一敌人的累计伤害弹成一个数字
    for (const k in R.dmgAcc) {
      const a = R.dmgAcc[k];
      a.timer += dt;
      if (a.timer >= 0.22) {
        R.fx.push({
          kind: 'text',
          x: a.x + (Math.random() - 0.5) * 26,
          y: a.y - 22 - Math.random() * 8,
          vy: -54,
          t: 0,
          life: 0.6,
          text: UI.num(a.v),
          color: a.kind === 'magic' ? '#9fd8ff' : '#ffe4b0',
          size: a.crit ? 18 : 14,
        });
        delete R.dmgAcc[k];
      }
    }
    for (let i = R.fx.length - 1; i >= 0; i--) {
      const f = R.fx[i];
      f.t += dt;
      if (f.vy) f.y += f.vy * dt;
      if (f.t >= f.life) R.fx.splice(i, 1);
    }
    for (let i = R.particles.length - 1; i >= 0; i--) {
      const p = R.particles[i];
      p.t += dt;
      if (p.t >= p.life) {
        R.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 220 * dt;
      p.vx *= 0.96;
    }
    R.shake = Math.max(0, R.shake - dt * 60);
    R.flash = Math.max(0, R.flash - dt * 2.4);
    R.huFlash = Math.max(0, R.huFlash - dt * 1.2);
  };

  R.drawFx = function () {
    const ctx = UI.ctx;
    for (const f of R.fx) {
      const k = f.t / f.life;
      ctx.save();
      if (f.kind === 'text') {
        ctx.globalAlpha = 1 - k * k;
        UI.text(f.text, f.x, f.y, {
          size: f.size,
          color: f.color,
          align: 'center',
          weight: 'bold',
          shadow: 'rgba(0,0,0,0.9)',
          shadowBlur: 4,
        });
      } else if (
        f.kind === 'line' ||
        f.kind === 'arrow' ||
        f.kind === 'bolt' ||
        f.kind === 'heavy' ||
        f.kind === 'knife' ||
        f.kind === 'bomb' ||
        f.kind === 'laser' ||
        f.kind === 'talisman' ||
        f.kind === 'shock'
      ) {
        ctx.globalAlpha = 1 - k;
        const px = f.x0 + (f.x1 - f.x0) * k;
        const py = f.y0 + (f.y1 - f.y0) * k;
        if (f.kind === 'subtle' || f.kind === 'line') {
          ctx.strokeStyle = f.color;
          ctx.lineWidth = f.width * (1 - k * 0.6);
          ctx.beginPath();
          ctx.moveTo(f.x0, f.y0);
          ctx.lineTo(f.x1, f.y1);
          ctx.stroke();
        } else if (f.kind === 'arrow') {
          // 物理：金色箭矢 + 短拖尾
          const ang = Math.atan2(f.y1 - f.y0, f.x1 - f.x0);
          ctx.strokeStyle = 'rgba(255,217,138,' + (0.45 * (1 - k)) + ')';
          ctx.lineWidth = 3 * (1 - k * 0.7);
          ctx.beginPath();
          ctx.moveTo(px - Math.cos(ang) * 30, py - Math.sin(ang) * 30);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.fillStyle = '#ffe8b0';
          ctx.beginPath();
          ctx.arc(px, py, 4.4, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.kind === 'knife') {
          // 万子 / 对子：旋转飞刀
          const ang = Math.atan2(f.y1 - f.y0, f.x1 - f.x0);
          ctx.strokeStyle = 'rgba(255,225,170,' + (0.42 * (1 - k)) + ')';
          ctx.lineWidth = 3.2 * (1 - k * 0.6);
          ctx.beginPath();
          ctx.moveTo(px - Math.cos(ang) * 24, py - Math.sin(ang) * 24);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(ang + k * 2.4);
          ctx.fillStyle = '#fff2d0';
          ctx.beginPath();
          ctx.moveTo(11, 0);
          ctx.lineTo(-6, -4.5);
          ctx.lineTo(-8.5, 0);
          ctx.lineTo(-6, 4.5);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = 'rgba(120,80,40,0.85)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        } else if (f.kind === 'bomb') {
          // 筒子：炸弹法球 + 引线火花
          const g = ctx.createRadialGradient(px, py, 0, px, py, 15);
          g.addColorStop(0, 'rgba(255,240,190,0.95)');
          g.addColorStop(0.42, 'rgba(255,150,80,0.6)');
          g.addColorStop(1, 'rgba(200,70,40,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, 15, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#33241b';
          ctx.beginPath();
          ctx.arc(px, py, 5.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffd88a';
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = '#ffeaa8';
          ctx.beginPath();
          ctx.arc(px + 7, py - 6, 2.4 + Math.random() * 2, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.kind === 'laser') {
          // 条子：贯穿激光束
          ctx.lineCap = 'round';
          ctx.strokeStyle = 'rgba(150,230,255,' + 0.5 * (1 - k) + ')';
          ctx.lineWidth = 7 * (1 - k * 0.7);
          ctx.beginPath();
          ctx.moveTo(f.x0, f.y0);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.strokeStyle = '#eaffff';
          ctx.lineWidth = 2.4 * (1 - k * 0.5);
          ctx.beginPath();
          ctx.moveTo(f.x0, f.y0);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.fillStyle = '#d8f8ff';
          ctx.beginPath();
          ctx.arc(px, py, 4.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.kind === 'talisman') {
          // 字牌：旋转符纸
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(k * 9);
          ctx.fillStyle = '#f2e2b0';
          ctx.fillRect(-5.5, -8.5, 11, 17);
          ctx.strokeStyle = '#b0703a';
          ctx.lineWidth = 1;
          ctx.strokeRect(-5.5, -8.5, 11, 17);
          ctx.strokeStyle = '#8a4a20';
          ctx.beginPath();
          ctx.moveTo(-2.5, -4);
          ctx.lineTo(2.5, -4);
          ctx.moveTo(0, -4);
          ctx.lineTo(0, 4);
          ctx.stroke();
          ctx.restore();
        } else if (f.kind === 'shock') {
          // 杠：冲击波弹
          ctx.strokeStyle = 'rgba(255,200,140,' + 0.85 * (1 - k) + ')';
          ctx.lineWidth = 5 * (1 - k);
          ctx.beginPath();
          ctx.arc(px, py, 7 + k * 20, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#ffd8a8';
          ctx.beginPath();
          ctx.arc(px, py, 4.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.kind === 'bolt') {
          // 法术：青蓝色能量弹 + 外发光
          const g = ctx.createRadialGradient(px, py, 0, px, py, 14);
          g.addColorStop(0, 'rgba(200,240,255,0.95)');
          g.addColorStop(0.5, 'rgba(120,190,255,0.55)');
          g.addColorStop(1, 'rgba(80,140,220,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(px, py, 14, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#e8f6ff';
          ctx.beginPath();
          ctx.arc(px, py, 3.6, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.kind === 'heavy') {
          // 刻子：粗光柱
          ctx.strokeStyle = 'rgba(255,170,120,' + 0.7 * (1 - k) + ')';
          ctx.lineWidth = 9 * (1 - k * 0.6);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(f.x0, f.y0);
          ctx.lineTo(px, py);
          ctx.stroke();
          ctx.fillStyle = '#ffd0a0';
          ctx.beginPath();
          ctx.arc(px, py, 6.5, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (f.kind === 'ring') {
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 2.5 * (1 - k);
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * (0.4 + k * 1.6), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const p of R.particles) {
      const k = p.t / p.life;
      ctx.save();
      ctx.globalAlpha = (1 - k) * 0.9;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 - k * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  };

  /* ================= 场上单位拖动预览 ================= */
  R.drawUnitDrag = function (game) {
    const up = game.unitPreview;
    const u = game.dragUnit;
    if (!u || !up) return;
    const ctx = UI.ctx;
    const ts = R.tileSize();
    ctx.save();
    if (up.cells && up.cells.length) {
      for (const cell of up.cells) {
        const x = R.cellX(cell.c);
        const y = R.cellY(cell.r);
        UI.roundRect(ctx, x + 3, y + 3, L.cellW - 6, L.cellH - 6, 6);
        ctx.fillStyle = up.ok ? 'rgba(89,184,148,0.20)' : 'rgba(201,80,60,0.22)';
        ctx.fill();
        ctx.strokeStyle = up.ok ? P.jade : P.crimson;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      // 幽灵牌
      const tiles = u.tiles;
      for (let i = 0; i < up.cells.length && i < tiles.length; i++) {
        const cell = up.cells[i];
        if (MJF.Sprites && MJF.Sprites.drawTile) {
          ctx.globalAlpha = 0.7;
          MJF.Sprites.drawTile(ctx, T.codeOf(tiles[i]), R.cellX(cell.c) + (L.cellW - ts.w) / 2, R.cellY(cell.r) + (L.cellH - ts.h) / 2, ts.w, ts.h, {
            glow: up.ok ? '#8ff0c8' : '#ff8a72',
          });
          ctx.globalAlpha = 1;
        }
      }
      const first = up.cells[0];
      const label = up.ok
        ? up.mergeName
          ? up.mergeName + (up.mergeKan ? ' · 杠' : ' 成型')
          : up.snapped
            ? '吸附到这里'
            : '松手移动到这里'
        : up.reason || '这里放不下';
      UI.text(label, R.cellX(first.c) + L.cellW / 2, R.cellY(first.r) - 8, {
        size: 13,
        color: up.ok ? P.jade : P.crimson,
        align: 'center',
        weight: 'bold',
        shadow: 'rgba(0,0,0,0.9)',
        shadowBlur: 6,
      });
    }
    ctx.restore();
  };

  /* ================= 放置预览 ================= */
  R.drawPreview = function (game) {
    if (game.dragUnit) {
      R.drawUnitDrag(game);
      return;
    }
    if (!game.preview) return;
    const ctx = UI.ctx;
    const pv = game.preview;
    const ok = pv.ok;
    ctx.save();
    for (const cell of pv.cells || []) {
      const x = R.cellX(cell.c);
      const y = R.cellY(cell.r);
      UI.roundRect(ctx, x + 3, y + 3, L.cellW - 6, L.cellH - 6, 6);
      ctx.fillStyle = ok ? 'rgba(89,184,148,0.20)' : 'rgba(201,80,60,0.22)';
      ctx.fill();
      ctx.strokeStyle = ok ? P.jade : P.crimson;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // 幽灵牌
    if (game.dragTile) {
      const tiles = pv.tiles || [game.dragTile];
      for (let i = 0; i < tiles.length && i < (pv.cells || []).length; i++) {
        const cell = pv.cells[i];
        const cx = R.cellX(cell.c) + L.cellW / 2;
        const cy = R.cellY(cell.r) + L.cellH / 2;
        ctx.globalAlpha = 0.72;
        const tsz = R.tileSize();
        const tileW = tsz.w;
        const tileH = tsz.h;
        if (MJF.Sprites && MJF.Sprites.drawTile) {
          MJF.Sprites.drawTile(ctx, T.codeOf(tiles[i]), cx - tileW / 2, cy - tileH / 2, tileW, tileH, {
            glow: ok ? '#8ff0c8' : '#ff8a72',
          });
        }
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    // 组合提示 / 交换提示 / 吸附提示
    const note = pv.mergeName && pv.kind !== 'single'
      ? pv.mergeName + (pv.mergeKan ? ' · 杠' : ' 成型')
      : pv.action === 'swap'
        ? '替换此处的牌（原牌回到手牌）'
        : pv.action === 'snap'
          ? '吸附到此格'
          : pv.kind === 'single'
            ? ''
            : pv.kind === 'quad'
              ? '成杠 · 四张合一'
              : C.KINDS[pv.kind].name + ' 成型';
    if (note) {
      const first = (pv.cells || [])[0] || null;
      const nx = first ? R.cellX(first.c) + L.cellW / 2 : UI.input.x;
      const ny = first ? R.cellY(first.r) - 8 : UI.input.y - 34;
      const col = pv.action === 'swap' ? P.blue : pv.action === 'snap' ? P.jade : P.gold;
      UI.text(note, nx, ny, { size: 15, color: col, align: 'center', weight: 'bold', shadow: 'rgba(0,0,0,0.9)', shadowBlur: 6 });
    }
  };

  /* ================= 手牌栏 ================= */
  R.drawHand = function (game) {
    const ctx = UI.ctx;
    const run = game.run;
    ctx.save();
    UI.panel(12, L.handY, UI.W - 24, L.handH, { r: 12, top: '#251e17', bottom: '#1a1410', border: '#43372a' });
    ctx.restore();

    UI.text('手牌', L.handStartX, L.handY + 16, { size: 13, color: P.dim });
    UI.text(run.hand.length + ' / ' + run.handSize, L.handStartX + 40, L.handY + 16, { size: 13, color: run.hand.length > run.handSize ? P.gold : P.ivory });

    for (let i = 0; i < run.hand.length; i++) {
      const t = run.hand[i];
      const rect = R.handTileRect(i);
      const hovered = game.hoverHand === i;
      const selected = game.selectedHand === i;
      const dragging = game.dragIndex === i;
      const lift = dragging ? -8 : hovered ? -6 : selected ? -5 : 0;
      if (!dragging && MJF.Sprites && MJF.Sprites.drawTile) {
        MJF.Sprites.drawTile(ctx, T.codeOf(t), rect.x, rect.y + lift, rect.w, rect.h, {
          glow: selected ? '#f0cf8a' : null,
          selected,
          hover: hovered,
        });
      }

    }
    if (game.hoverHand >= 0 && run.hand[game.hoverHand] && !game.dragTile) {
      const t = run.hand[game.hoverHand];
      const s = T.singleStats(t);
      R.setTooltip(T.nameOf(t), [
        '攻击 ' + s.atk + ' · 攻速 ' + s.aspd.toFixed(2) + '/s · 射程 ' + s.range.toFixed(1),
        '生命 ' + s.hp + ' · 防御 ' + s.def + ' / 法抗 ' + s.mres,
        '拖到棋盘放置，相邻同款会自动合成',
      ], P.gold);
    }
    if (!run.hand.length) {
      UI.text('手牌为空 —— 结束回合后从牌市购入，或等每回合摸牌', L.handStartX + 90, L.handY + 60, { size: 14, color: P.dim2 });
    }

    // 右侧：操作按钮（鼠标为主，括号内标注快捷键）
    // v1.28：竖屏画布只有 800 宽，按钮要贴到手牌面板右侧
    const bx = UI.portrait ? UI.W - 12 - 226 : 1030;
    const by = UI.portrait ? L.handY + 6 : L.handY + 18;
    if (game.mode === 'prep') {
      // 选中单位后：在选中框一角显示「卖出 / 收回」
      if (game.selectedUnit) {
        const b = R.unitBounds(game.selectedUnit);
        const canSplit = game.selectedUnit.kind !== 'quad';
        const sw = 46;
        const sh = 20;
        // 卖出按钮：选中框右上角外侧
        // 按钮放在选中框上方，避免压住下一行单位
        const sx = b.x + b.w - sw;
        const sy = b.y - sh - 6;
        if (UI.button(sx, sy, sw, sh, '卖出', { size: 12, r: 5, sub: '' })) game.sellSelected();
        if (UI.button(sx - sw - 4, sy, sw, sh, '收回', { size: 12, r: 5 })) game.pickUpSelected();
        if (UI.portrait) {
          UI.text(canSplit ? '长按单张牌 = 只拆这一张' : '杠不可拆散', b.x + 4, sy - 2, { size: 11.5, color: canSplit ? P.dim2 : P.crimson, align: 'left' });
        } else if (canSplit) {
          UI.text('右键单张牌 = 只拆那一张 · D 卖出选中的组合', b.x + 4, sy - 2, { size: 11.5, color: P.dim2, align: 'left' });
        } else {
          UI.text('杠不可拆散 · D 卖出选中的组合', b.x + 4, sy - 2, { size: 11.5, color: P.crimson });
        }
      }
      const startW = UI.portrait ? 226 : 218;
      const startH = UI.portrait ? 34 : 46;
      if (UI.button(bx, by, startW, startH, '开始回合 ▸', { primary: true, size: UI.portrait ? 16 : 20, sub: UI.portrait ? '' : '敌方 ' + Content.roundEnemyCount(run.roundDef) + ' 体（空格）' })) {
        game.startBattle();
      }
      // 选中手牌时给出「卖出」按钮（纯鼠标操作，不必用键盘）
      if (game.selectedHand >= 0 && run.hand[game.selectedHand]) {
        const t = run.hand[game.selectedHand];
        if (UI.portrait) {
          if (UI.button(bx - 216, by, 104, 32, '卖出 +2 金', { size: 12 })) game.sellHandSelected();
          if (UI.button(bx - 104, by, 104, 32, '取消选中', { size: 12 })) game.selectedHand = -1;
        } else {
          if (UI.button(bx, by + 50, 104, 30, '卖出 +2 金', { size: 13, sub: 'D' })) game.sellHandSelected();
          if (UI.button(bx + 112, by + 50, 104, 30, '取消选中', { size: 13 })) game.selectedHand = -1;
          UI.text('已选中：' + MJF.Tiles.nameOf(t), bx, by + 92, { size: 11, color: P.gold });
        }
      } else {
        if (!UI.portrait) UI.text('点手牌选中后可按 D 卖出（+2 金）', bx, by + 56, { size: 11, color: P.dim2, maxWidth: 218 });
      }
      // v1.15：菜单快捷键提示已移到右上角菜单按钮下方，这里不再重复
    } else if (game.mode === 'battle') {
      const battle = game.battle;
      const total = battle.totalToSpawn;
      const done = battle.spawnIdx;
      UI.text('敌军涌入', bx, by + 4, { size: 12, color: P.dim });
      UI.bar(bx, by + 14, 218, 12, total ? done / total : 0, { color: P.crimson, text: done + ' / ' + total, size: 10 });
      UI.text('漏怪 ' + UI.num(battle.stats.leaked), bx, by + 44, { size: 13, color: battle.stats.leaked ? P.crimson : P.dim });
      UI.text('击杀 ' + UI.num(battle.stats.killed), bx + 70, by + 44, { size: 13, color: P.dim });
      if (UI.button(bx + 132, by + 34, 86, 26, game.paused ? '继续' : '暂停', { size: 12, sub: UI.portrait ? '' : '空格' })) game.togglePause();
      if (UI.portrait) {
        if (UI.button(L.panelX + L.panelW - 230, UI.H - 54, 214, 40, '提前结束本回合', { size: 13 })) game.bailBattle();
      } else if (UI.button(bx, by + 66, 218, 30, '提前结束本回合', { size: 13, sub: '剩余敌军按漏怪结算' })) {
        game.bailBattle();
      }
    } else {
      UI.text('', bx, by, {});
    }

    // 左下的席位提示
    const slotsFree = game.mode === 'prep' ? run.deploySlots - run.usedSlots() : 0;
    if (game.mode === 'prep') {
      const k1 =
        (slotsFree === 0
          ? '席位已满'
          : slotsFree > 0
            ? '空余席位 ' + slotsFree
            : '超出席位 ' + -slotsFree) +
        (run.hand.length > run.handSize ? '  ·  手牌超上限，先布阵' : '');
      UI.text(k1, L.handStartX, L.handY + (UI.portrait ? 142 : 138), { size: UI.portrait ? 13 : 12, color: slotsFree > 0 ? P.dim : P.gold });
      // 竖屏空间窄，这条长提示不画（桌面/横屏保留）
      if (!UI.portrait) {
        UI.text('拖到同款牌上可合并 · 拖到别的牌上会交换 · 拖出棋盘会吸附 · 拖回手牌区收回', L.handStartX + 260, L.handY + 138, {
          size: 11.5,
          color: P.dim2,
        });
      }
    }
  };

  /* ================= 右侧面板 ================= */
  R.drawPanel = function (game) {
    const run = game.run;
    const battle = game.battle;
    // 结算 / 事件阶段右侧整块面板被模态界面接管，下层面板不再绘制
    if (game.mode === 'reward' || game.mode === 'event') return;
    if (UI.portrait) return R.drawPanelPortrait(game);
    // 手牌构成 / 胡牌面板
    R.drawYakuCard(game);
    // 遗物
    R.drawRelics(game);
    // 牌市 / 战况
    if (game.mode === 'battle') R.drawBattleInfo(game);
    else R.drawShop(game);
  };

  /* v1.30：竖屏把四块面板纵向排开
   *   遗物（最上）→ 手牌构成 → 地图（居中）→ 牌市 / 战况 */
  R.drawPanelPortrait = function (game) {
    const m = R.portraitMetrics();
    const battle = game.battle;
    const ctx = UI.ctx;
    const drawOne = (y, h, fn) => {
      ctx.save();
      // 裁剪到面板矩形，内容再长也不会溢出到棋盘/手牌上
      ctx.beginPath();
      ctx.rect(m.tx - 2, y - 2, m.panelW * m.scale + 4, h + 4);
      ctx.clip();
      ctx.translate(m.tx, y);
      ctx.scale(m.scale, m.scale);
      const i = UI.input;
      const ox = i.x;
      const oy = i.y;
      const opx = i.pressX;
      const opy = i.pressY;
      i.x = (ox - m.tx) / m.scale;
      i.y = (oy - y) / m.scale;
      if (i.pressX != null) i.pressX = (opx - m.tx) / m.scale;
      if (i.pressY != null) i.pressY = (opy - y) / m.scale;
      fn(game, { y: 0, h: Math.round(h / m.scale) });
      i.x = ox;
      i.y = oy;
      i.pressX = opx;
      i.pressY = opy;
      ctx.restore();
    };
    drawOne(m.relicsY, m.relicsH, R.drawRelics);
    drawOne(m.yakuY, m.yakuH, R.drawYakuCard);
    if (battle && game.mode === 'battle') drawOne(m.shopY, m.shopH, R.drawBattleInfo);
    else drawOne(m.shopY, m.shopH, R.drawShop);
  };

  function handGroups(run) {
    const groups = [];
    for (const u of run.units) {
      groups.push({ unit: u, tiles: u.tiles, kind: u.kind });
    }
    return groups;
  }

  R.drawYakuCard = function (game, opt) {
    const run = game.run;
    const y0 = opt && opt.y != null ? opt.y : L.panelY;
    const h = (opt && opt.h) || 200;
    UI.panel(L.panelX, y0, L.panelW, h, { r: 10, top: '#262019', bottom: '#1b1611' });
    const st = run.yakuState();
    const battle = game.battle;
    const live = battle ? battle.hu : st;

    UI.text('手牌构成', L.panelX + 16, y0 + 20, { size: 15, color: P.gold, weight: 'bold' });
    UI.text(run.usedSlots() + ' / ' + run.deploySlots + ' 席', L.panelX + 108, y0 + 20, { size: 13, color: run.usedSlots() >= run.deploySlots ? P.gold : P.dim });

    // 面子进度
    const melds = MJF.Yaku.meldsOf(run.units).length;
    const pairs = MJF.Yaku.pairsOf(run.units).length;
    const singles = run.units.filter((u) => u.kind === 'single').length;
    const prog = '面子 ' + Math.min(4, melds) + '/4 · 将牌 ' + Math.min(1, pairs) + '/1';
    UI.text(prog, L.panelX + L.panelW - 16, y0 + 20, { size: 13, color: P.dim, align: 'right' });

    // 牌面展示
    const groups = handGroups(run);
    const stripX = L.panelX + 16;
    const stripMaxW = L.panelW - 32;
    const ty0 = y0 + 38;
    const th = 34;
    let tw = 24;
    // 先算需要几行：行宽按「所有组合宽度之和」推算
    // v1.12：原来这里只把 x 归零、没有推进 ty，换行等于在同一行上覆盖重画
    //（玩家反馈「18 张只画 12 张」就是这么来的）。现在真的分行画。
    function stripRows(tileW) {
      let x = 0;
      let row = 0;
      for (const g of groups) {
        const gw = g.tiles.length * (tileW + 2);
        if (x > 0 && x + gw > stripMaxW) {
          row++;
          x = 0;
        }
        x += gw + 8;
      }
      return row + 1;
    }
    // 最多允许 2 行；2 行还要给下面的番型标签留空间，所以把牌条整体缩小，绝不截断
    let rows = stripRows(tw);
    let th2 = Math.round((th * tw) / 24);
    while ((rows > 2 || (rows === 2 && th2 > 30)) && tw > 14) {
      tw -= 1;
      th2 = Math.max(20, Math.round((th * tw) / 24));
      rows = stripRows(tw);
    }
    const stripH = rows * (th2 + 4);

    let rowY = ty0;
    let gx = stripX;
    let grew = 0;
    if (!groups.length) {
      UI.text('把牌拖到棋盘上开始构筑', stripX, ty0 + 22, { size: 13, color: P.dim2 });
    }
    for (const g of groups) {
      const gw = g.tiles.length * (tw + 2);
      if (gx > stripX && gx + gw > stripX + stripMaxW) {
        gx = stripX;
        grew++;
        rowY = ty0 + grew * (th2 + 4);
      }
      if (g.kind !== 'single') {
        UI.roundRect(UI.ctx, gx - 2, rowY - 2, gw + 2, th2 + 4, 5);
        UI.ctx.fillStyle = 'rgba(216,171,78,0.10)';
        UI.ctx.fill();
        UI.ctx.strokeStyle = 'rgba(216,171,78,0.45)';
        UI.ctx.lineWidth = 1;
        UI.ctx.stroke();
      }
      for (const t of g.tiles) {
        if (MJF.Sprites && MJF.Sprites.drawTile) {
          MJF.Sprites.drawTile(UI.ctx, T.codeOf(t), gx, rowY, tw, th2, {});
        }
        gx += tw + 2;
      }
      gx += 8;
    }

    // 番型结果
    const y2 = ty0 + stripH + 6;
    if (live.valid) {
      const yaku = live.yaku || [];
      // v1.12：右侧「N 番」「×M.MM」按实测文字宽度算占位，不再拍一个 150。
      // 之前固定 rightW=150，而「×14.70」用 22px 粗体就占了约 90px，
      // 右对齐的「24 番」左边缘会越过 chipMaxX，最后一个标签正好压上去
      //（玩家截图里的「十八罗汉 +16 / 24 番 / ×14.70」三层叠字）。
      const hanStr = live.han + ' 番';
      const multStr = '×' + live.mult.toFixed(2);
      const multW = UI.measure(multStr, 22, null, 'bold');
      const hanW = UI.measure(hanStr, 15, null, 'bold');
      const rightEdge = L.panelX + L.panelW - 16;
      const multX = rightEdge;
      const hanX = multX - multW - 12;
      const chipMaxX = hanX - hanW - 10;
      // 面板到 y0+h 结束，留给底部描述的空间后计算标签可用的行数
      const panelBottom = y0 + h - 8;
      const descH = 20;
      const maxChipRows = Math.max(1, Math.floor((panelBottom - descH - y2) / (22 + 4)));
      let cx = L.panelX + 16;
      let cy2 = y2;
      const chipH = 22;
      let row = 0;
      let hidden = 0;
      for (let idx = 0; idx < yaku.length; idx++) {
        const y = yaku[idx];
        const label = y.name + ' +' + y.han;
        const w = UI.measure(label, 12) + 20;
        // 放不下就换行，绝不越过倍率区
        if (cx + w > chipMaxX && cx > L.panelX + 16) {
          cx = L.panelX + 16;
          row++;
          cy2 = y2 + row * (chipH + 4);
        }
        // 单行都放不下的超长标签（如「混老头 + 混全带幺九」）先截断再画，避免横向溢出
        if (w > chipMaxX - (L.panelX + 16)) {
          const short = label.length > 8 ? label.slice(0, 7) + '…' : label;
          UI.chip(cx, cy2, short, { color: '#ffe6b0', bg: 'rgba(216,171,78,0.18)', border: 'rgba(216,171,78,0.6)' });
          cx += UI.measure(short, 12) + 26;
          continue;
        }
        if (row >= maxChipRows) {
          hidden = yaku.length - idx;
          break;
        }
        UI.chip(cx, cy2, label, { color: '#ffe6b0', bg: 'rgba(216,171,78,0.18)', border: 'rgba(216,171,78,0.6)' });
        cx += w + 6;
      }
      // 溢出时给一个「还有 N 个」的提示，而不是静默截断
      if (hidden > 0) {
        UI.text('+' + hidden, Math.min(cx, chipMaxX - 18), cy2 + chipH / 2, { size: 12, color: P.goldDim, align: 'left', weight: 'bold' });
      }
      UI.text(hanStr, hanX, y2 + 11, { size: 15, color: P.gold, align: 'right', weight: 'bold' });
      UI.text(multStr, multX, y2 + 11, { size: 22, color: P.gold, align: 'right', weight: 'bold' });
      // 描述放到标签下方，且只显示一行摘要（多番型时用「番名」而不是长 desc，避免超长）
      const descY = y2 + (Math.min(row, maxChipRows - 1) + 1) * (chipH + 4) + 4;
      UI.text(yaku.map((y) => y.name).join(' / '), L.panelX + 16, descY, { size: 11.5, color: P.dim, maxWidth: L.panelW - 32 });
    } else {
      const reason = st.reason || '未成牌';
      UI.text(reason, L.panelX + 16, y2 + 12, { size: 14, color: P.dim });
      // 用一个累积的 y 依次排布，避免各段各自用固定偏移而重叠
      let cy = y2 + 34;

      // ① 具体诊断：告诉玩家还差什么才能胡
      // v1.11：reason 与 diagnose.advice 经常说的是同一件事（都提「单牌未组合」），
      // 去重后再显示，避免同一句话出现两次。
      const diag = MJF.Yaku.diagnose ? MJF.Yaku.diagnose(run.units) : null;
      if (diag && diag.advice && diag.advice !== reason) {
        const txt = diag.advice;
        const col = diag.ready ? P.gold : diag.singles > 0 || diag.slots > 14 ? P.crimson : P.dim2;
        // 竖屏面板窄且矮，只给一行诊断
        const dl = UI.wrap(txt, L.panelW - 40, 12).slice(0, UI.portrait ? 1 : 2);
        for (const ln of dl) {
          UI.text(ln, L.panelX + 16, cy, { size: 12, color: col });
          cy += 16;
        }
      }

      // ② 单牌警告（reason 里已经说明过就不再重复）
      if (singles > 0 && reason.indexOf('单牌') < 0 && !UI.portrait) {
        UI.text('· 单牌 ' + singles + ' 张会阻止胡牌', L.panelX + 16, cy, { size: 11.5, color: P.crimson });
        cy += 17;
      }

      // ③ 番型提示：离哪个番型最近
      cy += 4;
      if (!st.valid && MJF.Yaku && MJF.Yaku.hints) {
        const hints = MJF.Yaku.hints(run.units);
        for (const h of hints.slice(0, UI.portrait ? 1 : hints.length)) {
          const col = h.close ? P.gold : P.dim;
          UI.text((h.close ? '◉ ' : '○ ') + h.name, L.panelX + 16, cy, { size: 11.5, color: col });
          UI.text(h.need, L.panelX + 96, cy, { size: 11, color: h.close ? P.jade : P.dim2, maxWidth: L.panelW - 116 });
          cy += 17;
        }
      }
    }
  };

  // 遗物面板：悬停显示效果（自动换行）；数量多时自动换行不遮挡；
  // 超过可视范围可滚动（鼠标滚轮）
  R.drawRelics = function (game, opt) {
    const run = game.run;
    const y0 = opt && opt.y != null ? opt.y : L.panelY + 208;
    // 面板加高：26 件遗物时能少翻一次页
    const h = (opt && opt.h) || 176;
    UI.panel(L.panelX, y0, L.panelW, h, { r: 10, top: '#231d16', bottom: '#1a1510' });
    UI.text('遗物', L.panelX + 16, y0 + 17, { size: 14, color: P.gold, weight: 'bold' });
    UI.text(run.relics.length + ' 件', L.panelX + 56, y0 + 17, { size: 12, color: P.dim });

    if (!run.relics.length) {
      UI.text('击败精英与首领后可获得遗物', L.panelX + 60, y0 + 40, { size: 12, color: P.dim2 });
      return;
    }

    // 两行滚动布局：每行 chip，超出时可滚轮翻页
    const innerX = L.panelX + 16;
    const innerW = L.panelW - 32;
    const lineH = 22;
    const visibleH = h - 32;
    const rowsMax = Math.max(1, Math.floor(visibleH / lineH));
    /* v1.24：遗物按 id 合并，重复的显示「×N」。
     * 通用遗物「万应符」可以拿几百张，之前每个都占一个 chip，面板根本放不下。 */
    const grouped = [];
    const seen = {};
    for (const id of run.relics) {
      if (seen[id] != null) {
        grouped[seen[id]].count += 1;
        continue;
      }
      seen[id] = grouped.length;
      grouped.push({ id, count: 1 });
    }
    // 先排版
    const layout = [];
    let cx = 0;
    let row = 0;
    for (const g of grouped) {
      const r = Content.RELICS[g.id];
      if (!r) continue;
      const label = r.name + (g.count > 1 ? ' ×' + g.count : '');
      const w = UI.measure(label, 12) + 20;
      if (cx + w > innerW) {
        cx = 0;
        row++;
      }
      layout.push({ id: g.id, r, label, count: g.count, x: cx, row, w });
      cx += w + 6;
    }
    const totalRows = row + 1;
    // 滚动
    const maxScroll = Math.max(0, totalRows - rowsMax);
    game.relicScroll = Math.max(0, Math.min(maxScroll || 0, game.relicScroll || 0));
    if (maxScroll > 0 && UI.input.wheel && UI.hit(L.panelX, y0 + 26, L.panelW, h - 32)) {
      game.relicScroll = Math.max(0, Math.min(maxScroll, (game.relicScroll || 0) - UI.input.wheel));
    }
    const scroll = game.relicScroll || 0;

    for (const it of layout) {
      const rr = it.row - scroll;
      if (rr < 0 || rr >= rowsMax) continue;
      const x = innerX + it.x;
      const y = y0 + 32 + rr * lineH;
      const hovered = UI.hit(x, y, it.w, 22);
      UI.chip(x, y, it.label, {
        color: hovered ? P.white : P.ivory,
        bg: hovered ? 'rgba(216,171,78,0.22)' : 'rgba(255,255,255,0.05)',
        border: hovered ? P.gold : 'rgba(255,255,255,0.12)',
      });
      if (hovered) {
        // 悬停：显示完整效果（自动换行，不再是空提示）
        const lines = UI.wrap(it.r.desc, 300, 12);
        const extra = it.count > 1 ? ['已拥有 ' + it.count + ' 件（可重复获得）'] : [];
        R.setTooltip(it.r.name, lines.concat(extra, ['稀有度：' + (it.r.rarity === 'epic' ? '史诗' : it.r.rarity === 'rare' ? '稀有' : '普通')]), P.gold);
      }
    }
    // 溢出提示
    if (maxScroll > 0) {
      UI.text('滚轮查看（' + (scroll + 1) + '-' + Math.min(totalRows, scroll + rowsMax) + '/' + totalRows + ' 行）', L.panelX + L.panelW - 16, y0 + 17, {
        size: 11.5,
        color: P.dim2,
        align: 'right',
      });
    }
  };

  R.drawShop = function (game, opt) {
    const run = game.run;
    const y0 = opt && opt.y != null ? opt.y : L.panelY + 374;
    const h = (opt && opt.h) || L.panelH - 374 + 40;
    UI.panel(L.panelX, y0, L.panelW, h, { r: 10, top: '#272019', bottom: '#1a1510' });
    UI.text('牌市', L.panelX + 16, y0 + 17, { size: 16, color: P.gold, weight: 'bold' });
    UI.text('每回合刷新', L.panelX + 58, y0 + 18, { size: 11, color: P.dim2 });

    if (!run.shop) return;

    // 刷新按钮放在标题右侧（提示直接跟在按钮左边，反馈：R 键提示应该放在刷新按钮旁边）
    if (!UI.portrait) UI.text('R', L.panelX + L.panelW - 112, y0 + 21, { size: 12, color: P.goldDim, align: 'center', weight: 'bold' });
    if (UI.button(L.panelX + L.panelW - 100, y0 + 6, 84, 30, '刷新 ' + run.shop.refreshCost + ' 金', { size: 12 })) {
      const r = run.refreshShop();
      if (r.ok) {
        UI.sfx('buy');
        // 观星者·交涉：偶尔把刷新费还回来
        if (r.refunded) UI.toast('交涉：返还 ' + r.refunded + ' 金', 'good');
      } else {
        UI.sfx('error');
        UI.toast(r.reason, 'bad');
      }
    }

    const offers = run.shop.offers;
    const cardH = UI.portrait ? 90 : 108;
    const gap = 6;
    const availW = L.panelW - 32; // 面板内可用宽度
    // 卡片宽度自适应：商品多时自动变窄，绝不溢出面板
    const cardW = Math.min(96, Math.floor((availW - gap * (offers.length - 1)) / offers.length));
    const x0 = L.panelX + 16;
    const y = y0 + (UI.portrait ? 34 : 40);
    for (let i = 0; i < offers.length; i++) {
      const o = offers[i];
      const x = x0 + i * (cardW + gap);
      const rect = { x, y, w: cardW, h: cardH };
      const hovered = UI.hit(rect.x, rect.y, rect.w, rect.h);
      if (hovered && !o.sold) {
        const s = T.singleStats(T.parseCode(o.code));
        R.setTooltip(T.nameOf(T.parseCode(o.code)), [
          '攻击 ' + s.atk + ' · 攻速 ' + s.aspd.toFixed(2) + '/s · 射程 ' + s.range.toFixed(1),
          '生命 ' + s.hp + ' · 防御 ' + s.def + ' / 法抗 ' + s.mres,
          '价格 ' + o.price + ' 金 · 点击买入',
        ], P.gold);
      }
      const afford = run.gold >= o.price && !o.sold && run.hand.length < run.handSize;
      UI.panel(rect.x, rect.y, rect.w, rect.h, {
        r: 8,
        top: o.sold ? '#1c1813' : hovered && afford ? '#33291e' : '#282019',
        bottom: '#1b1611',
        border: o.sold ? '#2e271f' : hovered && afford ? P.gold : '#463a2c',
      });
      if (!o.sold) {
        const tw = 42;
        const th = UI.portrait ? 52 : 56;
        if (MJF.Sprites && MJF.Sprites.drawTile) {
          MJF.Sprites.drawTile(UI.ctx, o.code, rect.x + (rect.w - tw) / 2, rect.y + 8, tw, th, {});
        }
        const priceY = rect.y + cardH - (UI.portrait ? 15 : 18);
        if (MJF.Sprites && MJF.Sprites.drawIcon) MJF.Sprites.drawIcon(UI.ctx, 'coin', rect.x + 20, priceY, 15);
        UI.text(String(o.price), rect.x + 32, priceY, { size: UI.portrait ? 15 : 14, color: run.gold >= o.price ? P.gold : P.crimson, weight: 'bold' });
        if (hovered && UI.input.pressed) {
          if (run.hand.length >= run.handSize) {
            UI.sfx('error');
            UI.toast('手牌已满，先布阵或卖牌', 'bad');
          } else if (run.gold < o.price) {
            UI.sfx('error');
            UI.toast('金币不足', 'bad');
          } else {
            const r = run.buyOffer(i);
            if (r.ok) {
              UI.sfx('buy');
              UI.toast('购入 ' + T.nameOf(T.parseCode(o.code)), 'good');
            } else {
              UI.sfx('error');
              UI.toast(r.reason, 'bad');
            }
          }
        }
      } else {
        UI.text('已售出', rect.x + rect.w / 2, rect.y + cardH / 2, { size: 13, color: P.dim2, align: 'center' });
      }
    }

    // 观星者：显示接下来会发什么牌（v1.21 玩家反馈：观星应该是预知发牌，不是预览敌人）
    if ((run.character.passive || {}).previewWave) {
      const py = y0 + h - 26;
      const codes = run.previewReward;
      if (codes && codes.length) {
        UI.text('观星：接下来发牌', L.panelX + 16, py, { size: 11, color: P.blue });
        let px = L.panelX + 108;
        for (const code of codes) {
          if (MJF.Sprites && MJF.Sprites.drawTile) {
            // v1.21：这里原来写的是 `ctx`，但 drawShop 里没声明 → ReferenceError 被渲染循环吞掉，
            // 观星者的预告从来没画出来过。
            MJF.Sprites.drawTile(UI.ctx, code, px, py - 22, 22, 30, {});
          }
          px += 26;
        }
      } else {
        UI.text('观星：开战后可预知接下来的发牌', L.panelX + 16, py, { size: 11, color: P.dim2 });
      }
    }

    // 遗物位
    if (run.shop.relicOffer) {
      const ro = run.shop.relicOffer;
      const r = Content.RELICS[ro.id];
      // 竖屏卡片比横屏矮，遗物位紧跟在卡片下面；横屏仍用固定位置
      const relicY = UI.portrait ? y0 + 34 + cardH + 8 : y0 + 152;
      const rect = { x: L.panelX + 16, y: relicY, w: L.panelW - 32, h: 42 };
      const hovered = UI.hit(rect.x, rect.y, rect.w, rect.h);
      UI.panel(rect.x, rect.y, rect.w, rect.h, {
        r: 8,
        top: ro.sold ? '#1c1813' : hovered ? '#33291e' : '#282019',
        bottom: '#1b1611',
        border: ro.sold ? '#2e271f' : hovered ? P.gold : '#5a4326',
      });
      if (MJF.Sprites && MJF.Sprites.drawIcon) {
        MJF.Sprites.drawIcon(UI.ctx, r.icon || 'scroll', rect.x + 24, rect.y + rect.h / 2, 26, { color: ro.sold ? P.dim2 : P.gold });
      }
      UI.text(r.name, rect.x + 46, rect.y + 14, { size: 13, color: ro.sold ? P.dim2 : P.ivory, weight: 'bold' });
      UI.text(r.desc, rect.x + 46, rect.y + 29, { size: 11.5, color: P.dim, maxWidth: rect.w - 120 });
      if (!ro.sold) {
        if (MJF.Sprites && MJF.Sprites.drawIcon) MJF.Sprites.drawIcon(UI.ctx, 'coin', rect.x + rect.w - 46, rect.y + 20, 14);
        UI.text(String(ro.price), rect.x + rect.w - 36, rect.y + 20, { size: 14, color: run.gold >= ro.price ? P.gold : P.crimson, weight: 'bold' });
        if (hovered && UI.input.pressed) {
          const res = run.buyRelic();
          if (res.ok) {
            UI.sfx('buy');
            UI.toast('获得遗物 ' + r.name, 'good');
          } else {
            UI.sfx('error');
            UI.toast(res.reason, 'bad');
          }
        }
      } else {
        UI.text('已售出', rect.x + rect.w - 42, rect.y + 20, { size: 12, color: P.dim2 });
      }
    }

  };
  R.drawBattleInfo = function (game, opt) {
    const run = game.run;
    const battle = game.battle;
    const y0 = opt && opt.y != null ? opt.y : L.panelY + 348;
    const h = (opt && opt.h) || L.panelH - 348;
    UI.panel(L.panelX, y0, L.panelW, h, { r: 10, top: '#26201a', bottom: '#1a1511' });
    UI.text('战况', L.panelX + 16, y0 + 20, { size: 16, color: P.crimson, weight: 'bold' });
    if (!battle) return;

    // 单位 DPS 列表
    UI.text('单位', L.panelX + 16, y0 + 44, { size: 12, color: P.dim });
    let x = L.panelX + 16;
    let y = y0 + 64;
    const rows = Math.min(battle.units.length, 8);
    for (let i = 0; i < rows; i++) {
      const u = battle.units[i];
      const dps = MJF.Combos.estimateDps({ stats: u.stats }, 22) * (battle.hu.valid ? battle.hu.mult : 1);
      const col = u.dead ? P.dim2 : u.disabled > 0 ? P.purple : P.ivory;
      UI.text(u.name, x, y, { size: 12, color: col });
      UI.text(UI.num(dps) + ' dps', x + 190, y, { size: 12, color: u.dead ? P.dim2 : P.gold, align: 'right' });
      UI.text(u.onPath ? '路中' : '场外', x + 236, y, { size: 11, color: u.onPath ? P.jade : P.blue, align: 'right' });
      y += 19;
      if (y > y0 + h - 40) break;
    }
    // 战斗统计
    UI.text('造成伤害 ' + UI.num(battle.damageDealt), L.panelX + 300, y0 + 60, { size: 13, color: P.dim });
    UI.text('击杀 ' + UI.num(battle.stats.killed), L.panelX + 300, y0 + 82, { size: 13, color: P.dim });
    UI.text('漏怪 ' + UI.num(battle.stats.leaked), L.panelX + 300, y0 + 104, { size: 13, color: battle.stats.leaked ? P.crimson : P.dim });
    UI.text('剩余敌军 ' + UI.num(battle.enemies.length + battle.remainingSpawns()), L.panelX + 300, y0 + 126, { size: 13, color: P.dim });
    if (battle.bloodMoon) {
      UI.text('血月：敌人免控、免疫减速、不再被阻挡', L.panelX + 300, y0 + 152, { size: 12.5, color: P.crimson, weight: 'bold' });
    } else if (battle.spawnDoneAt != null) {
      // v1.23：怪出完之后的两分钟「永控判定」窗口
      const left = Math.max(0, 120 - (battle.time - battle.spawnDoneAt));
      const mm = Math.floor(left / 60);
      const ss = Math.floor(left % 60);
      UI.text('永控判定 ' + mm + ':' + (ss < 10 ? '0' : '') + ss, L.panelX + 300, y0 + 152, {
        size: 13,
        color: battle.windowDirty ? P.gold : P.jade,
        weight: 'bold',
      });
    }
  };

  /* ================= 覆盖层 ================= */
  R.drawBanner = function (game) {
    let b = null;
    if (R.pendingBanner) {
      R.pendingBanner.ttl -= 1 / 60;
      if (R.pendingBanner.ttl <= 0) R.pendingBanner = null;
      else b = R.pendingBanner;
    }
    if (!b) {
      const battle = game.battle;
      if (!battle || !battle.banner) return;
      b = battle.banner;
    }
    const ctx = UI.ctx;
    const y = 150;
    ctx.save();
    ctx.globalAlpha = Math.min(1, b.ttl * 3);
    const w = Math.max(320, UI.measure(b.text, 34) + 80);
    const g = ctx.createLinearGradient(300 - w / 2, y - 34, 300 + w / 2, y + 34);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.2, 'rgba(20,15,10,0.86)');
    g.addColorStop(0.8, 'rgba(20,15,10,0.86)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(300 - w / 2, y - 36, w, 72);
    ctx.restore();
    UI.text(b.text, 300, y - 6, { size: 30, color: P.gold, align: 'center', weight: 'bold', font: UI.FONT.deco, shadow: 'rgba(0,0,0,0.8)', shadowBlur: 10 });
    if (b.sub) UI.text(b.sub, 300, y + 24, { size: 14, color: P.ivory, align: 'center' });
  };

  R.drawCountdown = function (game) {
    const battle = game.battle;
    if (!battle || battle.state !== 'countdown') return;
    const ctx = UI.ctx;
    const k = battle.countdown;
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = 'rgba(10,8,6,0.35)';
    ctx.fillRect(L.boardX, L.boardY, L.cellW * L.cols, L.cellH * L.rows);
    ctx.restore();
    const n = Math.ceil(k);
    UI.text(String(n), L.boardX + (L.cellW * L.cols) / 2, L.boardY + (L.cellH * L.rows) / 2, {
      size: 96,
      color: P.gold,
      align: 'center',
      weight: 'bold',
      font: UI.FONT.deco,
      shadow: 'rgba(0,0,0,0.9)',
      shadowBlur: 20,
    });
    UI.text('第 ' + game.run.round + ' 回合 · ' + game.run.roundDef.name, L.boardX + (L.cellW * L.cols) / 2, L.boardY + 40, {
      size: 16,
      color: P.ivory,
      align: 'center',
    });
  };

  R.drawHuOverlay = function () {
    if (R.huFlash <= 0) return;
    const ctx = UI.ctx;
    const k = R.huFlash;
    ctx.save();
    // 金色闪屏
    ctx.globalAlpha = k * 0.5;
    ctx.fillStyle = '#ffe0a0';
    ctx.fillRect(0, 0, UI.W, UI.H);
    // 放射金光：从棋盘中心射出，随 huFlash 消退
    const cx = L.boardX + (L.cellW * L.cols) / 2;
    const cy = L.boardY + (L.cellH * L.rows) / 2;
    const rad = Math.max(UI.W, UI.H) * (1.2 - k * 0.5);
    const g = ctx.createRadialGradient(cx, cy, rad * 0.12, cx, cy, rad);
    g.addColorStop(0, 'rgba(255,240,200,' + k * 0.55 + ')');
    g.addColorStop(0.45, 'rgba(240,190,90,' + k * 0.18 + ')');
    g.addColorStop(1, 'rgba(216,171,78,0)');
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, UI.W, UI.H);
    // 光束（18 道，缓慢旋转）
    ctx.globalAlpha = k * 0.28;
    ctx.translate(cx, cy);
    ctx.rotate((R.t || 0) * 0.3);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(rad, -14 - (i % 3) * 8);
      ctx.lineTo(rad, 14 + (i % 3) * 8);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,232,170,' + (0.1 + (i % 2) * 0.08) + ')';
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    // 金色粒子（只在爆发瞬间喷一次）
    if (k > 0.85 && !R._huBurst) {
      R._huBurst = true;
      R.spawnBurst(cx, cy, '#ffe08a', 46, 260, 4);
      R.spawnBurst(cx, cy, '#fff4cf', 28, 180, 3);
    }
    if (k < 0.2) R._huBurst = false;
  };

  /* ================= 拖拽幽灵 ================= */
  R.drawDragGhost = function (game) {
    const t = game.dragTile;
    if (!t) return;
    const x = UI.input.x;
    const y = UI.input.y;
    const w = L.handTileW;
    const h = L.handTileH;
    const ctx = UI.ctx;
    ctx.save();
    ctx.globalAlpha = 0.9;
    ctx.translate(x, y - h / 2);
    if (MJF.Sprites && MJF.Sprites.drawTile) {
      MJF.Sprites.drawTile(ctx, T.codeOf(t), -w / 2, -h / 2, w, h, { glow: '#f0cf8a', glowSize: 10 });
    }
    ctx.restore();
    // 提示：放手会放到哪
    if (!game.hover) {
      UI.text('拖到棋盘格子上', x, y + h / 2 + 16, { size: 12, color: P.dim, align: 'center' });
    }
  };

  /* ================= 新手提示 ================= */
  R.drawFirstTip = function (game) {
    const run = game.run;
    if (!run || game.mode !== 'prep') return;
    if (run.round !== 1 || run.units.length > 0 || game.dragTile) return;
    const ctx = UI.ctx;
    const w = 392;
    const h = 96;
    const x = L.boardX + (L.cellW * L.cols - w) / 2;
    const y = L.boardY + 190;
    const pulse = 0.5 + 0.5 * Math.sin(R.t * 2.2);
    ctx.save();
    ctx.globalAlpha = 0.94;
    UI.roundRect(ctx, x, y, w, h, 10);
    ctx.fillStyle = 'rgba(24,19,14,0.94)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(216,171,78,' + (0.4 + pulse * 0.45) + ')';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();
    UI.text('怎么开始', x + 18, y + 22, { size: 14, color: P.gold, weight: 'bold' });
    UI.text('① 把下方手牌拖到棋盘格子上', x + 18, y + 44, { size: 13, color: P.ivory });
    UI.text('② 相同牌相邻会自动合成对子 / 刻子', x + 18, y + 64, { size: 13, color: P.ivory });
    UI.text('③ 三条连续同花色自动成顺子', x + 18, y + 84, { size: 13, color: P.ivory });
  };
  /* ================= 悬停提示 ================= */
  R.setTooltip = function (title, lines, accent) {
    R.tooltip = { title, lines: lines || [], accent: accent || P.gold };
  };

  R.drawTooltip = function () {
    const tt = R.tooltip;
    if (!tt) return;
    const ctx = UI.ctx;
    const pad = 12;
    const titleSize = 15;
    const lineSize = 12.5;
    let w = UI.measure(tt.title, titleSize, null, 'bold') + pad * 2;
    for (const ln of tt.lines) w = Math.max(w, UI.measure(ln, lineSize) + pad * 2);
    // 伤害拆解会有十几行，宽度放宽一点，避免每行都被挤断
    w = Math.min(Math.max(w, 260), 420);
    const h = 34 + tt.lines.length * 18;
    let x = UI.input.x + 18;
    let y = UI.input.y + 16;
    if (x + w > UI.W - 8) x = UI.input.x - w - 14;
    if (y + h > UI.H - 8) y = Math.max(8, UI.H - h - 10);
    ctx.save();
    UI.roundRect(ctx, x, y, w, h, 8);
    ctx.fillStyle = 'rgba(16,12,9,0.96)';
    ctx.fill();
    ctx.strokeStyle = tt.accent || P.line2;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
    UI.text(tt.title, x + pad, y + 18, { size: titleSize, color: tt.accent || P.gold, weight: 'bold' });
    tt.lines.forEach((ln, i) => {
      UI.text(ln, x + pad, y + 38 + i * 18, { size: lineSize, color: P.ivory, maxWidth: w - pad * 2 });
    });
  };
  /* ================= 主绘制 ================= */
  R.clearFx = function () {
    R.fx.length = 0;
    R.particles.length = 0;
    R.dmgAcc = {};
    R.fx.push = R.fx.push;
  };

  R.draw = function (game, dt) {
    R.t += dt;
    R.tooltip = null;
    R.updateFx(dt);
    const ctx = UI.ctx;
    UI.beginFrame();
    UI.hoverAny = false;

    R.drawBackground();

    ctx.save();
    if (R.shake > 0) {
      const s = R.shake;
      ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
    }

    R.drawTopbar(game);
    if (game.run) {
      R.drawBoard(game);
      R.drawUnits(game);
      R.drawEnemies(game);
      R.drawPreview(game);
      R.drawFx();
      R.consumeBattleFx(game);
      R.drawCountdown(game);
      R.drawBanner(game);
      R.drawPanel(game);
      R.drawHand(game);
      R.drawFirstTip(game);
      R.drawDragGhost(game);
      R.drawHuOverlay();
      R.drawTooltip();
      game.tooltip = null;
    }

    ctx.restore();

    if (R.flash > 0) {
      ctx.save();
      ctx.globalAlpha = R.flash * 0.4;
      ctx.fillStyle = '#c9503c';
      ctx.fillRect(0, 0, UI.W, UI.H);
      ctx.restore();
    }

    return UI.hoverAny;
  };

  MJF.Renderer = R;
})(typeof globalThis !== 'undefined' ? globalThis : this);
