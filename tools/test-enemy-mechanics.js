/* v1.8 新增敌人机制实测：锁阵卒 / 续命怪 / 刺甲虫 / 牌霸 */
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  ' + JSON.stringify(e) : '')); } };

function mkBattle(round, round_units) {
  const run = new M.Run({ seed: 11, characterId: 'novice' });
  run.round = round || 5;
  run.growthForRound();
  run.units = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) run.grid[r][c] = null;
  for (const u of round_units || []) {
    const tiles = u.codes.map((x) => T.makeByCode(x));
    const kind = C.classify(tiles) || 'single';
    const cells = [];
    for (let i = 0; i < C.KINDS[kind].cells; i++) cells.push({ r: u.r, c: u.c + i });
    run.addUnit(run.makeUnit(tiles, kind, cells));
  }
  const b = run.beginBattle();
  b.countdown = 0;
  b.tick(0.01);
  return b;
}

console.log('=== v1.8 敌人机制实测 ===');

// 1) 锁阵卒：能封印单位
{
  const b = mkBattle(6, [{ codes: ['m5', 'm5', 'm5'], r: 2, c: 2 }]);
  const u = b.units[0];
  const e = b.spawnEnemy('warden', { t: 0 });
  b.spawnQueue = [];
  b.enemies = [e];
  let disabled = false;
  for (let i = 0; i < 1400 && !disabled; i++) {
    b.tick(0.02);
    if (u.disabled > 0) disabled = true;
  }
  ok('锁阵卒能封印我方单位', disabled, { disabled: u.disabled });
  ok('锁阵卒是普通敌人（漏怪扣 1）', e.kind === 'normal' && e.leak === 1, { kind: e.kind, leak: e.leak });
}

// 2) 续命怪：给附近受伤的敌人回血
{
  const b = mkBattle(6, [{ codes: ['m1'], r: 2, c: 0 }]);
  b.spawnQueue = [];
  const healer = b.spawnEnemy('healer', { t: 3.0 });
  const hurt = b.spawnEnemy('paper', { t: 2.9 });
  hurt.jitter = 0;
  healer.jitter = 0;
  hurt.hp = hurt.maxHp * 0.3;
  const before = hurt.hp;
  b.enemies = [healer, hurt];
  for (let i = 0; i < 400; i++) b.tick(0.02);
  ok('续命怪能给附近敌人回血', hurt.hp > before, { before, after: hurt.hp });
}

// 3) 刺甲虫：被阻挡时反伤（伤害倍率提高）
{
  const b = mkBattle(6, [{ codes: ['p5', 'p5'], r: 2, c: 0 }]);
  b.spawnQueue = [];
  const unit = b.units[0];
  const spiker = b.spawnEnemy('spiker', { t: 0.4 });
  const paper = b.spawnEnemy('paper', { t: 0.4 });
  b.enemies = [spiker, paper];
  // 直接测 damageUnit 的 thorns 分支：拦路的是 unit
  spiker.blockTarget = unit;
  const hpA = unit.hp;
  b.damageUnit(unit, 20, spiker);
  const dmgThorns = hpA - unit.hp;
  paper.blockTarget = unit;
  const hpB = unit.hp;
  b.damageUnit(unit, 20, paper);
  const dmgPlain = hpB - unit.hp;
  ok('刺甲虫对拦路单位有反伤加成', dmgThorns > dmgPlain, { dmgThorns, dmgPlain });
}

// 4) 牌霸：会召唤爪牙并套盾
{
  const b = mkBattle(15, [{ codes: ['m9', 'm9', 'm9'], r: 2, c: 2 }]);
  b.spawnQueue = [];
  const tyrant = b.spawnEnemy('tyrant', { t: 2.0 });
  b.enemies = [tyrant];
  const firstShield = tyrant.shield;
  let summoned = false;
  let shielded = false;
  for (let i = 0; i < 1200; i++) {
    b.tick(0.02);
    if (b.enemies.some((e) => e.typeId === 'shieldman')) summoned = true;
    if (tyrant.shield > firstShield + 1) shielded = true;
    if (summoned && shielded) break;
  }
  ok('牌霸能召唤爪牙', summoned);
  ok('牌霸能给自己套盾', shielded, { shield: tyrant.shield });
  ok('牌霸是最终首领（进门判负）', tyrant.finalBoss === true);
}

// 5) 所有新敌人都能正常出场且不掉帧
{
  const b = mkBattle(6, [{ codes: ['m5', 'm5', 'm5'], r: 2, c: 2 }]);
  b.spawnQueue = [];
  let allOk = true;
  for (const id of ['warden', 'healer', 'spiker']) {
    const e = b.spawnEnemy(id, { t: 1 });
    if (!e || !isFinite(e.hp) || e.hp <= 0) allOk = false;
  }
  ok('新敌人血量均为有效数值', allOk);
}

// 6) 地图：三张图都能打完一场
{
  const sim = require('./sim');
  let allOk = true;
  for (const mapId of ['arena', 'cross', 'serpent']) {
    const run = new M.Run({ seed: 88, characterId: 'novice', mapId });
    run.round = 3;
    run.growthForRound();
    run.hand = ['m1', 'm2', 'm3', 'p5', 'p5'].map((c) => T.makeByCode(c));
    run.placeFromHand(0, 2, 0);
    run.placeFromHand(0, 2, 1);
    run.placeFromHand(0, 2, 2);
    const b = sim.simBattle(run, 200);
    if (!b.result) allOk = false;
    if (run.map.id !== mapId) allOk = false;
  }
  ok('三张地图都能正常完成战斗', allOk);
}

// 7) 局外成长：地图与遗物解锁规则
{
  const Save = M.Save;
  Save.reset();
  const s = Save.load();
  ok('初始只解锁第一张地图', Save.unlockedMaps().join(',') === 'arena', Save.unlockedMaps());
  s.bestRound = 8;
  s.wins = 1;
  s.totalKills = 200;
  s.bestHan = 6;
  const fresh = Save.checkUnlocks(s);
  Save.save(s);
  const maps = Save.unlockedMaps();
  ok('解锁第二、三张地图', maps.indexOf('cross') >= 0 && maps.indexOf('serpent') >= 0, maps);
  ok('解锁额外遗物进池', (s.relics || []).length >= 3, s.relics);
  ok('解锁规则被记录', fresh.length >= 4, fresh.map((f) => f.id));
  const avail = M.Content.availableRelics(s.relics);
  ok('已解锁遗物出现在可用池里', avail.indexOf('zhenyan') >= 0, avail.length);
  Save.reset();
}

// 8) 每个带能力的敌人 / 首领都必须有可读的机制说明（v1.8 反馈：机制不可见）
{
  const C = M.Content;
  const missing = [];
  const ids = C.ENEMY_ORDER.concat(['shuffle', 'breaker', 'mirror', 'thirteen', 'tyrant']);
  for (const id of ids) {
    const def = C.ENEMIES[id];
    if (!def) continue;
    const hasAbility = (def.abilities && def.abilities.length) || def.onDeath;
    if (!hasAbility) continue;
    const mech = C.enemyMechanics(id);
    if (!mech.length) { missing.push(id + ':无机制说明'); continue; }
    for (const m of mech) {
      if (!m.what || !m.counter) missing.push(id + ':说明不完整');
    }
  }
  ok('所有带机制的敌人都有「机制 + 应对」说明', missing.length === 0, missing);
}

console.log('\n' + '='.repeat(40));
console.log('通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
