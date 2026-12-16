const T = require('./core.js');
let fail = 0;
function eq(name, got, want) {
  const ok = String(got) === String(want);
  if (!ok) { fail++; console.log('✗ ' + name + '\n  得到: ' + JSON.stringify(got) + '\n  期望: ' + JSON.stringify(want)); }
  else console.log('✓ ' + name);
}
function ok(name, cond) { if (cond) console.log('✓ ' + name); else { fail++; console.log('✗ ' + name); } }

// 1. 偏移量
eq('北京时间 8 小时', T.zoneOffsetAt(Date.UTC(2026, 11, 16, 2, 0), 'Asia/Shanghai'), 480);
eq('纽约冬令时 -5 小时', T.zoneOffsetAt(Date.UTC(2026, 11, 16, 2, 0), 'America/New_York'), -300);
eq('纽约夏令时 -4 小时', T.zoneOffsetAt(Date.UTC(2026, 6, 16, 2, 0), 'America/New_York'), -240);
eq('新德里半小时 +5:30', T.zoneOffsetAt(Date.UTC(2026, 11, 16, 2, 0), 'Asia/Kolkata'), 330);
eq('偏移文字', T.offsetText(330), 'UTC+5:30');
eq('偏移文字负数', T.offsetText(-300), 'UTC-5');

// 2. 固定偏移解析
eq('parse +08:00', T.parseFixedOffset('UTC+08:00'), 480);
eq('parse -5', T.parseFixedOffset('-5'), -300);
eq('parse 乱写(null)', T.parseFixedOffset('火星'), null);

// 3. 钟点
const c1 = T.clock(Date.UTC(2026, 11, 16, 2, 0), 'Asia/Shanghai');
eq('UTC 02:00 -> 北京 10:00', T.hhmm(c1.hour, c1.minute), '10:00');
const c2 = T.clock(Date.UTC(2026, 11, 16, 2, 0), 'America/New_York');
eq('UTC 02:00 -> 纽约前一天 21:00', T.hhmm(c2.hour, c2.minute), '21:00');
eq('跨日 dow 递减', c2.dow, 2);
const c3 = T.clock(Date.UTC(2026, 11, 14, 3, 0), 'Asia/Shanghai'); // 周一 UTC03 -> 北京周一11
eq('周一 UTC03 -> 北京 11:00 周一', T.hhmm(c3.hour, c3.minute) + ' dow' + c3.dow, '11:00 dow1');

// 4. 舒适度
eq('10 点合适', T.hourComfort(10), 2);
eq('23 点勉强', T.hourComfort(23), 1);
eq('3 点深夜', T.hourComfort(3), 0);
eq('7 点勉强', T.hourComfort(7), 1);

// 5. 参考日换算：北京 2026-12-16 10:00 -> UTC 2026-12-16 02:00
const ts = T.tsOfRefDay('2026-12-16', 600, 'Asia/Shanghai');
eq('北京 10:00 的 UTC 时刻', new Date(ts).toISOString().slice(0, 16), '2026-12-16T02:00');

// 6. plan: 三个人 北京/伦敦/纽约
const members = [
  { name: '我', tz: 'Asia/Shanghai' },
  { name: '伦敦同事', tz: 'Europe/London' },
  { name: '纽约同事', tz: 'America/New_York' },
];
const p = T.plan(members, { refDate: '2026-12-16', step: 30 });
eq('候选数 48', p.rows.length, 48);
const best = p.rows.slice().sort((a, b) => b.score - a.score || a.startMin - b.startMin)[0];
ok('最高分 >= 4', best.score >= 4);
console.log('  最佳(按分数)：' + best.refClock + ' 北京 | ' + best.verdict + ' | ' + best.members.map(m => m.name + ' ' + m.clock + '(' + m.comfortText + ')').join(' '));
ok('最佳方案里没有人深夜', best.deepNight === 0);
ok('最佳方案成员数 3', best.members.length === 3);

// 7. 跨日标记：北京 08:00 -> 纽约前一天 19:00
const row8 = p.rows.find(r => r.startMin === 480);
eq('北京 08:00 纽约是前一天', row8.members[2].dayShift, -1);
eq('北京 08:00 纽约钟点', row8.members[2].clock, '19:00');

// 8. 所有人都深夜的场景 -> 不推荐
const solo = T.plan([{ name: 'A', tz: 'Asia/Shanghai' }], { refDate: '2026-12-16', step: 60 });
const r3 = solo.rows.find(r => r.startMin === 180); // 北京 03:00
ok('北京 03:00 判为不推荐', r3.verdict === '不推荐');
eq('单人 03:00 分数 0', r3.score, 0);

// 9. 权重：核心成员权重 2
const pw = T.plan(members, { refDate: '2026-12-16', step: 60, weight: { '我': 2 } });
const r10 = pw.rows.find(r => r.startMin === 600);
const plain = p.rows.filter(r => r.startMin === 600).length ? T.evaluate(600, members, 'Asia/Shanghai', '2026-12-16', null) : null;
eq('加权后满分 8', pw.rows[0].maxScore, 8);
ok('普通满分 6', T.evaluate(600, members, 'Asia/Shanghai', '2026-12-16', null).maxScore === 6);

// 10. best 截断
const pBest = T.plan(members, { refDate: '2026-12-16', step: 30, best: 5 });
eq('best=5 返回 5 行', pBest.rows.length, 5);
ok('best 结果按时间升序', pBest.rows.every((r, i, a) => i === 0 || a[i - 1].startMin <= r.startMin));

// 11. 人话摘要
ok('摘要不是空的', T.summarize(best).length > 4);

if (fail) { console.log('\nFAIL: ' + fail + ' 项'); process.exit(1); }
console.log('\nALL PASS');
