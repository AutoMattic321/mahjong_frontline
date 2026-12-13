/* v1.22 回归：遗物保护点修复、最高番数统计、无尽出怪重做、金币/控制/中毒/吸血。
 * 每条对应玩家这一轮的要求，防止以后被改回去。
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
function makeBattle(opts) {
  return new M.Battle(
    Object.assign(
      {
        map: Content.MAPS.arena,
        round: Object.assign({}, Content.ROUNDS[0], { waves: [] }),
        units: [],
        mods: M.Mods.emptyMods(),
        rng: new M.Rng(7),
        handTiles: [],
        countdown: 0,
      },
      opts
    )
  );
}

/* ---------------- 1. 铁饭镇（保护点 +20） ---------------- */
group('铁饭镇：拿到就该生效');
{
  const run = new M.Run({ seed: 1, difficultyId: 'hard' });
  const before = run.protectMaxHp;
  run.gold = 100;
  run.shop.relicOffer = { id: 'tiefanzhen', price: 11, sold: false };
  const bought = run.buyRelic();
  ok('买到铁饭镇', bought.ok, bought);
  ok('保护点上限 +16（+20 × 严酷 0.8）', run.protectMaxHp === before + 16, { before, after: run.protectMaxHp });
  ok('当前血量同步 +16', run.protectHp === before + 16, run.protectHp);
  // 事件加固的 +10 不能被重算冲掉
  run.protectExtra = 10;
  run.refreshProtectMax();
  ok('事件给的 +10 保留', run.protectMaxHp === before + 26, run.protectMaxHp);
  // 再来一件涨上限的遗物，重算后仍然包含事件加成
  run.shop.relicOffer = { id: 'tiefanzhen', price: 11, sold: false };
  run.relics = run.relics.filter((id) => id !== 'tiefanzhen');
  run.buyRelic();
  ok('重复获取不会叠加', run.protectMaxHp === before + 26, run.protectMaxHp);
}

/* ---------------- 2. 最高番数统计 ---------------- */
group('结算统计：最高番数');
{
  const run = new M.Run({ seed: 3 });
  run.units = [
    unitOf(['m1', 'm2', 'm3']),
    unitOf(['p4', 'p5', 'p6']),
    unitOf(['s7', 's8', 's9']),
    unitOf(['z5', 'z5', 'z5']),
    unitOf(['m9', 'm9']),
  ];
  run.deploySlots = 14;
  const st = run.yakuState();
  ok('牌型成立', st.valid, st.han);
  ok('yakuState 记录了最高番数', run.stats.maxHan === st.han, run.stats.maxHan);
  // 拆掉一组，番数变低，但最高番数不回退
  run.units.pop();
  run.units.push(unitOf(['s1']));
  run.yakuState();
  ok('番数掉了也不回退', run.stats.maxHan === st.han, run.stats.maxHan);
}

/* ---------------- 3. 无尽出怪 ---------------- */
group('无尽出怪：区间随机 / 无硬上限 / 首领变多');
{
  const overOf = (o) => Content.endlessRound(Content.ROUNDS.length + o);
  const mobsOf = (rd) => rd.waves.filter((w) => !w.bossMul);
  for (const o of [10, 40, 80]) {
    const rd = overOf(o);
    const mobs = mobsOf(rd);
    const base = Content.ENDLESS.countBase + o * Content.ENDLESS.countPerWave;
    const inRange = mobs.every((w) => w.count >= Math.floor(base * (1 - Content.ENDLESS.countJitter)) - 1 && w.count <= Math.ceil(base * (1 + Content.ENDLESS.countJitter)) + 1);
    ok('+ ' + o + ' 波：每群数量落在随机区间内', inRange, mobs.map((w) => w.count));
    const counts = new Set(mobs.map((w) => w.count));
    ok('+ ' + o + ' 波：各群数量不是一个固定值', counts.size > 1, [...counts]);
  }
  ok('已删掉单群 40 只的硬上限', Content.ENDLESS.countCap === undefined, Content.ENDLESS.countCap);
  const bossCounts = [20, 40, 60, 100].map((o) => {
    const b = overOf(o).waves.filter((w) => w.bossMul);
    return b.length ? b[0].count : 0;
  });
  ok('高波次首领数量递增', bossCounts.join(',') === '2,3,4,6', bossCounts);
  ok('首领波减少了小怪群', mobsOf(overOf(20)).length < mobsOf(overOf(21)).length, {
    bossWave: mobsOf(overOf(20)).length,
    normalWave: mobsOf(overOf(21)).length,
  });
  ok('同一回合号结果确定（顶栏/战斗/测试一致）', JSON.stringify(overOf(60).waves) === JSON.stringify(overOf(60).waves));
}

