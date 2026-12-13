const M = require('../tests/lib').loadCore();

console.log('=== R15 最终首领数据 ===');
const e = M.Content.ENEMIES.thirteen;
console.log('十三面相:', 'hp', e.hp, 'armor', e.armor, 'mres', e.mres, 'speed', e.speed);
const pathLen = 10;
const travelTime = pathLen / e.speed;
console.log('路径长度', pathLen, '格，速度', e.speed, '→ 无阻挡时', travelTime.toFixed(1), '秒到达');

// 各路线 DPS
const dpsList = [
  ['清一色顺子', 218],
  ['混一色刻子', 257],
  ['字一色', 99],
  ['七对子', 242],
  ['对对和', 233],
  ['三色同顺', 187],
  ['一气贯通', 210],
  ['混合乱牌', 215],
];

console.log('\n=== 击杀 13000 血需要的秒数（考虑护甲 24）===');
for (const [name, dps] of dpsList) {
  // 简化：护甲按 60% 减伤估算
  const effectiveDps = dps * 0.6;
  const need = e.hp / effectiveDps;
  console.log(
    '  ' + name.padEnd(12),
    'DPS ' + String(dps).padStart(4),
    '→ 有效 ' + Math.round(effectiveDps).toString().padStart(3),
    '→ 需 ' + need.toFixed(1).padStart(5) + ' 秒',
    need < travelTime ? '✓ 可在到达前击杀' : '✗ 超时（' + (need - travelTime).toFixed(1) + 's）'
  );
}

console.log('\n=== 结论 ===');
console.log('首领 13000 血 / 护甲 24，玩家需在', travelTime.toFixed(0), '秒内击杀');
console.log('只有 DPS > ' + Math.round(e.hp / 0.6 / travelTime), '才能纯靠输出击杀 —— 需要阻挡拖时间');
