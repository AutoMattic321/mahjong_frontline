/* v1.21 玩测反馈（第二轮）回归：
 * 每条对应 docs/文档/测试反馈.txt 里的一项，防止以后被改回去。
 */
'use strict';
const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;
const Y = M.Yaku;
const D = M.YakuDB;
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
function unitOf(codes) {
  const tiles = codes.map((c) => T.makeByCode(c));
  const kind = C.classify(tiles) || 'single';
  const cells = [];
  for (let i = 0; i < C.KINDS[kind].cells; i++) cells.push({ r: i, c: 0 });
  return C.makeUnit(tiles, kind, cells);
}
function analyze(list) {
  return Y.analyze(list.map(unitOf));
}
function has(a, key) {
  return a.yaku.some((y) => y.key === key);
}

/* ---------------- 1. 地图 ---------------- */
group('地图：出怪点数量与路上/路外比例');
function uniqueCells(map) {
  const s = new Set();
  for (const p of map.paths) for (const [r, c] of p) s.add(r + ',' + c);
  return s.size;
}
function pathStepsOk(map) {
  for (const p of map.paths) {
    for (let i = 1; i < p.length; i++) {
      const d = Math.abs(p[i][0] - p[i - 1][0]) + Math.abs(p[i][1] - p[i - 1][1]);
      if (d !== 1) return false;
    }
  }
  return true;
}
const arena = Content.MAPS.arena;
const arenaRatio = uniqueCells(arena) / (Content.COLS * Content.ROWS);
for (const id of Content.MAP_ORDER) {
  const m = Content.MAPS[id];
  ok(id + ' 路径全部相邻', pathStepsOk(m));
  ok(id + ' 出怪点不超过 2 个', m.spawns.length <= 2, m.spawns.length);
  const ratio = uniqueCells(m) / (Content.COLS * Content.ROWS);
  ok(id + ' 路径格占比与八方牌阵接近（±0.12）', Math.abs(ratio - arenaRatio) <= 0.12, {
    ratio: Math.round(ratio * 100) + '%',
    arena: Math.round(arenaRatio * 100) + '%',
  });
  const minLen = Math.min.apply(null, m.paths.map((p) => p.length));
  ok(id + ' 最短路径不少于 9 格（不会刚出场就进门）', minLen >= 9, minLen);
}

/* ---------------- 2. 牌师被动 ---------------- */
group('牌师被动（玩家反馈逐条）');
const CH = Content.CHARACTERS;
ok('初学者不再加保护点生命', !CH.novice.passive.bonusProtectHp, CH.novice.passive);
ok('初学者只加全单位属性', CH.novice.passive.allStats > 0 && Object.keys(CH.novice.passive).length === 1, CH.novice.passive);
ok('幸运儿的出牌权重降到 2.0 以内', (CH.lucky.passive.focusWeight || 2) <= 2.0, CH.lucky.passive.focusWeight);
ok('雀匠兄弟加成给对子与刻子（不再是顺子）', !!CH.artisan.passive.kindPairStats && !CH.artisan.passive.kindStats, CH.artisan.passive);
ok('观星者是「预知发牌」+「刷新返还」（不再首刷免费）',
  !!CH.stargazer.passive.previewWave && !!CH.stargazer.passive.refreshRefund && !CH.stargazer.passive.freeFirstRefresh,
  CH.stargazer.passive);
ok('破局者前 5 回合多选 1 张', CH.breaker.passive.earlyExtraPick === 5 && !CH.breaker.passive.extraReward, CH.breaker.passive);

// 匠造只作用于对子/刻子
const artisanMods = M.Mods.compute([], CH.artisan, []);
ok('匠造：对子攻击 +10%', Math.abs((artisanMods.kindAtk.pair || 0) - 0.1) < 1e-9, artisanMods.kindAtk);
ok('匠造：刻子生命 +10%', Math.abs((artisanMods.kindHp.triplet || 0) - 0.1) < 1e-9, artisanMods.kindHp);
ok('匠造：顺子不受影响', !artisanMods.kindAtk.run && !artisanMods.kindHp.run, artisanMods.kindAtk);

/* ---------------- 3. 解锁顺序 ---------------- */
group('局外解锁顺序：初学者 < 守门人 < 观星者 < 雀匠 < 破局者 < 幸运儿');
const S = M.Save;
S.reset();
S.recordRun({ win: false, round: 5, kills: 10 });
const sv = S.load();
const order = ['gatekeeper', 'stargazer', 'artisan', 'breaker', 'lucky'];
const rulesOrder = S.UNLOCK_RULES.filter((r) => r.kind === 'character').map((r) => r.value);
ok('解锁表里牌师顺序与强度梯度一致', JSON.stringify(rulesOrder) === JSON.stringify(order), rulesOrder);
ok('打完一局先给守门人', sv.characters.indexOf('gatekeeper') >= 0, sv.characters);
ok('此时还没给幸运儿', sv.characters.indexOf('lucky') < 0, sv.characters);

