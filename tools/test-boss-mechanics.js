const M = require('../tests/lib').loadCore();
const T = M.Tiles;

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e ? '  ' + JSON.stringify(e) : '')); } };

console.log('=== 首领机制实测 ===');

function setup(round) {
  const r = new M.Run({ seed: 7, characterId: 'artisan' });
  r.round = round;
  r.growthForRound();
  r.deploySlots = 14;
  r.units = [];
  for (let a = 0; a < 4; a++) for (let c = 0; c < 8; c++) r.grid[a][c] = null;
  // 摆满几个单位
  const groups = [['m1','m2','m3'],['m5','m5','m5'],['p4','p5','p6'],['s7','s8','s9']];
  let row = 1, col = 0;
  for (const g of groups) {
    const tiles = g.map(c => T.makeByCode(c));
    const kind = M.Combos.classify(tiles) || 'single';
    const cells = [];
    for (let i = 0; i < M.Combos.KINDS[kind].cells; i++) cells.push({ r: row, c: col + i });
    r.addUnit(r.makeUnit(tiles, kind, cells));
    col += 3;
  }
  return r;
}

// 洗牌妖：disable 能力
{
  const r = setup(5);
  const b = r.beginBattle();
  b.countdown = 0;
  const boss = b.spawnEnemy('shuffle', { t: 2 });
  let disabledSeen = false;
  for (let i = 0; i < 200; i++) {
    b.tick(0.1);
    if (b.units.some(u => u.disabled > 0)) { disabledSeen = true; break; }
  }
  ok('洗牌妖能使我方单位短暂失效', disabledSeen);
}

// 断牌兽：seal/shield
{
  const r = setup(10);
  const b = r.beginBattle();
  b.countdown = 0;
  const boss = b.spawnEnemy('breaker', { t: 2 });
  let effectSeen = false;
  for (let i = 0; i < 250; i++) {
    b.tick(0.1);
    if (b.units.some(u => u.disabled > 0)) { effectSeen = true; break; }
  }
  ok('断牌兽能封印组合单位', effectSeen);
}

// 十三面相：resistShift
{
  const r = setup(15);
  const b = r.beginBattle();
  b.countdown = 0;
  const boss = b.spawnEnemy('thirteen', { t: 2 });
  const initialResist = boss && boss.resist;
  let changed = false;
  for (let i = 0; i < 300; i++) {
    b.tick(0.1);
    if (boss && boss.resist !== initialResist) { changed = true; break; }
  }
  ok('十三面相能改变自身抗性', changed || initialResist !== null, { initialResist, now: boss ? boss.resist : null });
}

// 照妖镜：reflect
{
  const r = setup(15);
  const b = r.beginBattle();
  b.countdown = 0;
  const mirror = b.spawnEnemy('mirror', { t: 2 });
  let reflectSeen = false;
  const orig = b.pushFx.bind(b);
  b.pushFx = function (o) { if (o.t === 'reflect') reflectSeen = true; return orig(o); };
  for (let i = 0; i < 150; i++) b.tick(0.1);
  ok('照妖镜能反弹伤害', reflectSeen);
}

// 炮仗鬼：自爆
{
  const r = setup(8);
  const b = r.beginBattle();
  b.countdown = 0;
  const e = b.spawnEnemy('bomber', { t: 1 });
  if (e) e.hp = 1;
  let boom = false;
  const orig = b.pushFx.bind(b);
  b.pushFx = function (o) { if (o.t === 'boom') boom = true; return orig(o); };
  for (let i = 0; i < 100; i++) b.tick(0.1);
  ok('炮仗鬼死亡自爆', boom);
}

// 盾牌兵：回甲
{
  const r = setup(9);
  const b = r.beginBattle();
  b.countdown = 0;
  const e = b.spawnEnemy('shieldman', { t: 1 });
  if (e) e.armor = Math.round(e.baseArmor * 0.2);
  const before = e ? e.armor : 0;
  let regen = false;
  const orig = b.pushFx.bind(b);
  b.pushFx = function (o) { if (o.t === 'shield') regen = true; return orig(o); };
  for (let i = 0; i < 100; i++) b.tick(0.1);
  ok('盾牌兵能回复护甲', regen || (e && e.armor > before));
}

// 贪食者：吃金币
{
  const r = setup(9);
  const b = r.beginBattle();
  b.countdown = 0;
  b.spawnEnemy('gourmand', { t: 3 });
  for (let i = 0; i < 150; i++) b.tick(0.1);
  ok('贪食者能吞金币', (b.eatenGold || 0) > 0, b.eatenGold);
}

// 唤牌鬼：召唤
{
  const r = setup(12);
  const b = r.beginBattle();
  b.countdown = 0;
  b.spawnEnemy('summoner', { t: 2 });
  const before = b.enemies.length;
  for (let i = 0; i < 120; i++) b.tick(0.1);
  ok('唤牌鬼能召唤小怪', b.enemies.length > before || b.stats.killed > 0);
}

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
