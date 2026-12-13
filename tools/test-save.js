const M = require('../tests/lib').loadCore();
const S = M.Save;

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : '')); }
};

console.log('=== 局外成长解锁测试 ===');

// 重置
S.reset();
let s = S.load();
ok('初始只有 1 个角色', s.characters.length === 1 && s.characters[0] === 'novice', s.characters);
ok('初始 2 个难度', s.difficulties.length === 2, s.difficulties);
ok('初始 1 个模式', s.modes.length === 1, s.modes);

// 完成第一局（未通关）
// v1.21：牌师解锁顺序按强度梯度重排 —— 守门人最先、幸运儿最后
let r = S.recordRun({ win: false, round: 5, kills: 20 });
ok('完成 1 局解锁守门人', r.save.characters.indexOf('gatekeeper') >= 0, r.save.characters);
ok('未通关不解锁雀匠', r.save.characters.indexOf('artisan') < 0, r.save.characters);

// 通关一局（v1.26：雀匠兄弟改成「胡出对子/刻子牌型」，所以这一局故意不满足）
r = S.recordRun({ win: true, round: 15, kills: 100, han: 4 });
ok('通关但不满足对子/刻子牌型时不解锁雀匠', r.save.characters.indexOf('artisan') < 0, r.save.characters);
ok('通关解锁严酷难度', r.save.difficulties.indexOf('hard') >= 0, r.save.difficulties);
ok('通关解锁无尽模式', r.save.modes.indexOf('endless') >= 0, r.save.modes);
ok('番数 4 解锁破局者', r.save.characters.indexOf('breaker') >= 0, r.save.characters);
ok('到达 R15 解锁观星者', r.save.characters.indexOf('stargazer') >= 0, r.save.characters);
ok('通关 1 次还不解锁幸运儿', r.save.characters.indexOf('lucky') < 0, r.save.characters);

// 胡出一次对子/刻子牌型 → 解锁雀匠
r = S.recordRun({ win: true, round: 15, kills: 100, han: 6, pairTripHu: true });
ok('胡出对子/刻子牌型解锁雀匠', r.save.characters.indexOf('artisan') >= 0, r.save.characters);

// 再通关一次
r = S.recordRun({ win: true, round: 15, kills: 100, han: 6 });
ok('通关 2 次解锁幸运儿', r.save.characters.indexOf('lucky') >= 0, r.save.characters);
ok('全部 6 角色解锁', r.save.characters.length === 6, r.save.characters);

// 累计击杀
r = S.recordRun({ win: false, round: 10, kills: 200 });
ok('累计击杀 >=150 得手牌上限 +1', r.save.handBonus >= 1, r.save.handBonus);
// v1.26：商店栏位改成「单局花费 150 金」
ok('单局花费不够时不给商店栏位', r.save.shopBonus === 0, r.save.shopBonus);
r = S.recordRun({ win: false, round: 10, kills: 50, goldSpent: 160 });
ok('单局花费 150 金给商店栏位 +1', r.save.shopBonus >= 1, r.save.shopBonus);

// v1.26：金币 / 控制 / 对子刻子相关解锁
r = S.recordRun({ win: false, round: 10, kills: 50, goldEarned: 850 });
ok('累计获得 800 金解锁遗物「钱通神」', r.save.relics.indexOf('qiantongshen') >= 0, r.save.relics);
r = S.recordRun({ win: false, round: 10, kills: 50, goldEarned: 450 });
ok('单局获得 400 金解锁遗物「金玉满堂」', r.save.relics.indexOf('jinyumantang') >= 0, r.save.relics);
r = S.recordRun({ win: false, round: 10, kills: 50, control: 320 });
ok('累计施加 300 次控制解锁「定身符」', r.save.relics.indexOf('dingshenfu') >= 0, r.save.relics);
r = S.recordRun({ win: false, round: 10, kills: 50, pairTripHu: true, control: 500 });
ok('累计 800 次控制解锁「锁魂铃」', r.save.relics.indexOf('suohunling') >= 0, r.save.relics);
r = S.recordRun({ win: false, round: 10, kills: 30, pairTripHu: true });
ok('对子/刻子牌型累计到 3 次解锁「回音铃」', (() => {
  return r.save.pairTripHu >= 3 && r.save.relics.indexOf('huiyinling') >= 0;
})(), { pairTripHu: r.save.pairTripHu, relics: r.save.relics });

// 成就
console.log('\n=== 成就 ===');
const ach = S.achievementList();
ach.forEach((a) => console.log('  ' + (a.done ? '✓' : '○') + ' ' + a.name + ' — ' + a.desc));

// 进度列表
console.log('\n=== 解锁进度 ===');
const prog = S.progressList();
prog.forEach((p) => console.log('  ' + (p.done ? '✓' : '○') + ' ' + p.name.padEnd(18) + ' ' + p.desc + (p.progress ? '  [' + p.progress + ']' : '')));

// 查询接口
console.log('\n=== 解锁查询 ===');
ok('isUnlocked character lucky', S.isUnlocked('character', 'lucky') === true);
ok('isUnlocked difficulty hard', S.isUnlocked('difficulty', 'hard') === true);
ok('isUnlocked mode endless', S.isUnlocked('mode', 'endless') === true);

// 重置
S.reset();
s = S.load();
ok('重置后回到初始状态', s.runs === 0 && s.characters.length === 1, s);

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
