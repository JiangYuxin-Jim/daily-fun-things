/* 量纲换算台 · 自测（无框架，断言即 throw） */
const path = require('path');
const C = require(path.join(__dirname, 'core.js'));

let pass = 0;
function eq(a, b, msg) {
  const ok = (typeof a === 'number' && typeof b === 'number')
    ? Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-9)
    : a === b;
  if (!ok) throw new Error('FAIL ' + msg + ' → got ' + a + ', want ' + b);
  pass++;
}
function near(a, b, tol, msg) {
  if (Math.abs(a - b) > tol) throw new Error('FAIL ' + msg + ' → got ' + a + ', want ' + b + ' (±' + tol + ')');
  pass++;
}
function check(cond, msg) { if (!cond) throw new Error('FAIL ' + msg); pass++; }

// ---- 1. 基本长度换算 ----
const len = C.getCategory('length');
eq(C.convert(len, 1, 'km', 'm'), 1000, '1km=1000m');
eq(C.convert(len, 1, 'mi', 'km'), 1.609344, '1mi=1.609344km');
near(C.convert(len, 1, 'in', 'cm'), 2.54, 1e-12, '1in=2.54cm');
near(C.convert(len, 1, 'chi', 'cm'), 100 / 3, 1e-9, '1市尺=33.33cm');
eq(C.convert(len, 1, 'li', 'm'), 500, '1市里=500m');
near(C.convert(len, 1, 'ly', 'm'), 9.4607304725808e15, 1e6, '1ly');

// ---- 2. 温度 ----
const temp = C.getCategory('temp');
near(C.convert(temp, 0, 'C', 'F'), 32, 1e-9, '0°C=32°F');
near(C.convert(temp, 100, 'C', 'F'), 212, 1e-9, '100°C=212°F');
near(C.convert(temp, 32, 'F', 'C'), 0, 1e-9, '32°F=0°C');
near(C.convert(temp, 0, 'C', 'K'), 273.15, 1e-9, '0°C=273.15K');
near(C.convert(temp, 273.15, 'K', 'C'), 0, 1e-9, '273.15K=0°C');
near(C.convert(temp, 98.6, 'F', 'C'), 37, 1e-9, '98.6°F=37°C');
near(C.convert(temp, -40, 'C', 'F'), -40, 1e-9, '-40 交点');

// ---- 3. 重量 ----
const mass = C.getCategory('mass');
eq(C.convert(mass, 1, 'kg', 'g'), 1000, '1kg=1000g');
eq(C.convert(mass, 1, 'jin', 'qian'), 100, '1斤=100钱');
near(C.convert(mass, 1, 'lb', 'g'), 453.59237, 1e-9, '1lb=453.59237g');
near(C.convert(mass, 1, 'oz', 'g'), 28.349523125, 1e-9, '1oz');
eq(C.convert(mass, 1, 't', 'jin'), 2000, '1吨=2000斤');

// ---- 4. 数据 ----
const data = C.getCategory('data');
eq(C.convert(data, 1, 'GB', 'MB'), 1024, '1GB=1024MB');
eq(C.convert(data, 1, 'B', 'bit'), 8, '1B=8bit');
eq(C.convert(data, 1, 'TB', 'GB'), 1024, '1TB=1024GB');

// ---- 5. 速度 ----
const speed = C.getCategory('speed');
near(C.convert(speed, 3.6, 'km/h', 'm/s'), 1, 1e-12, '3.6km/h=1m/s');
near(C.convert(speed, 1, 'mph', 'km/h'), 1.609344, 1e-9, '1mph=1.609344km/h');
near(C.convert(speed, 1, 'kn', 'km/h'), 1.852, 1e-9, '1节=1.852km/h');

// ---- 6. 面积 / 体积 / 能量 / 压强 / 时间 ----
const area = C.getCategory('area');
near(C.convert(area, 1, 'mu', 'm2'), 666.6666666667, 1e-6, '1亩=666.67m²');
eq(C.convert(area, 1, 'km2', 'm2'), 1e6, '1km²=1e6m²');

const vol = C.getCategory('volume');
near(C.convert(vol, 1, 'gal_us', 'L'), 3.785411784, 1e-9, '1美制加仑=3.7854L');
eq(C.convert(vol, 1, 'm3', 'L'), 1000, '1m³=1000L');
eq(C.convert(vol, 1, 'L', 'mL'), 1000, '1L=1000mL');

const energy = C.getCategory('energy');
eq(C.convert(energy, 1, 'kWh', 'kJ'), 3600, '1kWh=3600kJ');
near(C.convert(energy, 1, 'kcal', 'J'), 4184, 1e-9, '1kcal=4184J');

const pressure = C.getCategory('pressure');
near(C.convert(pressure, 1, 'atm', 'Pa'), 101325, 1e-9, '1atm=101325Pa');
eq(C.convert(pressure, 1, 'bar', 'kPa'), 100, '1bar=100kPa');

