// 无尽模式深度测试：跑到高波次，检查数值稳定性
const M = require('../tests/lib').loadCore();

console.log('=== 无尽模式波次生成检查 ===');
for (const n of [16, 17, 18, 20, 25, 30, 40, 50]) {
  const rd = M.Content.roundDef(n);
  let totalHp = 0;
  for (const w of rd.waves) {
    const def = M.Content.ENEMIES[w.type];
    if (!def) continue;
    const mul = def.boss ? 1 : rd.hpMul;
    totalHp += Math.round(def.hp * mul) * w.count;
  }
  console.log(
    '第' + String(n).padStart(2) + '波',
    rd.name.padEnd(8),
    'hpMul ' + rd.hpMul.toFixed(1).padStart(5),
    '| 敌总血 ' + String(totalHp).padStart(8),
    '| 敌种 ' + rd.waves.length,
    '| boss=' + (rd.boss ? 'Y' : 'N'),
    'elite=' + (rd.elite ? 'Y' : 'N'),
    '| 金币 ' + rd.gold
  );
}

console.log('\n=== 无尽模式实战（AI 自动打）===');
console.log('说明：上限 80 波。v1.22 加了金币转化与控制类遗物后，AI 能稳定活过 45 波，');
console.log('      天花板抬到 80 才能测得出真实崩盘点。');
const results = [];
for (const seed of [1, 7, 13]) {
  const r = new M.Run({ seed, characterId: 'artisan', endless: true });
  // v1.26：按全解锁的成熟存档测无尽
  r.unlockedRelics = (M.Content.RELIC_LOCKED || []).slice();
  let wave = 0;
  let died = false;
  while (wave < 80) {
    M.Auto.playPrep(r);
    if (!r.units.length) break;
    const b = r.beginBattle();
    b.countdown = 0;
    let t = 0;
    // v1.22：高波次一波可能有几百只、单体血量上万，200 秒不够打完，
    // 会被误判成「失败」。上限抬到 600 秒。
    while ((b.state === 'countdown' || b.state === 'running') && t < 900) {
      b.tick(0.1);
      t += 0.1;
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
    if (r.phase === 'gameover') {
      died = true;
      break;
    }
    if (r.phase === 'event') M.Auto.eventPhase(r);
    if (r.phase === 'reward') {
      M.Auto.rewardPhase(r);
      if (r.reward && r.reward.pickedTile >= 0) r.confirmReward();
    }
    r.nextRound();
    wave++;
  }
  results.push({ seed, wave: wave + 1, died, relics: r.relics.length, hp: r.protectHp, hpMax: r.protectMaxHp });
  console.log('  seed' + String(seed).padStart(2), '→ 第' + String(wave + 1).padStart(2) + '波', died ? '失败' : '仍在战', '| 遗物' + r.relics.length, '| 生命' + r.protectHp + '/' + r.protectMaxHp);
}

const avg = results.reduce((a, r) => a + r.wave, 0) / results.length;
console.log('\n平均到达波次:', avg.toFixed(1));
