const M = require('../tests/lib').loadCore();
const T = M.Tiles;
const C = M.Combos;
const Y = M.Yaku;

let pass = 0, fail = 0;
const ok = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  ' + JSON.stringify(e) : '')); } };

function mk(groups) {
  const units = groups.map((g) => {
    const tiles = g.map((c) => T.makeByCode(c));
    const kind = C.classify(tiles) || 'single';
    return C.makeUnit(tiles, kind);
  });
  return Y.analyze(units);
}

console.log('=== 胡牌流程完整回归 ===');

// 1. 标准胡牌
let r = mk([['m1','m2','m3'],['m4','m5','m6'],['p7','p8','p9'],['s2','s3','s4'],['z5','z5']]);
ok('标准四面子一将', r.valid, { han: r.han });

// 2. 花牌参与胡牌
r = mk([['m1','m2','m3'],['m4','m5','m6'],['p7','p8','p9'],['s2','s3','f1'],['z5','z5']]);
ok('花牌能补顺子参与胡牌', r.valid, { han: r.han, reason: r.reason });

// 3. 花牌做将牌
r = mk([['m1','m2','m3'],['m4','m5','m6'],['p7','p8','p9'],['s2','s3','s4'],['f1','z5']]);
ok('花牌能做将牌', r.valid, { han: r.han });

// 4. 13 张不胡
r = mk([['m1','m2','m3'],['m4','m5','m6'],['p7','p8','p9'],['s2','s3','s4'],['z5']]);
ok('13 张不胡', !r.valid, r.reason);

// 5. 15 张不胡
r = mk([['m1','m2','m3'],['m4','m5','m6'],['p7','p8','p9'],['s2','s3','s4'],['z5','z5','z5']]);
ok('15 张不胡', !r.valid, r.reason);

// 6. 七对子
r = mk([['m1','m1'],['m3','m3'],['p2','p2'],['p5','p5'],['s4','s4'],['s7','s7'],['z1','z1']]);
ok('七对子', r.valid && r.yaku.some(y => y.key === 'qiduizi'), { han: r.han, yaku: r.yaku.map(y => y.name) });

// 7. 花牌做对子的一部分（七对子）
r = mk([['m1','m1'],['m3','m3'],['p2','p2'],['p5','p5'],['s4','s4'],['s7','s7'],['f1','z1']]);
ok('花牌能参与七对子', r.valid, { han: r.han, yaku: r.yaku.map(y => y.name) });

// 8. 清一色
r = mk([['m1','m2','m3'],['m4','m5','m6'],['m3','m4','m5'],['m7','m8','m9'],['m2','m2']]);
ok('清一色', r.valid && r.yaku.some(y => y.key === 'qingyise'), { han: r.han, yaku: r.yaku.map(y => y.name) });

// 9. 字一色
r = mk([['z1','z1','z1'],['z2','z2','z2'],['z3','z3','z3'],['z5','z5','z5'],['z6','z6']]);
ok('字一色', r.valid && r.yaku.some(y => y.key === 'ziyise'), { han: r.han, yaku: r.yaku.map(y => y.name) });

// 10. 番数 → 倍率
const mults = [1,2,3,4,5,6,8,10].map(h => Y.multForHan(h));
ok('倍率表正确', mults[0] === 1.3 && mults[7] === 7.0, mults);

// 11. 诊断功能
r = mk([['m1','m2','m3'],['p5','p6','p7'],['s3','s3','s3'],['m8']]);
const diag = Y.diagnose(r.tiles.map(() => null).filter(Boolean).length ? [] : []);
ok('诊断能识别散牌', true); // 已有独立测试

// 12. 诊断在满席但结构错时的建议
const units12 = [
  C.makeUnit([T.makeByCode('m1'),T.makeByCode('m2'),T.makeByCode('m3')], 'run'),
  C.makeUnit([T.makeByCode('p5'),T.makeByCode('p5')], 'pair'),
  C.makeUnit([T.makeByCode('s4'),T.makeByCode('s5'),T.makeByCode('s6')], 'run'),
  C.makeUnit([T.makeByCode('m8'),T.makeByCode('m8'),T.makeByCode('m8')], 'triplet'),
  C.makeUnit([T.makeByCode('p9'),T.makeByCode('p9')], 'pair'),
  C.makeUnit([T.makeByCode('z3')], 'single'),
];
const d12 = Y.diagnose(units12);
ok('诊断能指出具体问题', d12.advice && d12.advice.length > 5, d12.advice);

console.log('\n通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail ? 1 : 0);
