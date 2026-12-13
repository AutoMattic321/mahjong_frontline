/* 图鉴 7 个标签页逐个截图，检查放大字号后有没有溢出/重叠 */
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');
const path = require('path');

const TABS = ['牌面', '番型', '遗物', '敌人', '牌师', '成长', '机制'];

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b, { width: 1280, height: 800, deviceScaleFactor: 2 });
  await H.sleep(500);
  await page.evaluate(() => {
    MJF.Debug.startRun('artisan');
    MJF.Game.mode = 'prep';
    MJF.Game.showCodex = true;
  });
  await H.sleep(500);

  for (let i = 0; i < TABS.length; i++) {
    await page.evaluate((i) => {
      MJF.Codex.tab = i;
      MJF.Codex.relicScroll = 0;
      MJF.Codex.enemyScroll = 0;
      MJF.Codex.codexScroll = 0;
    }, i);
    await H.sleep(320);
    const out = path.resolve(__dirname, 'codex-tab' + i + '.png');
    await page.screenshot({ path: out });
    console.log('tab' + i + ' ' + TABS[i] + ' -> ' + out);
  }
  console.log(errors.length ? '错误: ' + errors.slice(0, 3).join(' | ') : '无错误');
  await b.close();
})();
