/* 雀阵前线 - 可复现随机数 */
(function (root) {
  'use strict';
  const MJF = (root.MJF = root.MJF || {});

  class Rng {
    constructor(seed) {
      this.seed = (seed >>> 0) || 0x9e3779b9;
      this.s = this.seed;
    }
    next() {
      let t = (this.s += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    range(a, b) {
      return a + this.next() * (b - a);
    }
    int(n) {
      return Math.floor(this.next() * n);
    }
    chance(p) {
      return this.next() < p;
    }
    pick(arr) {
      return arr[Math.floor(this.next() * arr.length)];
    }
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(this.next() * (i + 1));
        const t = arr[i];
        arr[i] = arr[j];
        arr[j] = t;
      }
      return arr;
    }
    // items: [{w:权重, ...}]
    weighted(items) {
      let total = 0;
      for (const it of items) total += Math.max(0, it.w || 0);
      if (total <= 0) return items[0];
      let r = this.next() * total;
      for (const it of items) {
        r -= Math.max(0, it.w || 0);
        if (r <= 0) return it;
      }
      return items[items.length - 1];
    }
    clone() {
      const r = new Rng(1);
      r.seed = this.seed;
      r.s = this.s;
      return r;
    }
  }

  MJF.Rng = Rng;
})(typeof globalThis !== 'undefined' ? globalThis : this);
