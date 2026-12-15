/* 竞彩赔率单 betslip · 纯函数引擎（浏览器 / Node 共用）
 * 从「投注时点」出发：给出投注金额与玩法，自动在当天尚未开赛的比赛里挑赔率，
 * 按真实赛果每场独立结算，再叠串关（独立相乘）、手续费与各项玩法命中统计。
 * 赔率模型：用本工具内置的「赛前预期」评估强弱（排名 + 状态），再按市场抽水 7% 镜像出双边赔率。
 * 这样「真实赛果」与「赛前预期」的偏差就是狐狸/黑天鹅事件，统计起来才有意思。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Betslip = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ROUND_CN = {
    'Matchday 1': '小组赛', 'Matchday 2': '小组赛', 'Matchday 3': '小组赛', 'Matchday 4': '小组赛',
    'Matchday 5': '小组赛', 'Matchday 6': '小组赛', 'Matchday 7': '小组赛', 'Matchday 8': '小组赛',
    'Matchday 9': '小组赛', 'Matchday 10': '小组赛', 'Matchday 11': '小组赛', 'Matchday 12': '小组赛',
    'Matchday 13': '小组赛', 'Matchday 14': '小组赛', 'Matchday 15': '小组赛', 'Matchday 16': '小组赛',
    'Matchday 17': '小组赛',
    'Round of 32': '32 强', 'Round of 16': '16 强', 'Quarter-final': '8 强',
    'Semi-final': '半决赛', 'Match for third place': '季军赛', 'Final': '决赛'
  };

  function roundCn(r) { return ROUND_CN[r] || r; }

  // ---------- 日期与开赛时间 ----------
  // date 形如 '2026-06-11'，time 形如 '13:00 UTC-6'
  function utcLocal(date, time) {
    // 返回 {'YYYY-MM-DD 'HH:MM in the venue-local clock} 的字符串和 UTC 分钟数
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
    var tm = /^(\d{1,2}):(\d{2})(?:\s*UTC\s*([+-]\d+)(?::(\d{2}))?)?/.exec(time || '');
    var d = dm ? { y: +dm[1], m: +dm[2], d: +dm[3] } : { y: 2026, m: 6, d: 11 };
    var hm = tm ? { h: +tm[1], mi: +tm[2] } : { h: 12, mi: 0 };
    var off = tm && tm[3] ? (+tm[3]) * 60 + (tm[4] ? (tm[3].charAt(0) === '-' ? -1 : 1) * (+tm[4]) : 0) : 0;
    var ms = Date.UTC(d.y, d.m - 1, d.d, hm.h, hm.mi) - off * 60000;
    return { utcMs: ms, local: d.y + '-' + pad(d.m) + '-' + pad(d.d) + ' ' + pad(hm.h) + ':' + pad(hm.mi) };
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // ---------- 赛前强度模型（Elohist 风格：排名分）----------
  // 手写一个「2026 世界杯赛前强弱字典」：FIFA 排名越强 -> 分数越高；东道主有 1.15 倍加成。
  // 没收录的队给基准分。这里只用于「赛前预期」，与真实赛果无关。
  var STRENGTH = {
    'Spain': 96, 'Argentina': 95, 'France': 94, 'England': 93, 'Brazil': 92, 'Portugal': 90,
    'Netherlands': 89, 'Belgium': 88, 'Germany': 87, 'Croatia': 85, 'Morocco': 84, 'Uruguay': 83,
    'Colombia': 82, 'United States': 82, 'Mexico': 81, 'Switzerland': 80, 'Japan': 80, 'Denmark': 79,
    'Senegal': 79, 'Iran': 78, 'South Korea': 78, 'Austria': 78, 'Ecuador': 77, 'Australia': 76,
    'Turkey': 76, 'Canada': 76, 'Norway': 75, 'Serbia': 75, 'Poland': 75, 'Sweden': 74,
    'Czech Republic': 74, 'Scotland': 73, 'Wales': 73, 'Nigeria': 74, 'Algeria': 73, 'Egypt': 73,
    'Ivory Coast': 73, 'Cameroon': 72, 'Mali': 71, 'Tunisia': 71, 'Costa Rica': 70, 'Saudi Arabia': 70,
    'Qatar': 69, 'Iraq': 69, 'Uzbekistan': 70, 'Jordan': 68, 'Paraguay': 73, 'Panama': 69,
    'South Africa': 68, 'Ghana': 71, 'Cape Verde': 67, 'DR Congo': 68, 'Bosnia & Herzegovina': 69,
    'New Zealand': 64, 'Jamaica': 67, 'Haiti': 65, 'Curaçao': 62, 'Bolivia': 66
  };
  var BASE = 70;

  function strength(team) { return STRENGTH[team] != null ? STRENGTH[team] : BASE; }

  // 把两队强度差映射成三项概率；平局概率在实力接近时最高
  function predict(team1, team2) {
    var s1 = strength(team1), s2 = strength(team2);
    var d = (s1 - s2) / 8;                     // 8 个强度分 ≈ 1 个 logit 位移
    var win = 1 / (1 + Math.exp(-d * 0.9));    // 主队胜（不含平局）
    var draw = 0.27 * Math.exp(-Math.pow(d, 2) / 2.2) + 0.14; // 越接近越容易平
    draw = Math.min(0.34, draw);
    var pA = clamp(win * (1 - draw), 0.04, 0.95);
    var pDraw = draw;
    var pB = Math.max(0.02, 1 - pA - pDraw);
    var sum = pA + pDraw + pB;
    return { home: pA / sum, draw: pDraw / sum, away: pB / sum };
  }
  function clamp01(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
  function clamp(x, lo, hi) { return x < lo ? lo : x > hi ? hi : x; }

  // 按市场抽水（overround）把概率转成小数赔率：欧赔 = (1 / p) 再整体缩放
  // 1x2 之外，顺带给出大小球 2.5、双方进球，用简单的泊松近似由球队强度推期望进球。
  function oddsFor(team1, team2, overround) {
    overround = overround == null ? 1.07 : overround;
    var pr = predict(team1, team2);
    var h = capOdd((1 / pr.home) / overround);
    var dr = capOdd((1 / pr.draw) / overround);
    var a = capOdd((1 / pr.away) / overround);

    var xg1 = 1.12 + (strength(team1) - strength(team2)) / 40;
    var xg2 = 1.12 - (strength(team1) - strength(team2)) / 40;
    xg1 = Math.max(0.35, xg1); xg2 = Math.max(0.35, xg2);
    var l1 = poissonOver(xg1, 2.5); // P(球队1进球>=3) 不算，这里只要总进球分布
    var pOver = probOver(xg1, xg2, 2.5);
    var pBTTS = probBTTS(xg1, xg2);
    var oOver = capOdd((1 / pOver) / overround);
    var oUnder = capOdd((1 / (1 - pOver)) / overround);
    var oBTTS = capOdd((1 / pBTTS) / overround);
    var oNoBTTS = capOdd((1 / (1 - pBTTS)) / overround);
    return {
      team1: team1, team2: team2,
      home: h, draw: dr, away: a,
      over: oOver, under: oUnder, btts: oBTTS, noBtts: oNoBTTS,
      prob: pr
    };
  }

  // 赔率封顶：弱队在现实市场里不会超过 20 倍（博彩公司会设上限），这里同样夹紧
  function capOdd(x) { return +Math.max(1.01, Math.min(20, x)).toFixed(2); }

  // 泊松分布 P(X=k)
  function poissonPmf(lambda, k) {
    if (k < 0) return 0;
    var lf = 0; for (var i = 2; i <= k; i++) lf += Math.log(i);
    return Math.exp(-lambda + k * Math.log(lambda) - lf);
  }
  function probOver(l1, l2, line) {
    var s = 0;
    for (var i = 0; i <= 9; i++) for (var j = 0; j <= 9; j++) {
      if (i + j > line) s += poissonPmf(l1, i) * poissonPmf(l2, j);
    }
    return clamp01(s);
  }
  function probBTTS(l1, l2) {
    var a = 1 - poissonPmf(l1, 0), b = 1 - poissonPmf(l2, 0);
    return clamp01(a * b);
  }
  function poissonOver(x, line) { return probOver(x, 0, line); }

  // ---------- 赛果判定 ----------
  // 返回 {home, draw, away, score, isDraw, over2_5, btts, advanceHome}
  // 淘汰赛有 h2h：score.ft 打平看 et（加时）/p（点球）决定晋级，但 1x2 玩法在「90 分钟」内结算——
  // 竞彩的 1x2 通常按 90 分钟；这里我们按「常规时间」结算 1x2，点球/加时只影响 advance 玩法。
  function resultOf(m) {
    var s = m.score || {};
    var ft = s.ft || [0, 0];
    var goalSum = (ft[0] + ft[1]);
    var g1 = m.goals1 || [], g2 = m.goals2 || [];
    return {
      team1: m.team1, team2: m.team2,
      ft: ft,
      homeWon: ft[0] > ft[1],
      draw: ft[0] === ft[1],
      awayWon: ft[0] < ft[1],
      total: goalSum,
      over2_5: goalSum > 2.5,
      btts: ft[0] > 0 && ft[1] > 0,
      advanceHome: (function () {
        if (ft[0] !== ft[1]) return ft[0] > ft[1];
        if (s.et) return s.et[0] !== s.et[1] ? s.et[0] > s.et[1] : (s.p ? s.p[0] > s.p[1] : true);
        if (s.p) return s.p[0] > s.p[1];
        return true; // 小组赛没有晋级概念
      })(),
      goalEvents: g1.length + g2.length,
      round: m.round
    };
  }

  // ---------- 玩法表 ----------
  // key: 玩法 id；label；fromOdds(odds) 取单个赔率；hits(result) 是否命中
  var MARKETS = [
    { key: 'home', label: '主胜', hint: 'team1 90 分钟取胜', odds: function (o) { return o.home; },
      hits: function (r) { return r.homeWon; } },
    { key: 'draw', label: '平局', hint: '90 分钟打平', odds: function (o) { return o.draw; },
      hits: function (r) { return r.draw; } },
    { key: 'away', label: '客胜', hint: 'team2 90 分钟取胜', odds: function (o) { return o.away; },
      hits: function (r) { return r.awayWon; } },
    { key: 'over', label: '大 2.5 球', hint: '两队总进球 ≥ 3', odds: function (o) { return o.over; },
      hits: function (r) { return r.over2_5; } },
    { key: 'under', label: '小 2.5 球', hint: '两队总进球 ≤ 2', odds: function (o) { return o.under; },
      hits: function (r) { return !r.over2_5; } },
    { key: 'btts', label: '双方进球', hint: '两队都进球', odds: function (o) { return o.btts; },
      hits: function (r) { return r.btts; } },
    { key: 'noBtts', label: '零封一边', hint: '至少一队不进球', odds: function (o) { return o.noBtts; },
      hits: function (r) { return !r.btts; } }
  ];
  var MARKET_MAP = {};
  MARKETS.forEach(function (m) { MARKET_MAP[m.key] = m; });

  // 选玩法（在给定比赛上哪一个赔率最高就选哪个，或按偏好）
  function bestMarket(odds, strategy) {
    if (strategy && MARKET_MAP[strategy]) return strategy;
    var best = 'home', bv = -1;
    ['home', 'draw', 'away'].forEach(function (k) {
      var v = odds[k];
      if (v > bv) { bv = v; best = k; }
    });
    return best;
  }

  // ---------- 选场：按「投注时点」之后还没开赛的比赛里，按玩法挑一场 ----------
  // 可选策略：
  //   'value'   : 只看赔率，赔率最高的那场（搏冷门）
  //   'favorite': 选强队主胜赔率最低（稳）的那场
  //   'home'    : 选今天主队胜赔最高的（押弱旅）
  // 同时用确定性 PRNG（mulberry32）做「随机抽一场」模拟，种子固定可复现。
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 把赛程按「比赛地当地日期」分组（日期与 UTC 日期可能差一天，用 utcLocal 规范化）
  // 返回 [{ day:'YYYY-MM-DD', matches:[{m, t}] }]，按日期升序
  function slateFrom(matches, nowUtcMs, opts) {
    var buckets = {};
    for (var i = 0; i < matches.length; i++) {
      var m = matches[i];
      var t = utcLocal(m.date, m.time);
      if (nowUtcMs != null && t.utcMs < nowUtcMs) continue; // 已开赛，不能投
      var day = t.local.slice(0, 10);
      if (!buckets[day]) buckets[day] = [];
      buckets[day].push({ m: m, t: t });
    }
    return Object.keys(buckets).sort().map(function (d) {
      return { day: d, matches: buckets[d].sort(function (a, b) { return a.t.utcMs - b.t.utcMs; }) };
    });
  }

  // 某一天的所有比赛（不管开没开赛）
  function matchesOnDay(matches, day) {
    return matches.filter(function (m) { return m.date === day; });
  }

  // 对一场比赛和玩法算「预选单」
  function makePick(m, oddsMap, marketKey) {
    var o = oddsMap[m.date + '|' + m.team1 + '|' + m.team2] || oddsFor(m.team1, m.team2);
    var mk = MARKET_MAP[marketKey] ? marketKey : bestMarket(o);
    return {
      team1: m.team1, team2: m.team2,
      date: m.date, round: m.round,
      market: mk,
      marketLabel: MARKET_MAP[mk].label,
      odds: MARKET_MAP[mk].odds(o),
      match: m, oddsObj: o
    };
  }

  // ---------- 一轮结算：把一张赔率单（若干场，可串关）逐项结算 ----------
  // slip = { stake, mode:'single'|'parlay', picks:[{team1,team2,date,market}] }
  // 返回 { totalStake, totalReturn, net, legs:[...], hitCount, legCount }
  function settle(slip, data, opts) {
    opts = opts || {};
    var overround = opts.overround == null ? 1.07 : opts.overround;
    var matches = data.matches;
    var legs = [];
    var allHit = true;
    var totalReturn = 0;
    var totalStake = 0;
    var hitCount = 0;

    slip.picks.forEach(function (p) {
      var m = findByTeams(matches, p.team1, p.team2, p.date);
      var o = oddsFor(m.team1, m.team2, overround);
      var mk = MARKET_MAP[p.market] || MARKET_MAP[bestMarket(o)];
      var odds = mk.odds(o);
      var res = resultOf(m);
      var hit = mk.hits(res);
      if (hit) hitCount++; else allHit = false;
      legs.push({
        team1: m.team1, team2: m.team2, date: m.date, round: m.round,
        market: mk.key, marketLabel: mk.label,
        odds: odds, hit: hit,
        score: res.ft, ft: res.ft,
        homeWon: res.homeWon, draw: res.draw, awayWon: res.awayWon,
        total: res.total, over2_5: res.over2_5, btts: res.btts
      });
    });

    if (slip.mode === 'parlay') {
      var odd = 1;
      legs.forEach(function (l) { odd *= l.odds; });
      totalStake = slip.stake;
      totalReturn = allHit ? slip.stake * odd : 0;
    } else {
      legs.forEach(function (l) {
        totalStake += slip.stake;
        if (l.hit) totalReturn += slip.stake * l.odds;
      });
    }
    return {
      mode: slip.mode,
      totalStake: round2(totalStake),
      totalReturn: round2(totalReturn),
      net: round2(totalReturn - totalStake),
      legs: legs,
      hitCount: hitCount,
      legCount: legs.length
    };
  }
  function round2(x) { return Math.round(x * 100) / 100; }

  function findByTeams(matches, t1, t2, date) {
    for (var i = 0; i < matches.length; i++) {
      var m = matches[i];
      if (m.team1 === t1 && m.team2 === t2 && (!date || m.date === date)) return m;
    }
    // 兜底：不区分主客
    for (var j = 0; j < matches.length; j++) {
      var n = matches[j];
      if ((n.team1 === t1 && n.team2 === t2) || (n.team1 === t2 && n.team2 === t1)) return n;
    }
    throw new Error('找不到比赛 ' + t1 + ' vs ' + t2);
  }

  // ---------- 选场 + 全自动跑一注（「复刻一台投注机」）----------
  // 参数：{ fromDate:'2026-06-12', strategy:'value'|'favorite'|'random'|'home', stake:100,
  //        mode:'single'|'parlay', count:1, seed:7 }
  // 返回：{ legs, mode, ... }
  function autoPick(data, cfg) {
    cfg = cfg || {};
    var fromDate = cfg.fromDate || '2026-06-12';
    var rnd = mulberry32(cfg.seed == null ? 7 : cfg.seed);
    var pool = [];
    for (var i = 0; i < data.matches.length; i++) {
      var m = data.matches[i];
      if (m.date < fromDate) continue;
      var o = oddsFor(m.team1, m.team2);
      pool.push({ m: m, o: o });
    }
    // 策略打分（越高越优先）
    var scored = pool.map(function (it) {
      var mk = bestMarket(it.o);
      var score = 0;
      if (cfg.strategy === 'favorite') {
        // 压最稳：主胜赔率最低、且赔率数值不低于 1.2（太低的没意思）
        score = -it.o.home;
      } else if (cfg.strategy === 'underscore' || cfg.strategy === 'home') {
        score = it.o.home; // 主胜赔率高 = 主队是弱旅 = 博冷
      } else if (cfg.strategy === 'random') {
        score = rnd();
      } else {
        score = it.o[mk]; // value: 该场最佳赔率高的
      }
      return { m: it.m, o: it.o, mk: mk, score: score };
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    var n = Math.max(1, Math.min(cfg.count || 1, scored.length));
    var picks = scored.slice(0, n).map(function (it) {
      return { team1: it.m.team1, team2: it.m.team2, date: it.m.date, market: it.mk };
    });
    return { mode: cfg.mode || 'single', stake: cfg.stake || 100, picks: picks };
  }

  // ---------- 批量实验：按策略在每一天投一注，统计回报率、命中率、玩法分布 ----------
  // 每天 1 注（不依赖历史状态，任意策略都可对比）：
  //   strategy: 'value' 该日最佳赔率最高的一场 | 'favorite' 主胜赔率最低（最稳） |
  //             'draw' 平局赔率最低的一场 | 'home' 主胜赔率最高（博主队爆冷） |
  //             'random' 种子随机 | 'over' 大球赔率最低
  //   mode: 'single' 单关（每场 100）| 'parlay' 串关（同一日 pickCount 场串联）
  function runBatch(data, cfg) {
    cfg = cfg || {};
    var mode = cfg.mode || 'single';
    var stake = cfg.stake || 100;
    var strategy = cfg.strategy || 'value';
    var rnd = mulberry32(cfg.seed == null ? 1 : cfg.seed);
    var fromDate = cfg.fromDate || null;
    var toDate = cfg.toDate || null;
    var slates = slateFrom(data.matches, null, {});
    var tickets = [], totalStake = 0, totalReturn = 0, hits = 0, legsTotal = 0;
    var byMarket = {};

    slates.forEach(function (sl) {
      if (fromDate && sl.day < fromDate) return;
      if (toDate && sl.day > toDate) return;
      var scored = sl.matches.map(function (it) {
        var m = it.m, o = oddsFor(m.team1, m.team2);
        var mk = pickByStrategy(o, strategy);
        var sc = 0;
        if (strategy === 'favorite') sc = -o.home;
        else if (strategy === 'home') sc = o.home;
        else if (strategy === 'draw') sc = -o.draw;
        else if (strategy === 'over') sc = -o.over;
        else if (strategy === 'random') sc = rnd();
        else sc = o[mk];
        return { m: m, o: o, mk: mk, score: sc };
      });
      scored.sort(function (a, b) { return b.score - a.score; });
      var picks = scored.slice(0, Math.min(cfg.pickCount || 1, scored.length));
      var slip = {
        mode: mode, stake: stake,
        picks: picks.map(function (p) { return { team1: p.m.team1, team2: p.m.team2, date: p.m.date, market: p.mk }; })
      };
      var st = settle(slip, data, { overround: cfg.overround });
      st.day = sl.day;
      st.legs.forEach(function (l) {
        legsTotal++;
        if (l.hit) hits++;
        byMarket[l.market] = byMarket[l.market] || { n: 0, hit: 0 };
        byMarket[l.market].n++;
        if (l.hit) byMarket[l.market].hit++;
      });
      totalStake += st.totalStake; totalReturn += st.totalReturn;
      tickets.push({ slip: slip, result: st, day: sl.day });
    });
    return {
      tickets: tickets, ticketsN: tickets.length,
      totalStake: round2(totalStake), totalReturn: round2(totalReturn),
      net: round2(totalReturn - totalStake),
      roi: totalStake ? round2((totalReturn - totalStake) / totalStake * 100) : 0,
      hits: hits, legs: legsTotal,
      byMarket: byMarket
    };
  }

  // 按策略在该场选哪个玩法（用于「赔率最高/最低/平局」等倾向）
  function pickByStrategy(o, strategy) {
    if (strategy === 'favorite') return 'home';
    if (strategy === 'draw') return 'draw';
    if (strategy === 'home') return 'home';
    if (strategy === 'over') return 'over';
    if (strategy === 'btts') return 'btts';
    // value: 主胜赔率在 1.8~2.6 之间最接近五五开的那一项；否则取赔率最接近 2.0 的
    var cands = [['home', o.home], ['draw', o.draw], ['away', o.away]];
    cands.sort(function (a, b) { return Math.abs(a[1] - 2.0) - Math.abs(b[1] - 2.0); });
    return cands[0][0];
  }

  // ---------- 导出为「倍投计划」：逐注记录 + 累计曲线（前端画折线）----------
  function bankrollCurve(batch) {
    var pts = [], acc = 0;
    for (var i = 0; i < batch.tickets.length; i++) {
      acc += batch.tickets[i].result.net;
      pts.push({ i: i + 1, value: round2(acc) });
    }
    return pts;
  }

  // ---------- 按数据统计：客观基线（各玩法在所有 104 场里的命中率）----------
  function marketBaseRates(data, opts) {
    opts = opts || {};
    var overround = opts.overround == null ? 1.07 : opts.overround;
    var out = {};
    MARKETS.forEach(function (mk) {
      var hit = 0, n = 0, oddSum = 0;
      data.matches.forEach(function (m) {
        var o = oddsFor(m.team1, m.team2, overround);
        var r = resultOf(m);
        n++;
        if (mk.hits(r)) hit++;
        oddSum += mk.odds(o);
      });
      out[mk.key] = { n: n, hit: hit, rate: round2(hit / n * 100), avgOdds: n ? round2(oddSum / n) : 0 };
    });
    return out;
  }

  // 找出「冷门」：赛前预期强队（强度差 ≥ 6）却没赢的场次
  function upsets(data) {
    var list = [];
    data.matches.forEach(function (m) {
      var s1 = strength(m.team1), s2 = strength(m.team2);
      var r = resultOf(m);
      var gap = Math.abs(s1 - s2);
      if (gap < 6) return;
      var favHome = s1 > s2;
      var favWon = favHome ? r.homeWon : r.awayWon;
      if (!favWon) list.push({ date: m.date, team1: m.team1, team2: m.team2, ft: r.ft,
        gap: gap, fav: favHome ? m.team1 : m.team2, round: m.round });
    });
    return list;
  }

  // ---------- 预算与玩法描述 ----------
  function fmtOdds(x) { return (x != null && isFinite(x)) ? x.toFixed(2) : '—'; }
  function marketLabel(k) { return (MARKET_MAP[k] || {}).label || k; }

  return {
    ROUND_CN: ROUND_CN, roundCn: roundCn, utcLocal: utcLocal,
    STRENGTH: STRENGTH, strength: strength, predict: predict,
    oddsFor: oddsFor, resultOf: resultOf,
    MARKETS: MARKETS, MARKET_MAP: MARKET_MAP, marketLabel: marketLabel, bestMarket: bestMarket,
    mulberry32: mulberry32, slateFrom: slateFrom, makePick: makePick,
    settle: settle, autoPick: autoPick, runBatch: runBatch,
    bankrollCurve: bankrollCurve, marketBaseRates: marketBaseRates, upsets: upsets,
    matchesOnDay: matchesOnDay, pickByStrategy: pickByStrategy,
    fmtOdds: fmtOdds, round2: round2, findByTeams: findByTeams
  };
});
