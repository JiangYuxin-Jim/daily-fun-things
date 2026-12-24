/* 文本量具 · core.js
 * 量字 / 量行 / 量换行 —— 纯本地、零依赖。
 * 宽字符按显示列宽计算（CJK / 全角 / Emoji 判为 2 列），
 * 顺便揪出：独占一行的中文标点、ASCII 标点的中文用法、缩进混用、行尾残留空白、
 * 制表符不定宽、以及「量完之后这条要在多少列的地方软折」。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Measure = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 字符宽度 ---------------- */

  // 宽字符区间（East Asian Wide / Fullwidth 的主要来源）
  var WIDE_RANGES = [
    [0x1100, 0x115F], [0x2E80, 0x303E], [0x3041, 0x33FF], [0x3400, 0x4DBF],
    [0x4E00, 0x9FFF], [0xA000, 0xA4CF], [0xA960, 0xA97F], [0xAC00, 0xD7A3],
    [0xF900, 0xFAFF], [0xFE10, 0xFE19], [0xFE30, 0xFE6F], [0xFF00, 0xFF60],
    [0xFFE0, 0xFFE6], [0x1F300, 0x1F64F], [0x1F900, 0x1F9FF], [0x20000, 0x3FFFD]
  ];

  // 零宽 / 组合类：不占列
  var ZERO_RANGES = [
    [0x0300, 0x036F], [0x0483, 0x0489], [0x200B, 0x200F], [0x202A, 0x202E],
    [0x2060, 0x206F], [0xFE00, 0xFE0F], [0xFEFF, 0xFEFF], [0x1F3FB, 0x1F3FF]
  ];

  function inRanges(cp, ranges) {
    var lo = 0, hi = ranges.length - 1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      var r = ranges[mid];
      if (cp < r[0]) hi = mid - 1;
      else if (cp > r[1]) lo = mid + 1;
      else return true;
    }
    return false;
  }

  // 单个码点的显示列宽：0 / 1 / 2
  function charWidth(cp) {
    if (cp === 0x09) return 0;              // tab 另算
    if (cp < 0x20 || cp === 0x7F) return 0; // 控制字符
    if (inRanges(cp, ZERO_RANGES)) return 0;
    if (inRanges(cp, WIDE_RANGES)) return 2;
    return 1;
  }

  // 字符串的显示列宽（正确处理代理对）
  function displayWidth(str) {
    var w = 0;
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c >= 0xD800 && c <= 0xDBFF && i + 1 < str.length) {
        var d = str.charCodeAt(i + 1);
        if (d >= 0xDC00 && d <= 0xDFFF) {
          w += charWidth(((c - 0xD800) << 10) + (d - 0xDC00) + 0x10000);
          i++;
          continue;
        }
      }
      if (c === 0x09) { w += 4; continue; } // 制表位统一按 4 列估（见 tabStops）
      w += charWidth(c);
    }
    return w;
  }

  /* ---------------- 行切分 ---------------- */

  // \r\n / \r / \n 都算一次换行；末尾换行不产生空行
  function splitLines(text) {
    var lines = String(text).split(/\r\n|\r|\n/);
    if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
    return lines;
  }

  /* ---------------- 排版体检 ---------------- */

  var PUNCT_CJK = {
    '，': '，', '。': '。', '！': '！', '？': '？', '；': '；', '：': '：',
    '、': '、', '（': '（', '）': '）', '“': '“', '”': '”', '‘': '‘', '’': '’'
  };
  var PUNCT_ASCII_IN_CJK = /[\u4e00-\u9fff][,.;:!?()]|[,.;:!?()][\u4e00-\u9fff]/;
  void PUNCT_ASCII_IN_CJK;

  // 返回体检条目数组：{ level:'err'|'warn'|'info', line:1-based|null, col, msg }
  function lintLines(lines) {
    var list = lines.map(function (l) { return String(l); });
    var out = [];
    var tabLine = -1, crlf = 0, lf = 0;

    for (var i = 0; i < list.length; i++) {
      var ln = list[i];
      var no = i + 1;

      // 1. 行尾空白（含全角空格）
      var trail = ln.match(/[ \t\u3000]+$/);
      if (trail) {
        out.push({ level: 'warn', line: no, col: displayWidth(ln.slice(0, ln.length - trail[0].length)) + 1,
          msg: '行尾残留空白（' + trail[0].length + ' 个）' });
      }

      // 2. 制表符（不定宽）
      if (ln.indexOf('\t') !== -1 && tabLine === -1) tabLine = no;

      // 3. 独占一行的中文标点（最常见的老排版毛病）
      var t = ln.trim();
      if (t.length === 1 && /[\u3000-\u303f\uff00-\uffef，。！？；：、（）“”‘’—…·]/.test(t)) {
        out.push({ level: 'err', line: no, col: 1, msg: '中文标点「' + t + '」独占一行' });
      }
      // 同理：单独一个 ASCII 标点也不该独立成行
      if (t.length === 1 && /[,.!?;:()\[\]"']/.test(t)) {
        out.push({ level: 'err', line: no, col: 1, msg: 'ASCII 标点「' + t + '」独占一行' });
      }

      // 4. 中文夹 ASCII 标点：两侧紧贴汉字，或单独成行
      var m = ln.match(/([\u4e00-\u9fff])[,.;:!?()]|[,.;:!?()]([\u4e00-\u9fff])/);
      if (m) {
        out.push({ level: 'warn', line: no, col: displayWidth(ln.slice(0, m.index)) + 1,
          msg: '中文段落里出现 ASCII 标点「' + m[0].replace(/[\u4e00-\u9fff]/g, '') + '」' });
      }

      // 5. 缩进混用（同一行既有空格又有 tab 开头）
      var ind = ln.match(/^[ \t]+/);
      if (ind && ind[0].indexOf(' ') !== -1 && ind[0].indexOf('\t') !== -1) {
        out.push({ level: 'warn', line: no, col: 1, msg: '缩进里空格与 Tab 混用' });
      }
    }

    if (tabLine !== -1) {
      out.push({ level: 'info', line: tabLine, col: null, msg: '含制表符：列宽按 4 列估算，可能与实际渲染不一致' });
    }

    return { issues: out, hasTab: tabLine !== -1 };
  }

  /* ---------------- 软折：给定列数，一条拆几行 ---------------- */

  // 展示列宽超宽的时间段 / 文本按列折行，返回每个折行片段的起始列
  function wrapAt(str, cols) {
    if (!cols || cols <= 0) return [{ text: str, width: displayWidth(str) }];
    var parts = [], cur = '', curW = 0;
    for (var i = 0; i < str.length; i++) {
      var cp = str.codePointAt(i);
      var len = cp > 0xFFFF ? 2 : 1;
      var w = charWidth(cp);
      if (cp === 0x09) w = 4;
      if (curW + w > cols && cur.length) { parts.push({ text: cur, width: curW }); cur = ''; curW = 0; }
      cur += str.substr(i, len);
      curW += w;
      if (len === 2) i++;
    }
    if (cur.length || !parts.length) parts.push({ text: cur, width: curW });
    return parts;
  }

  /* ---------------- 汇总 ---------------- */

  // 统计整段文本
  function stats(text) {
    var lines = splitLines(text);
    var widths = [], totalW = 0, maxW = 0, maxI = -1, curW = 0;
    var spaces = 0, cjk = 0, ascii = 0, other = 0;

    for (var i = 0; i < lines.length; i++) {
      var w = displayWidth(lines[i]);
      widths.push(w);
      totalW += w;
      if (w > maxW) { maxW = w; maxI = i; }
      if (curW > 0) curW += 1; // 换行本身占一列
      curW += w;
    }

    // 按列统计明细
    var src = String(text);
    for (var j = 0; j < src.length; j++) {
      var c = src.charCodeAt(j);
      if (c === 0x20 || c === 0x3000) spaces++;
      else if (c >= 0x4E00 && c <= 0x9FFF) cjk++;
      else if (c >= 0x20 && c < 0x7F) ascii++;
      else if (c !== 0x0A && c !== 0x0D) other++;
    }

    var lr = lintLines(lines);
    var maxLine = maxI >= 0 ? lines[maxI] : '';

    return {
      text: src,
      lines: lines,
      widths: widths,
      lineCount: lines.length,
      maxWidth: maxW,
      maxLineIndex: maxI,
      maxLine: maxLine,
      avgWidth: lines.length ? Math.round(totalW / lines.length * 10) / 10 : 0,
      displayWidth: curW,          // 整段按显示列算的总宽
      chars: src.length,
      charsNoNL: src.replace(/\r\n|\r|\n/g, '').length,
      spaces: spaces,
      cjk: cjk,
      ascii: ascii,
      other: other,
      hasTab: lr.hasTab,
      issues: lr.issues,
      issueCount: lr.issues.length
    };
  }

  // 单行的折行方案（页面右侧「这条在 40 列处折」用）
  function foldGrid(line, cols) {
    var parts = wrapAt(line, cols);
    return parts;
  }

  return {
    charWidth: charWidth,
    displayWidth: displayWidth,
    splitLines: splitLines,
    lintLines: lintLines,
    wrapAt: wrapAt,
    foldGrid: foldGrid,
    stats: stats
  };
});
