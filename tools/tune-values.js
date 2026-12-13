/* 一次性数值调整脚本：按行位置精准改 ROUNDS 的 hpMul 与首领血量 */
'use strict';
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '..', 'src', 'core', 'content.js');
let src = fs.readFileSync(file, 'utf8');

const HP = [1.0, 1.15, 1.35, 1.6, 1.9, 2.9, 3.8, 4.9, 6.3, 7.8, 9.9, 11.1, 12.4, 13.9, 15.4];
let idx = 0;
src = src.replace(/\{ n: (\d+), act: \d+, hpMul: [\d.]+, gold: (\d+), name: '([^']*)'/g, (m, n, gold, name) => {
  const v = HP[idx++] != null ? HP[idx - 1] : 1;
  return `{ n: ${n}, act: ${Math.ceil(idx / 5)}, hpMul: ${v}, gold: ${gold}, name: '${name}'`;
});

// 首领血量（首领不吃回合倍率）
const bossHp = { shuffle: 3400, breaker: 9800, thirteen: 26000 };
for (const [id, hp] of Object.entries(bossHp)) {
  const re = new RegExp(`(id: '${id}', name: '[^']+', kind: 'boss'[^\\n]*?\\n\\s*hp: )\\d+`);
  if (re.test(src)) src = src.replace(re, (m, pre) => pre + hp);
  else console.log('boss hp patch missed:', id);
}

fs.writeFileSync(file, src, 'utf8');
console.log('patched rounds:', idx);
