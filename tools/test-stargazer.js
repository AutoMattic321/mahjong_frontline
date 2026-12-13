const M = require('../tests/lib').loadCore();
const T = M.Tiles;

console.log('=== 观星者「提前看到补牌」验证 ===');
const r = new M.Run({ seed: 1, characterId: 'stargazer' });
r.round = 3;
r.growthForRound();
// 摆一手能赢的阵容
r.hand = [];
for (const code of ['m1', 'm2', 'm3', 'p5', 'p5', 'p5', 'p5', 's7']) r.hand.push(T.makeByCode(code));
r.placeFromHand(0, 1, 0);
r.placeFromHand(0, 1, 1);
r.placeFromHand(0, 1, 2);
r.placeFromHand(0, 2, 0);
r.placeFromHand(0, 2, 1);
r.placeFromHand(0, 2, 2);
r.placeFromHand(0, 2, 3);

const b = r.beginBattle();
const preview = r.previewReward ? r.previewReward.slice() : null;
console.log('开战时预览到的补牌:', preview ? preview.join(' / ') : '无（非观星者）');

b.countdown = 0;
let t = 0;
while ((b.state === 'countdown' || b.state === 'running') && t < 200) {
  b.tick(0.1);
  t += 0.1;
}
console.log('战斗结果:', b.state, '用时', Math.round(t) + 's');

const res = b.result || {
  win: b.state === 'won',
  killed: b.stats.killed,
  leaked: b.stats.leaked,
  gold: b.stats.gold,
  time: b.time,
  protectHp: b.protectHp,
};
r.finishBattle(res);
console.log('阶段:', r.phase);

if (r.reward) {
  console.log('结算提供的牌:', r.reward.tiles.join(' / '));
  const same = preview && JSON.stringify(r.reward.tiles) === JSON.stringify(preview);
  console.log(same ? '✓ 结算的牌与预览完全一致' : '✗ 不一致');
} else {
  console.log('（进入事件阶段或未胜利）');
}

// 对照：非观星者没有预览
const r2 = new M.Run({ seed: 1, characterId: 'novice' });
r2.hand = [T.makeByCode('m1')];
r2.placeFromHand(0, 1, 0);
r2.beginBattle();
console.log('\n初学者有预览?', r2.previewReward ? '是（错误）' : '否 ✓');

console.log(String.fromCharCode(10)+"=== 观星者测试完成 ===");
