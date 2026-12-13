/* v1.24 回归：大数字缩写、遗物重复计数、万应符自动获得、敌人并发上限与出怪数量。
 * 玩家这一轮：k/m/b 显示、万应符堆积显示个数、只剩万应符直接获得、无尽后期数量爆炸导致卡顿。
 */
'use strict';
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;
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

/* ---------------- 1. 大数字缩写 ---------------- */
group('大数字：k / m / b');
{
  // UI 是渲染层模块，Node 里直接加载
  require('../src/render/ui.js');
  const fmt = globalThis.MJF.UI.num;
  ok('999 原样', fmt(999) === '999', fmt(999));
  ok('1234 → 1.2k', fmt(1234) === '1.2k', fmt(1234));
  ok('12987 → 13.0k', fmt(12987) === '13.0k', fmt(12987));
  ok('60274 → 60.3k', fmt(60274) === '60.3k', fmt(60274));
  ok('1234567 → 1.2m', fmt(1234567) === '1.2m', fmt(1234567));
  ok('93422926294 → 93.4b', fmt(93422926294) === '93.4b', fmt(93422926294));
  ok('999999 进位到 m', fmt(999999) === '1.0m', fmt(999999));
  ok('负数保留符号', fmt(-12345) === '-12.3k', fmt(-12345));
}

/* ---------------- 2. 敌人并发上限 ---------------- */
group('敌人并发上限（防卡顿）');
{
  const rd = Object.assign({}, Content.ROUNDS[0], {
    waves: [{ type: 'paper', count: 400, gap: 0.01 }],
  });
  const b = new M.Battle({
    map: Content.MAPS.arena,
    round: rd,
    units: [unitOf(['m1', 'm1', 'm1'], 2)],
    mods: M.Mods.emptyMods(),
    rng: new M.Rng(1),
    handTiles: [],
    countdown: 0,
    hpMul: 1e6,
  });
  b.state = 'running';
  let maxAlive = 0;
  for (let i = 0; i < 60 * 30; i++) {
    b.tick(1 / 60);
    if (b.enemies.length > maxAlive) maxAlive = b.enemies.length;
  }
  ok('场上敌人数不超过上限（300）', maxAlive <= 300, maxAlive);
  ok('出兵超过了上限却仍然在排队', b.spawnQueue.length === 400, b.spawnQueue.length);
}

/* ---------------- 3. 召唤类也吃上限 ---------------- */
group('召唤类敌人不再无限叠加');
{
  const rd = Object.assign({}, Content.ROUNDS[0], { waves: [] });
  const b = new M.Battle({
    map: Content.MAPS.arena,
    round: rd,
    units: [unitOf(['m1', 'm1', 'm1'], 2)],
    mods: M.Mods.emptyMods(),
    rng: new M.Rng(2),
    handTiles: [],
    countdown: 0,
    hpMul: 1e6,
  });
  b.state = 'running';
  // 强行塞满召唤者：每个每 6.5 秒召一只
  for (let i = 0; i < 60; i++) {
    const e = b.spawnEnemy('summoner', { t: 0, pathId: 0 });
    if (e) e.hp = 1e9;
  }
  let maxAlive = 0;
  for (let i = 0; i < 60 * 60; i++) {
    for (const e of b.enemies) e.hp = 1e9;
    b.tick(1 / 60);
    if (b.enemies.length > maxAlive) maxAlive = b.enemies.length;
  }
  ok('召唤不会把场上堆爆（≤300）', maxAlive <= 300, maxAlive);
}

/* ---------------- 3b. 场满卡住出兵时不会死锁 ---------------- */
group('场满 + 打不动 → 永控判定仍然生效');
{
  const rd = Object.assign({}, Content.ROUNDS[0], {
    waves: [{ type: 'paper', count: 500, gap: 0.01 }],
  });
  const b = new M.Battle({
    map: Content.MAPS.arena,
    round: rd,
    units: [unitOf(['m1', 'm1', 'm1'], 2)],
    mods: M.Mods.emptyMods(),
    rng: new M.Rng(3),
    handTiles: [],
    countdown: 0,
    hpMul: 1e6,
  });
  b.state = 'running';
  let steps = 0;
  while (steps < 60 * 300 && b.state === 'running') {
    for (const e of b.enemies) {
      e.hp = 1e9;
      e.status.stun = 3;
    }
    b.tick(1 / 60);
    steps++;
  }
  ok('不会永远打不完（有终局）', b.state === 'won' || b.state === 'lost', b.state);
  ok('被场满卡住的剩余出兵也被清掉了', b.stallCleared === true && b.spawnIdx >= b.spawnQueue.length, {
    cleared: b.stallCleared,
    idx: b.spawnIdx,
    len: b.spawnQueue.length,
  });
}

/* ---------------- 4. 只剩万应符时直接获得 ---------------- */
group('万应符自动获得');
{
  const run = new M.Run({ seed: 51, characterId: 'novice' });
  // 清空池子：把所有可获得的遗物都拿掉
  for (const id of run.relicPool()) run.relics.push(id);
  run.refreshProtectMax();
  run.round = 9; // 精英回合，必给遗物
  run.roundDef && null;
  run.reward = null;
  run.roundGold = 0;
  run.buildReward();
  ok('奖励里不给遗物选项', run.reward.relics.length === 0, run.reward.relics);
  ok('reward.autoRelic = 1', run.reward.autoRelic === 1, run.reward.autoRelic);
  ok('遗物确实到手了', run.relics[run.relics.length - 1] === Content.UNIVERSAL_RELIC, run.relics.slice(-1));
}

/* ---------------- 5. 无尽出怪规模收敛 ---------------- */
group('无尽出怪：群数与数量收敛');
{
  const overOf = (o) => Content.endlessRound(Content.ROUNDS.length + o);
  for (const o of [20, 58, 80, 120]) {
    const rd = overOf(o);
    const mobs = rd.waves.filter((w) => !w.bossMul);
    ok('+ ' + o + ' 波：小怪群 ≤ 6', mobs.length <= 6, mobs.length);
    const total = rd.waves.reduce((a, w) => a + w.count, 0);
    ok('+ ' + o + ' 波：总出兵 ≤ 400', total <= 400, total);
  }
}

/* ---------------- 汇总 ---------------- */
console.log('\n==================================================');
console.log('通过 ' + pass + ' / ' + (pass + fail) + (fail ? '（失败 ' + fail + '）' : ''));
process.exit(fail ? 1 : 0);
