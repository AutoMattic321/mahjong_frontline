/* 测试/模拟公共装载器：在 Node 里加载浏览器端经典脚本 */
'use strict';
const path = require('path');

const CORE = ['rng', 'tiles', 'combos', 'yaku-db', 'yaku', 'content', 'mods', 'battle', 'events', 'save', 'game', 'ai'];

function loadCore() {
  const src = path.join(__dirname, '..', 'src');
  require(path.join(src, 'version.js'));
  for (const name of CORE) {
    require(path.join(src, 'core', name + '.js'));
  }
  return globalThis.MJF;
}

module.exports = { loadCore, CORE };
