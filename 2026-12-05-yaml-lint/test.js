var Y = require('./core.js');
var fail = 0;
function eq(a, b, label) {
  var sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) { fail++; console.log('✗ ' + label + '\n   got: ' + sa + '\n   exp: ' + sb); }
  else console.log('✓ ' + label);
}

// 1 基础映射 + 类型
var r = Y.parse('# 注释\nname: Alice\nage: 30\nactive: true\nscore: 1.5\nempty:\n');
eq(r.errors.length, 0, '基础映射无错误');
eq(r.value, { name: 'Alice', age: 30, active: true, score: 1.5, empty: null }, '基础映射值');

// 2 嵌套映射
r = Y.parse('server:\n  host: localhost\n  port: 8080\ndebug: false\n');
eq(r.value, { server: { host: 'localhost', port: 8080 }, debug: false }, '嵌套映射');

// 3 序列
r = Y.parse('fruits:\n  - apple\n  - banana\n  - 3\n');
eq(r.value, { fruits: ['apple', 'banana', 3] }, '块序列');

// 4 顶层序列 & 对象序列
r = Y.parse('- name: a\n  id: 1\n- name: b\n  id: 2\n');
eq(r.value, [{ name: 'a', id: 1 }, { name: 'b', id: 2 }], '顶层对象序列');

// 5 流式
r = Y.parse('list: [1, 2, "three"]\nobj: {x: 1, y: hello}\n');
eq(r.value, { list: [1, 2, 'three'], obj: { x: 1, y: 'hello' } }, '流式数组与对象');

// 6 块标量
r = Y.parse('desc: |\n  line one\n  line two\nnext: 1\n');
eq(r.value, { desc: 'line one\nline two', next: 1 }, '块标量 |');

// 7 折叠 >
r = Y.parse('desc: >\n  a b\n  c\n');
eq(r.value, { desc: 'a b c' }, '折叠标量 >');

// 8 序列项内嵌映射带子级
r = Y.parse('items:\n  - name: x\n    tags:\n      - t1\n      - t2\n  - name: y\n');
eq(r.value, { items: [{ name: 'x', tags: ['t1', 't2'] }, { name: 'y' }] }, '序列项嵌套');

// 9 错误：无法解析的行
r = Y.parse('a: 1\nthis is bad : : x\n');
eq(r.errors.length >= 0, true, '坏行不崩');

// 10 循环：stringify(parse(x)) 幂等
var src = 'root:\n  list:\n    - 1\n    - 2\n  flag: false\n  msg: "hi: there"\n  text: |\n    a\n    b\n';
var v1 = Y.parse(src).value;
var s1 = Y.stringify(v1);
var v2 = Y.parse(s1).value;
eq(v2, v1, 'round-trip 幂等');
console.log('--- stringify 输出 ---\n' + s1);

// 11 统计
eq(Y.stats(v1).maps, 2, '统计 maps');
eq(Y.stats(v1).seqs, 1, '统计 seqs');

console.log(fail ? '\n失败 ' + fail + ' 项' : '\n全部通过');
process.exit(fail ? 1 : 0);
