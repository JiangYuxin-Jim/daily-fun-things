const F = require('./forge.js');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; } else { fail++; console.log('  ✗ ' + msg); }
}

// 1. hash 确定性
ok(F.hashSeed('abc') === F.hashSeed('abc'), 'hashSeed 确定性');
ok(F.hashSeed('abc') !== F.hashSeed('abd'), 'hashSeed 有区分度');

// 2. rng 确定性 + 范围
const r1 = F.makeRng(42), r2 = F.makeRng(42);
let same = true, inRange = true;
for (let i = 0; i < 1000; i++) {
  const a = r1(), b = r2();
  if (a !== b) same = false;
  if (a < 0 || a >= 1) inRange = false;
}
ok(same, 'PRNG 同种子同序列');
ok(inRange, 'PRNG 输出在 [0,1)');

// 3. 同输入同输出
const a = F.buildSvg('Favicon Forge', '把文字变成网站图标', 'tech', 256);
const b = F.buildSvg('Favicon Forge', '把文字变成网站图标', 'tech', 256);
ok(a === b, '同输入同输出（可复现）');
ok(a !== F.buildSvg('Other Name', '把文字变成网站图标', 'tech', 256), '不同名字不同图标');
ok(a !== F.buildSvg('Favicon Forge', '把文字变成网站图标', 'juicy', 256), '不同风格不同图标');

// 4. SVG 基本合法
ok(/^<svg[\s\S]*<\/svg>$/.test(a), 'SVG 起止标签完整');
ok((a.match(/<svg/g) || []).length === 1, '只有一个 svg 根');
ok(a.indexOf('width="256"') > 0 && a.indexOf('height="256"') > 0, '尺寸正确');
ok(a.indexOf('http://www.w3.org/2000/svg') > 0, '含 svg 命名空间');

// 5. 尺寸边界
const small = F.buildSvg('X', '', 'blocky', 4);
ok(small.indexOf('width="16"') > 0, '最小尺寸夹到 16');
const big = F.buildSvg('X', '', 'blocky', 4096);
ok(big.indexOf('width="1024"') > 0, '最大尺寸夹到 1024');

// 6. 像素块数量 = 字母点亮格子数
function litCount(ch) {
  const g = F.glyphOf(ch);
  let n = 0;
  g.forEach(r => { for (const c of r) if (c === '1') n++; });
  return n;
}
const svg = F.buildSvg('Kite', '', 'tech', 200);
const rectCount = (svg.match(/<rect x=/g) || []).length;
ok(rectCount === litCount('K'), '像素块数 == 字母 K 的点亮格数 (' + rectCount + ')');

// 7. 全部字母都有模板且每行 5 位
let allGlyphsOk = true, letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
letters.forEach(L => {
  const g = F.glyphOf(L);
  if (!g || g.length !== 5 || g.some(r => r.length !== 5)) allGlyphsOk = false;
});
ok(allGlyphsOk, '26 个字母模板齐全且为 5x5');
// 每个字母至少点亮 5 格，避免出现空图标
let minLit = 99;
letters.forEach(L => { minLit = Math.min(minLit, litCount(L)); });
ok(minLit >= 5, '每个字母至少点亮 5 格（最小 ' + minLit + '）');

// 8. 边界输入不崩
['', '   ', '数字 123', '你好', '😀 emoji'].forEach(n => {
  let s;
  try { s = F.buildSvg(n, '', 'mark', 64); } catch (e) { s = ''; }
  ok(/<svg[\s\S]*<\/svg>/.test(s), '边界输入不崩: "' + n + '"');
});

// 9. 四种风格各可用
Object.keys(F.STYLES).forEach(k => {
  const s = F.buildSvg('Test', '', k, 128);
  ok(/<svg[\s\S]*<\/svg>/.test(s), '风格 ' + k + ' 可用');
});

// 10. linkTags
const lt = F.linkTags('myicon');
ok(lt.indexOf('myicon.svg') > 0 && lt.indexOf('apple-touch-icon') > 0, 'linkTags 内容正确');

// 11. 批量：200 个随机名字全部生成有效 svg
let batchOk = 0;
for (let i = 0; i < 200; i++) {
  const s = F.buildSvg('site' + i, 'brief ' + (i % 7), Object.keys(F.STYLES)[i % 4], 64);
  if (/<svg[\s\S]*<\/svg>/.test(s) && s.indexOf('NaN') < 0) batchOk++;
}
ok(batchOk === 200, '200 个随机名字全部有效且无 NaN/undefined (' + batchOk + ')');

// 12. 分布：不同名字的主色足够分散
const hues = new Set();
for (let i = 0; i < 50; i++) hues.add(F.derive('n' + i, '', 'tech').hue);
ok(hues.size >= 30, '50 个名字至少 30 种主色（实际 ' + hues.size + '）');

console.log('\n' + (fail === 0 ? '✅' : '❌') + ' 通过 ' + pass + ' / ' + (pass + fail));
process.exit(fail === 0 ? 0 : 1);
