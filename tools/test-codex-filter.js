/* v1.18 图鉴番型页筛选：按番数 / 按类别，两排按钮都要能用 */
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');

let pass = 0;
let fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ✓ ' + msg); }
  else { fail++; console.log('  ✗ ' + msg); }
}

// 在页面里 hook UI.text，抓一帧里画出来的番名
const CATCH = `(function(){
  const UI = MJF.UI;
  if (!UI.__origText) UI.__origText = UI.text;
  const recs = [];
  UI.text = function (str, x, y, opts) { recs.push(String(str)); return UI.__origText.apply(this, arguments); };
  try { MJF.Codex.draw(MJF.Game); } finally { UI.text = UI.__origText; }
  return recs;
})()`;

async function drawn(page) {
  return await page.evaluate(CATCH);
}

// 点 UI.hot 里文本为 label 的按钮
async function clickLabel(page, label) {
  const pos = await page.evaluate((label) => {
    const list = MJF.UI.hot || [];
    const hit = list.filter((h) => h.label === label);
    if (!hit.length) return null;
    const h = hit[0];
    const c = document.getElementById('game').getBoundingClientRect();
    return { x: c.left + ((h.x + h.w / 2) / 1280) * c.width, y: c.top + ((h.y + h.h / 2) / 800) * c.height };
  }, label);
  if (!pos) return false;
  await page.mouse.click(pos.x, pos.y);
  await H.sleep(260);
  return true;
}

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b, { width: 1280, height: 800, deviceScaleFactor: 1 });
  await H.sleep(400);
  await page.bringToFront();
  await page.mouse.click(640, 300);
  await page.evaluate(() => {
    MJF.Debug.startRun('artisan');
    MJF.Game.mode = 'prep';
    MJF.Game.showCodex = true;
    MJF.Codex.tab = 1;
    MJF.Codex.yakuSort = 'han';
    MJF.Codex.yakuHan = null;
    MJF.Codex.yakuCat = null;
  });
  await H.sleep(400);

  console.log('■ 按番数的筛选按钮');
  const tiers = await page.evaluate(() => Array.from(new Set(MJF.YakuDB.all().map((y) => y.han))).sort((a, c) => a - c));
  ok(tiers.length >= 8, '番数档位有 ' + tiers.length + ' 档');
  const hasAll = await clickLabel(page, '全部');
  ok(hasAll, '有「全部」按钮');
  ok((await page.evaluate(() => MJF.Codex.yakuHan)) === null, '点「全部」后不筛选');
  // v1.19：役满 = 88 番 = 本作 16 番，所以「只看役满」按钮已删，不该再出现
  ok(!(await clickLabel(page, '只看役满')), '「只看役满」按钮已删除（与 16 番重复）');

  // 逐档点一遍，检查过滤结果只含该番数
  let allOk = true;
  for (const h of tiers.slice(0, 5)) {
    const label = h + ' 番';
    const clicked = await clickLabel(page, label);
    if (!clicked) { allOk = false; console.log('    缺少按钮：' + label); continue; }
    const state = await page.evaluate(() => MJF.Codex.yakuHan);
    if (state !== h) { allOk = false; console.log('    ' + label + ' 点下去状态是 ' + state); }
    // 用「番名」判断：本档应有的全在，别的档的都不在
    const exp = await page.evaluate((h) => {
      const same = MJF.YakuDB.all().filter((y) => y.han === h).map((y) => y.name);
      const other = MJF.YakuDB.all().filter((y) => y.han !== h).map((y) => y.name);
      return { same, other };
    }, h);
    const texts = await drawn(page);
    // 1) 别的档的番名不该出现
    const leaked = exp.other.filter((n) => texts.indexOf(n) >= 0);
    // 2) 「共 65 种（显示 N）」里的 N 必须等于本档数量
    //    （长列表一屏放不下，所以不能用「本档名字全都画出来」来判断）
    const shown = texts.map((t2) => (t2.match(/（显示 (\d+)）/) || [])[1]).find((v) => v != null);
    const shownN = shown == null ? null : Number(shown);
    const expectN = exp.same.length;
    const countOk = shownN == null ? expectN === null : shownN === expectN;
    if (leaked.length || !countOk) {
      allOk = false;
      console.log('    ' + label + (leaked.length ? ' 混入 ' + leaked.slice(0, 3).join(',') : '') +
        (countOk ? '' : ' 显示数 ' + shownN + ' ≠ 应为 ' + expectN));
    }
  }
  ok(allOk, '逐档点击都能正确筛选');

  // 复位
  await clickLabel(page, '全部');
  ok((await page.evaluate(() => MJF.Codex.yakuHan)) === null, '复位回「全部」');

  console.log('\n■ 按类别的筛选按钮');
  await clickLabel(page, '按类别');
  ok((await page.evaluate(() => MJF.Codex.yakuSort)) === 'cat', '能切到按类别');
  ok((await page.evaluate(() => MJF.Codex.yakuHan)) === null, '切排序时清掉了番数筛选');
  const cats = await page.evaluate(() => MJF.YakuDB.CAT_ORDER);
  let catOk = true;
  for (const cat of cats.slice(0, 4)) {
    if (!(await clickLabel(page, cat))) { catOk = false; console.log('    缺少类别按钮：' + cat); continue; }
    const st = await page.evaluate(() => MJF.Codex.yakuCat);
    if (st !== cat) { catOk = false; console.log('    ' + cat + ' 点下去状态是 ' + st); }
  }
  ok(catOk, '逐类点击都能正确筛选');

  ok(errors.length === 0, '无 console / page 错误' + (errors.length ? '：' + errors[0] : ''));
  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