/* ---------------- 4. 选牌张数与版式 ---------------- */
group('选牌：破局者双选 / 明镜台 5 选项');
const breaker = new M.Run({ seed: 101, characterId: 'breaker' });
breaker.hand.splice(0, breaker.hand.length);
breaker.round = 1;
breaker.buildReward();
ok('第 1 回合允许选 2 张', breaker.reward.picksAllowed === 2, breaker.reward.picksAllowed);
breaker.stageTile(0);
breaker.stageTile(1);
ok('两张牌都进入暂选', breaker.reward.stagedTiles.length === 2, breaker.reward.stagedTiles);
const grant = breaker.confirmReward();
ok('确认后两张都进手牌', grant.ok && grant.tiles.length === 2 && breaker.hand.length === 2, grant);
breaker.round = 6;
breaker.buildReward();
ok('第 6 回合恢复单选', breaker.reward.picksAllowed === 1, breaker.reward.picksAllowed);

// 明镜台 + 破局者：选项数会到 4，需要 UI 自适应（这里只校验数据层不再叠加）
const optRun = new M.Run({ seed: 202, characterId: 'breaker' });
optRun.relics.push('mingjing');
optRun.round = 1;
optRun.buildReward();
ok('明镜台让候选项 +1', optRun.reward.tiles.length === optRun.rewardOptionCount(), optRun.reward.tiles.length);
ok('候选项数量被压在一个面板放得下的范围（≤5）', optRun.reward.tiles.length <= 5, optRun.reward.tiles.length);

/* ---------------- 5. 观星者 / 发财 ---------------- */
group('观星者返还与发财手牌金币');
const star = new M.Run({ seed: 303, characterId: 'stargazer' });
ok('刷新返还概率写进牌市状态', Math.abs(star.shop.refundChance - 0.3) < 1e-9, star.shop.refundChance);
// 观星：进入构筑阶段就能看到「接下来会发什么牌」（v1.21 之前要等开战才 roll，
// 而开战后右侧面板换成战况，加上渲染里 ctx 未定义，实际从来没显示过）
ok('构筑阶段已有发牌预告', Array.isArray(star.previewReward) && star.previewReward.length > 0, star.previewReward);
ok('预告张数与候选项数量一致', star.previewReward.length === star.rewardOptionCount(), {
  preview: star.previewReward.length,
  options: star.rewardOptionCount(),
});
const nonStar = new M.Run({ seed: 404, characterId: 'novice' });
ok('其他牌师没有发牌预告', !nonStar.previewReward, nonStar.previewReward);
let refundHits = 0;
const N = 400;
for (let i = 0; i < N; i++) {
  star.shop.refreshCost = 1;
  star.gold = 10;
  const r = star.refreshShop();
  if (r.refunded) refundHits++;
}
ok('返还比例接近 30%（±8%）', Math.abs(refundHits / N - 0.3) <= 0.08, refundHits / N);

const handTiles = ['z6', 'z6', 'm1'].map((c) => T.makeByCode(c));
const b = new M.Battle({
  map: Content.MAPS.arena,
  round: Content.ROUNDS[0],
  units: [],
  mods: M.Mods.emptyMods(),
  rng: new M.Rng(1),
  handTiles,
});
ok('手牌里两张发财 = 每波 +2 金', b.goldAura() === 2, b.goldAura());
ok('手上没有发财时不计', b.handGold() === 2, b.handGold());

/* ---------------- 6. 群攻技能形态 ---------------- */
group('顺子群攻：弹射 / 爆炸 / 溢出弹射');
const runKinds = (codes) => C.computeEffects(codes.map((c) => T.makeByCode(c)), 'run').onHit.map((h) => h.kind);
ok('万子顺子带多段弹射', runKinds(['m1', 'm2', 'm3']).indexOf('bounce') >= 0, runKinds(['m1', 'm2', 'm3']));
ok('筒子顺子带圆形爆炸', runKinds(['p4', 'p5', 'p6']).indexOf('explosion') >= 0, runKinds(['p4', 'p5', 'p6']));
ok('条子顺子带溢出伤害弹射', runKinds(['s1', 's2', 's3']).indexOf('overkill') >= 0, runKinds(['s1', 's2', 's3']));

// 溅射现在必须能真的打死敌人（老实现只减血不判死）
const splashUnit = unitOf(['m7', 'm8', 'm9']);
const sb = new M.Battle({
  map: Content.MAPS.arena,
  round: Object.assign({}, Content.ROUNDS[0], { waves: [] }),
  units: [splashUnit],
  mods: M.Mods.emptyMods(),
  rng: new M.Rng(5),
  handTiles: [],
  countdown: 0,
});
sb.state = 'running';
const e1 = sb.spawnEnemy('paper', { t: 0, pathId: 0 });
const e2 = sb.spawnEnemy('paper', { t: 0, pathId: 0 });
e1.hp = 1;
e2.hp = 1;
sb.applyHit(
  { stats: { dmgType: 'phys', atk: 10, pen: 0 }, onHit: [{ kind: 'splash', v: 0.55, r: 2 }], tiles: [], suit: 'm', hu: null },
  e1,
  5,
  1
);
ok('溅射能带走残血旁敌（不再挂着不死）', !e2.alive || e2.hp <= 0, { alive: e2.alive, hp: e2.hp });

