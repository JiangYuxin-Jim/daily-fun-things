// 自检：tidy.js 核心逻辑
const T = require('./tidy.js');
let failed = 0;
function eq(name, got, want) {
  const ok = got === want;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) {
    console.log('  got : ' + JSON.stringify(got));
    console.log('  want: ' + JSON.stringify(want));
    failed++;
  }
}

// 1) 对象数组
const a = T.tidy('[{"id":1,"name":"A|B"},{"id":2,"name":"C","extra":true}]');
eq('cols', a.cols.join(','), 'id,name,extra');
eq('rows', a.stats.count, 2);
eq('pipe escaped', a.out.includes('A\\|B'), true);
eq('missing -> empty', a.rows[1].extra === true, true);

// 2) 纯文本里夹着 JSON（fetch Body / 日志）
const b = T.tidy('请求体如下：\n{"user":"张三","tags":["a","b"],"meta":{"x":1}}\n完毕');
eq('fragment count', b.stats.count, 1);
eq('array kept', Array.isArray(b.rows[0].tags), true);
eq('array cell text', b.out.includes('a, b'), true);

// 3) 对象转平面 key
const c = T.tidy('{"1":{"name":"Alice"},"2":{"name":"Bob"}}');
eq('map -> rows', c.stats.count, 2);
eq('_key col', c.cols.join(','), '_key,name');

// 4) null 渲染
const d = T.tidy('[{"v":null}]');
eq('null cell', d.out.split('\n')[2], '| — |');

// 5) csv
const csv = T.toCsv('[{"a":"x,y","b":2}]');
eq('csv quote', csv, 'a,b\n"x,y",2');

// 6) 坏输入不抛异常
const e = T.tidy('{{{');
eq('bad input count', e.stats.count, 0);
eq('bad input warns', e.warnings.length > 0, true);

console.log(failed === 0 ? '\nALL GOOD ✅' : `\n${failed} FAILED ❌`);
process.exit(failed ? 1 : 0);
