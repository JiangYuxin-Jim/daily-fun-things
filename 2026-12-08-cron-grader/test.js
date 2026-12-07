const { parseCron, describe, nextRuns, lint, compressList } = require('./core.js');

let pass = 0, fail = 0;
function eq(actual, expected, label){
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a === e) { pass++; console.log('  ✓', label); }
  else { fail++; console.log('  ✗', label, '\n    got     :', a, '\n    expected:', e); }
}
function ok(cond, label){ eq(!!cond, true, label); }

console.log('— 1. 基础解析 —');
eq(parseCron('*/5 * * * *').ok, true, '*/5 * * * * 合法');
eq(parseCron('0 9 * * 1-5').ok, true, '工作日 9 点合法');
eq(describe(parseCron('0 9 * * 1-5')), '工作日 09:00', '工作日 9 点描述');
eq(describe(parseCron('30 8 * * *')), '每天 08:30', '每天 8:30 描述');
eq(describe(parseCron('0 0 1 1 *')), '每年 1 月 1 号 00:00', '元旦描述');
eq(describe(parseCron('@hourly')), '每天 每小时第 0 分', '昵称 @hourly');

console.log('— 2. 错误捕获 —');
const e1 = parseCron('61 * * * *');
eq(e1.ok, false, '分钟 61 应报错');
ok(e1.errors.some(t => t.includes('60') || t.includes('超范围')), '错误信息提到超范围');
eq(parseCron('* * *').ok, false, '3 个字段应报错');
eq(parseCron('* * * * * *').ok, false, '6 个字段应报错');
eq(parseCron('0 0 * * 8').ok, false, '星期 8 应报错');
eq(parseCron('5-1 * * * *').ok, false, '范围倒置应报错');
eq(parseCron('*/0 * * * *').ok, false, '步长 0 应报错');
eq(parseCron('@every 5m').ok, false, '未知昵称应报错');

console.log('— 3. 边界与坑 —');
const d7 = parseCron('0 0 * * 7');
ok(d7.fields[4].values.has(0), '星期 7 归一为 0（周日）');
const both = parseCron('0 0 13 * 5');
ok(both.warnings.some(w => w.includes('或')), '日+星期同写有警告');
const never = parseCron('0 0 31 2 *');
ok(never.warnings.some(w => w.includes('永不触发')), '2 月 31 号警告永不触发');
const nick = parseCron('0-30/10 * * * *');
eq([...nick.fields[0].values].sort((a,b)=>a-b), [0,10,20,30], '0-30/10 展开正确');

console.log('— 4. 下次运行时间 —');
const base = new Date(2026, 11, 8, 5, 52, 0); // 2026-12-08 05:52 周二(本地)
const r1 = nextRuns(parseCron('*/5 * * * *'), base, 3);
eq(r1.map(t => `${t.getHours()}:${String(t.getMinutes()).padStart(2,'0')}`), ['5:55','6:00','6:05'], '*/5 之后 3 次');

const r2 = nextRuns(parseCron('0 9 * * 1-5'), base, 2);
eq(r2.map(t => `${t.getMonth()+1}/${t.getDate()} ${t.getHours()}:${t.getMinutes()}`), ['12/8 9:0','12/9 9:0'], '工作日 9 点');

const r3 = nextRuns(parseCron('0 0 1 * *'), base, 1);
eq(`${r3[0].getFullYear()}-${r3[0].getMonth()+1}-${r3[0].getDate()}`, '2027-1-1', '每月 1 号跨年');

const r4 = nextRuns(parseCron('0 0 13 * 5'), base, 3);
eq(r4.length, 3, '日或星期 规则能产出 3 个时刻');

console.log('— 5. 体检 —');
ok(lint(parseCron('* * * * *')).some(x => x.level === 'danger'), '每分钟标记 danger');
ok(lint(parseCron('0 9 * * *')).some(x => x.level === 'ok'), '普通规则无坑');
eq(compressList([1,2,3,5,6]), '1-3,5,6', 'compressList');

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
