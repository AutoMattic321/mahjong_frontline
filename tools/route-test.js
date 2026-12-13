// 构筑路线可行性：验证不同的番型路线都能通关
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;

// 构造指定路线的手牌，跑战斗看表现
function testRoute(name, groups) {
  const r = new M.Run({ seed: 42, characterId: 'artisan' });
  r.round = 12;
  r.growthForRound();
  r.deploySlots = 14;

  // 清空并摆牌
  r.units = [];
  for (let a = 0; a < 4; a++) for (let bb = 0; bb < 8; bb++) r.grid[a][bb] = null;
  r.hand = [];

  let row = 0;
  let col = 0;
  for (const g of groups) {
    const tiles = g.map((c) => T.makeByCode(c));
    const kind = C.classify(tiles) || 'single';
    const n = C.KINDS[kind].cells;
    if (col + n > 8) {
      row++;
      col = 0;
    }
    if (row > 3) break;
    const cells = [];
    for (let i = 0; i < n; i++) cells.push({ r: row, c: col + i });
    r.addUnit(r.makeUnit(tiles, kind, cells));
    col += n;
  }

  const y = r.yakuState();
  const totalDps = r.units.reduce((a, u) => a + u.stats.atk * u.stats.aspd, 0);
  const b = r.beginBattle();
  b.countdown = 0;
  let t = 0;
  while ((b.state === 'countdown' || b.state === 'running') && t < 200) {
    b.tick(0.1);
    t += 0.1;
  }
  console.log(
    '  ' + name.padEnd(12),
    (y.valid ? y.han + '番' : '未胡').padEnd(6),
    'DPS ' + Math.round(totalDps).toString().padStart(4),
    '| 杀' + String(b.stats.killed).padStart(3),
    '漏' + String(b.stats.leaked).padStart(2),
    '| ' + (b.state === 'won' ? '胜' : '败'),
    '用时' + Math.round(t) + 's'
  );
  return { name, han: y.han, dps: totalDps, killed: b.stats.killed, leaked: b.stats.leaked, win: b.state === 'won' };
}

console.log('=== R12 不同构筑路线（同一回合、同样 14 席）===');

const routes = [
  ['清一色顺子', [
    ['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['m7', 'm8', 'm9'], ['m2', 'm3', 'm4'], ['m5', 'm5'],
  ]],
  ['混一色刻子', [
    ['m3', 'm3', 'm3'], ['m6', 'm6', 'm6'], ['m9', 'm9', 'm9'], ['m1', 'm2', 'm3'], ['z5', 'z5'],
  ]],
  ['字一色', [
    ['z1', 'z1', 'z1'], ['z2', 'z2', 'z2'], ['z3', 'z3', 'z3'], ['z5', 'z5', 'z5'], ['z6', 'z6'],
  ]],
  ['七对子', [
    ['m1', 'm1'], ['m3', 'm3'], ['m5', 'm5'], ['p2', 'p2'], ['p5', 'p5'], ['s4', 's4'], ['s7', 's7'],
  ]],
  ['对对和', [
    ['m2', 'm2', 'm2'], ['p4', 'p4', 'p4'], ['s6', 's6', 's6'], ['z3', 'z3', 'z3'], ['m9', 'm9'],
  ]],
  ['三色同顺', [
    ['m2', 'm3', 'm4'], ['p2', 'p3', 'p4'], ['s2', 's3', 's4'], ['m7', 'm8', 'm9'], ['p9', 'p9'],
  ]],
  ['一气贯通', [
    ['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['m7', 'm8', 'm9'], ['p1', 'p1', 'p1'], ['s5', 's5'],
  ]],
  ['混合乱牌', [
    ['m1', 'm2', 'm3'], ['p5', 'p6', 'p7'], ['s3', 's3', 's3'], ['m8', 'm8', 'm8'], ['z2', 'z2'],
  ]],
];

const results = routes.map(([name, groups]) => testRoute(name, groups));
console.log('\n=== 汇总 ===');
const wins = results.filter((r) => r.win).length;
console.log('通关路线:', wins + '/' + results.length);
const best = results.slice().sort((a, b) => b.killed - a.killed)[0];
const worst = results.slice().sort((a, b) => a.killed - b.killed)[0];
console.log('最强:', best.name, '杀', best.killed);
console.log('最弱:', worst.name, '杀', worst.killed);
