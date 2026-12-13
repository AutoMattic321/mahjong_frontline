/* 全套回归：跑全部测试套件，汇总通过/失败 */
'use strict';
const { execFileSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SUITES = [
  ['单元 + 集成', 'tests/run.js', 120000],
  ['不变量扫描', 'tools/deep-scan.js', 120000],
  ['存档与解锁', 'tools/test-save.js', 60000],
  ['首领机制', 'tools/test-boss-mechanics.js', 90000],
  ['敌人机制', 'tools/test-enemy-mechanics.js', 90000],
  ['花牌', 'tools/test-flower.js', 60000],
  ['拖拽全路径', 'tools/test-drag-full.js', 120000],
  ['胡牌流程', 'tools/test-yaku-flow.js', 90000],
  ['胡牌完整性', 'tools/test-yaku-complete.js', 60000],
  ['番型规则与排序', 'tools/test-yaku-rules.js', 60000],
  ['v1.21 反馈回归', 'tools/test-v121.js', 60000],
  ['v1.22 回归', 'tools/test-v122.js', 60000],
  ['v1.23 回归', 'tools/test-v123.js', 60000],
  ['v1.24 回归', 'tools/test-v124.js', 60000],
  ['v1.25 存档', 'tools/test-v125.js', 60000],
  ['v1.26 成长条件', 'tools/test-v126.js', 60000],
  ['移动端', 'tools/test-mobile.js', 120000],
  ['竖屏布局', 'tools/test-portrait.js', 120000],
  ['4 张上限', 'tools/test-copy-limit.js', 120000],
  ['胡牌面板版式', 'tools/test-hu-panel-layout.js', 180000],
  ['静默异常', 'tools/no-silent-errors.js', 90000],
  ['空白牌检查', 'tools/check-blank-tiles.js', 90000],
  ['界面冒烟', 'tools/ui-smoke.js', 180000],
  ['菜单与顶栏', 'tools/test-menu.js', 180000],
  ['图鉴筛选', 'tools/test-codex-filter.js', 180000],
  ['图鉴越界', 'tools/audit-codex-layout.js', 180000],
  ['番型描述一致', 'tools/audit-effect-text.js', 60000],
  ['遗物描述一致', 'tools/audit-relic-text.js', 60000],
  ['端到端', 'tools/e2e.js', 180000],
  ['素材', 'tools/check-assets.js', 90000],
  ['Fuzz', 'tools/fuzz.js', 180000],
  ['压力', 'tools/stress-test.js', 180000],
  ['无尽', 'tools/endless-test.js', 120000],
  ['文档一致性', 'tools/verify-handover.js', 60000],
  ['文档声明', 'tools/verify-handover-claims.js', 60000],
  ['跨文档一致', 'tools/audit-docs.js', 60000],
  ['文档链接', 'tools/check-doc-links.js', 60000],
  // 单文件版要最后跑（依赖上面构建出来的产物；不构建时用旧产物也能验证能起）
  ['单文件版启动', 'tools/smoke-single.js', 120000],
];

const env = Object.assign({}, process.env, { NODE_PATH: 'D:\\project\\.mjf-tools\\node_modules' });
const results = [];
let failed = 0;

for (const [name, file, timeout] of SUITES) {
  process.stdout.write('▸ ' + name.padEnd(14, ' ') + ' ' + file + ' ... ');
  const t0 = Date.now();
  try {
    const out = execFileSync(process.execPath, [file], {
      cwd: ROOT,
      env,
      timeout,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const ms = Date.now() - t0;
    // 抓最后一行有意义的汇总
    const lines = out.trim().split('\n').filter(Boolean);
    const summary = lines.slice(-1)[0] || '';
    console.log('✓ ' + (ms / 1000).toFixed(1) + 's   ' + summary.slice(0, 70));
    results.push({ name, file, ok: true, ms, summary });
  } catch (e) {
    const ms = Date.now() - t0;
    failed++;
    const out = ((e.stdout || '') + (e.stderr || '')).trim();
    const lines = out.split('\n').filter(Boolean);
    console.log('✗ ' + (ms / 1000).toFixed(1) + 's');
    for (const ln of lines.slice(-8)) console.log('    ' + ln);
    results.push({ name, file, ok: false, ms, out });
  }
}

console.log('\n========================================');
console.log('通过 ' + (SUITES.length - failed) + ' / ' + SUITES.length + ' 套');
if (failed) {
  console.log('失败：' + results.filter((r) => !r.ok).map((r) => r.name + '(' + r.file + ')').join(', '));
  process.exit(1);
} else {
  console.log('✓ 全部通过');
}
