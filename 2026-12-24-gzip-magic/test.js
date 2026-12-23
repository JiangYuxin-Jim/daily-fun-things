// 自测：拿 Node 自带 zlib 生成的 gzip 数据对拍（不依赖网络）
// 运行: node test.js
'use strict';
const zlib = require('zlib');
const G = require('./core.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✓', name); }
  else { fail++; console.log('  ✗', name, extra === undefined ? '' : extra); }
}
function bufEq(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// 1) 小文本，固定霍夫曼（zlib 不写 FNAME，这里手工插一个 FNAME 段测头部解析）
const text = Buffer.from('hello gzip, 你好世界！'.repeat(20), 'utf8');
const gzCore = zlib.gzipSync(text);
const gz1 = Buffer.concat([
  gzCore.slice(0, 3),
  Buffer.from([gzCore[3] | 0x08]),
  gzCore.slice(4, 10),
  Buffer.from('hello.txt\0', 'latin1'),
  gzCore.slice(10)
]);
const r1 = G.parseAndInflate(gz1);
ok('parse 魔数', r1.header.id1 === 0x1f && r1.header.id2 === 0x8b);
ok('parse flags 解析', r1.flags.indexOf('FNAME') >= 0, r1.flags.join(','));
ok('parse name = 原名', r1.name === 'hello.txt', r1.name);
ok('inflate 输出一致', bufEq(r1.inflate.out, text), r1.inflate.out.length + ' vs ' + text.length);
ok('CRC32 一致', r1.crcOk);
ok('ISIZE 一致', r1.isizeOk);
ok('blocks 非空', r1.inflate.blocks.length >= 1, r1.inflate.blocks.length);

// 2) 大一些的随机+重复，触发 dynamic 块与多次回溯
let big = '';
for (let i = 0; i < 3000; i++) big += 'x' + (i % 37) + ',' + (i * 7 % 113) + ';';
big = big.repeat(3);
const gz2 = zlib.gzipSync(Buffer.from(big, 'utf8'));
const r2 = G.parseAndInflate(gz2);
ok('大文本 inflate 一致', bufEq(r2.inflate.out, Buffer.from(big, 'utf8')), r2.inflate.out.length + ' vs ' + big.length);
ok('大文本用到了回溯', r2.inflate.blocks.some(b => b.matches > 0));
ok('大文本有 dynamic 块或 fixed 块', r2.inflate.blocks.some(b => b.type === 1 || b.type === 2));

// 3) 全零（高度可压缩，大量回溯）
const zeros = Buffer.alloc(50000, 0);
const gz3 = zlib.gzipSync(zeros);
const r3 = G.parseAndInflate(gz3);
ok('全零 50KB 一致', bufEq(r3.inflate.out, zeros) && r3.isizeOk && r3.crcOk, r3.inflate.out.length);

// 4) 空文件（gzip 空输入也要能解析）
const gz4 = zlib.gzipSync(Buffer.alloc(0));
const r4 = G.parseAndInflate(gz4);
ok('空文件输出 0 字节', r4.inflate.out.length === 0 && r4.crcOk);

// 5) 非 gzip 数据要抛错
let threw = false;
try { G.parse(Buffer.from('not a gzip file at all, just text')); } catch (e) { threw = true; }
ok('非 gzip 抛错', threw);

// 6) 尾部损坏被识别（CRC 不匹配）
const gz5 = Buffer.from(gz1);
gz5[gz5.length - 6] ^= 0xff;
let crcBad = false;
try {
  const r5 = G.parseAndInflate(gz5);
  crcBad = !r5.crcOk;
} catch (e) { crcBad = true; }
ok('尾部损坏 -> CRC 报错', crcBad);

// 7) CLI 式：原始文件（无 FNAME）也能解析
const gz6 = zlib.gzipSync(text, { filename: false }).toString('base64');
const gz6b = Buffer.from(gz6, 'base64');
const r6 = G.parseAndInflate(gz6b);
ok('无文件名头也能解析', r6.name === null && bufEq(r6.inflate.out, text));

// 8) blocks 字节数加总 = 输出长度
const sum = r1.inflate.blocks.reduce((a, b) => a + b.bytes, 0);
ok('blocks 字节加总 = 输出长度', sum === r1.inflate.out.length, sum + ' vs ' + r1.inflate.out.length);

console.log('\n' + (fail === 0 ? 'ALL PASS' : 'FAIL') + '  pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
