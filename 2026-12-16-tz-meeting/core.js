/* 时差会议桌 · core.js —— 纯函数，零依赖，浏览器/Node 通用
 * 解决的问题：跨时区约会议，哪个时间大家都能撑着参加、哪几个钟头全是深夜
 * 思路：把「时区」全部换算成 UTC 分钟，用 Intl API 反查某 UTC 时刻在各地的本地钟点
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TZCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DAY = 1440;

  /* ---------- 基础 ---------- */

  // 某一时刻在指定时区的偏移（分钟），正数=北京时间那种超前
  function zoneOffsetAt(ts, timeZone) {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const p = {};
    for (const part of dtf.formatToParts(new Date(ts))) {
      if (part.type !== 'literal') p[part.type] = part.value;
    }
    let hour = parseInt(p.hour, 10);
    if (hour === 24) hour = 0;
    const asUTC = Date.UTC(
      parseInt(p.year, 10), parseInt(p.month, 10) - 1, parseInt(p.day, 10),
      hour, parseInt(p.minute, 10), parseInt(p.second, 10)
    );
    return Math.round((asUTC - ts) / 60000);
  }

  // "UTC+8" / "+08:00" / "-5" -> 分钟数；无法解析返回 null
  function parseFixedOffset(text) {
    const m = /^\s*(?:UTC|GMT)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?\s*$/i.exec(String(text || ''));
    if (!m) return null;
    const sign = m[1] === '-' ? -1 : 1;
    return sign * (parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10));
  }

  function offsetAt(ts, zone) {
    if (typeof zone === 'number') return zone; // 固定偏移，单位分钟
    return zoneOffsetAt(ts, zone);
  }

  function offsetText(offMinutes) {
    const sign = offMinutes < 0 ? '-' : '+';
    const a = Math.abs(offMinutes);
    const h = Math.floor(a / 60), m = a % 60;
    return 'UTC' + sign + h + (m ? ':' + String(m).padStart(2, '0') : '');
  }

  // 某个 UTC 时刻 -> 各时区本地钟点 {dow(0=周日), hour, minute, label, refDate}
  // refDate: 以「参考时区」的那一天作为会议日基准
  function shiftOffset(ts, tz, refTz) {
    const off = offsetAt(ts, tz);
    const offRef = offsetAt(ts, refTz);
    return Math.round((off - offRef) / 60 * 2) / 2; // 相对参考时区的整/半小时差
  }

  function clock(ts, tz) {
    const off = offsetAt(ts, tz);
    const local = new Date(ts + off * 60000);
    // 用 UTC getter 读本地墙钟
    return {
      dow: local.getUTCDay(),
      hour: local.getUTCHours(),
      minute: local.getUTCMinutes(),
      y: local.getUTCFullYear(), mo: local.getUTCMonth() + 1, d: local.getUTCDate(),
    };
  }

  function hhmm(h, m) { return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'); }

  // 某个「参考日 + 分钟」对应的 UTC 时间戳
  function tsOfRefDay(refDateStr, minutesOfDay, refTz) {
    // refDateStr: YYYY-MM-DD，按参考时区的 00:00 起算
    const [y, mo, d] = refDateStr.split('-').map(Number);
    const guess = Date.UTC(y, mo - 1, d, 0, 0) + minutesOfDay * 60000;
    // 需要反解：本地墙钟 = guess 时，真实 UTC 是多少
    let ts = guess;
    for (let i = 0; i < 2; i++) {
      const off = offsetAt(ts, refTz);
      ts = guess - off * 60000;
    }
    return ts;
  }

  function dateOfRefDay(refDateStr, minutesOfDay) {
    const [y, mo, d] = refDateStr.split('-').map(Number);
    const t = new Date(Date.UTC(y, mo - 1, d, 0, 0) + minutesOfDay * 60000);
    return t.getUTCFullYear() + '-' + String(t.getUTCMonth() + 1).padStart(2, '0') + '-' + String(t.getUTCDate()).padStart(2, '0');
  }

  /* ---------- 人话 ---------- */

  // 一个钟点有多「好约」：0=深夜 1=勉强 2=合适
  // 规则：8-22 合适；7 与 22-23 勉强；其余深夜
  function hourComfort(hour) {
    if (hour >= 8 && hour < 22) return 2;
    if (hour === 7 || hour === 22 || hour === 23) return 1;
    return 0;
  }

  function comfortText(hour) {
    const c = hourComfort(hour);
    if (c === 2) return '合适';
    if (c === 1) return '勉强';
    if (hour >= 0 && hour < 5) return '深夜';
    return '太早';
  }

  /* ---------- 核心：给一组人，算「会议轮次」的可行度 ---------- */

  // members: [{name, tz}]
  // 返回：{ rows:[{startMin, utcStart, members:[{name, clock, dayShift, comfort, holiday?}], score, ...}], }
  function plan(members, opts) {
    opts = opts || {};
    const refTz = opts.refTz || members[0].tz;
    const refDate = opts.refDate || todayIn(refTz);
    const step = opts.step || 30;            // 候选时刻步长（分钟）
    const windowStart = opts.windowStart != null ? opts.windowStart : 0;
    const windowEnd = opts.windowEnd != null ? opts.windowEnd : 24 * 60;
    const best = opts.best || null;          // 只看分数最高的前 N 个（null=全部）
    const weight = opts.weight || null;      // 可选权重（核心成员 2 分）

    const rows = [];
    for (let m = windowStart; m < windowEnd; m += step) {
      rows.push(evaluate(m, members, refTz, refDate, weight));
    }
    let out = rows;
    if (best != null) {
      out = rows.slice().sort((a, b) => b.score - a.score || a.startMin - b.startMin).slice(0, best);
      out.sort((a, b) => a.startMin - b.startMin);
    }
    return { refTz, refDate, rows: out, all: rows };
  }

  function evaluate(startMin, members, refTz, refDate, weight) {
    const ts = tsOfRefDay(refDate, startMin, refTz);
    const utcStart = ts;
    const refDay = dateOfRefDay(refDate, startMin);
    const detail = [];
    let score = 0, hardScore = 0, worst = 2, deepNight = 0;
    for (const p of members) {
      const c = clock(ts, p.tz);
      const comfort = hourComfort(c.hour);
      // 落在参考日的哪一天
      const localDate = c.y + '-' + String(c.mo).padStart(2, '0') + '-' + String(c.d).padStart(2, '0');
      const dayShift = dayDiff(refDay, localDate);
      const w = weight && weight[p.name] ? weight[p.name] : 1;
      score += comfort * w;
      hardScore += comfort;
      if (comfort < worst) worst = comfort;
      if (comfort === 0) deepNight++;
      detail.push({
        name: p.name, tz: p.tz,
        clock: hhmm(c.hour, c.minute), hour: c.hour,
        comfort, comfortText: comfortText(c.hour),
        dayShift, localDate,
      });
    }
    const maxScore = members.reduce((s, p) => s + 2 * ((weight && weight[p.name]) || 1), 0);
    return {
      startMin, refDate, refClock: hhmm(Math.floor(startMin / 60) % 24, startMin % 60),
      utcStart, utcText: new Date(utcStart).toISOString().slice(0, 16).replace('T', ' ') + 'Z',
      members: detail,
      score, hardScore, maxScore,
      pct: maxScore ? Math.round(score / maxScore * 100) : 0,
      worst, deepNight,
      verdict: verdictText(worst, deepNight),
    };
  }

  function verdictText(worst, deepNight) {
    if (deepNight === 0 && worst === 2) return '完美';
    if (deepNight === 0 && worst >= 1) return '可行';
    if (deepNight <= 1 && worst >= 1) return '凑合';
    return '不推荐';
  }

  function dayDiff(a, b) {
    const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
  }

  function todayIn(tz) {
    const off = offsetAt(Date.now(), tz);
    const d = new Date(Date.now() + off * 60000);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }

  /* ---------- 给候选行拼一句人话 ---------- */

  function summarize(row) {
    const bad = row.members.filter(m => m.comfort === 0);
    const ok = row.members.filter(m => m.comfort === 2).length;
    if (bad.length === 0) return '全员都在清醒时段（' + ok + '/' + row.members.length + ' 人合适）';
    if (bad.length === row.members.length) return '所有人都是深夜，别约了';
    return bad.map(m => m.name + ' 是 ' + m.comfortText).join('、') + '，其余' + (row.members.length - bad.length) + '人可参加';
  }

  /* ---------- 常用时区（给界面下拉用） ---------- */

  const COMMON = [
    ['北京 / 上海', 'Asia/Shanghai'],
    ['东京', 'Asia/Tokyo'],
    ['首尔', 'Asia/Seoul'],
    ['新加坡', 'Asia/Singapore'],
    ['香港', 'Asia/Hong_Kong'],
    ['台北', 'Asia/Taipei'],
    ['孟买', 'Asia/Kolkata'],
    ['迪拜', 'Asia/Dubai'],
    ['莫斯科', 'Europe/Moscow'],
    ['柏林', 'Europe/Berlin'],
    ['巴黎', 'Europe/Paris'],
    ['伦敦', 'Europe/London'],
    ['纽约', 'America/New_York'],
    ['芝加哥', 'America/Chicago'],
    ['洛杉矶', 'America/Los_Angeles'],
    ['圣保罗', 'America/Sao_Paulo'],
    ['悉尼', 'Australia/Sydney'],
    ['奥克兰', 'Pacific/Auckland'],
    ['UTC', 'UTC'],
  ];

  return {
    DAY, zoneOffsetAt, parseFixedOffset, offsetAt, offsetText, clock, hhmm,
    tsOfRefDay, dateOfRefDay, hourComfort, comfortText, plan, evaluate,
    verdictText, dayDiff, todayIn, summarize, COMMON,
  };
});
