/* cron 表达式计算器 · core.js
 * 纯函数，无依赖；浏览器 <script> 与 Node require 两用。
 * 支持 5 段（分 时 日 月 周）与 6 段（秒 分 时 日 月 周）；周 0-7（0/7=周日），月份 1-12 或 JAN-DEC，星期 SUN-SAT。
 * 支持 *  ,  -  /  ；支持 @yearly @annually @monthly @weekly @daily @midnight @hourly。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CronNext = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MONTH_NAMES = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  const DOW_NAMES = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
  const ALIAS = {
    '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *', '@monthly': '0 0 1 * *',
    '@weekly': '0 0 * * 0', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@hourly': '0 * * * *'
  };
  const WEEKDAY_CN = ['日', '一', '二', '三', '四', '五', '六'];

  // ---------- 解析 ----------
  function parseField(text, name, min, max, names, allowSeven) {
    // 返回 { set: Set<number>, text, wild: bool }
    const set = new Set();
    const raw = text.trim();
    if (!raw) throw new Error('字段「' + name + '」为空');
    let wild = false;
    for (const part of raw.split(',')) {
      if (part === '') throw new Error('字段「' + name + '」有空逗号段：' + raw);
      let base = part, step = 1, hasStep = false;
      if (part.indexOf('/') >= 0) {
        const bits = part.split('/');
        if (bits.length !== 2) throw new Error('字段「' + name + '」步进写法不对：' + part);
        base = bits[0];
        if (!/^\d+$/.test(bits[1]) || Number(bits[1]) === 0) throw new Error('字段「' + name + '」步进必须是正整数：' + part);
        step = Number(bits[1]); hasStep = true;
      }
      let lo, hi;
      if (base === '*') { lo = min; hi = max; wild = true; }
      else if (base.indexOf('-') >= 0) {
        const ab = base.split('-');
        if (ab.length !== 2) throw new Error('字段「' + name + '」范围写法不对：' + part);
        lo = one(ab[0], name, min, max, names, allowSeven);
        hi = one(ab[1], name, min, max, names, allowSeven);
        if (lo > hi) throw new Error('字段「' + name + '」范围倒置：' + part + '（' + lo + ' > ' + hi + '）');
      } else {
        lo = one(base, name, min, max, names, allowSeven);
        hi = hasStep ? max : lo;
      }
      if (hasStep && base !== '*' && base.indexOf('-') < 0 && hi === max && lo === max) {
        // 形如 5/2 等价于 5-最大值/2（与常见实现一致）
      }
      for (let v = lo; v <= hi; v += step) set.add(v);
    }
    if (allowSeven && set.has(7)) { set.delete(7); set.add(0); }
    return { set, text: raw, wild: raw === '*' };
  }

  function one(tok, name, min, max, names, allowSeven) {
    const up = String(tok).toUpperCase();
    if (names && Object.prototype.hasOwnProperty.call(names, up)) return names[up];
    if (!/^-?\d+$/.test(tok)) throw new Error('字段「' + name + '」无法识别：' + tok);
    const v = Number(tok);
    const cap = allowSeven && v === 7 ? 7 : max;
    if (v < min || v > cap) {
      throw new Error('字段「' + name + '」超出范围：' + tok + '（允许 ' + min + '-' + max + (allowSeven ? '，7 也算周日' : '') + '）');
    }
    return v;
  }

  function parse(expr) {
    let src = String(expr == null ? '' : expr).trim().replace(/\s+/g, ' ');
    if (!src) throw new Error('表达式为空');
    if (src[0] === '@') {
      const k = src.toLowerCase();
      if (!ALIAS[k]) throw new Error('不认识的别名：' + src);
      src = ALIAS[k];
    }
    const rawFields = src.split(' ');
    let withSeconds = false;
    if (rawFields.length === 6) withSeconds = true;
    else if (rawFields.length !== 5) throw new Error('需要 5 段（分 时 日 月 周）或 6 段（秒 分 时 日 月 周），当前 ' + rawFields.length + ' 段：' + src);
    const f = withSeconds
      ? { sec: parseField(rawFields[0], '秒', 0, 59), min: parseField(rawFields[1], '分', 0, 59), hour: parseField(rawFields[2], '时', 0, 23), dom: parseField(rawFields[3], '日', 1, 31), mon: parseField(rawFields[4], '月', 1, 12, MONTH_NAMES), dow: parseField(rawFields[5], '周', 0, 6, DOW_NAMES, true) }
      : { sec: null, min: parseField(rawFields[0], '分', 0, 59), hour: parseField(rawFields[1], '时', 0, 23), dom: parseField(rawFields[2], '日', 1, 31), mon: parseField(rawFields[3], '月', 1, 12, MONTH_NAMES), dow: parseField(rawFields[4], '周', 0, 6, DOW_NAMES, true) };
    // 日/周 语义：两者都不是 * 时是 OR；某一个是 * 时用另一个
    const domWild = rawFields[withSeconds ? 3 : 2].trim() === '*';
    const dowWild = rawFields[withSeconds ? 5 : 4].trim() === '*';
    return { src, rawFields, withSeconds, fields: f, domWild, dowWild };
  }

  // ---------- 匹配 ----------
  function dayMatches(p, d) {
    const dom = p.fields.dom.set.has(d.getDate());
    const dow = p.fields.dow.set.has(d.getDay());
    if (p.domWild && p.dowWild) return true;
    if (p.domWild) return dow;
    if (p.dowWild) return dom;
    return dom || dow;
  }

  function timeMatches(p, d) {
    return p.fields.min.set.has(d.getMinutes()) && p.fields.hour.set.has(d.getHours());
  }

  // 给定起点（含该时刻之后的第一个匹配点），找下一个匹配的分钟级时刻；最多向后扫 days 天
  function next(from, parsed, opts) {
    const maxDays = (opts && opts.maxDays) || 366 * 5;
    const start = new Date(from.getTime());
    start.setSeconds(0, 0);
    let cur = new Date(start.getTime());
    if (!timeMatches(parsed, cur)) cur = new Date(cur.getTime() + 60000);
    const limit = cur.getTime() + maxDays * 86400000;
    const hours = [...parsed.fields.hour.set].sort((a, b) => a - b);
    const mins = [...parsed.fields.min.set].sort((a, b) => a - b);
    while (cur.getTime() <= limit) {
      const y = cur.getFullYear(), mo = cur.getMonth(), d = cur.getDate();
      if (parsed.fields.mon.set.has(mo + 1) && dayMatches(parsed, cur)) {
        const h0 = cur.getHours(), m0 = cur.getMinutes();
        for (const h of hours) {
          if (h < h0) continue;
          for (const m of mins) {
            if (h === h0 && m < m0) continue;
            return new Date(y, mo, d, h, m, 0, 0);
          }
        }
      }
      cur = new Date(y, mo, d + 1, 0, 0, 0, 0);
    }
    return null;
  }

  function nextN(from, expr, n) {
    const parsed = typeof expr === 'string' ? parse(expr) : expr;
    const out = [];
    let cur = from;
    for (let i = 0; i < n; i++) {
      const nx = next(cur, parsed);
      if (!nx) break;
      out.push(nx);
      cur = new Date(nx.getTime() + 60000);
    }
    return out;
  }

  // 某天是否会被触发（只按日/月）
  function firesOnDay(p, d) {
    return p.fields.mon.set.has(d.getMonth() + 1) && dayMatches(p, d);
  }

  // ---------- 人话 ----------
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function fmt(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function fmtTime(d) { return pad(d.getHours()) + ':' + pad(d.getMinutes()); }

  function list(nums) { return nums.map(String).join('、'); }
  function compact(nums) {
    // 连续区间折叠：1,2,3,5 → 1-3,5
    const a = [...nums].sort((x, y) => x - y);
    const out = []; let i = 0;
    while (i < a.length) {
      let j = i;
      while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
      out.push(j - i >= 2 ? a[i] + '-' + a[j] : a.slice(i, j + 1).join(','));
      i = j + 1;
    }
    return out.join(',');
  }

  function dowLabel(set) {
    const a = [...set].sort((x, y) => x - y);
    const out = []; let i = 0;
    while (i < a.length) {
      let j = i;
      while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
      for (let k = i; k <= j; k++) out.push(WEEKDAY_CN[a[k]]);
      i = j + 1;
    }
    return out.join('、');
  }

  function humanize(expr) {
    const p = parse(expr);
    const f = p.fields;
    const hs = [...f.hour.set].sort((a, b) => a - b);
    const ms = [...f.min.set].sort((a, b) => a - b);
    const ds = [...f.dom.set].sort((a, b) => a - b);
    const mos = [...f.mon.set].sort((a, b) => a - b);
    const ws = [...f.dow.set].sort((a, b) => a - b);
    let time;
    if (hs.length === 24 && ms.length === 60) time = '每分钟';
    else if (hs.length === 24) time = '每小时的第 ' + compact(ms) + ' 分';
    else if (ms.length === 1 && hs.length === 1) time = pad(hs[0]) + ':' + pad(ms[0]);
    else if (ms.length === 1) time = '每天 ' + compact(hs).split(',').map(s => s.indexOf('-') >= 0 ? s + ' 点' : s + ' 点').join('、') + ' 整（' + pad(ms[0]) + ' 分）';
    else time = compact(hs) + ' 点的第 ' + compact(ms) + ' 分';
    let day;
    if (p.domWild && p.dowWild) day = '每天';
    else if (p.dowWild) day = '每月 ' + compact(ds) + ' 日';
    else if (p.domWild) day = '每周' + dowLabel(f.dow.set);
    else day = '每月 ' + compact(ds) + ' 日 或 每周' + dowLabel(f.dow.set);
    let mon = (mos.length === 12 && mos.every((v, i) => v === i + 1)) ? '' : '（仅 ' + compact(mos) + ' 月）';
    let out = day + mon + ' ' + time;
    if (f.sec) out = '（含秒）' + out + '，秒：' + compact([...f.sec.set].sort((a, b) => a - b));
    return out;
  }

  // ---------- 体检 ----------
  function lint(expr) {
    const issues = [];
    const src = String(expr || '').trim().replace(/\s+/g, ' ');
    let p;
    try { p = parse(expr); } catch (e) {
      return { fatal: e.message, issues };
    }
    const f = p.fields;
    const raw = p.rawFields;
    const di = p.withSeconds ? 3 : 2, wi = p.withSeconds ? 5 : 4;
    if (/^0?\s*$/.test(src)) issues.push({ level: 'red', title: '空表达式', detail: '没写任何内容' });
    if (/\*\/1\b/.test(src)) issues.push({ level: 'amber', title: '步进 1 无意义', detail: '*/1 等价于 *，删掉更清楚' });
    if (!p.domWild && !p.dowWild && raw[di].trim() !== '*' && raw[wi].trim() !== '*') {
      issues.push({ level: 'amber', title: '日和周同时受限 = OR 而非 AND', detail: '「' + raw[di] + ' 日 且 ' + raw[wi] + ' 周」并不是同时满足，而是任一个满足就触发（很多人会记错）' });
    }
    if (f.dom.set.has(31) && !(f.mon.set.size >= 1)) { /* 月全选 */ }
    const monthsWithNoDay = [];
    const skippedSome = [];
    let has31 = f.dom.set.has(31);
    const monList = [...f.mon.set].sort((a, b) => a - b);
    for (const m of monList) {
      const maxDay = new Date(2024, m, 0).getDate();
      const ds2 = [...f.dom.set];
      if (!ds2.some(d => d <= maxDay)) monthsWithNoDay.push({ m, maxDay });
      else if (ds2.some(d => d > maxDay)) skippedSome.push({ m, maxDay, days: ds2.filter(d => d > maxDay) });
    }
    if (!p.domWild) {
      if (monthsWithNoDay.length === monList.length) {
        issues.push({ level: 'red', title: '整个表达式永远不会触发', detail: monthsWithNoDay.map(x => x.m + ' 月最多只有 ' + x.maxDay + ' 日').join('；') });
      } else if (skippedSome.length) {
        issues.push({ level: 'amber', title: '这些月份会静默跳过若干日期', detail: skippedSome.map(x => x.m + ' 月没有 ' + x.days.join('/') + ' 日').join('；') });
      } else if (monthsWithNoDay.length) {
        issues.push({ level: 'amber', title: '这些月份永远不会触发', detail: monthsWithNoDay.map(x => x.m + ' 月最多只有 ' + x.maxDay + ' 日').join('；') });
      }
    }
    if (Math.min(...f.min.set) < 5 && Math.max(...f.min.set) > 55 && f.min.set.size > 40) {
      issues.push({ level: 'amber', title: '触发频率过高', detail: '一分钟内会跑多次，可能把机器压满' });
    }
    if (!f.sec && f.min.set.size === 60 && f.hour.set.size === 24) {
      issues.push({ level: 'amber', title: '每分钟都跑', detail: '确认真的需要这么频繁？日志和资源消耗会很大' });
    }
    if (f.hour.set.size === 1 && f.hour.set.has(0) && f.min.set.size === 1 && f.min.set.has(0)) {
      // 零点触发：夏令时/日历跳变
      issues.push({ level: 'info', title: '固定在 00:00', detail: '很多系统在午夜做日切，容易撞车；考虑错开几分钟（如 00:05）' });
    }
    if (f.hour.set.size === 24 && f.min.set.size === 1) {
      issues.push({ level: 'info', title: '整点触发', detail: '每小时整点是最拥挤的时刻，建议错开（如 17 分）' });
    }
    if (raw.some(s => s.length > 1 && s[0] === '0' && /^\d+$/.test(s) && !/^0$/.test(s))) {
      issues.push({ level: 'info', title: '前导零', detail: '字段里的 07 这类写法部分 cron 实现不认，建议写 7' });
    }
    if (f.dow.set.has(7)) issues.push({ level: 'info', title: '7 表示周日', detail: '部分实现只认 0 表示周日，稳妥写法是 0' });
    if (p.withSeconds) issues.push({ level: 'info', title: '6 段表达式', detail: '秒级调度只有部分系统（如 Quartz、部分云平台）支持，标准 crontab 只吃 5 段' });
    return { fatal: null, issues, parsed: p };
  }

  return {
    parse, next, nextN, firesOnDay, humanize, lint, fmt, fmtTime, compact,
    dayMatches, timeMatches, isCronDay: dayMatches,
    _internal: { parseField, ALIAS }
  };
});
