/* v1.23 回归：番型机制（弹射/爆炸/毒/吸血/减速）、通用遗物、血月与永控判定、场上换位
 * 玩家这一轮的要求逐条固化，防止以后被改回去。
 */
'use strict';
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;
const Y = M.Yaku;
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
function unitOf(codes) {
  const tiles = codes.map((c) => T.makeByCode(c));
  const kind = C.classify(tiles) || 'single';
  const cells = [];
  for (let i = 0; i < C.KINDS[kind].cells; i++) cells.push({ r: i, c: 0 });
  return C.makeUnit(tiles, kind, cells);
}
function analyze(list) {
  return Y.analyze(list.map(unitOf));
}
function makeBattle(opts) {
  return new M.Battle(
    Object.assign(
      {
        map: Content.MAPS.arena,
        round: Object.assign({}, Content.ROUNDS[0], { waves: [] }),
        units: [],
        mods: M.Mods.emptyMods(),
        rng: new M.Rng(11),
        handTiles: [],
        countdown: 0,
      },
      opts
    )
  );
}

/* ---------------- 1. 番型机制 ---------------- */
group('番型自带机制（不再只有增伤/攻速）');
{
  // 一般高 → 弹射
  const a1 = analyze([['m1', 'm2', 'm3'], ['m1', 'm2', 'm3'], ['p4', 'p5', 'p6'], ['s7', 's8', 's9'], ['z5', 'z5']]);
  ok('一般高给弹射', a1.bonus.bounceChance > 0, a1.bonus.bounceChance);
  // 断幺九 → 减速
  const a2 = analyze([['m2', 'm3', 'm4'], ['p5', 'p6', 'p7'], ['s3', 's4', 's5'], ['m5', 'm6', 'm7'], ['p2', 'p2']]);
  ok('断幺九给减速', a2.bonus.slowChance > 0 && a2.bonus.slowV > 0, [a2.bonus.slowChance, a2.bonus.slowV]);
  // 混老头 → 中毒
  const a3 = analyze([['m1', 'm1', 'm1'], ['p9', 'p9', 'p9'], ['s1', 's1', 's1'], ['z1', 'z1', 'z1'], ['m9', 'm9']]);
  ok('混老头给中毒', a3.bonus.poisonChance > 0 && a3.bonus.poisonDps > 0, [a3.bonus.poisonChance, a3.bonus.poisonDps]);
  // 三暗刻 → 吸血
  const a4 = analyze([['m1', 'm1', 'm1'], ['p5', 'p5', 'p5'], ['s9', 's9', 's9'], ['m2', 'm3', 'm4'], ['z1', 'z1']]);
  ok('三暗刻给吸血', a4.bonus.lifesteal > 0, a4.bonus.lifesteal);
  // 老少副 → 爆炸
  const a5 = analyze([['m1', 'm2', 'm3'], ['m7', 'm8', 'm9'], ['p2', 'p3', 'p4'], ['s5', 's6', 's7'], ['m5', 'm5']]);
  ok('老少副给爆炸', a5.bonus.explodeChance > 0, a5.bonus.explodeChance);
}

