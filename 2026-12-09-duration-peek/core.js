/**
 * duration-peek · 时长解析核心
 *
 * 为什么不只用一条大正则？
 * 实测 V8 对「开头 lookbehind + 可变长交替」的全局扫描会漏匹配（「1h30m」只认出 1h，
 * 「两小时三十分钟」只认出两小时）。而用「捕获前导字符」的写法又会因为 consume 了
 * 分隔符而吃掉下一段的起点。最终选择：手工游标扫描 —— 可预测、可调试、绝不吞片段。
 */
(function (root) {
  'use strict';

  var DAY = 86400000, H = 3600000, M = 60000, S = 1000;

  // 单位表：字符串 → 毫秒。长单位在前，保证「毫秒」先于「秒」、「分钟」先于「分」
  var UNITS = [
    ['毫秒', 1], ['milliseconds', 1], ['millisecond', 1], ['msecs', 1], ['msec', 1], ['ms', 1],
    ['秒钟', S], ['seconds', S], ['second', S], ['secs', S], ['sec', S], ['秒', S], ['s', S],
    ['分钟', M], ['minutes', M], ['minute', M], ['mins', M], ['min', M], ['分', M], ['m', M],
    ['小时', H], ['钟头', H], ['hours', H], ['hour', H], ['hrs', H], ['hr', H], ['h', H], ['点', H], ['钟', H],
    ['天', DAY], ['days', DAY], ['day', DAY], ['d', DAY], ['日', DAY],
    ['星期', 7 * DAY], ['礼拜', 7 * DAY], ['weeks', 7 * DAY], ['week', 7 * DAY], ['wks', 7 * DAY], ['wk', 7 * DAY], ['周', 7 * DAY], ['w', 7 * DAY],
    ['个月', 30 * DAY], ['months', 30 * DAY], ['month', 30 * DAY], ['mos', 30 * DAY], ['mo', 30 * DAY], ['月', 30 * DAY],
    ['years', 365 * DAY], ['year', 365 * DAY], ['yrs', 365 * DAY], ['yr', 365 * DAY], ['年', 365 * DAY], ['y', 365 * DAY]
  ].sort(function (a, b) { return b[0].length - a[0].length; });

  var CN_D = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  var CN_M = { '十': 10, '百': 100, '千': 1000 };

  function isDigit(c) { return c >= '0' && c <= '9'; }
  function isLetter(c) { return /[A-Za-z]/.test(c); }
  function isCnNum(c) { return CN_D[c] !== undefined || CN_M[c] !== undefined; }
  function isBoundary(c) { return !c || isLetter(c) || isDigit(c) || isCnNum(c); }

  function cnToNumber(s) {
    if (!s) return NaN;
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    var section = 0, num = 0, seen = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      if (CN_D[ch] !== undefined) { num = CN_D[ch]; seen = true; }
      else if (CN_M[ch] !== undefined) {
        if (num === 0 && CN_M[ch] === 10) num = 1; // 「十五」
        section += num * CN_M[ch]; num = 0; seen = true;
      } else return NaN;
    }
    return seen ? section + num : NaN;
  }

  // 在 pos 处尝试读单位；返回 {unit, ms, len} 或 null。要求单位前后是合法边界。
  function matchUnit(src, pos) {
    for (var i = 0; i < UNITS.length; i++) {
      var u = UNITS[i][0];
      if (src.substr(pos, u.length).toLowerCase() !== u) continue;
      var after = src.charAt(pos + u.length);
      // 英文单位后面不能紧跟字母（hours 不该被 h 抢）；中文单位无需此限制
      if (/^[a-z]/.test(u) && isLetter(after)) continue;
      return { unit: u, ms: UNITS[i][1], len: u.length };
    }
    return null;
  }

  // 读数字：阿拉伯（含小数）或中文数字
  function matchNumber(src, pos) {
    var i = pos;
    if (isDigit(src.charAt(i))) {
      while (isDigit(src.charAt(i))) i++;
      if (src.charAt(i) === '.' && isDigit(src.charAt(i + 1))) {
        i++;
        while (isDigit(src.charAt(i))) i++;
      }
      return { value: parseFloat(src.slice(pos, i)), len: i - pos, raw: src.slice(pos, i) };
    }
    while (isCnNum(src.charAt(i))) i++;
    if (i === pos) return null;
    var raw = src.slice(pos, i);
    var v = cnToNumber(raw);
    return isNaN(v) ? null : { value: v, len: i - pos, raw: raw };
  }

  function parse(input) {
    if (input == null) return { ok: false, error: '输入为空' };
    var src = String(input).trim();
    if (!src) return { ok: false, error: '输入为空' };

    var parts = [], ms = 0, i = 0, n = src.length;

    while (i < n) {
      var c = src.charAt(i);

      // 跳过空白与分隔符
      if (/\s/.test(c) || ',，、+;；/|'.indexOf(c) >= 0) { i++; continue; }

      // ① 时钟形式 HH:MM[:SS]
      var clock = src.slice(i).match(/^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?(?![\d:.])/);
      if (clock && (i === 0 || isBoundary(src.charAt(i - 1)))) {
        var cv = ((parseInt(clock[1], 10) * 60 + parseInt(clock[2], 10)) * 60 + (clock[3] ? parseInt(clock[3], 10) : 0)) * 1000;
        parts.push({ raw: clock[0], ms: cv, unit: '时:分:秒' });
        ms += cv; i += clock[0].length; continue;
      }

      // ② 数字 / 半 + 单位
      var start = i;
      var num = null, half = false;

      if (c === '半') { half = true; i++; }
      else {
        num = matchNumber(src, i);
        if (!num) { i++; continue; } // 认不出，前进一个字
        i += num.len;
      }
      // 吃掉中间的「个」和空白
      while (i < n && (/\s/.test(src.charAt(i)) || src.charAt(i) === '个')) i++;
      // 「一 个 半 小时」里的「半」
      if (!half && src.charAt(i) === '半') { half = true; i++; while (i < n && /\s/.test(src.charAt(i))) i++; }

      var u = matchUnit(src, i);
      if (!u) {
        // 不是单位，退回这个片段的起点后 +1，避免死循环
        i = start + 1;
        continue;
      }
      i += u.len;

      var pureHalf = half && !num; // 「半天」「半小时」= 0.5，而不是 1.5
      var value = num ? num.value : (pureHalf ? 0 : 1);
      if (half) value += 0.5;
      var add = value * u.ms;
      parts.push({ raw: src.slice(start, i).trim(), ms: add, unit: u.unit });
      ms += add;
    }

    if (parts.length === 0) {
      // ③ 裸数字 → 按秒
      var bare = src.match(/(^|[^\w.])(\d+(?:\.\d+)?)(?![\w.])/);
      if (bare) {
        var bv = parseFloat(bare[2]) * 1000;
        parts.push({ raw: bare[2], ms: bv, unit: '（无单位，按秒）' });
        ms += bv;
      }
    }

    if (parts.length === 0) return { ok: false, error: '没认出时长片段，试试 1h30m / 两小时 / 90s / 1:30' };

    return { ok: true, ms: ms, parts: parts, human: humanize(ms), breakdown: breakdown(ms), meta: derive(ms) };
  }

  function pad(v, w) { v = String(v); while (v.length < (w || 2)) v = '0' + v; return v; }

  function humanize(ms) {
    if (!isFinite(ms)) return '—';
    if (ms === 0) return '0 秒';
    var neg = ms < 0; ms = Math.abs(ms);
    if (ms >= DAY) {
      var d = Math.floor(ms / DAY), rem = ms % DAY;
      return (neg ? '-' : '') + d + ' 天' + (rem ? ' ' + humanize(rem) : '');
    }
    if (ms < S) return (neg ? '-' : '') + Math.round(ms) + ' 毫秒';
    var h = Math.floor(ms / H), mi = Math.floor((ms % H) / M), ss = Math.floor((ms % M) / S), r = Math.round(ms % S);
    var out = [];
    if (h) out.push(h + ' 小时');
    if (mi) out.push(mi + ' 分钟');
    if (ss) out.push(ss + ' 秒');
    if (r) out.push(r + ' 毫秒');
    return (neg ? '-' : '') + out.join(' ');
  }

  function breakdown(ms) {
    var abs = Math.abs(ms);
    var msPart = Math.floor(abs % S);
    var secTotal = Math.floor(abs / S);
    var sec = secTotal % 60;
    var minTotal = Math.floor(secTotal / 60);
    var mi = minTotal % 60;
    var hTotal = Math.floor(minTotal / 60);
    var h = hTotal % 24;
    var d = Math.floor(hTotal / 24);
    var iso = 'P' + (d ? d + 'D' : '');
    var t = (h ? h + 'H' : '') + (mi ? mi + 'M' : '') + (sec ? sec + 'S' : '');
    iso += t ? 'T' + t : (d ? '' : 'T0S');
    return {
      hhmmss: pad(hTotal) + ':' + pad(mi) + ':' + pad(sec),
      humanClock: pad(hTotal) + ':' + pad(mi) + ':' + pad(sec) + (msPart ? '.' + pad(msPart, 3) : ''),
      days: d, hours: h, minutes: mi, seconds: sec, millis: msPart,
      totalSeconds: abs / 1000,
      en: [d ? d + 'd' : '', h ? h + 'h' : '', mi ? mi + 'm' : '', sec ? sec + 's' : ''].filter(Boolean).join(' ') || '0s',
      iso: iso
    };
  }

  function derive(ms) {
    var sec = ms / 1000;
    return {
      seconds: sec,
      frames30: Math.round(ms / (1000 / 30)),
      frames60: Math.round(ms / (1000 / 60)),
      heartbeats: Math.round(sec / 0.8),
      readWords: Math.round((sec / 60) * 200),
      pomodoros: Math.round((sec / 1500) * 100) / 100
    };
  }

  var api = { parse: parse, humanize: humanize, breakdown: breakdown, cnToNumber: cnToNumber };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DurationPeek = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
