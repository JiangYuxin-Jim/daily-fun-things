// 自检：核心解析逻辑跑一遍
const { lint, toExample, toShell, mask } = require('./core.js');

const sample = [
  'APP_NAME=my-service',
  'export DB_HOST=localhost',
  'DB_PORT = 5432',
  'API_KEY=sk-live-1234567890',
  'SECRET=changeme',
  'EMPTY_VAL=',
  'GREETING=hello world',
  'COMMENTED=value # this is a comment',
  'APP_NAME=dup',
  'lower_case=oops',
  '2BAD=starts with digit',
  'this line has no equals',
  'QUOTED="already fine"'
].join('\n');

const r = lint(sample);
let pass = 0, fail = 0;
function check(name, cond) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

const codes = r.issues.map(i => i.code);
console.log('issues:', r.issues.length, codes.join(','));
check('检测到 export 前缀', codes.includes('EXPORT_PREFIX'));
check('检测到键前空格', codes.includes('KEY_SPACE'));
check('检测到重复键', codes.includes('DUP_KEY'));
check('检测到空值', codes.includes('EMPTY_VAL'));
check('检测到非法键(数字开头)', codes.includes('KEY_INVALID'));
check('检测到缺等号', codes.includes('NO_EQ'));
check('检测到#注释吞值', codes.includes('HASH_COMMENT'));
check('检测到小写键名', codes.includes('KEY_LOWER'));
check('检测到弱默认密钥', codes.includes('WEAK_SECRET'));
check('变量数正确(13 行中 12 个赋值)', r.vars.length === 12);
check('APP_NAME 取首个之外也有 dup', r.vars.filter(v => v.key === 'APP_NAME').length === 2);
check('引号值解析正确', r.vars.find(v => v.key === 'QUOTED').value === 'already fine');

const norm = r.normalized;
console.log('--- normalized ---\n' + norm);
check('规范化后无 export', !/^export /m.test(norm));
check('规范化后无键内空格', !/^[A-Z_]+ =/m.test(norm));
check('规范化后无缺等号行', !/^this line/m.test(norm));
check('含空格的值被加引号', /GREETING="hello world"/.test(norm));
check('规范化幂等', lint(norm).normalized === norm);

const ex = toExample(sample);
check('.env.example 不含明文密钥', !ex.includes('sk-live-1234567890'));
check('.env.example 保留键名', /API_KEY=/.test(ex));

const sh = toShell("A=hello world\nB=it's");
check('shell 片段有 export', /export A='hello world'/.test(sh));
check('shell 单引号转义', sh.includes("'it'\\''s'"));

check('mask 短值', mask('abc') === 'a***');
check('mask 长值', mask('sk-live-1234567890') === 'sk-***90');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
