/* v1.12 回归：同一种牌永远不超过 4 张（花牌癞子豁免）
 * 覆盖所有「往手牌里加牌」的入口：商店 / 奖励 / 事件 / 摸牌 / 杠补牌。
 */
const M = require('../tests/lib').loadCore();
const T = M.Tiles;

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) pass++;
  else {
    fail++;
    console.log('  ✗ ' + msg);
  }
}
function cnt(run, code) {
  let n = 0;
  for (const t of run.hand) if (T.codeOf(t) === code) n++;
  for (const u of run.units) for (const t of u.tiles) if (T.codeOf(t) === code) n++;
  return n;
}
function maxCount(run) {
  const m = {};
  for (const t of run.hand) m[T.codeOf(t)] = (m[T.codeOf(t)] || 0) + 1;
  for (const u of run.units) for (const t of u.tiles) m[T.codeOf(t)] = (m[T.codeOf(t)] || 0) + 1;
  let mx = 0;
  let worst = '';
  for (const k in m) {
    if (k[0] === 'f') continue;
    if (m[k] > mx) {
      mx = m[k];
      worst = k;
    }
  }
  return { n: mx, code: worst };
}

console.log('■ 4 张硬上限');

// 1) canGrant / grantTile 基本行为
{
  const run = new M.Run({ seed: 1 });
  run.hand = [];
  run.handSize = 20;
  ok(run.canGrant('s5'), '空手牌时可以拿 s5');
  for (let i = 0; i < 4; i++) run.hand.push(T.makeByCode('s5'));
  ok(!run.canGrant('s5'), '手里 4 张 s5 后不能再拿');
  const r = run.grantTile('s5');
  ok(!r.ok, 'grantTile 拒绝第 5 张 s5');
  ok(run.hand.length === 4, 'grantTile 被拒时手牌数量不变');
  ok(run.canGrant('f1'), '花牌癞子不受 4 张限制');
  for (let i = 0; i < 6; i++) run.hand.push(T.makeByCode('f1'));
  ok(run.canGrant('f1'), '花牌即使有 6 张仍可继续拿');
}

// 2) 棋盘上的牌也算进上限
{
  const run = new M.Run({ seed: 1 });
  run.hand = [];
  run.handSize = 20;
  for (let i = 0; i < 3; i++) run.hand.push(T.makeByCode('p7'));
  run.hand.push(T.makeByCode('p7'));
  const placed = run.placeFromHand(0, 0, 0);
  ok(placed.ok, '把一张 p7 放到棋盘');
  ok(cnt(run, 'p7') === 4, '手牌 3 + 棋盘 1 = 4 张 p7');
  ok(!run.canGrant('p7'), '棋盘上的牌也计入上限');
}

// 3) 商店
{
  let bad = 0;
  for (let seed = 1; seed < 200; seed++) {
    const run = new M.Run({ seed });
    run.handSize = 30;
    run.gold = 9999;
    const offer = run.shop.offers.find((o) => o.code[0] !== 'f');
    if (!offer) continue;
    run.hand = [];
    for (let i = 0; i < 4; i++) run.hand.push(T.makeByCode(offer.code));
    const r = run.buyOffer(run.shop.offers.indexOf(offer));
    if (r.ok || cnt(run, offer.code) > 4) bad++;
  }
  ok(bad === 0, '商店不会卖出第 5 张（失败 ' + bad + ' 次）');
}

// 4) 奖励
{
  let bad = 0;
  for (let seed = 1; seed < 200; seed++) {
    const run = new M.Run({ seed });
    run.handSize = 30;
    run.round = 5;
    run.buildReward();
    const code = run.reward.tiles.find((c) => c[0] !== 'f');
    if (!code) continue;
    run.hand = [];
    for (let i = 0; i < 4; i++) run.hand.push(T.makeByCode(code));
    run.stageTile(run.reward.tiles.indexOf(code));
    const r = run.confirmReward({ force: true });
    if (r.ok && cnt(run, code) > 4) bad++;
  }
  ok(bad === 0, '奖励不会发出第 5 张（失败 ' + bad + ' 次）');
}

// 5) 事件送牌
{
  const cases = [
    ['牌谱残卷·研读', () => M.Events.EVENTS.scroll.options[0]],
    ['换一副好牌', () => M.Events.EVENTS.trader.options[1]],
    ['以多换少', () => M.Events.EVENTS.exchanger.options[0]],
    ['掷骰', () => M.Events.EVENTS.table.options[0]],
    ['翻牌', () => M.Events.EVENTS.table.options[1]],
    ['买一朵花', () => M.Events.EVENTS.flower.options[0]],
    ['以血换花', () => M.Events.EVENTS.flower.options[1]],
  ];
  for (const [name, getOpt] of cases) {
    let bad = 0;
    let worst = 0;
    for (let seed = 1; seed < 150; seed++) {
      const run = new M.Run({ seed });
      run.gold = 9999;
      run.handSize = 14;
      run.hand = [];
      let guard = 0;
      while (run.hand.length < 14 && guard++ < 400) {
        const c = run.drawCode();
        if (run.canGrant(c)) run.hand.push(T.makeByCode(c));
      }
      for (let k = 0; k < 8; k++) getOpt().apply(run);
      const mx = maxCount(run);
      if (mx.n > 4) {
        bad++;
        if (mx.n > worst) worst = mx.n;
      }
    }
    ok(bad === 0, '事件「' + name + '」不超 4 张（失败 ' + bad + ' 次，最高 ' + worst + '）');
  }
}

// 6) 回合摸牌 + 杠补牌 长跑
{
  let bad = 0;
  for (let seed = 1; seed < 60; seed++) {
    const run = new M.Run({ seed, endless: false });
    for (let r = 0; r < 15; r++) {
      run.nextRound();
      for (let k = 0; k < 4; k++) run.onKan();
      const mx = maxCount(run);
      if (mx.n > 4) {
        bad++;
        break;
      }
    }
  }
  ok(bad === 0, '摸牌与杠补牌不超 4 张（失败 ' + bad + ' 局）');
}

// 7) 全牌池只有 4 张：一次抽满 136 张后不该出现第 5 张
{
  const run = new M.Run({ seed: 7 });
  run.handSize = 200;
  run.hand = [];
  let guard = 0;
  while (guard++ < 400) {
    const c = run.drawCode();
    if (!run.canGrant(c)) continue;
    run.hand.push(T.makeByCode(c));
    if (run.hand.length >= 100) break;
  }
  const mx = maxCount(run);
  ok(mx.n <= 4, '连续抽 100 张后最多的牌也只有 ' + mx.n + ' 张（' + mx.code + '）');
}

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail ? 1 : 0);
