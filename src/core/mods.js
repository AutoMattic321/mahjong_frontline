/* 雀阵前线 - 遗物/牌师修正聚合 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const Content = MJF.Content;

  function emptyMods() {
    return {
      globalAtk: 0,
      globalHp: 0,
      globalAspd: 0,
      globalDef: 0,
      kindAtk: {},
      kindHp: {},
      kindAspd: {},
      kindStats: 0,
      suitAtk: {},
      suitHp: {},
      suitDef: {},
      mainSuitAtk: 0,
      offSuitAtk: 0,
      perSuitAtk: 0,
      suitCount: 0,
      condYaojiu: 0,
      condYaojiuOn: false,
      eliteDmg: 0,
      pairBlock: 0,
      pairHp: 0,
      pairShield: 0,
      zhongTrue: 0,
      handGold: 0,
      goldPerWave: 0,
      shopGold: 0,
      handSize: 0,
      refreshDiscount: 0,
      kanBonus: 0,
      winStreak: 0,
      winStreakBonus: 0,
      protectHp: 0,
      startHand: 0,
      drawPerRound: 0,
      enemySlow: 0,
      critChance: 0,
      critMul: 1.8,
      allAspd: 0,
      perMeldAtk: 0,
      extraTarget: 0,
      shopSlot: 0,
      rewardOption: 0,
      regenRound: 0,
      globalGuard: 0,
      yaojiuAtk: 0,
      goldGain: 0,
      allTrue: 0,
      // v1.22：金币转化 / 控制 / 吸血 / 中毒
      goldAtkPer100: 0,
      goldAspdPer100: 0,
      goldCtrlPer100: 0,
      ctrlDur: 0,
      stunChance: 0,
      ctrlDmg: 0,
      lifesteal: 0,
      poisonHit: 0,
      // v1.23：弹射 / 爆炸 / 平摊生命加成
      bounceChance: 0,
      bounceCount: 0,
      bounceV: 0,
      explodeChance: 0,
      explodeV: 0,
      explodeR: 0,
      protectFlat: 0,
      focusSuit: null,
      echoTiles: false,
      tags: [],
    };
  }

  const add = (obj, key, v) => {
    obj[key] = (obj[key] || 0) + v;
  };

  // relics: id 数组；units: 场上组合（用于统计花色）
  function compute(relics, character, units) {
    const mods = emptyMods();
    for (const id of relics || []) {
      const r = Content.RELICS[id];
      if (!r || !r.mods) continue;
      const m = r.mods;
      if (m.kindAspd) for (const k in m.kindAspd) add(mods.kindAspd, k, m.kindAspd[k]);
      // v1.23：通用遗物「万应符」用的是普通全局加成字段，这里补上聚合
      if (m.globalAtk) mods.globalAtk += m.globalAtk;
      if (m.globalHp) mods.globalHp += m.globalHp;
      if (m.globalAspd) mods.globalAspd += m.globalAspd;
      if (m.kindAtk) for (const k in m.kindAtk) add(mods.kindAtk, k, m.kindAtk[k]);
      if (m.suitHp) for (const k in m.suitHp) add(mods.suitHp, k, m.suitHp[k]);
      if (m.suitAtk) for (const k in m.suitAtk) add(mods.suitAtk, k, m.suitAtk[k]);
      if (m.zhongTrue) mods.zhongTrue += m.zhongTrue;
      if (m.pairBlock) mods.pairBlock += m.pairBlock;
      if (m.pairHp) mods.pairHp += m.pairHp;
      if (m.pairShield) mods.pairShield += m.pairShield;
      if (m.goldPerWave) mods.goldPerWave += m.goldPerWave;
      if (m.handSize) mods.handSize += m.handSize;
      if (m.handGold) mods.handGold += m.handGold;
      if (m.refreshDiscount) mods.refreshDiscount += m.refreshDiscount;
      if (m.shopGold) mods.shopGold += m.shopGold;
      if (m.kanBonus) mods.kanBonus += m.kanBonus;
      if (m.winStreak) mods.winStreak += m.winStreak;
      if (m.eliteDmg) mods.eliteDmg += m.eliteDmg;
      if (m.startHand) mods.startHand += m.startHand;
      if (m.drawPerRound) mods.drawPerRound += m.drawPerRound;
      if (m.enemySlow) mods.enemySlow += m.enemySlow;
      if (m.protectHp) mods.protectHp += m.protectHp;
      if (m.critChance) mods.critChance += m.critChance;
      if (m.critMul) mods.critMul = Math.max(mods.critMul || 0, m.critMul);
      if (m.allAspd) mods.allAspd += m.allAspd;
      if (m.perMeldAtk) mods.perMeldAtk += m.perMeldAtk;
      if (m.extraTarget) mods.extraTarget += m.extraTarget;
      if (m.shopSlot) mods.shopSlot += m.shopSlot;
      if (m.rewardOption) mods.rewardOption += m.rewardOption;
      if (m.regenRound) mods.regenRound += m.regenRound;
      if (m.condYaojiu) mods.condYaojiu += m.condYaojiu;
      if (m.perSuitAtk) mods.perSuitAtk += m.perSuitAtk;
      if (m.mainSuitAtk) mods.mainSuitAtk += m.mainSuitAtk;
      if (m.offSuitAtk) mods.offSuitAtk += m.offSuitAtk;
      if (m.yaojiuAtk) mods.yaojiuAtk += m.yaojiuAtk;
      if (m.goldGain) mods.goldGain += m.goldGain;
      if (m.allTrue) mods.allTrue += m.allTrue;
      // v1.22
      if (m.goldAtkPer100) mods.goldAtkPer100 += m.goldAtkPer100;
      if (m.goldAspdPer100) mods.goldAspdPer100 += m.goldAspdPer100;
      if (m.goldCtrlPer100) mods.goldCtrlPer100 += m.goldCtrlPer100;
      if (m.ctrlDur) mods.ctrlDur += m.ctrlDur;
      if (m.stunChance) mods.stunChance += m.stunChance;
      if (m.ctrlDmg) mods.ctrlDmg += m.ctrlDmg;
      if (m.lifesteal) mods.lifesteal += m.lifesteal;
      if (m.poisonHit) mods.poisonHit += m.poisonHit;
      // v1.23
      if (m.bounceChance) mods.bounceChance += m.bounceChance;
      if (m.bounceCount) mods.bounceCount += m.bounceCount;
      if (m.bounceV) mods.bounceV = Math.max(mods.bounceV, m.bounceV);
      if (m.explodeChance) mods.explodeChance += m.explodeChance;
      if (m.explodeV) mods.explodeV = Math.max(mods.explodeV, m.explodeV);
      if (m.explodeR) mods.explodeR = Math.max(mods.explodeR, m.explodeR);
      if (m.protectFlat) mods.protectFlat += m.protectFlat;
      mods.tags.push(r.name);
    }
    const p = (character && character.passive) || {};
    if (p.allStats) {
      mods.globalAtk += p.allStats;
      mods.globalHp += p.allStats;
      mods.globalDef += p.allStats;
    }
    // v1.21：雀匠兄弟的匠造只作用于对子与刻子（玩家反馈：原来写成顺子与刻子，实际又把顺子算进来了）
    if (p.kindPairStats) {
      for (const kind of ['pair', 'triplet']) {
        add(mods.kindAtk, kind, p.kindPairStats);
        add(mods.kindHp, kind, p.kindPairStats);
      }
    }
    if (p.bonusProtectHp) mods.protectHp += p.bonusProtectHp;
    if (p.suitDef) for (const k in p.suitDef) add(mods.suitDef, k, p.suitDef[k]);
    if (p.globalGuard) mods.globalGuard += p.globalGuard;
    if (p.focusSuit) mods.focusSuit = 'auto';
    if (p.echoTiles) mods.echoTiles = true;

    // 场上花色统计
    const suits = {};
    let hasTerminal = false;
    for (const u of units || []) {
      for (const t of u.tiles) {
        if (t.s !== 'z' && t.s !== 'f') {
          suits[t.s] = (suits[t.s] || 0) + 1;
          if (t.n === 1 || t.n === 9) hasTerminal = true;
        }
      }
    }
    mods.suitCount = Object.keys(suits).length;
    mods.condYaojiuOn = !hasTerminal;
    let mainSuit = null;
    let best = 0;
    for (const s in suits) {
      if (suits[s] > best) {
        best = suits[s];
        mainSuit = s;
      }
    }
    mods.mainSuit = mainSuit;
    return mods;
  }

  MJF.Mods = { emptyMods, compute };
})(typeof globalThis !== 'undefined' ? globalThis : this);
