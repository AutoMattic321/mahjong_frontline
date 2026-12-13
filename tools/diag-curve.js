const M = require('../tests/lib').loadCore();

console.log('=== 每回合敌方总血量 vs 我方理想输出 ===');
console.log('回合 | 敌总血 | 敌方秒数窗口 | 需求DPS | 前期DPS | 差距');
for (const rd of M.Content.ROUNDS) {
  // 敌方总血
  let totalHp = 0;
  let lastSpawn = 0;
  let hpMul = rd.hpMul;
  for (const w of rd.waves) {
    const def = M.Content.ENEMIES[w.type];
    if (!def) continue;
    const mul = def.boss ? 1 : hpMul;
    totalHp += Math.round(def.hp * mul) * w.count;
    const spawnEnd = (w.delay || 0) + w.gap * w.count;
    if (spawnEnd > lastSpawn) lastSpawn = spawnEnd;
  }
  // 敌人从出生到抵达终点的时间（路径长 10 格 / 速度 0.5）
  const travelTime = 10 / 0.5; // 约 20 秒
  const window = lastSpawn + travelTime;
  const needDps = totalHp / window;
  // 玩家在 R5 时的典型 DPS（3 个单位）
  const playerDps = 120 + (rd.n - 5) * 14;
  const gap = needDps - playerDps;
  console.log(
    'R' + String(rd.n).padStart(2),
    '|',
    String(totalHp).padStart(6),
    '|',
    String(Math.round(window)).padStart(3) + 's',
    '|',
    String(Math.round(needDps)).padStart(5),
    '|',
    String(playerDps).padStart(5),
    '|',
    (gap > 0 ? '+' : '') + Math.round(gap)
  );
}
