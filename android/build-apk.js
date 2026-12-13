#!/usr/bin/env node
/*
 * 雀阵前线 · 手工 APK 构建脚本（不用 Gradle）
 *
 * 流程：aapt2 compile -> aapt2 link -> javac -> d8 -> 塞 classes.dex -> zipalign
 *       -> keytool 自签 -> apksigner sign -> 验证
 *
 * 用法：
 *   node build-apk.js                    # 完整构建，产物进 dist/
 *   node build-apk.js --skip-sdk-check   # 跳过 SDK 版本自检
 *   node build-apk.js --source <html>    # 指定要打包的单文件 HTML
 *
 * SDK 路径按优先顺序取：--sdk 参数 > 环境变量 ANDROID_SDK_ROOT > D:\project\.android-sdk
 */

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const { isUtf8 } = require('buffer');

/**
 * 子进程输出解码：JDK 工具在管道下按平台 ANSI（本机 GBK）写中文，
 * aapt2 写的是 UTF-8。先按字节判断是不是合法 UTF-8，不是就退回 GBK。
 */
function decode(buf) {
  if (!buf || !buf.length) return '';
  if (isUtf8(buf)) return buf.toString('utf8');
  try {
    return new TextDecoder('gbk').decode(buf);
  } catch (e) {
    return buf.toString('latin1');
  }
}

// ---------------------------------------------------------------- 常量 / 参数

const ANDROID_DIR = path.resolve(__dirname);
const PROJECT_DIR = path.resolve(ANDROID_DIR, '..');
const BUILD_DIR = path.join(ANDROID_DIR, 'build');
const DIST_DIR = path.join(ANDROID_DIR, 'dist');
const RES_DIR = path.join(ANDROID_DIR, 'res');
const ASSETS_DIR = path.join(ANDROID_DIR, 'assets');
const JAVA_DIR = path.join(ANDROID_DIR, 'java');
const MANIFEST = path.join(ANDROID_DIR, 'AndroidManifest.xml');

const BUILD_TOOLS_VERSION = '34.0.0';
const COMPILE_SDK = 'android-34';
const MIN_SDK = '24';
const TARGET_SDK = '34';
const PACKAGE = 'com.mjf.frontline';
const APP_NAME = '雀阵前线';
const OUT_NAME = '雀阵前线.apk';

const KEYSTORE = path.join(ANDROID_DIR, 'debug.jks');
const KS_PASS = 'android';
const KEY_ALIAS = 'mjf';

const argv = process.argv.slice(2);
function argOf(name) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null;
}
const SKIP_SDK_CHECK = argv.includes('--skip-sdk-check');

// ---------------------------------------------------------------- 小工具

const C = process.stdout.isTTY
  ? { g: '\x1b[32m', y: '\x1b[33m', r: '\x1b[31m', b: '\x1b[36m', d: '\x1b[90m', x: '\x1b[0m' }
  : { g: '', y: '', r: '', b: '', d: '', x: '' };

let stepNo = 0;
function step(msg) {
  stepNo++;
  console.log(`\n${C.b}[${stepNo}]${C.x} ${msg}`);
}
function ok(msg) {
  console.log(`    ${C.g}OK${C.x} ${msg}`);
}
function info(msg) {
  console.log(`    ${C.d}${msg}${C.x}`);
}
function warn(msg) {
  console.log(`    ${C.y}WARN${C.x} ${msg}`);
}
function die(msg, extra) {
  console.error(`\n${C.r}BUILD FAILED${C.x}: ${msg}`);
  if (extra) console.error(extra);
  process.exit(1);
}

/** 跑一个外部命令；inherit 让它直接往控制台写，避免管道相关的权限/编码坑。 */
function run(cmd, args, opts) {
  opts = opts || {};
  const cwd = opts.cwd || ANDROID_DIR;
  const res = spawnSync(cmd, args, {
    cwd,
    env: opts.env || process.env,
    stdio: opts.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    windowsHide: true,
  });
  if (res.error) {
    die(`无法执行 ${cmd}：${res.error.message}`);
  }
  if (res.status !== 0) {
    const tail = opts.capture ? `\n--- output ---\n${decode(res.stdout)}\n${decode(res.stderr)}` : '';
    die(`${path.basename(cmd)} 退出码 ${res.status}`, tail);
  }
  if (!opts.capture) return '';
  const out = decode(res.stdout);
  const err = decode(res.stderr);
  return err ? out + (out ? '\n' : '') + err : out;
}

