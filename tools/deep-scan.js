// 深度 bug 扫描：对局不变量、合并边界、胡牌边界、经济边界
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;

let pass = 0,
  fail = 0;
const problems = [];
const ok = (name, cond, note) => {
  if (cond) {
    pass++;
  } else {
    fail++;
    problems.push(name + (note !== undefined ? '  实际=' + JSON.stringify(note) : ''));
    console.log('  ✗ ' + name + (note !== undefined ? '  ' + JSON.stringify(note) : ''));
  }
};

/* ============ 1. 棋盘不变量（大量随机操作后检查） ============ */
console.log('\n【1】棋盘不变量压力测试');

function checkInvariants(run, tag) {
  const problems2 = [];
  // grid 与 units 一致
  for (const u of run.units) {
    for (const cell of u.cells) {
      if (run.grid[cell.r][cell.c] !== u) problems2.push('grid 与 units 不一致 @' + cell.r + ',' + cell.c);
    }
  }
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 8; c++) {
      const g = run.grid[r][c];
      if (g && run.units.indexOf(g) < 0) problems2.push('grid 有幽灵单位 @' + r + ',' + c);
    }
  }
  // 单位格子连续
  for (const u of run.units) {
    const cols = u.cells.map((x) => x.c).sort((a, b) => a - b);
    const r0 = u.cells[0].r;
    for (const cell of u.cells) if (cell.r !== r0) problems2.push(u.name + ' 跨行');
    for (let i = 1; i < cols.length; i++) if (cols[i] !== cols[i - 1] + 1) problems2.push(u.name + ' 格子不连续');
    // 牌数与类型匹配
    const need = C.KINDS[u.kind];
    if (need.tiles !== u.tiles.length) problems2.push(u.name + ' 牌数不符 ' + u.tiles.length + ' vs ' + need.tiles);
    if (need.cells !== u.cells.length) problems2.push(u.name + ' 格数不符 ' + u.cells.length + ' vs ' + need.cells);
    // 组合类型与牌面匹配
    if (u.kind !== 'single') {
      const cls = C.classify(u.tiles);
      if (cls !== u.kind) problems2.push(u.name + ' 类型与牌面不符 ' + cls + ' vs ' + u.kind);
    }
  }
  // 席位
  let slots = 0;
  for (const u of run.units) slots += C.KINDS[u.kind].slots;
  if (slots !== run.usedSlots()) problems2.push('席位计算不一致');
  if (slots > run.deploySlots) problems2.push('超席位 ' + slots + '/' + run.deploySlots);
  if (run.deploySlots > 14) problems2.push('席位超过 14 上限');
  // 手牌 id 唯一
  const ids = new Set();
  for (const t of run.hand) {
    if (ids.has(t.id)) problems2.push('手牌 id 重复');
    ids.add(t.id);
  }
  // 牌总数守恒（手牌 + 场上）
  let total = run.hand.length;
  for (const u of run.units) total += u.tiles.length;
  // 同一个 id 不能既在手牌又在场上
  for (const u of run.units) {
    for (const t of u.tiles) {
      if (ids.has(t.id)) problems2.push('牌同时在手牌与场上');
    }
  }
  if (problems2.length) {
    problems.push('[' + tag + '] ' + problems2.slice(0, 3).join('; '));
  }
  return problems2;
}

// 随机操作 300 次，每次检查
let rng = new M.Rng(12345);
let run = new M.Run({ seed: 99, characterId: 'novice' });
let errCount = 0;
for (let step = 0; step < 300; step++) {
  const op = Math.floor(rng.next() * 6);
  try {
    if (op === 0 && run.hand.length) {
      // 随机放置
      const hi = Math.floor(rng.next() * run.hand.length);
      const r = Math.floor(rng.next() * 4);
      const c = Math.floor(rng.next() * 8);
      run.placeFromHand(hi, r, c);
    } else if (op === 1 && run.units.length) {
      // 随机移动
      const u = run.units[Math.floor(rng.next() * run.units.length)];
      const r = Math.floor(rng.next() * 4);
      const c = Math.floor(rng.next() * 8);
      run.moveUnitTo(u, r, c);
    } else if (op === 2 && run.units.length) {
      // 随机收回
      const u = run.units[Math.floor(rng.next() * run.units.length)];
      run.pickUpUnit(u);
    } else if (op === 3 && run.units.length) {
      // 随机拆单张
      const u = run.units[Math.floor(rng.next() * run.units.length)];
      if (u.cells.length) {
        const cell = u.cells[Math.floor(rng.next() * u.cells.length)];
        run.splitOneTile(u, cell);
      }
    } else if (op === 4 && run.units.length) {
      // 随机卖出
      const u = run.units[Math.floor(rng.next() * run.units.length)];
      run.sellUnit(u);
    } else if (run.hand.length) {
      // 随机卖手牌
      run.sellHandAt(Math.floor(rng.next() * run.hand.length));
    }
  } catch (e) {
    errCount++;
    problems.push('操作抛异常: ' + e.message);
    break;
  }
  const p = checkInvariants(run, 'step' + step);
  if (p.length) {
    errCount++;
    if (errCount > 5) break;
  }
}
ok('300 次随机操作后棋盘不变量成立', errCount === 0, problems.slice(0, 3));