const time = C.getCategory('time');
eq(C.convert(time, 1, 'd', 'h'), 24, '1d=24h');
eq(C.convert(time, 2, 'h', 'min'), 120, '2h=120min');
eq(C.convert(time, 1, 'yr', 'd'), 365, '1yr=365d');

// ---- 7. 往返一致性 ----
['length', 'mass', 'data', 'speed', 'energy', 'pressure', 'time', 'area', 'volume'].forEach(function (id) {
  const cat = C.getCategory(id);
  cat.units.forEach(function (u) {
    const back = C.convert(cat, C.convert(cat, 123.456, cat.baseKey, u.key), u.key, cat.baseKey);
    near(back, 123.456, 1e-6, 'roundtrip ' + id + '/' + u.key);
  });
});

// ---- 8. convertAll ----
const all = C.convertAll('length', 1, 'km');
check(all.length === len.units.length, 'convertAll 返回全部单位');
const mRow = all.find(function (r) { return r.unit.key === 'm'; });
eq(mRow.value, 1000, 'convertAll 1km→m');

// ---- 9. 别名解析 ----
const r1 = C.resolve('公里');
check(r1 && r1.unit.key === 'km' && r1.cat.id === 'length', '别名 公里');
const r2 = C.resolve('℃'.replace('℃', 'C'));
check(r2 && r2.unit.key === 'C', '别名 C 温度');
const r3 = C.resolve('斤');
check(r3 && r3.cat.id === 'mass' && r3.unit.key === 'jin', '别名 斤');
const r4 = C.resolve('mb');
check(r4 && r4.cat.id === 'data' && r4.unit.key === 'MB', '别名 mb→MB');
check(C.resolve('不存在的单位') === null, '未知单位返回 null');

// ---- 10. 表达式求值 ----
let e = C.evalExpr('1 + 2 * 3');
check(e.ok && e.value === 7, '1+2*3=7');
e = C.evalExpr('(1 + 2) * 3');
check(e.ok && e.value === 9, '(1+2)*3=9');
e = C.evalExpr('2 ^ 10');
check(e.ok && e.value === 1024, '2^10=1024');
e = C.evalExpr('-3 + 5');
check(e.ok && e.value === 2, '-3+5=2');
e = C.evalExpr('1e3 + 2');
check(e.ok && e.value === 1002, '1e3+2=1002');
e = C.evalExpr('10 / 4');
check(e.ok && e.value === 2.5, '10/4=2.5');
e = C.evalExpr('2 * (3 + 4) - 5 / 5');
check(e.ok && e.value === 13, '混合运算=13');
e = C.evalExpr('((1 + 1)');
check(!e.ok, '缺右括号报错');
e = C.evalExpr('1 +');
check(!e.ok, '尾部缺 oper 报错');
e = C.evalExpr('');
check(!e.ok, '空表达式报错');
e = C.evalExpr('abc');
check(!e.ok, '非法字符报错');
e = C.evalExpr('1/0');
check(!e.ok, '除零不是有限数 → 报错');
e = C.evalExpr('2 ^ 3 ^ 2');
check(e.ok && e.value === 512, '幂右结合 2^(3^2)=512');

// ---- 11. 宽松解析 parseLoose ----
let p = C.parseLoose('10km');
check(p && p.value === 10 && p.unit.key === 'km' && p.cat.id === 'length', 'parseLoose 10km');
p = C.parseLoose('100°F');
check(p && p.value === 100 && p.unit.key === 'F', 'parseLoose 100°F');
p = C.parseLoose('3.5 斤');
check(p && p.value === 3.5 && p.unit.key === 'jin', 'parseLoose 3.5 斤');
p = C.parseLoose('16GB');
check(p && p.cat.id === 'data' && p.unit.key === 'GB', 'parseLoose 16GB');
p = C.parseLoose('abc');
check(p === null, 'parseLoose 垃圾返回 null');

// ---- 12. 格式化 ----
eq(C.fmtNum(1000), '1000', 'fmtNum 1000');
eq(C.fmtNum(0.5), '0.5', 'fmtNum 0.5');
eq(C.fmtNum(1.230000), '1.23', 'fmtNum 去尾零');
check(C.fmtNum(1e20).indexOf('e') >= 0, 'fmtNum 科学计数');
eq(C.fmtNum(0), '0', 'fmtNum 0');

// ---- 13. 类别完整性 ----
check(C.CATEGORIES.length >= 10, '至少 10 个类别');
C.CATEGORIES.forEach(function (cat) {
  check(cat.units.length >= 2, cat.id + ' 至少 2 个单位');
  check(!!cat.byKey[cat.baseKey], cat.id + ' 基准单位存在');
});

console.log('✓ 量纲换算台自测通过：' + pass + ' 项断言');
