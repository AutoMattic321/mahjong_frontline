/* 雀阵前线 - 布阵 AI（同时用于「一键布阵」按钮与 headless 平衡模拟）
 *
 * v1.7 改动：合并规则变严格（必须紧挨、不许搬牌）之后，原来的贪心 AI 只会
 * 把牌一张张平铺，14 席凑不出「四面子 + 一将」。这里改成以牌型为目标的规划：
 *   · 落子前先用 run.simulatePlacement() 真打一遍，拿到落子后的牌型；
 *   · 对「能胡牌 / 面子数 + 将牌数」给硬权重，其次才是站位与坦度；
 *   · 手牌里实在凑不出组合的散牌，优先回收而不是铺满棋盘。
 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const T = MJF.Tiles;
  const C = MJF.Combos;
  const Y = MJF.Yaku;
  const Content = MJF.Content;

  const KIND_SCORE = { single: 4, pair: 30, run: 46, triplet: 54, quad: 92 };

  function isPathCell(map, r, c) {
    for (const p of map.paths) for (const cell of p) if (cell[0] === r && cell[1] === c) return true;
    return false;
  }

  function tankOf(tiles) {
    let n = 0;
    for (const t of tiles) {
      const s = T.singleStats(t);
      n += s.hp + s.def * 6;
    }
    return n;
  }

  // 牌型结构的分数：胡牌 >> 差一组面子 >> 只是多了个对子
  // v1.8：胡牌之后再按番数给分，让 AI 会为了高番继续换牌
  //（以前只要 valid 就停手，永远停在「基本胡 1 番」）
  function shapeScore(y) {
    if (!y) return 0;
    if (y.valid) return 520 + y.han * 30;
    let sc = (y.melds || 0) * 26 + (y.pairs || 0) * 9;
    if (y.melds >= 4 && y.pairs >= 1) sc += 90;
    else if (y.melds >= 4) sc += 40;
    sc -= (y.singles || 0) * 11;
    if (y.slots > 14) sc -= 200;
    return sc;
  }

  function scorePlacement(run, tile, r, c, pv) {
    const onPath = isPathCell(run.map, r, c);
    let sc = KIND_SCORE[pv.kind] || 0;
    const tank = tankOf(pv.tiles);
    if (onPath) sc += 12 + Math.min(24, tank / 20);
    else sc += 8;
    if (pv.kind !== 'single') sc += 6;

    const paths = run.map.paths || [];
    if (paths.length > 1) {
      const lane = paths.findIndex((p) => p.some((cell) => cell[0] === r && cell[1] === c));
      if (lane >= 0) {
        let covered = 0;
        for (const u of run.units) {
          if (u.cells.some((cell) => paths[lane].some((pc) => pc[0] === cell.r && pc[1] === cell.c))) covered++;
        }
        sc += Math.max(0, 22 - covered * 8);
      }
      if (onPath) {
        let hits = 0;
        for (const p of paths) if (p.some((cell) => cell[0] === r && cell[1] === c)) hits++;
        if (hits > 1) sc += 16 * (hits - 1);
      }
    }
    if (onPath) sc += Math.max(0, 9 - c * 1.3);
    return sc;
  }

  // 所有「把某张手牌放到某处」的候选，按综合分排序
  function rankPlacements(run, opts) {
    opts = opts || {};
    const out = [];
    for (let hi = 0; hi < run.hand.length; hi++) {
      for (let r = 0; r < Content.ROWS; r++) {
        for (let c = 0; c < Content.COLS; c++) {
          const sim = run.simulatePlacement(hi, r, c);
          if (!sim) continue;
          if (sim.kind === 'single' && opts.noSingles) continue;
          if (sim.slots > run.deploySlots) continue;
          let sc = scorePlacement(run, run.hand[hi], r, c, sim);
          sc += shapeScore(sim.yaku);
          // 合并类落点额外加分：不占新席位的升级一定值得
          if (sim.action === 'merge') sc += 18;
          out.push({ hi, r, c, sc, kind: sim.kind, slots: sim.slots, yaku: sim.yaku, action: sim.action });
        }
      }
    }
    out.sort((a, b) => b.sc - a.sc);
    return out;
  }

  function hasMerge(run) {
    for (let hi = 0; hi < run.hand.length; hi++) {
      for (let r = 0; r < Content.ROWS; r++) {
        for (let c = 0; c < Content.COLS; c++) {
          const pv = run.previewPlacement(run.hand[hi], r, c);
          if (pv.ok && pv.kind !== 'single' && pv.slotsAfter <= run.deploySlots) return true;
        }
      }
    }
    return false;
  }

  /* ---------- 组合成组的候选 ----------
   * 合并必须同排紧挨着，所以 AI 先算出「手里能凑出的组」，
   * 再把这一组的牌按顺序摆进同一排的连续空位。 */
  function planGroups(run) {
    const handCodes = {};
    for (const t of run.hand) {
      const code = T.codeOf(t);
      (handCodes[code] = handCodes[code] || []).push(t);
    }
    const groups = [];

    // 1) 同款：刻子 > 对子
    for (const code in handCodes) {
      const arr = handCodes[code];
      if (arr.length >= 3) groups.push({ kind: 'triplet', codes: [code, code, code], score: 92 });
      if (arr.length >= 2) groups.push({ kind: 'pair', codes: [code, code], score: 56 });
    }

    // 2) 顺子：同花色三连
    for (const suit of ['m', 'p', 's']) {
      for (let n = 1; n + 2 <= 9; n++) {
        const codes = [suit + n, suit + (n + 1), suit + (n + 2)];
        if (codes.every((c) => handCodes[c] && handCodes[c].length)) {
          // 中段的顺子攻速高，两头带控制，差别不大，给同一档
          groups.push({ kind: 'run', codes, score: 84 });
        }
      }
    }
    groups.sort((a, b) => b.score - a.score);
    return groups;
  }

  // 找一段能放下 len 个连续空位的窗口，优先路中 / 两条路都覆盖的格子
  function findWindow(run, len, preferRow) {
    let best = null;
    const paths = run.map.paths || [];
    for (let r = 0; r < Content.ROWS; r++) {
      for (let c = 0; c + len <= Content.COLS; c++) {
        let free = true;
        let onPath = 0;
        let hands = 0;
        for (let i = 0; i < len; i++) {
          if (run.unitAt(r, c + i)) {
            free = false;
            break;
          }
          const cell = [r, c + i];
          let h = 0;
          for (const p of paths) if (p.some((pc) => pc[0] === cell[0] && pc[1] === cell[1])) h++;
          if (h > 0) onPath++;
          hands = Math.max(hands, h);
        }
        if (!free) continue;
        let sc = onPath * 10 + hands * 14;
        if (preferRow != null && r === preferRow) sc += 6;
        if (best === null || sc > best.sc) best = { r, c, sc };
      }
    }
    return best;
  }

  function countOf(run, code) {
    let n = 0;
    for (const t of run.hand) if (T.codeOf(t) === code) n++;
    return n;
  }

  function takeFromHand(run, code) {
    for (let i = 0; i < run.hand.length; i++) if (T.codeOf(run.hand[i]) === code) return i;
    return -1;
  }

  function weakestSingle(run) {
    const singles = run.units.filter((u) => u.kind === 'single');
    if (!singles.length) return null;
    singles.sort((a, b) => tankOf(a.tiles) - tankOf(b.tiles));
    return singles[0];
  }

  function worstHandIndex(run) {
    let worst = -1;
    let worstVal = 1e9;
    run.hand.forEach((t, i) => {
      const code = T.codeOf(t);
      const v = run.countOnBoard(code) * 3 + run.runPotential(T.parseCode(code)) * 1.5 + run.countInHand(code) * 2;
      if (v < worstVal) {
        worstVal = v;
        worst = i;
      }
    });
    return worst;
  }

  // 席位不够时，把最弱的单牌收回手牌腾出空间（组合不拆）
  function makeRoom(run, need) {
    let freed = 0;
    let guard = 0;
    while (freed < need && guard++ < 8) {
      const v = weakestSingle(run);
      if (!v) break;
      const before = run.usedSlots();
      const r = run.pickUpUnit(v);
      if (!r.ok) break;
      freed += before - run.usedSlots();
    }
    return freed;
  }

  // 修牌型：多出来的对子拆掉换手牌，腾出空间凑真正的面子
  function fixShape(run) {
    const y = Y.analyze(run.units);
    if (y.valid) return false;
    // 面子齐了但将牌不止一组时，拆掉最弱的那组对子
    const pairs = run.units.filter((u) => u.kind === 'pair');
    if (y.melds >= 4 && pairs.length > 1) {
      pairs.sort((a, b) => tankOf(a.tiles) - tankOf(b.tiles));
      return run.pickUpUnit(pairs[0]).ok;
    }
    return false;
  }

  /* 棋盘已满但牌型还不对：把「散牌 + 最弱的一组对子」收回手牌，
   * 让手里的牌有机会重组成真正的面子。返回收回的张数。 */
  function restructure(run) {
    const y = Y.analyze(run.units);
    if (y.valid) return 0;
    let moved = 0;
    // 先收散牌（它们本来就不参与牌型）
    for (const u of run.units.filter((x) => x.kind === 'single')) {
      const before = run.usedSlots();
      if (run.pickUpUnit(u).ok) moved += before - run.usedSlots();
    }
    // 收掉最弱的一组对子（将牌有一组就够）
    const pairs = run.units.filter((x) => x.kind === 'pair');
    if (pairs.length > 1) {
      pairs.sort((a, b) => tankOf(a.tiles) - tankOf(b.tiles));
      const before = run.usedSlots();
      if (run.pickUpUnit(pairs[0]).ok) moved += before - run.usedSlots();
    }
    return moved;
  }

  // 把手里的一整组牌放进空位；成功返回 true
  function placeGroup(run, g) {
    const win = findWindow(run, g.codes.length);
    if (!win) return false;
    for (let i = 0; i < g.codes.length; i++) {
      const hi = takeFromHand(run, g.codes[i]);
      if (hi < 0) return false;
      if (!run.placeFromHand(hi, win.r, win.c + i).ok) return false;
    }
    return true;
  }

  /* 已经胡牌之后继续追高番（v1.8 新增）。
   * 关键点：在「必须紧挨」的合并规则下，光靠往棋盘上补牌几乎提不了番，
   * 必须允许「先收回一组、再补一组」的重排。这里做的是有限深度搜索：
   *   for 每个可收回的组合: 收回 → 用手里能凑的组补齐 → 看番数
   * 只有番数上涨才保留，否则整场回滚。 */
  function improveHan(run) {
    const base = Y.analyze(run.units);
    if (!base.valid) return false;
    if (!run.hand.length) return false;

    const snapshot = () => ({
      units: run.units.slice(),
      grid: run.grid.map((row) => row.slice()),
      cells: run.units.map((u) => ({ u, cells: u.cells })),
      hand: run.hand.slice(),
    });
    const restore = (s) => {
      run.units = s.units;
      run.grid = s.grid;
      run.hand = s.hand;
      for (const it of s.cells) it.u.cells = it.cells;
    };

    let bestHan = base.han;
    let bestSnap = null;
    let tries = 0;
    // 候选：场上可收回的组合（杠不能拆）
    const targets = run.units.filter((u) => u.kind !== 'quad').slice();
    for (const victim of targets) {
      if (tries++ > 10) break;
      const s0 = snapshot();
      const picked = run.pickUpUnit(victim);
      if (!picked.ok) {
        restore(s0);
        continue;
      }
      // 收回后用手里能凑的组补回去（最多补 3 组）
      let inner = 0;
      while (inner++ < 3) {
        const groups = planGroups(run);
        if (!groups.length) break;
        let done = false;
        for (const g of groups) {
          if (run.usedSlots() + g.codes.length > run.deploySlots) continue;
          if (placeGroup(run, g)) {
            done = true;
            break;
          }
        }
        if (!done) break;
      }
      const now = Y.analyze(run.units);
      if (now.valid && now.han > bestHan) {
        bestHan = now.han;
        bestSnap = snapshot();
      }
      restore(s0);
    }
    if (bestSnap) {
      restore(bestSnap);
      // 补牌不影响番数的话，尽量把空位再填一填
      let fill = 0;
      while (fill++ < 4 && run.hand.length && run.usedSlots() < run.deploySlots) {
        const cands = rankPlacements(run, {});
        const pick = cands.find((x) => x.action !== 'swap');
        if (!pick) break;
        if (!run.placeFromHand(pick.hi, pick.r, pick.c).ok) break;
      }
      return true;
    }
    return false;
  }

  // 一键布阵：先把手里能凑的组整组摆进去，再考虑升级与补牌
  function arrange(run, opts) {
    opts = opts || {};
    const placed = [];
    let guard = 0;

    // ① 先做所有「不占新席位」的升级 / 合并（升级一定能改善牌型）
    guard = 0;
    while (guard++ < 40) {
      const before = shapeScore(Y.analyze(run.units));
      const cands = rankPlacements(run, { noSingles: false });
      const pick = cands.find((x) => x.action === 'merge' && shapeScore(x.yaku) >= before);
      if (!pick) break;
      const res = run.placeFromHand(pick.hi, pick.r, pick.c);
      if (!res.ok) break;
      placed.push(res);
      if (res.kan) run.onKan();
    }

    // ② 整组摆牌：刻子 / 顺子 / 对子，成组地放进同一排的连续空位
    guard = 0;
    while (guard++ < 30) {
      const groups = planGroups(run);
      let done = false;
      for (const g of groups) {
        // 席位不够就先腾出最弱的单牌（组合不动）
        const short = run.usedSlots() + g.codes.length - run.deploySlots;
        if (short > 0 && makeRoom(run, short) <= 0) continue;
        let win = findWindow(run, g.codes.length);
        if (!win && makeRoom(run, g.codes.length) > 0) win = findWindow(run, g.codes.length);
        if (!win) continue;
        let okAll = true;
        for (let i = 0; i < g.codes.length; i++) {
          const hi = takeFromHand(run, g.codes[i]);
          if (hi < 0) {
            okAll = false;
            break;
          }
          const res = run.placeFromHand(hi, win.r, win.c + i);
          if (!res.ok) {
            okAll = false;
            break;
          }
          placed.push(res);
        }
        if (okAll) done = true;
        break;
      }
      if (!done) break;
    }

    // ②b 修牌型：面子齐了但结构不对时，把多余的对子拆回手牌再试
    guard = 0;
    while (guard++ < 6) {
      if (Y.analyze(run.units).valid) break;
      if (!fixShape(run)) break;
      const groups = planGroups(run);
      let done = false;
      for (const g of groups) {
        if (run.usedSlots() + g.codes.length > run.deploySlots) continue;
        if (placeGroup(run, g)) {
          done = true;
          break;
        }
      }
      if (!done) continue;
    }

    // ②c 结构性调整：棋盘满了但牌型还差一口气 —— 收回散牌与多余对子，重排
    guard = 0;
    while (guard++ < 6) {
      if (Y.analyze(run.units).valid) break;
      const moved = restructure(run);
      if (!moved) break;
      let improved = false;
      let inner = 0;
      while (inner++ < 20) {
        const groups = planGroups(run);
        if (!groups.length) break;
        let done = false;
        for (const g of groups) {
          if (run.usedSlots() + g.codes.length > run.deploySlots) {
            if (makeRoom(run, run.usedSlots() + g.codes.length - run.deploySlots) <= 0) continue;
          }
          if (placeGroup(run, g)) {
            done = true;
            improved = true;
            break;
          }
        }
        if (!done) break;
      }
      // 重排完就把剩下能用的牌铺回去（优先凑对子，方便下次合成）
      let fill = 0;
      while (fill++ < 8 && run.hand.length && run.usedSlots() < run.deploySlots) {
        const cands = rankPlacements(run, {});
        const pick = cands.find((x) => x.action !== 'swap');
        if (!pick) break;
        if (!run.placeFromHand(pick.hi, pick.r, pick.c).ok) break;
      }
      if (Y.analyze(run.units).valid) break;
      if (!improved) break;
    }

    // ③ 席位还有空、手里还有牌：把剩下的稳妥地铺上去（优先路中）
    guard = 0;
    while (guard++ < 20) {
      if (!run.hand.length) break;
      if (run.usedSlots() >= run.deploySlots) break;
      const cands = rankPlacements(run, {});
      if (!cands.length) break;
      // 只铺「不会把已有组合拆散」的单牌
      const pick = cands.find((x) => x.action !== 'swap');
      if (!pick) break;
      const res = run.placeFromHand(pick.hi, pick.r, pick.c);
      if (!res.ok) break;
      placed.push(res);
    }

    let clean = 0;
    while (run.hand.length > run.handSize && clean++ < 12) run.sellTile(worstHandIndex(run));

    // ④ 已经胡牌：继续冲更高番数（v1.8）
    if (Y.analyze(run.units).valid && run.hand.length) improveHan(run);

    return placed;
  }

  // 购买阶段：优先能补齐牌型的牌（手牌满时先卖掉最没用的一张）
  function shopPhase(run) {
    let guard = 0;
    while (guard++ < 24) {
      let bestOffer = -1;
      let bestVal = 0;
      run.shop.offers.forEach((o, i) => {
        if (o.sold) return;
        if (run.gold < o.price) return;
        const onBoard = run.countOnBoard(o.code);
        const inHand = run.countInHand(o.code);
        let val = onBoard >= 1 ? 5 + onBoard * 3 : 0;
        if (inHand >= 1) val += inHand * 2;
        val += run.runPotential(T.parseCode(o.code)) * 1.5;
        // 有钱时连「普通的牌」也买：囤牌才有机会凑成面子
        if (val <= 0 && run.gold > 12) val = 1.5;
        if (run.gold > 24) val += 1.2;
        if (val > bestVal) {
          bestVal = val;
          bestOffer = i;
        }
      });
      if (bestOffer < 0) break;
      if (run.gold - run.shop.offers[bestOffer].price < 1) break;
      // 手牌满了：钱多时也愿意「卖一张换一张」，让钱流动起来
      if (run.hand.length >= run.handSize) {
        const rich = run.gold > 30;
        if (bestVal < (rich ? 1.3 : 3)) break;
        const worst = worstHandIndex(run);
        if (worst < 0) break;
        run.sellTile(worst);
      }
      const r = run.buyOffer(bestOffer);
      if (!r.ok) break;
    }
    // 刷新（有钱且没有值得买的）
    let ref = 0;
    while (ref++ < 6 && run.gold > 14 && run.shop.offers.every((o) => o.sold) && run.gold >= run.shop.refreshCost) {
      const r = run.refreshShop();
      if (!r.ok) break;
      let guard2 = 0;
      while (guard2++ < 10) {
        let bought = false;
        for (let i = 0; i < run.shop.offers.length; i++) {
          const o = run.shop.offers[i];
          if (o.sold || run.gold < o.price || run.hand.length >= run.handSize) continue;
          if (run.buyOffer(i).ok) {
            bought = true;
            break;
          }
        }
        if (!bought) break;
      }
    }
    if (run.shop.relicOffer && !run.shop.relicOffer.sold && run.gold >= run.shop.relicOffer.price + 6) {
      run.buyRelic();
    }
  }

  // 事件：AI 按简单规则选择
  function eventPhase(run) {
    const ev = run.pendingEvent;
    if (!ev) return;
    let pick = ev.options.length - 1;
    for (let i = 0; i < ev.options.length; i++) {
      const opt = ev.options[i];
      const desc = opt.desc || '';
      if (/回复|遗物/.test(desc) && run.protectHp < run.protectMaxHp * 0.7) {
        pick = i;
        break;
      }
      if (/遗物/.test(desc) && run.protectHp > run.protectMaxHp * 0.5) {
        pick = i;
        break;
      }
      if (/金币/.test(desc) && !/失去|-/.test(desc)) {
        pick = i;
        break;
      }
    }
    run.chooseEvent(pick);
  }

  function rewardPhase(run) {
    const rw = run.reward;
    if (!rw || rw.pickedTile >= 0) return;
    let guard = 0;
    while (run.hand.length >= run.handSize && guard++ < 6) {
      const worst = worstHandIndex(run);
      if (worst < 0) break;
      run.sellHandAt(worst);
    }
    let best = -1;
    let bestVal = -1;
    rw.tiles.forEach((code, i) => {
      const v = run.countOnBoard(code) * 3 + run.countInHand(code) * 2 + run.runPotential(T.parseCode(code)) * 1.5;
      if (v > bestVal) {
        bestVal = v;
        best = i;
      }
    });
    if (best >= 0) run.stageTile(best);
    if (rw.relics && rw.relics.length && rw.pickedRelic < 0) run.stageRelic(0);
    run.confirmReward();
  }

  function playPrep(run) {
    shopPhase(run);
    arrange(run);
  }

  MJF.Auto = {
    shopPhase, arrange, rewardPhase, eventPhase, playPrep,
    rankPlacements, shapeScore, scorePlacement, isPathCell, tankOf, hasMerge, worstHandIndex,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
