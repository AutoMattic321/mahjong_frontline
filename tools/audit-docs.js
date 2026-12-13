/* 跨文档一致性审计（v1.20）
 *
 * 目标：同一件事实在多份文档里出现时，不能互相矛盾，也不能和代码不符。
 * 检查两类：
 *   A. 文档里写的关键数字（番种数 / 遗物数 / 敌人 / 事件 / 席位 / 版本 …）vs 代码
 *   B. 同一份文档里自相矛盾的说法（同一指标写出两个不同数字）
 *
 * 只做「能机器判定」的部分；措辞层面的人工检查仍在 review 时做。
 */
const fs = require('fs');
const path = require('path');
const R = path.resolve(__dirname, '..');
const M = require('../tests/lib').loadCore();
const C = M.Content;

/* ---------- 代码里的真值 ---------- */
const TRUTH = {
  番种数: M.YakuDB.all().length,
  役满数: M.YakuDB.all().filter((y) => y.tier === '役满').length,
  遗物数: Object.keys(C.RELICS).length,
  敌人数: C.ENEMY_ORDER.length,
  首领数: Object.keys(C.ENEMIES).filter((id) => C.ENEMIES[id].kind === 'boss').length,
  牌师数: Object.keys(C.CHARACTERS).length,
  事件数: M.Events.EVENT_ORDER.length,
  选项数: M.Events.EVENT_ORDER.reduce((n, id) => n + M.Events.EVENTS[id].options.length, 0),
  难度数: C.DIFFICULTY_ORDER.length,
  地图数: C.MAP_ORDER.length,
  解锁数: (M.Save.UNLOCK_RULES || []).length,
  成就数: (M.Save.ACHIEVEMENTS || []).length,
  版本: 'v' + M.VERSION,
};

const DOCS = [
  'docs/文档/README.md',
  'docs/文档/交接文档.md',
  'docs/文档/上手指南.md',
  'docs/文档/文档索引.md',
  'docs/文档/技术总结报告.md',
];

/* 每条规则：[文档, 正则（含一个捕获组=数字）, 期望值, 说明]
 * 只在文档里出现该句式时才校验，避免误报。 */
const RULES = [
  [/共 \*\*(\d+) 种番型\*\*/g, TRUTH.番种数, '番型总数'],
  [/共 (\d+) 种番型/g, TRUTH.番种数, '番型总数'],
  [/\| 番型 \| (\d+) 种 \|/g, TRUTH.番种数, '番型总数'],
  [/\| 遗物 \| (\d+) 件/g, TRUTH.遗物数, '遗物总数'],
  [/\| 敌人 \| (\d+) 种 \|/g, TRUTH.敌人数, '敌人种数'],
  [/\| 首领 \| (\d+) 个 \|/g, TRUTH.首领数, '首领数'],
  [/\| 牌师 \| (\d+) 位 \|/g, TRUTH.牌师数, '牌师数'],
  [/\| 随机事件 \| (\d+) 种/g, TRUTH.事件数, '事件种数'],
  [/\| 难度 \| (\d+) 档 \|/g, TRUTH.难度数, '难度档数'],
  [/所述 (\d+) 种随机事件/g, TRUTH.事件数, '事件种数'],
  [/共 (\d+) 种随机事件/g, TRUTH.事件数, '事件种数'],
  [/(\d+) 种随机事件（含/g, TRUTH.事件数, '事件种数'],
  [/\*\*(\d+) 种\*\*（国标/g, TRUTH.番种数, '番种数（交接文档 2.1）'],
  [/\| 番型 \| (\d+) 种（国标/g, TRUTH.番种数, '番种数（交接文档 2.1）'],
];

let bad = 0;

/* 带 <!-- HISTORICAL: ... --> 标记的文档是历史快照，数字按当时版本写，
 * 不该和当前代码对齐（改它等于篡改历史记录）。这类文档跳过 A/B 两组检查。 */
function isHistorical(text) {
  return /<!--\s*HISTORICAL/i.test(text);
}

console.log('=== A. 文档数字 vs 代码 ===');
for (const rel of DOCS) {
  const p = path.join(R, rel);
  if (!fs.existsSync(p)) continue;
  const text = fs.readFileSync(p, 'utf8');
  if (isHistorical(text)) { console.log('· ' + rel + '（历史快照，跳过）'); continue; }
  for (const [re, expect, label] of RULES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const got = Number(m[1]);
      if (got !== expect) {
        bad++;
        const lineNo = text.slice(0, m.index).split('\n').length;
        console.log('✗ ' + rel + ':' + lineNo + '  ' + label + ' 写 ' + got + '，实际 ' + expect + '  →「' + m[0].slice(0, 40) + '」');
      }
    }
  }
}
if (!bad) console.log('✓ 抽查的文档数字都与代码一致');

/* ---------- B. 明显自相矛盾的句式 ---------- */
console.log('\n=== B. 内部矛盾（同一文档里同一指标两个值） ===');
let bad2 = 0;
const CONTRADICT = [
  { label: '番型总数', re: /(\d+) 种番型/g },
  { label: '遗物总数', re: /(\d+) 件遗物/g },
];
for (const rel of DOCS) {
  const p = path.join(R, rel);
  if (!fs.existsSync(p)) continue;
  const text = fs.readFileSync(p, 'utf8');
  if (isHistorical(text)) continue;
  for (const c of CONTRADICT) {
    c.re.lastIndex = 0;
    const vals = new Map();
    let m;
    while ((m = c.re.exec(text))) {
      const v = Number(m[1]);
      const lineNo = text.slice(0, m.index).split('\n').length;
      if (!vals.has(v)) vals.set(v, lineNo);
    }
    if (vals.size > 1) {
      bad2++;
      console.log('✗ ' + rel + ' 的「' + c.label + '」出现多个值：' +
        Array.from(vals.entries()).map(([v, l]) => v + '(第' + l + '行)').join('、'));
    }
  }
}
if (!bad2) console.log('✓ 没发现同一文档内的同类矛盾');

/* ---------- C. 已被移除 / 已改名的事物不该再出现 ---------- */
console.log('\n=== C. 已废弃名词 ===');
const DEAD = [
  { word: '百万石', why: 'v1.13 已移除的地方役' },
  { word: '二连刻', why: 'v1.17 已移除的自造番种' },
  { word: '三色三顺', why: 'v1.17 已移除的自造番种' },
  { word: '只看役满', why: 'v1.19 已删除的筛选按钮' },
];
let bad3 = 0;
for (const rel of DOCS) {
  const p = path.join(R, rel);
  if (!fs.existsSync(p)) continue;
  const text = fs.readFileSync(p, 'utf8');
  for (const d of DEAD) {
    let idx = text.indexOf(d.word);
    while (idx >= 0) {
      const lineNo = text.slice(0, idx).split('\n').length;
      const line = text.split('\n')[lineNo - 1] || '';
      // CHANGELOG 式「历史说明」放行：同一行出现「已移除 / 已删 / v1.x」时视为正常提及
      const isHistorical = /已移除|已删|移除|v1\.\d/.test(line);
      if (!isHistorical) {
        bad3++;
        console.log('✗ ' + rel + ':' + lineNo + ' 出现已废弃名词「' + d.word + '」（' + d.why + '）');
      }
      idx = text.indexOf(d.word, idx + 1);
    }
  }
}
if (!bad3) console.log('✓ 没有残留的废弃名词');

const total = bad + bad2 + bad3;
console.log('\n' + (total ? '✗ 共 ' + total + ' 处需要修正' : '✓ 文档整体一致'));
process.exitCode = total ? 1 : 0;
