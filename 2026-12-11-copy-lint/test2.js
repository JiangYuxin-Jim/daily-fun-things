const C = require('./lint-core.js');
const bad = '全国首家顶级团队，为你赋能。免费试用，立省100元!我们涉及到很多领域，保证见效。';
const good = '专注行业多年的团队，一站式为你完成所需。可免费试用，立省 100 元！我们覆盖多个应用领域，效果在实测中反馈良好。';
const rb = C.analyze(bad), rg = C.analyze(good);
console.log('bad score', rb.score, JSON.stringify(rb.stats));
console.log('good score', rg.score, JSON.stringify(rg.stats));
rg.findings.forEach(f => console.log('  [good]', f.level, f.cat, f.word));
process.exit(rg.score > rb.score && rg.score >= 85 ? 0 : 1);