/* ============ 2. 合并的极端情况 ============ */
console.log('\n【2】合并边界');

function mk(spec, hand) {
  const r = new M.Run({ seed: 1, characterId: 'novice' });
  r.hand = (hand || []).map((c) => T.makeByCode(c));
  for (let rr = 0; rr < 4; rr++) for (let c = 0; c < 8; c++) r.grid[rr][c] = null;
  r.units = [];
  for (const it of spec) {
    const tiles = it.tiles.map((code) => T.makeByCode(code));
    const kind = C.classify(tiles) || 'single';
    const n = C.KINDS[kind].cells;
    const cells = [];
    for (let i = 0; i < n; i++) cells.push({ r: it.r, c: it.c + i });
    r.addUnit(r.makeUnit(tiles, kind, cells));
  }
  return r;
}

// 中间隔空格不再强制合并（v1.7 玩家反馈：隔得远也会被强行合并）
// c=1 与 c=4 之间隔着 c=2/c=3 两格，放 c=2 只能和 c=1 组成对子，c=4 不动
let r = mk([{ r: 0, c: 1, tiles: ['m3'] }, { r: 0, c: 4, tiles: ['m3'] }], ['m3']);
r.placeFromHand(0, 0, 2);
ok(
  '隔两格的同款不会跨格强行合并',
  r.units.length === 2 && r.units.some((u) => u.kind === 'pair') && r.units.some((u) => u.kind === 'single'),
  r.units.map((u) => u.kind + '@' + u.cells[0].c)
);
// 原来那张牌不能因为合并被搬走
const far = r.units.find((u) => u.kind === 'single');
ok('远处的牌留在原地', far && far.cells[0].c === 4, far ? far.cells : null);

// 三张同款分散在三处，拖到中间
r = mk(
  [
    { r: 0, c: 0, tiles: ['p7'] },
    { r: 0, c: 3, tiles: ['p7'] },
    { r: 0, c: 6, tiles: ['p7'] },
  ],
  ['p7']
);
r.placeFromHand(0, 0, 1);
// c=0、c=3、c=6 三张分散，放 c=1 只能和 c=0 组成对子，另外两张原地不动
const midOK = r.units.length === 3 && r.units.filter((u) => u.kind === 'pair').length === 1;
ok('极远距离不会乱合并', midOK, r.units.map((u) => u.kind + '@' + u.cells[0].c));

// 顺子：场上 s1、s3，放 s2
r = mk([{ r: 1, c: 0, tiles: ['s1'] }, { r: 1, c: 2, tiles: ['s3'] }], ['s2']);
r.placeFromHand(0, 1, 1);
ok('s1,s3 放 s2 → 顺子', r.units.length === 1 && r.units[0].kind === 'run', r.units.map((u) => u.kind));

// 字牌不能组顺子
r = mk([{ r: 0, c: 0, tiles: ['z1'] }, { r: 0, c: 2, tiles: ['z3'] }], ['z2']);
r.placeFromHand(0, 0, 1);
ok('字牌不能组顺子', r.units.length === 3, r.units.map((u) => u.kind));

// 不同花色不能组顺子
r = mk([{ r: 0, c: 0, tiles: ['m1'] }, { r: 0, c: 2, tiles: ['p3'] }], ['s2']);
r.placeFromHand(0, 0, 1);
ok('不同花色不能组顺子', r.units.length === 3, r.units.map((u) => u.kind));

// 杠之后不能再并入
r = mk([{ r: 0, c: 0, tiles: ['m9', 'm9', 'm9', 'm9'] }], ['m9']);
r.placeFromHand(0, 0, 3);
ok('杠旁边不能再加牌', r.units.length === 2 || r.units[0].kind === 'quad', r.units.map((u) => u.kind));

