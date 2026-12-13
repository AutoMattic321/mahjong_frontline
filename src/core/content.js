/* 雀阵前线 - 内容数据：地图、敌人、波次、遗物、牌师 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});

  const COLS = 8;
  const ROWS = 4;

  /* ---------------- 地图 ---------------- */
  // 横向 8 列 × 4 行。两个出怪点（左上 / 左下），一个保护点（右侧中路）。
  // 两条路径各拐 2 次，在中段汇合后一起推向保护点 —— 简单、一眼能看懂。
  //
  //   出怪A ──→ ┐
  //             │  汇合 ──→ 保护点
  //   出怪B ──→ ┘
  const MAIN_MAP = {
    id: 'arena',
    name: '八方牌阵',
    desc: '两个出怪点、一条汇合后的通路，去往右侧保护点。',
    paths: [
      // 上路：右走 → 下拐 → 右走
      [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7]],
      // 下路：右走 → 上拐 → 右走
      [[3, 0], [3, 1], [3, 2], [3, 3], [3, 4], [3, 5], [2, 5], [2, 6], [2, 7]],
    ],
    gates: [[2, 8]],
    spawns: [[0, 0], [3, 0]],
    accent: '#6a5a3e',
  };

  /* 第二张地图（v1.8，局外成长解锁；v1.21 按玩家反馈重做）
   *
   * 玩家反馈：「第二张地图的出怪点太多，路上与路外格比例要与第一张图接近，
   * 同时敌方走过的距离不能太短」。
   *
   * v1.20 及以前：4 个出怪点 + 4 条 9~10 格的独立短路径，路径格 38 个
   * （占 32 格的 119%，大量重叠），场上几乎没有安全的路外格。
   *
   * 现在：**2 个出怪点、4 条回廊**（每个出怪点分岔出两条），
   * 路径格 20 个（62.5%），第一张图是 16 个（50%），比例接近；
   * 每条回廊 9~10 格，和第一张图（9~10 格）一样长，不会「刚出场就进门」。
   * 保留「分兵」的特色：两条回廊走中路、两条绕上下边，火力不能只堆一处。 */
  const CROSS_MAP = {
    id: 'cross',
    name: '四门回廊',
    desc: '两个出怪点各分出两条回廊，四条路依次汇入保护点，考验分兵。',
    paths: [
      // 上出怪点 → 直落中路 → 右行
      [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7]],
      // 上出怪点 → 沿上沿一格后下到第二排，再压回中路
      [[0, 0], [0, 1], [1, 1], [1, 2], [1, 3], [1, 4], [2, 4], [2, 5], [2, 6], [2, 7]],
      // 下出怪点 → 贴上沿再压回中路
      [[3, 0], [3, 1], [3, 2], [3, 3], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7]],
      // 下出怪点 → 直落中路 → 右行
      [[3, 0], [2, 0], [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7]],
    ],
    gates: [[2, 8]],
    spawns: [[0, 0], [3, 0]],
    accent: '#5a6a7e',
    // 每波的敌人数略少，但路径多，实际压力靠分散
    waveScale: 0.9,
  };

  /* 第三张地图：单路 S 形长路（v1.8；v1.21 按玩家反馈缩短）
   *
   * 反馈：「后两张地图的敌方路线占比太大……路上与路外格比例要与第一张图接近」。
   * 原来一条路占 25 格（78%），场上几乎没有安全位；现在 16 格（50%），
   * 和第一张图的 16 格完全一致，但仍是单路，所以「把火力压在一处」的定位不变。 */
  const SERPENT_MAP = {
    id: 'serpent',
    name: '蛇行长道',
    desc: '一条 S 形长路走遍四条横排，适合把火力压在一处打穿。',
    paths: [
      [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [1, 3], [1, 2], [1, 1],
       [2, 1], [2, 2], [2, 3], [2, 4], [2, 5], [3, 5], [3, 6], [3, 7]],
    ],
    gates: [[3, 8]],
    spawns: [[0, 0]],
    accent: '#6a3e5a',
    waveScale: 1.1,
  };

  const MAPS = { arena: MAIN_MAP, cross: CROSS_MAP, serpent: SERPENT_MAP };
  const MAP_ORDER = ['arena', 'cross', 'serpent'];

  /* ---------------- 敌人 ----------------
   * v1.8：玩家反馈「敌方数值还是不够看，基础数值提 300%」。
   * 实测把血量 / 护甲 / 攻击同时 ×3 会直接把游戏打成不可通关
   * （标准难度 AI 胜率只有 10%，且多数死在中盘），所以拆开给：
   *   血量 ×2.6  —— 玩家最直观能感觉到的「肉」
   *   护甲 ×1.35 —— 护甲收益非线性，抬太多会让低伤高频阵容直接失效
   *   攻击 ×1.5  —— 让单位有被打死的压力，但不至于一两下就没了
   * 三档难度再各自乘档位倍率，差距控制在 ±25% 以内。 */
  const ENEMY_TUNING = {
    hp: 2.6,
    armor: 1.35,
    atk: 1.5,
  };

  const RAW_ENEMIES = {
    paper: {
      id: 'paper', name: '纸偶', kind: 'normal',
      hp: 72, armor: 4, mres: 2, speed: 0.55, atk: 8, gold: 1, leak: 1,
      radius: 0.32, tint: '#e8ddc8', desc: '属性均衡的纸人，最常见的来敌。',
    },
    rat: {
      id: 'rat', name: '急行鼠', kind: 'normal',
      hp: 46, armor: 0, mres: 0, speed: 1.12, atk: 6, gold: 1, leak: 1,
      radius: 0.28, tint: '#b9a48c', desc: '移动极快，需要减速与高频攻击。',
    },
    turtle: {
      id: 'turtle', name: '铁甲龟', kind: 'elite',
      hp: 220, armor: 26, mres: 8, speed: 0.34, atk: 12, gold: 6, leak: 5,
      radius: 0.36, tint: '#6f7f6a', desc: '高护甲，需要破甲或高单次伤害。',
    },
    split: {
      id: 'split', name: '分裂兽', kind: 'normal',
      hp: 135, armor: 5, mres: 5, speed: 0.5, atk: 9, gold: 3, leak: 1,
      radius: 0.33, tint: '#9a6a8a', desc: '死亡后分裂成两只小兽。',
      onDeath: { type: 'mini', count: 2 },
    },
    mini: {
      id: 'mini', name: '小分裂兽', kind: 'normal',
      hp: 38, armor: 2, mres: 0, speed: 0.8, atk: 5, gold: 1, leak: 1,
      radius: 0.22, tint: '#b48aa4', desc: '分裂产物。',
      hideCodex: true,
    },
    jammer: {
      id: 'jammer', name: '干扰者', kind: 'elite',
      hp: 160, armor: 10, mres: 12, speed: 0.44, atk: 7, gold: 5, leak: 2,
      radius: 0.34, tint: '#7f7f9a', desc: '光环：附近单位攻速降低。',
      abilities: [{ kind: 'jamAura', radius: 2.6, v: 0.28 }],
    },
    mirage: {
      id: 'mirage', name: '迷雾妖', kind: 'normal',
      hp: 120, armor: 4, mres: 14, speed: 0.5, atk: 8, gold: 4, leak: 1,
      radius: 0.32, tint: '#8ea6b8', desc: '周期性进入迷雾，获得闪避。',
      abilities: [{ kind: 'fog', on: 2.4, off: 2.0, dodge: 0.6 }],
    },
    gourmand: {
      id: 'gourmand', name: '贪食者', kind: 'elite',
      hp: 180, armor: 6, mres: 8, speed: 0.44, atk: 9, gold: 8, leak: 3,
      radius: 0.34, tint: '#a08040',
      desc: '经过时吞掉玩家的金币，优先击杀。',
      abilities: [{ kind: 'eatGold', interval: 2.2, v: 3 }],
    },

    // ===== v0.8 新增敌人 =====
    bomber: {
      id: 'bomber', name: '炮仗鬼', kind: 'normal',
      hp: 90, armor: 6, mres: 6, speed: 0.62, atk: 10, gold: 4, leak: 1,
      radius: 0.3, tint: '#c05040', desc: '死亡时自爆，对周围我方单位造成伤害。',
      onDeath: { type: 'boom' },
    },
    shieldman: {
      id: 'shieldman', name: '盾牌兵', kind: 'normal',
      hp: 150, armor: 14, mres: 10, speed: 0.42, atk: 8, gold: 4, leak: 1,
      radius: 0.34, tint: '#6a7a8a', desc: '每 5 秒回复自身护甲，需要破甲或高频攻击。',
      abilities: [{ kind: 'regenArmor', interval: 5, v: 0.3 }],
    },
    summoner: {
      id: 'summoner', name: '唤牌鬼', kind: 'elite',
      hp: 200, armor: 8, mres: 16, speed: 0.36, atk: 9, gold: 7, leak: 3,
      radius: 0.36, tint: '#8a6a9a', desc: '周期召唤小纸偶，优先击杀。',
      abilities: [{ kind: 'summoner', interval: 6.5, type: 'paper', count: 1 }],
    },

    // ===== v1.8 新增敌人 =====
    // 机制型敌人：给阵容制造新的麻烦，而不是单纯加血
    warden: {
      id: 'warden', name: '锁阵卒', kind: 'normal',
      hp: 110, armor: 8, mres: 8, speed: 0.46, atk: 9, gold: 4, leak: 1,
      radius: 0.3, tint: '#7a6a5a', desc: '会封印挡路的单位，逼迫你分散防线。',
      abilities: [{ kind: 'disable', interval: 7, dur: 1.4, label: '锁阵' }],
    },
    healer: {
      id: 'healer', name: '续命怪', kind: 'elite',
      hp: 170, armor: 6, mres: 12, speed: 0.4, atk: 7, gold: 6, leak: 2,
      radius: 0.34, tint: '#7aa890', desc: '会给附近的敌人回血，不处理就会拖成僵局。',
      abilities: [{ kind: 'healAura', interval: 2.6, v: 0.06 }],
    },
    spiker: {
      id: 'spiker', name: '刺甲虫', kind: 'normal',
      hp: 130, armor: 12, mres: 6, speed: 0.5, atk: 11, gold: 4, leak: 1,
      radius: 0.31, tint: '#a08070', desc: '被近战单位拦住时，反伤给拦它的单位。',
      abilities: [{ kind: 'thorns', v: 0.35 }],
    },

    // ===== v1.22 新增：中毒 / 吸血两条机制 =====
    plague: {
      id: 'plague', name: '疫鬼', kind: 'normal',
      hp: 125, armor: 6, mres: 10, speed: 0.5, atk: 8, gold: 4, leak: 1,
      radius: 0.32, tint: '#7a9a5a', desc: '攻击附带中毒，被咬的单位会持续掉血，无视防御。',
      abilities: [{ kind: 'poisonHit', v: 0.05, dur: 3 }],
    },
    vampire: {
      id: 'vampire', name: '吸血蝠', kind: 'elite',
      hp: 210, armor: 12, mres: 12, speed: 0.44, atk: 11, gold: 7, leak: 2,
      radius: 0.34, tint: '#8a3048', desc: '咬到单位时回复自身生命，拖久了很难打死。',
      abilities: [{ kind: 'lifesteal', v: 0.35 }],
    },

    // ===== 新增首领 =====
    mirror: {
      id: 'mirror', name: '照妖镜', kind: 'boss', boss: true,
      hp: 3400, armor: 18, mres: 18, speed: 0.3, atk: 15, gold: 16, leak: 20,
      radius: 0.54, tint: '#7a9ac0', desc: '首领：反弹一部分受到的伤害给最近的我方单位。',
      abilities: [
        { kind: 'reflect', v: 0.15, interval: 2.5 },
        { kind: 'summon', interval: 9, type: 'mini', count: 2 },
      ],
    },

    shuffle: {
      id: 'shuffle', name: '洗牌妖', kind: 'boss', boss: true,
      hp: 2500, armor: 12, mres: 8, speed: 0.3, atk: 14, gold: 20, leak: 20,
      radius: 0.52, scaleHint: 1.0, tint: '#c09a5a', desc: '首领：定期打乱我方单位，使其短暂失效。',
      abilities: [
        { kind: 'disable', interval: 6.5, dur: 2.4, label: '洗牌' },
        { kind: 'summon', interval: 9, type: 'paper', count: 2 },
      ],
    },
    breaker: {
      id: 'breaker', name: '断牌兽', kind: 'boss', boss: true,
      hp: 6000, armor: 30, mres: 20, speed: 0.26, atk: 20, gold: 30, leak: 20,
      radius: 0.56, scaleHint: 1.15, tint: '#8b5a4a', desc: '首领：封印组合单位，禁止其攻击。',
      abilities: [
        { kind: 'disable', interval: 5.5, dur: 2.0, label: '断牌' },
        { kind: 'shield', v: 0.25, interval: 8 },
      ],
    },
    thirteen: {
      id: 'thirteen', name: '十三面相', kind: 'boss', boss: true, finalBoss: true,
      hp: 8500, armor: 24, mres: 24, speed: 0.28, atk: 26, gold: 50, leak: 999,
      radius: 0.62, scaleHint: 1.35, tint: '#b04a6a', desc: '最终首领：随我方牌型改变抗性，进入保护点即失败。',
      abilities: [
        { kind: 'resistShift', interval: 7, label: '面相' },
        { kind: 'summon', interval: 8, type: 'mini', count: 2 },
        { kind: 'enrage', at: 0.5, speedMul: 1.5 },
      ],
    },
    // v1.8 最终首领候选：第二个终盘 BOSS，机制是「召唤 + 护盾 + 狂暴」
    tyrant: {
      id: 'tyrant', name: '牌霸', kind: 'boss', boss: true, finalBoss: true,
      hp: 9600, armor: 28, mres: 22, speed: 0.26, atk: 28, gold: 55, leak: 999,
      radius: 0.64, scaleHint: 1.4, tint: '#9a5a8a', desc: '最终首领：不断召唤爪牙并叠盾，拖久了会滚雪球。',
      abilities: [
        { kind: 'summon', interval: 7, type: 'shieldman', count: 2 },
        { kind: 'shield', v: 0.3, interval: 9 },
        { kind: 'enrage', at: 0.45, speedMul: 1.6 },
      ],
    },
  };

  // 应用数值调优（不改原始定义，方便以后调整倍率）
  const ENEMIES = {};
  for (const id of Object.keys(RAW_ENEMIES)) {
    const d = RAW_ENEMIES[id];
    ENEMIES[id] = Object.assign({}, d, {
      hp: Math.round(d.hp * ENEMY_TUNING.hp),
      armor: Math.round(d.armor * ENEMY_TUNING.armor),
      mres: Math.round(d.mres * ENEMY_TUNING.armor),
      atk: Math.round(d.atk * ENEMY_TUNING.atk),
    });
  }

  const ENEMY_ORDER = ['paper', 'rat', 'turtle', 'split', 'jammer', 'mirage', 'bomber', 'shieldman', 'summoner', 'gourmand', 'warden', 'healer', 'spiker', 'plague', 'vampire'];

  /* ---------------- 敌人机制说明（给玩家看的，不是内部字段） ----------------
   * 玩家反馈「敌方机制有没有 bug 玩家是不知道的」—— 把每条能力翻译成
   * 「它会做什么 / 你该怎么应对」两句话，在图鉴和悬停提示里显示。 */
  const ABILITY_DOC = {
    jamAura: {
      what: '周围 2.6 格内的我方单位攻速降低',
      counter: '把主力挪远，或先集火秒掉它',
    },
    fog: {
      what: '周期性进入迷雾，期间有几率完全闪避攻击',
      counter: '用高频攻击和范围伤害，别指望单发爆发',
    },
    eatGold: {
      what: '靠近我方单位时，每 2.2 秒吞掉金币',
      counter: '优先击杀，别让它贴上来',
    },
    regenArmor: {
      what: '每 5 秒回复一部分护甲',
      counter: '用破甲（刻子/对对和）压住，或高单次伤害',
    },
    summoner: {
      what: '周期性召唤小怪',
      counter: '越拖越难受，优先点掉本体',
    },
    reflect: {
      what: '每 2.5 秒把伤害反弹给最近的我方单位',
      counter: '别把单位堆在它附近，分散站位',
    },
    disable: {
      what: '周期性封印一个我方组合，令其一段时间无法攻击',
      counter: '别把宝押在单一核心单位上',
    },
    shield: {
      what: '周期性给自己套一层护盾（吸收伤害）',
      counter: '用真伤或高爆发在护盾间隙打穿',
    },
    resistShift: {
      what: '定期切换抗性：物理 ↔ 法术，抵抗的那一侧伤害只剩 55%',
      counter: '物理与法术搭配使用，别做单一阵容',
    },
    enrage: {
      what: '血量降到一半时进入狂暴，移动速度提升',
      counter: '留好爆发，别让残血首领跑进门',
    },
    // v1.8 新增
    healAura: {
      what: '周期性给附近受伤的敌人回血',
      counter: '优先点掉它，否则前排怎么打都打不死',
    },
    thorns: {
      what: '被近战单位拦住时，对拦路的单位反伤',
      counter: '用场外（不阻挡）的输出打它，别硬挡',
    },
    // v1.22
    poisonHit: {
      what: '攻击附带中毒：被咬的单位持续掉血，无视护甲与法抗',
      counter: '优先点掉它；中毒无法用防御减免，血少的单位别硬挡',
    },
    lifesteal: {
      what: '咬到单位时回复自身生命（按造成的伤害）',
      counter: '用真伤与破甲压血线，拖久了它会一路吸回来',
    },
  };

  // 把敌人定义翻译成「机制 + 应对」的可读条目
  function enemyMechanics(id) {
    const def = ENEMIES[id];
    if (!def) return [];
    const out = [];
    for (const a of def.abilities || []) {
      const doc = ABILITY_DOC[a.kind];
      if (doc) out.push({ kind: a.kind, what: doc.what, counter: doc.counter });
    }
    if (def.onDeath && def.onDeath.type === 'boom') {
      out.push({ kind: 'onDeath', what: '死亡时自爆，对周围我方单位造成伤害', counter: '别让它死在你的单位堆里' });
    } else if (def.onDeath) {
      out.push({ kind: 'onDeath', what: '死亡后分裂成 ' + (def.onDeath.count || 2) + ' 只小兽', counter: '准备范围伤害清分裂体' });
    }
    return out;
  }

  /* ---------------- 波次 ---------------- */
  // waves: 依次生成的敌群；gap 为群内间隔，delay 为群与群之间的间隔
  // hpMul 曲线（v1.7 按反馈「敌方数值成长太慢」整体调陡）：
  //   第一幕 1.0 → 2.1，第二幕 2.1 → 4.0，第三幕 4.0 → 6.6
  const ROUNDS = [
    { n: 1, act: 1, hpMul: 1, gold: 4, name: '初阵', waves: [{ type: 'paper', count: 8, gap: 1.3 }] },
    { n: 2, act: 1, hpMul: 1.15, gold: 4, name: '疾行', waves: [{ type: 'paper', count: 8, gap: 1.1 }, { type: 'rat', count: 4, gap: 0.9, delay: 1.2 }] },
    { n: 3, act: 1, hpMul: 1.4, gold: 4, name: '铁甲', elite: true, waves: [{ type: 'paper', count: 8, gap: 1.0 }, { type: 'rat', count: 6, gap: 0.8, delay: 0.8 }, { type: 'turtle', count: 1, gap: 1, delay: 1.0 }] },
    { n: 4, act: 1, hpMul: 1.7, gold: 5, name: '混战', elite: true, waves: [{ type: 'paper', count: 10, gap: 0.9 }, { type: 'rat', count: 6, gap: 0.7, delay: 0.8 }, { type: 'turtle', count: 2, gap: 2.0, delay: 0.8 }] },
    { n: 5, act: 1, hpMul: 2.1, gold: 8, name: '洗牌妖', boss: true, waves: [{ type: 'paper', count: 8, gap: 0.9 }, { type: 'shuffle', count: 1, gap: 1, delay: 1.2 }] },
    { n: 6, act: 2, hpMul: 2.2, gold: 5, name: '二幕·起', waves: [{ type: 'paper', count: 12, gap: 0.75 }, { type: 'rat', count: 8, gap: 0.6, delay: 0.8 }] },
    { n: 7, act: 2, hpMul: 2.5, gold: 5, name: '龟阵', waves: [{ type: 'rat', count: 10, gap: 0.6 }, { type: 'turtle', count: 3, gap: 2.0, delay: 0.8 }] },
    { n: 8, act: 2, hpMul: 2.8, gold: 6, name: '分裂', elite: true, waves: [{ type: 'paper', count: 10, gap: 0.7 }, { type: 'split', count: 4, gap: 1.4, delay: 0.8 }, { type: 'bomber', count: 2, gap: 1.8, delay: 0.8 }, { type: 'jammer', count: 2, gap: 2.2, delay: 0.8 }, { type: 'warden', count: 1, gap: 1, delay: 0.8 }, { type: 'plague', count: 2, gap: 1.6, delay: 0.8 }] },
    { n: 9, act: 2, hpMul: 3.2, gold: 6, name: '迷雾', elite: true, waves: [{ type: 'rat', count: 12, gap: 0.5 }, { type: 'mirage', count: 3, gap: 1.6, delay: 0.8 }, { type: 'shieldman', count: 2, gap: 2.0, delay: 0.8 }, { type: 'gourmand', count: 1, gap: 1, delay: 0.8 }, { type: 'spiker', count: 2, gap: 1.8, delay: 0.8 }, { type: 'turtle', count: 2, gap: 2.0, delay: 0.8 }] },
    { n: 10, act: 2, hpMul: 4.0, gold: 10, name: '断牌兽', boss: true, waves: [{ type: 'split', count: 5, gap: 1.2 }, { type: 'healer', count: 1, gap: 1, delay: 0.6 }, { type: 'breaker', count: 1, gap: 1, delay: 1.2 }] },
    { n: 11, act: 3, hpMul: 4.0, gold: 6, name: '三幕·起', waves: [{ type: 'paper', count: 12, gap: 0.6 }, { type: 'rat', count: 10, gap: 0.5, delay: 0.6 }, { type: 'bomber', count: 3, gap: 1.3, delay: 0.6 }, { type: 'warden', count: 2, gap: 1.6, delay: 0.6 }, { type: 'mirage', count: 3, gap: 1.4, delay: 0.6 }] },
    { n: 12, act: 3, hpMul: 4.5, gold: 6, name: '铜墙', elite: true, waves: [{ type: 'turtle', count: 5, gap: 1.4 }, { type: 'shieldman', count: 3, gap: 1.8, delay: 0.6 }, { type: 'split', count: 4, gap: 1.2, delay: 0.6 }, { type: 'summoner', count: 1, gap: 1, delay: 0.6 }, { type: 'jammer', count: 2, gap: 2.0, delay: 0.6 }, { type: 'spiker', count: 2, gap: 1.6, delay: 0.6 }, { type: 'vampire', count: 2, gap: 2.2, delay: 0.6 }] },
    { n: 13, act: 3, hpMul: 5.1, gold: 7, name: '雾潮', elite: true, waves: [{ type: 'rat', count: 12, gap: 0.45 }, { type: 'mirage', count: 5, gap: 1.2, delay: 0.6 }, { type: 'gourmand', count: 2, gap: 2.0, delay: 0.6 }, { type: 'summoner', count: 2, gap: 2.2, delay: 0.6 }, { type: 'healer', count: 2, gap: 2.2, delay: 0.6 }, { type: 'turtle', count: 3, gap: 1.8, delay: 0.6 }] },
    { n: 14, act: 3, hpMul: 5.8, gold: 7, name: '精锐', elite: true, waves: [{ type: 'turtle', count: 5, gap: 1.4 }, { type: 'shieldman', count: 4, gap: 1.5, delay: 0.6 }, { type: 'jammer', count: 3, gap: 1.8, delay: 0.6 }, { type: 'spiker', count: 3, gap: 1.3, delay: 0.6 }, { type: 'split', count: 5, gap: 1.0, delay: 0.6 }, { type: 'bomber', count: 3, gap: 1.2, delay: 0.6 }, { type: 'mirage', count: 3, gap: 1.2, delay: 0.6 }, { type: 'plague', count: 3, gap: 1.3, delay: 0.6 }] },
    { n: 15, act: 3, hpMul: 6.6, gold: 12, name: '十三面相', boss: true, final: true, waves: [{ type: 'split', count: 2, gap: 2.2 }, { type: 'healer', count: 1, gap: 1, delay: 0.8 }, { type: 'mirror', count: 1, gap: 1, delay: 1.0 }, { type: 'thirteen', count: 1, gap: 1, delay: 2.4 }] },
  ];

  /* ---------------- 遗物 ---------------- */
  const RELICS = {
    zupu: { id: 'zupu', name: '祖传牌谱', rarity: 'common', icon: 'scroll', desc: '顺子单位攻速 +45%', mods: { kindAspd: { run: 0.45 } } },
    hongzhong: { id: 'hongzhong', name: '红中令', rarity: 'rare', icon: 'seal', desc: '红中刻子/杠 附加 40% 真实伤害', mods: { zhongTrue: 0.4 } },
    lianzhuang: { id: 'lianzhuang', name: '连庄', rarity: 'rare', icon: 'flag', desc: '无漏怪通关后，下回合全单位攻击 +20%（最多叠 3 层）', mods: { winStreak: 0.2 } },
    gangshangkaihua: { id: 'gangshangkaihua', name: '杠上开花', rarity: 'rare', icon: 'flower', desc: '每次杠后，胡牌倍率永久 +15%（本局）', mods: { kanBonus: 0.15 } },
    qingyise: { id: 'qingyise', name: '清一色牌谱', rarity: 'epic', icon: 'book', desc: '同花色单位伤害 +40%，其他花色 -18%', mods: { mainSuitAtk: 0.4, offSuitAtk: -0.18 } },
    huntabei: { id: 'huntabei', name: '混搭茶盏', rarity: 'common', icon: 'cup', desc: '场上每有一种花色，全体攻击 +9%', mods: { perSuitAtk: 0.09 } },
    wuxiekeji: { id: 'wuxiekeji', name: '无懈可击', rarity: 'rare', icon: 'shield', desc: '对子单位每 3 秒为周围友军生成护盾', mods: { pairShield: 0.09 } },
    facaifu: { id: 'facaifu', name: '发财符', rarity: 'common', icon: 'coin', desc: '每波结束额外获得 4 金币', mods: { goldPerWave: 4 } },
    duanyaojiu: { id: 'duanyaojiu', name: '断幺九符', rarity: 'common', icon: 'tag', desc: '场上没有 1/9 牌时，全体攻击 +26%', mods: { condYaojiu: 0.26 } },
    yupaixia: { id: 'yupaixia', name: '余牌匣', rarity: 'common', icon: 'box', desc: '手牌上限 +2', mods: { handSize: 2 } },
    heidilaoyue: { id: 'heidilaoyue', name: '河底捞月', rarity: 'common', icon: 'moon', desc: '战斗结束时，手牌中每张牌转化为 2 金币', mods: { handGold: 2 } },
    shuangxi: { id: 'shuangxi', name: '双喜临门', rarity: 'rare', icon: 'double', desc: '对子单位阻挡数 +1，生命 +35%', mods: { pairBlock: 1, pairHp: 0.35 } },
    tiebi: { id: 'tiebi', name: '铁壁', rarity: 'common', icon: 'wall', desc: '筒子单位生命 +50%', mods: { suitHp: { p: 0.5 } } },
    sanlianbao: { id: 'sanlianbao', name: '三连宝', rarity: 'rare', icon: 'triple', desc: '刻子单位伤害 +40%', mods: { kindAtk: { triplet: 0.4 } } },
    guanxing: { id: 'guanxing', name: '观星', rarity: 'common', icon: 'star', desc: '商店刷新费用 -1，且每次进入商店额外 +1 金币', mods: { refreshDiscount: 1, shopGold: 1 } },
    jisuo: { id: 'jisuo', name: '急所', rarity: 'rare', icon: 'target', desc: '对精英与首领造成的伤害 +45%', mods: { eliteDmg: 0.45 } },

    // ===== v0.8 新增遗物 =====
    // v1.7：反馈「开局是什么的开局？改成接下来每个回合多摸一张」
    paiju: { id: 'paiju', name: '牌局老手', rarity: 'common', icon: 'hand', desc: '接下来每个回合多摸 1 张牌', mods: { drawPerRound: 1 } },
    quanfeng: { id: 'quanfeng', name: '劝风铃', rarity: 'rare', icon: 'wind', desc: '敌人移动速度 -12%', mods: { enemySlow: 0.12 } },
    tiefanzhen: { id: 'tiefanzhen', name: '铁饭镇', rarity: 'common', icon: 'shield', desc: '保护点生命 +20', mods: { protectHp: 20 } },
    baoxin: { id: 'baoxin', name: '豹心', rarity: 'epic', icon: 'target', desc: '暴击：每次攻击有 20% 概率造成 1.8 倍伤害', mods: { critChance: 0.2, critMul: 1.8 } },
    jingxifu: { id: 'jingxifu', name: '精细符', rarity: 'rare', icon: 'star', desc: '组合单位攻速 +18%', mods: { allAspd: 0.18 } },
    zhengfa: { id: 'zhengfa', name: '阵法图', rarity: 'epic', icon: 'scroll', desc: '每有一组面子，全体攻击 +5%', mods: { perMeldAtk: 0.05 } },
    yishou: { id: 'yishou', name: '一手遮天', rarity: 'rare', icon: 'double', desc: '顺子与刻子额外攻击 1 个目标', mods: { extraTarget: 1 } },
    qiankun: { id: 'qiankun', name: '乾坤袋', rarity: 'common', icon: 'box', desc: '商店多 1 个商品位', mods: { shopSlot: 1 } },
    mingjing: { id: 'mingjing', name: '明镜台', rarity: 'common', icon: 'moon', desc: '选牌时多 1 个选项', mods: { rewardOption: 1 } },
    xueqi: { id: 'xueqi', name: '血气方刚', rarity: 'rare', icon: 'heart', desc: '保护点每回合回复 6 点', mods: { regenRound: 6 } },

    // ===== v1.7 新增遗物 =====
    zuopin: { id: 'zuopin', name: '作牌谱', rarity: 'rare', icon: 'book', desc: '对子单位攻速 +20%，生命 +25%（对子流专属）', mods: { kindAspd: { pair: 0.2 }, pairHp: 0.25 } },
    jinzhongzhao: { id: 'jinzhongzhao', name: '金钟罩', rarity: 'epic', icon: 'shield', desc: '全场减伤 18%，但全体攻速 -6%', mods: { globalGuard: 0.18, globalAspd: -0.06 } },
    jiuyao: { id: 'jiuyao', name: '幺九谱', rarity: 'rare', icon: 'tag', desc: '幺九牌与字牌单位伤害 +30%', mods: { condYaojiu: 0, yaojiuAtk: 0.3 } },
    liulian: { id: 'liulian', name: '六连庄', rarity: 'epic', icon: 'flag', desc: '每回合开始额外摸 1 张，且手牌上限 +1', mods: { drawPerRound: 1, handSize: 1 } },
    tiesuan: { id: 'tiesuan', name: '铁算盘', rarity: 'common', icon: 'coin', desc: '击杀掉落的金币 +50%', mods: { goldGain: 0.5 } },
    zhenyan: { id: 'zhenyan', name: '真言符', rarity: 'epic', icon: 'seal', desc: '所有攻击附带 12% 真实伤害', mods: { allTrue: 0.12 } },

    /* ===== v1.22：金币转化 / 控制 / 吸血 / 中毒 =====
     * 玩家要求「增加几个把金币数量转成增伤/攻速/控制效果的遗物」，
     * 让无尽后期堆积的金币有去处（开战时按持有金币结算一次）。 */
    jinyumantang: { id: 'jinyumantang', name: '金玉满堂', rarity: 'epic', icon: 'gold', desc: '每 100 金：全体攻击 +3%（开战时结算）', mods: { goldAtkPer100: 0.03 } },
    qiantongshen: { id: 'qiantongshen', name: '钱通神', rarity: 'rare', icon: 'coin', desc: '每 100 金：全体攻速 +1.5%（开战时结算）', mods: { goldAspdPer100: 0.015 } },
    tongqianzhen: { id: 'tongqianzhen', name: '铜钱阵', rarity: 'rare', icon: 'grid', desc: '每 100 金：眩晕概率 +1%（最多 +30%）', mods: { goldCtrlPer100: 0.01 } },

    /* 控制流：配合「刻子/杠」的眩晕，叠满可以做到永控 */
    dingshenfu: { id: 'dingshenfu', name: '定身符', rarity: 'rare', icon: 'tag', desc: '所有控制效果时长 +35%', mods: { ctrlDur: 0.35 } },
    suohunling: { id: 'suohunling', name: '锁魂铃', rarity: 'epic', icon: 'skull', desc: '眩晕概率 +10%；对处于眩晕/减速的敌人伤害 +20%', mods: { stunChance: 0.1, ctrlDmg: 0.2 } },

    /* 吸血 / 中毒：玩家建议的「更多特殊机制」 */
    xueqi2: { id: 'xueqi2', name: '血契', rarity: 'rare', icon: 'heart', desc: '造成伤害的 8% 回复自身生命', mods: { lifesteal: 0.08 } },
    fuguding: { id: 'fuguding', name: '腐骨钉', rarity: 'common', icon: 'tag', desc: '攻击有 15% 概率使敌人中毒（每秒 5% 攻击力，持续 3 秒）', mods: { poisonHit: 0.15, poisonDps: 0.05, poisonDur: 3 } },

    /* 弹射 / 爆炸：把原来「顺子专属」的机制开放给遗物（v1.23 玩家要求） */
    huiyinling: { id: 'huiyinling', name: '回音铃', rarity: 'rare', icon: 'wind', desc: '攻击有 20% 概率弹射到另一个敌人（45% 伤害）', mods: { bounceChance: 0.2, bounceCount: 1, bounceV: 0.45 } },
    huoyaotong: { id: 'huoyaotong', name: '火药桶', rarity: 'rare', icon: 'skull', desc: '命中时有 15% 概率造成 1.4 格圆形爆炸（35% 伤害）', mods: { explodeChance: 0.15, explodeV: 0.35, explodeR: 1.4 } },

    /* ===== v1.23：通用遗物 =====
     * 玩家要求：可重复获得、只有在其他遗物都拿到之后才出现。
     * 不放进 RELIC_ORDER（不进基础池），池子抽干后由 Run 单独投放。 */
    tongyong: { id: 'tongyong', name: '万应符', rarity: 'common', icon: 'seal', desc: '保护点上限 +1、全体攻击 +1%（可重复获得）', mods: { protectFlat: 1, globalAtk: 0.01 } },
  };
  const UNIVERSAL_RELIC = 'tongyong';
  /* 基础遗物池 vs 需要局外解锁的遗物（v1.8）
   * 反馈「局外成长内容太少，把部分遗物的解锁也做到这里」——
   * 这几件强遗物从基础池移到解锁池，解锁后才可能出现在牌市与奖励里。 */
  // v1.26：金币流 / 控制流 / 对子刻子流各锁一组（共 12 件）
  const RELIC_LOCKED = [
    'zhenyan', 'jinzhongzhao', 'liulian', 'baoxin', 'zhengfa',
    'qiantongshen', 'jinyumantang', 'tongqianzhen',
    'dingshenfu', 'suohunling',
    'huiyinling', 'huoyaotong',
  ];
  const RELIC_ORDER = Object.keys(RELICS).filter((id) => RELIC_LOCKED.indexOf(id) < 0 && id !== UNIVERSAL_RELIC);

  // 玩家实际可获得的遗物池（基础池 + 已解锁的锁定遗物）
  function availableRelics(unlockedList) {
    const extra = (unlockedList || []).filter((id) => RELICS[id] && RELIC_LOCKED.indexOf(id) >= 0);
    return RELIC_ORDER.concat(extra);
  }

  /* ---------------- 牌师 ----------------
   * v1.8：按玩家反馈「每个角色初始生命值和钱数统一，只由被动影响」。
   * 所有牌师起始金币统一，保护点走同一个基准，差异全部放进 passive。
   *
   * v1.21b：对象里的顺序 = 局外解锁顺序（选人界面与图鉴「牌师」页都按 Object.values 排）：
   *   初学者（初始）→ 守门人 → 观星者 → 雀匠兄弟 → 破局者 → 幸运儿
   * 改顺序只改这里的书写次序，别在界面里再排一遍。 */
  const CHAR_START_GOLD = 10;

  const CHARACTERS = {
    novice: {
      id: 'novice', name: '初学者', title: '稳扎稳打',
      // v1.21：玩家反馈「初学者的被动不要加生命，只加全单位属性」
      desc: '新手光环：全单位属性 +8%。',
      startGold: CHAR_START_GOLD,
      passive: { allStats: 0.08 },
      quote: '「先学会看牌，再谈胜负。」',
    },
    gatekeeper: {
      id: 'gatekeeper', name: '守门人', title: '不动如山',
      desc: '强壮体魄：保护点生命 +25。坚守：全体单位获得 12% 减伤。',
      startGold: CHAR_START_GOLD,
      passive: { bonusProtectHp: 25, globalGuard: 0.12 },
      quote: '「门在，人在。」',
    },
    stargazer: {
      id: 'stargazer', name: '观星者', title: '谋定后动',
      // v1.21：玩家反馈「观星是提前预知接下来会发什么牌；交涉太弱，改成每次刷新有概率返还金币」
      desc: '观星：提前预知接下来会发什么牌。交涉：每次刷新牌市有 30% 概率返还刷新费。',
      startGold: CHAR_START_GOLD,
      passive: { previewWave: true, refreshRefund: 0.3 },
      quote: '「牌还没落，我就知道它在哪。」',
    },
    artisan: {
      id: 'artisan', name: '雀匠兄弟', title: '双生匠造',
      // v1.21：玩家反馈「提升的是对子和刻子属性不是顺子」
      desc: '匠造：对子与刻子属性 +10%。双生：更容易出现与场上相同的牌。',
      startGold: CHAR_START_GOLD,
      passive: { kindPairStats: 0.1, echoTiles: true },
      quote: '「成对的牌，自己会走过来。」',
    },
    breaker: {
      id: 'breaker', name: '破局者', title: '不拘一格',
      // v1.21：玩家反馈「效果太弱」→ 入局改成前 5 回合每回合可以多选 1 张牌
      desc: '入局：前 5 回合每回合的选牌可以多选 1 张。破局：不同花色的组合获得额外加成。',
      startGold: CHAR_START_GOLD,
      passive: { earlyExtraPick: 5, multiSuit: 0.12 },
      quote: '「规矩是给守规矩的人定的。」',
    },
    lucky: {
      id: 'lucky', name: '幸运儿', title: '心想事成',
      // v1.21：玩家反馈「概率提升太大，很容易胡出高番牌型」，出牌权重从 ×3.2 收到 ×2.0（字牌 ×1.8）
      desc: '许愿：你场上占比最高的花色，出现概率提升（字牌也算一种花色）。',
      startGold: CHAR_START_GOLD,
      passive: { focusSuit: true, focusWeight: 2.0, focusHonorWeight: 1.8 },
      quote: '「今天的手气，可是要多少有多少。」',
    },
  };

  /* ---------------- 难度 ----------------
   * v1.8：玩家反馈「让三个难度本身差距不要太大」。
   * 敌人基础数值已整体 ×3，所以档位倍率相应收窄：
   *   演练 ×0.85 / 标准 ×1 / 严酷 ×1.25（原来 0.8 / 1 / 1.9 + 10%/回合加速）
   * 严酷保留随回合的轻微加速，但幅度从 10%/回合 降到 3%/回合。 */
  const DIFFICULTIES = {
    easy: {
      id: 'easy',
      name: '演练',
      desc: '敌人生命 -15%，起始金币 +3，保护点 +30%。用来熟悉机制。',
      enemyHpMul: 0.85,
      startGold: 3,
      protectHpMul: 1.3,
    },
    normal: {
      id: 'normal',
      name: '标准',
      desc: '设计预期的难度。',
      enemyHpMul: 1,
      startGold: 0,
      protectHpMul: 1,
    },
    hard: {
      id: 'hard',
      name: '严酷',
      desc: '敌人生命 +25% 且随回合缓慢增长（第 15 回合约 ×1.7），起始金币 -2，保护点 -20%。奖励更多遗物。',
      enemyHpMul: 1.25,
      enemyHpRamp: 0.03,
      startGold: -2,
      protectHpMul: 0.8,
      bonusRelic: true,
    },
  };
  const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];

  /* ---------------- 局外成长（解锁） ----------------
   * v1.21：按玩家要求把牌师解锁顺序改成强度梯度
   *   初学者（初始）< 守门人 < 观星者 < 雀匠兄弟 < 破局者 < 幸运儿
   * 真正的判定在 save.js 的 UNLOCK_RULES，这里只同步展示用的顺序与描述。 */
  const UNLOCKS = {
    char_gatekeeper: { id: 'char_gatekeeper', name: '守门人', kind: 'character', desc: '保护点更厚，全体减伤', cost: 1 },
    char_stargazer: { id: 'char_stargazer', name: '观星者', kind: 'character', desc: '预知下一波补牌，刷新可返还金币', cost: 2 },
    char_artisan: { id: 'char_artisan', name: '雀匠兄弟', kind: 'character', desc: '对子与刻子属性提升', cost: 3 },
    char_breaker: { id: 'char_breaker', name: '破局者', kind: 'character', desc: '前 5 回合多选一张牌，跨花色加成', cost: 4 },
    char_lucky: { id: 'char_lucky', name: '幸运儿', kind: 'character', desc: '场上占比最高的花色更容易出现', cost: 5 },
    mode_endless: { id: 'mode_endless', name: '无尽模式', kind: 'mode', desc: '15 回合后继续挑战，波数越高越难', cost: 5 },
    difficulty_hard: { id: 'difficulty_hard', name: '严酷难度', kind: 'difficulty', desc: '敌人更强，但奖励更多', cost: 4 },
  };

  /* ---------------- 成长曲线 ---------------- */
  const GROWTH = {
    startSlots: 10,
    maxSlots: 14,
    // 部署位从第 2 回合起就快速追上，避免「手牌多到用不完、席位却不够」
    slotGainRounds: [2, 3, 4, 5],
    // 手牌上限要能容下「凑一副牌」所需的备牌，太少会让构筑卡死
    startHand: 8,
    maxHand: 10,
    handGainRounds: [5],
    startGold: 8,
    protectHp: 60,
    shopSlots: 4,
    refreshCost: 2,
    tilePrice: 3,
    // 牌价：第一幕 3 金、第二幕 4 金、第三幕 5 金
    tilePriceByAct: { 1: 3, 2: 4, 3: 5 },
    relicPrice: 11,
    roundIncome: 0,
    // 每回合固定收入（v1.8：按回合固定表，替代原「保底 + 击杀掉落」）
    // 一局 15 回合约 44 金，配合牌价 3/4/5 与刷新费，刚好够「每回合补 1~2 张」，
    // 不会像 v1.7 那样后期手上攒到 300+ 金。
    roundIncomeByRound: [3, 3, 3, 3, 4, 3, 3, 3, 3, 4, 3, 3, 3, 3, 4],
  };

  // 整局使用玩家选择的地图（v1.8：三张图可选，第二/三张由局外成长解锁）
  function mapForAct(act, mapId) {
    if (mapId && MAPS[mapId]) return MAPS[mapId];
    return MAIN_MAP;
  }

  function roundEnemyCount(round, mapId) {
    let n = 0;
    const scale = (mapId && MAPS[mapId] && MAPS[mapId].waveScale) || 1;
    for (const w of round.waves) n += Math.max(1, Math.round(w.count * scale));
    return n;
  }

  const CODEX = { ENEMIES, RELICS, CHARACTERS, ROUNDS, MAPS };
  /* ---------------- 无尽模式 ----------------
   * v1.8：玩家反馈「15 轮之后还要增加敌方数量，并让数值指数级增长」。
   * 原来用二次曲线（0.5n + 0.045n²），30 波才 ×20，太温和。
   * 现在改成真正的指数：
   *   hpMul = 2.6 × 1.11^(over-1)     （每波 +11%，复利）
   *
   * v1.22（玩家反馈）：
   *   · 删掉「单群 40 只」的硬上限 —— 数量改成**区间随机**（基础值随波次涨，每群在 ±35% 内摇）
   *   · 不要一味堆小怪：单群基础增长从 1.4/波降到 0.6/波，群数也放缓；
   *     多出来的压力交给**首领数量**（每 25 波多一只，首领波减少小怪群）
   *   · 同一个回合号必须给出同一套波次（顶栏、战斗、测试三处都会调 endlessRound），
   *     所以随机用回合号派生的确定性哈希，而不是 MJF.Rng
   */
  const ENDLESS = {
    baseHpMul: 2.6,
    growthPerWave: 1.12, // 每多一波，血量 ×1.12（v1.22 上调，配合小怪减少）
    maxHpMul: 1e6,       // 防溢出上限（配合整型安全）
    countBase: 6,        // 单群基础数量
    countPerWave: 0.5,   // 每波 +0.5 只（v1.24 下调：后期数量堆太多会卡）
    countJitter: 0.35,   // 每群在 base×(1±0.35) 内随机
    groupBase: 3,        // 基础群数
    bossExtraEvery: 20,  // 每 20 波多一只首领
    gapBase: 0.45,
    gapPerWave: 0.02,
    gapMin: 0.1,
  };

  // 回合号 → [0,1) 的确定性随机（乘法哈希，同一输入永远同一输出）
  function endlessJitter(seed) {
    let t = (Math.imul(seed | 0, 374761393) + 668265263) | 0;
    t = (t ^ (t >>> 13)) | 0;
    t = Math.imul(t, 1274126177) | 0;
    return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
  }

  function endlessRound(n) {
    const over = Math.max(1, n - ROUNDS.length); // 1, 2, 3...
    // 指数增长：用 Math.pow，并在最后夹到安全上限，避免 Infinity
    let hpMul = ENDLESS.baseHpMul * Math.pow(ENDLESS.growthPerWave, over - 1);
    if (!isFinite(hpMul) || hpMul > ENDLESS.maxHpMul) hpMul = ENDLESS.maxHpMul;
    hpMul = Math.round(hpMul * 100) / 100;

    const isBoss = over % 5 === 0;
    const isElite = !isBoss && over % 3 === 0;
    const pool = ['paper', 'rat', 'bomber', 'shieldman', 'split', 'jammer', 'mirage', 'summoner', 'turtle', 'warden', 'spiker', 'healer', 'plague', 'vampire'];
    const waves = [];
    const groupCount = ENDLESS.groupBase + Math.min(3, Math.floor(over / 3)); // v1.24：群数封顶 6
    // 首领波把两群小怪换成首领，避免「首领 + 满编小怪」双重压力
    const mobGroups = isBoss ? Math.max(2, groupCount - 2) : groupCount;
    const base = ENDLESS.countBase + over * ENDLESS.countPerWave;
    for (let i = 0; i < mobGroups; i++) {
      const type = pool[(over * 3 + i * 5) % pool.length];
      // 每群在 base×(1±jitter) 里摇一个整数，同一个 over 结果固定
      const j = endlessJitter(over * 977 + i * 131);
      const count = Math.max(3, Math.round(base * (1 - ENDLESS.countJitter + j * ENDLESS.countJitter * 2)));
      waves.push({
        type,
        count,
        // 数量涨了，间隔继续压：0.1~0.43s（随波次递减），配合顶栏 8 倍速
        gap: Math.max(ENDLESS.gapMin, ENDLESS.gapBase - over * ENDLESS.gapPerWave),
        delay: i === 0 ? 0 : 0.3,
      });
    }
    if (isBoss) {
      const bosses = ['shuffle', 'breaker', 'mirror', 'thirteen', 'tyrant'];
      // 首领跟着指数曲线一起长，数量随波次增加（每 25 波 +1 只）
      const bossCount = 1 + Math.floor(over / ENDLESS.bossExtraEvery);
      waves.push({
        type: bosses[Math.floor(over / 5) % bosses.length],
        count: bossCount,
        gap: 0.9,
        delay: 0.9,
        bossMul: hpMul,
      });
    } else if (isElite) {
      // 精英波：一只召唤型精英 + 常规小怪群
      waves.push({ type: 'summoner', count: Math.max(2, Math.round(base * 0.35)), gap: 1.8, delay: 0.7 });
    }
    return {
      n,
      act: 3,
      hpMul,
      gold: 8 + Math.min(16, Math.floor(over / 2)),
      name: '无尽 ' + over,
      elite: isElite,
      boss: isBoss,
      endless: true,
      waves,
    };
  }

  function roundDef(n) {
    if (n <= ROUNDS.length) return ROUNDS[n - 1];
    return endlessRound(n);
  }

  MJF.Content = {
    COLS, ROWS, MAPS, MAP_ORDER, ENEMIES, ENEMY_ORDER, ROUNDS, RELICS, RELIC_ORDER,
    CHARACTERS, GROWTH, DIFFICULTIES, ROUNDS, roundDef, endlessRound, DIFFICULTY_ORDER, UNLOCKS, mapForAct, roundEnemyCount, CODEX,
    ABILITY_DOC, enemyMechanics, RELIC_LOCKED, availableRelics, ENDLESS, UNIVERSAL_RELIC,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
