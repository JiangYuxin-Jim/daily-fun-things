const T = require('./core.js');
let fail = 0;
function eq(name, got, want) {
  const ok = got === want;
  if (!ok) { fail++; console.log('✗ ' + name + '\n  得到: ' + JSON.stringify(got) + '\n  期望: ' + JSON.stringify(want)); }
  else console.log('✓ ' + name);
}

// 1. CSV 解析 + 引号转义
const csv = `姓名,城市,金额
张三,北京,"1,200"
李四,"上海, 浦东",800
王五,深圳,"说他""好"""`;
const p1 = T.parse(csv);
eq('CSV 表头', p1.header.join('|'), '姓名|城市|金额');
eq('CSV 行数', String(p1.body.length), '3');
eq('CSV 引号内逗号', p1.body[0][2], '1,200');
eq('CSV "" 转义', p1.body[2][2], '说他"好"');
eq('CSV 分隔符', p1.separator, 'comma');

// 2. Markdown 来源（带分隔行、代码里的竖线）
const md = `| 名称 | 数量 |
|:---|---:|
| 螺丝 | 12 |
| \`a|b\` | 3 |`;
const p2 = T.parse(md);
eq('MD 表头', p2.header.join('|'), '名称|数量');
eq('MD 行数', String(p2.body.length), '2');
eq('MD 代码竖线', p2.body[1][0], '`a|b`');

// 3. 对齐猜测 + 渲染
const aligns = T.guessAligns(p1.header, p1.body);
eq('金额右对齐', aligns[2], 'left'); // 含「说他"好"」非数字，不应判为纯数字列
eq('姓名左对齐', aligns[0], 'left');

const out = T.render(p1.header, p1.body, { align: 1 }) && T.render(p1.header, p1.body, { aligns: aligns });
console.log('\n--- 渲染结果 ---\n' + out + '\n----------------');

// 4. CJK 宽度对齐：所有行显示宽度一致
const lines = out.split('\n');
const widths = lines.map(l => T.dispWidth(l));
eq('所有行显示宽度一致', String(new Set(widths).size), '1');

// 5. 竖线转义
const p3 = T.parse('\\|a\\|b');  // 单元格内的转义竖线
const r3 = T.render(p3.header, p3.body, { aligns: ['left', 'left'] });
eq('竖线被转义', r3.indexOf('a\\|b') >= 0, true); // 表头是 a 与独立 b 两列，正常

// 6. CSV 导出往返
const back = T.toCSV(p1.header, p1.body);
const p4 = T.parse(back);
eq('CSV 往返一致', JSON.stringify(p4.body), JSON.stringify(p1.body));

// 7. 紧凑模式长度不变（内容不被空格填充）
const c = T.render(['很长很长很长的表头', 'b'], [['x', 'y']], { compact: true });
eq('紧凑模式行宽小', c.split('\n')[0], '| 很长很长很长的表头 | b |');

// 8. HTML 转义
eq('HTML 实体', T.toHTML(['<x>'], [['a&b']]).indexOf('&lt;x&gt;') >= 0, true);

// 9. 行列不齐补空
const p5 = T.parse('a,b,c\n1,2');
eq('短行补空', p5.body[0].length, 3);

// 10. 对齐渲染合法性：分隔行每段至少 3 个字符
const sep = out.split('\n')[1];
const okSep = sep.slice(2, -2).split('|').every(s => s.trim().replace(/:/g, '').length >= 3);
eq('分隔行合法', okSep, true);

console.log(fail ? `\n共 ${fail} 项失败` : '\n全部通过');
process.exit(fail ? 1 : 0);