function rmrf(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

/** 和 run 一样，但失败不退出，返回 { ok, output }。 */
function tryRun(cmd, args, opts) {
  opts = opts || {};
  const res = spawnSync(cmd, args, {
    cwd: opts.cwd || ANDROID_DIR,
    env: opts.env || process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const output = (decode(res.stdout) + decode(res.stderr)).trim();
  return { ok: !res.error && res.status === 0, output, status: res.status, error: res.error };
}

function mb(bytes) {
  return (bytes / 1048576).toFixed(2) + ' MB';
}

/**
 * 打印子进程输出（Java 系工具写的是 UTF-8，直接 inherit 到 GBK 控制台会乱码，
 * 所以统一捕获后用 Node 打印）。
 */
function report(output, opts) {
  opts = opts || {};
  const skip = opts.skip || [];
  for (const line of String(output || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    if (skip.some((re) => re.test(t))) continue;
    info(t);
  }
}

function rel(p) {
  const r = path.relative(ANDROID_DIR, p);
  return r.startsWith('..') ? p : r;
}

// ---------------------------------------------------------------- zip 追加

function crc32(buf) {
  let table = crc32._t;
  if (!table) {
    table = crc32._t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  return (crc ^ -1) >>> 0;
}

function dosDateTime(y, mo, d, h, mi, s) {
  return {
    time: (h << 11) | (mi << 5) | Math.floor(s / 2),
    date: ((y - 1980) << 9) | (mo << 5) | d,
  };
}

/**
 * 把一个已存在文件之外的新条目插进 zip 的本地头区末尾（不碰已有条目一个字节），
 * 再重写中央目录和 EOCD。等价于 `zip -g`，但不依赖外部工具。
 */
function addStoredEntry(zipPath, entryName, data) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  const floor = Math.max(0, buf.length - 66000);
  for (let i = buf.length - 22; i >= floor; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) die('zip: 找不到 EOCD，base.apk 可能损坏');

  const totalEntries = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const commentLen = buf.readUInt16LE(eocd + 20);

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    die('zip: 不支持 ZIP64');
  }
  if (cdOffset + cdSize !== eocd) {
    die(`zip: 中央目录位置异常（cdOffset=${cdOffset}, cdSize=${cdSize}, eocd=${eocd}）`);
  }
  const comment = buf.subarray(eocd + 22, eocd + 22 + commentLen);
  const nameBuf = Buffer.from(entryName, 'utf8');
  const crc = crc32(data);
  const dt = dosDateTime(2024, 1, 1, 0, 0, 0);
  const localHeaderOffset = cdOffset; // 新本地头正好插在中央目录原位置

  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4); // version needed
  local.writeUInt16LE(0, 6); // flags
  local.writeUInt16LE(0, 8); // method 0 = store
  local.writeUInt16LE(dt.time, 10);
  local.writeUInt16LE(dt.date, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18); // compressed size
  local.writeUInt32LE(data.length, 22); // uncompressed size
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28); // extra len

  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4); // version made by
  cd.writeUInt16LE(20, 6); // version needed
  cd.writeUInt16LE(0, 8); // flags
  cd.writeUInt16LE(0, 10); // method
  cd.writeUInt16LE(dt.time, 12);
  cd.writeUInt16LE(dt.date, 14);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(data.length, 20);
  cd.writeUInt32LE(data.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt16LE(0, 30); // extra len
  cd.writeUInt16LE(0, 32); // comment len
  cd.writeUInt16LE(0, 34); // disk start
  cd.writeUInt16LE(0, 36); // internal attrs
  cd.writeUInt32LE(0, 38); // external attrs
  cd.writeUInt32LE(localHeaderOffset, 42);

  // 布局：[原有本地条目][新本地条目+数据][原中央目录 + 新中央记录][新 EOCD]
  // 新中央目录从"原中央目录开始的位置"往后顺延新条目长度即可
  const newCdOffset = cdOffset + local.length + nameBuf.length + data.length;
  const newCdSize = cdSize + cd.length + nameBuf.length;

  const eocdOut = Buffer.alloc(22);
  eocdOut.writeUInt32LE(0x06054b50, 0);
  eocdOut.writeUInt16LE(0, 4);
  eocdOut.writeUInt16LE(0, 6);
  eocdOut.writeUInt16LE(totalEntries + 1, 8);
  eocdOut.writeUInt16LE(totalEntries + 1, 10);
  eocdOut.writeUInt32LE(newCdSize, 12);
  eocdOut.writeUInt32LE(newCdOffset, 16);
  eocdOut.writeUInt16LE(comment.length, 20);

  const out = Buffer.concat([
    buf.subarray(0, cdOffset),
    local,
    nameBuf,
    data,
    buf.subarray(cdOffset, eocd), // 原中央目录（不含旧 EOCD）
    cd,
    nameBuf,
    eocdOut,
    comment,
  ]);
  fs.writeFileSync(zipPath, out);
  return { entriesBefore: totalEntries, entriesAfter: totalEntries + 1 };
}

/** 粗略列出 zip 条目名，用于验证（只读中央目录，不依赖外部工具）。 */
function listEntries(zipPath) {
  const buf = fs.readFileSync(zipPath);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const total = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const names = [];
  for (let i = 0; i < total; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    names.push(buf.subarray(p + 46, p + 46 + nameLen).toString('utf8'));
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return names;
}

// ---------------------------------------------------------------- SDK 定位

function resolveSdk() {
  const candidates = [];
  const fromArg = argOf('--sdk');
  if (fromArg) candidates.push(fromArg);
  if (process.env.ANDROID_SDK_ROOT) candidates.push(process.env.ANDROID_SDK_ROOT);
  if (process.env.ANDROID_HOME) candidates.push(process.env.ANDROID_HOME);
  candidates.push('D:\\project\\.android-sdk');
  candidates.push(path.join(PROJECT_DIR, '.android-sdk'));

  for (const c of candidates) {
    const aapt2 = path.join(c, 'build-tools', BUILD_TOOLS_VERSION, 'aapt2.exe');
    const jar = path.join(c, 'platforms', COMPILE_SDK, 'android.jar');
    if (fs.existsSync(aapt2) && fs.existsSync(jar)) return path.resolve(c);
  }
  die(
    `找不到可用的 Android SDK（需要 build-tools/${BUILD_TOOLS_VERSION} 和 platforms/${COMPILE_SDK}）。\n` +
      `已尝试：\n  ${candidates.join('\n  ')}\n` +
      `\n用 --sdk <path> 或环境变量 ANDROID_SDK_ROOT 指定。`
  );
}

function toolPaths(sdk) {
  const bt = path.join(sdk, 'build-tools', BUILD_TOOLS_VERSION);
  return {
    bt,
    aapt2: path.join(bt, 'aapt2.exe'),
    zipalign: path.join(bt, 'zipalign.exe'),
    d8Jar: path.join(bt, 'lib', 'd8.jar'),
    apksignerJar: path.join(bt, 'lib', 'apksigner.jar'),
    androidJar: path.join(sdk, 'platforms', COMPILE_SDK, 'android.jar'),
  };
}

/**
 * 列出可用的 d8 候选 jar。
 * build-tools/34.0.0 自带的是 D8 8.2.2-dev，遇到「匿名内部类」的 class 文件
 * 会抛 NullPointerException（Cannot invoke "String.length()" because parameter1 is null），
 * cmdline-tools 里的 r8.jar（D8 8.2.33）没这个毛病，所以按顺序试。
 */
function d8Candidates(sdk, preferred) {
  const out = [];
  const push = (p) => {
    if (p && fs.existsSync(p) && !out.includes(p)) out.push(p);
  };
  push(preferred);
  push(path.join(sdk, 'cmdline-tools', 'latest', 'lib', 'r8.jar'));

  const glob = (dir, file) => {
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .map((n) => path.join(dir, n, 'lib', file))
      .filter((p) => fs.existsSync(p));
  };
  glob(path.join(sdk, 'build-tools'), 'd8.jar').forEach(push);
  glob(path.join(sdk, 'cmdline-tools'), 'r8.jar').forEach(push);
  return out;
}

// ---------------------------------------------------------------- HTML 选源

/** 候选：项目根的单文件版、dist/ 里的同名 html；取最近修改的一个。 */
function pickSource() {
  const forced = argOf('--source');
  if (forced) {
    const p = path.resolve(PROJECT_DIR, forced);
    if (!fs.existsSync(p)) die(`--source 指定的文件不存在：${p}`);
    return p;
  }
  const cands = [];
  const direct = path.join(PROJECT_DIR, '雀阵前线-单文件版.html');
  if (fs.existsSync(direct)) cands.push(direct);
  const distDir = path.join(PROJECT_DIR, 'dist');
  if (fs.existsSync(distDir)) {
    for (const f of fs.readdirSync(distDir)) {
      if (/\.html?$/i.test(f)) cands.push(path.join(distDir, f));
    }
  }
  if (!cands.length) die('没找到可打包的单文件 HTML（雀阵前线-单文件版.html）');
  cands.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return cands[0];
}

/** 从 HTML 顶部抓 VERSION = '1.27'，用来定 versionName / versionCode。 */
function readGameVersion(htmlPath) {
  try {
    const head = fs.readFileSync(htmlPath, 'utf8').slice(0, 20000);
    const m = /VERSION\s*=\s*(['"`])([0-9][0-9.]{0,15})\1/.exec(head);
    if (m) return m[2];
  } catch (e) {
    /* ignore */
  }
  return '1.0';
}

function versionCodeOf(v) {
  const parts = String(v).split('.').map((x) => parseInt(x, 10) || 0);
  const [a = 0, b = 0, c = 0] = parts;
  return a * 10000 + b * 100 + c;
}

// ---------------------------------------------------------------- 主流程

function main() {
  console.log(`${C.b}雀阵前线 · 手工 APK 构建${C.x}`);
  console.log(`  工程目录 ${ANDROID_DIR}`);

  // ---- 0. 环境自检 ----
  step('环境自检');
  const sdk = resolveSdk();
  const t = toolPaths(sdk);
  info(`SDK          ${sdk}`);
  info(`build-tools  ${BUILD_TOOLS_VERSION}`);
  info(`platform     ${COMPILE_SDK}`);
  for (const [k, p] of Object.entries(t)) {
    if (k === 'bt') continue;
    if (!fs.existsSync(p)) die(`缺少构建工具：${p}`);
  }
  const javaVerRaw = run('java', ['-version'], { capture: true });
  const javaVer = (javaVerRaw.split(/\r?\n/).find((l) => l.trim()) || '(unknown)').trim();
  info(`java         ${javaVer}`);
  ok('工具链齐全');

  // ---- 1. 准备资源 / 图标 / 资源副本 ----
  step('准备资源');
  rmrf(BUILD_DIR); // build/ 全是中间产物，每次从头来，保证可复现
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const icon = path.join(RES_DIR, 'mipmap-xxxhdpi', 'ic_launcher.png');
  if (!fs.existsSync(icon)) {
    info('图标缺失，用 make-icon.js 生成');
    run(process.execPath, [path.join(ANDROID_DIR, 'build-tools', 'make-icon.js'), RES_DIR]);
  }
  const iconCount = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'].filter((d) =>
    fs.existsSync(path.join(RES_DIR, 'mipmap-' + d, 'ic_launcher.png'))
  ).length;
  ok(`图标 ${iconCount}/5 档密度`);

  const srcHtml = pickSource();
  const srcSize = fs.statSync(srcHtml).size;
  fs.copyFileSync(srcHtml, path.join(ASSETS_DIR, 'index.html'));
  const copied = fs.statSync(path.join(ASSETS_DIR, 'index.html')).size;
  if (copied !== srcSize) die('assets/index.html 复制后大小不一致');
  ok(`assets/index.html  <-  ${path.basename(srcHtml)} (${mb(copied)}, ${new Date(fs.statSync(srcHtml).mtimeMs).toLocaleString()})`);

  const gameVer = readGameVersion(srcHtml);
  const vCode = versionCodeOf(gameVer);
  info(`游戏版本 ${gameVer}  ->  versionName=${gameVer} versionCode=${vCode}`);

  // ---- 2. aapt2 compile ----
  step('aapt2 compile（编译 res/）');
  const resZip = path.join(BUILD_DIR, 'res.zip');
  rmrf(resZip);
  run(t.aapt2, ['compile', '--dir', RES_DIR, '-o', resZip]);
  ok(`res.zip ${mb(fs.statSync(resZip).size)}`);

  // ---- 3. aapt2 link ----
  step('aapt2 link（生成 base.apk，含 assets）');
  const baseApk = path.join(BUILD_DIR, 'base.apk');
  rmrf(baseApk);
  run(t.aapt2, [
    'link',
    '-o', baseApk,
    '-I', t.androidJar,
    '--manifest', MANIFEST,
    '-R', resZip,
    '--auto-add-overlay',
    '-A', ASSETS_DIR,
    '--min-sdk-version', MIN_SDK,
    '--target-sdk-version', TARGET_SDK,
    '--version-code', String(vCode),
    '--version-name', gameVer,
    '--java', path.join(BUILD_DIR, 'gen'),
  ]);
  ok(`base.apk ${mb(fs.statSync(baseApk).size)}`);

  // ---- 4. javac ----
  step('javac（编译 Java 源码）');
  const classesDir = path.join(BUILD_DIR, 'classes');
  rmrf(classesDir);
  fs.mkdirSync(classesDir, { recursive: true });
  const javaFiles = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.java')) javaFiles.push(p);
    }
  })(JAVA_DIR);
  if (!javaFiles.length) die('java/ 下没有找到 .java');
  // stdout/stderr 一律捕获后由 Node 打印，避免 JDK 的 UTF-8 输出在 GBK 控制台乱码
  const jc = tryRun('javac', [
    '-source', '17',
    '-target', '17',
    '-encoding', 'UTF-8',
    '-Xlint:none',
    '-Xlint:-options',
    '-nowarn',
    '-classpath', t.androidJar,
    '-d', classesDir,
    ...javaFiles,
  ]);
  if (!jc.ok) die('javac 编译失败', jc.output);
  // 主动屏蔽「使用了过时的 API」注记：setSystemUiVisibility 那类老 API 是故意留下的
  report(jc.output, { skip: [/^(注|Note)\s*[:：]/i] });
  const classFiles = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.class')) classFiles.push(p);
    }
  })(classesDir);
  ok(`${javaFiles.length} 个源文件 -> ${classFiles.length} 个 class`);

  // ---- 5. d8 ----
  step('d8（class -> classes.dex）');
  const dexOut = path.join(BUILD_DIR, 'dexout');
  rmrf(dexOut);
  fs.mkdirSync(dexOut, { recursive: true });
  // 注意：d8 不认目录，必须逐个传 .class 文件
  const dexArgs = (jar) => [
    '-cp', jar,
    'com.android.tools.r8.D8',
    '--release',
    '--lib', t.androidJar,
    '--min-api', MIN_SDK,
    '--output', dexOut,
    ...classFiles,
  ];
  const jars = d8Candidates(sdk, t.d8Jar);
  let d8Used = null;
  let lastErr = '';
  for (const jar of jars) {
    rmrf(dexOut);
    fs.mkdirSync(dexOut, { recursive: true });
    const label = path.relative(sdk, jar).replace(/\\/g, '/');
    const r = tryRun('java', dexArgs(jar));
    if (r.ok && fs.existsSync(path.join(dexOut, 'classes.dex'))) {
      d8Used = jar;
      info(`使用 ${label}`);
      break;
    }
    lastErr = r.output;
    const head = r.output.split(/\r?\n/).filter((l) => l.trim()).slice(0, 2).join(' | ');
    warn(`${label} 失败：${head || '(无输出)'}`);
  }
  if (!d8Used) die('所有 d8/r8 候选都编译失败', lastErr);
  const d8ver = tryRun('java', ['-cp', d8Used, 'com.android.tools.r8.D8', '--version']).output;
  ok(`${d8ver || 'd8'} -> classes.dex ${mb(fs.statSync(path.join(dexOut, 'classes.dex')).size)}`);
  const dex = path.join(dexOut, 'classes.dex');

  // ---- 6. 把 classes.dex 塞进 base.apk ----
  step('把 classes.dex 写入 base.apk');
  const dexBuf = fs.readFileSync(dex);
  if (dexBuf.subarray(0, 4).toString('latin1') !== 'dex\n') die('classes.dex 魔数不对');
  const zipInfo = addStoredEntry(baseApk, 'classes.dex', dexBuf);
  const names = listEntries(baseApk);
  if (!names) die('写入后 base.apk 的中央目录读不出来');
  ok(`条目 ${zipInfo.entriesBefore} -> ${zipInfo.entriesAfter}`);
  for (const must of ['AndroidManifest.xml', 'resources.arsc', 'classes.dex', 'assets/index.html']) {
    if (!names.includes(must)) die(`base.apk 里缺少 ${must}（现有：${names.join(', ')}）`);
  }
  ok('AndroidManifest.xml / resources.arsc / classes.dex / assets/index.html 都在');

  // ---- 7. zipalign ----
  step('zipalign（4 字节对齐）');
  const aligned = path.join(BUILD_DIR, 'aligned.apk');
  rmrf(aligned);
  run(t.zipalign, ['-f', '-p', '4', baseApk, aligned]);
  const verifyAlign = spawnSync(t.zipalign, ['-c', '-p', '-v', '4', aligned], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  if (verifyAlign.status !== 0) {
    die('zipalign -c 校验失败', (verifyAlign.stderr || '').toString('utf8'));
  }
  ok(`aligned.apk ${mb(fs.statSync(aligned).size)}（-c 校验通过）`);

  // ---- 8. 签名证书 ----
  step('签名证书');
  if (!fs.existsSync(KEYSTORE)) {
    const kt = tryRun('keytool', [
      '-genkeypair',
      '-keystore', KEYSTORE,
      '-storetype', 'JKS',
      '-storepass', KS_PASS,
      '-keypass', KS_PASS,
      '-alias', KEY_ALIAS,
      '-keyalg', 'RSA',
      '-keysize', '2048',
      '-validity', '10000',
      '-dname', 'CN=MJF',
      '-noprompt',
    ]);
    if (!kt.ok) die('keytool 生成证书失败', kt.output);
    ok(`新建 debug.jks（alias=${KEY_ALIAS}, storepass/keypass=${KS_PASS}）`);
  } else {
    ok('复用已有 debug.jks');
  }

  // ---- 9. apksigner sign ----
  step('apksigner sign');
  // 注意：不要把含中文的绝对路径当命令行参数传给 java/JVM。
  // 这台机器上 JVM 会直接 fast-fail（0xC0000409，连父进程 node 一起带走）。
  // 所以先签到 build/signed.apk（纯 ASCII），验证完再在 Node 里改名成中文产物名。
  const signedApk = path.join(BUILD_DIR, 'signed.apk');
  rmrf(signedApk);
  rmrf(signedApk + '.idsig');
  const sg = tryRun('java', [
    '-jar', t.apksignerJar,
    'sign',
    '--ks', KEYSTORE,
    '--ks-key-alias', KEY_ALIAS,
    '--ks-pass', 'pass:' + KS_PASS,
    '--key-pass', 'pass:' + KS_PASS,
    '--min-sdk-version', MIN_SDK,
    '--out', signedApk,
    aligned,
  ]);
  if (!sg.ok) die('apksigner sign 失败', sg.output);
  report(sg.output);
  if (!fs.existsSync(signedApk)) die('apksigner 没产出文件');
  ok(`已签名 ${mb(fs.statSync(signedApk).size)}`);

  // ---- 10. 验证 ----
  step('验证');
  const signOut = run('java', ['-jar', t.apksignerJar, 'verify', '--verbose', '--print-certs', signedApk], {
    capture: true,
  });
  for (const line of signOut.split(/\r?\n/)) {
    if (/^Verifies|^Number of signers|^Signer.*DN|certificate SHA-256|^WARNING/i.test(line.trim())) {
      info(line.trim());
    }
  }
  if (!/^Verifies/m.test(signOut)) die('apksigner verify 没通过', signOut);

  const badging = run(t.aapt2, ['dump', 'badging', signedApk], { capture: true });
  fs.writeFileSync(path.join(BUILD_DIR, 'badging.txt'), badging, 'utf8');

  // ---- 11. 落到 dist/ ----
  step('输出到 dist/');
  const outApk = path.join(DIST_DIR, OUT_NAME);
  fs.mkdirSync(DIST_DIR, { recursive: true });
  // 不删旧产物再复制：这台机器上删 dist 下的中文名 APK 会让 node 直接崩
  // （0xC0000409，多半是杀软/文件过滤驱动持有句柄）。copyFileSync 会直接覆盖。
  try {
    fs.copyFileSync(signedApk, outApk);
  } catch (e) {
    die(
      `写入 ${outApk} 失败：${e.code || ''} ${e.message}\n` +
        `如果是 EBUSY/EPERM，先关掉占用该文件的程序（同步盘/杀软/预览器）再重试。`
    );
  }
  const outSize = fs.statSync(outApk).size;
  if (outSize !== fs.statSync(signedApk).size) die('复制到 dist/ 后大小不一致');
  ok(`${rel(outApk)} ${mb(outSize)}`);

  // aapt2 dump badging 的格式是 `key:'value'`，冒号后没有空格
  const pick = (re) => {
    const m = re.exec(badging);
    return m ? m[1] : '(缺失)';
  };
  const pkgName = pick(/^package: name='([^']+)'/m);
  const pkgVerName = pick(/^package: name='[^']+' versionCode='[^']*' versionName='([^']*)'/m);
  const pkgVerCode = pick(/^package: name='[^']+' versionCode='([^']*)'/m);
  const sdkLine = pick(/^sdkVersion:'([^']+)'/m);
  const targetSdk = pick(/^targetSdkVersion:'([^']+)'/m);
  const label = pick(/^application-label:'([^']*)'/m);
  const launch = pick(/^launchable-activity: name='([^']+)'/m);
  const icons = (badging.match(/^application-icon-\d+:/gm) || []).length;

  if (pkgName !== PACKAGE) die(`包名不对：${pkgName}`);
  if (pkgVerName !== gameVer) die(`versionName 不对：${pkgVerName}（期望 ${gameVer}）`);
  if (sdkLine !== MIN_SDK) die(`minSdkVersion 不对：${sdkLine}`);
  if (targetSdk !== TARGET_SDK) die(`targetSdkVersion 不对：${targetSdk}`);
  if (icons === 0) die('APK 里没有图标');
  if (!launch || !launch.endsWith('.MainActivity')) die(`入口 activity 不对：${launch}`);

  console.log('');
  console.log(`  ${C.g}包名${C.x}        ${pkgName}`);
  console.log(`  ${C.g}版本${C.x}        ${pkgVerName} (versionCode ${pkgVerCode})`);
  console.log(`  ${C.g}应用名${C.x}      ${label}`);
  console.log(`  ${C.g}Sdk${C.x}         min=${sdkLine}  target=${targetSdk}`);
  console.log(`  ${C.g}入口${C.x}        ${launch}`);
  console.log(`  ${C.g}图标${C.x}        ${icons} 个密度档`);
  console.log(`  ${C.g}大小${C.x}        ${mb(outSize)}`);
  console.log(`  ${C.g}产物${C.x}        ${outApk}`);
  console.log('');
  console.log(`${C.g}BUILD OK${C.x}`);
}

main();
