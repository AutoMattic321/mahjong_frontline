// 牌面空白检测：作为正式回归测试
// 检查手牌区与牌市区的每张牌都有正常内容（不是空白/暗块）
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b);
  await H.clickBtn(page, '开始游戏');
  await H.sleep(400);
  await H.clickBtn(page, '踏上防线');
  await H.sleep(2000);

  let blankFrames = 0;
  const details = [];

  // 连续 12 帧采样
  for (let f = 0; f < 12; f++) {
    const info = await page.evaluate(() => {
      const cv = document.getElementById('game');
      const ctx = cv.getContext('2d');
      const d = MJF.UI.dpr;
      const R = MJF.Renderer;
      const bad = [];

      const sample = (x, y, w, h) => {
        const px = ctx.getImageData(Math.round(x * d), Math.round(y * d), Math.round(w * d), Math.round(h * d)).data;
        let sum = 0;
        let n = 0;
        for (let k = 0; k < px.length; k += 4) {
          sum += (px[k] + px[k + 1] + px[k + 2]) / 3;
          n++;
        }
        return sum / n;
      };

      // 手牌
      for (let i = 0; i < MJF.Game.run.hand.length; i++) {
        const r = R.handTileRect(i);
        const avg = sample(r.x, r.y, r.w, r.h);
        if (avg < 60) bad.push('手牌' + i + '=' + Math.round(avg));
      }

      // 牌市
      if (MJF.Game.mode === 'prep' && MJF.Game.run.shop && MJF.Game.run.shop.offers) {
        const cardW = 96;
        const cardH = 108;
        const gap = 6;
        for (let i = 0; i < MJF.Game.run.shop.offers.length; i++) {
          const o = MJF.Game.run.shop.offers[i];
          if (!o || o.sold) continue;
          const x = R.L.panelX + 16 + i * (cardW + gap);
          const y = R.L.panelY + 330 + 40;
          const avg = sample(x + 10, y + 10, cardW - 20, cardH - 30);
          if (avg < 45) bad.push('牌市' + i + '=' + Math.round(avg));
        }
      }
      return { frame: MJF.UI.frameNo, bad };
    });
    if (info.bad.length) {
      blankFrames++;
      if (details.length < 3) details.push('帧' + info.frame + ': ' + info.bad.join(','));
    }
    await H.sleep(100);
  }

  console.log('\n=== 牌面空白检测 ===');
  if (blankFrames === 0) {
    console.log('  ✓ 12 帧内手牌与牌市均无空白');
  } else {
    console.log('  ✗ ' + blankFrames + ' 帧出现空白');
    details.forEach((d) => console.log('    ' + d));
  }
  console.log('  ' + (errors.length === 0 ? '✓ 无 console 错误' : '✗ ' + errors.slice(0, 2).join(' | ')));

  await b.close();
  process.exit(blankFrames === 0 && errors.length === 0 ? 0 : 1);
})();
