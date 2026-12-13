/* 雀阵前线 - 单局流程：棋盘 / 手牌 / 商店 / 奖励 / 回合 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const T = MJF.Tiles;
  const C = MJF.Combos;
  const Y = MJF.Yaku;
  const Content = MJF.Content;
  const G = Content.GROWTH;
  const ROWS = Content.ROWS;
  const COLS = Content.COLS;

  let unitSeq = 1;

  /* v1.26：算作「对子/刻子为主」的番型（局外解锁「雀匠兄弟」用） */
  const PAIR_TRIP_KEYS = ['duiduihu', 'sanshokuDoukou', 'sanlianke', 'silianke', 'sananke', 'sianke', 'qiduizi', 'shuangtongke'];

  function cloneTile(t) {
    return { id: t.id, s: t.s, n: t.n };
  }

  class Run {
    constructor(opts) {
      opts = opts || {};
      this.seed = opts.seed || (Date.now() & 0x7fffffff);
      this.rng = new MJF.Rng(this.seed);
      this.character = Content.CHARACTERS[opts.characterId] || Content.CHARACTERS.novice;
      this.difficulty = Content.DIFFICULTIES[opts.difficultyId] || Content.DIFFICULTIES.normal;
      // 地图（v1.8）：未指定或未解锁时回落第一张
      this.mapId = Content.MAPS[opts.mapId] ? opts.mapId : 'arena';
      this.round = 1;
      this.phase = 'prep';
      this.gold = Math.max(0, (this.character.startGold || G.startGold) + (this.difficulty.startGold || 0));
      this.deploySlots = G.startSlots;
      this.handSize = G.startHand;
      this.units = [];
      this.hand = [];
      this.relics = [];
      this.shop = null;
      this.reward = null;
      this.log = [];
      this.winStreak = 0;
      this.kanStacks = 0;
      this.stats = {
        killed: 0, leaked: 0, huBursts: 0, maxHan: 0, rounds: 0, totalGold: 0,
        // v1.26：给局外成长用的单局统计
        goldSpent: 0,
        control: 0,
        pairTripHu: false,
      };
      this.grid = [];
      for (let r = 0; r < ROWS; r++) this.grid.push(new Array(COLS).fill(null));
      // v1.22：事件给的固定保护点上限（不受难度倍率影响，单独记）
      this.protectExtra = 0;
      this.protectMaxHp = this._computeProtectMax();
      this.protectHp = this.protectMaxHp;
      this.endless = !!opts.endless;
      // 无尽模式没有上限：用整型安全上限而不是 9999（反馈：别显示假的 9999）
      this.totalRounds = this.endless ? 0x7ffffff0 : Content.ROUNDS.length;
      this.computeDualCells();
      this.dealStartingTiles();
      this.growthForRound();
      this.openShop();
      // v1.21（玩家反馈「观星是提前预知接下来会发什么牌」）：
      // 预告必须在「构筑阶段」就能看到才有意义 —— 原来在 beginBattle 才 roll，
      // 而那时候右侧面板已经换成战况，玩家根本看不到。
      this.prepareNextReward();
    }

    /* ---------- 保护点上限 ----------
     * v1.22（修复）：原来只在构造时算一次，而遗物全是局内获得的，
     * 于是「铁饭镇：保护点生命 +20」从来没生效过。
     * 现在拆成「基础 + 事件固定加成」两部分，拿到遗物时调 refreshProtectMax() 重算。 */
    _computeProtectMax() {
      const mods = this.relicModsObj();
      const relicProtect = mods.protectHp || 0;
      return (
        Math.round(
          (G.protectHp + ((this.character.passive || {}).bonusProtectHp || 0) + relicProtect) *
            (this.difficulty.protectHpMul || 1)
        ) +
        (this.protectExtra || 0) +
        // v1.23：通用遗物「万应符」是固定 +1，不吃难度倍率
        (mods.protectFlat || 0)
      );
    }

    refreshProtectMax() {
      const before = this.protectMaxHp || 0;
      this.protectMaxHp = this._computeProtectMax();
      const delta = this.protectMaxHp - before;
      if (delta > 0) this.protectHp = Math.min(this.protectMaxHp, (this.protectHp || 0) + delta);
      else if (this.protectHp > this.protectMaxHp) this.protectHp = this.protectMaxHp;
      return delta;
    }

    // 统一的遗物入口：加遗物 → 重算手牌上限/保护点上限
    // v1.23：通用遗物「万应符」可以重复获得，其他遗物不能
    addRelic(id) {
      if (!id) return false;
      const isUniversal = id === Content.UNIVERSAL_RELIC;
      if (!isUniversal && this.relics.indexOf(id) >= 0) return false;
      this.relics.push(id);
      this.growthForRound();
      this.refreshProtectMax();
      return true;
    }

    // 通用遗物只在其他遗物全部到手之后才可能出现
    universalRelicReady() {
      return this.relicPool().every((id) => this.relics.indexOf(id) >= 0);
    }

    /* 本局还能抽到的遗物：
     * 先抽没拿过的；全拿完了才给通用遗物（可重复）。 */
    relicChoices(n) {
      const avail = this.relicPool().filter((id) => this.relics.indexOf(id) < 0);
      if (avail.length) return avail.slice(0, n || avail.length);
      if (this.universalRelicReady()) return [Content.UNIVERSAL_RELIC];
      return [];
    }

    // 计算「能同时覆盖两条路径」的格子（供 UI 提示）
    computeDualCells() {
      const paths = (this.map && this.map.paths) || [];
      if (paths.length < 2) {
        this._dualCells = [];
        return;
      }
      const cells = [];
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          let coverAll = true;
          for (const p of paths) {
            let minD = Infinity;
            for (const [pr, pc] of p) {
              const d = Math.sqrt(Math.pow(pr + 0.5 - (r + 0.5), 2) + Math.pow(pc + 0.5 - (c + 0.5), 2));
              if (d < minD) minD = d;
            }
            if (minD > 1.6) {
              coverAll = false;
              break;
            }
          }
          if (coverAll) cells.push([r, c]);
        }
      }
      this._dualCells = cells;
    }

    /* ---------------- 开局发牌 ---------------- */
    dealStartingTiles() {
      const pool = [];
      for (const code of T.ALL_NUMBER_CODES) pool.push(code);
      for (const code of T.ALL_HONOR_CODES) pool.push(code);
      this.rng.shuffle(pool);
      const bonusHand = this.relicModsObj().startHand || 0;
      const picked = pool.slice(0, 8 + bonusHand);
      // 保证至少有一对，教学更顺
      const pairCode = this.rng.pick(picked);
      picked[0] = pairCode;
      picked[1] = pairCode;
      // 保证至少有一张字牌
      if (!picked.some((c) => c[0] === 'z')) picked[2] = this.rng.pick(T.ALL_HONOR_CODES);
      for (const code of picked) this.hand.push(T.makeByCode(code));
      this.handTrailing();
    }

    /* ---------------- 回合成长 ---------------- */
    growthForRound() {
      const r = this.round;
      let slots = G.startSlots;
      for (const g of G.slotGainRounds) if (r >= g) slots++;
      // 14 席是硬上限，不可通过任何方式突破
      this.deploySlots = Math.min(G.maxSlots, slots);
      let hand = G.startHand;
      for (const g of G.handGainRounds) if (r >= g) hand++;
      this.handSize = hand + this._handBonus();
      this.maxSlotReached = this.deploySlots >= G.maxSlots;
    }

    _handBonus() {
      let n = 0;
      for (const id of this.relics) {
        const rel = Content.RELICS[id];
        if (rel && rel.mods && rel.mods.handSize) n += rel.mods.handSize;
      }
      return n;
    }

    get roundDef() {
      // 无尽模式必须走 endlessRound()，不能直接索引主线表。
      // 之前这里写成 ROUNDS[min(round-1, 14)]，导致无尽第 40 回合仍在使用
      // 主线第 15 回合的波次与 hpMul —— 无尽曲线从来没真正生效过。
      if (Content.roundDef) return Content.roundDef(this.round);
      return Content.ROUNDS[Math.min(this.round - 1, Content.ROUNDS.length - 1)];
    }

    get act() {
      return this.roundDef.act;
    }

    get map() {
      return Content.mapForAct(this.act, this.mapId);
    }

    /* ---------------- 牌池与拥有数 ---------------- */
    ownedCount(code) {
      let n = 0;
      for (const t of this.hand) if (T.codeOf(t) === code) n++;
      for (const u of this.units) for (const t of u.tiles) if (T.codeOf(t) === code) n++;
      return n;
    }

    /* ---------------- 4 张硬上限闸门（v1.12） ----------------
     * 设计文档：牌池是 136 张，每种牌只有 4 张。
     * 之前只有 drawCode() 抽牌时检查 ownedCount < 4，而「买 / 领奖 /
     * 事件送牌 / 杠补牌」都直接 hand.push(makeByCode(...))，绕过了检查
     * ——玩家能凑出 5 张、13 张同款，胡牌判定也就跟着给出离谱结果。
     *
     * 现在所有「往手牌里加一张」都走 grantTile()：
     *   · 满 4 张就拒绝（花牌是癞子，不在 136 张牌池里，豁免）；
     *   · 调用方据此决定「跳过这张 / 换一张 / 报错」。
     * 检查同时看手牌与棋盘，所以把牌拖回手牌也算进去。 */
    canGrant(code) {
      if (!code) return false;
      if (code[0] === 'f') return true; // 花牌癞子：牌池外，不限张数
      return this.ownedCount(code) < 4;
    }

    grantTile(code, opts) {
      opts = opts || {};
      if (!this.canGrant(code)) {
        return { ok: false, reason: '这种牌已经有 4 张了' };
      }
      if (opts.respectHandSize && this.hand.length >= this.handSize) {
        return { ok: false, reason: '手牌已满' };
      }
      const t = T.makeByCode(code);
      this.hand.push(t);
      if (opts.sort !== false) this.handTrailing();
      return { ok: true, tile: t };
    }

    // 从一批候选码里挑出还能拿的（事件送牌用），拿不到就返回 null
    pickGrantable(codes) {
      const okList = codes.filter((c) => this.canGrant(c));
      if (!okList.length) return null;
      return this.rng.pick(okList);
    }

    // 幸运儿：不再「开局锁定一个花色」，改为每次抽牌时看场上哪种花色最多
    // （字牌也算一种花色）—— 玩家反馈静默许愿的体验更好。
    needsSuitChoice() {
      return false;
    }

    setFocusSuit(suit) {
      if (['m', 'p', 's', 'z'].indexOf(suit) < 0) return { ok: false, reason: '无效花色' };
      this.chosenSuit = suit;
      return { ok: true, suit };
    }

    boardSuitCounts() {
      const c = { m: 0, p: 0, s: 0, z: 0 };
      for (const u of this.units) for (const t of u.tiles) c[t.s] = (c[t.s] || 0) + 1;
      return c;
    }

    // 场上占比最高的花色（含字牌）；没有牌时返回 null
    dominantSuit() {
      const counts = this.boardSuitCounts();
      let best = null;
      let n = 0;
      for (const s of ['m', 'p', 's', 'z']) {
        if (counts[s] > n) {
          n = counts[s];
          best = s;
        }
      }
      // 手牌也作为参考，避免开局完全随机
      if (!best) {
        const inHand = { m: 0, p: 0, s: 0, z: 0 };
        for (const t of this.hand) inHand[t.s] = (inHand[t.s] || 0) + 1;
        for (const s of ['m', 'p', 's', 'z']) {
          if (inHand[s] > n) {
            n = inHand[s];
            best = s;
          }
        }
      }
      return { suit: best, count: n };
    }

    drawCode(extraWeightFn) {
      const counts = this.boardSuitCounts();
      const dom = this.dominantSuit();
      let focusSuit = dom ? dom.suit : null;
      if (this.chosenSuit) focusSuit = this.chosenSuit;
      const p = this.character.passive || {};
      const wantFocus = !!p.focusSuit;
      const wantEcho = !!p.echoTiles;
      // v1.21：玩家反馈「幸运儿的概率提升太大，很容易胡出高番牌型」，
      // 权重从固定的 ×3.2 收到 ×2.0（字牌 ×1.8），并由牌师的 passive 控制。
      const focusW = p.focusWeight || 2.0;
      const focusHonorW = p.focusHonorWeight || 1.8;
      const options = [];
      for (const code of T.ALL_NUMBER_CODES) {
        if (this.ownedCount(code) >= 4) continue;
        const parsed = T.parseCode(code);
        let w = 10;
        // 靠近场上已有的牌（补齐对子/顺子）
        const onBoard = this.countOnBoard(code);
        if (onBoard === 1) w += 9;
        if (onBoard === 2) w += 14;
        if (onBoard === 3) w += 8;
        // 手牌里也有同款
        const inHand = this.countInHand(code);
        if (inHand >= 1) w += 6;
        if (wantEcho && onBoard > 0) w += 8;
        // 顺子潜力
        w += this.runPotential(parsed) * 5;
        if (extraWeightFn) w = extraWeightFn(code, parsed, w) || w;
        // 幸运儿许愿：放在所有加法之后，确保倍率不被稀释
        // （设计文档「出现概率大幅提升」）
        if (wantFocus && focusSuit && parsed.s === focusSuit) w *= focusW;
        options.push({ code, w });
      }
      for (const code of T.ALL_HONOR_CODES) {
        if (this.ownedCount(code) >= 4) continue;
        let w = 9;
        const onBoard = this.countOnBoard(code);
        if (onBoard === 1) w += 8;
        if (onBoard === 2) w += 12;
        if (wantEcho && onBoard > 0) w += 8;
        // 幸运儿：字牌也是一种花色
        if (wantFocus && focusSuit === 'z') w *= focusHonorW;
        options.push({ code, w });
      }
      if (!options.length) return 'm1';
      return this.rng.weighted(options).code;
    }

    countOnBoard(code) {
      let n = 0;
      for (const u of this.units) for (const t of u.tiles) if (T.codeOf(t) === code) n++;
      return n;
    }
    countInHand(code) {
      let n = 0;
      for (const t of this.hand) if (T.codeOf(t) === code) n++;
      return n;
    }
    runPotential(parsed) {
      let n = 0;
      const codes = [];
      for (const u of this.units) for (const t of u.tiles) codes.push(t);
      for (const t of this.hand) codes.push(t);
      for (const t of codes) {
        if (t.s !== parsed.s || t.s === 'z') continue;
        const d = Math.abs(t.n - parsed.n);
        if (d === 1) n += 1;
        if (d === 2) n += 0.5;
      }
      return Math.min(3, n);
    }

    /* ============================================================
     * 棋盘操作（v1.7 按玩家反馈重写合并逻辑）
     * ------------------------------------------------------------
     * 老逻辑的三个实测问题：
     *   1. 判定范围 ±4 格 —— 隔两格的同款也会被强行合并；
     *   2. 合并时把原来那张牌搬了位置（向右靠）；
     *   3. 拖一张牌去「替换」某张牌之后，不会重新检测新形成的组合。
     *
     * 新规则：
     *   · 只有「紧挨着」的牌才会合并（相邻格，或直接压在组合上）；
     *   · 合并只占用「参与牌原有的格子 + 落点格」，缺的格子只从紧邻空位补，
     *     绝不把已有的牌搬到别处；唯一例外是顺子 —— 三张牌的格子不变，
     *     牌面按点数升序重排；
     *   · 杠只能「把第 4 张直接放在刻子上」形成；放在刻子旁边只算普通放置；
     *   · 任何一次放置 / 移动 / 替换之后都重新扫一遍全场（mergeScan），
     *     把新形成的相邻组合直接合体。
     * ============================================================ */
    unitAt(r, c) {
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
      return this.grid[r][c];
    }

    usedSlots() {
      let n = 0;
      for (const u of this.units) n += C.KINDS[u.kind].slots;
      return n;
    }

    makeUnit(tiles, kind, cells) {
      // 关键：cells 与 tiles 必须一一对应，且顺子按数字升序排列。
      const base = C.makeUnit(tiles, kind);
      const sortedCells = cells.slice().sort((a, b) => (a.r - b.r) || (a.c - b.c));
      const sortedTiles = C.sortTiles(tiles);
      const unit = Object.assign({}, base, {
        id: 'U' + unitSeq++,
        cells: sortedCells,
        tiles: sortedTiles,
      });
      return unit;
    }

    addUnit(unit) {
      this.units.push(unit);
      for (const cell of unit.cells) this.grid[cell.r][cell.c] = unit;
    }

    removeUnit(unit) {
      const i = this.units.indexOf(unit);
      if (i >= 0) this.units.splice(i, 1);
      for (const cell of unit.cells) {
        if (this.grid[cell.r][cell.c] === unit) this.grid[cell.r][cell.c] = null;
      }
    }

    /* ---------- 快照：预览与失败回滚共用同一套状态 ---------- */
    _snapshot() {
      return {
        units: this.units.slice(),
        grid: this.grid.map((row) => row.slice()),
        cells: this.units.map((u) => ({ u, cells: u.cells })),
      };
    }
    _restore(snap) {
      this.units = snap.units;
      this.grid = snap.grid;
      for (const it of snap.cells) it.u.cells = it.cells;
    }

    /* ---------- 就地合并扫描 ----------
     * 把棋盘上「紧挨着」的同款牌 / 连号牌合并成组合。
     * 只会动参与合并的那几张牌，不会把远处的牌搬过来。 */
    mergeScan() {
      const merged = [];
      let guard = 0;
      while (guard++ < 8) {
        const hit = this._findInPlaceMerge();
        if (!hit) break;
        for (const u of hit.units) this.removeUnit(u);
        const nu = this.makeUnit(hit.tiles, hit.kind, hit.cells);
        this.addUnit(nu);
        merged.push(nu);
      }
      return merged;
    }

    _findInPlaceMerge() {
      for (let r = 0; r < ROWS; r++) {
        // 先试 3 格（顺子 / 刻子），再试 2 格（对子），牌型越大越优先
        for (let c = 0; c + 2 < COLS; c++) {
          const hit = this._windowMerge(r, c, 3);
          if (hit) return hit;
        }
        for (let c = 0; c + 1 < COLS; c++) {
          const hit = this._windowMerge(r, c, 2);
          if (hit) return hit;
        }
      }
      return null;
    }

    _windowMerge(r, start, width) {
      const involved = [];
      const tiles = [];
      for (let i = 0; i < width; i++) {
        const u = this.unitAt(r, start + i);
        if (!u) return null;
        // 单位必须完全落在窗口内，否则等于在拆别人的组合
        for (const cell of u.cells) {
          if (cell.r !== r || cell.c < start || cell.c >= start + width) return null;
        }
        if (involved.indexOf(u) < 0) {
          involved.push(u);
          for (const t of u.tiles) tiles.push(t);
        }
      }
      if (involved.length < 2) return null;
      const kind = C.classify(tiles);
      if (!kind) return null;
      if (kind === 'quad') return null; // 杠只能由「第 4 张放在刻子上」形成
      const need = C.KINDS[kind];
      if (need.cells !== width || need.tiles !== tiles.length) return null;
      const cells = [];
      for (let i = 0; i < width; i++) cells.push({ r, c: start + i });
      return { units: involved, tiles, kind, cells };
    }

    /* ---------- 连续空窗 ---------- */
    _freeWindow(r, c, len) {
      if (r < 0 || r >= ROWS) return null;
      if (c < 0 || c + len > COLS) return null;
      for (let i = 0; i < len; i++) if (this.unitAt(r, c + i)) return null;
      const cells = [];
      for (let i = 0; i < len; i++) cells.push({ r, c: c + i });
      return cells;
    }

    /* ---------- 为一次合并安排格子 ----------
     * 必须包含落点格，必须覆盖所有参与单位的格子；
     * 缺的格子只能从紧邻的空位补，绝不搬走别人的牌。 */
    _planWindow(r, c, involved, kind) {
      const span = C.KINDS[kind].cells;
      let lo = c;
      let hi = c;
      const mine = {};
      for (const u of involved) {
        for (const cell of u.cells) {
          if (cell.r !== r) return null;
          if (cell.c < lo) lo = cell.c;
          if (cell.c > hi) hi = cell.c;
          mine[cell.c] = true;
        }
      }
      if (hi - lo + 1 > span) return null;
      let guard = 0;
      while (hi - lo + 1 < span && guard++ < 4) {
        const rightFree = hi + 1 < COLS && (mine[hi + 1] || !this.unitAt(r, hi + 1));
        const leftFree = lo - 1 >= 0 && (mine[lo - 1] || !this.unitAt(r, lo - 1));
        if (rightFree) hi++;
        else if (leftFree) lo--;
        else return null;
      }
      if (hi - lo + 1 !== span) return null;
      for (let cc = lo; cc <= hi; cc++) {
        const u = this.unitAt(r, cc);
        if (u && involved.indexOf(u) < 0) return null;
      }
      if (c < lo || c > hi) return null;
      const cells = [];
      for (let cc = lo; cc <= hi; cc++) cells.push({ r, c: cc });
      return cells;
    }

    /* ---------- 统一落子 ----------
     * tiles: 要放上去的牌（手牌单张 / 场上被拖动的整组）
     * opts.srcUnit: 正在移动的场上单位（会先离开棋盘）
     * opts.cellLen / opts.kind: 多格组合的格子数与类型
     * 返回 { ok, action, kind, cells, tiles, unit, replaced, kan } */
    _execDrop(tiles, r, c, opts) {
      opts = opts || {};
      const src = opts.srcUnit || null;
      const len = tiles.length;
      if (!tiles.length) return { ok: false, reason: '没有牌' };
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return { ok: false, reason: '超出棋盘' };

      const kindHint = opts.kind || (len === 1 ? 'single' : C.classify(tiles) || 'single');
      const cellLen = opts.cellLen != null ? opts.cellLen : C.KINDS[kindHint].cells;

      if (src && this.units.indexOf(src) >= 0) this.removeUnit(src);
      const target = this.unitAt(r, c);
      const code = T.codeOf(tiles[0]);

      // ① 杠：第 4 张直接压在刻子上（刻子占 3 格，第 4 张被吸收）
      if (len === 1 && target && target.kind === 'triplet' && T.codeOf(target.tiles[0]) === code) {
        const cells = target.cells.slice();
        const allTiles = target.tiles.concat(tiles);
        this.removeUnit(target);
        const nu = this.makeUnit(allTiles, 'quad', cells);
        this.addUnit(nu);
        return { ok: true, action: 'merge', kan: true, kind: 'quad', cells: nu.cells, tiles: nu.tiles, unit: nu };
      }

      // ② 同款升级（单→对、对→刻）：压在组合上，用它的格子 + 紧邻空格
      if (len === 1 && target && T.codeOf(target.tiles[0]) === code) {
        const upMap = { single: 'pair', pair: 'triplet' };
        const nk = upMap[target.kind];
        if (nk) {
          const cells = this._planWindow(r, c, [target], nk);
          if (cells) {
            const allTiles = target.tiles.concat(tiles);
            if (C.classify(allTiles) === nk) {
              this.removeUnit(target);
              const nu = this.makeUnit(allTiles, nk, cells);
              this.addUnit(nu);
              return { ok: true, action: 'merge', kind: nk, cells: nu.cells, tiles: nu.tiles, unit: nu };
            }
          }
        }
      }

      // ③ 替换：单牌放到另一张不同款的单牌上 → 新牌留下，原牌回手牌
      //    v1.23：如果是**场上两张单牌之间**拖动，改成交换位置（玩家反馈：不该把被压的牌打回手牌）
      if (len === 1 && target && target.kind === 'single' && T.codeOf(target.tiles[0]) !== code) {
        if (src && src.kind === 'single' && src.cells.length === 1) {
          const aCell = { r: src.cells[0].r, c: src.cells[0].c };
          const bCell = { r: target.cells[0].r, c: target.cells[0].c };
          this.removeUnit(target);
          src.cells = [bCell];
          target.cells = [aCell];
          this.addUnit(target);
          this.addUnit(src);
          this.mergeScan();
          const finalSwapped = this._unitCovering(bCell.r, bCell.c) || src;
          return {
            ok: true,
            action: 'swap',
            swapped: true,
            kind: finalSwapped.kind,
            cells: finalSwapped.cells.slice(),
            tiles: finalSwapped.tiles.slice(),
            unit: finalSwapped,
            replaced: null,
          };
        }
        const cell = target.cells[0];
        const replaced = target.tiles[0];
        this.removeUnit(target);
        const nu = this.makeUnit([tiles[0]], 'single', [cell]);
        this.addUnit(nu);
        this.mergeScan();
        const finalU = this._unitCovering(cell.r, cell.c) || nu;
        return {
          ok: true, action: 'swap', kind: finalU.kind, cells: finalU.cells.slice(), tiles: finalU.tiles.slice(),
          unit: finalU, replaced: cloneTile(replaced),
        };
      }

      // ④ 普通放置：优先原地，被占就吸附到最近的连续空位（同一行优先）
      let slotSpan = this._freeWindow(r, c, cellLen);
      if (!slotSpan) {
        const fit = this.findNearestFit(cellLen, r, c, { sameRowOnly: true }) || this.findNearestFit(cellLen, r, c, {});
        if (!fit) return { ok: false, reason: '棋盘上没有空位' };
        slotSpan = this._freeWindow(fit.r, fit.c, cellLen);
        if (!slotSpan) return { ok: false, reason: '棋盘上没有空位' };
      }
      // 纯移动：复用原来的单位对象，保持 id（选中态、拖拽引用都靠它）
      let nu;
      if (src && src.kind === kindHint && src.tiles.length === tiles.length && src.cells.length === cellLen) {
        src.cells = slotSpan.slice();
        nu = src;
      } else {
        nu = this.makeUnit(tiles.slice(), kindHint, slotSpan);
      }
      this.addUnit(nu);
      this.mergeScan();
      const anchor = slotSpan[Math.max(0, Math.min(slotSpan.length - 1, c - slotSpan[0].c))];
      const finalU = this._unitCovering(anchor.r, anchor.c) || nu;
      return {
        ok: true,
        action: slotSpan[0].c === c && slotSpan[0].r === r ? 'place' : 'snap',
        kind: finalU.kind,
        cells: finalU.cells.slice(),
        tiles: finalU.tiles.slice(),
        unit: finalU,
      };
    }

    _unitCovering(r, c) {
      const u = this.unitAt(r, c);
      return u || null;
    }

    /* ---------- 放置预览：和真正落子走同一条代码路径 ----------
     * 返回 { ok, kind, cells, tiles, slotsAfter, action, kan, reason } */
    previewPlacement(tile, r, c) {
      if (!tile) return { ok: false, reason: '没有牌' };
      if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return { ok: false, reason: '超出棋盘' };
      const snap = this._snapshot();
      try {
        const res = this._execDrop([tile], r, c, {});
        if (!res.ok) return { ok: false, reason: res.reason || '放不下', slotsAfter: this.usedSlots() };
        const slotsAfter = this.usedSlots();
        return {
          ok: true,
          kind: res.kind,
          cells: res.cells,
          tiles: res.tiles,
          slotsAfter,
          action: res.action,
          kan: !!res.kan,
          name: res.unit ? res.unit.name : '',
          reason: '',
        };
      } finally {
        this._restore(snap);
      }
    }

    /* ---------- 落子模拟：给 AI / 提示用 ----------
     * 在快照里真正落一次子，返回落子后的牌型与席位，然后还原现场。 */
    simulatePlacement(handIndex, r, c) {
      const tile = this.hand[handIndex];
      if (!tile) return null;
      const snap = this._snapshot();
      const handSnap = this.hand.slice();
      try {
        const res = this._execDrop([tile], r, c, {});
        if (!res.ok) return null;
        const y = Y.analyze(this.units);
        return {
          ok: true,
          kind: res.kind,
          action: res.action,
          slots: this.usedSlots(),
          yaku: y,
          cells: res.cells,
          tiles: res.unit ? res.unit.tiles.slice() : [tile],
          name: res.unit ? res.unit.name : '',
        };
      } finally {
        this.hand = handSnap;
        this._restore(snap);
      }
    }

    // 场上单位拖动的落点预览
    previewMove(unit, r, c) {
      if (!unit) return { ok: false, reason: '没有选中的单位' };
      const snap = this._snapshot();
      try {
        const res = this._execDrop(unit.tiles.slice(), r, c, {
          srcUnit: unit,
          kind: unit.kind,
          cellLen: unit.cells.length,
        });
        if (!res.ok) return { ok: false, reason: res.reason || '放不下' };
        return {
          ok: true,
          kind: res.kind,
          cells: res.cells,
          action: res.action,
          kan: !!res.kan,
          slotsAfter: this.usedSlots(),
          name: res.unit ? res.unit.name : '',
        };
      } finally {
        this._restore(snap);
      }
    }

    // 兼容旧接口：拖着一张牌时预览「会不会合并」
    previewMergeAt(unit, r, c) {
      if (!unit || !unit.tiles.length) return null;
      const pv = this.previewPlacement(unit.tiles[0], r, c);
      if (!pv.ok || !pv.kind || pv.kind === 'single') return null;
      return { kind: pv.kind, cells: pv.cells, kan: !!pv.kan, name: pv.name };
    }

    // 从手牌放置（index 为手牌下标）
    placeFromHand(handIndex, r, c, opts) {
      opts = opts || {};
      const tile = this.hand[handIndex];
      if (!tile) return { ok: false, reason: '无此牌' };
      const snap = this._snapshot();
      const res = this._execDrop([tile], r, c, {});
      if (!res.ok) {
        this._restore(snap);
        return res;
      }
      // 14 席硬上限：合并 / 放置之后都不能超（含「席位已满时拖牌上来凑组合」）
      const after = this.usedSlots();
      if (after > this.deploySlots) {
        this._restore(snap);
        return { ok: false, reason: '部署席位不足（' + after + '/' + this.deploySlots + '）', slotsAfter: after };
      }
      this.hand.splice(handIndex, 1);
      if (res.replaced) this.hand.push(res.replaced);
      this.handTrailing();
      const unit = res.unit;
      const wasKan = !!res.kan;
      this.log.push({ type: 'place', text: unit ? unit.name : '', kind: unit ? unit.kind : '' });
      return {
        ok: true,
        unit,
        kind: unit ? unit.kind : 'single',
        kan: wasKan,
        merged: res.action === 'merge',
        swapped: res.action === 'swap',
        snapped: res.action === 'snap',
        cells: res.cells,
      };
    }

    // 收回手牌：手牌上限对「买/抽」是硬限制，对自己牌回到手里是软限制（总数守恒）
    pickUpUnit(unit) {
      // 杠是成型后不可拆散的组合（设计文档硬性规定），不能拖回手牌拆掉
      if (unit && unit.kind === 'quad') return { ok: false, reason: '杠不可拆散' };
      if (!unit) return { ok: false, reason: '没有选中的单位' };
      this.removeUnit(unit);
      for (const t of unit.tiles) this.hand.push(cloneTile(t));
      this.handTrailing();
      return { ok: true };
    }

    // 拆分组合中的「某一张」牌
    splitOneTile(unit, cell) {
      if (!unit) return { ok: false, reason: '没有选中的单位' };
      if (unit.kind === 'quad') return { ok: false, reason: '杠不可拆散' };
      if (unit.kind === 'single') return this.pickUpUnit(unit);
      let idx = -1;
      for (let i = 0; i < unit.cells.length; i++) {
        if (unit.cells[i].r === cell.r && unit.cells[i].c === cell.c) {
          idx = i;
          break;
        }
      }
      if (idx < 0) return { ok: false, reason: '这张牌不在该组合里' };
      const tile = unit.tiles[idx];
      const restTiles = unit.tiles.filter((_, i) => i !== idx);
      const restCells = unit.cells.filter((_, i) => i !== idx);
      this.removeUnit(unit);
      this.hand.push(cloneTile(tile));
      this.handTrailing();
      if (restTiles.length === 1) {
        const u = this.makeUnit(restTiles, 'single', restCells);
        this.addUnit(u);
        return { ok: true, tile, left: u };
      }
      const kind = C.classify(restTiles);
      if (!kind) {
        for (let i = 0; i < restTiles.length; i++) {
          this.addUnit(this.makeUnit([restTiles[i]], 'single', [restCells[i]]));
        }
        return { ok: true, tile, left: null };
      }
      const u = this.makeUnit(restTiles, kind, restCells);
      this.addUnit(u);
      return { ok: true, tile, left: u };
    }

    // 卖掉场上的一个单位（按张数折算金币）
    sellUnit(unit) {
      if (!unit) return { ok: false, reason: '没有选中的单位' };
      const n = unit.tiles.length;
      const gold = Math.max(1, Math.ceil(n * 2));
      const wasKind = unit.kind;
      this.removeUnit(unit);
      this.gold = Math.ceil(this.gold + gold);
      return { ok: true, gold, tiles: n, kind: wasKind };
    }

    // 手牌排序：万→筒→条→字→花，同花色按数字
    handTrailing() {
      this.hand.sort((a, b) => T.sortKey(a) - T.sortKey(b));
      return this.hand;
    }

    /* 排序并保持选中态：如果排序前正选中某张牌，排序后要选同一张。
     * 返回排序后那张牌的新下标（没有选中返回 -1）。 */
    handTrailingKeeping(tileId) {
      this.hand.sort((a, b) => T.sortKey(a) - T.sortKey(b));
      if (tileId == null) return -1;
      return this.handIndexOfId(tileId);
    }

    /* 保证手牌随时有序，并尽量保持「当前选中的那张」还指同一张牌。
     * 之前只在部分入口调 handTrailing()，漏掉一条路径（例如事件里换牌）
     * 就会让手牌乱序到下一次排序为止 —— 玩家看到的就是「有时会排有时不排」。
     * 现在改成：每次真正用到手牌之前统一校验一次，漏调也不会露到界面上。 */
    ensureHandSorted() {
      const h = this.hand;
      if (h.length < 2) return h;
      for (let i = 1; i < h.length; i++) {
        if (T.sortKey(h[i - 1]) > T.sortKey(h[i])) {
          h.sort((a, b) => T.sortKey(a) - T.sortKey(b));
          return h;
        }
      }
      return h;
    }

    // 按「牌 id」找到它现在在手牌里的下标（排序后用来恢复选中态）
    handIndexOfId(id) {
      for (let i = 0; i < this.hand.length; i++) if (this.hand[i].id === id) return i;
      return -1;
    }

    // 拆分组合：牌回到手牌（保留旧接口，等价于整体收回）
    splitUnit(unit) {
      if (unit && unit.kind === 'quad') return { ok: false, reason: '杠不可拆散' };
      return this.pickUpUnit(unit);
    }

    /* ---------------- 对位与吸附 ---------------- */

    // 找到离 (r,c) 最近的、能放下 len 格横向组合的位置；返回 { r, c } 或 null
    findNearestFit(len, r, c, opts) {
      opts = opts || {};
      let best = null;
      for (let rr = 0; rr < ROWS; rr++) {
        if (opts.sameRowOnly && rr !== r) continue;
        for (let cc = 0; cc + len <= COLS; cc++) {
          let free = true;
          for (let i = 0; i < len; i++) {
            const occ = this.unitAt(rr, cc + i);
            if (occ && occ !== opts.ignore) {
              free = false;
              break;
            }
          }
          if (!free) continue;
          const d = Math.abs(rr - r) * 1.35 + Math.abs(cc + (len - 1) / 2 - c);
          if (!best || d < best.d) best = { r: rr, c: cc, d };
        }
      }
      return best ? { r: best.r, c: best.c } : null;
    }

    // 场上单位拖动：走同一条 _execDrop 路径（含合并与吸附）
    applyDrop(unit, r, c, opts) {
      if (!unit) return { ok: false, reason: '没有选中的单位' };
      const snap = this._snapshot();
      const res = this._execDrop(unit.tiles.slice(), r, c, {
        srcUnit: unit,
        kind: unit.kind,
        cellLen: unit.cells.length,
      });
      if (!res.ok) {
        this._restore(snap);
        return res;
      }
      const after = this.usedSlots();
      if (after > this.deploySlots) {
        this._restore(snap);
        return { ok: false, reason: '部署席位不足（' + after + '/' + this.deploySlots + '）' };
      }
      // 拖过去的牌压掉了别人的单牌：原牌回手牌
      if (res.replaced) {
        this.hand.push(res.replaced);
        this.handTrailing();
      }
      return {
        ok: true,
        unit: res.unit,
        kind: res.kind,
        merged: res.action === 'merge',
        kan: !!res.kan,
        snapped: res.action === 'snap',
        swapped: res.action === 'swap',
        replaced: res.replaced || null,
        cells: res.cells,
      };
    }

    // 把一个已在场上的单位整体搬到另一个位置（横向保持长度，列数为左端列）
    canMoveUnit(unit, r, c) {
      if (!unit) return { ok: false, reason: '没有选中的单位' };
      const len = unit.cells.length;
      if (r < 0 || r >= ROWS) return { ok: false, reason: '超出棋盘' };
      if (c < 0 || c + len > COLS) return { ok: false, reason: '超出棋盘' };
      for (let i = 0; i < len; i++) {
        const occ = this.unitAt(r, c + i);
        if (occ && occ !== unit) return { ok: false, reason: '目标位置被占用' };
      }
      return { ok: true, cells: Array.from({ length: len }, (_, i) => ({ r, c: c + i })) };
    }

    moveUnitTo(unit, r, c, opts) {
      return this.applyDrop(unit, r, c, opts);
    }

    /* ---------------- 可获得的遗物池 ---------------- */
    // 局外成长解锁的遗物会进入本局的牌池（v1.8）
    relicPool() {
      return Content.availableRelics ? Content.availableRelics(this.unlockedRelics || []) : Content.RELIC_ORDER;
    }

    /* ---------------- 商店 ---------------- */
    openShop() {
      this.shop = {
        offers: [],
        relicOffer: null,
        refreshCount: 0,
        refreshCost: G.refreshCost,
        // v1.21：观星者的「交涉」从「首刷免费」改成「每次刷新有概率返还金币」
        refundChance: (this.character.passive || {}).refreshRefund || 0,
      };
      this.rollShop();
      const mods = this.relicModsObj();
      if (mods.shopGold) this.gold = Math.ceil(this.gold + mods.shopGold);
    }

    refreshPrice() {
      const mods = this.relicModsObj();
      const used = (this.shop && this.shop.refreshCount) || 0;
      return Math.max(1, G.refreshCost + used - (mods.refreshDiscount || 0));
    }

    rollShop() {
      this.shop.offers = [];
      const used = {};
      const shopSlots = G.shopSlots + (this.relicModsObj().shopSlot || 0);
      for (let i = 0; i < shopSlots; i++) {
        let code = null;
        let guard = 0;
        do {
          code = this.drawCode();
          guard++;
        } while (used[code] && guard < 12);
        used[code] = true;
        // 牌价随幕数递增（后期金币会堆积，用涨价消耗而不是新增商品）
        const actPrices = G.tilePriceByAct || { 1: 4, 2: 4, 3: 4 };
        const actPrice = actPrices[this.roundDef.act] || G.tilePrice;
        const price = actPrice + (code[0] === 'z' ? 1 : 0);
        this.shop.offers.push({ type: 'tile', code, price, sold: false });
      }
      // 遗物
      const avail = this.relicChoices();
      if (avail.length && this.rng.chance(this.round >= 5 ? 0.55 : 0.3)) {
        const id = this.rng.pick(avail);
        const price = id === Content.UNIVERSAL_RELIC ? 8 : G.relicPrice;
        this.shop.relicOffer = { id, price, sold: false };
      } else {
        this.shop.relicOffer = null;
      }
      this.shop.refreshCost = this.refreshPrice();
    }

    buyOffer(index) {
      const o = this.shop.offers[index];
      if (!o || o.sold) return { ok: false, reason: '已售出' };
      if (this.gold < o.price) return { ok: false, reason: '金币不足' };
      if (this.hand.length >= this.handSize) return { ok: false, reason: '手牌已满' };
      // 4 张硬上限：货架上已有的牌在卖出前可能已经被买满
      if (!this.canGrant(o.code)) return { ok: false, reason: '这种牌已经有 4 张了' };
      this.gold -= o.price;
      this.stats.goldSpent += o.price;
      o.sold = true;
      this.hand.push(T.makeByCode(o.code));
      // 手牌自动排序：买入后也立刻归位（反馈：有时会排有时不排）
      this.handTrailing();
      return { ok: true };
    }

    buyRelic() {
      const o = this.shop.relicOffer;
      if (!o || o.sold) return { ok: false, reason: '已售出' };
      if (this.gold < o.price) return { ok: false, reason: '金币不足' };
      this.gold -= o.price;
      this.stats.goldSpent += o.price;
      o.sold = true;
      this.addRelic(o.id);
      return { ok: true, relic: Content.RELICS[o.id] };
    }

    refreshShop() {
      const cost = this.shop.refreshCost;
      if (this.gold < cost) return { ok: false, reason: '金币不足（需 ' + cost + '）' };
      this.gold -= cost;
      this.stats.goldSpent += cost;
      this.shop.refreshCount++;
      // 观星者·交涉：每次刷新都有概率把刷新费还回来
      let refunded = 0;
      const chance = this.shop.refundChance || 0;
      if (cost > 0 && chance > 0 && this.rng.chance(chance)) {
        this.gold += cost;
        refunded = cost;
        this.lastRefreshRefund = cost;
      } else {
        this.lastRefreshRefund = 0;
      }
      this.rollShop();
      return { ok: true, cost, refunded };
    }

    sellTile(handIndex) {
      const t = this.hand[handIndex];
      if (!t) return { ok: false };
      this.hand.splice(handIndex, 1);
      this.gold = Math.ceil(this.gold + 2);
      return { ok: true, gold: 2 };
    }

    /* ---------------- 修正聚合 ---------------- */
    relicModsObj() {
      return MJF.Mods.compute(this.relics, this.character, this.units);
    }
    get relicMods() {
      return this.relicModsObj();
    }
    get kanMult() {
      const mods = this.relicModsObj();
      return 1 + (this.kanStacks || 0) * (mods.kanBonus || 0);
    }

    yakuState() {
      const st = Y.analyze(this.units);
      // v1.22：全程记录「最高达成的番数」（结算页与存档都用它）
      if (st.valid && st.han > (this.stats.maxHan || 0)) this.stats.maxHan = st.han;
      return st;
    }

    /* ---------------- 战斗 ---------------- */
    // 观星者：提前看到接下来的补牌（在开战时就决定，结算时沿用同一批）
    prepareNextReward() {
      if (!(this.character.passive || {}).previewWave) return;
      if (this.previewReward) return;
      const codes = [];
      const used = {};
      const rewardN = this.rewardOptionCount();
      for (let i = 0; i < rewardN; i++) {
        let code = null;
        let guard = 0;
        do {
          code = this.drawCode();
          guard++;
        } while (used[code] && guard < 12);
        used[code] = true;
        codes.push(code);
      }
      this.previewReward = codes;
    }

    // 选牌界面的候选项数量（遗物「明镜台」等）
    rewardOptionCount() {
      return 3 + (this.relicModsObj().rewardOption || 0);
    }

    // 本回合允许拿几张牌：破局者「入局」前 5 回合每回合可以多拿 1 张
    rewardPicksAllowed() {
      const p = this.character.passive || {};
      const early = p.earlyExtraPick || 0;
      if (early && this.round <= early) return 1 + (p.earlyExtraPickCount || 1);
      return 1;
    }

    beginBattle() {
      const mods = this.relicModsObj();
      // 连庄
      if (mods.winStreak && this.winStreak > 0) {
        mods.globalAtk += mods.winStreak * Math.min(3, this.winStreak);
      }
      // 挑战与风向效果
      const extra = {};
      if (this.windBonus) {
        if (this.windBonus.hpMul) extra.hpMul = this.windBonus.hpMul;
      }
      this.prepareNextReward();
      // 难度：固定倍率 + 随回合加速的增长曲线
      const ramp = 1 + (this.difficulty.enemyHpRamp || 0) * this.round;
      const diffHp = (this.difficulty.enemyHpMul || 1) * ramp;
      this.battle = new MJF.Battle({
        map: this.map,
        round: this.roundDef,
        units: this.units,
        // v1.21：发财的加钱效果在手牌里也生效，所以把手牌一起交给战斗模拟
        handTiles: this.hand.slice(),
        // v1.22：金币转化的增益（金玉满堂等）在开战时按持有金币结算
        gold: this.gold,
        mods,
        protectHp: this.protectHp,
        protectMaxHp: this.protectMaxHp,
        rng: this.rng.clone(),
        extraMult: this.kanMult,
        multiSuitBonus: (this.character.passive || {}).multiSuit || 0,
        hpMul:
          (this.windBonus && this.windBonus.hpMul ? this.windBonus.hpMul : 1) * diffHp,
        // v1.22：钱庄事件给的「下一场全体攻击」加成
        atkMul: (this.windBonus && this.windBonus.atkMul) || 1,
        countdown: 2.2,
      });
      this.phase = 'battle';
      // v1.22：开战时也把番数计入「最高达成」
      if (this.battle.hu && this.battle.hu.valid) {
        this.stats.maxHan = Math.max(this.stats.maxHan || 0, this.battle.hu.han || 0);
      }
      return this.battle;
    }

    finishBattle(result) {
      this.stats.killed += result.killed;
      this.stats.leaked += result.leaked;
      this.stats.huBursts += result.huBursts || 0;
      // v1.26：控制次数（眩晕/减速）用于局外成就
      this.stats.control += result.control || 0;
      // v1.26：这一局是否胡出「以对子/刻子为主」的牌型（供雀匠兄弟解锁）
      {
        const hs = this.battle && this.battle.hu && this.battle.hu.valid ? this.battle.hu : this.yakuState();
        if (hs && hs.valid && hs.yaku) {
          const keys = hs.yaku.map((y) => y.key);
          if (keys.some((k) => PAIR_TRIP_KEYS.indexOf(k) >= 0)) this.stats.pairTripHu = true;
        }
      }
      // v1.22：结算时再记一次番数（战斗中单位阵亡会掉番，取历史最高）
      if (this.battle && this.battle.hu && this.battle.hu.valid) {
        this.stats.maxHan = Math.max(this.stats.maxHan || 0, this.battle.hu.han || 0);
      }
      this.protectHp = Math.max(0, this.battle.protectHp);
      this.roundGold = result.gold;
      if (!result.win) {
        this.phase = 'gameover';
        this.finalResult = 'defeat';
        return;
      }
      const mods = this.relicModsObj();
      // 结算：以「固定回合收入」为主，精英/首领击杀提供少量额外收入。
      // 玩家反馈「给的钱太多」，所以固定部分按回合难度给，且取消原来的 roundBaseline 叠加。
      const baseIncome = G.roundIncomeByRound
        ? G.roundIncomeByRound[Math.min(this.round, G.roundIncomeByRound.length) - 1]
        : G.roundBaseline || 3;
      let gold = Math.ceil((this.roundDef.gold || 0) + baseIncome + (result.gold || 0));
      gold = Math.round(gold);
      // 风向：金币倍率
      if (this.windBonus && this.windBonus.goldMul) gold = Math.ceil(gold * this.windBonus.goldMul);
      // 牌局挑战：成功则额外奖励，失败则扣血
      if (this.challenge) {
        if (result.leaked === 0) {
          gold += this.challenge.gold || 0;
          if (this.challenge.relic) {
            const avail = this.relicChoices();
            if (avail.length) {
              const id = this.rng.pick(avail);
              this.addRelic(id);
              this.lastChallengeMsg = '挑战成功！获得遗物：' + Content.RELICS[id].name;
            }
          }
          this.lastChallengeMsg = (this.lastChallengeMsg || '挑战成功！') + ' +' + (this.challenge.gold || 0) + ' 金币';
        } else {
          this.protectHp = Math.max(1, this.protectHp - 10);
          this.lastChallengeMsg = '挑战失败，失去 10 点生命';
        }
        this.challenge = null;
      }
      if (result.leaked === 0) {
        if (mods.winStreak) this.winStreak = Math.min(3, this.winStreak + 1);
      } else {
        this.winStreak = 0;
      }
      if (mods.handGold) gold += this.hand.length * mods.handGold;
      this.gold = Math.ceil(this.gold + gold);
      // 贪食者吃掉的金币
      const eaten = this.battle ? this.battle.eatenGold || 0 : 0;
      if (eaten) {
        gold = Math.max(0, gold - eaten);
        this.lastEatenGold = eaten;
      }
      this.stats.totalGold += gold;
      this.stats.rounds++;
      // 最后一回合（最终首领）胜利直接通关；无尽模式则一直继续
      if (!this.endless && this.round >= this.totalRounds) {
        this.phase = 'victory';
        this.finalResult = 'victory';
        return;
      }
      // 随机事件：在结算前触发（可与奖励并存，事件先处理）
      if (MJF.Events && !this.pendingEventDone) {
        const ev = MJF.Events.maybeTrigger(this);
        if (ev) {
          this.pendingEvent = ev;
          this.phase = 'event';
          return;
        }
      }
      this.phase = 'reward';
      this.buildReward();
    }

    // 选择一个事件选项
    chooseEvent(index) {
      const ev = this.pendingEvent;
      if (!ev) return { ok: false, reason: '没有待处理的事件' };
      const opt = ev.options[index];
      if (!opt) return { ok: false, reason: '无效选项' };
      const res = opt.apply(this);
      if (!res.ok) return { ok: false, reason: res.msg || '无法执行' };
      this.pendingEvent = null;
      this.pendingEventDone = true;
      this.lastEventMsg = res.msg || '';
      this.phase = 'reward';
      this.buildReward();
      return { ok: true, msg: res.msg };
    }

    // 跳过事件
    skipEvent() {
      if (!this.pendingEvent) return { ok: false };
      this.pendingEvent = null;
      this.pendingEventDone = true;
      this.phase = 'reward';
      this.buildReward();
      return { ok: true };
    }

    buildReward() {
      const rd = this.roundDef;
      const codes = [];
      const used = {};
      const rewardN = this.rewardOptionCount();
      if (this.previewReward && this.previewReward.length) {
        // 观星者：沿用开战前就预览到的牌
        for (const code of this.previewReward) codes.push(code);
        this.previewReward = null;
      } else {
        for (let i = 0; i < rewardN; i++) {
          let code = null;
          let guard = 0;
          do {
            code = this.drawCode();
            guard++;
          } while (used[code] && guard < 12);
          used[code] = true;
          codes.push(code);
        }
      }
      let relicChoices = [];
      let autoRelic = 0;
      const wantRelic = rd.elite || rd.boss || this.difficulty.bonusRelic;
      if (wantRelic) {
        const avail = this.relicChoices();
        if (avail.length === 1 && avail[0] === Content.UNIVERSAL_RELIC) {
          // v1.24（玩家要求）：只剩通用遗物时不再让玩家点一次选择，直接获得
          this.addRelic(Content.UNIVERSAL_RELIC);
          autoRelic = 1;
        } else if (avail.length) {
          this.rng.shuffle(avail);
          relicChoices = avail.slice(0, 2);
        }
      }
      this.reward = {
        tiles: codes,
        relics: relicChoices,
        // v1.24：自动获得的遗物数量（只有万应符会走到这里），UI 用它提示玩家
        autoRelic,
        pickedTile: -1,
        pickedRelic: -1,
        // 暂选：stagedTile 保留「第一张暂选」的兼容字段，stagedTiles 是完整暂选列表
        stagedTile: -1,
        stagedTiles: [],
        stagedRelic: -1,
        picksAllowed: this.rewardPicksAllowed(),
        gold: this.roundGold || 0,
        leaked: this.battle ? this.battle.stats.leaked : 0,
      };
    }

    // 选牌改为「先选、可改选、点确定才生效」（反馈 8）
    // v1.21：破局者前 5 回合可以一次选两张，所以暂选变成列表（stagedTiles）。
    stageTile(i) {
      const r = this.reward;
      if (!r || r.pickedTile >= 0) return { ok: false };
      if (!r.stagedTiles) r.stagedTiles = [];
      const at = r.stagedTiles.indexOf(i);
      if (at >= 0) {
        r.stagedTiles.splice(at, 1);
      } else {
        const max = r.picksAllowed || 1;
        if (r.stagedTiles.length >= max) r.stagedTiles.shift();
        if (r.tiles && r.tiles[i] && !this.canGrant(r.tiles[i])) {
          return { ok: false, reason: '这种牌已经有 4 张了' };
        }
        r.stagedTiles.push(i);
      }
      r.stagedTile = r.stagedTiles.length ? r.stagedTiles[0] : -1;
      return { ok: true, staged: r.stagedTile, stagedTiles: r.stagedTiles.slice() };
    }

    // 清空暂选（Esc / 换回合时用）
    clearStaged() {
      const r = this.reward;
      if (!r) return;
      r.stagedTile = -1;
      r.stagedTiles = [];
      r.stagedRelic = -1;
    }

    stageRelic(i) {
      const r = this.reward;
      if (!r || r.pickedRelic >= 0) return { ok: false };
      r.stagedRelic = r.stagedRelic === i ? -1 : i;
      return { ok: true, staged: r.stagedRelic };
    }

    // 确认领奖：把 staged 的牌/遗物真正加入
    confirmReward(opts) {
      opts = opts || {};
      const r = this.reward;
      if (!r) return { ok: false, reason: '没有待领的奖励' };
      const result = { ok: true, tile: null, relic: null, tiles: [], reason: '' };
      const picks =
        r.stagedTiles && r.stagedTiles.length ? r.stagedTiles.slice() : r.stagedTile >= 0 ? [r.stagedTile] : [];
      if (picks.length) {
        if (this.hand.length + picks.length > this.handSize && !opts.force) {
          return { ok: false, reason: '手牌已满（' + this.hand.length + '/' + this.handSize + '），先卖掉一张' };
        }
        // 4 张硬上限：奖励面板是开战前就 roll 好的，等领到时可能已经满 4 张
        for (const i of picks) {
          const code = r.tiles[i];
          if (!code) return { ok: false, reason: '无效的选牌' };
          if (!this.canGrant(code)) return { ok: false, reason: '这种牌已经有 4 张了，换一个' };
        }
        for (const i of picks) {
          const code = r.tiles[i];
          this.hand.push(T.makeByCode(code));
          result.tiles.push(code);
        }
        this.handTrailing();
        r.pickedTile = picks[0];
        result.tile = result.tiles[0];
        r.pickedTiles = picks.slice();
      } else {
        r.pickedTile = -2; // 放弃选牌
      }
      if (r.stagedRelic >= 0) {
        const id = r.relics[r.stagedRelic];
        if (id) {
          this.addRelic(id);
          r.pickedRelic = r.stagedRelic;
          result.relic = id;
          this.growthForRound();
        }
      } else if (r.relics && r.relics.length) {
        r.pickedRelic = -2;
      }
      return result;
    }

    // 选牌阶段也能卖牌/调牌（反馈 9）
    sellHandAt(i) {
      if (i == null || i < 0 || i >= this.hand.length) return { ok: false, reason: '没有选中手牌' };
      const t = this.hand[i];
      this.hand.splice(i, 1);
      this.gold = Math.ceil(this.gold + 2);
      return { ok: true, gold: 2, tile: t };
    }
    nextRound() {
      if (this.round >= this.totalRounds) {
        this.phase = 'victory';
        this.finalResult = 'victory';
        return;
      }
      this.round++;
      this.growthForRound();
      // 每回合开局摸牌：基础 1 张，遗物「牌局老手」每回合多摸 1 张
      const drawN = 1 + (this.relicModsObj().drawPerRound || 0);
      let drew = 0;
      for (let i = 0; i < drawN; i++) {
        if (this.hand.length >= this.handSize) break;
        // drawCode() 已经跳过了满 4 张的牌，这里再走一遍闸门防御
        const code = this.drawCode();
        if (!this.canGrant(code)) continue;
        this.hand.push(T.makeByCode(code));
        drew++;
      }
      this.lastDraw = drew > 0;
      this.lastDrawCount = drew;
      this.phase = 'prep';
      this.battle = null;
      this.pendingEventDone = false;
      this.windBonus = null;
      this.previewReward = null;
      // 遗物：每回合回复保护点
      const rg = this.relicModsObj().regenRound || 0;
      if (rg) this.protectHp = Math.min(this.protectMaxHp, this.protectHp + rg);
      this.openShop();
      // 观星者：进入构筑阶段就把「下一波会发什么牌」算好并显示
      this.prepareNextReward();
    }

    // 杠奖励：补牌 + 金币
    onKan() {
      this.kanStacks++;
      this.gold = Math.ceil(this.gold + 4);
      if (this.hand.length < this.handSize) {
        // 杠补牌同样受 4 张上限约束：roll 到的牌满了就这次不补（金币照给）
        const code = this.drawCode();
        if (this.canGrant(code)) {
          this.hand.push(T.makeByCode(code));
          this.handTrailing();
          return { gold: 4, drew: true, kanStacks: this.kanStacks };
        }
      }
      return { gold: 4, drew: false, kanStacks: this.kanStacks };
    }

    totals() {
      const y = this.yakuState();
      return {
        slots: this.usedSlots(),
        deploySlots: this.deploySlots,
        hand: this.hand.length,
        handSize: this.handSize,
        han: y.han,
        mult: y.mult,
        valid: y.valid,
      };
    }
  }

  MJF.Run = Run;
  MJF.RunUtil = { cloneTile };
})(typeof globalThis !== 'undefined' ? globalThis : this);
