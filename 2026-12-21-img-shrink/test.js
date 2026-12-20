/* 图片减肥台 · 自测（无框架，断言即 throw） */
const path = require('path');
const C = require(path.join(__dirname, 'core.js'));

let pass = 0;
function eq(a, b, msg) {
  const ok = (typeof a === 'number' && typeof b === 'number')
    ? Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-9)
    : a === b;
  if (!ok) throw new Error('FAIL ' + msg + ' → got ' + a + ', want ' + b);
  pass++;
}
function check(cond, msg) { if (!cond) throw new Error('FAIL ' + msg); pass++; }

// ---- 1. fitLongEdge ----
let r = C.fitLongEdge(4000, 3000, 1600);
eq(r.w, 1600, 'fitLongEdge 横图 w');
eq(r.h, 1200, 'fitLongEdge 横图 h');
eq(r.scaled, true, 'fitLongEdge 缩了');

r = C.fitLongEdge(3000, 4000, 1600);
eq(r.w, 1200, 'fitLongEdge 竖图 w');
eq(r.h, 1600, 'fitLongEdge 竖图 h');

r = C.fitLongEdge(800, 600, 1600);
eq(r.w, 800, 'fitLongEdge 小图不动 w');
eq(r.h, 600, 'fitLongEdge 小图不动 h');
eq(r.scaled, false, 'fitLongEdge 小图 scaled=false');

r = C.fitLongEdge(800, 600, 0);
eq(r.w, 800, 'fitLongEdge maxEdge=0 不限制');

// 奇数尺寸四舍五入
r = C.fitLongEdge(1000, 333, 500);
eq(r.w, 500, 'fitLongEdge 奇数 w');
eq(r.h, 167, 'fitLongEdge 奇数 h'); // 333*0.5=166.5 → 167

// ---- 2. scaleByPercent ----
r = C.scaleByPercent(1000, 800, 50);
eq(r.w, 500, 'scaleByPercent 50 w');
eq(r.h, 400, 'scaleByPercent 50 h');
eq(r.scaled, true, 'scaleByPercent 50 scaled');

r = C.scaleByPercent(1000, 800, 100);
eq(r.w, 1000, 'scaleByPercent 100 不变');
eq(r.scaled, false, 'scaleByPercent 100 scaled=false');

r = C.scaleByPercent(1000, 800, 1);
eq(r.w, 10, 'scaleByPercent 1% w');

// 下限 1px
r = C.scaleByPercent(5, 3, 1);
eq(r.w, 1, 'scaleByPercent 极小图 w 至少 1');
eq(r.h, 1, 'scaleByPercent 极小图 h 至少 1');

// 百分比会被夹到 1~100
r = C.scaleByPercent(1000, 800, 0);
eq(r.w, 10, 'scaleByPercent 0 → 夹到 1%');
r = C.scaleByPercent(1000, 800, 500);
eq(r.w, 1000, 'scaleByPercent 500 → 夹到 100%');

// ---- 3. targetSize ----
r = C.targetSize(4000, 3000, { percent: 50, maxEdge: 1600 });
eq(r.w, 1600, 'targetSize 先缩 50% 再收 1600');
eq(r.h, 1200, 'targetSize h');
eq(r.scaled, true, 'targetSize scaled');

r = C.targetSize(4000, 3000, { percent: 100, maxEdge: 1600 });
eq(r.w, 1600, 'targetSize 只按最长边');
eq(r.h, 1200, 'targetSize 只按最长边 h');

r = C.targetSize(400, 300, { percent: 100, maxEdge: 1600 });
eq(r.w, 400, 'targetSize 小图不变');
eq(r.scaled, false, 'targetSize 小图 scaled=false');

r = C.targetSize(400, 300, { percent: 25 });
eq(r.w, 100, 'targetSize 只按比例');
eq(r.h, 75, 'targetSize 只按比例 h');

// ---- 4. pixelRatio ----
eq(C.pixelRatio(1000, 1000, 500, 500), 0.25, 'pixelRatio 一半 → 1/4 像素');
check(C.pixelRatio(1000, 1000, 1000, 1000) === 1, 'pixelRatio 同尺寸 = 1');

