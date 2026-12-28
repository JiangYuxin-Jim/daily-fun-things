/* 代理规则判官 · core.js
 * 解析「简写 PAC 规则」并按 PAC 的 FindProxyForURL 语义判定：命中哪条、代理是啥。
 * 纯本地、零依赖；不 eval 任何字符串。
 *
 * 规则语法（一行一条，PAC 经典简写，来自 SwitchyOmega / gfwlist 的常见写法）：
 *
 *   ||example.com            域后缀命中（example.com 及 *.example.com）
 *   |http://example.com/     前缀命中
 *   example.com              子串命中
 *   /regex/                  正则（子串，不分大小写）
 *   @@||ok.com               「白名单」反向排除（命中即直连）
 *   *.google.com             通配符（* 任意字符，? 单字符）
 *   1.2.3.0/24               CIDR（按 IP 字面匹配，也支持域名解析？不——不做 DNS）
 *   example.com:8080         带端口的域匹配
 *   ! 注释
 *
 *   -- 后面是「代理动作」，例如：
 *
 *   ||example.com            → 走默认代理
 *   ||example.com @direct    → 直连（也可单独写 @@ 白名单）
 *   ||example.com @proxy=http://127.0.0.1:7890
 *   ||example.com @proxy=PROXY 127.0.0.1:7890
 *   ||example.com @socks
 *
 * 判定语义（和真实 PAC 一致）：
 *   1. 从上往下扫，第一条命中的规则说了算（首条命中即返回）
 *   2. 白名单（@@ 开头）如果命中了：立刻直连，停止扫描
 *   3. 都没命中 → 走 DEFAULT（默认直连）
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PacRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 正则缓存（`/.../` 规则会重复编译） ---------------- */
  var reCache = Object.create(null);
  function compileRe(pattern, flags) {
    var key = (flags || '') + ':' + pattern;
    if (reCache[key]) return reCache[key];
    var r;
    try { r = new RegExp(pattern, flags || ''); }
    catch (e) { r = null; }
    reCache[key] = r;
    return r;
  }

  /* ---------------- URL 拆解 ---------------- */
  // 把 "https://a.b.com:8443/x?y" 拆成 {scheme, host, port, path, url}
  function parseUrl(u) {
    var s = String(u == null ? '' : u).trim();
    if (!s) return null;
    var m = /^([a-z][a-z0-9+.-]*):\/\//i.exec(s);
    var scheme = m ? m[1].toLowerCase() : '';
    var rest = m ? s.slice(m[0].length) : s;
    var slash = rest.indexOf('/');
    var hostport = slash < 0 ? rest : rest.slice(0, slash);
    var path = slash < 0 ? '/' : rest.slice(slash);
    // 去掉 userinfo
    var at = hostport.lastIndexOf('@');
    if (at >= 0) hostport = hostport.slice(at + 1);
    var host = hostport, port = '';
    var cm = /^(.*):(\d+)$/.exec(hostport);
    if (cm) { host = cm[1]; port = cm[2]; }
    host = host.replace(/^\[|\]$/g, '');
    return {
      url: s,
      scheme: scheme,
      host: host.toLowerCase(),
      port: port || (scheme === 'https' ? '443' : scheme === 'http' ? '80' : ''),
      path: path
    };
  }

  /* ---------------- IP / CIDR ---------------- */
  function ipToInt(ip) {
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(ip || '').trim());
    if (!m) return null;
    var n = 0;
    for (var i = 1; i <= 4; i++) {
      var v = parseInt(m[i], 10);
      if (v > 255) return null;
      n = n * 256 + v;
    }
    return n;
  }

  // "1.2.3.0/24" → {base, mask, bits}；不合法返回 null
  function parseCidr(s) {
    var m = /^([0-9.]+)\/(\d{1,2})$/.exec(String(s || '').trim());
    if (!m) return null;
    var base = ipToInt(m[1]);
    var bits = parseInt(m[2], 10);
    if (base == null || bits < 0 || bits > 32) return null;
    var mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0;
    return { base: base >>> 0, mask: mask >>> 0, bits: bits };
  }

  function inCidr(ipInt, cidr) {
    return ((ipInt & cidr.mask) >>> 0) === ((cidr.base & cidr.mask) >>> 0);
  }

  /* ---------------- 通配符 → 正则 ---------------- */
  function wildcardToRe(pat) {
    var out = '';
    for (var i = 0; i < pat.length; i++) {
      var c = pat[i];
      if (c === '*') out += '.*';
      else if (c === '?') out += '.';
      else out += c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    return '^' + out + '$';
  }

  /* ---------------- 规则解析 ---------------- */
  // 单行 → {kind, value, negate, action, raw, line}
  function parseRule(line, lineNo) {
    var raw = String(line == null ? '' : line);
    var s = raw.trim();
    if (!s) return null;
    if (s.charAt(0) === '#' || s.charAt(0) === '!' || s.slice(0, 2) === '//') return null;

    // 动作后缀： " ... @direct" / " ... @proxy=xxx" / " ... @socks"
    var action = 'proxy';
    var at = s.lastIndexOf(' @');
    if (at >= 0) {
      var tail = s.slice(at + 1).trim();
      s = s.slice(0, at).trim();
      action = tail.replace(/^@+/, '');
    }

    var negate = false;
    if (s.slice(0, 2) === '@@') { negate = true; s = s.slice(2).trim(); }

    var kind = 'substr';
    var value = s;

    if (s.slice(0, 2) === '||') { kind = 'suffix'; value = s.slice(2); }
    else if (s.charAt(0) === '|') { kind = 'prefix'; value = s.slice(1); }
    else if (s.charAt(0) === '/' && s.lastIndexOf('/') > 0) {
      kind = 'regex';
      value = s.slice(1, s.lastIndexOf('/'));
    }
    else if (s.indexOf('*') >= 0 || s.indexOf('?') >= 0) { kind = 'wildcard'; }
    else if (parseCidr(s)) { kind = 'cidr'; }

    // 带端口的域名/地址： example.com:8080 或 1.2.3.4:8080
    var pm = /^([^\/]+):(\d+)$/.exec(value);
    var port = null;
    if (pm && (kind === 'suffix' || kind === 'substr' || kind === 'prefix')) {
      port = pm[2];
      value = pm[1];
    }

    // 去掉 value 里前导的斜杠，便于比较
    var v = value.replace(/^\/*/, '');
    var hostLike = v.replace(/^\.+/, '').toLowerCase();

    return {
      kind: kind,
      value: value,
      hostLike: hostLike,
      port: port,
      regexSource: kind === 'regex' ? value : null,
      negate: negate,
      action: action,
      raw: raw,
      line: lineNo
    };
  }

  function parseRules(text) {
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var r = parseRule(lines[i], i + 1);
      if (r) out.push(r);
    }
    return out;
  }

  /* ---------------- 单条规则匹配 ---------------- */
  // 返回 {hit:boolean, why:string}
  function matchRule(rule, target) {
    // target: parseUrl 结果
    if (!rule || !target) return { hit: false, why: '' };
    var host = target.host || '';
    var norm = host.replace(/^www\./, '');
    var url = target.url;
    var port = target.port;

    if (rule.port && String(port) !== String(rule.port)) {
      return { hit: false, why: '端口不符（规则 ' + rule.port + ' / 实际 ' + (port || '-') + '）' };
    }

    switch (rule.kind) {
      case 'suffix': {
        var d = rule.hostLike;
        if (!d) return { hit: false, why: '' };
        // 支持 example.com / example.com/path（带路径时按前缀比）
        var slashAt = d.indexOf('/');
        if (slashAt > 0) {
          var want = d.slice(0, slashAt), rest = d.slice(slashAt);
          if (host === want || host.slice(-want.length - 1) === '.' + want) {
            var u2 = (target.scheme ? target.scheme + '://' : '//') + host + (port ? ':' + port : '') + target.path;
            if (u2.indexOf(rest) >= 0) return { hit: true, why: '域后缀 + 路径命中 ' + rest };
            return { hit: false, why: '域命中但路径不符（要 ' + rest + '）' };
          }
          return { hit: false, why: '' };
        }
        var okDomain = host === d || host.slice(-d.length - 1) === '.' + d;
        return { hit: okDomain, why: okDomain ? '域后缀命中 ' + d : '' };
      }
      case 'prefix': {
        // |http://example.com/ 表前缀；|https: 这种也当 URL 前缀
        var p = rule.value;
        var u3 = url;
        // 目标里若没有 scheme，补一个以便比较
        var hit = u3.slice(0, p.length) === p;
        if (!hit && (/^https?:/.test(p))) {
          // 允许 www. 的宽松比较
          hit = u3.replace(/^https?:\/\/www\./, 'https://') .slice(0, p.replace(/:\/\/www\./, '://').length) === p;
        }
        return { hit: hit, why: hit ? '前缀命中 ' + p : '' };
      }
      case 'regex': {
        var re = compileRe(rule.regexSource, 'i');
        if (!re) return { hit: false, why: '正则无效' };
        var m = re.exec(url);
        return { hit: !!m, why: m ? '正则命中「' + m[0] + '」' : '' };
      }
      case 'wildcard': {
        var wre = compileRe(wildcardToRe(rule.value), 'i');
        if (!wre) return { hit: false, why: '通配符无效' };
        var hitW = wre.test(host) || wre.test(url);
        return { hit: hitW, why: hitW ? '通配符命中 ' + rule.value : '' };
      }
      case 'cidr': {
        var cidr = parseCidr(rule.value);
        var ip = ipToInt(host);
        if (!cidr || ip == null) return { hit: false, why: ip == null ? '目标不是 IP' : '' };
        var hitC = inCidr(ip, cidr);
        return { hit: hitC, why: hitC ? 'CIDR 命中 ' + rule.value : '' };
      }
      case 'substr':
      default: {
        if (!rule.value) return { hit: false, why: '' };
        var sub = rule.value.toLowerCase();
        var hay = url.toLowerCase();
        var hitS = hay.indexOf(sub) >= 0;
        return { hit: hitS, why: hitS ? '子串命中 ' + rule.value : '' };
      }
    }
  }

  /* ---------------- 动作解释 ---------------- */
  // "direct" / "proxy" / "proxy=http://127.0.0.1:7890" / "socks" / "socks5://..." / "PROXY 127.0.0.1:7890"
  function describeAction(action) {
    var a = String(action || 'proxy').trim();
    var low = a.toLowerCase();
    if (low === 'direct' || low === 'direct://' || low === 'd') {
      return { type: 'direct', label: '直连', detail: 'DIRECT' };
    }
    if (low === 'proxy' || low === '') {
      return { type: 'proxy', label: '代理', detail: 'PROXY（默认）' };
    }
    if (low === 'socks' || low === 'socks5') {
      return { type: 'socks', label: 'SOCKS', detail: 'SOCKS5' };
    }
    var m = /^(?:proxy|socks5?|http|https)\s*=\s*(.+)$/i.exec(a);
    if (m) {
      return { type: /socks/i.test(a) ? 'socks' : 'proxy', label: '代理', detail: m[1].trim() };
    }
    var m2 = /^(?:PROXY|SOCKS5?|HTTP|HTTPS)\s+(.+)$/i.exec(a);
    if (m2) {
      return { type: /socks/i.test(a) ? 'socks' : 'proxy', label: '代理', detail: m2[1].trim() };
    }
    // 裸地址当作代理地址
    if (/[:.\/]/.test(a)) return { type: 'proxy', label: '代理', detail: a };
    return { type: 'proxy', label: '代理', detail: a };
  }

  /* ---------------- 主判定 ---------------- */
  // 返回 { url, target, verdict: 'direct'|'proxy'|'none', action, rule (命中的规则|null),
  //        trace: [{rule, hit, negate, skipWhy}], summary }
  function evaluate(text, url, opts) {
    opts = opts || {};
    var rules = typeof text === 'string' ? parseRules(text) : (text || []);
    var target = typeof url === 'string' ? parseUrl(url) : url;

    var trace = [];
    var winner = null;

    if (!target) {
      return {
        url: url, target: null, verdict: 'none', action: 'direct',
        actionInfo: describeAction('direct'), rule: null, trace: [], summary: '地址为空或无法解析'
      };
    }

    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      var m = matchRule(r, target);
      // 白名单命中：立刻直连，短路
      if (m.hit && r.negate) {
        trace.push({ rule: r, hit: true, why: m.why, verdict: 'direct(白名单)', shortCircuit: true });
        // 后面的规则都不看了（PAC 语义：白名单先返回 DIRECT）
        for (var k = i + 1; k < rules.length; k++) {
          trace.push({ rule: rules[k], hit: false, why: '白名单已在第 ' + r.line + ' 行短路', skipped: true });
        }
        return {
          url: url, target: target, verdict: 'direct', action: 'direct',
          actionInfo: describeAction('direct'), rule: r, trace: trace,
          summary: '白名单（@@）命中第 ' + r.line + ' 行 → 直连，停止扫描'
        };
      }
      trace.push({ rule: r, hit: m.hit, why: m.why, verdict: m.hit ? describeAction(r.action).label : '' });
      if (m.hit && !winner) {
        winner = r;
        // 首条命中的普通规则说了算
        for (var j = i + 1; j < rules.length; j++) {
          trace.push({ rule: rules[j], hit: false, why: '已被第 ' + r.line + ' 行抢先命中', skipped: true });
        }
        break;
      }
    }

    var actionInfo = winner ? describeAction(winner.action) : describeAction(opts.defaultAction || 'direct');
    var verdict = winner ? (actionInfo.type === 'direct' ? 'direct' : 'proxy') : 'direct';
    var summary;
    if (winner) {
      summary = '第 ' + winner.line + ' 行命中（' + winner.kind + ' ' + winner.raw.replace(/^@+/, '').trim() +
        '）→ ' + actionInfo.label + (actionInfo.detail && actionInfo.detail !== actionInfo.label ? '（' + actionInfo.detail + '）' : '');
    } else {
      summary = '没有规则命中 → 走默认：' + actionInfo.label;
    }
    return {
      url: url, target: target, verdict: verdict, action: winner ? winner.action : (opts.defaultAction || 'direct'),
      actionInfo: actionInfo, rule: winner, trace: trace, summary: summary
    };
  }

  /* ---------------- 批量：多个 URL 一起判 ---------------- */
  function evaluateMany(text, urls, opts) {
    var rules = typeof text === 'string' ? parseRules(text) : (text || []);
    return (urls || []).map(function (u) {
      var r = evaluate(rules, u, opts);
      r.input = u;
      return r;
    });
  }

  /* ---------------- 规则体检 ---------------- */
  // 找出：永远被前面规则遮住的规则、无效正则、CIDR 写错、重复值
  function lintRules(text) {
    var rules = parseRules(text);
    var issues = [];
    var seen = Object.create(null);

    // 简单遮蔽检测：同 kind + 同 value，前一条相同 → 后一条永远轮不到
    for (var i = 0; i < rules.length; i++) {
      var r = rules[i];
      if (r.kind === 'regex') {
        var re = compileRe(r.regexSource, 'i');
        if (!re) issues.push({ line: r.line, level: 'error', msg: '正则表达式写错了，这条永远不命中', rule: r });
      }
      if (r.value === '') {
        issues.push({ line: r.line, level: 'error', msg: '规则值为空（会匹配所有）', rule: r });
      }
      var sig = r.kind + '|' + r.value + '|' + (r.port || '') + '|' + (r.negate ? 'neg' : 'pos');
      if (seen[sig] !== undefined) {
        issues.push({ line: r.line, level: 'warn', msg: '和第 ' + seen[sig] + ' 行重复，永远轮不到', rule: r });
      } else {
        seen[sig] = r.line;
      }
      // 域后缀 vs 其子域的通配符（eg: ||a.com 与 ||b.a.com）
      if (r.kind === 'suffix' && !r.negate) {
        for (var j = 0; j < i; j++) {
          var p = rules[j];
          if (p.kind === 'suffix' && !p.negate && p.value && r.value) {
            if (r.value === p.value.replace(/^\*?\.?/, '') ||
                r.value.slice(-p.value.length - 1) === '.' + p.value) {
              issues.push({ line: r.line, level: 'warn', msg: '被第 ' + p.line + ' 行的 ||' + p.value + ' 覆盖（子域已命中），这条多余', rule: r });
              break;
            }
          }
        }
      }
      if (r.kind === 'cidr' && !parseCidr(r.value)) {
        issues.push({ line: r.line, level: 'error', msg: 'CIDR 写法不对：' + r.value, rule: r });
      }
  }
    return issues;
  }

  return {
    parseUrl: parseUrl,
    parseCidr: parseCidr,
    ipToInt: ipToInt,
    parseRules: parseRules,
    matchRule: matchRule,
    describeAction: describeAction,
    evaluate: evaluate,
    evaluateMany: evaluateMany,
    lintRules: lintRules
  };
});
