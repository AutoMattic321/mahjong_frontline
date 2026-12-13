/* v1.13 图鉴番型页视觉验证：两种排序 + 类别筛选都要能点、能滚动、不叠字 */
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');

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
    MJF.Codex.tab = 1;
    MJF.Codex.yakuSort = 'han';
  });
  await H.sleep(600);

  const shots = [
    ['by-han', { yakuSort: 'han', yakuCat: null, yakuScroll: 0 }],
    ['by-han-bottom', { yakuSort: 'han', yakuCat: null, yakuScroll: 26 }],
    ['by-cat', { yakuSort: 'cat', yakuCat: null, yakuScroll: 0 }],
    ['by-cat-shuzi', { yakuSort: 'cat', yakuCat: '数字范围', yakuScroll: 0 }],
  ];
  for (const [name, cfg] of shots) {
    await page.evaluate((cfg) => {
      Object.assign(MJF.Codex, cfg);
    }, cfg);
    await H.sleep(400);
    const out = path.resolve(__dirname, 'codex-yaku-' + name + '.png');
    await page.screenshot({ path: out });
    const info = await page.evaluate(() => ({
      sort: MJF.Codex.yakuSort,
      cat: MJF.Codex.yakuCat,
      scroll: MJF.Codex.yakuScroll,
    }));
    console.log(name, JSON.stringify(info));
  }
  console.log(errors.length ? '错误: ' + errors.slice(0, 3).join(' | ') : '无错误');
  await b.close();
})();