// ---- 5. fmtBytes ----
eq(C.fmtBytes(0), '0 B', 'fmtBytes 0');
eq(C.fmtBytes(1023), '1023 B', 'fmtBytes 1023');
eq(C.fmtBytes(1024), '1.00 KB', 'fmtBytes 1024');
eq(C.fmtBytes(1536), '1.50 KB', 'fmtBytes 1536');
eq(C.fmtBytes(1048576), '1.00 MB', 'fmtBytes 1MB');
eq(C.fmtBytes(5 * 1048576), '5.00 MB', 'fmtBytes 5MB');
eq(C.fmtBytes(-2048), '-2.00 KB', 'fmtBytes 负数');
eq(C.fmtBytes(null), '—', 'fmtBytes null');
eq(C.fmtBytes(1024 * 1024 * 1024), '1.00 GB', 'fmtBytes 1GB');

// ---- 6. savedPct / pctText ----
eq(C.savedPct(1000, 250), 75, 'savedPct 缩到 1/4 → 省 75%');
eq(C.savedPct(1000, 1000), 0, 'savedPct 不变 → 0');
eq(C.savedPct(1000, 1500), -50, 'savedPct 变大 → -50');
eq(C.savedPct(0, 100), 0, 'savedPct 除以 0 兜底');
eq(C.pctText(75), '−75.0%', 'pctText 省');
eq(C.pctText(-12.345), '+12.3%', 'pctText 大');
eq(C.pctText(0), '0.0%', 'pctText 0');

// ---- 7. estimateBytes ----
const png = C.estimateBytes(1000, 1000, 'image/png', 80);
check(png > 0, 'estimateBytes png 正数');
check(C.estimateBytes(1000, 1000, 'image/png', 20) === png, 'PNG 与质量无关');
const q90 = C.estimateBytes(1000, 1000, 'image/jpeg', 90);
const q50 = C.estimateBytes(1000, 1000, 'image/jpeg', 50);
check(q90 > q50, 'JPEG 质量高体积大');
check(C.estimateBytes(1000, 1000, 'image/webp', 80) < C.estimateBytes(1000, 1000, 'image/jpeg', 80), 'WebP 比 JPEG 小');
check(C.estimateBytes(1, 1, 'image/jpeg', 80) >= 64, 'estimateBytes 有下限 64');

// ---- 8. 输出名 ----
eq(C.baseName('photo.jpeg'), 'photo', 'baseName 去扩展名');
eq(C.baseName('a.b.c.png'), 'a.b.c', 'baseName 只去最后一段');
eq(C.baseName('noext'), 'noext', 'baseName 无扩展名');
eq(C.outName('photo.jpg', 'image/webp', ''), 'photo.webp', 'outName webp');
eq(C.outName('photo.jpg', 'image/jpeg', ''), 'photo.jpg', 'outName jpeg');
eq(C.outName('photo.png', 'image/png', 'x'), 'photo-x.png', 'outName 带 tag');

// ---- 9. summarize ----
let s = C.summarize([
  { before: 1000, after: 400 },
  { before: 2000, after: 500 },
  { error: 'boom' }
]);
eq(s.count, 3, 'summarize count');
eq(s.ok, 2, 'summarize ok');
eq(s.fail, 1, 'summarize fail');
eq(s.before, 3000, 'summarize before');
eq(s.after, 900, 'summarize after');
eq(s.saved, 2100, 'summarize saved');
eq(s.savedPct, 70, 'summarize savedPct');
eq(s.biggest.before, 2000, 'summarize biggest');

s = C.summarize([]);
eq(s.count, 0, 'summarize 空');
eq(s.savedPct, 0, 'summarize 空不除零');

// ---- 10. findQuality（二分找 quality）----
// 模拟：bytes = 10000 * q/100，目标 5000 → 应找到 q≈50
function encoder(bytesAt100) {
  return function (q) {
    return Promise.resolve({ bytes: Math.round(bytesAt100 * q / 100) });
  };
}

