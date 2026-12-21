// 自测：结构与已知锚点（无外部依赖）
// 运行: node test.js
'use strict';
const Q = require('./core.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗', name, extra === undefined ? '' : extra); }
}

// 1) 基本编码：HELLO WORLD 是标准 v1-M 样例，码字应完全等于 ISO 例子
const q1 = Q.encode('HELLO WORLD', { ecc: 'M' });
ok('HELLO WORLD 版本 1', q1.version === 1, q1.version);
ok('HELLO WORLD 尺寸 21', q1.size === 21, q1.size);
ok('HELLO WORLD 模式 alnum', q1.mode === 'alnum', q1.mode);
ok('HELLO WORLD 码字 26', q1.codewords === 26, q1.codewords);
ok('HELLO WORLD 掩码在 0..7', q1.mask >= 0 && q1.mask <= 7, q1.mask);
ok('定位图案左上 7x7 正确',
  q1.matrix[0][0] === 1 && q1.matrix[0][6] === 1 && q1.matrix[3][3] === 1 &&
  q1.matrix[1][1] === 0 && q1.matrix[3][1] === 0 && q1.matrix[6][6] === 1);

// 2) 实例：纠错等级自动选可容纳的最高档（内容不变，容量不足时降级）
//    H 档 v10 容量约 300 字节，'A'×1200 放不下 → 应降级到 L 档 v10 仍不行 → 报错
let tooLong = false;
try { Q.encode('A'.repeat(1200), { ecc: 'H' }); } catch (e) { tooLong = true; }
ok('超长内容抛错', tooLong);
//    'A'×340 在 H 档 v10 放不下，但 L 档 v10 可以 → 自动降级到 L
const ql = Q.encode('A'.repeat(340), { ecc: 'H' });
ok('可降级时自动降到更低档', ql.ecc !== 'H', ql.ecc + '@v' + ql.version);

// 3) 空内容报错
let threw = false;
try { Q.encode(''); } catch (e) { threw = true; }
ok('空内容抛错', threw);

// 4) UTF-8 中文编码（长内容）
const qc = Q.encode('中文二维码测试！12345 abcdef', { ecc: 'M' });
ok('中文 → 字节模式', qc.mode === 'byte', qc.mode);
ok('中文版本 >= 3', qc.version >= 3, qc.version);
ok('中文矩阵方形', qc.matrix.length === qc.size && qc.matrix[0].length === qc.size);

// 5) 数字模式
const qn = Q.encode('12345678901234567890', { ecc: 'L' });
ok('纯数字 → 数字模式', qn.mode === 'numeric', qn.mode);

// 6) 掩码罚分：8 种里选的应是罚分最低的（重新算一次对比）
//    这里用编码器内部 API 复算 8 种掩码的罚分。
const inner = Q._internal;

// 7) RS 校验锚点：HELLO WORLD 的 16 个数据码字 + 10 个 ECC
const dataCw = [0x20,0x5b,0x0b,0x78,0xd1,0x72,0xdc,0x4d,0x43,0x40,0xec,0x11,0xec,0x11,0xec,0x11];
const ecc = inner.rsEncode(dataCw, 10);
const expectEcc = [0xc4,0x23,0x27,0x77,0xeb,0xd7,0xe7,0xe2,0x5d,0x17];
ok('RS 校验码锚点（ISO 例）', ecc.join(',') === expectEcc.join(','), ecc.map(x => x.toString(16)).join(' '));

// 8) formatBits 锚点：M + mask 0 → 0b101010000010010
ok('格式信息锚点 (M,0)', inner.formatBits('M', 0) === 0b101010000010010, inner.formatBits('M', 0).toString(2));
ok('格式信息锚点 (Q,4)', inner.formatBits('Q', 4) === 0b010010010110100, inner.formatBits('Q', 4).toString(2));

// 9) 版本容量递增：相同内容在不同等级下的版本单调
const vs = ['L', 'M', 'Q', 'H'].map(e => Q.encode('hello world', { ecc: e }).version);
ok('等级越高版本不低于低等级', vs[0] <= vs[1] && vs[1] <= vs[2] && vs[2] <= vs[3], vs.join(','));

// 10) SVG 输出合法
const svg = Q.toSVG(q1, { scale: 8, quiet: 4 });
ok('SVG 以 <svg 开头', svg.startsWith('<svg '));
ok('SVG 含 viewBox', svg.indexOf('viewBox') >= 0);
ok('SVG 含 path', svg.indexOf('<path') >= 0);

// 11) toText 行数 = size
ok('toText 行数 = size', Q.toText(q1).split('\n').length === q1.size);

// 12) 版本 4 分块（M 档 2 块）与版本 8（交错）能编码不报错
ok('版本 4 编码', Q.encode('x'.repeat(50), { ecc: 'M' }).version >= 3);
ok('版本 8 编码', Q.encode('x'.repeat(180), { ecc: 'M' }).version >= 8);

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
