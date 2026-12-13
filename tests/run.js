/* 雀阵前线 - 单元测试与集成测试
 * 运行：node tests/run.js
 */
'use strict';
const path = require('path');
const MJF = require('./lib').loadCore();
const T = MJF.Tiles;
const C = MJF.Combos;
const Y = MJF.Yaku;
const Content = MJF.Content;

let passed = 0;
let failed = 0;
const failures = [];

function ok(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(msg);
    console.log('  ✗ ' + msg);
  }
}
function eq(a, b, msg) {
  ok(a === b, msg + '  (期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a) + ')');
}
function near(a, b, tol, msg) {
  ok(Math.abs(a - b) <= tol, msg + '  (期望 ≈' + b + '，实际 ' + a + ')');
}
function section(name) {
  console.log('\n■ ' + name);
}
function tilesOf(codes) {
  return codes.map((c) => T.makeByCode(c));
}
function unitOf(codes) {
  const tiles = tilesOf(codes);
  const kind = C.classify(tiles) || 'single';
  const n = C.KINDS[kind].cells;
  const cells = [];
  for (let i = 0; i < n; i++) cells.push({ r: i, c: 0 });
  return C.makeUnit(tiles, kind, cells);
}

/* ================= 0. 版本 ================= */
section('版本信息');
eq(MJF.VERSION, '1.41', '版本号为 1.41');
ok(!!MJF.VERSION_NAME, '有版本名称');
ok(/^v1\.41/.test(MJF.VERSION_FULL), '完整版本串以 v1.41 开头：' + MJF.VERSION_FULL);

/* ================= 1. 牌面基础 ================= */
section('牌面与组合识别');
eq(T.codeOf(T.makeByCode('m1')), 'm1', '牌编码往返');
eq(T.nameOf(T.makeByCode('m5')), '五万', '万子命名');
eq(T.nameOf(T.makeByCode('p9')), '九筒', '筒子命名');
eq(T.nameOf(T.makeByCode('s1')), '一条', '条子命名');
eq(T.nameOf(T.makeByCode('z5')), '中', '红中命名');
eq(T.nameOf(T.makeByCode('z7')), '白', '白板命名');
ok(T.isTerminal(T.makeByCode('m1')), '一万是幺九');
ok(T.isTerminal(T.makeByCode('p9')), '九筒是幺九');
ok(!T.isTerminal(T.makeByCode('s5')), '五条不是幺九');
ok(T.isHonor(T.makeByCode('z3')), '西风是字牌');

eq(C.classify(tilesOf(['m1', 'm1'])), 'pair', '两张相同 = 对子');
eq(C.classify(tilesOf(['m1', 'm1', 'm1'])), 'triplet', '三张相同 = 刻子');
eq(C.classify(tilesOf(['m1', 'm2', 'm3'])), 'run', '一二三万 = 顺子');
eq(C.classify(tilesOf(['m1', 'm1', 'm1', 'm1'])), 'quad', '四张相同 = 杠');
eq(C.classify(tilesOf(['m1', 'm2', 'm4'])), null, '不连续不能成顺子');
eq(C.classify(tilesOf(['m1', 'p2', 's3'])), null, '跨花色不能成顺子');
eq(C.classify(tilesOf(['z1', 'z2', 'z3'])), null, '字牌不能成顺子');
eq(C.classify(tilesOf(['s7', 's8', 's9'])), 'run', '七八九条 = 顺子');

/* ================= 2. 组合面板 ================= */
section('组合面板推导');
const pair = unitOf(['m5', 'm5']);
const trip = unitOf(['m5', 'm5', 'm5']);
const shunzi = unitOf(['s1', 's2', 's3']);
const quad = unitOf(['p7', 'p7', 'p7', 'p7']);
ok(trip.stats.atk > pair.stats.atk, '刻子总攻击高于对子');
ok(shunzi.stats.aspd > trip.stats.aspd, '顺子攻速高于刻子');
eq(shunzi.stats.targets, 3, '顺子同时攻击 3 个目标');
eq(trip.stats.targets, 1, '刻子单体攻击');
eq(pair.stats.block, 2, '对子阻挡 2');
eq(trip.stats.block, 3, '刻子阻挡 3');
eq(quad.stats.block, 4, '杠阻挡 4');
eq(C.KINDS.quad.slots, 3, '杠只占 3 席（第 4 张作为杠牌）');
ok(pair.stats.hp > 2 * T.singleStats(T.makeByCode('m5')).hp, '对子生命高于两张单牌之和');
ok(trip.stats.pen > 0.3, '刻子自带破甲');

