/* 表格裁缝 markdown-table
 * 纯函数逻辑，浏览器 / Node 共用（UMD 轻量封装）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TableTailor = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 1. 解析：粘贴的表格可能是 CSV / TSV / Markdown / 从网页复制的表 ----------
  function splitRows(text) {
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.trim()) continue;
      if (/^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.indexOf('-') >= 0) continue; // markdown 分隔行
      out.push(line);
    }
    return out;
  }

  // 从整段文本里只挑出表格区：连续 >1 行且每行带 | 或以 | 开头/结尾
  function extractTableBlock(text) {
    var all = String(text).replace(/\r\n?/g, '\n').split('\n');
    var best = [], cur = [];
    for (var i = 0; i < all.length; i++) {
      var line = all[i];
      var isRow = line.trim() !== '' && line.indexOf('|') >= 0;
      if (isRow) cur.push(line);
      else {
        if (cur.length > best.length) best = cur;
        cur = [];
      }
    }
    if (cur.length > best.length) best = cur;
    if (best.length >= 2) return best.join('\n');
    return null;
  }

  function detectSeparator(rows) {
    if (!rows.length) return 'tab';
    var first = rows[0];
    if (first.indexOf('\t') >= 0) return 'tab';
    if (first.indexOf('|') >= 0) return 'pipe';
    if (first.indexOf(',') >= 0) return 'comma';
    if (first.indexOf(';') >= 0) return 'semi';
    return 'tab';
  }

  // 逐字符扫描，支持双引号包裹与 "" 转义
  function parseDelimited(line, sep) {
    var cells = [], cur = '', inQ = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (inQ) {
        if (ch === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++; }
          else inQ = false;
        } else cur += ch;
      } else if (ch === '"') {
        inQ = true;
      } else if (ch === sep) {
        cells.push(cur); cur = '';
      } else cur += ch;
    }
    cells.push(cur);
    return cells.map(function (c) { return c.trim(); });
  }

  function parsePipe(line) {
    var PIPE = String.fromCharCode(0) + 'P';
    var s = line.trim();
    if (s.charAt(0) === '|') s = s.slice(1);
    if (s.charAt(s.length - 1) === '|') s = s.slice(0, -1);
    var cells = [], cur = '', inCode = false;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '\\' && s[i + 1] === '|') { cur += PIPE; i++; continue; }
      if (ch === '`') inCode = !inCode;
      if (ch === '|' && !inCode) { cells.push(cur); cur = ''; continue; }
      cur += ch;
    }
    cells.push(cur);
    return cells.map(function (c) { return c.trim().split(PIPE).join('|'); });
  }

  // 返回 { header, body }
  function parse(text) {
    var rows = splitRows(text);
    if (rows.length) {
      var hasTag = rows.some(function (r) { return r.indexOf('```') >= 0; });
      if (hasTag) {
        var block = extractTableBlock(text);
        if (block) rows = splitRows(block);
      }
    }
    if (!rows.length) return { header: [], body: [] };
    var sep = detectSeparator(rows);
    var table = rows.map(function (r) {
      if (sep === 'pipe') return parsePipe(r);
      return parseDelimited(r, sep === 'tab' ? '\t' : sep === 'comma' ? ',' : ';');
    });
    // 找最长列数，短行补空
    var w = 0;
    table.forEach(function (r) { if (r.length > w) w = r.length; });
    table = table.map(function (r) {
      while (r.length < w) r.push('');
      return r;
    });
    return { header: table[0], body: table.slice(1), width: w, separator: sep };
  }

  // ---------- 2. 渲染 ----------
  var CELL_TOKEN = String.fromCharCode(1) + 'PIPE';

  function pad(s, len, align) {
    var n = len - s.length;
    if (n <= 0) return s;
    if (align === 'right') return new Array(n + 1).join(' ') + s;
    if (align === 'center') {
      var l = Math.floor(n / 2), r = n - l;
      return new Array(l + 1).join(' ') + s + new Array(r + 1).join(' ');
    }
    return s + new Array(n + 1).join(' ');
  }

  function sepCell(len, align) {
    // 至少 3 个 -
    var w = Math.max(3, len);
    if (align === 'center' && w <= 3) return ':--:';
    if (align === 'center') return ':' + new Array(w - 1).join('-') + ':';
    if (align === 'right' && w <= 3) return '--:';
    if (align === 'right') return new Array(w).join('-') + ':';
    if (align === 'left' && w <= 3) return ':--';
    if (align === 'left') return ':' + new Array(w).join('-');
    return new Array(w + 1).join('-');
  }

  // 显示宽度：CJK/全角算 2
  function dispWidth(s) {
    var w = 0;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      w += (c >= 0x1100 && (
        c <= 0x115f ||
        (c >= 0x2e80 && c <= 0xa4cf) ||
        (c >= 0xac00 && c <= 0xd7a3) ||
        (c >= 0xf900 && c <= 0xfaff) ||
        (c >= 0xfe30 && c <= 0xfe6f) ||
        (c >= 0xff00 && c <= 0xff60) ||
        (c >= 0xffe0 && c <= 0xffe6) ||
        (c >= 0x1f300 && c <= 0x1f64f) ||
        (c >= 0x1f900 && c <= 0x1f9ff)
      )) ? 2 : 1;
    }
    return w;
  }

  function padDisp(s, target, align) {
    var n = target - dispWidth(vis(s));
    if (n <= 0) return s;
    if (align === 'right') return new Array(n + 1).join(' ') + s;
    if (align === 'center') {
      var l = Math.floor(n / 2), r = n - l;
      return new Array(l + 1).join(' ') + s + new Array(r + 1).join(' ');
    }
    return s + new Array(n + 1).join(' ');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/\n/g, ' ').split('|').join(CELL_TOKEN);
  }

  // 单元格「显示内容」用于宽度计算：转义字符不占显示位
  function vis(s) {
    return String(s == null ? '' : s).replace(/\\./g, '');
  }

  function render(header, body, opts) {
    opts = opts || {};
    var aligns = opts.aligns || [];
    var compact = !!opts.compact;
    var cols = header.length;
    var widths = header.map(function (h, i) {
      var w = dispWidth(vis(esc(h)));
      body.forEach(function (r) {
        var d = dispWidth(vis(esc(r[i])));
        if (d > w) w = d;
      });
      if (compact) w = Math.max(3, w); // 紧凑：只保证分隔行合法
      return w;
    });
    var lines = [];
    function row(cells) {
      var out = [];
      for (var i = 0; i < cols; i++) {
        var c = esc(cells[i]);
        out.push((compact ? c : padDisp(c, widths[i], aligns[i])));
      }
      return '| ' + out.join(' | ') + ' |';
    }
    function finish(line) {
      return line.split(CELL_TOKEN).join('\\|');
    }
    lines.push(finish(row(header)));
    var sepRow = [];
    for (var i = 0; i < cols; i++) sepRow.push(sepCell(widths[i], aligns[i]));
    lines.push('| ' + sepRow.join(' | ') + ' |');
    body.forEach(function (r) { lines.push(finish(row(r))); });
    return lines.join('\n');
  }

  // 列对齐猜测：整列数字 → 右；一个很长的文本列 → 左；其他居中可选
  function guessAligns(header, body) {
    return header.map(function (h, i) {
      var numeric = 0, total = 0;
      body.forEach(function (r) {
        var v = String(r[i] == null ? '' : r[i]).replace(/[,%$¥\s]/g, '');
        if (!v) return;
        total++;
        if (/^-?\d+(\.\d+)?$/.test(v)) numeric++;
      });
      if (total && numeric === total) return 'right';
      return 'left';
    });
  }

  // CSV 转义导出
  function toCSV(header, body) {
    function cell(v) {
      var s = String(v == null ? '' : v);
      if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
      return s;
    }
    var rows = [header].concat(body);
    return rows.map(function (r) { return r.map(cell).join(','); }).join('\n');
  }

  // HTML 表格导出（可选）
  function toHTML(header, body) {
    var h = '<table>\n  <thead><tr>' + header.map(function (x) {
      return '<th>' + escapeHTML(x) + '</th>';
    }).join('') + '</tr></thead>\n  <tbody>\n';
    body.forEach(function (r) {
      h += '    <tr>' + r.map(function (x) {
        return '<td>' + escapeHTML(x) + '</td>';
      }).join('') + '</tr>\n';
    });
    return h + '  </tbody>\n</table>';
  }
  function escapeHTML(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function diff(a, b) {
    if (a === b) return null;
    var la = a.split('\n'), lb = b.split('\n');
    var out = [];
    for (var i = 0; i < Math.max(la.length, lb.length); i++) {
      if (la[i] !== lb[i]) out.push({ line: i + 1, before: la[i], after: lb[i] });
    }
    return out;
  }

  return {
    parse: parse,
    render: render,
    guessAligns: guessAligns,
    toCSV: toCSV,
    toHTML: toHTML,
    dispWidth: dispWidth,
    diff: diff,
    detectSeparator: detectSeparator
  };
});
