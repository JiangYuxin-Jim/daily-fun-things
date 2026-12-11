/* 批量重命名预览核心：给一组文件名 + 规则，算出每一行的 before/after 和风险 */
(function (root) {
  'use strict';

  var RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
  var ILLEGAL = /[<>:"/\\|?*\x00-\x1f]/;

  function splitName(name) {
    var i = name.lastIndexOf('.');
    if (i <= 0) return { stem: name, ext: '' };
    return { stem: name.slice(0, i), ext: name.slice(i) };
  }

  function safeRegExp(pattern, flags) {
    if (!pattern) return { re: null };
    try {
      var f = flags || 'g';
      if (f.indexOf('g') === -1) f += 'g';
      return { re: new RegExp(pattern, f) };
    } catch (e) {
      return { error: e.message };
    }
  }

  /**
   * opts: {
   *   matchPattern, matchFlags, replaceText,
   *   prefix, suffix,
   *   numbering: {enabled, start, step, pad, sep}
   *   caseMode: 'none'|'lower'|'upper'|'title'
   *   spaces: 'none'|'dash'|'underscore'|'remove'
   *   extMode: 'keep'|'lower'|'upper'
   *   onlyRegexChanging: bool
   * }
   */
  function plan(files, opts) {
    opts = opts || {};
    var m = safeRegExp(opts.matchPattern, opts.matchFlags || 'g');
    if (m.error) return { error: '正则语法错误：' + m.error, rows: [] };

    var numbering = opts.numbering || {};
    var start = Number(numbering.start);
    if (!isFinite(start)) start = 1;
    var step = Number(numbering.step);
    if (!isFinite(step) || step === 0) step = 1;
    var pad = Number(numbering.pad);
    if (!isFinite(pad)) pad = 0;
    var sep = numbering.sep || '';

    var rows = [];
    var counter = 0;

    for (var i = 0; i < files.length; i++) {
      var raw = files[i];
      var parts = splitName(raw);
      var ext = parts.ext;
      var after = parts.stem;
      var matched = false;

      if (m.re) {
        m.re.lastIndex = 0;
        matched = m.re.test(after);
        if (matched) {
          m.re.lastIndex = 0;
          after = after.replace(m.re, opts.replaceText == null ? '' : opts.replaceText);
        }
      } else {
        matched = true;
      }

      var skipBare = opts.onlyRegexChanging && m.re && !matched;
      if (!skipBare) {
        if (numbering.enabled) {
          counter += 1;
          var num = start + (counter - 1) * step;
          var s = String(num);
          while (s.length < pad) s = '0' + s;
          after = s + sep + after;
        }
        if (opts.prefix) after = opts.prefix + after;
        if (opts.suffix) after = after + opts.suffix;

        if (opts.spaces === 'dash') after = after.replace(/\s+/g, '-');
        else if (opts.spaces === 'underscore') after = after.replace(/\s+/g, '_');
        else if (opts.spaces === 'remove') after = after.replace(/\s+/g, '');

        if (opts.caseMode === 'lower') after = after.toLowerCase();
        else if (opts.caseMode === 'upper') after = after.toUpperCase();
        else if (opts.caseMode === 'title') after = titleCase(after);
      }

      var nextExt = ext;
      if (ext) {
        if (opts.extMode === 'lower') nextExt = ext.toLowerCase();
        else if (opts.extMode === 'upper') nextExt = ext.toUpperCase();
      }

      if (!after) after = '_';

      var next = after + nextExt;
      var issues = [];
      if (next === raw) issues.push('未变化');
      if (RESERVED.test(splitName(next).stem)) issues.push('Windows 保留名');
      if (ILLEGAL.test(next)) issues.push('含非法字符');
      if (next.length > 255) issues.push('过长');
      if (next.indexOf('.') === 0) issues.push('隐藏文件');

      rows.push({ before: raw, after: next, matched: matched, issues: issues });
    }

    // 冲突检测
    var seen = {};
    for (var j = 0; j < rows.length; j++) {
      var key = rows[j].after.toLowerCase();
      if (seen[key]) {
        rows[j].conflict = true;
        rows[j].issues.push('重名冲突');
        var prev = rows[seen[key] - 1];
        prev.conflict = true;
        if (prev.issues.indexOf('重名冲突') === -1) prev.issues.push('重名冲突');
      } else {
        seen[key] = j + 1;
      }
    }

    var changed = 0;
    for (var k = 0; k < rows.length; k++) if (rows[k].before !== rows[k].after) changed++;

    return { rows: rows, changed: changed, total: rows.length };
  }

  function titleCase(s) {
    return s.replace(/(^|[-\s_.])([a-zA-Z])/g, function (_, p, c) { return p + c.toUpperCase(); });
  }

  function parseText(text) {
    return String(text || '')
      .split(/\r?\n/)
      .map(function (l) { return l.replace(/^\s+|\s+$/g, ''); })
      .filter(function (l) { return l.length > 0; });
  }

  /** 生成重命名命令（预览用，不执行） */
  function commands(rows, shell) {
    var lines = [];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.before === r.after) continue;
      if (shell === 'bash') lines.push('mv -- ' + q(r.before) + ' ' + q(r.after));
      else lines.push('ren ' + dq(r.before) + ' ' + dq(r.after));
    }
    return lines.join('\n');
  }

  function q(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }
  function dq(s) { return '"' + String(s).replace(/"/g, '""') + '"'; }

  var api = { plan: plan, parseText: parseText, commands: commands, splitName: splitName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.RenameCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
