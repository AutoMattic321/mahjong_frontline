/* 雀阵前线 - 程序化音效与音乐
 * 全部用 WebAudio 实时合成，不加载任何外部音频文件。
 * 中国风音色：古筝/扬琴拨弦、木鱼梆子、铜锣、鼓，五声音阶（宫商角徵羽）。
 *
 * 设计要点：
 *  1) 所有对外入口都 try/catch；没有 AudioContext 时全部变成安全空操作。
 *  2) 音效走固定 Voice 池（预建 GainNode + StereoPanner），单次播放只新建
 *     少量 Oscillator/BufferSource，播完由 step() 统一 disconnect 回收。
 *  3) BGM 用「前瞻调度」：step(dt) / setTimeout 每 90ms 推进一次，
 *     只提前 200ms 排好下一批音符；不会每帧 new Oscillator。
 */
(function (root) {
  'use strict';

  const MJF = (root.MJF = root.MJF || {});

  /* ============================== 常量 ============================== */

  const VERSION = '1.0.0';

  const DEFAULT_VOLUME = 0.5; // 总音量默认 0.5
  const BGM_LEVEL = 0.24; // BGM 总线，约 -12dB（相对音效）
  const SFX_LEVEL = 1.0;
  const DRONE_AMP = 0.16; // 低音持续音

  const THROTTLE_MS = 40; // 同名音效最小间隔，防爆音
  const LOOKAHEAD = 0.2; // 音乐前瞻量（秒）
  const TIMER_MS = 90; // 调度定时器
  const HAPPY_LATENCY = 0.004; // 音效统一往后推一点点，避开 currentTime 边界

  const SFX_VOICES = 32;
  const BGM_VOICES = 14;
  const NODE_SLOTS = 64; // 每条 voice 最多挂多少个子节点（胡牌会用到几十个）

  const TEMPER = 1.08; // 音高随机浮动 ±8%

  /* 五声音阶：宫 商 角 徵 羽 → C D E G A，从 C4 起两个半八度 */
  const PENTA_MIDI = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96];

  /* 音效名（调用方写死的列表，一个都不能少） */
  const SOUND_NAMES = [
    'click', 'hover', 'select', 'place', 'pickup', 'merge', 'kan', 'split',
    'hu', 'draw', 'shoot', 'shootMagic', 'hit', 'kill', 'leak', 'gold',
    'buy', 'error', 'wave', 'boss', 'win', 'lose', 'shield', 'freeze', 'tick',
  ];

  /* 个别音效给更长的冷却，避免连续触发糊成一片 */
  const COOLDOWN = {
    hover: 45,
    tick: 60,
    merge: 60,
    leak: 110,
    kan: 140,
    wave: 240,
    hu: 280,
    win: 420,
    lose: 420,
    boss: 700,
  };

  /* ============================== 状态 ============================== */

  let ctx = null;
  let ctxFailed = false;
  let master = null;
  let sfxBus = null;
  let bgmMain = null; // BGM 淡入淡出节点，同时是音量
  let noiseBuf = null;
  let wavePluck = null;

  let volume = DEFAULT_VOLUME;
  let muted = false;

  let sfxPool = null;
  let bgmPool = null;

  const lastPlay = Object.create(null);
  let lastResumeTry = -1000;
  let gesturesHooked = false;
  let gestured = false; // 是否已发生过用户手势
  let initCalled = false; // 调用方是否显式 init 过

  /* 音乐状态 */
  const bgm = {
    on: false,
    gen: 0,
    timer: 0,
    nextGrid: 0,
    gridCount: 0,
    lastPump: 0,
    panIdx: 0,
  };
  const drone = { nodes: [], gain: null, on: false };

  let intensity = 0;
  let intensityTarget = 0;

  /* ============================== 小工具 ============================== */

  function perfNow() {
    try {
      if (root.performance && typeof root.performance.now === 'function') return root.performance.now();
    } catch (e) {}
    return Date.now();
  }

  function midiHz(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }

  function num(v, def) {
    const n = typeof v === 'number' ? v : Number(v);
    return isFinite(n) ? n : def;
  }

  /* ============================== 建图 ============================== */

  function makeNoiseBuffer() {
    const rate = ctx.sampleRate || 44100;
    const len = Math.max(1024, Math.floor(rate * 1.2));
    const buf = ctx.createBuffer(1, len, rate);
    const d = buf.getChannelData(0);
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      d[i] = w * 0.85 + prev * 0.15; // 轻微低通，去掉数字味
      prev = w;
    }
    return buf;
  }

  function makePluckWave() {
    const n = 16;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);
    for (let i = 1; i < n; i++) {
      // 古筝的泛音列：基音厚，高泛音快速衰减，奇偶略有差别
      const a = 1 / Math.pow(i, 1.22);
      imag[i] = i % 2 ? a : a * 0.55;
      real[i] = a * 0.12 * (i % 3 === 0 ? 1 : -0.6);
    }
    return ctx.createPeriodicWave(real, imag);
  }

  function makeIR(seconds) {
    const rate = ctx.sampleRate || 44100;
    const len = Math.max(256, Math.floor(rate * seconds));
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const x = i / len;
        const n = Math.random() * 2 - 1;
        prev = prev * 0.32 + n * 0.68;
        d[i] = prev * Math.pow(1 - x, 2.8) * (x < 0.012 ? x / 0.012 : 1);
      }
    }
    return buf;
  }

  function makePool(bus, size) {
    const recs = new Array(size);
    for (let i = 0; i < size; i++) {
      const amp = ctx.createGain();
      amp.gain.value = 1;
      let pan = null;
      try {
        pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      } catch (e) {
        pan = null;
      }
      if (pan) {
        amp.connect(pan);
        pan.connect(bus);
      } else {
        amp.connect(bus);
      }
      recs[i] = {
        amp: amp,
        pan: pan,
        busy: false,
        endAt: 0,
        srcs: new Array(NODE_SLOTS),
        nsrc: 0,
      };
    }
    return { recs: recs };
  }

  function buildGraph() {
    /* 总音量 → 限幅 → 输出 */
    master = ctx.createGain();
    master.gain.value = muted ? 0.0001 : volume;
    let limiter = null;
    try {
      limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -12;
      limiter.knee.value = 8;
      limiter.ratio.value = 6;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.18;
    } catch (e) {
      limiter = null;
    }
    if (limiter) {
      master.connect(limiter);
      limiter.connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }

    /* 音效总线 */
    sfxBus = ctx.createGain();
    sfxBus.gain.value = SFX_LEVEL;
    sfxBus.connect(master);

    /* 音乐总线（淡入淡出用） */
    bgmMain = ctx.createGain();
    bgmMain.gain.value = 0.0001;
    bgmMain.connect(master);

    /* 一点空间感：程序化 IR 的小混响，失败就跳过 */
    try {
      const conv = ctx.createConvolver();
      conv.buffer = makeIR(0.85);
      const send = ctx.createGain();
      send.gain.value = 0.13;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 4200;
      const ret = ctx.createGain();
      ret.gain.value = 0.55;
      sfxBus.connect(send);
      send.connect(conv);
      conv.connect(lp);
      lp.connect(ret);
      ret.connect(master);
    } catch (e) {
      /* 没有混响也能玩 */
    }

    noiseBuf = makeNoiseBuffer();
    try {
      wavePluck = makePluckWave();
    } catch (e) {
      wavePluck = null; // 退回 triangle
    }

    sfxPool = makePool(sfxBus, SFX_VOICES);
    bgmPool = makePool(bgmMain, BGM_VOICES);
  }

  function ensureCtx() {
    if (ctx) return true;
    if (ctxFailed) return false;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) {
      ctxFailed = true;
      return false;
    }
    try {
      try {
        ctx = new AC({ latencyHint: 'interactive' });
      } catch (e) {
        ctx = new AC();
      }
    } catch (e2) {
      ctx = null;
      ctxFailed = true;
      return false;
    }
    try {
      buildGraph();
    } catch (e3) {
      ctx = null;
      ctxFailed = true;
      return false;
    }
    try {
      ctx.onstatechange = function () {
        try {
          if (ctx.state === 'running' && bgm.on) bgm.nextGrid = ctx.currentTime + 0.08;
        } catch (e) {}
      };
    } catch (e) {}
    return true;
  }

  function tryResume() {
    if (!ctx || ctx.state === 'running') return;
    const now = perfNow();
    if (now - lastResumeTry < 250) return;
    lastResumeTry = now;
    try {
      const p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }

  function hasUserActivation() {
    try {
      const ua = root.navigator && root.navigator.userActivation;
      if (ua && typeof ua.hasBeenActive === 'boolean') return ua.hasBeenActive;
    } catch (e) {}
    return true; // 浏览器不支持 userActivation 就按老逻辑直接建
  }

  function ensureReady() {
    if (ctxFailed) return false;
    if (!ctx) {
      /* 还没等到用户手势、调用方也没 init：先别建 AudioContext，
         免得浏览器打「自动播放被拦截」的警告。 */
      if (!gestured && !initCalled && !hasUserActivation()) return false;
      if (!ensureCtx()) return false;
    }
    if (ctx.state !== 'running') {
      tryResume();
      return ctx.state === 'running';
    }
    return true;
  }

  /* 浏览器自动播放策略：第一次手势时自己激活一次，调用方忘了 init 也能出声 */
  function hookGestures() {
    if (gesturesHooked) return;
    gesturesHooked = true;
    try {
      const doc = root.document;
      if (!doc || typeof doc.addEventListener !== 'function') return;
      const kick = function () {
        try {
          gestured = true;
          init();
        } catch (e) {}
      };
      const evs = ['pointerdown', 'mousedown', 'touchstart', 'touchend', 'keydown', 'click'];
      for (let i = 0; i < evs.length; i++) {
        try {
          doc.addEventListener(evs[i], kick, { passive: true, capture: true });
        } catch (e) {
          try {
            doc.addEventListener(evs[i], kick, true);
          } catch (e2) {}
        }
      }
      try {
        doc.addEventListener('visibilitychange', function () {
          try {
            if (!doc.hidden && ctx && ctx.state === 'suspended') {
              lastResumeTry = -1000;
              tryResume();
            }
          } catch (e) {}
        });
      } catch (e) {}
    } catch (e) {}
  }

  /* ============================== Voice 池 ============================== */

  function pushNode(r, n) {
    if (r.nsrc < r.srcs.length) r.srcs[r.nsrc++] = n;
  }

  function markEnd(r, end) {
    if (end > r.endAt) r.endAt = end;
  }

  function release(r) {
    for (let i = 0; i < r.nsrc; i++) {
      const n = r.srcs[i];
      r.srcs[i] = null;
      if (n) {
        try {
          n.disconnect();
        } catch (e) {}
      }
    }
    r.nsrc = 0;
    r.busy = false;
    r.endAt = 0;
  }

  function acquire(pool, minEnd) {
    if (!pool) return null;
    const recs = pool.recs;
    const now = ctx.currentTime;
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i];
      if (r.busy) {
        if (r.endAt >= now) continue;
        release(r);
      }
      r.busy = true;
      r.nsrc = 0;
      r.endAt = minEnd > now ? minEnd : now + 0.05;
      return r;
    }
    return null; // 池满：直接丢弃这次播放，宁可不响也不卡
  }

  function sweep(pool) {
    if (!pool) return;
    const recs = pool.recs;
    const now = ctx.currentTime;
    for (let i = 0; i < recs.length; i++) {
      const r = recs[i];
      if (r.busy && r.endAt < now) release(r);
    }
  }

  /* ============================== 合成原语 ============================== */

  /* 单音：wave 可以是 'sine'/'triangle'... 或 PeriodicWave */
  function tone(r, wave, freq, t0, dur, peak, attack) {
    if (!r || !ctx) return null;
    const o = ctx.createOscillator();
    if (typeof wave === 'string') o.type = wave;
    else if (wave) o.setPeriodicWave(wave);

    const g = ctx.createGain();
    const a = Math.max(0.002, attack || 0.006);
    const d = Math.max(a + 0.02, dur);
    const pk = Math.max(0.0006, peak);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(pk, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);

    o.frequency.setValueAtTime(clamp(freq, 16, 16000), t0);
    o.connect(g);
    g.connect(r.amp);
    try {
      o.start(t0);
      o.stop(t0 + d + 0.03);
    } catch (e) {}
    pushNode(r, o);
    pushNode(r, g);
    markEnd(r, t0 + d + 0.06);
    return o;
  }

  /* 带低通的单音（给闷一点的音色用） */
  function toneLp(r, wave, freq, t0, dur, peak, attack, cutoff) {
    if (!r || !ctx) return null;
    const o = ctx.createOscillator();
    if (typeof wave === 'string') o.type = wave;
    else if (wave) o.setPeriodicWave(wave);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = clamp(cutoff || 1200, 80, 18000);
    f.Q.value = 0.8;

    const g = ctx.createGain();
    const a = Math.max(0.002, attack || 0.006);
    const d = Math.max(a + 0.02, dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0006, peak), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);

    o.frequency.setValueAtTime(clamp(freq, 16, 16000), t0);
    o.connect(f);
    f.connect(g);
    g.connect(r.amp);
    try {
      o.start(t0);
      o.stop(t0 + d + 0.03);
    } catch (e) {}
    pushNode(r, o);
    pushNode(r, f);
    pushNode(r, g);
    markEnd(r, t0 + d + 0.06);
    return o;
  }

  /* 噪声：type 默认 bandpass，可给 sweepTo 做扫频 */
  function noise(r, t0, dur, peak, ftype, freq, q, sweepTo) {
    if (!r || !ctx || !noiseBuf) return null;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;

    const f = ctx.createBiquadFilter();
    f.type = ftype || 'bandpass';
    const f0 = clamp(freq || 1000, 30, 18000);
    f.frequency.setValueAtTime(f0, t0);
    if (sweepTo) {
      try {
        f.frequency.exponentialRampToValueAtTime(clamp(sweepTo, 30, 18000), t0 + Math.max(0.01, dur));
      } catch (e) {}
    }
    f.Q.value = q == null ? 1 : q;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0006, peak), t0 + Math.min(0.005, dur * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.012, dur));

    s.connect(f);
    f.connect(g);
    g.connect(r.amp);
    try {
      s.start(t0, Math.random() * 0.5);
      s.stop(t0 + dur + 0.02);
    } catch (e) {}
    pushNode(r, s);
    pushNode(r, f);
    pushNode(r, g);
    markEnd(r, t0 + dur + 0.05);
    return s;
  }

  /* 古筝/扬琴拨弦：拨弦波 + 高八度 + 拨片噪声 */
  function pluck(r, t0, freq, dur, amp, bright) {
    if (!r) return;
    const b = bright == null ? 1 : bright;
    const wave = wavePluck || 'triangle';
    tone(r, wave, freq, t0, dur, amp, 0.003);
    if (b > 0.02) {
      tone(r, 'sine', freq * 2.008, t0, dur * 0.42, amp * 0.26 * b, 0.002);
      noise(r, t0, 0.016, amp * 0.22 * b, 'highpass', Math.min(9000, freq * 4), 0.7);
    }
  }

  /* 木鱼 / 梆子：短促噪声脉冲 + 低幅度共振 */
  function wood(r, t0, freq, amp, dur) {
    if (!r) return;
    const d = dur || 0.05;
    tone(r, 'triangle', freq, t0, d, amp, 0.0015);
    noise(r, t0, d * 0.7, amp * 0.55, 'bandpass', freq * 2.4, 5.5);
  }

  /* 鼓：低频正弦下滑 */
  function drum(r, t0, f0, f1, dur, amp) {
    if (!r) return;
    const o = tone(r, 'sine', f0, t0, dur, amp, 0.004);
    if (o) {
      try {
        o.frequency.exponentialRampToValueAtTime(clamp(f1, 16, 4000), t0 + dur * 0.65);
      } catch (e) {}
    }
    noise(r, t0, dur * 0.3, amp * 0.22, 'lowpass', f0 * 3, 0.9, f1 * 2);
  }

  /* 铜锣：非谐泛音叠加 + 长衰减 + 起音噪声 */
  const GONG_R = [1, 1.517, 2.021, 2.72, 3.31, 4.13];
  const GONG_A = [1, 0.6, 0.42, 0.26, 0.17, 0.1];

  function gong(r, t0, base, dur, amp) {
    if (!r) return;
    for (let i = 0; i < GONG_R.length; i++) {
      const d = dur * (1 - i * 0.1);
      const f = base * GONG_R[i];
      const o = tone(r, 'sine', f, t0, d, amp * GONG_A[i] * 0.55, 0.008 + i * 0.005);
      if (o) {
        try {
          o.frequency.setValueAtTime(f, t0);
          o.frequency.exponentialRampToValueAtTime(f * (0.985 - i * 0.002), t0 + d);
        } catch (e) {}
      }
    }
    noise(r, t0, dur * 0.45, amp * 0.1, 'bandpass', 2800, 0.8, 800);
  }

  /* ============================== 音效定义 ============================== */

  function sClick(r, t, v, rt) {
    wood(r, t, 1650 * rt, 0.13 * v, 0.045);
    tone(r, 'sine', 2400 * rt, t, 0.03, 0.05 * v, 0.0015);
  }

  function sHover(r, t, v, rt) {
    noise(r, t, 0.022, 0.055 * v, 'highpass', 5200 * rt, 0.8);
  }

  function sSelect(r, t, v, rt) {
    pluck(r, t, midiHz(PENTA_MIDI[7]) * rt, 0.34, 0.16 * v, 0.6);
    wood(r, t, 2100 * rt, 0.05 * v, 0.03);
  }

  function sPlace(r, t, v, rt) {
    drum(r, t, 190 * rt, 66 * rt, 0.24, 0.3 * v);
    wood(r, t, 430 * rt, 0.09 * v, 0.09);
    noise(r, t, 0.07, 0.075 * v, 'lowpass', 1400, 0.8);
  }

  function sPickup(r, t, v, rt) {
    noise(r, t, 0.1, 0.095 * v, 'bandpass', 900 * rt, 1.6, 2600 * rt);
    pluck(r, t + 0.06, midiHz(PENTA_MIDI[5]) * rt, 0.16, 0.07 * v, 0.3);
  }

  function sMerge(r, t, v, rt) {
    pluck(r, t, midiHz(PENTA_MIDI[5]) * rt, 0.34, 0.19 * v, 0.6);
    pluck(r, t + 0.05, midiHz(PENTA_MIDI[8]) * rt, 0.42, 0.17 * v, 0.6);
    tone(r, 'sine', midiHz(PENTA_MIDI[12]) * rt, t + 0.05, 0.3, 0.045 * v, 0.004);
    noise(r, t, 0.1, 0.055 * v, 'highpass', 6200, 0.7);
  }

  function sKan(r, t, v, rt) {
    drum(r, t, 150 * rt, 52 * rt, 0.42, 0.33 * v);
    const seq = [5, 8, 10, 12];
    for (let i = 0; i < seq.length; i++) {
      pluck(r, t + 0.03 + i * 0.055, midiHz(PENTA_MIDI[seq[i]]) * rt, 0.5, (0.17 - i * 0.012) * v, 0.7);
    }
    gong(r, t + 0.02, 132 * rt, 0.85, 0.19 * v);
  }

  function sSplit(r, t, v, rt) {
    pluck(r, t, midiHz(PENTA_MIDI[8]) * rt, 0.3, 0.13 * v, 0.4);
    pluck(r, t + 0.05, midiHz(PENTA_MIDI[5]) * rt, 0.34, 0.11 * v, 0.4);
    noise(r, t, 0.09, 0.055 * v, 'bandpass', 2400, 1.2, 700);
  }

  /* 胡牌：全局最高光 —— 大锣 + 低鼓 + 两八度五声上行琶音 + 高频闪光 + 泛音尾 */
  function sHu(r, t, v, rt) {
    gong(r, t, 98 * rt, 1.15, 0.3 * v);
    gong(r, t + 0.03, 146.8 * rt, 0.95, 0.16 * v);
    drum(r, t, 120 * rt, 42 * rt, 0.7, 0.32 * v);

    const seq = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15];
    for (let i = 0; i < seq.length; i++) {
      pluck(r, t + 0.05 + i * 0.055, midiHz(PENTA_MIDI[seq[i]]) * rt, 0.55 + i * 0.02, (0.15 - i * 0.006) * v, 0);
    }

    noise(r, t + 0.04, 0.55, 0.085 * v, 'highpass', 5200, 0.7, 12000);

    const tail = [12, 13, 15];
    for (let i = 0; i < tail.length; i++) {
      tone(r, 'sine', midiHz(PENTA_MIDI[tail[i]]) * rt, t + 0.5 + i * 0.06, 0.55, 0.04 * v, 0.02);
    }
  }

  function sDraw(r, t, v, rt) {
    noise(r, t, 0.16, 0.095 * v, 'bandpass', 1200 * rt, 0.9, 3600 * rt);
    noise(r, t + 0.03, 0.1, 0.05 * v, 'highpass', 4200, 0.7);
  }

  function sShoot(r, t, v, rt) {
    noise(r, t, 0.055, 0.125 * v, 'bandpass', 1900 * rt, 1.3, 800 * rt);
    tone(r, 'triangle', 640 * rt, t, 0.06, 0.095 * v, 0.002);
  }

  function sShootMagic(r, t, v, rt) {
    noise(r, t, 0.18, 0.08 * v, 'bandpass', 600 * rt, 2.2, 3400 * rt);
    const o = tone(r, 'sine', 1180 * rt, t, 0.2, 0.07 * v, 0.02);
    if (o) {
      try {
        o.frequency.exponentialRampToValueAtTime(1650 * rt, t + 0.16);
      } catch (e) {}
    }
    tone(r, 'sine', 1770 * rt, t + 0.01, 0.16, 0.032 * v, 0.03);
  }

  function sHit(r, t, v, rt) {
    noise(r, t, 0.06, 0.16 * v, 'bandpass', 950 * rt, 1.0, 480 * rt);
    tone(r, 'triangle', 240 * rt, t, 0.07, 0.1 * v, 0.002);
  }

  function sKill(r, t, v, rt) {
    noise(r, t, 0.17, 0.15 * v, 'lowpass', 1600 * rt, 0.8, 240 * rt);
    const o = tone(r, 'sawtooth', 330 * rt, t, 0.15, 0.055 * v, 0.004);
    if (o) {
      try {
        o.frequency.exponentialRampToValueAtTime(70, t + 0.14);
      } catch (e) {}
    }
    wood(r, t, 700 * rt, 0.045 * v, 0.045);
  }

  function sLeak(r, t, v, rt) {
    drum(r, t, 132 * rt, 38 * rt, 0.6, 0.42 * v);
    drum(r, t + 0.11, 96 * rt, 34 * rt, 0.5, 0.24 * v);
    noise(r, t, 0.35, 0.09 * v, 'lowpass', 420, 0.9, 120);
  }

  function sGold(r, t, v, rt) {
    const seq = [10, 12, 13];
    for (let i = 0; i < seq.length; i++) {
      pluck(r, t + i * 0.035, midiHz(PENTA_MIDI[seq[i]]) * rt, 0.3, (0.12 - i * 0.02) * v, 0.9);
    }
    noise(r, t, 0.12, 0.045 * v, 'highpass', 8000 * rt, 0.8);
  }

  function sBuy(r, t, v, rt) {
    pluck(r, t, midiHz(PENTA_MIDI[5]) * rt, 0.4, 0.16 * v, 0.7);
    pluck(r, t + 0.02, midiHz(PENTA_MIDI[8]) * rt, 0.4, 0.12 * v, 0.7);
    tone(r, 'sine', 2350 * rt, t + 0.05, 0.22, 0.05 * v, 0.003);
    noise(r, t + 0.04, 0.1, 0.038 * v, 'highpass', 7000, 0.7);
  }

  function sError(r, t, v, rt) {
    const o = toneLp(r, 'sawtooth', 250 * rt, t, 0.16, 0.085 * v, 0.004, 900);
    if (o) {
      try {
        o.frequency.exponentialRampToValueAtTime(165 * rt, t + 0.15);
      } catch (e) {}
    }
    noise(r, t, 0.1, 0.04 * v, 'lowpass', 700, 1.2);
  }

  function sWave(r, t, v, rt) {
    drum(r, t, 110 * rt, 46 * rt, 0.5, 0.29 * v);
    gong(r, t + 0.02, 118 * rt, 0.9, 0.15 * v);
    const seq = [5, 7, 9];
    for (let i = 0; i < seq.length; i++) {
      pluck(r, t + 0.12 + i * 0.075, midiHz(PENTA_MIDI[seq[i]]) * rt, 0.5, 0.13 * v, 0.7);
    }
    noise(r, t, 0.4, 0.045 * v, 'bandpass', 500, 1.1, 1800);
  }

  function sBoss(r, t, v, rt) {
    gong(r, t, 55 * rt, 1.7, 0.33 * v);
    gong(r, t + 0.05, 82.4 * rt, 1.3, 0.19 * v);
    drum(r, t, 90 * rt, 30 * rt, 1.1, 0.4 * v);
    drum(r, t + 0.32, 76 * rt, 28 * rt, 0.9, 0.26 * v);
    noise(r, t, 1.2, 0.09 * v, 'lowpass', 260, 0.7, 90);
    tone(r, 'sawtooth', 41 * rt, t, 1.2, 0.045 * v, 0.15);
  }

  function sWin(r, t, v, rt) {
    const seq = [5, 7, 8, 9, 10];
    for (let i = 0; i < seq.length; i++) {
      pluck(r, t + i * 0.1, midiHz(PENTA_MIDI[seq[i]]) * rt, 0.7, 0.16 * v, 0.8);
    }
    gong(r, t + 0.04, 130.8 * rt, 1.2, 0.17 * v);
    noise(r, t + 0.1, 0.7, 0.04 * v, 'highpass', 6000, 0.7);
  }

  function sLose(r, t, v, rt) {
    const seq = [9, 7, 6, 4, 3];
    for (let i = 0; i < seq.length; i++) {
      pluck(r, t + i * 0.13, midiHz(PENTA_MIDI[seq[i]]) * rt, 0.8, (0.14 - i * 0.015) * v, 0.35);
    }
    tone(r, 'sine', 55 * rt, t, 1.1, 0.085 * v, 0.25);
    drum(r, t + 0.1, 100 * rt, 40 * rt, 0.7, 0.17 * v);
    noise(r, t, 0.9, 0.055 * v, 'lowpass', 700, 0.6, 200);
  }

  function sShield(r, t, v, rt) {
    tone(r, 'sine', 880 * rt, t, 0.35, 0.095 * v, 0.01);
    tone(r, 'sine', 1320 * rt, t + 0.01, 0.32, 0.065 * v, 0.01);
    tone(r, 'sine', 1760 * rt, t + 0.02, 0.28, 0.042 * v, 0.01);
    noise(r, t, 0.3, 0.055 * v, 'bandpass', 2600, 2.5, 5200);
  }

  function sFreeze(r, t, v, rt) {
    const o = tone(r, 'triangle', 1500 * rt, t, 0.3, 0.085 * v, 0.005);
    if (o) {
      try {
        o.frequency.exponentialRampToValueAtTime(220, t + 0.28);
      } catch (e) {}
    }
    noise(r, t, 0.28, 0.085 * v, 'highpass', 3200, 0.9, 900);
    wood(r, t + 0.24, 520 * rt, 0.055 * v, 0.07);
  }

  function sTick(r, t, v, rt) {
    wood(r, t, 2600 * rt, 0.08 * v, 0.028);
    tone(r, 'sine', 3200 * rt, t, 0.02, 0.028 * v, 0.001);
  }

  const VOICES = {
    click: sClick,
    hover: sHover,
    select: sSelect,
    place: sPlace,
    pickup: sPickup,
    merge: sMerge,
    kan: sKan,
    split: sSplit,
    hu: sHu,
    draw: sDraw,
    shoot: sShoot,
    shootMagic: sShootMagic,
    hit: sHit,
    kill: sKill,
    leak: sLeak,
    gold: sGold,
    buy: sBuy,
    error: sError,
    wave: sWave,
    boss: sBoss,
    win: sWin,
    lose: sLose,
    shield: sShield,
    freeze: sFreeze,
    tick: sTick,
  };

  for (let i = 0; i < SOUND_NAMES.length; i++) lastPlay[SOUND_NAMES[i]] = 0;

  /* ============================== BGM ============================== */

  /* C 五声，常温 120BPM（反馈：偏慢，调到 120 左右），16 小节循环 ≈ 32 秒
   * 首领战 ×1.333 → 160BPM。
   * 速度与「强度」的切换只在**小节边界**生效（反馈：变化点放在小节之间，别突兀）。 */
  const BGM_BPM = 120;
  const BOSS_TEMPO = 160;
  const BOSS_TEMPO_MUL = BOSS_TEMPO / BGM_BPM; // 1.3333
  const BGM_STEPS = 8; // 每小节 8 格（八分音符网格）
  const BGM_BARS = 16;

  /* 速度与强度的「已生效值」：只在 grid % BGM_STEPS === 0 时更新 */
  let bgmBpmEff = BGM_BPM;
  let bgmBarState = { boss: false, calm: true, it: 0 };

  function bgmStepTime() {
    return 60 / bgmBpmEff / 2;
  }
  const BGM_BEAT = 60 / BGM_BPM;

  /* 低音进行（MIDI，C 五声），比原版更有走向：C G A D | C E A G */
  const BGM_BASS = [36, 43, 45, 38, 36, 40, 45, 43, 36, 43, 45, 38, 40, 45, 43, 36];

  /* 低音固定音型：八分音符拨弦，给节奏感（普通战斗起） */
  const BGM_BASSPAT = [0, 0, 12, 0, 7, 0, 12, 7];

  /* 古筝分解和弦（全部取 C 五声音阶内的音，跟持续音永远协和） */
  const BGM_ARP = [
    [60, 64, 67, 72, 67, 64, 67, 72],
    [60, 67, 64, 72, 67, 76, 72, 67],
    [64, 67, 72, 76, 74, 72, 67, 64],
    [67, 72, 69, 64, 67, 72, 76, 79],
  ];

  /* 主题旋律：4 小节一句，共 4 句（第 2、4 轮做变奏） */
  const BGM_THEME = [
    /* 第 1 句：起 */
    [[72, -1, 74, 76, -1, 79, 76, 74], [72, -1, 69, 72, -1, 74, 72, 69], [67, -1, 69, 72, -1, 76, 74, 72], [69, -1, 67, 64, -1, -1, -1, -1]],
    /* 第 2 句：承（换八度，加装饰） */
    [[84, -1, 79, 76, -1, 79, 84, 79], [72, -1, 74, 76, -1, 79, 76, 72], [67, 69, 72, 74, -1, 76, 79, 76], [72, -1, -1, 69, 67, -1, -1, -1]],
    /* 第 3 句：转（走低声，紧张） */
    [[69, -1, 72, 74, -1, 76, 74, 72], [67, -1, 64, 67, -1, 69, 67, 64], [60, -1, 64, 67, -1, 72, 69, 67], [64, -1, 64, -1, -1, -1, -1, -1]],
    /* 第 4 句：合（上行收束） */
    [[72, 74, 76, 79, 81, 79, 76, 74], [72, -1, 76, 79, -1, 84, 79, 76], [74, -1, 72, 69, -1, 67, 69, 72], [72, -1, -1, -1, -1, -1, -1, -1]],
  ];
  /* 首领战用短促动机（只用前两格，重复推进）——紧张感来自「碎片化」 */
  const BGM_BOSSMOTIF = [
    [72, 72, -1, 74, 72, 69, -1, 67],
    [67, 67, -1, 69, 67, 64, -1, 60],
    [72, 72, 75, 72, 69, 72, -1, 74],
    [76, 74, 72, 69, 67, -1, -1, 60],
  ];
  /* 变宫（闰音 Si）只在首领战出现，制造小调化的紧张 */
  const BGM_TENSION = 71;

  const BGM_PAN = [-0.3, 0, 0.24, -0.12, 0.36, 0.06, -0.2];

  function bgmVoice(t, dur) {
    const r = acquire(bgmPool, t + dur + 0.12);
    if (!r) return null;
    if (r.pan) {
      r.pan.pan.value = BGM_PAN[bgm.panIdx % BGM_PAN.length];
      bgm.panIdx = (bgm.panIdx + 1) & 0xffff;
    }
    return r;
  }

  function mPluck(t, midi, dur, amp) {
    const r = bgmVoice(t, dur);
    if (r) pluck(r, t, midiHz(midi), dur, amp, 0.5);
  }

  function mBass(t, midi, dur, amp) {
    const r = bgmVoice(t, dur);
    if (!r) return;
    tone(r, 'sine', midiHz(midi), t, dur, amp, 0.012);
    tone(r, 'triangle', midiHz(midi), t, dur * 0.7, amp * 0.32, 0.01);
  }

  function mWood(t, freq, amp) {
    const r = bgmVoice(t, 0.12);
    if (r) wood(r, t, freq, amp, 0.09);
  }

  function mDrum(t, f0, f1, dur, amp) {
    const r = bgmVoice(t, dur + 0.1);
    if (r) drum(r, t, f0, f1, dur, amp);
  }

  function mNoise(t, dur, amp, ftype, freq, q) {
    const r = bgmVoice(t, dur + 0.06);
    if (r) noise(r, t, dur, amp, ftype, freq, q);
  }

  /* 排一个小节格（g 为全局八分音符序号，t 为该格起始时间）
   * 分层：构筑(0~0.25) / 战斗(0.25~0.65) / 首领(0.65~1)
   * 首领层不是「鼓更密」，而是换主题、加变宫、提速、加持续紧张音 */
  function scheduleGrid(g, t) {
    const step = g % BGM_STEPS;
    const bar = (g / BGM_STEPS) | 0;

    // 小节边界：把强度/速度的目标值在这里一次性切换，避免小节中途突变
    if (step === 0) {
      bgmBarState = {
        boss: intensity > 0.65,
        calm: intensity < 0.25,
        it: intensity,
      };
      bgmBpmEff = bgmBarState.boss ? BOSS_TEMPO : BGM_BPM;
    }
    const it = bgmBarState.it;
    const boss = bgmBarState.boss;
    const calm = bgmBarState.calm;
    const arp = BGM_ARP[(bar + ((bar / 4) | 0)) % 4];

    /* ---------- 木鱼 / 拍点 ---------- */
    if (calm) {
      if (step === 0) mWood(t, 1150, 0.05);
    } else {
      if (step === 0 || step === 4) mWood(t, 1150, 0.045 + 0.05 * it);
      if (boss && step === 6) mWood(t, 760, 0.045);
      if (boss) mWood(t, 1520, 0.028);
    }

    /* ---------- 低音 ---------- */
    if (step === 0) {
      mBass(t, BGM_BASS[bar], boss ? 1.2 : 1.9, 0.12 + 0.05 * it);
    } else if (step === 4 && !calm) {
      mBass(t, BGM_BASS[bar] + 7, 1.0, 0.06 + 0.04 * it);
    } else if (step === 6 && boss) {
      mBass(t, BGM_BASS[bar] + 12, 0.5, 0.06);
    }
    /* 低音固定音型：战斗起才出现，给推进感 */
    if (!calm && it > 0.3) {
      const p = BGM_BASSPAT[step];
      if (!(step === 0 || step === 4)) mBass(t, BGM_BASS[bar] + p, 0.32, 0.05 + 0.03 * it);
    }

    /* ---------- 鼓 ---------- */
    if (!calm) {
      if (step === 0) mDrum(t, 96, 44, 0.34, 0.05 + 0.11 * it);
      if (it > 0.4 && step === 4) mDrum(t, 96, 44, 0.32, 0.04 + 0.08 * it);
      if (it > 0.55 && (step === 2 || step === 6)) mDrum(t, 72, 36, 0.28, 0.04 + 0.07 * it);
      if (boss && (step === 3 || step === 7)) mNoise(t, 0.05, 0.03, 'bandpass', 3200, 1.6);
      if (it > 0.9 && step === 5) mNoise(t, 0.04, 0.022, 'bandpass', 5200, 2.0);
    }

    /* ---------- 古筝分解和弦 ---------- */
    const dense = it > 0.5;
    let hit = false;
    if (step === 0) hit = true;
    else if (step === 3) hit = it > 0.2 || Math.random() < 0.6;
    else if (step === 5) hit = dense || Math.random() < 0.5;
    else if (step === 2 || step === 6) hit = dense && Math.random() < 0.7;
    else if (step === 1 || step === 7) hit = boss && Math.random() < 0.45;
    if (hit) mPluck(t, arp[step] + 12, 0.8, 0.11 + 0.05 * it);

    /* ---------- 主题旋律 ---------- */
    /* 构筑阶段不放旋律（留白给 UI 操作感）；战斗起进主题；首领换短促动机 */
    if (it > 0.25) {
      const phrase = (bar >> 2) & 3;
      const motif = boss ? BGM_BOSSMOTIF[phrase] : BGM_THEME[phrase][bar & 3];
      const n = motif[step];
      if (n != null && n > 0) {
        const amp = calm ? 0.05 : 0.075 + 0.035 * it;
        /* 第 2、4 轮主题做变奏：上移八度加装饰 */
        const variant = !boss && (phrase === 1 || phrase === 3);
        mPluck(t + 0.005, variant ? n + 12 : n, variant ? 1.0 : 1.15, amp * (variant ? 0.85 : 1));
      }
      /* 首领战：持续紧张音（变宫），每两小节一次低声长音 */
      if (boss && step === 0 && bar % 2 === 0) {
        mBass(t, BGM_TENSION, 3.4, 0.035 + 0.02 * it);
      }
    }

    /* ---------- 留白：每 8 小节停两拍再进 ---------- */
    const resting = bar % 8 === 7 && step >= 6;
    if (resting) return;

    /* ---------- 刮奏：每 8 小节一次 ---------- */
    if (step === 0 && bar % 8 === 4 && it > 0.3) {
      for (let i = 0; i < 5; i++) mPluck(t + i * 0.045, arp[i] + 12, 0.7, 0.05 + 0.03 * it);
    }
  }
  /* 前瞻调度：一次推进到 currentTime + LOOKAHEAD */
  function pumpMusic() {
    if (!bgm.on || !ctx) return;

    /* intensity 平滑（放这里，step 和定时器都会走到） */
    const nowMs = perfNow();
    let dt = (nowMs - bgm.lastPump) / 1000;
    if (!(dt > 0) || dt > 1) dt = 0.016;
    bgm.lastPump = nowMs;
    if (intensity !== intensityTarget) {
      const k = 1 - Math.exp(-dt / 0.45);
      intensity += (intensityTarget - intensity) * k;
      if (Math.abs(intensityTarget - intensity) < 0.002) intensity = intensityTarget;
    }

    const now = ctx.currentTime;
    /* 后台标签页定时器会被节流：干脆先不排音符，回前台由下面的对齐逻辑接上 */
    const doc = root.document;
    if (doc && doc.hidden) {
      bgm.nextGrid = now + 0.1;
      return;
    }
    /* 时钟跳跃（切后台、系统休眠）后重同步，避免一次性补放一堆音符 */
    if (bgm.nextGrid < now - 0.4) bgm.nextGrid = now + 0.06;

    let guard = 0;
    while (bgm.nextGrid < now + LOOKAHEAD && guard++ < 48) {
      scheduleGrid(bgm.gridCount, bgm.nextGrid);
      bgm.gridCount = (bgm.gridCount + 1) % (BGM_BARS * BGM_STEPS);
      bgm.nextGrid += bgmStepTime();
    }
  }

  function bgmTimerTick() {
    bgm.timer = 0;
    if (!bgm.on) return;
    try {
      pumpMusic();
    } catch (e) {}
    try {
      if (root.setTimeout) bgm.timer = root.setTimeout(bgmTimerTick, TIMER_MS);
    } catch (e) {}
  }

  function startDrone() {
    stopDrone();
    if (!ctx || !bgmMain) return;
    try {
      const g = ctx.createGain();
      g.gain.value = 0.0001;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      lp.Q.value = 0.5;
      g.connect(lp);
      lp.connect(bgmMain);

      const nodes = [g, lp];
      const freqs = [36, 43];
      for (let i = 0; i < freqs.length; i++) {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'sine' : 'triangle';
        o.frequency.value = midiHz(freqs[i]);
        const og = ctx.createGain();
        og.gain.value = i === 0 ? 1 : 0.32;
        o.connect(og);
        og.connect(g);
        o.start();
        nodes.push(o, og);
      }

      /* 缓慢呼吸 */
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.055;
      const lg = ctx.createGain();
      lg.gain.value = 0.03;
      lfo.connect(lg);
      lg.connect(g.gain);
      lfo.start();
      nodes.push(lfo, lg);

      g.gain.setTargetAtTime(DRONE_AMP, ctx.currentTime + 0.02, 0.9);
      drone.nodes = nodes;
      drone.gain = g;
      drone.on = true;
    } catch (e) {}
  }

  function stopDrone() {
    if (!drone.on) return;
    const nodes = drone.nodes;
    const g = drone.gain;
    drone.nodes = [];
    drone.gain = null;
    drone.on = false;
    if (!ctx) return;
    try {
      if (g) g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.06);
      for (let i = 0; i < nodes.length; i++) {
        try {
          if (typeof nodes[i].stop === 'function') nodes[i].stop(ctx.currentTime + 0.45);
        } catch (e) {}
      }
    } catch (e) {}
    if (root.setTimeout) {
      root.setTimeout(function () {
        for (let i = 0; i < nodes.length; i++) {
          try {
            nodes[i].disconnect();
          } catch (e) {}
        }
      }, 900);
    }
  }

  /* ============================== 参数保持（淡入淡出不炸音） ============================== */

  function holdParam(param, now) {
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') {
        param.cancelAndHoldAtTime(now);
        return;
      }
    } catch (e) {}
    try {
      const v = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(v, now);
    } catch (e) {}
  }

  /* ============================== 对外 API ============================== */

  function init() {
    try {
      initCalled = true;
      hookGestures();
      if (!ensureCtx()) return false;
      if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
        try {
          const p = ctx.resume();
          if (p && typeof p.catch === 'function') p.catch(function () {});
        } catch (e) {}
      }
      return ctx.state === 'running';
    } catch (e) {
      return false;
    }
  }

  function play(name, opts) {
    try {
      if (!ensureReady()) return false;
      const fn = VOICES[name];
      if (!fn) return false;

      const nowMs = perfNow();
      const cd = COOLDOWN[name] || THROTTLE_MS;
      if (nowMs - (lastPlay[name] || 0) < cd) return false;

      const o = opts || null;
      const vol = o && o.vol != null ? clamp(num(o.vol, 1), 0, 1) : 1;
      if (vol <= 0.002) return false;

      let rate = o && o.rate != null ? clamp(num(o.rate, 1), 0.5, 2) : 1;
      rate *= 1 + (Math.random() * 2 - 1) * (TEMPER - 1); // ±8% 随机微变

      const pan = o && o.pan != null ? clamp(num(o.pan, 0), -1, 1) : 0;

      const rec = acquire(sfxPool, ctx.currentTime + 0.2);
      if (!rec) return false;

      lastPlay[name] = nowMs;
      if (rec.pan) rec.pan.pan.value = pan;

      fn(rec, ctx.currentTime + HAPPY_LATENCY, vol, rate);
      return true;
    } catch (e) {
      return false;
    }
  }

  function startBgm() {
    try {
      if (!ensureReady()) return false;
      if (bgm.on) return true;

      bgm.on = true;
      const now = ctx.currentTime;
      bgm.gridCount = 0;
      bgm.panIdx = 0;
      bgm.nextGrid = now + 0.15;
      bgm.lastPump = perfNow();
      bgmBpmEff = BGM_BPM;
      bgmBarState = { boss: false, calm: intensityTarget < 0.25, it: intensity };

      startDrone();

      if (bgmMain) {
        holdParam(bgmMain.gain, now);
        bgmMain.gain.setTargetAtTime(BGM_LEVEL, now, 0.45);
      }

      if (!bgm.timer && root.setTimeout) bgm.timer = root.setTimeout(bgmTimerTick, TIMER_MS);
      return true;
    } catch (e) {
      return false;
    }
  }

  function stopBgm() {
    try {
      if (!bgm.on) return false;
      bgm.on = false;
      const gen = ++bgm.gen;

      if (bgm.timer && root.clearTimeout) {
        try {
          root.clearTimeout(bgm.timer);
        } catch (e) {}
        bgm.timer = 0;
      }

      if (ctx && bgmMain) {
        const now = ctx.currentTime;
        holdParam(bgmMain.gain, now);
        bgmMain.gain.setTargetAtTime(0.0001, now, 0.16);
      }
      if (root.setTimeout) {
        root.setTimeout(function () {
          if (bgm.gen === gen) stopDrone();
        }, 450);
      } else {
        stopDrone();
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  function setBgmIntensity(x) {
    try {
      const v = num(x, 0);
      intensityTarget = clamp(v, 0, 1);
    } catch (e) {}
  }

  function setMuted(b) {
    try {
      muted = !!b;
      if (master && ctx) {
        const now = ctx.currentTime;
        holdParam(master.gain, now);
        master.gain.setTargetAtTime(muted ? 0.0001 : Math.max(0.0001, volume), now, 0.03);
      }
    } catch (e) {}
  }

  function isMuted() {
    return muted;
  }

  // v1.15：菜单里的音量滑条需要读当前音量
  function getVolume() {
    return muted ? 0 : volume;
  }

  function setVolume(x) {
    try {
      volume = clamp(num(x, DEFAULT_VOLUME), 0, 1);
      if (master && ctx && !muted) {
        const now = ctx.currentTime;
        holdParam(master.gain, now);
        master.gain.setTargetAtTime(Math.max(0.0001, volume), now, 0.03);
      }
    } catch (e) {}
  }

  function step(dtSeconds) {
    if (!ctx) return;
    try {
      let dt = num(dtSeconds, 0.016);
      if (dt < 0) dt = 0;
      if (dt > 0.25) dt = 0.25;

      /* 回收已播完的 voice（固定短循环，无分配） */
      sweep(sfxPool);
      sweep(bgmPool);

      if (bgm.on) pumpMusic();
    } catch (e) {}
  }

  /* 给预览页 / 调试用，不参与热路径 */
  function getState() {
    const s = {
      ready: !!ctx,
      state: ctx ? ctx.state : 'none',
      sampleRate: ctx ? ctx.sampleRate : 0,
      volume: volume,
      muted: muted,
      bgm: bgm.on,
      intensity: intensity,
      intensityTarget: intensityTarget,
      version: VERSION,
    };
    try {
      if (sfxPool) {
        let n = 0;
        for (let i = 0; i < sfxPool.recs.length; i++) if (sfxPool.recs[i].busy) n++;
        s.sfxVoices = n;
      }
      if (bgmPool) {
        let n = 0;
        for (let i = 0; i < bgmPool.recs.length; i++) if (bgmPool.recs[i].busy) n++;
        s.bgmVoices = n;
      }
    } catch (e) {}
    return s;
  }

  const Sfx = {
    version: VERSION,
    SOUND_NAMES: SOUND_NAMES.slice(),
    init: init,
    play: play,
    startBgm: startBgm,
    stopBgm: stopBgm,
    setBgmIntensity: setBgmIntensity,
    setMuted: setMuted,
    isMuted: isMuted,
    getVolume: getVolume,
    setVolume: setVolume,
    step: step,
    getState: getState,
  };

  /* 加载时就把手势监听挂上：即使调用方忘了 init，第一次点击/按键也能自动激活 */
  try {
    hookGestures();
  } catch (e) {}

  MJF.Sfx = Sfx;
})(typeof globalThis !== 'undefined' ? globalThis : this);
