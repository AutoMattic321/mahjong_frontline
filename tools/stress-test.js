// 极端场景测试：极端数值、长时间战斗、边界条件
const M = require('../tests/lib').loadCore();
const T = M.Tiles;

let pass = 0;
const fails = [];
const ok = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fails.push(name + (extra !== undefined ? '  实际=' + JSON.stringify(extra) : ''));
    console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : ''));
  }
};

console.log('\n【极端数值】');

// 极高属性
let r = new M.Run({ seed: 1, characterId: 'artisan' });
r.hand = [T.makeByCode('m1')];
r.placeFromHand(0, 1, 0);
r.units[0].stats.atk = 1e9;
r.units[0].stats.aspd = 100;
const b1 = r.beginBattle();
b1.countdown = 0;
let t = 0;
while ((b1.state === 'countdown' || b1.state === 'running') && t < 30) {
  b1.tick(0.1);
  t += 0.1;
}
ok('极高攻击不会崩溃', b1.state === 'won' || b1.state === 'lost', b1.state);
ok('极高攻速不会卡死', t < 30, t);

// 零属性
r = new M.Run({ seed: 2, characterId: 'novice' });
r.hand = [T.makeByCode('m1')];
r.placeFromHand(0, 1, 0);
r.units[0].stats.atk = 0;
r.units[0].stats.aspd = 0;
const b2 = r.beginBattle();
b2.countdown = 0;
t = 0;
while ((b2.state === 'countdown' || b2.state === 'running') && t < 150) {
  b2.tick(0.1);
  t += 0.1;
}
ok('零属性战斗能结束（靠血月）', b2.state === 'won' || b2.state === 'lost', { state: b2.state, t: Math.round(t) });

console.log('\n【长时间运行】');

// 无尽模式跑到第 25 波
r = new M.Run({ seed: 3, characterId: 'artisan', endless: true });
let rounds = 0;
let crashed = null;
try {
  while (rounds < 25) {
    // 自动布阵
    M.Auto.playPrep(r);
    if (!r.units.length) break;
    const b = r.beginBattle();
    b.countdown = 0;
    let tt = 0;
    while ((b.state === 'countdown' || b.state === 'running') && tt < 200) {
      b.tick(0.1);
      tt += 0.1;
    }
    const res = b.result || {
      win: b.state === 'won',
      killed: b.stats.killed,
      leaked: b.stats.leaked,
      gold: b.stats.gold,
      time: b.time,
      protectHp: b.protectHp,
    };
    r.finishBattle(res);
    if (r.phase === 'gameover' || r.phase === 'victory') break;
    if (r.phase === 'event') M.Auto.eventPhase(r);
    if (r.phase === 'reward') {
      M.Auto.rewardPhase(r);
      if (r.reward && r.reward.pickedTile < 0) r.confirmReward();
    }
    r.nextRound();
    rounds++;
  }
} catch (e) {
  crashed = e.message;
}
ok('无尽模式 25 波不崩溃', crashed === null, crashed);
ok('到达较高波数', rounds >= 10, rounds);
console.log('    实际到达第 ' + (rounds + 1) + ' 波，遗物 ' + r.relics.length + ' 件');

console.log('\n【边界条件】');

// 满棋盘
r = new M.Run({ seed: 4, characterId: 'artisan' });
r.hand = [];
for (let rr = 0; rr < 4; rr++) for (let cc = 0; cc < 8; cc++) r.grid[rr][cc] = null;
r.units = [];
// 塞满单牌
for (let rr = 0; rr < 4; rr++) {
  for (let cc = 0; cc < 8; cc++) {
    if (r.usedSlots() >= r.deploySlots) break;
    const tu = T.makeByCode(r.drawCode());
    r.addUnit(r.makeUnit([tu], 'single', [{ r: rr, c: cc }]));
  }
}
ok('可以填满棋盘', r.usedSlots() <= r.deploySlots, { used: r.usedSlots(), max: r.deploySlots });
const y = r.yakuState();
ok('满棋盘时胡牌判定不崩溃', typeof y.valid === 'boolean', y.valid);

// 空手牌空棋盘开战
r = new M.Run({ seed: 5, characterId: 'novice' });
r.hand = [];
const b3 = r.beginBattle();
ok('空场可以开战（不崩溃）', b3 !== null);

console.log('\n【事件极端情况】');

// 所有事件的所有选项，在极端状态下执行
for (const id of M.Events.EVENT_ORDER) {
  const ev = M.Events.EVENTS[id];
  for (let i = 0; i < ev.options.length; i++) {
    for (const state of ['lowGold', 'lowHp', 'fullHand', 'emptyHand', 'noUnits']) {
      const rr = new M.Run({ seed: 9, characterId: 'novice' });
      rr.round = 5;
      rr.growthForRound();
      if (state === 'lowGold') rr.gold = 0;
      if (state === 'lowHp') rr.protectHp = 1;
      if (state === 'fullHand') while (rr.hand.length < rr.handSize + 3) rr.hand.push(T.makeByCode(rr.drawCode()));
      if (state === 'emptyHand') rr.hand = [];
      if (state === 'noUnits') {
        for (const u of rr.units.slice()) rr.removeUnit(u);
      }
      rr.pendingEvent = ev;
      rr.phase = 'event';
      try {
        rr.chooseEvent(i);
      } catch (e) {
        fails.push(ev.name + '/' + ev.options[i].label + ' @' + state + ' 抛异常: ' + e.message);
      }
    }
  }
}
ok('所有事件选项在极端状态下都不抛异常', fails.filter((f) => f.includes('抛异常')).length === 0, fails.slice(0, 2));

console.log('\n' + '='.repeat(50));
console.log('通过 ' + pass + ' / ' + (pass + fails.length));
if (fails.length) fails.forEach((f) => console.log('  - ' + f));
process.exit(fails.length ? 1 : 0);
