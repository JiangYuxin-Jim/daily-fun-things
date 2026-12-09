/* cidr-calc core · IPv4 CIDR 计算器（纯逻辑，浏览器与 Node 通用） */
(function (root) {
  'use strict';

  function parseIPv4(str) {
    if (typeof str !== 'string') return null;
    var s = str.trim();
    var m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
    if (!m) return null;
    var parts = [];
    for (var i = 1; i <= 4; i++) {
      var n = parseInt(m[i], 10);
      if (!(n >= 0 && n <= 255)) return null;
      if (String(n) !== m[i]) return null; // 拒绝前导零，避免 010 歧义
      parts.push(n);
    }
    return parts;
  }

  function ipToInt(parts) {
    return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
  }

  function intToIp(n) {
    n = n >>> 0;
    return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
  }

  function maskOf(prefix) {
    if (prefix === 0) return 0;
    return (0xffffffff << (32 - prefix)) >>> 0;
  }

  // 地址作为块起点时，允许的最大块长前缀（低位必须全 0）
  function maxAlignedPrefix(addr) {
    var a = addr >>> 0;
    for (var p = 32; p > 0; p--) {
      var bits = 32 - p;
      var low = bits === 32 ? 0xffffffff : (Math.pow(2, bits) - 1) >>> 0;
      if (((a & low) >>> 0) === 0) return p;
    }
    return 0;
  }

  var RESERVED = [
    ['0.0.0.0', 8, '本网络 (RFC 791)'],
    ['10.0.0.0', 8, '私有网 (RFC 1918)'],
    ['100.64.0.0', 10, '运营商级 NAT (RFC 6598)'],
    ['127.0.0.0', 8, '环回地址 (RFC 1122)'],
    ['169.254.0.0', 16, '链路本地 (RFC 3927)'],
    ['172.16.0.0', 12, '私有网 (RFC 1918)'],
    ['192.0.0.0', 24, 'IETF 协议专用 (RFC 6890)'],
    ['192.0.2.0', 24, '文档示例 TEST-NET-1 (RFC 5737)'],
    ['192.168.0.0', 16, '私有网 (RFC 1918)'],
    ['198.18.0.0', 15, '基准测试 (RFC 2544)'],
    ['198.51.100.0', 24, '文档示例 TEST-NET-2 (RFC 5737)'],
    ['203.0.113.0', 24, '文档示例 TEST-NET-3 (RFC 5737)'],
    ['224.0.0.0', 4, '组播 (RFC 5771)'],
    ['240.0.0.0', 4, '保留地址 (RFC 1112)']
  ].map(function (r) {
    return { base: ipToInt(parseIPv4(r[0])), pfx: r[1], label: r[2] };
  });

  function classifyReserved(net) {
    for (var i = 0; i < RESERVED.length; i++) {
      var r = RESERVED[i];
      var mk = maskOf(r.pfx);
      if (((net & mk) >>> 0) === r.base) return r.label;
    }
    return null;
  }

  // 主函数：接受 "192.168.1.10/24"、"10.0.0.0/255.255.255.0" 或裸 IP
  function calc(input) {
    if (typeof input !== 'string') return { ok: false, error: '请输入 CIDR，例如 192.168.1.10/24' };
    var raw = input.trim();
    if (!raw) return { ok: false, error: '输入为空' };
    var slash = raw.indexOf('/');
    var ipStr = slash === -1 ? raw : raw.slice(0, slash);
    var prefixPart = slash === -1 ? null : raw.slice(slash + 1).trim();

    var parts = parseIPv4(ipStr);
    if (!parts) return { ok: false, error: 'IPv4 地址不合法：' + ipStr };

    var prefix;
    if (prefixPart === null) {
      prefix = 32;
    } else if (/^\d{1,2}$/.test(prefixPart)) {
      prefix = parseInt(prefixPart, 10);
      if (prefix > 32) return { ok: false, error: '前缀长度超出范围（0-32）：' + prefixPart };
    } else {
      var mp = parseIPv4(prefixPart);
      if (!mp) return { ok: false, error: '前缀不合法（应为 0-32 或点分掩码）：' + prefixPart };
      var mInt = ipToInt(mp);
      var c = 0, cont = true;
      for (var b = 31; b >= 0; b--) {
        var bit = (mInt >>> b) & 1;
        if (bit && !cont) return { ok: false, error: '子网掩码必须连续：' + prefixPart };
        if (!bit) cont = false;
        if (bit) c++;
      }
      prefix = c;
    }

    var ipInt = ipToInt(parts);
    var mask = maskOf(prefix);
    var wild = (~mask) >>> 0;
    var network = (ipInt & mask) >>> 0;
    var broadcast = (network | wild) >>> 0;

    var total = Math.pow(2, 32 - prefix);
    var usable, first, last;
    if (prefix === 32) {
      usable = 1; first = network; last = network;
    } else if (prefix === 31) {
      usable = 2; first = network; last = broadcast; // RFC 3021 点对点
    } else {
      usable = total - 2; first = (network + 1) >>> 0; last = (broadcast - 1) >>> 0;
    }

    return {
      ok: true,
      input: raw,
      ip: intToIp(ipInt),
      prefix: prefix,
      mask: intToIp(mask),
      maskBin: binOf(mask),
      wildcard: intToIp(wild),
      ipBin: binOf(ipInt),
      network: intToIp(network),
      broadcast: intToIp(broadcast),
      firstUsable: intToIp(first),
      lastUsable: intToIp(last),
      total: total,
      totalLabel: fmtInt(total),
      usable: usable,
      usableLabel: fmtInt(usable),
      cidr: intToIp(network) + '/' + prefix,
      isHost: network !== ipInt,
      isNetworkAddr: ipInt === network && prefix < 31,
      isBroadcastAddr: ipInt === broadcast && prefix < 31,
      reserved: classifyReserved(network)
    };
  }

  function binOf(n) {
    var s = (n >>> 0).toString(2);
    while (s.length < 32) s = '0' + s;
    return s;
  }

  function fmtInt(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  // 把 [start, end] 区间拆成最少的 CIDR 块（贪心：每次取最大的对齐块）
  function summarize(startInt, endInt) {
    var blocks = [];
    var cur = startInt >>> 0;
    var end = endInt >>> 0;
    var guard = 0;
    while (cur <= end && guard++ < 200) {
      var hello = maxAlignedPrefix(cur);
      var chosen = hello;
      for (var q = 0; q <= hello; q++) {
        var m = maskOf(q);
        var bEnd = (cur | ((~m) >>> 0)) >>> 0;
        if (bEnd <= end) { chosen = q; break; }
      }
      var m2 = maskOf(chosen);
      var stop = (cur | ((~m2) >>> 0)) >>> 0;
      blocks.push(intToIp(cur) + '/' + chosen);
      if (stop === 0xffffffff) break;
      cur = (stop + 1) >>> 0;
    }
    return blocks;
  }

  // 判断某 IP 是否属于某 CIDR
  function inRange(ipStr, cidrStr) {
    var ip = parseIPv4(ipStr);
    if (!ip) return null;
    var c = calc(cidrStr);
    if (!c.ok) return null;
    var ipI = ipToInt(ip);
    var netI = ipToInt(parseIPv4(c.network));
    return ((ipI & maskOf(c.prefix)) >>> 0) === netI;
  }

  var api = { calc: calc, parseIPv4: parseIPv4, inRange: inRange, summarize: summarize, maskOf: maskOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CIDR = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
