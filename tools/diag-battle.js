const M = require('../tests/lib').loadCore();
const T = M.Tiles;

const r = new M.Run({ seed: 5, characterId: 'artisan' });
r.round = 12;
r.growthForRound();
r.deploySlots = 14;

// 按顺序摆几个单位
const spec = [
  { tiles: ['m1', 'm2', 'm3'], r: 0, c: 0 },
  { tiles: ['p5', 'p5', 'p5', 'p5'], r: 1, c: 0 },
  { tiles: ['s7', 's8', 's9'], r: 2, c: 0 },
  { tiles: ['z5', 'z5'], r: 3, c: 2 },
];
r.hand = [];
for (const it of spec) for (const code of it.tiles) r.hand.push(T.makeByCode(code));
let hi = 0;
for (const it of spec) {
  for (let i = 0; i < it.tiles.length; i++) {
    r.placeFromHand(hi, it.r, it.c + i);
  }
}

console.log('=== 单位属性 ===');
for (const u of r.units) {
  console.log(
    u.name.padEnd(12),
    'r' + u.cells[0].r + 'c' + u.cells[0].c,
    'range', u.stats.range.toFixed(2),
    'atk', u.stats.atk.toFixed(0),
    'aspd', u.stats.aspd.toFixed(2),
    'onPath', u.onPath,
    'targets', u.stats.targets
  );
}

const b = r.beginBattle();
b.countdown = 0;
b.tick(0.1);
console.log('\n=== 敌人路径 ===');
console.log('路径数:', b.pts.length);
b.pts.forEach((p, i) => console.log('  路径' + i + ':', p.map((c) => '(' + c.r + ',' + c.c + ')').join('→')));

// 跑 20 秒，观察是否能打到
let shot = 0;
const orig = b.pushFx.bind(b);
b.pushFx = function (o) {
  if (o.t === 'dmg') shot++;
  return orig(o);
};
let t = 0;
while ((b.state === 'countdown' || b.state === 'running') && t < 20) {
  b.tick(0.1);
  t += 0.1;
}
console.log('\n20 秒后：');
console.log('  伤害事件:', shot);
console.log('  击杀:', b.stats.killed, '漏怪:', b.stats.leaked);
console.log('  剩余敌人:', b.enemies.filter((e) => e.alive).length);
console.log('  敌人位置:', b.enemies.filter((e) => e.alive).slice(0, 3).map((e) => {
  const p = b.posOf(e);
  return e.typeId + '@(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ')';
}).join(' '));
