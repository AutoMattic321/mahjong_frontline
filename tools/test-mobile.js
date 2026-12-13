/* v1.27 回归：移动端触摸（横屏手机模拟）
 * 覆盖：画布适配、触摸点击、触摸拖拽放牌、长按拆牌、双指滚动、竖屏布局。
 */
'use strict';
const H = require('./test-helpers');
const path = require('path');
const puppeteer = require('puppeteer-core');

let pass = 0;
let fail = 0;
function ok(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  ' + JSON.stringify(extra) : ''));
  }
}

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const page = await b.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/'), { waitUntil: 'load' });
  await H.sleep(800);
  const cdp = await page.target().createCDPSession();

  const touch = async (type, points) => {
    await cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id || 1 })),
    });
  };
  const toCss = (lx, ly) =>
    page.evaluate(
      (x, y) => {
        const c = document.getElementById('game');
        const r = c.getBoundingClientRect();
        return { x: r.left + (x / 1280) * r.width, y: r.top + (y / 800) * r.height };
      },
      lx,
      ly
    );
  const tapLocal = async (lx, ly) => {
    const p = await toCss(lx, ly);
    await touch('touchStart', [p]);
    await H.sleep(100);
    await touch('touchEnd', []);
    await H.sleep(250);
  };
  const dragLocal = async (from, to) => {
    const a = await toCss(from[0], from[1]);
    const c = await toCss(to[0], to[1]);
    await touch('touchStart', [a]);
    for (let i = 1; i <= 10; i++) {
      await touch('touchMove', [{ x: a.x + ((c.x - a.x) * i) / 10, y: a.y + ((c.y - a.y) * i) / 10 }]);
      await H.sleep(16);
    }
    await touch('touchEnd', []);
    await H.sleep(300);
  };

  const canvas = await page.evaluate(() => {
    const r = document.getElementById('game').getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height), W: MJF.UI.W, H: MJF.UI.H };
  });
  ok('画布按窗口等比缩放（不超出 844×390）', canvas.w <= 844 && canvas.h <= 390 && canvas.w > 400, canvas);

  // 触摸点击：标题「开始游戏」
  await tapLocal(640, 499);
  const mode = await page.evaluate(() => MJF.Game.mode);
  ok('触摸点击进入选人界面', mode === 'select', mode);

  // 用调试接口直接进构筑，避免依赖选人界面的坐标
  await page.evaluate(() => {
    MJF.Debug.startRun('novice');
    MJF.Game.mode = 'prep';
  });
  await H.sleep(300);
  ok('进入构筑', (await page.evaluate(() => MJF.Game.mode)) === 'prep');

  // 拖拽：手牌 → 棋盘
  const before = await page.evaluate(() => MJF.Game.run.units.length);
  const hand = await page.evaluate(() => {
    const r = MJF.Renderer.handTileRect(0);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  });
  await dragLocal([hand.x, hand.y], [300, 400]);
  const after = await page.evaluate(() => MJF.Game.run.units.length);
  ok('单指拖拽把手牌放到棋盘', after === before + 1, { before, after });

  // 长按：拆一张回手牌
  const cell = await page.evaluate(() => {
    const u = MJF.Game.run.units[MJF.Game.run.units.length - 1];
    if (!u) return null;
    const c = u.cells[0];
    return { x: MJF.Renderer.cellX(c.c) + MJF.Renderer.L.cellW / 2, y: MJF.Renderer.cellY(c.r) + MJF.Renderer.L.cellH / 2 };
  });
  if (cell) {
    const p = await toCss(cell.x, cell.y);
    const hb = await page.evaluate(() => MJF.Game.run.hand.length);
    await touch('touchStart', [p]);
    await H.sleep(700);
    await touch('touchEnd', []);
    await H.sleep(350);
    const ha = await page.evaluate(() => MJF.Game.run.hand.length);
    ok('长按场上的牌 = 拆一张回手牌', ha === hb + 1, { hb, ha });
  } else {
    ok('长按场上的牌 = 拆一张回手牌', false, '没有场上的牌');
  }

  // 双指滚动：图鉴翻页
  await page.evaluate(() => {
    MJF.Game.showCodex = true;
    MJF.Codex.tab = 2;
    MJF.Codex.relicScroll = 0;
  });
  await H.sleep(300);
  const box = await page.evaluate(() => {
    const c = document.getElementById('game').getBoundingClientRect();
    return { x: c.left + c.width / 2, y: c.top + c.height / 2 };
  });
  await touch('touchStart', [{ x: box.x - 40, y: box.y + 60, id: 1 }, { x: box.x + 40, y: box.y + 60, id: 2 }]);
  for (let i = 1; i <= 6; i++) {
    await touch('touchMove', [
      { x: box.x - 40, y: box.y + 60 - i * 18, id: 1 },
      { x: box.x + 40, y: box.y + 60 - i * 18, id: 2 },
    ]);
    await H.sleep(30);
  }
  await touch('touchEnd', []);
  await H.sleep(300);
  const scroll = await page.evaluate(() => MJF.Codex.relicScroll || 0);
  ok('双指上滑 = 图鉴向下翻页', scroll > 0, scroll);

  // 竖屏：v1.29 起不再有「请横屏」遮挡层，直接进竖屏布局
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await H.sleep(500);
  const portrait = await page.evaluate(() => ({
    portrait: MJF.UI.portrait,
    W: MJF.UI.W,
    hasHint: typeof MJF.Game.portraitDismissed !== 'undefined',
  }));
  ok('竖屏直接进竖屏布局（没有横屏遮挡层）', portrait.portrait === true && portrait.W === 640 && portrait.hasHint === false, portrait);

  ok('无页面错误', errors.length === 0, errors.slice(0, 2));

  console.log('\n通过 ' + pass + ' / ' + (pass + fail) + (fail ? '（失败 ' + fail + '）' : ''));
  await b.close();
  process.exit(fail ? 1 : 0);
})();
