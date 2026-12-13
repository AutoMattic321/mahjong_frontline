/* 雀阵前线 - 主循环 / 界面状态机 / 输入 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const UI = MJF.UI;
  const P = UI.P;
  const T = MJF.Tiles;
  const Content = MJF.Content;

  const game = {
    mode: 'title',
    run: null,
    battle: null,
    paused: false,
    speed: 1,
    hover: null,
    hoverHand: -1,
    selectedHand: -1,
    selectedUnit: null,
    dragIndex: -1,
    dragTile: null,
    preview: null,
    dragOffset: { x: 0, y: 0 },
    showHelp: false,
    // v1.25：多存档位面板
    showSaves: false,
    saveDeleteArmed: -1,
    characterId: 'novice',
    time: 0,
    battleEndTimer: 0,
    canPlaceAny: true,
    hoveredRelic: null,
  };

  /* ---------------- 流程控制 ---------------- */
  function openCodex() {
    game.showCodex = !game.showCodex;
    game.codexFrame = UI.frameNo;
    if (game.showCodex) {
      // 图鉴是模态界面：冻结战斗推进，避免玩家看图鉴时后台偷跑
      game.codexPausedBattle = !!(game.battle && !game.paused && game.mode === 'battle');
      if (game.codexPausedBattle) game.paused = true;
      if (MJF.Sfx) MJF.Sfx.setBgmIntensity(0.1);
    } else if (game.codexPausedBattle) {
      game.paused = false;
      game.codexPausedBattle = false;
      if (MJF.Sfx) MJF.Sfx.setBgmIntensity(game.mode === 'battle' ? 0.55 : 0.15);
    }
    UI.sfx('click');
  }

  function setHelp(v) {
    game.showHelp = v;
    game.helpFrame = UI.frameNo;
    if (v) game.helpScroll = 0; // 每次打开从顶部开始
  }
  function startRun(characterId) {
    // 开局前把当前进度同步进解锁（处理历史存档）
    if (MJF.Save) {
      const sv = MJF.Save.load();
      const fresh = MJF.Save.checkUnlocks(sv);
      if (fresh.length) MJF.Save.save(sv);
      // 应用容量扩展（手牌上限 / 商店栏位）
      game.saveHandBonus = sv.handBonus || 0;
      game.saveShopBonus = sv.shopBonus || 0;
      // 若当前选中的角色/难度未解锁，回退
      if (!MJF.Save.isUnlocked('character', game.characterId)) game.characterId = 'novice';
      if (!MJF.Save.isUnlocked('difficulty', game.difficultyId)) game.difficultyId = 'normal';
      if (!MJF.Save.isUnlocked('mode', 'endless')) game.endlessMode = false;
      if (!MJF.Save.isUnlocked('map', game.mapId || 'arena')) game.mapId = 'arena';
    }
    game.run = new MJF.Run({
      characterId: characterId || game.characterId,
      difficultyId: game.difficultyId || 'normal',
      endless: !!game.endlessMode,
      mapId: game.mapId || 'arena',
      seed: (Date.now() ^ (Math.random() * 1e9)) >>> 0,
    });
    game.characterId = characterId || game.characterId;
    // 局外成长解锁的遗物进入本局牌池
    if (MJF.Save && game.run) {
      const sv = MJF.Save.load();
      game.run.unlockedRelics = MJF.Save.unlockedRelicList
        ? MJF.Save.unlockedRelicList()
        : (sv.relics || []).slice();
    }
    // 应用局外容量扩展（只加容量，不加数值）
    if (MJF.Save) {
      const sv = MJF.Save.load();
      if (sv.handBonus) game.run.handSize += sv.handBonus;
      if (sv.shopBonus) game.run.shopSlots = (game.run.shopSlots || 4) + sv.shopBonus;
    }
    game.mode = 'prep';
    game.selectedUnit = null;
    game.selectedHand = -1;
    game.paused = false;
    // 新的一局：清掉胡牌播报记录，否则会沿用上一局的番数而不响
    game._huValid = false;
    game._huMult = 0;
    if (MJF.Sfx) {
      MJF.Sfx.startBgm();
      MJF.Sfx.setBgmIntensity(0.15);
    }
    UI.toast('拖动麻将牌到棋盘开始构筑', 'good');
  }

  function startBattle() {
    if (!game.run) return;
    const run = game.run;
    if (!run.units.length) {
      UI.toast('场上还没有单位，先布阵！', 'bad');
      UI.sfx('error');
      return;
    }
    game.battle = run.beginBattle();
    game.mode = 'battle';
    game.paused = false;
    game.selectedUnit = null;
    game.selectedHand = -1;
    game.dragIndex = -1;
    game.dragTile = null;
    game.battleEndTimer = 0;
    UI.sfx('wave');
    if (MJF.Sfx) MJF.Sfx.setBgmIntensity(run.roundDef.boss ? 1 : 0.55);
  }

  function onBattleEnd() {
    const b = game.battle;
    const res = b.result || {
      win: false,
      killed: b.stats.killed,
      leaked: b.stats.leaked,
      gold: b.stats.gold,
      time: b.time,
      protectHp: b.protectHp,
      huBursts: b.huBursts || 0,
      control: (b.stats && b.stats.control) || 0,
    };
    game.run.finishBattle(res);
    if (MJF.Renderer && MJF.Renderer.clearFx) MJF.Renderer.clearFx();
    // 注意：这里保留 game.battle，结算界面要读战况；进入下一回合时才清空
    // 记录战绩与解锁（只在真正结束时触发一次）
    if (MJF.Save && (game.run.phase === 'gameover' || game.run.phase === 'victory') && !game.run.saveRecorded) {
      game.run.saveRecorded = true;
      try {
        const hu = game.run.yakuState ? game.run.yakuState() : { han: 0 };
        const info = {
          win: game.run.phase === 'victory',
          round: game.run.round,
          // v1.25：无尽波次 = 总回合 - 主线 15 回合（旧版把总回合存成 wave，成就判定偏了）
          wave: game.run.endless ? Math.max(0, game.run.round - 15) : 0,
          han: (game.run.stats && game.run.stats.maxHan) || hu.han || 0,
          kills: (game.run.stats && game.run.stats.killed) || 0,
          // v1.26：局外成长用的新统计
          goldEarned: (game.run.stats && game.run.stats.totalGold) || 0,
          goldSpent: (game.run.stats && game.run.stats.goldSpent) || 0,
          control: (game.run.stats && game.run.stats.control) || 0,
          pairTripHu: !!(game.run.stats && game.run.stats.pairTripHu),
        };
        const rec = MJF.Save.recordRun(info);
        game.saveUnlocked = rec.unlocked;
        if (rec.unlocked.length) {
          UI.toast('解锁：' + rec.unlocked.map((u) => u.name).join('、'), 'good');
        }
      } catch (e) {
        /* 存档失败不影响游戏 */
      }
    }
    if (game.run.phase === 'gameover') {
      game.mode = 'over';
      if (MJF.Sfx) MJF.Sfx.setBgmIntensity(0);
    } else if (game.run.phase === 'event') {
      game.mode = 'event';
      UI.sfx('draw');
      if (MJF.Sfx) MJF.Sfx.setBgmIntensity(0.2);
    } else if (game.run.phase === 'victory') {
      // 最终首领通关：直接进通关画面，不再弹奖励
      game.mode = 'victory';
      if (MJF.Sfx) MJF.Sfx.setBgmIntensity(0.2);
    } else {
      game.mode = 'reward';
      // v1.24：只剩万应符时是自动获得的，给个提示
      if (game.run.reward && game.run.reward.autoRelic) {
        UI.toast('万应符 +' + game.run.reward.autoRelic + '（自动获得）', 'good');
        UI.sfx('buy');
      }
      if (MJF.Sfx) MJF.Sfx.setBgmIntensity(0.15);
    }
  }

  // 结算：确认领奖（可改选），手牌满会提示先卖牌
  function confirmAndContinue() {
    const run = game.run;
    if (!run.reward) {
      run.nextRound();
      game.battle = null;
      game.mode = 'prep';
      return;
    }
    const res = run.confirmReward();
    if (!res.ok) {
      UI.sfx('error');
      UI.toast(res.reason, 'bad');
      return;
    }
    UI.sfx(res.relic ? 'buy' : 'draw');
    const parts = [];
    const gotTiles = res.tiles && res.tiles.length ? res.tiles : res.tile ? [res.tile] : [];
    if (gotTiles.length) parts.push(gotTiles.map((c) => MJF.Tiles.nameOf(MJF.Tiles.makeByCode(c))).join(' + '));
    if (res.relic) parts.push(MJF.Content.RELICS[res.relic].name);
    if (parts.length) UI.toast('获得 ' + parts.join(' + '), 'good');
    run.nextRound();
    game.battle = null;
    if (MJF.Renderer && MJF.Renderer.clearFx) MJF.Renderer.clearFx();
    game.mode = run.phase === 'victory' ? 'victory' : 'prep';
    if (game.mode === 'victory' && MJF.Sfx) MJF.Sfx.setBgmIntensity(0.2);
    if (game.mode === 'prep' && MJF.Sfx) MJF.Sfx.setBgmIntensity(0.15);
  }

  // 结算界面里卖手牌（选牌超上限时用）
  function sellHandInReward(i) {
    const run = game.run;
    const r = run.sellHandAt(i);
    if (r.ok) {
      UI.sfx('gold');
      UI.toast('卖出 +2 金', 'good');
    } else {
      UI.sfx('error');
      UI.toast(r.reason, 'bad');
    }
  }
  // 游戏内菜单：反馈「游戏内无法退回到主界面」
  function openMenu() {
    game.showMenu = !game.showMenu;
    game.menuFrame = UI.frameNo;
    if (MJF.Sfx) MJF.Sfx.setBgmIntensity(game.showMenu ? 0.1 : game.mode === 'battle' ? (game.run && game.run.roundDef.boss ? 1 : 0.55) : 0.15);
    UI.sfx('click');
  }

  function backToTitle() {
    game.showMenu = false;
    game.showCodex = false;
    game.showHelp = false;
    game.mode = 'title';
    game.run = null;
    game.battle = null;
    game.selectedUnit = null;
    game.selectedHand = -1;
    game.dragTile = null;
    game.dragUnit = null;
    game.dragIndex = -1;
    game.paused = false;
    if (MJF.Renderer && MJF.Renderer.clearFx) MJF.Renderer.clearFx();
    if (MJF.Sfx) {
      MJF.Sfx.stopBgm();
    }
    UI.toast('已返回主界面', 'good');
  }

  /* 游戏内菜单
   * v1.15 按玩家要求重排：
   *   · 菜单键改成 Esc（战斗中也能开）
   *   · 图鉴与音量都收进菜单里，顶栏不再放这两个按钮
   */
  function drawMenu() {
    const ctx = UI.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(6,5,4,0.88)';
    ctx.fillRect(0, 0, UI.W, UI.H);
    ctx.restore();
    const w = 460;
    // 内容实际排到 y+428，留 30 的下边距即可（原来 486 底部空一大块）
    const h = 458;
    const x = (UI.W - w) / 2;
    const y = (UI.H - h) / 2;
    UI.panel(x, y, w, h, { r: 14, top: '#282019', bottom: '#171310', border: P.line2, lw: 1.6 });
    UI.text('菜单', x + 28, y + 38, { size: 24, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    if (!UI.portrait) UI.text('Esc 关闭', x + w - 28, y + 38, { size: 12.5, color: P.dim2, align: 'right' });
    UI.text('当前：' + (game.run ? '第 ' + game.run.round + ' 回合 · ' + game.run.roundDef.name : '未开局'), x + 28, y + 68, {
      size: 13.5, color: P.dim,
    });

    let by = y + 90;
    if (UI.button(x + 28, by, w - 56, 46, '继续游戏', { primary: true, size: 17 })) {
      game.showMenu = false;
      UI.sfx('click');
    }
    by += 54;
    if (UI.button(x + 28, by, w - 56, 40, '图鉴', { size: 15, sub: '牌面 / 番型 / 遗物 / 敌人 …' })) {
      game.showMenu = false;
      game.openCodex();
    }
    by += 48;
    if (UI.button(x + 28, by, w - 56, 40, '玩法说明', { size: 15, sub: UI.portrait ? '' : 'H' })) {
      game.showMenu = false;
      setHelp(true);
    }
    by += 52;

    /* ---- 音量（v1.17 重做）----
     * 玩家要求：音量条左边放一个小喇叭图标，点它切换静音；
     * 静音后图标变成「喇叭 + ×」。原来的「有声 / 静音」文字按钮去掉了。 */
    const Sfx = MJF.Sfx;
    const vol = Sfx && Sfx.getVolume ? Sfx.getVolume() : 1;
    const muted = Sfx && Sfx.isMuted ? Sfx.isMuted() : false;

    // 小喇叭图标（兼静音开关）
    const spkX = x + 26;
    const spkY = by + 4;
    const spkS = 26;
    const spkHover = UI.hit(spkX - 2, spkY - 2, spkS + 4, spkS + 4);
    if (spkHover) {
      UI.roundRect(ctx, spkX - 2, spkY - 2, spkS + 4, spkS + 4, 5);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fill();
    }
    drawSpeakerIcon(ctx, spkX + spkS / 2, spkY + spkS / 2, spkS * 0.78, muted, muted ? P.crimson : P.ivory);
    if (spkHover && UI.input.pressed) {
      if (Sfx && Sfx.setMuted) Sfx.setMuted(!muted);
    }

    UI.text('音量', x + 62, by + 16, { size: 13.5, color: P.gold, weight: 'bold' });
    const show = muted ? 0 : Math.round(vol * 100);
    UI.text(show + '%' + (muted ? '（静音）' : ''), x + 106, by + 16, { size: 13, color: muted ? P.crimson : P.ivory });
    // UI.button 自己会播 click，这里不再重复播
    if (UI.button(x + w - 96, by, 34, 30, '−', { size: 18, r: 6 })) {
      if (Sfx && Sfx.setVolume) {
        Sfx.setVolume(Math.max(0, vol - 0.1));
        if (muted) Sfx.setMuted(false);
      }
    }
    if (UI.button(x + w - 56, by, 34, 30, '＋', { size: 18, r: 6 })) {
      if (Sfx && Sfx.setVolume) {
        Sfx.setVolume(Math.min(1, vol + 0.1));
        if (muted) Sfx.setMuted(false);
      }
    }
    // 音量条（可点击拖动），缩到喇叭右边的剩余宽度
    const barX = x + 62;
    const barY = by + 30;
    const barW = w - 62 - 106;
    UI.bar(barX, barY, barW, 8, muted ? 0 : vol, { color: muted ? P.dim2 : P.jade });
    if (UI.hit(barX - 4, barY - 8, barW + 8, 24)) {
      if (UI.input.down || UI.input.pressed) {
        const t = Math.max(0, Math.min(1, (UI.input.x - barX) / barW));
        if (Sfx && Sfx.setVolume) {
          Sfx.setVolume(t);
          if (muted) Sfx.setMuted(false);
        }
      }
    }
    by += 54;

    if (UI.button(x + 28, by, w - 56, 40, '返回主界面（放弃本局）', { size: 15 })) {
      backToTitle();
    }
    by += 48;
    if (UI.button(x + 28, by, w - 56, 34, '关闭', { size: 14 })) {
      game.showMenu = false;
      UI.sfx('click');
    }
  }

  /* 小喇叭图标（音量 / 静音开关用）
   * muted = false：喇叭 + 两道声波
   * muted = true ：喇叭 + 一个 ×（玩家指定的样式） */
  function drawSpeakerIcon(ctx, cx, cy, size, muted, color) {
    const s = size;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // 喇叭主体：小方块 + 梯形
    ctx.beginPath();
    ctx.moveTo(-s * 0.46, -s * 0.16);
    ctx.lineTo(-s * 0.22, -s * 0.16);
    ctx.lineTo(s * 0.02, -s * 0.42);
    ctx.lineTo(s * 0.02, s * 0.42);
    ctx.lineTo(-s * 0.22, s * 0.16);
    ctx.lineTo(-s * 0.46, s * 0.16);
    ctx.closePath();
    ctx.fill();
    if (muted) {
      // ×
      ctx.lineWidth = Math.max(1.2, s * 0.13);
      ctx.beginPath();
      ctx.moveTo(s * 0.16, -s * 0.18);
      ctx.lineTo(s * 0.46, s * 0.18);
      ctx.moveTo(s * 0.46, -s * 0.18);
      ctx.lineTo(s * 0.16, s * 0.18);
      ctx.stroke();
    } else {
      // 两道声波
      ctx.lineWidth = Math.max(1, s * 0.10);
      ctx.beginPath();
      ctx.arc(s * 0.02, 0, s * 0.22, -0.85, 0.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s * 0.02, 0, s * 0.42, -0.85, 0.85);
      ctx.stroke();
    }
    ctx.restore();
  }

  function togglePause() {
    if (game.mode !== 'battle') return;
    game.paused = !game.paused;
    UI.sfx('click');
  }

  function autoArrange() {
    if (game.mode !== 'prep') return;
    const placed = MJF.Auto.arrange(game.run);
    if (placed.length) {
      UI.sfx('merge');
      UI.toast('已自动布阵 ' + placed.length + ' 张', 'good');
    } else {
      UI.toast('没有可放置的牌', 'bad');
    }
    game.selectedUnit = null;
  }

  function splitSelected() {
    const u = game.selectedUnit;
    if (!u) return;
    const r = game.run.splitUnit(u);
    if (r.ok) {
      UI.sfx('split');
      game.selectedUnit = null;
    } else {
      UI.sfx('error');
      UI.toast(r.reason, 'bad');
    }
  }

  function sellHandSelected() {
    if (game.selectedHand < 0) return;
    const r = game.run.sellHandAt(game.selectedHand);
    if (r.ok) {
      UI.sfx('gold');
      UI.toast('卖出 ' + MJF.Tiles.nameOf(r.tile) + ' +2 金', 'good');
      game.selectedHand = -1;
    } else {
      UI.sfx('error');
      UI.toast(r.reason, 'bad');
    }
  }

  function sellSelected() {
    const u = game.selectedUnit;
    if (!u) return;
    const r = game.run.sellUnit(u);
    if (r.ok) {
      UI.sfx('gold');
      UI.toast('卖出 ' + r.tiles + ' 张牌 +' + r.gold + ' 金', 'good');
      game.selectedUnit = null;
    } else {
      UI.sfx('error');
      UI.toast(r.reason, 'bad');
    }
  }

  function bailBattle() {
    const b = game.battle;
    if (!b || game.mode !== 'battle') return;
    // 剩余未处理的敌人按漏怪结算
    let leaked = 0;
    for (const e of b.enemies) if (e.alive) leaked += e.leak;
    leaked += b.remainingSpawns() * 1;
    b.stats.leaked += leaked;
    b.protectHp -= leaked;
    b.enemies.length = 0;
    b.spawnIdx = b.spawnQueue.length;
    b.state = b.protectHp <= 0 ? 'lost' : 'won';
    b.result = {
      win: b.protectHp > 0,
      killed: b.stats.killed,
      leaked: b.stats.leaked,
      gold: b.stats.gold,
      time: b.time,
      protectHp: Math.max(0, b.protectHp),
      huBursts: b.huBursts || 0,
      bailed: true,
    };
    UI.toast('提前结束：按 ' + leaked + ' 点漏怪结算', 'bad');
    game.battleEndTimer = 1;
  }

  function pickUpSelected() {
    const u = game.selectedUnit;
    if (!u) return;
    const r = game.run.pickUpUnit(u);
    if (r.ok) {
      UI.sfx('pickup');
      game.selectedUnit = null;
    } else {
      UI.sfx('error');
      UI.toast(r.reason, 'bad');
    }
  }

  game.setHelp = setHelp;
  game.openCodex = openCodex;
  game.startBattle = startBattle;
  game.togglePause = togglePause;
  game.autoArrange = autoArrange;
  game.splitSelected = splitSelected;
  game.sellSelected = sellSelected;
  game.sellHandSelected = sellHandSelected;
  game.bailBattle = bailBattle;
  game.confirmAndContinue = confirmAndContinue;
  game.sellHandInReward = sellHandInReward;
  game.pickUpSelected = pickUpSelected;
  game.openMenu = openMenu;
  game.backToTitle = backToTitle;

  /* ---------------- 输入 ---------------- */
  // 把指针位置换算成「棋盘上的落点格」。超出棋盘时夹到最近的格子，
  // 这样拖出窗口外也不会失效（反馈 4）。
  function cursorCell() {
    const i = UI.input;
    const L = MJF.Renderer.L;
    let c = Math.floor((i.x - L.boardX) / L.cellW);
    let r = Math.floor((i.y - L.boardY) / L.cellH);
    // 允许拖到棋盘右侧的阵门区域也算最后一列
    if (c >= Content.COLS && i.x <= L.boardX + Content.COLS * L.cellW + L.gateW) c = Content.COLS - 1;
    if (r < 0) r = 0;
    if (r >= Content.ROWS) r = Content.ROWS - 1;
    if (c < 0) c = 0;
    if (c >= Content.COLS) c = Content.COLS - 1;
    return { r, c };
  }

  // 计算拖拽落点（带吸附）：返回 { action, r, c, preview }
  function resolveDropTarget(payload) {
    const run = game.run;
    const cell = cursorCell();
    if (payload.unit) {
      const u = payload.unit;
      const rawC = cell.c - (payload.off || 0);
      const pv = run.previewMove(u, cell.r, rawC);
      return { unit: u, action: pv.ok ? (pv.action || 'place') : 'none', r: cell.r, c: rawC, preview: pv };
    }
    const tile = payload.tile;
    const pv = run.previewPlacement(tile, cell.r, cell.c);
    return { tile, action: pv.ok ? pv.action || 'place' : 'none', r: cell.r, c: cell.c, preview: pv };
  }

  function updateHover() {
    const i = UI.input;
    game.hover = null;
    game.hoverHand = -1;
    game.dropTarget = null;
    if (!game.run) return;
    const dragging = game.dragTile || game.dragUnit;
    if (dragging) UI.baseCursor = 'grabbing';
    if (i.y < MJF.Renderer.L.handY || dragging) {
      const cell = MJF.Renderer.cellAt(i.x, i.y);
      if (cell) game.hover = cell;
    } else {
      game.hoverHand = MJF.Renderer.handIndexAt(i.x, i.y, game.run.hand.length);
    }
    // 鼠标形状提示：可拿牌 / 可放牌 / 可点单位
    if (!dragging) {
      if (game.hoverHand >= 0 || (game.hover && game.run.unitAt(game.hover.r, game.hover.c))) UI.baseCursor = 'grab';
      else UI.baseCursor = 'default';
    }
    // 拖动中的落点（含吸附与拖出棋盘的情况）
    if (game.dragUnit && game.dragUnitMoved) {
      game.dropTarget = resolveDropTarget({ unit: game.dragUnit, off: game.dragUnitOff });
      const pv = game.dropTarget.preview || { ok: false };
      game.unitPreview = {
        ok: !!pv.ok,
        cells: pv.ok ? pv.cells || [] : [],
        reason: pv.reason || '',
        action: game.dropTarget.action,
        snapped: game.dropTarget.action === 'snap',
        mergeName: pv.name || '',
        mergeKan: !!pv.kan,
      };
    } else if (game.dragTile && game.dragUnitMoved !== false) {
      // 手牌拖拽的落点预览
      game.dropTarget = resolveDropTarget({ tile: game.dragTile, off: 0 });
    }
    if (!game.dragUnit) game.unitPreview = null;
  }

  function computePreview() {
    game.preview = null;
    if (game.mode !== 'prep') return;
    const run = game.run;
    const tile = game.dragTile || (game.selectedHand >= 0 ? run.hand[game.selectedHand] : null);
    if (!tile) return;
    if (!game.hover) return;

    const pv = run.previewPlacement(tile, game.hover.r, game.hover.c);
    if (!pv.ok) {
      game.preview = {
        ok: false,
        kind: null,
        cells: [],
        tiles: [tile],
        reason: pv.reason || '放不下',
      };
      return;
    }
    game.preview = {
      ok: true,
      kind: pv.kind,
      cells: pv.cells,
      tiles: pv.tiles || [tile],
      mergeName: pv.kind !== 'single' ? pv.name : '',
      mergeKan: !!pv.kan,
      action: pv.action,
      swapped: pv.action === 'swap',
      snapped: pv.action === 'snap',
      reason: '',
    };
  }

  function computeCanPlaceAny() {
    if (game.mode !== 'prep' || !game.run) {
      game.canPlaceAny = true;
      return;
    }
    const run = game.run;
    if (!run.hand.length) {
      game.canPlaceAny = false;
      return;
    }
    if (run.usedSlots() >= run.deploySlots) {
      // 仍有可合并的（合并不增加席位）？
      for (let hi = 0; hi < run.hand.length; hi++) {
        const tile = run.hand[hi];
        for (let r = 0; r < Content.ROWS; r++) {
          for (let c = 0; c < Content.COLS; c++) {
            const pv = run.previewPlacement(tile, r, c);
            if (!pv.ok || pv.kind === 'single') continue;
            if (pv.slotsAfter <= run.deploySlots) {
              game.canPlaceAny = true;
              return;
            }
          }
        }
      }
      game.canPlaceAny = false;
      return;
    }
    game.canPlaceAny = true;
  }

  function handleInput() {
    const i = UI.input;
    // v1.25：存档面板打开时，只处理关闭
    if (game.showSaves) {
      if (UI.key('escape')) {
        game.showSaves = false;
        game.saveDeleteArmed = -1;
      }
      return;
    }
    if (!game.run) return;
    // 花色选择数字键
    if (game.run && game.run.needsSuitChoice && game.run.needsSuitChoice()) {
      const keys = ['1', '2', '3'];
      const suits = ['m', 'p', 's'];
      for (let k = 0; k < 3; k++) {
        if (UI.key(keys[k])) {
          game.run.setFocusSuit(suits[k]);
          UI.sfx('select');
        }
      }
      return; // 选择期间阻断其他输入
    }
    // H 键切换帮助（与顶栏按钮等价）
    if (UI.key('h') && !game.showCodex) {
      setHelp(!game.showHelp);
      return;
    }
    /* Esc（v1.15 玩家要求：战斗中的菜单键改成 Esc）
     * 优先级：关帮助 → 关图鉴 → 关菜单 → 结算/事件取消暂选 → 打开菜单。
     * 取消选中改走鼠标（点空白处 / 右键），不再占用 Esc。 */
    if (UI.key('escape')) {
      if (game.showHelp) {
        setHelp(false);
        return;
      }
      if (game.showCodex) {
        game.showCodex = false;
        return;
      }
      if (game.showMenu) {
        game.showMenu = false;
        return;
      }
      if (game.mode === 'reward') {
        if (game.run && game.run.reward) {
          game.run.clearStaged();
        }
        return;
      }
      if (game.mode === 'prep' || game.mode === 'battle') {
        openMenu();
        return;
      }
    }
    if (game.mode === 'reward') {
      // 结算界面的按键：空格/回车 = 确定，1~5 选牌，Esc 取消暂选
      if (UI.key(' ') || UI.key('enter')) confirmAndContinue();
      if (UI.key('1')) game.run.stageTile(0);
      if (UI.key('2')) game.run.stageTile(1);
      if (UI.key('3')) game.run.stageTile(2);
      if (UI.key('4')) game.run.stageTile(3);
      if (UI.key('5')) game.run.stageTile(4);
      if (UI.key('escape')) {
        game.run.clearStaged();
      }
      return;
    }
    if (game.mode === 'event') {
      // 事件界面数字键
      for (let i = 0; i < 4; i++) {
        if (UI.key(String(i + 1))) {
          const res = game.run.chooseEvent(i);
          if (res.ok) {
            UI.sfx('buy');
            if (res.msg) UI.toast(res.msg, 'good');
            game.mode = 'reward';
          } else {
            UI.sfx('error');
            UI.toast(res.reason, 'bad');
          }
          break;
        }
      }
      return;
    }
    if (game.mode === 'over' || game.mode === 'victory') return;

    if (UI.key(' ') || UI.key('spacebar')) {
      if (game.mode === 'prep') startBattle();
      else if (game.mode === 'battle') togglePause();
    }
    // v1.21：速度四档 1/2/4/8 倍（玩家反馈无尽后期太慢，需要 8 倍速）
    if (UI.key('1')) game.speed = 1;
    if (UI.key('2')) game.speed = 2;
    if (UI.key('3')) game.speed = 4;
    if (UI.key('4')) game.speed = 8;

    if (UI.key('escape')) {
      if (game.showHelp) setHelp(false);
      else {
        game.selectedUnit = null;
        game.selectedHand = -1;
      }
    }
    if (UI.key('d') || UI.key('delete')) {
      if (game.mode === 'prep') {
        // 选中的是场上的组合 → 卖掉整个组合；否则卖手牌
        if (game.selectedUnit && game.run.units.indexOf(game.selectedUnit) >= 0) {
          sellSelected();
        } else if (game.selectedHand >= 0) {
          const r = game.run.sellTile(game.selectedHand);
          if (r.ok) {
            UI.sfx('gold');
            UI.toast('卖出 +2 金', 'good');
          }
          game.selectedHand = -1;
        }
      }
    }
    if (UI.key('r')) {
      if (game.mode === 'prep' && game.run) {
        const r = game.run.refreshShop();
        if (r.ok) UI.sfx('buy');
        else {
          UI.sfx('error');
          UI.toast(r.reason, 'bad');
        }
      }
    }

    if (game.showHelp) return;

    // 右键：
    //  - 点在组合里的某一格 → 只拆这一张到手牌（杠不可拆）
    //  - 点在单牌上 → 整张收回
    if (i.rightClick && game.mode === 'prep' && game.hover) {
      // v1.27：触摸长按会先走一遍按下（可能已开始拖拽），这里清掉拖拽状态再处理
      game.dragIndex = -1;
      game.dragTile = null;
      game.dragUnit = null;
      game.dropTarget = null;
      game.unitPreview = null;
      const u = game.run.unitAt(game.hover.r, game.hover.c);
      if (u) {
        const cell = { r: game.hover.r, c: game.hover.c };
        if (u.kind === 'single') {
          const r = game.run.pickUpUnit(u);
          if (r.ok) {
            UI.sfx('pickup');
            game.selectedUnit = null;
          } else {
            UI.sfx('error');
            UI.toast(r.reason, 'bad');
          }
        } else {
          const r = game.run.splitOneTile(u, cell);
          if (r.ok) {
            UI.sfx('split');
            UI.toast(u.name + ' 拆下一张 ' + MJF.Tiles.nameOf(r.tile), 'good');
            game.selectedUnit = r.left || null;
          } else {
            UI.sfx('error');
            UI.toast(r.reason, 'bad');
          }
        }
      }
      return;
    }

    if (i.pressed) {
      // 手牌（用按下瞬间的坐标，避免「按下后立刻拖动」时判定落空）
      const px = i.pressX != null ? i.pressX : i.x;
      const py = i.pressY != null ? i.pressY : i.y;
      const hi = MJF.Renderer.handIndexAt(px, py, game.run.hand.length);
      if (hi >= 0 && game.mode === 'prep') {
        game.dragIndex = hi;
        game.dragTile = game.run.hand[hi];
        game.dragPress = { x: px, y: py };
        game.selectedHand = hi;
        game.selectedUnit = null;
        UI.sfx('pickup');
        computePreview();
      } else {
        // 棋盘
        const cell = MJF.Renderer.cellAt(px, py);
        if (cell) {
          const u = game.run.unitAt(cell.r, cell.c);
          if (u) {
            game.selectedUnit = u;
            game.selectedHand = -1;
            // 场上的牌可以直接拖动改变位置
            if (game.mode === 'prep') {
              game.dragUnit = u;
              game.dragUnitOff = cell.c - u.cells[0].c;
              game.dragUnitMoved = false;
              game.dragUnitPress = { x: px, y: py };
              UI.sfx('pickup');
            } else {
              UI.sfx('select');
            }
          } else if (game.mode === 'prep' && game.selectedHand >= 0) {
            tryPlaceSelected(cell);
          } else {
            game.selectedUnit = null;
          }
        }
      }
    }

    // 拖动场上的牌：实时显示落点预览
    if (game.dragUnit && i.down) {
      const px0 = game.dragUnitPress ? game.dragUnitPress.x : 0;
      const py0 = game.dragUnitPress ? game.dragUnitPress.y : 0;
      if (Math.abs(i.x - px0) > 6 || Math.abs(i.y - py0) > 6) game.dragUnitMoved = true;
    }

    if (i.released) {
      if (game.dragUnit) {
        const u = game.dragUnit;
        // 拖到手牌区 = 收回
        const toHand = i.y >= MJF.Renderer.L.handY - 8;
        if (toHand) {
          const r = game.run.pickUpUnit(u);
          if (r.ok) {
            UI.sfx('pickup');
            game.selectedUnit = null;
            game.selectedHand = -1;
          } else {
            UI.sfx('error');
            UI.toast(r.reason, 'bad');
          }
        } else if (game.dragUnitMoved) {
          // 拖到哪个格子就按哪个格子落子：能被合并、能升级就合并，
          // 否则移动；被占就自动吸附到最近的连续空位。
          const rc = cursorCell();
          const rawC = rc.c - game.dragUnitOff;
          const res = game.run.moveUnitTo(u, rc.r, rawC);
          if (res.ok) {
            if (res.merged) {
              UI.sfx(res.kan ? 'kan' : 'merge');
              UI.toast((res.unit ? res.unit.name : '组合') + ' 成型', 'good');
              if (res.kan) {
                const k = game.run.onKan();
                UI.toast('杠！+' + k.gold + ' 金' + (k.drew ? ' · 补牌一张' : ''), 'good');
              }
            } else if (res.swapped) {
              UI.sfx('place');
              UI.toast('交换了位置', 'good');
            } else {
              UI.sfx('place');
            }
            checkHu();
          } else {
            UI.sfx('error');
            UI.toast(res.reason || '无法移动到该位置', 'bad');
          }
        }
        game.dragUnit = null;
        game.unitPreview = null;
        game.dragUnitMoved = false;
        game.dropTarget = null;
      }
      if (game.dragIndex >= 0) {
        const idx = game.dragIndex;
        // 有没有真的拖动过？单击 vs 拖拽要区分，否则「点一下手牌」会被当成「拖回手牌区」
        const press = game.dragPress || { x: i.x, y: i.y };
        const moved = Math.abs(i.x - press.x) > 5 || Math.abs(i.y - press.y) > 5;
        game.dragIndex = -1;
        game.dragTile = null;
        game.preview = null;
        if (!moved) {
          // 只是单击：选中这张牌；记下 id，排序后还能指回同一张
          game.selectedHand = idx;
          game.selectedTileId = game.run.hand[idx] ? game.run.hand[idx].id : null;
        } else if (i.y >= MJF.Renderer.L.handY - 8) {
          // 拖回手牌区 = 取消选中
          game.selectedHand = -1;
          game.selectedTileId = null;
        } else if (game.dropTarget) {
          // 允许拖出棋盘：落到吸附后的位置
          tryPlace(idx, game.dropTarget.r, game.dropTarget.c);
          game.dropTarget = null;
        } else if (game.hover) {
          tryPlace(idx, game.hover.r, game.hover.c);
        } else if (game.mode === 'prep') {
          UI.toast('拖到棋盘上才能放置', 'bad');
        }
      }
    }
  }

  /* 胡牌播报的唯一入口。
   * 统一按「已播报的番数」判断，只有番数真的提升才响一次。
   * 之前 tryPlace 与 checkHu 各写一套判定，tryPlace 不写回 game._huValid，
   * 导致胡牌后随便拖一下场上的牌又会再响一次（玩家反馈的 bug）。 */
  function announceHu(state) {
    const run = game.run;
    if (!run) return false;
    const st = state || run.yakuState();
    if (!st.valid) {
      // 掉出胡牌状态时把记录清零，下次重新成牌能再响
      game._huMult = 0;
      game._huValid = false;
      return false;
    }
    const prev = game._huMult || 0;
    game._huValid = true;
    if (st.mult <= prev + 0.0001) {
      // 番数没提升：只是挪了位置，不播报
      game._huMult = Math.max(prev, st.mult);
      return false;
    }
    game._huMult = st.mult;
    UI.sfx('hu');
    if (MJF.Renderer) {
      MJF.Renderer.huFlash = 1;
      MJF.Renderer.shake = 10;
      MJF.Renderer.pendingBanner = {
        text: '胡！' + (st.yaku.map((y) => y.name).join(' · ') || '基本胡'),
        sub: st.han + ' 番 · ×' + st.mult.toFixed(2),
        ttl: 2.6,
      };
    }
    UI.toast('胡牌！' + st.han + ' 番 · ×' + st.mult.toFixed(2), 'good');
    return true;
  }

  /* ---------------- 手牌排序的「选中态跟随」 ----------------
   * 手牌会自动排序，但玩家选中的是「某一张牌」而不是「第几个位置」。
   * 任何会让手牌重排的动作（放置、收回、买入、事件换牌）之后，
   * 用牌 id 把 selectedHand 重新指回同一张牌，否则选中框会突然跳到别的牌上。 */
  function rememberSelectedTile() {
    const run = game.run;
    if (!run || game.selectedHand < 0) return null;
    const t = run.hand[game.selectedHand];
    return t ? t.id : null;
  }
  function restoreSelectedTile(tileId) {
    const run = game.run;
    if (!run) {
      game.selectedHand = -1;
      return;
    }
    if (tileId == null) {
      if (game.selectedHand >= run.hand.length) game.selectedHand = -1;
      return;
    }
    const idx = run.handIndexOfId(tileId);
    game.selectedHand = idx;
  }
  // 每帧渲染前兜底：手牌一定要有序；选中按「牌 id」跟随，不会因为重排而跳到别的牌上
  function ensureHandState() {
    const run = game.run;
    if (!run) return;
    const wasSorted = run.ensureHandSorted() === run.hand && run.hand.length > 1;
    if (game.selectedTileId != null) {
      const idx = run.handIndexOfId(game.selectedTileId);
      if (idx >= 0) {
        // 牌还在手里：选中跟着它走
        if (game.selectedHand !== idx) game.selectedHand = idx;
      } else if (game.dragIndex < 0) {
        // 牌已经不在手里（放下/卖掉/换掉）：清掉选中
        game.selectedTileId = null;
        if (game.selectedHand >= run.hand.length) game.selectedHand = -1;
      }
    } else if (game.selectedHand >= run.hand.length) {
      game.selectedHand = -1;
    }
    void wasSorted;
  }

  // 场上的组合变化后，检查是否刚胡牌（拖拽合并 / 换位也会触发）
  function checkHu() {
    const run = game.run;
    if (!run) return false;
    return announceHu(run.yakuState());
  }

  function tryPlace(handIndex, r, c) {
    const run = game.run;
    const res = run.placeFromHand(handIndex, r, c);
    if (!res.ok) {
      UI.sfx('error');
      UI.toast(res.reason || '无法放置', 'bad');
      return false;
    }
    UI.sfx(res.kan ? 'kan' : res.kind !== 'single' ? 'merge' : 'place');
    if (res.kan) {
      const k = run.onKan();
      UI.toast('杠！+' + k.gold + ' 金' + (k.drew ? ' · 补牌一张' : ''), 'good');
    }
    if (res.kind !== 'single') {
      UI.toast(res.unit.name + ' 成型', 'good');
    } else if (res.swapped) {
      UI.toast('替换了 ' + MJF.Tiles.nameOf(res.replaced || run.hand[run.hand.length - 1] || { s: 'm', n: 1 }), 'good');
    }
    announceHu();
    game.selectedHand = -1;
    computeCanPlaceAny();
    return true;
  }

  function tryPlaceSelected(cell) {
    if (tryPlace(game.selectedHand, cell.r, cell.c)) {
      game.selectedHand = -1;
    }
  }

  /* ---------------- 更新 ---------------- */
  function update(dt) {
    game.time += dt;
    ensureHandState();
    updateHover();
    computePreview();

    if (game.mode === 'battle' && game.battle && !game.paused) {
      let remain = dt * game.speed;
      let guard = 0;
      while (remain > 0 && guard++ < 8) {
        const step = Math.min(remain, 0.1);
        game.battle.tick(step);
        // 特效自带音效：由战斗逻辑标记，这里统一播放一次
        if (game.battle.fx) {
          for (const f of game.battle.fx) {
            if (f.sfx && !f.sfxDone) {
              f.sfxDone = true;
              UI.sfx(f.sfx);
            }
          }
        }
        remain -= step;
        if (game.battle.state === 'won' || game.battle.state === 'lost') {
          game.battleEndTimer += step;
          if (game.battleEndTimer > 0.7) {
            onBattleEnd();
          }
          break;
        }
      }
    }
    if (MJF.Sfx && MJF.Sfx.step) MJF.Sfx.step(dt);
  }

  /* ---------------- 界面绘制 ---------------- */
  /* v1.25：存档面板（多存档位 + 删除）
   * 每个槽显示：对局数 / 通关 / 最远回合 / 无尽最远 / 最高番 / 更新时间。
   * 删除要点两次（第一次变成「确认删除」），避免误删。 */
  function drawSavePanel() {
    const ctx = UI.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(6,5,4,0.94)';
    ctx.fillRect(0, 0, UI.W, UI.H);
    ctx.restore();
    const w = Math.min(760, UI.W - 24);
    const h = Math.min(520, UI.H - 40);
    const x = (UI.W - w) / 2;
    const y = (UI.H - h) / 2;
    UI.panel(x, y, w, h, { r: 14, top: '#282019', bottom: '#171310', border: P.line2, lw: 1.6 });
    UI.text('存档', x + 30, y + 38, { size: 26, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    UI.text('3 个存档位，互不影响；删除后该槽的局外成长会清空', x + 110, y + 40, { size: 12, color: P.dim2 });

    if (!MJF.Save) {
      UI.text('存档模块未加载', x + 30, y + 100, { size: 14, color: P.dim });
      return;
    }

    const list = MJF.Save.slots();
    const active = MJF.Save.activeSlot();
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const ry = y + 86 + i * 112;
      const rx = x + 26;
      const rw = w - 52;
      UI.panel(rx, ry, rw, 98, {
        r: 10,
        top: s.active ? '#33291e' : '#241d16',
        bottom: '#191410',
        border: s.active ? P.gold : '#3c3226',
        lw: s.active ? 1.8 : 1.2,
      });
      UI.text('存档 ' + (i + 1), rx + 18, ry + 22, { size: 17, color: s.active ? P.gold : P.ivory, weight: 'bold' });
      if (s.active) {
        UI.text('使用中', rx + 104, ry + 23, { size: 11.5, color: P.jade });
      }
      if (s.empty) {
        UI.text('空存档位', rx + 18, ry + 52, { size: 13, color: P.dim2 });
        UI.text('开始新的一局会写入这里', rx + 18, ry + 72, { size: 11, color: P.dim2 });
      } else {
        const when = s.updatedAt ? new Date(s.updatedAt) : null;
        const whenStr = when
          ? when.getMonth() + 1 + '-' + when.getDate() + ' ' + String(when.getHours()).padStart(2, '0') + ':' + String(when.getMinutes()).padStart(2, '0')
          : '—';
        UI.text(
          '对局 ' + s.runs + ' · 通关 ' + s.wins + ' · 最远 R' + s.bestRound + ' · 无尽 ' + s.bestWave + ' 波 · 最高 ' + s.bestHan + ' 番 · 牌师 ' + s.characters + '/6',
          rx + 18,
          ry + 50,
          { size: 12.5, color: P.dim, maxWidth: rw - 220 }
        );
        UI.text('更新 ' + whenStr, rx + 18, ry + 72, { size: 11, color: P.dim2 });
      }

      // 使用
      const useLabel = s.active ? '当前使用' : s.empty ? '启用空位' : '使用此存档';
      const canUse = !s.active;
      if (UI.button(rx + rw - 220, ry + 20, 100, 34, useLabel, { size: 12.5, primary: false, disabled: !canUse })) {
        if (canUse) {
          MJF.Save.setActiveSlot(i);
          game.saveDeleteArmed = -1;
          // 切换后把不可用的选择回退
          if (MJF.Save && !MJF.Save.isUnlocked('character', game.characterId)) game.characterId = 'novice';
          if (MJF.Save && !MJF.Save.isUnlocked('difficulty', game.difficultyId)) game.difficultyId = 'normal';
          if (MJF.Save && !MJF.Save.isUnlocked('mode', 'endless')) game.endlessMode = false;
          if (MJF.Save && !MJF.Save.isUnlocked('map', game.mapId || 'arena')) game.mapId = 'arena';
          UI.sfx('click');
          UI.toast('已切换到存档 ' + (i + 1), 'good');
        }
      }
      // 删除（两段确认）
      const armed = game.saveDeleteArmed === i;
      const delLabel = armed ? '确认删除' : '删除';
      const canDel = !s.empty;
      if (UI.button(rx + rw - 110, ry + 20, 92, 34, delLabel, { size: 12.5, primary: armed, disabled: !canDel })) {
        if (armed) {
          MJF.Save.deleteSlot(i);
          game.saveDeleteArmed = -1;
          UI.sfx('error');
          UI.toast('存档 ' + (i + 1) + ' 已删除', 'bad');
          // 删的是当前槽：把场上选择也回退
          if (i === active) {
            game.characterId = 'novice';
            game.difficultyId = 'normal';
            game.endlessMode = false;
            game.mapId = 'arena';
          }
        } else {
          game.saveDeleteArmed = i;
          UI.sfx('click');
        }
      }
    }

    if (UI.button(x + w / 2 - 90, y + h - 62, 180, 42, '返回', { size: 16 })) {
      game.showSaves = false;
      game.saveDeleteArmed = -1;
      UI.sfx('click');
    }
    if (!UI.portrait) UI.text('Esc 关闭', x + w - 30, y + h - 40, { size: 12, color: P.dim2, align: 'right' });
  }

  /* v1.28：竖屏下把原本按 800 高设计的界面垂直居中 */
  function portraitShift() {
    return UI.portrait ? Math.max(0, Math.round((UI.H - 800) / 2)) : 0;
  }
  function withShift(fn) {
    const oy = portraitShift();
    if (!oy) return fn();
    const ctx = UI.ctx;
    ctx.save();
    ctx.translate(0, oy);
    const i = UI.input;
    const y = i.y;
    const py = i.pressY;
    i.y = y - oy;
    if (i.pressY != null) i.pressY = py - oy;
    const out = fn();
    i.y = y;
    i.pressY = py;
    ctx.restore();
    return out;
  }

  function drawTitle() {
    if (game.showSaves) {
      drawSavePanel();
      return;
    }
    return UI.portrait ? drawTitleBody() : withShift(drawTitleBody);
  }

  function drawTitleBody() {
    const ctx = UI.ctx;
    const portrait = UI.portrait;
    const H = UI.H;
    // 竖屏：内容按比例排在整屏上（不再挤在中间 800 高的带子里）
    const tileY = portrait ? Math.round(H * 0.14) : 150;
    const titleY = portrait ? Math.round(H * 0.27) : 340;
    const btnTop = portrait ? Math.round(H * 0.45) : 470;
    // 背景浮牌（铺满整屏）
    const tiles = ['m9', 'z5', 's1', 'p7', 'z6', 'm1', 's9', 'z7'];
    for (let i = 0; i < tiles.length; i++) {
      const a = game.time * 0.12 + i * 0.8;
      const side = i % 2 === 0 ? -1 : 1;
      const spread = portrait ? 300 : 430;
      const x = UI.W / 2 + side * (spread + (i % 3) * 90) + Math.cos(a) * 30;
      const y = (portrait ? H * 0.12 : 200) + Math.sin(a * 1.3) * 90 + i * (portrait ? 70 : 32);
      ctx.save();
      ctx.globalAlpha = 0.10;
      ctx.translate(x, y);
      ctx.rotate(Math.sin(a) * 0.3 + side * 0.25);
      if (MJF.Sprites && MJF.Sprites.drawTile) MJF.Sprites.drawTile(ctx, tiles[i], -36, -48, 72, 96, {});
      ctx.restore();
    }
    // 暗色压层：竖屏铺满整高
    ctx.save();
    const gy = portrait ? H * 0.35 : 330;
    const g = ctx.createRadialGradient(UI.W / 2, gy, 60, UI.W / 2, gy, portrait ? H * 0.55 : 420);
    g.addColorStop(0, 'rgba(10,8,6,0.9)');
    g.addColorStop(0.62, 'rgba(10,8,6,0.55)');
    g.addColorStop(1, 'rgba(10,8,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, UI.W, UI.H);
    ctx.restore();
    // 中央牌面
    ctx.save();
    ctx.globalAlpha = 0.92;
    if (MJF.Sprites && MJF.Sprites.drawTile) {
      MJF.Sprites.drawTile(ctx, 'z5', UI.W / 2 - 44, tileY, 88, 118, { glow: '#f0cf8a', glowSize: 26 });
      MJF.Sprites.drawTile(ctx, 'z6', UI.W / 2 + 52, tileY + 8, 78, 104, {});
      MJF.Sprites.drawTile(ctx, 'z7', UI.W / 2 - 130, tileY + 8, 78, 104, {});
    }
    ctx.restore();

    UI.text('雀 阵 前 线', UI.W / 2, titleY, { size: portrait ? 76 : 64, color: P.gold, align: 'center', font: UI.FONT.deco, weight: 'bold', shadow: 'rgba(216,171,78,0.35)', shadowBlur: 26 });
    UI.text('麻将构筑 · 自动塔防 · 轻度肉鸽', UI.W / 2, titleY + 48, { size: portrait ? 19 : 17, color: P.dim, align: 'center' });
    UI.text('组合牌型 → 构筑防线 → 追求高番胡牌', UI.W / 2, titleY + 76, { size: portrait ? 15 : 13, color: P.dim2, align: 'center' });

    if (portrait) {
      // 竖排大按钮
      const bw = Math.min(460, UI.W - 80);
      const bx = (UI.W - bw) / 2;
      const gap = 16;
      if (UI.button(bx, btnTop, bw, 76, '开始游戏', { primary: true, size: 26 })) {
        game.mode = 'select';
        UI.sfx('click');
      }
      if (UI.button(bx, btnTop + 76 + gap, bw, 58, '玩法说明', { size: 19 })) setHelp(true);
      if (UI.button(bx, btnTop + 76 + gap + 58 + gap, bw, 58, '图鉴', { size: 19 })) openCodex();
      if (UI.button(bx, btnTop + 76 + gap + (58 + gap) * 2, bw, 58, '存档', { size: 19, sub: '3 个存档位' })) {
        game.showSaves = true;
        game.saveDeleteArmed = -1;
        UI.sfx('click');
      }
      UI.text('v' + (MJF.VERSION || '0.1') + ' · ' + (MJF.VERSION_NAME || '') + ' · ' + (MJF.BUILD_DATE || ''), UI.W / 2, H - 40, { size: 13, color: P.dim2, align: 'center' });
      return;
    }

    if (UI.button(UI.W / 2 - 120, 470, 240, 58, '开始游戏', { primary: true, size: 22 })) {
      game.mode = 'select';
      UI.sfx('click');
    }
    if (UI.button(UI.W / 2 - 196, 542, 180, 40, '玩法说明', { size: 15 })) {
      setHelp(true);
    }
    // 标题界面也能直接进图鉴（反馈：主界面进不了图鉴）
    if (UI.button(UI.W / 2 + 16, 542, 180, 40, '图鉴', { size: 15 })) {
      openCodex();
    }
    // v1.25：多存档位 / 删除存档入口
    if (UI.button(UI.W / 2 - 120, 596, 240, 40, '存档', { size: 15, sub: '3 个存档位' })) {
      game.showSaves = true;
      game.saveDeleteArmed = -1;
      UI.sfx('click');
    }
    UI.text('v' + (MJF.VERSION || '0.1') + ' · ' + (MJF.VERSION_NAME || '首版可玩原型') + ' · ' + (MJF.BUILD_DATE || ''), UI.W / 2, 760, { size: 12, color: P.dim2, align: 'center' });
  }

  function drawSelect() {
    if (!UI.portrait) return withShift(drawSelectBody);
    /* v1.34：16:9 竖屏（如 1080×1920）可用高度只有约 1138 逻辑像素，
     * 选人页内容会顶到屏幕底边。这里估算内容高度，超出就整体上移。 */
    const rows = 3;
    const ch = 152;
    const gapY = 12;
    const gridTop = 150;
    const contentH = gridTop + rows * ch + (rows - 1) * gapY + 22 + 3 * 58 + 40 + 12 + 3 * 62 + 10 + 44;
    const over = Math.max(0, contentH - (UI.H - 10));
    if (!over) return drawSelectBody();
    const ctx = UI.ctx;
    ctx.save();
    ctx.translate(0, -Math.min(over, 120));
    const i = UI.input;
    const y = i.y;
    const py = i.pressY;
    i.y = y + Math.min(over, 120);
    if (i.pressY != null) i.pressY = py + Math.min(over, 120);
    drawSelectBody();
    i.y = y;
    i.pressY = py;
    ctx.restore();
  }

  function drawSelectBody() {
    // 按解锁状态过滤：未解锁的角色显示为锁定卡片
    const chars = Object.values(Content.CHARACTERS).map((c) => ({
      ...c,
      locked: MJF.Save ? !MJF.Save.isUnlocked('character', c.id) : false,
    }));
    UI.text('选择牌师', UI.W / 2, UI.portrait ? 60 : 76, { size: UI.portrait ? 44 : 32, color: P.gold, align: 'center', font: UI.FONT.deco, weight: 'bold' });
    UI.text('每位牌师提供不同的开局与被动，影响整局构筑路线', UI.W / 2, UI.portrait ? 104 : 112, { size: UI.portrait ? 16 : 13, color: P.dim, align: 'center' });

    // 3 列网格；竖屏改成 2 列 × 3 行
    const perRow = UI.portrait ? 2 : 3;
    const rows = Math.ceil(chars.length / perRow);
    const gapX = UI.portrait ? 14 : 16;
    const gapY = 12;
    const cw = UI.portrait ? Math.min(368, (UI.W - 48 - gapX) / perRow) : Math.min(300, (UI.W - 100 - (perRow - 1) * gapX) / perRow);
    const ch = UI.portrait ? 152 : 168;
    const gridTop = UI.portrait ? 150 : 136;
    const ctx = UI.ctx;

    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const x = (UI.W - (perRow * cw + (perRow - 1) * gapX)) / 2 + col * (cw + gapX);
      const y = gridTop + row * (ch + gapY);
      const locked = !!c.locked;
      const hovered = UI.hit(x, y, cw, ch) && !locked;
      const active = game.characterId === c.id && !locked;

      UI.panel(x, y, cw, ch, {
        r: 10,
        top: locked ? '#1c1814' : active ? '#3a2f21' : hovered ? '#31281e' : '#241d16',
        bottom: '#1a1510',
        border: locked ? '#332c24' : active ? P.gold : hovered ? P.line2 : '#3c3226',
        lw: active ? 2 : 1.3,
      });
      if (locked) {
        ctx.save();
        ctx.globalAlpha = 0.55;
      }

      // 左侧头像
      const avR = 24;
      const avX = x + 38;
      const avY = y + 38;
      ctx.save();
      ctx.beginPath();
      ctx.arc(avX, avY, avR, 0, Math.PI * 2);
      ctx.fillStyle = active ? 'rgba(216,171,78,0.16)' : 'rgba(255,255,255,0.05)';
      ctx.fill();
      ctx.strokeStyle = active ? P.gold : P.line2;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();
      if (MJF.Sprites && MJF.Sprites.drawIcon) {
        // v1.21b：图标按解锁顺序对应的视觉身份
        //   守门人=砖墙、观星者=星芒、雀匠兄弟=双条、破局者=残月、幸运儿=星
        const iconMap = { novice: 'tile', lucky: 'star', artisan: 'double', stargazer: 'spark', breaker: 'moon', gatekeeper: 'wall' };
        // 裁到头像圈里：任何图标都不许越出圆形边界（守门人的砖墙原来会冲出左边）
        ctx.save();
        ctx.beginPath();
        ctx.arc(avX, avY, avR - 1, 0, Math.PI * 2);
        ctx.clip();
        MJF.Sprites.drawIcon(ctx, iconMap[c.id] || 'tile', avX, avY, avR * 1.2, { color: active ? P.gold : P.ivory });
        ctx.restore();
      }

      // 右侧名字 + 称号
      const tx = x + 72;
      UI.text(c.name, tx, y + 26, { size: UI.portrait ? 23 : 18, color: locked ? P.dim2 : active ? P.gold : P.ivory, font: UI.FONT.deco, weight: 'bold' });
      UI.text(c.title, tx, y + 52, { size: UI.portrait ? 13.5 : 11, color: P.dim2 });

      // 描述（最多 3 行）
      const segs = (c.desc || '').replace(/。$/, '').split('。');
      const lines = [];
      for (const seg of segs) {
        if (!seg.trim()) continue;
        for (const l of UI.wrap(seg.trim(), cw - 24, UI.portrait ? 14 : 11.5)) lines.push(l);
      }
      if (locked) {
        const rule = (MJF.Save.UNLOCK_RULES || []).find((r) => r.kind === 'character' && r.value === c.id);
        UI.text('🔒 未解锁', x + 12, y + 78, { size: UI.portrait ? 15 : 12, color: P.dim2 });
        UI.text(rule ? rule.desc : '继续游玩以解锁', x + 12, y + 100, { size: UI.portrait ? 13.5 : 11.5, color: P.dim });
        if (rule && rule.progress) {
          UI.text('进度 ' + rule.progress(MJF.Save.load()), x + 12, y + 122, { size: UI.portrait ? 13 : 11, color: P.goldDim });
        }
      } else {
        const lh = UI.portrait ? 20 : 16;
        lines.slice(0, 4).forEach((l, li) => UI.text(l, x + 12, y + (UI.portrait ? 80 : 74) + li * lh, { size: UI.portrait ? 14 : 11.5, color: P.ivory }));
      }

      // v1.17：玩家要求选人界面去掉「起始金币」——所有牌师一致，
      // 初始资源统一在「玩法说明」里讲。

      if (locked) {
        ctx.restore();
      }
      if (hovered && UI.input.pressed) {
        game.characterId = c.id;
        UI.sfx('click');
      }
    }

    // 难度
    const diffs = Object.values(MJF.Content.DIFFICULTIES || {}).map((d) => ({
      ...d,
      locked: MJF.Save ? !MJF.Save.isUnlocked('difficulty', d.id) : false,
    }));
    const gridBottom = gridTop + rows * ch + (rows - 1) * gapY;
    const diffY = gridBottom + 22;
    const diffRowH = UI.portrait ? 52 : 42;
    const diffStep = UI.portrait ? 58 : 0;
    if (diffs.length) {
      UI.text('难度', UI.W / 2, diffY, { size: 12, color: P.dim, align: 'center' });
      if (UI.portrait) {
        const dw = Math.min(520, UI.W - 64);
        const dx0 = (UI.W - dw) / 2;
        for (let i = 0; i < diffs.length; i++) {
          const d = diffs[i];
          const dx = dx0;
          const dy = diffY + 12 + i * diffStep;
          const dLocked = !!d.locked;
          const active2 = (game.difficultyId || 'normal') === d.id && !dLocked;
          const hov2 = UI.hit(dx, dy, dw, diffRowH) && !dLocked;
          UI.panel(dx, dy, dw, diffRowH, {
            r: 8,
            top: active2 ? '#3f3320' : hov2 ? '#332a20' : '#241d16',
            bottom: '#191410',
            border: active2 ? P.gold : hov2 ? P.line2 : '#3c3226',
            lw: active2 ? 2 : 1.3,
          });
          UI.text((dLocked ? '🔒 ' : '') + d.name, dx + 20, dy + 20, { size: 20, color: active2 ? P.gold : dLocked ? P.dim2 : P.ivory, weight: 'bold' });
          UI.text(d.desc, dx + 20, dy + 44, { size: 13, color: P.dim, maxWidth: dw - 40 });
          if (hov2 && UI.input.pressed) {
            game.difficultyId = d.id;
            UI.sfx('click');
          }
        }
      } else {
        const dw = 168;
        const dgap = 14;
        const dtotal = diffs.length * dw + (diffs.length - 1) * dgap;
        const dx0 = (UI.W - dtotal) / 2;
        for (let i = 0; i < diffs.length; i++) {
          const d = diffs[i];
          const dx = dx0 + i * (dw + dgap);
          const dLocked = !!d.locked;
          const active2 = (game.difficultyId || 'normal') === d.id && !dLocked;
          const hov2 = UI.hit(dx, diffY + 12, dw, 42) && !dLocked;
          UI.panel(dx, diffY + 12, dw, 42, {
            r: 8,
            top: active2 ? '#3f3320' : hov2 ? '#332a20' : '#241d16',
            bottom: '#191410',
            border: active2 ? P.gold : hov2 ? P.line2 : '#3c3226',
            lw: active2 ? 2 : 1.3,
          });
          UI.text(d.name, dx + dw / 2, diffY + 26, { size: 15, color: active2 ? P.gold : P.ivory, align: 'center', weight: 'bold' });
          UI.text(d.desc, dx + dw / 2, diffY + 44, { size: 9.5, color: P.dim, align: 'center', maxWidth: dw - 10 });
          if (hov2 && UI.input.pressed) {
            game.difficultyId = d.id;
            UI.sfx('click');
          }
          if (dLocked) {
            UI.text('🔒', dx + dw - 8, diffY + 14, { size: 10, color: P.dim2, align: 'right' });
          }
        }
      }
    }

    // 无尽开关
    {
      const ew = 150;
      const ex = UI.W / 2 - ew / 2;
      const ey = UI.portrait ? diffY + 12 + diffs.length * diffStep + 10 : diffY + 62;
      const hov3 = UI.hit(ex, ey, ew, 20);
      const endlessLocked = MJF.Save ? !MJF.Save.isUnlocked('mode', 'endless') : false;
      const on = !!game.endlessMode && !endlessLocked;
      const endlessLocked2 = MJF.Save ? !MJF.Save.isUnlocked('mode', 'endless') : false;
      UI.text(endlessLocked2 ? '🔒 无尽模式（通关后解锁）' : (on ? '◉' : '○') + ' 无尽模式', ex + ew / 2, ey + 9, {
        size: UI.portrait ? 14.5 : 11.5,
        color: endlessLocked2 ? P.dim2 : on ? P.gold : hov3 ? P.ivory : P.dim,
        align: 'center',
      });
      if (hov3 && UI.input.pressed) {
        game.endlessMode = !on;
        UI.sfx('click');
      }
    }

    // 地图选择（v1.8：第二、三张由局外成长解锁）
    {
      const mapIds = (MJF.Content.MAP_ORDER || ['arena']).slice();
      const unlocked = MJF.Save && MJF.Save.unlockedMaps ? MJF.Save.unlockedMaps() : mapIds.slice(0, 1);
      const mapRowH = UI.portrait ? 56 : 46;
      const mapStep = UI.portrait ? 62 : 0;
      const mw = UI.portrait ? Math.min(520, UI.W - 64) : 176;
      const mgap = 12;
      const total = mapIds.length * mw + (mapIds.length - 1) * mgap;
      const mx0 = UI.portrait ? (UI.W - mw) / 2 : (UI.W - total) / 2;
      const my = UI.portrait ? diffY + 12 + diffs.length * diffStep + 40 : diffY + 92;
      UI.text('地图', UI.W / 2, my, { size: 12, color: P.dim, align: 'center' });
      for (let i = 0; i < mapIds.length; i++) {
        const id = mapIds[i];
        const m = MJF.Content.MAPS[id];
        if (!m) continue;
        const mxl = mx0 + (UI.portrait ? 0 : i * (mw + mgap));
        const mty = my + 12 + (UI.portrait ? i * mapStep : 0);
        const locked = unlocked.indexOf(id) < 0;
        const active = (game.mapId || 'arena') === id && !locked;
        const hov = UI.hit(mxl, mty, mw, mapRowH) && !locked;
        UI.panel(mxl, mty, mw, mapRowH, {
          r: 8,
          top: active ? '#3f3320' : hov ? '#332a20' : '#241d16',
          bottom: '#191410',
          border: active ? P.gold : hov ? P.line2 : '#3c3226',
          lw: active ? 2 : 1.3,
        });
        UI.text(locked ? '🔒 ' + m.name : m.name, UI.portrait ? mxl + 20 : mxl + mw / 2, mty + (UI.portrait ? 22 : 14), {
          size: UI.portrait ? 19 : 14, color: locked ? P.dim2 : active ? P.gold : P.ivory, align: UI.portrait ? 'left' : 'center', weight: 'bold',
        });
        UI.text(locked ? '尚未解锁' : m.paths.length + ' 条路径 · ' + m.desc, UI.portrait ? mxl + 20 : mxl + mw / 2, mty + (UI.portrait ? 46 : 32), {
          size: UI.portrait ? 12.5 : 9.5, color: P.dim2, align: UI.portrait ? 'left' : 'center', maxWidth: mw - 24,
        });
        if (hov && UI.input.pressed) {
          game.mapId = id;
          UI.sfx('click');
        }
      }
    }

    // v1.28：地图卡到底部是 diffY+150，原来 148 会压住一点；竖屏再多留些间距
    // 竖屏：按钮放到地图列表下面
    const startY = UI.portrait
      ? diffY + 12 + diffs.length * 58 + 40 + 12 + (MJF.Content.MAP_ORDER || []).length * 62 + 10
      : diffY + 164;
    if (UI.button(UI.W / 2 - 110, startY, 220, 44, '踏上防线', { primary: true, size: 19 })) {
      startRun(game.characterId);
    }
  }

  // 幸运儿：开局选花色（设计文档「开局选择一个花色」）
  function drawSuitPicker() {
    const run = game.run;
    const ctx = UI.ctx;
    const L = MJF.Renderer.L;
    const P = UI.P;
    const w = 420;
    const h = 220;
    const x = L.panelX + (L.panelW - w) / 2;
    const y = L.panelY + 120;

    // 半透明遮罩
    ctx.save();
    ctx.globalAlpha = 0.72;
    ctx.fillStyle = '#0d0a08';
    ctx.fillRect(0, 0, UI.W, UI.H);
    ctx.restore();

    UI.panel(x, y, w, h, { r: 12, top: '#2a2118', bottom: '#171310', border: P.gold, lw: 2 });
    UI.text('许愿', x + 20, y + 28, { size: 18, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    UI.text('选择一种花色，之后它的出现概率大幅提升', x + 20, y + 52, { size: 12, color: P.dim });
    UI.text('（其余低保真花色仍会出现，但频率明显更低）', x + 20, y + 70, { size: 11, color: P.dim2 });

    const suits = [
      { key: 'm', name: '万子', desc: '物理输出', color: '#c0392b' },
      { key: 'p', name: '筒子', desc: '防守生存', color: '#5b8cb8' },
      { key: 's', name: '条子', desc: '法术输出', color: '#3a8a4a' },
    ];
    const bw = 118;
    const gap = 12;
    const bx0 = x + (w - (suits.length * bw + (suits.length - 1) * gap)) / 2;
    for (let i = 0; i < suits.length; i++) {
      const sf = suits[i];
      const bx = bx0 + i * (bw + gap);
      const by = y + 96;
      const hov = UI.hit(bx, by, bw, 84);
      UI.panel(bx, by, bw, 84, {
        r: 9,
        top: hov ? '#3a2f21' : '#241d16',
        bottom: '#1a1510',
        border: hov ? P.gold : '#463a2c',
        lw: hov ? 2 : 1.3,
      });
      if (MJF.Sprites && MJF.Sprites.drawTile) {
        MJF.Sprites.drawTile(ctx, sf.key + '5', bx + bw / 2 - 18, by + 8, 36, 48, {});
      }
      UI.text(sf.name, bx + bw / 2, by + 68, { size: 13, color: hov ? P.gold : P.ivory, align: 'center', weight: 'bold' });
      if (hov && UI.input.pressed) {
        const r = run.setFocusSuit(sf.key);
        if (r.ok) {
          UI.sfx('select');
          UI.toast('许愿：' + sf.name + ' 出现概率提升', 'good');
        }
      }
    }
    UI.text('数字键 1 / 2 / 3 也可选择', x + 20, y + h - 14, { size: 11, color: P.dim2 });
  }

  function drawEvent() {
    const run = game.run;
    const ev = run.pendingEvent;
    if (!ev) return;
    const ctx = UI.ctx;
    const L = MJF.Renderer.L;
    const P = UI.P;
    const x0 = L.panelX;
    const y0 = L.panelY;
    const w = L.panelW;
    // 高度按内容算：标题区 + 描述行数 + 每个选项 86px + 底注
    const descLines0 = UI.wrap(ev.desc || '', w - 40, 13);
    const h = 108 + descLines0.length * 20 + 24 + ev.options.length * 86 + 44;

    UI.panel(x0, y0, w, h, { r: 12, top: '#2a2118', bottom: '#171310', border: '#8a6a26', lw: 2 });
    UI.text('遇到事件', x0 + 18, y0 + 24, { size: 13, color: P.goldDim });
    UI.text(ev.name, x0 + 18, y0 + 52, { size: 26, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    if (MJF.Sprites && MJF.Sprites.drawIcon) {
      MJF.Sprites.drawIcon(ctx, ev.icon || 'spark', x0 + w - 46, y0 + 46, 44, { color: P.gold });
    }
    // 引文
    UI.text(ev.quote || '', x0 + 18, y0 + 82, { size: 13, color: P.dim, font: UI.FONT.deco });
    const descLines = UI.wrap(ev.desc || '', w - 40, 13);
    descLines.forEach((ln, i) => UI.text(ln, x0 + 18, y0 + 108 + i * 20, { size: 13, color: P.ivory }));

    // 选项
    let oy = y0 + 108 + descLines.length * 20 + 24;
    const btnW = w - 40;
    const btnH = 74;
    for (let i = 0; i < ev.options.length; i++) {
      const opt = ev.options[i];
      const y = oy + i * (btnH + 12);
      const hovered = UI.hit(x0 + 20, y, btnW, btnH);
      UI.panel(x0 + 20, y, btnW, btnH, {
        r: 10,
        top: hovered ? '#3a2f21' : '#241d16',
        bottom: '#1a1510',
        border: hovered ? P.gold : '#463a2c',
        lw: hovered ? 2 : 1.3,
      });
      // 序号
      UI.text(String(i + 1), x0 + 42, y + btnH / 2, { size: 20, color: P.goldDim, align: 'center', weight: 'bold' });
      UI.text(opt.label, x0 + 66, y + 22, { size: 16, color: hovered ? P.gold : P.ivory, weight: 'bold', maxWidth: btnW - 130 });
      // 描述自动换行：长描述不再被截成省略号（反馈：神秘牌桌第一个选项显示不完整）
      const descMax = btnW - 130;
      const descLines = UI.wrap(opt.desc || '', descMax, 12);
      descLines.slice(0, 2).forEach((ln, li) => {
        UI.text(ln, x0 + 66, y + 44 + li * 15, { size: 12, color: P.dim, maxWidth: descMax });
      });
      if (opt.costText) {
        UI.text(opt.costText, x0 + w - 34, y + 22, { size: 13, color: P.crimson, align: 'right' });
      }
      if (hovered && UI.input.pressed) {
        const res = run.chooseEvent(i);
        if (res.ok) {
          UI.sfx('buy');
          if (res.msg) UI.toast(res.msg, 'good');
          game.mode = 'reward';
        } else {
          UI.sfx('error');
          UI.toast(res.reason, 'bad');
        }
      }
    }
    // 底部提示
    UI.text('数字键 1~' + ev.options.length + ' 也可选择', x0 + 20, y0 + h - 20, { size: 11, color: P.dim2 });
  }

  function drawReward() {
    const run = game.run;
    const rw = run.reward;
    if (!rw) return;
    const ctx = UI.ctx;
    const L = MJF.Renderer.L;
    const P = UI.P;
    /* v1.37：竖屏把结算面板挪到地图上方居中（原来贴在左上角） */
    const pm = UI.portrait && MJF.Renderer.portraitMetrics ? MJF.Renderer.portraitMetrics() : null;
    const w = pm ? Math.min(600, UI.W - 24) : L.panelW;
    const x0 = pm ? Math.round((UI.W - w) / 2) : L.panelX;
    // 内容高度估算：标题区 + 选牌卡 + 遗物行 + 手牌行 + 按钮
    /* v1.38：竖屏把结算面板放在**地图上方**，地图和场上部署都能看见。
     * 可用区域＝顶栏下沿 到 棋盘上沿，内容放不下就压缩卡片高度。 */
    const relicRows = rw.relics && rw.relics.length ? rw.relics.length * 44 + 8 : 0;
    const regionTop = pm ? pm.relicsY : L.panelY;
    const regionBottom = pm ? pm.boardY - 12 : UI.H - 8;
    const availH = regionBottom - regionTop;
    const cardH0 = pm ? Math.max(84, Math.min(104, availH - (86 + 16 + relicRows + 46 + 54))) : 116;
    const contentH = 86 + cardH0 + 16 + relicRows + 46 + 54;
    const h = pm ? Math.max(220, Math.min(contentH, availH)) : Math.min(L.panelH + L.handH - 24, UI.H - regionTop - 8);
    const y0 = pm ? regionTop : L.panelY;

    UI.panel(x0, y0, w, h, { r: 12, top: '#282019', bottom: '#171310', border: '#6b5942', lw: 1.8 });
    UI.text('第 ' + run.round + ' 回合 · 结算', x0 + 18, y0 + 26, { size: 20, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    const battle = game.battle;
    if (battle) {
      UI.text('击杀 ' + UI.num(battle.stats.killed) + ' · 漏怪 ' + UI.num(battle.stats.leaked) + ' · 用时 ' + Math.round(battle.time) + 's', x0 + w - 18, y0 + 26, {
        size: 12,
        color: battle.stats.leaked ? P.crimson : P.dim,
        align: 'right',
      });
    }
    // 金币
    if (MJF.Sprites && MJF.Sprites.drawIcon) MJF.Sprites.drawIcon(ctx, 'coin', x0 + 24, y0 + 52, 16);
    UI.text('+' + UI.num(rw.gold || 0) + ' 金  →  ' + UI.num(run.gold), x0 + 36, y0 + 52, { size: 14, color: P.gold, weight: 'bold' });
    // v1.24：万应符是自动获得的，在面板上留一行说明
    if (rw.autoRelic) {
      UI.text('万应符 +' + rw.autoRelic + '（自动获得，保护点上限 +' + rw.autoRelic + '）', x0 + 18, y0 + 70, {
        size: 12,
        color: P.jade,
      });
    }

    // ---- 选牌区 ----
    const multiPick = (rw.picksAllowed || 1) > 1;
    UI.text(
      multiPick
        ? '破局者·入局：本回合可多选 1 张（已选 ' + ((rw.stagedTiles && rw.stagedTiles.length) || 0) + ' / ' + rw.picksAllowed + '）'
        : '选一张牌加入手牌（可点其他张改选，确定后生效）',
      x0 + 18,
      y0 + 82,
      { size: 13, color: multiPick ? P.gold : P.ivory }
    );
    // v1.21：候选项可能到 5 张（破局者/明镜台等），卡片宽度按实际张数自适应，绝不超出面板
    const cardCount = Math.max(1, rw.tiles.length);
    const gap = 10;
    const maxW = w - 36;
    const cw = Math.max(58, Math.min(92, Math.floor((maxW - (cardCount - 1) * gap) / cardCount)));
    const ch = cardH0;
    const tileW = Math.max(40, Math.min(62, cw - 16));
    const tileH = Math.round((tileW * 82) / 62);
    const cardY = y0 + (pm ? 86 : 96);
    for (let i = 0; i < rw.tiles.length; i++) {
      const x = x0 + 18 + i * (cw + gap);
      const staged = (rw.stagedTiles && rw.stagedTiles.indexOf(i) >= 0) || rw.stagedTile === i;
      const committed = rw.pickedTile === i;
      const hovered = UI.hit(x, cardY, cw, ch);
      UI.panel(x, cardY, cw, ch, {
        r: 9,
        top: staged || committed ? '#3f3320' : hovered ? '#332a20' : '#241d16',
        bottom: '#191410',
        border: committed ? P.jade : staged ? P.gold : hovered ? P.line2 : '#3c3226',
        lw: staged || committed ? 2.4 : 1.4,
      });
      if (MJF.Sprites && MJF.Sprites.drawTile) {
        MJF.Sprites.drawTile(ctx, rw.tiles[i], x + (cw - tileW) / 2, cardY + (ch - 18 - tileH) / 2, tileW, tileH, {
          glow: staged ? '#f0cf8a' : null,
        });
      }
      const onBoard = run.countOnBoard(rw.tiles[i]);
      UI.text(MJF.Tiles.nameOf(MJF.Tiles.parseCode(rw.tiles[i])), x + cw / 2, cardY + ch - 10, {
        size: 12,
        color: onBoard > 0 ? P.jade : P.dim,
        align: 'center',
      });
      if (hovered && UI.input.pressed && rw.pickedTile < 0) {
        const sr = run.stageTile(i);
        if (sr && sr.ok === false && sr.reason) UI.toast(sr.reason, 'bad');
        else UI.sfx('select');
      }
    }
    // 手牌上限提示
    const handFull = run.hand.length >= run.handSize;
    UI.text('手牌 ' + run.hand.length + ' / ' + run.handSize, x0 + w - 18, y0 + 82, {
      size: 12,
      color: handFull ? P.crimson : P.dim,
      align: 'right',
    });

    // ---- 遗物区 ----
    let ry = cardY + ch + 16;
    if (rw.relics && rw.relics.length) {
      UI.text('选择一件遗物（可改选）', x0 + 18, ry, { size: 13, color: P.gold });
      ry += 12;
      for (let i = 0; i < rw.relics.length; i++) {
        const rel = MJF.Content.RELICS[rw.relics[i]];
        const y = ry + i * 44;
        const staged = rw.stagedRelic === i;
        const committed = rw.pickedRelic === i;
        const hovered = UI.hit(x0 + 18, y, w - 36, 40);
        UI.panel(x0 + 18, y, w - 36, 40, {
          r: 8,
          top: staged || committed ? '#3f3320' : hovered ? '#332a20' : '#241d16',
          bottom: '#191410',
          border: committed ? P.jade : staged ? P.gold : hovered ? P.line2 : '#3c3226',
          lw: staged || committed ? 2.2 : 1.3,
        });
        if (MJF.Sprites && MJF.Sprites.drawIcon) {
          MJF.Sprites.drawIcon(ctx, rel.icon || 'scroll', x0 + 42, y + 20, 26, { color: staged ? P.gold : P.ivory });
        }
        UI.text(rel.name, x0 + 64, y + 13, { size: 14, color: staged ? P.gold : P.ivory, weight: 'bold' });
        UI.text(rel.desc, x0 + 64, y + 29, { size: 10.5, color: P.dim, maxWidth: w - 120 });
        if (hovered && UI.input.pressed && rw.pickedRelic < 0) {
          run.stageRelic(i);
          UI.sfx('select');
        }
      }
      ry += rw.relics.length * 44 + 8;
    }

    // ---- 手牌一览（可卖）----
    UI.text('手牌（点牌卖出 +2 金）', x0 + 18, ry, { size: 12, color: P.dim });
    ry += 10;
    const tw = 34;
    const th = 46;
    let hx = x0 + 18;
    for (let i = 0; i < run.hand.length; i++) {
      if (hx + tw > x0 + w - 18) break;
      const t = run.hand[i];
      const hovered = UI.hit(hx, ry, tw, th);
      if (MJF.Sprites && MJF.Sprites.drawTile) {
        MJF.Sprites.drawTile(ctx, MJF.Tiles.codeOf(t), hx, ry, tw, th, { lift: hovered ? -3 : 0 });
      }
      if (hovered && UI.input.pressed) sellHandInReward(i);
      hx += tw + 3;
    }

    // ---- 确定按钮 ----
    const btnY = y0 + h - (pm ? 52 : 56);
    if (UI.button(x0 + w - 208, btnY, 190, 44, '确定并继续 ▸', { primary: true, size: 17, sub: UI.portrait ? '' : '(空格)' })) {
      confirmAndContinue();
    }
    if (rw.stagedTile >= 0 || rw.stagedRelic >= 0) {
      UI.text('已暂选，点「确定」生效', x0 + 18, btnY + 22, { size: 12, color: P.gold });
    } else {
      UI.text('可以不选直接继续', x0 + 18, btnY + 22, { size: 12, color: P.dim2 });
    }
  }
  function drawEndScreen(win) {
    const c = UI.ctx;
    c.save();
    c.fillStyle = win ? 'rgba(10,16,12,0.9)' : 'rgba(18,8,6,0.92)';
    c.fillRect(0, 0, UI.W, UI.H);
    c.restore();
    return drawEndScreenBody(win);
  }

  function drawEndScreenBody(win) {
    const ctx = UI.ctx;
    const pw = Math.min(720, UI.W - 24);
    const px = (UI.W - pw) / 2;
    UI.panel(px, 120, pw, 520, { r: 16, top: win ? '#232a20' : '#2a1d18', bottom: '#151110', border: win ? '#6b5942' : '#6e3a30', lw: 1.8 });
    const run = game.run;
    UI.text(win ? '防线告捷' : '防线失守', UI.W / 2, 200, {
      size: 62,
      color: win ? P.gold : P.crimson,
      align: 'center',
      font: UI.FONT.deco,
      weight: 'bold',
      shadow: win ? 'rgba(216,171,78,0.4)' : 'rgba(201,80,60,0.4)',
      shadowBlur: 30,
    });
    UI.text(win ? '你用一副好牌守住了阵地' : '保护点被攻破了……', UI.W / 2, 250, { size: 16, color: P.dim, align: 'center' });

    if (run) {
      const rows = [
        ['抵达回合', run.endless ? String(run.round) : run.round + ' / ' + run.totalRounds],
        ['保护点剩余', UI.num(run.protectHp) + ' / ' + UI.num(run.protectMaxHp)],
        ['累计击杀', UI.num(run.stats.killed)],
        ['累计漏怪', UI.num(run.stats.leaked)],
        // v1.22（玩家要求）：原来这行是「胡牌爆发 N 次」—— 爆发放伤害 v1.7 就删了，
        // 而且牌型在构筑阶段成型的局永远是 0 次，看起来像 bug。改成全程最高番数。
        ['最高番数', (run.stats.maxHan || 0) + ' 番'],
        ['获得遗物', UI.num(run.relics.length) + ' 件'],
      ];
      const bw = 420;
      const bx = UI.W / 2 - bw / 2;
      UI.panel(bx, 286, bw, 190, { r: 12, top: '#241d16', bottom: '#1a1510' });
      rows.forEach((row, i) => {
        UI.text(row[0], bx + 28, 318 + i * 26, { size: 14, color: P.dim });
        UI.text(String(row[1]), bx + bw - 28, 318 + i * 26, { size: 15, color: P.ivory, align: 'right', weight: 'bold' });
      });
    }
    if (UI.button(UI.W / 2 - 240, 550, 220, 54, '再来一局', { primary: true, size: 19 })) {
      game.mode = 'select';
      game.run = null;
      game.battle = null;
    }
    if (UI.button(UI.W / 2 + 20, 550, 220, 54, '返回标题', { size: 17 })) {
      game.mode = 'title';
      game.run = null;
      game.battle = null;
    }
  }

  function drawHelp() {
    const c = UI.ctx;
    c.save();
    c.fillStyle = 'rgba(6,5,4,0.93)';
    c.fillRect(0, 0, UI.W, UI.H);
    c.restore();
    return drawHelpBody();
  }

  function drawHelpBody() {
    const ctx = UI.ctx;
    const w = Math.min(900, UI.W - 24);
    // v1.17：段落从 5 段变 6 段（多了「开局资源」），内容会超出一屏，
    // 所以面板加高到 720 并加了滚轮滚动。v1.28：竖屏按可用高度收窄。
    const h = Math.min(720, UI.H - 40);
    const x = (UI.W - w) / 2;
    const y = (UI.H - h) / 2;
    UI.panel(x, y, w, h, { r: 14, top: '#282019', bottom: '#1a1510', border: P.line2, lw: 1.6 });
    UI.text('玩法说明', x + 36, y + 40, { size: 26, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    if (!UI.portrait) UI.text('ESC 关闭', x + w - 36, y + 40, { size: 12, color: P.dim2, align: 'right' });

    const sections = [
      {
        t: '① 开局资源',
        lines: [
          '初始金币 10 · 初始保护点生命 60 · 初始部署 10 席 · 初始手牌 8 张。',
          '开局不带任何遗物；遗物只从精英 / 首领回合的选牌与随机事件里获得，全库共 32 件。',
          '不同牌师只改变被动与打法方向，起始金币一律相同；详细被动见图鉴「牌师」页。',
        ],
      },
      {
        t: '② 构筑防线',
        lines: [
          '拖动下方手牌到 8 列 × 4 行的横向棋盘。棋盘上的牌会自动攻击向右推进的敌人。',
          '组合只在「紧挨着」的时候成立：把牌压到同款牌上合对子，再压一张成刻子，第四张压在刻子上成杠。',
          '三张连续同花色紧挨着会自动成顺子。不想合并就别挨着放 —— 隔开就永远不会自动合并。',
          '把牌压到另一张牌上会「替换」它（被换下的牌回到手牌）；拖到空格就单纯放过去。',
          '压在敌人路径上的单位获得生命与防御加成并可阻挡；场外单位获得攻击与射程加成。',
        ],
      },
      {
        t: '③ 胡牌与番型',
        lines: [
          '场上凑满 14 席、构成「四组面子 + 一组将牌」即胡牌（七对子、十三幺是特殊牌型）。',
          '胡牌后全部单位伤害乘以番数倍率，倍率持续整场，番数提升时会再次提示。',
          '共 65 种番型（以国标麻将为主，另含少量日麻番种），番数按国标番值换算成倍率 —— 越难做，番数越高。图鉴「番型」页可按番数或按类别查看。',
          '未胡牌时右侧面板会提示「离哪个番型最近」，可按提示调整构筑方向。',
        ],
      },
      {
        t: '④ 肉鸽循环',
        lines: [
          '每回合结束获得金币与一次选牌，精英与首领回合额外获得遗物。金币来自击杀掉落 + 回合保底。',
          '牌市可购买麻将牌，也可花金币刷新；遗物共 42 件（29 基础 + 12 局外解锁 + 1 通用），会改变构筑规则或强化特定牌型。',
          '回合之间可能遇到随机事件（共 13 种），同一局内不会重复出现同一种事件。',
          '共三幕 15 回合，第 5 / 10 回合与最终第 15 回合是首领战。保护点生命归零即失败。',
          '通关后可继续「无尽模式」，波次与敌人强度按二次曲线增长。',
        ],
      },
      {
        t: '⑤ 敌人与首领',
        lines: [
          '15 种敌人（10 普通 + 5 首领）各有克制方式：铁甲龟靠破甲、急行鼠靠减速、分裂兽靠范围伤害、贪食者靠优先击杀。',
          '5 个首领：洗牌妖（打乱目标）、断牌兽（封印组合）、照妖镜（反弹伤害）、十三面相（随牌型变抗性）、牌霸（召唤爪牙并叠盾）。',
          '漏怪扣血：普通 -1、精英 -5、小首领 -20、最终首领进保护点直接判负。',
        ],
      },
      {
        t: '⑥ 操作',
        lines: UI.portrait
          ? [
              '触摸：单指拖动放牌 / 移动场上的组合 · 拖回手牌栏收回',
              '长按场上的牌 = 拆一张或整张收回 · 双指上下滑 = 翻页',
              '点手牌选中后点「卖出」；右上角「菜单」里有图鉴与音量',
            ]
          : [
              '拖动手牌放到棋盘 · 拖动场上组合换位置 · 拖回手牌栏收回 · 右键组合中单张牌 = 只拆这一张',
              'D 卖出选中的手牌或场上组合 · 空格 开始/暂停 · 1/2/4/8 调整速度 · R 刷新牌市',
              '触摸：单指拖动放牌/移动 · 长按场上的牌 = 拆一张或收回 · 双指上下滑 = 翻页 · 选中的牌旁有「卖出」按钮',
              'H 玩法说明 · Esc 打开菜单（图鉴与音量都在菜单里）· Esc 也用于关闭弹窗',
            ],
      },
    ];
    // ---- 先量总高，再按滚动位置画（内容变多了，必须能滚）----
    const lineH = 19;
    const titleH = 23;
    const gapH = 8;
    const viewTop = y + 76;
    const viewBottom = y + h - 36;
    const viewH = viewBottom - viewTop;
    let totalH = 0;
    for (const s of sections) {
      totalH += titleH;
      for (const ln of s.lines) totalH += UI.wrap(ln, w - 92, 12.5).length * lineH;
      totalH += gapH;
    }
    const maxScroll = Math.max(0, totalH - viewH);
    game.helpScroll = Math.max(0, Math.min(maxScroll, game.helpScroll || 0));
    if (maxScroll > 0 && UI.input.wheel && UI.hit(x, viewTop, w, viewH)) {
      game.helpScroll = Math.max(0, Math.min(maxScroll, game.helpScroll + UI.input.wheel * 3));
    }
    const scrollY = game.helpScroll || 0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 8, viewTop - 14, w - 16, viewH + 14);
    ctx.clip();
    let yy = viewTop - scrollY;
    for (const s of sections) {
      UI.text(s.t, x + 36, yy, { size: 14.5, color: P.gold, weight: 'bold' });
      yy += titleH;
      for (const ln of s.lines) {
        const lines = UI.wrap(ln, w - 92, 12.5);
        for (const l of lines) {
          UI.text(l, x + 44, yy, { size: 12.5, color: P.ivory });
          yy += lineH;
        }
      }
      yy += gapH;
    }
    ctx.restore();
    if (maxScroll > 0) {
      // v1.17：原来画在右上角，和「ESC 关闭」叠在一起，改到底部左侧
      UI.text('滚轮查看（' + Math.round(scrollY) + ' / ' + Math.round(maxScroll) + '）', x + 36, y + h - 16, {
        size: 11, color: P.dim2,
      });
      // 右侧滚动条
      const barH = Math.max(30, (viewH / totalH) * viewH);
      const barY = viewTop + (viewH - barH) * (scrollY / maxScroll);
      UI.roundRect(ctx, x + w - 14, viewTop, 4, viewH, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fill();
      UI.roundRect(ctx, x + w - 14, barY, 4, barH, 2);
      ctx.fillStyle = 'rgba(216,171,78,0.55)';
      ctx.fill();
    }
    UI.text('雀阵前线 v' + (MJF.VERSION || '0.1') + ' · ' + (MJF.BUILD_DATE || ''), x + w - 36, y + h - 16, {
      size: 11,
      color: P.dim2,
      align: 'right',
    });
    // 打开帮助的那一帧不要立刻被同一次点击关掉
    if (UI.key('escape')) setHelp(false);
    else if (UI.input.pressed && UI.frameNo - (game.helpFrame || 0) > 1) setHelp(false);
  }

  /* ---------------- 主循环 ---------------- */
  let last = 0;
  function frame(now) {
    // 任何一帧出错都不能让整个循环停摆
    try {
      if (!last) last = now;
      let dt = (now - last) / 1000;
      last = now;
      if (dt > 0.08) dt = 0.08;
      if (!isFinite(dt) || dt <= 0) dt = 1 / 60;
      game.time += dt;

      UI.beginFrame();
      // 图鉴是模态：打开时不推进游戏逻辑、不处理游戏输入
      const codexOpen = game.showCodex && MJF.Codex;
      if (!codexOpen) update(dt);

      // 模态打开时先屏蔽底层界面的点击，避免「点图鉴点到下面的按钮」
      let savedPressed = false;
      let savedRight = false;
      if (codexOpen || game.showMenu) {
        savedPressed = UI.input.pressed;
        savedRight = UI.input.rightClick;
        UI.input.pressed = false;
        UI.input.rightClick = false;
      }

      if (game.mode === 'title') {
        MJF.Renderer.drawBackground();
        drawTitle();
      } else if (game.mode === 'select') {
        MJF.Renderer.drawBackground();
        drawSelect();
      } else {
        // 图鉴打开时也照常绘制底层场景，但冻结
        MJF.Renderer.draw(game, codexOpen ? 0 : dt);
        if (game.mode === 'event') drawEvent();
        else if (game.mode === 'reward') drawReward();
        else if (game.mode === 'over') drawEndScreen(false);
        else if (game.mode === 'victory') drawEndScreen(true);
        if (!codexOpen) handleInput();
      }
      // 幸运儿花色选择（覆盖在其他界面之上）
      if (game.mode === 'prep' && game.run && game.run.needsSuitChoice && game.run.needsSuitChoice()) {
        drawSuitPicker();
      }
      if (game.showHelp) drawHelp();
      if (codexOpen || game.showMenu) {
        UI.input.pressed = savedPressed;
        UI.input.rightClick = savedRight;
        if (game.showHelp) {
          UI.input.pressed = false;
          UI.input.rightClick = false;
        }
      }
      if (game.showMenu) drawMenu();
      if (codexOpen) {
        const codexAction = MJF.Codex.draw(game);
        // 模态：Esc / 点关闭按钮 / 点面板外都能退出
        if (UI.key('escape') || codexAction === 'close') openCodex();
      }
      // 模态打开时吞掉本帧剩余输入，避免穿透到游戏
      if (codexOpen || game.showMenu) {
        UI.input.pressed = false;
        UI.input.released = false;
        UI.input.rightClick = false;
        UI.input.keyPressed = {};
      }
      // 模态界面（图鉴 / 帮助 / 事件 / 结算）不画 toast，避免遮挡内容
      if (!codexOpen && !game.showHelp && !game.showMenu && game.mode !== 'reward' && game.mode !== 'event') UI.drawToasts(dt);
      drawErrorBanner();
      UI.endFrame();
    } catch (e) {
      reportError(e);
      try {
        UI.endFrame();
      } catch (e2) {
        /* ignore */
      }
    }
    requestAnimationFrame(frame);
  }

  /* ---------------- 错误兜底 ---------------- */
  function reportError(e, kind) {
    const msg = (kind || 'error') + ': ' + (e && e.message ? e.message : String(e));
    MJF.__lastError = msg;
    if (window.console) console.error(msg, e);
  }
  window.addEventListener('error', (e) => reportError(e.error || e, 'error'));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'promise'));

  function drawErrorBanner() {
    const err = MJF.__lastError;
    if (!err) return;
    const ctx = UI.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(120,24,16,0.92)';
    ctx.fillRect(0, UI.H - 34, UI.W, 34);
    ctx.restore();
    UI.text('运行出错（游戏会继续运行）：' + err, 12, UI.H - 17, { size: 13, color: '#ffd9cf', maxWidth: UI.W - 120 });
    if (UI.button(UI.W - 96, UI.H - 30, 84, 24, '清除', { size: 12 })) MJF.__lastError = null;
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    const canvas = document.getElementById('game');
    const bootEl = document.getElementById('boot');
    if (bootEl) bootEl.style.display = 'none';
    UI.setup(canvas);
    MJF.Renderer.drawBackground();
    requestAnimationFrame(frame);
  }

  MJF.Game = game;
  // 调试/自动化测试入口
  MJF.Debug = {
    game,
    startRun,
    startBattle,
    autoArrange,
    onBattleEnd,
    continueAfterReward: confirmAndContinue,
    forceMode: (m) => {
      game.mode = m;
    },
    fastBattle: (seconds) => {
      if (!game.battle) return null;
      let t = 0;
      while ((game.battle.state === 'countdown' || game.battle.state === 'running') && t < (seconds || 200)) {
        game.battle.tick(0.05);
        t += 0.05;
      }
      return game.battle.result;
    },
    // 直接摆一套牌（用于截图/测试）
    loadBoard: (spec) => {
      const run = game.run;
      if (!run) return null;
      run.units = [];
      for (let r = 0; r < Content.ROWS; r++) for (let c = 0; c < Content.COLS; c++) run.grid[r][c] = null;
      for (const item of spec) {
        const tiles = item.tiles.map((code) => MJF.Tiles.makeByCode(code));
        const kind = MJF.Combos.classify(tiles) || 'single';
        const n = MJF.Combos.KINDS[kind].cells;
        const cells = [];
        for (let i = 0; i < n; i++) cells.push({ r: item.r, c: item.c + i });
        const u = run.makeUnit(tiles, kind, cells);
        run.addUnit(u);
      }
      game.selectedUnit = null;
      return run.yakuState();
    },
    addRelics: (ids) => {
      if (!game.run) return;
      for (const id of ids) game.run.relics.push(id);
    },
    setRound: (n) => {
      if (!game.run) return;
      game.run.round = n;
      game.run.growthForRound();
      game.run.openShop();
    },
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof globalThis !== 'undefined' ? globalThis : this);
