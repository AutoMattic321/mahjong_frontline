/* 打包「雀阵前线」为 B站 Toy 可上传的目录 / zip
 * 用法：node tools/build-toy.js
 * 产物：dist-toy/（index.html + src/ + assets/）与 dist-toy.zip
 *
 * Toy 的要求（官方文档）：
 *   - 包根目录（或唯一一级子目录）里必须有 index.html
 *   - 入口 index.html 解压后 ≤ 1MB（硬限制，超了提交被拒 307000）
 *   - 页面跑在 /toy/<slug>/ 子路径下，资源必须用相对路径
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist-toy');
const ZIP = path.join(ROOT, 'dist-toy.zip');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.rmSync(ZIP, { force: true });
fs.mkdirSync(OUT, { recursive: true });

// 只带运行所需的文件：index.html + src + assets
fs.copyFileSync(path.join(ROOT, 'index.html'), path.join(OUT, 'index.html'));
copyDir(path.join(ROOT, 'src'), path.join(OUT, 'src'));
copyDir(path.join(ROOT, 'assets'), path.join(OUT, 'assets'));

// 检查入口体积（Toy 硬限制 1MB）
const entry = path.join(OUT, 'index.html');
const entrySize = fs.statSync(entry).size;
if (entrySize > 1024 * 1024) {
  console.error('入口 index.html 超过 1MB（' + (entrySize / 1024 / 1024).toFixed(2) + 'MB），Toy 会拒收');
  process.exit(1);
}

// 检查绝对路径引用（会导致 /toy/<slug>/ 下白屏）
const bad = [];
function scan(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) {
      scan(p);
      continue;
    }
    if (!/\.(js|html)$/.test(name)) continue;
    const text = fs.readFileSync(p, 'utf8');
    const m = text.match(/(?:src|href)\s*=\s*["']\/(?!\/)/g);
    if (m) bad.push(path.relative(OUT, p) + ' (' + m.length + ' 处)');
  }
}
scan(OUT);

// 打 zip（用系统 Compress-Archive，Node 无依赖）
try {
  execFileSync('powershell', ['-NoProfile', '-Command',
    `Compress-Archive -Path '${OUT}\\*' -DestinationPath '${ZIP}' -Force`], { stdio: 'inherit' });
} catch (e) {
  console.error('打 zip 失败（目录仍可用，可直接传文件夹）：' + e.message);
}

const sum = (dir) => fs.readdirSync(dir).reduce((acc, n) => {
  const p = path.join(dir, n);
  return acc + (fs.statSync(p).isDirectory() ? sum(p) : fs.statSync(p).size);
}, 0);

console.log('入口 index.html: ' + (entrySize / 1024).toFixed(1) + 'KB（上限 1024KB）');
console.log('包内总大小: ' + (sum(OUT) / 1024 / 1024).toFixed(2) + 'MB');
console.log('绝对路径引用: ' + (bad.length ? '发现 ' + bad.join('、') : '无'));
console.log('输出目录: ' + OUT);
if (fs.existsSync(ZIP)) console.log('输出 zip: ' + ZIP + '（' + (fs.statSync(ZIP).size / 1024 / 1024).toFixed(2) + 'MB）');
