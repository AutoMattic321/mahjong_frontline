// 验证交接文档里的「30 秒上手」和「代码怎么读」是否属实
const fs = require('fs');
const path = require('path');
const ROOT = 'D:/project/Mahjong Frontline';

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  ' + e : '')); } };

console.log('=== 验证交接文档的可操作性 ===');

// 1. 交付物存在
const artifacts = [
  ['雀阵前线-单文件版.html', '单文件版'],
  ['开始游戏.bat', '启动器'],
  ['index.html', '开发入口'],
  ['docs/文档/游戏概念设计.md', '设计基准'],
  ['docs/文档/README.md', '项目说明'],
  ['docs/文档/上手指南.md', '新手指南'],
  ['docs/文档/CHANGELOG.md', '版本历史'],
  ['docs/文档/技术总结报告.md', '技术报告'],
  ['docs/文档/交接文档.md', '交接文档'],
];
console.log('\n[1] 交付物');
for (const [f, label] of artifacts) {
  const full = path.join(ROOT, f);
  const exists = fs.existsSync(full) && fs.statSync(full).size > 0;
  ok(label + ' 存在且非空', exists, exists ? '' : '缺失');
}

// 2. 「代码怎么读」里列的 7 个文件都存在
console.log('\n[2] 代码阅读顺序里的文件');
const readOrder = [
  'src/core/tiles.js', 'src/core/combos.js', 'src/core/yaku.js',
  'src/core/battle.js', 'src/core/game.js', 'src/core/content.js', 'src/main.js',
];
for (const f of readOrder) {
  ok(f, fs.existsSync(path.join(ROOT, f)));
}

// 3. 文档里提到的小文件也存在
console.log('\n[3] 其它模块');
for (const f of ['src/core/events.js', 'src/core/save.js', 'src/core/mods.js', 'src/core/ai.js', 'src/core/rng.js', 'src/render/codex.js', 'src/audio/sfx.js']) {
  ok(f, fs.existsSync(path.join(ROOT, f)));
}

// 4. 架构描述与实际一致：core 必须 DOM-free
console.log('\n[4] core/ 是否真的 DOM-free（铁律 3）');
const coreFiles = fs.readdirSync(path.join(ROOT, 'src/core')).filter(f => f.endsWith('.js'));
const domViolations = [];
for (const f of coreFiles) {
  const src = fs.readFileSync(path.join(ROOT, 'src/core', f), 'utf8');
  // 去掉注释和字符串后检查
  const stripped = src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/'[^']*'/g, "''")
    .replace(/"[^"]*"/g, '""')
    .replace(/`[^`]*`/g, '``');
  // 允许的降级写法：root.localStorage / root.document（带判空探测）
  // 违规的是裸用 document. / window. / getContext
  const allowedPatterns = [/root\.localStorage/g, /root\.document/g, /root\.MJF_TILE_DATA/g];
  let check = stripped;
  for (const p of allowedPatterns) check = check.replace(p, 'ALLOWED');
  for (const bad of ['document.', 'window.', 'canvas.', 'getContext', 'localStorage']) {
    if (check.includes(bad)) {
      domViolations.push(f + ' 引用了 ' + bad);
    }
  }
}
ok('core/ 全部 DOM-free', domViolations.length === 0, domViolations.join('; '));

// 5. 14 席硬上限（铁律 1）
console.log('\n[5] 14 席硬上限（铁律 1）');
const M = require(path.join(ROOT, 'tests/lib')).loadCore();
const G = M.Content.GROWTH;
ok('maxSlots 是 14', G.maxSlots === 14, '实际 ' + G.maxSlots);
ok('没有扩容接口', typeof new M.Run({ seed: 1, characterId: 'novice' }).buyExpandSlot === 'undefined');
// 检查内容表里没有跑到 15 席的配置
const contentSrc = fs.readFileSync(path.join(ROOT, 'src/core/content.js'), 'utf8');
ok('content.js 里没有 expandSlot 配置', !contentSrc.includes('expandSlot'));

// 6. 设计文档未修改（铁律 2）
console.log('\n[6] 设计文档未修改（铁律 2）');
const crypto = require('crypto');
const b = fs.readFileSync(path.join(ROOT, 'docs/文档/游戏概念设计.md'));
const sha = crypto.createHash('sha256').update(b).digest('hex').toUpperCase().slice(0, 16);
ok('SHA256 前 16 位是 3FB562B33A98B02A', sha === '3FB562B33A98B02A', sha);
ok('大小 21852 字节', b.length === 21852, b.length + ' 字节');

// 7. 文档提到的关键函数真实存在
console.log('\n[7] 文档提到的关键实现');
const gameSrc = fs.readFileSync(path.join(ROOT, 'src/core/game.js'), 'utf8');
// v1.7：合并逻辑重写，统一入口换成 mergeScan + _execDrop
ok('mergeScan 存在（v1.7 就地合并扫描）', gameSrc.includes('mergeScan()'));
ok('_execDrop 存在（统一落子入口）', gameSrc.includes('_execDrop('));
ok('_planWindow 存在（合并格子规划）', gameSrc.includes('_planWindow('));
const yakuSrc = fs.readFileSync(path.join(ROOT, 'src/core/yaku.js'), 'utf8');
ok('diagnose 存在', yakuSrc.includes('function diagnose'));
ok('hints 存在', yakuSrc.includes('function hints'));
const spSrc = fs.readFileSync(path.join(ROOT, 'src/render/sprites.js'), 'utf8');
ok('prerenderTiles 存在', spSrc.includes('function prerenderTiles'));
ok('花牌走程序化（z7 也走）', spSrc.includes("if (c === 'z7') return null"));
const combosSrc = fs.readFileSync(path.join(ROOT, 'src/core/combos.js'), 'utf8');
ok('癞子判定 classifyWithJokers 存在', combosSrc.includes('classifyWithJokers'));

// 8. 单文件版能独立跑（不依赖外部文件）
console.log('\n[8] 单文件版自包含');
const single = fs.readFileSync(path.join(ROOT, '雀阵前线-单文件版.html'), 'utf8');
ok('内联了素材数据', single.includes('MJF_TILE_DATA'));
ok('内联了 core 脚本', single.includes('MJF.Run = Run') || single.includes('MJF.Run='));
ok('没有外链 script src', !/<script\s+src=/.test(single));

// 9. 目录结构：文档归档 + 根目录只有启动脚本
console.log('\n[9] 目录结构');
const ROOT2 = 'D:/project/Mahjong Frontline';
const docsInFolder = ['游戏概念设计.md', 'README.md', 'CHANGELOG.md', '技术总结报告.md', '上手指南.md', '交接文档.md'];
for (const f of docsInFolder) {
  ok('docs/文档/' + f, fs.existsSync(path.join(ROOT2, 'docs/文档', f)));
}
// 根目录不应再有 .md / .txt
const rootFiles = fs.readdirSync(ROOT2).filter((x) => fs.statSync(path.join(ROOT2, x)).isFile());
// README.md 是 GitHub 仓库门面，放根目录属于预期
const strayDocs = rootFiles.filter((x) => /\.(md|txt)$/.test(x) && x !== 'README.md');
ok('根目录没有散落的文档', strayDocs.length === 0, strayDocs.join(', '));
// 根目录的启动脚本与入口
for (const f of ['开始游戏.bat', 'start.bat', 'index.html', 'serve.js', '雀阵前线-单文件版.html']) {
  ok('根目录有 ' + f, rootFiles.includes(f));
}

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
