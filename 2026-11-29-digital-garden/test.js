/* 自检脚本：node test.js */
var G = require('./garden.js');
var assert = require('assert');
var p = 0, f = 0;
function ok(name, cond) { if (cond) { p++; } else { f++; console.log('FAIL: ' + name); } }

// 字数
ok('中文计数', G.countWords('今天天气很好') === 6);
ok('中英混合', G.countWords('hello 世界') === 3);
ok('空文本', G.countWords('') === 0);

// 链接抽取
ok('双链抽取', JSON.stringify(G.extractLinks('见 [[花园设计]] 和 [[种子]]')) === '["花园设计","种子"]');
ok('双链去重', G.extractLinks('[[a]] [[a]]').length === 1);
ok('标签抽取', JSON.stringify(G.extractTags('这是 #灵感 笔记，还有 #dev-log 和#中文')) .indexOf('灵感') > 0);
ok('标签不开头', G.extractTags('abc#不是标签').length === 0);

// 阶段
ok('阶段0', G.stageOf(0, 0) === 0);
ok('阶段递增', G.stageOf(120, 0) > G.stageOf(50, 0));
ok('链接加成', G.stageOf(30, 4) === 2 && G.stageOf(30, 0) === 1);

var notes = [
  { id: 'n1', content: '花园设计\n这是我的数字花园，围绕 [[种子]] 展开。#设计' },
  { id: 'n2', content: '种子\n一颗种子就是一条 [[花园设计]] 里的笔记。' },
  { id: 'n3', content: '孤岛' },
  { id: 'n4', content: '无题' + '的思考'.repeat(400) + '\n[[种子]] #灵感' }
];

var g = G.buildGarden(notes);
ok('节点数', g.nodes.length === 4);
ok('边数=2', g.edges.length === 2);
ok('孤儿1个', g.orphans.length === 1 && g.orphans[0] === 'n3');
ok('最大簇=3', g.stats.biggestCluster === 3);
ok('簇数=2', g.stats.clusters === 2);
ok('n1 反链含 n2', g.byId.n1.backlinks.indexOf('n2') >= 0);
ok('n4 阶段高', g.byId.n4.stage >= 6);
ok('标题取首行', g.byId.n1.title === '花园设计');

var pos = G.layout(g, 900, 600, 120);
ok('布局全部有坐标', g.nodes.every(function (n) { return pos[n.id] && isFinite(pos[n.id].x) && isFinite(pos[n.id].y); }));
ok('布局在画布内', g.nodes.every(function (n) { return pos[n.id].x >= 0 && pos[n.id].x <= 900 && pos[n.id].y >= 0 && pos[n.id].y <= 600; }));

var p2 = G.layout(g, 900, 600, 120);
ok('布局确定性', g.nodes.every(function (n) { return Math.abs(pos[n.id].x - p2[n.id].x) < 1e-9; }));

ok('建议非空', G.suggest(g).length > 0);
ok('空园不崩', G.buildGarden([]).stats.notes === 0 && G.layout(G.buildGarden([]), 800, 600));
ok('自链忽略', G.buildGarden([{ id: 'x', content: 'a\n[[a]]' }]).edges.length === 0);

// 随机大花园压力
var big = [];
for (var i = 0; i < 60; i++) big.push({ id: 'b' + i, content: '笔记' + i + '\n' + '字'.repeat(i * 5) + (i ? '\n[[笔记' + (i - 1) + ']]' : '') });
var gb = G.buildGarden(big);
ok('大园构建', gb.nodes.length === 60 && gb.edges.length === 59);
var pb = G.layout(gb, 1200, 800, 100);
ok('大园布局有限', gb.nodes.every(function (n) { return isFinite(pb[n.id].x); }));

console.log('\n通过 ' + p + ' / ' + (p + f));
if (f) process.exit(1);
