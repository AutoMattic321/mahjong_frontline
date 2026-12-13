// 验证启动脚本能正确找到目标文件
const fs = require('fs');
const path = require('path');

const ROOT = 'D:/project/Mahjong Frontline';
let pass = 0, fail = 0;
const ok = (n, c, extra) => {
  if (c) { pass++; console.log('  ✓ ' + n); }
  else { fail++; console.log('  ✗ ' + n + (extra ? '  ' + extra : '')); }
};

console.log('=== 启动脚本验证 ===');

// 1. 开始游戏.bat 的内容与目标
const batPath = path.join(ROOT, '开始游戏.bat');
const bat = fs.readFileSync(batPath, 'utf8');
console.log('\n开始游戏.bat 内容:');
bat.split('\n').forEach((l) => { if (l.trim()) console.log('    ' + l.trim()); });

// 提取 bat 里引用的文件名
const quoted = [...bat.matchAll(/"([^"]+\.html)"/g)].map((m) => m[1]);
console.log('\n引用的文件:', quoted.join(', '));
for (const f of quoted) {
  ok('bat 引用的 ' + f + ' 存在', fs.existsSync(path.join(ROOT, f)));
}

// 2. 编码检查：bat 必须是「UTF-8 + chcp 65001」或「纯 ASCII」
const bytes = fs.readFileSync(batPath);
const hasBom = bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
const utf8 = bytes.toString('utf8');
const isValidUtf8 = Buffer.from(utf8, 'utf8').equals(bytes);
ok('bat 有 chcp 65001', bat.includes('chcp 65001'));
ok('bat 是合法 UTF-8（含中文但不是乱码）', isValidUtf8 && !/锟|�/.test(utf8),
  isValidUtf8 ? '' : '编码有问题');

// 3. start.bat
const sb = fs.readFileSync(path.join(ROOT, 'start.bat'), 'utf8');
ok('start.bat 引用 serve.js', sb.includes('serve.js'));
ok('serve.js 存在', fs.existsSync(path.join(ROOT, 'serve.js')));

// 4. index.html 引用的脚本都存在
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
console.log('\nindex.html 加载的脚本:', scripts.length, '个');
let missing = 0;
for (const s of scripts) {
  if (!fs.existsSync(path.join(ROOT, s))) {
    console.log('    ✗ 缺失 ' + s);
    missing++;
  }
}
ok('index.html 的所有脚本都存在', missing === 0, missing ? missing + ' 个缺失' : '');

// 5. 单文件版自包含
const single = fs.readFileSync(path.join(ROOT, '雀阵前线-单文件版.html'), 'utf8');
ok('单文件版没有外链 script src', !/<script\s+src=/.test(single));
ok('单文件版内联了素材', single.includes('MJF_TILE_DATA'));

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
