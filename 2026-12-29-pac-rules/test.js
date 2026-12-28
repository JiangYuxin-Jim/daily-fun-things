// 代理规则判官 core.js 自测
const P = require('./core.js');

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  OK   ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}
function eq(name, a, b) { ok(name, a === b, 'got ' + JSON.stringify(a) + ' want ' + JSON.stringify(b)); }

const RULES = [
  '! comment',
  '@@||safe.example.com',
  '||example.com',
  '|http://internal.corp/',
  '/^https?:\\/\\/ads?\\./',
  '*.cdn.test',
  '10.0.0.0/8',
  'sub.example.com:8443',
  '||github.com @direct'
].join('\n');

const rules = P.parseRules(RULES);
ok('解析出 8 条规则', rules.length === 8, 'got ' + rules.length);

// parseUrl
const u1 = P.parseUrl('https://www.example.com/a?b=1');
eq('host', u1.host, 'www.example.com');
eq('scheme', u1.scheme, 'https');
eq('port 默认 443', u1.port, '443');
const u2 = P.parseUrl('http://a.b:8080/x');
eq('显式端口', u2.port, '8080');
eq('host 带端口剥离', u2.host, 'a.b');
eq('path', u2.path, '/x');

// 域后缀 ||example.com 命中子域
let r1 = P.evaluate(RULES, 'https://www.example.com/a');
eq('||example.com 命中子域 → proxy', r1.verdict, 'proxy');
eq('命中规则行号 3', r1.rule && r1.rule.line, 3);

// 白名单优先：safe.example.com 应该在 ||example.com 之前被 @@||safe.example.com 拦住
let r2 = P.evaluate(RULES, 'https://safe.example.com/x');
eq('白名单 @@ 命中 → direct', r2.verdict, 'direct');
eq('白名单命中第 2 行', r2.rule && r2.rule.line, 2);
ok('白名单短路后 trace 带 skipped', r2.trace.some(t => t.skipped));

// 前缀
let r3 = P.evaluate(RULES, 'http://internal.corp/foo');
eq('前缀命中 → proxy', r3.verdict, 'proxy');
eq('前缀命中第 4 行', r3.rule && r3.rule.line, 4);

// 正则
let r4 = P.evaluate(RULES, 'https://ad.foo.io/');
eq('正则命中 → proxy', r4.verdict, 'proxy');
let r4b = P.evaluate(RULES, 'https://www.foo.io/');
eq('正则不命中 → direct', r4b.verdict, 'direct');

// 通配符
let r5 = P.evaluate(RULES, 'https://img.cdn.test/p.png');
eq('通配符 *.cdn.test 命中 → proxy', r5.verdict, 'proxy');
let r5b = P.evaluate(RULES, 'https://cdn.test/p.png');
eq('通配符不匹配裸域 → direct', r5b.verdict, 'direct');

// CIDR
let r6 = P.evaluate(RULES, 'http://10.1.2.3/status');
eq('CIDR 10.0.0.0/8 命中 → proxy', r6.verdict, 'proxy');
let r6b = P.evaluate(RULES, 'http://11.1.2.3/status');
eq('CIDR 外 → direct', r6b.verdict, 'direct');

// 端口限定
// 单独测端口限定：不带父域规则时，端口规则才轮得到
const PORT_RULES = 'sub.example.com:8443\n';
let r7 = P.evaluate(PORT_RULES, 'https://sub.example.com:8443/x');
eq('带端口命中 sub.example.com:8443', r7.rule && r7.rule.line, 1);
let r7b = P.evaluate(PORT_RULES, 'https://sub.example.com:9999/x');
eq('端口不符 → 不命中，走默认', r7b.rule, null);
// 在大规则表里，端口不符会落到前面的 ||example.com
let r7c = P.evaluate(RULES, 'https://sub.example.com:9999/x');
eq('端口不符 → 落到第 3 行 ||example.com', r7c.rule && r7c.rule.line, 3);

// @direct 动作
let r8 = P.evaluate(RULES, 'https://github.com/JiangYuxin-Jim');
eq('github.com @direct → direct', r8.verdict, 'direct');
eq('action direct', r8.action, 'direct');

// 无命中
let r9 = P.evaluate(RULES, 'https://nothing-matched.zzz/');
eq('无命中 → 默认 direct', r9.verdict, 'direct');
ok('无命中 summary 含默认', /默认/.test(r9.summary));

// 动作解析
eq('describeAction direct', P.describeAction('direct').type, 'direct');
eq('describeAction socks', P.describeAction('socks').type, 'socks');
eq('describeAction proxy=addr', P.describeAction('proxy=http://127.0.0.1:7890').detail, 'http://127.0.0.1:7890');
eq('describeAction 裸地址', P.describeAction('127.0.0.1:7890').detail, '127.0.0.1:7890');

// 首条命中即停
let r10 = P.evaluate('#r\n||a.com\n||b.com\n||a.com', 'https://a.com/');
eq('首条命中第 2 行', r10.rule && r10.rule.line, 2);
ok('被抢先的后面规则标 skipped', r10.trace.some(t => t.skipped));

// CIDR 解析
let c = P.parseCidr('192.168.1.0/24');
eq('cidr base', c.base, 0xC0A80100);
eq('cidr mask', c.mask, 0xFFFFFF00);

// 体检
let issues = P.lintRules('||a.com\n||a.com\n/bad[regex/\n||b.a.com');
ok('体检揪出重复', issues.some(i => /重复/.test(i.msg)));
ok('体检揪出无效正则', issues.some(i => /正则/.test(i.msg)));
ok('体检揪出被父域覆盖', issues.some(i => /覆盖/.test(i.msg)));

// 批量
let many = P.evaluateMany(RULES, ['https://www.example.com', 'http://internal.corp/x', 'https://other.zz']);
eq('批量 3 条', many.length, 3);
eq('批量第 1 条 proxy', many[0].verdict, 'proxy');
eq('批量第 2 条 proxy', many[1].verdict, 'proxy');
eq('批量第 3 条 direct', many[2].verdict, 'direct');

console.log('\n通过 ' + pass + ' 项，失败 ' + fail + ' 项');
process.exit(fail === 0 ? 0 : 1);
