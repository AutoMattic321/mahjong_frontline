const M = require('../tests/lib').loadCore();

console.log('=== 经济曲线检查（AI 自动游玩）===');
for (const seed of [1, 7, 13, 21]) {
  const r = new M.Run({ seed, characterId: 'artisan' });
  const trace = [];
  for (let i = 0; i < 15; i++) {
    M.Auto.playPrep(r);
    if (!r.units.length) break;
    const b = r.beginBattle();
    b.countdown = 0;
    let t = 0;
    while ((b.state === 'countdown' || b.state === 'running') && t < 250) {
      b.tick(0.1);
      t += 0.1;
    }
    const res = b.result || {
      win: b.state === 'won', killed: b.stats.killed, leaked: b.stats.leaked,
      gold: b.stats.gold, time: b.time, protectHp: b.protectHp,
    };
    r.finishBattle(res);
    trace.push({ r: r.round, g: r.gold, hp: r.protectHp, rel: r.relics.length });
    if (r.phase === 'gameover' || r.phase === 'victory') break;
    if (r.phase === 'event') M.Auto.eventPhase(r);
    if (r.phase === 'reward') M.Auto.rewardPhase(r);
    r.nextRound();
  }
  console.log('seed' + String(seed).padStart(2) + ':',
    trace.map((t) => t.g).join('→'),
    '| 峰值', Math.max(...trace.map((t) => t.g)),
    '| 终局遗物', r.relics.length);
}

// 分析：金币为什么堆积
console.log('\n=== 金币收支分析 ===');
console.log('收入来源:');
M.Content.ROUNDS.forEach((rd) => {
  console.log('  R' + String(rd.n).padStart(2), '固定', rd.gold, '金');
});
const G = M.Content.GROWTH;
console.log('\n支出:');
console.log('  牌价', G.tilePrice, '| 遗物价', G.relicPrice, '| 刷新', G.refreshCost);
console.log('  商店位', G.shopSlots, '个');
console.log('\n每回合最多能花:', G.tilePrice * G.shopSlots, '金（全买牌）');
console.log('但 AI 通常只买 1-2 张 →', G.tilePrice * 2, '金');
