/* 文本量具 · test.js —— 核心算法实跑（node test.js） */
var M = require('./core.js');
var pass = 0, fail = 0;

function eq(name, got, want) {
  if (got === want) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name + '   got=' + JSON.stringify(got) + ' want=' + JSON.stringify(want)); }
}
function ok(name, cond) {
  if (cond) { pass++; console.log('  ok   ' + name); }
  else { fail++; console.log('  FAIL ' + name); }
}

console.log('== 列宽 ==');
eq('ASCII 宽度', M.displayWidth('hello'), 5);
eq('中文双宽', M.displayWidth('你好'), 4);
eq('中英混排', M.displayWidth('你好, world'), 11);
eq('全角标点', M.displayWidth('，。！'), 6);
eq('Emoji 占 2 列', M.displayWidth('😀'), 2);
eq('代理对不重复计数', M.displayWidth('a😀b'), 4);
eq('零宽字符 0 列', M.displayWidth('a\u200Bb'), 2);
eq('空串 0 列', M.displayWidth(''), 0);
eq('tab 估 4 列', M.displayWidth('\t'), 4);
ok('行数：末尾换行不产生空行', M.splitLines('a\nb\n').length === 2);
ok('行数：空文本 1 行', M.splitLines('').length === 1);
eq('CRLF 只算一次', M.splitLines('a\r\nb').length, 2);

console.log('== stats 汇总 ==');
var s = M.stats('你好\n世界 abc\n');
eq('行数', s.lineCount, 2);
eq('最大列宽', s.maxWidth, 8);
eq('最长行下标', s.maxLineIndex, 1);
eq('最长行内容', s.maxLine, '世界 abc');
eq('平均列宽', s.avgWidth, 6);
eq('整段显示宽（含换行各占 1）', s.displayWidth, 4 + 1 + 8);
eq('字符数（含换行）', s.chars, 10);
eq('字符数（不含换行）', s.charsNoNL, 8);
eq('中文字数', s.cjk, 4);

console.log('== 排版体检 ==');
var bad = M.stats('第一行  \n,\n中文,标点\n \t缩进混用\n');
var msgs = bad.issues.map(function (i) { return i.level + '|' + i.msg; }).join(' ;; ');
ok('行尾空白被抓', /行尾残留空白/.test(msgs));
ok('标点独占一行被抓', /独占一行/.test(msgs));
ok('中文里 ASCII 标点被抓', /ASCII 标点/.test(msgs));
ok('缩进混用被抓', /混用/.test(msgs));
ok('含 tab 提示', bad.hasTab === true);
ok('干净文本 0 条问题', M.stats('这是干净的段落。\n第二段也没有问题。\n').issueCount === 0);

var clean = M.stats('这是干净的段落。\n第二段也没有问题。\n');
eq('干净文本体检数', clean.issueCount, 0);
var tab = M.stats('\t缩进\n');
ok('tab 行有 info 提示', tab.issues.some(function (i) { return i.level === 'info'; }));

console.log('== 折行 ==');
var w = M.wrapAt('一二三四五六七八九十', 10);
eq('10 列折中文字', w.length, 2);
eq('第一段宽', w[0].width, 10);
eq('第二段宽', w[1].width, 10);
eq('拼回去等于原文', w.map(function (p) { return p.text; }).join(''), '一二三四五六七八九十');
var w2 = M.wrapAt('abcdefghij', 4);
eq('4 列折 ASCII', w2.length, 3);
ok('每段不超过列数', w2.every(function (p) { return p.width <= 4; }));
var w3 = M.wrapAt('', 4);
eq('空串折行仍是 1 段', w3.length, 1);
eq('空段的宽', w3[0].width, 0);

console.log('== 逐行对照 ==');
var text = '短行\n这是一条很长的中文行用来测试折行\n第三行';
var st = M.stats(text);
ok('三行都在', st.lineCount === 3);
ok('最长行宽 32', st.maxWidth === 32);
ok('折行拼回原行', M.wrapAt(st.maxLine, 16).map(function (p) { return p.text; }).join('') === st.maxLine);

console.log('\n' + (fail === 0 ? 'ALL PASS' : 'HAS FAIL') + ' pass=' + pass + ' fail=' + fail);
process.exit(fail === 0 ? 0 : 1);
