/* 核对遗物描述里的数字是否与 mods 里的实际值一致。
 *
 * 只做「数字对数字」的启发式比对：
 *   描述里出现 N% → 要求 mods 里某个值等于 N/100（或 N）
 *   描述里出现 N（无百分号）→ 要求某个值等于 N
 * 这样能抓出「描述写 30%、实际 45%」这类飘移。
 * 纯文案型（没有数字）的描述跳过。
 */
const M = require('../tests/lib').loadCore();
const C = M.Content;

function numbersIn(text) {
  const out = [];
  // 先把「1/9」「2/4/6/8」这类牌点写法挖掉，避免当成加成值
  let cleaned = text.replace(/\d+(?:\/\d+)+/g, ' ');
  // v1.22：「每 100 金 +1.5%」里的 100 是换算档位，「最多 +30%」是上限，都不是 mods 里的加成值
  cleaned = cleaned.replace(/每\s*\d+\s*金/g, ' ');
  cleaned = cleaned.replace(/最多\s*\+?\d+(?:\.\d+)?%/g, ' ');
  const re = /(\d+(?:\.\d+)?)\s*(%|张|金|点|件|个|秒|层|回合|次)?/g;
  let m;
  while ((m = re.exec(cleaned))) {
    const unit = m[2] || '';
    // 秒 / 层 / 回合 / 个 / 件 / 次 这类是机制参数（写在代码里），不是 mods 里的加成值
    if (['秒', '层', '回合', '个', '件', '次'].indexOf(unit) >= 0) continue;
    out.push({ v: Number(m[1]), pct: unit === '%' });
  }
  return out;
}

function flatValues(obj, acc) {
  acc = acc || [];
  for (const k of Object.keys(obj || {})) {
    const v = obj[k];
    if (typeof v === 'number') acc.push(v);
    else if (v && typeof v === 'object') flatValues(v, acc);
  }
  return acc;
}

let bad = 0;
let checked = 0;
for (const id of Object.keys(C.RELICS)) {
  const r = C.RELICS[id];
  const vals = flatValues(r.mods);
  if (!vals.length) continue;
  const nums = numbersIn(r.desc || '');
  const problems = [];
  for (const n of nums) {
    const target = n.pct ? n.v / 100 : n.v;
    const hit = vals.some((v) => {
      // 负加成（如「其他花色 -18%」）取绝对值比对
      if (Math.abs(Math.abs(v) - target) < 0.005) return true; // 30% ↔ 0.30
      if (Math.abs(v - n.v) < 0.005) return true;              // 张/金/点 ↔ 原值
      return false;
    });
    if (!hit) problems.push(n.v + (n.pct ? '%' : ''));
  }
  checked++;
  if (problems.length) {
    bad++;
    console.log('✗ ' + r.name + '（' + id + '）');
    console.log('    desc: ' + r.desc);
    console.log('    mods: ' + JSON.stringify(r.mods));
    console.log('    对不上的数字: ' + problems.join(', '));
  }
}

console.log('\n核对 ' + checked + ' 件遗物');
if (!bad) console.log('✓ 遗物描述与 mods 实际值一致');
else { console.log('✗ ' + bad + ' 件描述与实际不符'); process.exitCode = 1; }