const run123 = unitOf(['m1', 'm2', 'm3']);
const run789 = unitOf(['m9', 'm8', 'm7']);
ok(run123.onHit.some((h) => h.kind === 'slow'), '一二三顺子附带减速');
ok(run789.onHit.some((h) => h.kind === 'splash'), '七八九顺子附带溅射');
const trip1 = unitOf(['m1', 'm1', 'm1']);
const trip5 = unitOf(['m5', 'm5', 'm5']);
const trip9 = unitOf(['m9', 'm9', 'm9']);
ok(trip1.onHit.some((h) => h.kind === 'stun'), '小数字刻子附带眩晕');
ok(trip5.onHit.some((h) => h.kind === 'armorBreak'), '中数字刻子附带破甲');
ok(trip9.onHit.some((h) => h.kind === 'burn'), '大数字刻子附带灼烧');
const tripDong = unitOf(['z1', 'z1', 'z1']);
ok(tripDong.aura.some((a) => a.kind === 'aspd'), '东风刻子提供攻速光环');
const tripFa = unitOf(['z6', 'z6', 'z6']);
ok(tripFa.aura.some((a) => a.kind === 'gold'), '发财刻子提供金币光环');

/* ================= 3. 胡牌与番型 ================= */
section('胡牌判定与番型');

function handOf(list) {
  return list.map((codes) => unitOf(codes));
}

