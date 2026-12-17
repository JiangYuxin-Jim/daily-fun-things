/* JSON 定序器 · core.js —— 纯函数，零依赖，浏览器/Node 通用
 * 解决的问题：同一份 JSON 内容，键顺序不同 diff 就全是噪音；手动排序容易漏掉嵌套层级
 * 思路：递归排序——保留「当前层是对象还是数组」的上下文，数组元素里的对象也跟着排，
 *       数字键按数值升序（JS 规范里数字键本来就排最前），其余键按 localeCompare
 *       另带自写错误定位（V8 的错误消息有时不给 position，这里扫描补齐）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JSONSORT = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isIndexKey(k) {
    return /^(0|[1-9]\d*)$/.test(k) && Number(k) < 4294967295;
  }

  function cmpNum(a, b) {
    const ia = isIndexKey(a), ib = isIndexKey(b);
    if (ia && ib) return Number(a) - Number(b);
    if (ia) return -1;
    if (ib) return 1;
    return 0;
  }

  function makeCmp(mode) {
    if (typeof mode === 'function') return mode;
    if (mode === 'desc') return (a, b) => cmpNum(a, b) || b.localeCompare(a, 'zh');
    return (a, b) => cmpNum(a, b) || a.localeCompare(b, 'zh');
  }

  /* ---------- 错误定位 ---------- */

  // 从错误消息里抠 position / line / column（支持多种 Node / 浏览器文案）
  function locateError(text, err) {
    const msg = String((err && err.message) || '');
    let m = /position (\d+)/.exec(msg);
    let pos = m ? Number(m[1]) : -1;
    let line = 0, col = 0;
    m = /line (\d+) column (\d+)/.exec(msg);
    if (m) { line = Number(m[1]); col = Number(m[2]); }
    if (pos < 0 && line > 0) {
      // 由 line/col 反推 pos
      let p = 0, l = 1, c = 1;
      while (p < text.length && l < line) { if (text[p] === '\n') l++; p++; }
      pos = p + (col - 1);
    }
    if (pos < 0) {
      // V8 新版消息可能不带 position：自己扫一遍找第一个「结构不合法」的位置
      pos = guessErrorPos(text);
    }
    if (pos >= 0) {
      let l = 1, c = 1;
      for (let i = 0; i < pos && i < text.length; i++) {
        if (text[i] === '\n') { l++; c = 1; } else c++;
      }
      line = l; col = c;
    }
    return { line, col, pos, msg };
  }

  // 粗略扫描：找到第一个无法继续的字符位置
  function guessErrorPos(text) {
    let i = 0, n = text.length;
    function ws() { while (i < n && /\s/.test(text[i])) i++; }
    function fail() { return i < n ? i : Math.max(0, n - 1); }
    function val() {
      ws();
      if (i >= n) return fail();
      const ch = text[i];
      if (ch === '{') return obj();
      if (ch === '[') return arr();
      if (ch === '"') return str();
      if (text.startsWith('true', i)) { i += 4; return -1; }
      if (text.startsWith('false', i)) { i += 5; return -1; }
      if (text.startsWith('null', i)) { i += 4; return -1; }
      if (ch === '-' || (ch >= '0' && ch <= '9')) return num();
      return fail();
    }
    function str() {
      i++;
      while (i < n) {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === '"') { i += 1; return -1; }
        if (text[i] === '\n') return fail();
        i++;
      }
      return fail();
    }
    function num() {
      const start = i;
      if (text[i] === '-') i++;
      while (i < n && /[0-9]/.test(text[i])) i++;
      if (i === start) return fail();
      return -1;
    }
    function obj() {
      i++; ws();
      if (text[i] === '}') { i++; return -1; }
      while (true) {
        ws();
        if (text[i] !== '"') return fail();
        const r1 = str(); if (r1 >= 0) return r1;
        ws();
        if (text[i] !== ':') return fail();
        i++;
        const r2 = val(); if (r2 >= 0) return r2;
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return -1; }
        return fail();
      }
    }
    function arr() {
      i++; ws();
      if (text[i] === ']') { i++; return -1; }
      while (true) {
        const r = val(); if (r >= 0) return r;
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return -1; }
        return fail();
      }
    }
    const r = val();
    if (r >= 0) return r;
    ws();
    if (i < n) return i; // 尾部有多余字符
    return -1;
  }

  /* ---------- 排序 ---------- */

  function sortValue(v, cmp) {
    if (Array.isArray(v)) return v.map(x => sortValue(x, cmp));
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v).sort(cmp)) out[k] = sortValue(v[k], cmp);
      return out;
    }
    return v;
  }

  function pretty(s, indent) { return JSON.stringify(s, null, indent == null ? 2 : indent); }
  function compact(s) { return JSON.stringify(s); }

  function statsOf(v) {
    let nodes = 0, keys = 0, depth = 0;
    (function walk(x, d) {
      nodes++;
      if (d > depth) depth = d;
      if (Array.isArray(x)) { for (const i of x) walk(i, d + 1); }
      else if (x && typeof x === 'object') {
        const ks = Object.keys(x); keys += ks.length;
        for (const k of ks) walk(x[k], d + 1);
      }
    })(v, 1);
    return { nodes, keys, depth };
  }

  /* ---------- 主入口 ---------- */

  // opts: { indent: 2, mode: 'asc'|'desc'|fn }
  function sortText(text, opts) {
    opts = opts || {};
    const indent = opts.indent == null ? 2 : opts.indent;
    let data;
    try { data = JSON.parse(text); }
    catch (e) {
      const loc = locateError(text, e);
      return { ok: false, error: loc.msg, line: loc.line, col: loc.col, pos: loc.pos };
    }
    const cmp = makeCmp(opts.mode || 'asc');
    const sorted = sortValue(data, cmp);
    const out = indent === 0 ? compact(sorted) : pretty(sorted, indent);
    const before = indent === 0 ? compact(data) : pretty(data, indent);
    return {
      ok: true, data: sorted, raw: data, text: out, before,
      changed: before !== out,
      beforeSize: before.length, afterSize: out.length, delta: out.length - before.length,
      stats: statsOf(sorted),
    };
  }

  // 键顺序体检：哪些对象的键顺序不满足排序规则
  // 路径形如 $.a.b 或 $.arr[0].x
  function auditOrder(text, mode) {
    let data;
    try { data = JSON.parse(text); }
    catch (e) { return { ok: false, error: locateError(text, e).msg }; }
    const cmp = makeCmp(mode || 'asc');
    const bad = [];
    let total = 0, sorted = 0;
    function joinPath(path, key) {
      if (!path) return '$.' + key;
      return path + '.' + key;
    }
    function walk(x, path) {
      if (Array.isArray(x)) {
        for (let idx = 0; idx < x.length; idx++) {
          walk(x[idx], path + '[' + idx + ']');
        }
      } else if (x && typeof x === 'object') {
        const ks = Object.keys(x);
        if (ks.length > 1) {
          total++;
          const want = ks.slice().sort(cmp);
          const ok = ks.every(function (k, i) { return k === want[i]; });
          if (ok) sorted++;
          else bad.push({ path: path || '$', keys: ks, expected: want });
        }
        for (const k of ks) walk(x[k], joinPath(path, k));
      }
    }
    walk(data, '');
    return { ok: true, total, sorted, bad };
  }

  return {
    isIndexKey, makeCmp, sortValue, pretty, compact, sortText,
    locateError, guessErrorPos, statsOf, auditOrder,
  };
});
