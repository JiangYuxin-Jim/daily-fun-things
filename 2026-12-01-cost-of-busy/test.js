/* 自检：验证 core.js 的核心换算 */
const C = require('./js/core.js');

let pass = 0, fail = 0;
function ok(cond, msg) {
  if (cond) { pass++; console.log('  ✓', msg); }
  else { fail++; console.log('  ✗', msg); }
}

console.log('用例 1：典型忙日');
const r = C.analyze({ meetings: 3, avgMin: 30, interruptions: 4, deepHours: 3 });
console.log(r);
ok(r.meetingMin === 90, '会议时长 = 3*30 = 90');
ok(r.meetingTailMin === 30, '会后余震 = 3*10 = 30');
ok(r.interruptLossMin === 92, '中断恢复 = 4*23 = 92');
ok(r.wastedMin === 122, '隐性损失 = 30 + 92 = 122');
ok(r.realFocusMin === 148, '真正专注 = 270 - 122 = 148');
ok(r.focusHours > 2.4 && r.focusHours < 2.5, '专注 2.47h 量级');
ok(Math.abs(r.lostMoney - 610) < 1, '折算金额 ≈ ¥610');
ok(r.fragments === 8, '碎片数 = 3+4+1 = 8');
ok(Math.round(r.blockMin) === 19, '平均块长 ≈ 19 分钟');
ok(r.blockMin < 45, '块长触发碎片建议');

console.log('用例 2：全天空闲');
const z = C.analyze({ meetings: 0, avgMin: 30, interruptions: 0, deepHours: 6 });
ok(z.wastedMin === 0, '无浪费');
ok(z.realFocusMin === 360, '专注满 6 小时');
ok(z.focusRate === 1, '专注占比 100%');
ok(C.advice(z).every(a => a.icon === '🌿'), '空闲时给出正向建议');

console.log('用例 3：会议吃满（不出现负数）');
const o = C.analyze({ meetings: 20, avgMin: 120, interruptions: 50, deepHours: 8 });
ok(o.realFocusMin === 0, '有效池不为负，专注归零');
ok(o.focusRate === 0, '占比归零');
ok(o.lostMoney > 0, '仍能算出损失');
ok(Number.isFinite(o.blockMin), '块长为有限数');

console.log('用例 4：非法输入兜底');
const b = C.analyze({ meetings: 'abc', avgMin: -5, interruptions: null, deepHours: 'x' });
ok(Number.isFinite(b.wastedMin), '垃圾输入不产生 NaN');

console.log('用例 5：隐喻与建议数量');
ok(C.metaphors(122).length === 4, '4 条类比');
ok(C.advice(r).length >= 1 && C.advice(r).length <= 3, '建议 1~3 条');

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
process.exit(fail ? 1 : 0);
