/* 雀阵前线 - 胡牌判定与番型计算 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const T = MJF.Tiles;
  const C = MJF.Combos;

  const HAN_MULT = [
    [1, 1.3],
    [2, 1.7],
    [3, 2.2],
    [4, 2.8],
    [5, 3.5],
    [6, 4.3],
    [8, 5.6],
    [10, 7.0],
  ];

  function multForHan(han) {
    if (han <= 0) return 1;
    let prev = [1, 1.3];
    for (const row of HAN_MULT) {
      if (han === row[0]) return row[1];
      if (han < row[0]) {
        const t = (han - prev[0]) / (row[0] - prev[0]);
        return Math.round((prev[1] + t * (row[1] - prev[1])) * 100) / 100;
      }
      prev = row;
    }
    // 超过 10 番后缓慢外推
    const last = HAN_MULT[HAN_MULT.length - 1];
    return Math.round((last[1] + (han - last[0]) * 0.55) * 100) / 100;
  }

  // 面子的有效张数（杠按刻子算，占 3 席）
  function slotsOf(unit) {
    return C.KINDS[unit.kind].slots;
  }

  function meldsOf(units) {
    return units.filter((u) => u.kind === 'run' || u.kind === 'triplet' || u.kind === 'quad');
  }
  function pairsOf(units) {
    return units.filter((u) => u.kind === 'pair');
  }

  // 十三幺：13 张幺九牌各一张 + 其中一张成对（特殊胡法，不要求四面子一将）
  const YAOJIU_CODES = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'];
  /* 十三幺：13 种幺九牌各一张 + 其中一张成对（14 张，13 个"单位"）。
   *
   * v1.14 修 bug：旧实现只在 `pair` 分支校验了「必须是幺九牌」，
   * `single` 分支是 `have.add(code)` —— **任意单牌都被算进去了**。
   * 结果只要凑满「13 个不同款 + 1 对」就判十三幺。
   * 玩家截图里的 12 张散牌 + 南南（三条/六条/五条/二筒/五筒/八筒/一萬/七萬/中/西/白/發）
   * 正好 13 种不同款，于是被误判成十六番的十三幺。
   * 现在所有牌都必须是幺九，并且 13 种必须齐全。 */
  function isThirteenOrphans(units) {
    if (units.length !== 13) return false;
    const have = new Set();
    let pairs = 0;
    for (const u of units) {
      // 有面子就不算十三幺
      if (u.kind !== 'single' && u.kind !== 'pair') return false;
      const c = T.codeOf(u.tiles[0]);
      // 关键：单牌与对子**都**必须是幺九牌
      if (YAOJIU_CODES.indexOf(c) < 0) return false;
      have.add(c);
      if (u.kind === 'pair') pairs++;
    }
    return pairs === 1 && have.size === 13;
  }

  /* ==========================================================================
   * 特殊胡牌结构判定（v1.9 补齐）
   * --------------------------------------------------------------------------
   * 标准胡牌要求「四面子一将」，但麻将有若干**不遵循这个结构**的罕见胡法。
   * 这些都不能用 melds/pairs 统计来判断，必须单独写结构校验。
   * 每个函数返回 true 表示**结构成立**（可以和普通胡牌并存的情况另行处理）。
   * ========================================================================== */

  /* ==========================================================================
   * 「组合龙家族」的公共判定（v1.16 按 MCR 规则重写）
   * --------------------------------------------------------------------------
   * MCR 的 knitted 型牌型基于这 9 个数牌：
   *   一门取 1、4、7；另一门取 2、5、8；再一门取 3、6、9（三门互不相同，可任意指派）
   * 三个相关番种：
   *   组合龙 12 番 —— 这 9 张散牌 + 一组面子 + 一对将（11 个单位）
   *   全不靠 12 番 —— 14 张互不相同，数牌取自上面这 9 张（用 7~9 张），其余用字牌
   *   七星不靠 24 番 —— 全不靠且七种字牌齐全（字牌 7 张 + 数牌 7 张）
   *
   * 之前本作把这三个都写成了「同花色两两相差 ≥3」，那只是近似：
   * 1、4、8 满足「相差≥3」但不在 knitted 图案里，会被误判。
   * 现在改成严格按图案匹配。
   * ========================================================================== */

  // 三门花色指派 147 / 258 / 369 的 6 种排列
  const KNIT_PERMS = [
    { m: [1, 4, 7], p: [2, 5, 8], s: [3, 6, 9] },
    { m: [1, 4, 7], p: [3, 6, 9], s: [2, 5, 8] },
    { m: [2, 5, 8], p: [1, 4, 7], s: [3, 6, 9] },
    { m: [2, 5, 8], p: [3, 6, 9], s: [1, 4, 7] },
    { m: [3, 6, 9], p: [1, 4, 7], s: [2, 5, 8] },
    { m: [3, 6, 9], p: [2, 5, 8], s: [1, 4, 7] },
  ];

  // 某组数牌是否全部落在 knitted 图案里（返回命中的排列或 null）
  function matchKnitted(numbers) {
    for (const perm of KNIT_PERMS) {
      let ok = true;
      for (const t of numbers) {
        const group = perm[t.s];
        if (!group || group.indexOf(t.n) < 0) { ok = false; break; }
      }
      if (ok) return perm;
    }
    return null;
  }

  // 组合龙：9 张 knitted 散牌 + 1 组面子 + 1 组将牌（共 11 个单位、14 张）
  function isKnittedStraight(units) {
    const singles = units.filter((u) => u.kind === 'single');
    const melds = units.filter((u) => u.kind === 'run' || u.kind === 'triplet' || u.kind === 'quad');
    const pairs = units.filter((u) => u.kind === 'pair');
    if (singles.length !== 9 || melds.length !== 1 || pairs.length !== 1) return false;
    const nums = singles.map((u) => u.tiles[0]);
    if (nums.length !== 9) return false;
    // 九张必须是 9 种不同款
    const codes = new Set(nums.map((t) => T.codeOf(t)));
    if (codes.size !== 9) return false;
    const perm = matchKnitted(nums);
    if (!perm) return false;
    // 必须三门各占 3 张，正好用满一棵「龙」
    for (const s of ['m', 'p', 's']) {
      const cnt = nums.filter((t) => t.s === s).length;
      if (cnt !== 3) return false;
    }
    return true;
  }

  // 七星不靠：132 张里的 knitted 数牌取 7 张 + 七种字牌齐全
  // 全不靠：14 张互不相同，数牌取自 knitted 图案（7~9 张），字牌补足
  function knittedHonorsInfo(units) {
    const all = [];
    for (const u of units) for (const t of u.tiles) all.push(t);
    if (all.length !== 14) return null;
    const HONORS = ['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'];
    const seen = new Set();
    const numbers = [];
    let honors = 0;
    for (const t of all) {
      const code = T.codeOf(t);
      if (seen.has(code)) return null; // 14 张必须互不相同
      seen.add(code);
      if (t.s === 'z') {
        if (HONORS.indexOf(code) < 0) return null;
        honors++;
      } else if (t.s === 'm' || t.s === 'p' || t.s === 's') {
        numbers.push(t);
      } else {
        return null; // 花牌不参与
      }
    }
    // 数牌必须落在 knitted 图案里，且三门都用上（MCR 要求三门各取，不能缺门）
    if (!matchKnitted(numbers)) return null;
    const suitsUsed = new Set(numbers.map((t) => t.s));
    if (suitsUsed.size !== 3) return null;
    return { honors, numberCount: numbers.length };
  }

  // 全不靠：14 张互不相同、数牌取自 knitted 图案、字牌补足（5~7 张）
  function isThirteenUnrelated(units) {
    const info = knittedHonorsInfo(units);
    if (!info) return false;
    return info.numberCount >= 7 && info.numberCount <= 9;
  }

  // 七星不靠：七种字牌齐全 + 7 张 knitted 数牌
  function isSevenStars(units) {
    const info = knittedHonorsInfo(units);
    if (!info) return false;
    return info.honors === 7 && info.numberCount === 7;
  }

  /* 十八罗汉 / 四杠：和牌中有 4 组杠。
   * v1.11 修正：旧实现只数了「杠的个数 == 4」，完全没校验其余部分，
   * 导致「4 杠 + 1 张孤立单牌」（13 席、没有将牌）也会判成胡牌 —— 玩家实测截图暴露。
   * 正确结构：4 组杠（每组占 3 席 = 12 席）+ 1 组将牌（对子，占 2 席）= 14 席。
   * 杠按张数是 4×4+2 = 18 张，所以叫「十八罗汉」。 */
  function isEighteenArhats(units) {
    const quads = units.filter((u) => u.kind === 'quad');
    if (quads.length !== 4) return false;
    // 其余部分必须「刚好」是一组对子（将牌），不能是单牌、也不能再多别的组合
    const rest = units.filter((u) => u.kind !== 'quad');
    return rest.length === 1 && rest[0].kind === 'pair';
  }

  // 六六大顺 / 幺九刻满：用 4 组同花色连续顺子凑成的清一色（123 456 789 型）
  // 这里做的是更容易辨识的「一杯口式」：两组相同的顺子 + 其他面子
  function isPureDoubleRun(units) {
    const runs = {};
    for (const u of units) {
      if (u.kind !== 'run') continue;
      const key = C.sortTiles(u.tiles).map(T.codeOf).join('');
      runs[key] = (runs[key] || 0) + 1;
    }
    return Object.keys(runs).some((k) => runs[k] >= 2);
  }

  // 一杯口：恰好两组相同的顺子（和清一色的二杯口区分）
  function hasDoubleRun(units) {
    const runs = {};
    for (const u of units) {
      if (u.kind !== 'run') continue;
      const key = C.sortTiles(u.tiles).map(T.codeOf).join('');
      runs[key] = (runs[key] || 0) + 1;
    }
    const doubled = Object.keys(runs).filter((k) => runs[k] >= 2).length;
    return { doubled, pure: doubled >= 2 };
  }

  // 标准胡牌拆解校验（兜底）：4 面子 + 1 将
  function canDecompose(tiles) {
    if (tiles.length !== 14) return false;
    const counts = {};
    for (const t of tiles) {
      const k = T.codeOf(t);
      counts[k] = (counts[k] || 0) + 1;
    }
    const codes = Object.keys(counts).sort((a, b) => {
      const p = T.parseCode(a), q = T.parseCode(b);
      return T.SUIT_ORDER[p.s] * 100 + p.n - (T.SUIT_ORDER[q.s] * 100 + q.n);
    });
    for (const pk of codes) {
      if (counts[pk] < 2) continue;
      const rest = Object.assign({}, counts);
      rest[pk] -= 2;
      if (tryMelds(rest)) return true;
    }
    return false;
  }

  function tryMelds(counts) {
    let firstCode = null;
    for (const k of Object.keys(counts)) {
      if (counts[k] > 0) {
        if (!firstCode) firstCode = k;
        else {
          const p = T.parseCode(k), q = T.parseCode(firstCode);
          if (T.SUIT_ORDER[p.s] * 100 + p.n < T.SUIT_ORDER[q.s] * 100 + q.n) firstCode = k;
        }
      }
    }
    if (!firstCode) return true;
    const p = T.parseCode(firstCode);
    // 刻子
    if (counts[firstCode] >= 3) {
      counts[firstCode] -= 3;
      if (tryMelds(counts)) {
        counts[firstCode] += 3;
        return true;
      }
      counts[firstCode] += 3;
    }
    // 顺子
    if (p.s !== 'z' && p.s !== 'f' && p.n <= 7) {
      const c2 = p.s + (p.n + 1);
      const c3 = p.s + (p.n + 2);
      if (counts[c2] > 0 && counts[c3] > 0) {
        counts[firstCode]--;
        counts[c2]--;
        counts[c3]--;
        if (tryMelds(counts)) {
          counts[firstCode]++;
          counts[c2]++;
          counts[c3]++;
          return true;
        }
        counts[firstCode]++;
        counts[c2]++;
        counts[c3]++;
      }
    }
    return false;
  }

  // 检测番型（输入为场上的组合单位）
  function detectYaku(units) {
    const yaku = [];
    const melds = meldsOf(units);
    const pairs = pairsOf(units);
    const allUnits = units.slice();
    const tiles = [];
    for (const u of allUnits) {
      if (u.kind === 'quad') tiles.push(...u.tiles.slice(0, 3));
      else tiles.push(...u.tiles);
    }
    const suits = new Set(tiles.filter((t) => t.s === 'm' || t.s === 'p' || t.s === 's').map((t) => t.s));
    const hasHonor = tiles.some((t) => t.s === 'z');
    const hasTerminal = tiles.some((t) => T.isTerminal(t));
    const allHonor = tiles.every((t) => t.s === 'z');

    const pairsOnly = units.length === 7 && units.every((u) => u.kind === 'pair');
    const isSevenPairs = pairsOnly;
    // 是否存在真正的「面子」（顺子/刻子/杠）。七对子、十三幺都没有面子。
    const hasRealMelds = melds.length > 0;

    // 平和：**全部**由顺子组成、四种面子齐、无字牌。
    // 旧实现只判断 melds.every(run)，七对子/十三幺的 melds 是空数组，
    // every() 对空数组恒真 → 七对子被误算成平和（实测过）。
    const allRuns = hasRealMelds && melds.every((u) => u.kind === 'run');
    if (allRuns && melds.length >= 4 && !hasHonor && !pairsOnly) {
      yaku.push({
        key: 'pinghe',
        name: '平和',
        han: 1,
        desc: '全场攻速 +15%',
        bonus: { aspdMul: 0.15 },
      });
    }
    // 断幺九：不含一、九与字牌（任何牌型都适用，含七对子）
    if (!hasHonor && !hasTerminal) {
      yaku.push({
        key: 'duanyao',
        name: '断幺九',
        han: 1,
        desc: '攻击附带减速（控制入门）',
        bonus: { slowChance: 0.5, slowV: 0.18, slowDur: 1.4 },
      });
    }
    // 对对和：必须真的是「四组刻子/杠 + 将牌」，七对子不算
    if (!isSevenPairs && melds.length >= 4 && melds.every((u) => u.kind === 'triplet' || u.kind === 'quad')) {
      yaku.push({
        key: 'duiduihu',
        name: '对对和',
        han: 2,
        desc: '攻击附带 30% 破甲',
        bonus: { armorBreak: 0.3 },
      });
    }

    /* ===== v1.9 补齐：箭刻 / 风刻 / 小四喜（字牌刻子的基础番）=====
     * 之前中发白与东南西北的刻子完全不计番，做出来只有「基本胡 1 番」，
     * 这是胡牌机制里最大的一个缺口。 */
    const DRAGON_CODES = ['z5', 'z6', 'z7'];
    const WIND_CODES = ['z1', 'z2', 'z3', 'z4'];
    const dragonTriplets = DRAGON_CODES.filter((code) =>
      units.some((u) => (u.kind === 'triplet' || u.kind === 'quad') && u.tiles.every((t) => T.codeOf(t) === code))
    );
    const windTriplets = WIND_CODES.filter((code) =>
      units.some((u) => (u.kind === 'triplet' || u.kind === 'quad') && u.tiles.every((t) => T.codeOf(t) === code))
    );
    const dragonPair = DRAGON_CODES.some((code) =>
      units.some((u) => u.kind === 'pair' && u.tiles.every((t) => T.codeOf(t) === code))
    );
    const windPair = WIND_CODES.some((code) =>
      units.some((u) => u.kind === 'pair' && u.tiles.every((t) => T.codeOf(t) === code))
    );

    // 箭刻：每有一组中/发/白刻子 +1 番（最多 3 组）
    if (dragonTriplets.length) {
      yaku.push({
        key: 'jianke',
        name: '箭刻 ×' + dragonTriplets.length,
        han: dragonTriplets.length,
        desc: '每有一组中/发/白刻子 +1 番',
        bonus: { dragonTrue: 0.1 * dragonTriplets.length },
      });
    }
    // 风刻：每有一组东南西北刻子 +1 番
    if (windTriplets.length) {
      yaku.push({
        key: 'fengke',
        name: '风刻 ×' + windTriplets.length,
        han: windTriplets.length,
        desc: '每有一组风牌刻子 +1 番',
        bonus: { honorAuraMul: 0.5 * windTriplets.length },
      });
    }
    // 混一色 / 清一色 / 字一色
    if (allHonor) {
      yaku.push({
        key: 'ziyise',
        name: '字一色',
        han: 6,
        desc: '每 4 秒引发全屏真伤',
        bonus: { nuke: { interval: 4, power: 420 } },
      });
    } else if (suits.size === 1) {
      const suit = Array.from(suits)[0];
      if (hasHonor) {
        yaku.push({
          key: 'hunyise',
          name: '混一色',
          han: 2,
          desc: '本花色伤害 +18%',
          bonus: { suitBonus: { [suit]: 0.18 } },
        });
      } else {
        yaku.push({
          key: 'qingyise',
          name: '清一色',
          han: 4,
          desc: '本花色伤害 +28%',
          bonus: { suitBonus: { [suit]: 0.28 } },
        });
      }
    }
    /* 三暗刻已移到 analyze() 的「国标查漏补缺」段统一处理（v1.14）：
     * 玩家指出「只需要三组刻子，没有『无顺子』的限制」，原来的 !hasRun 判断是错的。
     * 另外原来的 bonus.tripletMul 没有任何代码消费（死字段），已改成 dmgMul。 */
    /* 五门齐：万/筒/条/风/箭 五门都要有**面子或将牌**，不是「有这张牌」。
     * v1.14 修 bug：v1.13 写的是 `tiles.some(t => t.s === 'm')` ——
     * 只要手里有一张万子就算「有万门」，于是「12 张散牌 + 一对」这种根本没成牌的局面
     * 也能吃到五门齐 3 番（玩家截图里 面子 0/4 却显示「五门齐 +3」就是这个）。
     * 正确规则：四组面子 + 将牌里，每一组都要分属不同的门类。 */
    if (!isSevenPairs) {
      const cats5 = new Set();
      for (const u of units) {
        if (u.kind === 'single') continue;
        const t = u.tiles[0];
        if (t.s === 'z') cats5.add(t.n <= 4 ? 'wind' : 'dragon');
        else cats5.add(t.s);
      }
      if (cats5.size === 5) {
        yaku.push({
          key: 'fuwuxi',
          name: '五门齐',
          han: 3,
          desc: '五种门类齐全：伤害 +20%',
          // goldMul 之前也是没人消费的死字段，去掉，只留真正生效的增伤
          bonus: { dmgMul: 0.20 },
        });
      }
    }
    // 三色同顺
    const runStarts = {};
    for (const u of melds) {
      if (u.kind !== 'run') continue;
      const s = C.sortTiles(u.tiles)[0];
      const key = s.n;
      runStarts[key] = runStarts[key] || new Set();
      runStarts[key].add(s.s);
    }
    for (const k of Object.keys(runStarts)) {
      if (runStarts[k].size >= 3) {
        yaku.push({
          key: 'sanshoku',
          name: '三色同顺',
          han: 2,
          desc: '普攻同时攻击 3 个目标',
          bonus: { minTargets: 3 },
        });
        break;
      }
    }
    // 一气贯通
    for (const suit of ['m', 'p', 's']) {
      const need = [1, 4, 7];
      const ok = need.every((n) =>
        melds.some((u) => {
          if (u.kind !== 'run') return false;
          const s = C.sortTiles(u.tiles)[0];
          return s.s === suit && s.n === n;
        })
      );
      if (ok) {
        yaku.push({
          key: 'yikiguantong',
          name: '一气贯通',
          han: 2,
          desc: '攻击穿透，射程 +1',
          bonus: { pierce: true, rangeAdd: 1 },
        });
        break;
      }
    }

    // ===== 高级番型（v0.8 补充）=====

    // 七对子：7 个对子（14 席，全部对子）
    if (units.length === 7 && units.every((u) => u.kind === 'pair')) {
      yaku.push({
        key: 'qiduizi',
        name: '七对子',
        han: 4,
        desc: '每次攻击额外触发一次伤害',
        bonus: { doubleHit: true },
      });
    }

    /* ===== v1.10 新增番型（第一批：结构类）===== */

    // 「全部为幺九/字牌」在多个番型里都要用，提前算好（否则会踩 TDZ）
    const allOldTiles = tiles.every((t) => T.isTerminal(t) || t.s === 'z');

    // 混全带幺九之外的两个「全」：先算好每组的形态，供多个番型共用
    const runList = melds.filter((u) => u.kind === 'run');
    const tripList = melds.filter((u) => u.kind === 'triplet' || u.kind === 'quad');

    // 平和之外最常见的入门番：役牌以外的「全带」家族已在上方处理，这里补一色三节高
    // 一色三节高：同花色三组数字连续的刻子（如 333 444 555）
    // 若已经满足一色四节高（更高），就不再给一色三节高（v1.10 互斥）
    {
      const bySuit = {};
      for (const u of tripList) {
        const t = C.sortTiles(u.tiles)[0];
        if (t.s === 'z') continue;
        (bySuit[t.s] = bySuit[t.s] || new Set()).add(t.n);
      }
      let found = false;
      let fourFound = false;
      for (const s of Object.keys(bySuit)) {
        const nums = Array.from(bySuit[s]).sort((a, b) => a - b);
        for (let i = 0; i + 2 < nums.length; i++) {
          if (nums[i + 1] === nums[i] + 1 && nums[i + 2] === nums[i] + 2) found = true;
        }
        for (let i = 0; i + 3 < nums.length; i++) {
          if (nums[i + 1] === nums[i] + 1 && nums[i + 2] === nums[i] + 2 && nums[i + 3] === nums[i] + 3) fourFound = true;
        }
      }
      if (found && !fourFound) {
        yaku.push({
          key: 'sanlianke',
          name: '一色三节高',
          han: 2,
          // v1.22：控制流 —— 攻速之外再给眩晕时长
          desc: '同花色三组连续刻子：攻速 +20%、眩晕时长 +25%',
          bonus: { aspdMul: 0.2, stunDurMul: 0.25 },
        });
      }
    }

    // 一杯口已单独处理；这里补「一气通贯」的刻子版：一色三节高已覆盖，跳过

    // 混全带幺九（混全带）：每组面子与将牌都含幺九/字牌，但非全部为幺九
    // —— 与「全带幺」不同：全带幺只看是否含幺九，混全带额外要求含字牌
    // 为避免两套规则打架，这里给「全带幺 + 含字牌」追加一档更高番的组合形态。
    {
      const allHaveTerm = units.every((u) => u.tiles.some((t) => T.isTerminal(t) || t.s === 'z'));
      const hasHonorInHand = tiles.some((t) => t.s === 'z');
      if (allHaveTerm && hasHonorInHand && !allOldTiles && !pairsOnly && units.length >= 5) {
        yaku.push({
          key: 'hunquandai',
          name: '混全带幺九',
          han: 3,
          desc: '每组都带幺九或字牌：对精英与首领伤害再 +25%',
          bonus: { eliteDmg: 0.25 },
        });
      }
    }

    // 一色三节高 / 混全带 之外的「刻子系」：一色四节高（同花色四组连续刻子，极难）
    {
      const bySuit = {};
      for (const u of tripList) {
        const t = C.sortTiles(u.tiles)[0];
        if (t.s === 'z') continue;
        (bySuit[t.s] = bySuit[t.s] || new Set()).add(t.n);
      }
      let four = false;
      for (const s of Object.keys(bySuit)) {
        const nums = Array.from(bySuit[s]).sort((a, b) => a - b);
        for (let i = 0; i + 3 < nums.length; i++) {
          if (nums[i + 1] === nums[i] + 1 && nums[i + 2] === nums[i] + 2 && nums[i + 3] === nums[i] + 3) {
            four = true;
            break;
          }
        }
        if (four) break;
      }
      if (four) {
        yaku.push({
          key: 'silianke',
          name: '一色四节高',
          han: 8,
          desc: '同花色四组连续刻子：刻子伤害 +55%，攻速 +25%',
          bonus: { aspdMul: 0.25, dmgMul: 0.55 },
        });
      }
    }

    /* ===== v1.10 新增番型（第二批：数牌形态类）===== */

    // 纯全带幺九：每组的顺子/刻子都含 1 或 9，且不含字牌（比混全带更严格）
    // 与「清老头」互斥：清老头是「全部只有 1/9」更极端的形态，已在 analyze 里给更高番。
    const chunQuanDai = (() => {
      const allHaveTerm = units.every((u) => u.tiles.some((t) => T.isTerminal(t)));
      const onlyTerminals = tiles.every((t) => T.isTerminal(t));
      return allHaveTerm && !hasHonor && !pairsOnly && units.length >= 5 && !onlyTerminals;
    })();
    if (chunQuanDai) {
      yaku.push({
        key: 'chunquandai',
        name: '纯全带幺九',
        han: 4,
        desc: '每组都带 1 或 9：伤害 +30%，对精英首领 +30%',
        bonus: { dmgMul: 0.3, eliteDmg: 0.3 },
      });
    }

    // 全带五（国标 16 番）：每组面子与将牌都含 5，且不含字牌
    // v1.17 加回：玩家指出这是国标番种，之前按自己要求去掉是错的。
    {
      const hasHonorTile = tiles.some((t) => t.s === 'z');
      const allHasFive =
        units.length === 5 &&
        units.every((u) => u.tiles.some((t) => t.n === 5 && (t.s === 'm' || t.s === 'p' || t.s === 's')));
      if (allHasFive && !hasHonorTile && !isSevenPairs) {
        yaku.push({
          key: 'quandaiwu',
          name: '全带五',
          han: 3,
          desc: '每组面子和将牌都含 5：伤害 +45%、射程 +0.5',
          bonus: { dmgMul: 0.45, rangeAdd: 0.5 },
        });
      }
    }

    // 三色同刻：三种花色各有一组数字相同的刻子/杠
    {
      const tripByNum = {};
      for (const u of melds) {
        if (u.kind !== 'triplet' && u.kind !== 'quad') continue;
        const t = C.sortTiles(u.tiles)[0];
        if (t.s === 'z') continue;
        tripByNum[t.n] = tripByNum[t.n] || new Set();
        tripByNum[t.n].add(t.s);
      }
      let foundTrip = false;
      for (const n of Object.keys(tripByNum)) {
        if (tripByNum[n].size >= 3) {
          foundTrip = true;
          break;
        }
      }
      if (foundTrip) {
        yaku.push({
          key: 'sanshokuDoukou',
          name: '三色同刻',
          han: 3,
          // v1.22：玩家要求的「控制流放大」—— 三色同刻从增伤改成强化眩晕
          desc: '眩晕概率 +15%、眩晕时长 +30%',
          bonus: { stunChanceAdd: 0.15, stunDurMul: 0.3 },
        });
      }
    }

    // 「全带幺」在 v1.10 被拆成了更精确的两档，这里不再单独判定：
    //   · 每组含幺九且含字牌 → 混全带幺九（3 番）
    //   · 每组含幺九且不含字牌 → 纯全带幺九（4 番）
    // 原来的「全带幺」在逻辑上必然被这两者之一覆盖，留着只是一段永远不会
    // 命中的死代码（v1.10 实测确认），所以移除。
    // 保留一个宽松兜底：如果还没拿到任何「全带」档，但确实每组都含幺九/字牌，
    // 给一档 1 番的基础补偿，避免极端边角牌型掉进「基本胡」。
    {
      const allHaveTerminal = units.every((u) => u.tiles.some((t) => T.isTerminal(t) || t.s === 'z'));
      const alreadyHas = yaku.some((y) => y.key === 'chunquandai' || y.key === 'hunquandai' || y.key === 'hunlaotou');
      if (allHaveTerminal && units.length >= 5 && !allOldTiles && !pairsOnly && !alreadyHas) {
        yaku.push({
          key: 'quandaiyao',
          name: '全带幺',
          han: 1,
          desc: '每组都含幺九或字牌：对精英与首领伤害 +20%',
          bonus: { eliteDmg: 0.2 },
        });
      }
    }

    // 混老头：全部由幺九与字牌组成（比全带幺更极端，两者互斥）
    // 但「全部是字牌」时不该再算混老头 —— 那是字一色，字一色更高。
    // v1.10：全部是「数牌幺九」时也不该算混老头 —— 那是清老头（在 analyze 里判定），
    //        两者互斥，否则「111 999 111 999 11」会同时吃混老头 + 清老头。
    const allNumberTerminals = tiles.every((t) => T.isTerminal(t));
    if (allOldTiles && !allHonor && !allNumberTerminals && !pairsOnly && hasRealMelds) {
      yaku.push({
        key: 'hunlaotou',
        name: '混老头',
        han: 4,
        desc: '攻击附带 35% 破甲、额外真伤与中毒',
        bonus: { armorBreak: 0.35, trueDmg: 0.1, poisonChance: 0.35, poisonDps: 0.05 },
      });
    }

    /* ===== v1.7 新增番型：稀有牌型给超额收益（反馈建议）===== */

    // 大三元：中/发/白三组刻子齐全（比小三元更极端，两者互斥）
    {
      const dragons = ['z5', 'z6', 'z7'];
      const tripDragonCodes = dragons.filter((d) =>
        units.some((u) => (u.kind === 'triplet' || u.kind === 'quad') && u.tiles.every((t) => T.codeOf(t) === d))
      );
      if (tripDragonCodes.length >= 3) {
        yaku.push({
          key: 'dasanyuan',
          name: '大三元',
          han: 9,
          // v1.22（玩家要求）：三元改成「按金币数量增伤」—— 金币越厚，三元越猛
          desc: '三组箭刻齐：每 100 金 +5% 伤害（字牌真伤 ×2）',
          bonus: { dragonTrue: 0.6, honorAuraMul: 1, goldDmgPer100: 0.05 },
        });
      }
    }

    // 小三元：两组字牌刻子 + 一组字牌对子（中发白里凑出两组刻子 + 一对）
    // 与「大三元」互斥（大三元已包含全部三组刻子）
    {
      const dragons = ['z5', 'z6', 'z7'];
      let tripDragon = 0;
      let pairDragon = 0;
      for (const d of dragons) {
        const trip = units.some(
          (u) => (u.kind === 'triplet' || u.kind === 'quad') && u.tiles.every((t) => T.codeOf(t) === d)
        );
        if (trip) tripDragon++;
        const pair = units.some((u) => u.kind === 'pair' && u.tiles.every((t) => T.codeOf(t) === d));
        if (pair) pairDragon++;
      }
      if (tripDragon === 2 && pairDragon >= 1) {
        yaku.push({
          key: 'xiaosanyuan',
          name: '小三元',
          han: 5,
          // v1.22：小三元同样吃金币增伤，比例只有大三元的一半
          desc: '两组箭刻 + 箭牌对：每 100 金 +3% 伤害（字牌光环翻倍）',
          bonus: { dragonTrue: 0.3, honorAuraMul: 1, goldDmgPer100: 0.03 },
        });
      }
    }

    // 大四喜：四组风牌刻子（东南西北）
    {
      const winds = ['z1', 'z2', 'z3', 'z4'];
      const tripWinds = winds.filter((w) =>
        units.some((u) => (u.kind === 'triplet' || u.kind === 'quad') && u.tiles.every((t) => T.codeOf(t) === w))
      ).length;
      if (tripWinds >= 4) {
        yaku.push({
          key: 'dasixi',
          name: '大四喜',
          han: 10,
          desc: '全场攻速 +35%、伤害 +25%，字牌光环翻倍，眩晕概率 +15%',
          bonus: { aspdMul: 0.35, dmgMul: 0.25, honorAuraMul: 1, stunChanceAdd: 0.15 },
        });
      } else if (tripWinds >= 3 && !isSevenPairs) {
        // 小四喜：三组风刻 + 一对风牌
        const pairWind = winds.some((w) => units.some((u) => u.kind === 'pair' && u.tiles.every((t) => T.codeOf(t) === w)));
        if (pairWind) {
          yaku.push({
            key: 'xiaosixi',
            name: '小四喜',
            han: 7,
            desc: '全场攻速 +20%、伤害 +18%，眩晕概率 +10%',
            bonus: { aspdMul: 0.2, dmgMul: 0.18, stunChanceAdd: 0.1 },
          });
        }
      }
    }

    // 九莲宝灯：同一花色 1112345678999（14 张，仅清一色时可能）
    {
      const okJiulian = (() => {
        if (units.length !== 5) return false;
        const suitsSet = new Set(tiles.map((t) => t.s));
        if (suitsSet.size !== 1) return false;
        const suit = tiles[0].s;
        if (suit === 'z') return false;
        const counts = {};
        for (const t of tiles) counts[t.n] = (counts[t.n] || 0) + 1;
        // 1、9 各 3 张，2-8 各 1 张，但 14 张里会多一张（任意 1-9 再 +1）
        const base = { 1: 3, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 3 };
        let extra = 0;
        for (let n = 1; n <= 9; n++) {
          const c = counts[n] || 0;
          const b = base[n];
          if (c < b) return false;
          extra += c - b;
        }
        return extra === 1;
      })();
      if (okJiulian) {
        yaku.push({
          key: 'jiulianbaodeng',
          name: '九莲宝灯',
          han: 12,
          desc: '攻击穿透全场并溅射，伤害 +60%',
          bonus: { dmgMul: 0.6, pierce: true, minTargets: 5 },
        });
      }
    }

    // 十三幺（十三幺九）：1/9 与三张字牌的对子 + 十三种幺九牌
    if (isThirteenOrphans(units)) {
      yaku.push({
        key: 'shisanyao',
        name: '十三幺',
        han: 13,
        desc: '对精英与首领伤害 +120%，全场伤害 +70%',
        bonus: { dmgMul: 0.7, eliteDmg: 1.2 },
      });
    }

    return { yaku, tiles };
  }

  // 主分析入口
  function analyze(units) {
    const melds = meldsOf(units);
    const pairs = pairsOf(units);
    const singles = units.filter((u) => u.kind === 'single');
    let slots = 0;
    for (const u of units) slots += slotsOf(u);

    const tiles = [];
    for (const u of units) {
      if (u.kind === 'quad') tiles.push(...u.tiles.slice(0, 3));
      else tiles.push(...u.tiles);
    }

    let reason = '';
    let structural = false;
    const orphans = isThirteenOrphans(units);
    // v1.9：特殊胡牌结构（不遵循四面子一将）
    const special = {
      sevenStars: isSevenStars(units),
      thirteenUnrelated: isThirteenUnrelated(units),
      arhats: isEighteenArhats(units),
      // v1.16：组合龙是「9 张散牌 + 一面子 + 一将」的结构，之前误写成「三组顺子」
      knitted: isKnittedStraight(units),
    };
    const hasSpecial =
      special.sevenStars || special.thirteenUnrelated || special.arhats || special.knitted;

    if (orphans || hasSpecial) {
      structural = true;
    } else if (singles.length > 0) reason = '有 ' + singles.length + ' 张单牌未组合';
    else if (slots < 14) reason = '场上 ' + slots + '/14 席，还需 ' + (14 - slots) + ' 席';
    else if (slots > 14) reason = '超出 14 席';
    else if (melds.length === 4 && pairs.length === 1) structural = true;
    // 七对子：7 组对子同样是合法牌型（特殊胡法）
    else if (units.length === 7 && units.every((u) => u.kind === 'pair')) structural = true;
    else reason = '需要四组面子 + 一组将牌（或七对子 / 十三幺 / 七星不靠 / 十三不靠 / 十八罗汉）';
    if (!structural && !reason) reason = '牌型不成立';

    let valid = structural;
    // 兜底：标准拆解
    if (!valid && slots === 14 && singles.length === 0) {
      if (canDecompose(tiles)) valid = true;
    }

    const res = {
      valid,
      reason: valid ? '' : reason,
      melds: melds.length,
      pairs: pairs.length,
      singles: singles.length,
      slots,
      tiles,
      han: 0,
      mult: 1,
      yaku: [],
      bonus: {},
    };

    if (valid) {
      const det = detectYaku(units);
      let han = 0;
      for (const y of det.yaku) han += y.han;
      // 特殊牌型：即使没触发常规番型，也必须有自己的番数（不能退化成「基本胡 1 番」）
      const specialYaku = [];
      /* v1.17：玩家要求「两种不靠的番数按国标换算，在特殊效果里补强」。
       * 换算后七星不靠 7 番（倍率 5.35，原 12 番是 8.10）、十三不靠 4 番（2.80，原 8 番是 5.60），
       * 番数掉下来的输出缺口全部由 bonus 补：高倍率增伤 + 高攻速 + 按攻击力结算的真伤。
       * 散牌牌型的面板攻击天生低于成型面子，所以这两档的 bonus 明显重于同番数的常规番种。 */
      if (special.sevenStars) {
        specialYaku.push({
          key: 'qixingbukao',
          name: '七星不靠',
          han: 7,
          desc: '散牌牌型：伤害 +230%、攻速 +95%、真伤 +75%，穿透并同时打 4 个目标',
          bonus: { dmgMul: 2.3, aspdMul: 0.95, trueDmg: 0.75, pierce: true, minTargets: 4 },
        });
      }
      // 十三不靠是七星不靠的宽松版，两者互斥（七星不靠已包含其全部条件）
      if (special.thirteenUnrelated && !special.sevenStars) {
        specialYaku.push({
          key: 'shisanbukao',
          name: '十三不靠',
          han: 4,
          desc: '散牌牌型：伤害 +150%、攻速 +70%、真伤 +45%',
          bonus: { dmgMul: 1.5, aspdMul: 0.7, trueDmg: 0.45 },
        });
      }
      if (special.arhats) {
        specialYaku.push({
          key: 'shibaluohan',
          name: '十八罗汉',
          han: 16,
          desc: '四杠齐开：全场伤害 +90%，对精英首领 +80%，攻击穿透',
          bonus: { dmgMul: 0.9, eliteDmg: 0.8, pierce: true },
        });
      }
      // 组合龙（v1.16 按 MCR 重写）：九张 knitted 散牌 + 一面子 + 一将
      if (special.knitted) {
        specialYaku.push({
          key: 'zuhelong',
          name: '组合龙',
          han: 4,
          desc: '九张散牌组成的三色龙：伤害 +40%、射程 +1、攻击可弹射',
          bonus: { dmgMul: 0.4, rangeAdd: 1, bounceChance: 0.45, bounceCount: 1 },
        });
      }
      // 一杯口 / 二杯口（两组及以上相同顺子）
      const dr = hasDoubleRun(units);
      if (dr.doubled >= 1) {
        if (dr.pure) {
          specialYaku.push({
            key: 'erbeikou',
            name: '二杯口',
            han: 3,
            desc: '两组相同顺子：攻击弹射两个目标',
            bonus: { bounceChance: 0.55, bounceCount: 2, bounceV: 0.45 },
          });
        } else {
          specialYaku.push({
            key: 'yibeikou',
            name: '一杯口',
            han: 1,
            desc: '两组相同顺子：攻击有概率弹射',
            bonus: { bounceChance: 0.35, bounceCount: 1, bounceV: 0.4 },
          });
        }
      }

      /* ===== v1.10 新增：第三批（更罕见的组合形态）===== */

      // analyze() 作用域内可用的判定（不能引用 detectYaku 的局部变量）
      const isSevenPairsHere = units.length === 7 && units.every((u) => u.kind === 'pair');
      const hasAnyMeldHere = units.some((u) => u.kind === 'run' || u.kind === 'triplet' || u.kind === 'quad');

      // 绿一色：只由「条子 2/3/4/6/8」与「发财」组成（牌面全绿）
      // 这是标准麻将里的役满，辨识度极高，不依赖面子形态。
      {
        const GREEN = ['s2', 's3', 's4', 's6', 's8', 'z6'];
        const onlyGreen = tiles.every((t) => GREEN.indexOf(T.codeOf(t)) >= 0);
        if (onlyGreen && tiles.length >= 14) {
          specialYaku.push({
            key: 'lvyise',
            name: '绿一色',
            han: 11,
            desc: '全场伤害 +30%，攻速 +25%，攻击附带真伤与中毒',
            bonus: { dmgMul: 0.3, aspdMul: 0.25, trueDmg: 0.15, poisonChance: 0.7, poisonDps: 0.1 },
          });
        }
      }

      // 九莲宝灯（纯正）：1112345678999 + 任意一张同花色，且是清一色
      // 已在 detectYaku 里有基础版，这里只补「纯正九莲」的额外标识
      // （不重复计番，仅用于图鉴提示，故不 push）

      // 清老头：全部由幺九牌组成（不含字牌）
      // 与混老头互斥（混老头可含字牌，清老头完全不含）；也比纯全带更极端。
      {
        const onlyTerminals = tiles.every((t) => T.isTerminal(t));
        const noHonorInSet = !tiles.some((t) => t.s === 'z');
        if (onlyTerminals && noHonorInSet && !isSevenPairsHere && hasAnyMeldHere) {
          specialYaku.push({
            key: 'qinglaotou',
            name: '清老头',
            han: 10,
            desc: '全部由 1、9 组成：伤害 +75%，对精英首领 +60%，破甲 40%，攻击附带中毒',
            bonus: { dmgMul: 0.75, eliteDmg: 0.6, armorBreak: 0.4, poisonChance: 0.6, poisonDps: 0.08 },
          });
        }
      }

      // 大七星：七对子，且**七种字牌各成一对**（照片/规则已核实）。
      // v1.12 及之前写成 `honorPairCodes.length >= 6`（六种就成立），是错的。
      {
        const HONOR_PAIRS = ['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'];
        const honorPairCodes = HONOR_PAIRS.filter((code) =>
          units.some((u) => u.kind === 'pair' && u.tiles.every((t) => T.codeOf(t) === code))
        );
        if (isSevenPairsHere && honorPairCodes.length === 7) {
          specialYaku.push({
            key: 'daqixing',
            name: '大七星',
            han: 13,
            desc: '七种字牌各成一对：字牌光环 ×2，全场伤害 +65%',
            bonus: { honorAuraMul: 2, dmgMul: 0.65 },
          });
        }
      }

      // 连七对：同一花色成七连对（11223344556677）—— 国标 88 番
      {
        if (isSevenPairsHere && units.length === 7 && units.every((u) => u.kind === 'pair')) {
          const codes = units.map((u) => T.codeOf(u.tiles[0]));
          const suits = new Set(codes.map((c) => c[0]));
          if (suits.size === 1 && !suits.has('z') && !suits.has('f')) {
            const nums = codes.map((c) => parseInt(c.slice(1), 10)).sort((a, b) => a - b);
            let consecutive = true;
            for (let i = 1; i < nums.length; i++) {
              if (nums[i] !== nums[i - 1] + 1) {
                consecutive = false;
                break;
              }
            }
            if (consecutive) {
              specialYaku.push({
                key: 'lianliudui',
                name: '连七对',
                han: 12,
                desc: '同花色七连对：伤害 +70%、攻速 +35%',
                bonus: { dmgMul: 0.70, aspdMul: 0.35 },
              });
            }
          }
        }
      }


      /* ===== v1.14 对照国标查漏补缺（结构类）=====
       * 这一批全部是「看牌面形态就能判」的国标番种，不需要鸣牌 / 自摸 / 花牌机制。
       * 三暗刻的判定也在这一版修了：玩家指出「只需要三组刻子，没有『无顺子』的限制」。
       */
      {
        const codeOf2 = (t) => T.codeOf(t);
        const allCodes = tiles.map(codeOf2);
        const runUnits = melds.filter((u) => u.kind === 'run');
        const tripUnits = melds.filter((u) => u.kind === 'triplet' || u.kind === 'quad');
        // 顺子的起点集合：{ suit: Set(起点数字) }
        const runStarts = {};
        for (const u of runUnits) {
          const lo = C.sortTiles(u.tiles)[0];
          (runStarts[lo.s] = runStarts[lo.s] || new Set()).add(lo.n);
        }
        // 刻子的数字集合：{ suit: Set(数字) }
        const tripNums = {};
        for (const u of tripUnits) {
          const t = C.sortTiles(u.tiles)[0];
          if (t.s === 'z') continue;
          (tripNums[t.s] = tripNums[t.s] || new Set()).add(t.n);
        }
        const numsOf = (arr) => arr.map((t) => t.n);

        // ---- 数字范围类（全大 / 全中 / 全小 / 大于五 / 小于五 / 全双刻）----
        if (!isSevenPairsHere) {
          const ns = numsOf(tiles.filter((t) => t.s !== 'z' && t.s !== 'f'));
          const hasHonorTile = tiles.some((t) => t.s === 'z');
          if (!hasHonorTile && ns.length === tiles.length) {
            const allIn = (lo, hi) => ns.every((n) => n >= lo && n <= hi);
            if (allIn(7, 9)) {
              specialYaku.push({ key: 'quandaxiao', name: '全大', han: 8, desc: '全部由 7/8/9 组成：伤害 +50%', bonus: { dmgMul: 0.5 } });
            }
            if (allIn(4, 6)) {
              specialYaku.push({ key: 'quanzhong', name: '全中', han: 8, desc: '全部由 4/5/6 组成：伤害 +50%', bonus: { dmgMul: 0.5 } });
            }
            if (allIn(1, 3)) {
              specialYaku.push({ key: 'quanxiao', name: '全小', han: 8, desc: '全部由 1/2/3 组成：伤害 +50%', bonus: { dmgMul: 0.5 } });
            }
            if (allIn(6, 9)) {
              specialYaku.push({ key: 'dayuwu', name: '大于五', han: 5, desc: '全部为 6~9：伤害 +30%', bonus: { dmgMul: 0.3 } });
            }
            if (allIn(1, 4)) {
              specialYaku.push({ key: 'xiaoyuwu', name: '小于五', han: 5, desc: '全部为 1~4：伤害 +30%', bonus: { dmgMul: 0.3 } });
            }
          }
          // 全双刻：四组刻子全是偶数
          if (tripUnits.length === 4 && tripUnits.every((u) => {
            const t = C.sortTiles(u.tiles)[0];
            return t.s !== 'z' && t.n % 2 === 0;
          })) {
            specialYaku.push({ key: 'quanshuangke', name: '全双刻', han: 7, desc: '全部由 2/4/6/8 刻子组成：攻速 +30%', bonus: { aspdMul: 0.3 } });
          }
        }

        // ---- 同色步高 / 同顺（玩家点名要的「步步高」在这里）----
        {
          // 一色四步高：同色四组顺子，起点依次 +1
          const bugao = (suit, need) => {
            const set = runStarts[suit];
            if (!set) return false;
            const arr = Array.from(set).sort((a, b) => a - b);
            for (const start of arr) {
              let ok = true;
              for (let k = 0; k < need; k++) if (!set.has(start + k)) { ok = false; break; }
              if (ok) return true;
            }
            return false;
          };
          let hasFourBugao = false;
          let hasThreeBugao = false;
          for (const suit of Object.keys(runStarts)) {
            if (bugao(suit, 4)) hasFourBugao = true;
            if (bugao(suit, 3)) hasThreeBugao = true;
          }
          if (hasFourBugao) {
            specialYaku.push({ key: 'yisesibugao', name: '一色四步高', han: 9, desc: '同色四组递增顺子：伤害 +45%、攻速 +25%、命中可爆炸', bonus: { dmgMul: 0.45, aspdMul: 0.25, explodeChance: 0.3, explodeV: 0.3, explodeR: 1.4 } });
          }
          if (hasThreeBugao) {
            specialYaku.push({ key: 'yisesanbugao', name: '一色三步高', han: 6, desc: '同色三组递增顺子（步步高）：伤害 +25%、攻速 +20%、攻击可弹射', bonus: { dmgMul: 0.25, aspdMul: 0.2, bounceChance: 0.3, bounceCount: 1, bounceV: 0.4 } });
          }
          // 一色三同顺 / 一色四同顺：同色顺子完全相同
          let sameRunMax = 0;
          for (const suit of Object.keys(runStarts)) {
            for (const st of runStarts[suit]) {
              // 数这一起点的顺子有多少组（按 units 计，不按集合）
              const cnt = runUnits.filter((u) => {
                const lo = C.sortTiles(u.tiles)[0];
                return lo.s === suit && lo.n === st;
              }).length;
              if (cnt > sameRunMax) sameRunMax = cnt;
            }
          }
          if (sameRunMax >= 4) {
            specialYaku.push({ key: 'yisesitongshun', name: '一色四同顺', han: 11, desc: '同色四组相同顺子：伤害 +60%、攻速 +30%、弹射两个目标', bonus: { dmgMul: 0.6, aspdMul: 0.3, bounceChance: 0.6, bounceCount: 2, bounceV: 0.45 } });
          }
          if (sameRunMax >= 3) {
            specialYaku.push({ key: 'yisesantongshun', name: '一色三同顺', han: 8, desc: '同色三组相同顺子：伤害 +45%、攻速 +22%、攻击可弹射', bonus: { dmgMul: 0.45, aspdMul: 0.22, bounceChance: 0.35, bounceCount: 1, bounceV: 0.4 } });
          }
        }

        // ---- 花龙 / 三色步高 / 三色三节高 ----
        // 组合龙是「九张散牌」结构，不走这里，单独在下面判（v1.16 修）
        {
          const hasRunAt = (suit, start) => !!(runStarts[suit] && runStarts[suit].has(start));
          const suits3 = ['m', 'p', 's'];
          const perms = [
            [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0],
          ];
          // 花龙：三色各一组 123 / 456 / 789
          const HUALLONG = [1, 4, 7];
          let huaLong = false;
          for (const perm of perms) {
            let ok = true;
            for (let i = 0; i < 3; i++) if (!hasRunAt(suits3[perm[i]], HUALLONG[i])) { ok = false; break; }
            if (ok) { huaLong = true; break; }
          }
          if (huaLong) {
            specialYaku.push({ key: 'hualong', name: '花龙', han: 5, desc: '三色 123/456/789：伤害 +30%、攻速 +15%', bonus: { dmgMul: 0.3, aspdMul: 0.15 } });
          }
          // 三色三步高：三色各一组顺子，起点依次 +1（如 123/234/345 分属三门）
          let sanseBugao = false;
          for (const perm of perms) {
            for (let st = 1; st <= 7; st++) {
              let ok = true;
              for (let i = 0; i < 3; i++) if (!hasRunAt(suits3[perm[i]], st + i)) { ok = false; break; }
              if (ok) { sanseBugao = true; break; }
            }
            if (sanseBugao) break;
          }
          if (sanseBugao) {
            specialYaku.push({ key: 'sansesanbugao', name: '三色三步高', han: 4, desc: '三色递增顺子：伤害 +20%、攻速 +15%', bonus: { dmgMul: 0.2, aspdMul: 0.15 } });
          }
          // 三色三节高：三色各一组刻子，数字依次 +1
          let sanseSanjie = false;
          for (const perm of perms) {
            for (let st = 1; st <= 7; st++) {
              let ok = true;
              for (let i = 0; i < 3; i++) {
                const s = suits3[perm[i]];
                if (!(tripNums[s] && tripNums[s].has(st + i))) { ok = false; break; }
              }
              if (ok) { sanseSanjie = true; break; }
            }
            if (sanseSanjie) break;
          }
          if (sanseSanjie) {
            specialYaku.push({ key: 'sansesanjie', name: '三色三节高', han: 4, desc: '三色递增刻子：伤害 +22%', bonus: { dmgMul: 0.22 } });
          }
        }

        // ---- 双龙会（同色双龙 / 三色双龙）----
        {
          const hasRunAt = (suit, start) => !!(runStarts[suit] && runStarts[suit].has(start));
          const cntRun = (suit, start) => runUnits.filter((u) => {
            const lo = C.sortTiles(u.tiles)[0];
            return lo.s === suit && lo.n === start;
          }).length;
          const pairTile = pairs.length === 1 ? pairs[0].tiles[0] : null;
          const pairIsFive = !!(pairTile && pairTile.s !== 'z' && pairTile.n === 5);

          // 一色双龙会：同色 123 两组 + 789 两组 + 将牌 5
          if (pairIsFive) {
            let sameSuitDouble = null;
            for (const suit of ['m', 'p', 's']) {
              if (cntRun(suit, 1) >= 2 && cntRun(suit, 7) >= 2) { sameSuitDouble = suit; break; }
            }
            if (sameSuitDouble) {
              specialYaku.push({ key: 'yiseshuanglonghui', name: '一色双龙会', han: 12, desc: '同色两组 123 + 两组 789 + 将牌 5：伤害 +55%', bonus: { dmgMul: 0.55 } });
            } else {
              // 三色双龙会：两种花色各 123 与 789，加上将牌 5
              let suitsWithBoth = 0;
              for (const suit of ['m', 'p', 's']) {
                if (cntRun(suit, 1) >= 1 && cntRun(suit, 7) >= 1) suitsWithBoth++;
              }
              if (suitsWithBoth >= 2) {
                specialYaku.push({ key: 'sanseshuanglonghui', name: '三色双龙会', han: 7, desc: '两色各 123 与 789 + 将牌 5：伤害 +35%', bonus: { dmgMul: 0.35 } });
              }
            }
          }
        }

        /* ---- 暗刻系 ----
         * v1.14 重要修正：**杠不算刻子**。
         * 之前把 tripUnits（triplet + quad）直接当暗刻数量，结果「3 杠 + 1 刻」的手
         * 同时吃到「三杠 10 番」和「四暗刻 12 番」—— 模拟里 AI 每回合稳定 26~32 番，
         * 一路无脑赢。杠在国标里是「杠」，不是「刻」，两者不能重复累计。
         *
         * 另一个现实：本作没有鸣牌，所有刻子天然都是「暗刻」，
         * 所以「四暗刻」在这里恒等于「对对和」。因此番数按本作曲线给，
         * 不当 64 番的役满处理（否则最普通的对对和直接白涨 12 番）。
         */
        {
          const tCountPure = tripUnits.filter((u) => u.kind === 'triplet').length;
          // 玩家明确指出：三暗刻只要三组刻子，**没有「无顺子」的限制**
          if (tCountPure >= 4) {
            specialYaku.push({ key: 'sianke', name: '四暗刻', han: 6, desc: '四组暗刻：伤害 +45%、攻速 +20%、攻击吸血', bonus: { dmgMul: 0.45, aspdMul: 0.2, lifesteal: 0.1 } });
          }
          if (tCountPure >= 3) {
            specialYaku.push({ key: 'sananke', name: '三暗刻', han: 4, desc: '三组暗刻：伤害 +30%、攻击吸血', bonus: { dmgMul: 0.3, lifesteal: 0.06 } });
          }
          if (tCountPure >= 2) {
            specialYaku.push({ key: 'shuanganke', name: '双暗刻', han: 1, desc: '两组暗刻：攻速 +10%', bonus: { aspdMul: 0.1 } });
          }
        }

        // ---- 三风刻 / 双箭刻 ----
        {
          const DRAGONS = ['z5', 'z6', 'z7'];
          const WINDS = ['z1', 'z2', 'z3', 'z4'];
          const cntTrip = (codeList) => codeList.filter((code) =>
            tripUnits.some((u) => u.tiles.every((t) => T.codeOf(t) === code))
          ).length;
          const nDragon = cntTrip(DRAGONS);
          const nWind = cntTrip(WINDS);
          if (nWind >= 3) {
            specialYaku.push({ key: 'sanfengke', name: '三风刻', han: 5, desc: '三组风牌刻子：字牌光环 ×1.5', bonus: { honorAuraMul: 1.5 } });
          }
          if (nDragon >= 2) {
            specialYaku.push({ key: 'shuangjianke', name: '双箭刻', han: 3, desc: '两组箭牌刻子：字牌真伤 +15%', bonus: { dragonTrue: 0.15 } });
          }
        }

        // ---- 三杠（十八罗汉是四杠，这里补三杠这一档）----
        {
          const quadCount = units.filter((u) => u.kind === 'quad').length;
          if (quadCount >= 3) {
            specialYaku.push({ key: 'sangang', name: '三杠', han: 10, desc: '三组杠：伤害 +45%、真伤 +15%', bonus: { dmgMul: 0.45, trueDmg: 0.15 } });
          }
        }

        /* ---- v1.14 第二批：对照国标再补的三种 ----
         * 这三种都是「看牌面结构就能判」，而且本作有对应机制，之前漏掉了。 */
        {
          // 四归一：某种牌有 4 张，但没有做成杠（分散在顺子/刻子里）
          const codeCount = {};
          for (const c of allCodes) codeCount[c] = (codeCount[c] || 0) + 1;
          const quadCodes = new Set(units.filter((u) => u.kind === 'quad').map((u) => T.codeOf(u.tiles[0])));
          let siguiyi = false;
          for (const c of Object.keys(codeCount)) {
            if (codeCount[c] >= 4 && !quadCodes.has(c)) { siguiyi = true; break; }
          }
          if (siguiyi) {
            specialYaku.push({ key: 'siguiyi', name: '四归一', han: 2, desc: '四张同牌未成杠：攻速 +12%', bonus: { aspdMul: 0.12 } });
          }

          // 双同刻：两种花色各有一组数字相同的刻子
          let shuangtongke = false;
          {
            const byNum = {};
            for (const u of tripUnits) {
              if (u.kind !== 'triplet') continue;
              const t = C.sortTiles(u.tiles)[0];
              if (t.s === 'z' || t.s === 'f') continue;
              (byNum[t.n] = byNum[t.n] || new Set()).add(t.s);
            }
            for (const n of Object.keys(byNum)) if (byNum[n].size >= 2) { shuangtongke = true; break; }
          }
          if (shuangtongke) {
            specialYaku.push({ key: 'shuangtongke', name: '双同刻', han: 2, desc: '两门相同数字的刻子：伤害 +15%', bonus: { dmgMul: 0.15 } });
          }

          // 幺九刻：每有一组 1/9 或字牌的刻子 +1 番（最多 4 组）
          // 注意：字牌刻子已经由「箭刻 / 风刻」单独计番，这里只数**数牌的 1/9**，
          // 否则同一组字牌刻子会被算两遍。
          {
            const nYaojiu = tripUnits.filter((u) => {
              const t = C.sortTiles(u.tiles)[0];
              return t.s !== 'z' && t.s !== 'f' && (t.n === 1 || t.n === 9);
            }).length;
            if (nYaojiu >= 1) {
              specialYaku.push({
                key: 'yaojiuke',
                name: '幺九刻 ×' + nYaojiu,
                han: nYaojiu,
                desc: '每有一组一/九刻子 +1 番：攻击附带中毒',
                bonus: { poisonChance: 0.3 * nYaojiu, poisonDps: 0.04 },
              });
            }
          }
        }

        // ---- 推不倒：全部由「上下对称」的牌组成 ----
        {
          const PUSHBLE = new Set(['p1', 'p2', 'p3', 'p4', 'p5', 'p8', 'p9', 's2', 's4', 's5', 's6', 's8', 's9', 'z7']);
          if (allCodes.every((c) => PUSHBLE.has(c))) {
            specialYaku.push({ key: 'tuibudao', name: '推不倒', han: 5, desc: '全部由对称牌组成：伤害 +30%、真伤 +10%', bonus: { dmgMul: 0.3, trueDmg: 0.1 } });
          }
        }

        // ---- 顺子连接类（连六 / 老少副 / 喜相逢）----
        {
          const hasRunAt = (suit, start) => !!(runStarts[suit] && runStarts[suit].has(start));
          // 连六：同色两组相连顺子（123+456）
          let lianliu = false;
          for (const suit of ['m', 'p', 's']) {
            for (let st = 1; st <= 4; st++) if (hasRunAt(suit, st) && hasRunAt(suit, st + 3)) { lianliu = true; break; }
            if (lianliu) break;
          }
          if (lianliu) {
            specialYaku.push({ key: 'lianliu', name: '连六', han: 1, desc: '同色相连两组顺子：攻击有概率弹射', bonus: { bounceChance: 0.25, bounceCount: 1, bounceV: 0.35 } });
          }
          // 老少副：同色 123 + 789
          let laoshao = false;
          for (const suit of ['m', 'p', 's']) {
            if (hasRunAt(suit, 1) && hasRunAt(suit, 7)) { laoshao = true; break; }
          }
          if (laoshao) {
            specialYaku.push({ key: 'laoshaofu', name: '老少副', han: 1, desc: '同色 123 + 789：命中时有概率爆炸', bonus: { explodeChance: 0.35, explodeV: 0.35, explodeR: 1.4 } });
          }
          // 喜相逢：两门花色各有一组数字相同的顺子
          let xixiangfeng = false;
          for (const st of [1, 2, 3, 4, 5, 6, 7]) {
            let suits = 0;
            for (const suit of ['m', 'p', 's']) if (hasRunAt(suit, st)) suits++;
            if (suits >= 2) { xixiangfeng = true; break; }
          }
          if (xixiangfeng) {
            specialYaku.push({ key: 'xixiangfeng', name: '喜相逢', han: 1, desc: '两门相同顺子：攻击有概率弹射', bonus: { bounceChance: 0.3, bounceCount: 1, bounceV: 0.4 } });
          }
        }
      }

      /* v1.13：互斥统一在这里收口。
       * 以前各番种自己判断「有没有更高的那个」，散落在十几处，加新番时容易漏
       *（实测大三元 + 箭刻、大四喜 + 风刻就重复计番了）。
       * 现在改成：先全部收进来，再用 YakuDB.CONFLICTS 这张数据表统一裁剪，
       * 番数也从裁剪后的列表重算 —— 保证「显示什么就加什么」。 */
      let merged = det.yaku.concat(specialYaku);
      if (MJF.YakuDB && MJF.YakuDB.applyConflicts) {
        const keep = new Set(MJF.YakuDB.applyConflicts(merged.map((y) => y.key)));
        merged = merged.filter((y) => keep.has(y.key));
      }
      /* v1.16：番数统一以 yaku-db 为唯一来源。
       * 检测代码里每处还写着 han: N（为了可读），但那只是历史遗留的副本；
       * 真正计分时用数据表的值覆盖，避免「图鉴写 7 番、实际加 4 番」这类不一致。
       * 只有标了 dynamic 的番种（箭刻 / 风刻 / 幺九刻）保留按组数累加的动态值。 */
      if (MJF.YakuDB && MJF.YakuDB.get) {
        for (const y of merged) {
          const db = MJF.YakuDB.get(y.key);
          if (db && !db.dynamic && db.han > 0) y.han = db.han;
        }
      }
      // 番数按裁剪后的列表重新累加（原来是把 specialYaku 直接加到 det 的 han 上，
      // 被裁掉的番种番数会留在总和里）
      han = 0;
      for (const y of merged) han += y.han;
      const allYaku = merged;

      if (han === 0) {
        res.yaku.push({ key: 'base', name: '基本胡', han: 1, desc: '胡牌增伤', bonus: {} });
        han = 1;
      } else {
        res.yaku = allYaku;
      }
      res.han = han;
      res.mult = multForHan(han);
      const bonus = {
        aspdMul: 0, dmgMul: 0, suitBonus: {}, minTargets: 1, pierce: false, rangeAdd: 0,
        armorBreak: 0, nuke: null, doubleHit: false, eliteDmg: 0, trueDmg: 0, dragonTrue: 0,
        honorAuraMul: 0, goldDmgPer100: 0, stunChanceAdd: 0, stunDurMul: 0, slowDurMul: 0,
        // v1.23：番型独有的机制（弹射 / 爆炸 / 中毒 / 吸血 / 减速）
        bounceChance: 0, bounceCount: 0, bounceV: 0,
        explodeChance: 0, explodeV: 0, explodeR: 0,
        poisonChance: 0, poisonDps: 0,
        lifesteal: 0,
        slowChance: 0, slowV: 0, slowDur: 0,
      };
      for (const y of res.yaku) {
        const b = y.bonus || {};
        if (b.aspdMul) bonus.aspdMul += b.aspdMul;
        if (b.dmgMul) bonus.dmgMul += b.dmgMul;
        if (b.suitBonus) {
          for (const k of Object.keys(b.suitBonus)) bonus.suitBonus[k] = (bonus.suitBonus[k] || 0) + b.suitBonus[k];
        }
        if (b.minTargets) bonus.minTargets = Math.max(bonus.minTargets, b.minTargets);
        if (b.pierce) bonus.pierce = true;
        if (b.rangeAdd) bonus.rangeAdd += b.rangeAdd;
        if (b.armorBreak) bonus.armorBreak = Math.max(bonus.armorBreak, b.armorBreak);
        if (b.nuke) bonus.nuke = b.nuke;
        if (b.doubleHit) bonus.doubleHit = true;
        if (b.eliteDmg) bonus.eliteDmg = Math.max(bonus.eliteDmg || 0, b.eliteDmg);
        if (b.trueDmg) bonus.trueDmg = (bonus.trueDmg || 0) + b.trueDmg;
        if (b.dragonTrue) bonus.dragonTrue = Math.max(bonus.dragonTrue || 0, b.dragonTrue);
        if (b.honorAuraMul) bonus.honorAuraMul = Math.max(bonus.honorAuraMul || 0, b.honorAuraMul);
        // v1.22：三元按金币增伤 + 控制流加成
        if (b.goldDmgPer100) bonus.goldDmgPer100 += b.goldDmgPer100;
        if (b.stunChanceAdd) bonus.stunChanceAdd += b.stunChanceAdd;
        if (b.stunDurMul) bonus.stunDurMul += b.stunDurMul;
        if (b.slowDurMul) bonus.slowDurMul += b.slowDurMul;
        // v1.23：番型机制（同族累加，概率类封顶交给战斗侧）
        if (b.bounceChance) bonus.bounceChance += b.bounceChance;
        if (b.bounceCount) bonus.bounceCount = Math.max(bonus.bounceCount, b.bounceCount);
        if (b.bounceV) bonus.bounceV = Math.max(bonus.bounceV, b.bounceV);
        if (b.explodeChance) bonus.explodeChance += b.explodeChance;
        if (b.explodeV) bonus.explodeV = Math.max(bonus.explodeV, b.explodeV);
        if (b.explodeR) bonus.explodeR = Math.max(bonus.explodeR, b.explodeR);
        if (b.poisonChance) bonus.poisonChance += b.poisonChance;
        if (b.poisonDps) bonus.poisonDps = Math.max(bonus.poisonDps, b.poisonDps);
        if (b.lifesteal) bonus.lifesteal += b.lifesteal;
        if (b.slowChance) bonus.slowChance += b.slowChance;
        if (b.slowV) bonus.slowV = Math.max(bonus.slowV, b.slowV);
        if (b.slowDur) bonus.slowDur = Math.max(bonus.slowDur, b.slowDur);
      }
      res.bonus = bonus;
    }
    return res;
  }

  // 分析玩家「当前离哪个番型最近」——只做提示，不影响判定
  // 牌型诊断：具体说清楚「还差什么」才能胡
  // 返回 { ready, slots, need, singles, pairs, melds, advice }
  function diagnose(units) {
    const melds = [];
    const pairs = [];
    const singles = [];
    let slots = 0;
    for (const u of units) {
      const k = C.KINDS[u.kind];
      slots += k ? k.slots : 1;
      if (u.kind === 'run' || u.kind === 'triplet' || u.kind === 'quad') melds.push(u);
      else if (u.kind === 'pair') pairs.push(u);
      else singles.push(u);
    }
    const needSlots = 14 - slots;
    const out = {
      ready: false,
      slots,
      needSlots,
      melds: melds.length,
      pairs: pairs.length,
      singles: singles.length,
      advice: '',
    };
    if (singles.length > 0) {
      // v1.11：散牌的建议要分清「缺面子」还是「缺将牌」。
      // 4 杠 + 1 单牌那种局面，缺的是将牌，不该只笼统说「凑成组合」。
      const needPairs = Math.max(0, 1 - pairs.length);
      const needMelds = Math.max(0, 4 - melds.length);
      if (needPairs > 0 && needMelds === 0) {
        out.advice = '有 ' + singles.length + ' 张散牌 —— 面子已经够了，把其中一张凑成对子当将牌就能胡';
      } else if (needMelds > 0 && needPairs === 0) {
        out.advice = '有 ' + singles.length + ' 张散牌 —— 将牌已经有了，把散牌凑成 ' + needMelds + ' 组面子';
      } else {
        out.advice = '有 ' + singles.length + ' 张散牌没有组合 —— 还需要 ' + needMelds + ' 组面子 + ' + needPairs + ' 组将牌';
      }
    } else if (slots < 14) {
      out.advice = '还差 ' + needSlots + ' 席 · 需要 ' + Math.max(0, 4 - melds.length) + ' 组面子 + ' + Math.max(0, 1 - pairs.length) + ' 组将牌';
    } else if (melds.length === 4 && pairs.length === 1) {
      out.ready = true;
      out.advice = '四组面子 + 一组将牌已齐';
    } else if (units.length === 7 && pairs.length === 7) {
      out.ready = true;
      out.advice = '七对子成立';
    } else if (slots >= 14 && singles.length === 0) {
      // 14 席但结构不对：告诉玩家具体缺什么
      const needMelds = 4 - melds.length;
      const needPairs = 1 - pairs.length;
      const parts = [];
      if (needMelds > 0) parts.push('把 ' + (needMelds * 3) + ' 张对子/散牌改成 ' + needMelds + ' 组面子（顺子或刻子）');
      if (needPairs > 0) parts.push('留一组对子做将牌');
      out.advice = parts.length ? parts.join('；') : '牌型结构不符';
    } else {
      out.advice = '牌型不成立';
    }
    return out;
  }

  function hints(units) {
    const out = [];
    if (!units || !units.length) return out;
    // 当前占用的席位数，用于判断「牌数是否已够 14」
    let slots = 0;
    for (const u of units) slots += C.KINDS[u.kind] ? C.KINDS[u.kind].slots : 1;
    const notFull = slots < 14;
    const allTiles = [];
    for (const u of units) for (const t of u.tiles) allTiles.push(t);
    const suits = {};
    const hasHonor = allTiles.some((t) => t.s === 'z');
    for (const t of allTiles) if (t.s !== 'z') suits[t.s] = (suits[t.s] || 0) + 1;
    const suitKeys = Object.keys(suits);
    const runs = units.filter((u) => u.kind === 'run').length;
    const triplets = units.filter((u) => u.kind === 'triplet' || u.kind === 'quad').length;
    const pairs = units.filter((u) => u.kind === 'pair').length;
    const hasTerminal = allTiles.some((t) => t.n === 1 || t.n === 9);

    // 混一色 / 清一色
    if (suitKeys.length === 1) {
      const nm = hasHonor ? '混一色' : '清一色';
      out.push({ name: nm, need: notFull ? '花色条件已满足，还需凑满 14 席' : '已满足', close: !notFull });
      if (notFull) out[out.length - 1].close = false;
    } else if (suitKeys.length === 2) {
      out.push({ name: '混一色', need: '只需保留一种花色' + (hasHonor ? '' : '并加入字牌'), close: false });
    }

    // 断幺九
    if (!hasTerminal && !hasHonor) out.push({ name: '断幺九', need: '已满足', close: true });
    else if (hasTerminal && !hasHonor) out.push({ name: '断幺九', need: '去掉 1 和 9', close: false });

    // 平和
    if (runs >= 4 && !hasHonor) out.push({ name: '平和', need: '已满足', close: true });
    else if (runs >= 2 && !hasHonor) out.push({ name: '平和', need: '再多 ' + (4 - runs) + ' 组顺子（且不含字牌）', close: false });

    // 对对和
    if (triplets >= 4) out.push({ name: '对对和', need: '已满足', close: true });
    else if (triplets >= 2) out.push({ name: '对对和', need: '再多 ' + (4 - triplets) + ' 组刻子/杠', close: false });

    // 三色同顺 / 三色同刻
    const runStarts = {};
    for (const u of units) {
      if (u.kind !== 'run') continue;
      const sorted = C.sortTiles(u.tiles);
      const key = sorted[0].n;
      runStarts[key] = runStarts[key] || new Set();
      runStarts[key].add(sorted[0].s);
    }
    for (const n of Object.keys(runStarts)) {
      if (runStarts[n].size >= 3) out.push({ name: '三色同顺', need: '已满足', close: true });
      else if (runStarts[n].size === 2) out.push({ name: '三色同顺', need: '补齐第三种花色的 ' + n + ' 连号', close: false });
    }

    // 七对子
    if (pairs >= 7) out.push({ name: '七对子', need: '已满足', close: true });
    else if (pairs >= 4 && units.length <= 7) out.push({ name: '七对子', need: '再多 ' + (7 - pairs) + ' 组对子', close: false });

    // 字一色
    if (allTiles.every((t) => t.s === 'z')) out.push({ name: '字一色', need: '已满足', close: true });

    // 若牌数未满 14 席，把「已满足」弱化为「条件已满足」
    if (notFull) {
      for (const h of out) {
        if (h.need === '已满足') {
          h.need = '条件已满足，还需凑满 14 席';
          h.close = false;
        }
      }
    }
    return out.slice(0, 3);
  }

  MJF.Yaku = {
    analyze,
    detectYaku,
    canDecompose,
    multForHan,
    HAN_MULT,
    slotsOf,
    meldsOf,
    pairsOf,
    hints,
    diagnose,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
