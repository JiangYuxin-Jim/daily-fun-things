const D = require('./core.js');

let pass = 0, fail = 0;
function eq(input, expectMs, label) {
  const r = D.parse(input);
  const ok = r.ok && Math.abs(r.ms - expectMs) < 0.5;
  if (ok) pass++;
  else { fail++; console.log(`✗ ${label || input}: got ${r.ok ? r.ms + 'ms (' + r.human + ')' : r.error}, want ${expectMs}`); }
}
const H = 3600000, M = 60000, S = 1000, DAY = 86400000;

eq('1h30m', 1 * H + 30 * M);
eq('1h 45m 20s', 1 * H + 45 * M + 20 * S);
eq('1.5 hours', 1.5 * H);
eq('90s', 90 * S);
eq('两小时三十分钟', 2 * H + 30 * M);
eq('十五分钟', 15 * M);
eq('一个半小时', 1.5 * H);
eq('半天', 12 * H);
eq('半小时', 30 * M);
eq('1:30', 1 * H + 30 * M);
eq('01:02:03', 1 * H + 2 * M + 3 * S);
eq('3天', 3 * DAY);
eq('2 weeks 1 day', 15 * DAY);
eq('250ms', 250);
eq('5', 5 * S, '裸数字按秒');
eq('一百分钟', 100 * M);
eq('一小时十五分', 1 * H + 15 * M);
eq('1d 2h 3m 4s 5ms', DAY + 2 * H + 3 * M + 4 * S + 5);
eq('三个星期', 21 * DAY);
eq('45 mins + 30 sec', 45 * M + 30 * S);

const r = D.parse('1h30m');
console.log('样例 1h30m →', r.human, '|', r.breakdown.hhmmss, '|', r.breakdown.iso);
const big = D.parse('1000天');
console.log('样例 1000天 →', big.human);
if (!D.parse('???').ok) pass++; else { fail++; console.log('✗ 非法输入应报错'); }

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
