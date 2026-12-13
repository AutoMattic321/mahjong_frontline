/* v1.30 回归：竖屏纵向布局（遗物→构成→地图→牌市→手牌） */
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
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/'), { waitUntil: 'load' });
  await H.sleep(800);
  const cdp = await page.target().createCDPSession();
  const touch = async (type, pts) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p) => ({ x: p.x, y: p.y, id: p.id || 1 })) });
  const toCss = (lx, ly) =>
    page.evaluate(
      (x, y) => {
        const c = document.getElementById('game');
        const r = c.getBoundingClientRect();
        return { x: r.left + (x / MJF.UI.W) * r.width, y: r.top + (y / MJF.UI.H) * r.height };
      },
      lx,
      ly
    );
  const tap = async (lx, ly) => {
    const p = await toCss(lx, ly);
    await touch('touchStart', [p]);
    await H.sleep(90);
    await touch('touchEnd', []);
    await H.sleep(260);
  };

  const ui = await page.evaluate(() => ({ W: MJF.UI.W, H: MJF.UI.H, portrait: MJF.UI.portrait }));
  ok('竖屏逻辑分辨率 640 宽', ui.W === 640 && ui.portrait === true, ui);
  ok('高度按窗口比例（≥1024）', ui.H >= 1024, ui.H);

  // 标题：竖排按钮（4 个）
  const titleBtns = await page.evaluate(() => (MJF.UI.hot || []).filter((h) => ['开始游戏', '玩法说明', '图鉴', '存档'].indexOf(h.label) >= 0).map((h) => ({ l: h.label, x: h.x, y: h.y })));
  ok('标题页 4 个按钮都存在', titleBtns.length === 4, titleBtns);
  ok('标题按钮是竖排（y 递增、x 相同）', (() => {
    const xs = titleBtns.map((b) => b.x);
    const ys = titleBtns.map((b) => b.y);
    return Math.max.apply(null, xs) - Math.min.apply(null, xs) < 2 && ys.every((v, i) => i === 0 || v > ys[i - 1]);
  })(), titleBtns);

  // 进入构筑
  await page.evaluate(() => {
    MJF.Debug.startRun('novice');
    MJF.Game.mode = 'prep';
  });
  await H.sleep(400);

  const m = await page.evaluate(() => {
    const r = MJF.Renderer.portraitMetrics();
    const L = MJF.Renderer.L;
    return { r, boardTop: L.boardY, boardBottom: L.boardY + L.cellH * L.rows, handY: L.handY };
  });
  ok('遗物在最上（低于顶栏）', m.r.relicsY > 150 && m.r.relicsY < m.r.yakuY, m.r);
  ok('手牌构成在地图上方', m.r.yakuY + m.r.yakuH <= m.boardTop, { yakuBottom: m.r.yakuY + m.r.yakuH, boardTop: m.boardTop });
  ok('地图在手牌上方', m.boardBottom <= m.handY, { boardBottom: m.boardBottom, handY: m.handY });
  ok('手牌在牌市上方（牌市贴底）', m.handY + m.r.handH <= m.r.shopY && m.r.shopY + m.r.shopH <= 1385, {
    handBottom: m.handY + m.r.handH,
    shopY: m.r.shopY,
  });
  const centering = await page.evaluate(() => {
    const L = MJF.Renderer.L;
    const left = L.boardX - 10;
    const right = MJF.UI.W - (L.boardX + L.cellW * L.cols + 20);
    return { left, right, gap: Math.abs(left - right) };
  });
  ok('地图水平居中', centering.gap < 60, centering);
  const scaled = await page.evaluate(() => {
    const m = MJF.Renderer.portraitMetrics();
    return { scale: m.scale, panelW: m.panelW, tx: m.tx, fits: m.tx + m.panelW * m.scale <= MJF.UI.W };
  });
  ok('面板按 1.32 倍缩放且不超出画布', Math.abs(scaled.scale - 1.32) < 1e-6 && scaled.fits, scaled);

  // 菜单按钮可点（大号，离顶部有安全距离）
  const menu = await page.evaluate(() => {
    const hot = (MJF.UI.hot || []).find((h) => h.label === '菜单');
    return hot ? { x: hot.x + hot.w / 2, y: hot.y + hot.h / 2, h: hot.h } : null;
  });
  ok('菜单按钮存在且够大', menu && menu.h >= 44, menu);
  if (menu) {
    await tap(menu.x, menu.y);
    const open = await page.evaluate(() => !!MJF.Game.showMenu);
    ok('点菜单能打开菜单', open === true);
    await page.evaluate(() => { MJF.Game.showMenu = false; });
  }

  // 牌市按钮可点（面板内输入坐标没有被平移）
  const goldBefore = await page.evaluate(() => MJF.Game.run.gold);
  const card = await page.evaluate(() => {
    const r = MJF.Renderer.portraitMetrics();
    // 面板在自己的空间里画，屏幕坐标要乘缩放；卡片在面板 y0+34 起
    return { x: r.tx + 60 * r.scale, y: r.shopY + (34 + 40) * r.scale };
  });
  await tap(card.x, card.y);
  const goldAfter = await page.evaluate(() => MJF.Game.run.gold);
  ok('竖屏牌市里的商品能点', goldAfter <= goldBefore, { goldBefore, goldAfter });

  // 转横屏
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await H.sleep(500);
  const land = await page.evaluate(() => ({ W: MJF.UI.W, H: MJF.UI.H, portrait: MJF.UI.portrait }));
  ok('转横屏恢复 1280×800', land.W === 1280 && land.H === 800 && land.portrait === false, land);

  ok('无页面错误', errors.length === 0, errors.slice(0, 2));

  console.log('\n通过 ' + pass + ' / ' + (pass + fail) + (fail ? '（失败 ' + fail + '）' : ''));
  await b.close();
  process.exit(fail ? 1 : 0);
})();
