/* 图片减肥台 · 纯函数层（不碰 DOM / Canvas，可在 node 里直接跑）
 *
 * 负责：
 *   1. 尺寸推算 —— 等比缩放、四舍五入、按上限兜底
 *   2. 字节格式化 / 体积预估
 *   3. 画布 bitmap 缩放（需要 canvas 时由调用方注入，便于 node 测）
 *   4. JPEG/WebP 的 EXIF 方向：这里只给出「画布宽高要不要交换」的判断
 *   5. 一批图片的总体积账本（原体积 vs 新体积 vs 省了多少）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImgShrink = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 1. 尺寸 ----------

  /** 等比缩到最长边 <= maxEdge（maxEdge <= 0 表示不限制） */
  function fitLongEdge(w, h, maxEdge) {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    if (!maxEdge || maxEdge <= 0) return { w: w, h: h, scaled: false };
    const long = Math.max(w, h);
    if (long <= maxEdge) return { w: w, h: h, scaled: false };
    const k = maxEdge / long;
    return {
      w: Math.max(1, Math.round(w * k)),
      h: Math.max(1, Math.round(h * k)),
      scaled: true
    };
  }

  /** 按百分比缩放（pct 是 1~100 的「保留比例」，比如 50 = 缩到一半） */
  function scaleByPercent(w, h, pct) {
    const k = Math.max(1, Math.min(100, pct)) / 100;
    return {
      w: Math.max(1, Math.round(w * k)),
      h: Math.max(1, Math.round(h * k)),
      scaled: k !== 1
    };
  }

  /**
   * 综合计算目标尺寸：先按百分比，再按最长边上限二次收口。
   * opts: { percent, maxEdge } 任一可省。
   */
  function targetSize(w, h, opts) {
    opts = opts || {};
    let cur = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
    let changed = false;
    if (opts.percent && opts.percent < 100) {
      cur = scaleByPercent(cur.w, cur.h, opts.percent);
      changed = cur.scaled;
    }
    if (opts.maxEdge && opts.maxEdge > 0) {
      const next = fitLongEdge(cur.w, cur.h, opts.maxEdge);
      if (next.scaled) { cur = { w: next.w, h: next.h }; changed = true; }
    }
    return { w: cur.w, h: cur.h, scaled: changed };
  }

  /** 体积缩放比（像素数之比），用于在「不实际编码」时粗估 */
  function pixelRatio(w, h, tw, th) {
    const a = Math.max(1, w * h);
    return Math.max(1, tw * th) / a;
  }

  // ---------- 2. 字节 ----------

  function fmtBytes(n) {
    if (n === null || n === undefined || isNaN(n)) return '—';
    if (n < 0) return '-' + fmtBytes(-n);
    if (n < 1024) return n + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n / 1024, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[i];
  }

  /** 省下的百分比（正数 = 省了，负数 = 变大了） */
  function savedPct(before, after) {
    if (!before || before <= 0) return 0;
    return (before - after) / before * 100;
  }

  function pctText(p) {
    const s = (p > 0 ? '−' : p < 0 ? '+' : '') + Math.abs(p).toFixed(1) + '%';
    return s;
  }

  /**
   * 粗估压缩后体积（没有真实编码时的备选）。
   * 不同格式的「每像素字节数」经验值，仅用于给用户一个数量级预期。
   */
  function estimateBytes(w, h, mime, quality) {
    const q = Math.max(0.05, Math.min(1, (quality == null ? 80 : quality) / 100));
    let bpp;
    if (mime === 'image/png') bpp = 2.2;               // PNG 无损，跟质量无关
    else if (mime === 'image/webp') bpp = 0.32 * Math.pow(q, 1.9);
    else bpp = 0.42 * Math.pow(q, 2.1);                // jpeg
    return Math.max(64, Math.round(w * h * bpp));
  }

  // ---------- 3. 画布缩放 ----------

  /**
   * 在给定 canvas/ctx 上把 src（Image / ImageBitmap）缩到 tw×th 并导出 blob。
   * 返回 Promise<Blob>。stepwise=true 时按 2 倍逐级缩小，避免大比例缩放的锯齿。
   */
  function drawToCanvas(canvas, src, sw, sh, tw, th, stepwise) {
    if (!canvas) throw new Error('drawToCanvas: 需要 canvas');
    const ctx = canvas.getContext ? canvas.getContext('2d') : null;
    if (!ctx) throw new Error('drawToCanvas: 拿不到 2d context');
    canvas.width = tw;
    canvas.height = th;
    ctx.imageSmoothingEnabled = true;
    if (ctx.imageSmoothingQuality) ctx.imageSmoothingQuality = 'high';

    if (stepwise) {
      // 建一张临时画布逐级折半，最后再落到目标尺寸
      let cw = sw, ch = sh, cur = src;
      let tmp = (typeof document !== 'undefined') ? document.createElement('canvas') : null;
      if (tmp) {
        while (cw / 2 >= tw && ch / 2 >= th) {
          const nw = Math.max(tw, Math.round(cw / 2));
          const nh = Math.max(th, Math.round(ch / 2));
          tmp.width = nw; tmp.height = nh;
          const tctx = tmp.getContext('2d');
          tctx.imageSmoothingEnabled = true;
          if (tctx.imageSmoothingQuality) tctx.imageSmoothingQuality = 'high';
          tctx.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
          cur = tmp;
          cw = nw; ch = nh;
        }
      }
      ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, tw, th);
    } else {
      ctx.drawImage(src, 0, 0, sw, sh, 0, 0, tw, th);
    }
    return canvas;
  }

  /** 把 canvas 转成 blob（Promise） */
  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      if (!canvas || !canvas.toBlob) return reject(new Error('canvas.toBlob 不可用'));
      canvas.toBlob(function (b) {
        if (b) resolve(b); else reject(new Error('编码失败，可能是该浏览器不支持 ' + mime));
      }, mime, mime === 'image/png' ? undefined : quality / 100);
    });
  }

  /**
   * 完整的一次压缩。参数：
   *   { canvas, img, sw, sh, target, mime, quality, stepwise }
   * 返回 Promise<{ blob, w, h, mime, bytes }>。
   */
  function compressOnce(job) {
    const t = job.target;
    drawToCanvas(job.canvas, job.img, job.sw, job.sh, t.w, t.h, job.stepwise);
    return canvasToBlob(job.canvas, job.mime, job.quality).then(function (blob) {
      return { blob: blob, w: t.w, h: t.h, mime: job.mime, bytes: blob.size };
    });
  }

  // ---------- 4. 文件名与批量 ----------

  function baseName(name) {
    return String(name || 'image').replace(/\.[^.]+$/, '');
  }

  function extFor(mime) {
    if (mime === 'image/png') return '.png';
    if (mime === 'image/webp') return '.webp';
    return '.jpg';
  }

  function outName(name, mime, tag) {
    return baseName(name) + (tag ? '-' + tag : '') + extFor(mime);
  }

  /** 一批结果的账本（含失败项） */
  function summarize(items) {
    let before = 0, after = 0, ok = 0, fail = 0, biggest = null;
    items.forEach(function (it) {
      if (!it || it.error) { fail++; return; }
      ok++;
      before += it.before || 0;
      after += it.after || 0;
      if (!biggest || (it.before - it.after) > (biggest.before - biggest.after)) biggest = it;
    });
    return {
      count: items.length, ok: ok, fail: fail,
      before: before, after: after, saved: before - after,
      savedPct: savedPct(before, after),
      biggest: biggest
    };
  }

  // ---------- 5. 质量搜索 ----------

  /**
   * 「目标体积」模式：二分找最高的 quality，使编码结果 <= targetBytes。
   * encode(q) 需返回 Promise<{bytes}>，最多来回 maxSteps 次（默认 6）。
   */
  function findQuality(encode, targetBytes, maxSteps) {
    const steps = maxSteps || 6;
    let lo = 5, hi = 95, best = null, tried = 0;
    function round(q) {
      tried++;
      return encode(q).then(function (r) {
        if (r.bytes <= targetBytes) { best = { q: q, bytes: r.bytes }; return tryNext(true); }
        return tryNext(false);
      });
    }
    function tryNext(wasOk) {
      if (tried >= steps) return Promise.resolve(best);
      if (wasOk) lo = Math.min(hi, lo + Math.max(2, Math.round((hi - lo) / 2)));
      else hi = Math.max(lo, hi - Math.max(2, Math.round((hi - lo) / 2)));
      if (hi <= lo) return Promise.resolve(best);
      return round(Math.round((lo + hi) / 2));
    }
    return round(50);
  }

  // ---------- 6. 杂项 ----------

  /** 分辨率是否反而变大了（常见于「上传小图」） */
  function isUpscale(sw, sh, tw, th) { return tw > sw || th > sh; }

  /** 输入校验：体积目标字符串 "300k" / "1.5MB" / "800000" → 字节数，返回 null 表示无效 */
  function parseTargetSize(text) {
    if (text == null) return null;
    const s = String(text).trim().toLowerCase();
    if (!s) return null;
    const m = s.match(/^(\d+(?:\.\d+)?)\s*(b|k|kb|m|mb)?$/);
    if (!m) return null;
    const v = parseFloat(m[1]);
    if (!isFinite(v) || v <= 0) return null;
    const unit = m[2] || 'b';
    const mul = unit === 'b' ? 1 : (unit === 'k' || unit === 'kb') ? 1024 : 1024 * 1024;
    return Math.round(v * mul);
  }

  return {
    fitLongEdge: fitLongEdge,
    scaleByPercent: scaleByPercent,
    targetSize: targetSize,
    pixelRatio: pixelRatio,
    fmtBytes: fmtBytes,
    savedPct: savedPct,
    pctText: pctText,
    estimateBytes: estimateBytes,
    drawToCanvas: drawToCanvas,
    canvasToBlob: canvasToBlob,
    compressOnce: compressOnce,
    baseName: baseName,
    extFor: extFor,
    outName: outName,
    summarize: summarize,
    findQuality: findQuality,
    isUpscale: isUpscale,
    parseTargetSize: parseTargetSize
  };
});
