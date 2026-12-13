const M = require('../tests/lib').loadCore();

// 检查射程与路径的关系
console.log('=== 射程覆盖分析 ===');
console.log('棋盘 8 列 × 4 行');
console.log('路径0 经过行 0,1,2    路径1 经过行 3,2');
console.log('');

// 典型单位射程
const ranges = [2.4, 2.7, 2.8, 3.1, 3.3, 3.5];
console.log('单位射程范围:', ranges.join(' / '));
console.log('');
console.log('=== 关键距离 ===');
console.log('行0 单位 (y=0.5) 到 路径1 (y=3.5) 的距离: 3.0 格 —— 需要 range >= 3.0');
console.log('行1 单位 (y=1.5) 到 路径1 (y=3.5) 的距离: 2.0 格 —— 需要 range >= 2.0');
console.log('行2 单位 (y=2.5) 到 两条路径都是: 1.0~2.5 格 —— 最容易覆盖两路');
console.log('');
console.log('=== 结论 ===');
console.log('行2 是最优防守位（能同时覆盖上下两路）');
console.log('行0/行1 的单位只能覆盖上路（路径0）');
console.log('行3 的单位只能覆盖下路（路径1）');

// 验证：计算每个格子到每条路径的最近距离
const paths = [
  [[0,0],[0,1],[0,2],[1,2],[2,2],[2,3],[2,4],[2,5],[2,6],[2,7]],
  [[3,0],[3,1],[3,2],[3,3],[3,4],[3,5],[2,5],[2,6],[2,7]],
];

console.log('\n=== 每格到两条路径的最短距离 ===');
console.log('    ' + 'c0   c1   c2   c3   c4   c5   c6   c7');
for (let r = 0; r < 4; r++) {
  let line = 'r' + r + ' ';
  for (let c = 0; c < 8; c++) {
    const d0 = Math.min(...paths[0].map(([pr, pc]) => Math.hypot((pr + 0.5) - (r + 0.5), (pc + 0.5) - (c + 0.5))));
    const d1 = Math.min(...paths[1].map(([pr, pc]) => Math.hypot((pr + 0.5) - (r + 0.5), (pc + 0.5) - (c + 0.5))));
    const tag = (d0 < 1 ? 'A' : '.') + (d1 < 1 ? 'B' : '.');
    line += String(Math.max(d0, d1).toFixed(1)).padStart(4) + ' ';
  }
  console.log(line);
}
console.log('\n（数字=到「较远那条路」的距离；越小说明越能同时覆盖两路）');
