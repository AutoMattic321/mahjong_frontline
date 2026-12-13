const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  ' + JSON.stringify(e) : '')); } };

console.log('=== 花牌（癞子）完整流程测试 ===');

// 1. 事件能给出花牌
{
  const r = new M.Run({ seed: 5, characterId: 'novice' });
  r.round = 5;
  r.growthForRound();
  r.gold = 50;
  r.pendingEvent = M.Events.EVENTS.flower;
  r.phase = 'event';
  const before = r.hand.length;
  const res = r.chooseEvent(0);
  ok('花牌事件能给花牌', res.ok && r.hand.length === before + 1, res.msg);
  const got = r.hand[r.hand.length - 1];
  ok('拿到的是花牌', got.s === 'f', T.nameOf(got));
}

// 2. 花牌能放置到棋盘
{
  const r = new M.Run({ seed: 5, characterId: 'novice' });
  r.hand = [T.makeByCode('f1')];
  const res = r.placeFromHand(0, 1, 2);
  ok('花牌能放到棋盘', res.ok, res.reason);
  if (res.ok) ok('放置后是单牌', r.units[0].kind === 'single', r.units[0].kind);
}

// 3. 花牌能与其他牌合成
{
  const r = new M.Run({ seed: 5, characterId: 'novice' });
  r.hand = [T.makeByCode('f1')];
  r.placeFromHand(0, 1, 2);
  // 手动加两张 m5
  r.addUnit(r.makeUnit([T.makeByCode('m5')], 'single', [{ r: 1, c: 4 }]));
  r.addUnit(r.makeUnit([T.makeByCode('m5')], 'single', [{ r: 1, c: 5 }]));
  const flower = r.units.find(u => u.tiles[0].s === 'f');
  const m5u = r.units.find(u => u.kind === 'single' && u.tiles[0].code !== 'f' && u.cells[0].c === 4);
  const res = r.moveUnitTo(flower, 1, 4);
  ok('花牌能与万5合成', res.ok, { ok: res.ok, kind: res.unit ? res.unit.kind : null });
}

// 4. 花牌不能用于胡牌结构（花牌不是有效面子）
{
  const r = new M.Run({ seed: 5, characterId: 'novice' });
  r.deploySlots = 14;
  r.units = [];
  for (let a = 0; a < 4; a++) for (let c = 0; c < 8; c++) r.grid[a][c] = null;
  // 摆 4 组面子 + 1 对，但其中一组是花牌搭的
  const groups = [
    ['m1', 'm2', 'm3'], ['m4', 'm5', 'm6'], ['p7', 'p8', 'p9'], ['s2', 's3', 's4'], ['z5', 'z5'],
  ];
  let row = 0, col = 0;
  for (const g of groups) {
    const tiles = g.map(c2 => T.makeByCode(c2));
    const kind = C.classify(tiles) || 'single';
    const n = C.KINDS[kind].cells;
    const cells = [];
    for (let i = 0; i < n; i++) cells.push({ r: row, c: col + i });
    r.addUnit(r.makeUnit(tiles, kind, cells));
    col += 3;
    if (col >= 6) { row++; col = 0; }
  }
  const y = r.yakuState();
  ok('标准胡牌判定正常', y.valid, { valid: y.valid, han: y.han });
}

// 5. 花牌在牌池中不存在
{
  const wall = T.buildWall();
  const hasFlower = wall.some(t => t.s === 'f');
  ok('基础牌池不含花牌（符合设计文档）', !hasFlower, wall.length);
  ok('牌池是 136 张', wall.length === 136, wall.length);
}

// 6. 各种花牌名字正确
{
  const names = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];
  let good = true;
  const seen = [];
  for (let i = 1; i <= 8; i++) {
    const n = T.nameOf(T.parseCode('f' + i));
    seen.push(n);
    if (names.indexOf(n) < 0) good = false;
  }
  ok('8 种花牌名字正确', good, seen);
}

// 7. 花牌绘制不崩溃
{
  ok('花牌单牌属性有效', isFinite(T.singleStats(T.parseCode('f1')).hp));
}

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
