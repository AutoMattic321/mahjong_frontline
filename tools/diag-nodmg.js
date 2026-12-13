const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;

const r = new M.Run({ seed: 42, characterId: 'artisan' });
r.round = 15;
r.growthForRound();
r.deploySlots = 14;
r.units = [];
for (let a = 0; a < 4; a++) for (let bb = 0; bb < 8; bb++) r.grid[a][bb] = null;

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

console.log('=== 布阵位置 ===');
for (const u of r.units) {
  console.log('  ', u.name.padEnd(12), 'r' + u.cells[0].r + 'c' + u.cells[0].c, 'range', u.stats.range.toFixed(1), 'atk', u.stats.atk.toFixed(0));
}

const b = r.beginBattle();
b.countdown = 0;
b.tick(0.1);

console.log('\n=== 敌人路径 ===');
b.pts.forEach((p, i) => console.log('  路径' + i + ':', p.map((c) => '(' + c.r + ',' + c.c + ')').join('→')));

console.log('\n=== 单位攻击范围检查 ===');
for (const u of b.units) {
  console.log('  ', u.name.padEnd(12), 'cx=' + u.cx.toFixed(1), 'cy=' + u.cy.toFixed(1), 'range=' + u.stats.range.toFixed(1));
}

// 跑一会看攻击
let attacks = 0;
const origAtk = b.unitAttack ? b.unitAttack.bind(b) : null;
let dmgFx = 0;
const origPush = b.pushFx.bind(b);
b.pushFx = function (o) { if (o.t === 'dmg') dmgFx++; return origPush(o); };

for (let i = 0; i < 100; i++) {
  b.tick(0.1);
  if (b.state !== 'running') break;
}
console.log('\n10 秒后: 伤害特效', dmgFx, '| 击杀', b.stats.killed, '| 敌人位置:');
b.enemies.filter((e) => e.alive).slice(0, 5).forEach((e) => {
  const p = b.posOf(e);
  console.log('   ', e.name, '(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ')');
});