/* ---------------- 2. 机制在战斗里真的生效 ---------------- */
group('番型机制的战斗表现');
{
  // 弹射：手牌成 一般高，命中后跳到旁边的敌人
  const units = [unitOf(['m1', 'm2', 'm3']), unitOf(['m1', 'm2', 'm3']), unitOf(['p4', 'p5', 'p6']), unitOf(['s7', 's8', 's9']), unitOf(['z5', 'z5'])];
  const b = makeBattle({ units });
  b.state = 'running';
  const e1 = b.spawnEnemy('paper', { t: 0, pathId: 0 });
  const e2 = b.spawnEnemy('paper', { t: 0.4, pathId: 0 });
  e1.hp = 1e9;
  e2.hp = 1e9;
  const u = { stats: { dmgType: 'phys', atk: 100, pen: 0 }, onHit: [], tiles: [], suit: 'm', kind: 'single' };
  // 直接调 applyHit 会用到 hu.bonus（战斗里已经算好）
  let bounced = 0;
  for (let i = 0; i < 80; i++) {
    const before = e2.hp;
    b.applyHit(u, e1, 10, 1);
    if (e2.hp < before) bounced++;
    e1.hp = 1e9;
    e2.hp = 1e9;
  }
  ok('弹射会打到旁边的敌人', bounced > 0, bounced);
  // 中毒：吃遗物/番型概率 → 敌人挂毒
  const b2 = makeBattle({ units: [unitOf(['m1', 'm2', 'm3'])] });
  b2.state = 'running';
  const mods = M.Mods.emptyMods();
  mods.poisonHit = 1;
  mods.poisonDps = 0.05;
  b2.mods = mods;
  const e3 = b2.spawnEnemy('turtle', { t: 0, pathId: 0 });
  e3.hp = 1e9;
  b2.applyHit(u, e3, 10, 1);
  ok('中毒会挂到敌人身上', e3.status.poison > 0, e3.status.poison);
  // 吸血：我方回血
  const b3 = makeBattle({
    units: [unitOf(['m1', 'm1', 'm1']), unitOf(['p5', 'p5', 'p5']), unitOf(['s9', 's9', 's9']), unitOf(['m2', 'm3', 'm4']), unitOf(['z1', 'z1'])],
  });
  b3.state = 'running';
  const hpBefore = b3.units[0].hp;
  b3.units[0].hp = hpBefore * 0.5;
  const e4 = b3.spawnEnemy('paper', { t: 0, pathId: 0 });
  e4.hp = 1e9;
  b3.applyHit(b3.units[0], e4, 100, 1);
  ok('吸血让攻击者回血', b3.units[0].hp > hpBefore * 0.5, b3.units[0].hp / hpBefore);
}

/* ---------------- 3. 通用遗物 ---------------- */
group('通用遗物：万应符');
{
  const run = new M.Run({ seed: 21 });
  ok('普通池里没有它', Content.RELIC_ORDER.indexOf(Content.UNIVERSAL_RELIC) < 0);
  ok('其他遗物没拿完时不会出现', run.relicChoices().indexOf(Content.UNIVERSAL_RELIC) < 0);
  // 把池子里的遗物全拿到（直接 push，然后重算一次上限）
  for (const id of run.relicPool()) run.relics.push(id);
  run.refreshProtectMax();
  const choices = run.relicChoices();
  ok('其他遗物全到手后只给通用遗物', choices.length === 1 && choices[0] === Content.UNIVERSAL_RELIC, choices);
  const before = run.protectMaxHp;
  const atkBefore = run.relicModsObj().globalAtk;
  run.addRelic(Content.UNIVERSAL_RELIC);
  ok('保护点上限 +1', run.protectMaxHp === before + 1, [before, run.protectMaxHp]);
  ok('全体攻击 +1%', Math.abs(run.relicModsObj().globalAtk - atkBefore - 0.01) < 1e-9, [atkBefore, run.relicModsObj().globalAtk]);
  run.addRelic(Content.UNIVERSAL_RELIC);
  ok('可以重复获得（+2 上限 / +2% 攻击）', run.protectMaxHp === before + 2 && Math.abs(run.relicModsObj().globalAtk - atkBefore - 0.02) < 1e-9, {
    max: run.protectMaxHp,
    atk: run.relicModsObj().globalAtk,
  });
}

