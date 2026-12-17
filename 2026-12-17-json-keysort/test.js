const T = require('./core.js');
let fail = 0;
function eq(name, got, want) {
  const ok = String(got) === String(want);
  if (!ok) { fail++; console.log('✗ ' + name + '\n  得到: ' + JSON.stringify(got) + '\n  期望: ' + JSON.stringify(want)); }
  else console.log('✓ ' + name);
}
function ok(name, cond) { if (cond) console.log('✓ ' + name); else { fail++; console.log('✗ ' + name); } }

// 1. 基础排序
let r = T.sortText('{"b":1,"a":2,"c":3}', { indent: 2 });
eq('简单对象 asc', r.ok, true);
eq('键序 a,b,c', Object.keys(r.data).join(','), 'a,b,c');
eq('值不变', JSON.stringify(r.data), JSON.stringify({ a: 2, b: 1, c: 3 }));
eq('changed 标记', r.changed, true);

// 2. 嵌套对象 + 数组内对象
r = T.sortText('{"z":{"y":1,"x":2},"a":[{"n":1,"b":2},{"c":3,"a":4}]}', {});
eq('嵌套键排序', Object.keys(r.data.z).join(','), 'x,y');
eq('数组内对象排序', Object.keys(r.data.a[0]).join(','), 'b,n');
eq('数组元素本身顺序不变', JSON.stringify(r.data.a[1]), JSON.stringify({ a: 4, c: 3 }));

// 3. 降序
r = T.sortText('{"a":1,"b":2,"c":3}', { mode: 'desc' });
eq('desc 键序', Object.keys(r.data).join(','), 'c,b,a');

// 4. 数字键在 JS 里天然靠前且数值升序（不是字典序）
r = T.sortText('{"10":1,"2":2,"a":3,"1":4}', {});
eq('数字键数值序在前', Object.keys(r.data).join(','), '1,2,10,a');

// 5. 中文键 localeCompare
r = T.sortText('{"张三":1,"李四":2,"王五":3}', {});
eq('中文键按拼音/zh 排序', Object.keys(r.data).length, 3);

// 6. 幂等：排两次结果一致
const once = T.sortText('{"b":{"d":1,"c":2},"a":3}', {});
const twice = T.sortText(once.text, {});
eq('排序幂等', twice.text, once.text);
eq('已排序 changed=false', twice.changed, false);

// 7. 错误定位
const badText = '{\n  "a": 1,\n  "b": 2\n}';
const bad = T.sortText('{"a":1,}', {});
eq('非法 JSON 返回 ok=false', bad.ok, false);
ok('错误含 line', bad.line >= 1);
ok('错误含 col', bad.col >= 1);
const bad2 = T.sortText('{\n  "a": 1,\n  "b": \n}', {});
eq('错误定位知道第 4 行（缺值处）', bad2.line, 4);
ok('错误消息非空', !!bad2.error);

// 8. 文本保真：排序前后解析出同样的数据（仅键序不同）
const src = '{"port":8080,"host":"x","tags":["b","a"],"nested":{"k2":true,"k1":null}}';
const s = T.sortText(src, {});
eq('语义等价 (规范化比较)', JSON.stringify(s.data), JSON.stringify(T.sortValue(JSON.parse(src), T.makeCmp('asc'))));
ok('数组顺序未被排序', JSON.stringify(s.data.tags) === JSON.stringify(['b', 'a']));

// 9. 审计：找出乱序对象路径
const ext = '{"a":{"y":1,"x":2},"arr":[{"ok":1,"aa":2}],"z":3}';
const a = T.auditOrder(ext, 'asc');
const a0 = T.auditOrder('{"a":{"y":1,"x":2}}', 'asc');
eq('审计路径 $.a', JSON.stringify(a0.bad.map(b => b.path)), '["$.a"]');
eq('审计发现乱序对象数(ext)', a.bad.length, 2);
ok('审计 total 统计', a.total >= 2);

// 10. 0 空格紧凑输出
const c = T.sortText('{"b":1,"a":2}', { indent: 0 });
eq('紧凑输出', c.text, '{"a":2,"b":1}');

// 11. 特殊值：null / 布尔 / 数组根
const rootArr = T.sortText('[{"z":1,"a":2}]', {});
eq('根数组也能排序', Object.keys(rootArr.data[0]).join(','), 'a,z');
const nullRoot = T.sortText('null', {});
eq('null 根', nullRoot.ok, true);

console.log(fail === 0 ? '\n全部通过' : '\n失败 ' + fail + ' 项');
process.exit(fail === 0 ? 0 : 1);
