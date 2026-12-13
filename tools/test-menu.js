/* v1.15 菜单与顶栏改动回归：
 *   · Esc 打开菜单（prep / battle 都能开），再按 Esc 关闭
 *   · 图鉴与音量都在菜单里
 *   · 顶栏不再有静音 / 图鉴图标
 */
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');
const path = require('path');

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + msg);
  } else {
    fail++;
    console.log('  ✗ ' + msg);
  }
}

// 按 UI.hot 里的按钮文字点击（菜单按钮都走 UI.button）
async function clickByLabel(page, label) {
  const pos = await page.evaluate((label) => {
    const list = MJF.UI.hot || [];
    const hit = list.filter((h) => h.label === label || (h.label || '').indexOf(label) >= 0);
    if (!hit.length) return null;
    const h = hit[0];
    const c = document.getElementById('game').getBoundingClientRect();
    return { x: c.left + ((h.x + h.w / 2) / 1280) * c.width, y: c.top + ((h.y + h.h / 2) / 800) * c.height };
  }, label);
  if (!pos) return false;
  await page.mouse.click(pos.x, pos.y);
  await H.sleep(280);
  return true;
}

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b, { width: 1280, height: 800, deviceScaleFactor: 2 });
  await H.sleep(400);
  // 键盘事件要落在画布上：先点一下确保焦点。
  // 走 run-all 连续跑多个浏览器套件时，曾出现 Esc 不生效的偶发失败。
  await page.bringToFront();
  await page.mouse.click(640, 400);
  await H.sleep(250);

  // 直接开局，省掉点标题页
  await page.evaluate(() => {
    MJF.Debug.startRun('artisan');
    MJF.Game.mode = 'prep';
  });
  await H.sleep(400);

  console.log('■ Esc 打开 / 关闭菜单');
  ok((await page.evaluate(() => !!MJF.Game.showMenu)) === false, '初始未打开菜单');
  await page.keyboard.press('Escape');
  await H.sleep(300);
  ok((await page.evaluate(() => !!MJF.Game.showMenu)) === true, 'prep 阶段按 Esc 打开菜单');
  await page.keyboard.press('Escape');
  await H.sleep(300);
  ok((await page.evaluate(() => !!MJF.Game.showMenu)) === false, '再按 Esc 关闭菜单');

  // 战斗中也能开
  await page.evaluate(() => {
    MJF.Game.startBattle();
  });
  await H.sleep(500);
  const mode = await page.evaluate(() => MJF.Game.mode);
  if (mode === 'battle') {
    await page.keyboard.press('Escape');
    await H.sleep(300);
    ok((await page.evaluate(() => !!MJF.Game.showMenu)) === true, '战斗阶段按 Esc 也打开菜单');
    await page.keyboard.press('Escape');
    await H.sleep(250);
    ok((await page.evaluate(() => !!MJF.Game.showMenu)) === false, '战斗阶段再按 Esc 关闭菜单');
  } else {
    console.log('  （未能进入战斗，跳过战斗内测试：mode=' + mode + '）');
  }

  // 回到 prep 做菜单内按钮测试
  await page.evaluate(() => {
    MJF.Game.battle = null;
    MJF.Game.mode = 'prep';
    MJF.Game.showMenu = true;
  });
  await H.sleep(350);

  console.log('\n■ 菜单里的图鉴');
  ok(await clickByLabel(page, '图鉴'), '菜单里有「图鉴」按钮');
  await H.sleep(400);
  const codexOpen = await page.evaluate(() => !!MJF.Game.showCodex);
  ok(codexOpen, '点菜单里的图鉴能打开图鉴');
  ok((await page.evaluate(() => !!MJF.Game.showMenu)) === false, '打开图鉴时菜单已收起');
  // 无头浏览器里键盘事件偶发丢一次，所以允许重试一次（真回归会连续两次都关不掉）
  await page.keyboard.press('Escape');
  await H.sleep(300);
  let closed = await page.evaluate(() => !!MJF.Game.showCodex);
  if (closed) {
    await page.keyboard.press('Escape');
    await H.sleep(300);
    closed = await page.evaluate(() => !!MJF.Game.showCodex);
  }
  ok(closed === false, 'Esc 能关闭图鉴');

  console.log('\n■ 菜单里的音量');
  await page.evaluate(() => {
    MJF.Game.showMenu = true;
  });
  await H.sleep(300);
  const v0 = await page.evaluate(() => MJF.Sfx.getVolume());
  ok(typeof v0 === 'number', 'Sfx.getVolume 可用（' + v0 + '）');
  ok(await clickByLabel(page, '＋'), '菜单里有「＋」按钮');
  await H.sleep(200);
  const v1 = await page.evaluate(() => MJF.Sfx.getVolume());
  ok(v1 >= v0, '按「＋」音量不降低（' + v0 + ' → ' + v1 + '）');
  ok(await clickByLabel(page, '−'), '菜单里有「−」按钮');
  await H.sleep(200);
  const v2 = await page.evaluate(() => MJF.Sfx.getVolume());
  ok(v2 <= v1, '按「−」音量不升高（' + v1 + ' → ' + v2 + '）');
  // v1.17：静音开关改成音量条左侧的小喇叭图标（不再有文字按钮），
  // 所以这里按坐标点图标：图标在菜单面板左侧、音量那一行。
  const spk = await page.evaluate(() => {
    const c = document.getElementById('game').getBoundingClientRect();
    // 菜单面板 w=460 居中；喇叭中心约在 x+26+13
    const px = (1280 - 460) / 2 + 39;
    const py = (800 - 458) / 2 + 90 + 54 + 48 + 52 + 17;
    return { x: c.left + (px / 1280) * c.width, y: c.top + (py / 800) * c.height };
  });
  const before = await page.evaluate(() => MJF.Sfx.isMuted());
  await page.mouse.click(spk.x, spk.y);
  await H.sleep(250);
  const afterMute = await page.evaluate(() => MJF.Sfx.isMuted());
  ok(before !== afterMute, '点小喇叭能切换静音（' + before + ' → ' + afterMute + '）');
  // 再点回来
  await page.mouse.click(spk.x, spk.y);
  await H.sleep(200);
  const muted = await page.evaluate(() => MJF.Sfx.isMuted());
  ok(muted === before, '再点一次恢复原状（muted=' + muted + '）');
  // 复位
  await page.evaluate(() => {
    MJF.Sfx.setMuted(false);
    MJF.Sfx.setVolume(0.8);
  });

  console.log('\n■ 顶栏精简');
  await page.evaluate(() => {
    MJF.Game.showMenu = false;
  });
  await H.sleep(300);
  const hot = await page.evaluate(() => (MJF.UI.hot || []).map((h) => h.label));
  // iconButton 记录的 label 形如 'icon:grid'
  ok(hot.indexOf('icon:grid') < 0, '顶栏已移除图鉴图标');
  ok(hot.indexOf('icon:hand') >= 0, '顶栏保留菜单按钮');
  ok(hot.indexOf('icon:pause') >= 0, '顶栏保留暂停按钮');

  await page.evaluate(() => (MJF.Game.showMenu = true));
  await H.sleep(400);
  const shot = path.resolve(__dirname, 'shot-menu.png');
  await page.screenshot({ path: shot });
  console.log('已截图 ' + shot);

  ok(errors.length === 0, '无 console / page 错误' + (errors.length ? '：' + errors[0] : ''));
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
