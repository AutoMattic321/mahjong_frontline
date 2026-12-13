/* 端到端交互测试：真实鼠标点击 / 拖拽，覆盖构筑、场上移动、战斗、结算
 * 用法：node tools/e2e.js
 * 依赖：npm i puppeteer-core（可用 EDGE_PATH 指定浏览器）
 */
'use strict';
const H = require('./test-helpers');

let puppeteer;
try {
  puppeteer = require('puppeteer-core');
} catch (e) {
  console.error('需要先安装 puppeteer-core：npm i puppeteer-core（可用环境变量 EDGE_PATH 指定浏览器路径）');
  process.exit(2);
}

const results = [];
const check = (name, ok, extra) => {
  results.push({ name, ok });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra !== undefined && extra !== '' ? '  ' + JSON.stringify(extra) : ''));
};

(async () => {
  const browser = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(browser);

  // 1) 标题 → 选人 → 构筑
  check('标题页有「开始游戏」按钮', (await H.clickBtn(page, '开始游戏')) !== null);
  check('进入选人界面', (await H.state(page)).mode === 'select');
  await H.clickBtn(page, '踏上防线');
  let s = await H.state(page);
  check('进入构筑阶段', s.mode === 'prep', s.mode);
  check('开局 8 张手牌', s.hand === 8, s.hand);

  // 2) 拖拽落子
  await H.dragHandToCell(page, 0, 2, 0);
  s = await H.state(page);
  check('拖拽手牌落到棋盘', s.units === 1 && s.hand === 7, { units: s.units, hand: s.hand });

  // 3) 点击选中棋盘单位
  const cellA = await H.cellPos(page, 2, 0);
  await page.mouse.click(cellA.x, cellA.y);
  await H.sleep(250);
  check('点击棋盘单位可选中', (await H.state(page)).selectedUnit === true);

  // 4) 拖拽场上单位改变位置
  const unitId = await page.evaluate(() => MJF.Game.run.units[0].id);
  const before = await page.evaluate((id) => {
    const u = MJF.Game.run.units.find((x) => x.id === id);
    return u ? { r: u.cells[0].r, c: u.cells[0].c } : null;
  }, unitId);
  await H.dragUnitTo(page, unitId, 0, 5);
  const after = await page.evaluate((id) => {
    const u = MJF.Game.run.units.find((x) => x.id === id);
    return u ? { r: u.cells[0].r, c: u.cells[0].c } : null;
  }, unitId);
  check('拖拽场上单位改变位置', after && (after.r !== before.r || after.c !== before.c), { before, after });

  // 5) 右键收回
  const posNow = await page.evaluate((id) => {
    const R = MJF.Renderer;
    const u = MJF.Game.run.units.find((x) => x.id === id);
    const mid = u.cells[Math.floor(u.cells.length / 2)];
    return { x: R.cellX(mid.c) + R.L.cellW / 2, y: R.cellY(mid.r) + R.L.cellH / 2 };
  }, unitId);
  const scr = await H.toScreen(page, posNow.x, posNow.y);
  await page.mouse.click(scr.x, scr.y, { button: 'right' });
  await H.sleep(300);
  check('右键收回单位', (await H.state(page)).units === 0);

  // 6) 一键布阵
  // 一键布阵已删除：手动拖两张到棋盘，保证有单位可开战（反馈要求玩家自主决策）
  await H.dragHandToCell(page, 0, 1, 0);
  await H.dragHandToCell(page, 0, 1, 1);
  s = await H.state(page);
  check('手动布阵可放牌', s.units >= 1, { units: s.units });

  // 7) 牌市：买牌 + 刷新
  await page.evaluate(() => {
    MJF.Game.run.gold = 60;
    while (MJF.Game.run.hand.length >= MJF.Game.run.handSize) MJF.Game.run.sellHandAt(0);
  });
  const g0 = (await H.state(page)).gold;
  // 按实际布局算第一张商品卡片的中心（卡片宽度会随商品数自适应）
  const cardPos = await page.evaluate(() => {
    const L = MJF.Renderer.L;
    const n = MJF.Game.run.shop.offers.length;
    const availW = L.panelW - 32;
    const gap = 6;
    const cardW = Math.min(96, Math.floor((availW - gap * (n - 1)) / n));
    return {
      x: L.panelX + 16 + cardW / 2,
      y: L.panelY + 374 + 40 + 54,
      cardW,
      n,
    };
  });
  const card = await H.toScreen(page, cardPos.x, cardPos.y);
  await page.mouse.click(card.x, card.y);
  await H.sleep(300);
  const g1 = (await H.state(page)).gold;
  check('点击牌市商品完成购买', g1 < g0, { before: g0, after: g1 });
  const refreshed = await H.clickBtn(page, '刷新', true);
  check('刷新按钮可用', refreshed !== null);
  const g2 = (await H.state(page)).gold;
  check('刷新扣费', g2 < g1, { before: g1, after: g2 });

  // 8) 战斗
  await H.clickBtn(page, '开始回合', true);
  await H.sleep(600);
  s = await H.state(page);
  check('进入战斗', s.mode === 'battle', s.mode);
  await H.sleep(3000);
  s = await H.state(page);
  check('战斗中敌人出场', s.battle && s.battle.t > 0.5, s.battle);
  await page.keyboard.press('Space');
  await H.sleep(250);
  check('空格暂停', (await H.state(page)).paused === true);
  await page.keyboard.press('Space');
  await page.keyboard.press('2');
  await H.sleep(200);
  check('2 倍速生效（1/2/4/8 四档）', (await H.state(page)).speed === 2);

  // 9) 打完这一回合
  let waited = 0;
  while (waited < 120000) {
    if ((await H.state(page)).mode !== 'battle') break;
    await H.sleep(600);
    waited += 600;
  }
  s = await H.state(page);
  check('战斗结束进入结算/失败', s.mode === 'reward' || s.mode === 'over', s.mode);

  if (s.mode === 'reward') {
    // 10) 结算：选牌 → 继续
    await page.evaluate(() => { MJF.Game.run.stageTile(0); });
    const staged = await page.evaluate(() => MJF.Game.run.reward.stagedTile);
    check('点牌进入暂选', staged === 0, staged);
    await H.clickBtn(page, '确定并继续', true);
    await H.sleep(500);
    s = await H.state(page);
    check('继续进入下一回合', s.mode === 'prep' && s.round === 2, { mode: s.mode, round: s.round });
  }

  // 11) Esc 打开菜单 → 菜单里进图鉴（v1.15：图鉴已收进菜单，顶栏不再有独立图标）
  await page.keyboard.press('Escape');
  await H.sleep(300);
  check('Esc 打开菜单', await page.evaluate(() => !!MJF.Game.showMenu));
  await H.clickBtn(page, '图鉴');
  await H.sleep(350);
  check('菜单里的图鉴可用', await page.evaluate(() => !!MJF.Game.showCodex));
  await page.evaluate(() => { MJF.Game.showCodex = false; MJF.Game.showMenu = false; });

  check('无 console / page 错误', errors.length === 0, errors.slice(0, 3));

  const failed = results.filter((r) => !r.ok);
  console.log('\n' + (failed.length ? 'FAILED: ' + failed.length : 'ALL PASSED') + ' (' + results.length + ' checks)');
  await browser.close();
  process.exit(failed.length ? 1 : 0);
})();
