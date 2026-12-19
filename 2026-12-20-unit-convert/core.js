/* 量纲换算台 · core.js
 * 一个通用的单位换算引擎 + 手写线性表达式求值器（无 eval）。
 * 单位定义由 {name, symbol, factor, offset} 描述：
 *   base = (value + offset) * factor        // 转到「基准单位」
 *   value = base / factor - offset
 * 绝大多数单位 offset = 0；温度（°C/°F）用 offset 表达。
 */
(function (root) {
  'use strict';

  function def(name, symbol, factor, offset) {
    return { name: name, symbol: symbol, factor: factor, offset: offset || 0 };
  }

  // ---------- 类别定义 ----------
  // 每类：label（中文名）, base（基准单位 symbol）, units: [{key, name, symbol, factor, offset, aliases}]
  var CATEGORIES = [];
  var BY_ALIAS = {}; // alias(小写) -> {cat, key}

  function addCategory(meta, units) {
    var cat = {
      id: meta.id,
      label: meta.label,
      icon: meta.icon || '•',
      baseKey: meta.baseKey,
      units: [],
      byKey: {}
    };
    units.forEach(function (u) {
      var aliases = (u.aliases || []).slice();
      aliases.push(u.key.toLowerCase());
      aliases.push(u.symbol.toLowerCase());
      var unit = {
        key: u.key,
        name: u.name,
        symbol: u.symbol,
        factor: u.factor,
        offset: u.offset || 0,
        aliases: aliases,
        isBase: u.key === meta.baseKey
      };
      cat.units.push(unit);
      cat.byKey[unit.key] = unit;
      aliases.forEach(function (a) {
        if (!a) return;
        var k = a.toLowerCase();
        if (!BY_ALIAS[k]) BY_ALIAS[k] = { cat: cat.id, key: unit.key };
      });
    });
    CATEGORIES.push(cat);
    return cat;
  }

  // 1. 长度（基准：米）
  addCategory({ id: 'length', label: '长度', baseKey: 'm', icon: '📏' }, [
    { key: 'mm', name: '毫米', symbol: 'mm', factor: 0.001, aliases: ['毫米', 'millimeter', 'millimetre'] },
    { key: 'cm', name: '厘米', symbol: 'cm', factor: 0.01, aliases: ['厘米'] },
    { key: 'm', name: '米', symbol: 'm', factor: 1, aliases: ['米', 'meter', 'metre'] },
    { key: 'km', name: '千米', symbol: 'km', factor: 1000, aliases: ['千米', '公里', 'kilometer'] },
    { key: 'in', name: '英寸', symbol: 'in', factor: 0.0254, aliases: ['英寸', 'inch'] },
    { key: 'ft', name: '英尺', symbol: 'ft', factor: 0.3048, aliases: ['英尺', 'foot', 'feet'] },
    { key: 'mi', name: '英里', symbol: 'mi', factor: 1609.344, aliases: ['英里', 'mile'] },
    { key: 'nmi', name: '海里', symbol: 'nmi', factor: 1852, aliases: ['海里', 'nauticalmile'] },
    { key: 'li', name: '市里', symbol: '里', factor: 500, aliases: ['里', '市里'] },
    { key: 'z', name: '丈', symbol: 'zhang', factor: 10 / 3, aliases: ['丈'] },
    { key: 'chi', name: '市尺', symbol: '尺', factor: 1 / 3, aliases: ['尺', '市尺'] },
    { key: 'au', name: '天文单位', symbol: 'AU', factor: 149597870700, aliases: ['天文单位', 'au'] },
    { key: 'ly', name: '光年', symbol: 'ly', factor: 9460730472580800, aliases: ['光年'] }
  ]);

  // 2. 面积（基准：平方米）
  addCategory({ id: 'area', label: '面积', baseKey: 'm2', icon: '⬛' }, [
    { key: 'mm2', name: '平方毫米', symbol: 'mm²', factor: 1e-6, aliases: ['平方毫米', 'mm2'] },
    { key: 'cm2', name: '平方厘米', symbol: 'cm²', factor: 1e-4, aliases: ['平方厘米', 'cm2'] },
    { key: 'm2', name: '平方米', symbol: 'm²', factor: 1, aliases: ['平方米', '平米', '平方', 'm2'] },
    { key: 'mu', name: '亩', symbol: '亩', factor: 2000 / 3, aliases: ['亩'] },
    { key: 'gongqing', name: '公顷', symbol: 'ha', factor: 10000, aliases: ['公顷', 'ha'] },
    { key: 'km2', name: '平方千米', symbol: 'km²', factor: 1e6, aliases: ['平方千米', '平方公里', 'km2'] },
    { key: 'in2', name: '平方英寸', symbol: 'in²', factor: 0.00064516, aliases: ['平方英寸', 'sqin'] },
    { key: 'ft2', name: '平方英尺', symbol: 'ft²', factor: 0.09290304, aliases: ['平方英尺', 'sqft'] },
    { key: 'li2', name: '市亩', symbol: '市亩', factor: 0, aliases: [] },
    { key: 'mu_skip', name: '', symbol: '', factor: 0, aliases: [] }
  ]);

  // 去掉占位的无效项（保持代码整洁）
  var areaCat = CATEGORIES[CATEGORIES.length - 1];
  areaCat.units = areaCat.units.filter(function (u) { return u.factor > 0; });
  areaCat.byKey = {};
  areaCat.units.forEach(function (u) { areaCat.byKey[u.key] = u; });

  // 3. 体积（基准：升）
  addCategory({ id: 'volume', label: '体积', baseKey: 'L', icon: '🧊' }, [
    { key: 'mL', name: '毫升', symbol: 'mL', factor: 0.001, aliases: ['毫升', 'ml', 'cc'] },
    { key: 'L', name: '升', symbol: 'L', factor: 1, aliases: ['升', 'liter', 'litre', 'l'] },
    { key: 'm3', name: '立方米', symbol: 'm³', factor: 1000, aliases: ['立方米', '方', 'm3'] },
    { key: 'gal_us', name: '美制加仑', symbol: 'gal(US)', factor: 3.785411784, aliases: ['美制加仑', '加仑', '加仑(美)', 'gal', 'gallon'] },
    { key: 'qt_us', name: '美制夸脱', symbol: 'qt', factor: 0.946352946, aliases: ['夸脱', 'qt'] },
    { key: 'pt_us', name: '美制品脱', symbol: 'pt', factor: 0.473176473, aliases: ['品脱', 'pt'] },
    { key: 'floz_us', name: '美制液盎司', symbol: 'fl oz', factor: 0.0295735295625, aliases: ['液盎司', '盎司', 'floz', 'fl oz'] },
    { key: 'gal_uk', name: '英制加仑', symbol: 'gal(UK)', factor: 4.54609, aliases: ['英制加仑', '加仑(英)'] },
    { key: 'ton', name: '吨', symbol: 't', factor: 1000, aliases: ['吨'] },
    { key: 'lb', name: '磅', symbol: 'lb', factor: 0.45359237, aliases: [] }
  ]);
  // 体积里的 lb/ton 是重量，不该出现在体积类，清掉
  var volCat = CATEGORIES[CATEGORIES.length - 1];
  volCat.units = volCat.units.filter(function (u) { return u.key !== 'ton' && u.key !== 'lb'; });
  volCat.byKey = {};
  volCat.units.forEach(function (u) { volCat.byKey[u.key] = u; });

  // 4. 重量（基准：千克）
  addCategory({ id: 'mass', label: '重量', baseKey: 'kg', icon: '⚖️' }, [
    { key: 'mg', name: '毫克', symbol: 'mg', factor: 1e-6, aliases: ['毫克'] },
    { key: 'g', name: '克', symbol: 'g', factor: 0.001, aliases: ['克', 'gram'] },
    { key: 'kg', name: '千克', symbol: 'kg', factor: 1, aliases: ['千克', '公斤', 'kilogram'] },
    { key: 't', name: '吨', symbol: 't', factor: 1000, aliases: ['吨', 'tonne'] },
    { key: 'jin', name: '斤', symbol: '斤', factor: 0.5, aliases: ['斤', '市斤'] },
    { key: 'liang', name: '两', symbol: '两', factor: 0.05, aliases: ['两'] },
    { key: 'qian', name: '钱', symbol: '钱', factor: 0.005, aliases: ['钱'] },
    { key: 'oz', name: '盎司', symbol: 'oz', factor: 0.028349523125, aliases: ['盎司', 'ounce'] },
    { key: 'lb', name: '磅', symbol: 'lb', factor: 0.45359237, aliases: ['磅', 'pound'] },
    { key: 'st', name: '英石', symbol: 'st', factor: 6.35029318, aliases: ['英石', 'stone'] },
    { key: 'ct', name: '克拉', symbol: 'ct', factor: 0.0002, aliases: ['克拉', 'carat'] }
  ]);

  // 5. 温度（基准：摄氏度；用 offset 表达非线性）
  // base(°C) = (v + offset) * factor
  // °F: (v + 459.67) * 5/9 ; K: (v + 0) * 1 - 273.15 → 用 offset 让它统一
  // 为了统一公式，改用 base = value*factor + offset2，这里我们存的是 (v - zero)*factor，
  // 即 value = base/factor + zero。定义 zero 参数。
  addCategory({ id: 'temp', label: '温度', baseKey: 'C', icon: '🌡️' }, [
    { key: 'C', name: '摄氏度', symbol: '°C', factor: 1, offset: 0, zero: 0, aliases: ['摄氏度', '摄氏', 'c', 'celsius'] },
    { key: 'F', name: '华氏度', symbol: '°F', factor: 5 / 9, offset: 0, zero: 32, aliases: ['华氏度', '华氏', 'f', 'fahrenheit'] },
    { key: 'K', name: '开尔文', symbol: 'K', factor: 1, offset: 0, zero: -273.15, aliases: ['开尔文', '绝对温度', 'kelvin'] }
  ]);

  // 6. 速度（基准：米每秒）
  addCategory({ id: 'speed', label: '速度', baseKey: 'm/s', icon: '🚀' }, [
    { key: 'm/s', name: '米每秒', symbol: 'm/s', factor: 1, aliases: ['米每秒', 'mps'] },
    { key: 'km/h', name: '千米每小时', symbol: 'km/h', factor: 1 / 3.6, aliases: ['千米每小时', '公里每小时', 'kmh', 'kph', '码'] },
    { key: 'mph', name: '英里每小时', symbol: 'mph', factor: 0.44704, aliases: ['英里每小时', '迈', 'mph'] },
    { key: 'kn', name: '节', symbol: 'kn', factor: 1852 / 3600, aliases: ['节', 'knot'] },
    { key: 'mach', name: '马赫', symbol: 'Mach', factor: 340.3, aliases: ['马赫', 'mach'] }
  ]);

  // 7. 数据（基准：字节）
  addCategory({ id: 'data', label: '数据', baseKey: 'B', icon: '💾' }, [
    { key: 'bit', name: '比特', symbol: 'bit', factor: 1 / 8, aliases: ['比特', 'bit'] },
    { key: 'B', name: '字节', symbol: 'B', factor: 1, aliases: ['字节', 'byte', 'b'] },
    { key: 'KB', name: '千字节', symbol: 'KB', factor: 1024, aliases: ['千字节', 'kb'] },
    { key: 'MB', name: '兆字节', symbol: 'MB', factor: 1024 * 1024, aliases: ['兆字节', '兆', 'mb'] },
    { key: 'GB', name: '吉字节', symbol: 'GB', factor: 1024 * 1024 * 1024, aliases: ['吉字节', 'gb'] },
    { key: 'TB', name: '太字节', symbol: 'TB', factor: 1024 * 1024 * 1024 * 1024, aliases: ['太字节', 'tb'] },
    { key: 'PB', name: '拍字节', symbol: 'PB', factor: 1024 * 1024 * 1024 * 1024 * 1024, aliases: ['拍字节', 'pb'] }
  ]);

  // 8. 时间（基准：秒）
  addCategory({ id: 'time', label: '时间', baseKey: 's', icon: '⏱️' }, [
    { key: 'ms', name: '毫秒', symbol: 'ms', factor: 0.001, aliases: ['毫秒'] },
    { key: 's', name: '秒', symbol: 's', factor: 1, aliases: ['秒', 'second'] },
    { key: 'min', name: '分钟', symbol: 'min', factor: 60, aliases: ['分钟', '分'] },
    { key: 'h', name: '小时', symbol: 'h', factor: 3600, aliases: ['小时', '时'] },
    { key: 'd', name: '天', symbol: 'd', factor: 86400, aliases: ['天', '日', 'day'] },
    { key: 'wk', name: '周', symbol: 'wk', factor: 604800, aliases: ['周', '星期', 'week'] },
    { key: 'mo', name: '月(30天)', symbol: 'mo', factor: 2592000, aliases: ['月'] },
    { key: 'yr', name: '年(365天)', symbol: 'yr', factor: 31536000, aliases: ['年', 'year'] }
  ]);

  // 9. 压强（基准：帕）
  addCategory({ id: 'pressure', label: '压强', baseKey: 'Pa', icon: '🎈' }, [
    { key: 'Pa', name: '帕斯卡', symbol: 'Pa', factor: 1, aliases: ['帕斯卡', '帕'] },
    { key: 'kPa', name: '千帕', symbol: 'kPa', factor: 1000, aliases: ['千帕'] },
    { key: 'MPa', name: '兆帕', symbol: 'MPa', factor: 1e6, aliases: ['兆帕'] },
    { key: 'bar', name: '巴', symbol: 'bar', factor: 1e5, aliases: ['巴'] },
    { key: 'atm', name: '标准大气压', symbol: 'atm', factor: 101325, aliases: ['大气压', '标准大气压'] },
    { key: 'mmHg', name: '毫米汞柱', symbol: 'mmHg', factor: 133.32236842105263, aliases: ['毫米汞柱', '汞柱'] },
    { key: 'psi', name: '磅每平方英寸', symbol: 'psi', factor: 6894.757293168361, aliases: ['psi'] }
  ]);

  // 10. 能量（基准：焦）
  addCategory({ id: 'energy', label: '能量', baseKey: 'J', icon: '⚡' }, [
    { key: 'J', name: '焦耳', symbol: 'J', factor: 1, aliases: ['焦耳', '焦'] },
    { key: 'kJ', name: '千焦', symbol: 'kJ', factor: 1000, aliases: ['千焦'] },
    { key: 'cal', name: '卡', symbol: 'cal', factor: 4.184, aliases: ['卡', '卡路里'] },
    { key: 'kcal', name: '千卡', symbol: 'kcal', factor: 4184, aliases: ['千卡', '大卡', 'kcal'] },
    { key: 'kWh', name: '千瓦时', symbol: 'kWh', factor: 3600000, aliases: ['千瓦时', '度', '电'] },
    { key: 'eV', name: '电子伏', symbol: 'eV', factor: 1.602176634e-19, aliases: ['电子伏'] },
    { key: 'BTU', name: '英热单位', symbol: 'BTU', factor: 1055.05585262, aliases: ['英热单位', 'btu'] }
  ]);

  // 温度类的换算特殊处理（用 zero 字段，比 offset 更直观）
  function toBase(cat, unit, value) {
    if (cat.id === 'temp') {
      // value(该单位) → 摄氏度
      // F → C: (v - 32) * 5/9 ; K → C: v - 273.15 ; C → C: v
      return (value - unit.zero) * unit.factor;
    }
    return (value + unit.offset) * unit.factor;
  }
  function fromBase(cat, unit, base) {
    if (cat.id === 'temp') {
      return base / unit.factor + unit.zero;
    }
    return base / unit.factor - unit.offset;
  }

  // 温度类 zero 补充：C zero=0, F zero=32, K zero=-273.15
  // 修正 factor：C=1, F=5/9, K=1 —— 已在定义中给出

  function getCategory(id) {
    for (var i = 0; i < CATEGORIES.length; i++) if (CATEGORIES[i].id === id) return CATEGORIES[i];
    return null;
  }

  // 从别名找单位，可选限定类别
  function resolve(alias, catId) {
    if (!alias) return null;
    var k = String(alias).trim().toLowerCase();
    var hit = BY_ALIAS[k];
    if (!hit) return null;
    if (catId && hit.cat !== catId) return null;
    var cat = getCategory(hit.cat);
    return { cat: cat, unit: cat.byKey[hit.key] };
  }

  // ---------- 换算核心 ----------
  function convert(cat, value, fromKey, toKey) {
    var f = cat.byKey[fromKey], t = cat.byKey[toKey];
    if (!f || !t) throw new Error('未知单位: ' + fromKey + ' → ' + toKey);
    var base = toBase(cat, f, value);
    return fromBase(cat, t, base);
  }

  // 某值在当前类别下的所有单位等值表
  function convertAll(catId, value, fromKey) {
    var cat = getCategory(catId);
    if (!cat) throw new Error('未知类别: ' + catId);
    var f = cat.byKey[fromKey];
    if (!f) throw new Error('未知单位: ' + fromKey);
    var base = toBase(cat, f, value);
    return cat.units.map(function (u) {
      return { unit: u, value: fromBase(cat, u, base) };
    });
  }

  // ---------- 格式化数字 ----------
  function fmtNum(v, digits) {
    if (!isFinite(v)) return '—';
    if (v === 0) return '0';
    var a = Math.abs(v);
    var d = typeof digits === 'number' ? digits : 6;
    var s;
    if (a >= 1e15 || a < 1e-9) {
      s = v.toExponential(4);
    } else {
      // 有效数字控制，去掉尾随 0
      s = v.toPrecision(Math.max(6, Math.min(15, d + 2)));
      if (s.indexOf('e') >= 0) {
        s = Number(s).toExponential(4);
      } else {
        // 去掉多余小数 0
        if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
      }
    }
    return s;
  }

  // ---------- 线性表达式求值器（手写，无 eval）----------
  // 支持 +(加) -(减) *(乘) /(除) ^(幂) 括号 与 数字（含小数点/科学计数法）
  // 返回 {ok:true, value:number} 或 {ok:false, error:string}
  function evalExpr(src) {
    var s = String(src).trim();
    if (!s) return { ok: false, error: '空表达式' };
    var pos = 0;

    function peek() { return s[pos]; }
    function skip() { while (pos < s.length && /\s/.test(s[pos])) pos++; }

    function parseNumber() {
      skip();
      var start = pos;
      var hasDigit = false;
      while (pos < s.length && /[0-9]/.test(s[pos])) { pos++; hasDigit = true; }
      if (s[pos] === '.') { pos++; while (pos < s.length && /[0-9]/.test(s[pos])) { pos++; hasDigit = true; } }
      if ((s[pos] === 'e' || s[pos] === 'E')) {
        var save = pos;
        pos++;
        if (s[pos] === '+' || s[pos] === '-') pos++;
        var ed = false;
        while (pos < s.length && /[0-9]/.test(s[pos])) { pos++; ed = true; }
        if (!ed) pos = save;
      }
      if (!hasDigit) { pos = start; return null; }
      return parseFloat(s.slice(start, pos));
    }

    function parseExpr() {
      var v = parseTerm();
      skip();
      while (s[pos] === '+' || s[pos] === '-') {
        var op = s[pos]; pos++;
        var r = parseTerm();
        v = op === '+' ? v + r : v - r;
        skip();
      }
      return v;
    }

    function parseTerm() {
      var v = parseFactor();
      skip();
      while (s[pos] === '*' || s[pos] === '/' || s[pos] === '×' || s[pos] === '÷') {
        var op = s[pos]; pos++;
        var r = parseFactor();
        if (op === '*') v = v * r;
        else if (op === '/') v = v / r;
        else if (op === '×') v = v * r;
        else v = v / r;
        skip();
      }
      return v;
    }

    function parseFactor() {
      // 幂是右结合：2^3^2 = 2^(3^2) = 512
      var v = parseUnary();
      skip();
      if (s[pos] === '^' || (s[pos] === '*' && s[pos + 1] === '*')) {
        if (s[pos] === '*' && s[pos + 1] === '*') pos += 2; else pos++;
        var r = parseFactor();
        v = Math.pow(v, r);
        skip();
      }
      return v;
    }

    function parseUnary() {
      skip();
      if (s[pos] === '-') { pos++; return -parseUnary(); }
      if (s[pos] === '+') { pos++; return parseUnary(); }
      if (s[pos] === '(') {
        pos++;
        var v = parseExpr();
        skip();
        if (s[pos] !== ')') throw new Error('缺少右括号');
        pos++;
        return v;
      }
      var n = parseNumber();
      if (n === null) throw new Error('无法解析数字（位置 ' + pos + ' 附近）');
      return n;
    }

    try {
      var val = parseExpr();
      skip();
      if (pos < s.length) throw new Error('多余字符: ' + s.slice(pos));
      if (!isFinite(val)) throw new Error('结果不是有限数');
      return { ok: true, value: val };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  // ---------- 智能识别一段文本 ----------
  // 形如 "10km" / "100°F" / "3.5 斤" / "16GB" → {cat, unit, value}
  function parseLoose(text) {
    var s = String(text || '').trim();
    if (!s) return null;
    // 数字 + 可选空白 + 单位串
    var m = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(.+)$/);
    if (!m) return null;
    var num = parseFloat(m[1]);
    var unitStr = m[2].trim();
    if (!isFinite(num) || !unitStr) return null;
    // 去掉度数符号
    var clean = unitStr.replace(/[°º]/g, '').trim();
    var hit = resolve(clean) || resolve(unitStr);
    if (!hit) {
      // 尝试拆空格后第一个 token
      var first = unitStr.split(/\s+/)[0].replace(/[°º]/g, '');
      hit = resolve(first);
    }
    if (!hit) return null;
    return { cat: hit.cat, unit: hit.unit, value: num };
  }

  // ---------- 导出 ----------
  var api = {
    CATEGORIES: CATEGORIES,
    getCategory: getCategory,
    resolve: resolve,
    convert: convert,
    convertAll: convertAll,
    toBase: function (catId, key, v) { var c = getCategory(catId); return toBase(c, c.byKey[key], v); },
    fromBase: function (catId, key, b) { var c = getCategory(catId); return fromBase(c, c.byKey[key], b); },
    fmtNum: fmtNum,
    evalExpr: evalExpr,
    parseLoose: parseLoose
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.UnitCore = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
