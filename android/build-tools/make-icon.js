// 生成雀阵防线的 launcher 图标：深色底 + 麻将牌（五筒）造型
// 纯手写 PNG 编码（zlib + CRC32），不依赖任何第三方库。
//
// 用法：node make-icon.js <res目录>
// 输出：<res>/mipmap-mdpi/ic_launcher.png  ... mipmap-xxxhdpi/ic_launcher.png
//       <res>/../icon-preview-512.png（预览用，不进包）

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SS = 2; // 超采样倍数

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 6;  // color type RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // no interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const clamp = (v, a = 0, b = 255) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

function mix(c1, c2, t) {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

// 圆角矩形有向距离场（负数在内部）
function roundRectSDF(px, py, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const hw = (x1 - x0) / 2 - r, hh = (y1 - y0) / 2 - r;
  const dx = Math.abs(px - cx) - hw;
  const dy = Math.abs(py - cy) - hh;
  const ox = Math.max(dx, 0), oy = Math.max(dy, 0);
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function circleSDF(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

// 在 2x 画布上渲染，再降采样
function render(size) {
  const W = size * SS;
  const buf = new Float32Array(W * W * 4); // premultiplied-ish straight alpha，先存 straight

  const BG0 = [26, 19, 12];
  const BG1 = [11, 9, 7];
  const CREAM0 = [246, 236, 214];
  const CREAM1 = [214, 190, 150];
  const GOLD = [216, 171, 78];
  const GOLD_D = [150, 112, 42];
  const RED = [176, 62, 47];
  const RED_D = [120, 36, 26];

  const u = W / 512; // 以 512 为设计单位
  // 牌面几何
  const tx0 = 106 * u, tx1 = 406 * u;
  const ty0 = 66 * u, ty1 = 446 * u;
  const tr = 46 * u;

  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let r = 0, g = 0, b = 0, a = 255;

      // --- 背景：以牌心为中心的径向渐变 ---
      const dx = (x - 256 * u) / (420 * u);
      const dy = (y - 250 * u) / (420 * u);
      const d = Math.sqrt(dx * dx + dy * dy);
      const t = clamp(d, 0, 1);
      [r, g, b] = mix(BG0, BG1, t * t);

      // 背景细纹（很淡的斜线，避免纯色发死）
      const stripe = Math.sin(((x + y) / u) * 0.9) * 0.5 + 0.5;
      r += stripe * 3; g += stripe * 2.2; b += stripe * 1.2;

      // --- 牌的外投影 ---
      const shadow = roundRectSDF(x, y - 14 * u, tx0, ty0, tx1, ty1, tr);
      if (shadow > 0) {
        const k = clamp(1 - shadow / (26 * u), 0, 1);
        const f = k * k * 0.55;
        r = lerp(r, 0, f); g = lerp(g, 0, f); b = lerp(b, 0, f);
      }

      // --- 牌身 ---
      const body = roundRectSDF(x, y, tx0, ty0, tx1, ty1, tr);
      if (body < 0) {
        // 竖向渐变 + 左上高光
        const vt = clamp((y - ty0) / (ty1 - ty0), 0, 1);
        let c = mix(CREAM0, CREAM1, vt * 0.9);
        const hi = clamp(1 - Math.hypot(x - tx0 * 1.15, y - ty0 * 1.1) / (300 * u), 0, 1);
        c = mix(c, [255, 252, 245], hi * hi * 0.55);
        r = c[0]; g = c[1]; b = c[2];

        // 金色描边（牌面内缩一圈）
        const inset = roundRectSDF(x, y, tx0 + 13 * u, ty0 + 13 * u, tx1 - 13 * u, ty1 - 13 * u, tr * 0.82);
        if (inset < 0 && inset > -9 * u) {
          const bw = clamp((inset + 9 * u) / (9 * u), 0, 1); // 靠外更实
          const gc = mix(GOLD, GOLD_D, vt);
          const f = bw * 0.95;
          r = lerp(r, gc[0], f); g = lerp(g, gc[1], f); b = lerp(b, gc[2], f);
        }

        // --- 五筒图案（梅花状五个红点）---
        const cx = 256 * u, cy = 256 * u;
        const off = 74 * u;
        const dotR = 38 * u;
        const dots = [
          [cx - off, cy - off], [cx + off, cy - off],
          [cx, cy],
          [cx - off, cy + off], [cx + off, cy + off],
        ];
        for (let k = 0; k < dots.length; k++) {
          const [ox, oy] = dots[k];
          const sd = circleSDF(x, y, ox, oy, dotR);
          if (sd < 0) {
            // 环形：外圈深红，内圈亮红，中心留一点浅色
            const rr = Math.hypot(x - ox, y - oy) / dotR;
            let c;
            if (rr > 0.62) c = mix(RED, RED_D, (rr - 0.62) / 0.38);
            else c = mix([228, 96, 74], RED, rr / 0.62);
            const shade = 1 - clamp(Math.hypot(x - (ox - dotR * 0.35), y - (oy - dotR * 0.35)) / (dotR * 2.1), 0, 1) * 0.28;
            r = c[0] * shade; g = c[1] * shade; b = c[2] * shade;
            // 内孔
            const inner = circleSDF(x, y, ox, oy, dotR * 0.34);
            if (inner < 0) {
              r = lerp(r, 252, 0.85); g = lerp(g, 244, 0.85); b = lerp(b, 226, 0.85);
            }
          }
        }
      } else if (body < 2.2 * u) {
        // 牌外缘一圈更深的描边，增加立体感
        const f = clamp(1 - body / (2.2 * u), 0, 1) * 0.5;
        r = lerp(r, 60, f); g = lerp(g, 44, f); b = lerp(b, 24, f);
      }

      buf[i] = clamp(r); buf[i + 1] = clamp(g); buf[i + 2] = clamp(b); buf[i + 3] = a;
    }
  }

  // --- 降采样 ---
  const out = Buffer.alloc(size * size * 4);
  const n = SS * SS;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = (((y * SS + sy) * W) + (x * SS + sx)) * 4;
          r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
        }
      }
      const o = (y * size + x) * 4;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = 255;
    }
  }
  return out;
}

function main() {
  const resDir = process.argv[2];
  if (!resDir) {
    console.error('usage: node make-icon.js <res-dir>');
    process.exit(1);
  }
  const densities = [
    ['mdpi', 48],
    ['hdpi', 72],
    ['xhdpi', 96],
    ['xxhdpi', 144],
    ['xxxhdpi', 192],
  ];
  for (const [d, px] of densities) {
    const dir = path.join(resDir, 'mipmap-' + d);
    fs.mkdirSync(dir, { recursive: true });
    const png = encodePNG(px, px, render(px));
    fs.writeFileSync(path.join(dir, 'ic_launcher.png'), png);
    console.log('icon ' + d + ' ' + px + 'x' + px + ' -> ' + png.length + ' bytes');
  }
  // 512 预览图（不进 APK）
  const preview = path.join(resDir, '..', 'icon-preview-512.png');
  fs.writeFileSync(preview, encodePNG(512, 512, render(512)));
  console.log('preview -> ' + path.resolve(preview));
}

main();
