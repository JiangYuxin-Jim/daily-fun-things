/* cron-load · 从「计划有哪几条」反推时间线密度
 * 依赖 ../2026-12-19-cron-next/core.js（顺手算 Cron）的全部解析/推演能力，浏览器里以 CronNext 全局可用。
 * 纯函数，无 IO。Node 下 require 同目录的 cron-next 会冲突，所以这里用 global 或 require 注入：
 *   module.exports = factory(require('../2026-12-19-cron-next/core.js'))
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./cron-next.js'));
  } else {
    root.CronLoad = factory(root.CronNext);
  }
})(typeof self !== 'undefined' ? self : this, function (CronNext) {
  'use strict';

  var DAY = 24 * 3600 * 1000;

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function minuteKey(d) {
    var t = (d instanceof Date) ? d.getTime() : d;
    return t - (t % 60000);
  }
  function fmtMin(ms) {
    var d = new Date(ms);
    return pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function hm(ms) {
    var d = new Date(ms);
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  /* 解析多行计划：每行 "cron | 名字"（名字可省），返回 {jobs, errors} */
  function parsePlan(text) {
    var jobs = [], errors = [], lines = String(text || '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].trim();
      if (!raw || raw.charAt(0) === '#') continue;
      var parts = raw.split('|');
      var expr = parts[0].trim();
      var name = (parts[1] || '').trim() || ('任务' + (jobs.length + 1));
      if (!expr) { errors.push({ line: i + 1, text: raw, msg: '缺少 cron 表达式' }); continue; }
      try {
        var p = CronNext.parse(expr);
        jobs.push({ id: 'j' + i, name: name, expr: expr, parsed: p });
      } catch (e) {
        errors.push({ line: i + 1, text: raw, msg: e.message });
      }
    }
    return { jobs: jobs, errors: errors };
  }

  /* 生成一个时间窗口内所有触发时刻（分钟粒度）：[{time, jobIdx}] */
  function collect(jobs, from, to) {
    var events = [];
    for (var i = 0; i < jobs.length; i++) {
      var p = jobs[i].parsed;
      var seen = Object.create(null);
      var cur = from;
      var guard = 0;
      while (guard++ < 50000) {
        var n = CronNext.next(cur, p);
        if (!n || n.getTime() > to) break;
        var k = minuteKey(n.getTime());
        if (!seen[k]) { seen[k] = 1; events.push({ time: k, jobIdx: i }); }
        cur = new Date(k + 60000);
      }
    }
    events.sort(function (a, b) { return a.time - b.time; });
    return events;
  }

  /* 主分析：窗口天数 days，从 from（零点起算）开始 */
  function analyze(jobs, from, days) {
    days = days || 7;
    var start = new Date(from.getFullYear(), from.getMonth(), from.getDate(), 0, 0, 0, 0).getTime();
    var end = start + days * DAY - 1;
    var evs = collect(jobs, new Date(start), new Date(end));

    // 按分钟分桶
    var buckets = Object.create(null);
    for (var i = 0; i < evs.length; i++) {
      var k = evs[i].time;
      if (!buckets[k]) buckets[k] = [];
      buckets[k].push(evs[i].jobIdx);
    }
    var keys = Object.keys(buckets).map(Number).sort(function (a, b) { return a - b; });

    var perJob = jobs.map(function () { return 0; });
    var perDay = [], perHour = new Array(24).fill(0), perWeekday = new Array(7).fill(0);
    for (var d = 0; d < days; d++) perDay.push(0);

    var total = 0, collisionMinutes = 0, worst = { size: 0, time: 0, jobs: [] };
    for (var j = 0; j < evs.length; j++) {
      var t = evs[j].time;
      total++;
      perJob[evs[j].jobIdx]++;
      var di = Math.floor((t - start) / DAY);
      if (di >= 0 && di < days) perDay[di]++;
      perHour[new Date(t).getHours()]++;
      perWeekday[new Date(t).getDay()]++;
    }
    for (var x = 0; x < keys.length; x++) {
      var arr = buckets[keys[x]];
      if (arr.length > 1) collisionMinutes++;
      if (arr.length > worst.size) worst = { size: arr.length, time: keys[x], jobs: arr.slice() };
    }

    // 空窗：相邻事件间隔最大值（只数「事件到事件」，窗口首尾的半截不算）
    var maxGap = 0, maxGapAt = 0;
    for (var y = 1; y < keys.length; y++) {
      var gap = keys[y] - keys[y - 1];
      if (gap > maxGap) { maxGap = gap; maxGapAt = keys[y - 1]; }
    }

    // 过载分钟最高峰
    var busyMin = 0;
    for (var h = 0; h < 24; h++) busyMin = Math.max(busyMin, perHour[h]);
    var peakBucket = 0;
    for (var b = 0; b < keys.length; b++) peakBucket = Math.max(peakBucket, buckets[keys[b]].length);

    return {
      from: start, to: end, days: days,
      total: total,
      perJob: perJob,
      perDay: perDay,
      perHour: perHour,
      perWeekday: perWeekday,
      minuteKeys: keys,
      buckets: buckets,
      collisionMinutes: collisionMinutes,
      worst: worst,
      maxGap: maxGap,
      maxGapAt: maxGapAt,
      peakBucket: peakBucket,
      distinctMinutes: keys.length
    };
  }

  /* 体检：基于分析结果给出人话告警 */
  function lint(res, jobs) {
    var out = [];
    if (!jobs.length) return out;
    if (res.collisionMinutes > 0 && res.worst.size > 1) {
      var names = res.worst.jobs.map(function (i) { return jobs[i].name; }).join(' / ');
      out.push({
        level: res.worst.size >= 4 ? 'red' : 'amber',
        title: '撞车：' + res.worst.size + ' 个任务同一分钟起跑',
        detail: fmtMin(res.worst.time) + ' —— ' + names + '。同一分钟触发通常意味着抢同一个数据库连接/CPU，错峰几分钟更稳。'
      });
    }
    if (res.peakBucket >= 8) {
      out.push({ level: 'amber', title: '有分钟超载：峰值 ' + res.peakBucket + ' 个任务同分钟', detail: '这一分钟所有任务会同时抢资源，建议把其中一部分改成 */N 或不同偏移。' });
    }
    if (res.maxGap > 0 && res.total > 0) {
      var hrs = res.maxGap / 3600000;
      var days = hrs / 24;
      if (hrs >= 12) {
        out.push({
          level: hrs >= 48 ? 'amber' : 'info',
          title: '最长空窗 ' + (days >= 1 ? days.toFixed(1) + ' 天' : hrs.toFixed(1) + ' 小时'),
          detail: '从 ' + fmtMin(res.maxGapAt) + ' 起有 ' + (days >= 1 ? days.toFixed(1) + ' 天' : hrs.toFixed(1) + ' 小时') + ' 没有任何任务触发；如果这里有赖账的定时备份要留意。'
        });
      }
    }
    var zero = [];
    for (var i = 0; i < jobs.length; i++) if (res.perJob[i] === 0) zero.push(jobs[i].name + '（' + jobs[i].expr + '）');
    if (zero.length) {
      out.push({ level: 'red', title: '窗口内 0 次触发', detail: zero.join('；') + ' —— 可能是 2 月 31 日这类永不触发的组合，或窗口太短。' });
    }
    if (res.collisionMinutes > Math.max(1, res.distinctMinutes * 0.4) && res.distinctMinutes > 0) {
      out.push({ level: 'amber', title: '撞车面偏大', detail: res.collisionMinutes + ' / ' + res.distinctMinutes + ' 个触发分钟里不止一个任务，整体节律太同步。' });
    }
    return out;
  }

  /* 逐分钟热力（供 UI 画 24×N 条），返回 perDayPerHour[day][hour] */
  function heat(res) {
    var out = [];
    for (var d = 0; d < res.days; d++) {
      var row = new Array(24).fill(0);
      out.push(row);
    }
    for (var i = 0; i < res.minuteKeys.length; i++) {
      var t = res.minuteKeys[i];
      var di = Math.floor((t - res.from) / DAY);
      if (di < 0 || di >= res.days) continue;
      out[di][new Date(t).getHours()] += res.buckets[t].length;
    }
    return out;
  }

  /* 文本报告（给测试/复制用） */
  function report(res, jobs) {
    var lines = [];
    lines.push('窗口 ' + res.days + ' 天，共触发 ' + res.total + ' 次，落在 ' + res.distinctMinutes + ' 个分钟上');
    for (var i = 0; i < jobs.length; i++) lines.push('  ' + jobs[i].name + '  ' + jobs[i].expr + '  → ' + res.perJob[i] + ' 次');
    lines.push('撞车分钟: ' + res.collisionMinutes + '，峰值同分钟: ' + res.worst.size);
    lines.push('最长空窗: ' + (res.maxGap / 3600000).toFixed(1) + 'h');
    return lines.join('\n');
  }

  return {
    parsePlan: parsePlan,
    collect: collect,
    analyze: analyze,
    lint: lint,
    heat: heat,
    report: report,
    fmtMin: fmtMin,
    hm: hm
  };
});
