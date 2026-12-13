/* v1.9 胡牌机制完整性测试：罕见胡法 + 番型包含关系 + 箭刻/风刻 */
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;
const Y = M.Yaku;

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  ' + JSON.stringify(e) : '')); } };

function mk(list) {
  return list.map((codes) => {
    const tiles = codes.map((c) => T.makeByCode(c));
    const kind = C.classify(tiles) || 'single';
    const n = C.KINDS[kind].cells;
    const cells = [];
    for (let i = 0; i < n; i++) cells.push({ r: 0, c: i });
    return C.makeUnit(tiles, kind, cells);
  });
}
const has = (a, key) => a.yaku.some((y) => y.key === key);
const names = (a) => a.yaku.map((y) => y.name).join(',');

console.log('=== v1.9 胡牌机制完整性 ===');

/* ---------- 1. 标准胡牌基线 ---------- */
{
  const a = Y.analyze(mk([['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['p7', 'p8', 'p9'], ['s2', 's3', 's4'], ['z5', 'z5']]));
  ok('标准四面子一将可以胡', a.valid);
  // 中做将不算箭刻，应有基本番
  ok('标准牌型有番数', a.han >= 1, a.han);
}

/* ---------- 2. 七对子不再误判平和 ---------- */
{
  const a = Y.analyze(mk([['m1', 'm1'], ['m2', 'm2'], ['m3', 'm3'], ['m5', 'm5'], ['m6', 'm6'], ['m8', 'm8'], ['m9', 'm9']]));
  ok('七对子可以胡', a.valid);
  ok('七对子被识别', has(a, 'qiduizi'), names(a));
  ok('七对子不再误算平和', !has(a, 'pinghe'), names(a));
  ok('七对子仍然算清一色', has(a, 'qingyise'), names(a));
}

/* ---------- 3. 真平和仍然成立 ---------- */
{
  const a = Y.analyze(mk([['m1', 'm2', 'm3'], ['p4', 'p5', 'p6'], ['s2', 's3', 's4'], ['p7', 'p8', 'p9'], ['s9', 's9']]));
  ok('四组顺子 + 无字牌 = 平和', has(a, 'pinghe'), names(a));
}

/* ---------- 4. 箭刻 / 风刻（之前完全不计番）---------- */
{
  const dragon = Y.analyze(mk([['z5', 'z5', 'z5'], ['z6', 'z6', 'z6'], ['m1', 'm2', 'm3'], ['p5', 'p6', 'p7'], ['s9', 's9']]));
  // v1.14：两组箭牌刻子现在升级为「双箭刻」，并覆盖按组累加的「箭刻」
  ok('中刻+发刻 会加番（双箭刻）', has(dragon, 'shuangjianke'), names(dragon));
  ok('双箭刻成立时不再重叠箭刻', !has(dragon, 'jianke'), names(dragon));

  const wind = Y.analyze(mk([['z1', 'z1', 'z1'], ['z2', 'z2', 'z2'], ['m1', 'm2', 'm3'], ['p5', 'p6', 'p7'], ['s9', 's9']]));
  ok('东刻+南刻 会加番（风刻）', has(wind, 'fengke'), names(wind));
  ok('风刻番数为 2（两组）', wind.yaku.find((y) => y.key === 'fengke').han === 2, wind.yaku);
}

/* ---------- 5. 小三元 / 大四喜 ---------- */
{
  const small = Y.analyze(mk([['z5', 'z5', 'z5'], ['z6', 'z6', 'z6'], ['z7', 'z7'], ['m1', 'm2', 'm3'], ['p5', 'p6', 'p7']]));
  ok('小三元成立', has(small, 'xiaosanyuan'), names(small));

  const big = Y.analyze(mk([['z1', 'z1', 'z1'], ['z2', 'z2', 'z2'], ['z3', 'z3', 'z3'], ['z4', 'z4', 'z4'], ['m5', 'm5']]));
  ok('大四喜成立', has(big, 'dasixi'), names(big));
  ok('大四喜番数很高', big.han >= 10, big.han);
}

/* ---------- 6. 十三幺 ---------- */
{
  const codes = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'];
  const list = codes.map((c) => [c]);
  list[0] = ['m1', 'm1'];
  const a = Y.analyze(mk(list));
  ok('十三幺成立', a.valid && has(a, 'shisanyao'), names(a));
}

/* ---------- 7. 十八罗汉（四杠）---------- */
{
  const a = Y.analyze(mk([['m1', 'm1', 'm1', 'm1'], ['p5', 'p5', 'p5', 'p5'], ['s3', 's3', 's3', 's3'], ['z1', 'z1', 'z1', 'z1'], ['m9', 'm9']]));
  ok('十八罗汉成立', a.valid && has(a, 'shibaluohan'), names(a));
  ok('十八罗汉番数最高档', a.han >= 15, a.han);
  ok('十八罗汉也是对对和', has(a, 'duiduihu'), names(a));
}

/* ---------- 8. 七星不靠 ---------- */
{
  const a = Y.analyze(mk([['z1'], ['z2'], ['z3'], ['z4'], ['z5'], ['z6'], ['z7'], ['m1'], ['m4'], ['p2'], ['p5'], ['s3'], ['s6'], ['s9']]));
  ok('七星不靠成立', a.valid && has(a, 'qixingbukao'), names(a));
  ok('七星不靠不复算十三不靠', !has(a, 'shisanbukao'), names(a));

  // 花色内靠在一起就不成立
  const bad = Y.analyze(mk([['z1'], ['z2'], ['z3'], ['z4'], ['z5'], ['z6'], ['z7'], ['m1'], ['m2'], ['p2'], ['p5'], ['s3'], ['s6'], ['s9']]));
  ok('花色内有相邻牌时七星不靠不成立', !has(bad, 'qixingbukao'), names(bad));
}

/* ---------- 9. 全不靠（十三不靠）---------- */
// v1.16：按 MCR 规则改成严格匹配 knitted 图案（147 / 258 / 369 三门各一组）。
// 原来用「同花色两两相差 ≥3」近似，会误收 1、4、8 这类不在图案里的组合。
{
  // 5 张字牌 + 147(m) + 258(p) + 369(s) = 14 张互不相同
  const a = Y.analyze(mk([['z1'], ['z2'], ['z3'], ['z4'], ['z5'],
    ['m1'], ['m4'], ['m7'], ['p2'], ['p5'], ['p8'], ['s3'], ['s6'], ['s9']]));
  ok('全不靠成立', a.valid && has(a, 'shisanbukao'), names(a));

  // 反例：p 用 1、4、7（和 m 抢同一组），不符合 knitted 图案
  const bad = Y.analyze(mk([['z1'], ['z2'], ['z3'], ['z4'], ['z5'],
    ['m1'], ['m4'], ['m7'], ['p1'], ['p4'], ['p7'], ['s3'], ['s6'], ['s9']]));
  ok('三门抢同一组时不成立', !has(bad, 'shisanbukao'), names(bad));

  // 反例：同花色有重复数字
  const dup = Y.analyze(mk([['z1'], ['z2'], ['z3'], ['z4'], ['z5'],
    ['m1'], ['m1'], ['m7'], ['p2'], ['p5'], ['p8'], ['s3'], ['s6'], ['s9']]));
  ok('有重复牌时不成立', !has(dup, 'shisanbukao'), names(dup));
}

/* ---------- 10. 一杯口 / 二杯口 ---------- */
{
  const one = Y.analyze(mk([['m1', 'm2', 'm3'], ['m1', 'm2', 'm3'], ['p5', 'p6', 'p7'], ['p7', 'p8', 'p9'], ['s9', 's9']]));
  ok('两组相同顺子有杯口番', has(one, 'yibeikou') || has(one, 'erbeikou'), names(one));
}

/* ---------- 11. 包含关系互斥 ---------- */
{
  // 字一色不该再算混老头
  const zi = Y.analyze(mk([['z1', 'z1', 'z1'], ['z2', 'z2', 'z2'], ['z6', 'z6', 'z6'], ['z6', 'z6', 'z6'], ['z5', 'z5']]));
  ok('字一色成立', has(zi, 'ziyise'), names(zi));
  ok('字一色不与混老头叠加', !has(zi, 'hunlaotou'), names(zi));

  // 混老头成立时不再算全带幺
  const hun = Y.analyze(mk([['m1', 'm1', 'm1'], ['m9', 'm9', 'm9'], ['z1', 'z1', 'z1'], ['z5', 'z5', 'z5'], ['p1', 'p1']]));
  ok('混老头成立', has(hun, 'hunlaotou'), names(hun));
  ok('混老头不与全带幺叠加', !has(hun, 'quandaiyao'), names(hun));

  // 清一色不与混一色叠加
  const qing = Y.analyze(mk([['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['m7', 'm8', 'm9'], ['m2', 'm3', 'm4'], ['m5', 'm5']]));
  ok('清一色成立', has(qing, 'qingyise'), names(qing));
  ok('清一色不与混一色叠加', !has(qing, 'hunyise'), names(qing));
}

/* ---------- 12. 罕见胡法的收益必须显著高于基本胡 ---------- */
{
  const base = Y.analyze(mk([['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['p7', 'p8', 'p9'], ['s2', 's3', 's4'], ['z5', 'z5']]));
  const arhat = Y.analyze(mk([['m1', 'm1', 'm1', 'm1'], ['p5', 'p5', 'p5', 'p5'], ['s3', 's3', 's3', 's3'], ['z1', 'z1', 'z1', 'z1'], ['m9', 'm9']]));
  const stars = Y.analyze(mk([['z1'], ['z2'], ['z3'], ['z4'], ['z5'], ['z6'], ['z7'], ['m1'], ['m4'], ['p2'], ['p5'], ['s3'], ['s6'], ['s9']]));
  ok('十八罗汉倍率远高于基本胡', arhat.mult > base.mult * 3, { base: base.mult, arhat: arhat.mult });
  ok('七星不靠倍率远高于基本胡', stars.mult > base.mult * 3, { base: base.mult, stars: stars.mult });
  ok('罕见胡法倍率是有限值', isFinite(arhat.mult) && isFinite(stars.mult));
}

/* ---------- 13. 连刻系 / 全带系 ---------- */
{
  // v1.17：二连刻已按「只收国标番种」的要求移除，这里只测一色三节高 / 一色四节高
  const three = Y.analyze(mk([['m3', 'm3', 'm3'], ['m4', 'm4', 'm4'], ['m5', 'm5', 'm5'], ['p1', 'p2', 'p3'], ['s9', 's9']]));
  ok('一色三节高成立', has(three, 'sanlianke'), names(three));

  const four = Y.analyze(mk([['m3', 'm3', 'm3'], ['m4', 'm4', 'm4'], ['m5', 'm5', 'm5'], ['m6', 'm6', 'm6'], ['s9', 's9']]));
  ok('一色四节高成立', has(four, 'silianke'), names(four));
  ok('一色四节高不再复算一色三节高', !has(four, 'sanlianke'), names(four));

  // 花龙（三色 123 / 456 / 789 各一组）
  const huaLong = Y.analyze(mk([['m1', 'm2', 'm3'], ['p4', 'p5', 'p6'], ['s7', 's8', 's9'], ['m9', 'm9', 'm9'], ['p2', 'p2']]));
  ok('花龙成立', has(huaLong, 'hualong'), names(huaLong));

  // 全带五（v1.17 加回国标番种）：每组面子与将牌都含 5
  const quan5 = Y.analyze(mk([['m4', 'm5', 'm6'], ['p5', 'p5', 'p5'], ['s3', 's4', 's5'], ['m5', 'm6', 'm7'], ['p5', 'p5']]));
  ok('全带五成立', has(quan5, 'quandaiwu'), names(quan5));
  const no5 = Y.analyze(mk([['m1', 'm2', 'm3'], ['p5', 'p5', 'p5'], ['s3', 's4', 's5'], ['m5', 'm6', 'm7'], ['p5', 'p5']]));
  ok('有一组不含 5 时不算全带五', !has(no5, 'quandaiwu'), names(no5));

  // 全带系三档互斥：纯全带 > 混全带 > 全带幺
  const chun = Y.analyze(mk([['m1', 'm2', 'm3'], ['m7', 'm8', 'm9'], ['p1', 'p1', 'p1'], ['s9', 's9', 's9'], ['m1', 'm1']]));
  ok('纯全带幺九成立', has(chun, 'chunquandai'), names(chun));
  ok('纯全带不复算全带幺', !has(chun, 'quandaiyao'), names(chun));

  const hun = Y.analyze(mk([['m1', 'm2', 'm3'], ['z1', 'z1', 'z1'], ['p1', 'p2', 'p3'], ['s7', 's8', 's9'], ['m1', 'm1']]));
  ok('混全带幺九成立', has(hun, 'hunquandai'), names(hun));
  ok('混全带不复算全带幺', !has(hun, 'quandaiyao'), names(hun));
}

/* ---------- 14. v1.10 役满 / 罕见牌型 ---------- */
{
  // 大三元与小三元互斥
  const big3 = Y.analyze(mk([['z5', 'z5', 'z5'], ['z6', 'z6', 'z6'], ['z7', 'z7', 'z7'], ['m1', 'm2', 'm3'], ['p5', 'p5']]));
  ok('大三元成立', has(big3, 'dasanyuan'), names(big3));
  ok('大三元不复算小三元', !has(big3, 'xiaosanyuan'), names(big3));

  const small3 = Y.analyze(mk([['z5', 'z5', 'z5'], ['z6', 'z6', 'z6'], ['z7', 'z7'], ['m1', 'm2', 'm3'], ['p5', 'p6', 'p7']]));
  ok('小三元成立且不做大三元', has(small3, 'xiaosanyuan') && !has(small3, 'dasanyuan'), names(small3));

  // 绿一色：只由条子 2/3/4/6/8 与发财组成
  const green = Y.analyze(mk([['s2', 's2', 's2'], ['s3', 's3', 's3'], ['s4', 's4', 's4'], ['s6', 's6', 's6'], ['z6', 'z6']]));
  ok('绿一色成立', has(green, 'lvyise'), names(green));

  // 绿一色反例：含一张非绿牌就不成立
  const greenBad = Y.analyze(mk([['s2', 's2', 's2'], ['s3', 's3', 's3'], ['s4', 's4', 's4'], ['s7', 's7', 's7'], ['z6', 'z6']]));
  ok('含非绿牌时绿一色不成立', !has(greenBad, 'lvyise'), names(greenBad));

  // 清老头：与混老头、纯全带都互斥
  const clean = Y.analyze(mk([['m1', 'm1', 'm1'], ['m9', 'm9', 'm9'], ['p1', 'p1', 'p1'], ['s9', 's9', 's9'], ['m1', 'm1']]));
  ok('清老头成立', has(clean, 'qinglaotou'), names(clean));
  ok('清老头不复算混老头', !has(clean, 'hunlaotou'), names(clean));
  ok('清老头不复算纯全带', !has(clean, 'chunquandai'), names(clean));

  // 混老头仍然成立（含字牌）
  const mixed = Y.analyze(mk([['m1', 'm1', 'm1'], ['m9', 'm9', 'm9'], ['z1', 'z1', 'z1'], ['z5', 'z5', 'z5'], ['p1', 'p1']]));
  ok('含字牌的混老头不受清老头影响', has(mixed, 'hunlaotou'), names(mixed));

  // 百万石：v1.13 已移除（石川县地方役，万子且点数合计 ≥100，不是通行规则）
  const million = Y.analyze(mk([['m1', 'm1', 'm1'], ['m2', 'm2', 'm2'], ['m3', 'm3', 'm3'], ['m1', 'm2', 'm3'], ['m1', 'm1']]));
  ok('百万石已移除（地方役）', !has(million, 'baiwanshi'), names(million));

  // 大七星：必须**七种**字牌各成一对
  const bigSeven = Y.analyze(mk([['z1', 'z1'], ['z2', 'z2'], ['z3', 'z3'], ['z4', 'z4'], ['z5', 'z5'], ['z6', 'z6'], ['z7', 'z7']]));
  ok('大七星成立（七种字牌各一对）', has(bigSeven, 'daqixing'), names(bigSeven));
  // 反例：只有六种字牌 + 一对数牌，不该给大七星（v1.12 及之前会误判）
  const sixHonors = Y.analyze(mk([['z1', 'z1'], ['z2', 'z2'], ['z3', 'z3'], ['z4', 'z4'], ['z5', 'z5'], ['z6', 'z6'], ['m1', 'm1']]));
  ok('六种字牌不成大七星', !has(sixHonors, 'daqixing'), names(sixHonors));
}

/* ---------- 15. 番型总数与唯一性 ---------- */
{
  // 遍历大量随机合法牌型，确保没有重复 key 出现在同一副牌里
  const samples = [
    [['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['p7', 'p8', 'p9'], ['s2', 's3', 's4'], ['z5', 'z5']],
    [['z5', 'z5', 'z5'], ['z6', 'z6', 'z6'], ['z7', 'z7', 'z7'], ['m1', 'm2', 'm3'], ['p5', 'p5']],
    [['s2', 's2', 's2'], ['s3', 's3', 's3'], ['s4', 's4', 's4'], ['s6', 's6', 's6'], ['z6', 'z6']],
    [['m3', 'm3', 'm3'], ['m4', 'm4', 'm4'], ['m5', 'm5', 'm5'], ['m6', 'm6', 'm6'], ['s9', 's9']],
    [['z1', 'z1'], ['z2', 'z2'], ['z3', 'z3'], ['z4', 'z4'], ['z5', 'z5'], ['z6', 'z6'], ['z7', 'z7']],
  ];
  let dupFound = null;
  let hanOk = true;
  for (const s of samples) {
    const a = Y.analyze(mk(s));
    const keys = a.yaku.map((y) => y.key);
    if (new Set(keys).size !== keys.length) dupFound = keys;
    let sum = 0;
    for (const y of a.yaku) sum += y.han;
    if (a.valid && sum !== a.han) hanOk = false;
  }
  ok('同一手牌不会出现重复番型', !dupFound, dupFound);
  ok('番数总和与实际番数一致', hanOk);
}

/* ---------- 16. v1.11 回归：十八罗汉必须真的凑成 14 席 ---------- */
{
  // 截图 bug：4 杠 + 1 张孤立单牌（13 席、无将牌）曾被判成胡牌
  const bad = Y.analyze(mk([['m7', 'm7', 'm7', 'm7'], ['m2', 'm2', 'm2', 'm2'], ['m4', 'm4', 'm4', 'm4'], ['m6', 'm6', 'm6', 'm6'], ['m8']]));
  ok('4杠+单牌（13 席无将）不判胡', !bad.valid, { valid: bad.valid, slots: bad.slots, reason: bad.reason });
  ok('4杠+单牌不给出十八罗汉', !has(bad, 'shibaluohan'), names(bad));

  // 正确形态：4 杠 + 一对将牌 = 14 席
  const good = Y.analyze(mk([['m7', 'm7', 'm7', 'm7'], ['m2', 'm2', 'm2', 'm2'], ['m4', 'm4', 'm4', 'm4'], ['m6', 'm6', 'm6', 'm6'], ['m8', 'm8']]));
  ok('4杠+对子（14 席）判胡', good.valid, { slots: good.slots });
  ok('4杠+对子给出十八罗汉', has(good, 'shibaluohan'), names(good));

  // 边界：4 杠 + 两组对子（16 席）超额，不判胡
  const over = Y.analyze(mk([['m7', 'm7', 'm7', 'm7'], ['m2', 'm2', 'm2', 'm2'], ['m4', 'm4', 'm4', 'm4'], ['m6', 'm6', 'm6', 'm6'], ['m8', 'm8'], ['m9', 'm9']]));
  ok('4杠+两组对子超额不判胡', !over.valid, { valid: over.valid, slots: over.slots });
}

/* ---------- 17. v1.11 回归：诊断文案要指明缺什么 ---------- */
{
  // 缺将牌的场面，应明确提示「凑对子当将牌」
  const needPair = Y.diagnose(mk([['m7', 'm7', 'm7', 'm7'], ['m2', 'm2', 'm2', 'm2'], ['m4', 'm4', 'm4', 'm4'], ['m6', 'm6', 'm6', 'm6'], ['m8']]));
  ok('缺将牌时诊断提示凑对子', /将牌/.test(needPair.advice), needPair.advice);

  // 缺面子的场面
  const needMeld = Y.diagnose(mk([['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['p1', 'p2', 'p3'], ['s9', 's9'], ['m8']]));
  ok('缺面子时诊断提示凑面子', /面子/.test(needMeld.advice), needMeld.advice);
}

console.log('\n' + '='.repeat(44));
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
