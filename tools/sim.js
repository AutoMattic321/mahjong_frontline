/* headless 平衡模拟：用简单 AI 打完整一局，统计通关率 / 漏怪 / 席位 / 番数 */
'use strict';
const MJF = require('../tests/lib').loadCore();
const Content = MJF.Content;
const T = MJF.Tiles;

function simBattle(run, maxSeconds) {
  const battle = run.beginBattle();
  let t = 0;
  const dt = 1 / 20;
  while ((battle.state === 'countdown' || battle.state === 'running') && t < (maxSeconds || 300)) {
    battle.tick(dt);
    t += dt;
  }
  if (!battle.result) {
    battle.result = {
      win: false,
      killed: battle.stats.killed,
      leaked: battle.stats.leaked,
      gold: battle.stats.gold,
      time: battle.time,
      protectHp: battle.protectHp,
      huBursts: battle.huBursts || 0,
      timeout: true,
    };
  }
  return battle;
}

function playRun(seed, characterId, opts) {
  opts = opts || {};
  const run = new MJF.Run({
    seed,
    characterId: characterId || 'novice',
    difficultyId: opts.difficultyId || 'normal',
    endless: !!opts.endless,
    mapId: opts.mapId || 'arena',
  });
  // v1.26：灵动成长会把遗物锁起来，平衡按「全解锁」的成熟存档测
  run.unlockedRelics = (MJF.Content.RELIC_LOCKED || []).slice();
  const trace = [];
  // 无尽模式要跑得够远才看得出成长曲线
  const maxRounds = opts.maxRounds || (opts.endless ? 80 : 30);
  let guard = 0;
  while (guard++ < maxRounds && run.phase !== 'gameover' && run.phase !== 'victory') {
    MJF.Auto.playPrep(run);
    const y = run.yakuState();
    const battle = simBattle(run);
    const res = battle.result;
    trace.push({
      round: run.round,
      win: res.win,
      slots: run.usedSlots(),
      deploySlots: run.deploySlots,
      hand: run.hand.length,
      units: run.units.map((u) => u.kind + ':' + u.tiles.map(T.codeOf).join('')).join('|'),
      han: y.han,
      valid: y.valid,
      yaku: y.yaku.map((k) => k.name).join(','),
      leaked: res.leaked,
      killed: res.killed,
      time: Math.round(res.time),
      hp: run.protectHp,
      gold: run.gold,
      relics: run.relics.slice(),
      huBursts: res.huBursts || 0,
      timeout: !!res.timeout,
    });
    run.finishBattle(res);
    if (run.phase === 'gameover') break;
    if (run.phase === 'victory') break;
    // 先处理随机事件（如果有）
    if (run.phase === 'event') MJF.Auto.eventPhase(run);
    if (run.phase === 'gameover' || run.phase === 'victory') break;
    MJF.Auto.rewardPhase(run);
    run.nextRound();
  }
  return { run, trace, result: run.phase };
}

function summarize(all) {
  const byChar = {};
  for (const r of all) {
    byChar[r.char] = byChar[r.char] || { wins: 0, n: 0, rounds: [], hu: 0, lucked: 0 };
    const s = byChar[r.char];
    s.n++;
    if (r.result === 'victory') s.wins++;
    s.rounds.push(r.trace.length);
    s.hu += r.trace.filter((t) => t.valid).length;
  }
  return byChar;
}

if (require.main === module) {
  const n = parseInt(process.argv[2] || '12', 10);
  const diff = parseFloat(process.argv[3] || '1');
  const quiet = process.argv.indexOf('--quiet') >= 0;
  if (diff !== 1) for (const r of Content.ROUNDS) r.hpMul = Math.round(r.hpMul * diff * 100) / 100;
  const chars = ['novice', 'lucky', 'artisan', 'gatekeeper'];
  const all = [];
  let detail = null;
  for (let i = 0; i < n; i++) {
    const ch = chars[i % chars.length];
    const out = playRun(1000 + i * 37, ch);
    all.push({ char: ch, ...out });
    if (!detail || out.trace.length > detail.trace.length) detail = { ch, ...out };
  }
  const s = summarize(all);
  console.log('=== 模拟结果 (n=' + n + ' diff=' + diff + ') ===');
  for (const ch of chars) {
    const v = s[ch];
    if (!v) continue;
    const avg = (v.rounds.reduce((a, b) => a + b, 0) / v.n).toFixed(1);
    console.log(`${ch.padEnd(10)} 通关 ${v.wins}/${v.n}  平均到达 R${avg}  平均胡牌回合 ${(v.hu / v.n).toFixed(1)}`);
  }
  if (quiet) return;
  console.log('\n=== 样本对局 (' + detail.ch + ') ===');
  for (const t of detail.trace) {
    console.log(
      `R${String(t.round).padStart(2)} ${t.win ? '胜' : '败'} 席${t.slots}/${t.deploySlots} 手${t.hand} ` +
        `${t.valid ? '胡' + t.han + '番 ' + t.yaku : '未胡'} 漏${t.leaked} 用时${t.time}s HP${t.hp} 金${t.gold}` +
        (t.timeout ? ' TIMEOUT' : '')
    );
    if (t.units) console.log('      ' + t.units + (t.relics.length ? '  [遗物 ' + t.relics.join(',') + ']' : ''));
  }
}
module.exports = { playRun, simBattle };
