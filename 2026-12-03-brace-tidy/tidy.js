/* tidy.js — 粘贴一堆 JSON / body，自动缩进整理成带注释的 Markdown 表格
 * 纯函数：tidy(text, opts) -> { rows, cols, out, warnings, stats }
 * 浏览器挂 window.TidyGen，Node 可 require。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TidyGen = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 1) 从任意文本里提取所有「可解析的 JSON 值」
  //    - 直接整体 parse 成功就用它
  //    - 否则逐字符扫描，找到顶层 {...} / [...] 片段再 parse
  function extractJson(text) {
    const raw = String(text == null ? '' : text).trim();
    if (!raw) return { values: [], warnings: ['输入为空'] };

    try {
      const v = JSON.parse(raw);
      return { values: flatten(v), warnings: [] };
    } catch (e) { /* 继续尝试分段 */ }

    const warnings = [];
    const found = [];
    let depth = 0, start = -1, inStr = false, esc = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === '{' || ch === '[') {
        if (depth === 0) start = i;
        depth++;
      } else if (ch === '}' || ch === ']') {
        if (depth > 0) depth--;
        if (depth === 0 && start >= 0) {
          const frag = raw.slice(start, i + 1);
          try { found.push(...flatten(JSON.parse(frag))); }
          catch (e) { warnings.push('跳过无法解析的片段 @' + start); }
          start = -1;
        }
      }
    }
    if (found.length === 0) warnings.push('没找到可解析的 JSON（支持单个对象或数组）');
    return { values: found, warnings };
  }

  // 2) 把解析结果统一成「对象数组」——一行一条记录
  function flatten(v) {
    if (Array.isArray(v)) return v;
    // 单对象若每个 key 都是对象/数组，视作「key 为 id，值为一行的 map」
    if (v && typeof v === 'object') {
      const keys = Object.keys(v);
      const allObj = keys.length > 0 && keys.every((k) => v[k] && typeof v[k] === 'object');
      if (allObj) return keys.map((k) => Object.assign({ _key: k }, v[k]));
      return [v];
    }
    return [{ _value: v }];
  }

  // 3) 取值展示：null / 对象 / 数组 分别处理，表格不炸
  function cell(v) {
    if (v === undefined) return '';
    if (v === null) return '—';
    if (Array.isArray(v)) return v.map((x) => cell(x)).join(', ');
    if (typeof v === 'object') return JSON.stringify(v);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'string') return v.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
    return String(v);
  }

  function tidy(text, opts) {
    opts = opts || {};
    const { values, warnings } = extractJson(text);
    const rowsRaw = values;
    const colSet = [];
    const seen = Object.create(null);
    rowsRaw.forEach((r) => {
      if (!r || typeof r !== 'object' || Array.isArray(r)) return;
      Object.keys(r).forEach((k) => {
        if (!seen[k]) { seen[k] = true; colSet.push(k); }
      });
    });
    const cols = colSet;
    const rows = rowsRaw.map((r) => {
      const o = {};
      if (Array.isArray(r)) {
        r.forEach((x, i) => { o['#' + (i + 1)] = x; });
        if (!cols.length) cols.push('#' + (i0(r)));
      } else if (r && typeof r === 'object') {
        Object.assign(o, r);
      } else {
        o['value'] = r;
        if (!cols.length) cols.push('value');
      }
      return o;
    });
    // 补齐数组行多出来的列
    rows.forEach((o) => Object.keys(o).forEach((k) => {
      if (!seen[k]) { seen[k] = true; cols.push(k); }
    }));

    const header = opts.header !== false;
    const sep = cols.map((c) => '---');
    const lines = [];
    if (header) {
      lines.push('| ' + cols.map((c) => c.replace(/\|/g, '\\|')).join(' | ') + ' |');
      lines.push('| ' + sep.join(' | ') + ' |');
    }
    rows.forEach((o) => {
      lines.push('| ' + cols.map((c) => cell(o[c])).join(' | ') + ' |');
    });

    return {
      rows,
      cols,
      out: lines.join('\n'),
      warnings,
      stats: { count: rows.length, cols: cols.length },
    };
  }

  // 小工具：给数组行取序号占位
  function i0(r) { return 1; }

  function toCsv(text) {
    const t = tidy(text, { header: false });
    const esc = (s) => {
      const v = cell(s);
      return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    const lines = [t.cols.map(esc).join(',')];
    t.rows.forEach((o) => lines.push(t.cols.map((c) => esc(o[c])).join(',')));
    return lines.join('\n');
  }

  return { tidy, toCsv, extractJson, cell };
});
