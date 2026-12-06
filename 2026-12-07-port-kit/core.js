// core.js — 端口/服务解析 + 冲突检测（纯函数，浏览器与 Node 共用）
(function (root) {
  'use strict';

  // 从 ss -tlnp / netstat -tlnp / lsof -i 等混杂文本中解析监听项
  function parseListeners(text) {
    var out = [];
    var lines = String(text || '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line || /^\s*$/.test(line)) continue;

      var port = null, host = '', proc = '', pid = null;

      // ss 格式: LISTEN 0 4096 0.0.0.0:8080 0.0.0.0:* users:(("nginx",pid=123,fd=6))
      var mSs = line.match(/(?:^|\s)(?:\*|\[?[0-9a-fA-F:.]+\]?|0\.0\.0\.0|::|[0-9.]+)\:(\d{1,5})(?:\s|$)/);
      var hostSs = line.match(/(?:^|\s)((\*|\[[0-9a-fA-F:]+\]|[0-9.]+|[0-9a-fA-F:]*::?[0-9a-fA-F:.]*)?):(\d{1,5})\s/);

      // lsof 格式: node 1234 user 21u IPv6 0x... TCP *:8080 (LISTEN)
      var mLsof = line.match(/\s(?:TCP|UDP)\s+(?:\[?[0-9a-fA-F:.*]*\]?):(\d{1,5})\s*\(LISTEN\)/i);

      // netstat 格式: tcp 0 0 0.0.0.0:8080 0.0.0.0:* LISTEN 123/nginx
      var mNet = line.match(/\s(?:0\.0\.0\.0|127\.0\.0\.1|\[::\]|\*|:::?):(\d{1,5})\s/);

      var mUser = line.match(/users:\(\("([^"]+)",pid=(\d+)/);
      var mProcName = line.match(/\s(\d+)\/(\S+)\s*$/);

      if (mUser) { proc = mUser[1]; pid = parseInt(mUser[2], 10); port = mSs ? parseInt(mSs[1], 10) : null; }
      if (!port && mLsof) { port = parseInt(mLsof[1], 10); }
      if (!port && mNet) { port = parseInt(mNet[1], 10); }

      if (port === null || !isFinite(port) || port <= 0 || port > 65535) continue;

      // lsof 行首也有进程名和 pid
      if (!proc) {
        var head = line.match(/^(\S+)\s+(\d+)\s+/);
        if (head && !/^(tcp|udp|LISTEN|List|ss|netstat)$/i.test(head[1])) {
          proc = head[1]; pid = parseInt(head[2], 10);
        }
      }
      if (!proc && mProcName) { pid = parseInt(mProcName[1], 10); proc = mProcName[2]; }

      var hs = line.match(/(\*|0\.0\.0\.0|127\.0\.0\.1|\[::\]|::|::1|[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+):(\d{1,5})/);
      if (hs && parseInt(hs[2], 10) === port) host = hs[1];

      out.push({ port: port, host: host || '?', proc: proc || '?', pid: pid });
    }
    // 去重（同一端口多次出现只留第一个带进程名的）
    var seen = {};
    var uniq = [];
    for (var j = 0; j < out.length; j++) {
      var k = out[j].host + ':' + out[j].port;
      if (seen[k]) {
        if (seen[k].proc === '?' && out[j].proc !== '?') { seen[k].proc = out[j].proc; seen[k].pid = out[j].pid; }
        continue;
      }
      seen[k] = out[j];
      uniq.push(out[j]);
    }
    return uniq;
  }

  // 服务规划清单解析："name=port" 或 "name 8080" 或 "name:8080"，忽略空行与 # 注释
  function parsePlan(text) {
    var out = [];
    var lines = String(text || '').split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].trim();
      if (!raw || raw.charAt(0) === '#') continue;
      var m = raw.match(/^(.+?)\s*(?:=|:|\s)\s*(\d{1,5})\s*$/);
      if (!m) continue;
      var port = parseInt(m[2], 10);
      if (!isFinite(port) || port <= 0 || port > 65535) continue;
      out.push({ name: m[1].trim(), port: port });
    }
    return out;
  }

  // 在 [start,end] 内找空闲端口（避开 busy 集合）
  function findFree(start, end, busy) {
    var set = {};
    (busy || []).forEach(function (b) { set[typeof b === 'number' ? b : b.port] = true; });
    for (var p = start; p <= end; p++) if (!set[p]) return p;
    return null;
  }

  // 生成冲突报告
  function audit(plan, listeners) {
    var busyMap = {};
    (listeners || []).forEach(function (l) { (busyMap[l.port] = busyMap[l.port] || []).push(l); });
    var busyPorts = Object.keys(busyMap).map(Number);
    var rows = [];
    var planPorts = {};
    (plan || []).forEach(function (p) { (planPorts[p.port] = planPorts[p.port] || []).push(p); });

    (plan || []).forEach(function (p) {
      var conflicts = busyMap[p.port] || [];
      var dupPlan = planPorts[p.port];
      var status, suggestion = null;
      if (dupPlan.length > 1) {
        status = 'dup';
      } else if (conflicts.length > 0) {
        status = 'busy';
        suggestion = findFree(p.port + 1, p.port + 200, busyPorts);
      } else {
        status = 'ok';
      }
      rows.push({
        name: p.name, port: p.port, status: status,
        conflicts: conflicts, suggestion: suggestion
      });
    });

    // 有监听但不在计划里的端口（B 面：意外占用）
    var surprise = (listeners || []).filter(function (l) { return !planPorts[l.port]; });

    return { rows: rows, surprise: surprise };
  }

  var api = { parseListeners: parseListeners, parsePlan: parsePlan, findFree: findFree, audit: audit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PortCore = api;
})(typeof window !== 'undefined' ? window : this);
