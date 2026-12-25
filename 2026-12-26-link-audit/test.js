/* 链接体检 · test.js —— 核心算法实跑（node test.js） */
var A = require('./core.js');
var pass = 0, fail = 0;

function eq(name, got, want) {
  if (got === want) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + '   got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want)); }
}
function ok(name, cond) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name); }
}
function codes(r) { return r.issues.map(function (i) { return i.code; }).join(','); }
function has(r, c) { return r.issues.some(function (i) { return i.code === c; }); }

console.log('== slugify ==');
eq('中文标题', A.slugify('你好 世界'), '你好-世界');
eq('英文小写', A.slugify('Hello World'), 'hello-world');
eq('去标点', A.slugify('Hello, World!'), 'hello-world');
eq('保留连字符', A.slugify('a-b c'), 'a-b-c');
eq('行内代码符号去掉', A.slugify('用 `code` 说话'), '用-code-说话');
eq('链接文字保留', A.slugify('[问](http://x) 答'), '问-答');
eq('中文标点去掉', A.slugify('关于「这个」'), '关于这个');
eq('下划线保留', A.slugify('snake_case'), 'snake_case');

console.log('== 标题抽取 ==');
var h = A.extractHeadings(['# 一级', '## 二级', '正文', 'Setext 一级', '===', 'Setext 二级', '---']);
eq('抽到 4 个标题', h.length, 4);
eq('第一个 level', h[0].level, 1);
eq('setext === 是 1 级', h[2].level, 1);
eq('setext --- 是 2 级', h[3].level, 2);
eq('标题行号', h[1].line, 2);

console.log('== 链接抽取 ==');
var doc = [
  '# 标题',
  '正文 [链接](http://example.com) 和 [锚点](#标题)',
  '![图](a.png)',
  '参考 [引用][ref] 与 [快捷]',
  '<https://auto.link>',
  '```',
  '[代码块里](http://no.lol)',
  '```',
  '[ref]: http://ref.example.com'
].join('\n');
var r = A.audit(doc);
eq('链接总数（含引用与自动）', r.links.length, 5);
ok('行内链接', r.links.some(function (l) { return l.kind === 'inline' && l.url === 'http://example.com'; }));
ok('图片单独标记', r.links.some(function (l) { return l.kind === 'image' && l.url === 'a.png'; }));
ok('引用链接解析到定义', r.links.some(function (l) { return l.kind === 'ref' && l.url === 'http://ref.example.com'; }));
ok('自动链接', r.links.some(function (l) { return l.kind === 'autolink'; }));
ok('代码块里的链接不算', !r.links.some(function (l) { return l.url === 'http://no.lol'; }));
eq('外链计数', r.counts.external, 3);
eq('图片计数', r.counts.image, 1);
eq('锚点计数', r.counts.anchor, 1);

console.log('== 死锚点 / 重复锚点 ==');
var bad = A.audit('# 目录\n\n[去](#不在)\n[没写]()\n[a](#目录)\n');
ok('坏锚点被抓', has(bad, 'BROKEN_ANCHOR'));
ok('空链接被抓', has(bad, 'EMPTY_LINK'));
eq('正常锚点不报', has(bad, 'BROKEN_ANCHOR') && bad.issues.filter(function (i) { return i.code === 'BROKEN_ANCHOR'; }).length, 1);

var dup = A.audit('# 同一个\n\n## 同一个\n\n[a](#同一个-1)\n');
ok('重复标题被抓', has(dup, 'DUP_ANCHOR'));
ok('带 -1 后缀的锚点算有效', !dup.issues.some(function (i) { return i.code === 'BROKEN_ANCHOR'; }));

console.log('== 其他体检 ==');
var misc = A.audit('[js](javascript:void(0))  [x](http://a.b)\n[未闭合](不写右括号\n');
ok('javascript 链接被抓', has(misc, 'JS_SCHEME'));
ok('未闭合括号被抓', has(misc, 'UNBALANCED'));
ok('http 外链提示', has(misc, 'HTTP_PLAIN'));

var imgs = A.audit('![本地图](img/a.png)\n![远程](https://x.com/a.png)\n');
eq('图片计数 2', imgs.counts.image, 2);
ok('相对图片有提示', has(imgs, 'REL_IMAGE'));

console.log('== 干净文档 ==');
var clean = A.audit('# 标题\n\n这是 [链接](https://example.com) 和 [锚点](#标题) 还有 ![图](https://x.com/a.png)\n');
eq('干净文档 0 问题', clean.issues.length, 0);
eq('标题 1 个', clean.headings.length, 1);

console.log('== 边界 ==');
var empty = A.audit('');
eq('空文本 0 链接', empty.links.length, 0);
eq('空文本 0 问题', empty.issues.length, 0);
var crlf = A.audit('# 标题\r\n\r\n[a](#标题)\r\n');
eq('CRLF 也能找到锚点', crlf.issues.length, 0);

console.log('\n' + (fail === 0 ? 'ALL PASS' : 'HAS FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