const jobs = [];
jobs.push(
  C.findQuality(encoder(10000), 5000, 8).then(function (best) {
    check(best && best.bytes <= 5000, 'findQuality 结果不超过目标');
    check(best.q <= 50, 'findQuality q 不超过 50（越小越好但不能浪费）');
    check(best.q >= 44, 'findQuality q 不会太低');
  })
);

// 目标比最小质量还小 → 返回 null（做不到）
jobs.push(
  C.findQuality(encoder(10000), 100, 6).then(function (best) {
    check(best === null, 'findQuality 目标不可达 → null');
  })
);

// 目标很大 → quality 可以很高
jobs.push(
  C.findQuality(encoder(10000), 20000, 8).then(function (best) {
    check(best && best.bytes <= 20000, 'findQuality 宽松目标');
    check(best.q >= 90, 'findQuality 宽松目标 q 应接近上限');
  })
);

// ---- 11. parseTargetSize ----
eq(C.parseTargetSize('300k'), 300 * 1024, 'parseTargetSize 300k');
eq(C.parseTargetSize('1.5MB'), Math.round(1.5 * 1024 * 1024), 'parseTargetSize 1.5MB');
eq(C.parseTargetSize('800000'), 800000, 'parseTargetSize 纯数字');
eq(C.parseTargetSize('1024b'), 1024, 'parseTargetSize 1024b');
eq(C.parseTargetSize(' 2 m '), 2 * 1024 * 1024, 'parseTargetSize 带空格');
eq(C.parseTargetSize('abc'), null, 'parseTargetSize 垃圾 → null');
eq(C.parseTargetSize(''), null, 'parseTargetSize 空 → null');
eq(C.parseTargetSize('0k'), null, 'parseTargetSize 0 → null');

// ---- 12. isUpscale ----
check(C.isUpscale(100, 100, 200, 200), 'isUpscale 变大');
check(!C.isUpscale(200, 200, 100, 100), 'isUpscale 缩小不算');
check(C.isUpscale(100, 100, 100, 150), 'isUpscale 只高变大也算');
check(!C.isUpscale(100, 100, 100, 100), 'isUpscale 同尺寸不算');

// ---- 13. drawToCanvas 沙箱（假 ctx 记录调用）----
(function () {
  const calls = [];
  const fakeCtx = {
    imageSmoothingEnabled: false,
    imageSmoothingQuality: '',
    drawImage: function () { calls.push(Array.prototype.slice.call(arguments)); }
  };
  const fakeCanvas = { width: 0, height: 0, getContext: function () { return fakeCtx; } };
  const fakeImg = { id: 'IMGSRC' };
  C.drawToCanvas(fakeCanvas, fakeImg, 4000, 3000, 1600, 1200, false);
  check(fakeCanvas.width === 1600 && fakeCanvas.height === 1200, 'drawToCanvas 设置画布尺寸');
  check(fakeCtx.imageSmoothingEnabled === true, 'drawToCanvas 开启平滑');
  eq(calls.length, 1, 'drawToCanvas 只 drawImage 一次（非逐级）');
  eq(calls[0][0], fakeImg, 'drawToCanvas 传的是源图');
  eq(calls[0][7], 1600, 'drawToCanvas 目标宽');
  eq(calls[0][8], 1200, 'drawToCanvas 目标高');
})();

// ---- 14. 编码失败要能被接住 ----
(function () {
  return C.canvasToBlob({ toBlob: function (cb) { cb(null); } }, 'image/webp', 80)
    .then(function () { throw new Error('FAIL canvasToBlob 应该 reject'); })
    .catch(function (e) {
      if (String(e.message).indexOf('FAIL ') === 0) throw e;
      pass++; // 正确 reject
    });
})();

Promise.all(jobs).then(function () {
  console.log('✓ 图片减肥台自测通过：' + pass + ' 项断言');
  process.exit(0);
}).catch(function (e) {
  console.error(e && e.stack || e);
  process.exit(1);
});