/* ---------------- 4. 金币转化遗物 ---------------- */
group('金币出口：增伤 / 攻速 / 控制');
{
  const mods = M.Mods.emptyMods();
  mods.goldAtkPer100 = 0.03;
  const b0 = makeBattle({ units: [unitOf(['m1', 'm2', 'm3'])], mods: M.Mods.emptyMods(), gold: 0 });
  const b5 = makeBattle({ units: [unitOf(['m1', 'm2', 'm3'])], mods, gold: 500 });
  ok('金玉满堂：500 金时攻击提高约 15%', b5.units[0].stats.atk > b0.units[0].stats.atk * 1.12, {
    base: b0.units[0].stats.atk,
    withGold: b5.units[0].stats.atk,
  });
  const modsA = M.Mods.emptyMods();
  modsA.goldAspdPer100 = 0.015;
  const bA = makeBattle({ units: [unitOf(['m1', 'm2', 'm3'])], mods: modsA, gold: 1000 });
  ok('钱通神：1000 金时攻速提高约 15%', bA.units[0].stats.aspd > b0.units[0].stats.aspd * 1.1, {
    base: b0.units[0].stats.aspd,
    withGold: bA.units[0].stats.aspd,
  });
  const modsC = M.Mods.emptyMods();
  modsC.goldCtrlPer100 = 0.01;
  const bC = makeBattle({ units: [unitOf(['m1', 'm2', 'm3'])], mods: modsC, gold: 2000 });
  ok('铜钱阵：2000 金时眩晕概率 +20%', Math.abs(bC.ctrlChance - 0.2) < 1e-9, bC.ctrlChance);
  const bCap = makeBattle({ units: [unitOf(['m1', 'm2', 'm3'])], mods: modsC, gold: 100000 });
  ok('金币给的控制有上限（+30%）', Math.abs(bCap.ctrlChance - 0.3) < 1e-9, bCap.ctrlChance);
}

/* ---------------- 5. 三元：按金币增伤 ---------------- */
group('三元：按金币增伤');
{
  const hand = [
    ['z5', 'z5', 'z5'],
    ['z6', 'z6', 'z6'],
    ['z7', 'z7', 'z7'],
    ['m1', 'm1', 'm1'],
    ['p2', 'p2'],
  ].map(unitOf);
  const st = Y.analyze(hand);
  ok('大三元成立且带金币增伤档', st.yaku.some((y) => y.key === 'dasanyuan') && st.bonus.goldDmgPer100 > 0, st.bonus.goldDmgPer100);
  const dmgAt = (gold) => {
    const b = makeBattle({ units: hand, gold });
    b.state = 'running';
    const e = b.spawnEnemy('paper', { t: 0, pathId: 0 });
    e.hp = 1e9;
    return b.rollDamage(b.units[0], e, 100);
  };
  const d0 = dmgAt(0);
  const d2000 = dmgAt(2000);
  ok('2000 金时伤害翻倍（每 100 金 +5%）', Math.abs(d2000 / d0 - 2) < 0.02, { d0, d2000 });
  const bb = makeBattle({ units: hand, gold: 2000 });
  bb.state = 'running';
  const ee = bb.spawnEnemy('paper', { t: 0, pathId: 0 });
  ee.hp = 1e9;
  const steps = bb.explainDamage(bb.units[0], ee).steps.map((s) => s.label);
  ok('伤害拆解里出现「三元·金币增伤」', steps.indexOf('三元·金币增伤') >= 0, steps);
}

/* ---------------- 6. 控制流 ---------------- */
group('控制流：眩晕概率/时长放大，眩晕期间不能攻击');
{
  const mods = M.Mods.emptyMods();
  mods.stunChance = 0.1;
  mods.ctrlDur = 0.35;
  const trio = unitOf(['m1', 'm1', 'm1']);
  const b = makeBattle({ units: [trio], mods, gold: 0 });
  b.state = 'running';
  const e = b.spawnEnemy('paper', { t: 0, pathId: 0 });
  e.hp = 1e9;
  let stunned = 0;
  for (let i = 0; i < 200; i++) {
    b.applyHit(b.units[0], e, 1, 1);
    if (e.status.stun > 0) stunned++;
    e.status.stun = 0;
  }
  ok('刻子 + 遗物的眩晕概率明显高于 30% 基础值', stunned / 200 > 0.33, stunned / 200);

  // 眩晕期间敌人不攻击挡路的单位
  const u = b.units[0];
  u.hp = u.maxHp;
  e.status.stun = 3;
  e.blockTarget = u;
  u.blocked = [e];
  const hp0 = u.hp;
  for (let i = 0; i < 60; i++) b.tick(1 / 60);
  ok('眩晕期间不会攻击我方单位', Math.abs(u.hp - hp0) < 1e-6, { hp0, hp1: u.hp });
}

