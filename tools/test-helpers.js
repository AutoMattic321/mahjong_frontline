/* UI 测试公共工具：用「按钮名字」和「渲染器坐标」操作，避免布局改动让测试失效 */
'use strict';
const EDGE = process.env.EDGE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const URL = 'file:///' + require('path').resolve(__dirname, '..', 'index.html').replace(/\\/g, '/').replace(/ /g, '%20');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openGame(browser, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport || { width: 1280, height: 800, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('[console] ' + m.text());
  });
  await page.goto(URL, { waitUntil: 'load' });
  await sleep(700);
  return { page, errors };
}

// 逻辑坐标 -> 屏幕坐标
async function toScreen(page, lx, ly) {
  return await page.evaluate((lx, ly) => {
    const c = document.getElementById('game').getBoundingClientRect();
    return { x: c.left + (lx / 1280) * c.width, y: c.top + (ly / 800) * c.height };
  }, lx, ly);
}

// 按按钮文字点击（partial=true 时用「包含」匹配）
async function clickBtn(page, label, partial) {
  const pos = await page.evaluate((label, partial) => {
    const list = MJF.UI.hot || [];
    const hit = list.filter((h) => (partial ? h.label.indexOf(label) >= 0 : h.label === label));
    if (!hit.length) return null;
    const h = hit[0];
    const c = document.getElementById('game').getBoundingClientRect();
    return { x: c.left + (h.x + h.w / 2) / 1280 * c.width, y: c.top + (h.y + h.h / 2) / 800 * c.height, label: h.label };
  }, label, !!partial);
  if (!pos) return null;
  await page.mouse.click(pos.x, pos.y);
  await sleep(280);
  return pos.label;
}

async function cellPos(page, r, c) {
  const p = await page.evaluate((r, c) => {
    const R = MJF.Renderer;
    return { x: R.cellX(c) + R.L.cellW / 2, y: R.cellY(r) + R.L.cellH / 2 };
  }, r, c);
  return toScreen(page, p.x, p.y);
}

async function handPos(page, i) {
  const p = await page.evaluate((i) => {
    const r = MJF.Renderer.handTileRect(i);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }, i);
  return toScreen(page, p.x, p.y);
}

async function drag(page, from, to, steps) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await sleep(70);
  await page.mouse.move(to.x, to.y, { steps: steps || 12 });
  await sleep(70);
  await page.mouse.up();
  await sleep(260);
}

async function dragHandToCell(page, idx, r, c) {
  await drag(page, await handPos(page, idx), await cellPos(page, r, c));
}

async function dragUnitTo(page, unitId, r, c) {
  const info = await page.evaluate((unitId) => {
    const R = MJF.Renderer;
    const u = MJF.Game.run.units.find((x) => x.id === unitId);
    if (!u) return null;
    const mid = u.cells[Math.floor(u.cells.length / 2)];
    return { x: R.cellX(mid.c) + R.L.cellW / 2, y: R.cellY(mid.r) + R.L.cellH / 2, off: mid.c - u.cells[0].c };
  }, unitId);
  if (!info) return false;
  const target = await cellPos(page, r, c + info.off);
  await drag(page, await toScreen(page, info.x, info.y), target);
  return true;
}

async function state(page) {
  return await page.evaluate(() => ({
    mode: MJF.Game.mode,
    round: MJF.Game.run ? MJF.Game.run.round : 0,
    hand: MJF.Game.run ? MJF.Game.run.hand.length : -1,
    units: MJF.Game.run ? MJF.Game.run.units.length : -1,
    slots: MJF.Game.run ? MJF.Game.run.usedSlots() : -1,
    gold: MJF.Game.run ? MJF.Game.run.gold : -1,
    relics: MJF.Game.run ? MJF.Game.run.relics.length : -1,
    showHelp: MJF.Game.showHelp,
    speed: MJF.Game.speed,
    paused: MJF.Game.paused,
    selectedUnit: !!MJF.Game.selectedUnit,
    muted: MJF.Sfx && MJF.Sfx.isMuted ? MJF.Sfx.isMuted() : null,
    battle: MJF.Game.battle ? { state: MJF.Game.battle.state, t: +MJF.Game.battle.time.toFixed(1) } : null,
  }));
}

module.exports = { EDGE, URL, sleep, openGame, toScreen, clickBtn, cellPos, handPos, drag, dragHandToCell, dragUnitTo, state };
