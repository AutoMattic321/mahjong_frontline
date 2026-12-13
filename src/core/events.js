/* 雀阵前线 - 随机事件系统（对应设计文档 5.4） */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const T = MJF.Tiles;

  /* 事件定义
   * 每个事件有：
   *   id / name / desc / icon
   *   options: [{ label, desc, cost, apply(run) => {ok, msg} }]
   *   weight: 出现权重
   *   act: 出现幕（空=全程）
   */
  const EVENTS = {
    // 牌商交易：用生命换高级遗物
    trader: {
      id: 'trader',
      name: '牌商交易',
      icon: 'coin',
      quote: '「命和财，你想换哪一样？」',
      desc: '一位牌商摊开货物，只收一种货币——你的生命。',
      weight: 10,
      options: [
        {
          label: '以血换牌',
          desc: '失去 12 点保护点生命，获得一件随机遗物',
          costText: '-12 生命',
          apply(run) {
            run.protectHp = Math.max(1, run.protectHp - 12);
            const avail = run.relicChoices();
            if (!avail.length) return { ok: false, msg: '没有可获得的遗物了' };
            const id = run.rng.pick(avail);
            run.addRelic(id);
            return { ok: true, msg: '获得遗物：' + MJF.Content.RELICS[id].name };
          },
        },
        {
          label: '换一副好牌',
          desc: '失去 6 点生命，手牌全部换成同花色的牌',
          costText: '-6 生命',
          apply(run) {
            run.protectHp = Math.max(1, run.protectHp - 6);
            const suit = run.rng.pick(['m', 'p', 's']);
            const n = run.hand.length;
            // 整副换牌也必须守住 4 张上限：先清空再逐张发，
            // 发到某张满 4 张就换一个点数（原来直接 makeByCode 会凑出 7 张同款）
            run.hand = [];
            for (let i = 0; i < n; i++) {
              let num = 1 + Math.floor(run.rng.next() * 9);
              let guard = 0;
              while (!run.canGrant(suit + num) && guard++ < 24) {
                num = 1 + Math.floor(run.rng.next() * 9);
              }
              run.hand.push(T.makeByCode(suit + num));
            }
            run.handTrailing();
            return { ok: true, msg: '手牌已换成「' + MJF.Tiles.SUIT_NAME[suit] + '」系' };
          },
        },
        { label: '离开', desc: '什么都不做', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    // 神秘牌桌：随机升级一张牌
    table: {
      id: 'table',
      name: '神秘牌桌',
      icon: 'spark',
      quote: '「坐下吧，牌会自己告诉你答案。」',
      desc: '一张无人看管的牌桌，骰子在自行转动。',
      weight: 10,
      options: [
        {
          label: '掷骰',
          desc: '花费 6 金币，手牌中随机一张变成同数字的另一种花色',
          costText: '-6 金',
          apply(run) {
            if (run.gold < 6) return { ok: false, msg: '金币不足' };
            if (!run.hand.length) return { ok: false, msg: '手牌为空' };
            run.gold -= 6;
            const i = Math.floor(run.rng.next() * run.hand.length);
            const old = run.hand[i];
            const suits = ['m', 'p', 's'].filter((s) => s !== old.s);
            // 换花色同样要守 4 张上限：目标花色该点数已满就换一个花色
            const legal = suits.filter((s) => run.canGrant(s + old.n));
            if (!legal.length) {
              run.gold += 6;
              return { ok: false, msg: '另外两种花色的这张牌都已经满 4 张' };
            }
            const ns = run.rng.pick(legal);
            run.hand[i] = T.makeByCode(ns + old.n);
            run.handTrailing();
            return { ok: true, msg: MJF.Tiles.nameOf(old) + ' → ' + MJF.Tiles.nameOf(run.hand.find((x) => x.id === run.hand[i].id) || run.hand[i]) };
          },
        },
        {
          label: '翻牌',
          desc: '免费，随机获得一张牌（手牌上限内）',
          apply(run) {
            if (run.hand.length >= run.handSize) return { ok: false, msg: '手牌已满' };
            const code = run.drawCode();
            if (!run.canGrant(code)) return { ok: false, msg: '这次抽到的牌已经满 4 张了' };
            run.hand.push(T.makeByCode(code));
            run.handTrailing();
            return { ok: true, msg: '获得 ' + MJF.Tiles.nameOf(T.parseCode(code)) };
          },
        },
        { label: '离开', desc: '不碰这张桌子', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    // 旧牌回收：牺牲单位换金币
    recycle: {
      id: 'recycle',
      name: '旧牌回收',
      icon: 'box',
      quote: '「用不上的牌，也能换几个钱。」',
      desc: '收破烂的老人在棋盘边等着，愿意收走你不想留的牌。',
      weight: 9,
      options: [
        {
          label: '卖掉手牌换钱',
          desc: '清空手牌，每张换 4 金币',
          apply(run) {
            const n = run.hand.length;
            if (!n) return { ok: false, msg: '手牌为空' };
            run.hand = [];
            run.gold += n * 4;
            return { ok: true, msg: '清空 ' + n + ' 张牌，获得 ' + n * 4 + ' 金币' };
          },
        },
        {
          label: '卖场上一组',
          desc: '随机移除场上一组组合，换 10 金币',
          apply(run) {
            if (!run.units.length) return { ok: false, msg: '场上没有单位' };
            const u = run.rng.pick(run.units);
            const name = u.name;
            run.removeUnit(u);
            run.gold += 10;
            return { ok: true, msg: '卖掉「' + name + '」，获得 10 金币' };
          },
        },
        { label: '离开', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    // 牌局挑战：下一回合目标
    challenge: {
      id: 'challenge',
      name: '牌局挑战',
      icon: 'target',
      quote: '「敢不敢来一局干净的？」',
      desc: '一位老手提议：下一回合不许漏怪，赢了有厚礼。',
      weight: 8,
      options: [
        {
          label: '接受挑战',
          desc: '下一回合不漏怪 → +25 金币与一件遗物；否则 -10 生命',
          apply(run) {
            run.challenge = { type: 'noLeak', gold: 25, relic: true };
            return { ok: true, msg: '已接受：下一回合不许漏怪' };
          },
        },
        { label: '拒绝', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    // 风向逆转：敌人获得抗性但奖励更高
    wind: {
      id: 'wind',
      name: '风向逆转',
      icon: 'wind',
      quote: '「今天这风向……不太对。」',
      desc: '一阵怪风吹过，下一回合的敌人会变得更凶，但也会掉更多东西。',
      weight: 7,
      options: [
        {
          label: '顺势而为',
          desc: '下一回合敌人体力 +25%，但通关金币翻倍',
          apply(run) {
            run.windBonus = { hpMul: 1.25, goldMul: 2 };
            return { ok: true, msg: '下一回合：敌人体力 +25%，金币翻倍' };
          },
        },
        {
          label: '逆风而行',
          desc: '下一回合敌人体力 -15%，但金币减半',
          apply(run) {
            run.windBonus = { hpMul: 0.85, goldMul: 0.5 };
            return { ok: true, msg: '下一回合：敌人体力 -15%，金币减半' };
          },
        },
      ],
    },

    // 花牌现世：稀有的癞子奖励（设计文档第三章「花牌作为癞子，只作为特殊敌人或事件的奖励」）
    flower: {
      id: 'flower',
      name: '花牌现世',
      icon: 'flower',
      quote: '「四时花信，梅兰竹菊，难得一见。」',
      desc: '一位卖花人摊开手牌——那是牌库里本不该出现的花牌。',
      weight: 5,
      options: [
        {
          label: '买一朵（花 10 金）',
          desc: '获得一张随机花牌（癞子，可当作任意牌使用）',
          costText: '-10 金',
          apply(run) {
            if (run.gold < 10) return { ok: false, msg: '金币不足' };
            if (run.hand.length >= run.handSize) return { ok: false, msg: '手牌已满' };
            const code = run.pickGrantable(['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8']);
            if (!code) return { ok: false, msg: '这次没有花牌了' };
            run.gold -= 10;
            run.hand.push(T.makeByCode(code));
            run.handTrailing();
            return { ok: true, msg: '获得花牌「' + MJF.Tiles.nameOf(T.parseCode(code)) + '」（癞子）' };
          },
        },
        {
          label: '以血换花（-8 生命）',
          desc: '失去 8 点生命，获得一张随机花牌',
          costText: '-8 生命',
          apply(run) {
            if (run.hand.length >= run.handSize) return { ok: false, msg: '手牌已满' };
            const code = run.pickGrantable(['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8']);
            if (!code) return { ok: false, msg: '这次没有花牌了' };
            run.protectHp = Math.max(1, run.protectHp - 8);
            run.hand.push(T.makeByCode(code));
            run.handTrailing();
            return { ok: true, msg: '获得花牌「' + MJF.Tiles.nameOf(T.parseCode(code)) + '」（癞子）' };
          },
        },
        { label: '离开', desc: '不收花牌', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    // 茶馆：回复生命
    teahouse: {
      id: 'teahouse',
      name: '茶馆小憩',
      icon: 'cup',
      quote: '「喝口茶，慢慢想。」',
      desc: '路边有间茶馆，掌柜的愿意请你喝一壶。',
      weight: 6,
      options: [
        {
          label: '喝茶（花 8 金）',
          desc: '回复 15 点保护点生命',
          costText: '-8 金',
          apply(run) {
            if (run.gold < 8) return { ok: false, msg: '金币不足' };
            run.gold -= 8;
            const before = run.protectHp;
            run.protectHp = Math.min(run.protectMaxHp, run.protectHp + 15);
            return { ok: true, msg: '回复 ' + (run.protectHp - before) + ' 点生命' };
          },
        },
        {
          label: '打牌换茶钱',
          desc: '免费，随机获得 3 金币',
          apply(run) {
            run.gold += 3;
            return { ok: true, msg: '获得 3 金币' };
          },
        },
        { label: '离开', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    /* ================= v1.7 新增事件 ================= */

    // 换牌铺：用手牌换指定的牌（定向构筑，缓解抽不到牌的挫败）
    exchanger: {
      id: 'exchanger',
      name: '换牌铺',
      icon: 'refresh',
      quote: '「不合手的牌，拿来换了便是。」',
      desc: '一间只做换牌生意的小铺，掌柜的不收钱，只收你的牌。',
      weight: 9,
      options: [
        {
          label: '以多换少',
          desc: '手牌随机 3 张换成同一花色',
          apply(run) {
            if (run.hand.length < 3) return { ok: false, msg: '手牌不足 3 张' };
            const suit = run.rng.pick(['m', 'p', 's']);
            for (let i = 0; i < 3; i++) {
              const idx = Math.floor(run.rng.next() * run.hand.length);
              // 先把这张从手牌拿掉再挑新牌，否则「4 张里换一张」会被自己挡住
              const removed = run.hand.splice(idx, 1)[0];
              let num = 1 + Math.floor(run.rng.next() * 9);
              let guard = 0;
              while (!run.canGrant(suit + num) && guard++ < 30) {
                num = 1 + Math.floor(run.rng.next() * 9);
              }
              if (run.canGrant(suit + num)) run.hand.push(T.makeByCode(suit + num));
              else run.hand.push(removed); // 全满就原样放回，不动这张
            }
            run.handTrailing();
            return { ok: true, msg: '3 张手牌换成了「' + MJF.Tiles.SUIT_NAME[suit] + '」系' };
          },
        },
        {
          label: '补齐一对（花 8 金）',
          desc: '手牌里某张牌复制一张（若未满 4 张）',
          costText: '-8 金',
          apply(run) {
            if (run.gold < 8) return { ok: false, msg: '金币不足' };
            if (run.hand.length >= run.handSize) return { ok: false, msg: '手牌已满' };
            const pool = run.hand.filter((t) => run.ownedCount(T.codeOf(t)) < 4);
            if (!pool.length) return { ok: false, msg: '没有可复制的牌' };
            const pick = pool[Math.floor(run.rng.next() * pool.length)];
            run.gold -= 8;
            run.hand.push(T.makeByCode(T.codeOf(pick)));
            run.handTrailing();
            return { ok: true, msg: '获得第二张 ' + MJF.Tiles.nameOf(pick) };
          },
        },
        { label: '离开', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    // 牌运赌局：高风险高收益
    gamble: {
      id: 'gamble',
      name: '牌运赌局',
      icon: 'dragon',
      quote: '「赌一把？输了认命，赢了翻倍。」',
      desc: '角落里有张桌子，几个人正在赌牌运。',
      weight: 7,
      options: [
        {
          label: '押一半金币',
          desc: '50% 概率金币翻倍，50% 概率失去押注',
          apply(run) {
            const bet = Math.max(1, Math.floor(run.gold / 2));
            if (bet < 1) return { ok: false, msg: '没有金币可押' };
            if (run.rng.chance(0.5)) {
              run.gold += bet;
              return { ok: true, msg: '赢了！+' + bet + ' 金币' };
            }
            run.gold -= bet;
            return { ok: true, msg: '输了，-' + bet + ' 金币' };
          },
        },
        {
          label: '押 10 点生命',
          desc: '60% 概率获得一件遗物，40% 概率失去 10 点生命',
          costText: '-10 生命',
          apply(run) {
            if (run.protectHp <= 10) return { ok: false, msg: '生命不足' };
            if (run.rng.chance(0.6)) {
              const avail = run.relicChoices();
              if (!avail.length) return { ok: false, msg: '没有可获得的遗物' };
              const id = run.rng.pick(avail);
              run.addRelic(id);
              return { ok: true, msg: '赢了！获得遗物：' + MJF.Content.RELICS[id].name };
            }
            run.protectHp = Math.max(1, run.protectHp - 10);
            return { ok: true, msg: '输了，失去 10 点生命' };
          },
        },
        { label: '不赌', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    // 牌谱残卷：直接给一张稀有的高番拼图（字牌）
    scroll: {
      id: 'scroll',
      name: '牌谱残卷',
      icon: 'scroll',
      quote: '「这一页写着……不要看那张牌。」',
      desc: '路边摊上一卷残破的牌谱，字迹已经模糊。',
      weight: 6,
      options: [
        {
          label: '研读（花 12 金）',
          desc: '获得 2 张随机字牌',
          costText: '-12 金',
          apply(run) {
            if (run.gold < 12) return { ok: false, msg: '金币不足' };
            if (run.hand.length + 2 > run.handSize) return { ok: false, msg: '手牌放不下 2 张' };
            // 字牌只有 7 种、每种 4 张，随机送两张很容易撞满 4 张的（原来会送成 8 张同款）
            const got = [];
            const plan = [];
            for (let i = 0; i < 2; i++) {
              const code = run.pickGrantable(['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7']);
              if (!code) break;
              plan.push(code);
              // 先记账再抽，避免两张抽到同一种而突破 4 张
              run.hand.push(T.makeByCode(code));
            }
            if (!plan.length) return { ok: false, msg: '字牌都已经满 4 张了' };
            run.gold -= 12;
            for (const code of plan) got.push(MJF.Tiles.nameOf(T.parseCode(code)));
            run.handTrailing();
            return { ok: true, msg: '获得字牌：' + got.join('、') };
          },
        },
        {
          label: '卖掉残卷',
          desc: '换 6 金币',
          apply(run) {
            run.gold += 6;
            return { ok: true, msg: '卖了 6 金币' };
          },
        },
        { label: '离开', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    // 修缮阵门：延长保护点
    repair: {
      id: 'repair',
      name: '修缮阵门',
      icon: 'wall',
      quote: '「门板松了，趁早钉上。」',
      desc: '一名木匠路过，说你的阵门看着快塌了。',
      weight: 7,
      options: [
        {
          label: '修缮（花 10 金）',
          desc: '保护点上限 +10（并立即回满这 10 点）',
          costText: '-10 金',
          apply(run) {
            if (run.gold < 10) return { ok: false, msg: '金币不足' };
            run.gold -= 10;
            // v1.22：走 protectExtra，重算上限时不会被遗物加成冲掉
            run.protectExtra = (run.protectExtra || 0) + 10;
            run.refreshProtectMax();
            return { ok: true, msg: '保护点上限 +10' };
          },
        },
        {
          label: '帮忙（免费）',
          desc: '失去 3 金币，回复 8 点生命',
          apply(run) {
            if (run.gold < 3) return { ok: false, msg: '金币不足' };
            run.gold -= 3;
            const before = run.protectHp;
            run.protectHp = Math.min(run.protectMaxHp, run.protectHp + 8);
            return { ok: true, msg: '回复 ' + (run.protectHp - before) + ' 点生命' };
          },
        },
        { label: '离开', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },

    /* ===== v1.22：金币出口 =====
     * 无尽后期金币堆到两万也没处花，这两件事专门给金币找去处。 */
    banker: {
      id: 'banker',
      name: '钱庄故人',
      icon: 'coin',
      quote: '「钱放着不生钱，跟废纸有什么两样。」',
      desc: '有人愿意借钱给你周转，代价是下一场要多出力。',
      weight: 6,
      options: [
        {
          label: '借 30 金（下回合全体攻击 +35%）',
          desc: '下一场战斗全体单位攻击 +35%',
          costText: '-30 金',
          apply(run) {
            if (run.gold < 30) return { ok: false, msg: '金币不足' };
            run.gold -= 30;
            run.windBonus = Object.assign({}, run.windBonus || {}, { atkMul: 1.35 });
            return { ok: true, msg: '下回合全体攻击 +35%' };
          },
        },
        {
          label: '花 15 金请人加固（回复 15 点）',
          desc: '立刻回复 15 点保护点生命',
          costText: '-15 金',
          apply(run) {
            if (run.gold < 15) return { ok: false, msg: '金币不足' };
            run.gold -= 15;
            const before = run.protectHp;
            run.protectHp = Math.min(run.protectMaxHp, run.protectHp + 15);
            return { ok: true, msg: '回复 ' + Math.round(run.protectHp - before) + ' 点生命' };
          },
        },
        { label: '不借', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },
    alchemy: {
      id: 'alchemy',
      name: '炼丹炉',
      icon: 'flower',
      quote: '「丹成了，就是你的；炸炉了，也算你的。」',
      desc: '一炉还在烧，炉边的道士说可以分你一炉丹。',
      weight: 5,
      options: [
        {
          label: '投 25 金炼一炉（得一件遗物）',
          desc: '获得一件随机遗物；遗物已满则改为回复 20 点',
          costText: '-25 金',
          apply(run) {
            if (run.gold < 25) return { ok: false, msg: '金币不足' };
            run.gold -= 25;
            const avail = run.relicChoices();
            if (!avail.length) {
              const before = run.protectHp;
              run.protectHp = Math.min(run.protectMaxHp, run.protectHp + 20);
              return { ok: true, msg: '遗物已满炉，改为回复 ' + Math.round(run.protectHp - before) + ' 点生命' };
            }
            const id = run.rng.pick(avail);
            run.addRelic(id);
            return { ok: true, msg: '获得遗物：' + MJF.Content.RELICS[id].name };
          },
        },
        {
          label: '投 10 金暖暖手（+8 生命，+10 金）',
          desc: '50% 概率额外赚 10 金',
          costText: '-10 金',
          apply(run) {
            if (run.gold < 10) return { ok: false, msg: '金币不足' };
            run.gold -= 10;
            run.protectHp = Math.min(run.protectMaxHp, run.protectHp + 8);
            if (run.rng.chance(0.5)) {
              run.gold += 20;
              return { ok: true, msg: '炉火旺：回复 8 点，还多赚了 10 金' };
            }
            return { ok: true, msg: '回复 8 点生命' };
          },
        },
        { label: '走开', desc: '', apply() { return { ok: true, msg: '' }; } },
      ],
    },
  };

  const EVENT_ORDER = Object.keys(EVENTS);

  // 每回合结束后，按概率决定是否触发事件
  // v1.7：反馈「事件出现频率太高、可能重复出现」——概率下调，且同一局内不重复。
  function maybeTrigger(run) {
    // 第 1 回合不触发；首领回合不触发（让玩家专注战斗）
    if (run.round <= 1) return null;
    if (run.roundDef.boss) return null;
    const seen = run.seenEvents || (run.seenEvents = []);
    const chance = run.round >= 4 ? 0.3 : 0.18;
    if (!run.rng.chance(chance)) return null;
    const pool = [];
    for (const id of EVENT_ORDER) {
      const ev = EVENTS[id];
      // 已经出现过的事件不再重复（除非全见过了）
      if (seen.indexOf(id) >= 0) continue;
      pool.push({ w: ev.weight, id });
    }
    if (!pool.length) return null;
    const picked = run.rng.weighted(pool);
    seen.push(picked.id);
    return EVENTS[picked.id];
  }

  MJF.Events = { EVENTS, EVENT_ORDER, maybeTrigger };
})(typeof globalThis !== 'undefined' ? globalThis : this);