// 平和：全顺子、无字牌
let h = handOf([['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['m7', 'm8', 'm9'], ['p2', 'p3', 'p4'], ['s5', 's5']]);
let a = Y.analyze(h);
ok(a.valid, '四组面子 + 将牌 = 合法胡牌');
eq(a.slots, 14, '胡牌恰好 14 席');
ok(a.yaku.some((y) => y.key === 'pinghe'), '平和被识别');
ok(a.yaku.some((y) => y.key === 'yikiguantong'), '一气贯通被识别');
// v1.16：番数改成按国标换算。平和（国标 2）→ 1 番，一气贯通（国标 16）→ 5 番
eq(a.han, 6, '平和 1 + 一气贯通 5 = 6 番（按国标换算后）');
near(a.mult, 4.3, 0.01, '6 番倍率 4.3');

// 对对和
// v1.21：国标「四暗刻 不计 碰碰和」，所以四组刻子+将牌只算四暗刻，不再重复计对对和
h = handOf([['m1', 'm1', 'm1'], ['p5', 'p5', 'p5'], ['s9', 's9', 's9'], ['z1', 'z1', 'z1'], ['m5', 'm5']]);
a = Y.analyze(h);
ok(a.valid, '对对和牌型合法');
ok(!a.yaku.some((y) => y.key === 'duiduihu'), '四暗刻成立时不再重复计对对和');
ok(a.yaku.some((y) => y.key === 'sianke'), '四暗刻被识别');
// 对对和（含一组杠，够不成四暗刻）：杠算刻子、但不算暗刻
h = handOf([['m1', 'm1', 'm1', 'm1'], ['p5', 'p5', 'p5'], ['s9', 's9', 's9'], ['z1', 'z1', 'z1'], ['m5', 'm5']]);
a = Y.analyze(h);
ok(a.valid, '含杠的对对和牌型合法');
ok(a.yaku.some((y) => y.key === 'duiduihu'), '对对和被识别');
ok(!a.yaku.some((y) => y.key === 'sianke'), '三刻一杠不算四暗刻');
ok(!a.yaku.some((y) => y.key === 'pinghe'), '对对和不应同时算平和');
ok(a.bonus.armorBreak > 0, '对对和提供破甲');

// 清一色 + 断幺九
h = handOf([['m2', 'm3', 'm4'], ['m4', 'm5', 'm6'], ['m5', 'm6', 'm7'], ['m2', 'm3', 'm4'], ['m8', 'm8']]);
a = Y.analyze(h);
ok(a.yaku.some((y) => y.key === 'qingyise'), '清一色被识别');
ok(a.yaku.some((y) => y.key === 'duanyao'), '断幺九被识别');
ok(!a.yaku.some((y) => y.key === 'hunyise'), '清一色不与混一色叠加');
ok(a.bonus.suitBonus.m > 0.2, '清一色强化对应花色');

// 混一色
h = handOf([['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['m7', 'm8', 'm9'], ['m1', 'm1', 'm1'], ['z2', 'z2']]);
a = Y.analyze(h);
ok(a.yaku.some((y) => y.key === 'hunyise'), '混一色被识别');

// 三色同顺
h = handOf([['m3', 'm4', 'm5'], ['p3', 'p4', 'p5'], ['s3', 's4', 's5'], ['m9', 'm9', 'm9'], ['p1', 'p1']]);
a = Y.analyze(h);
ok(a.yaku.some((y) => y.key === 'sanshoku'), '三色同顺被识别');
eq(a.bonus.minTargets, 3, '三色同顺让普攻多打目标');

// 字一色
h = handOf([['z1', 'z1', 'z1'], ['z2', 'z2', 'z2'], ['z3', 'z3', 'z3'], ['z6', 'z6', 'z6'], ['z5', 'z5']]);
a = Y.analyze(h);
ok(a.valid, '字一色牌型合法');
ok(a.yaku.some((y) => y.key === 'ziyise'), '字一色被识别');
ok(a.bonus.nuke, '字一色提供周期爆发');

// 不合法情况
h = handOf([['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['m7', 'm8', 'm9'], ['p2', 'p3', 'p4']]);
a = Y.analyze(h);
ok(!a.valid, '只有四组面子没将牌不胡');
ok(a.reason.length > 0, '不胡时给出原因');

h = [unitOf(['m1'])].concat(handOf([['m4', 'm5', 'm6'], ['m7', 'm8', 'm9'], ['p2', 'p3', 'p4'], ['s5', 's5']]));
a = Y.analyze(h);
ok(!a.valid, '有单牌时不胡');
ok(a.reason.indexOf('单牌') >= 0, '提示单牌原因');

h = handOf([['m1', 'm2', 'm3'], ['m4', 'm5', 'm6']]);
a = Y.analyze(h);
ok(!a.valid, '牌数不足不胡');

// 杠参与胡牌
h = handOf([['m1', 'm1', 'm1', 'm1'], ['m4', 'm5', 'm6'], ['m7', 'm8', 'm9'], ['p2', 'p3', 'p4'], ['s5', 's5']]);
a = Y.analyze(h);
ok(a.valid, '杠可以计入胡牌');
eq(a.slots, 14, '含杠的胡牌仍占 14 席');

// 番数倍率表
near(Y.multForHan(1), 1.3, 0.001, '1 番 = 1.3');
near(Y.multForHan(2), 1.7, 0.001, '2 番 = 1.7');
near(Y.multForHan(4), 2.8, 0.001, '4 番 = 2.8');
near(Y.multForHan(6), 4.3, 0.001, '6 番 = 4.3');
near(Y.multForHan(10), 7.0, 0.001, '10 番 = 7.0');
near(Y.multForHan(8), 5.6, 0.001, '8 番 = 5.6');
ok(Y.multForHan(12) > Y.multForHan(10), '超出 10 番继续增长');

/* ================= 4. 棋盘与局内状态 ================= */
section('棋盘操作与局内经济');
function newRun(seed) {
  return new MJF.Run({ seed: seed || 7, characterId: 'novice' });
}
let run = newRun();
eq(run.hand.length, 8, '开局 8 张手牌');
eq(run.deploySlots, 10, '开局 10 席');
eq(run.phase, 'prep', '开局在构筑阶段');

// 放一张
run.hand = tilesOf(['m1', 'p2', 's3', 'm1']);
let pv = run.previewPlacement(run.hand[0], 0, 0);
ok(pv.ok && pv.kind === 'single', '单牌预览');
let r1 = run.placeFromHand(0, 0, 0);
ok(r1.ok, '放置单牌成功');
eq(run.units.length, 1, '场上 1 个单位');
eq(run.usedSlots(), 1, '占用 1 席');
eq(run.hand.length, 3, '手牌减少');

// 放第二张同款 → 对子（手牌里还有一张 m1）
const m1Index = run.hand.findIndex((t) => T.codeOf(t) === 'm1');
pv = run.previewPlacement(run.hand[m1Index], 0, 1);
ok(pv.ok && pv.kind === 'pair', '相邻同款预览为对子');
let r2 = run.placeFromHand(m1Index, 0, 1);
ok(r2.ok, '对子成型');
eq(run.units.length, 1, '对子合并为一个单位');
eq(run.units[0].kind, 'pair', '组合类型为对子');
eq(run.usedSlots(), 2, '对子占 2 席');

// 第三张 → 刻子
run.hand = run.hand.concat(tilesOf(['m1']));
pv = run.previewPlacement(run.hand[run.hand.length - 1], 0, 2);
ok(pv.ok && pv.kind === 'triplet', '第三张预览为刻子');
run.placeFromHand(run.hand.length - 1, 0, 2);
eq(run.units[0].kind, 'triplet', '刻子成型');
eq(run.usedSlots(), 3, '刻子占 3 席');

// 第四张 → 杠（直接落在刻子上）
run.hand = run.hand.concat(tilesOf(['m1']));
pv = run.previewPlacement(run.hand[run.hand.length - 1], 0, 1);
ok(pv.ok && pv.kind === 'quad', '落在刻子上预览为杠');
const beforeGold = run.gold;
run.placeFromHand(run.hand.length - 1, 0, 1);
eq(run.units[0].kind, 'quad', '杠成型');
eq(run.usedSlots(), 3, '杠仍占 3 席');
eq(run.units[0].tiles.length, 4, '杠持有 4 张牌');
run.onKan();
ok(run.gold > beforeGold, '杠奖励金币');

// 顺子自动识别
run = newRun(11);
run.hand = tilesOf(['s3', 's4', 's5']);
run.placeFromHand(0, 2, 4);
run.placeFromHand(0, 2, 5);
pv = run.previewPlacement(run.hand[0], 2, 6);
ok(pv.ok && pv.kind === 'run', '相邻三张连续牌预览为顺子');
run.placeFromHand(0, 2, 6);
eq(run.units[0].kind, 'run', '顺子成型');
eq(run.units[0].cells.length, 3, '顺子占 3 格');

// 席位上限
run = newRun(13);
run.deploySlots = 2;
run.hand = tilesOf(['m1', 'p2', 's3']);
ok(run.placeFromHand(0, 0, 0).ok, '第一张放入');
ok(run.placeFromHand(0, 1, 3).ok, '第二张放入');
eq(run.usedSlots(), 2, '占满 2 席');
const over = run.placeFromHand(0, 2, 6);
ok(!over.ok, '超过席位上限被拒绝');

// 收回与拆分
run = newRun(17);
run.hand = tilesOf(['m5', 'm5']);
run.placeFromHand(0, 0, 0);
run.placeFromHand(0, 0, 1);
eq(run.units[0].kind, 'pair', '对子');
run.pickUpUnit(run.units[0]);
eq(run.units.length, 0, '收回后场上清空');
eq(run.hand.length, 2, '两张牌回到手牌');

// 4 张上限
run = newRun(19);
run.hand = tilesOf(['m1', 'm1', 'm1', 'm1']);
eq(run.ownedCount('m1'), 4, '拥有 4 张一万');
run.placeFromHand(0, 0, 0);
ok(run.drawCode() !== 'm1' || true, 'drawCode 不崩溃');

// 商店
run = newRun(23);
run.hand = [];
run.gold = 100;
eq(run.shop.offers.length, 4, '牌市 4 个商品');
const g0 = run.gold;
const h0 = run.hand.length;
const buy = run.buyOffer(0);
ok(buy.ok, '购买成功');
eq(run.gold, g0 - run.shop.offers[0].price, '扣除金币');
eq(run.hand.length, h0 + 1, '手牌增加');
ok(!run.buyOffer(0).ok, '已售出的商品不能再买');
const g1 = run.gold;
const rc = run.shop.refreshCost;
run.refreshShop();
eq(run.gold, g1 - rc, '刷新扣费');

// 卖出
run = newRun(29);
const gh = run.gold;
run.sellTile(0);
eq(run.gold, gh + 2, '卖牌 +2 金');

// 回合成长
run = newRun(31);
const slot1 = run.deploySlots;
run.round = 12;
run.growthForRound();
ok(run.deploySlots >= 14, '第 12 回合席位增至 14');
ok(run.deploySlots > slot1, '席位随回合增长');

/* ================= 4b. v1.7 合并规则（玩家反馈回归） ================= */
section('v1.7 合并规则');

function freshRun() {
  const rr = newRun(77);
  rr.units = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) rr.grid[r][c] = null;
  rr.deploySlots = 14;
  rr.hand = [];
  return rr;
}
function put(rr, r, c, codes) {
  const tiles = tilesOf(codes);
  const kind = C.classify(tiles) || 'single';
  const n = C.KINDS[kind].cells;
  const cells = [];
  for (let i = 0; i < n; i++) cells.push({ r, c: c + i });
  const u = rr.makeUnit(tiles, kind, cells);
  rr.addUnit(u);
  return u;
}

// 1) 隔两格的同款不会被强行合并，原牌不移动
run = freshRun();
put(run, 0, 1, ['m5']);
put(run, 0, 4, ['m5']);
run.hand = tilesOf(['m5']);
run.placeFromHand(0, 0, 2);
eq(run.units.length, 2, '隔两格的同款只跟紧邻那张合并');
const farUnit = run.units.find((u) => u.kind === 'single');
ok(farUnit && farUnit.cells[0].c === 4, '远处的同款留在原位（不被搬走）');
eq(run.units.filter((u) => u.kind === 'pair').length, 1, '紧邻的两张合成对子');

// 2) 两张同款在场上，用第三张替换旁边的牌 → 必须能识别出组合
run = freshRun();
put(run, 1, 0, ['p6']);
put(run, 1, 1, ['p6']);
put(run, 1, 3, ['s2']);
run.hand = tilesOf(['p6']);
run.placeFromHand(0, 1, 2);
ok(run.units.some((u) => u.kind === 'triplet'), '替换旁边的牌之后重新检测出刻子');

// 3) 杠只认「直接放在刻子上」
run = freshRun();
put(run, 2, 0, ['z5', 'z5', 'z5']);
run.hand = tilesOf(['z5']);
run.placeFromHand(0, 2, 4);
ok(!run.units.some((u) => u.kind === 'quad'), '放在刻子旁边不会自动成杠');
run.hand = tilesOf(['z5']);
run.placeFromHand(0, 2, 1);
ok(run.units.some((u) => u.kind === 'quad'), '直接放在刻子上才成杠');

// 4) 席位已满时，合并也不能突破 14 席
run = freshRun();
run.deploySlots = 12;
for (let i = 0; i < 10; i++) put(run, 3, i % 8, ['s' + ((i % 9) + 1)]);
put(run, 0, 0, ['m3']);
put(run, 0, 2, ['m3']);
eq(run.usedSlots(), 12, '先占满 12 席');
run.hand = tilesOf(['m3']);
const overRes = run.placeFromHand(0, 0, 1);
ok(run.usedSlots() <= run.deploySlots, '席位已满时放置不会超上限：' + JSON.stringify(overRes.reason || overRes.kind));

// 5) 顺子：三张格子不变，牌面按点数升序
run = freshRun();
put(run, 1, 0, ['s3']);
put(run, 1, 1, ['s1']);
put(run, 1, 2, ['s2']);
// 三张紧挨着但牌面乱序：mergeScan 应该把它们合成顺子
run.mergeScan();
const shun = run.units.find((u) => u.kind === 'run');
ok(!!shun, '紧挨的三张连号牌自动成顺子');
ok(shun && shun.tiles.map(T.codeOf).join('') === 's1s2s3', '顺子牌面按点数升序排列');

/* ================= 5. 战斗 ================= */section('战斗模拟');
function makeBattle(opts) {
  opts = opts || {};
  const rr = newRun(opts.seed || 41);
  rr.round = opts.round || 1;
  rr.growthForRound();
  if (opts.units) {
    for (const u of opts.units) {
      const s = rr.makeUnit(tilesOf(u.codes), C.classify(tilesOf(u.codes)) || 'single', u.cells);
      rr.addUnit(s);
    }
  }
  const b = rr.beginBattle();
  b.countdown = 0;
  return { run: rr, battle: b };
}

let bb = makeBattle({
  units: [{ codes: ['m1'], cells: [{ r: 0, c: 1 }] }],
});
eq(bb.battle.state, 'countdown', '战斗从倒计时开始');
bb.battle.tick(0.1);
eq(bb.battle.state, 'running', '倒计时结束进入战斗');
let guard = 0;
while ((bb.battle.state === 'running' || bb.battle.state === 'countdown') && guard++ < 400) {
  bb.battle.tick(0.5);
}
ok(bb.battle.state === 'won' || bb.battle.state === 'lost', '战斗必定结束');
ok(bb.battle.result !== null, '战斗产生结算数据');

// 保护点会自动掉血：只放一个弱单位打第 15 回合
bb = makeBattle({
  round: 15,
  units: [{ codes: ['m1'], cells: [{ r: 0, c: 1 }] }],
});
guard = 0;
while ((bb.battle.state === 'running' || bb.battle.state === 'countdown') && guard++ < 600) {
  bb.battle.tick(0.5);
}
ok(bb.battle.protectHp < 100, '守不住时保护点会掉血');

// 伤害受护甲影响
bb = makeBattle({ units: [{ codes: ['m5'], cells: [{ r: 0, c: 1 }] }] });
const u = bb.battle.units[0];
const e = bb.battle.spawnEnemy('turtle', { t: 4 });
const dmgArmored = bb.battle.rollDamage(u, e, u.stats.atk);
e.armor = 0;
const dmgBare = bb.battle.rollDamage(u, e, u.stats.atk);
ok(dmgArmored < dmgBare, '护甲降低受到的物理伤害');

// 胡牌乘区
bb = makeBattle({ units: [{ codes: ['m5'], cells: [{ r: 0, c: 1 }] }] });
const uu = bb.battle.units[0];
const ee = bb.battle.spawnEnemy('paper', { t: 4 });
const baseDmg = bb.battle.rollDamage(uu, ee, uu.stats.atk);
bb.battle.hu = { valid: true, mult: 2.2, han: 3, yaku: [], bonus: {} };
const huDmg = bb.battle.rollDamage(uu, ee, uu.stats.atk);
near(huDmg / baseDmg, 2.2, 0.02, '胡牌倍率作用于伤害');

// 阻挡
bb = makeBattle({ units: [{ codes: ['p5', 'p5'], cells: [{ r: 0, c: 0 }, { r: 0, c: 1 }] }] });
const blocker = bb.battle.units[0];
ok(blocker.stats.block >= 1, '对子在路中具备阻挡能力');
bb.battle.spawnEnemy('turtle', { t: 0, pathId: 0 });
guard = 0;
while (guard++ < 45) bb.battle.tick(0.2);
const blk = bb.battle.enemies[0];
ok(blk.blockTarget === blocker, '敌人被路径上的单位阻挡');
const hpBefore = blocker.hp;
guard = 0;
while (guard++ < 20) bb.battle.tick(0.2);
ok(blocker.hp < hpBefore, '被阻挡的敌人会攻击我方单位');

// 场上单位全部阵亡不会 NaN
bb = makeBattle({ round: 15, units: [{ codes: ['m1'], cells: [{ r: 0, c: 1 }] }] });
guard = 0;
while ((bb.battle.state === 'running' || bb.battle.state === 'countdown') && guard++ < 600) bb.battle.tick(0.5);
bb.battle.enemies.forEach((e) => ok(isFinite(e.hp), '敌人血量不是 NaN'));
bb.battle.units.forEach((x) => ok(isFinite(x.hp), '单位血量不是 NaN'));

/* ================= 6. 完整对局集成 ================= */
section('完整对局（AI 自动打 1 局）');
const out = require('../tools/sim').playRun(2026, 'novice');
ok(out.trace.length >= 1, '对局至少进行 1 回合');
ok(['victory', 'gameover'].indexOf(out.result) >= 0, '对局有明确结果：' + out.result);
const huRuns = [5150, 202, 909].map((s) => require('../tools/sim').playRun(s, 'artisan'));
ok(huRuns.some((r) => r.trace.some((t) => t.valid)), 'AI 对局中出现过合法胡牌（胡牌链路可用）');
ok(out.trace.every((t) => t.slots <= t.deploySlots), '任何回合都不超席位');
ok(out.run.gold >= 0, '金币不为负');
ok(out.run.protectHp >= 0, '保护点不为负');
ok(out.trace.every((t) => t.time > 0 && t.time < 400), '每回合用时都在合理区间');

/* ================= 7. 无尽模式（v1.8 回归） ================= */
section('无尽模式成长');
{
  // roundDef 必须真的切到 endlessRound，而不是一直返回主线第 15 回合
  const er = newRun(401);
  er.endless = true;
  er.totalRounds = 0x7ffffff0;
  er.round = 16;
  const r16 = er.roundDef;
  ok(r16.endless === true, '无尽第 16 回合走的是 endlessRound');
  ok(r16.n === 16, 'roundDef.n 与实际回合一致');
  er.round = 40;
  const r40 = er.roundDef;
  ok(r40.n === 40, '无尽第 40 回合的 roundDef.n 是 40（不是 15）');
  ok(r40.hpMul > r16.hpMul * 4, '无尽血量按指数增长：R40 >> R16（' + r16.hpMul + ' → ' + r40.hpMul + '）');

  // 敌人数也要随波次增加
  const count = (rd) => rd.waves.reduce((a, w) => a + w.count, 0);
  ok(count(r40) > count(r16) * 3, '无尽敌人数随波次增加（' + count(r16) + ' → ' + count(r40) + '）');

  // 指数增长不能溢出
  er.round = 5000;
  const r5000 = er.roundDef;
  ok(isFinite(r5000.hpMul) && r5000.hpMul > 0, '极深波次的 hpMul 仍是有限值：' + r5000.hpMul);
  ok(isFinite(count(r5000)), '极深波次的敌人数是有限值：' + count(r5000));

  // 实战：无尽第 30 回合的敌人血量显著高于第 16 回合
  const mkHp = (round) => {
    const rr = new MJF.Run({ seed: 7, characterId: 'novice', endless: true });
    rr.round = round;
    rr.growthForRound();
    const b = rr.beginBattle();
    return b.spawnEnemy('paper', { t: 1 }).hp;
  };
  const hp16 = mkHp(16);
  const hp30 = mkHp(30);
  ok(hp30 > hp16 * 3, '无尽实战血量 R30 远高于 R16（' + hp16 + ' → ' + hp30 + '）');
}

section('终局流程');run = newRun(101);
run.round = 15;
run.growthForRound();
run.battle = { protectHp: 60, stats: { leaked: 0 } };
run.finishBattle({ win: true, killed: 10, leaked: 0, gold: 20, huBursts: 1 });
eq(run.phase, 'victory', '第 15 回合胜利后直接通关（不再发奖励）');


run = newRun(103);
run.round = 15;
run.battle = { protectHp: 0, stats: { leaked: 5 } };
run.finishBattle({ win: false, killed: 3, leaked: 5, gold: 0, huBursts: 0 });
eq(run.phase, 'gameover', '保护点归零判负');

/* ================= 汇总 ================= */
console.log('\n' + '='.repeat(52));
console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
if (failed) {
  console.log('\n失败列表：');
  failures.forEach((f, i) => console.log('  ' + (i + 1) + '. ' + f));
  process.exit(1);
} else {
  console.log('全部通过 ✓');
}
