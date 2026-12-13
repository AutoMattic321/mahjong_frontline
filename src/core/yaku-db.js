/* 雀阵前线 - 番种数据表（v1.13 单一权威来源）
 *
 * 设计原则（玩家反馈后确立）：
 *   1. **以中国国标麻将为主**，番值参照国标（88/64/48/32/24/16/12/8/6/4/2/1 档），
 *      但按本作「番数 → 伤害倍率」的曲线做了压缩，不直接照搬 88 番。
 *   2. **适当收录日本麻将**的经典役（平和、一杯口、二杯口、三色同顺等），
 *      以及本作必须的罕见表（十三不靠系、十八罗汉等）。
 *   3. **不收地方役**。百万石（石川县地方役，万子清一色且点数合计 ≥100）
 *      已于 v1.13 移除 —— 它不是通行规则。
 *   4. 每个番种都有 `cat`（类别），图鉴支持按番数 / 按类别两种排序。
 *
 * 字段：
 *   key      代码里的标识（必须与 yaku.js 里 push 的 key 一致）
 *   name     显示名
 *   han      番数（本作用值，不是国标原值）
 *   guobiao  国标原番值（无对应则 null）—— 仅供查证与测试核对
 *   src      '国标' | '日麻' | '通用' | '本作'
 *   cat      类别，见 CAT_ORDER
 *   need     成牌条件（图鉴显示）
 *   eff      本作的实际战斗效果
 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});

  /* 类别顺序也是图鉴「按类别排序」的展示顺序。
   * v1.14：**「役满」不再是一个类别**，改成每个番种身上的 `tier: '役满'` 标记。
   * 玩家指出「役满里的每一个还可以分到前面的类别里，拥有两种分类」——
   * 现在绿一色属于「花色」、清老头属于「幺九」、十八罗汉属于「刻子」……
   * 按类别排序时它们归到各自的功能类，同时带一个「役满」徽章；
   * 图鉴另有「只看役满」的筛选按钮。 */
  const CAT_ORDER = ['基础', '花色', '刻子', '顺子', '数字范围', '幺九', '三元四喜', '特殊形态'];
  const CAT_DESC = {
    基础: '任何成牌都可能拿到的基础番',
    花色: '围绕单一花色 / 字牌构成的番种',
    刻子: '以刻子、杠为主体的番种',
    顺子: '以顺子为主体、讲究连贯性的番种',
    数字范围: '按牌面数字区间构成的番种',
    幺九: '围绕一、九与字牌构成的番种',
    三元四喜: '中发白与东南西北的成组番种',
    特殊形态: '不遵循「四面子一将」的特殊牌型',
  };

  /* ============ 国标番值 → 本作番数（唯一换算依据） ============
   *
   * v1.16：玩家要求「以国标规则的番数为参考，调整各个胡牌牌型的数值」。
   * 之前每个番种的 han 是手拍的，结果同为 88 番的七张牌给了 16/13/12/12/11/10/9
   * 六种不同番数，同为 64 番的有 12/10/7/6/6/5 —— 既不公平也没法解释。
   *
   * 现在改成**查表**：国标番值相同 → 本作番数必然相同，且国标番值越大本作番数不减。
   * 表只保留 12 档，是因为本作的倍率曲线只到 16 番（×10.30），再细分没有意义。
   *
   * 国标: 1  2  4  6  8  12 16 24 32 48 64 88
   * 本作: 1  1  2  2  3  4  5  7  8  10 12 16
   *
   * 注意：低档有合并（1/2 → 1，4/6 → 2）。国标 1~2 番都是「顺带就有」的小番，
   * 在本作的倍率曲线上再区分只会让常见牌型普涨，所以合并。
   */
  const GUOBIAO_HAN = {
    1: 1,
    2: 1,
    4: 2,
    6: 2,
    8: 3,
    12: 4,
    16: 5,
    24: 7,
    32: 8,
    48: 10,
    64: 12,
    88: 16,
  };

  /* 少数番种**故意不按国标换算**，理由必须写在这里（测试会检查每条都有 reason）。 */
  /* v1.17：玩家要求「两种不靠按国标换算，在特殊效果里补强」，
   * 所以七星不靠 / 十三不靠 不再走 override，番数交给换算表（7 番 / 4 番），
   * 输出靠 bonus 补回来。这里保留空表，方便以后再有需要偏离的番种。 */
  const HAN_OVERRIDE = {};

  /* 同番数时的展示次序：玩家要求「基本胡排第一，然后平和、断幺九」。
   * 数字越小越靠前；没写的按 50 处理。 */
  const ORDER_HINT = {
    base: 0,
    pinghe: 1,
    duanyao: 2,
  };
  const ORDER_DEFAULT = 50;

  /* ============ 番种表 ============ */
  const YAKU = {
    /* ---- 基础 ---- */
    base: {
      // v1.17：本作原来的「基本胡」是自造兜底，国标里对应的是「无番和」（8 番）。
      // 玩家要求严格按国标，所以改成国标番种并由换算表给番数。
      name: '无番和', alias: '基本胡', han: 1, guobiao: 8, src: '国标', cat: '基础',
      need: '除本番外没有任何番种成立',
      eff: '胡牌增伤',
    },
    pinghe: {
      name: '平和', han: 1, guobiao: 2, src: '国标', cat: '基础',
      need: '全部由顺子组成，且没有字牌',
      eff: '全场攻速 +15%',
    },
    duanyao: {
      name: '断幺九', alias: '断幺', han: 1, guobiao: 2, src: '国标', cat: '基础',
      need: '不含一、九与字牌',
      eff: '攻击附带减速（18%）',
    },

    /* ---- 花色 ---- */
    hunyise: {
      name: '混一色', han: 2, guobiao: 6, src: '国标', cat: '花色',
      need: '只有一种花色 + 字牌',
      eff: '该花色伤害 +18%',
    },
    qingyise: {
      name: '清一色', han: 4, guobiao: 24, src: '国标', cat: '花色',
      need: '全部同一种花色，不含字牌',
      eff: '该花色伤害 +28%',
    },
    ziyise: {
      name: '字一色', han: 6, guobiao: 64, src: '国标', cat: '花色',
      need: '全部由字牌组成',
      eff: '每 4 秒全屏真伤（随番数放大）',
    },
    fuwuxi: {
      name: '五门齐', han: 3, guobiao: 6, src: '国标', cat: '花色',
      need: '四组面子 + 将牌分别来自万、筒、条、风、箭五门（每门至少一组）',
      eff: '全场伤害 +20%',
    },
    lvyise: {
      name: '绿一色', han: 11, guobiao: 88, src: '国标', cat: '花色', tier: '役满',
      need: '只由条子 2/3/4/6/8 与发财组成',
      eff: '伤害 +30%、攻速 +25%、真伤 +15%、攻击附带中毒（70%）',
    },

    /* ---- 刻子 ---- */
    duiduihu: {
      name: '对对和', alias: '碰碰和', han: 2, guobiao: 6, src: '国标', cat: '刻子',
      need: '全部由刻子/杠组成',
      eff: '攻击附带 30% 破甲',
    },
    sanshokuDoukou: {
      name: '三色同刻', alias: '三同刻', han: 3, guobiao: 16, src: '国标', cat: '刻子',
      need: '三种花色各有一组数字相同的刻子/杠',
      eff: '眩晕概率 +15%、眩晕时长 +30%',
    },
    sanlianke: {
      name: '一色三节高', han: 2, guobiao: 24, src: '国标', cat: '刻子',
      alias: '三连刻',
      need: '同花色三组数字连续的刻子',
      eff: '攻速 +20%、眩晕时长 +25%',
    },
    silianke: {
      name: '一色四节高', han: 8, guobiao: 48, src: '国标', cat: '刻子',
      alias: '四连刻',
      need: '同花色四组数字连续的刻子',
      eff: '刻子伤害 +55%、攻速 +25%',
    },
    sananke: {
      name: '三暗刻', han: 4, guobiao: 16, src: '国标', cat: '刻子',
      need: '三组刻子（杠不算刻子；本作没有鸣牌，所有刻子都算暗刻）',
      eff: '伤害 +30%、攻击吸血 6%',
    },

    /* ---- 顺子 ---- */
    sanshoku: {
      name: '三色同顺', alias: '三色三同顺', han: 2, guobiao: 8, src: '国标', cat: '顺子',
      need: '三种花色各有一组数字相同的顺子',
      eff: '普攻同时打 3 个目标',
    },
    yikiguantong: {
      name: '一气贯通', alias: '清龙', han: 2, guobiao: 16, src: '国标', cat: '顺子',
      need: '同一花色同时有 123、456、789 三组顺子',
      eff: '攻击穿透，射程 +1',
    },
    yibeikou: {
      // v1.17：国标叫「一般高」，一杯口是日麻叫法。主名改成国标，日麻名放 alias。
      name: '一般高', alias: '一杯口', han: 1, guobiao: 1, src: '国标', cat: '顺子',
      need: '两组完全相同的顺子',
      eff: '攻击有概率弹射（35%）',
    },
    erbeikou: {
      name: '二杯口', han: 3, guobiao: null, src: '日麻', cat: '顺子',
      need: '两组以上完全相同的顺子',
      eff: '攻击弹射两个目标（55%）',
    },
    lianliudui: {
      // v1.21（玩家反馈）：连七对本质是七对，归类和七对子放到一起，不再挂在「顺子」里
      name: '连七对', han: 12, guobiao: 88, src: '国标', cat: '特殊形态', tier: '役满',
      need: '同一花色成七连对（11223344556677）',
      eff: '伤害 +70%、攻速 +35%',
    },

    /* ---- 幺九 ---- */
    quandaiyao: {
      name: '全带幺', han: 1, guobiao: 4, src: '国标', cat: '幺九',
      need: '每组面子与将牌都含幺九或字牌',
      eff: '对精英与首领 +20%',
    },
    hunquandai: {
      // v1.16 更正：国标没有「混全带幺九」，只有「全带幺」（4 番，含字牌与否都算）。
      // 混全带 / 纯全带是日麻的细分（2飜 / 3飜），所以这里不填 guobiao。
      name: '混全带幺九', han: 3, guobiao: null, src: '日麻', cat: '幺九',
      alias: '混全带',
      need: '每组都含幺九/字牌，且含字牌',
      eff: '对精英与首领再 +25%',
    },
    chunquandai: {
      name: '纯全带幺九', han: 4, guobiao: null, src: '日麻', cat: '幺九',
      alias: '纯全带',
      need: '每组都含 1 或 9，且不含字牌',
      eff: '伤害 +30%、对精英首领 +30%',
    },
    hunlaotou: {
      name: '混老头', alias: '混幺九', han: 4, guobiao: 32, src: '国标', cat: '幺九',
      need: '全部由幺九牌与字牌组成',
      eff: '破甲 35%、真伤 +10%、攻击附带中毒（35%）',
    },
    qinglaotou: {
      name: '清老头', alias: '清幺九', han: 10, guobiao: 64, src: '国标', cat: '幺九', tier: '役满',
      need: '全部由 1、9 组成（不含字牌）',
      eff: '伤害 +75%、对精英首领 +60%、破甲 40%、攻击附带中毒（60%）',
    },
    dasanyuan: {
      name: '大三元', han: 9, guobiao: 88, src: '国标', cat: '三元四喜',
      need: '中/发/白三组刻子齐全',
      eff: '箭牌真伤 +60%、每 100 金 +5% 伤害',
    },
    xiaosanyuan: {
      name: '小三元', han: 5, guobiao: 64, src: '国标', cat: '三元四喜',
      need: '中/发/白里凑出两组刻子 + 一对',
      eff: '箭牌真伤 +30%、每 100 金 +3% 伤害，字牌光环翻倍',
    },
    dasixi: {
      name: '大四喜', han: 10, guobiao: 88, src: '国标', cat: '三元四喜',
      need: '东南西北四组刻子',
      eff: '全场攻速 +35%、伤害 +25%、眩晕概率 +15%，光环翻倍',
    },
    xiaosixi: {
      name: '小四喜', han: 7, guobiao: 64, src: '国标', cat: '三元四喜',
      need: '东南西北三组刻子 + 一对风牌',
      eff: '全场攻速 +20%、伤害 +18%、眩晕概率 +10%',
    },
    jianke: {
      name: '箭刻', han: 1, guobiao: 2, src: '国标', cat: '三元四喜',
      need: '每有一组中/发/白刻子',
      eff: '字牌刻子附加额外真伤',
    },
    fengke: {
      name: '风刻', han: 1, guobiao: 2, src: '国标', cat: '三元四喜',
      need: '每有一组东南西北刻子',
      eff: '字牌光环增强',
    },

    /* ---- 特殊形态 ---- */
    qiduizi: {
      name: '七对子', alias: '七对', han: 4, guobiao: 24, src: '国标', cat: '特殊形态',
      need: '七组对子（14 席全部是对子）',
      eff: '每次攻击对主目标额外再打一次 60% 伤害',
    },
    shisanyao: {
      name: '十三幺', han: 13, guobiao: 88, src: '国标', cat: '特殊形态', tier: '役满',
      need: '十三种幺九牌 + 其中一张成对',
      eff: '对精英首领 +120%，全场伤害 +70%',
    },
    shisanbukao: {
      name: '十三不靠', alias: '全不靠', han: 8, guobiao: 12, src: '国标', cat: '特殊形态',
      need: '三门数牌各自两两相差≥3，字牌不重复',
      eff: '散牌牌型：伤害 +150%、攻速 +70%、真伤 +45%',
    },
    qixingbukao: {
      name: '七星不靠', han: 12, guobiao: 24, src: '国标', cat: '特殊形态',
      need: '七种字牌各一张 + 7 张 knitted 数牌（147/258/369 三门指派）',
      eff: '散牌牌型：伤害 +230%、攻速 +95%、真伤 +75%，穿透并打 4 个目标',
    },
    shibaluohan: {
      name: '十八罗汉', alias: '四杠', han: 16, guobiao: 88, src: '国标', cat: '刻子', tier: '役满',
      need: '和牌中同时有 4 组杠',
      eff: '伤害 +90%，对精英首领 +80%，穿透',
    },
    jiulianbaodeng: {
      name: '九莲宝灯', han: 12, guobiao: 88, src: '国标', cat: '顺子', tier: '役满',
      need: '同一花色 1112345678999 的多一张',
      eff: '攻击穿透全场并溅射，伤害 +60%',
    },
    daqixing: {
      name: '大七星', han: 13, guobiao: null, src: '日麻', cat: '特殊形态', tier: '役满',
      need: '七对子，且东南西北中发白七种字牌各成一对',
      eff: '字牌光环 ×2、全场伤害 +65%',
    },

    /* ================= v1.14 对照国标查漏补缺 =================
     * 只收录「在本作结构下能判定」的：本作没有鸣牌、自摸、花牌、牌墙剩余，
     * 所以 门前清 / 不求人 / 自摸 / 妙手回春 / 海底捞月 / 杠上开花 / 抢杠 / 和绝张
     * 这些依赖手牌过程与牌墙状态的番种**天然无法实现**，不列。
     * 全带五 按玩家要求继续不收。
     * ============================================================ */

    /* ---- 数字范围 ---- */
    quandaxiao: {
      name: '全大', han: 8, guobiao: 24, src: '国标', cat: '数字范围',
      need: '全部由 7、8、9 组成（不含字牌）',
      eff: '伤害 +50%',
    },
    quanzhong: {
      name: '全中', han: 8, guobiao: 24, src: '国标', cat: '数字范围',
      need: '全部由 4、5、6 组成（不含字牌）',
      eff: '伤害 +50%',
    },
    quanxiao: {
      name: '全小', han: 8, guobiao: 24, src: '国标', cat: '数字范围',
      need: '全部由 1、2、3 组成（不含字牌）',
      eff: '伤害 +50%',
    },
    dayuwu: {
      name: '大于五', han: 5, guobiao: 12, src: '国标', cat: '数字范围',
      need: '全部为 6~9（不含字牌）',
      eff: '伤害 +30%',
    },
    xiaoyuwu: {
      name: '小于五', han: 5, guobiao: 12, src: '国标', cat: '数字范围',
      need: '全部为 1~4（不含字牌）',
      eff: '伤害 +30%',
    },
    quanshuangke: {
      name: '全双刻', han: 7, guobiao: 24, src: '国标', cat: '数字范围',
      need: '四组刻子全由 2、4、6、8 构成',
      eff: '攻速 +30%',
    },

    /* ---- 顺子（补国标里缺的连顺类）---- */
    yisesanbugao: {
      name: '一色三步高', han: 6, guobiao: 16, src: '国标', cat: '顺子',
      need: '同花色三组顺子，起点依次 +1（如 123 / 234 / 345）',
      eff: '伤害 +25%、攻速 +20%、攻击可弹射（30%）',
    },
    yisesibugao: {
      name: '一色四步高', han: 9, guobiao: 32, src: '国标', cat: '顺子',
      need: '同花色四组顺子，起点依次 +1',
      eff: '伤害 +45%、攻速 +25%、命中可爆炸（30%）',
    },
    yisesantongshun: {
      name: '一色三同顺', han: 8, guobiao: 24, src: '国标', cat: '顺子',
      need: '同花色三组完全相同的顺子',
      eff: '伤害 +45%、攻速 +22%、攻击可弹射（35%）',
    },
    yisesitongshun: {
      name: '一色四同顺', han: 11, guobiao: 48, src: '国标', cat: '顺子', tier: '役满',
      need: '同花色四组完全相同的顺子',
      eff: '伤害 +60%、攻速 +30%、弹射两个目标（60%）',
    },
    zuhelong: {
      name: '组合龙', han: 7, guobiao: 12, src: '国标', cat: '顺子',
      need: '三种花色分别凑出 147 / 258 / 369 的顺子',
      eff: '伤害 +40%、射程 +1、攻击可弹射（45%）',
    },
    hualong: {
      name: '花龙', han: 5, guobiao: 8, src: '国标', cat: '顺子',
      need: '三种花色分别有 123 / 456 / 789',
      eff: '伤害 +30%、攻速 +15%',
    },
    sansesanbugao: {
      name: '三色三步高', han: 4, guobiao: 6, src: '国标', cat: '顺子',
      need: '三种花色各一组顺子，起点依次 +1',
      eff: '伤害 +20%、攻速 +15%',
    },
    sansesanjie: {
      name: '三色三节高', han: 4, guobiao: 8, src: '国标', cat: '刻子',
      need: '三种花色各一组刻子，数字依次 +1',
      eff: '伤害 +22%',
    },
    yiseshuanglonghui: {
      name: '一色双龙会', han: 12, guobiao: 64, src: '国标', cat: '顺子', tier: '役满',
      need: '同花色两组 123 + 两组 789，将牌为 5',
      eff: '伤害 +55%',
    },
    quandaiwu: {
      name: '全带五', han: 3, guobiao: 16, src: '国标', cat: '数字范围',
      need: '每组面子和将牌都含有 5（不含字牌）',
      eff: '伤害 +45%、射程 +0.5',
    },
    sanseshuanglonghui: {
      name: '三色双龙会', han: 7, guobiao: 16, src: '国标', cat: '顺子',
      need: '两种花色各有 123 与 789，将牌为 5',
      eff: '伤害 +35%',
    },
    lianliu: {
      name: '连六', han: 1, guobiao: 1, src: '国标', cat: '顺子',
      need: '同花色两组相连的顺子（如 123 + 456）',
      eff: '攻击有概率弹射（25%）',
    },
    laoshaofu: {
      name: '老少副', han: 1, guobiao: 1, src: '国标', cat: '顺子',
      need: '同花色同时有 123 与 789',
      eff: '命中时有概率爆炸（35%）',
    },
    xixiangfeng: {
      name: '喜相逢', han: 1, guobiao: 1, src: '国标', cat: '顺子',
      need: '两种花色各有一组数字相同的顺子',
      eff: '攻击有概率弹射（30%）',
    },

    /* ---- 刻子 ---- */
    shuanganke: {
      name: '双暗刻', han: 1, guobiao: 2, src: '国标', cat: '刻子',
      need: '两组刻子（本作所有刻子都算暗刻）',
      eff: '攻速 +10%',
    },
    sianke: {
      name: '四暗刻', han: 6, guobiao: 64, src: '国标', cat: '刻子',
      need: '四组刻子（杠不算刻子；本作所有刻子都算暗刻）',
      eff: '伤害 +45%、攻速 +20%、攻击吸血 10%',
    },
    sangang: {
      name: '三杠', han: 10, guobiao: 32, src: '国标', cat: '刻子',
      need: '场上同时有三组杠',
      eff: '伤害 +45%、真伤 +15%',
    },

    /* ---- 三元四喜 ---- */
    sanfengke: {
      name: '三风刻', han: 5, guobiao: 12, src: '国标', cat: '三元四喜',
      need: '三组风牌（东南西北）刻子',
      eff: '字牌光环 ×1.5',
    },
    shuangjianke: {
      name: '双箭刻', han: 3, guobiao: 6, src: '国标', cat: '三元四喜',
      need: '两组箭牌（中发白）刻子',
      eff: '箭牌真伤 +15%',
    },

    /* ---- 特殊形态 ---- */
    tuibudao: {
      name: '推不倒', han: 5, guobiao: 8, src: '国标', cat: '特殊形态',
      need: '全部由 1/2/3/4/5/8/9 筒、2/4/5/6/8/9 条、白板组成（旋转 180° 不变）',
      eff: '伤害 +30%、真伤 +10%',
    },

    /* ---- v1.14 第二批（对照国标再补的 3 种）---- */
    siguiyi: {
      name: '四归一', han: 2, guobiao: 2, src: '国标', cat: '刻子',
      need: '有 4 张同样的牌，但没有做成杠（分散在顺子/刻子里）',
      eff: '攻速 +12%',
    },
    shuangtongke: {
      name: '双同刻', han: 2, guobiao: 2, src: '国标', cat: '刻子',
      need: '两种花色各有一组数字相同的刻子',
      eff: '伤害 +15%',
    },
    yaojiuke: {
      name: '幺九刻', han: 1, guobiao: 1, src: '国标', cat: '幺九',
      need: '每有一组一、九的刻子（字牌刻子由箭刻 / 风刻单独计）',
      eff: '攻击附带中毒',
    },
  };

  /* ============ 番数统一换算（v1.16） ============
   * 表里每个番种的 han 现在由这里**覆盖**成统一值：
   *   ① 有 HAN_OVERRIDE 的 → 用它（必须写 reason）
   *   ② 标了 dynamic 的 → 保持基准值，实际番数由检测代码按组数累加（箭刻 / 风刻 / 幺九刻）
   *   ③ 有 guobiao 的 → 查 GUOBIAO_HAN
   *   ④ 其余（日麻 / 本作）→ 保留手写值
   * 这样「图鉴显示的番数」和「实际计算用的番数」不可能再对不上。 */
  const DYNAMIC_KEYS = ['jianke', 'fengke', 'yaojiuke'];
  for (const key of Object.keys(YAKU)) {
    const y = YAKU[key];
    if (HAN_OVERRIDE[key]) {
      y.han = HAN_OVERRIDE[key].han;
      y.overrideReason = HAN_OVERRIDE[key].reason;
      continue;
    }
    if (DYNAMIC_KEYS.indexOf(key) >= 0) {
      y.dynamic = true;
      continue;
    }
    if (y.guobiao != null && GUOBIAO_HAN[y.guobiao] != null) {
      y.han = GUOBIAO_HAN[y.guobiao];
    }
  }

  /* ============ 役满标记（v1.17 收窄） ============
   * 玩家明确：「役满的定义就是 88 番，64 番不是役满」。
   * 所以徽章只给国标 88 番的 7 种。64 番那批（清幺九 / 小四喜 / 小三元 / 字一色 /
   * 四暗刻 / 一色双龙会）在国标里只是高番种，不加役满标记。
   * 日麻番种（大七星等）暂不标：等以后正式引入日麻规则，再按日麻的役满体系处理。 */
  for (const key of Object.keys(YAKU)) {
    const y = YAKU[key];
    if (y.guobiao != null && y.guobiao >= 88) y.tier = '役满';
    else if (y.tier) delete y.tier;
  }

  /* ============ 互斥规则 ============
   * 说明：格式为 { 被覆盖者: [覆盖者...] }，即「若覆盖者成立，被覆盖者不再计番」。
   * 这是**数据化**的互斥表，改动番种时只动这里，不用去翻检测代码。
   * 检测代码里仍会做结构层面的短路（效率），这里的表用于：
   *   1) 测试时校验实际输出有没有重复计番
   *   2) 图鉴里标注「与 X 互斥」
   */
  const CONFLICTS = {
    // 连刻逐级互斥：有高的就不算低的（二连刻已按国标要求移除）
    sanlianke: ['silianke'],
    // 清老头（全1/9无字）覆盖混老头与纯全带
    hunlaotou: ['qinglaotou'],
    chunquandai: ['qinglaotou'],
    // 大三元覆盖小三元
    xiaosanyuan: ['dasanyuan'],
    // 大四喜覆盖小四喜
    xiaosixi: ['dasixi'],
    // 全带幺是最宽的一档，被两个精确档覆盖
    quandaiyao: ['hunquandai', 'chunquandai', 'qinglaotou', 'hunlaotou'],
    // 二杯口覆盖一杯口
    yibeikou: ['erbeikou'],
    // 箭刻 / 风刻：字一色与四喜已经把这些刻子算了一遍，避免重复
    jianke: ['ziyise', 'dasanyuan', 'xiaosanyuan'],
    fengke: ['ziyise', 'dasixi', 'xiaosixi'],
    // 大七星是字一色的七对子形态，两者不再叠
    // 注意方向：A: [B] 表示「B 成立时不再计 A」，所以是低番指向高番
    qiduizi: ['daqixing', 'lianliudui'],
    ziyise: ['daqixing'],
    // 清一色覆盖混一色（绿一色含发财、属混一色，也一起让位）
    hunyise: ['qingyise', 'lvyise'],
    // 九莲宝灯 / 连七对 是清一色的极端形态（清一色让位给它们）
    qingyise: ['jiulianbaodeng', 'lianliudui'],
    // 十三幺不可能是七对子形态，无需互斥
    shisanyao: [],

    /* ---- v1.14 新增番种的互斥 ----
     * 方向再强调一次：`A: [B]` = 「B 成立时不再计 A」，**A 一定是番数更低的那个**。
     * 第一版写反过（把「一气贯通」指向「连六」），结果 2 番的一气贯通被 1 番的连六吃掉，
     * 被 tests/run.js 的「一气贯通被识别」当场抓到。 */
    // 顺子「同形」逐级：四同顺 > 三同顺 > 二杯口 > 一杯口
    yibeikou: ['erbeikou', 'yisesantongshun', 'yisesitongshun', 'yiseshuanglonghui'],
    erbeikou: ['yisesantongshun', 'yisesitongshun', 'yiseshuanglonghui'],
    yisesantongshun: ['yisesitongshun'],
    // 顺子「步高」逐级：四步高 > 三步高
    yisesanbugao: ['yisesibugao'],
    // 三色三顺已按国标要求移除（国标只有三色三同顺 / 三色三同步高）
    // 暗刻逐级：四暗刻 > 三暗刻 > 双暗刻
    shuanganke: ['sananke', 'sianke'],
    sananke: ['sianke'],
    // 杠：四杠（十八罗汉）> 三杠
    sangang: ['shibaluohan'],
    // 双龙会：一色 > 三色
    sanseshuanglonghui: ['yiseshuanglonghui'],
    // 双龙会已经含两组相同顺子、老少副、连六，低番者都让位
    lianliu: ['yikiguantong', 'yiseshuanglonghui'],
    laoshaofu: ['yikiguantong', 'yiseshuanglonghui', 'sanseshuanglonghui'],
    xixiangfeng: ['sanshoku', 'hualong', 'sanseshuanglonghui'],
    // 全大/全中/全小 是更窄的数字范围，覆盖大于五/小于五
    dayuwu: ['quandaxiao'],
    xiaoyuwu: ['quanxiao'],
    // 全双刻 必然也是对对和，覆盖对对和
    duiduihu: [
      'quanshuangke',
      'ziyise',
      'dasixi',
      'sianke',
      'silianke',
      'qinglaotou',
      'hunlaotou',
    ],
    // 三风刻覆盖按组累加的风刻
    fengke: ['ziyise', 'dasixi', 'xiaosixi', 'sanfengke'],
    // 双箭刻覆盖按组累加的箭刻
    jianke: ['ziyise', 'dasanyuan', 'xiaosanyuan', 'shuangjianke'],
    // 三色同刻（三门数字相同）已包含双同刻（两门数字相同）
    shuangtongke: ['sanshokuDoukou'],

    /* ---- v1.21 按玩家反馈补齐的国标「不计」关系 ----
     * 玩家原话：「部分组合与国标规则不同，有些胡牌冲突被算进去了」。
     * 下面每一条都是国标明确写「不计」的组合；方向仍是「低番 → 高番」。 */
    // 清幺九 / 混幺九 全由幺九（+字牌）组成，必然对子刻子到底，也必然每组含幺九
    yaojiuke: ['qinglaotou', 'hunlaotou'],
    // 全双刻 / 全中 / 全带五 都不可能含幺九与字牌，断幺九必然成立
    duanyao: ['quanshuangke', 'quanzhong', 'quandaiwu'],
    // 一色双龙会 全是顺子且无字牌，平和必然成立
    pinghe: ['yiseshuanglonghui'],
    // 双箭刻 / 三风刻 是更高番的同一批刻子，被大三元 / 四喜覆盖
    shuangjianke: ['dasanyuan', 'xiaosanyuan'],
    sanfengke: ['dasixi', 'xiaosixi'],
    // 一色四同顺 的四张同款已经包含在番型里，不再另计四归一
    siguiyi: ['yisesitongshun'],
  };

  function all() {
    const out = [];
    for (const key of Object.keys(YAKU)) {
      out.push(Object.assign({ key }, YAKU[key]));
    }
    return out;
  }

  // 按番数排序：番数升序，同番按类别顺序，再按名字
  function sortByHan(list) {
    const catIdx = (c) => {
      const i = CAT_ORDER.indexOf(c);
      return i < 0 ? 99 : i;
    };
    const orderOf = (y) => (ORDER_HINT[y.key] != null ? ORDER_HINT[y.key] : ORDER_DEFAULT);
    return list.slice().sort((a, b) => {
      if (a.han !== b.han) return a.han - b.han;
      // 同番数时按 ORDER_HINT：基本胡 → 平和 → 断幺九 → 其他
      const oa = orderOf(a);
      const ob = orderOf(b);
      if (oa !== ob) return oa - ob;
      const ca = catIdx(a.cat);
      const cb = catIdx(b.cat);
      if (ca !== cb) return ca - cb;
      return a.name.localeCompare(b.name, 'zh');
    });
  }

  // 按类别排序：类别顺序，同类别内番数升序（同番再用 ORDER_HINT）
  function sortByCat(list) {
    const catIdx = (c) => {
      const i = CAT_ORDER.indexOf(c);
      return i < 0 ? 99 : i;
    };
    const orderOf = (y) => (ORDER_HINT[y.key] != null ? ORDER_HINT[y.key] : ORDER_DEFAULT);
    return list.slice().sort((a, b) => {
      const ca = catIdx(a.cat);
      const cb = catIdx(b.cat);
      if (ca !== cb) return ca - cb;
      if (a.han !== b.han) return a.han - b.han;
      const oa = orderOf(a);
      const ob = orderOf(b);
      if (oa !== ob) return oa - ob;
      return a.name.localeCompare(b.name, 'zh');
    });
  }

  /* 给定实际命中的 key 列表，应用互斥表，返回应保留的 key。
   * 注意：检测代码内部已经做了结构短路，这里是**兜底与校验**。 */
  function applyConflicts(keys) {
    const set = new Set(keys);
    const drop = new Set();
    for (const k of keys) {
      const winners = CONFLICTS[k];
      if (!winners) continue;
      for (const w of winners) {
        if (set.has(w)) {
          drop.add(k);
          break;
        }
      }
    }
    return keys.filter((k) => !drop.has(k));
  }

  // 某个番种被哪些更高番的番种覆盖（图鉴里显示）
  function supersededBy(key) {
    return (CONFLICTS[key] || []).filter((k) => YAKU[k]);
  }

  MJF.YakuDB = {
    YAKU,
    CAT_ORDER,
    CAT_DESC,
    CONFLICTS,
    all,
    sortByHan,
    sortByCat,
    applyConflicts,
    supersededBy,
    get(key) {
      const y = YAKU[key];
      return y ? Object.assign({ key }, y) : null;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
