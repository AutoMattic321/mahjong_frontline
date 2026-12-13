/* 核对「图鉴里的效果描述」是否与「检测代码里真正生效的 bonus」一致。
 *
 * 玩家要求「确保所有牌型与遗物等的实际效果与描述一致」。
 * 做法：从 yaku.js 里按 key 抓出 bonus 字面量，从 yaku-db.js 里抓 eff 文本，
 * 再比对两边的数字。
 *
 * 跳过 dynamic（箭刻 / 风刻 / 幺九刻 是按组数累加的）。
 */
const fs = require('fs');
const path = require('path');
const R = path.resolve(__dirname, '..');

const yakuSrc = fs.readFileSync(path.join(R, 'src/core/yaku.js'), 'utf8');
const M = require('../tests/lib').loadCore();
const DB = M.YakuDB;

// 从 yaku.js 里抓 { key: 'xxx', ... bonus: { ... } }
// 注意 key 里可能有大小写混写（如 sanshokuDoukou），正则必须带上 A-Z
const bonusByKey = {};
{
  const re = /key: '([A-Za-z]+)',[\s\S]{0,500}?bonus: \{([^}]*)\}/g;
  let m;
  while ((m = re.exec(yakuSrc))) {
    const key = m[1];
    const body = m[2];
    const obj = {};
    for (const pair of body.split(',')) {
      const kv = pair.split(':');
      if (kv.length !== 2) continue;
      const k = kv[0].trim();
      const v = kv[1].trim();
      if (v === 'true') obj[k] = true;
      else if (v === 'false') obj[k] = false;
      else if (!isNaN(Number(v))) obj[k] = Number(v);
    }
    // 同一个 key 可能出现多次（不同分支），保留第一个
    if (!bonusByKey[key]) {
      // suitBonus 是计算键名的对象（{ [suit]: 0.18 }），普通解析拿不到，单独抓
      if (/suitBonus/.test(body)) {
        const nums = body.match(/(\d+(?:\.\d+)?)/g);
        if (nums && nums.length) obj.suitBonus = Number(nums[nums.length - 1]);
      }
      bonusByKey[key] = obj;
    }
  }
}

// 从 eff 文本里抓数字声明
function claims(eff) {
  const out = {};
  let m;
  // 「全场伤害 +N%」「伤害 +N%」→ dmgMul；「该花色伤害 +N%」→ suitBonus
  const suit = /该花色伤害\s*\+(\d+(?:\.\d+)?)%/g;
  while ((m = suit.exec(eff))) out.suitBonus = Number(m[1]) / 100;
  const dmg = /(?<!该花色)伤害\s*\+(\d+(?:\.\d+)?)%/g;
  while ((m = dmg.exec(eff))) out.dmgMul = Number(m[1]) / 100;
  const aspd = /攻速\s*\+(\d+(?:\.\d+)?)%/g;
  while ((m = aspd.exec(eff))) out.aspdMul = Number(m[1]) / 100;
  // 「真伤 +N%」→ trueDmg；「箭牌/字牌真伤 +N%」→ dragonTrue
  const dragon = /(?:箭牌|字牌)真伤\s*\+(\d+(?:\.\d+)?)%/g;
  while ((m = dragon.exec(eff))) out.dragonTrue = Number(m[1]) / 100;
  const tru = /(?<!箭牌)(?<!字牌)真伤\s*\+(\d+(?:\.\d+)?)%/g;
  while ((m = tru.exec(eff))) out.trueDmg = Number(m[1]) / 100;
  const rng = /射程\s*\+(\d+(?:\.\d+)?)/g;
  while ((m = rng.exec(eff))) out.rangeAdd = Number(m[1]);
  const eli = /(?:对精英与?首领|对精英首领|对精英与首领)[^+]*\+(\d+)%/g;
  while ((m = eli.exec(eff))) out.eliteDmg = Number(m[1]) / 100;
  // 「破甲 35%」与「附带 30% 破甲」两种写法都要认
  const brk1 = /破甲\s*(\d+(?:\.\d+)?)%/g;
  while ((m = brk1.exec(eff))) out.armorBreak = Number(m[1]) / 100;
  const brk2 = /(\d+(?:\.\d+)?)%\s*破甲/g;
  while ((m = brk2.exec(eff))) out.armorBreak = Number(m[1]) / 100;
  const gold = /金币\s*\+(\d+)%/g;
  while ((m = gold.exec(eff))) out.goldMul = Number(m[1]) / 100;
  // v1.22：三元改成「每 100 金 +N% 伤害」→ goldDmgPer100
  const goldDmg = /每\s*100\s*金\s*\+(\d+(?:\.\d+)?)%\s*伤害/g;
  while ((m = goldDmg.exec(eff))) out.goldDmgPer100 = Number(m[1]) / 100;
  // v1.23：番型独有的机制（弹射 / 爆炸 / 中毒 / 吸血 / 减速 / 眩晕）
  const bounce = /弹射[^（）]*（(\d+)%）/g;
  while ((m = bounce.exec(eff))) out.bounceChance = Number(m[1]) / 100;
  const explode = /爆炸（(\d+)%）/g;
  while ((m = explode.exec(eff))) out.explodeChance = Number(m[1]) / 100;
  const poison = /中毒（(\d+)%）/g;
  while ((m = poison.exec(eff))) out.poisonChance = Number(m[1]) / 100;
  const lifesteal = /吸血\s*(\d+(?:\.\d+)?)%/g;
  while ((m = lifesteal.exec(eff))) out.lifesteal = Number(m[1]) / 100;
  const slow = /减速（(\d+)%）/g;
  while ((m = slow.exec(eff))) out.slowV = Number(m[1]) / 100;
  const stunC = /眩晕概率\s*\+(\d+)%/g;
  while ((m = stunC.exec(eff))) out.stunChanceAdd = Number(m[1]) / 100;
  const stunD = /眩晕时长\s*\+(\d+)%/g;
  while ((m = stunD.exec(eff))) out.stunDurMul = Number(m[1]) / 100;
  return out;
}

