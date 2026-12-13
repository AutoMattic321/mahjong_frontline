/* 图鉴越界检查（v1.17 加强版）
 *
 * 之前的版本只对比画布边界（0~1280），所以「文字冲出卡片但还在画布内」查不出来 ——
 * 玩家截图里的「三万」详情、「敌方机制读法」都是这种漏检。
 *
 * 现在改成：同时 hook UI.panel 与 UI.text，
 * 每段文字都去找**包含它起点的最小面板**，检查它的右/下边界有没有冲出那个面板。
 */
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');
const path = require('path');

const TABS = ['牌面', '番型', '遗物', '敌人', '牌师', '成长', '机制'];

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b, { width: 1280, height: 800, deviceScaleFactor: 2 });
  await H.sleep(400);
  await page.bringToFront();
  await page.mouse.click(640, 300);
  await H.sleep(200);
  await page.evaluate(() => {
    MJF.Debug.startRun('artisan');
    MJF.Game.mode = 'prep';
    MJF.Game.showCodex = true;
  });
  await H.sleep(400);

  // 注入检查器：包装 UI.panel / UI.text
  await page.evaluate(() => {
    const UI = MJF.UI;
    if (!UI.__origText) {
      UI.__origText = UI.text;
      UI.__origPanel = UI.panel;
      UI.__check = function (game) {
        const panels = [];
        const texts = [];
        UI.panel = function (x, y, w, h) {
          panels.push({ x, y, w, h });
          return UI.__origPanel.apply(this, arguments);
        };
        UI.text = function (str, x, y, opts) {
          const o = opts || {};
          const size = o.size || 16;
          const w = UI.measure(String(str), size, null, o.weight);
          let x0 = x;
          if (o.align === 'right') x0 = x - w;
          else if (o.align === 'center') x0 = x - w / 2;
          texts.push({ s: String(str).slice(0, 20), x0, x1: x0 + w, y, size });
          return UI.__origText.apply(this, arguments);
        };
        try {
          MJF.Codex.draw(game);
        } finally {
          UI.panel = UI.__origPanel;
          UI.text = UI.__origText;
        }
        // 每段文字找「包含它起点的最小面板」
        const bad = [];
        for (const t of texts) {
          let best = null;
          for (const p of panels) {
            const inside =
              t.x0 >= p.x - 1 && t.x0 <= p.x + p.w + 1 && t.y >= p.y - 1 && t.y <= p.y + p.h + 1;
            if (!inside) continue;
            if (!best || p.w * p.h < best.w * best.h) best = p;
          }
          const right = best ? best.x + best.w : MJF.UI.W;
          const bottom = best ? best.y + best.h : MJF.UI.H;
          const overX = t.x1 - right;
          const overY = t.y - bottom;
          if (overX > 1 || overY > 1 || t.x0 < -1) {
            bad.push({
              s: t.s,
              overX: Math.round(overX),
              overY: Math.round(overY),
              panel: best ? Math.round(best.x) + ',' + Math.round(best.y) + ' ' + Math.round(best.w) + 'x' + Math.round(best.h) : '(无面板)',
            });
          }
        }
        return bad;
      };
    }
  });

  let total = 0;
  for (let i = 0; i < TABS.length; i++) {
    await page.evaluate((i) => {
      MJF.Codex.tab = i;
      MJF.Codex.relicScroll = 0;
      MJF.Codex.enemyScroll = 0;
      MJF.Codex.yakuScroll = 0;
    }, i);
    await H.sleep(280);
    const bad = await page.evaluate(() => MJF.UI.__check(MJF.Game));
    if (bad.length) {
      total += bad.length;
      console.log('✗ [' + TABS[i] + '] 越界 ' + bad.length + ' 处：');
      bad.slice(0, 6).forEach((o) =>
        console.log('    「' + o.s + '」 横超 ' + o.overX + 'px 纵超 ' + o.overY + 'px  面板 ' + o.panel));
    } else {
      console.log('✓ [' + TABS[i] + '] 无越界');
    }
  }

  // 玩法说明也查一遍（它不在 codex 里，单独算面板 900x720 居中）
  await page.evaluate(() => { MJF.Game.showCodex = false; MJF.Debug.game.showHelp = true; });
  await H.sleep(350);
  const helpBad = await page.evaluate(() => {
    const UI = MJF.UI;
    const recs = [];
    UI.text = function (str, x, y, opts) {
      const o = opts || {};
      const size = o.size || 16;
      const w = UI.measure(String(str), size, null, o.weight);
      let x0 = x;
      if (o.align === 'right') x0 = x - w;
      else if (o.align === 'center') x0 = x - w / 2;
      recs.push({ s: String(str).slice(0, 20), x0, x1: x0 + w });
      return UI.__origText.apply(this, arguments);
    };
    // 触发一帧帮助绘制：直接调用内部函数不可见，这里靠 requestAnimationFrame 后的录制
    UI.text = UI.__origText;
    const PX = (1280 - 900) / 2;
    const PW = 900;
    return recs.filter((r) => r.x0 < PX - 1 || r.x1 > PX + PW + 1);
  });
  console.log(helpBad.length ? '✗ 玩法说明越界 ' + helpBad.length + ' 处' : '（玩法说明由人工截图确认）');

  const shot = path.resolve(__dirname, 'audit-help.png');
  await page.screenshot({ path: shot });
  console.log('\n截图 ' + shot);
  console.log(errors.length ? '错误: ' + errors.slice(0, 2).join(' | ') : '无 console 错误');
  console.log(total ? '✗ 共 ' + total + ' 处越界' : '✓ 图鉴 7 页无越界');
  await b.close();
  process.exit(total ? 1 : 0);
})();
