// 长时间稳定性：连着跑多局，检查内存与状态累积
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio', '--js-flags=--expose-gc'],
  });
  const { page, errors } = await H.openGame(b);
  const sleep = H.sleep;

  const sample = async (tag) => {
    const m = await page.evaluate(() => {
      const mu = performance.memory || {};
      return {
        heap: mu.usedJSHeapSize ? Math.round(mu.usedJSHeapSize / 1048576) : -1,
        frame: MJF.UI.frameNo,
        units: MJF.Game.run ? MJF.Game.run.units.length : 0,
        enemies: MJF.Game.battle ? MJF.Game.battle.enemies.length : 0,
        fx: MJF.Game.battle ? MJF.Game.battle.fx.length : 0,
        toasts: MJF.UI.toasts.length,
        hot: MJF.UI.hot.length,
      };
    });
    console.log('  ' + tag.padEnd(14), JSON.stringify(m));
    return m;
  };

  await H.clickBtn(page, '开始游戏');
  await sleep(400);
  await H.clickBtn(page, '踏上防线');
  await sleep(1000);

  console.log('=== 连续 8 局，每局跑完战斗 ===');
  const samples = [];
  samples.push(await sample('初始'));

  for (let i = 0; i < 8; i++) {
    // 布阵 + 开战 + 快进
    await page.evaluate(() => {
      MJF.Auto.shopPhase(MJF.Game.run);
      MJF.Auto.arrange(MJF.Game.run);
    });
    await sleep(250);
    const started = await page.evaluate(() => {
      const run = MJF.Game.run;
      if (!run.units.length) return false;
      MJF.Debug.startBattle();
      return true;
    });
    if (!started) {
      console.log('  第' + (i + 1) + '局无法开战，重置');
      await page.evaluate(() => MJF.Debug.startRun('artisan'));
      await sleep(500);
      continue;
    }
    await sleep(400);
    await page.evaluate(() => {
      const bt = MJF.Game.battle;
      if (bt) {
        let t = 0;
        while ((bt.state === 'countdown' || bt.state === 'running') && t < 250) {
          bt.tick(0.1);
          t += 0.1;
        }
      }
    });
    await sleep(1200);

    // 处理后续
    await page.evaluate(() => {
      const run = MJF.Game.run;
      if (run.phase === 'event') MJF.Auto.eventPhase(run);
      if (run.phase === 'reward') {
        MJF.Auto.rewardPhase(run);
        if (run.reward && run.reward.pickedTile >= 0) run.confirmReward();
      }
      if (run.phase !== 'gameover' && run.phase !== 'victory') {
        run.nextRound();
        MJF.Game.battle = null;
        MJF.Game.mode = 'prep';
      } else {
        MJF.Game.mode = run.phase === 'victory' ? 'victory' : 'over';
      }
    });
    await sleep(400);

    const st = await page.evaluate(() => ({
      mode: MJF.Game.mode,
      round: MJF.Game.run.round,
      phase: MJF.Game.run.phase,
    }));
    if (st.mode === 'over' || st.mode === 'victory') {
      console.log('  第' + (i + 1) + '局结束:', st.phase, 'R' + st.round);
      // 重开
      await page.evaluate(() => {
        MJF.Debug.startRun('artisan');
        MJF.Game.mode = 'prep';
      });
      await sleep(600);
    }
    samples.push(await sample('第' + (i + 1) + '局后'));
  }

  // 检查 FX / toast / hot 是否累积
  const first = samples[0];
  const last = samples[samples.length - 1];
  const heapGrowth = last.heap - first.heap;
  const fxGrowth = last.fx - first.fx;
  const toastGrowth = last.toasts - first.toasts;

  console.log('\n=== 稳定性判定 ===');
  console.log('堆内存:', first.heap, '→', last.heap, 'MB（增长 ' + heapGrowth + '）', heapGrowth < 60 ? '✓' : '⚠ 可能泄漏');
  console.log('特效对象:', first.fx, '→', last.fx, fxGrowth <= 0 ? '✓ 无累积' : '⚠ 增长 ' + fxGrowth);
  console.log('toast:', first.toasts, '→', last.toasts, toastGrowth <= 0 ? '✓ 无累积' : '⚠ 增长');
  console.log('帧数持续:', last.frame > first.frame ? '✓' : '✗ 主循环停了');

  // 强制 GC 后再看
  await page.evaluate(() => {
    if (window.gc) window.gc();
  });
  await sleep(500);
  const afterGc = await sample('GC 后');
  console.log('GC 后堆:', afterGc.heap, 'MB');

  console.log('\n' + (errors.length ? '✗ 错误: ' + errors.slice(0, 5).join('\n  ') : '✓ 多数局无错误'));
  await b.close();
})();
