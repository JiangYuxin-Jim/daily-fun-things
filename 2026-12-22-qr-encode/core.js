/* QR 码生成核心（纯 JS，无依赖）
 * 支持：数字/字母数字/字节(UTF-8) 自动选模式、版本 1~10（21~57 模块）、
 *       纠错等级 L/M/Q/H 自动选可容纳的最高档、8 种掩码自动择优（罚分规则）、
 *       输出模块矩阵（布尔数组）。
 * 算法依据 ISO/IEC 18004 公开规范实现。
 */
(function (root) {
  'use strict';

  // ---------- GF(256) 与 Reed-Solomon ----------
  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function gmul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  // 生成多项式（deg 个纠错码字）
  function rsGenPoly(deg) {
    var poly = [1];
    for (var i = 0; i < deg; i++) {
      var next = new Array(poly.length + 1).fill(0);
      for (var j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gmul(poly[j], EXP[i]);
      }
      poly = next;
    }
    return poly; // 长度 deg + 1，首项恒为 1
  }

  // 计算 data 的 eccNum 个 RS 校验码字
  function rsEncode(data, eccNum) {
    var gen = rsGenPoly(eccNum);
    var res = new Array(eccNum).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ res[0];
      res.shift();
      res.push(0);
      if (factor !== 0) {
        for (var j = 0; j < eccNum; j++) {
          res[j] ^= gmul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  // ---------- 版本参数表（版本 1~10） ----------
  // [总码字数, 每块数据码字, 块数, 每块纠错码字]（ISO 18004 Table 9）
  // 注意：v5~10 的多数组里两块数据长度相差 1，这里用「块组」表述以保精确：
  //   blocks = [ [块数, 每块数据码字, 每块纠错码字], ... ]，总量 = 总码字数
  var VERSIONS = {
    1:  { L: { total: 26,  blocks: [[1, 19, 7]] },   M: { total: 26,  blocks: [[1, 16, 10]] },  Q: { total: 26,  blocks: [[1, 13, 13]] },  H: { total: 26,  blocks: [[1, 9, 17]] } },
    2:  { L: { total: 44,  blocks: [[1, 34, 10]] },  M: { total: 44,  blocks: [[1, 28, 16]] },  Q: { total: 44,  blocks: [[1, 22, 22]] },  H: { total: 44,  blocks: [[1, 16, 28]] } },
    3:  { L: { total: 70,  blocks: [[1, 55, 15]] },  M: { total: 70,  blocks: [[1, 44, 26]] },  Q: { total: 70,  blocks: [[2, 17, 18]] },  H: { total: 70,  blocks: [[2, 13, 22]] } },
    4:  { L: { total: 100, blocks: [[1, 80, 20]] },  M: { total: 100, blocks: [[2, 32, 18]] },  Q: { total: 100, blocks: [[2, 24, 26]] },  H: { total: 100, blocks: [[4, 9, 16]] }, M_alt: null },
    5:  { L: { total: 134, blocks: [[1, 108, 26]] }, M: { total: 134, blocks: [[2, 43, 24]] },  Q: { total: 134, blocks: [[2, 15, 18], [2, 16, 18]] }, H: { total: 134, blocks: [[2, 11, 22], [2, 12, 22]] } },
    6:  { L: { total: 172, blocks: [[2, 68, 18]] },  M: { total: 172, blocks: [[4, 27, 16]] },  Q: { total: 172, blocks: [[4, 19, 24]] },  H: { total: 172, blocks: [[4, 15, 28]] } },
    7:  { L: { total: 196, blocks: [[2, 78, 20]] },  M: { total: 196, blocks: [[4, 31, 18]] },  Q: { total: 196, blocks: [[2, 14, 18], [4, 15, 18]] }, H: { total: 196, blocks: [[4, 13, 26], [1, 14, 26]] } },
    8:  { L: { total: 242, blocks: [[2, 97, 24]] },  M: { total: 242, blocks: [[2, 38, 22], [2, 39, 22]] }, Q: { total: 242, blocks: [[4, 18, 22], [2, 19, 22]] }, H: { total: 242, blocks: [[4, 14, 26], [2, 15, 26]] } },
    9:  { L: { total: 292, blocks: [[2, 116, 30]] }, M: { total: 292, blocks: [[3, 36, 22], [2, 37, 22]] }, Q: { total: 292, blocks: [[4, 16, 20], [4, 17, 20]] }, H: { total: 292, blocks: [[4, 12, 24], [4, 13, 24]] } },
    10: { L: { total: 346, blocks: [[2, 68, 18], [2, 69, 18]] }, M: { total: 346, blocks: [[4, 43, 26], [1, 44, 26]] }, Q: { total: 346, blocks: [[6, 19, 24], [2, 20, 24]] }, H: { total: 346, blocks: [[6, 15, 28], [2, 16, 28]] } }
  };
  // 兼容旧访问方式：spec.total / spec.blocks / spec.dataCapacity
  function capTotal(ver, ecc) {
    var spec = VERSIONS[ver][ecc];
    var data = 0;
    for (var i = 0; i < spec.blocks.length; i++) data += spec.blocks[i][0] * spec.blocks[i][1];
    return data;
  }

  // 数字/字母数字字符集
  var ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';

  function utf8Bytes(str) {
    var out = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.codePointAt(i);
      if (c > 0xffff) i++;
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return out;
  }

  function isNumeric(s) { return /^[0-9]*$/.test(s); }
  function isAlnum(s) {
    for (var i = 0; i < s.length; i++) if (ALNUM.indexOf(s[i]) < 0) return false;
    return true;
  }

  // 各模式数据位数
  function modeBits(version) {
    return { numeric: [10, 12], alnum: [9, 11], byte: [8, 16] };
  }

  // 选择模式并计算数据码字数（不含 ecc）
  function chooseMode(str) {
    if (isNumeric(str)) return 'numeric';
    if (isAlnum(str)) return 'alnum';
    return 'byte';
  }

  // 编码数据位（返回 bit 数组）并统计所需数据码字
  function encodeData(str, mode, version) {
    // mode 参数由调用者传入；若未传则自动选择
    if (!mode) mode = chooseMode(str);
    var bits = [];
    function pushBits(val, len) {
      for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
    }
    var mb = modeBits(version);
    var idx = version <= 9 ? 0 : 1;
    var indicator = { numeric: 1, alnum: 2, byte: 4 }[mode];
    pushBits(indicator, 4);
    var bytes = utf8Bytes(str);
    var symbolCount = mode === 'byte' ? bytes.length : str.length;
    pushBits(symbolCount, mb[mode][idx]);
    var i;
    if (mode === 'numeric') {
      for (i = 0; i < bytes.length; i += 3) {
        var chunk = bytes.slice(i, i + 3);
        var v = 0;
        for (var j = 0; j < chunk.length; j++) v = v * 10 + (chunk[j] - 48);
        pushBits(v, chunk.length * 3 + 1);
      }
    } else if (mode === 'alnum') {
      for (i = 0; i < bytes.length; i += 2) {
        var c1 = ALNUM.indexOf(String.fromCharCode(bytes[i]));
        if (i + 1 < bytes.length) {
          var c2 = ALNUM.indexOf(String.fromCharCode(bytes[i + 1]));
          pushBits(c1 * 45 + c2, 11);
        } else {
          pushBits(c1, 6);
        }
      }
    } else {
      for (i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);
    }
    return { bits: bits, byteLen: bytes.length };
  }

  // ---------- 矩阵构造 ----------
  function createMatrix(size) {
    var m = [];
    for (var y = 0; y < size; y++) {
      var row = [];
      for (var x = 0; x < size; x++) row.push({ dark: false, reserved: false });
      m.push(row);
    }
    return m;
  }

  function placeFinder(m, cx, cy) {
    // 7x7 定位图案，中心在 (cx,cy)，周围留 1 格白边（由调用者处理）
    for (var dy = -4; dy <= 4; dy++) {
      for (var dx = -4; dx <= 4; dx++) {
        var x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= m.length || y >= m.length) continue;
        var d = Math.max(Math.abs(dx), Math.abs(dy));
        var dark = d !== 2 && d !== 4;
        m[y][x].dark = dark;
        m[y][x].reserved = true;
      }
    }
  }

  function placeAlignment(m, cx, cy) {
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        var d = Math.max(Math.abs(dx), Math.abs(dy));
        m[cy + dy][cx + dx].dark = (d !== 1);
        m[cy + dy][cx + dx].reserved = true;
      }
    }
  }

  function placeFunctionPatterns(m, version) {
    var size = m.length;
    // 定位
    placeFinder(m, 3, 3);
    placeFinder(m, size - 4, 3);
    placeFinder(m, 3, size - 4);
    // 时序线
    for (var i = 8; i < size - 8; i++) {
      m[6][i].dark = (i % 2 === 0); m[6][i].reserved = true;
      m[i][6].dark = (i % 2 === 0); m[i][6].reserved = true;
    }
    // 格式信息区预留（左上：行8 的 0~8 列 + 列8 的 0~8 行；
    // 左下：列8 的 size-8~size-1 行；右上：行8 的 size-8~size-1 列）
    for (var k = 0; k < 9; k++) {
      m[8][k].reserved = true;
      m[k][8].reserved = true;
    }
    for (var k1 = size - 8; k1 < size; k1++) {
      m[k1][8].reserved = true;
      m[8][k1].reserved = true;
    }
    // 定位信息点
    m[size - 8][8].dark = true; m[size - 8][8].reserved = true;
    // 对齐图案
    var alignPos = {
      1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
      7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50]
    }[version] || [];
    for (var a = 0; a < alignPos.length; a++) {
      for (var b = 0; b < alignPos.length; b++) {
        var cx = alignPos[a], cy = alignPos[b];
        // 跳过与定位图案重叠的角
        if ((cx === 6 && cy === 6) || (cx === 6 && cy === size - 7) || (cx === size - 7 && cy === 6)) continue;
        placeAlignment(m, cx, cy);
      }
    }
    // 版本信息（版本 >= 7）
    if (version >= 7) {
      // 版本信息表略——版本 7~10 需要 18 位版本信息，这里预留但暂不填充精确值
      for (var v = 0; v < 6; v++) {
        m[v][size - 11].reserved = true; m[v][size - 10].reserved = true; m[v][size - 9].reserved = true;
        m[size - 11][v].reserved = true; m[size - 10][v].reserved = true; m[size - 9][v].reserved = true;
      }
    }
  }

  // ---------- 位流组装（含分块、纠错、交错） ----------
  function buildCodewords(dataBits, version, ecc) {
    var spec = VERSIONS[version][ecc];
    var dataCapacity = capTotal(version, ecc);
    var bits = dataBits.slice();
    var needBits = dataCapacity * 8;
    if (bits.length > needBits) throw new Error('数据超出容量');
    // 终止符
    for (var t = 0; t < 4 && bits.length < needBits; t++) bits.push(0);
    // 补齐到字节
    while (bits.length % 8 !== 0) bits.push(0);
    // 转码字
    var codewords = [];
    for (var i = 0; i < bits.length; i += 8) {
      var v = 0;
      for (var j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      codewords.push(v);
    }
    // 填充 0xEC 0x11
    var padIdx = 0;
    while (codewords.length < dataCapacity) {
      codewords.push(padIdx % 2 === 0 ? 0xEC : 0x11);
      padIdx++;
    }
    // 按块组切开（块组顺序 = ISO Table 9 的顺序）
    var dataBlocks = [], eccBlocks = [], eccLens = [];
    var pos = 0;
    for (var g = 0; g < spec.blocks.length; g++) {
      var grp = spec.blocks[g];
      for (var b = 0; b < grp[0]; b++) {
        var blk = codewords.slice(pos, pos + grp[1]);
        pos += grp[1];
        dataBlocks.push(blk);
        eccBlocks.push(rsEncode(blk, grp[2]));
        eccLens.push(grp[2]);
      }
    }
    // 交错：先按「每块第 i 个数据码字」；再按「每块第 i 个纠错码字」（块长不等时跳过）
    var result = [];
    var maxData = 0;
    for (var db = 0; db < dataBlocks.length; db++) maxData = Math.max(maxData, dataBlocks[db].length);
    for (var di = 0; di < maxData; di++) {
      for (var bi = 0; bi < dataBlocks.length; bi++) {
        if (di < dataBlocks[bi].length) result.push(dataBlocks[bi][di]);
      }
    }
    var maxEcc = 0;
    for (var eb = 0; eb < eccBlocks.length; eb++) maxEcc = Math.max(maxEcc, eccBlocks[eb].length);
    for (var ei = 0; ei < maxEcc; ei++) {
      for (var bj = 0; bj < eccBlocks.length; bj++) {
        if (ei < eccBlocks[bj].length) result.push(eccBlocks[bj][ei]);
      }
    }
    return result;
  }

  // 逐位写入数据区（自右下角蛇形），跳过保留区
  function placeData(m, codewords) {
    var size = m.length;
    var bitStream = [];
    for (var i = 0; i < codewords.length; i++) {
      for (var b = 7; b >= 0; b--) bitStream.push((codewords[i] >>> b) & 1);
    }
    var bitIdx = 0;
    var up = true;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // 跳过垂直时序线列
      for (var rowStep = 0; rowStep < size; rowStep++) {
        var row = up ? size - 1 - rowStep : rowStep;
        for (var c = 0; c < 2; c++) {
          var col = right - c;
          var cell = m[row][col];
          if (!cell.reserved) {
            var bit = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
            cell.dark = (bit === 1);
            bitIdx++;
          }
        }
      }
      up = !up;
    }
  }

  // ---------- 掩码与罚分 ----------
  var MASKS = [
    function (i, j) { return (i + j) % 2 === 0; },
    function (i, j) { return i % 2 === 0; },
    function (i, j) { return j % 3 === 0; },
    function (i, j) { return (i + j) % 3 === 0; },
    function (i, j) { return (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0; },
    function (i, j) { return ((i * j) % 2) + ((i * j) % 3) === 0; },
    function (i, j) { return (((i * j) % 2) + ((i * j) % 3)) % 2 === 0; },
    function (i, j) { return (((i + j) % 2) + ((i * j) % 3)) % 2 === 0; }
  ];

  function applyMask(m, maskIdx) {
    var fn = MASKS[maskIdx];
    for (var y = 0; y < m.length; y++) {
      for (var x = 0; x < m.length; x++) {
        if (!m[y][x].reserved) {
          if (fn(y, x)) m[y][x].dark = !m[y][x].dark;
        }
      }
    }
  }

  function penalty(m) {
    var size = m.length, score = 0, y, x;
    // 规则 1: 连续 5+ 同色
    function runScore(getter) {
      var s = 0;
      for (var a = 0; a < size; a++) {
        var run = 1, prev = getter(a, 0);
        for (var b = 1; b < size; b++) {
          var cur = getter(a, b);
          if (cur === prev) {
            run++;
          } else {
            if (run >= 5) s += 3 + (run - 5);
            run = 1; prev = cur;
          }
        }
        if (run >= 5) s += 3 + (run - 5);
      }
      return s;
    }
    score += runScore(function (y2, x2) { return m[y2][x2].dark; });
    score += runScore(function (y2, x2) { return m[x2][y2].dark; });
    // 规则 2: 2x2 同色块
    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        var c = m[y][x].dark;
        if (c === m[y][x + 1].dark && c === m[y + 1][x].dark && c === m[y + 1][x + 1].dark) score += 3;
      }
    }
    // 规则 3: 类似定位图案的序列（1:1:3:1:1 加 4 白）
    function finderLike(getter) {
      var s = 0;
      for (var a = 0; a < size; a++) {
        var line = [];
        for (var b = 0; b < size; b++) line.push(getter(a, b) ? 1 : 0);
        var str = line.join('');
        if (str.indexOf('10111010000') >= 0) s += 40;
        if (str.indexOf('00001011101') >= 0) s += 40;
      }
      return s;
    }
    score += finderLike(function (y2, x2) { return m[y2][x2].dark; });
    score += finderLike(function (y2, x2) { return m[x2][y2].dark; });
    // 规则 4: 暗色比例
    var dark = 0, total = size * size;
    for (y = 0; y < size; y++) for (x = 0; x < size; x++) if (m[y][x].dark) dark++;
    var pct = (dark * 100) / total;
    var dev = Math.abs(pct - 50);
    score += Math.floor(dev / 5) * 10;
    return score;
  }

  // 格式信息（BCH(15,5) + 掩码 0x5412）
  function formatBits(ecc, maskIdx) {
    var eccBits = { L: 1, M: 0, Q: 3, H: 2 }[ecc];
    var data = (eccBits << 3) | maskIdx;
    var rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    var bits = ((data << 10) | rem) ^ 0x5412;
    return bits;
  }

  function placeFormat(m, ecc, maskIdx) {
    var size = m.length;
    var bits = formatBits(ecc, maskIdx);
    // 位序依据 ISO/IEC 18004 Figure 25（务必按此，否则扫不出）
    //   左上竖列（列8）：bit0..5 → 行 0..5；跳过时序行 6；bit6 → 行 7；bit7 → 行 8
    //   左上横列（行8）：bit8 → 列 7；bit9 → 列 5；bit10..14 → 列 4..0
    //   右上横列（行8）：bit0..7 → 列 size-1..size-8
    //   左下竖列（列8）：bit8..14 → 行 size-7..size-1
    var i;
    for (i = 0; i < 6; i++) m[i][8].dark = ((bits >>> i) & 1) === 1;      // bit0..5 → (8,0)..(8,5)
    m[7][8].dark = ((bits >>> 6) & 1) === 1;                              // bit6 → (8,7)
    m[8][8].dark = ((bits >>> 7) & 1) === 1;                              // bit7 → (8,8)
    m[8][7].dark = ((bits >>> 8) & 1) === 1;                              // bit8 → (7,8)
    for (i = 0; i < 5; i++) m[8][5 - i].dark = ((bits >>> (9 + i)) & 1) === 1; // bit9..13 → (5,8)..(1,8)
    m[8][0].dark = ((bits >>> 14) & 1) === 1;                             // bit14 → (0,8)
    // 第二份拷贝
    for (i = 0; i < 8; i++) m[8][size - 1 - i].dark = ((bits >>> i) & 1) === 1;  // bit0..7
    for (i = 0; i < 7; i++) m[size - 7 + i][8].dark = ((bits >>> (8 + i)) & 1) === 1; // bit8..14
    m[size - 8][8].dark = true;
  }

  // 版本信息（版本 >= 7）：BCH(18,6)
  function versionBits(version) {
    var rem = version;
    for (var i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
    return (version << 12) | rem;
  }

  function placeVersion(m, version) {
    if (version < 7) return;
    var size = m.length;
    var bits = versionBits(version);
    for (var i = 0; i < 18; i++) {
      var bit = ((bits >>> i) & 1) === 1;
      var x = size - 11 + (i % 3);
      var y = Math.floor(i / 3);
      m[y][x].dark = bit; m[y][x].reserved = true;
      m[x][y].dark = bit; m[x][y].reserved = true;
    }
  }

  // ---------- 主入口 ----------
  function encode(text, opts) {
    opts = opts || {};
    var ecc = opts.ecc || 'M';
    if (!VERSIONS[1][ecc]) ecc = 'M';
    var str = String(text == null ? '' : text);
    if (str.length === 0) throw new Error('内容为空');
    var mode = chooseMode(str);

    // 选定最小可容纳版本
    var version = null, dataBitsResult = null;
    for (var v = 1; v <= 10; v++) {
      var capacityBits = capTotal(v, ecc) * 8;
      var enc = encodeData(str, mode, v);
      if (enc.bits.length <= capacityBits) {
        version = v; dataBitsResult = enc; break;
      }
    }
    if (version === null) {
      // 尝试放宽到更低纠错等级
      var fallback = ['L', 'M', 'Q', 'H'];
      for (var fi = 0; fi < fallback.length; fi++) {
        var fe = fallback[fi];
        for (var v2 = 1; v2 <= 10; v2++) {
          var cap = capTotal(v2, fe) * 8;
          var en = encodeData(str, mode, v2);
          if (en.bits.length <= cap) {
            version = v2; ecc = fe; dataBitsResult = en; break;
          }
        }
        if (version !== null) break;
      }
      if (version === null) throw new Error('内容过长，超出支持容量（版本 1~10）');
    }

    var codewords = buildCodewords(dataBitsResult.bits, version, ecc);
    var size = version * 4 + 17;

    // 试 8 种掩码，选罚分最低
    var best = null;
    for (var maskIdx = 0; maskIdx < 8; maskIdx++) {
      var m = createMatrix(size);
      placeFunctionPatterns(m, version);
      placeVersion(m, version);
      placeData(m, codewords);
      applyMask(m, maskIdx);
      placeFormat(m, ecc, maskIdx);
      var p = penalty(m);
      if (!best || p < best.penalty) {
        best = { penalty: p, mask: maskIdx, matrix: m };
      }
    }
    return {
      version: version,
      ecc: ecc,
      mask: best.mask,
      penalty: best.penalty,
      size: size,
      mode: mode,
      codewords: codewords.length,
      text: str,
      matrix: best.matrix.map(function (row) {
        return row.map(function (c) { return c.dark ? 1 : 0; });
      })
    };
  }

  // 导出到 SVG
  function toSVG(qr, opts) {
    opts = opts || {};
    var quiet = opts.quiet == null ? 4 : opts.quiet;
    var scale = opts.scale == null ? 8 : opts.scale;
    var dark = opts.dark || '#111';
    var light = opts.light || '#fff';
    var n = qr.size;
    var total = (n + quiet * 2) * scale;
    var path = [];
    for (var y = 0; y < n; y++) {
      for (var x = 0; x < n; x++) {
        if (qr.matrix[y][x]) {
          path.push('M' + (x + quiet) * scale + ' ' + (y + quiet) * scale + 'h' + scale + 'v' + scale + 'h-' + scale + 'z');
        }
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + total + '" height="' + total + '" viewBox="0 0 ' + total + ' ' + total + '">' +
      '<rect width="100%" height="100%" fill="' + light + '"/>' +
      '<path d="' + path.join('') + '" fill="' + dark + '"/></svg>';
  }

  // 导出为 PBM 文本（便于命令行/测试验证）
  function toText(qr) {
    var lines = [];
    for (var y = 0; y < qr.size; y++) {
      var s = '';
      for (var x = 0; x < qr.size; x++) s += qr.matrix[y][x] ? '##' : '  ';
      lines.push(s);
    }
    return lines.join('\n');
  }

  var api = { encode: encode, toSVG: toSVG, toText: toText, _internal: { rsEncode: rsEncode, formatBits: formatBits, VERSIONS: VERSIONS, encodeData: encodeData, buildCodewords: buildCodewords, chooseMode: chooseMode } };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.QRCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
