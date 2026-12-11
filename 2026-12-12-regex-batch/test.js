const R = require('./core.js');
let fail = 0;
function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fail++; console.log('FAIL', name, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want)); }
  else console.log('ok  ', name);
}

const files = ['IMG_2023 Shot 01.JPG', 'IMG_2023 Shot 02.JPG', 'readme.md', 'my .txt'];

// 1. 正则替换 + 序号 + 小写扩展名
let r = R.plan(files, {
  matchPattern: 'IMG_2023 Shot\\s*', matchFlags: 'g', replaceText: '旅行-',
  numbering: { enabled: true, start: 1, step: 1, pad: 2, sep: '_' },
  spaces: 'none', extMode: 'lower'
});
eq('row0', r.rows[0].after, '01_旅行-01.jpg');
eq('row1', r.rows[1].after, '02_旅行-02.jpg');
eq('row2', r.rows[2].after, '03_readme.md');
eq('changed', r.changed, 4);

// 2. 仅对匹配项改名
r = R.plan(['a  b.txt', 'plain.txt'], { matchPattern: '\\s+', replaceText: '_', onlyRegexChanging: true, numbering: { enabled: true, start: 10, pad: 3, sep: '-' } });
eq('only-match row0', r.rows[0].after, '010-a_b.txt');
eq('only-match row1', r.rows[1].after, 'plain.txt');

// 3. 重名冲突
r = R.plan(['a.txt', 'b.txt'], { matchPattern: '[ab]', replaceText: 'x' });
eq('conflict', r.rows[0].conflict === true && r.rows[1].conflict === true, true);

// 4. 正则错误
r = R.plan(['a'], { matchPattern: '([', replaceText: '' });
eq('regex error', typeof r.error, 'string');

// 5. 非法字符 / 保留名
r = R.plan(['CON.txt'], { caseMode: 'none' });
eq('reserved', r.rows[0].issues.indexOf('Windows 保留名') >= 0, true);
r = R.plan(['f.txt'], { matchPattern: 'f', replaceText: 'a:b' });
eq('illegal', r.rows[0].issues.indexOf('含非法字符') >= 0, true);

// 6. 命令生成
r = R.plan(['a b.txt'], { matchPattern: '\\s', replaceText: '-' });
eq('cmd', R.commands(r.rows, 'bash'), "mv -- 'a b.txt' 'a-b.txt'");

// 7. 无变化不加重名
r = R.plan(files, {});
eq('noop', r.changed, 0);

console.log(fail ? '\n' + fail + ' FAILED' : '\nALL PASS');
process.exit(fail ? 1 : 0);
