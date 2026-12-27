// wave-cut · 纯 JS WAV 解析 / 裁剪 / 拼接
// 支持 PCM 8/16/24/32-bit 与 IEEE float 32-bit，单声道/多声道
// 无依赖，可在 Node 与浏览器中运行

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WaveCut = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function str(b, o, n) { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(b[o + i]); return s; }

  // 解析 WAV 文件头。返回 { ok, error?, format, ... }
  function parseWav(buf) {
    const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (b.length < 44) return { ok: false, error: '文件太小（不足 44 字节），不是完整 WAV' };
    if (str(b, 0, 4) !== 'RIFF' || str(b, 8, 4) !== 'WAVE')
      return { ok: false, error: '缺少 RIFF/WAVE 魔数，不是 WAV 文件' };

    let pos = 12, fmt = null, dataOff = -1, dataLen = 0;
    const chunks = [];
    while (pos + 8 <= b.length) {
      const id = str(b, pos, 4);
      const size = u32(b, pos + 4);
      const body = pos + 8;
      chunks.push({ id, size, off: body });
      if (id === 'fmt ' && body + 16 <= b.length) {
        fmt = {
          audioFormat: u16(b, body),
          channels: u16(b, body + 2),
          sampleRate: u32(b, body + 4),
          byteRate: u32(b, body + 8),
          blockAlign: u16(b, body + 12),
          bitsPerSample: u16(b, body + 14),
        };
        if (size >= 18 && body + 18 <= b.length) {
          fmt.extraSize = u16(b, body + 16);
          if (fmt.extraSize >= 22 && body + 26 <= b.length) fmt.subFormat = u16(b, body + 24);
        }
      } else if (id === 'data') {
        dataOff = body;
        dataLen = Math.min(size, b.length - body);
        // 有些文件 data size 写 0 或写错，按剩余长度兜底
        if (dataLen === 0) dataLen = Math.max(0, b.length - body);
      }
      let next = body + size + (size & 1); // 块按偶数字节对齐
      if (next <= pos) break;
      pos = next;
    }

    if (!fmt) return { ok: false, error: '没有 fmt 块' };
    if (dataOff < 0) return { ok: false, error: '没有 data 块' };
    if (fmt.channels < 1 || fmt.channels > 8) return { ok: false, error: '声道数不支持: ' + fmt.channels };

    const isFloatFmt = fmt.audioFormat === 3 || fmt.audioFormat === 0xFFFE;
    let kind;
    if (fmt.audioFormat === 1) kind = 'pcm';
    else if (isFloatFmt) kind = 'float';
    else if (fmt.audioFormat === 6) kind = 'alaw';   // 不支持
    else if (fmt.audioFormat === 7) kind = 'mulaw';  // 不支持
    else kind = 'unknown';

    if (kind !== 'pcm' && kind !== 'float')
      return { ok: false, error: '不支持的编码格式（audioFormat=' + fmt.audioFormat + '），只支持 PCM / float' };

    if (kind === 'pcm' && [8, 16, 24, 32].indexOf(fmt.bitsPerSample) < 0)
      return { ok: false, error: 'PCM 位深不支持: ' + fmt.bitsPerSample + ' bit' };
    if (kind === 'float' && fmt.bitsPerSample !== 32)
      return { ok: false, error: 'float 只支持 32 bit，实际 ' + fmt.bitsPerSample };

    const bytesPerSample = fmt.bitsPerSample / 8;
    const frameSize = fmt.channels * bytesPerSample;
    if (frameSize <= 0) return { ok: false, error: 'blockAlign 异常' };
    const frames = Math.floor(dataLen / frameSize);

    return {
      ok: true,
      format: {
        audioFormat: fmt.audioFormat, channels: fmt.channels, sampleRate: fmt.sampleRate,
        bitsPerSample: fmt.bitsPerSample, blockAlign: fmt.blockAlign, byteRate: fmt.byteRate,
        kind, isFloat: kind === 'float', bytesPerSample, frameSize,
      },
      dataOffset: dataOff,
      dataLength: dataLen,
      frames,
      duration: frames / fmt.sampleRate,
      chunks,
      bytes: b,
    };
  }

  // 读一帧里的某个声道样本 → 归一化到 [-1, 1]
  function readSample(bytes, off, fmt, ch) {
    const w = fmt.bytesPerSample;
    const p = off + ch * w;
    if (fmt.isFloat) {
      const v = new Float32Array(bytes.buffer, bytes.byteOffset + p, 1)[0];
      return isNaN(v) ? 0 : v;
    }
    if (fmt.bitsPerSample === 8) return (bytes[p] - 128) / 128;
    if (fmt.bitsPerSample === 16) {
      const v = bytes[p] | (bytes[p + 1] << 8);
      return (v & 0x8000 ? v - 0x10000 : v) / 32768;
    }
    if (fmt.bitsPerSample === 24) {
      const v = bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16);
      return (v & 0x800000 ? v - 0x1000000 : v) / 8388608;
    }
    // 32-bit int
    const v = (bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16) | (bytes[p + 3] << 24)) | 0;
    return v / 2147483648;
  }

  // 把归一化样本 [-1,1] 写成 PCM 字节
  function writeSample(out, off, fmt, value) {
    let v = value;
    if (v > 1) v = 1; else if (v < -1) v = -1;
    const w = fmt.bytesPerSample;
    if (fmt.isFloat) { out[off] = 0; out[off+1]=0; out[off+2]=0; out[off+3]=0;
      new Float32Array(out.buffer, out.byteOffset + off, 1)[0] = v; return; }
    if (fmt.bitsPerSample === 8) { out[off] = Math.round(v * 127 + 128); return; }
    if (fmt.bitsPerSample === 16) { const i = Math.round(v * 32767) & 0xffff; out[off] = i & 255; out[off+1] = (i >> 8) & 255; return; }
    if (fmt.bitsPerSample === 24) { let i = Math.round(v * 8388607); if (i < 0) i += 0x1000000; out[off] = i & 255; out[off+1] = (i>>8)&255; out[off+2] = (i>>16)&255; return; }
    let i = Math.round(v * 2147483647); out[off]=i&255; out[off+1]=(i>>8)&255; out[off+2]=(i>>16)&255; out[off+3]=(i>>24)&255;
  }

  // 取某声道在 [from, to) 帧区间的峰值（用于画波形），每 bin 一个值
  function peaks(parsed, ch, from, to, bins) {
    const { bytes, format, dataOffset, frames } = parsed;
    const start = Math.max(0, Math.min(frames, from | 0));
    const end = Math.max(start, Math.min(frames, to | 0));
    const out = new Float32Array(bins);
    if (end <= start || bins <= 0) return out;
    const span = end - start;
    // 大文件时按步长采样而非逐帧，避免卡顿
    const step = Math.max(1, Math.floor(span / (bins * 8)));
    for (let i = 0; i < bins; i++) {
      const a = start + Math.floor(i * span / bins);
      const bIdx = start + Math.floor((i + 1) * span / bins);
      let peak = 0;
      for (let f = a; f < Math.min(bIdx, end); f += step) {
        const v = Math.abs(readSample(bytes, dataOffset + f * format.frameSize, format, ch));
        if (v > peak) peak = v;
      }
      out[i] = peak;
    }
    return out;
  }

  // 计算整段的 RMS（用于音量/响度提示）
  function rms(parsed, ch, from, to) {
    const { bytes, format, dataOffset, frames } = parsed;
    const start = Math.max(0, Math.min(frames, from | 0));
    const end = Math.max(start, Math.min(frames, to | 0));
    if (end <= start) return 0;
    let acc = 0, n = 0;
    const step = Math.max(1, Math.floor((end - start) / 20000));
    for (let f = start; f < end; f += step) {
      const v = readSample(bytes, dataOffset + f * format.frameSize, format, ch);
      acc += v * v; n++;
    }
    return n ? Math.sqrt(acc / n) : 0;
  }

  // 裁剪：返回新的 WAV 字节（按片段列表拼接）
  // segments: [{ from, to }]（单位：帧）
  function cutWav(parsed, segments, opts) {
    opts = opts || {};
    const { bytes, format, dataOffset, frames } = parsed;
    const segs = (segments || []).map(s => {
      const from = Math.max(0, Math.min(frames, Math.floor(s.from)));
      const to = Math.max(from, Math.min(frames, Math.floor(s.to)));
      return { from, to };
    }).filter(s => s.to > s.from);
    if (!segs.length) return new Uint8Array(0);

    const totalFrames = segs.reduce((a, s) => a + (s.to - s.from), 0);
    const outSampleBytes = totalFrames * format.frameSize;
    // 头部固定 44 字节（标准 PCM 布局）
    const out = new Uint8Array(44 + outSampleBytes);
    // 标准 44 字节头
    const tag = function (o, s) { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
    tag(0, 'RIFF');
    writeU32(out, 36 + outSampleBytes, 4);
    tag(8, 'WAVE');
    tag(12, 'fmt ');
    writeU32(out, 16, 16);
    writeU16(out, format.isFloat ? 3 : 1, 20);
    writeU16(out, format.channels, 22);
    writeU32(out, format.sampleRate, 24);
    writeU32(out, format.sampleRate * format.frameSize, 28); // byteRate
    writeU16(out, format.frameSize, 32);
    writeU16(out, format.bitsPerSample, 34);
    tag(36, 'data');
    writeU32(out, outSampleBytes, 40);
    let w = 44;
    for (const s of segs) {
      const len = (s.to - s.from) * format.frameSize;
      out.set(bytes.subarray(dataOffset + s.from * format.frameSize, dataOffset + s.from * format.frameSize + len), w);
      w += len;
    }
    return out;
  }

  function writeU16(arr, v, o) { arr[o] = v & 255; arr[o + 1] = (v >> 8) & 255; }
  function writeU32(arr, v, o) { arr[o] = v >>> 0 & 255; arr[o + 1] = (v >>> 8) & 255; arr[o + 2] = (v >>> 16) & 255; arr[o + 3] = (v >>> 24) & 255; }

  // 时间 <-> 帧
  function secToFrame(sec, sampleRate) { return Math.round(sec * sampleRate); }
  function frameToSec(frame, sampleRate) { return frame / sampleRate; }

  // 时间码 mm:ss.mmm
  function fmtTime(sec) {
    if (!isFinite(sec)) return '--:--';
    const neg = sec < 0; sec = Math.abs(sec);
    const m = Math.floor(sec / 60), s = Math.floor(sec % 60), ms = Math.round((sec % 1) * 1000);
    return (neg ? '-' : '') + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '.' + String(ms).padStart(3, '0');
  }

  // 用现有片段列表算总时长
  function totalDuration(segments, sampleRate) {
    return segments.reduce((a, s) => a + Math.max(0, s.to - s.from), 0) / sampleRate;
  }

  // 检查片段是否重叠/相邻，供 UI 提示
  function auditSegments(segments) {
    const issues = [];
    const sorted = segments.map((s, i) => ({ i, from: s.from, to: s.to })).sort((a, b) => a.from - b.from);
    for (let k = 0; k < sorted.length; k++) {
      const s = sorted[k];
      if (s.to <= s.from) issues.push({ i: s.i, level: 'warn', msg: '片段长度 ≤ 0，导出时会被忽略' });
      const prev = sorted[k - 1];
      if (prev && s.from < prev.to) issues.push({ i: s.i, level: 'warn', msg: '与第 ' + (prev.i + 1) + ' 段重叠' });
      else if (prev && s.from === prev.to) issues.push({ i: s.i, level: 'info', msg: '与第 ' + (prev.i + 1) + ' 段相邻，可合并' });
    }
    return issues;
  }

  return {
    parseWav, readSample, writeSample, peaks, rms, cutWav,
    secToFrame, frameToSec, fmtTime, totalDuration, auditSegments,
    writeU16, writeU32,
  };
});
