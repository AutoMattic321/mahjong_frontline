const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');
const H = require('./test-helpers');

const OUT = path.resolve(__dirname, '..', 'build');
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const b = await puppeteer.launch({ executablePath: H.EDGE, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'] });

  // 1. 竖屏战斗页（手机）
  let page = await b.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/'), { waitUntil: 'load' });
  await H.sleep(800);
  await page.evaluate(() => {
    MJF.Debug.startRun('novice');
    const C = MJF.Combos, T = MJF.Tiles;
    const mk = (codes, row, col) => {
      const tiles = codes.map((c) => T.makeByCode(c));
      const k = C.classify(tiles);
      const cells = [];
      for (let i = 0; i < C.KINDS[k].cells; i++) cells.push({ r: row, c: col + i });
      return C.makeUnit(tiles, k, cells);
    };
    MJF.Game.run.units = [mk(['m1', 'm1', 'm1'], 2, 1), mk(['p2', 'p3', 'p4'], 1, 4), mk(['s5', 's6', 's7'], 3, 5)];
    MJF.Game.run.gold = 18;
    MJF.Game.mode = 'prep';
  });
  await H.sleep(600);
  await page.screenshot({ path: path.join(OUT, 'shot-portrait.png') });
  await page.close();

  // 2. 横屏战斗 + 图鉴
  page = await b.newPage();
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.goto('file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/'), { waitUntil: 'load' });
  await H.sleep(800);
  await page.evaluate(() => { MJF.Debug.startRun('novice'); MJF.Game.mode = 'prep'; });
  await H.sleep(500);
  await page.screenshot({ path: path.join(OUT, 'shot-landscape.png') });
  await page.evaluate(() => { MJF.Game.showCodex = true; MJF.Codex.tab = 1; });
  await H.sleep(400);
  await page.screenshot({ path: path.join(OUT, 'shot-codex.png') });
  await page.close();

  await b.close();
  for (const f of ['shot-portrait.png', 'shot-landscape.png', 'shot-codex.png']) {
    console.log(f + ' ' + (fs.statSync(path.join(OUT, f)).size / 1024).toFixed(0) + 'KB');
  }
})();
