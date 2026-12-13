const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;

// 复刻「对对和」路线，跑 R15，看漏的是谁
const r = new M.Run({ seed: 42, characterId: 'artisan' });
r.round = 15;
r.growthForRound();
r.deploySlots = 14;
r.units = [];
for (let a = 0; a < 4; a++) for (let bb = 0; bb < 8; bb++) r.grid[a][bb] = null;
r.hand = [];

const groups = [
  ['m2', 'm2', 'm2'],
  ['p4', 'p4', 'p4'],
  ['s6', 's6', 's6'],
  ['z3', 'z3', 'z3'],
  ['m9', 'm9'],
];
let row = 0, col = 0;
for (const g of groups) {
  const tiles = g.map((c) => T.makeByCode(c));
  const kind = C.classify(tiles) || 'single';
  const n = C.KINDS[kind].cells;
  if (col + n > 8) { row++; col = 0; }
  const cells = [];
  for (let i = 0; i < n; i++) cells.push({ r: row, c: col + i });
  r.addUnit(r.makeUnit(tiles, kind, cells));
  col += n;
}

const b = r.beginBattle();
b.countdown = 0;
const leaked = [];
const origLeak = b.leakEnemy.bind(b);
b.leakEnemy = function (e) {
  leaked.push({ type: e.typeId, name: e.name, boss: !!e.boss, leak: e.leak, t: e.t.toFixed(1) });
  return origLeak(e);
};

let t = 0;
while ((b.state === 'countdown' || b.state === 'running') && t < 200) {
  b.tick(0.1);
  t += 0.1;
}
console.log('结果:', b.state);
console.log('用时:', Math.round(t) + 's');
console.log('漏怪:', leaked.length, '只');
leaked.forEach((l) => console.log('  ·', l.name, 'boss=' + l.boss, '扣血=' + l.leak, '进度=' + l.t));
console.log('剩余生命:', b.protectHp);

// 检查 boss 是否被打死
const boss = b.enemies.find((e) => e.boss);
if (boss) console.log('首领血量:', Math.round(boss.hp), '/', boss.maxHp, boss.alive ? '存活' : '已死');
console.log('总伤害:', Math.round(b.stats.damageDealt || 0));
