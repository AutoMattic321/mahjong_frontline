/* 单张花牌大图 + 与参考照片并排，用于逐张校对 */
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');
const path = require('path');
const fs = require('fs');

const REF = 'C:\\Users\\AutoMattic\\.dsh\\attachments\\v1\\objects\\06\\065251f2cbba74d48bf2c5ac438cea7f5b7cb6c09ad6dbf2dc997d986798199c';

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b, { width: 1600, height: 1000, deviceScaleFactor: 1 });
  await H.sleep(500);

  const refData = 'data:image/png;base64,' + fs.readFileSync(REF).toString('base64');

  // 布局：上排 = 参考照片（缩到合适高度），下排 = 我方 8 张
  const url = await page.evaluate(async (refData) => {
    const TW = 190;
    const TH = 252;
    const GAP = 10;
    const REFW = 900;
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('ref fail'));
      i.src = refData;
    });
    const REFH = Math.round((img.height / img.width) * REFW);
    const W = Math.max(8 * (TW + GAP) + GAP, REFW + GAP * 2);
    const Hh = REFH + TH + 40;
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = Hh;
    const c = cv.getContext('2d');
    c.fillStyle = '#15110d';
    c.fillRect(0, 0, W, Hh);

    // 上：参考照片（按固定宽度铺）
    c.drawImage(img, GAP, 8, REFW, REFH);

    // 下：我方 8 张
    const y2 = 8 + REFH + 14;
    for (let i = 0; i < 8; i++) {
      MJF.Sprites.drawTile(c, 'f' + (i + 1), GAP + i * (TW + GAP), y2, TW, TH, {});
    }
    return cv.toDataURL('image/png');
  }, refData);

  const out = path.resolve(__dirname, 'flowers-vs-ref.png');
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
  console.log('已生成', out);
  console.log(errors.length ? '错误: ' + errors.slice(0, 3) : '无错误');
  await b.close();
})();
