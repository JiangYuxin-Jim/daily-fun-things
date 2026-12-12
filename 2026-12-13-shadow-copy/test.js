const S = require('./core.js');

function eq(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { console.log('FAIL ' + name + '\n  got  ' + JSON.stringify(got) + '\n  want ' + JSON.stringify(want)); return false; }
  console.log('ok   ' + name);
  return true;
}

let pass = 0, fail = 0;
const t = (n, g, w) => { if (eq(n, g, w)) pass++; else fail++; };

// 1. 金额解析
t('parseAmount 千分位', S.parseAmount('¥1,200.5'), 1200.5);
t('parseAmount 带元', S.parseAmount('88元'), 88);
t('parseAmount 非数字', S.parseAmount('abc'), null);

// 2. 列表解析（含格式问题行）
const L = '张伟,1200\n李娜,"800.5"\n王芳,450\n赵敏,abc\n孙俪 900';
const parsed = S.parseList(L);
t('左表条数', parsed.stats.count, 3);
t('左表合计', parsed.stats.sum, 2450.5);
t('左表错误行数', parsed.errors.length, 2);

// 3. 完全对平
const a = '张伟,1200\n李娜,800\n王芳,450';
const b = '张伟,1200\n李娜,800\n王芳,450';
const r1 = S.reconcile(a, b);
t('完全对平 verdict', r1.verdict.level, 'clean');
t('完全对平 gap', r1.gap, 0);

// 4. 金额不符 + 缺失 + 多余
const r2 = S.reconcile('张伟,1200\n李娜,800\n王芳,450\n赵六,100', '张伟,1000\n李娜,800\n王芳,450\n钱七,300');
t('金额不符条数', r2.diffPairs.length, 1);
t('金额不符名字', r2.diffPairs[0].right.key, '张伟');
t('对方少给', r2.missing.map(m => m.key), ['赵六']);
t('莫名到账', r2.extra.map(e => e.key), ['钱七']);
t('净差额', r2.gap, 0);

// 5. 模糊名匹配（错别字/断行）
const r3 = S.reconcile('欧阳娜娜,500\n司马相如,300', '欧阳娜,500\n司马相儒,300', { threshold: 0.5 });
t('模糊匹配成对', r3.pairs.length, 2);
t('模糊全部平账', r3.diffPairs.length, 0);

// 6. 差额互助会：A +100, B -100
const r4 = S.reconcile('A,100\nB,300\nC,50', 'A,200\nB,200\nC,50');
t('互助会找到一组', r4.partners.length >= 1 ? true : JSON.stringify(r4.pairs.map(p=>[p.left.key,p.left.amount,p.right.key,p.right.amount])), true);
t('互助会成员', r4.partners[0].map(x => x.key).sort(), ['A', 'B']);

// 7. 表内重名
const r5 = S.reconcile('王五,100\n王五,200', '王五,300');
t('左表重名', r5.dupLeft.map(d => d.key), ['王五']);
t('重名合计', r5.dupLeft[0].total, 300);

// 8. 报告文本可生成且含关键行
const rep = S.report(r2, { title: '测试' });
t('报告含差额', rep.includes('差额（实际 - 理论）'), true);
t('报告含少给段', rep.includes('对方少给'), true);

// 9. 空输入不炸
const r6 = S.reconcile('', '');
t('空输入 clean', r6.verdict.level, 'clean');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail === 0 ? 0 : 1);
