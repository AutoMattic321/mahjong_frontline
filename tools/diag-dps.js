const M = require('../tests/lib').loadCore();

// 用 AI 完整跑 12 回合，看每回合的伤害与击杀
for (const round of [8, 10, 12, 14]) {
  const r = new M.Run({ seed: 42, characterId: 'artisan' });
  // 模拟发育到该回合
  for (let i = 1; i < round; i++) {
    r.round = i;
    r.growthForRound();
    M.Auto.shopPhase(r);
    M.Auto.arrange(r);
    // 给一笔钱让 AI 能发育
    r.gold += 30;
  }
  r.round = round;
  r.growthForRound();
  M.Auto.shopPhase(r);
  M.Auto.arrange(r);

  const slots = r.usedSlots();
  const totalAtk = r.units.reduce((a, u) => a + u.stats.atk * u.stats.aspd, 0);
  const b = r.beginBattle();
  b.countdown = 0;
  let t = 0;
  while ((b.state === 'countdown' || b.state === 'running') && t < 300) {
    b.tick(0.1);
    t += 0.1;
  }
  console.log(
    'R' + String(round).padStart(2),
    '| 单位' + String(r.units.length).padStart(2),
    '席' + slots + '/' + r.deploySlots,
    '| 名义 DPS' + Math.round(totalAtk).toString().padStart(5),
    '| 结果', b.state === 'won' ? '胜' : '败',
    '杀' + b.stats.killed,
    '漏' + b.stats.leaked,
    '| 用时' + Math.round(t) + 's'
  );
  if (b.stats.damageDealt) console.log('      实际伤害', Math.round(b.stats.damageDealt));
}
