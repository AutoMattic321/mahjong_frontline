const M = require('../tests/lib').loadCore();

console.log('=== 首领机制实现核对 ===');
console.log('设计文档要求：');
console.log('  洗牌妖：定期打乱玩家部分单位的目标优先级');
console.log('  断牌兽：周期性使一个组合单位暂时失效');
console.log('  十三面相：根据玩家的胡牌类型改变自身抗性');
console.log('');

for (const id of ['shuffle', 'breaker', 'mirror', 'thirteen']) {
  const e = M.Content.ENEMIES[id];
  console.log(id.padEnd(10), e.name.padEnd(6), 'hp ' + String(e.hp).padStart(5));
  console.log('  描述:', e.desc || '(无)');
  if (e.abilities) {
    e.abilities.forEach((a) => console.log('  能力:', a.kind, '间隔 ' + (a.interval || '?') + 's', a.v ? '强度 ' + a.v : ''));
  } else {
    console.log('  能力: (无)');
  }
  console.log('');
}

// 检查 battle.js 里是否真的实现了这些能力
const fs = require('fs');
const b = fs.readFileSync('D:/project/Mahjong Frontline/src/core/battle.js', 'utf8');
console.log('=== battle.js 能力分支 ===');
const kinds = ['shuffle', 'seal', 'resist', 'reflect', 'summon', 'regenArmor', 'summoner', 'eatGold', 'boom'];
for (const k of kinds) {
  const found = b.includes("'" + k + "'") || b.includes('"' + k + '"');
  console.log('  ' + (found ? '✓' : '○') + ' ' + k);
}
