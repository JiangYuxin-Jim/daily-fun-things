/* forge.js — Favicon Forge 核心引擎（纯函数，可在 Node 与浏览器共用） */
(function (root) {
  'use strict';

  // 两种图案风格
  const STYLES = {
    tech:  { key: 'tech',  label: '科技切角', rect: 'rounded', ink: '#' },
    juicy: { key: 'juicy', label: '圆润果冻', rect: 'circle',  ink: '@' },
    blocky:{ key: 'blocky',label: '像素方块', rect: 'square',  ink: '&' },
    mark:  { key: 'mark',  label: '几何印记', rect: 'diamond', ink: '%' }
  };

  function hashSeed(s) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // mulberry32 确定性 PRNG
  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hsl(h, s, l) {
    return 'hsl(' + Math.round(((h % 360) + 360) % 360) + ' ' + Math.round(s) + '% ' + Math.round(l) + '%)';
  }

  // 5x5 像素位图模板，用 # 标记点亮
  const GLYPHS = {
    A: ['01110','10001','11111','10001','10001'],
    B: ['11110','10001','11110','10001','11110'],
    C: ['01111','10000','10000','10000','01111'],
    D: ['11110','10001','10001','10001','11110'],
    E: ['11111','10000','11110','10000','11111'],
    F: ['11111','10000','11110','10000','10000'],
    G: ['01111','10000','10011','10001','01111'],
    H: ['10001','10001','11111','10001','10001'],
    I: ['11111','00100','00100','00100','11111'],
    J: ['00111','00010','00010','10010','01100'],
    K: ['10001','10010','11100','10010','10001'],
    L: ['10000','10000','10000','10000','11111'],
    M: ['10001','11011','10101','10001','10001'],
    N: ['10001','11001','10101','10011','10001'],
    O: ['01110','10001','10001','10001','01110'],
    P: ['11110','10001','11110','10000','10000'],
    Q: ['01110','10001','10101','10010','01101'],
    R: ['11110','10001','11110','10010','10001'],
    S: ['01111','10000','01110','00001','11110'],
    T: ['11111','00100','00100','00100','00100'],
    U: ['10001','10001','10001','10001','01110'],
    V: ['10001','10001','10001','01010','00100'],
    W: ['10001','10001','10101','11011','10001'],
    X: ['10001','01010','00100','01010','10001'],
    Y: ['10001','01010','00100','00100','00100'],
    Z: ['11111','00010','00100','01000','11111'],
    '.': ['00000','00000','00000','00000','00100'],
    '嗯': ['01110','10001','01110','00000','11111']
  };

  function glyphOf(ch) {
    const up = String(ch || '?').toUpperCase();
    return GLYPHS[up] || GLYPHS['O'];
  }

  // 由名字派生一组稳定参数
  function derive(name, brief, style) {
    const seed = hashSeed(String(name || '').trim() + '|' + String(brief || '') + '|' + String(style || ''));
    const rng = makeRng(seed);
    const st = STYLES[style] || STYLES.tech;
    const hue = Math.floor(rng() * 360);
    const cfg = {
      seed: seed,
      style: st.key,
      hue: hue,
      hue2: (hue + 40 + Math.floor(rng() * 90)) % 360,
      sat: 55 + Math.floor(rng() * 30),
      bgL: 34 + Math.floor(rng() * 14),
      fgL: 92,
      rot: st.key === 'mark' ? Math.floor(rng() * 4) * 15 : 0,
      shadow: rng() > 0.45,
      tilt: Math.floor(rng() * 9) - 4
    };
    // 第一个字母；没有字母就用 '?'
    const m = String(name || '').match(/[A-Za-z]/);
    cfg.letter = (m ? m[0] : '?').toUpperCase();
    return cfg;
  }

  // 生成 svg 字符串（任意尺寸）
  function buildSvg(name, brief, style, size) {
    size = Math.max(16, Math.min(1024, Math.floor(size || 256)));
    const c = derive(name, brief, style);
    const st = STYLES[c.style] || STYLES.tech;
    const s = size;
    const pad = Math.round(s * 0.08);
    const glyph = glyphOf(c.letter);
    const cells = [];
    const gap = Math.max(1, Math.round(s / 5 * 0.06));
    const cell = (s - pad * 2 - gap * 4) / 5;
    // 背景形状
    let bgShape;
    const r = Math.round(s * (st.key === 'blocky' ? 0.02 : st.key === 'juicy' ? 0.28 : 0.22));
    if (st.key === 'circle') {
      bgShape = '<circle cx="' + s / 2 + '" cy="' + s / 2 + '" r="' + (s / 2) + '"/>';
    } else if (st.key === 'diamond') {
      const c2 = s / 2, r2 = s / 2;
      bgShape = '<path d="M' + c2 + ' 0 L' + s + ' ' + c2 + ' L' + c2 + ' ' + s + ' L0 ' + c2 + ' Z"/>';
    } else if (st.key === 'square') {
      bgShape = '<rect x="0" y="0" width="' + s + '" height="' + s + '" rx="' + r + '"/>';
    } else {
      // 科技切角：一侧切掉一个角
      const cut = Math.round(s * 0.26);
      bgShape = '<path d="M' + cut + ' 0 H' + s + ' V' + (s - cut) + ' L' + (s - cut) + ' ' + s + ' H0 V' + cut + ' Z"/>';
    }
    // 字母像素块
    let gx = s / 2 - (cell * 5 + gap * 4) / 2;
    let gy = s / 2 - (cell * 5 + gap * 4) / 2;
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        if (glyph[y][x] === '1') {
          cells.push('<rect x="' + (gx + x * (cell + gap)).toFixed(2) + '" y="' + (gy + y * (cell + gap)).toFixed(2) +
            '" width="' + cell.toFixed(2) + '" height="' + cell.toFixed(2) + '" rx="' + (cell * 0.18).toFixed(2) + '"/>');
        }
      }
    }
    const gid = 'g' + (c.seed % 100000);
    const defs =
      '<linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0%" stop-color="' + hsl(c.hue, c.sat + 10, c.bgL - 6) + '"/>' +
      '<stop offset="100%" stop-color="' + hsl(c.hue2, c.sat, c.bgL + 10) + '"/></linearGradient>' +
      (c.shadow
        ? '<filter id="' + gid + 's" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="' +
          Math.max(1, s * 0.012).toFixed(2) + '" stdDeviation="' + Math.max(1, s * 0.03).toFixed(2) +
          '" flood-color="rgba(0,0,0,.45)"/></filter>'
        : '');
    const fg = hsl(c.hue2, Math.max(0, c.sat - 25), c.fgL);
    const tint = hsl(c.hue, Math.max(0, c.sat - 15), Math.min(100, c.fgL + 4));
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + s + '" height="' + s + '" viewBox="0 0 ' + s + ' ' + s + '">' +
      '<defs>' + defs + '</defs>' +
      '<g' + (c.shadow ? ' filter="url(#' + gid + 's)"' : '') + '>' +
      '<g fill="url(#' + gid + ')">' + bgShape + '</g>' +
      '<g fill="' + fg + '" transform="rotate(' + c.tilt + ' ' + s / 2 + ' ' + s / 2 + ')">' +
        '<g fill="' + fg + '">' + cells.join('') + '</g>' +
      '</g>' +
      '<g fill="' + tint + '" transform="rotate(' + c.rot + ' ' + s / 2 + ' ' + s / 2 + ')" opacity="0.35">' + bgShape + '</g>' +
      '</g>' +
      '</svg>';
  }

  // 生成 HTML <link> 标签串
  function linkTags(base) {
    base = base || 'favicon';
    return [
      '<link rel="icon" type="image/svg+xml" href="' + base + '.svg">',
      '<link rel="alternate icon" type="image/png" href="' + base + '-32.png" sizes="32x32">',
      '<link rel="apple-touch-icon" href="' + base + '-apple-touch-icon.png" sizes="180x180">',
      '<meta name="theme-color" content="">'
    ].join('\n');
  }

  const api = { STYLES: STYLES, GLYPHS: GLYPHS, hashSeed: hashSeed, makeRng: makeRng, glyphOf: glyphOf, derive: derive, buildSvg: buildSvg, linkTags: linkTags };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Forge = api;
})(typeof window !== 'undefined' ? window : globalThis);
