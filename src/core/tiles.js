/* 雀阵前线 - 麻将牌基础数据
 * 牌编码：m1..m9 万 / p1..p9 筒 / s1..s9 条 / z1..z7 东南西北中发白 / f1..f8 花牌(癞子)
 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});

  const SUIT_ORDER = { m: 0, p: 1, s: 2, z: 3, f: 4 };
  const SUIT_NAME = { m: '万', p: '筒', s: '条', z: '字', f: '花' };
  const NUM_CN = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const HONOR_CN = ['', '東', '南', '西', '北', '中', '發', '白'];
  const FLOWER_CN = ['', '春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];

  // 花色基础面板（单张牌）
  const SUIT_BASE = {
    m: { hp: 56, def: 3, mres: 0, atk: 13, aspd: 0.85, range: 2.4, dmgType: 'phys', atkType: 'near' },
    p: { hp: 94, def: 12, mres: 2, atk: 8, aspd: 0.75, range: 2.0, dmgType: 'phys', atkType: 'near' },
    s: { hp: 52, def: 2, mres: 12, atk: 15, aspd: 0.8, range: 2.8, dmgType: 'magic', atkType: 'far' },
    z: { hp: 78, def: 8, mres: 8, atk: 7, aspd: 0.65, range: 2.6, dmgType: 'phys', atkType: 'far' },
    f: { hp: 60, def: 5, mres: 5, atk: 10, aspd: 0.8, range: 2.5, dmgType: 'magic', atkType: 'far' },
  };

  let uidSeq = 1;

  function tile(s, n) {
    return { id: uidSeq++, s, n };
  }
  function codeOf(t) {
    return t.s + t.n;
  }
  function parseCode(code) {
    return { s: code[0], n: parseInt(code.slice(1), 10) };
  }
  function makeByCode(code) {
    const p = parseCode(code);
    return tile(p.s, p.n);
  }
  function nameOf(t) {
    const s = t.s, n = t.n;
    if (s === 'z') return HONOR_CN[n];
    if (s === 'f') return FLOWER_CN[n];
    return NUM_CN[n] + SUIT_NAME[s];
  }
  function fullNameOf(t) {
    if (t.s === 'z' || t.s === 'f') return nameOf(t);
    return nameOf(t);
  }
  function sortKey(t) {
    return SUIT_ORDER[t.s] * 100 + t.n;
  }
  function isHonor(t) {
    return t.s === 'z';
  }
  function isTerminal(t) {
    return (t.s === 'm' || t.s === 'p' || t.s === 's') && (t.n === 1 || t.n === 9);
  }
  function isFlower(t) {
    return t.s === 'f';
  }
  function sameTile(a, b) {
    return a.s === b.s && a.n === b.n;
  }
  function sameCode(a, b) {
    return codeOf(a) === codeOf(b);
  }

  // 单张牌的面板（未组合）
  function singleStats(t) {
    const base = SUIT_BASE[t.s];
    const st = {
      hp: base.hp,
      def: base.def,
      mres: base.mres,
      atk: base.atk,
      aspd: base.aspd,
      range: base.range,
      dmgType: base.dmgType,
      atkType: base.atkType,
    };
    if (t.s !== 'z' && t.s !== 'f') {
      const low = (9 - t.n) / 8;
      const high = (t.n - 1) / 8;
      st.hp *= 1 + 0.3 * low;
      st.def *= 1 + 0.55 * low;
      st.mres *= 1 + 0.2 * low;
      st.atk *= 1 + 0.4 * high;
      st.range += 0.5 * high;
      st.aspd *= 1 + 0.06 * high;
    }
    st.hp = Math.round(st.hp);
    st.atk = Math.round(st.atk * 10) / 10;
    st.def = Math.round(st.def * 10) / 10;
    st.mres = Math.round(st.mres * 10) / 10;
    st.range = Math.round(st.range * 100) / 100;
    return st;
  }

  // 完整牌池：3*9*4 + 7*4 = 136
  function buildWall(rng, opts) {
    opts = opts || {};
    const wall = [];
    for (const s of ['m', 'p', 's']) {
      for (let n = 1; n <= 9; n++) {
        for (let k = 0; k < 4; k++) wall.push(tile(s, n));
      }
    }
    for (let n = 1; n <= 7; n++) {
      for (let k = 0; k < 4; k++) wall.push(tile('z', n));
    }
    if (opts.flowers) {
      for (let n = 1; n <= 8; n++) wall.push(tile('f', n));
    }
    return rng ? rng.shuffle(wall) : wall;
  }

  const ALL_NUMBER_CODES = (function () {
    const out = [];
    for (const s of ['m', 'p', 's']) for (let n = 1; n <= 9; n++) out.push(s + n);
    return out;
  })();
  const ALL_HONOR_CODES = ['z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'];
  // 花牌：癞子，可代表任意一张牌。设计文档要求「只作为特殊敌人或事件的奖励，基础牌库没有」
  const ALL_FLOWER_CODES = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8'];

  MJF.Tiles = {
    SUIT_ORDER,
    SUIT_NAME,
    NUM_CN,
    HONOR_CN,
    SUIT_BASE,
    ALL_NUMBER_CODES,
    ALL_HONOR_CODES,
    ALL_FLOWER_CODES,
    tile,
    makeByCode,
    parseCode,
    codeOf,
    nameOf,
    fullNameOf,
    sortKey,
    isHonor,
    isTerminal,
    isFlower,
    sameTile,
    sameCode,
    singleStats,
    buildWall,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
