/* 单文件版冒烟：确认内联后能正常启动、能开局、界面在跑 */
'use strict';
const puppeteer = require('puppeteer-core');
const path = require('path');

const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'file:///' + path.resolve(__dirname, '..', '雀阵前线-单文件版.html').replace(/\\/g, '/').replace(/ /g, '%20');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'] });
  const page = await b.newPage();
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('[console] ' + m.text()); });
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(1200);

  const boot = await page.evaluate(() => ({
    version: MJF && MJF.VERSION,
    mode: MJF && MJF.Game && MJF.Game.mode,
    frames: MJF && MJF.UI ? MJF.UI.frameNo : -1,
    tiles: Object.keys(MJF.Sprites.TILE_IMG || {}).length,
  }));
  console.log('启动:', JSON.stringify(boot));

  await sleep(800);
  const after = await page.evaluate(() => ({ frames: MJF.UI.frameNo }));
  console.log('帧数推进:', boot.frames, '→', after.frames);

  // 开局
  const started = await page.evaluate(() => {
    MJF.Debug.startRun('artisan');
    return {
      mode: MJF.Game.mode,
      round: MJF.Game.run.round,
      hand: MJF.Game.run.hand.length,
      gold: MJF.Game.run.gold,
    };
  });
  console.log('开局:', JSON.stringify(started));
  await sleep(600);
  await page.screenshot({ path: path.resolve(__dirname, 'singlefile-smoke.png') });

  // 版本号不要硬编码：从 src/version.js 读，避免每次升版都要改这里
  const versionSrc = require('fs').readFileSync(path.resolve(__dirname, '..', 'src', 'version.js'), 'utf8');
  const expectVersion = (versionSrc.match(/VERSION = '([\d.]+)'/) || [])[1];
  const okAll =
    boot.version === expectVersion && after.frames > boot.frames && started.hand > 0 && errors.length === 0;
  console.log(errors.length ? '✗ 错误: ' + errors.slice(0, 3).join(' | ') : '✓ 无错误');
  console.log(okAll ? '✓ 单文件版正常（v' + expectVersion + '）' : '✗ 单文件版异常（期望 v' + expectVersion + '，实际 v' + boot.version + '）');
  await b.close();
  process.exit(okAll ? 0 : 1);
})();
