// 检查 docs/文档/ 里所有 markdown 的相对链接是否有效
const fs = require('fs');
const path = require('path');

const DOC_DIR = 'D:/project/Mahjong Frontline/docs/文档';
const ROOT = 'D:/project/Mahjong Frontline';

const files = fs.readdirSync(DOC_DIR).filter((f) => f.endsWith('.md'));
let broken = 0;
let total = 0;

for (const f of files) {
  const full = path.join(DOC_DIR, f);
  const src = fs.readFileSync(full, 'utf8');
  // 匹配 [text](target) 形式
  const links = [...src.matchAll(/\[([^\]]*)\]\(([^)]+)\)/g)];
  for (const m of links) {
    const target = m[2];
    // 跳过外部链接与锚点
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    total++;
    // 相对本文件解析
    const resolved = path.resolve(DOC_DIR, target.split('#')[0]);
    if (!fs.existsSync(resolved)) {
      // 也试试相对项目根
      const alt = path.resolve(ROOT, target.split('#')[0]);
      if (!fs.existsSync(alt)) {
        console.log('  ✗ ' + f + ' → ' + target + '（不存在）');
        broken++;
      } else {
        console.log('  ⚠ ' + f + ' → ' + target + '（只在项目根存在）');
      }
    }
  }
}

console.log('\n检查 ' + files.length + ' 个文档，' + total + ' 个相对链接');
console.log(broken === 0 ? '✓ 无断链' : '✗ ' + broken + ' 个断链');
