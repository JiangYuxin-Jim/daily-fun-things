// wave-cut 核心算法自测：合成 WAV → 解析 → 波形 → 裁剪 → 校验
const WC = require('./core.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  OK   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}
function eq(name, a, b, eps) {
  const good = (eps === undefined) ? a === b : Math.abs(a - b) <= eps;
  ok(name, good, 'got ' + a + ' want ' + b);
}

// ---- 造一个 16-bit PCM WAV ----
function buildWav(samples, opts) {
  opts = opts || {};
  const sr = opts.sampleRate || 8000;
  const ch = opts.channels || 1;
  const bits = opts.float ? 32 : (opts.bits || 16);
  const bps = bits / 8;
  const frames = samples.length / ch;
  const dataLen = frames * ch * bps;
  const b = new Uint8Array(44 + dataLen);
  function tag(o, s) { for (let i = 0; i < s.length; i++) b[o + i] = s.charCodeAt(i); }
  function w32(o, v) { b[o] = v & 255; b[o+1] = (v>>8)&255; b[o+2] = (v>>16)&255; b[o+3] = (v>>24)&255; }
  function w16(o, v) { b[o] = v & 255; b[o+1] = (v>>8)&255; }
  tag(0, 'RIFF'); w32(4, 36 + dataLen); tag(8, 'WAVE');
  tag(12, 'fmt '); w32(16, 16); w16(20, opts.float ? 3 : 1); w16(22, ch);
  w32(24, sr); w32(28, sr * ch * bps); w16(32, ch * bps); w16(34, bits);
  tag(36, 'data'); w32(40, dataLen);
  let p = 44;
  for (let i = 0; i < samples.length; i++) {
    let v = samples[i];
    if (opts.float) { new Float32Array(b.buffer, b.byteOffset + p, 1)[0] = v; p += 4; }
    else if (bits === 16) { const x = Math.round(v * 32767) & 0xffff; b[p] = x & 255; b[p+1] = (x >> 8) & 255; p += 2; }
    else if (bits === 8) { b[p++] = Math.round(v * 127 + 128); }
  }
  return b;
}

console.log('== 1. 解析 16-bit 单声道 ==');
{
  const sr = 8000, n = 800; // 0.1s
  const s = new Array(n).fill(0).map((_, i) => Math.sin(2 * Math.PI * 440 * i / sr) * 0.5);
  const bytes = buildWav(s, { sampleRate: sr });
  const p = WC.parseWav(bytes);
  ok('parse ok', p.ok, p.error);
  eq('sampleRate', p.format.sampleRate, sr);
  eq('channels', p.format.channels, 1);
  eq('bits', p.format.bitsPerSample, 16);
  eq('frames', p.frames, n);
  eq('duration', p.duration, 0.1, 1e-9);
  eq('kind', p.format.kind, 'pcm');

  // 样本回读
  const v0 = WC.readSample(bytes, p.dataOffset, p.format, 0);
  eq('sample[0] ≈ 0', v0, 0, 0.01);
  const v100 = WC.readSample(bytes, p.dataOffset + 100 * p.format.frameSize, p.format, 0);
  eq('sample[100] ≈ sin(440*100/8000)*0.5', v100, Math.sin(2*Math.PI*440*100/sr)*0.5, 0.01);

  // 峰值
  const pk = WC.peaks(p, 0, 0, p.frames, 40);
  let maxp = 0; for (let i = 0; i < pk.length; i++) if (pk[i] > maxp) maxp = pk[i];
  eq('peak ≈ 0.5', maxp, 0.5, 0.06);

  // RMS
  const r = WC.rms(p, 0, 0, p.frames);
  eq('rms ≈ 0.354', r, 0.3536, 0.03);

  // 裁剪：取 [100, 300) → 200 帧
  const cut = WC.cutWav(p, [{ from: 100, to: 300 }]);
  const p2 = WC.parseWav(cut);
  ok('cut parse ok', p2.ok, p2.error);
  eq('cut frames', p2.frames, 200);
  eq('cut sampleRate preserved', p2.format.sampleRate, sr);
  eq('cut bits', p2.format.bitsPerSample, 16);
  eq('cut first sample matches [100]', WC.readSample(cut, p2.dataOffset, p2.format, 0), v100, 0.001);

  // 拼接两段：[0,100) + [400,500) → 200 帧
  const cut2 = WC.cutWav(p, [{ from: 0, to: 100 }, { from: 400, to: 500 }]);
  const p3 = WC.parseWav(cut2);
  eq('concat frames', p3.frames, 200);
  eq('concat [0] equals original [0]', WC.readSample(cut2, p3.dataOffset, p3.format, 0), v0, 0.001);
  const orig400 = WC.readSample(bytes, p.dataOffset + 400 * p.format.frameSize, p.format, 0);
  eq('concat [100] equals original [400]',
     WC.readSample(cut2, p3.dataOffset + 100 * p3.format.frameSize, p3.format, 0), orig400, 0.001);
}

console.log('== 2. 立体声 / 8-bit / float32 ==');
{
  // 立体声 16-bit：左 0.5，右 -0.25
  const ch = 2, n = 50, sr = 16000;
  const s = [];
  for (let i = 0; i < n; i++) { s.push(0.5); s.push(-0.25); }
  const bytes = buildWav(s, { sampleRate: sr, channels: ch });
  const p = WC.parseWav(bytes);
  ok('stereo parse ok', p.ok, p.error);
  eq('stereo channels', p.format.channels, 2);
  eq('stereo frames', p.frames, n);
  eq('left ch', WC.readSample(bytes, p.dataOffset, p.format, 0), 0.5, 0.01);
  eq('right ch', WC.readSample(bytes, p.dataOffset, p.format, 1), -0.25, 0.01);

  const cut = WC.cutWav(p, [{ from: 10, to: 30 }]);
  const p2 = WC.parseWav(cut);
  eq('stereo cut frames', p2.frames, 20);
  eq('stereo cut channels', p2.format.channels, 2);
  eq('stereo cut left', WC.readSample(cut, p2.dataOffset, p2.format, 0), 0.5, 0.01);
  eq('stereo cut right', WC.readSample(cut, p2.dataOffset, p2.format, 1), -0.25, 0.01);

  // 8-bit
  const b8 = buildWav([0.5, -0.5, 0.25], { sampleRate: 8000, bits: 8 });
  const p8 = WC.parseWav(b8);
  ok('8-bit parse ok', p8.ok, p8.error);
  eq('8-bit bits', p8.format.bitsPerSample, 8);
  eq('8-bit [0]', WC.readSample(b8, p8.dataOffset, p8.format, 0), 0.5, 0.02);
  eq('8-bit [1]', WC.readSample(b8, p8.dataOffset + p8.format.frameSize, p8.format, 0), -0.5, 0.02);

  // float32
  const bf = buildWav([0.75, -0.35], { sampleRate: 8000, float: true });
  const pf = WC.parseWav(bf);
  ok('float parse ok', pf.ok, pf.error);
  eq('float kind', pf.format.kind, 'float');
  eq('float [0]', WC.readSample(bf, pf.dataOffset, pf.format, 0), 0.75, 0.001);
  eq('float [1]', WC.readSample(bf, pf.dataOffset + pf.format.frameSize, pf.format, 0), -0.35, 0.001);
  const cutf = WC.cutWav(pf, [{ from: 0, to: 1 }]);
  const pf2 = WC.parseWav(cutf);
  ok('float cut ok', pf2.ok, pf2.error);
  eq('float cut [0]', WC.readSample(cutf, pf2.dataOffset, pf2.format, 0), 0.75, 0.001);
}

console.log('== 3. 坏文件与体检 ==');
{
  ok('not a wav', WC.parseWav(new Uint8Array(100)).ok === false);
  const p = WC.parseWav(buildWav(new Array(10).fill(0), { sampleRate: 8000 }));
  const issues = WC.auditSegments([{ from: 0, to: 100 }, { from: 50, to: 70 }, { from: 200, to: 200 }]);
  ok('detect overlap', issues.some(i => /重叠/.test(i.msg)));
  ok('detect zero-length', issues.some(i => /长度/.test(i.msg)));
  eq('totalDuration', WC.totalDuration([{ from: 0, to: 100 }, { from: 0, to: 50 }], 8000), 150 / 8000, 1e-9);
  eq('fmtTime 90.5', WC.fmtTime(90.5), '01:30.500');
}

console.log('');
console.log('passed=' + pass + ' failed=' + fail);
process.exit(fail ? 1 : 0);
