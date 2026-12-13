// 真实鼠标拖拽的全面回归：覆盖所有合并路径 + 花牌 + 边界
const H = require('D:/project/Mahjong Frontline/tools/test-helpers');
const puppeteer = require('puppeteer-core');

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b);
  const sleep = H.sleep;

  let pass = 0, fail = 0;
  const ok = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  ' + JSON.stringify(e) : '')); } };

  await H.clickBtn(page, '开始游戏');
  await sleep(500);
  await H.clickBtn(page, '踏上防线');
  await sleep(1200);

  const setup = async (spec) => {
    await page.evaluate((spec) => {
      MJF.Game.mode = 'prep';
      MJF.Game.run.units = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) MJF.Game.run.grid[r][c] = null;
      MJF.Game.run.deploySlots = 14;
      MJF.Game.run.hand = [];
      MJF.Debug.loadBoard(spec);
    }, spec);
    await sleep(400);
  };
  const units = () => page.evaluate(() => MJF.Game.run.units.map(u => ({ kind: u.kind, n: u.tiles.length, c: u.cells[0].c, r: u.cells[0].r, code: u.tiles.map(x => x.s + x.n).join('/') })));
  const cell = (r, c) => page.evaluate((r, c) => {
    const R = MJF.Renderer;
    return { x: R.cellX(c) + R.L.cellW / 2, y: R.cellY(r) + R.L.cellH / 2 };
  }, r, c);
  const drag = async (from, to) => {
    const f = await H.toScreen(page, from.x, from.y);
    const t = await H.toScreen(page, to.x, to.y);
    await page.mouse.move(f.x, f.y);
    await page.mouse.down();
    await sleep(70);
    await page.mouse.move(t.x, t.y, { steps: 12 });
    await sleep(70);
    await page.mouse.up();
    await sleep(400);
  };

  console.log('=== 真实拖拽合并全面回归 ===');

  // 1. 单+单 → 对
  await setup([{ r: 1, c: 1, tiles: ['m5'] }, { r: 1, c: 4, tiles: ['m5'] }]);
  await drag(await cell(1, 4), await cell(1, 1));
  let u = await units();
  ok('单+单 → 对子', u.length === 1 && u[0].kind === 'pair', u);

  // 2. 第三张放中间 → 刻
  await setup([{ r: 1, c: 1, tiles: ['m5'] }, { r: 1, c: 3, tiles: ['m5'] }]);
  await page.evaluate(() => { MJF.Game.run.hand = [MJF.Tiles.makeByCode('m5')]; });
  await sleep(200);
  const hp = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp, await cell(1, 2));
  u = await units();
  ok('第三张放中间 → 刻子', u.length === 1 && u[0].kind === 'triplet', u);

  // 3. 单牌放对子右侧 → 刻子（位置正确）
  await setup([{ r: 2, c: 0, tiles: ['p3', 'p3'] }]);
  await page.evaluate(() => { MJF.Game.run.hand = [MJF.Tiles.makeByCode('p3')]; });
  await sleep(200);
  const hp2 = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp2, await cell(2, 2));
  u = await units();
  ok('单牌放对子右侧 → 刻子', u.length === 1 && u[0].kind === 'triplet' && u[0].c === 0, u);

  // 4. 顺子补缺口
  await setup([{ r: 1, c: 0, tiles: ['s1'] }, { r: 1, c: 2, tiles: ['s3'] }]);
  await page.evaluate(() => { MJF.Game.run.hand = [MJF.Tiles.makeByCode('s2')]; });
  await sleep(200);
  const hp3 = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp3, await cell(1, 1));
  u = await units();
  ok('s1,s3 放 s2 → 顺子', u.length === 1 && u[0].kind === 'run', u);

  // 5. 单+刻 → 杠
  await setup([{ r: 3, c: 0, tiles: ['z5', 'z5', 'z5'] }]);
  await page.evaluate(() => { MJF.Game.run.hand = [MJF.Tiles.makeByCode('z5')]; });
  await sleep(200);
  const hp4 = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp4, await cell(3, 1));
  u = await units();
  ok('单+刻 → 杠', u.length === 1 && u[0].kind === 'quad', u);

  // 6. 花牌 + 两张同款 → 刻子
  await setup([{ r: 0, c: 0, tiles: ['m7'] }, { r: 0, c: 1, tiles: ['m7'] }]);
  await page.evaluate(() => { MJF.Game.run.hand = [MJF.Tiles.makeByCode('f1')]; });
  await sleep(200);
  const hp5 = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp5, await cell(0, 2));
  u = await units();
  ok('花牌 + 两张同款 → 刻子', u.length === 1 && u[0].kind === 'triplet', u);

  // 7. 花牌 + 顺子缺口
  await setup([{ r: 2, c: 0, tiles: ['m3'] }, { r: 2, c: 2, tiles: ['m5'] }]);
  await page.evaluate(() => { MJF.Game.run.hand = [MJF.Tiles.makeByCode('f2')]; });
  await sleep(200);
  const hp6 = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp6, await cell(2, 1));
  u = await units();
  ok('花牌 + 缺口 → 顺子', u.length === 1 && u[0].kind === 'run', u);

  // 8. v1.23：场上不同款的两张单牌拖到一起 = 换位（不再把被压的牌打回手牌）
  await setup([{ r: 1, c: 0, tiles: ['m1'] }, { r: 1, c: 2, tiles: ['m2'] }]);
  await drag(await cell(1, 2), await cell(1, 0));
  u = await units();
  const handCodes = await page.evaluate(() => MJF.Game.run.hand.map(t => MJF.Tiles.codeOf(t)));
  const m1u = u.find((x) => x.code === 'm1');
  const m2u = u.find((x) => x.code === 'm2');
  ok(
    '场上不同款 → 换位（两张都留在场上，手牌不增加）',
    u.length === 2 && m1u && m2u && m1u.c === 2 && m2u.c === 0 && handCodes.indexOf('m1') < 0,
    { u, handCodes }
  );

  // 9. 隔两格的同款不会被强行合并，且原牌不移动（反馈操作 1）
  await setup([{ r: 1, c: 1, tiles: ['m5'] }, { r: 1, c: 4, tiles: ['m5'] }]);
  await drag(await cell(1, 4), await cell(1, 1));
  u = await units();
  ok('同款压上去才合并，不搬动另一张', u.length === 1 && u[0].kind === 'pair' && u[0].c === 1, u);

  // 10. 两张同款在场上，用第三张替换旁边的牌 → 必须识别出对子（反馈操作 1）
  await setup([{ r: 2, c: 0, tiles: ['p6'] }, { r: 2, c: 1, tiles: ['p6'] }, { r: 2, c: 3, tiles: ['s2'] }]);
  await page.evaluate(() => { MJF.Game.run.hand = [MJF.Tiles.makeByCode('p6')]; });
  await sleep(200);
  const hp7 = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp7, await cell(2, 2));
  u = await units();
  ok('对子旁边补第三张 → 刻子', u.some(x => x.kind === 'triplet'), u);

  // 11. 杠只认「直接放在刻子上」；放在刻子旁边不杠（反馈操作 1）
  await setup([{ r: 3, c: 0, tiles: ['z5', 'z5', 'z5'] }]);
  await page.evaluate(() => { MJF.Game.run.hand = [MJF.Tiles.makeByCode('z5')]; });
  await sleep(200);
  const hp8 = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp8, await cell(3, 4));
  u = await units();
  ok('放刻子旁边只算普通放置，不成杠', u.every(x => x.kind !== 'quad'), u);

  // 12. 席位已满时，不能再靠合并凑出 15 席（反馈操作 4）
  await setup([{ r: 0, c: 0, tiles: ['m3'] }, { r: 0, c: 1, tiles: ['m3'] }]);
  await page.evaluate(() => {
    const run = MJF.Game.run;
    run.deploySlots = 12;
    // 先塞满 11 席，留 1 席
    for (let i = 0; i < 8; i++) {
      const t = MJF.Tiles.makeByCode('s' + ((i % 9) + 1));
      const cells = [{ r: 3, c: i }];
      run.addUnit(run.makeUnit([t], 'single', cells));
    }
    run.hand = [MJF.Tiles.makeByCode('m3')];
  });
  await sleep(200);
  const slotsBefore = await page.evaluate(() => MJF.Game.run.usedSlots());
  const hp9 = await page.evaluate(() => { const r = MJF.Renderer.handTileRect(0); return { x: r.x + r.w/2, y: r.y + r.h/2 }; });
  await drag(hp9, await cell(0, 2));
  const afterSlots = await page.evaluate(() => ({ used: MJF.Game.run.usedSlots(), max: MJF.Game.run.deploySlots }));
  ok('席位已满时不会超出上限', afterSlots.used <= afterSlots.max, { slotsBefore, afterSlots });

  // 13. 杠不能被拖回手牌
  await setup([{ r: 0, c: 0, tiles: ['s9', 's9', 's9', 's9'] }]);
  const before = await page.evaluate(() => MJF.Game.run.hand.length);
  await drag(await cell(0, 1), { x: 300, y: 700 }); // 拖到手牌区
  const after = await page.evaluate(() => ({ units: MJF.Game.run.units.length, hand: MJF.Game.run.hand.length }));
  ok('杠不能被拖回手牌', after.units === 1 && after.hand === before, after);

  // 14. 花牌拖回手牌（非杠，应该可以）
  await setup([{ r: 1, c: 2, tiles: ['f2'] }]);
  await drag(await cell(1, 2), { x: 300, y: 700 });
  const after2 = await page.evaluate(() => ({ units: MJF.Game.run.units.length, hand: MJF.Game.run.hand.length }));
  ok('花牌可以拖回手牌', after2.units === 0 && after2.hand >= 1, after2);

  console.log('\n通过 ' + pass + ' / ' + (pass + fail));
  console.log(errors.length ? '✗ 错误: ' + errors.slice(0, 5).join(' | ') : '✓ 无错误');
  await b.close();
  process.exit(fail || errors.length ? 1 : 0);
})();
