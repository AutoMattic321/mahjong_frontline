const fs = require('fs');
const path = require('path');

const URL_SRC = 'https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip';
const OUT = process.argv[2];
const PARTS = Number(process.argv[3] || 8);

function log(m) { process.stdout.write(m + '\n'); }

async function headLen() {
  const r = await fetch(URL_SRC, { method: 'HEAD' });
  if (!r.ok) throw new Error('HEAD failed ' + r.status);
  return Number(r.headers.get('content-length'));
}

function writeAt(fd, buf, pos) {
  let off = 0;
  while (off < buf.length) {
    off += fs.writeSync(fd, buf, off, buf.length - off, pos + off);
  }
}

async function fetchRange(fd, start, end, total, label, stat) {
  // [start, end] inclusive
  let pos = start;
  let attempt = 0;
  while (pos <= end) {
    attempt++;
    if (attempt > 30) throw new Error(label + ' too many retries at ' + pos);
    const ac = new AbortController();
    let lastData = Date.now();
    const watchdog = setInterval(() => {
      if (Date.now() - lastData > 25000) { ac.abort(); }
    }, 3000);
    try {
      const r = await fetch(URL_SRC, {
        headers: { Range: `bytes=${pos}-${end}` },
        signal: ac.signal,
      });
      if (r.status !== 206 && r.status !== 200) throw new Error('status ' + r.status);
      const reader = r.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        lastData = Date.now();
        writeAt(fd, Buffer.from(value), pos);
        pos += value.length;
        stat.done += value.length;
      }
      if (pos <= end) throw new Error('short body, pos=' + pos);
    } catch (e) {
      // retry
    } finally {
      clearInterval(watchdog);
      try { ac.abort(); } catch (e) {}
    }
  }
}

(async () => {
  const total = await headLen();
  log('total bytes: ' + total);
  const fd = fs.openSync(OUT, 'w');
  fs.ftruncateSync(fd, total);
  const per = Math.ceil(total / PARTS);
  const stat = { done: 0 };
  const t0 = Date.now();
  const ticker = setInterval(() => {
    const sec = (Date.now() - t0) / 1000;
    log(`  ${(stat.done / 1048576).toFixed(1)}MB / ${(total / 1048576).toFixed(1)}MB  ` +
        `${(stat.done / 1048576 / sec).toFixed(2)}MB/s  ${sec.toFixed(0)}s`);
  }, 8000);

  const jobs = [];
  for (let i = 0; i < PARTS; i++) {
    const s = i * per;
    const e = Math.min(total - 1, (i + 1) * per - 1);
    if (s > e) break;
    jobs.push(fetchRange(fd, s, e, total, 'part' + i, stat));
  }
  await Promise.all(jobs);
  clearInterval(ticker);
  fs.closeSync(fd);
  const st = fs.statSync(OUT);
  log('DONE size=' + st.size + ' expected=' + total + ' ok=' + (st.size === total));
})().catch((e) => { log('FATAL ' + e.message); process.exit(1); });