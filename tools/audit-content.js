// 分析当前游戏体验的「空白区」：哪些遗物/番型/事件实际很少触发
const M = require('../tests/lib').loadCore();

console.log('=== 26 件遗物的实际价值分析 ===');
const mods = Object.keys(M.Content.RELICS).map((id) => {
  const r = M.Content.RELICS[id];
  const keys = Object.keys(r.mods || {});
  return { id, name: r.name, rarity: r.rarity, mods: keys, val: JSON.stringify(r.mods) };
});

// 按 rarity 分组
const byRarity = {};
for (const m of mods) {
  byRarity[m.rarity] = byRarity[m.rarity] || [];
  byRarity[m.rarity].push(m);
}
for (const [rar, list] of Object.entries(byRarity)) {
  console.log('\n' + rar + ' (' + list.length + ' 件):');
  list.forEach((m) => console.log('  ' + m.name.padEnd(10) + m.mods.join(',')));
}

console.log('\n=== 遗物 mods 字段使用统计 ===');
const fieldCount = {};
for (const m of mods) for (const k of m.mods) fieldCount[k] = (fieldCount[k] || 0) + 1;
Object.entries(fieldCount)
  .sort((a, b) => b[1] - a[1])
  .forEach(([k, v]) => console.log('  ' + k.padEnd(16) + v + ' 次'));

// 检查哪些 mods 字段在代码里没被使用
console.log('\n=== 未被使用的 mods 字段 ===');
const fs = require('fs');
const srcFiles = ['mods.js', 'battle.js', 'game.js'];
let allSrc = '';
for (const f of srcFiles) {
  allSrc += fs.readFileSync('D:/project/Mahjong Frontline/src/core/' + f, 'utf8');
}
const unused = [];
for (const k of Object.keys(fieldCount)) {
  // 在代码里查找这个字段名
  const re = new RegExp('mods\\.' + k + '\\b|m\\.' + k + '\\b|mods\\[' + "'" + k + "'" + '\\]');
  if (!re.test(allSrc)) unused.push(k);
}
if (unused.length) {
  unused.forEach((k) => console.log('  ⚠ ' + k + ' 在 ' + fieldCount[k] + ' 件遗物里定义但代码未使用'));
} else {
  console.log('  ✓ 全部字段都有使用');
}

console.log('\n=== 12 种番型的 bonus 字段检查 ===');
const yakuSrc = fs.readFileSync('D:/project/Mahjong Frontline/src/core/yaku.js', 'utf8');
const battleSrc = fs.readFileSync('D:/project/Mahjong Frontline/src/core/battle.js', 'utf8');
const bonusFields = [...new Set([...yakuSrc.matchAll(/bonus: \{([^}]+)\}/g)].flatMap((m) => {
  return [...m[1].matchAll(/(\w+):/g)].map((x) => x[1]);
}))];
for (const bf of bonusFields) {
  const used = new RegExp('bonus\\.' + bf + '\\b').test(battleSrc) || new RegExp('bonus\\.' + bf + '\\b').test(yakuSrc);
  console.log('  ' + (used ? '✓' : '⚠') + ' ' + bf);
}
