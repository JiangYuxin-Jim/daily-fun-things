/* env-lint 核心逻辑：解析 .env 文本，给出问题清单与规范化结果。
   纯函数，不依赖 DOM，方便 Node 自检。 */
(function (root) {
  'use strict';

  // 合法 key：字母或下划线开头，后面可跟字母数字下划线
  var KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

  // 常见「看起来像值但其实是危险字符」的集合
  function hasSpace(v) { return /(^|\s)\s|\s$/.test(v) || /\s/.test(v); }

  function unquote(v) {
    // 返回 { value, quoted, quote }
    if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') {
      return { value: v.slice(1, -1).replace(/\\n/g, '\n').replace(/\\"/g, '"'), quoted: true, quote: '"' };
    }
    if (v.length >= 2 && v[0] === "'" && v[v.length - 1] === "'") {
      return { value: v.slice(1, -1), quoted: true, quote: "'" };
    }
    return { value: v, quoted: false, quote: '' };
  }

  /**
   * lint(text) 返回：
   * {
   *   vars: [{ key, value, raw, line, quoted, empty, secret }],
   *   issues: [{ line, level:'err'|'warn'|'info', code, msg, fix }],
   *   normalized: string,   // 规范化后的 .env 文本
   *   summary: { total, ok, missing }
   * }
   */
  function lint(text) {
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    var vars = [];
    var issues = [];
    var seen = Object.create(null); // key -> 首次出现的行号
    var sample = Object.create(null); // key -> 用于示例的占位

    lines.forEach(function (raw, i) {
      var ln = i + 1;
      var line = raw.replace(/\r$/, '');
      var trimmed = line.trim();

      // 空行 / 注释
      if (trimmed === '') return;
      if (trimmed[0] === '#') {
        if (/^#\s*$/.test(line) && /\s+$/.test(line)) {
          issues.push({ line: ln, level: 'info', code: 'COMMENT_SPACE', msg: '注释行末尾有多余空白', fix: line.replace(/\s+$/, '') });
        }
        return;
      }

      // 1) export 前缀：shell 能用，但很多 dotenv 解析器不支持
      var hadExport = false;
      var work = trimmed;
      if (/^export\s+/.test(work)) {
        hadExport = true;
        work = work.replace(/^export\s+/, '');
        issues.push({
          line: ln, level: 'warn', code: 'EXPORT_PREFIX',
          msg: '`export` 前缀多数 dotenv 库不识别，会被当成键名',
          fix: work
        });
      }

      // 2) 没有等号
      var eq = work.indexOf('=');
      if (eq < 0) {
        issues.push({ line: ln, level: 'err', code: 'NO_EQ', msg: '这一行不是 KEY=VALUE，缺少等号', fix: '' });
        return;
      }

      var rawKey = work.slice(0, eq);
      var rawVal = work.slice(eq + 1);
      var key = rawKey.trim();
      var keyNoSpace = rawKey; // 保留原始，用于判断键内空格

      // 3) 键名问题
      var keyBad = false;
      if (rawKey !== key) {
        issues.push({ line: ln, level: 'err', code: 'KEY_SPACE', msg: '`=` 前面有空格，部分库会把空格算进键名', fix: key + '=' + rawVal });
        keyBad = true;
      }
      if (!KEY_RE.test(key)) {
        issues.push({ line: ln, level: 'err', code: 'KEY_INVALID', msg: '键名 `' + key + '` 不合法（只能用字母/数字/下划线，且不能以数字开头）', fix: '' });
        keyBad = true;
      } else if (key !== key.toUpperCase()) {
        issues.push({ line: ln, level: 'warn', code: 'KEY_LOWER', msg: '环境变量惯例全大写，`' + key + '` 建议改为 `' + key.toUpperCase() + '`', fix: '' });
      } else if (/^(?:.*_)*[A-Z]*[a-z]/.test(key)) {
        issues.push({ line: ln, level: 'info', code: 'KEY_MIXED', msg: '键名大小写混用，容易在不同 shell 下出错' });
      }

      // 4) 重复键
      if (seen[key]) {
        issues.push({ line: ln, level: 'warn', code: 'DUP_KEY', msg: '`' + key + '` 已在第 ' + seen[key] + ' 行定义，后定义会覆盖前者', fix: '' });
      } else {
        seen[key] = ln;
      }

      // 5) 值问题
      var val = rawVal;
      var uq = unquote(val.trim());
      var value = uq.value;
      var quoted = uq.quoted;

      if (!quoted) {
        // 未加引号的值里出现空格（dotenv 会截断）
        if (/^\s/.test(val) && /\S/.test(val)) {
          issues.push({ line: ln, level: 'warn', code: 'VAL_LEAD_SPACE', msg: '值前有空格，多数解析器会把它保留，建议写成 `KEY=value` 或用引号', fix: key + '=' + value });
        }
        if (/[#]/.test(val) && !/^\S*#/.test(val.trim() === '' ? '' : '')) {
          // 值里出现 # 且前面有空格 → 会被当成注释开头
          if (/\s#/.test(val)) {
            issues.push({ line: ln, level: 'err', code: 'HASH_COMMENT', msg: '值里有 ` #`，dotenv 会把 # 之后当注释吞掉；若要保留请加引号', fix: key + '="' + value.trim() + '"' });
          }
        }
        if (/\s/.test(value.trim()) && /\s/.test(value)) {
          issues.push({ line: ln, level: 'warn', code: 'VAL_SPACE', msg: '未加引号的值含空格，容易被截断；建议用双引号包裹', fix: key + '="' + value.trim() + '"' });
        }
      }

      if (value === '' && !quoted) {
        issues.push({ line: ln, level: 'err', code: 'EMPTY_VAL', msg: '值为空（`' + key + '=`），运行时可能拿到空字符串或 undefined', fix: key + '=__TODO__' });
      }

      // 6) 疑似把机密泄露在会被提交的位置 + 弱默认
      if (/(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE|ACCESS_KEY)/.test(key) && value) {
        if (/^(changeme|change_me|xxxx+|todo|test|123456|password|your[-_]?key|example)$/i.test(value.trim())) {
          issues.push({ line: ln, level: 'warn', code: 'WEAK_SECRET', msg: '`' + key + '` 看起来是示例占位值，别把占位值带进生产', fix: '' });
        }
      }

      vars.push({
        key: key, value: value, raw: raw,
        line: ln, quoted: quoted, empty: value === '',
        secret: /(PASSWORD|PASSWD|SECRET|TOKEN|KEY|PRIVATE)/.test(key),
        hasExport: hadExport
      });
    });

    // 规范化：去 export、修空格、统一 KEY=VALUE、空行保留、注释原样、末尾去空行
    var outLines = [];
    vars.forEach(function (v) {
      var emitted = v.key + '=' + normalizeValue(v.value);
      outLines.push(emitted);
    });
    // 规范化时把注释也带上（按原顺序简单合并：重扫一遍）
    var normalized = buildNormalized(lines);

    var total = vars.length;
    var empties = vars.filter(function (v) { return v.empty; }).length;

    return {
      vars: vars,
      issues: issues.sort(function (a, b) { return a.line - b.line; }),
      normalized: normalized,
      summary: {
        total: total,
        lines: lines.length,
        errors: issues.filter(function (x) { return x.level === 'err'; }).length,
        warns: issues.filter(function (x) { return x.level === 'warn'; }).length,
        empty: empties
      }
    };
  }

  function normalizeValue(v) {
    if (v === '') return '';
    // 需要引号：含空格、#、引号、空串
    if (/^\s|\s$/.test(v) || /[\s#"'=]/.test(v)) {
      return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
    }
    return v;
  }

  function buildNormalized(lines) {
    var out = [];
    lines.forEach(function (raw) {
      var line = raw.replace(/\r$/, '');
      var t = line.trim();
      if (t === '') { out.push(''); return; }
      if (t[0] === '#') { out.push(t); return; }
      var work = t.replace(/^export\s+/, '');
      var eq = work.indexOf('=');
      if (eq < 0) return; // 坏行丢弃
      var key = work.slice(0, eq).trim();
      if (!KEY_RE.test(key)) return;
      var val = work.slice(eq + 1).trim();
      var uq = unquote(val);
      out.push(key.toUpperCase() + '=' + normalizeValue(uq.value));
    });
    // 去掉首尾连续空行
    while (out.length && out[0] === '') out.shift();
    while (out.length && out[out.length - 1] === '') out.pop();
    return out.join('\n');
  }

  // 生成示例 .env.example：键保留，值替换成占位
  function toExample(text) {
    var res = lint(text);
    var out = ['# 由 env-lint 生成：只保留键名，敏感值已抹除'];
    var done = Object.create(null);
    res.vars.forEach(function (v) {
      if (done[v.key]) return;
      done[v.key] = 1;
      var placeholder = v.secret ? 'your_' + v.key.toLowerCase() + '_here' : (v.empty ? '' : v.value.replace(/./g, function (c) { return /\s/.test(c) ? c : (c === '0' ? '0' : 'x'); }));
      out.push(v.key + '=' + (v.secret ? placeholder : (v.empty ? '' : '')));
    });
    return out.join('\n') + '\n';
  }

  // 导出 dotenv 风格的 shell 片段（source 用）
  function toShell(text) {
    var res = lint(text);
    var out = ['# source 这个文件即可 export 到当前 shell'];
    var done = Object.create(null);
    res.vars.forEach(function (v) {
      if (done[v.key]) return;
      done[v.key] = 1;
      out.push('export ' + v.key + '=' + shellQuote(v.value));
    });
    return out.join('\n') + '\n';
  }

  function shellQuote(v) {
    return "'" + String(v).replace(/'/g, "'\\''") + "'";
  }

  // 对某个真实值做「脱敏预览」：长串只留首尾
  function mask(v) {
    if (!v) return v;
    if (v.length <= 6) return v[0] + '***';
    return v.slice(0, 3) + '***' + v.slice(-2);
  }

  var api = { lint: lint, toExample: toExample, toShell: toShell, mask: mask, normalizeValue: normalizeValue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EnvLint = api;
})(this);
