/* v1.25 回归：多存档位 / 删除存档 / 旧存档迁移 / 遗物解锁自愈。
 * 玩家反馈「获得过却显示未获得」+ 要求多存档位与删除。
 */
'use strict';
const M = require('../tests/lib').loadCore();
const S = M.Save;
const Content = M.Content;

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : ''));
  }
}
function group(title) {
  console.log('\n【' + title + '】');
}

// 用注入的内存存储做隔离
function fakeStorage(init) {
  const mem = Object.assign({}, init || {});
  return {
    _mem: mem,
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => {
      mem[k] = String(v);
    },
    removeItem: (k) => {
      delete mem[k];
    },
  };
}

/* ---------------- 1. 槽位基本行为 ---------------- */
group('多存档位');
{
  S.setStorage(fakeStorage());
  ok('默认 3 个槽位', S.SLOT_COUNT === 3, S.SLOT_COUNT);
  ok('默认使用 0 号槽', S.activeSlot() === 0, S.activeSlot());
  for (let i = 0; i < 3; i++) S.reset(i);
  ok('清空后三个槽都为空', S.slots().every((s) => s.empty), S.slots().map((s) => s.empty));

  S.setActiveSlot(0);
  S.recordRun({ win: true, round: 15, han: 7, kills: 210 });
  const s0 = S.slotInfo(0);
  ok('0 号槽写入成功', !s0.empty && s0.runs === 1 && s0.wins === 1, s0);
  ok('1 号槽仍是空的', S.slotInfo(1).empty, S.slotInfo(1));

  S.setActiveSlot(2);
  ok('切到 2 号槽后数据为空', S.load().runs === 0, S.load().runs);
  S.recordRun({ win: false, round: 6, kills: 20 });
  ok('2 号槽独立记录', S.slotInfo(2).runs === 1 && S.slotInfo(2).wins === 0, S.slotInfo(2));
  S.setActiveSlot(0);
  ok('切回 0 号槽数据还在', S.load().runs === 1 && S.load().wins === 1, S.load().runs);

  // 删除非当前槽
  S.deleteSlot(2);
  ok('删除 2 号槽后为空', S.slotInfo(2).empty, S.slotInfo(2));
  ok('删除不影响 0 号槽', S.slotInfo(0).runs === 1, S.slotInfo(0));
  ok('当前槽仍是 0', S.activeSlot() === 0, S.activeSlot());

  // 删除当前槽
  S.deleteSlot(0);
  ok('删除当前槽后回到空存档', S.load().runs === 0 && S.slotInfo(0).empty, S.slotInfo(0));
}

/* ---------------- 2. 旧存档迁移 ---------------- */
group('旧单存档迁移');
{
  const legacySave = {
    version: 1,
    runs: 4,
    wins: 2,
    bestRound: 15,
    bestWave: 12,
    bestHan: 8,
    totalKills: 420,
    characters: ['novice', 'gatekeeper', 'stargazer', 'artisan', 'breaker', 'lucky'],
    difficulties: ['easy', 'normal', 'hard'],
    modes: ['standard', 'endless'],
    handBonus: 2,
    shopBonus: 1,
    maps: ['arena', 'cross', 'serpent'],
    relics: ['zhenyan', 'jinzhongzhao', 'liulian', 'baoxin', 'zhengfa'],
    achievements: [],
  };
  const st = fakeStorage({ 'mjf.save.v1': JSON.stringify(legacySave) });
  S.setStorage(st);
  const s = S.load();
  ok('旧存档迁到 0 号槽', s.runs === 4 && s.wins === 2, s.runs);
  ok('旧键已删除（避免删档后复活）', st.getItem('mjf.save.v1') === null);
  ok('迁移后 0 号槽有数据', !S.slotInfo(0).empty, S.slotInfo(0));
}

/* ---------------- 3. 遗物解锁自愈 ---------------- */
group('遗物解锁：历史存档缺项自愈');
{
  const legacy = {
    version: 1,
    runs: 5,
    wins: 2,
    bestRound: 15,
    bestWave: 0,
    bestHan: 8,
    totalKills: 420,
    characters: ['novice'],
    difficulties: ['easy', 'normal'],
    modes: ['standard'],
    handBonus: 0,
    shopBonus: 0,
    maps: ['arena'],
    relics: [], // 缺项：明明解锁过，但列表空了
    achievements: ['relic_pool_1', 'relic_pool_2'],
  };
  const st = fakeStorage({ 'mjf.save.v1.slot0': JSON.stringify(legacy) });
  S.setStorage(st);
  const s = S.load();
  const list = S.unlockedRelicList();
  const want = ['zhenyan', 'jinzhongzhao', 'liulian', 'baoxin', 'zhengfa'];
  ok('5 件锁定遗物都判定为已解锁', want.every((id) => list.indexOf(id) >= 0), list);
  S.checkUnlocks(s);
  S.save(s);
  ok('checkUnlocks 把缺的遗物补回存档', want.every((id) => s.relics.indexOf(id) >= 0), s.relics);
  ok('补完后仍在解锁列表里', want.every((id) => S.unlockedRelicList().indexOf(id) >= 0), S.unlockedRelicList());
  ok('未达标的遗物规则不会误给（bestHan 6 已满足，这里检查 grants 数量）', S.unlockedRelicList().length === 5, S.unlockedRelicList());
}

/* ---------------- 4. 局外成长规则完整性 ---------------- */
group('局外成长规则');
{
  S.setStorage(fakeStorage());
  const relicRules = S.UNLOCK_RULES.filter((r) => r.kind === 'relic');
  // v1.26：遗物池 2 条 + 金币/控制/对子刻子 7 条 = 9 条
  ok('9 条遗物解锁规则', relicRules.length === 9, relicRules.length);
  ok('规则授予的遗物与 RELIC_LOCKED 完全一致', (() => {
    const grants = relicRules.reduce((a, r) => a.concat(r.grants || []), []);
    const uniq = [...new Set(grants)];
    return uniq.length === Content.RELIC_LOCKED.length && Content.RELIC_LOCKED.every((id) => uniq.indexOf(id) >= 0);
  })(), { grants: relicRules.reduce((a, r) => a.concat(r.grants || []), []), locked: Content.RELIC_LOCKED });
  ok('通关/击杀/番数都能推进成长', (() => {
    S.recordRun({ win: true, round: 15, han: 8, kills: 260 });
    const list = S.unlockedRelicList();
    return list.length === 5;
  })());
}

console.log('\n==================================================');
console.log('通过 ' + pass + ' / ' + (pass + fail) + (fail ? '（失败 ' + fail + '）' : ''));
process.exit(fail ? 1 : 0);
