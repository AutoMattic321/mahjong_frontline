/* 极简静态服务器：仅用于本地打开游戏（file:// 也能直接玩，但 http 下音频策略更稳）
 * 用法：node serve.js [端口]
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const os = require('os');

const ROOT = __dirname;
const PORT = parseInt(process.argv[2] || '8787', 10);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  let urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  if (urlPath === '/') urlPath = '/index.html';
  const filePath = path.join(ROOT, path.normalize(urlPath).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 ' + urlPath);
      return;
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

/* v1.27：监听 0.0.0.0 并打印局域网地址，手机连同一个 Wi-Fi 就能直接打开 */
server.listen(PORT, '0.0.0.0', () => {
  const url = 'http://127.0.0.1:' + PORT + '/';
  console.log('雀阵前线 已启动：' + url);
  const lan = [];
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const info of nets[name] || []) {
        if (info.family === 'IPv4' && !info.internal) lan.push(info.address);
      }
    }
  } catch (e) {
    /* ignore */
  }
  if (lan.length) {
    console.log('手机 / 平板（同一 Wi-Fi）：');
    for (const ip of lan) console.log('  http://' + ip + ':' + PORT + '/');
  }
  console.log('（关闭此窗口即可停止服务）');
  if (process.platform === 'win32' && process.argv.indexOf('--no-open') < 0) {
    exec('start "" "' + url + '"');
  }
});
