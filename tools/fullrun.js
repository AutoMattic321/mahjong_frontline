/* 整局流程测试：用界面按钮从第 1 回合推进到结局（胜利或失败）
 * 每一步都用真实的页面状态检查，任何 console 错误都算失败
 */
const H = require('./test-helpers');
let puppeteer;
try {
  puppeteer = require('puppeteer-core');
} catch (e) {
  console.error('需要先安装 puppeteer-core：npm i puppeteer-core（可设置环境变量 EDGE_PATH 指定浏览器路径）');
  process.exit(2);
}
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'file:///' + require('path').resolve(__dirname, '..', 'index.html').replace(/\\/g, '/').replace(/ /g, '%20');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await puppeteer.launch({
    executablePath: EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--disable-gpu', '--no-sandbox', '--mute-audio'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('[console] ' + m.text());
  });
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(600);

  await page.mouse.click(640, 499);
  await sleep(300);
  await page.mouse.click(780, 380);
  await sleep(150);
  await page.mouse.click(640, 658);
  await sleep(600);

  const log = [];
  let rounds = 0;
  let guard = 0;
  while (guard++ < 80) {
    const st = await page.evaluate(() => ({ mode: MJF.Game.mode, round: MJF.Game.run ? MJF.Game.run.round : 0, hp: MJF.Game.run ? MJF.Game.run.protectHp : 0 }));
    if (st.mode === 'over' || st.mode === 'victory') {
      log.push('END: ' + st.mode + ' @R' + st.round);
      break;
    }
    if (st.mode === 'prep') {
      // 依次点牌市的 4 张牌（买得起就买），再一键布阵 + 开始回合
      for (const bx of [872, 974, 1076, 1178]) {
        await page.mouse.click(bx, 460);
        await sleep(120);
      }
      await H.clickBtn(page, '一键布阵', true);
      await sleep(250);
      await H.clickBtn(page, '开始回合', true);
      await sleep(300);
      // 3 倍速 + 快进到战斗结束（用 debug 加速，避免等待真实时间）
      await page.evaluate(() => {
        MJF.Game.speed = 8;
        if (MJF.Game.battle) {
          let t = 0;
          while ((MJF.Game.battle.state === 'countdown' || MJF.Game.battle.state === 'running') && t < 400) {
            MJF.Game.battle.tick(0.1);
            t += 0.1;
          }
        }
      });
      await sleep(1200);
      rounds++;
      continue;
    }
    if (st.mode === 'reward') {
      // 点第一张奖励牌（坐标来自布局），再点继续
      await page.mouse.click(640 - 194, 206 + 118);
      await sleep(200);
      await page.mouse.click(460, 520);
      await sleep(200);
      await H.clickBtn(page, '继续', true);
      await sleep(400);
      continue;
    }
    await sleep(300);
  }

  const final = await page.evaluate(() => ({
    mode: MJF.Game.mode,
    round: MJF.Game.run ? MJF.Game.run.round : 0,
    hp: MJF.Game.run ? MJF.Game.run.protectHp : 0,
    relics: MJF.Game.run ? MJF.Game.run.relics.length : 0,
    killed: MJF.Game.run ? MJF.Game.run.stats.killed : 0,
    hand: MJF.Game.run ? MJF.Game.run.hand.length : 0,
    units: MJF.Game.run ? MJF.Game.run.units.length : 0,
  }));
  await page.screenshot({ path: require('path').join(__dirname, 'fullrun-end.png') });
  console.log('经过回合数:', rounds, '日志:', log.join(' | '));
  console.log('最终状态:', JSON.stringify(final));
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : '无 console 错误');
  const ok = (final.mode === 'victory' || final.mode === 'over') && errors.length === 0;
  console.log(ok ? 'PASS 整局流程闭环' : 'FAIL 整局流程');
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
