/* gzip-magic · core.js —— 纯 JS 的 gzip 拆解器（无 zlib 依赖）
 *
 * 做两件事：
 *   1) parse(bytes)  -> 逐字节拆出 gzip 容器：头、可选字段、原始 DEFLATE 比特流、CRC32、ISIZE
 *   2) inflate(bytes) -> 纯 JS 解压 DEFLATE（stored / fixed / dynamic 三种块，含 LZ77 回溯）
 *
 * 浏览器里直接 <script src="core.js"> 用 window.GzipMagic；
 * Node 里 module.exports = GzipMagic（test.js 用 Node 自带 zlib 对拍）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GzipMagic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CRC_TABLE = (function () {
    var t = new Int32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c;
    }
    return t;
  })();

  function crc32(bytes, start, end) {
    start = start || 0;
    end = end === undefined ? bytes.length : end;
    var c = -1;
    for (var i = start; i < end; i++) c = (c >>> 8) ^ CRC_TABLE[(c ^ bytes[i]) & 0xff];
    return (c ^ -1) >>> 0;
  }

  var FLAG_NAMES = ['FTEXT', 'FHCRC', 'FEXTRA', 'FNAME', 'FCOMMENT', '保留', '保留', '保留'];

  // RFC 1952 容器解析。返回 { ok, header, flags, name, comment, extra, dataStart, dataEnd, deflateLen, crcRead, isize, trailerOk }
  function parse(bytes) {
    if (!bytes || bytes.length < 18) throw new Error('文件太短（gzip 至少 18 字节）');
    if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('不是 gzip 文件（缺少 1f 8b 魔数）');
    if (bytes[2] !== 8) throw new Error('压缩方法不是 deflate（CM=' + bytes[2] + '）');

    var flg = bytes[3];
    var p = 10;
    var header = {
      id1: bytes[0], id2: bytes[1], cm: bytes[2], flg: flg,
      mtime: bytes[4] | (bytes[5] << 8) | (bytes[6] << 16) | (bytes[7] << 24),
      xfl: bytes[8], os: bytes[9]
    };
    header.mtimeDate = header.mtime ? new Date(header.mtime * 1000) : null;

    var flags = [];
    for (var i = 0; i < 8; i++) if (flg & (1 << i)) flags.push(FLAG_NAMES[i]);

    var extra = null, name = null, comment = null;
    if (flg & 0x04) { // FEXTRA
      var xlen = bytes[p] | (bytes[p + 1] << 8); p += 2;
      extra = { len: xlen, bytes: Array.prototype.slice.call(bytes, p, p + xlen) }; p += xlen;
    }
    if (flg & 0x08) { // FNAME
      var s = p;
      while (p < bytes.length && bytes[p] !== 0) p++;
      name = latin1(bytes, s, p); p++;
    }
    if (flg & 0x10) { // FCOMMENT
      var s2 = p;
      while (p < bytes.length && bytes[p] !== 0) p++;
      comment = latin1(bytes, s2, p); p++;
    }
    if (flg & 0x02) p += 2; // FHCRC（不验，留给系统解压器）

    var dataStart = p;
    if (bytes.length < dataStart + 8) throw new Error('缺少尾部 8 字节（CRC32 + ISIZE）');
    var dataEnd = bytes.length - 8;
    var q = dataEnd;
    var crcRead = (bytes[q] | (bytes[q + 1] << 8) | (bytes[q + 2] << 16) | (bytes[q + 3] << 24)) >>> 0;
    var isize = (bytes[q + 4] | (bytes[q + 5] << 8) | (bytes[q + 6] << 16) | (bytes[q + 7] << 24)) >>> 0;

    return {
      ok: true,
      header: header, flags: flags,
      extra: extra, name: name, comment: comment,
      dataStart: dataStart, dataEnd: dataEnd,
      deflateLen: dataEnd - dataStart,
      crcRead: crcRead, isize: isize
    };
  }

  function latin1(bytes, s, e) {
    var out = '';
    for (var i = s; i < e; i++) out += String.fromCharCode(bytes[i]);
    return out;
  }

  /* ---------------- 比特读取器 ---------------- */
  function BitReader(bytes, pos) {
    this.b = bytes; this.bitpos = pos * 8;
  }
  BitReader.prototype.read = function (n) { // LSB 优先
    var v = 0;
    for (var i = 0; i < n; i++) {
      var byte = this.b[this.bitpos >> 3];
      if (byte === undefined) throw new Error('比特流越界：解压提前结束了');
      v |= ((byte >> (this.bitpos & 7)) & 1) << i;
      this.bitpos++;
    }
    return v;
  };
  BitReader.prototype.alignByte = function () { this.bitpos = (this.bitpos + 7) & ~7; };
  BitReader.prototype.bytePos = function () { return this.bitpos >> 3; };

  /* ---------------- 规范霍夫曼码 ---------------- */
  function buildHuffman(lengths) {
    var maxBits = 0, i;
    for (i = 0; i < lengths.length; i++) if (lengths[i] > maxBits) maxBits = lengths[i];
    var count = new Int32Array(maxBits + 1);
    for (i = 0; i < lengths.length; i++) if (lengths[i] > 0) count[lengths[i]]++;
    var next = new Int32Array(maxBits + 1);
    var code = 0;
    for (i = 1; i <= maxBits; i++) { code = (code + count[i - 1]) << 1; next[i] = code; }
    var map = new Map(); // key = bits<<5 | len （长度 ≤ 15，够放）
    for (i = 0; i < lengths.length; i++) {
      var len = lengths[i];
      if (!len) continue;
      var c = next[len]++;
      // 反向存：读入的比特流是 LSB 先来，所以把码字按位反过来比对
      map.set((reverseBits(c, len) << 4) | len, i);
    }
    return { map: map, maxBits: maxBits };
  }

  function reverseBits(c, len) {
    var r = 0;
    for (var i = 0; i < len; i++) { r = (r << 1) | (c & 1); c >>= 1; }
    return r;
  }

  function decodeSym(br, huff) {
    var code = 0;
    for (var len = 1; len <= huff.maxBits; len++) {
      code |= br.read(1) << (len - 1);
      var sym = huff.map.get((code << 4) | len);
      if (sym !== undefined) return sym;
    }
    throw new Error('霍夫曼码无法解码（数据可能损坏）');
  }

  var LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  var LEN_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  var DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  var DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];

  var CL_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

  function fixedTables() {
    var lit = new Array(288), i;
    for (i = 0; i < 144; i++) lit[i] = 8;
    for (; i < 256; i++) lit[i] = 9;
    for (; i < 280; i++) lit[i] = 7;
    for (; i < 288; i++) lit[i] = 8;
    var dist = new Array(30);
    for (i = 0; i < 30; i++) dist[i] = 5;
    return { lit: buildHuffman(lit), dist: buildHuffman(dist) };
  }

  /* ---------------- DEFLATE 解压 ---------------- */
  // 返回 { out: Uint8Array, blocks: [{ type, startBit, endBit, literals, matches, bytes }] }
  function inflate(bytes, startByte, endByte, _budget) {
    var br = new BitReader(bytes, startByte || 0);
    var limitBits = (endByte === undefined ? bytes.length : endByte) * 8;
    var out = [];
    var blocks = [];
    var fixed = null;

    main:
    while (true) {
      if (br.bitpos + 3 > limitBits) throw new Error('解压越界：没读到结束块');
      var blockStart = br.bitpos;
      var final = br.read(1);
      var type = br.read(2);
      var rec = { type: type, final: !!final, startBit: blockStart, endBit: 0, literals: 0, matches: 0, bytes: 0, matchedBytes: 0 };
      var t0 = out.length;

      if (type === 0) {
        br.alignByte();
        var len = br.read(16);
        var nlen = br.read(16);
        if ((len ^ 0xffff) !== nlen) throw new Error('stored 块 LEN/NLEN 校验失败');
        for (var s = 0; s < len; s++) out.push(br.read(8));
        rec.bytes = len;
      } else if (type === 1 || type === 2) {
        var lit, dist;
        if (type === 1) {
          if (!fixed) fixed = fixedTables();
          lit = fixed.lit; dist = fixed.dist;
          rec.dynamicHeader = null;
        } else {
          var hlit = br.read(5) + 257;
          var hdist = br.read(5) + 1;
          var hclen = br.read(4) + 4;
          var clLens = new Array(19);
          for (var ci = 0; ci < 19; ci++) clLens[ci] = 0;
          for (var k = 0; k < hclen; k++) clLens[CL_ORDER[k]] = br.read(3);
          var clHuff = buildHuffman(clLens);
          var lens = [], lenCount = hlit + hdist;
          while (lens.length < lenCount) {
            var sym = decodeSym(br, clHuff);
            if (sym < 16) lens.push(sym);
            else if (sym === 16) { var rep = br.read(2) + 3, prev = lens[lens.length - 1]; for (var r = 0; r < rep; r++) lens.push(prev); }
            else if (sym === 17) { var rep2 = br.read(3) + 3; for (var r2 = 0; r2 < rep2; r2++) lens.push(0); }
            else { var rep3 = br.read(7) + 11; for (var r3 = 0; r3 < rep3; r3++) lens.push(0); }
          }
          if (lens.length > lenCount) lens.length = lenCount;
          lit = buildHuffman(lens.slice(0, hlit));
          dist = buildHuffman(lens.slice(hlit));
          rec.dynamicHeader = { hlit: hlit, hdist: hdist, hclen: hclen, litLengths: lens.slice(0, hlit), distLengths: lens.slice(hlit) };
        }
        while (true) {
          var code = decodeSym(br, lit);
          if (code < 256) { out.push(code); rec.literals++; }
          else if (code === 256) break;
          else {
            var li = code - 257;
            if (li < 0 || li >= LEN_BASE.length) throw new Error('非法长度码 ' + code);
            var length = LEN_BASE[li] + (LEN_EXTRA[li] ? br.read(LEN_EXTRA[li]) : 0);
            var dsym = decodeSym(br, dist);
            if (dsym >= DIST_BASE.length) throw new Error('非法距离码 ' + dsym);
            var distance = DIST_BASE[dsym] + (DIST_EXTRA[dsym] ? br.read(DIST_EXTRA[dsym]) : 0);
            if (distance > out.length) throw new Error('回溯距离超出已解出的数据');
            for (var m = 0; m < length; m++) out.push(out[out.length - distance]);
            rec.matches++; rec.literals += 0; rec.matchedBytes = (rec.matchedBytes || 0) + length;
          }
        }
      } else {
        throw new Error('非法块类型 3（数据损坏）');
      }
      rec.endBit = br.bitpos;
      rec.bytes = out.length - t0;
      rec.trailingBits = 0;
      blocks.push(rec);
      if (final) break main;
    }

    var consumedBytes = Math.ceil(br.bitpos / 8);
    return { out: Uint8Array.from(out), blocks: blocks, consumedBytes: consumedBytes, endBit: br.bitpos };
  }

  // 只跑头 + 块结构，不解内容：用于超大文件（几 MB 也能秒出 block 列表）
  function walk(bytes, startByte, endByte) {
    var br = new BitReader(bytes, startByte || 0);
    var limitBits = (endByte === undefined ? bytes.length : endByte) * 8;
    var blocks = [], fixed = null;
    main:
    while (true) {
      if (br.bitpos + 3 > limitBits) throw new Error('解压越界：没读到结束块');
      var blockStart = br.bitpos;
      var final = br.read(1);
      var type = br.read(2);
      var rec = { type: type, final: !!final, startBit: blockStart, endBit: 0, literals: 0, matches: 0, bytes: 0, matchedBytes: 0 };
      if (type === 0) {
        br.alignByte();
        var len = br.read(16);
        var nlen = br.read(16);
        if ((len ^ 0xffff) !== nlen) throw new Error('stored 块 LEN/NLEN 校验失败');
        rec.bytes = len; br.bitpos += len * 8;
      } else if (type === 1 || type === 2) {
        var lit, dist;
        if (type === 1) {
          if (!fixed) fixed = fixedTables();
          lit = fixed.lit; dist = fixed.dist; rec.dynamicHeader = null;
        } else {
          var hlit = br.read(5) + 257, hdist = br.read(5) + 1, hclen = br.read(4) + 4;
          var clLens = new Array(19);
          for (var ci = 0; ci < 19; ci++) clLens[ci] = 0;
          for (var k = 0; k < hclen; k++) clLens[CL_ORDER[k]] = br.read(3);
          var clHuff = buildHuffman(clLens);
          var lens = [], lenCount = hlit + hdist;
          while (lens.length < lenCount) {
            var sym = decodeSym(br, clHuff);
            if (sym < 16) lens.push(sym);
            else if (sym === 16) { var rep = br.read(2) + 3, prev = lens[lens.length - 1]; for (var r = 0; r < rep; r++) lens.push(prev); }
            else if (sym === 17) { var rep2 = br.read(3) + 3; for (var r2 = 0; r2 < rep2; r2++) lens.push(0); }
            else { var rep3 = br.read(7) + 11; for (var r3 = 0; r3 < rep3; r3++) lens.push(0); }
          }
          if (lens.length > lenCount) lens.length = lenCount;
          lit = buildHuffman(lens.slice(0, hlit));
          dist = buildHuffman(lens.slice(hlit));
          rec.dynamicHeader = { hlit: hlit, hdist: hdist, hclen: hclen, litLengths: lens.slice(0, hlit), distLengths: lens.slice(hlit) };
        }
        while (true) {
          var code = decodeSym(br, lit);
          if (code < 256) { rec.literals++; rec.bytes++; }
          else if (code === 256) break;
          else {
            var li = code - 257;
            if (li < 0 || li >= LEN_BASE.length) throw new Error('非法长度码 ' + code);
            var length = LEN_BASE[li] + (LEN_EXTRA[li] ? br.read(LEN_EXTRA[li]) : 0);
            var dsym = decodeSym(br, dist);
            if (dsym >= DIST_BASE.length) throw new Error('非法距离码 ' + dsym);
            var distance = DIST_BASE[dsym] + (DIST_EXTRA[dsym] ? br.read(DIST_EXTRA[dsym]) : 0);
            rec.matches++; rec.bytes += length; rec.matchedBytes += length;
          }
        }
      } else {
        throw new Error('非法块类型 3（数据损坏）');
      }
      rec.endBit = br.bitpos;
      blocks.push(rec);
      if (final) break main;
    }
    return { blocks: blocks, consumedBytes: Math.ceil(br.bitpos / 8), endBit: br.bitpos, outSize: blocks.reduce(function (a, b) { return a + b.bytes; }, 0) };
  }

  function parseAndInflate(bytes) {
    var meta = parse(bytes);
    var inf = inflate(bytes, meta.dataStart, meta.dataEnd);
    var crcCalc = crc32(inf.out, 0, inf.out.length);
    meta.inflate = inf;
    meta.crcCalc = crcCalc;
    meta.crcOk = crcCalc === meta.crcRead;
    meta.isizeOk = (inf.out.length >>> 0) === meta.isize;
    return meta;
  }

  return {
    crc32: crc32,
    parse: parse,
    inflate: inflate,
    walk: walk,
    parseAndInflate: parseAndInflate,
    // 暴露给测试用
    _buildHuffman: buildHuffman,
    _decodeSym: decodeSym,
    _BitReader: BitReader
  };
});
