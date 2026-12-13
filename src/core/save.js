/* 雀阵前线 - 局外成长：解锁与存档
 *
 * 设计原则（来自《游戏概念设计.md》第七章）：
 *   「主要负责解锁更多内容，而不是不断提高玩家的永久攻击力。
 *     建议避免过强的永久数值成长，否则老玩家会因为积累的属性而轻松碾压基础关卡。」
 *
 * 所以这里只做「解锁」，不做「永久数值加成」。
 * 唯一带数值的是手牌上限 +1 这类有限的容量扩展，且上限很小（+2）。
 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});

  const SAVE_KEY = 'mjf.save.v1'; // 旧版单存档键（只用于迁移）
  const SLOT_COUNT = 3;
  const SLOT_KEY = (i) => 'mjf.save.v1.slot' + i;
  const ACTIVE_KEY = 'mjf.save.v1.active';

  // 默认存档
  function emptySave() {
    return {
      version: 1,
      // 累计统计（用于解锁判定）
      runs: 0,             // 完成的对局数
      wins: 0,             // 通关次数
      bestRound: 0,        // 最远回合
      bestWave: 0,         // 无尽模式最远波次
      bestHan: 0,          // 最高番数
      totalKills: 0,       // 累计击杀
      characters: ['novice'], // 已解锁角色
      difficulties: ['easy', 'normal'], // 已解锁难度
      modes: ['standard'], // 已解锁模式
      // 容量扩展（有限）
      handBonus: 0,        // 手牌上限 +N（最多 +2）
      shopBonus: 0,        // 商店栏位 +N（最多 +1）
      // 内容解锁（v1.8：地图与遗物也纳入局外成长）
      maps: ['arena'],     // 已解锁地图
      relics: [],          // 已额外解锁进牌池的遗物 id
      // v1.26：更细的局外统计（用于解锁条件与成就）
      totalGoldEarned: 0,
      totalGoldSpent: 0,
      bestGoldSingle: 0,
      bestSpentSingle: 0,
      totalControl: 0,
      pairTripHu: 0,
      // 已达成成就（用于界面展示）
      achievements: [],
      // v1.25：存档槽的最近更新时间（多存档界面显示）
      updatedAt: 0,
    };
  }

  // 解锁条件表：每条只解锁内容
  /* v1.21（玩家反馈）：牌师解锁顺序要跟强度走
   *   初学者（初始）< 守门人 < 观星者 < 雀匠兄弟 < 破局者 < 幸运儿
   * 所以 UNLOCK_RULES 里牌师的排列顺序与条件难度也按这个梯度来：
   *   守门人（打完一局）→ 观星者（到第 10 回合）→ 雀匠（通关一次）
   *   → 破局者（胡出 4 番）→ 幸运儿（通关两次）
   * 图鉴「成长」页直接按这张表的顺序展示，顺序即梯度。 */
  const UNLOCK_RULES = [
    {
      id: 'char_gatekeeper',
      name: '守门人',
      kind: 'character',
      value: 'gatekeeper',
      desc: '完成 1 局游戏',
      test: (s) => s.runs >= 1,
      progress: (s) => Math.min(1, s.runs) + '/1',
    },
    {
      id: 'char_stargazer',
      name: '观星者',
      kind: 'character',
      value: 'stargazer',
      desc: '到达第 10 回合',
      test: (s) => s.bestRound >= 10,
      progress: (s) => Math.min(10, s.bestRound) + '/10',
    },
    {
      id: 'char_artisan',
      name: '雀匠兄弟',
      kind: 'character',
      value: 'artisan',
      // v1.26（玩家要求）：条件换成「胡出以对子/刻子为主的牌型」
      desc: '胡出 1 次对子/刻子牌型',
      test: (s) => (s.pairTripHu || 0) >= 1,
      progress: (s) => Math.min(1, s.pairTripHu || 0) + '/1',
    },
    {
      id: 'char_breaker',
      name: '破局者',
      kind: 'character',
      value: 'breaker',
      desc: '胡出 4 番以上',
      test: (s) => s.bestHan >= 4,
      progress: (s) => Math.min(4, s.bestHan) + '/4',
    },
    {
      id: 'char_lucky',
      name: '幸运儿',
      kind: 'character',
      value: 'lucky',
      desc: '通关 2 次',
      test: (s) => s.wins >= 2,
      progress: (s) => Math.min(2, s.wins) + '/2',
    },
    {
      id: 'difficulty_hard',
      name: '严酷难度',
      kind: 'difficulty',
      value: 'hard',
      desc: '通关 1 次',
      test: (s) => s.wins >= 1,
      progress: (s) => Math.min(1, s.wins) + '/1',
    },
    {
      id: 'mode_endless',
      name: '无尽模式',
      kind: 'mode',
      value: 'endless',
      desc: '通关 1 次',
      test: (s) => s.wins >= 1,
      progress: (s) => Math.min(1, s.wins) + '/1',
    },
    {
      id: 'hand_bonus_1',
      name: '手牌上限 +1',
      kind: 'capacity',
      desc: '累计击杀 150 个敌人',
      test: (s) => s.totalKills >= 150,
      progress: (s) => Math.min(150, s.totalKills) + '/150',
      apply: (s) => {
        if (s.handBonus < 1) s.handBonus = 1;
      },
    },
    {
      id: 'hand_bonus_2',
      name: '手牌上限 +1（再）',
      kind: 'capacity',
      desc: '累计击杀 400 个敌人',
      test: (s) => s.totalKills >= 400,
      progress: (s) => Math.min(400, s.totalKills) + '/400',
      apply: (s) => {
        if (s.handBonus < 2) s.handBonus = 2;
      },
    },
    {
      id: 'shop_bonus_1',
      name: '商店栏位 +1',
      kind: 'capacity',
      // v1.26（玩家要求）：条件换成「单局花了多少钱」
      desc: '单局花费 150 金',
      test: (s) => (s.bestSpentSingle || 0) >= 150,
      progress: (s) => Math.min(150, s.bestSpentSingle || 0) + '/150',
      apply: (s) => {
        if (s.shopBonus < 1) s.shopBonus = 1;
      },
    },

    /* ===== v1.8：地图与遗物解锁（反馈「局外成长内容太少」）===== */
    {
      id: 'map_cross',
      name: '地图「四门回廊」',
      kind: 'map',
      value: 'cross',
      desc: '到达第 8 回合',
      test: (s) => s.bestRound >= 8,
      progress: (s) => Math.min(8, s.bestRound) + '/8',
      apply: (s) => {
        if (s.maps.indexOf('cross') < 0) s.maps.push('cross');
      },
    },
    {
      id: 'map_serpent',
      name: '地图「蛇行长道」',
      kind: 'map',
      value: 'serpent',
      desc: '通关 1 次',
      test: (s) => s.wins >= 1,
      progress: (s) => Math.min(1, s.wins) + '/1',
      apply: (s) => {
        if (s.maps.indexOf('serpent') < 0) s.maps.push('serpent');
      },
    },
    {
      id: 'relic_pool_1',
      name: '遗物池 +3',
      kind: 'relic',
      value: 'pool1',
      desc: '累计击杀 200 个敌人',
      test: (s) => s.totalKills >= 200,
      progress: (s) => Math.min(200, s.totalKills) + '/200',
      // grants：这条规则会解锁哪些遗物（apply 与「已解锁列表」都读它，避免两处各写一份）
      grants: ['zhenyan', 'jinzhongzhao', 'liulian'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_pool_1) {
          if (s.relics.indexOf(id) < 0) s.relics.push(id);
        }
      },
    },
    {
      id: 'relic_pool_2',
      name: '遗物池 +2（史诗）',
      kind: 'relic',
      value: 'pool2',
      desc: '胡出 6 番以上',
      test: (s) => s.bestHan >= 6,
      progress: (s) => Math.min(6, s.bestHan) + '/6',
      grants: ['baoxin', 'zhengfa'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_pool_2) {
          if (s.relics.indexOf(id) < 0) s.relics.push(id);
        }
      },
    },
    /* ===== v1.26：把更多遗物纳入局外成长 =====
     * 玩家要求「遗物也可以多锁一点，比如金币相关的遗物按获得金币解锁」。
     * 金币流 / 控制流 / 对子刻子流各锁一组。 */
    {
      id: 'relic_gold_1',
      name: '遗物「钱通神」',
      kind: 'relic',
      value: 'gold1',
      desc: '累计获得 800 金',
      test: (s) => (s.totalGoldEarned || 0) >= 800,
      progress: (s) => Math.min(800, s.totalGoldEarned || 0) + '/800',
      grants: ['qiantongshen'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_gold_1) if (s.relics.indexOf(id) < 0) s.relics.push(id);
      },
    },
    {
      id: 'relic_gold_2',
      name: '遗物「金玉满堂」',
      kind: 'relic',
      value: 'gold2',
      desc: '单局获得 400 金',
      test: (s) => (s.bestGoldSingle || 0) >= 400,
      progress: (s) => Math.min(400, s.bestGoldSingle || 0) + '/400',
      grants: ['jinyumantang'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_gold_2) if (s.relics.indexOf(id) < 0) s.relics.push(id);
      },
    },
    {
      id: 'relic_gold_3',
      name: '遗物「铜钱阵」',
      kind: 'relic',
      value: 'gold3',
      desc: '累计花费 500 金',
      test: (s) => (s.totalGoldSpent || 0) >= 500,
      progress: (s) => Math.min(500, s.totalGoldSpent || 0) + '/500',
      grants: ['tongqianzhen'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_gold_3) if (s.relics.indexOf(id) < 0) s.relics.push(id);
      },
    },
    {
      id: 'relic_ctrl_1',
      name: '遗物「定身符」',
      kind: 'relic',
      value: 'ctrl1',
      desc: '累计施加 300 次控制效果',
      test: (s) => (s.totalControl || 0) >= 300,
      progress: (s) => Math.min(300, s.totalControl || 0) + '/300',
      grants: ['dingshenfu'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_ctrl_1) if (s.relics.indexOf(id) < 0) s.relics.push(id);
      },
    },
    {
      id: 'relic_ctrl_2',
      name: '遗物「锁魂铃」',
      kind: 'relic',
      value: 'ctrl2',
      desc: '累计施加 800 次控制效果',
      test: (s) => (s.totalControl || 0) >= 800,
      progress: (s) => Math.min(800, s.totalControl || 0) + '/800',
      grants: ['suohunling'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_ctrl_2) if (s.relics.indexOf(id) < 0) s.relics.push(id);
      },
    },
    {
      id: 'relic_pair_1',
      name: '遗物「回音铃」',
      kind: 'relic',
      value: 'pair1',
      desc: '胡出 3 次对子/刻子牌型',
      test: (s) => (s.pairTripHu || 0) >= 3,
      progress: (s) => Math.min(3, s.pairTripHu || 0) + '/3',
      grants: ['huiyinling'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_pair_1) if (s.relics.indexOf(id) < 0) s.relics.push(id);
      },
    },
    {
      id: 'relic_pair_2',
      name: '遗物「火药桶」',
      kind: 'relic',
      value: 'pair2',
      desc: '胡出 5 次对子/刻子牌型',
      test: (s) => (s.pairTripHu || 0) >= 5,
      progress: (s) => Math.min(5, s.pairTripHu || 0) + '/5',
      grants: ['huoyaotong'],
      apply: (s) => {
        for (const id of UNLOCK_RULES_GRANTS.relic_pair_2) if (s.relics.indexOf(id) < 0) s.relics.push(id);
      },
    },
  ];

  // 遗物解锁规则的授予表（让 apply 与查询共用一份数据）
  const UNLOCK_RULES_GRANTS = {
    relic_pool_1: ['zhenyan', 'jinzhongzhao', 'liulian'],
    relic_pool_2: ['baoxin', 'zhengfa'],
    relic_gold_1: ['qiantongshen'],
    relic_gold_2: ['jinyumantang'],
    relic_gold_3: ['tongqianzhen'],
    relic_ctrl_1: ['dingshenfu'],
    relic_ctrl_2: ['suohunling'],
    relic_pair_1: ['huiyinling'],
    relic_pair_2: ['huoyaotong'],
  };

  // 成就（纯展示，不影响数值）
  const ACHIEVEMENTS = [
    { id: 'first_win', name: '初次告捷', desc: '通关一次', test: (s) => s.wins >= 1 },
    { id: 'han5', name: '高番起步', desc: '胡出 5 番以上', test: (s) => s.bestHan >= 5 },
    { id: 'han8', name: '番王', desc: '胡出 8 番以上', test: (s) => s.bestHan >= 8 },
    { id: 'wave20', name: '深不见底', desc: '无尽模式到达第 20 波', test: (s) => s.bestWave >= 20 },
    { id: 'kills500', name: '千军万马', desc: '累计击杀 500 个敌人', test: (s) => s.totalKills >= 500 },
    { id: 'all_char', name: '六师齐聚', desc: '解锁全部 6 位牌师', test: (s) => s.characters.length >= 6 },
    // v1.26：控制 / 金币 / 对子刻子
    { id: 'ctrl100', name: '定身有术', desc: '累计施加 100 次控制效果', test: (s) => (s.totalControl || 0) >= 100 },
    { id: 'ctrl500', name: '万法皆控', desc: '累计施加 500 次控制效果', test: (s) => (s.totalControl || 0) >= 500 },
    { id: 'gold400', name: '富甲一方', desc: '单局获得 400 金', test: (s) => (s.bestGoldSingle || 0) >= 400 },
    { id: 'pairtrip3', name: '刻子成双', desc: '胡出 3 次对子/刻子牌型', test: (s) => (s.pairTripHu || 0) >= 3 },
  ];

  let cache = null;
  let cacheSlot = null;
  let migrated = false;

  // 存储适配器：core/ 不允许直接依赖浏览器 API，
  // 所以这里通过一个可注入的 storage 访问（默认探测全局 localStorage，
  // Node 里没有就给内存实现，保证逻辑层仍可单测）。
  let injectedStorage = null;
  function getStorage() {
    if (injectedStorage) return injectedStorage;
    const ls = root.localStorage;
    if (ls && typeof ls.getItem === 'function') return ls;
    // 兜底：内存实现（Node / 隐私模式）
    if (!root.__mjfMemoryStorage) {
      const mem = {};
      root.__mjfMemoryStorage = {
        getItem: (k) => (k in mem ? mem[k] : null),
        setItem: (k, v) => {
          mem[k] = String(v);
        },
        removeItem: (k) => {
          delete mem[k];
        },
      };
    }
    return root.__mjfMemoryStorage;
  }

  // 由宿主（main.js）注入真正的存储；不注入则用上面的兜底
  function setStorage(st) {
    injectedStorage = st || null;
    cache = null;
    cacheSlot = null;
    migrated = false; // 换存储时重新判定旧存档迁移
  }

  /* ---------------- 多存档槽 ----------------
   * v1.25（玩家要求）：3 个存档位 + 删除存档。
   * 旧版是单存档（键 mjf.save.v1），第一次访问时自动迁到 0 号槽。
   */
  function clampSlot(i) {
    const n = parseInt(i, 10);
    if (!isFinite(n)) return 0;
    return Math.max(0, Math.min(SLOT_COUNT - 1, n));
  }

  function migrateLegacy() {
    if (migrated) return;
    migrated = true;
    try {
      const st = getStorage();
      if (!st || typeof st.getItem !== 'function') return;
      const legacy = st.getItem(SAVE_KEY);
      if (!legacy) return;
      // 只迁到 0 号槽；迁完删掉旧键，避免玩家删档后被“复活”
      if (!st.getItem(SLOT_KEY(0))) st.setItem(SLOT_KEY(0), legacy);
      st.removeItem(SAVE_KEY);
    } catch (e) {
      /* 迁移失败就当作没有旧存档 */
    }
  }

  function activeSlot() {
    migrateLegacy();
    try {
      const st = getStorage();
      const raw = st ? st.getItem(ACTIVE_KEY) : null;
      if (raw != null) return clampSlot(Number(raw));
    } catch (e) {}
    return 0;
  }

  function setActiveSlot(i) {
    const n = clampSlot(i);
    try {
      const st = getStorage();
      if (st) st.setItem(ACTIVE_KEY, String(n));
    } catch (e) {}
    cache = null;
    cacheSlot = null;
    return n;
  }

  function load(slot) {
    const idx = slot == null ? activeSlot() : clampSlot(slot);
    if (cache && cacheSlot === idx) return cache;
    let s = null;
    try {
      const storage = getStorage();
      const raw = storage ? storage.getItem(SLOT_KEY(idx)) : null;
      if (raw) {
        const parsed = JSON.parse(raw);
        s = Object.assign(emptySave(), parsed);
        // 保证数组字段有效
        if (!Array.isArray(s.characters)) s.characters = ['novice'];
        if (!Array.isArray(s.difficulties)) s.difficulties = ['easy', 'normal'];
        if (!Array.isArray(s.modes)) s.modes = ['standard'];
        if (!Array.isArray(s.achievements)) s.achievements = [];
        if (!Array.isArray(s.maps)) s.maps = ['arena'];
        if (!Array.isArray(s.relics)) s.relics = [];
      }
    } catch (e) {
      s = null;
    }
    cache = s || emptySave();
    cacheSlot = idx;
    return cache;
  }

  function save(s) {
    const idx = activeSlot();
    s.updatedAt = Date.now();
    cache = s;
    cacheSlot = idx;
    try {
      const storage = getStorage();
      if (storage) storage.setItem(SLOT_KEY(idx), JSON.stringify(s));
      return true;
    } catch (e) {
      return false;
    }
  }

  // 清空某个槽（默认当前槽）；返回空存档
  function reset(slot) {
    const idx = slot == null ? activeSlot() : clampSlot(slot);
    try {
      const storage = getStorage();
      if (storage) storage.removeItem(SLOT_KEY(idx));
    } catch (e) {}
    const blank = emptySave();
    if (idx === activeSlot()) {
      cache = blank;
      cacheSlot = idx;
    }
    return blank;
  }

  // 删除存档 = 清空该槽（语义化别名，界面用）
  function deleteSlot(slot) {
    return reset(slot);
  }

  function slotInfo(slot) {
    const idx = clampSlot(slot);
    migrateLegacy();
    let s = null;
    try {
      const storage = getStorage();
      const raw = storage ? storage.getItem(SLOT_KEY(idx)) : null;
      if (raw) s = JSON.parse(raw);
    } catch (e) {
      s = null;
    }
    return {
      index: idx,
      empty: !s,
      active: idx === activeSlot(),
      runs: s ? s.runs || 0 : 0,
      wins: s ? s.wins || 0 : 0,
      bestRound: s ? s.bestRound || 0 : 0,
      bestWave: s ? s.bestWave || 0 : 0,
      bestHan: s ? s.bestHan || 0 : 0,
      characters: s && Array.isArray(s.characters) ? s.characters.length : 0,
      updatedAt: s ? s.updatedAt || 0 : 0,
    };
  }

  function slots() {
    const out = [];
    for (let i = 0; i < SLOT_COUNT; i++) out.push(slotInfo(i));
    return out;
  }

  // 检查并应用新解锁，返回本次新解锁的列表
  function checkUnlocks(s) {
    if (!Array.isArray(s.maps)) s.maps = ['arena'];
    if (s.maps.indexOf('arena') < 0) s.maps.unshift('arena');
    if (!Array.isArray(s.relics)) s.relics = [];
    const fresh = [];
    for (const rule of UNLOCK_RULES) {
      if (!rule.test(s)) continue;
      let already = false;
      if (rule.kind === 'character') already = s.characters.indexOf(rule.value) >= 0;
      else if (rule.kind === 'difficulty') already = s.difficulties.indexOf(rule.value) >= 0;
      else if (rule.kind === 'mode') already = s.modes.indexOf(rule.value) >= 0;
      else if (rule.kind === 'map') already = s.maps.indexOf(rule.value) >= 0;
      else if (rule.kind === 'relic') already = s.achievements.indexOf(rule.id) >= 0;
      else if (rule.kind === 'capacity') already = s.achievements.indexOf(rule.id) >= 0;
      /* v1.25（玩家反馈「获得过却显示未获得」）：
       * apply 本身是幂等的（加地图 / 加遗物 / 容量只在未满时提升），
       * 所以即使成就已经记录过，也再跑一次 —— 这样历史存档里「成就有了但 relics 列表缺了」能自愈。 */
      if (rule.apply) rule.apply(s);
      if (already) continue;

      if (rule.kind === 'character') s.characters.push(rule.value);
      else if (rule.kind === 'difficulty') s.difficulties.push(rule.value);
      else if (rule.kind === 'mode') s.modes.push(rule.value);
      else if (rule.kind === 'map' && s.maps.indexOf(rule.value) < 0) s.maps.push(rule.value);
      s.achievements.push(rule.id);
      fresh.push(rule);
    }
    // 成就
    for (const a of ACHIEVEMENTS) {
      if (a.test(s) && s.achievements.indexOf('ach_' + a.id) < 0) {
        s.achievements.push('ach_' + a.id);
        fresh.push({ id: 'ach_' + a.id, name: a.name, kind: 'achievement', desc: a.desc });
      }
    }
    return fresh;
  }

  // 一局结束后调用：记录统计并检查解锁
  function recordRun(info) {
    const s = load();
    s.runs += 1;
    if (info.win) s.wins += 1;
    if (info.round && info.round > s.bestRound) s.bestRound = info.round;
    if (info.wave && info.wave > s.bestWave) s.bestWave = info.wave;
    if (info.han && info.han > s.bestHan) s.bestHan = info.han;
    if (info.kills) s.totalKills += info.kills;
    // v1.26：金币 / 控制 / 对子刻子统计
    if (info.goldEarned) {
      s.totalGoldEarned = (s.totalGoldEarned || 0) + info.goldEarned;
      if (info.goldEarned > (s.bestGoldSingle || 0)) s.bestGoldSingle = info.goldEarned;
    }
    if (info.goldSpent) {
      s.totalGoldSpent = (s.totalGoldSpent || 0) + info.goldSpent;
      if (info.goldSpent > (s.bestSpentSingle || 0)) s.bestSpentSingle = info.goldSpent;
    }
    if (info.control) s.totalControl = (s.totalControl || 0) + info.control;
    if (info.pairTripHu) s.pairTripHu = (s.pairTripHu || 0) + 1;
    const fresh = checkUnlocks(s);
    save(s);
    return { save: s, unlocked: fresh };
  }

  // 查询某个角色/难度/模式/地图是否已解锁
  function isUnlocked(kind, value) {
    const s = load();
    if (kind === 'character') return s.characters.indexOf(value) >= 0;
    if (kind === 'difficulty') return s.difficulties.indexOf(value) >= 0;
    if (kind === 'mode') return s.modes.indexOf(value) >= 0;
    if (kind === 'map') return (s.maps || ['arena']).indexOf(value) >= 0;
    if (kind === 'relic') return (s.relics || []).indexOf(value) >= 0;
    return true;
  }

  /* 当前可用于牌池的锁定遗物（v1.25）：
   * 同时看存档里的 relics 列表与「已完成的遗物池规则」，
   * 旧存档里「成就已记录但 relics 缺项」也能正确显示为已获得。 */
  function unlockedRelicList() {
    const s = load();
    const out = (s.relics || []).slice();
    for (const rule of UNLOCK_RULES) {
      if (rule.kind !== 'relic') continue;
      const grants = rule.grants || UNLOCK_RULES_GRANTS[rule.id] || [];
      if (!grants.length) continue;
      const done = s.achievements.indexOf(rule.id) >= 0 || rule.test(s);
      if (!done) continue;
      for (const id of grants) if (out.indexOf(id) < 0) out.push(id);
    }
    return out;
  }

  // 已解锁的地图列表
  function unlockedMaps() {
    const s = load();
    const out = s.maps && s.maps.length ? s.maps.slice() : ['arena'];
    if (out.indexOf('arena') < 0) out.unshift('arena');
    return out;
  }

  // 解锁进度（供界面展示）
  function progressList() {
    const s = load();
    return UNLOCK_RULES.map((r) => {
      let done = false;
      if (r.kind === 'character') done = s.characters.indexOf(r.value) >= 0;
      else if (r.kind === 'difficulty') done = s.difficulties.indexOf(r.value) >= 0;
      else if (r.kind === 'mode') done = s.modes.indexOf(r.value) >= 0;
      else if (r.kind === 'map') done = (s.maps || []).indexOf(r.value) >= 0;
      else done = s.achievements.indexOf(r.id) >= 0;
      return {
        id: r.id,
        name: r.name,
        kind: r.kind,
        desc: r.desc,
        done,
        progress: r.progress ? r.progress(s) : '',
      };
    });
  }

  function achievementList() {
    const s = load();
    return ACHIEVEMENTS.map((a) => ({
      id: a.id,
      name: a.name,
      desc: a.desc,
      done: s.achievements.indexOf('ach_' + a.id) >= 0,
    }));
  }

  MJF.Save = {
    SLOT_COUNT,
    setStorage,
    load,
    slots,
    slotInfo,
    activeSlot,
    setActiveSlot,
    deleteSlot,
    save,
    reset,
    recordRun,
    isUnlocked,
    unlockedRelicList,
    unlockedMaps,
    checkUnlocks,
    progressList,
    achievementList,
    UNLOCK_RULES,
    ACHIEVEMENTS,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
