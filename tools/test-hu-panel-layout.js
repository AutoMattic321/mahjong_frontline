/* v1.12 视觉回归：胡牌面板在多番型 / 高倍率 / 18 张牌时不能叠字、不能少画牌。
 *
 * 做法：拦截 MJF.Sprites.drawTile，记录每张牌被画在哪个坐标，
 * 然后按「面板区域」筛出牌条实际画出的张数，和 units 里的真实张数对比。
 * 同时检查番型标签的右边界是否越过了「番数」文字的左边界。
 */
const H = require('./test-helpers');
const puppeteer = require('puppeteer-core');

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

const SCENARIOS = [
  ['十八罗汉（4 杠 + 1 对 = 18 张）', (run) => {
    const put = (r, cStart, codes) => {
      const tiles = codes.map((x) => MJF.Tiles.makeByCode(x));
      const kind = MJF.Combos.classify(tiles);
      const cells = [];
      for (let i = 0; i < MJF.Combos.KINDS[kind].cells; i++) cells.push({ r, c: cStart + i });
      run.addUnit(run.makeUnit(tiles, kind, cells));
    };
    put(0, 0, ['s4', 's4', 's4', 's4']);
    put(1, 0, ['s5', 's5', 's5', 's5']);
    put(2, 0, ['s6', 's6', 's6', 's6']);
    put(3, 0, ['s7', 's7', 's7', 's7']);
    put(0, 4, ['s8', 's8']);
  }],
  ['四面子一将（14 张）', (run) => {
    const put = (r, cStart, codes) => {
      const tiles = codes.map((x) => MJF.Tiles.makeByCode(x));
      const kind = MJF.Combos.classify(tiles);
      const cells = [];
      for (let i = 0; i < MJF.Combos.KINDS[kind].cells; i++) cells.push({ r, c: cStart + i });
      run.addUnit(run.makeUnit(tiles, kind, cells));
    };
    put(0, 0, ['m2', 'm3', 'm4']);
    put(1, 0, ['m5', 'm6', 'm7']);
    put(2, 0, ['p1', 'p2', 'p3']);
    put(3, 0, ['p7', 'p8', 'p9']);
    put(0, 4, ['z5', 'z5']);
  }],
  ['七对子（14 张）', (run) => {
    const codes = ['m1', 'm1', 'm4', 'm4', 'm7', 'm7', 'p2', 'p2', 'p5', 'p5', 'p8', 'p8', 'z1', 'z1'];
    // 7 组对子，每组占 2 格；按 3 组一行排布，避免格子重叠
    const starts = [[0, 0], [0, 3], [0, 6], [1, 0], [1, 3], [1, 6], [2, 0]];
    for (let i = 0; i < 7; i++) {
      const [r, c] = starts[i];
      const pair = [codes[i * 2], codes[i * 2 + 1]];
      const cells = [{ r, c }, { r, c: c + 1 }];
      run.addUnit(run.makeUnit(pair.map((x) => MJF.Tiles.makeByCode(x)), 'pair', cells));
    }
  }],
];

