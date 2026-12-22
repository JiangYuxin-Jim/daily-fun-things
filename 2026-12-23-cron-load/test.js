const T = require('./core.js');
let fail = 0;
function eq(name, got, want) {
  const ok = String(got) === String(want);
  if (!ok) { fail++; console.log('✗ ' + name + '\n  得到: ' + JSON.stringify(got) + '\n  期望: ' + JSON.stringify(want)); }
  else console.log('✓ ' + name);
}
function ok(name, cond, extra) { if (cond) console.log('✓ ' + name); else { fail++; console.log('✗ ' + name + (extra ? '  ' + extra : '')); } }
function D(s) { const [d, t] = s.split(' '); const [y, mo, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, mo - 1, dd, h, mi, 0, 0); }
function pad(n) { return n < 10 ? '0' + n : '' + n; }
// 窗口从 D 当天零点起；只断言跨月确实落到 1 号零点
const job1 = T.parsePlan('0 0 1 * *').jobs;

// 1. 计划解析
let plan = T.parsePlan(`
# 备份
0 3 * * * | 凌晨备份
*/15 * * * * | 采集
0 3 * * 1 | 周报
bad cron
`);
eq('解析出 3 个任务', plan.jobs.length, 3);
eq('解析报错 1 条', plan.errors.length, 1);
eq('名字保留', plan.jobs[0].name, '凌晨备份');
eq('无名字自动补', T.parsePlan('0 12 * * *').jobs[0].name, '任务1');

// 2. 基本统计：*/15 每天 96 次，7 天 672 次
let r = T.analyze(T.parsePlan('*/15 * * * *').jobs, D('2026-12-23 09:30'), 7);
eq('*/15 七天总次数', r.total, 96 * 7);
eq('*/15 每天都是 96', r.perDay.join(','), Array(7).fill(96).join(','));
eq('*/15 撞车 0', r.collisionMinutes, 0);
eq('*/15 最长空窗 15 分钟', r.maxGap, 15 * 60000);

// 3. 撞车：三条同分钟
plan = T.parsePlan('0 3 * * * | a\n0 3 * * * | b\n0 3 * * * | c\n30 3 * * * | d');
r = T.analyze(plan.jobs, D('2026-12-23 00:00'), 2);
eq('两天 4 任务次数总和', r.total, 2 * 4);
eq('撞车分钟数', r.collisionMinutes, 2);
eq('峰值同分钟 3', r.worst.size, 3);
ok('峰值发生在 03:00', T.hm(r.worst.time) === '03:00', T.hm(r.worst.time));
eq('perJob', r.perJob.join(','), '2,2,2,2');

// 4. 体检：3 个撞车 → amber，4 个 → red
let lints = T.lint(r, plan.jobs);
ok('撞车体检有 amber', lints.some(x => x.level === 'amber' && x.title.indexOf('撞车') >= 0), JSON.stringify(lints.map(x => x.title)));
plan = T.parsePlan('0 3 * * * | a\n0 3 * * * | b\n0 3 * * * | c\n0 3 * * * | d');
r = T.analyze(plan.jobs, D('2026-12-23 00:00'), 1);
lints = T.lint(r, plan.jobs);
ok('4 个同分钟 → red', lints.some(x => x.level === 'red' && x.title.indexOf('撞车') >= 0));

// 5. 空窗：一天一次 03:00 → 最长空窗 24h
r = T.analyze(T.parsePlan('0 3 * * *').jobs, D('2026-12-23 00:00'), 3);
eq('每天一次 3 天 3 次', r.total, 3);
eq('最长空窗 24h', r.maxGap, 24 * 3600000);
lints = T.lint(r, T.parsePlan('0 3 * * *').jobs);
ok('空窗体检出现', lints.some(x => x.title.indexOf('空窗') >= 0));
// 空窗位置：末尾那段或开头那段可能是 24h（因为窗口从零点起、最后一个在 03:00）
eq('空窗起点 = 最后一次触发 03:00', T.hm(r.maxGapAt), '03:00');
eq('空窗时长读数', (r.maxGap / 3600000).toFixed(0), '24');
console.log('(pad 辅助)', pad(3));

// 6. 0 次触发：2 月 31 日 → 体检红
plan = T.parsePlan('0 0 31 2 * | 永不可能');
r = T.analyze(plan.jobs, D('2026-12-23 00:00'), 7);
eq('永不触发 0 次', r.total, 0);
lints = T.lint(r, plan.jobs);
ok('0 次体检红', lints.some(x => x.level === 'red' && x.title.indexOf('0 次') >= 0));

// 7. 热力矩阵：行列和 = 总次数
plan = T.parsePlan('*/15 * * * *\n0 3 * * *\n30 9 * * 1-5');
r = T.analyze(plan.jobs, D('2026-12-23 00:00'), 7);
const H = T.heat(r);
let sum = 0;
H.forEach(row => row.forEach(v => sum += v));
eq('热力总和 = total', sum, r.total);
eq('热力 7 行', H.length, 7);
eq('热力每行 24 列', H[0].length, 24);

// 8. perWeekday 7 天窗口每格 = 工作日/全天
eq('perWeekday 长度', r.perWeekday.length, 7);
let wk = r.perWeekday.reduce((a, b) => a + b, 0);
eq('perWeekday 和 = total', wk, r.total);
eq('perHour 和 = total', r.perHour.reduce((a, b) => a + b, 0), r.total);

// 9. 跨月边界：30 天窗口（12-23 起）恰好覆盖 1 月 1 日 00:00
r = T.analyze(job1, D('2026-12-23 00:00'), 30);
eq('30 天窗口含 1 月 1 日 → 恰好 1 次', r.total, 1);
eq('唯一触发是 2027-01-01 00:00', T.fmtMin(r.minuteKeys[0]), '01-01 00:00');
// 10. report 文本
const txt = T.report(r, job1);
ok('report 含总量', txt.indexOf('窗口') >= 0 && txt.indexOf('次') >= 0);

// 11. 疯狂撞车：6 条 * * * * * 不崩，且每分钟峰值 6
plan = T.parsePlan(Array(6).fill('* * * * *').join('\n'));
r = T.analyze(plan.jobs, D('2026-12-23 00:00'), 1);
eq('6 条每分钟 = 1440 分钟 * 6', r.total, 1440 * 6);
eq('峰值 6', r.worst.size, 6);

console.log(fail ? '\nFAIL: ' + fail + ' 项' : '\nALL PASS');
process.exit(fail ? 1 : 0);
