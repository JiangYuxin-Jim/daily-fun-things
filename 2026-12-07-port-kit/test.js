const C = require('./core.js');
let pass = 0, fail = 0;
function eq(a, b, msg) {
  const ja = JSON.stringify(a), jb = JSON.stringify(b);
  if (ja === jb) { pass++; console.log('  ok  ' + msg); }
  else { fail++; console.log('  FAIL ' + msg + '\n     got ' + ja + '\n     want ' + jb); }
}

console.log('1) ss 输出解析');
const ss = [
  'State  Recv-Q Send-Q Local Address:Port Peer Address:Port  Process',
  'LISTEN 0      511          0.0.0.0:8080      0.0.0.0:*     users:(("nginx",pid=1234,fd=6))',
  'LISTEN 0      4096        127.0.0.1:13306   0.0.0.0:*     users:(("mysqld",pid=5678,fd=21))',
  'LISTEN 0      128             [::]:22         [::]:*        users:(("sshd",pid=900,fd=3))'
].join('\n');
let L = C.parseListeners(ss);
eq(L.map(x => x.port), [8080, 13306, 22], '解析出 3 个端口');
eq(L[0].proc, 'nginx', '进程名 nginx');
eq(L[0].pid, 1234, 'pid 1234');
eq(L[1].host, '127.0.0.1', 'host 127.0.0.1');

console.log('2) lsof / netstat 兼容');
const lsof = 'node    777 user   21u  IPv6 0x1234      0t0  TCP *:8931 (LISTEN)';
eq(C.parseListeners(lsof), [{ port: 8931, host: '*', proc: 'node', pid: 777 }], 'lsof 行');
const net = 'tcp        0      0 0.0.0.0:3000            0.0.0.0:*               LISTEN      4321/python';
eq(C.parseListeners(net)[0].port, 3000, 'netstat 端口');

console.log('3) 规划清单解析');
const plan = C.parsePlan('web=8080\napi : 3000\n# 注释\nmysql 13306\n坏行abc');
eq(plan, [{ name: 'web', port: 8080 }, { name: 'api', port: 3000 }, { name: 'mysql', port: 13306 }], '三种分隔符 + 忽略注释/坏行');

console.log('4) 冲突审计');
const a = C.audit(plan, L);
eq(a.rows.map(r => r.status), ['busy', 'ok', 'busy'], 'web 与 mysql 冲突，api 空闲');
eq(a.rows[0].conflicts[0].proc, 'nginx', '冲突进程指向 nginx');
eq(a.rows[0].suggestion, 8081, '建议改 8081');
eq(a.surprise.map(s => s.port), [22], '意外占用 22');

console.log('5) 计划内重复端口');
const dup = C.audit([{ name: 'a', port: 4000 }, { name: 'b', port: 4000 }], []);
eq(dup.rows[0].status, 'dup', '重复计划标记 dup');

console.log('6) findFree 边界');
eq(C.findFree(8931, 8999, [8931, 8933]), 8932, '跳过已占用');
eq(C.findFree(8998, 8999, [8998, 8999]), null, '全满返回 null');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
