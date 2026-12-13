/* 雀阵前线 - 组合(对子/顺子/刻子/杠)与单位面板推导 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const T = MJF.Tiles;

  const KINDS = {
    single: { key: 'single', name: '单牌', tiles: 1, cells: 1, slots: 1, block: 1 },
    pair: { key: 'pair', name: '对子', tiles: 2, cells: 2, slots: 2, block: 2 },
    run: { key: 'run', name: '顺子', tiles: 3, cells: 3, slots: 3, block: 3 },
    triplet: { key: 'triplet', name: '刻子', tiles: 3, cells: 3, slots: 3, block: 3 },
    quad: { key: 'quad', name: '杠', tiles: 4, cells: 3, slots: 3, block: 4 },
  };

  // 组合面板系数
  const MOD = {
    single: { hp: 1, atk: 1, def: 1, aspd: 1, range: 0, pen: 0, targets: 1, aoe: 0 },
    // 群攻（顺子）单体伤害下调、单体（刻子）上调：道中不靠顺子一统天下，boss 战刻子能打疼
    pair: { hp: 2.0, atk: 1.55, def: 1.85, aspd: 0.96, range: 0.25, pen: 0.1, targets: 1, aoe: 0 },
    run: { hp: 0.9, atk: 0.82, def: 0.85, aspd: 1.35, range: 0.45, pen: 0.15, targets: 3, aoe: 0 },
    triplet: { hp: 1.15, atk: 2.55, def: 1.05, aspd: 0.62, range: 0.2, pen: 0.6, targets: 1, aoe: 0 },
    quad: { hp: 1.55, atk: 2.1, def: 1.2, aspd: 0.55, range: 0.75, pen: 0.7, targets: 4, aoe: 1.5 },
  };

  // 字牌光环：对子/刻子的差异
  const HONOR_AURA = {
    z1: { name: '東風', desc: '全场攻速提升', tripV: 0.18, pairV: 0.09, kind: 'aspd' },
    z2: { name: '南風', desc: '全场射程提升', tripV: 0.8, pairV: 0.4, kind: 'range' },
    z3: { name: '西風', desc: '周围敌人减速', tripV: 0.25, pairV: 0.12, kind: 'slowAura' },
    z4: { name: '北風', desc: '周围友军回复生命', tripV: 0.025, pairV: 0.012, kind: 'regen' },
    z5: { name: '紅中', desc: '周围友军获得护盾', tripV: 0.14, pairV: 0.07, kind: 'shield' },
    z6: { name: '發財', desc: '每波额外金币（放在手牌里也生效，每张 +1）', tripV: 2, pairV: 1, kind: 'gold' },
    z7: { name: '白板', desc: '周围友军减伤、防御提升', tripV: 0.1, pairV: 0.05, kind: 'guard' },
  };

  function sortTiles(tiles) {
    return tiles.slice().sort((a, b) => T.sortKey(a) - T.sortKey(b));
  }

  // 判断一组牌能否构成某种组合（不含 single）
  function classify(tiles) {
    if (!tiles || tiles.length < 2) return null;

    // 花牌（癞子）：可以当作任意一张牌。先用它「补全」成最合适的组合。
    const flowers = tiles.filter((t) => t.s === 'f');
    if (flowers.length > 0) {
      return classifyWithJokers(tiles, flowers, flowers.length);
    }

    const sorted = sortTiles(tiles);
    const allSame = sorted.every((t) => T.sameTile(t, sorted[0]));
    if (tiles.length === 4) return allSame ? 'quad' : null;
    if (tiles.length === 3) {
      if (allSame) return 'triplet';
      if (isRun(sorted)) return 'run';
      return null;
    }
    if (tiles.length === 2) return allSame ? 'pair' : null;
    return null;
  }

  // 带癞子的组合判定：枚举癞子的所有可能替代，找能成立的最优组合
  function classifyWithJokers(tiles, flowers, jokerCount) {
    const real = tiles.filter((t) => t.s !== 'f');
    const n = tiles.length;
    // 全是花牌：只能当对子（2 张）或刻子（3 张）或杠（4 张）
    if (real.length === 0) {
      if (n === 2) return 'pair';
      if (n === 3) return 'triplet';
      if (n === 4) return 'quad';
      return null;
    }

    // 判定候选：对子 / 刻子 / 杠 / 顺子
    const candidates = [];

    // 1) 同款（对子/刻子/杠）：所有真牌必须同款，癞子补足数量
    const baseTile = real[0];
    const allSameReal = real.every((t) => T.sameTile(t, baseTile));
    if (allSameReal) {
      if (n === 2) candidates.push('pair');
      if (n === 3) candidates.push('triplet');
      if (n === 4) candidates.push('quad');
    }

    // 2) 顺子：真牌必须是同花色、且能被癞子补成连续三张（字牌/花牌不能组顺子）
    if (n === 3 && real.every((t) => t.s === baseTile.s) && baseTile.s !== 'z' && baseTile.s !== 'f') {
      const nums = real.map((t) => t.n).sort((a, b) => a - b);
      // 真牌内不能有重复
      const uniq = [...new Set(nums)];
      if (uniq.length === nums.length) {
        // 枚举起始点数，看癞子能否补全
        for (let start = Math.max(1, baseTile.n - 2); start <= Math.min(7, baseTile.n); start++) {
          const need = [start, start + 1, start + 2];
          if (need.every((v) => v >= 1 && v <= 9)) {
            const realNums = nums.slice();
            let ok = true;
            for (const v of need) {
              const idx = realNums.indexOf(v);
              if (idx >= 0) realNums.splice(idx, 1);
            }
            // 剩下的都该由癞子补，且数量对得上
            if (realNums.length === 0 && need.length - nums.length === jokerCount) {
              candidates.push('run');
              break;
            }
          }
        }
      }
    }

    if (!candidates.length) return null;
    // 优先更大/更强的组合
    const order = { quad: 0, triplet: 1, run: 1, pair: 2 };
    candidates.sort((a, b) => order[a] - order[b]);
    return candidates[0];
  }

  function isRun(sorted) {
    if (sorted.length !== 3) return false;
    if (sorted[0].s === 'z' || sorted[0].s === 'f') return false;
    for (let i = 1; i < 3; i++) {
      if (sorted[i].s !== sorted[0].s) return false;
      if (sorted[i].n !== sorted[i - 1].n + 1) return false;
    }
    return true;
  }

  // 组合后的战斗面板
  function computeStats(tiles, kind) {
    const mod = MOD[kind];
    const base = { hp: 0, def: 0, mres: 0, atk: 0, aspd: 0, range: 0 };
    let dmgType = 'phys';
    let atkType = 'near';
    let magicCount = 0;
    let physCount = 0;
    for (const t of tiles) {
      const s = T.singleStats(t);
      base.hp += s.hp;
      base.def += s.def;
      base.mres += s.mres;
      base.atk += s.atk;
      base.aspd += s.aspd;
      base.range += s.range;
      if (s.dmgType === 'magic') magicCount++;
      else if (s.dmgType === 'phys') physCount++;
      atkType = s.atkType;
    }
    const n = tiles.length;
    dmgType = magicCount > physCount ? 'magic' : 'phys';
    const stats = {
      hp: Math.round(base.hp * mod.hp),
      def: Math.round(base.def * mod.def * 10) / 10,
      mres: Math.round(base.mres * mod.def * 10) / 10,
      atk: Math.round(base.atk * mod.atk * 10) / 10,
      aspd: Math.round(((base.aspd / n) * mod.aspd) * 100) / 100,
      range: Math.round((base.range / n + mod.range) * 100) / 100,
      dmgType,
      atkType,
      pen: mod.pen,
      targets: mod.targets,
      aoe: mod.aoe,
      multiFalloff: kind === 'run' ? 0.68 : 1,
      block: KINDS[kind].block,
    };
    return stats;
  }

  // 组合附带的命中效果 / 光环
  function computeEffects(tiles, kind) {
    const onHit = [];
    const aura = [];
    const tags = [];
    const sorted = sortTiles(tiles);
    const first = sorted[0];
    const suit = first.s;

    if (kind === 'run') {
      const start = first.n;
      // 数字段效果：起手小=减速、中间=易伤、收尾大=溅射
      if (start <= 2) {
        onHit.push({ kind: 'slow', v: 0.22, dur: 1.4 });
        tags.push('缓速');
      } else if (start >= 6) {
        onHit.push({ kind: 'splash', v: 0.55, r: 1.1 });
        tags.push('溅射');
      } else {
        onHit.push({ kind: 'vuln', v: 0.15, dur: 2.5 });
        tags.push('易伤');
      }
      /* v1.21（玩家反馈）：对群技能原来只有「多打几个目标」和「穿透」，
       * 重复度太高。现在按花色给顺子三种不同的范围打击形态：
       *   万子 → 多段弹射（在最近的两个敌人之间连跳，逐跳衰减）
       *   筒子 → 圆形爆炸（落点周围一圈一起吃伤害）
       *   条子 → 溢出伤害弹射（打死后多出来的伤害转给最近的敌人） */
      const runSuit = first.s;
      if (runSuit === 'm') {
        onHit.push({ kind: 'bounce', v: 0.55, count: 2, r: 1.9 });
        tags.push('弹射');
      } else if (runSuit === 'p') {
        onHit.push({ kind: 'explosion', v: 0.42, r: 1.4 });
        tags.push('爆炸');
      } else if (runSuit === 's') {
        onHit.push({ kind: 'overkill', v: 0.6, r: 2.2 });
        tags.push('溢射');
      }
    } else if (kind === 'triplet') {
      if (suit === 'z') {
        const auraDef = HONOR_AURA['z' + first.n];
        onHit.push({ kind: 'heavy', v: 0.3 });
        tags.push('重击');
        if (auraDef) {
          aura.push({ kind: auraDef.kind, v: auraDef.tripV * 1.6, source: auraDef.name });
          tags.push(auraDef.name);
        }
      } else if (first.n <= 3) {
        onHit.push({ kind: 'stun', chance: 0.3, dur: 0.7 });
        tags.push('眩晕');
      } else if (first.n <= 6) {
        onHit.push({ kind: 'armorBreak', v: 0.35, dur: 3 });
        tags.push('破甲');
      } else {
        onHit.push({ kind: 'burn', dps: 0.35, dur: 3 });
        tags.push('灼烧');
      }
    } else if (kind === 'quad') {
      onHit.push({ kind: 'stun', chance: 0.5, dur: 0.6 });
      onHit.push({ kind: 'trueDmg', v: 0.25 });
      tags.push('真伤', '强控');
      if (suit === 'z') {
        const auraDef = HONOR_AURA['z' + first.n];
        if (auraDef) {
          aura.push({ kind: auraDef.kind, v: auraDef.tripV * 1.6, source: auraDef.name });
          tags.push(auraDef.name);
        }
      }
    } else if (kind === 'pair') {
      if (suit === 'z') {
        const auraDef = HONOR_AURA['z' + first.n];
        if (auraDef) {
          aura.push({ kind: auraDef.kind, v: auraDef.pairV, source: auraDef.name });
          tags.push(auraDef.name);
        }
      } else if (suit === 'm') {
        aura.push({ kind: 'atk', v: 0.14, source: '万子对' });
        tags.push('增攻');
      } else if (suit === 'p') {
        aura.push({ kind: 'def', v: 0.25, source: '筒子对' });
        tags.push('增防');
      } else if (suit === 's') {
        aura.push({ kind: 'aspd', v: 0.12, source: '条子对' });
        tags.push('增攻速');
      }
    } else if (kind === 'single' && suit === 'z') {
      // 单张字牌也有微弱光环
      const auraDef = HONOR_AURA['z' + first.n];
      if (auraDef) aura.push({ kind: auraDef.kind, v: auraDef.pairV * 0.5, source: auraDef.name });
    }

    return { onHit, aura, tags };
  }

  // 单位名称，例如 “五万刻子” “一二三万顺子”
  function unitName(tiles, kind) {
    const sorted = sortTiles(tiles);
    const flowers = sorted.filter((t) => t.s === 'f');
    const real = sorted.filter((t) => t.s !== 'f');

    // 花牌是癞子：命名时显示它「实际代表的牌」，而不是「花」
    if (kind === 'run') {
      const resolved = resolveRunNumbers(real, flowers.length);
      if (resolved) {
        const suit = real.length ? real[0].s : 'm';
        return resolved.map((n) => T.NUM_CN[n]).join('') + T.SUIT_NAME[suit] + '顺子';
      }
      // 全是花牌或无法解析：用通用名
      return '花牌顺子';
    }
    if (kind === 'single') {
      if (flowers.length && !real.length) return T.nameOf(flowers[0]);
      return T.nameOf(real[0] || flowers[0]);
    }
    // 对子/刻子/杠：有真牌就用真牌名，全花牌用「花牌」+类型
    if (!real.length) return '花牌' + KINDS[kind].name;
    return T.nameOf(real[0]) + KINDS[kind].name;
  }

  // 把「真牌 + 若干癞子」还原成连续的三张点数
  function resolveRunNumbers(real, jokerCount) {
    if (!real.length) return null;
    const nums = real.map((t) => t.n).sort((a, b) => a - b);
    if (jokerCount === 0) return nums;
    // 枚举起点，找到能让真牌 + 癞子凑成连续三张的那个
    for (let start = Math.max(1, nums[0] - 2); start <= Math.min(7, nums[0]); start++) {
      const need = [start, start + 1, start + 2];
      if (need.some((v) => v < 1 || v > 9)) continue;
      const rest = nums.slice();
      let ok = true;
      for (const v of need) {
        const i = rest.indexOf(v);
        if (i >= 0) rest.splice(i, 1);
      }
      if (rest.length === 0 && need.length - nums.length === jokerCount) return need;
    }
    return nums;
  }

  function makeUnit(tiles, kind, cells) {
    const stats = computeStats(tiles, kind);
    const fx = computeEffects(tiles, kind);
    return {
      kind,
      tiles: tiles.slice(),
      cells: cells || [],
      name: unitName(tiles, kind),
      stats,
      onHit: fx.onHit,
      aura: fx.aura,
      tags: fx.tags,
    };
  }

  // 预估 DPS（用于 UI 展示）：假想目标护甲
  function estimateDps(unit, armor) {
    const st = unit.stats;
    const pen = st.pen || 0;
    const mit = 100 / (100 + Math.max(0, (armor || 10) * (1 - pen)));
    return Math.round(st.atk * st.aspd * mit * Math.min(st.targets || 1, 3) * 10) / 10;
  }

  MJF.Combos = {
    KINDS,
    MOD,
    HONOR_AURA,
    classify,
    isRun,
    sortTiles,
    computeStats,
    computeEffects,
    makeUnit,
    unitName,
    resolveRunNumbers,
    estimateDps,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
