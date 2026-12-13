/* 生成 Toy 用的图标（512×512）与封面（1280×720）
 * 用法：node tools/make-toy-assets.js
 * 输出：build/toy-icon.png、build/toy-poster.png
 */
'use strict';
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer-core');
const H = require('./test-helpers');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'build');
fs.mkdirSync(OUT, { recursive: true });

const tileB64 = (code) => fs.readFileSync(path.join(ROOT, 'assets', 'tiles', code + '.png')).toString('base64');

async function shot(page, html, w, h, file) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await H.sleep(300);
  await page.screenshot({ path: file });
}

(async () => {
  const b = await puppeteer.launch({ executablePath: H.EDGE, headless: 'new', args: ['--no-sandbox', '--mute-audio'] });
  const page = await b.newPage();

  // 图标：深色底 + 中/发/白
  const z5 = tileB64('z5');
  const z6 = tileB64('z6');
  const z7 = tileB64('z7');
  await shot(page, `<!doctype html><html><body style="margin:0;background:transparent">
  <div style="width:512px;height:512px;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 40%,#2a2018,#120e0a 70%)">
    <div style="display:flex;gap:10px;transform:rotate(-6deg)">
      <img src="data:image/png;base64,${z7}" style="width:120px;height:160px;opacity:.9">
      <img src="data:image/png;base64,${z5}" style="width:150px;height:200px;box-shadow:0 10px 30px rgba(0,0,0,.6)">
      <img src="data:image/png;base64,${z6}" style="width:120px;height:160px;opacity:.9">
    </div>
  </div></body></html>`, 512, 512, path.join(OUT, 'toy-icon.png'));

  // 封面：标题 + 三张牌
  await shot(page, `<!doctype html><html><body style="margin:0;background:transparent">
  <div style="width:1280px;height:720px;background:radial-gradient(circle at 50% 35%,#2a2018,#120e0a 75%);display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:'Microsoft YaHei',sans-serif">
    <div style="display:flex;gap:12px;margin-bottom:26px">
      <img src="data:image/png;base64,${z7}" style="width:110px;height:146px;opacity:.92">
      <img src="data:image/png;base64,${z5}" style="width:140px;height:186px;box-shadow:0 12px 34px rgba(0,0,0,.65)">
      <img src="data:image/png;base64,${z6}" style="width:110px;height:146px;opacity:.92">
    </div>
    <div style="font-size:96px;letter-spacing:16px;color:#e8c477;font-weight:bold;text-shadow:0 0 34px rgba(216,171,78,.45)">雀阵前线</div>
    <div style="font-size:26px;color:#a89680;margin-top:18px;letter-spacing:4px">麻将构筑 · 自动塔防 · 轻度肉鸽</div>
  </div></body></html>`, 1280, 720, path.join(OUT, 'toy-poster.png'));

  await b.close();
  for (const f of ['toy-icon.png', 'toy-poster.png']) {
    const p = path.join(OUT, f);
    console.log(f + ' ' + (fs.statSync(p).size / 1024).toFixed(0) + 'KB');
  }
})();
