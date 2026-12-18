const T = require('./core.js');
let fail = 0;
function eq(name, got, want) {
  const ok = String(got) === String(want);
  if (!ok) { fail++; console.log('✗ ' + name + '\n  得到: ' + JSON.stringify(got) + '\n  期望: ' + JSON.stringify(want)); }
  else console.log('✓ ' + name);
}
function ok(name, cond, extra) { if (cond) console.log('✓ ' + name); else { fail++; console.log('✗ ' + name + (extra ? '  ' + extra : '')); } }
function D(s) { const [d, t] = s.split(' '); const [y, mo, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, mo - 1, dd, h, mi, 0, 0); }

// 1. 基础 5 段
let r = T.nextN(D('2026-12-19 06:00'), '*/15 * * * *', 4);
eq('*/15 起始', r.map(T.fmt).join(' | '), '2026-12-19 06:00 | 2026-12-19 06:15 | 2026-12-19 06:30 | 2026-12-19 06:45');

// 2. 每天 3 点
r = T.nextN(D('2026-12-19 06:00'), '0 3 * * *', 2);
eq('每天 3 点（跨天）', r.map(T.fmt).join(' | '), '2026-12-20 03:00 | 2026-12-21 03:00');

// 3. 工作日 9:30
r = T.nextN(D('2026-12-19 06:00'), '30 9 * * 1-5', 3);
eq('工作日 9:30 (周六起)', r.map(T.fmt).join(' | '), '2026-12-21 09:30 | 2026-12-22 09:30 | 2026-12-23 09:30');

// 4. 周几解析：7=周日、SUN
r = T.nextN(D('2026-12-19 06:00'), '0 8 * * 7', 2);
eq('周 7 当周日', r.map(T.fmt).join(' | '), '2026-12-20 08:00 | 2026-12-27 08:00');
r = T.nextN(D('2026-12-19 06:00'), '0 8 * * SUN', 1);
eq('SUN', r.map(T.fmt).join(', '), '2026-12-20 08:00');

// 5. 日/周 OR 语义
r = T.nextN(D('2026-12-01 00:00'), '0 0 15 * 1', 4);
ok('日或周 = OR：14 天内命中数 > 4 的预期', r.some(d => d.getDate() === 15) && r.some(d => d.getDay() === 1), r.map(T.fmt).join(','));

// 6. 步进区间 + 命名月份
r = T.nextN(D('2026-01-01 00:00'), '0 0 1 */3 *', 3);
eq('季度步进', r.map(T.fmt).join(' | '), '2026-01-01 00:00 | 2026-04-01 00:00 | 2026-07-01 00:00');

// 7. 别名
r = T.nextN(D('2026-12-19 06:00'), '@daily', 1);
eq('@daily', r.map(T.fmt).join(', '), '2026-12-20 00:00');
r = T.nextN(D('2026-12-19 06:00'), '@hourly', 1);
eq('@hourly', r.map(T.fmt).join(', '), '2026-12-19 06:00');

// 8. 月末/闰年
r = T.nextN(D('2026-02-01 00:00'), '0 0 29 2 *', 2);
eq('2 月 29 日 → 2028（闰年）', r[0].getFullYear(), 2028);
ok('是闰年 2-29', r[0].getMonth() === 1 && r[0].getDate() === 29);

// 9. 6 段（含秒）也能解析并且返回同一分钟
let p6 = T.parse('0 30 6 * * *');
eq('6 段解析', p6.withSeconds, true);
eq('6 段 next', T.fmt(T.next(D('2026-12-19 06:00'), p6)), '2026-12-19 06:30');

// 10. 报错
function throws(name, expr) {
  let msg = '';
  try { T.parse(expr); } catch (e) { msg = e.message; }
  ok('报错: ' + name, msg.length > 0, msg);
  return msg;
}
throws('范围超界', '0 25 * * *');
throws('段数不对', '* * * *');
throws('步进为 0', '*/0 * * * *');
throws('倒置范围', '0 0 * * 5-2'.replace('5-2', '0-0').replace('0-0', '3-1') /* 周 3-1 */);
throws('未知别名', '@every5m');

// 11. 人话
eq('humanize cron', T.humanize('*/15 9-17 * * 1-5'), '每周一、二、三、四、五 9-17 点的第 0,15,30,45 分');
eq('humanize 每日', T.humanize('0 3 * * *'), '每天 03:00');
eq('humanize 每分钟', T.humanize('* * * * *'), '每天 每分钟');

// 12. 体检
let l = T.lint('0 0 31 2 *');
ok('体检：2 月 31 日永远不会触发', l.issues.some(i => i.level === 'red' && i.title.indexOf('永远不会触发') >= 0));
l = T.lint('0 0 15 * 3');
ok('体检：日+周 OR 提醒', l.issues.some(i => i.title.indexOf('OR') >= 0));
l = T.lint('0 0 31 * *');
ok('体检：31 号（2 月会跳过）', l.issues.some(i => i.title.indexOf('永远不会触发') >= 0));
l = T.lint('0 0 30,31 * *');
ok('体检：30/31 → 约一半月份跳过', l.issues.some(i => i.title.indexOf('静默跳过') >= 0), JSON.stringify(l.issues.map(i => i.title)));
eq('体检致命报错', T.lint('0 0 * *').fatal.length > 0, true);
eq('体检正常无红', T.lint('0 3 * * *').issues.filter(i => i.level === 'red').length, 0);

// 13. 大规模重放校验：nextN 结果全部满足匹配规则且严格递增
for (const ex of ['*/7 * * * *', '5,35 8-20 * * 1-5', '0 0 1 1,4,7,10 *', '23 5 13 * 5']) {
  const arr = T.nextN(D('2026-12-19 06:00'), ex, 30);
  const p = T.parse(ex);
  let good = arr.length === 30;
  for (let i = 0; i < arr.length; i++) {
    if (!T.timeMatches(p, arr[i]) || !T.isCronDay(p, arr[i])) good = false;
    if (i > 0 && arr[i].getTime() <= arr[i - 1].getTime()) good = false;
  }
  ok('重放校验 ' + ex, good);
}

console.log(fail ? '\nFAIL: ' + fail + ' 项' : '\nALL PASS');
process.exit(fail ? 1 : 0);