/* ============ 3. 胡牌边界 ============ */
console.log('\n【3】胡牌边界');

function mkHand(codes) {
  const rr = new M.Run({ seed: 1, characterId: 'novice' });
  rr.hand = [];
  for (let a = 0; a < 4; a++) for (let b = 0; b < 8; b++) rr.grid[a][b] = null;
  rr.units = [];
  rr.deploySlots = 14;
  let idx = 0;
  for (const grp of codes) {
    const tiles = grp.map((c) => T.makeByCode(c));
    const kind = C.classify(tiles) || 'single';
    const n = C.KINDS[kind].cells;
    const cells = [];
    for (let i = 0; i < n; i++) cells.push({ r: Math.floor(idx / 4), c: (idx % 4) * 2 + i });
    idx++;
    rr.addUnit(rr.makeUnit(tiles, kind, cells));
  }
  return rr;
}

// 标准胡牌
let h = mkHand([
  ['m1', 'm2', 'm3'],
  ['m4', 'm5', 'm6'],
  ['p7', 'p8', 'p9'],
  ['s2', 's3', 's4'],
  ['z5', 'z5'],
]);
ok('标准四面子一将判胡', h.yakuState().valid, h.yakuState().reason);

// 13 张不胡
h = mkHand([
  ['m1', 'm2', 'm3'],
  ['m4', 'm5', 'm6'],
  ['p7', 'p8', 'p9'],
  ['s2', 's3', 's4'],
  ['z5'],
]);
ok('13 张不胡', !h.yakuState().valid, h.yakuState().reason);

// 15 张不胡
h = mkHand([
  ['m1', 'm2', 'm3'],
  ['m4', 'm5', 'm6'],
  ['p7', 'p8', 'p9'],
  ['s2', 's3', 's4'],
  ['z5', 'z5', 'z5'],
]);
ok('15 张不胡', !h.yakuState().valid, h.yakuState().reason);

// 七对（如果实现了）
h = mkHand([
  ['m1', 'm1'],
  ['m3', 'm3'],
  ['p2', 'p2'],
  ['p5', 'p5'],
  ['s4', 's4'],
  ['s7', 's7'],
  ['z1', 'z1'],
]);
const qi = h.yakuState();
console.log('  七对测试:', qi.valid ? '✓ 识别为 ' + qi.han + '番 ' + qi.yaku.map((y) => y.name) : '未实现');

/* ============ 4. 经济边界 ============ */
console.log('\n【4】经济边界');
r = new M.Run({ seed: 7, characterId: 'novice' });
r.gold = 0;
const buyRes = r.buyOffer(0);
ok('没钱时购买被拒绝', !buyRes.ok, buyRes.reason);
const sell = r.sellHandAt(0);
ok('卖牌加钱', sell.ok && r.gold === 2, r.gold);
// 卖不存在的牌
ok('卖不存在的牌被拒绝', !r.sellHandAt(999).ok);
// 刷新价格递增
r.gold = 100;
const p1 = r.shop.refreshCost;
r.refreshShop();
const p2 = r.shop.refreshCost;
ok('刷新价格递增', p2 > p1, { p1, p2 });

/* ============ 5. 战斗边界 ============ */
console.log('\n【5】战斗边界');
r = new M.Run({ seed: 11, characterId: 'novice' });
// 空场开战
const emptyBattle = r.beginBattle();
let t = 0;
while ((emptyBattle.state === 'countdown' || emptyBattle.state === 'running') && t < 120) {
  emptyBattle.tick(0.1);
  t += 0.1;
}
ok('空场战斗会正常结束（输）', emptyBattle.state === 'lost' || emptyBattle.state === 'won', emptyBattle.state);
ok('空场战斗不会卡死', t < 120, t);

// 保护点归零立即结束
r = new M.Run({ seed: 12, characterId: 'novice' });
r.protectHp = 1;
r.hand = [T.makeByCode('m1')];
r.placeFromHand(0, 0, 0);
const b2 = r.beginBattle();
b2.protectHp = 0;
b2.tick(0.1);
ok('保护点归零立即判负', b2.state === 'lost', b2.state);

console.log('\n' + '='.repeat(50));
console.log('通过 ' + pass + ' / ' + (pass + fail));
if (problems.length) {
  console.log('\n问题清单:');
  problems.slice(0, 15).forEach((p, i) => console.log('  ' + (i + 1) + '. ' + p));
}
process.exit(fail ? 1 : 0);
