// 防回归：确认牌面用的是真实素材而不是程序化绘制
// 这个检查会加进 tests/run.js 的 E2E 部分
const puppeteer = require('puppeteer-core');
(async () => {
  const b = await puppeteer.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const p = await b.newPage();
  await p.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await p.goto('file:///D:/project/Mahjong%20Frontline/index.html', { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 2500));

  const res = await p.evaluate(() => {
    // 直接看素材加载状态
    const st = MJF.Sprites.__debug ? MJF.Sprites.__debug() : null;
    // 用像素特征判断：真实素材的筒子有同心圆环，程序化绘制是扁平色块
    const cv = document.createElement('canvas');
    cv.width = 120;
    cv.height = 160;
    const ctx = cv.getContext('2d');
    const prof = {};
    for (const code of ['p1', 'm5', 's3', 'z1']) {
      ctx.clearRect(0, 0, 120, 160);
      MJF.Sprites.drawTile(ctx, code, 4, 4, 112, 150, {});
      const d = ctx.getImageData(0, 0, 120, 160).data;
      let white = 0;
      let colored = 0;
      let n = 0;
      const cols = new Set();
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], bl = d[i + 2], a = d[i + 3];
        if (a < 30) continue;
        n++;
        const mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
        const lum = (r + g + bl) / 3;
        if (lum > 205) white++;
        else if (mx - mn >= 32) {
          colored++;
          cols.add((r >> 4) + ',' + (g >> 4) + ',' + (bl >> 4));
        }
      }
      prof[code] = { 白: +(white / n * 100).toFixed(1), 彩: +(colored / n * 100).toFixed(1), 色种: cols.size };
    }
    return prof;
  });

  console.log('=== 牌面像素特征 ===');
  let pass = true;
  for (const [k, v] of Object.entries(res)) {
    // 真实素材：白底占比 35~80%、彩色 >5%、颜色种类 >= 3（有层次）
    const okWhite = v.白 >= 30 && v.白 <= 85;
    const okColor = v.彩 >= 5;
    const okVariety = v.色种 >= 3;
    const good = okWhite && okColor && okVariety;
    if (!good) pass = false;
    console.log('  ' + k.padEnd(4), '白' + v.白 + '% 彩' + v.彩 + '% 色种' + v.色种, good ? '✓' : '✗ 疑似程序化绘制');
  }
  console.log('\n' + (pass ? 'PASS 牌面使用真实素材' : 'FAIL 回退到了程序化绘制'));
  await b.close();
  process.exit(pass ? 0 : 1);
})();
