/* 雀阵前线 - 图鉴：牌面效果、番型、遗物、敌人、关卡 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const UI = MJF.UI;
  const P = UI.P;
  const T = MJF.Tiles;
  const C = MJF.Combos;
  const Content = MJF.Content;

  const Codex = {
    tab: 0, // 0 牌面 1 番型 2 遗物 3 敌人
    scroll: 0,
    sel: null,
    // 番型页的排序方式：'han' = 按番数，'cat' = 按类别（玩家要求两种都给）
    yakuSort: 'han',
    yakuCat: null, // 按类别排序时可选只看某一类
    yakuHan: null, // v1.18：按番数排序时可选只看某一档（1 番 / 2 番 / …）
    yakuScroll: 0,
  };

  const TABS = ['牌面', '番型', '遗物', '敌人', '牌师', '成长', '机制'];

  /* v1.15：图鉴正文统一放大。
   * 玩家反馈「说明文字基本都太小了」，但字号散落在几十处，
   * 所以统一走 B()：≤13 的正文放大 18%，标题（17/20/26）保持原样。 */
  const BODY_SCALE = 1.18;
  function B(v) {
    if (v > 13) return v;
    return Math.round(v * BODY_SCALE * 2) / 2;
  }

  /* v1.21：玩家反馈「图鉴里敌人、牌师、成长、机制这几栏的字太小了」。
   * 这四页的信息密度比番型/牌面页低，所以再放大一档（≈1.28×），
   * 并把行距、卡片高度一起调开，保证文字不挤出面板（audit-codex-layout 守着）。 */
  function BX(v) {
    if (v > 13) return v;
    return Math.round(v * 1.28 * 2) / 2;
  }

  // ---- 牌面效果说明（每种牌的具体效果，而不是只给数值）----
  const SUIT_DESC = {
    m: { name: '万子', role: '物理输出', text: '攻击吃护甲，伤害随目标防御结算。数字越大攻击与射程越高，数字越小越耐揍。' },
    p: { name: '筒子', role: '防守生存', text: '基础生命与防御最高，适合压在敌人路径上挡怪。' },
    s: { name: '条子', role: '法术输出', text: '攻击吃法术抗性，射程最远，适合布在场外打输出。' },
    z: { name: '字牌', role: '特殊辅助', text: '数值低，但组合后提供全场或周围光环（攻速 / 射程 / 减速 / 治疗 / 护盾 / 金币 / 减伤）。' },
  };

  function tileEffect(t) {
    const lines = [];
    const s = T.singleStats(t);
    lines.push('攻击 ' + s.atk + ' · 攻速 ' + s.aspd.toFixed(2) + '/s · 射程 ' + s.range.toFixed(1));
    lines.push('生命 ' + s.hp + ' · 防御 ' + s.def + ' / 法抗 ' + s.mres);
    lines.push('伤害类型：' + (s.dmgType === 'magic' ? '法术（吃法抗）' : '物理（吃护甲）'));
    if (t.s === 'f') {
      lines.push('癞子：可以当作任意一张牌使用 —— 补对子、补刻子、补顺子都行');
      lines.push('属于「花牌」，只能通过「花牌现世」事件获得，基础牌库中不存在');
      lines.push('注意：癞子补顺子时总是补在数字最小的一端，行为可预测');
    } else if (t.s === 'z') {
      const aura = C.HONOR_AURA['z' + t.n];
      if (aura) lines.push('对子/刻子光环：' + aura.name + ' —— ' + aura.desc);
    } else {
      const low = t.n <= 3;
      const high = t.n >= 7;
      lines.push('刻子特效：' + (low ? '眩晕' : t.n <= 6 ? '破甲' : '灼烧'));
      lines.push('顺子特效：' + (low ? '减速（起手数字小）' : high ? '溅射（收尾数字大）' : '易伤（中间段）'));
      // v1.21：顺子按花色有三种不同的群攻形态
      lines.push('顺子群攻：' + ({ m: '多段弹射', p: '圆形爆炸', s: '溢出伤害弹射' }[t.s] || '—'));
      lines.push(SUIT_DESC[t.s].role + '：' + SUIT_DESC[t.s].text);
    }
    return lines;
  }

  // ---- 番型表（从 yaku.js 的实测数据推导，保证与实际一致）----
  // ---- 番型表：从 MJF.YakuDB（单一权威来源）读，不再手写两份 ----
  // v1.13：玩家反馈「番种没按从小到大排序」+「想要两种排序方式」，
  // 所以这里只负责取数据，排序交给 YakuDB.sortByHan / sortByCat。
  function yakuList() {
    const DB = MJF.YakuDB;
    if (!DB) return [];
    let list = DB.all();
    // v1.19：役满 = 国标 88 番 = 本作 16 番，点「16 番」就能看全部役满，
    // 所以独立的「只看役满」筛选已删。役满仍靠 tier 标记在图鉴里显示徽章。
    // v1.18：按番数排序时可以只看某一档
    if (Codex.yakuHan != null) list = list.filter((y) => y.han === Codex.yakuHan);
    const sorted = Codex.yakuSort === 'cat' ? DB.sortByCat(list) : DB.sortByHan(list);
    const filtered = Codex.yakuCat ? sorted.filter((y) => y.cat === Codex.yakuCat) : sorted;
    return filtered.map((y) => ({
      key: y.key,
      name: y.name,
      alias: y.alias || null,
      han: y.han,
      cat: y.cat,
      tier: y.tier || null,
      src: y.src,
      guobiao: y.guobiao != null ? y.guobiao : null,
      need: y.need,
      eff: y.eff,
      // 图鉴里提示「被更强的番覆盖」，避免玩家误以为能叠加
      superseded: DB.supersededBy(y.key),
    }));
  }

  function hanMult(han) {
    return MJF.Yaku.multForHan(han);
  }

  /* ---------------- 绘制 ---------------- */
  Codex.draw = function (game) {
    const ctx = UI.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(6,5,4,0.94)';
    ctx.fillRect(0, 0, UI.W, UI.H);
    ctx.restore();

    // v1.28：竖屏下用可用宽度（原版 1120 在 800 宽的竖屏画布上会溢出）
    const w = Math.min(1120, UI.W - 20);
    const h = Math.min(660, UI.H - 40);
    const x = (UI.W - w) / 2;
    const y = (UI.H - h) / 2;
    UI.panel(x, y, w, h, { r: 14, top: '#282019', bottom: '#171310', border: P.line2, lw: 1.6 });

    UI.text('图鉴', x + 30, y + 38, { size: 26, color: P.gold, font: UI.FONT.deco, weight: 'bold' });
    UI.text(UI.portrait ? '点右上角关闭' : 'Esc 或点击右上角关闭', x + w - 62, y + 38, { size: B(12), color: P.dim2, align: 'right' });

    // 关闭按钮（X）：反馈「只能按 ESC 退出」
    let wantClose = false;
    if (UI.iconButton(x + w - 46, y + 16, 30, 'cross', {})) wantClose = true;

    // 标签
    let tx = x + 30;
    for (let i = 0; i < TABS.length; i++) {
      const tw = UI.measure(TABS[i], 14) + 28;
      const active = Codex.tab === i;
      const hov = UI.hit(tx, y + 56, tw, 28);
      UI.roundRect(ctx, tx, y + 56, tw, 28, 6);
      ctx.fillStyle = active ? 'rgba(216,171,78,0.22)' : hov ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.03)';
      ctx.fill();
      ctx.strokeStyle = active ? P.gold : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      UI.text(TABS[i], tx + tw / 2, y + 70, { size: 14, color: active ? P.gold : P.ivory, align: 'center', weight: active ? 'bold' : 'normal' });
      if (hov && UI.input.pressed) {
        Codex.tab = i;
        Codex.scroll = 0;
        UI.sfx('click');
      }
      tx += tw + 8;
    }

    const cy0 = y + 96;
    const ch = h - 96 - 24;
    if (Codex.tab === 0) drawTiles(x + 30, cy0, w - 60, ch);
    else if (Codex.tab === 1) drawYaku(x + 30, cy0, w - 60, ch);
    else if (Codex.tab === 2) drawRelics(x + 30, cy0, w - 60, ch);
    else if (Codex.tab === 3) drawEnemies(x + 30, cy0, w - 60, ch);
    else if (Codex.tab === 4) drawCharacters(x + 30, cy0, w - 60, ch);
    else if (Codex.tab === 5) drawProgress(x + 30, cy0, w - 60, ch);
    else drawMechanics(x + 30, cy0, w - 60, ch);

    // 点击面板外也关闭（模态界面的常规操作）
    if (UI.input.pressed && !wantClose) {
      const inPanel = UI.input.x >= x && UI.input.x <= x + w && UI.input.y >= y && UI.input.y <= y + h;
      if (!inPanel) wantClose = true;
    }
    return wantClose ? 'close' : null;
  };

  function drawTilesBody(x, y, w, h) {
    const ctx = UI.ctx;
    // 左：34 种牌网格 + 8 张花牌
    const cols = 9;
    const gw = 50;
    const gh = 64;
    const gap = 6;
    const suits = [
      { s: 'm', label: '万子' },
      { s: 'p', label: '筒子' },
      { s: 's', label: '条子' },
    ];
    let gy = y + 6;
    for (const su of suits) {
      UI.text(SUIT_DESC[su.s].name + ' —— ' + SUIT_DESC[su.s].role, x, gy, { size: B(13), color: P.gold, weight: 'bold' });
      gy += 14;
      for (let i = 0; i < 9; i++) {
        const cx = x + i * (gw + gap);
        const cyy = gy;
        const code = su.s + (i + 1);
        const hov = UI.hit(cx, cyy, gw, gh);
        if (MJF.Sprites && MJF.Sprites.drawTile) {
          MJF.Sprites.drawTile(ctx, code, cx, cyy + (hov ? -4 : 0), gw, gh, { glow: hov ? '#f0cf8a' : null, lift: hov ? -4 : 0 });
        }
        if (hov && UI.input.pressed) {
          Codex.sel = code;
          UI.sfx('select');
        }
      }
      gy += gh + 16;
    }
    // 字牌
    UI.text('字牌 —— 特殊辅助', x, gy, { size: B(13), color: P.gold, weight: 'bold' });
    gy += 14;
    for (let i = 0; i < 7; i++) {
      const cx = x + i * (gw + gap);
      const code = 'z' + (i + 1);
      const hov = UI.hit(cx, gy, gw, gh);
      if (MJF.Sprites && MJF.Sprites.drawTile) {
        MJF.Sprites.drawTile(ctx, code, cx, gy + (hov ? -4 : 0), gw, gh, { glow: hov ? '#f0cf8a' : null, lift: hov ? -4 : 0 });
      }
      if (hov && UI.input.pressed) {
        Codex.sel = code;
        UI.sfx('select');
      }
    }
    gy += gh + 16;

    // 花牌（癞子）—— 反馈：8 张花牌没进图鉴
    UI.text('花牌 —— 癞子（可当任意一张牌，仅事件奖励）', x, gy, { size: B(13), color: P.gold, weight: 'bold' });
    gy += 14;
    for (let i = 0; i < 8; i++) {
      const cx = x + i * (gw + gap);
      const code = 'f' + (i + 1);
      const hov = UI.hit(cx, gy, gw, gh);
      if (MJF.Sprites && MJF.Sprites.drawTile) {
        MJF.Sprites.drawTile(ctx, code, cx, gy + (hov ? -4 : 0), gw, gh, { glow: hov ? '#f0cf8a' : null, lift: hov ? -4 : 0 });
      }
      if (hov && UI.input.pressed) {
        Codex.sel = code;
        UI.sfx('select');
      }
    }
    gy += gh + 18;

    // 选中牌详情：宽屏放右侧，竖屏放到下面整宽（原来宽屏坐标在 640 宽画布上会冲出右边）
    const portrait = UI.portrait;
    const rx = portrait ? x : x + 9 * (gw + gap) + 20;
    const rw = portrait ? w : w - (rx - x);
    const ry = portrait ? gy : y + 6;
    const rh = portrait ? 236 : gy - y - 16;
    UI.panel(rx, ry, rw, rh, { r: 10, top: '#241d16', bottom: '#1a1510' });
    const code = Codex.sel || 'm1';
    const t = T.parseCode(code);
    UI.text(T.nameOf(t), rx + 18, ry + 26, { size: portrait ? 24 : 20, color: P.gold, weight: 'bold', font: UI.FONT.deco });
    if (MJF.Sprites && MJF.Sprites.drawTile) {
      MJF.Sprites.drawTile(ctx, code, rx + 18, ry + 44, 64, 82, { glow: '#f0cf8a' });
    }
    const lines = tileEffect(t);
    let ly = ry + 54;
    for (const ln of lines) {
      // v1.17：wrap 必须用**绘制时**的字号算宽度（B(12.5)），
      // 否则按 12.5 换行、按 14.8 画，文字会冲出面板右边界。
      const wrapped = UI.wrap(ln, rw - 120, B(12.5));
      for (const l of wrapped) {
        UI.text(l, rx + 96, ly, { size: B(12.5), color: P.ivory });
        ly += 17;
      }
      ly += 2;
    }

    // 组合说明
    const comboY = portrait ? ry + rh + 12 : gy + 2;
    UI.text('组合规则', x, comboY, { size: B(13), color: P.gold, weight: 'bold' });
    const combos = [
      '对子：两张同款，横占 2 格 · 生命防御大增，附花色光环，可作胡牌将牌',
      '刻子：三张同款，横占 3 格 · 单体重击 + 破甲，按数字段附带眩晕/破甲/灼烧',
      '顺子：三张连续同花色，横占 3 格 · 同时攻击 3 个目标，攻速最快',
      '杠：四张同款仍占 3 格 · 范围爆炸+强控+真伤，成型后不可拆散，奖励金币与补牌',
    ];
    combos.forEach((c2, i) => UI.text(c2, x, comboY + 17 + i * 14, { size: B(10.5), color: P.dim, maxWidth: w - 10 }));
    Codex.tileContentBottom = comboY + 17 + combos.length * 14 + 6;
  }

  /* v1.33：牌面页内容比面板高，竖屏下支持上下滑动 */
  function drawTiles(x, y, w, h) {
    const ctx = UI.ctx;
    const maxScroll0 = Math.max(0, (Codex.tileContentBottom || 900) - (y + h - 12));
    Codex.tileScroll = Math.max(0, Math.min(maxScroll0, Codex.tileScroll || 0));
    const scroll = UI.portrait ? Codex.tileScroll : 0;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x - 6, y - 4, w + 12, h + 8);
    ctx.clip();
    if (scroll) ctx.translate(0, -scroll);
    const i = UI.input;
    const iy = i.y;
    const ipy = i.pressY;
    if (scroll) {
      i.y = iy + scroll;
      if (i.pressY != null) i.pressY = ipy + scroll;
    }
    drawTilesBody(x, y, w, h);
    i.y = iy;
    i.pressY = ipy;
    ctx.restore();
    if (UI.portrait) {
      const maxScroll = Math.max(0, (Codex.tileContentBottom || 900) - (y + h - 12));
      dragScroll(x, y, w, h, Codex.tileScroll || 0, (v) => {
        Codex.tileScroll = Math.max(0, Math.min(maxScroll, v));
      }, 1);
    }
  }

  /* v1.33：图鉴支持「上下滑动」滚动（原来只认滚轮，移动端没滚轮）
   * 拖动超过 8px 才算滚动，避免和点选/按钮冲突。 */
  function dragScroll(x, y, w, h, scrollState, setScroll, rowH) {
    const i = UI.input;
    if (i.pressed && !i.rightClick && UI.hit(x, y, w, h)) {
      Codex.dragFrom = { y: i.y, scroll: scrollState || 0, moved: false };
      return;
    }
    const d = Codex.dragFrom;
    if (!d) return;
    if (i.down) {
      const dy = d.y - i.y;
      if (Math.abs(dy) > 8) d.moved = true;
      // 行号必须取整：番型/遗物/敌人列表都是 list[scroll + i] 取行
      if (d.moved) setScroll(Math.round(d.scroll + dy / (rowH || 34)));
    }
    if (i.released) Codex.dragFrom = null;
  }

  /* v1.18：番型页的排序 / 筛选按钮是自绘的（不是 UI.button），
   * 原本不进 UI.hot，导致自动化测试和「按名字点按钮」都找不到它们。
   * 统一用这个 helper 登记一下。 */
  function hotChip(x, y, w, h, label) {
    if (UI.hot) UI.hot.push({ x, y, w, h, label: String(label) });
  }

  function drawYaku(x, y, w, h) {
    const DB = MJF.YakuDB;
    const list = yakuList();

    // ---- 顶部说明 ----
    UI.text(
      '四组面子 + 一组将牌 = 14 席即可胡牌；另有七对子 / 十三幺 / 十三不靠 / 七星不靠 / 十八罗汉 / 连七对 等特殊牌型。番数相加得到倍率。',
      x, y + 6, { size: B(11.5), color: P.dim, maxWidth: w }
    );

    // ---- 排序切换（玩家要求：按番数 / 按类别）----
    const sortY = y + 24;
    UI.text('排序', x, sortY + 11, { size: B(11.5), color: P.dim2 });
    let bx = x + 38;
    for (const [key, label] of [['han', '按番数'], ['cat', '按类别']]) {
      const active = Codex.yakuSort === key;
      const bw = UI.measure(label, 12) + 22;
      const hov = UI.hit(bx, sortY, bw, 22);
      hotChip(bx, sortY, bw, 22, label);
      UI.roundRect(UI.ctx, bx, sortY, bw, 22, 5);
      UI.ctx.fillStyle = active ? 'rgba(216,171,78,0.24)' : hov ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)';
      UI.ctx.fill();
      UI.ctx.strokeStyle = active ? P.gold : 'rgba(255,255,255,0.14)';
      UI.ctx.lineWidth = 1.1;
      UI.ctx.stroke();
      UI.text(label, bx + bw / 2, sortY + 11, {
        size: B(12), color: active ? P.gold : P.ivory, align: 'center', weight: active ? 'bold' : 'normal',
      });
      if (hov && UI.input.pressed) {
        Codex.yakuSort = key;
        Codex.yakuCat = null;
        Codex.yakuHan = null;
        Codex.yakuScroll = 0;
        UI.sfx('click');
      }
      bx += bw + 6;
    }
    /* v1.18：按番数排序时，给一排「1 番 / 2 番 / …」按钮，点开只看那一档
     *（和「按类别」那排类别按钮同样的交互；玩家原话：上面有几个按钮点开就能查看对应番数）。
     * 只列出真的有番种的档位，避免点进空列表。
     * v1.19：原来的「只看役满」按钮已删 —— 役满就是国标 88 番 = 本作 16 番，
     * 点「16 番」等价，两个按钮重复。 */
    if (Codex.yakuSort === 'han' && DB) {
      bx += 8;
      const allActive = Codex.yakuHan == null;
      const aw = UI.measure('全部', B(11)) + 16;
      const hovA = UI.hit(bx, sortY, aw, 22);
      hotChip(bx, sortY, aw, 22, '全部');
      UI.roundRect(UI.ctx, bx, sortY, aw, 22, 5);
      UI.ctx.fillStyle = allActive ? 'rgba(216,171,78,0.24)' : 'rgba(255,255,255,0.03)';
      UI.ctx.fill();
      UI.ctx.strokeStyle = allActive ? P.gold : 'rgba(255,255,255,0.12)';
      UI.ctx.lineWidth = 1;
      UI.ctx.stroke();
      UI.text('全部', bx + aw / 2, sortY + 11, { size: B(11), color: allActive ? P.gold : P.dim, align: 'center' });
      if (hovA && UI.input.pressed) {
        Codex.yakuHan = null;
        Codex.yakuScroll = 0;
        UI.sfx('click');
      }
      bx += aw + 5;
      const tiers = Array.from(new Set((DB.all() || []).map((y2) => y2.han))).sort((a, c) => a - c);
      for (const hv2 of tiers) {
        const label = hv2 + ' 番';
        const tw2 = UI.measure(label, B(11)) + 16;
        if (bx + tw2 > x + w - 130) break;
        const act = Codex.yakuHan === hv2;
        const hv = UI.hit(bx, sortY, tw2, 22);
        hotChip(bx, sortY, tw2, 22, label);
        UI.roundRect(UI.ctx, bx, sortY, tw2, 22, 5);
        UI.ctx.fillStyle = act ? 'rgba(216,171,78,0.24)' : hv ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)';
        UI.ctx.fill();
        UI.ctx.strokeStyle = act ? P.gold : 'rgba(255,255,255,0.12)';
        UI.ctx.lineWidth = 1;
        UI.ctx.stroke();
        UI.text(label, bx + tw2 / 2, sortY + 11, {
          size: B(11), color: act ? P.gold : P.dim, align: 'center', weight: act ? 'bold' : 'normal',
        });
        if (hv && UI.input.pressed) {
          Codex.yakuHan = act ? null : hv2;
          Codex.yakuScroll = 0;
          UI.sfx('click');
        }
        bx += tw2 + 5;
      }
    }
    // 「只看某一类」的筛选行（只在按类别排序时出现）
    if (Codex.yakuSort === 'cat' && DB) {
      bx += 8;
      const allActive = !Codex.yakuCat;
      const aw = UI.measure('全部', B(11)) + 16;
      const hov = UI.hit(bx, sortY, aw, 22);
      hotChip(bx, sortY, aw, 22, '全部');
      UI.roundRect(UI.ctx, bx, sortY, aw, 22, 5);
      UI.ctx.fillStyle = allActive ? 'rgba(216,171,78,0.24)' : 'rgba(255,255,255,0.03)';
      UI.ctx.fill();
      UI.ctx.strokeStyle = allActive ? P.gold : 'rgba(255,255,255,0.12)';
      UI.ctx.lineWidth = 1;
      UI.ctx.stroke();
      UI.text('全部', bx + aw / 2, sortY + 11, { size: B(11), color: allActive ? P.gold : P.dim, align: 'center' });
      if (hov && UI.input.pressed) {
        Codex.yakuCat = null;
        Codex.yakuScroll = 0;
        UI.sfx('click');
      }
      bx += aw + 5;
      // 类别按钮放不下就折行到右侧统计处（这里简化：只画能放下的）
      // 只列「真的有番种」的类别，避免点进去空空如也
      const usedCats = new Set((DB.all() || []).map((y) => y.cat));
      for (const cat of DB.CAT_ORDER) {
        if (!usedCats.has(cat)) continue;
        const cw2 = UI.measure(cat, B(11)) + 16;
        if (bx + cw2 > x + w - 130) break;
        const act = Codex.yakuCat === cat;
        const hv = UI.hit(bx, sortY, cw2, 22);
        hotChip(bx, sortY, cw2, 22, cat);
        UI.roundRect(UI.ctx, bx, sortY, cw2, 22, 5);
        UI.ctx.fillStyle = act ? 'rgba(216,171,78,0.24)' : hv ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)';
        UI.ctx.fill();
        UI.ctx.strokeStyle = act ? P.gold : 'rgba(255,255,255,0.12)';
        UI.ctx.lineWidth = 1;
        UI.ctx.stroke();
        UI.text(cat, bx + cw2 / 2, sortY + 11, { size: B(11), color: act ? P.gold : P.dim, align: 'center' });
        if (hv && UI.input.pressed) {
          Codex.yakuCat = act ? null : cat;
          Codex.yakuScroll = 0;
          UI.sfx('click');
        }
        bx += cw2 + 5;
      }
    }

    // 右侧统计
    const nAll = DB ? DB.all().length : list.length;
    UI.text('共 ' + nAll + ' 种' + (list.length !== nAll ? '（显示 ' + list.length + '）' : ''), x + w, sortY + 11, {
      size: B(11), color: P.dim2, align: 'right',
    });

    // ---- 列表 ----
    // 正文放大后，行高 46 且每行两段文字，底部必须比原来多留一些，
    // 否则最后一行的「效果」那行会和底部的番数→倍率条重叠。
    const footH = 46;
    const listTop = y + 54;
    const listBottom = y + h - footH - 10;
    const rowH = 46;
    const rowsMax = Math.max(1, Math.floor((listBottom - listTop) / rowH));
    const maxScroll = Math.max(0, list.length - rowsMax);
    Codex.yakuScroll = Math.max(0, Math.min(maxScroll, Codex.yakuScroll || 0));
    {
      const rowH = 34;
      const before = Codex.yakuScroll || 0;
      dragScroll(x, listTop, w, listBottom - listTop, before, (v) => {
        Codex.yakuScroll = Math.max(0, Math.min(maxScroll, v));
      }, rowH);
      if (maxScroll > 0 && UI.input.wheel && UI.hit(x, listTop, w, listBottom - listTop)) {
        Codex.yakuScroll = Math.max(0, Math.min(maxScroll, (Codex.yakuScroll || 0) + UI.input.wheel));
      }
    }
    const scroll = Codex.yakuScroll || 0;

    const CAT_COLOR = {
      基础: P.dim, 花色: P.blue, 刻子: P.crimson, 顺子: P.jade, '数字范围': '#8fc37a',
      幺九: '#d8a24a', 三元四喜: '#c96fb0', 特殊形态: '#7fb4d8',
    };
    // v1.17：按番数排序时也分组（1 番 / 2 番 / …），用左侧色条 + 组名
    const hanColor = (h) => (h >= 16 ? P.gold : h >= 8 ? P.goldDim : h >= 4 ? P.blue : P.dim2);
    const byCat = Codex.yakuSort === 'cat';
    let lastGroup = null;
    for (let i = 0; i < rowsMax && scroll + i < list.length; i++) {
      const yk = list[scroll + i];
      if (!yk) break;
      const yy = listTop + i * rowH;
      UI.panel(x, yy, w, rowH - 4, { r: 6, top: '#241d16', bottom: '#1a1510', border: '#3c3226', lw: 1.1 });

      // 左侧：色条 + 组名。按类别排序时是类别，按番数排序时是「N 番」
      const groupKey = byCat ? yk.cat : yk.han;
      const groupColor = byCat ? CAT_COLOR[yk.cat] || P.dim2 : hanColor(yk.han);
      const isNew = groupKey !== lastGroup;
      UI.ctx.fillStyle = groupColor;
      UI.ctx.globalAlpha = isNew ? 0.95 : 0.4;
      UI.roundRect(UI.ctx, x + 2, yy + 2, 3, rowH - 8, 2);
      UI.ctx.fill();
      UI.ctx.globalAlpha = 1;
      if (isNew) {
        lastGroup = groupKey;
        UI.text(byCat ? yk.cat : yk.han + ' 番', x + 12, yy + 13, {
          size: B(10), color: groupColor, weight: 'bold',
        });
      }

      const nameX = x + 62;
      UI.text(yk.name, nameX, yy + 14, { size: B(13), color: P.gold, weight: 'bold' });

      // 役满徽章：紧跟在番名后面（役满是纵向标记，不是一个类别）
      if (yk.tier === '役满') {
        const nameW = UI.measure(yk.name, B(13), null, 'bold');
        const bw2 = UI.measure('役满', B(9.5)) + 10;
        const bxx = nameX + nameW + 6;
        UI.roundRect(UI.ctx, bxx, yy + 4, bw2, 16, 3);
        UI.ctx.fillStyle = 'rgba(216,171,78,0.28)';
        UI.ctx.fill();
        UI.ctx.strokeStyle = 'rgba(216,171,78,0.75)';
        UI.ctx.lineWidth = 1;
        UI.ctx.stroke();
        UI.text('役满', bxx + bw2 / 2, yy + 12, { size: B(9.5), color: P.gold, align: 'center', weight: 'bold' });
      }

      /* 列位对齐（v1.17 两种排序共用同一套列位）：
       *   左侧 0~62     分组色条 + 组名（类别 / N 番）
       *   62~200        番名 + 役满徽章
       *   212 右对齐    「N 番」——只在按类别排序时画（按番数排序时组名已经是番数，不重复）
       *   220~          类别标签
       *   之后          条件 / 效果
       */
      if (byCat) {
        UI.text(yk.han + ' 番', x + 212, yy + 14, { size: B(12), color: P.ivory, align: 'right', weight: 'bold' });
      }

      // 类别标签
      {
        const cw3 = UI.measure(yk.cat, B(10)) + 12;
        UI.roundRect(UI.ctx, x + 220, yy + 5, cw3, 17, 4);
        UI.ctx.fillStyle = 'rgba(255,255,255,0.05)';
        UI.ctx.fill();
        UI.text(yk.cat, x + 220 + cw3 / 2, yy + 13.5, { size: B(10), color: CAT_COLOR[yk.cat] || P.dim2, align: 'center' });
      }

      const textX = x + 220 + UI.measure(yk.cat, B(10)) + 20;
      // 条件行：国标官方名 / 国标原番值 作为前缀，方便和官方规则对照
      const prefix = (yk.alias ? '又称「' + yk.alias + '」 · ' : '') + (yk.guobiao != null ? '国标 ' + yk.guobiao + ' 番 · ' : '');
      UI.text(prefix + yk.need, textX, yy + 14, { size: B(11.5), color: P.dim, maxWidth: x + w - textX - 10 });
      // 效果行：被更高级番种覆盖时补一句提示
      const effText = yk.superseded && yk.superseded.length
        ? yk.eff + '　（与「' + yk.superseded.map((k) => (DB.get(k) || {}).name || k).join('/') + '」同时成立时取高者）'
        : yk.eff;
      UI.text(effText, textX, yy + 32, { size: B(11), color: '#9fe0c4', maxWidth: x + w - textX - 10 });
    }

    if (maxScroll > 0) {
      UI.text((UI.portrait ? '上下滑动查看（' : '滚轮查看（') + (scroll + 1) + '-' + Math.min(list.length, scroll + rowsMax) + '/' + list.length + '）', x + w, listTop - 8, {
        size: B(10.5), color: P.dim2, align: 'right',
      });
    }

    // ---- 底部：番数 → 倍率 ----
    const fy = y + h - footH + 4;
    UI.text('番数 → 倍率', x, fy + 14, { size: B(12), color: P.gold, weight: 'bold' });
    let hx = x + 86;
    const hans = [1, 2, 3, 4, 5, 6, 8, 10, 12, 13, 16];
    for (const hn of hans) {
      const label = hn + '番 ×' + hanMult(hn).toFixed(2);
      const cw = UI.measure(label, B(11)) + 16;
      if (hx + cw > x + w) break;
      UI.chip(hx, fy + 3, label, { size: B(11), color: P.ivory, bg: 'rgba(216,171,78,0.12)', border: 'rgba(216,171,78,0.4)' });
      hx += cw + 5;
    }
  }

  function drawRelics(x, y, w, h) {
    // 按稀有度排序：史诗 → 稀有 → 普通（反馈：没按稀有度排列、还只显示一部分）
    const RARITY_ORDER = { epic: 0, rare: 1, common: 2 };
    const RARITY_NAME = { epic: '史诗', rare: '稀有', common: '普通' };
    const RARITY_COLOR = { epic: P.crimson, rare: P.blue, common: P.dim2 };
    // v1.17 修：之前只列 RELIC_ORDER（27 件基础），把 5 件需要解锁的遗物漏掉了。
    // 图鉴应该展示全部 32 件，未解锁的标出来。
    const lockedIds = Content.RELIC_LOCKED || [];
    /* v1.25（玩家反馈「遗物获得过却显示未获得」）：
     * 之前这里只看静态的 RELIC_LOCKED 列表，不看存档，所以解锁过的遗物也一直挂着「未解锁」。
     * 现在同时看存档里的 reptiles 列表（Save.isUnlocked('relic', id)）。 */
    const saveRelics = MJF.Save && MJF.Save.unlockedRelicList ? MJF.Save.unlockedRelicList() : [];
    // v1.23：通用遗物也进图鉴（可重复获得，池子抽干后才出现）
    const universalIds = Content.UNIVERSAL_RELIC ? [Content.UNIVERSAL_RELIC] : [];
    const allIds = Content.RELIC_ORDER.concat(lockedIds.filter((id) => Content.RELICS[id])).concat(universalIds);
    const ids = allIds.slice().sort((a, b) => {
      const ra = RARITY_ORDER[Content.RELICS[a].rarity] != null ? RARITY_ORDER[Content.RELICS[a].rarity] : 3;
      const rb = RARITY_ORDER[Content.RELICS[b].rarity] != null ? RARITY_ORDER[Content.RELICS[b].rarity] : 3;
      if (ra !== rb) return ra - rb;
      // 同稀有度：已解锁的排前面
      const la = lockedIds.indexOf(a) >= 0 ? 1 : 0;
      const lb = lockedIds.indexOf(b) >= 0 ? 1 : 0;
      if (la !== lb) return la - lb;
      return Content.RELICS[a].name.localeCompare(Content.RELICS[b].name, 'zh');
    });
    const cols = 2;
    const cw = (w - 12) / cols;
    const rowH = 62;
    const rowsMax = Math.max(1, Math.floor(h / rowH));
    const totalRows = Math.ceil(ids.length / cols);
    const maxScroll = Math.max(0, totalRows - rowsMax);
    Codex.relicScroll = Math.max(0, Math.min(maxScroll, Codex.relicScroll || 0));
    {
      dragScroll(x, y, w, h, Codex.relicScroll || 0, (v) => {
        Codex.relicScroll = Math.max(0, Math.min(maxScroll, v));
      }, 26);
      if (maxScroll > 0 && UI.input.wheel && UI.hit(x, y, w, h)) {
        Codex.relicScroll = Math.max(0, Math.min(maxScroll, (Codex.relicScroll || 0) + UI.input.wheel));
      }
    }
    const scroll = Codex.relicScroll || 0;
    const ctx = UI.ctx;
    for (let i = 0; i < ids.length; i++) {
      const row = Math.floor(i / cols) - scroll;
      if (row < 0 || row >= rowsMax) continue;
      const id = ids[i];
      const r = Content.RELICS[id];
      const col = i % cols;
      const cx = x + col * (cw + 12);
      const cy = y + row * rowH;
      const isLocked = lockedIds.indexOf(id) >= 0 && saveRelics.indexOf(id) < 0;
      ctx.save();
      if (isLocked) ctx.globalAlpha = 0.72;
      UI.panel(cx, cy, cw, 54, { r: 8, top: '#241d16', bottom: '#1a1510', border: isLocked ? '#4a3c2c' : '#3c3226', lw: 1.2 });
      if (MJF.Sprites && MJF.Sprites.drawIcon) {
        MJF.Sprites.drawIcon(ctx, r.icon || 'scroll', cx + 24, cy + 27, 26, { color: RARITY_COLOR[r.rarity] || P.gold });
      }
      UI.text(r.name, cx + 46, cy + 16, { size: B(13), color: P.ivory, weight: 'bold' });
      // v1.17：未解锁的遗物也要出现在图鉴里，名字后面挂一枚徽章
      if (isLocked) {
        const nameW = UI.measure(r.name, B(13), null, 'bold');
        const lw = UI.measure('未解锁', B(9.5)) + 12;
        const lx = cx + 46 + nameW + 8;
        UI.roundRect(ctx, lx, cy + 5, lw, 15, 3);
        ctx.fillStyle = 'rgba(216,171,78,0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(216,171,78,0.55)';
        ctx.lineWidth = 1;
        ctx.stroke();
        UI.text('未解锁', lx + lw / 2, cy + 12.5, { size: B(9.5), color: P.goldDim, align: 'center' });
      } else if (Content.UNIVERSAL_RELIC && id === Content.UNIVERSAL_RELIC) {
        // v1.23：通用遗物标一枚「可重复」
        const nameW = UI.measure(r.name, B(13), null, 'bold');
        const lw = UI.measure('可重复', B(9.5)) + 12;
        const lx = cx + 46 + nameW + 8;
        UI.roundRect(ctx, lx, cy + 5, lw, 15, 3);
        ctx.fillStyle = 'rgba(143,208,255,0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(143,208,255,0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();
        UI.text('可重复', lx + lw / 2, cy + 12.5, { size: B(9.5), color: P.blue, align: 'center' });
      }
      UI.text(RARITY_NAME[r.rarity] || '普通', cx + cw - 10, cy + 16, {
        size: B(10), color: RARITY_COLOR[r.rarity] || P.dim2, align: 'right',
      });
      UI.text(r.desc, cx + 46, cy + 36, { size: B(10.5), color: P.dim, maxWidth: cw - 58 });
      ctx.restore();
    }
    if (maxScroll > 0) {
      UI.text((UI.portrait ? '上下滑动查看（' : '滚轮查看（') + (scroll + 1) + '-' + Math.min(totalRows, scroll + rowsMax) + '/' + totalRows + ' 行 · 共 ' + ids.length + ' 件）', x + w, y - 10, {
        size: B(10.5), color: P.dim2, align: 'right',
      });
    } else {
      UI.text('共 ' + ids.length + ' 件 · 按稀有度排序', x + w, y - 10, { size: B(10.5), color: P.dim2, align: 'right' });
    }
  }

  // 牌师（角色）一览
  // 局外成长：解锁进度 + 成就 + 统计
  function drawProgress(x, y, w, h) {
    const Save = MJF.Save;
    if (!Save) {
      UI.text('存档模块未加载', x, y + 20, { size: BX(13), color: P.dim });
      return;
    }
    const sv = Save.load();
    const prog = Save.progressList();
    const achs = Save.achievementList();

    // 统计条
    UI.text('累计对局 ' + sv.runs + ' · 通关 ' + sv.wins + ' · 最远 R' + sv.bestRound +
      ' · 最高番 ' + sv.bestHan + ' · 总击杀 ' + sv.totalKills,
      x, y + 8, { size: BX(12), color: P.dim });

    /* v1.21：解锁条目已经有 14 条，一列按 42 行距排会漏掉最后几条。
     * 改成「左半区两小列 + 右半区成就」，字号也能顺势放大。 */
    const leftW = Math.floor((w - 26) * 0.63);
    const colW = Math.floor((leftW - 16) / 2);
    UI.text('解锁进度', x, y + 34, { size: 16, color: P.gold, weight: 'bold' });
    // v1.26：解锁条目 21 条，两列各 11 行；成就 10 条，行距收紧
    const perCol = Math.ceil(prog.length / 2);
    const rowH = 42;
    for (let i = 0; i < prog.length; i++) {
      const p = prog[i];
      const col = Math.floor(i / perCol);
      const row = i % perCol;
      const px = x + col * (colW + 16);
      const ly = y + 62 + row * rowH;
      if (col > 1) break;
      const colr = p.done ? P.jade : P.dim2;
      UI.text((p.done ? '✓ ' : '○ ') + p.name, px, ly, { size: BX(12), color: colr });
      UI.text(p.desc, px + 4, ly + 19, { size: BX(10.5), color: P.dim2, maxWidth: colW - 10 });
      if (!p.done && p.progress) {
        UI.text(p.progress, px + colW - 8, ly, { size: BX(10.5), color: P.goldDim, align: 'right' });
      }
    }

    // 右：成就
    const rx = x + leftW + 20;
    UI.text('成就', rx, y + 34, { size: 16, color: P.gold, weight: 'bold' });
    let ry = y + 62;
    for (const a of achs) {
      if (ry > y + h - 34) break;
      UI.text((a.done ? '★ ' : '☆ ') + a.name, rx, ry, { size: BX(11.5), color: a.done ? P.gold : P.dim2 });
      UI.text(a.desc, rx + 4, ry + 17, { size: BX(10), color: a.done ? P.dim : P.dim2, maxWidth: w - leftW - 30 });
      ry += 46;
    }

    // 底部：容量扩展说明（下边距留够，避免压住最后一条）
    UI.text('容量扩展：手牌上限 +' + sv.handBonus + ' · 商店栏位 +' + sv.shopBonus +
      '（局外成长只解锁内容与容量，不提供永久攻击力加成）',
      x, y + h - 12, { size: BX(10.5), color: P.dim2, maxWidth: w });
  }

  function drawCharacters(x, y, w, h) {
    const list = Object.values(Content.CHARACTERS);
    UI.text('选择不同牌师会改变开局资源与被动路线。', x, y + 12, { size: BX(13), color: P.dim });

    const cardW = (w - 16) / 2;
    // v1.21：正文放大到 BX 后卡片一起加高，描述最多 4 行，行距 19
    const cardH = 138;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const cx = x + (i % 2) * (cardW + 16);
      const cy = y + 38 + Math.floor(i / 2) * (cardH + 10);
      UI.panel(cx, cy, cardW, cardH, { r: 10, top: '#241d16', bottom: '#1a1510', border: '#3c3226', lw: 1.3 });
      UI.text(c.name, cx + 14, cy + 24, { size: 19, color: P.gold, weight: 'bold' });
      UI.text(c.title, cx + 14 + UI.measure(c.name, 19) + 10, cy + 25, { size: BX(11), color: P.dim2 });
      // 描述按标点断行
      const segs = (c.desc || '').replace(/。$/, '').split('。');
      const lines = [];
      for (const seg of segs) {
        if (!seg.trim()) continue;
        for (const l of UI.wrap(seg.trim() + '。', cardW - 28, BX(12))) lines.push(l);
      }
      lines.slice(0, 4).forEach((l, li) => UI.text(l, cx + 14, cy + 50 + li * 19, { size: BX(12), color: P.ivory }));
      // v1.17：玩家要求牌师页去掉「起始金币」——所有牌师都是 10 金，
      // 统一在「玩法说明」里讲初始资源，这里不再重复。
    }
  }

  function drawEnemies(x, y, w, h) {
    const ids = Content.ENEMY_ORDER.concat(['shuffle', 'breaker', 'mirror', 'thirteen', 'tyrant']);
    const cols = 2;
    const cw = (w - 12) / cols;
    // v1.21：玩家反馈这一页字太小 —— 正文整体放大，卡片加高，行距调开
    const rowH = 122;
    const ctx = UI.ctx;
    // 敌人数量超过可视范围时用滚轮（v1.8 新增 3 种普通/精英 + 1 个首领）
    const rowsMax = Math.max(1, Math.floor(h / rowH));
    const totalRows = Math.ceil(ids.length / cols);
    const maxScroll = Math.max(0, totalRows - rowsMax);
    Codex.enemyScroll = Math.max(0, Math.min(maxScroll, Codex.enemyScroll || 0));
    {
      dragScroll(x, y, w, h, Codex.enemyScroll || 0, (v) => {
        Codex.enemyScroll = Math.max(0, Math.min(maxScroll, v));
      }, 26);
      if (maxScroll > 0 && UI.input.wheel && UI.hit(x, y, w, h)) {
        Codex.enemyScroll = Math.max(0, Math.min(maxScroll, (Codex.enemyScroll || 0) + UI.input.wheel));
      }
    }
    const scroll = Codex.enemyScroll || 0;
    for (let i = 0; i < ids.length; i++) {
      const d = Content.ENEMIES[ids[i]];
      if (!d) continue;
      const col = i % cols;
      const row = Math.floor(i / cols) - scroll;
      if (row < 0 || row >= rowsMax) continue;
      const cx = x + col * (cw + 12);
      const cy = y + row * rowH;
      UI.panel(cx, cy, cw, rowH - 8, { r: 8, top: '#241d16', bottom: '#1a1510', border: '#3c3226', lw: 1.2 });
      if (MJF.Sprites && MJF.Sprites.drawEnemy) {
        MJF.Sprites.drawEnemy(ctx, ids[i], cx + 42, cy + 34, 56, Codex.t || 0, { hpRatio: undefined });
      }
      UI.text(d.name, cx + 82, cy + 18, { size: 15, color: d.boss ? P.crimson : d.kind === 'elite' ? P.gold : P.ivory, weight: 'bold' });
      UI.text('生命 ' + d.hp + ' · 护甲 ' + d.armor + ' · 法抗 ' + d.mres + ' · 速度 ' + d.speed, cx + 82, cy + 37, { size: BX(9.5), color: P.dim, maxWidth: cw - 92 });
      UI.text('漏怪 -' + (d.finalBoss ? '全部' : d.boss ? 20 : d.kind === 'elite' ? 5 : 1), cx + cw - 10, cy + 18, { size: BX(10), color: d.boss ? P.crimson : P.dim2, align: 'right' });
      // 机制说明（玩家反馈：敌方机制不可见）
      const mech = Content.enemyMechanics ? Content.enemyMechanics(ids[i]) : [];
      let my = cy + 58;
      if (mech.length) {
        for (const m of mech.slice(0, 2)) {
          if (my > cy + rowH - 36) break;
          UI.text('· ' + m.what, cx + 82, my, { size: BX(10), color: '#e8c070', maxWidth: cw - 92 });
          my += 18;
        }
        UI.text('应对：' + mech[0].counter, cx + 12, cy + rowH - 18, { size: BX(10), color: '#9fe0c4', maxWidth: cw - 24 });
      } else {
        UI.text('· 无特殊机制（靠输出）', cx + 82, my, { size: BX(10), color: P.dim2 });
      }
    }
    if (maxScroll > 0) {
      UI.text((UI.portrait ? '上下滑动查看（' : '滚轮查看（') + (scroll + 1) + '-' + Math.min(totalRows, scroll + rowsMax) + '/' + totalRows + ' 行 · 共 ' + ids.length + ' 种）', x + w, y - 8, {
        size: BX(10.5), color: P.dim2, align: 'right',
      });
    }
    // 敌人画像需要时间推进做动画
    Codex.t = (Codex.t || 0) + 1 / 60;
  }

  /* ---------------- 机制说明页（v1.8） ----------------
   * 玩家反馈「伤害计算不清、敌方机制有没有 bug 玩家不知道」，
   * 把核心公式与判定规则一次讲清，而不是散落在各处提示里。 */
  function drawMechanics(x, y, w, h) {
    const cols = 2;
    const colW = (w - 20) / cols;
    // v1.21：字号放大到 BX 后，每行控制在 34 字以内，保证 2 列布局不折行、不压边框
    const boxes = [
      {
        title: '伤害怎么算',
        lines: [
          '单次伤害 = 攻击 × 100/(100+护甲) × 倍率',
          '· 物理看护甲，法术看法抗（条子与花牌）',
          '· 有效护甲 = 护甲×(1-穿透) － 破甲，最低 0',
          '· 胡牌倍率按番数查表（1番×1.30 … 10番×7.00）',
          '· 增伤：番型、花色、易伤、精英/首领、三元（每 100 金）',
          '· 番型/遗物可附带弹射、爆炸、中毒、吸血、减速',
          '· 鼠标放在单位上可看逐项拆解',
        ],
      },
      {
        title: '漏怪与保护点',
        lines: [
          '普通敌人 −1，精英 −5，小首领 −20',
          '最终首领进入保护点 = 直接判负',
          '保护点归零立即失败，关卡内不自动回复',
          '怪出完后 2 分钟无漏怪、无掉血 → 永控，清场不扣血',
          '否则进入血月：敌人免控免减速、不再被阻挡',
          '「血气方刚」等遗物与事件可回复保护点',
        ],
      },
      {
        title: '组合与合并',
        lines: [
          '只有「紧挨着」的牌才会合并，隔开不会',
          '对子 2 格、刻子/顺子 3 格、杠 4 张占 3 格',
          '杠只能把第 4 张直接压在刻子上',
          '把牌压到别的牌上 = 替换，换下的回手牌',
          '每次落子后重扫全场，新组合自动合体',
        ],
      },
      {
        title: '胡牌与番数',
        lines: [
          '四组面子 + 一组将牌（14 席）即胡牌',
          '特殊牌型：七对子、十三幺、连七对等',
          '番数相加 → 查表得倍率，作用于全部单位',
          '番数提升会再次通报（倍率替换不是叠加）',
        ],
      },
      {
        title: '站位与阻挡',
        lines: [
          '压在路上：生命 +、防御 +、可阻挡敌人',
          '在场外：攻击 +、射程 +，但不会被攻击',
          '金色小点标出能同时覆盖两条路的格子',
          '阻挡数按路上格数比例分配',
        ],
      },
      {
        title: '敌方机制读法',
        lines: [
          '带机制的敌人会在图鉴里标明机制与应对',
          '战斗中把鼠标放到敌人身上查看详情',
          '常见机制：减速、闪避、吞金币、回甲、召唤',
          '还有反伤、封印、护盾、抗性切换、回血、狂暴',
          'v1.22 新增：中毒（无视防御持续掉血）、吸血',
        ],
      },
    ];
    const boxH = Math.floor((h - 12) / 3) - 8;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const bx = x + col * (colW + 20);
      const by = y + row * (boxH + 12);
      UI.panel(bx, by, colW, boxH, { r: 8, top: '#241d16', bottom: '#1a1510', border: '#3c3226', lw: 1.2 });
      UI.text(b.title, bx + 12, by + 19, { size: 16, color: P.gold, weight: 'bold' });
      let ly = by + 40;
      for (const ln of b.lines) {
        const wrapped = UI.wrap(ln, colW - 24, BX(11));
        for (const l of wrapped) {
          if (ly > by + boxH - 10) break;
          UI.text(l, bx + 12, ly, { size: BX(11), color: l.charAt(0) === '·' ? '#9fe0c4' : P.ivory });
          ly += 20;
        }
        ly += 2;
        if (ly > by + boxH - 10) break;
      }
    }
  }

  MJF.Codex = Codex;
})(typeof globalThis !== 'undefined' ? globalThis : this);
