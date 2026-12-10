const C = require('./lint-core.js');
const text = '全国首家顶级团队,为你赋能。免费试用,立省100元!我们涉及到很多领域,保证见效。欢迎使用"Demo"产品。';
const r = C.analyze(text);
console.log('score', r.score, 'stats', JSON.stringify(r.stats));
r.findings.forEach(f => console.log(`[${f.level}][${f.cat}] ${f.word} @${f.index}`));
function has(word) { return r.findings.some(f => f.word.includes(word)); }
const checks = [
  ['全国首家', has('全国首家')],
  ['顶级', has('顶级')],
  ['赋能', has('赋能')],
  ['保证见效', has('保证见效')],
  ['涉及到', has('涉及到')],
  ['半角标点', r.findings.some(f => f.cat === '半角标点')],
  ['引号', r.findings.some(f => f.cat === '引号')],
  ['中英空格(省1)', r.findings.some(f => f.cat === '中英空格' && f.word.includes('1'))],
  ['无标点误报', !r.findings.some(f => f.cat === '中英空格' && f.word.includes('D'))]
];
let ok = true;
checks.forEach(([n, p]) => { console.log(p ? 'PASS' : 'FAIL', n); if (!p) ok = false; });
process.exit(ok ? 0 : 1);
