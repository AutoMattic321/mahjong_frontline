/* 国标 81 番种 × 本作实现的完整清单，输出「已实现 / 未实现 + 原因」。
 * 官方番值以 MCR（Mahjong Competition Rules）为准。
 */
const M = require('../tests/lib').loadCore();
const DB = M.YakuDB;

// [番种名, 官方番值, 本作 key 或 null, 未实现原因]
const LIST = [
  // 88
  ['大四喜', 88, 'dasixi'], ['大三元', 88, 'dasanyuan'], ['绿一色', 88, 'lvyise'],
  ['九莲宝灯', 88, 'jiulianbaodeng'], ['四杠', 88, 'shibaluohan'], ['连七对', 88, 'lianliudui'],
  ['十三幺', 88, 'shisanyao'],
  // 64
  ['清幺九', 64, 'qinglaotou'], ['小四喜', 64, 'xiaosixi'], ['小三元', 64, 'xiaosanyuan'],
  ['字一色', 64, 'ziyise'], ['四暗刻', 64, 'sianke'], ['一色双龙会', 64, 'yiseshuanglonghui'],
  // 48
  ['一色四同顺', 48, 'yisesitongshun'], ['一色四节高', 48, 'silianke'],
  // 32
  ['一色四步高', 32, 'yisesibugao'], ['三杠', 32, 'sangang'], ['混幺九', 32, 'hunlaotou'],
  // 24
  ['七对', 24, 'qiduizi'], ['七星不靠', 24, 'qixingbukao'], ['全双刻', 24, 'quanshuangke'],
  ['清一色', 24, 'qingyise'], ['一色三同顺', 24, 'yisesantongshun'], ['一色三节高', 24, 'sanlianke'],
  ['全大', 24, 'quandaxiao'], ['全中', 24, 'quanzhong'], ['全小', 24, 'quanxiao'],
  // 16
  ['清龙', 16, 'yikiguantong'], ['三色双龙会', 16, 'sanseshuanglonghui'], ['一色三步高', 16, 'yisesanbugao'],
  ['全带五', 16, null, '玩家在 v1.11 明确要求去掉这个自造番；国标虽有，但本作不收'],
  ['三同刻', 16, 'sanshokuDoukou'], ['三暗刻', 16, 'sananke'],
  // 12
  ['全不靠', 12, 'shisanbukao'], ['组合龙', 12, 'zuhelong'], ['大于五', 12, 'dayuwu'],
  ['小于五', 12, 'xiaoyuwu'], ['三风刻', 12, 'sanfengke'],
  // 8
  ['花龙', 8, 'hualong'], ['推不倒', 8, 'tuibudao'], ['三色三同顺', 8, 'sanshoku'],
  ['三色三节高', 8, 'sansesanjie'], ['无番和', 8, 'base'],
  ['妙手回春', 8, null, '依赖牌墙最后一张，本作没有牌墙概念'],
  ['海底捞月', 8, null, '依赖牌墙最后一张打出的牌，本作没有牌墙概念'],
  ['杠上开花', 8, null, '依赖杠后补牌和牌，本作没有摸打'],
  ['抢杠和', 8, null, '依赖他人补杠被抢，本作没有对手鸣牌'],
  // 6
  ['碰碰和', 6, 'duiduihu'], ['混一色', 6, 'hunyise'], ['三色三步高', 6, 'sansesanbugao'],
  ['五门齐', 6, 'fuwuxi'], ['全求人', 6, null, '依赖四副露 + 单钓将，本作没有鸣牌'],
  ['双暗杠', 6, null, '本作只有一种杠，没有明暗之分'],
  ['双箭刻', 6, 'shuangjianke'],
  // 4
  ['全带幺', 4, 'quandaiyao'], ['不求人', 4, null, '依赖门前清 + 自摸，本作没有摸打'],
  ['双明杠', 4, null, '本作只有一种杠，没有明暗之分'],
  ['和绝张', 4, null, '依赖和牌张的剩余可见数，本作不与和牌张挂钩'],
  // 2
  ['箭刻', 2, 'jianke'], ['圈风刻', 2, null, '本作没有圈风（座次）'],
  ['门风刻', 2, null, '本作没有门风（座次）'],
  ['门前清', 2, null, '本作没有鸣牌，所有手牌天然门前清，给了等于白送'],
  ['平和', 2, 'pinghe'], ['四归一', 2, 'siguiyi'], ['双同刻', 2, 'shuangtongke'],
  ['双暗刻', 2, 'shuanganke'], ['暗杠', 2, null, '本作只有一种杠，没有明暗之分'],
  ['断幺', 2, 'duanyao'],
  // 1
  ['一般高', 1, 'yibeikou'], ['喜相逢', 1, 'xixiangfeng'], ['连六', 1, 'lianliu'],
  ['老少副', 1, 'laoshaofu'], ['幺九刻', 1, 'yaojiuke'],
  ['明杠', 1, null, '本作只有一种杠，没有明暗之分'],
  ['缺一门', 1, null, '几乎每手都能拿到，会让常见牌型普涨 1 番，破坏倍率曲线'],
  ['无字', 1, null, '同上，且断幺九已经覆盖了这个方向'],
  ['边张', 1, null, '依赖和牌张的听牌形态，本作不与和牌张挂钩'],
  ['坎张', 1, null, '同上'],
  ['单钓将', 1, null, '同上'],
  ['自摸', 1, null, '本作没有摸打'],
];

let done = 0;
const missing = [];
console.log('番值  名称            本作 key            状态');
for (const [name, fan, key, why] of LIST.sort((a, b) => b[1] - a[1])) {
  if (key) {
    const y = DB.get(key);
    if (!y) {
      console.log(String(fan).padStart(4) + '  ' + name.padEnd(14) + String(key).padEnd(20) + '!! key 不存在');
      missing.push({ name, fan, reason: 'key 写错' });
      continue;
    }
    const okHan = y.han === ({ 1: 1, 2: 1, 4: 2, 6: 2, 8: 3, 12: 4, 16: 5, 24: 7, 32: 8, 48: 10, 64: 12, 88: 16 })[fan];
    console.log(
      String(fan).padStart(4) + '  ' + name.padEnd(14) + String(key).padEnd(20) +
      '实现为「' + y.name + '」' + y.han + ' 番' + (okHan ? '' : '  ← 番数偏离换算表')
    );
    done++;
  } else {
    console.log(String(fan).padStart(4) + '  ' + name.padEnd(14) + '—'.padEnd(20) + '不收：' + why);
    missing.push({ name, fan, reason: why });
  }
}

console.log('\n已实现 ' + done + ' / ' + LIST.length + '（国标共 81 番种，本表收录 ' + LIST.length + '）');
console.log('未实现 ' + missing.length + ' 种：');
for (const m of missing) console.log('  - ' + m.name + '（' + m.fan + ' 番）：' + m.reason);