/* ---------------- 7. 中毒 / 吸血 ---------------- */
group('中毒与吸血');
{
  const mods = M.Mods.emptyMods();
  mods.poisonHit = 1;
  mods.poisonDps = 0.05;
  mods.poisonDur = 3;
  mods.lifesteal = 0.08;
  const b = makeBattle({ units: [unitOf(['m1', 'm2', 'm3'])], mods });
  b.state = 'running';
  const u = b.units[0];
  u.hp = u.maxHp * 0.5;
  const e = b.spawnEnemy('turtle', { t: 0, pathId: 0 });
  e.hp = 1e9;
  b.applyHit(u, e, 100, 1);
  ok('攻击会给敌人挂中毒', e.status.poison > 0 && e.status.poisonT > 0, e.status);
  ok('吸血回复了自身生命', u.hp > u.maxHp * 0.5, u.hp / u.maxHp);
  const hp0 = e.hp;
  for (let i = 0; i < 60; i++) b.tick(1 / 60);
  ok('中毒每秒扣血（无视护甲）', e.hp < hp0 - 1, { hp0, hp1: e.hp });
}

/* ---------------- 8. 溢出弹射打血量最高的敌人 ---------------- */
group('溢出伤害弹射：优先血最多的');
{
  const b = makeBattle({ units: [unitOf(['m1', 'm2', 'm3'])], gold: 0 });
  b.state = 'running';
  const victim = b.spawnEnemy('rat', { t: 0, pathId: 0 });
  const near = b.spawnEnemy('rat', { t: 1, pathId: 0 });
  const fat = b.spawnEnemy('turtle', { t: 3, pathId: 0 });
  victim.hp = 10;
  near.hp = 200;
  fat.hp = 5000;
  const u = {
    stats: { dmgType: 'phys', atk: 100, pen: 0 },
    onHit: [{ kind: 'overkill', v: 0.6, r: 6 }],
    tiles: [],
    suit: 's',
    kind: 'run',
  };
  b.applyHit(u, victim, 500, 1);
  ok('血量最高的敌人吃到了弹射', fat.hp < 5000, fat.hp);
  ok('更近但血少的敌人没被弹', near.hp === 200, near.hp);
}

/* ---------------- 9. 新内容：敌人 / 遗物 / 事件 ---------------- */
group('新内容');
{
  ok('新敌人 疫鬼 存在', !!Content.ENEMIES.plague, Object.keys(Content.ENEMIES).length);
  ok('新敌人 吸血蝠 存在', !!Content.ENEMIES.vampire);
  ok('新敌人在图鉴顺序里', Content.ENEMY_ORDER.indexOf('plague') >= 0 && Content.ENEMY_ORDER.indexOf('vampire') >= 0);
  ok('新敌人的机制有说明', Content.enemyMechanics('plague').length > 0 && Content.enemyMechanics('vampire').length > 0, [
    Content.enemyMechanics('plague'),
    Content.enemyMechanics('vampire'),
  ]);
  const relicIds = ['jinyumantang', 'qiantongshen', 'tongqianzhen', 'dingshenfu', 'suohunling', 'xueqi2', 'fuguding'];
  ok('新增 7 件遗物', relicIds.every((id) => !!Content.RELICS[id]), relicIds.filter((id) => !Content.RELICS[id]));
  // v1.26：其中一部分移进了局外解锁池，所以「可获得」= 基础池或解锁池
  ok('新遗物都在可获得池里（基础池或解锁池）', relicIds.every((id) => Content.RELIC_ORDER.indexOf(id) >= 0 || Content.RELIC_LOCKED.indexOf(id) >= 0), relicIds.filter((id) => Content.RELIC_ORDER.indexOf(id) < 0 && Content.RELIC_LOCKED.indexOf(id) < 0));
  // 新事件在极端状态下不能抛异常
  const evIds = ['banker', 'alchemy'];
  let evOk = true;
  for (const id of evIds) {
    const ev = M.Events.EVENTS[id];
    if (!ev) { evOk = false; continue; }
    for (const opt of ev.options) {
      const run = new M.Run({ seed: 5 });
      try { opt.apply(run); } catch (err) { evOk = false; console.log('    事件异常', id, err.message); }
      const poor = new M.Run({ seed: 6 });
      poor.gold = 0;
      try { opt.apply(poor); } catch (err) { evOk = false; console.log('    事件异常(没钱)', id, err.message); }
    }
  }
  ok('新事件在有钱/没钱状态下都安全', evOk);
  // 钱庄事件的下回合攻击加成要真的生效
  {
    const run = new M.Run({ seed: 9 });
    run.units = [unitOf(['m1', 'm2', 'm3'])];
    const b0 = run.beginBattle();
    const atk0 = b0.units[0].stats.atk;
    run.windBonus = { atkMul: 1.35 };
    const b1 = run.beginBattle();
    ok('钱庄：下一场全体攻击 ×1.35', Math.abs(b1.units[0].stats.atk / atk0 - 1.35) < 0.01, b1.units[0].stats.atk / atk0);
  }
}

/* ---------------- 汇总 ---------------- */
console.log('\n==================================================');
console.log('通过 ' + pass + ' / ' + (pass + fail) + (fail ? '（失败 ' + fail + '）' : ''));
process.exit(fail ? 1 : 0);
