// 吞掉异常检测：作为正式回归测试
// 遍历所有界面与状态，确认没有任何被 try/catch 静默吞掉的错误
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b);

  await page.evaluate(() => {
    window.__swallowed = [];
    const origErr = console.error;
    console.error = function (...args) {
      window.__swallowed.push(args.map(String).join(' ').slice(0, 160));
      return origErr.apply(console, args);
    };
    window.addEventListener('error', (e) => window.__swallowed.push('[onerror] ' + e.message));
    window.addEventListener('unhandledrejection', (e) =>
      window.__swallowed.push('[reject] ' + String(e.reason).slice(0, 120))
    );
  });

  let pass = 0;
  const fails = [];
  const ok = (name, cond, extra) => {
    if (cond) {
      pass++;
      console.log('  ✓ ' + name);
    } else {
      fails.push(name + (extra ? '  ' + JSON.stringify(extra) : ''));
      console.log('  ✗ ' + name + (extra ? '  ' + JSON.stringify(extra) : ''));
    }
  };

  await H.clickBtn(page, '开始游戏');
  await H.sleep(400);
  await H.clickBtn(page, '踏上防线');
  await H.sleep(1000);

  const scenarios = [
    ['构筑-空盘', () => { MJF.Game.mode = 'prep'; }],
    ['构筑-满盘', () => {
      MJF.Game.run.deploySlots = 14;
      MJF.Debug.loadBoard([
        { r: 0, c: 0, tiles: ['m1', 'm2', 'm3'] },
        { r: 0, c: 3, tiles: ['p5', 'p5', 'p5', 'p5'] },
        { r: 1, c: 0, tiles: ['s7', 's8', 's9'] },
        { r: 2, c: 0, tiles: ['z5', 'z5', 'z5'] },
        { r: 3, c: 2, tiles: ['m9', 'm9'] },
      ]);
    }],
    ['战斗-全敌人', () => {
      MJF.Debug.startBattle();
      const bt = MJF.Game.battle;
      if (bt) {
        bt.countdown = 0;
        for (const id of ['paper', 'rat', 'turtle', 'split', 'mini', 'jammer', 'mirage', 'bomber', 'shieldman', 'summoner', 'gourmand', 'shuffle', 'breaker', 'mirror', 'thirteen']) {
          try { bt.spawnEnemy(id, { t: 1 }); } catch (e) { window.__swallowed.push('spawn ' + id + ': ' + e.message); }
        }
        for (let i = 0; i < 120; i++) {
          try { bt.tick(0.1); } catch (e) { window.__swallowed.push('tick: ' + e.message); break; }
        }
      }
    }],
    ['战斗-自爆特效', () => {
      const bt = MJF.Game.battle;
      if (bt) {
        for (let i = 0; i < 3; i++) {
          const e = bt.spawnEnemy('bomber', { t: 0.5 });
          if (e) e.hp = 1;
        }
        for (let i = 0; i < 30; i++) {
          try { bt.tick(0.1); } catch (e) { window.__swallowed.push('boom: ' + e.message); break; }
        }
      }
    }],
    ['事件界面', () => {
      MJF.Game.mode = 'event';
      MJF.Game.run.pendingEvent = MJF.Events.EVENTS.trader;
    }],
    ['结算界面', () => {
      MJF.Game.mode = 'reward';
      if (!MJF.Game.run.reward) MJF.Game.run.buildReward();
    }],
    ['图鉴-全5页', () => {
      MJF.Game.mode = 'prep';
      MJF.Game.showCodex = true;
    }],
    ['帮助面板', () => {
      MJF.Game.showCodex = false;
      MJF.Game.setHelp(true);
    }],
    ['失败画面', () => {
      MJF.Game.setHelp(false);
      MJF.Game.mode = 'over';
    }],
    ['通关画面', () => (MJF.Game.mode = 'victory')],
    ['无尽模式', () => {
      MJF.Game.mode = 'prep';
      MJF.Debug.startRun('artisan');
      MJF.Game.run.endless = true;
      MJF.Game.run.totalRounds = 9999;
      MJF.Game.run.round = 20;
      MJF.Game.run.growthForRound();
    }],
  ];

  for (const [name, fn] of scenarios) {
    const before = await page.evaluate(() => window.__swallowed.length);
    await page.evaluate(`(${fn.toString()})()`).catch((e) => {
      console.log('  ⚠ ' + name + ' 调用失败: ' + e.message);
    });
    await H.sleep(600);
    // 图鉴场景还要切页
    if (name === '图鉴-全5页') {
      for (let t = 0; t < 5; t++) {
        await page.evaluate((t) => (MJF.Codex.tab = t), t);
        await H.sleep(200);
      }
    }
    const added = await page.evaluate((n) => window.__swallowed.slice(n), before);
    const uniq = [...new Set(added)];
    ok(name, uniq.length === 0, uniq.slice(0, 2));
  }

  ok('无 console/page 错误', errors.length === 0, errors.slice(0, 2));

  console.log('\n通过 ' + pass + ' 项，失败 ' + fails.length + ' 项');
  if (fails.length) fails.forEach((f) => console.log('  - ' + f));
  await b.close();
  process.exit(fails.length ? 1 : 0);
})();
