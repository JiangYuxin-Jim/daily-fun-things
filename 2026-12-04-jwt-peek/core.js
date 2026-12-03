/* JWT 窥探镜 · 核心逻辑（零依赖，可单独跑测试） */
(function (root) {
  'use strict';

  function b64urlDecode(str) {
    var s = String(str).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin;
    if (typeof atob === 'function') {
      bin = atob(s);
    } else {
      bin = Buffer.from(s, 'base64').toString('binary');
    }
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function b64urlEncodeText(str) {
    var bytes = new TextEncoder().encode(str);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    var b64 = typeof btoa === 'function'
      ? btoa(bin)
      : Buffer.from(bytes).toString('base64');
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function parse(token) {
    var t = String(token || '').trim().replace(/^Bearer\s+/i, '').replace(/["'`]/g, '').trim();
    if (!t) throw new Error('空的 token');
    var parts = t.split('.');
    if (parts.length < 2) throw new Error('不是 JWT：至少要有点分隔的 2 段（header.payload[.signature]）');
    if (parts.length > 3) throw new Error('不是 JWT：段数为 ' + parts.length + '，应为 3（或未签名的 2 段）');
    var header, payload, headerRaw, payloadRaw;
    try {
      headerRaw = b64urlDecode(parts[0]);
      header = JSON.parse(headerRaw);
    } catch (e) {
      throw new Error('header 段解不开：' + e.message);
    }
    try {
      payloadRaw = b64urlDecode(parts[1]);
      payload = JSON.parse(payloadRaw);
    } catch (e) {
      throw new Error('payload 段解不开：' + e.message);
    }
    return {
      token: t,
      header: header,
      payload: payload,
      signature: parts[2] || '',
      signed: parts.length === 3 && parts[2].length > 0,
      headerRaw: headerRaw,
      payloadRaw: payloadRaw
    };
  }

  var CLAIM_LABELS = {
    iss: '签发者 iss',
    sub: '主体 sub',
    aud: '受众 aud',
    exp: '过期时间 exp',
    nbf: '生效时间 nbf',
    iat: '签发时间 iat',
    jti: '唯一标识 jti',
    scope: '权限 scope',
    scp: '权限 scp',
    email: '邮箱 email',
    name: '姓名 name',
    roles: '角色 roles',
    role: '角色 role',
    client_id: '客户端 client_id'
  };

  function fmtTime(sec) {
    if (typeof sec !== 'number' || !isFinite(sec)) return '—';
    var ms = sec < 1e11 ? sec * 1000 : sec;
    var d = new Date(ms);
    if (isNaN(d.getTime())) return '—';
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function humanDuration(sec) {
    var s = Math.round(Math.abs(sec));
    var d = Math.floor(s / 86400); s -= d * 86400;
    var h = Math.floor(s / 3600); s -= h * 3600;
    var m = Math.floor(s / 60); s -= m * 60;
    var out = [];
    if (d) out.push(d + ' 天');
    if (h) out.push(h + ' 小时');
    if (m) out.push(m + ' 分');
    if (!d && !h) out.push(s + ' 秒');
    return out.join(' ');
  }

  /* 返回 claim 列表：{ key, label, value, pretty, kind, level, note } */
  function describeClaims(parsed, nowSec) {
    var now = typeof nowSec === 'number' ? nowSec : Math.floor(Date.now() / 1000);
    var p = parsed.payload || {};
    var order = ['iss', 'sub', 'aud', 'iat', 'nbf', 'exp', 'jti'];
    var keys = Object.keys(p);
    keys.sort(function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia === -1) ia = 99;
      if (ib === -1) ib = 99;
      return ia - ib;
    });
    var out = [];
    keys.forEach(function (k) {
      var v = p[k];
      var item = {
        key: k,
        label: CLAIM_LABELS[k] || k,
        value: v,
        pretty: typeof v === 'object' ? JSON.stringify(v) : String(v),
        kind: 'text',
        level: 'ok',
        note: ''
      };
      if (k === 'exp') {
        item.kind = 'time';
        item.pretty = fmtTime(v) + '  (epoch ' + v + ')';
        if (typeof v === 'number') {
          var left = v - now;
          if (left <= 0) {
            item.level = 'bad';
            item.note = '已过期 ' + humanDuration(left) + '（以当前本机时间计）';
          } else if (left < 3600) {
            item.level = 'warn';
            item.note = humanDuration(left) + ' 后过期';
          } else {
            item.note = humanDuration(left) + ' 后过期';
          }
        }
      } else if (k === 'iat') {
        item.kind = 'time';
        item.pretty = fmtTime(v) + '  (epoch ' + v + ')';
        if (typeof v === 'number') item.note = '签发于 ' + humanDuration(v - now) + '前';
      } else if (k === 'nbf') {
        item.kind = 'time';
        item.pretty = fmtTime(v) + '  (epoch ' + v + ')';
        if (typeof v === 'number') {
          if (v > now) { item.level = 'warn'; item.note = '还没到生效时间，' + humanDuration(v - now) + '后才能用'; }
          else item.note = humanDuration(now - v) + '前已生效';
        }
      } else if (k === 'aud' || k === 'scope' || k === 'scp') {
        item.kind = 'list';
      } else if (typeof v === 'boolean') {
        item.kind = 'bool';
      } else if (typeof v === 'number') {
        item.kind = 'number';
      }
      out.push(item);
    });
    return out;
  }

  /* 概览：算法 / 类型 / 状态 */
  function summarize(parsed, nowSec) {
    var now = typeof nowSec === 'number' ? nowSec : Math.floor(Date.now() / 1000);
    var p = parsed.payload || {};
    var h = parsed.header || {};
    var res = {
      alg: h.alg || '(未声明)',
      typ: h.typ || (parsed.signed ? '(未声明)' : 'JWT (无签名)'),
      kid: h.kid || '',
      insecure: false,
      state: 'no-exp',
      stateText: '无过期时间',
      warnings: []
    };
    var alg = String(h.alg || '').toLowerCase();
    if (alg === 'none') {
      res.insecure = true;
      res.warnings.push('alg = none：未签名 token，任何人可伪造，生产环境必须拒绝。');
    } else if (!parsed.signed) {
      res.insecure = true;
      if (alg !== 'none') res.warnings.push('签名段为空，但与 alg 声明不一致。');
    }
    if (h.typ && String(h.typ).toUpperCase() !== 'JWT') {
      res.warnings.push('typ 不是 JWT（当前：' + h.typ + '）。');
    }
    if (typeof p.nbf === 'number' && p.nbf > now) {
      res.state = 'nbf';
      res.stateText = '尚未生效';
    } else if (typeof p.exp === 'number') {
      if (p.exp <= now) {
        res.state = 'expired';
        res.stateText = '已过期';
      } else {
        res.state = 'valid';
        res.stateText = '未过期';
      }
    }
    if (typeof p.iat === 'number' && p.iat > now + 60) {
      res.warnings.push('iat 在未来（本机时钟可能偏了，或 token 来自时区/时钟不同的机器）。');
    }
    return res;
  }

  /* 极简 HS256 验签：返回 true/false/throw 信息（仅教学用途） */
  function compareHS256(parsed, secret) {
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      throw new Error('当前环境没有 WebCrypto，无法本地验签');
    }
    var signingInput = parsed.token.split('.').slice(0, 2).join('.');
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
      .then(function (key) { return crypto.subtle.sign('HMAC', key, enc.encode(signingInput)); })
      .then(function (sig) {
        var bytes = new Uint8Array(sig);
        var bin = '';
        for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        var b64 = btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        return b64 === parsed.signature;
      });
  }

  var api = {
    parse: parse,
    describeClaims: describeClaims,
    summarize: summarize,
    fmtTime: fmtTime,
    humanDuration: humanDuration,
    compareHS256: compareHS256,
    b64urlDecode: b64urlDecode,
    b64urlEncodeText: b64urlEncodeText
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.JwtPeek = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