(async () => {
  const b = await puppeteer.launch({
    executablePath: H.EDGE,
    headless: 'new',
    args: ['--allow-file-access-from-files', '--no-sandbox', '--mute-audio'],
  });
  const { page, errors } = await H.openGame(b, { width: 1600, height: 1000, deviceScaleFactor: 1 });
  await H.sleep(400);
  await H.clickBtn(page, '开始游戏');
  await H.sleep(350);
  await H.clickBtn(page, '踏上防线');
  await H.sleep(800);

  console.log('■ 胡牌面板版式');

  for (const [name, buildFn] of SCENARIOS) {
    console.log('\n【' + name + '】');
    const src = buildFn.toString();
    const info = await page.evaluate((src) => {
      const run = MJF.Game.run;
      run.units.length = 0;
      for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) run.grid[r][c] = null;
      run.hand = [];
      run.deploySlots = 14;
      (new Function('run', 'MJF', 'return (' + src + ')(run)' ))(run, MJF);
      MJF.Game.mode = 'prep';
      const st = run.yakuState();
      let tiles = 0;
      for (const u of run.units) tiles += u.tiles.length;

      // 拦截 drawTile，记录牌条区域画了几张牌
      const L = MJF.Renderer.L;
      const stripTop = L.panelY + 30;
      const stripBottom = L.panelY + 130;
      const stripLeft = L.panelX;
      const stripRight = L.panelX + L.panelW;
      const drawn = [];
      const orig = MJF.Sprites.drawTile;
      MJF.Sprites.drawTile = function (ctx, code, x, y, w, h, opts) {
        // 面板里的小牌尺寸在 14~26，手牌是 58、棋盘是 76+
        if (w <= 30 && w >= 10 && x >= stripLeft && x <= stripRight && y >= stripTop && y <= stripBottom) {
          drawn.push({ code, x: Math.round(x), y: Math.round(y), w: Math.round(w) });
        }
        return orig.apply(this, arguments);
      };
      MJF.Renderer.drawYakuCard(MJF.Game);
      MJF.Sprites.drawTile = orig;
      const rowsUsed = new Set(drawn.map((d) => d.y)).size;
      return {
        valid: st.valid, han: st.han, mult: st.mult,
        yakuCount: (st.yaku || []).length, tiles,
        drawnCount: drawn.length, rowsUsed,
        slots: run.usedSlots(),
      };
    }, src);

    console.log('  局面: ' + info.tiles + ' 张 / ' + info.slots + ' 席 / ' + info.yakuCount + ' 番型 / ' + info.han + ' 番 ×' + info.mult.toFixed(2));
    ok(info.valid, '该局面判定为胡牌');
    ok(info.drawnCount === info.tiles, '牌条画出的张数 ' + info.drawnCount + ' == 实际 ' + info.tiles + ' 张');
    ok(info.rowsUsed >= 1 && info.rowsUsed <= 2, '牌条用了 ' + info.rowsUsed + ' 行（允许 1~2 行）');
  }

  // 番数 / 倍率不叠字：把画文字的调用录下来，检查各文字块的 x 区间不重叠
  console.log('\n【番数 / 倍率不叠字】');
  const overlap = await page.evaluate(() => {
    const L = MJF.Renderer.L;
    const texts = [];
    const origText = MJF.UI.text;
    MJF.UI.text = function (str, x, y, opts) {
      const o = opts || {};
      const size = o.size || 16;
      const w = MJF.UI.measure(String(str), size, null, o.weight);
      let x0 = x;
      if (o.align === 'right') x0 = x - w;
      else if (o.align === 'center') x0 = x - w / 2;
      texts.push({ str: String(str), x0, x1: x0 + w, y, size, w });
      return origText.apply(this, arguments);
    };
    MJF.Renderer.drawYakuCard(MJF.Game);
    MJF.UI.text = origText;

    // 找同一水平带（|Δy| < 6）内互相重叠的文字块
    const bad = [];
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i];
        const c = texts[j];
        if (Math.abs(a.y - c.y) >= 6) continue;
        const ov = Math.min(a.x1, c.x1) - Math.max(a.x0, c.x0);
        if (ov > 2) bad.push({ a: a.str, b: c.str, ov: Math.round(ov), y: Math.round(a.y) });
      }
    }
    return bad;
  });
  if (overlap.length) {
    for (const o of overlap) console.log('    重叠: 「' + o.a + '」×「' + o.b + '」重叠 ' + o.ov + 'px (y=' + o.y + ')');
  }
  ok(overlap.length === 0, '同一行内没有文字互相遮挡');

  ok(errors.length === 0, '无 console / page 错误' + (errors.length ? '：' + errors[0] : ''));

  console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
  await b.close();
  process.exit(fail ? 1 : 0);
})();
