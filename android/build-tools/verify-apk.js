const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const apk = process.argv[2];
if (!apk) {
  console.error('usage: node verify-apk.js <apk>');
  process.exit(1);
}
const buf = fs.readFileSync(apk);
let eocd = -1;
for (let i = buf.length - 22; i >= 0; i--) {
  if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
}
const entries = buf.readUInt16LE(eocd + 10);
let p = buf.readUInt32LE(eocd + 16);
const list = [];
for (let i = 0; i < entries; i++) {
  const method = buf.readUInt16LE(p + 10);
  const csize = buf.readUInt32LE(p + 20);
  const usize = buf.readUInt32LE(p + 24);
  const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
  const lo = buf.readUInt32LE(p + 42);
  const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
  list.push({ name, method, csize, usize, lo });
  p += 46 + nl + el + cl;
}

console.log('== 条目 ==');
for (const e of list) {
  const methodName = e.method === 0 ? 'store' : 'deflate';
  // zipalign 对齐检查：store 条目数据起点应 4 字节对齐
  const lnl = buf.readUInt16LE(e.lo + 26), lel = buf.readUInt16LE(e.lo + 28);
  const dataStart = e.lo + 30 + lnl + lel;
  const aligned = e.method === 0 ? (dataStart % 4 === 0 ? 'aligned' : 'MISALIGNED(' + dataStart % 4 + ')') : '-';
  console.log(`  ${e.name.padEnd(42)} ${methodName.padEnd(8)} ${String(e.usize).padStart(9)}  ${aligned}`);
}

function readEntry(name) {
  const e = list.find((x) => x.name === name);
  if (!e) return null;
  const lnl = buf.readUInt16LE(e.lo + 26), lel = buf.readUInt16LE(e.lo + 28);
  const start = e.lo + 30 + lnl + lel;
  const raw = buf.subarray(start, start + e.csize);
  return e.method === 0 ? raw : zlib.inflateRawSync(raw);
}

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

console.log('\n== 资源 ==');
const arsc = list.find((x) => x.name === 'resources.arsc');
console.log('resources.arsc method=' + (arsc.method === 0 ? 'store' : 'deflate') + '（targetSdk 30+ 要求 store）');
const dex = readEntry('classes.dex');
console.log('classes.dex magic=' + JSON.stringify(dex.subarray(0, 8).toString('latin1')));
console.log('classes.dex sha256=' + sha(dex));

console.log('\n== assets/index.html 与源文件比对 ==');
const asset = readEntry('assets/index.html');
console.log('  包内 size=' + asset.length + ' sha256=' + sha(asset));
const candidates = [
  path.join(__dirname, '..', '..', '雀阵防线-单文件版.html'),
  path.join(__dirname, '..', '..', 'dist', '雀阵防线.html'),
];
for (const c of candidates) {
  if (!fs.existsSync(c)) continue;
  const src = fs.readFileSync(c);
  const same = sha(src) === sha(asset);
  console.log(`  ${path.basename(c)} size=${src.length} ${same ? 'IDENTICAL' : 'DIFFERENT'}`);
}
const local = path.join(__dirname, '..', 'assets', 'index.html');
if (fs.existsSync(local)) {
  const src = fs.readFileSync(local);
  console.log(`  assets/index.html(工程) size=${src.length} ${sha(src) === sha(asset) ? 'IDENTICAL' : 'DIFFERENT'}`);
}
