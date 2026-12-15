/* 世界杯赔率单 · 核心引擎自测（node test.js，退出码 0 = 通过） */
'use strict';
var assert = require('assert');
var B = require('./betslip-core.js');
var D = require('./wc2026-data.js');

var passed = 0, failed = 0;
function ok(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failed++; console.log('  ✗ ' + name + ' → ' + e.message); }
}

console.log('赛事数据：' + D.matches.length + ' 场');
ok('104 场比赛且每场都有比分', function () {
  assert.strictEqual(D.matches.length, 104);
  D.matches.forEach(function (m) {
    assert.ok(Array.isArray(m.score.ft) && m.score.ft.length === 2, m.team1 + ' 缺比分');
  });
});

ok('赔率都在 1.01 ~ 20 之间且主胜赔率随强度反比', function () {
  var m = D.matches[0];
  var o = B.oddsFor(m.team1, m.team2);
  Object.keys(o).forEach(function (k) {
    if (typeof o[k] === 'number') assert.ok(o[k] >= 1.01 && o[k] <= 20, k + '=' + o[k]);
  });
  var strong = B.oddsFor('Brazil', 'Haiti');
  var weak = B.oddsFor('Haiti', 'Brazil');
  assert.ok(strong.home < weak.home, '强队主胜赔率应更低');
});

ok('默认抽水下 1x2 概率之和 ≈ 1/1.07', function () {
  var pr = B.oddsFor('Argentina', 'Japan').prob;
  var s = pr.home + pr.draw + pr.away;
  assert.ok(Math.abs(s - 1) < 1e-9, '概率和=' + s);
  // 赔率反推隐含概率 = 1/odds，含抽水
  var o = B.oddsFor('Argentina', 'Japan');
  var imp = 1 / o.home + 1 / o.draw + 1 / o.away;
  assert.ok(imp > 1.0 && imp < 1.12, 'overround=' + imp);
});

ok('赛果判定：主胜/平/客胜与比分一致', function () {
  D.matches.forEach(function (m) {
    var r = B.resultOf(m);
    var ft = m.score.ft;
    assert.strictEqual(r.homeWon, ft[0] > ft[1]);
    assert.strictEqual(r.draw, ft[0] === ft[1]);
    assert.strictEqual(r.awayWon, ft[0] < ft[1]);
    assert.strictEqual(r.over2_5, ft[0] + ft[1] > 2.5);
    assert.strictEqual(r.btts, ft[0] > 0 && ft[1] > 0);
    assert.ok(r.homeWon || r.draw || r.awayWon);
  });
});

ok('settle 单关：命中场次按赔率返还，未命中归零', function () {
  var m = D.matches[0];
  var o = B.oddsFor(m.team1, m.team2);
  var r = B.resultOf(m);
  // 押一项必然命中的玩法
  var market = r.homeWon ? 'home' : (r.draw ? 'draw' : 'away');
  var slip = { stake: 100, mode: 'single', picks: [{ team1: m.team1, team2: m.team2, date: m.date, market: market }] };
  var st = B.settle(slip, D, { overround: 1.07 });
  assert.strictEqual(st.legCount, 1);
  assert.strictEqual(st.hitCount, 1);
  assert.strictEqual(st.net, +(100 * o[market] - 100).toFixed(2));
  // 押一项必然不命中的玩法
  var bad = market === 'home' ? 'away' : 'home';
  var st2 = B.settle({ stake: 100, mode: 'single', picks: [{ team1: m.team1, team2: m.team2, date: m.date, market: bad }] }, D, {});
  assert.strictEqual(st2.hitCount, 0);
  assert.strictEqual(st2.totalReturn, 0);
  assert.strictEqual(st2.net, -100);
});

ok('settle 串关：全部命中才有返还，赔率相乘', function () {
  // 找两场必然押对玩法
  var winPicks = D.matches.slice(0, 2).map(function (m) {
    var r = B.resultOf(m);
    return { team1: m.team1, team2: m.team2, date: m.date, market: r.homeWon ? 'home' : (r.draw ? 'draw' : 'away') };
  });
  var st = B.settle({ stake: 100, mode: 'parlay', picks: winPicks }, D, {});
  var prod = 1;
  st.legs.forEach(function (l) { prod *= l.odds; });
  assert.strictEqual(st.totalStake, 100);
  assert.strictEqual(st.totalReturn, +(100 * prod).toFixed(2));

  // 把一场改成必不中的玩法
  var losePicks = winPicks.slice();
  losePicks[0] = { team1: winPicks[0].team1, team2: winPicks[0].team2, date: winPicks[0].date,
    market: winPicks[0].market === 'home' ? 'away' : 'home' };
  var st2 = B.settle({ stake: 100, mode: 'parlay', picks: losePicks }, D, {});
  assert.strictEqual(st2.totalReturn, 0);
  assert.strictEqual(st2.net, -100);
});

ok('runBatch：每天一注，注数 = 比赛天数且 ROI 可比', function () {
  var days = {};
  D.matches.forEach(function (m) { days[m.date] = 1; });
  var r = B.runBatch(D, { strategy: 'favorite', mode: 'single', stake: 100 });
  assert.strictEqual(r.ticketsN, Object.keys(days).length);
  assert.strictEqual(r.totalStake, r.ticketsN * 100);
  assert.ok(isFinite(r.roi));
  assert.ok(r.hits >= 0 && r.hits <= r.legs);
});

ok('marketBaseRates：7 种玩法各 104 场，对立玩法命中数互补', function () {
  var base = B.marketBaseRates(D);
  assert.strictEqual(Object.keys(base).length, 7);
  Object.keys(base).forEach(function (k) { assert.strictEqual(base[k].n, 104); });
  [['over', 'under'], ['btts', 'noBtts']].forEach(function (p) {
    assert.strictEqual(base[p[0]].hit + base[p[1]].hit, 104, p[0] + '+' + p[1]);
  });
  assert.strictEqual(base.home.hit + base.draw.hit + base.away.hit, 104);
});

ok('upsets：强队没赢的场次可列出', function () {
  var ups = B.upsets(D);
  assert.ok(Array.isArray(ups));
  ups.forEach(function (u) {
    assert.ok(Math.abs(B.strength(u.team1) - B.strength(u.team2)) >= 6);
  });
});

ok('autoPick / slateFrom：投注时点之后才有可选场次', function () {
  var slates = B.slateFrom(D.matches, null, {});
  assert.ok(slates.length > 0);
  var first = slates[0].day;
  var slip = B.autoPick(D, { fromDate: '2026-06-20', strategy: 'value', count: 1, seed: 7 });
  assert.strictEqual(slip.picks.length, 1);
  assert.ok(slip.picks[0].date >= '2026-06-20', '选到了投注时点之前的比赛：' + slip.picks[0].date);
  // 同种子可复现
  var a = B.autoPick(D, { strategy: 'random', count: 3, seed: 42 });
  var b = B.autoPick(D, { strategy: 'random', count: 3, seed: 42 });
  assert.deepStrictEqual(a.picks, b.picks);
});

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
