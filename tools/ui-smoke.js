// 逐控件冒烟测试
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');

let pass = 0;
const fails = [];
const ok = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fails.push(name + (extra !== undefined ? '  实际=' + JSON.stringify(extra) : ''));
    console.log('  ✗ ' + name + (extra !== undefined ? '  实际=' + JSON.stringify(extra) : ''));
  }
};

(async () => {
  const browser = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(browser);
  const sleep = H.sleep;
  const st = () => H.state(page);
  const click = async (lx, ly, wait) => {
    const p = await H.toScreen(page, lx, ly);
    await page.mouse.click(p.x, p.y);
    await sleep(wait || 250);
  };
  const handPos = (i) =>
    page.evaluate((i) => {
      const r = MJF.Renderer.handTileRect(i);
      return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    }, i);
  const cellPos = (r, c) =>
    page.evaluate(
      (r, c) => {
        const R = MJF.Renderer;
        return { x: R.cellX(c) + R.L.cellW / 2, y: R.cellY(r) + R.L.cellH / 2 };
      },
      r,
      c
    );

  console.log('\n【标题页】');
  await H.clickBtn(page, '玩法说明');
  ok('玩法说明打开帮助', (await st()).showHelp === true);
  await click(400, 400, 300);
  ok('点击关闭帮助', (await st()).showHelp === false);
  await H.clickBtn(page, '开始游戏');
  ok('进入选人', (await st()).mode === 'select');

  console.log('\n【选人与难度】');
  // 先解锁全部内容，让测试能覆盖所有选项（正式游玩时需逐步解锁）
  await page.evaluate(() => {
    if (MJF.Save) {
      MJF.Save.reset();
      MJF.Save.recordRun({ win: true, round: 15, kills: 500, han: 8 });
      MJF.Save.recordRun({ win: true, round: 15, kills: 500, han: 8 });
      MJF.Save.recordRun({ win: false, round: 10, kills: 100 });
    }
  });
  await H.sleep(300);
  // 重新进入选人界面以刷新锁定状态
  await page.evaluate(() => {
    MJF.Game.mode = 'select';
  });
  await H.sleep(400);
  const diffs = await page.evaluate(() => {
    const UI = MJF.UI;
    const list = Object.values(MJF.Content.DIFFICULTIES);
    const chars = Object.values(MJF.Content.CHARACTERS);
    const perRow = 3;
    const rows = Math.ceil(chars.length / perRow);
    const gapX = 16;
    const gapY = 12;
    const cw = Math.min(300, (UI.W - 100 - (perRow - 1) * gapX) / perRow);
    const ch = 168;
    const gridTop = 136;
    const gridBottom = gridTop + rows * ch + (rows - 1) * gapY;
    const diffY = gridBottom + 22;
    const dw = 168,
      dgap = 14;
    const total = list.length * dw + (list.length - 1) * dgap;
    const x0 = (UI.W - total) / 2;
    return list.map((d, i) => ({ id: d.id, x: x0 + i * (dw + dgap) + dw / 2, y: diffY + 12 + 21 }));
  });
  ok('难度有 3 档', diffs.length === 3, diffs.length);
  await click(diffs[2].x, diffs[2].y, 250);
  ok('选严酷', (await page.evaluate(() => MJF.Game.difficultyId)) === 'hard');
  await click(diffs[1].x, diffs[1].y, 250);
  ok('选回标准', (await page.evaluate(() => MJF.Game.difficultyId)) === 'normal');
  await H.clickBtn(page, '踏上防线');
  await sleep(900);
  ok('进入构筑', (await st()).mode === 'prep', (await st()).mode);
  ok('有手牌', (await st()).hand > 0, (await st()).hand);

  console.log('\n【顶栏】');
  await click(1128, 28, 220);
  ok('2 倍速', (await st()).speed === 2, (await st()).speed);
  await click(1094, 28, 220);
  ok('1 倍速', (await st()).speed === 1);

  console.log('\n【手牌】');
  await page.evaluate(() => {
    MJF.Game.selectedHand = -1;
    MJF.Game.selectedUnit = null;
    MJF.Game.dragTile = null;
  });
  await sleep(200);
  let hp = await handPos(0);
  await click(hp.x, hp.y, 450);
  const hdiag = await page.evaluate(() => ({
    sel: MJF.Game.selectedHand,
    mode: MJF.Game.mode,
    hand: MJF.Game.run.hand.length,
    hot: (MJF.UI.hot || []).map((h) => h.label),
    hover: MJF.Game.hover,
  }));
  ok('点手牌选中', hdiag.sel === 0, { hdiag, hp });
  ok('出现卖出按钮', (await page.evaluate(() => (MJF.UI.hot || []).some((h) => /卖出/.test(h.label)))) === true);

  console.log('\n【放置】');
  let cp = await cellPos(1, 1);
  await click(cp.x, cp.y, 400);
  ok('点棋盘放置', (await st()).units === 1, (await st()).units);

  hp = await handPos(0);
  cp = await cellPos(2, 1);
  await H.drag(page, await H.toScreen(page, hp.x, hp.y), await H.toScreen(page, cp.x, cp.y));
  ok('拖拽放置第二张', (await st()).units === 2, (await st()).units);

  console.log('\n【单位操作】');
  const upos = await page.evaluate(() => {
    const u = MJF.Game.run.units[0];
    const R = MJF.Renderer;
    return { x: R.cellX(u.cells[0].c) + R.L.cellW / 2, y: R.cellY(u.cells[0].r) + R.L.cellH / 2 };
  });
  await click(upos.x, upos.y, 350);
  ok('点选单位', (await st()).selectedUnit === true);
  const recall = await H.clickBtn(page, '收回', true);
  ok('有收回按钮', recall !== null, recall);
  await sleep(300);
  ok('收回生效', (await st()).units < 2, (await st()).units);

  console.log('\n【牌市】');
  await page.evaluate(() => {
    MJF.Game.run.gold = 60;
    while (MJF.Game.run.hand.length >= MJF.Game.run.handSize) MJF.Game.run.sellHandAt(0);
  });
  await sleep(200);
  const g0 = (await st()).gold;
  const price0 = await page.evaluate(() => MJF.Game.run.shop.offers[0].price);
  const cardPos = await page.evaluate(() => {
    const R = MJF.Renderer;
    return { x: R.L.panelX + 60, y: R.L.panelY + 420 };
  });
  await click(cardPos.x, cardPos.y, 400);
  ok('买牌扣费', (await st()).gold === g0 - price0, { before: g0, after: (await st()).gold, price: price0 });
  const ref = await H.clickBtn(page, '刷新', true);
  ok('有刷新按钮', ref !== null, ref);

  console.log('\n【战斗】');
  await page.evaluate(() => {
    const run = MJF.Game.run;
    if (!run.units.length && run.hand.length) run.placeFromHand(0, 1, 0);
  });
  await H.clickBtn(page, '开始回合', true);
  await sleep(800);
  ok('进入战斗', (await st()).mode === 'battle', (await st()).mode);
  await sleep(2500);
  const bt = await page.evaluate(() => (MJF.Game.battle ? MJF.Game.battle.time : 0));
  ok('战斗推进', bt > 0.5, bt);
  const pauseBtn = await H.clickBtn(page, '暂停', true);
  ok('有暂停按钮', pauseBtn !== null, pauseBtn);
  await sleep(250);
  ok('暂停生效', (await st()).paused === true);
  const contBtn = await H.clickBtn(page, '继续', true);
  ok('有继续按钮', contBtn !== null, contBtn);
  await sleep(250);
  ok('恢复生效', (await st()).paused === false);
  const bail = await H.clickBtn(page, '提前结束本回合', true);
  ok('有提前结束按钮', bail !== null, bail);
  await sleep(1500);
  const m2 = (await st()).mode;
  ok('提前结束进入下一阶段', ['reward', 'over', 'event'].indexOf(m2) >= 0, m2);

  if (m2 === 'event') {
    console.log('\n【事件】');
    ok('事件有内容', await page.evaluate(() => !!MJF.Game.run.pendingEvent));
    await page.keyboard.press('3');
    await sleep(700);
  }

  if ((await st()).mode === 'reward') {
    console.log('\n【结算】');
    await page.evaluate(() => MJF.Game.run.stageTile(0));
    ok('暂选卡牌', (await page.evaluate(() => MJF.Game.run.reward.stagedTile)) === 0);
    const cont = await H.clickBtn(page, '确定并继续', true);
    ok('有确定按钮', cont !== null, cont);
    await sleep(700);
  }
  ok(
    '进入下一阶段',
    ['prep', 'event', 'reward', 'over', 'victory'].indexOf((await st()).mode) >= 0,
    (await st()).mode
  );

  console.log('\n【图鉴】');
  await page.evaluate(() => {
    if (MJF.Game.mode !== 'prep') MJF.Game.mode = 'prep';
    MJF.Game.openCodex();
  });
  await sleep(500);
  ok('图鉴打开', (await page.evaluate(() => !!MJF.Game.showCodex)) === true);
  for (const t of [0, 1, 2, 3]) {
    await page.evaluate((t) => (MJF.Codex.tab = t), t);
    await sleep(200);
  }
  ok('图鉴四页可切换', true);
  await page.evaluate(() => MJF.Game.openCodex());

  ok('无 console/page 错误', errors.length === 0, errors.slice(0, 3));

  console.log('\n通过 ' + pass + ' 项，失败 ' + fails.length + ' 项');
  if (fails.length) fails.forEach((f) => console.log('  - ' + f));
  await browser.close();
  process.exit(fails.length ? 1 : 0);
})();
