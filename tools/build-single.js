/* 构建单文件版：内联所有 js + 把 assets/tiles/*.png 转成 data URL 内联
 * 用法：node tools/build-single.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

// ---- 1) 把牌面图片打包成 data URL 映射，注入到 sprites.js 之前 ----
const tileDir = path.join(ROOT, 'assets', 'tiles');
const map = {};
let totalBytes = 0;
if (fs.existsSync(tileDir)) {
  for (const f of fs.readdirSync(tileDir)) {
    if (!f.endsWith('.png')) continue;
    const buf = fs.readFileSync(path.join(tileDir, f));
    totalBytes += buf.length;
    map[f.replace(/\.png$/, '')] = 'data:image/png;base64,' + buf.toString('base64');
  }
}
const inlineScript =
  '<script>/* 内联牌面素材（公有领域 CC0，原图 600x800 PNG） */\n' +
  'window.MJF_TILE_DATA = ' +
  JSON.stringify(map) +
  ';\n</script>';

let out = html;
let count = 0;
out = out.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
  const p = path.join(ROOT, src);
  if (!fs.existsSync(p)) {
    console.warn('缺少脚本:', src);
    return m;
  }
  let code = fs.readFileSync(p, 'utf8');
  code = code.replace(/<\/script>/gi, '<\\/script>');
  // 在 sprites.js 之前插入内联素材
  const pre = /render\/sprites\.js$/.test(src) ? inlineScript + '\n' : '';
  count++;
  return pre + '<script>/* ===== ' + src + ' ===== */\n' + code + '\n</script>';
});

const outDir = path.join(ROOT, 'dist');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir);
const outFile2 = path.join(ROOT, '雀阵前线-单文件版.html');
fs.writeFileSync(outFile2, out, 'utf8');
fs.writeFileSync(path.join(outDir, '雀阵前线.html'), out, 'utf8');

console.log('已内联 ' + count + ' 个脚本 + ' + Object.keys(map).length + ' 张牌面图片');
console.log('图片原始大小 ' + (totalBytes / 1024).toFixed(0) + 'KB');
console.log('输出 ' + outFile2);
console.log('总大小 ' + (Buffer.byteLength(out, 'utf8') / 1024 / 1024).toFixed(2) + ' MB');
