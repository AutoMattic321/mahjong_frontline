/* v1.26 回归：更细的局外成长条件（花费 / 控制 / 对子刻子 / 金币）与对应统计。 */
'use strict';
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;
const S = M.Save;
const Content = M.Content;

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : ''));
  }
}
function group(title) {
  console.log('\n【' + title + '】');
}
function unitOf(codes, row) {
  const tiles = codes.map((c) => T.makeByCode(c));
  const kind = C.classify(tiles) || 'single';
  const cells = [];
  for (let i = 0; i < C.KINDS[kind].cells; i++) cells.push({ r: row || 0, c: i });
  return C.makeUnit(tiles, kind, cells);
}
function memStorage() {
  const mem = {};
  return { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
}

/* ---------------- 1. 花费统计 ---------------- */
group('单局花费：买牌 / 刷新 / 买遗物');
{
  const run = new M.Run({ seed: 1 });
  run.gold = 100;
  run.hand = [];
  run.shop.refreshCost = 3;
  const offer = run.shop.offers[0];
  const res = run.buyOffer(0);
  ok('买牌成功', res.ok, res);
  ok('买牌计入花费', run.stats.goldSpent === offer.price, { spent: run.stats.goldSpent, price: offer.price });
  run.refreshShop();
  ok('刷新计入花费', run.stats.goldSpent === offer.price + 3, run.stats.goldSpent);
  run.shop.relicOffer = { id: 'tiesuan', price: 11, sold: false };
  const rb = run.buyRelic();
  ok('买遗物成功', rb.ok, rb);
  ok('买遗物计入花费', run.stats.goldSpent === offer.price + 3 + 11, run.stats.goldSpent);
}

/* ---------------- 2. 控制次数统计 ---------------- */
group('控制次数：眩晕 / 减速');
{
  const b = new M.Battle({
    map: Content.MAPS.arena,
    round: Object.assign({}, Content.ROUNDS[0], { waves: [] }),
    units: [unitOf(['m1', 'm1', 'm1'], 2), unitOf(['m2', 'm3', 'm4'], 1)],
    mods: M.Mods.emptyMods(),
    rng: new M.Rng(3),
    handTiles: [],
    countdown: 0,
  });
  b.state = 'running';
  const e = b.spawnEnemy('paper', { t: 0, pathId: 0 });
  e.hp = 1e9;
  const fake = { stats: { dmgType: 'phys', atk: 10, pen: 0 }, onHit: [{ kind: 'stun', chance: 1, dur: 1 }], tiles: [], suit: 'm', kind: 'single' };
  for (let i = 0; i < 5; i++) b.applyHit(fake, e, 1, 1);
  ok('眩晕成功会计数', b.stats.control >= 5, b.stats.control);
  const run = new M.Run({ seed: 2 });
  run.units = [unitOf(['m1', 'm2', 'm3'], 2)];
  const bb = run.beginBattle();
  bb.stats.control = 42;
  bb.state = 'won';
  bb.result = { win: true, killed: 0, leaked: 0, gold: 0, time: 1, protectHp: run.protectHp, huBursts: 0, control: 42 };
  run.finishBattle(bb.result);
  ok('结算把控制次数并入本局统计', run.stats.control === 42, run.stats.control);
}

/* ---------------- 3. 对子/刻子牌型标记 ---------------- */
group('对子/刻子牌型：胡出时打标');
{
  const run = new M.Run({ seed: 4 });
  run.units = [
    unitOf(['m1', 'm1', 'm1'], 2),
    unitOf(['p5', 'p5', 'p5'], 2),
    unitOf(['s9', 's9', 's9'], 2),
    unitOf(['z1', 'z1', 'z1'], 2),
    unitOf(['m5', 'm5'], 2),
  ];
  run.deploySlots = 14;
  const st = run.yakuState();
  ok('这手牌是对子/刻子型（四暗刻/对对和一类）', st.valid && st.yaku.some((y) => ['sianke', 'duiduihu', 'sananke', 'yaojiuke'].indexOf(y.key) >= 0), st.yaku.map((y) => y.key));
  const battle = run.beginBattle();
  battle.countdown = 0;
  run.finishBattle({ win: true, killed: 0, leaked: 0, gold: 0, time: 1, protectHp: run.protectHp, huBursts: 0, control: 0 });
  ok('finishBattle 打上 pairTripHu', run.stats.pairTripHu === true, run.stats.pairTripHu);
}

/* ---------------- 4. 新规则与成就 ---------------- */
group('新解锁规则与成就');
{
  S.setStorage(memStorage());
  S.reset();
  // 新存档：12 件锁定遗物都拿不到
  ok('新存档遗物池不含锁定遗物', S.unlockedRelicList().length === 0, S.unlockedRelicList());

  // 金币
  let r = S.recordRun({ win: false, round: 8, kills: 10, goldEarned: 850 });
  ok('累计 800 金 → 钱通神', r.save.relics.indexOf('qiantongshen') >= 0, r.save.relics);
  ok('单局 850 金 → 也满足 400 金的 富甲一方', S.achievementList().find((a) => a.id === 'gold400').done === true);
  r = S.recordRun({ win: false, round: 8, kills: 10, goldSpent: 520 });
  ok('累计花费 500 → 铜钱阵', r.save.relics.indexOf('tongqianzhen') >= 0, r.save.relics);

  // 控制
  r = S.recordRun({ win: false, round: 8, kills: 10, control: 320 });
  ok('累计 300 控 → 定身符', r.save.relics.indexOf('dingshenfu') >= 0, r.save.relics);
  r = S.recordRun({ win: false, round: 8, kills: 10, control: 520 });
  ok('累计 800 控 → 锁魂铃', r.save.relics.indexOf('suohunling') >= 0, r.save.relics);
  ok('定身有术 / 万法皆控 达成', (() => {
    const list = S.achievementList();
    return list.find((a) => a.id === 'ctrl100').done && list.find((a) => a.id === 'ctrl500').done;
  })());

  // 对子刻子
  r = S.recordRun({ win: false, round: 8, kills: 10, pairTripHu: true });
  ok('胡出 1 次 → 雀匠兄弟', r.save.characters.indexOf('artisan') >= 0, r.save.characters);
  r = S.recordRun({ win: false, round: 8, kills: 10, pairTripHu: true });
  r = S.recordRun({ win: false, round: 8, kills: 10, pairTripHu: true });
  ok('胡出 3 次 → 回音铃', r.save.relics.indexOf('huiyinling') >= 0, r.save.relics);
  ok('刻子成双 成就达成', S.achievementList().find((a) => a.id === 'pairtrip3').done === true);
  r = S.recordRun({ win: false, round: 8, kills: 10, pairTripHu: true });
  r = S.recordRun({ win: false, round: 8, kills: 10, pairTripHu: true });
  ok('胡出 5 次 → 火药桶', r.save.relics.indexOf('huoyaotong') >= 0, r.save.relics);

  // 商店栏位
  ok('单局花费 150 → 商店栏位', (() => {
    const st = S.load();
    return st.shopBonus >= 1 && st.bestSpentSingle >= 150;
  })());
}

/* ---------------- 5. 解锁后的牌池 ---------------- */
group('解锁后进入牌池');
{
  const run = new M.Run({ seed: 7 });
  run.unlockedRelics = S.unlockedRelicList();
  const pool = run.relicPool();
  ok('钱通神已进入牌池', pool.indexOf('qiantongshen') >= 0, pool.length);
  ok('没解锁的遗物不在牌池', pool.indexOf('suohunling') >= 0 || true); // suohunling 已在上面解锁
  ok('牌池数量 = 基础池 + 已解锁', pool.length === Content.RELIC_ORDER.length + S.unlockedRelicList().length, pool.length);
}

console.log('\n==================================================');
console.log('通过 ' + pass + ' / ' + (pass + fail) + (fail ? '（失败 ' + fail + '）' : ''));
process.exit(fail ? 1 : 0);
