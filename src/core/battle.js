/* 雀阵前线 - 战斗模拟（纯逻辑，无 DOM） */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});
  const T = MJF.Tiles;
  const C = MJF.Combos;
  const Y = MJF.Yaku;
  const Content = MJF.Content;

  const STEP = 1 / 60;
  /* v1.24：场上敌人数量上限（性能保护）。
   * 无尽后期「波次数量 × 召唤类敌人」会无限叠加（玩家截图里堆到 3000+，每帧 O(单位×敌人) 直接卡死）。
   *   · MAX_ALIVE：召唤/分裂的上限（低于硬上限，给波次出兵留余量）
   *   · MAX_FIELD：场上硬上限，波次出兵到顶先暂停
   * 暂停出兵时「永控判定」窗口会照常开始（见 trackSpawnDone），避免锁住怪又打不动导致回合永不结束。 */
  const MAX_ALIVE = 260;
  const MAX_FIELD = 300;

  function dist(ax, ay, bx, by) {
    const dx = ax - bx, dy = ay - by;
    return Math.sqrt(dx * dx + dy * dy);
  }

  class Battle {
    constructor(cfg) {
      this.cfg = cfg || {};
      this.map = cfg.map;
      this.round = cfg.round;
      this.rng = cfg.rng || new MJF.Rng(12345);
      this.mods = cfg.mods || MJF.Mods.emptyMods();
      this.extraMult = cfg.extraMult || 1;
      // v1.21：发财（z6）的金币光环在手里也生效，所以战斗要知道手牌里有什么
      this.handTiles = cfg.handTiles || [];
      // v1.22：金币转化的增益在开战时结算一次（之后金币不再变动）
      this.gold = cfg.gold || 0;
      this.protectMaxHp = cfg.protectMaxHp || 100;
      this.protectHp = cfg.protectHp != null ? cfg.protectHp : this.protectMaxHp;
      this.speedMulGlobal = 1;

      this.paths = this.map.paths.map((p) => p.slice());
      this.gates = (this.map.gates || []).map((g) => ({ r: g[0], c: g[1] }));
      this.pts = this.paths.map((path, i) => {
        const pts = path.map(([r, c]) => ({ r, c }));
        const g = this.gates[Math.min(i, this.gates.length - 1)] || { r: 7, c: path[path.length - 1][1] };
        pts.push({ r: g.r, c: g.c });
        return pts;
      });

      this.time = 0;
      this.timeScale = 1;
      this.state = 'countdown';
      this.countdown = cfg.countdown != null ? cfg.countdown : 2.0;

      this.units = [];
      this.cellUnits = {};
      this.enemies = [];
      this.fx = [];
      this.spawnQueue = [];
      this.spawnIdx = 0;
      this.nextEnemyId = 1;
      this.banner = null;
      this.damageDealt = 0;
      this.stats = { killed: 0, leaked: 0, gold: 0, leakedDamage: 0 };
      this.lastHuMult = 0;
      this.hu = { valid: false, mult: 1, han: 0, yaku: [], bonus: {}, slots: 0, reason: '' };
      this.huTimer = 0;
      /* v1.23：血月重做
       * 旧规则：开局 120 秒后无条件进血月（敌人加速、不再被阻挡）。
       * 新规则（玩家要求）：
       *   所有怪出完之后开始计时，2 分钟内「没有怪进门」且「我方单位没掉血」→ 判定永控，
       *   场上剩余的怪直接清空、不扣血；否则立刻进血月：敌人免控、免疫减速、不再被阻挡。 */
      this.spawnDoneAt = null;
      this.windowDirty = false;
      this.bloodMoon = false;
      this.stallCleared = false;

      this.buildUnits();
      // 破局者：不同花色的组合获得额外加成
      if (this.cfg.multiSuitBonus) {
        const suits = {};
        for (const u of this.units) {
          const t = u.tiles[0];
          if (t && t.s !== 'z') suits[t.s] = (suits[t.s] || 0) + 1;
        }
        const variety = Object.keys(suits).length;
        if (variety >= 2) {
          const mul = 1 + this.cfg.multiSuitBonus * (variety - 1);
          for (const u of this.units) u.stats.atk *= mul;
        }
      }
      // 「阵法图」：每有一组面子，全体攻击提升
      if (this.mods.perMeldAtk) {
        let meldCount = 0;
        for (const u of this.units) if (u.kind === 'run' || u.kind === 'triplet' || u.kind === 'quad') meldCount++;
        const bonus = 1 + this.mods.perMeldAtk * meldCount;
        for (const u of this.units) u.stats.atk *= bonus;
      }
      // v1.22：金币转化的增益（金币越多越强，但金币本身是局内资源）
      // 换算档位封顶 60 档（6000 金），避免无尽后期「囤钱=无敌」
      this.goldSteps = Math.min(60, Math.max(0, Math.floor((this.cfg.gold || 0) / 100)));
      if (this.goldSteps > 0) {
        if (this.mods.goldAtkPer100) {
          const mul = 1 + this.mods.goldAtkPer100 * this.goldSteps;
          for (const u of this.units) u.stats.atk *= mul;
        }
        if (this.mods.goldAspdPer100) {
          const mul = 1 + this.mods.goldAspdPer100 * this.goldSteps;
          for (const u of this.units) u.stats.aspd *= mul;
        }
      }
      // 控制类增益：眩晕概率 / 控制时长 / 对受控敌人增伤
      // 金币给的眩晕概率封顶 +30%，避免后期金币一多就直接锁死
      this.ctrlChance =
        (this.mods.stunChance || 0) + Math.min(0.3, (this.mods.goldCtrlPer100 || 0) * this.goldSteps);
      this.ctrlDurMul = 1 + (this.mods.ctrlDur || 0);
      this.ctrlDmg = this.mods.ctrlDmg || 0;
      this.buildSpawnQueue();
      // 先算出牌型但不触发爆发：等倒计时结束、战斗真正开始时再「胡」一声
      this.hu = this.buildHu();
    }

    /* ---------- 初始化 ---------- */
    buildUnits() {
      const units = this.cfg.units || [];
      units.forEach((ref, i) => {
        const st = Object.assign({}, ref.stats);
        const isPair = ref.kind === 'pair';
        // 一张牌可能同时压在路上和路外：分别统计两种格子的数量（反馈：应同时触发两种增益）
        const pathCells = ref.cells.filter((cell) => this.isCellOnPath(cell.r, cell.c)).length;
        const offCells = ref.cells.length - pathCells;
        const onPath = pathCells > 0;
        const hasOff = offCells > 0;
        const pathRatio = pathCells / ref.cells.length;
        const offRatio = offCells / ref.cells.length;
        const suit = this.dominantSuit(ref.tiles);

        // 遗物/牌师修正
        let hpMul = 1 + (this.mods.globalHp || 0) + (this.mods.kindStats || 0);
        if (this.mods.suitHp[suit]) hpMul += this.mods.suitHp[suit];
        if (this.mods.kindHp && this.mods.kindHp[ref.kind]) hpMul += this.mods.kindHp[ref.kind];
        if (isPair && this.mods.pairHp) hpMul += this.mods.pairHp;
        if (onPath) hpMul *= 1 + 0.18 * pathRatio;

        let atkMul = 1 + (this.mods.globalAtk || 0) + (this.mods.kindStats || 0);
        if (this.mods.kindAtk[ref.kind]) atkMul += this.mods.kindAtk[ref.kind];
        if (this.mods.suitAtk[suit]) atkMul += this.mods.suitAtk[suit];
        if (this.mods.perSuitAtk) atkMul += this.mods.perSuitAtk * (this.mods.suitCount || 0);
        if (this.mods.condYaojiu && this.mods.condYaojiuOn) atkMul += this.mods.condYaojiu;
        // 幺九谱：幺九牌与字牌单位额外增伤
        if (this.mods.yaojiuAtk && ref.tiles.some((t) => T.isTerminal(t) || t.s === 'z')) atkMul += this.mods.yaojiuAtk;
        if (this.mods.mainSuitAtk) atkMul += suit === this.mods.mainSuit ? this.mods.mainSuitAtk : this.mods.offSuitAtk || 0;
        if (hasOff) atkMul *= 1 + 0.14 * offRatio;
        // v1.22：事件「钱庄故人」给的下一场攻击加成
        if (this.cfg.atkMul && this.cfg.atkMul !== 1) atkMul *= this.cfg.atkMul;

        let aspdMul = 1 + (this.mods.globalAspd || 0) + (this.mods.allAspd || 0);
        if (this.mods.kindAspd[ref.kind]) aspdMul += this.mods.kindAspd[ref.kind];

        let defMul = 1 + (this.mods.globalDef || 0);
        if (this.mods.suitDef[suit]) defMul += this.mods.suitDef[suit];
        if (onPath) defMul *= 1 + 0.22 * pathRatio;

        const stats = {
          hp: Math.round(st.hp * hpMul),
          def: st.def * defMul,
          mres: st.mres * defMul,
          atk: st.atk * atkMul,
          aspd: st.aspd * aspdMul,
          range: st.range + 0.35 * offRatio,
          dmgType: st.dmgType,
          pen: st.pen,
          targets: st.targets + (this.mods.extraTarget || 0),
          aoe: st.aoe,
          // 阻挡数：只有压在路上才生效，且按路上格数比例缩放（向上取整，至少 1）
          block: onPath ? Math.max(1, Math.round((st.block + (isPair ? this.mods.pairBlock || 0 : 0)) * pathRatio)) : 0,
        };
        const cellCols = ref.cells.map((x) => x.c);
        const c0 = Math.min.apply(null, cellCols);
        const u = {
          id: 'u' + i,
          ref,
          kind: ref.kind,
          name: ref.name,
          tiles: ref.tiles,
          suit,
          col: c0,
          row0: ref.cells[0].r,
          cells: ref.cells,
          len: ref.cells.length,
          onPath,
          hasOff,
          pathRatio,
          offRatio,
          stats,
          hp: stats.hp,
          maxHp: stats.hp,
          shield: 0,
          cd: this.rng.range(0.05, 0.5),
          disabled: 0,
          dead: false,
          blocked: [],
          auraIn: { atk: 0, def: 0, aspd: 0, range: 0, regen: 0, shield: 0, guard: 0 },
          onHit: ref.onHit || [],
          aura: ref.aura || [],
          flash: 0,
          shieldCd: this.rng.range(0, 2),
          // v1.22：中毒（来自疫鬼之类的敌人）
          poison: 0,
          poisonT: 0,
        };
        // 单位是横向排列的：中心在 (起始列 + 长度/2, 行 + 0.5)
        u.cx = u.col + u.len / 2;
        u.cy = u.row0 + 0.5;
        this.units.push(u);
        for (const cell of u.cells) this.cellUnits[cell.r * 16 + cell.c] = u;
      });
    }

    isCellOnPath(r, c) {
      for (const path of this.paths) {
        for (const cell of path) if (cell[0] === r && cell[1] === c) return true;
      }
      return false;
    }

    dominantSuit(tiles) {
      const count = {};
      for (const t of tiles) count[t.s] = (count[t.s] || 0) + 1;
      let best = 'z', n = 0;
      for (const s in count) {
        if (s !== 'z' && count[s] > n) {
          n = count[s];
          best = s;
        }
      }
      return n > 0 ? best : 'z';
    }

    buildSpawnQueue() {
      let t = 0.8;
      // 地图可以有自己的波次规模（四门回廊分摊到更多路径，总量略减）
      const waveScale = (this.map && this.map.waveScale) || 1;
      for (const w of this.round.waves) {
        t += w.delay || 0;
        const n = Math.max(1, Math.round((w.count || 0) * waveScale));
        for (let i = 0; i < n; i++) {
          this.spawnQueue.push({ at: t, type: w.type, bossMul: w.bossMul || 1 });
          t += w.gap || 1;
        }
      }
      this.totalToSpawn = this.spawnQueue.length;
    }

    /* ---------- 主循环 ---------- */
    tick(dt) {
      // 保护点归零立即判负（无论倒计时还是战斗中）
      if ((this.state === 'countdown' || this.state === 'running') && this.protectHp <= 0) {
        this.state = 'lost';
        this.result = {
          win: false,
          killed: this.stats.killed,
          leaked: this.stats.leaked,
          gold: this.stats.gold,
          time: this.time,
          protectHp: 0,
          huBursts: this.huBursts || 0,
          control: this.stats.control || 0,
        };
        return;
      }
      if (this.state === 'countdown') {
        this.countdown -= dt;
        if (this.countdown <= 0) {
          this.state = 'running';
          this.pushFx({ t: 'wave' });
          // 开战时只同步一次牌型状态，不触发「胡」的通报与音效
          // （反馈：战斗一开始就响一次胡牌音效，此时敌人还没进场）
          this.hu = this.buildHu();
          this.lastHuMult = this.hu.valid ? this.hu.mult : 0;
          this.huAnnounced = this.hu.valid;
        }
        return;
      }
      if (this.state !== 'running') return;
      let left = dt;
      let guard = 0;
      while (left > 0 && guard < 12) {
        const step = Math.min(left, STEP);
        this.step(step);
        left -= step;
        guard++;
        if (this.state !== 'running') break;
      }
    }

    step(dt) {
      this.time += dt;
      this.huTimer -= dt;
      if (this.huTimer <= 0) {
        this.huTimer = 0.2;
        this.refreshHu();
      }
      this.updateAuras(dt);
      this.spawnDue();
      this.trackSpawnDone();
      this.updateUnits(dt);
      this.updateEnemies(dt);
      this.updateNuke(dt);
      this.cleanup();
      this.checkEnd();
      if (this.banner) {
        this.banner.ttl -= dt;
        if (this.banner.ttl <= 0) this.banner = null;
      }
    }

    /* 所有怪出完之后开始「永控判定」窗口。
     * v1.24：如果场子被 MAX_FIELD 卡住、后面还有兵出不来，也视为「出完」——
     * 否则「永控锁住 + 打不动」会让回合永远结束不了。恢复出兵时窗口重新计时。 */
    trackSpawnDone() {
      const done = this.spawnIdx >= this.spawnQueue.length;
      const stalled = !done && this.enemies.length >= MAX_FIELD;
      if (this.spawnDoneAt == null) {
        if (done || stalled) {
          this.spawnDoneAt = this.time;
          this.windowDirty = false;
        }
      } else if (!this.bloodMoon && !done && !stalled) {
        // 又恢复出兵了：窗口重开
        this.spawnDoneAt = this.time;
        this.windowDirty = false;
      }
    }

    /* ---------- 光环 ---------- */
    updateAuras(dt) {
      for (const u of this.units) {
        u.auraIn.atk = 0;
        u.auraIn.def = 0;
        u.auraIn.aspd = 0;
        u.auraIn.range = 0;
        u.auraIn.regen = 0;
        u.auraIn.shield = 0;
        u.auraIn.guard = 0;
      }
      // 遗物：无懈可击（对子周期护盾）
      const pairShield = this.mods.pairShield || 0;
      for (const src of this.units) {
        if (src.dead || !src.aura.length) continue;
        // 小三元 / 大四喜：字牌光环翻倍
        const auraMul = 1 + (this.hu.bonus.honorAuraMul || 0);
        for (const a of src.aura) {
          const av = a.v * auraMul;
          const radius = a.kind === 'slowAura' ? 2.6 : 2.5;
          if (a.kind === 'aspd' && src.stats.block === 1) {
            // 东风：全场
            for (const u of this.units) if (!u.dead) u.auraIn.aspd += av;
            continue;
          }
          if (a.kind === 'range') {
            for (const u of this.units) if (!u.dead) u.auraIn.range += av;
            continue;
          }
          if (a.kind === 'gold') continue;
          for (const u of this.units) {
            if (u.dead) continue;
            if (dist(src.cx, src.cy, u.cx, u.cy) > radius) continue;
            if (a.kind === 'atk') u.auraIn.atk += av;
            else if (a.kind === 'def') u.auraIn.def += av;
            else if (a.kind === 'aspd') u.auraIn.aspd += av;
            else if (a.kind === 'regen') u.auraIn.regen += av;
            else if (a.kind === 'shield') u.auraIn.shield += av;
            else if (a.kind === 'guard') u.auraIn.guard += av;
          }
        }
      }
      for (const u of this.units) {
        if (u.dead) continue;
        if (u.auraIn.regen > 0) u.hp = Math.min(u.maxHp, u.hp + u.maxHp * u.auraIn.regen * dt);
        if (u.auraIn.shield > 0) {
          const cap = u.maxHp * 0.35;
          u.shield = Math.min(cap, u.shield + u.maxHp * u.auraIn.shield * dt);
        }
        if (pairShield > 0 && u.kind === 'pair') {
          u.shieldCd -= dt;
          if (u.shieldCd <= 0) {
            u.shieldCd = 3;
            const r = 2.2;
            for (const t of this.units) {
              if (t.dead) continue;
              if (dist(u.cx, u.cy, t.cx, t.cy) <= r) t.shield = Math.min(t.maxHp * 0.35, t.shield + t.maxHp * pairShield);
            }
            this.pushFx({ t: 'shield', x: u.cx, y: u.cy, r: 1.6 });
          }
        }
        if (u.disabled > 0) u.disabled = Math.max(0, u.disabled - dt);
        if (u.flash > 0) u.flash = Math.max(0, u.flash - dt * 4);
        // v1.22：单位中毒（敌人附带的持续伤害，无视防御）
        if (u.poisonT > 0) {
          u.poisonT -= dt;
          u.hp -= (u.poison || 0) * dt;
          // v1.23：中毒也算「我方掉血」，会让永控判定失败
          if (this.spawnDoneAt != null && !this.bloodMoon) this.windowDirty = true;
          if (u.hp <= 0) {
            this.slayUnit(u);
            continue;
          }
        }
      }
    }

    /* ---------- 出兵 ---------- */
    spawnDue() {
      while (this.spawnIdx < this.spawnQueue.length && this.spawnQueue[this.spawnIdx].at <= this.time) {
        if (this.enemies.length >= MAX_FIELD) break; // 场满：先不出兵，等打掉一些
        const item = this.spawnQueue[this.spawnIdx++];
        this.spawnEnemy(item.type, { t: 0, bossMul: item.bossMul || 1 });
      }
    }

    spawnEnemy(typeId, opts) {
      const def = Content.ENEMIES[typeId];
      if (!def) return null;
      opts = opts || {};
      const hpMul = (this.round.hpMul || 1) * (this.cfg.hpMul || 1);
      const pathIdx = this.paths.length > 1 ? this.rng.int(this.paths.length) : 0;
      // 首领血量不吃「回合」倍率（避免后期血条爆炸），但要吃难度与无尽成长，
      // 否则高难度在首领回合反而白送。
      const bossMul = (opts.bossMul || 1) * (this.cfg.hpMul || 1);
      const hp = Math.round(def.hp * (def.boss ? bossMul : hpMul * (opts.hpMul || 1)));
      // 漏怪扣血按设计文档：普通敌人 -1、精英 -5、小 boss -20、最终 boss 直接判负
      let leak = def.leak;
      if (def.finalBoss) leak = 999;
      else if (def.boss) leak = 20;
      else if (def.kind === 'elite') leak = 5;
      else leak = 1;
      const e = {
        id: this.nextEnemyId++,
        typeId,
        def,
        name: def.name,
        kind: def.kind,
        boss: !!def.boss,
        finalBoss: !!def.finalBoss,
        pathId: opts.pathId != null ? opts.pathId : pathIdx,
        t: opts.t != null ? opts.t : 0,
        hp,
        maxHp: hp,
        armor: def.armor,
        mres: def.mres,
        baseArmor: def.armor,
        baseMres: def.mres,
        speed: def.speed,
        atk: def.atk,
        gold: def.gold,
        leak: leak,
        shield: 0,
        jitter: this.rng.range(-0.16, 0.16),
        status: { slow: 0, slowT: 0, stun: 0, breakV: 0, breakT: 0, burn: 0, burnT: 0, vuln: 0, vulnT: 0, poison: 0, poisonT: 0 },
        blockTarget: null,
        atkCd: 1.0,
        flash: 0,
        abilities: (def.abilities || []).map((a) => Object.assign({ timer: (a.interval || a.on || 1) * 0.5, fired: 0 }, a)),
        speedMul: 1,
        enraged: false,
        resist: null,
        alive: true,
        spawnT: 0,
      };
      this.enemies.push(e);
      this.pushFx({ t: 'spawn', x: this.posOf(e).x, y: this.posOf(e).y, kind: e.kind });
      return e;
    }

    /* ---------- 单位 ---------- */
    updateUnits(dt) {
      // v1.24：预计算干扰者（每帧一次），单位攻击时只遍历它们
      let jamSources = null;
      for (const e of this.enemies) {
        if (!e.alive) continue;
        for (const a of e.abilities || []) {
          if (a.kind !== 'jamAura') continue;
          if (!jamSources) jamSources = [];
          const p = this.posOf(e);
          jamSources.push({ x: p.x, y: p.y, radius: a.radius, v: a.v });
        }
      }
      this._jamSources = jamSources;
      for (const u of this.units) {
        if (u.dead) continue;
        if (u.disabled > 0) continue;
        u.cd -= dt;
        if (u.cd > 0) continue;
        // 胡牌番型的攻速加成（平和 +15%、大四喜 +35%…）此前漏算，这里补上
        const huAspd = 1 + (this.hu.bonus.aspdMul || 0);
        const aspd = u.stats.aspd * (1 + u.auraIn.aspd) * huAspd;
        let jam = 0;
        // v1.24：只有被干扰者真正在附近才扫，且用预计算列表避免每单位每帧全表扫
        if (this._jamSources && this._jamSources.length) {
          for (let i = 0; i < this._jamSources.length; i++) {
            const src = this._jamSources[i];
            if (dist(src.x, src.y, u.cx, u.cy) <= src.radius) jam = Math.max(jam, src.v);
          }
        }
        const rate = Math.max(0.15, aspd * (1 - jam));
        u.cd = 1 / rate;
        this.unitAttack(u);
      }
    }

    /* 弹道样式：玩家反馈「子弹太小、缺乏变化」，
     * 现在按组合类型/花色区分：万=飞刀、筒=炸弹、条=激光、字=符纸、
     * 对子=双飞刀、刻子=光柱、杠=冲击波。 */
    bulletStyle(u) {
      if (u.kind === 'quad') return 'shock';
      if (u.kind === 'triplet') return 'heavy';
      if (u.suit === 's') return 'laser';
      if (u.suit === 'p') return 'bomb';
      if (u.suit === 'z') return 'talisman';
      if (u.kind === 'pair') return 'knife';
      return 'knife';
    }

    unitAttack(u) {
      const range = u.stats.range + u.auraIn.range + (this.hu.bonus.rangeAdd || 0);
      const inRange = [];
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const p = this.posOf(e);
        if (dist(p.x, p.y, u.cx, u.cy) <= range) inRange.push({ e, d: e.t });
      }
      if (!inRange.length) return;
      inRange.sort((a, b) => b.d - a.d);
      const targets = [];
      let maxT = Math.max(u.stats.targets || 1, this.hu.bonus.minTargets || 1);
      // 一气贯通：直线穿透，命中范围内更多目标
      if (this.hu.bonus.pierce) maxT = Math.max(maxT, 6);
      for (let i = 0; i < Math.min(maxT, inRange.length); i++) targets.push(inRange[i].e);
      const atk = u.stats.atk * (1 + u.auraIn.atk);
      const multiScale = targets.length > 1 ? (u.stats.multiFalloff || 0.85) : 1;
      const bullet = this.bulletStyle(u);
      for (const e of targets) {
        const dmg = this.rollDamage(u, e, atk);
        this.applyHit(u, e, dmg, multiScale);
        const p = this.posOf(e);
        this.pushFx({
          t: 'shot',
          x0: u.cx,
          y0: u.cy,
          x1: p.x,
          y1: p.y,
          kind: u.stats.dmgType,
          big: u.kind === 'quad' || u.kind === 'triplet',
          bullet,
        });
      }
      // 杠的范围爆炸
      if (u.stats.aoe > 0 && targets.length) {
        const c0 = this.posOf(targets[0]);
        for (const o of this.enemies) {
          if (!o.alive || targets.indexOf(o) >= 0) continue;
          const op = this.posOf(o);
          if (dist(op.x, op.y, c0.x, c0.y) <= u.stats.aoe) {
            this.applyHit(u, o, this.rollDamage(u, o, atk * 0.55), 1);
          }
        }
      }
    }

    /* 伤害是怎么算出来的（只读、不掷骰、不写状态）。
     * 玩家反馈「伤害计算不清晰」，UI 用这个函数把每一步摊开显示。
     * 返回 { steps:[{label, value, mul}], base, armor, armorAfterPen, final, dmgType } */
    explainDamage(u, e) {
      const steps = [];
      const dmgType = u.stats.dmgType;
      const rawAtk = u.stats.atk * (1 + (u.auraIn ? u.auraIn.atk : 0));
      steps.push({ label: '基础攻击', value: Math.round(rawAtk * 10) / 10 });
      const baseArmor = dmgType === 'magic' ? e.baseMres != null ? e.baseMres : e.mres : e.baseArmor != null ? e.baseArmor : e.armor;
      let armor = dmgType === 'magic' ? e.mres : e.armor;
      const pen = u.stats.pen || 0;
      if (pen > 0) armor = armor * (1 - pen);
      steps.push({ label: (dmgType === 'magic' ? '法抗' : '护甲') + '（减伤前）', value: Math.round(baseArmor * 10) / 10 });
      if (pen > 0) steps.push({ label: '穿透后护甲', value: Math.round(armor * 10) / 10, note: '穿透 ' + Math.round(pen * 100) + '%' });
      if (e.status && e.status.breakT > 0) {
        armor -= e.status.breakV;
        if (armor < 0) armor = 0;
        steps.push({ label: '破甲后护甲', value: Math.round(armor * 10) / 10, note: '破甲 ' + Math.round(e.status.breakV) });
      }
      if (!isFinite(armor) || armor < 0) armor = 0;
      const mit = 100 / (100 + armor);
      steps.push({ label: '护甲减伤系数', value: Math.round(mit * 1000) / 1000, note: '100/(100+' + Math.round(armor) + ')' });
      const huMult = (this.hu && this.hu.mult) || 1;
      if (huMult > 1) steps.push({ label: '胡牌倍率', value: '×' + huMult.toFixed(2), mul: huMult });
      if (this.extraMult && this.extraMult !== 1) steps.push({ label: '杠乘区', value: '×' + this.extraMult.toFixed(2), mul: this.extraMult });
      const b = (this.hu && this.hu.bonus) || {};
      if (b.dmgMul) steps.push({ label: '番型增伤', value: '+' + Math.round(b.dmgMul * 100) + '%', mul: 1 + b.dmgMul });
      if (b.suitBonus && b.suitBonus[u.suit]) steps.push({ label: '花色增伤', value: '+' + Math.round(b.suitBonus[u.suit] * 100) + '%', mul: 1 + b.suitBonus[u.suit] });
      if (e.status && e.status.vulnT > 0) steps.push({ label: '易伤', value: '+' + Math.round(e.status.vuln * 100) + '%', mul: 1 + e.status.vuln });
      const eliteBonus = ((this.mods && this.mods.eliteDmg) || 0) + (b.eliteDmg || 0);
      if ((e.kind === 'elite' || e.kind === 'boss') && eliteBonus) steps.push({ label: '对精英/首领增伤', value: '+' + Math.round(eliteBonus * 100) + '%', mul: 1 + eliteBonus });
      if (e.resist && e.resist === dmgType) steps.push({ label: '首领抗性', value: '×0.55', mul: 0.55 });
      if (b.goldDmgPer100) {
        const gs = Math.floor((this.gold || 0) / 100);
        if (gs > 0) steps.push({ label: '三元·金币增伤', value: '+' + Math.round(gs * b.goldDmgPer100 * 100) + '%', mul: 1 + gs * b.goldDmgPer100 });
      }
      if (this.ctrlDmg && (e.status.stun > 0 || e.status.slowT > 0)) {
        steps.push({ label: '对受控敌人增伤', value: '+' + Math.round(this.ctrlDmg * 100) + '%', mul: 1 + this.ctrlDmg });
      }
      const critC = (this.mods && this.mods.critChance) || 0;
      if (critC > 0) steps.push({ label: '暴击期望', value: '+' + Math.round(critC * ((this.mods.critMul || 1.8) - 1) * 100) + '%', mul: 1 + critC * ((this.mods.critMul || 1.8) - 1) });

      let dmg = rawAtk * mit;
      for (const s of steps) if (s.mul) dmg *= s.mul;
      return {
        steps,
        base: Math.round(rawAtk * 10) / 10,
        armor: Math.round(armor * 10) / 10,
        dmgType,
        final: Math.round(dmg * 10) / 10,
      };
    }

    rollDamage(u, e, atk) {
      let armor = u.stats.dmgType === 'magic' ? e.mres : e.armor;
      armor = armor * (1 - (u.stats.pen || 0));
      if (e.status.breakT > 0) armor -= e.status.breakV;
      if (armor < 0) armor = 0;
      if (!isFinite(armor)) armor = 0;
      let dmg = atk * (100 / (100 + armor));
      dmg *= this.hu.mult * this.extraMult;
      if (this.hu.bonus.dmgMul) dmg *= 1 + this.hu.bonus.dmgMul;
      const sb = this.hu.bonus.suitBonus;
      if (sb && sb[u.suit]) dmg *= 1 + sb[u.suit];
      if (e.status.vulnT > 0) dmg *= 1 + e.status.vuln;
      const eliteBonus = (this.mods.eliteDmg || 0) + (this.hu.bonus.eliteDmg || 0);
      if ((e.kind === 'elite' || e.kind === 'boss') && eliteBonus) dmg *= 1 + eliteBonus;
      if (e.resist && e.resist === u.stats.dmgType) dmg *= 0.55;
      // v1.22：大三元 / 小三元 —— 按金币数量增伤（每 100 金一档）
      if (this.hu.bonus.goldDmgPer100) {
        const gs = Math.floor((this.gold || 0) / 100);
        if (gs > 0) dmg *= 1 + gs * this.hu.bonus.goldDmgPer100;
      }
      // v1.22：控制流 —— 对处于眩晕/减速的敌人增伤
      if (this.ctrlDmg && (e.status.stun > 0 || e.status.slowT > 0)) dmg *= 1 + this.ctrlDmg;
      // 暴击
      const critC = this.mods.critChance || 0;
      if (critC > 0 && this.rng.next() < critC) {
        dmg *= this.mods.critMul || 1.8;
        this._lastWasCrit = true;
      } else {
        this._lastWasCrit = false;
      }
      return dmg;
    }

    /* 以某点为圆心找最近的若干个敌人（范围技能用） */
    nearestTargets(x, y, radius, exclude, count) {
      const out = [];
      for (const o of this.enemies) {
        if (!o.alive || o === exclude) continue;
        const p = this.posOf(o);
        const d = dist(x, y, p.x, p.y);
        if (d <= radius) out.push({ o, d });
      }
      out.sort((a, b) => a.d - b.d);
      return out.slice(0, count || 1).map((r) => r.o);
    }

    /* 以某点为圆心找血量最高的敌人（溢出伤害弹射用） */
    highestHpTargets(x, y, radius, exclude, count) {
      const out = [];
      for (const o of this.enemies) {
        if (!o.alive || o === exclude) continue;
        const p = this.posOf(o);
        if (dist(x, y, p.x, p.y) <= radius) out.push(o);
      }
      out.sort((a, b) => b.hp - a.hp);
      return out.slice(0, count || 1);
    }

    applyHit(u, e, dmg, scale, opts) {
      opts = opts || {};
      if (!e.alive) return;
      if (!isFinite(dmg)) dmg = 1;
      // 闪避
      const p = this.posOf(e);
      let dodge = 0;
      for (const a of e.abilities || []) {
        if (a.kind === 'fog' && a.hidden) dodge = Math.max(dodge, a.dodge || 0.6);
      }
      if (dodge > 0 && this.rng.next() < dodge) {
        this.pushFx({ t: 'miss', x: p.x, y: p.y });
        return;
      }
      dmg *= scale;
      // 真实伤害
      let trueDmg = 0;
      if (u.tiles.length && u.tiles.every((t) => t.s === 'z' && t.n === 5) && this.mods.zhongTrue) {
        trueDmg += u.stats.atk * this.mods.zhongTrue * (this.hu.mult || 1);
      }
      for (const h of u.onHit) {
        if (h.kind === 'trueDmg') trueDmg += dmg * h.v;
        if (h.kind === 'heavy') dmg *= 1 + h.v;
      }
      // 真言符：所有攻击附带真实伤害
      if (this.mods.allTrue) trueDmg += dmg * this.mods.allTrue;
      // 番型附加真伤（混老头等）
      if (this.hu.bonus.trueDmg) trueDmg += u.stats.atk * this.hu.bonus.trueDmg * (this.hu.mult || 1);
      // 小三元：红中/发财/白板刻子额外真伤
      if (this.hu.bonus.dragonTrue && u.tiles.length && u.tiles.every((t) => t.s === 'z' && t.n >= 5)) {
        trueDmg += dmg * this.hu.bonus.dragonTrue;
      }
      let total = dmg + trueDmg;
      if (e.shield > 0) {
        const absorb = Math.min(e.shield, total);
        e.shield -= absorb;
        total -= absorb;
      }
      e.hp -= total;
      e.flash = 1;
      this.damageDealt += total;
      this.stats.damageDealt = this.damageDealt;
      this.pushFx({ t: 'dmg', x: p.x, y: p.y, v: Math.round(total), kind: u.stats.dmgType, crit: dmg > 80, id: e.id });

      // 溢出伤害：这一击打死后剩下的部分可以弹射出去（v1.21）
      const overkill = e.hp < 0 ? -e.hp : 0;

      // 附带效果
      for (const h of u.onHit) {
        // v1.22：血月之后控制效果逐渐失效，避免「永控 + 打不死」导致战斗永不结束
        const ctrlFade = this.time > 120 ? Math.max(0.2, 1 - (this.time - 120) / 225) : 1;
        // v1.23：血月期间敌人免控、免疫减速
        if (this.bloodMoon && (h.kind === 'slow' || h.kind === 'stun')) continue;
        if (h.kind === 'slow') {
          // v1.26：统计控制次数（给局外成就用）
          this.stats.control = (this.stats.control || 0) + 1;
          // v1.22：控制流 —— 控制时长受遗物与番型加成
          const durMul = (this.ctrlDurMul || 1) * (1 + (this.hu.bonus.slowDurMul || 0)) * ctrlFade;
          e.status.slow = Math.max(e.status.slow, h.v);
          e.status.slowT = Math.max(e.status.slowT, (h.dur || 1) * durMul);
        } else if (h.kind === 'stun') {
          // v1.22：眩晕概率与时长可被遗物/番型放大 → 叠满可以做到接近永控
          const chance = Math.min(0.95, (h.chance || 0) + (this.hu.bonus.stunChanceAdd || 0) + (this.ctrlChance || 0));
          if (this.rng.next() < chance) {
            this.stats.control = (this.stats.control || 0) + 1;
            const durMul = (this.ctrlDurMul || 1) * (1 + (this.hu.bonus.stunDurMul || 0)) * ctrlFade;
            e.status.stun = Math.max(e.status.stun, (h.dur || 0.5) * durMul);
          }
        } else if (h.kind === 'armorBreak') {
          e.status.breakV = Math.max(e.status.breakV, (e.armor * h.v) | 0);
          e.status.breakT = Math.max(e.status.breakT, h.dur);
        } else if (h.kind === 'burn') {
          e.status.burn = Math.max(e.status.burn, dmg * h.dps);
          e.status.burnT = Math.max(e.status.burnT, h.dur);
        } else if (h.kind === 'vuln') {
          e.status.vuln = Math.max(e.status.vuln, h.v);
          e.status.vulnT = Math.max(e.status.vulnT, h.dur);
        } else if (h.kind === 'splash' && !opts.fromAoe) {
          // v1.21：原来的溅射直接减 hp、不触发击杀判定（残血怪会挂着不死），
          // 现在统一走 applyHit，顺带修掉这个隐形 bug。
          // fromAoe 用来切断溅射 → 溅射的无限递归。
          const others = this.nearestTargets(p.x, p.y, h.r || 1, e, 12);
          for (const o of others) this.applyHit(u, o, dmg * h.v, 1, { fromAoe: true });
        } else if (h.kind === 'explosion' && !opts.fromAoe) {
          // 圆形爆炸：范围内的敌人一起吃伤害（筒子顺子）
          const others = this.nearestTargets(p.x, p.y, h.r || 1.4, e, 12);
          this.pushFx({ t: 'boom', x: p.x, y: p.y, r: h.r || 1.4 });
          for (const o of others) this.applyHit(u, o, dmg * h.v, 1, { fromAoe: true });
        } else if (h.kind === 'bounce' && !opts.fromAoe) {
          // 多段弹射：在附近敌人之间一次跳一段，每跳衰减（万子顺子）
          const others = this.nearestTargets(p.x, p.y, h.r || 1.9, e, h.count || 2);
          let cur = p;
          for (let i = 0; i < others.length; i++) {
            const o = others[i];
            const op = this.posOf(o);
            this.pushFx({ t: 'chain', x0: cur.x, y0: cur.y, x1: op.x, y1: op.y, kind: u.stats.dmgType });
            this.applyHit(u, o, dmg * Math.pow(h.v || 0.55, i + 1), 1, { fromAoe: true });
            cur = op;
          }
        } else if (h.kind === 'overkill' && !opts.fromAoe && overkill > 0) {
          // 溢出伤害弹射：打穿目标后多出来的伤害转给**血量最高**的敌人（v1.22）
          const others = this.highestHpTargets(p.x, p.y, h.r || 2.6, e, 1);
          for (const o of others) {
            const op = this.posOf(o);
            this.pushFx({ t: 'chain', x0: p.x, y0: p.y, x1: op.x, y1: op.y, kind: u.stats.dmgType, overkill: true });
            this.applyHit(u, o, overkill * (h.v || 0.6), 1, { fromAoe: true });
          }
        }
      }
      /* v1.22 / v1.23：遗物与番型共享的机制
       *   吸血：按这一击实际造成的伤害回血
       *   中毒：按攻击力给一个持续伤害（无视防御）
       *   弹射：额外跳到一个/多个敌人
       *   爆炸：落点周围一圈吃伤害
       *   减速：控制流的基础
       * 都是「遗物 + 番型加成」相加，概率封顶 95%。 */
      const yb = this.hu.bonus;
      const lifesteal = (this.mods.lifesteal || 0) + (yb.lifesteal || 0);
      if (lifesteal > 0 && total > 0 && !u.dead) {
        u.hp = Math.min(u.maxHp, u.hp + total * lifesteal);
      }
      const poisonChance = (this.mods.poisonHit || 0) + (yb.poisonChance || 0);
      if (poisonChance > 0 && !opts.fromAoe && this.rng.next() < Math.min(0.95, poisonChance)) {
        const dps = u.stats.atk * Math.max(this.mods.poisonDps || 0, yb.poisonDps || 0.05);
        e.status.poison = Math.max(e.status.poison || 0, dps);
        e.status.poisonT = Math.max(e.status.poisonT || 0, this.mods.poisonDur || 3);
      }
      const slowChance = yb.slowChance || 0;
      if (slowChance > 0 && !opts.fromAoe && this.rng.next() < Math.min(0.95, slowChance)) {
        this.stats.control = (this.stats.control || 0) + 1;
        e.status.slow = Math.max(e.status.slow, yb.slowV || 0.18);
        e.status.slowT = Math.max(e.status.slowT, (yb.slowDur || 1.4) * (this.ctrlDurMul || 1));
      }
      const bounceChance = (this.mods.bounceChance || 0) + (yb.bounceChance || 0);
      if (bounceChance > 0 && !opts.fromAoe && this.rng.next() < Math.min(0.95, bounceChance)) {
        const count = Math.max(1, (this.mods.bounceCount || 0) + (yb.bounceCount || 0));
        const bv = Math.max(this.mods.bounceV || 0, yb.bounceV || 0) || 0.4;
        const others = this.nearestTargets(p.x, p.y, 2.4, e, count);
        let cur = p;
        for (let i = 0; i < others.length; i++) {
          const o = others[i];
          const op = this.posOf(o);
          this.pushFx({ t: 'chain', x0: cur.x, y0: cur.y, x1: op.x, y1: op.y, kind: u.stats.dmgType });
          this.applyHit(u, o, dmg * bv, 1, { fromAoe: true });
          cur = op;
        }
      }
      const explodeChance = (this.mods.explodeChance || 0) + (yb.explodeChance || 0);
      if (explodeChance > 0 && !opts.fromAoe && this.rng.next() < Math.min(0.95, explodeChance)) {
        const er = Math.max(this.mods.explodeR || 0, yb.explodeR || 0) || 1.4;
        const ev = Math.max(this.mods.explodeV || 0, yb.explodeV || 0) || 0.35;
        const others = this.nearestTargets(p.x, p.y, er, e, 12);
        this.pushFx({ t: 'boom', x: p.x, y: p.y, r: er });
        for (const o of others) this.applyHit(u, o, dmg * ev, 1, { fromAoe: true });
      }
      // 胡牌：对对和破甲
      if (this.hu.bonus.armorBreak) {
        e.status.breakV = Math.max(e.status.breakV, (e.baseArmor * this.hu.bonus.armorBreak) | 0);
        e.status.breakT = Math.max(e.status.breakT, 2);
      }
      // 七对子：主目标额外再受一次 60% 伤害（用本次实际伤害换算）
      if (this.hu.bonus.doubleHit && e.alive) {
        const extra = dmg * 0.6;
        e.hp -= extra;
        this.damageDealt += extra;
        this.stats.damageDealt = this.damageDealt;
        const p2 = this.posOf(e);
        this.pushFx({ t: 'dmg', x: p2.x, y: p2.y, v: Math.round(extra), kind: u.stats.dmgType, crit: false, id: e.id });
      }
      if (e.hp <= 0) this.killEnemy(e);
    }

    killEnemy(e) {
      if (!e.alive) return;
      e.alive = false;
      this.stats.killed++;
      // 金币收入（v1.8 再次回调）：
      //  - 上一版给小怪按 0.25 折算仍会后期堆积（R1→R15 金币翻 30 倍）
      //  - 现在击杀只给「精英/首领」记钱，小怪不计；主要收入改为回合固定结算
      //  - 铁算盘等遗物仍能放大这块收入，但基数小了
      const gain = e.gold || 0;
      let scaled = 0;
      if (e.kind === 'elite') scaled = gain * 0.5;
      else if (e.boss) scaled = gain;
      scaled *= 1 + (this.mods.goldGain || 0);
      if (scaled) {
        this.stats.gold += scaled;
        this.stats.killedGold = (this.stats.killedGold || 0) + scaled;
      }
      const p = this.posOf(e);
      this.pushFx({ t: 'death', x: p.x, y: p.y, kind: e.kind, boss: e.boss });
      // 炮仗鬼：自爆
      if (e.def.onDeath && e.def.onDeath.type === 'boom') {
        const bp = this.posOf(e);
        this.pushFx({ t: 'boom', x: bp.x, y: bp.y, r: 1.8, sfx: 'kill' });
        for (const u of this.units) {
          if (u.dead) continue;
          if (dist(u.cx, u.cy, bp.x, bp.y) <= 1.8) {
            this.damageUnit(u, e.atk * 2.2, e);
          }
        }
      }
      // 分裂
      else if (e.def.onDeath) {
        for (let i = 0; i < e.def.onDeath.count; i++) {
          if (this.enemies.length >= MAX_ALIVE) break;
          const child = this.spawnEnemy(e.def.onDeath.type, { t: Math.max(0, e.t - 0.15 * i), pathId: e.pathId });
          if (child) child.jitter = this.rng.range(-0.25, 0.25);
        }
      }
      if (e.blockTarget) {
        const u = e.blockTarget;
        const idx = u.blocked.indexOf(e);
        if (idx >= 0) u.blocked.splice(idx, 1);
        e.blockTarget = null;
      }
    }

    /* ---------- 敌人 ---------- */
    updateEnemies(dt) {
      // v1.24：预计算「有减速光环的单位」，避免每个敌人每帧遍历全部单位
      let slowAuras = null;
      const allUnits = this.units;
      for (const u of allUnits) {
        if (u.dead) continue;
        for (const a of u.aura) {
          if (a.kind === 'slowAura') {
            if (!slowAuras) slowAuras = [];
            slowAuras.push({ u, v: a.v });
          }
        }
      }
      for (const e of this.enemies) {
        if (!e.alive) continue;
        e.spawnT = Math.min(1, e.spawnT + dt * 4);
        if (e.flash > 0) e.flash = Math.max(0, e.flash - dt * 4);
        // 状态衰减
        const s = e.status;
        if (s.slowT > 0) {
          s.slowT -= dt;
          if (s.slowT <= 0) s.slow = 0;
        }
        if (s.stun > 0) s.stun -= dt;
        if (s.breakT > 0) s.breakT -= dt;
        if (s.vulnT > 0) s.vulnT -= dt;
        if (s.burnT > 0) {
          s.burnT -= dt;
          e.hp -= s.burn * dt;
          if (e.hp <= 0) {
            this.killEnemy(e);
            continue;
          }
        }
        // v1.22：中毒（持续伤害，无视护甲）
        if (s.poisonT > 0) {
          s.poisonT -= dt;
          e.hp -= (s.poison || 0) * dt;
          if (e.hp <= 0) {
            this.killEnemy(e);
            continue;
          }
        }
        this.updateEnemyAbilities(e, dt);

        // 阻挡判定与移动
        if (e.blockTarget) {
          const u = e.blockTarget;
          if (u.dead) {
            e.blockTarget = null;
          } else if (s.stun <= 0) {
            // v1.22：眩晕期间不能攻击 —— 控制流叠满就是「永控」
            e.atkCd -= dt;
            if (e.atkCd <= 0) {
              e.atkCd = 1.1;
              this.damageUnit(u, e.atk * 1.5 + u.maxHp * 0.045, e);
            }
          }
        }
        let speed = e.speed * e.speedMul * (1 - Math.min(0.5, this.mods.enemySlow || 0));
        if (this.bloodMoon) {
          // 血月：免控、免疫减速
          s.stun = 0;
          s.slow = 0;
          s.slowT = 0;
        }
        if (s.slowT > 0) speed *= 1 - s.slow;
        if (s.stun > 0) speed = 0;
        if (this.bloodMoon) speed *= 1.3;
        // 西风减速光环（v1.24：只遍历带光环的单位，位置也算一次）
        if (slowAuras && slowAuras.length) {
          const ep = this.posOf(e);
          for (let i = 0; i < slowAuras.length; i++) {
            const s2 = slowAuras[i];
            if (dist(s2.u.cx, s2.u.cy, ep.x, ep.y) <= 2.6) speed *= 1 - s2.v;
          }
        }
        if (speed > 0) this.moveEnemy(e, speed * dt);
      }
    }

    moveEnemy(e, dE) {
      const path = this.paths[e.pathId].length;
      let nt = e.t + dE;
      const k = Math.ceil(e.t + 0.0001);
      // 检查进入下一个格子是否被阻挡（血月后敌人不再被阻挡）
      if (!this.pressure && k < path && nt > k) {
        const cell = this.paths[e.pathId][k];
        const u = this.cellUnits[cell[0] * 16 + cell[1]];
        if (u && !u.dead) {
          if (u.blocked.length < u.stats.block) {
            if (!e.blockTarget) {
              e.blockTarget = u;
              e.atkCd = 0.35;
              u.blocked.push(e);
            }
            nt = Math.min(nt, k - 0.06);
          }
        }
      }
      e.t = nt;
      if (e.t >= path + 0.02) {
        // 到达保护点
        this.leakEnemy(e);
      }
    }

    leakEnemy(e) {
      if (!e.alive) return;
      e.alive = false;
      if (this.spawnDoneAt != null && !this.bloodMoon) this.windowDirty = true;
      this.stats.leaked++;
      this.stats.leakedDamage += e.leak;
      this.protectHp -= e.leak;
      const gate = this.gates[Math.min(e.pathId, this.gates.length - 1)];
      this.pushFx({ t: 'leak', x: gate.c + 0.5, y: gate.r + 0.2, v: e.leak, boss: e.boss });
      // 最终首领进入保护点直接判负（设计文档 2.1）
      if (e.finalBoss) this.protectHp = -1;
      if (e.blockTarget) {
        const u = e.blockTarget;
        const i = u.blocked.indexOf(e);
        if (i >= 0) u.blocked.splice(i, 1);
        e.blockTarget = null;
      }
    }

    damageUnit(u, raw, source) {
      if (u.dead) return;
      // v1.23：永控判定窗口内我方掉了血 → 本回合不再算永控
      if (this.spawnDoneAt != null && !this.bloodMoon && raw > 0) this.windowDirty = true;
      const bossMul = source && source.boss ? 1.6 : 1;
      const guard = Math.min(0.6, (u.auraIn.guard || 0) + (this.mods.globalGuard || 0));
      let dmg = raw * bossMul * (100 / (100 + u.stats.def * 2.5)) * (1 - guard);
      // 刺甲虫：拦路反伤（只反给正在阻挡它的单位）
      if (source && source.abilities) {
        for (const a of source.abilities) {
          if (a.kind !== 'thorns') continue;
          if (source.blockTarget !== u) continue;
          dmg *= 1 + (a.v || 0);
        }
      }
      if (u.shield > 0) {
        const a = Math.min(u.shield, dmg);
        u.shield -= a;
        dmg -= a;
      }
      u.hp -= dmg;
      u.flash = 1;
      // v1.22：吸血蝠 —— 每次咬到单位都回自身血
      if (source && source.alive && source.abilities) {
        for (const a of source.abilities) {
          if (a.kind !== 'lifesteal') continue;
          source.hp = Math.min(source.maxHp, source.hp + dmg * (a.v || 0.3));
        }
      }
      // v1.22：疫鬼 —— 攻击附带中毒（无视护甲，持续 3 秒）
      if (source && source.abilities) {
        for (const a of source.abilities) {
          if (a.kind !== 'poisonHit') continue;
          u.poison = Math.max(u.poison || 0, raw * (a.v || 0.04));
          u.poisonT = Math.max(u.poisonT || 0, a.dur || 3);
        }
      }
      if (u.hp <= 0) this.slayUnit(u);
    }

    /* 单位阵亡（中毒、反伤、普通伤害共用一套收尾） */
    slayUnit(u) {
      if (u.dead) return;
      u.hp = 0;
      u.dead = true;
      for (const e of u.blocked) if (e) e.blockTarget = null;
      u.blocked.length = 0;
      for (const cell of u.cells) delete this.cellUnits[cell.r * 16 + cell.c];
      this.pushFx({ t: 'unitDeath', x: u.cx, y: u.cy });
      this.refreshHu();
    }

    updateEnemyAbilities(e, dt) {
      for (const a of e.abilities || []) {
        if (a.kind === 'fog') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.hidden = !a.hidden;
            a.timer = a.hidden ? a.on : a.off;
          }
        } else if (a.kind === 'enrage') {
          if (!e.enraged && e.hp / e.maxHp <= a.at) {
            e.enraged = true;
            e.speedMul *= a.speedMul || 1.5;
            this.pushBanner('首领狂暴', e.name + ' 进入狂暴');
            this.pushFx({ t: 'enrage', x: this.posOf(e).x, y: this.posOf(e).y });
          }
        } else if (a.kind === 'resistShift') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            // 根据我方输出类型改变抗性
            let phys = 0, magic = 0;
            for (const u of this.units) {
              if (u.dead) continue;
              if (u.stats.dmgType === 'magic') magic += u.stats.atk * u.stats.aspd;
              else phys += u.stats.atk * u.stats.aspd;
            }
            e.resist = phys >= magic ? 'phys' : 'magic';
            this.pushBanner('面相变化', e.name + (e.resist === 'phys' ? ' 抵抗物理' : ' 抵抗法术'));
            this.pushFx({ t: 'resistShift', x: this.posOf(e).x, y: this.posOf(e).y, kind: e.resist });
          }
        } else if (a.kind === 'shield') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            e.shield = Math.min(e.maxHp * 0.5, e.shield + e.maxHp * a.v);
            this.pushFx({ t: 'shield', x: this.posOf(e).x, y: this.posOf(e).y, sfx: 'shield' });
          }
        } else if (a.kind === 'disable') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            const alive = this.units.filter((u) => !u.dead);
            if (alive.length) {
              const target = alive[this.rng.int(alive.length)];
              target.disabled = Math.max(target.disabled, a.dur);
              this.pushBanner(a.label || '封印', target.name + ' 被封印 ' + a.dur.toFixed(1) + 's');
              this.pushFx({ t: 'disable', x: target.cx, y: target.cy, dur: a.dur });
            }
          }
        } else if (a.kind === 'eatGold') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            const p = this.posOf(e);
            // 只有靠近我方单位时才「吃」——否则一路白吃
            let near = false;
            for (const u of this.units) {
              if (!u.dead && dist(u.cx, u.cy, p.x, p.y) <= 2.2) {
                near = true;
                break;
              }
            }
            if (near) {
              this.eatenGold = (this.eatenGold || 0) + a.v;
              this.pushFx({ t: 'coin', x: p.x, y: p.y, v: a.v });
            }
          }
        } else if (a.kind === 'regenArmor') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            e.armor = Math.min(e.baseArmor * 2.5, e.armor + e.baseArmor * a.v);
            this.pushFx({ t: 'shield', x: this.posOf(e).x, y: this.posOf(e).y });
          }
        } else if (a.kind === 'summoner') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            if (this.enemies.length >= MAX_ALIVE) continue;
            const child = this.spawnEnemy(a.type, { t: Math.max(0, e.t - 0.3), pathId: e.pathId });
            if (child) child.jitter = this.rng.range(-0.2, 0.2);
            this.pushFx({ t: 'spawn', x: this.posOf(e).x, y: this.posOf(e).y, kind: 'normal', sfx: 'wave' });
          }
        } else if (a.kind === 'reflect') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            // 反弹：对最近的存活单位造成伤害
            let nearest = null;
            let nd = Infinity;
            const ep = this.posOf(e);
            for (const u of this.units) {
              if (u.dead) continue;
              const d = dist(u.cx, u.cy, ep.x, ep.y);
              if (d < nd) {
                nd = d;
                nearest = u;
              }
            }
            if (nearest && nd < 4) {
              this.damageUnit(nearest, e.atk * a.v * 6, e);
              this.pushFx({ t: 'reflect', x: ep.x, y: ep.y, x2: nearest.cx, y2: nearest.cy, sfx: 'hit' });
            }
          }
        } else if (a.kind === 'healAura') {
          // 续命怪：周期给附近敌人回血（按最大生命比例）
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            const ep = this.posOf(e);
            let healed = 0;
            for (const o of this.enemies) {
              if (!o.alive || o === e) continue;
              if (o.hp >= o.maxHp) continue;
              if (dist(this.posOf(o).x, this.posOf(o).y, ep.x, ep.y) > (a.radius || 2.4)) continue;
              const before = o.hp;
              o.hp = Math.min(o.maxHp, o.hp + o.maxHp * a.v);
              healed += o.hp - before;
            }
            if (healed > 0) this.pushFx({ t: 'heal', x: ep.x, y: ep.y, v: Math.round(healed), sfx: 'shield' });
          }
        } else if (a.kind === 'summon') {
          a.timer -= dt;
          if (a.timer <= 0) {
            a.timer = a.interval;
            if (this.enemies.length >= MAX_ALIVE) continue;
            for (let i = 0; i < a.count; i++) {
              const child = this.spawnEnemy(a.type, { t: Math.max(0, e.t - 0.4 - i * 0.2), pathId: e.pathId });
              if (child) child.jitter = this.rng.range(-0.3, 0.3);
            }
          }
        }
      }
    }

    posOf(e) {
      // 容错：pathId 越界（改地图后的旧数据）时回落到第一条路，绝不抛异常
      let pts = this.pts[e.pathId];
      if (!pts || !pts.length) pts = this.pts[0];
      if (!pts || !pts.length) return { x: 0, y: 0 };
      const seg = Math.max(0, Math.min(Math.floor(e.t), pts.length - 2));
      const f = Math.max(0, Math.min(1, e.t - seg));
      const a = pts[seg];
      const b = pts[seg + 1] || pts[seg];
      return { x: a.c + 0.5 + (b.c - a.c) * f + e.jitter, y: a.r + 0.5 + (b.r - a.r) * f };
    }

    /* ---------- 胡牌 ---------- */
    buildHu() {
      const aliveUnits = this.units.filter((u) => !u.dead).map((u) => u.ref);
      return Y.analyze(aliveUnits);
    }

    refreshHu() {
      const st = this.buildHu();
      const prevValid = this.hu && this.hu.valid;
      const prevMult = this.lastHuMult || 0;
      this.hu = st;
      // 只在「番数真的提升」时通报（开局已经成立的牌型不再重复响）
      const upgraded = st.valid && st.mult > prevMult + 0.0001;
      if (upgraded) this.triggerHu(st, true);
      this.lastHuMult = st.valid ? st.mult : 0;
      if (st.valid) this.huAnnounced = true;
    }

    // 胡牌：只做「倍率生效 + 一次通报」，不再对全场造成爆发伤害。
    // 原因：开战时敌人还没进场，爆发完全浪费；设计文档也没写这条。
    // 真正的清屏能力交给番型专属效果（例如字一色的周期真伤、对对和的破甲）去实现。
    triggerHu(st, isNew) {
      this.lastHuMult = st.mult;
      if (!isNew) return;
      const yakuName = st.yaku.map((y) => y.name).join(' · ');
      this.pushBanner('胡！' + (yakuName || '基本胡'), st.han + ' 番 · ×' + st.mult.toFixed(2));
      this.pushFx({ t: 'hu', han: st.han });
      this.huBursts = (this.huBursts || 0) + 1;
    }

    updateNuke(dt) {
      const nuke = this.hu.bonus.nuke;
      if (!nuke) {
        this.nukeTimer = 0;
        return;
      }
      this.nukeTimer = (this.nukeTimer || nuke.interval) - dt;
      if (this.nukeTimer <= 0) {
        this.nukeTimer = nuke.interval;
        const power = nuke.power * this.hu.mult;
        for (const e of this.enemies) {
          if (!e.alive) continue;
          e.hp -= power;
          e.flash = 1;
          if (e.hp <= 0) this.killEnemy(e);
        }
        this.pushFx({ t: 'nuke', v: Math.round(power) });
        this.pushBanner('字一色', '字牌爆发 ' + Math.round(power));
      }
    }

    /* ---------- 结算 ---------- */
    cleanup() {
      this.enemies = this.enemies.filter((e) => e.alive);
      if (this.fx.length > 260) this.fx.splice(0, this.fx.length - 260);
    }

    checkEnd() {
      if (this.protectHp <= 0) {
        this.protectHp = 0;
        this.state = 'lost';
        this.result = {
          win: false,
          killed: this.stats.killed,
          leaked: this.stats.leaked,
          gold: this.stats.gold,
          time: this.time,
          protectHp: 0,
          huBursts: this.huBursts || 0,
          control: this.stats.control || 0,
        };
        this.pushFx({ t: 'end', win: false });
        return;
      }
      // v1.23：怪出完之后的两分钟窗口
      if (this.spawnDoneAt != null && !this.bloodMoon) {
        if (this.windowDirty) {
          // 有怪进门或我方掉过血 → 进血月
          this.bloodMoon = true;
          this.pressure = true; // 血月期间不再被阻挡
          this.pushBanner('血月', '敌人免控、免疫减速、不再被阻挡');
          this.pushFx({ t: 'wave' });
        } else if (this.time - this.spawnDoneAt >= 120 && this.enemies.length > 0) {
          // 两分钟没漏怪、没掉血 → 判定永控，清场且不扣血
          for (const e of this.enemies) {
            e.alive = false;
            const p = this.posOf(e);
            this.pushFx({ t: 'death', x: p.x, y: p.y, kind: e.kind, boss: e.boss });
          }
          this.enemies.length = 0;
          // 还有没出的兵也一并取消（这回合已经判定永控）
          this.spawnQueue.length = 0;
          this.spawnIdx = 0;
          this.stallCleared = true;
          this.pushBanner('永控判定', '场上敌军清空，保护点无损');
        }
      }
      if (this.spawnIdx >= this.spawnQueue.length && this.enemies.length === 0) {
        this.state = 'won';
        this.result = {
          win: true,
          killed: this.stats.killed,
          leaked: this.stats.leaked,
          gold: this.stats.gold + (this.mods.goldPerWave || 0) + (this.goldAura() || 0),
          time: this.time,
          protectHp: this.protectHp,
          huBursts: this.huBursts || 0,
          control: this.stats.control || 0,
          stallCleared: this.stallCleared,
        };
        this.pushFx({ t: 'end', win: true });
      }
    }

    goldAura() {
      let g = 0;
      for (const u of this.units) {
        if (u.dead) continue;
        for (const a of u.aura) if (a.kind === 'gold') g += a.v;
      }
      // v1.21（玩家反馈）：发财的加钱效果在手牌中也生效 —— 手牌里每张发财每波 +1 金
      for (const t of this.handTiles) {
        if (t && t.s === 'z' && t.n === 6) g += 1;
      }
      return Math.ceil(g);
    }

    // 手牌里的发财贡献的金币（单独拆出来，UI 与结算都能读）
    handGold() {
      let g = 0;
      for (const t of this.handTiles) if (t && t.s === 'z' && t.n === 6) g += 1;
      return g;
    }

    /* ---------- 工具 ---------- */
    pushFx(o) {
      this.fx.push(o);
    }
    pushBanner(text, sub) {
      this.banner = { text, sub: sub || '', ttl: 2.2 };
    }
    remainingSpawns() {
      return this.spawnQueue.length - this.spawnIdx;
    }
    progress() {
      return this.spawnQueue.length ? this.spawnIdx / this.spawnQueue.length : 0;
    }
  }

  MJF.Battle = Battle;
})(typeof globalThis !== 'undefined' ? globalThis : this);