/* 字段对应：描述里说的和 bonus 里存的可能叫法不同 */
function actualOf(b, field) {
  if (field === 'suitBonus') {
    if (b.suitBonus == null) return null;
    // 解析出来的是数字（代表值）；真身是 { suit: v } 对象
    if (typeof b.suitBonus === 'number') return b.suitBonus;
    const vals = Object.values(b.suitBonus);
    return vals.length ? Math.max.apply(null, vals) : null;
  }
  return b[field] == null ? null : b[field];
}

const FIELDS = [
  'dmgMul', 'suitBonus', 'aspdMul', 'trueDmg', 'dragonTrue', 'rangeAdd', 'eliteDmg', 'armorBreak', 'goldMul',
  'goldDmgPer100', 'bounceChance', 'explodeChance', 'poisonChance', 'lifesteal', 'slowV', 'stunChanceAdd', 'stunDurMul',
];
let bad = 0;
let checked = 0;
const missing = [];
const rows = [];

for (const y of DB.all()) {
  if (y.dynamic) continue;
  const b = bonusByKey[y.key];
  if (!b) { missing.push(y.key + '/' + y.name); continue; }
  const c = claims(y.eff);
  checked++;
  const diffs = [];
  for (const f of FIELDS) {
    const claimed = c[f];
    const actual = actualOf(b, f);
    if (claimed == null && actual == null) continue;
    if (claimed == null && actual != null) { diffs.push(f + '：描述没写，实际 ' + actual); continue; }
    if (claimed != null && actual == null) { diffs.push(f + '：描述写 ' + claimed + '，实际没有'); continue; }
    if (Math.abs(claimed - actual) > 0.005) diffs.push(f + '：描述 ' + claimed + ' ≠ 实际 ' + actual);
  }
  if (diffs.length) {
    bad++;
    rows.push(y.name + '（' + y.key + '）\n    eff: ' + y.eff + '\n    ' + diffs.join('\n    '));
  }
}

console.log('核对 ' + checked + ' 个番种（dynamic 与无 bonus 的跳过）');
if (missing.length) console.log('代码里找不到 bonus 的：' + missing.join(', '));
if (!bad) {
  console.log('✓ 番型效果描述与实际加成一一致');
} else {
  console.log('✗ ' + bad + ' 个不一致：\n');
  rows.forEach((r) => console.log('  ' + r + '\n'));
  process.exitCode = 1;
}
