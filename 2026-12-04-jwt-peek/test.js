/* 自检：node test.js */
const J = require('./core.js');
const assert = require('assert');

// 用固定 secret 造一个 HS256 token（Node 环境模拟）
const crypto = require('crypto');
function b64u(buf) { return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
const header = { alg: 'HS256', typ: 'JWT', kid: 'k1' };
const now = Math.floor(Date.now() / 1000);
const payload = { iss: 'demo', sub: 'u_42', scope: 'read write', iat: now - 100, exp: now + 3600, admin: false, roles: ['a', 'b'] };
const h = b64u(JSON.stringify(header));
const p = b64u(JSON.stringify(payload));
const sig = b64u(crypto.createHmac('sha256', 's3cret').update(h + '.' + p).digest());
const token = h + '.' + p + '.' + sig;

const parsed = J.parse('Bearer ' + token);
assert.strictEqual(parsed.header.alg, 'HS256');
assert.strictEqual(parsed.payload.sub, 'u_42');
assert.strictEqual(parsed.signed, true);
console.log('✓ parse 三段 token');

// 中文 payload
const cp = b64u(JSON.stringify({ name: '江雨欣', note: '中文不乱码 ✅' }));
const t2 = J.parse(h + '.' + cp + '.');
assert.strictEqual(t2.payload.name, '江雨欣');
assert.strictEqual(t2.signed, false);
console.log('✓ UTF-8 中文 payload 解码正确');

const s = J.summarize(parsed, now);
assert.strictEqual(s.state, 'valid');
assert.strictEqual(s.alg, 'HS256');
console.log('✓ summarize 未过期');

const expired = J.summarize(J.parse(token.split('.').slice(0, 2).join('.') + '.' + sig), now + 7200);
assert.strictEqual(expired.state, 'expired');
console.log('✓ summarize 已过期判定');

const claims = J.describeClaims(parsed, now);
const exp = claims.find(c => c.key === 'exp');
assert.ok(exp.note.includes('后过期'));
const scope = claims.find(c => c.key === 'scope');
assert.strictEqual(scope.kind, 'list');
assert.strictEqual(claims[0].key, 'iss', '标准 claim 应排在前面');
console.log('✓ describeClaims 时间注释 + 排序');

// alg none 告警
const noneTok = J.parse(b64u(JSON.stringify({ alg: 'none' })) + '.' + p + '.');
const s2 = J.summarize(noneTok, now);
assert.strictEqual(s2.insecure, true);
assert.ok(s2.warnings.length > 0);
console.log('✓ alg=none 安全告警');

// 错误输入
let threw = 0;
['', 'abc', 'a.b.c.d', 'x.y.z'].forEach(bad => { try { J.parse(bad); } catch (e) { threw++; } });
assert.strictEqual(threw, 4);
console.log('✓ 非法输入正确抛错');

// HS256 验签（Node 18+ 有 WebCrypto）
(async () => {
  if (typeof crypto.subtle === 'undefined') { global.crypto = crypto.webcrypto; }
  const ok = await J.compareHS256(parsed, 's3cret');
  const bad = await J.compareHS256(parsed, 'wrong');
  assert.strictEqual(ok, true);
  assert.strictEqual(bad, false);
  console.log('✓ HS256 本地验签：正确 secret → true，错误 → false');
  console.log('\nALL PASS');
})();
