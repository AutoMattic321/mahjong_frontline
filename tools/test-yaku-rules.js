/* v1.13 番型体系测试：规则正确性 + 两种排序 + 互斥/冲突 */
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;
const Y = M.Yaku;
const DB = M.YakuDB;

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) pass++;
  else { fail++; console.log('  ✗ ' + msg); }
}
function eq(a, b, msg) {
  ok(a === b, msg + ' （期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a) + '）');
}
function section(n) { console.log('\n■ ' + n); }

function U(codes, cells) {
  const tiles = codes.map((c) => T.makeByCode(c));
  const kind = C.classify(tiles) || 'single';
  const n = C.KINDS[kind].cells;
  const cs = cells || Array.from({ length: n }, (_, i) => ({ r: i, c: 0 }));
  return C.makeUnit(tiles, kind, cs);
}

// ============================================================
section('1. 番种表完整性');

const all = DB.all();
ok(all.length === 65, '番种总数 65（实际 ' + all.length + '）');

// 每个番种必须有必需字段
let missing = [];
for (const y of all) {
  for (const f of ['key', 'name', 'han', 'cat', 'src', 'need', 'eff']) {
    if (y[f] == null || y[f] === '') missing.push(y.key + '.' + f);
  }
}
ok(missing.length === 0, '每个番种字段齐全（缺：' + missing.slice(0, 5).join(',') + '）');

// 类别必须在 CAT_ORDER 里
let badCat = all.filter((y) => DB.CAT_ORDER.indexOf(y.cat) < 0);
ok(badCat.length === 0, '所有番种的类别都在 CAT_ORDER 内（异常：' + badCat.map((y) => y.key).join(',') + '）');

// 来源只能是这几个
const SRC_OK = new Set(['国标', '日麻', '通用', '本作']);
let badSrc = all.filter((y) => !SRC_OK.has(y.src));
ok(badSrc.length === 0, '番种来源合法（异常：' + badSrc.map((y) => y.key).join(',') + '）');

// ============================================================
section('2. 规则修正（玩家指出的问题）');

// 百万石已移除（石川县地方役，非通行规则）
ok(!DB.YAKU.baiwanshi, '百万石已从番种表移除');
// 检测代码里也不该再产生它
{
  // 万子 1-3 清一色（旧版会命中百万石）
  const units = [
    U(['m1', 'm2', 'm3']), U(['m1', 'm2', 'm3']), U(['m1', 'm2', 'm3']), U(['m2', 'm3', 'm2']), U(['m1', 'm1']),
  ];
  const r = Y.analyze(units);
  const names = (r.yaku || []).map((y) => y.name).join(',');
  ok(names.indexOf('百万石') < 0, '万子 1-3 清一色不再产生百万石（实际：' + names + '）');
}

// 大七星：必须是「七种字牌各成一对」
{
  // 正例：7 种字牌各一对
  const good = [U(['z1', 'z1']), U(['z2', 'z2']), U(['z3', 'z3']), U(['z4', 'z4']),
    U(['z5', 'z5']), U(['z6', 'z6']), U(['z7', 'z7'])];
  const rGood = Y.analyze(good);
  ok(rGood.valid, '七种字牌各一对是合法胡牌');
  ok((rGood.yaku || []).some((y) => y.name === '大七星'), '七种字牌各一对 → 大七星');

  // 反例：只有六种字牌成对（第七对是数牌）—— 旧版会误判成大七星
  const bad = [U(['z1', 'z1']), U(['z2', 'z2']), U(['z3', 'z3']), U(['z4', 'z4']),
    U(['z5', 'z5']), U(['z6', 'z6']), U(['m1', 'm1'])];
  const rBad = Y.analyze(bad);
  ok(!(rBad.yaku || []).some((y) => y.name === '大七星'), '六种字牌 + 一对数牌 → 不是大七星');
  ok(rBad.valid, '六种字牌 + 一对数牌仍然是合法胡牌（七对子）');
}

// ============================================================
section('3. 两种排序');

const byHan = DB.sortByHan(all);
{
  let sorted = true;
  for (let i = 1; i < byHan.length; i++) if (byHan[i].han < byHan[i - 1].han) sorted = false;
  ok(sorted, '按番数排序：番数单调不减');
  eq(byHan[0].han, Math.min(...all.map((y) => y.han)), '按番数排序的第一项是最低番');
  eq(byHan[byHan.length - 1].han, Math.max(...all.map((y) => y.han)), '按番数排序的最后一项是最高番');
}

const byCat = DB.sortByCat(all);
{
  let sorted = true;
  for (let i = 1; i < byCat.length; i++) {
    const a = DB.CAT_ORDER.indexOf(byCat[i - 1].cat);
    const b = DB.CAT_ORDER.indexOf(byCat[i].cat);
    if (b < a) sorted = false;
    // 同类别内番数也要升序
    if (b === a && byCat[i].han < byCat[i - 1].han) sorted = false;
  }
  ok(sorted, '按类别排序：类别按 CAT_ORDER，同类内番数升序');
}

// 两种排序含的元素完全相同
{
  const a = byHan.map((y) => y.key).sort().join(',');
  const b = byCat.map((y) => y.key).sort().join(',');
  eq(a, b, '两种排序包含的番种集合一致');
}

// ============================================================
section('4. 互斥 / 冲突计算');

// 连刻逐级互斥
{
  const units = [U(['s1', 's1', 's1']), U(['s2', 's2', 's2']), U(['s3', 's3', 's3']), U(['s4', 's4', 's4']), U(['s5', 's5'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('silianke') >= 0, '四连刻成立');
  ok(keys.indexOf('sanlianke') < 0, '四连刻成立时不再计三连刻');
  ok(keys.indexOf('erliangke') < 0, '四连刻成立时不再计二连刻');
}
{
  const units = [U(['s1', 's1', 's1']), U(['s2', 's2', 's2']), U(['s3', 's3', 's3']), U(['m1', 'm2', 'm3']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('sanlianke') >= 0, '三连刻成立');
  ok(keys.indexOf('erliangke') < 0, '三连刻成立时不再计二连刻');
}

// 清老头覆盖混老头
{
  const units = [U(['m1', 'm1', 'm1']), U(['m9', 'm9', 'm9']), U(['p1', 'p1', 'p1']), U(['p9', 'p9', 'p9']), U(['m1', 'm1'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('qinglaotou') >= 0, '清老头成立');
  ok(keys.indexOf('hunlaotou') < 0, '清老头成立时不再计混老头');
}

// 大三元覆盖小三元
{
  const units = [U(['z5', 'z5', 'z5']), U(['z6', 'z6', 'z6']), U(['z7', 'z7', 'z7']), U(['m1', 'm2', 'm3']), U(['z1', 'z1'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('dasanyuan') >= 0, '大三元成立');
  ok(keys.indexOf('xiaosanyuan') < 0, '大三元成立时不再计小三元');
}

// 大四喜覆盖小四喜
{
  const units = [U(['z1', 'z1', 'z1']), U(['z2', 'z2', 'z2']), U(['z3', 'z3', 'z3']), U(['z4', 'z4', 'z4']), U(['m1', 'm1'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('dasixi') >= 0, '大四喜成立');
  ok(keys.indexOf('xiaosixi') < 0, '大四喜成立时不再计小四喜');
}

// 清一色覆盖混一色
{
  // 注意：不能用 1112345678999（那手是九莲宝灯，会按规则覆盖清一色）
  const units = [U(['m2', 'm3', 'm4']), U(['m4', 'm5', 'm6']), U(['m7', 'm8', 'm9']), U(['m2', 'm2', 'm2']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('qingyise') >= 0, '清一色成立');
  ok(keys.indexOf('hunyise') < 0, '清一色成立时不再计混一色');
}

// 九莲宝灯覆盖清一色（同一手牌不该同时拿两份）
{
  const units = [U(['m1', 'm2', 'm3']), U(['m4', 'm5', 'm6']), U(['m7', 'm8', 'm9']), U(['m1', 'm1', 'm1']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('jiulianbaodeng') >= 0, '九莲宝灯成立');
  ok(keys.indexOf('qingyise') < 0, '九莲宝灯成立时不再计清一色');
}

// applyConflicts 与 detectYaku 的实际输出一致
{
  let mismatch = 0;
  const hands = [
    [U(['s1', 's1', 's1']), U(['s2', 's2', 's2']), U(['s3', 's3', 's3']), U(['s4', 's4', 's4']), U(['s5', 's5'])],
    [U(['m1', 'm1', 'm1']), U(['m9', 'm9', 'm9']), U(['p1', 'p1', 'p1']), U(['p9', 'p9', 'p9']), U(['m1', 'm1'])],
    [U(['z5', 'z5', 'z5']), U(['z6', 'z6', 'z6']), U(['z7', 'z7', 'z7']), U(['m1', 'm2', 'm3']), U(['z1', 'z1'])],
    [U(['z1', 'z1', 'z1']), U(['z2', 'z2', 'z2']), U(['z3', 'z3', 'z3']), U(['z4', 'z4', 'z4']), U(['m1', 'm1'])],
  ];
  for (const units of hands) {
    const r = Y.analyze(units);
    const keys = (r.yaku || []).map((y) => y.key);
    const filtered = DB.applyConflicts(keys);
    // 实际输出里不应存在「应被覆盖却还在」的 key
    if (filtered.length !== keys.length) mismatch++;
  }
  eq(mismatch, 0, '检测输出已经过互斥过滤（applyConflicts 不会再删任何东西）');
}

// 互斥表里的 key 都存在
{
  const bad = [];
  for (const k of Object.keys(DB.CONFLICTS)) {
    if (!DB.YAKU[k]) bad.push('源 ' + k);
    for (const w of DB.CONFLICTS[k]) if (!DB.YAKU[w]) bad.push('目标 ' + w);
  }
  ok(bad.length === 0, '互斥表引用的 key 都存在（异常：' + bad.slice(0, 6).join(',') + '）');
}

// 互斥方向必须「低番让位给高番」—— 第一版写反过，害得 2 番的一气贯通被 1 番的连六吃掉
{
  const wrong = [];
  for (const k of Object.keys(DB.CONFLICTS)) {
    const a = DB.YAKU[k];
    if (!a) continue;
    for (const w of DB.CONFLICTS[k]) {
      const b = DB.YAKU[w];
      if (!b) continue;
      if (a.han > b.han) wrong.push(a.name + '(' + a.han + ') 让位给 ' + b.name + '(' + b.han + ')');
      if (a.han === b.han) wrong.push(a.name + ' 与 ' + b.name + ' 同番，互斥方向不明确');
    }
  }
  ok(wrong.length === 0, '互斥方向都是「低番让位高番」（异常：' + wrong.slice(0, 5).join('；') + '）');
}

// ============================================================
section('5. 新增番种');

// 三暗刻（v1.14：玩家指出「只需要三组刻子，没有无顺子的限制」）
{
  // 三组刻子 + 一组顺子 + 将牌 → 现在应当成立
  const units = [U(['m1', 'm1', 'm1']), U(['m5', 'm5', 'm5']), U(['p3', 'p3', 'p3']), U(['s1', 's2', 's3']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  ok((r.yaku || []).some((y) => y.name === '三暗刻'), '三组刻子 + 顺子 + 将牌 → 三暗刻（无顺子限制已移除）');
}
{
  // 只有两组刻子 → 双暗刻，不是三暗刻
  const units = [U(['m1', 'm1', 'm1']), U(['m5', 'm5', 'm5']), U(['p1', 'p2', 'p3']), U(['s1', 's2', 's3']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.name);
  ok(keys.indexOf('三暗刻') < 0, '两组刻子不算三暗刻');
  ok(keys.indexOf('双暗刻') >= 0, '两组刻子算双暗刻');
}
{
  // 四组刻子 → 四暗刻，且三暗刻被覆盖
  const units = [U(['m1', 'm1', 'm1']), U(['m5', 'm5', 'm5']), U(['p3', 'p3', 'p3']), U(['s2', 's2', 's2']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.name);
  ok(keys.indexOf('四暗刻') >= 0, '四组刻子 → 四暗刻');
  ok(keys.indexOf('三暗刻') < 0, '四暗刻成立时不再计三暗刻');
}

// 五门齐
{
  const units = [U(['m1', 'm2', 'm3']), U(['p1', 'p2', 'p3']), U(['s1', 's2', 's3']), U(['z1', 'z1', 'z1']), U(['z5', 'z5'])];
  const r = Y.analyze(units);
  ok((r.yaku || []).some((y) => y.name === '五门齐'), '万筒条风箭齐全 → 五门齐');
}
{
  // 缺箭牌
  const units = [U(['m1', 'm2', 'm3']), U(['p1', 'p2', 'p3']), U(['s1', 's2', 's3']), U(['z1', 'z1', 'z1']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.name === '五门齐'), '缺箭牌时不算五门齐');
}

// 连七对
{
  const units = [U(['m1', 'm1']), U(['m2', 'm2']), U(['m3', 'm3']), U(['m4', 'm4']),
    U(['m5', 'm5']), U(['m6', 'm6']), U(['m7', 'm7'])];
  const r = Y.analyze(units);
  ok(r.valid, '同花色七连对是合法胡牌');
  ok((r.yaku || []).some((y) => y.name === '连七对'), '同花色 11223344556677 → 连七对');
}
{
  // 断开的七对子不是连七对
  const units = [U(['m1', 'm1']), U(['m2', 'm2']), U(['m3', 'm3']), U(['m4', 'm4']),
    U(['m5', 'm5']), U(['m6', 'm6']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.name === '连七对'), '断开的七对子不是连七对');
}

// ============================================================
section('6. 番数单调性与倍率');

{
  // 同名番种在表里只能出现一次
  const seen = {};
  const dup = [];
  for (const y of all) {
    if (seen[y.name]) dup.push(y.name);
    seen[y.name] = 1;
  }
  ok(dup.length === 0, '番种名不重复（重复：' + dup.join(',') + '）');
}

{
  // 番数必须为正整数
  const bad = all.filter((y) => !Number.isInteger(y.han) || y.han <= 0);
  ok(bad.length === 0, '番数都是正整数（异常：' + bad.map((y) => y.key).join(',') + '）');
}

{
  // 倍率随番数单调递增
  let mono = true;
  let prev = -1;
  for (let h = 1; h <= 20; h++) {
    const m = Y.multForHan(h);
    if (m < prev) mono = false;
    prev = m;
  }
  ok(mono, '倍率随番数单调不减');
}

// 国标番值只在有对应时才填
{
  const wrong = [];
  for (const y of all) {
    if (y.guobiao == null) continue;
    const valid = [1, 2, 4, 6, 8, 12, 16, 24, 32, 48, 64, 88];
    if (valid.indexOf(y.guobiao) < 0) wrong.push(y.key + '=' + y.guobiao);
  }
  ok(wrong.length === 0, '国标番值都是国标体系里的档位（异常：' + wrong.join(',') + '）');
}

// ============================================================
section('7. 玩家截图回归：12 张散牌 + 1 对不能算胡');

/* 玩家 v1.13 截图（回合 6，14/14 席，面子 0/4，将牌 1/1）却显示「五门齐 +3 / 十三幺 +13」。
 * 牌面：三条 六条 五条 / 二筒 五筒 八筒 / 一萬 七萬 中 西 白 / 發 + 南南
 * 两个独立 bug：
 *   ① isThirteenOrphans 的 single 分支没校验幺九 → 只要「13 种不同款 + 1 对」就判十三幺
 *   ② 五门齐只看「有没有这种花色的牌」，不看「有没有这种花色的面子」
 */
{
  const units = [
    U(['s3']), U(['s6']), U(['s5']),
    U(['p2']), U(['p5']), U(['p8']),
    U(['m1']), U(['m7']),
    U(['z5']), U(['z3']), U(['z7']), U(['z6']),
    U(['z2', 'z2']),
  ];
  const r = Y.analyze(units);
  const names = (r.yaku || []).map((y) => y.name).join(',');
  ok(!r.valid, '12 张散牌 + 1 对不判胡（实际 valid=' + r.valid + '，yaku=' + names + '）');
  ok(!(r.yaku || []).some((y) => y.key === 'shisanyao'), '不该出现十三幺（实际：' + names + '）');
  ok(!(r.yaku || []).some((y) => y.key === 'fuwuxi'), '不该出现五门齐（实际：' + names + '）');
  eq(r.han, 0, '未胡牌时番数为 0');
  ok(r.reason.indexOf('单牌') >= 0, '诊断应指出散牌（实际：' + r.reason + '）');
}

// 十三幺正例：13 种幺九齐全 + 其中一张成对
{
  const units = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7'].map((c) => U([c]));
  // 把其中一张升级成对子（13 种牌 + 多一张 m1）
  units[0] = U(['m1', 'm1']);
  const r = Y.analyze(units);
  ok(r.valid, '十三种幺九 + 一对是合法胡牌');
  ok((r.yaku || []).some((y) => y.key === 'shisanyao'), '十三种幺九 + 一对 → 十三幺');
}

// 十三幺反例：缺一种幺九，拿一张数牌顶替
{
  const units = ['m1', 'm9', 'p1', 'p9', 's1', 's9', 'z1', 'z2', 'z3', 'z4', 'z5', 'z6'].map((c) => U([c]));
  units.push(U(['s3'])); // 顶替 z7
  units[0] = U(['m1', 'm1']);
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.key === 'shisanyao'), '混入非幺九牌时不判十三幺');
}

// 五门齐正例：五组面子/将牌分属五门
{
  const units = [U(['m1', 'm2', 'm3']), U(['p5', 'p6', 'p7']), U(['s2', 's3', 's4']), U(['z1', 'z1', 'z1']), U(['z5', 'z5'])];
  const r = Y.analyze(units);
  ok((r.yaku || []).some((y) => y.key === 'fuwuxi'), '五门各有面子/将牌 → 五门齐');
}
// 五门齐反例：有万筒条风箭的牌，但箭牌只是散张（没有面子）
{
  const units = [U(['m1', 'm2', 'm3']), U(['p5', 'p6', 'p7']), U(['s2', 's3', 's4']), U(['z1', 'z1', 'z1']), U(['m9', 'm9'])];
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.key === 'fuwuxi'), '缺箭牌面子时不算五门齐');
}

// 杠不能算成刻子（否则「3 杠 + 1 刻」会同时吃三杠 + 四暗刻，模拟里 AI 直接 26 番）
{
  const units = [
    U(['s4', 's4', 's4', 's4']), // 杠
    U(['s3', 's3', 's3', 's3']), // 杠
    U(['m7', 'm7', 'm7', 'm7']), // 杠
    U(['z4', 'z4', 'z4']),       // 刻
    U(['m8', 'm8']),
  ];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('sangang') >= 0, '三组杠 → 三杠');
  ok(keys.indexOf('sianke') < 0, '三组杠 + 一组刻不能算四暗刻');
  ok(r.han <= 16, '三杠牌型总番数不应失控（实际 ' + r.han + ' 番）');
}
{
  // 四组杠 → 十八罗汉，也不该再叠四暗刻
  const units = [
    U(['s4', 's4', 's4', 's4']), U(['s3', 's3', 's3', 's3']),
    U(['m7', 'm7', 'm7', 'm7']), U(['z4', 'z4', 'z4', 'z4']), U(['m8', 'm8']),
  ];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('shibaluohan') >= 0, '四组杠 → 十八罗汉');
  ok(keys.indexOf('sianke') < 0, '四杠不算四暗刻');
}

// 四归一：4 张同样的牌但没做成杠
{
  // m5m5m5 刻 + m3m4m5 顺 → 手里 4 张 m5，且没有杠
  const units = [U(['m5', 'm5', 'm5']), U(['m3', 'm4', 'm5']), U(['p1', 'p2', 'p3']), U(['s7', 's8', 's9']), U(['z1', 'z1'])];
  const r = Y.analyze(units);
  ok((r.yaku || []).some((y) => y.key === 'siguiyi'), '四张同牌未成杠 → 四归一');
}
{
  // 做成杠就不算四归一
  const units = [U(['m5', 'm5', 'm5', 'm5']), U(['p1', 'p2', 'p3']), U(['s7', 's8', 's9']), U(['m1', 'm2', 'm3']), U(['z1', 'z1'])];
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.key === 'siguiyi'), '做成杠时不算四归一');
}

// 双同刻：两门相同数字的刻子
{
  const units = [U(['m3', 'm3', 'm3']), U(['p3', 'p3', 'p3']), U(['s1', 's2', 's3']), U(['m7', 'm8', 'm9']), U(['z1', 'z1'])];
  const r = Y.analyze(units);
  ok((r.yaku || []).some((y) => y.key === 'shuangtongke'), '两门相同数字刻子 → 双同刻');
}
{
  const units = [U(['m3', 'm3', 'm3']), U(['p4', 'p4', 'p4']), U(['s1', 's2', 's3']), U(['m7', 'm8', 'm9']), U(['z1', 'z1'])];
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.key === 'shuangtongke'), '数字不同时不算双同刻');
}

// 幺九刻：数牌的 1/9 刻子（字牌刻子由箭刻/风刻单独计，不重复）
{
  const units = [U(['m1', 'm1', 'm1']), U(['p9', 'p9', 'p9']), U(['s2', 's3', 's4']), U(['m5', 'm6', 'm7']), U(['z1', 'z1'])];
  const r = Y.analyze(units);
  const yk = (r.yaku || []).find((y) => y.key === 'yaojiuke');
  ok(!!yk, '两组一/九刻子 → 幺九刻');
  ok(yk && yk.han === 2, '两组一/九刻子 = 2 番（实际 ' + (yk && yk.han) + '）');
}
{
  // 只有字牌刻子时，走箭刻/风刻，不出幺九刻
  const units = [U(['z5', 'z5', 'z5']), U(['s2', 's3', 's4']), U(['m5', 'm6', 'm7']), U(['p1', 'p2', 'p3']), U(['z1', 'z1'])];
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.key === 'yaojiuke'), '字牌刻子不计幺九刻（避免和箭刻重复）');
}

// 国标覆盖率：除明确的本作/日麻番种外，其余都必须带国标原番值
{
  const noGuobiao = DB.all().filter((y) => y.guobiao == null).map((y) => y.name);
  // 这些要么是日麻番种（国标没有），要么是本作自造（国标没有对应物）
  const allowed = ['基本胡', '二连刻', '二杯口', '大七星', '三色三顺', '混全带幺九', '纯全带幺九'];
  const bad = noGuobiao.filter((n) => allowed.indexOf(n) < 0);
  ok(bad.length === 0, '除本作/日麻番种外都有国标原番值（异常：' + bad.join(',') + '）');
}

// v1.16：番数必须由国标番值统一换算 —— 同国标番值必须同本作番数
{
  const MAP = { 1: 1, 2: 1, 4: 2, 6: 2, 8: 3, 12: 4, 16: 5, 24: 7, 32: 8, 48: 10, 64: 12, 88: 16 };
  const bad = [];
  for (const y of DB.all()) {
    if (y.guobiao == null) continue;
    if (y.overrideReason) continue; // 刻意例外（七星不靠 / 十三不靠）
    if (MAP[y.guobiao] !== y.han) bad.push(y.name + '：国标 ' + y.guobiao + ' → 本作 ' + y.han + '，应为 ' + MAP[y.guobiao]);
  }
  ok(bad.length === 0, '番数按国标番值换算（异常：' + bad.slice(0, 6).join('；') + '）');
}

// 国标番值越大，本作番数不能更小（单调性）
// 注意：刻意调高的两个散牌番种（七星不靠 / 十三不靠）不参与这条检查
{
  const list = DB.all()
    .filter((y) => y.guobiao != null && !y.overrideReason)
    .sort((a, b) => a.guobiao - b.guobiao);
  const bad = [];
  for (let i = 1; i < list.length; i++) {
    if (list[i].han < list[i - 1].han) {
      bad.push(list[i - 1].name + '(' + list[i - 1].guobiao + '→' + list[i - 1].han + ') > ' +
        list[i].name + '(' + list[i].guobiao + '→' + list[i].han + ')');
    }
  }
  ok(bad.length === 0, '番数随国标番值单调不减（异常：' + bad.slice(0, 4).join('；') + '）');
}

// 刻意偏离国标的番种必须写明理由
{
  const bad = DB.all().filter((y) => y.overrideReason && (!y.overrideReason.length || y.overrideReason.length < 10));
  ok(bad.length === 0, '番数特例都写了理由（异常：' + bad.map((y) => y.name).join(',') + '）');
}

// 番名里如果写了 alias，必须和 name 不同
{
  const bad = DB.all().filter((y) => y.alias && y.alias === y.name).map((y) => y.name);
  ok(bad.length === 0, 'alias 不能和 name 相同（异常：' + bad.join(',') + '）');
}

// ============================================================
section('8. 组合龙（v1.16 按 MCR 重写：九张散牌 + 一面子 + 一将）');

{
  // 正例：m147 + p258 + s369 九张散牌，加一组顺子与一对将
  const units = [
    U(['m1']), U(['m4']), U(['m7']),
    U(['p2']), U(['p5']), U(['p8']),
    U(['s3']), U(['s6']), U(['s9']),
    U(['m2', 'm3', 'm4']), U(['z1', 'z1']),
  ];
  const r = Y.analyze(units);
  ok(r.valid, '组合龙牌型合法');
  ok((r.yaku || []).some((y) => y.key === 'zuhelong'), '九张 knitted 散牌 + 面子 + 将 → 组合龙');
}
{
  // 反例：只有八张 knitted 散牌（少一张），应当不成立
  const units = [
    U(['m1']), U(['m4']), U(['m7']),
    U(['p2']), U(['p5']), U(['p8']),
    U(['s3']), U(['s6']),
    U(['m2', 'm3', 'm4']), U(['z1', 'z1']), U(['z2']),
  ];
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.key === 'zuhelong'), '九张散牌不齐时不算组合龙');
}
{
  // 反例：三门抢同一组（m147 + p147 + s147），不是 knitted 图案
  const units = [
    U(['m1']), U(['m4']), U(['m7']),
    U(['p1']), U(['p4']), U(['p7']),
    U(['s1']), U(['s4']), U(['s7']),
    U(['m2', 'm3', 'm4']), U(['z1', 'z1']),
  ];
  const r = Y.analyze(units);
  ok(!(r.yaku || []).some((y) => y.key === 'zuhelong'), '三门抢同一组时不算组合龙');
}
{
  // 区别：花龙是三组顺子（123/456/789 分属三门），不是散牌
  const units = [U(['m1', 'm2', 'm3']), U(['p4', 'p5', 'p6']), U(['s7', 's8', 's9']), U(['m9', 'm9', 'm9']), U(['p2', 'p2'])];
  const r = Y.analyze(units);
  const keys = (r.yaku || []).map((y) => y.key);
  ok(keys.indexOf('hualong') >= 0, '123/456/789 三色顺子 → 花龙');
  ok(keys.indexOf('zuhelong') < 0, '花龙不会被误判成组合龙');
}

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
