/* 牌张上限审计：任何时刻「手牌 + 棋盘」里同一种牌不得超过 4 张。
 * 玩法规则来自设计文档：牌池是 136 张，每种 4 张；花牌是癞子，不参与 4 张上限。
 * 这个脚本会模拟大量随机对局，并在每一步检查上限，定位是哪条路径超的。 */
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Content;

const overflows = [];
let checks = 0;

function counts(run) {
  const m = {};
  for (const t of run.hand) {
    const c = T.codeOf(t);
    m[c] = (m[c] || 0) + 1;
  }
  for (const u of run.units) {
    for (const t of u.tiles) {
      const c = T.codeOf(t);
      m[c] = (m[c] || 0) + 1;
    }
  }
  return m;
}

function audit(run, tag) {
  checks++;
  const m = counts(run);
  for (const code in m) {
    if (code[0] === 'f') continue;
    if (m[code] > 4) {
      overflows.push({ tag, code, n: m[code], round: run.round });
      return false;
    }
  }
  return true;
}

// ---- 1) 纯随机操作 ----
console.log('=== 1) 随机操作 300 局 ===');
for (let iter = 0; iter < 300; iter++) {
  const run = new M.Run({ seed: 1000 + iter });
  if (!audit(run, '开局 iter' + iter)) continue;
  for (let s = 0; s < 40; s++) {
    const op = Math.floor(Math.random() * 6);
    if (op === 0 && run.hand.length) run.placeFromHand(Math.floor(Math.random() * run.hand.length), Math.floor(Math.random() * 4), Math.floor(Math.random() * 8));
    else if (op === 1 && run.units.length) run.moveUnitTo(run.units[Math.floor(Math.random() * run.units.length)], Math.floor(Math.random() * 4), Math.floor(Math.random() * 8));
    else if (op === 2 && run.units.length) run.pickUpUnit(run.units[Math.floor(Math.random() * run.units.length)]);
    else if (op === 3) run.nextRound();
    else if (op === 4 && run.hand.length) run.sellHandAt(Math.floor(Math.random() * run.hand.length));
    else if (op === 5 && run.shop) run.buyOffer(Math.floor(Math.random() * run.shop.offers.length));
    if (!audit(run, '随机 iter' + iter + ' s' + s)) break;
  }
}

// ---- 2) 定向：把每个事件都点一遍 ----
console.log('=== 2) 事件全量遍历 ===');
for (const id of M.Events.EVENT_ORDER) {
  const ev = M.Events.EVENTS[id];
  for (let opt = 0; opt < ev.options.length; opt++) {
    for (let iter = 0; iter < 60; iter++) {
      const run = new M.Run({ seed: 2000 + iter });
      run.gold = 200;
      run.round = 6;
      // 先把手牌塞满同一种牌，制造极端状态
      const code = 's4';
      run.hand = [];
      for (let i = 0; i < 4; i++) run.hand.push(T.makeByCode(code));
      run.handSize = 14;
      run.pendingEvent = ev;
      const before = counts(run);
      ev.options[opt].apply(run);
      const after = counts(run);
      checks++;
      for (const k in after) {
        if (k[0] === 'f') continue;
        if (after[k] > 4) {
          overflows.push({ tag: '事件 ' + id + ' 选项' + opt + ' (' + ev.options[opt].label + ')', code: k, n: after[k] });
        }
      }
    }
  }
}

// ---- 3) 定向：回合摸牌 / 杠补牌 / 奖励领牌 长跑 ----
console.log('=== 3) 长局：每回合摸牌 + 杠补牌 ===');
for (let iter = 0; iter < 40; iter++) {
  const run = new M.Run({ seed: 3000 + iter, endless: false });
  for (let r = 0; r < 15; r++) {
    // 摸牌
    run.nextRound();
    if (!audit(run, '长局摸牌 iter' + iter + ' r' + r)) break;
    // 杠补牌：把手牌里能成杠的直接补
    for (let k = 0; k < 3; k++) run.onKan();
    if (!audit(run, '长局杠补 iter' + iter + ' r' + r)) break;
    // 领奖励
    if (run.reward) {
      for (let i = 0; i < run.reward.tiles.length; i++) {
        run.stageTile(i);
        run.confirmReward({ force: true });
        if (!audit(run, '长局奖励 iter' + iter + ' r' + r + ' i' + i)) break;
        run.reward.pickedTile = -1;
        run.reward.stagedTile = -1;
      }
    }
    // 商店买满
    for (let i = 0; i < 6; i++) run.buyOffer(i);
    if (!audit(run, '长局商店 iter' + iter + ' r' + r)) break;
  }
}

console.log('\n共检查 ' + checks + ' 次状态');
if (!overflows.length) {
  console.log('✓ 没有发现超过 4 张的情况');
  process.exit(0);
}
console.log('✗ 发现 ' + overflows.length + ' 次超额：');
const seen = {};
for (const o of overflows) {
  const key = o.tag + '|' + o.code;
  if (seen[key]) continue;
  seen[key] = 1;
  console.log('  - ' + o.tag + ' → ' + o.code + ' 共 ' + o.n + ' 张');
}
process.exit(1);
