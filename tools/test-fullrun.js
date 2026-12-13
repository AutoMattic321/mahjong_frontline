// 15 回合完整对局：真实鼠标操作 + 全流程验证
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b);
  const sleep = H.sleep;

  // 解锁全部内容
  await page.evaluate(() => {
    MJF.Save.reset();
    MJF.Save.recordRun({ win: true, round: 15, kills: 500, han: 8 });
    MJF.Save.recordRun({ win: true, round: 15, kills: 300, han: 6 });
    MJF.Save.recordRun({ win: false, round: 12, kills: 200 });
  });
  await sleep(300);

  // 开局：选工匠
  await H.clickBtn(page, '开始游戏');
  await sleep(600);
  const charPos = await page.evaluate(() => {
    const UI = MJF.UI;
    const chars = Object.values(MJF.Content.CHARACTERS);
    const i = chars.findIndex((c) => c.id === 'artisan');
    const perRow = 3, gapX = 16, gapY = 12;
    const cw = Math.min(300, (UI.W - 100 - (perRow - 1) * gapX) / perRow);
    const ch = 168, gridTop = 136;
    const row = Math.floor(i / perRow), col = i % perRow;
    return {
      x: (UI.W - (perRow * cw + (perRow - 1) * gapX)) / 2 + col * (cw + gapX) + cw / 2,
      y: gridTop + row * (ch + gapY) + ch / 2,
    };
  });
  const p = await H.toScreen(page, charPos.x, charPos.y);
  await page.mouse.click(p.x, p.y);
  await sleep(300);
  await H.clickBtn(page, '踏上防线');
  await sleep(1200);

  console.log('=== 15 回合完整对局 ===');
  const trace = [];
  let guard = 0;

  while (guard++ < 40) {
    const st = await page.evaluate(() => ({
      mode: MJF.Game.mode,
      round: MJF.Game.run ? MJF.Game.run.round : 0,
      phase: MJF.Game.run ? MJF.Game.run.phase : '',
      hp: MJF.Game.run ? MJF.Game.run.protectHp : 0,
      gold: MJF.Game.run ? MJF.Game.run.gold : 0,
      relics: MJF.Game.run ? MJF.Game.run.relics.length : 0,
      han: MJF.Game.run ? MJF.Game.run.yakuState().han : 0,
      units: MJF.Game.run ? MJF.Game.run.units.length : 0,
      hand: MJF.Game.run ? MJF.Game.run.hand.length : 0,
    }));

    if (st.mode === 'over' || st.mode === 'victory') {
      console.log('\n对局结束:', st.phase, '于 R' + st.round);
      break;
    }

    if (st.mode === 'prep') {
      // AI 布阵
      await page.evaluate(() => {
        MJF.Auto.shopPhase(MJF.Game.run);
        MJF.Auto.arrange(MJF.Game.run);
      });
      await sleep(250);
      // 检查是否有花色选择弹窗（幸运儿）
      const needSuit = await page.evaluate(() => MJF.Game.run && MJF.Game.run.needsSuitChoice && MJF.Game.run.needsSuitChoice());
      if (needSuit) {
        await page.keyboard.press('1');
        await sleep(300);
      }
      const ok = await H.clickBtn(page, '开始回合', true);
      if (!ok) { console.log('R' + st.round + ' 无法开战'); break; }
      await sleep(400);
      // 快进战斗
      await page.evaluate(() => {
        const bt = MJF.Game.battle;
        if (bt) {
          let t = 0;
          while ((bt.state === 'countdown' || bt.state === 'running') && t < 280) {
            bt.tick(0.1);
            t += 0.1;
          }
        }
      });
      await sleep(1400);
      trace.push({ round: st.round, hp: st.hp, gold: st.gold, han: st.han, units: st.units });
      console.log('R' + String(st.round).padStart(2) + ' | 血' + String(st.hp).padStart(3) +
        ' 金' + String(st.gold).padStart(3) + ' 场' + String(st.units).padStart(2) +
        ' 手' + String(st.hand).padStart(2) + ' ' + (st.han ? st.han + '番' : '未胡') + ' 遗' + st.relics);
    } else if (st.mode === 'event') {
      await page.keyboard.press('1');
      await sleep(700);
    } else if (st.mode === 'reward') {
      await page.evaluate(() => {
        const run = MJF.Game.run;
        const rw = run.reward;
        if (!rw) return;
        if (rw.stagedTile < 0 && rw.tiles.length) run.stageTile(0);
        if (rw.relics && rw.relics.length && rw.stagedRelic < 0) run.stageRelic(0);
      });
      await sleep(200);
      await H.clickBtn(page, '确定并继续', true);
      await sleep(800);
    } else {
      await sleep(600);
    }
  }

  const final = await page.evaluate(() => {
    const run = MJF.Game.run;
    return {
      mode: MJF.Game.mode,
      round: run.round,
      phase: run.phase,
      hp: run.protectHp,
      stats: run.stats,
      relics: run.relics.length,
      save: MJF.Save.load(),
    };
  });
  console.log('\n最终:', JSON.stringify({
    phase: final.phase, round: final.round, hp: final.hp,
    kills: final.stats.killed, leaked: final.stats.leaked, relics: final.relics,
    saveRuns: final.save.runs, saveWins: final.save.wins,
  }));
  console.log(errors.length ? '\n✗ 错误: ' + errors.slice(0, 5).join('\n  ') : '\n✓ 全程无错误');
  await page.screenshot({ path: 'D:/project/.mjf-tools/full-15round.png' });
  await b.close();
  process.exit(errors.length ? 1 : 0);
})();