/* ---------------- 4. 血月与永控判定 ---------------- */
group('血月重做：永控判定 / 免控');
{
  // 永控：怪出完后 2 分钟没漏怪、没掉血 → 清场不扣血
  const run = new M.Run({ seed: 31 });
  run.units = [unitOf(['m1', 'm1', 'm1'])];
  run.deploySlots = 14;
  const b = run.beginBattle();
  b.countdown = 0;
  b.state = 'running';
  // 直接改波次：一只血极厚的怪
  b.spawnQueue = [{ at: 0.1, type: 'paper', bossMul: 1 }];
  b.totalToSpawn = 1;
  b.cfg.hpMul = 1e6;
  let steps = 0;
  while (steps < 60 * 200 && b.state === 'running') {
    for (const e of b.enemies) {
      e.hp = 1e9;
      e.status.stun = 2; // 模拟永控
    }
    b.tick(1 / 60);
    steps++;
  }
  ok('两分钟无漏怪无掉血 → 判定永控', b.state === 'won' && b.stallCleared === true, { state: b.state, cleared: b.stallCleared });
  ok('永控判定不扣保护点', b.protectHp === b.protectMaxHp, [b.protectHp, b.protectMaxHp]);

  // 血月：怪出完后我方掉血 → 进血月，敌人免控免减速
  const run2 = new M.Run({ seed: 32 });
  run2.units = [unitOf(['m1', 'm1', 'm1'])];
  run2.deploySlots = 14;
  const b2 = run2.beginBattle();
  b2.countdown = 0;
  b2.state = 'running';
  b2.spawnQueue = [{ at: 0.1, type: 'paper', bossMul: 1 }];
  b2.totalToSpawn = 1;
  b2.cfg.hpMul = 1e6;
  let t2 = 0;
  while (t2 < 600 && !b2.bloodMoon) {
    b2.tick(1 / 60);
    t2++;
    // 第 2 秒起让怪能打到单位
    if (t2 > 120) {
      for (const e of b2.enemies) e.status.stun = 0;
    }
    // 单位挡路：直接把敌人绑到单位上
    if (t2 > 130 && b2.enemies.length) {
      const e = b2.enemies[0];
      const u = b2.units[0];
      e.blockTarget = u;
      u.blocked = [e];
      e.atkCd = 0;
    }
  }
  ok('掉血后进入血月', b2.bloodMoon === true, { bloodMoon: b2.bloodMoon, steps: t2 });
  if (b2.bloodMoon) {
    const e = b2.spawnEnemy('paper', { t: 0, pathId: 0 });
    e.hp = 1e9;
    const fake = { stats: { dmgType: 'phys', atk: 10, pen: 0 }, onHit: [{ kind: 'stun', chance: 1, dur: 3 }], tiles: [], suit: 'm', kind: 'single' };
    b2.applyHit(fake, e, 5, 1);
    ok('血月期间敌人免控', e.status.stun === 0, e.status.stun);
    ok('血月期间免减速', e.status.slowT === 0, e.status.slowT);
  }
}

/* ---------------- 5. 场上单牌拖动 = 换位 ---------------- */
group('场上两张单牌拖动 → 换位（不替换下场）');
{
  const run = new M.Run({ seed: 41 });
  run.hand = [T.makeByCode('m1'), T.makeByCode('m2')];
  run.placeFromHand(0, 2, 1);
  run.placeFromHand(0, 2, 3);
  const a = run.units.find((u) => u.cells[0].r === 2 && u.cells[0].c === 1);
  const b = run.units.find((u) => u.cells[0].r === 2 && u.cells[0].c === 3);
  const handBefore = run.hand.length;
  const res = run.moveUnitTo(a, 2, 3);
  ok('拖动成功且是换位', res.ok && res.swapped === true, res);
  ok('没有牌被换回手牌', run.hand.length === handBefore && !res.replaced, { hand: run.hand.length, replaced: res.replaced });
  const aAfter = run.units.find((u) => u.tiles && T.codeOf(u.tiles[0]) === T.codeOf(a.tiles[0]));
  const bAfter = run.units.find((u) => u.tiles && T.codeOf(u.tiles[0]) === T.codeOf(b.tiles[0]));
  ok('两张牌交换了格子', aAfter.cells[0].c === 3 && bAfter.cells[0].c === 1, [aAfter.cells, bAfter.cells]);
}

/* ---------------- 汇总 ---------------- */
console.log('\n==================================================');
console.log('通过 ' + pass + ' / ' + (pass + fail) + (fail ? '（失败 ' + fail + '）' : ''));
process.exit(fail ? 1 : 0);