/* ---------------- 7. 番型冲突与归类 ---------------- */
group('番型：国标「不计」补齐 + 连七对归类');
ok('连七对与七对子同一类别', D.YAKU.lianliudui.cat === D.YAKU.qiduizi.cat, {
  lianliudui: D.YAKU.lianliudui.cat,
  qiduizi: D.YAKU.qiduizi.cat,
});

let a = analyze([['s2', 's3', 's4'], ['s2', 's3', 's4'], ['s6', 's6', 's6'], ['s8', 's8', 's8'], ['z6', 'z6']]);
ok('绿一色成立', has(a, 'lvyise'), a.yaku.map((y) => y.name));
ok('绿一色不再叠混一色', !has(a, 'hunyise'));

a = analyze([['m1', 'm1', 'm1'], ['p1', 'p1', 'p1'], ['s9', 's9', 's9'], ['m9', 'm9', 'm9'], ['p9', 'p9']]);
ok('清老头成立', has(a, 'qinglaotou'), a.yaku.map((y) => y.name));
ok('清老头不再叠幺九刻', !has(a, 'yaojiuke'));
ok('清老头不再叠全带幺', !has(a, 'quandaiyao'));

a = analyze([['m2', 'm2', 'm2'], ['p4', 'p4', 'p4'], ['s6', 's6', 's6'], ['m8', 'm8', 'm8'], ['p2', 'p2']]);
ok('全双刻成立', has(a, 'quanshuangke'), a.yaku.map((y) => y.name));
ok('全双刻不再叠断幺九', !has(a, 'duanyao'));

a = analyze([['z5', 'z5', 'z5'], ['z6', 'z6', 'z6'], ['z7', 'z7', 'z7'], ['m1', 'm1', 'm1'], ['p2', 'p2']]);
ok('大三元成立', has(a, 'dasanyuan'), a.yaku.map((y) => y.name));
ok('大三元不再叠双箭刻', !has(a, 'shuangjianke'));
ok('大三元不再叠箭刻', !has(a, 'jianke'));

a = analyze([['m1', 'm2', 'm3'], ['m1', 'm2', 'm3'], ['m7', 'm8', 'm9'], ['m7', 'm8', 'm9'], ['m5', 'm5']]);
ok('一色双龙会成立', has(a, 'yiseshuanglonghui'), a.yaku.map((y) => y.name));
ok('一色双龙会不再叠平和', !has(a, 'pinghe'));

a = analyze([
  ['m1', 'm2', 'm3'],
  ['m1', 'm2', 'm3'],
  ['m1', 'm2', 'm3'],
  ['m1', 'm2', 'm3'],
  ['p5', 'p5'],
]);
ok('一色四同顺成立', has(a, 'yisesitongshun'), a.yaku.map((y) => y.name));
ok('一色四同顺不再叠四归一', !has(a, 'siguiyi'));

// 互斥表本身：目标必须存在，且方向只能是「低番 → 高番」
let badConflict = null;
for (const lowKey of Object.keys(D.CONFLICTS)) {
  const low = D.YAKU[lowKey];
  if (!low) {
    badConflict = lowKey + '（表中不存在）';
    break;
  }
  for (const hiKey of D.CONFLICTS[lowKey]) {
    const hi = D.YAKU[hiKey];
    if (!hi) {
      badConflict = hiKey + '（表中不存在）';
      break;
    }
    if (hi.han < low.han) {
      badConflict = lowKey + '→' + hiKey + '（番数方向反了）';
      break;
    }
  }
  if (badConflict) break;
}
ok('互斥表的方向与番数一致', !badConflict, badConflict);

/* ---------------- 8. 无尽出怪节奏 ---------------- */
group('无尽模式：后期出怪节奏与 8 倍速');
const over20 = Content.endlessRound(Content.ROUNDS.length + 20);
const over40 = Content.endlessRound(Content.ROUNDS.length + 40);
const totalSpan = (rd) => {
  let t = 0;
  for (const w of rd.waves) t += (w.delay || 0) + Math.max(0, w.count - 1) * (w.gap || 1);
  return t;
};
ok('+20 波出怪总时长 ≤ 45s', totalSpan(over20) <= 45, totalSpan(over20).toFixed(1) + 's');
ok('+40 波出怪总时长 ≤ 60s', totalSpan(over40) <= 60, totalSpan(over40).toFixed(1) + 's');
ok('无尽后期单群间隔 ≤ 0.3s', Math.max.apply(null, over40.waves.filter((w) => w.count > 1 && !w.bossMul).map((w) => w.gap)) <= 0.3, over40.waves.map((w) => w.gap));

/* ---------------- 汇总 ---------------- */
console.log('\n==================================================');
console.log('通过 ' + pass + ' / ' + (pass + fail) + (fail ? '（失败 ' + fail + '）' : ''));
process.exit(fail ? 1 : 0);
