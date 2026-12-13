// 激进 fuzz：随机操作 + 随机状态注入，专门找崩溃 / 卡死 / 不变量破坏
const M = require('../tests/lib').loadCore();
const T = M.Tiles;

const problems = [];
let steps = 0;

function rnd(n) {
  return Math.floor(Math.random() * n);
}

// 随机状态注入
function inject(run, rng) {
  const what = rnd(10);
  if (what === 0) run.gold = rnd(200);
  else if (what === 1) run.protectHp = rnd(run.protectMaxHp + 1);
  else if (what === 2) run.round = 1 + rnd(15);
  else if (what === 3 && run.hand.length) run.hand.splice(rnd(run.hand.length), 1);
  else if (what === 4) {
    // 加满手牌
    while (run.hand.length < run.handSize + 2) {
      run.hand.push(T.makeByCode(run.drawCode()));
    }
  } else if (what === 5 && run.units.length) {
    run.removeUnit(run.units[rnd(run.units.length)]);
  } else if (what === 6) run.kanMult = 1 + Math.random() * 2;
  else if (what === 7) run.relics = run.relics.concat(Object.keys(M.Content.RELICS).slice(0, rnd(6)));
  else if (what === 8) run.windBonus = { hpMul: 0.8 + Math.random(), goldMul: 0.5 + Math.random() * 2 };
  else if (what === 9) run.challenge = { noLeak: true, gold: rnd(50) };
}

function checkRun(run, tag) {
  const errs = [];
  // grid 一致
  for (const u of run.units) {
    for (const cell of u.cells) {
      if (run.grid[cell.r][cell.c] !== u) errs.push('grid 不一致');
    }
  }
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 8; c++) {
      const g = run.grid[r][c];
      if (g && run.units.indexOf(g) < 0) errs.push('幽灵单位');
    }
  }
  // 类型与牌数
  for (const u of run.units) {
    const need = M.Combos.KINDS[u.kind];
    if (!need) errs.push('未知类型 ' + u.kind);
    else {
      if (need.tiles !== u.tiles.length) errs.push('牌数不符');
      if (need.cells !== u.cells.length) errs.push('格数不符');
    }
    if (u.kind !== 'single') {
      const cls = M.Combos.classify(u.tiles);
      if (cls !== u.kind) errs.push('类型不符 ' + cls + '!=' + u.kind);
    }
    // 数值有限
    for (const k of ['hp', 'atk', 'range']) {
      if (u.stats && !isFinite(u.stats[k])) errs.push('NaN ' + k);
    }
  }
  // 席位
  const slots = run.usedSlots();
  if (slots > run.deploySlots) errs.push('超席位 ' + slots + '/' + run.deploySlots);
  if (run.deploySlots > 14) errs.push('席位 > 14');
  // 金币 / 生命
  if (!isFinite(run.gold)) errs.push('金币 NaN');
  if (run.gold < 0) errs.push('金币为负');
  if (!isFinite(run.protectHp)) errs.push('生命 NaN');
  if (run.protectHp < 0) errs.push('生命为负');
  if (errs.length) problems.push('[' + tag + '] ' + errs.slice(0, 2).join('; '));
  return errs.length === 0;
}

console.log('=== 激进 fuzz：500 次随机操作 ===');
let failCount = 0;
for (let iter = 0; iter < 500 && failCount < 8; iter++) {
  let run;
  try {
    run = new M.Run({ seed: iter, characterId: M.Content.CHARACTERS[Object.keys(M.Content.CHARACTERS)[rnd(4)]].id });
  } catch (e) {
    problems.push('构造失败: ' + e.message);
    failCount++;
    continue;
  }

  for (let s = 0; s < 12; s++) {
    steps++;
    try {
      if (Math.random() < 0.25) inject(run, null);
      const op = rnd(8);
      if (op === 0 && run.hand.length) {
        run.placeFromHand(rnd(run.hand.length), rnd(4), rnd(8));
      } else if (op === 1 && run.units.length) {
        run.moveUnitTo(run.units[rnd(run.units.length)], rnd(4), rnd(8));
      } else if (op === 2 && run.units.length) {
        run.pickUpUnit(run.units[rnd(run.units.length)]);
      } else if (op === 3 && run.units.length) {
        const u = run.units[rnd(run.units.length)];
        if (u.cells.length) run.splitOneTile(u, u.cells[rnd(u.cells.length)]);
      } else if (op === 4 && run.units.length) {
        run.sellUnit(run.units[rnd(run.units.length)]);
      } else if (op === 5 && run.hand.length) {
        run.sellHandAt(rnd(run.hand.length));
      } else if (op === 6) {
        run.yakuState();
      } else if (op === 7 && run.hand.length) {
        // 触发一次战斗
        const b = run.beginBattle();
        if (b) {
          b.countdown = 0;
          for (let i = 0; i < 60; i++) {
            b.tick(0.1);
            if (b.state !== 'running' && b.state !== 'countdown') break;
          }
          const res = b.result || {
            win: b.state === 'won',
            killed: b.stats.killed,
            leaked: b.stats.leaked,
            gold: b.stats.gold,
            time: b.time,
            protectHp: b.protectHp,
          };
          run.finishBattle(res);
          if (run.phase === 'event') run.chooseEvent(0);
          if (run.phase === 'reward') {
            if (run.reward && run.reward.stagedTile >= 0) run.confirmReward();
          }
          if (run.phase !== 'gameover' && run.phase !== 'victory') run.nextRound();
        }
      }
    } catch (e) {
      problems.push('操作抛异常 [' + run.characterId + ' iter' + iter + ' step' + s + ']: ' + e.message);
      failCount++;
      break;
    }
    if (!checkRun(run, 'iter' + iter + 's' + s)) {
      failCount++;
      break;
    }
  }
}

console.log('执行', steps, '步');
if (problems.length) {
  console.log('\n发现 ' + problems.length + ' 个问题：');
  problems.slice(0, 12).forEach((p, i) => console.log('  ' + (i + 1) + '. ' + p));
  process.exit(1);
} else {
  console.log('✓ 未发现问题');
}
