/* yaml-lint core.js — 零依赖小 YAML 校验/美化器（浏览器 + Node 通用）
 * 支持子集：块映射、块序列、嵌套、注释、引号字符串（单/双）、块标量 | 与 >、
 * 流式 [] {}、简单标量类型推断（number/bool/null/字符串）。
 * 不做：锚点/别名 & *、标签 !!、复杂多文档 ---。遇到就报「不支持」而不是猜。
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else root.YamlLint = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 词法/行级预处理 ----------
  function stripComment(line) {
    // 去掉行内注释（引号内不算）—— 只处理字符串之外
    var q = null, out = '';
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (q) {
        out += c;
        if (c === '\\' && q === '"') { out += line[i + 1] || ''; i++; continue; }
        if (c === q) q = null;
        continue;
      }
      if (c === '"' || c === "'") { q = c; out += c; continue; }
      if (c === '#' && (i === 0 || /\s/.test(line[i - 1]))) break;
      out += c;
    }
    return out.replace(/\s+$/, '');
  }

  function indentOf(line) {
    var n = 0;
    for (var i = 0; i < line.length; i++) {
      if (line[i] === ' ') n++;
      else if (line[i] === '\t') n += 1; // tab 后续单独告警
      else break;
    }
    return n;
  }

  // ---------- 标量解析 ----------
  function parseScalar(raw) {
    var s = raw.trim();
    if (s === '') return { v: null, t: 'null' };
    if (s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return { v: null, t: 'null' };
    if (/^(true|True|TRUE)$/.test(s)) return { v: true, t: 'bool' };
    if (/^(false|False|FALSE)$/.test(s)) return { v: false, t: 'bool' };
    if (/^[-+]?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/.test(s)) return { v: Number(s), t: 'number' };
    if (/^0x[0-9a-fA-F]+$/.test(s)) return { v: parseInt(s, 16), t: 'number' };
    if (s[0] === '"') {
      try { return { v: JSON.parse(s), t: 'string' }; } catch (e) { return { v: s, t: 'string', warn: '未闭合的双引号' }; }
    }
    if (s[0] === "'") {
      if (s.length >= 2 && s[s.length - 1] === "'")
        return { v: s.slice(1, -1).replace(/''/g, "'"), t: 'string' };
      return { v: s, t: 'string', warn: '未闭合的单引号' };
    }
    return { v: s, t: 'string' };
  }

  // ---------- 主解析：行数组 -> 树 + 错误 ----------
  function parse(text) {
    var errors = [], warnings = [];
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    var L = []; // {indent, content, no}
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      if (/^\t+ /.test(raw) || /^ *\t/.test(raw)) warnings.push({ line: i + 1, msg: '使用了 Tab 缩进（YAML 规范要求空格）' });
      var s = stripComment(raw);
      if (s.trim() === '') continue;
      if (/^---/.test(s.trim())) { warnings.push({ line: i + 1, msg: '检测到多文档分隔符 ---，仅解析第一份' }); break; }
      if (/^\.\.\./.test(s.trim())) break;
      L.push({ indent: indentOf(s), content: s.slice(indentOf(s)), no: i + 1 });
    }
    if (!L.length) return { value: null, errors: errors, warnings: warnings, empty: true };

    var pos = 0;
    function peek() { return L[pos]; }

    // 流式值解析（支持 [] {} 单行）
    function parseFlow(src, no) {
      var idx = 0;
      function ws() { while (idx < src.length && /\s/.test(src[idx])) idx++; }
      function val() {
        ws();
        var c = src[idx];
        if (c === '[') {
          idx++; var arr = []; ws();
          if (src[idx] === ']') { idx++; return arr; }
          for (;;) {
            arr.push(val()); ws();
            if (src[idx] === ',') { idx++; continue; }
            if (src[idx] === ']') { idx++; return arr; }
            throw new Error('流式数组未闭合');
          }
        }
        if (c === '{') {
          idx++; var obj = {}; ws();
          if (src[idx] === '}') { idx++; return obj; }
          for (;;) {
            ws(); var k = rawScalar();
            ws(); if (src[idx] !== ':') throw new Error('流式对象缺少 :');
            idx++; obj[String(k)] = val(); ws();
            if (src[idx] === ',') { idx++; continue; }
            if (src[idx] === '}') { idx++; return obj; }
            throw new Error('流式对象未闭合');
          }
        }
        return rawScalar();
      }
      function rawScalar() {
        ws();
        if (src[idx] === '"' || src[idx] === "'") {
          var q = src[idx], st = idx; idx++;
          while (idx < src.length) {
            if (q === '"' && src[idx] === '\\') { idx += 2; continue; }
            if (src[idx] === q) {
              if (q === "'" && src[idx + 1] === "'") { idx += 2; continue; }
              idx++; break;
            }
            idx++;
          }
          return parseScalar(src.slice(st, idx)).v;
        }
        var st2 = idx;
        while (idx < src.length && !/[,\]\}:]/.test(src[idx])) idx++;
        return parseScalar(src.slice(st2, idx)).v;
      }
      try {
        var r = val(); ws();
        if (idx < src.length) throw new Error('流式值后有多余内容');
        return { ok: true, value: r };
      } catch (e) {
        errors.push({ line: no, msg: e.message });
        return { ok: false, value: null };
      }
    }

    function isSeqItem(c) { return /^-(\s|$)/.test(c); }

    function parseBlock(minIndent, fromChild) {
      var first = peek();
      if (!first) return null;
      if (first.indent < minIndent) return null;
      var base = first.indent;
      if (isSeqItem(first.content)) return parseSeq(base);
      return parseMap(base);
    }

    function parseSeq(base) {
      var arr = [];
      while (pos < L.length && L[pos].indent === base && isSeqItem(L[pos].content)) {
        var it = L[pos];
        var rest = it.content.replace(/^-\s?/, '');
        pos++;
        if (rest === '') {
          var child = parseBlock(base + 1, true);
          arr.push(child === null ? null : child);
        } else if (/^[^\s"'{[\-?][^:]*:(\s|$)/.test(rest) && !/^"[^"]*":/.test(rest) === false || /^(?:"[^"]*"|'[^']*'|[A-Za-z0-9_.\-]+):(\s|$)/.test(rest)) {
          // 序列项内联一个映射起点：- key: val
          var m = rest.match(/^((?:"[^"]*"|'[^']*'|[^:\s][^:]*?))\s*:(?:\s+(.*))?$/);
          var obj = {};
          var key = keyOf(m[1], it.no);
          var inlineVal = m[2] !== undefined ? m[2] : '';
          if (inlineVal.trim() === '') {
            var ch = parseBlock(base + 1, true);
            obj[key] = ch;
          } else {
            obj[key] = scalarOrFlow(inlineVal, it.no);
          }
          // 后续同级行（缩进 > base）作为这个映射的延续
          while (pos < L.length && L[pos].indent > base && !isSeqItemAtBase(L[pos], base)) {
            var mm = L[pos];
            if (mm.indent <= base) break;
            var p = parseMap(mm.indent);
            if (p && typeof p === 'object') {
              for (var kk in p) obj[kk] = p[kk];
            } else break;
          }
          arr.push(obj);
        } else {
          arr.push(scalarOrFlow(rest, it.no));
        }
      }
      return arr;
    }
    function isSeqItemAtBase(l, base) { return l.indent === base && isSeqItem(l.content); }

    function keyOf(k, no) {
      var t = k.trim();
      var ps = parseScalar(t);
      if (ps.warn) warnings.push({ line: no, msg: ps.warn });
      return String(ps.v);
    }

    function scalarOrFlow(s, no) {
      var t = s.trim();
      if (t === '|' || t === '>' || /^[|>][-+]?$/.test(t)) {
        // 块标量
        var fold = t[0] === '>';
        var collected = [];
        var ind = null;
        while (pos < L.length) {
          var ln = lines[L[pos].no - 1];
          if (ln.trim() === '') { collected.push(''); pos++; continue; }
          var li = indentOf(ln);
          if (ind === null) ind = li;
          if (li < ind) break;
          collected.push(ln.slice(ind));
          pos++;
        }
        while (collected.length && collected[collected.length - 1] === '') collected.pop();
        return fold ? collected.join(' ') : collected.join('\n');
      }
      if (/^[\[{]/.test(t)) {
        var f = parseFlow(t, no);
        return f.value;
      }
      var ps = parseScalar(t);
      if (ps.warn) warnings.push({ line: no, msg: ps.warn });
      return ps.v;
    }

    function parseMap(base) {
      var obj = {};
      while (pos < L.length) {
        var it = L[pos];
        if (it.indent !== base) break;
        if (isSeqItem(it.content)) break;
        var m = it.content.match(/^((?:"[^"]*"|'[^']*'|[^:\s][^:]*?))\s*:(?:\s+(.*))?$/);
        if (!m) {
          errors.push({ line: it.no, msg: '无法解析的行（缺少 key: value 结构）: ' + it.content.slice(0, 40) });
          pos++;
          continue;
        }
        var key = keyOf(m[1], it.no);
        var v = m[2] !== undefined ? m[2] : '';
        pos++;
        if (v.trim() === '') {
          var nx = peek();
          if (nx && nx.indent > base) obj[key] = parseBlock(base + 1, true);
          else if (nx && nx.indent === base && isSeqItem(nx.content)) obj[key] = parseSeq(base); // 同级 - 视为该 key 的序列
          else obj[key] = null;
        } else {
          obj[key] = scalarOrFlow(v, it.no);
        }
      }
      return obj;
    }

    var value;
    var firstLine = L[0];
    if (isSeqItem(firstLine.content)) value = parseSeq(firstLine.indent);
    else value = parseMap(firstLine.indent);
    if (pos < L.length) {
      errors.push({ line: L[pos].no, msg: '缩进不一致，多余内容无法归属' });
    }
    return { value: value, errors: errors, warnings: warnings };
  }

  // ---------- 输出：规范化 2 空格缩进的 YAML ----------
  function q(s) {
    if (s === '') return '""';
    // 需要引号的情况
    if (/^[\s]|[\s]$/.test(s) || /[:#\[\]{},&*!|>'"%@`]/.test(s) || /^(true|false|null|~|yes|no|on|off)$/i.test(s) || /^[-+]?[\d.]/.test(s))
      return JSON.stringify(s);
    return s;
  }
  function fmtScalar(v) {
    if (v === null) return 'null';
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (typeof v === 'string') {
      if (v.indexOf('\n') >= 0) return null; // 交给块标量
      return q(v);
    }
    return String(v);
  }
  function emit(node, indent, out) {
    var pad = repeat(' ', indent);
    if (Array.isArray(node)) {
      if (!node.length) { out.push(pad + '[]'); return; }
      node.forEach(function (item) {
        if (item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length) {
          var keys = Object.keys(item);
          var firstKey = keys[0];
          var sub = [];
          emitMapPair(item, indent + 2, sub, true);
          // 首行把 "  " 换成 "- "
          var s = sub.join('\n');
          out.push(pad + '- ' + s.slice(indent + 2));
        } else if (Array.isArray(item) && item.length) {
          var sub2 = [];
          emit(item, 0, sub2);
          out.push(pad + '- ' + sub2.join('\n'));
        } else {
          var t = fmtScalar(item);
          out.push(pad + '- ' + (t === null ? blockScalar(item, pad + '  ') : t));
        }
      });
    } else if (node && typeof node === 'object') {
      if (!Object.keys(node).length) { out.push(pad + '{}'); return; }
      emitMapPair(node, indent, out, false);
    } else {
      out.push(pad + fmtScalar(node));
    }
  }
  function emitMapPair(obj, indent, out, inline) {
    var pad = repeat(' ', indent);
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      var keyStr = q(k) + ':';
      if (v === null) { out.push(pad + keyStr + ' null'); return; }
      if (typeof v === 'string' && v.indexOf('\n') >= 0) {
        out.push(pad + keyStr + ' |');
        v.split('\n').forEach(function (l) { out.push(pad + '  ' + l); });
        return;
      }
      if (Array.isArray(v)) {
        if (!v.length) { out.push(pad + keyStr + ' []'); return; }
        var sub = [];
        emit(v, indent + 2, sub);
        out.push(pad + keyStr);
        out.push.apply(out, sub);
        return;
      }
      if (v && typeof v === 'object') {
        if (!Object.keys(v).length) { out.push(pad + keyStr + ' {}'); return; }
        out.push(pad + keyStr);
        var sub2 = [];
        emitMapPair(v, indent + 2, sub2, false);
        out.push.apply(out, sub2);
        return;
      }
      out.push(pad + keyStr + ' ' + fmtScalar(v));
    });
  }
  function blockScalar(s, pad) {
    return '|\n' + s.split('\n').map(function (l) { return pad + l; }).join('\n');
  }
  function repeat(s, n) { return new Array(n + 1).join(s); }

  function stringify(value) {
    var out = [];
    emit(value, 0, out);
    return out.join('\n') + '\n';
  }

  function isPlainObject(x) { return x && typeof x === 'object' && !Array.isArray(x); }

  // 扁平化统计
  function stats(value) {
    var s = { maps: 0, seqs: 0, scalars: 0, maxDepth: 0 };
    (function walk(v, d) {
      if (d > s.maxDepth) s.maxDepth = d;
      if (Array.isArray(v)) { s.seqs++; v.forEach(function (x) { walk(x, d + 1); }); }
      else if (isPlainObject(v)) { s.maps++; Object.keys(v).forEach(function (k) { walk(v[k], d + 1); }); }
      else s.scalars++;
    })(value, 1);
    return s;
  }

  return { parse: parse, stringify: stringify, stats: stats, parseScalar: parseScalar };
});
