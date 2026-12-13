const fs = require('fs');
const M = require('../tests/lib').loadCore();

console.log('=== 交接文档声称的数据 vs 实际情况 ===');
const checks = [];

function check(label, claimed, actual) {
  const ok = String(claimed) === String(actual);
  checks.push({ label, claimed, actual, ok });
  console.log('  ' + (ok ? '✓' : '✗') + ' ' + label + ': 文档写 ' + claimed + '，实际 ' + actual);
}

check('版本', 'v1.41', 'v' + M.VERSION);
check('番型数', 65, M.YakuDB.all().length);
check('遗物数', 29, M.Content.RELIC_ORDER.length);
check('敌人数', 15, M.Content.ENEMY_ORDER.length);
check('牌师数', 6, Object.keys(M.Content.CHARACTERS).length);
check('随机事件数', 13, M.Events.EVENT_ORDER.length);
check('难度数', 3, M.Content.DIFFICULTY_ORDER.length);
check('花牌数', 8, M.Tiles.ALL_FLOWER_CODES.length);
check('牌池', 136, M.Tiles.buildWall().length);

// 事件选项总数
let opts = 0;
for (const id of M.Events.EVENT_ORDER) opts += M.Events.EVENTS[id].options.length;
check('事件选项总数', 37, opts);

// 番型列表项数：v1.13 起数据化在 yaku-db.js，不再从 codex 里数
check('番型列表项数', 65, M.YakuDB.all().length);

// 源码统计
let jsCount = 0, jsBytes = 0;
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = d + '/' + e.name;
    if (e.isDirectory()) walk(f);
    else if (e.name.endsWith('.js')) { jsCount++; jsBytes += fs.statSync(f).size; }
  }
}
walk('src');
check('源码文件数', 19, jsCount);
const kb = Math.round(jsBytes / 1024);
check('源码大小(KB)', 780, kb);

// 单文件版大小
const single = Math.round(fs.statSync('雀阵前线-单文件版.html').size / 1024 / 1024 * 100) / 100;
check('单文件版(MB)', 3.00, single);

// 截图 / 工具数
check('截图数', 59, fs.readdirSync('docs/screenshots').length);
check('工具脚本数', 69, fs.readdirSync('tools').filter(f => f.endsWith('.js')).length);

// CHANGELOG 行数
check('CHANGELOG 行数', 3294, fs.readFileSync('docs/文档/CHANGELOG.md', 'utf8').split('\n').length);

// 设计文档
const crypto = require('crypto');
const b = fs.readFileSync('docs/文档/游戏概念设计.md');
check('设计文档字节', 21852, b.length);
check('设计文档 SHA 前16', '3FB562B33A98B02A', crypto.createHash('sha256').update(b).digest('hex').toUpperCase().slice(0, 16));

const bad = checks.filter(c => !c.ok);
console.log('\n' + (bad.length === 0 ? '✓ 文档所有数据准确' : '✗ ' + bad.length + ' 项需要更新文档'));
if (bad.length) bad.forEach(c => console.log('  - ' + c.label + ': 应改为 ' + c.actual));
