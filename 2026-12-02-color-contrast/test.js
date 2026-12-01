// 自检：验证 contrast.js 的核心计算（WCAG 官方参考值）
const C = require('./contrast.js');
let failed = 0;
function eq(name, got, want, tol) {
  const ok = tol ? Math.abs(got - want) <= tol : got === want;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  got=${got} want=${want}`);
  if (!ok) failed++;
}

// 1) 黑白对比度应为 21:1
eq('black vs white', +C.contrastRatio('#000000', '#ffffff').toFixed(4), 21, 0.0001);

// 2) WCAG 官方示例：#777777 文本 on #ffffff ≈ 4.48:1
eq('#777 on #fff', +C.contrastRatio('#777', '#ffffff').toFixed(2), 4.48, 0.01);

// 3) #ffffff on #767676 ≈ 4.54:1（AA 边界灰）
const r = C.contrastRatio('#767676', '#ffffff');
console.log(`INFO  #767676 on #fff = ${r.toFixed(3)}`);
eq('gray AA boundary passes', r >= 4.5, true);

// 4) 对称性
eq('symmetric', +C.contrastRatio('#123456', '#abcdef').toFixed(6),
   +C.contrastRatio('#abcdef', '#123456').toFixed(6), 1e-9);

// 5) 解析多种格式一致
eq('parse #abc == #aabbcc', C.normalizeHex('#abc'), C.normalizeHex('#aabbcc'));
eq('parse rgb()', C.normalizeHex('rgb(255, 0, 0)'), '#ff0000');

// 6) nudge 达到目标
const fixed = C.nudgeToTarget('#888888', '#ffffff', 7);
const first = fixed.candidates[0];
const fr = C.contrastRatio(first, '#ffffff');
eq('nudge #888 AAA result >= 7', fr >= 6.99, true);
console.log(`INFO  #888888 → ${first} (${fr.toFixed(2)}:1)`);

// 7) bestText
eq('bestText(white)', C.bestText('#ffffff'), '#000000');
eq('bestText(black)', C.bestText('#000000'), '#ffffff');

// 8) grayLadder 长度与端点
const lad = C.grayLadder('#000000', '#ffffff', 5);
eq('grayLadder length', lad.length, 5);
eq('grayLadder endpoints', lad[0] + lad[4], '#000000#ffffff');

console.log(failed === 0 ? '\nALL GOOD ✅' : `\n${failed} FAILED ❌`);
process.exit(failed ? 1 : 0);
