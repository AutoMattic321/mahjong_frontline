// 浏览器端解锁流程验证
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b);
  const sleep = H.sleep;

  console.log('=== 解锁系统浏览器验证 ===');

  // 1. 清空存档
  await page.evaluate(() => MJF.Save.reset());
  await sleep(200);
  const s0 = await page.evaluate(() => MJF.Save.load());
  console.log('1. 重置存档:', JSON.stringify({
    chars: s0.characters, diffs: s0.difficulties, modes: s0.modes,
  }));

  // 2. 进入选人界面，检查锁定态
  await H.clickBtn(page, '开始游戏');
  await sleep(600);
  const lockedInfo = await page.evaluate(() => {
    const chars = Object.values(MJF.Content.CHARACTERS).map((c) => ({
      id: c.id,
      locked: !MJF.Save.isUnlocked('character', c.id),
    }));
    const diffs = Object.values(MJF.Content.DIFFICULTIES).map((d) => ({
      id: d.id,
      locked: !MJF.Save.isUnlocked('difficulty', d.id),
    }));
    return { chars, diffs, endlessLocked: !MJF.Save.isUnlocked('mode', 'endless') };
  });
  console.log('2. 初始锁定状态:');
  console.log('   角色:', lockedInfo.chars.map((c) => c.id + (c.locked ? '(锁)' : '')).join(' '));
  console.log('   难度:', lockedInfo.diffs.map((d) => d.id + (d.locked ? '(锁)' : '')).join(' '));
  console.log('   无尽:', lockedInfo.endlessLocked ? '锁定' : '可用');
  await page.screenshot({ path: 'D:/project/.mjf-tools/unlock-locked.png' });

  // 3. 尝试点锁定角色（应该无反应）
  const lockedPos = await page.evaluate(() => {
    const UI = MJF.UI;
    const chars = Object.values(MJF.Content.CHARACTERS);
    const i = chars.findIndex((c) => c.id === 'artisan');
    const perRow = 3, gapX = 16, gapY = 12;
    const cw = Math.min(300, (UI.W - 100 - (perRow - 1) * gapX) / perRow);
    const ch = 168, gridTop = 136;
    const row = Math.floor(i / perRow), col = i % perRow;
    return {
      x: (UI.W - (perRow * cw + (perRow - 1) * gapX)) / 2 + col * (cw + gapX) + cw / 2,
      y: gridTop + row * (ch + gapY) + ch / 2,
    };
  });
  const p = await H.toScreen(page, lockedPos.x, lockedPos.y);
  await page.mouse.click(p.x, p.y);
  await sleep(300);
  const selAfterClick = await page.evaluate(() => MJF.Game.characterId);
  console.log('3. 点击锁定角色后选中:', selAfterClick, selAfterClick === 'novice' ? '✓ 未改变' : '✗ 被选中了');

  // 4. 模拟通关，检查解锁
  const rec = await page.evaluate(() => {
    const r = MJF.Save.recordRun({ win: true, round: 15, kills: 120, han: 5 });
    return { unlocked: r.unlocked.map((u) => u.name), save: {
      chars: r.save.characters, diffs: r.save.difficulties, modes: r.save.modes,
      wins: r.save.wins, bestHan: r.save.bestHan,
    }};
  });
  console.log('4. 模拟通关后解锁:', rec.unlocked.join('、'));
  console.log('   当前状态:', JSON.stringify(rec.save));
  await sleep(300);
  await page.screenshot({ path: 'D:/project/.mjf-tools/unlock-after.png' });

  // 5. 刷新页面检查持久化
  await page.reload({ waitUntil: 'load' });
  await sleep(2000);
  const persist = await page.evaluate(() => {
    const s = MJF.Save.load();
    return { chars: s.characters.length, wins: s.wins, bestHan: s.bestHan };
  });
  console.log('5. 刷新后存档持久化:', JSON.stringify(persist), persist.wins === 1 ? '✓' : '✗');

  // 6. 容量扩展生效
  await sleep(600);
  await H.clickBtn(page, '开始游戏');
  await sleep(700);
  await H.clickBtn(page, '踏上防线');
  await sleep(1200);
  const cap = await page.evaluate(() => ({
    handSize: MJF.Game.run ? MJF.Game.run.handSize : null,
    mode: MJF.Game.mode,
    handBonus: MJF.Save.load().handBonus,
  }));
  console.log('6. 容量扩展:', JSON.stringify(cap));

  // 7. 重置
  await page.evaluate(() => MJF.Save.reset());
  console.log('\n' + (errors.length ? '✗ 错误: ' + errors.slice(0, 3).join(' | ') : '✓ 无错误'));
  await b.close();
})();
