/* contrast.js — 纯函数实现的 WCAG 2.1 对比度计算与配色修正工具
 * 浏览器可用（挂到 window.CContrast），Node 可 require（自检脚本用）。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CContrast = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 颜色解析 ----------
  function clamp255(v) { return Math.max(0, Math.min(255, Math.round(v))); }

  // 支持 #abc / #aabbcc / rgb(r,g,b) / rgba(r,g,b,a) / hsl(h,s%,l%)
  function parseColor(input) {
    if (input == null) return null;
    let s = String(input).trim().toLowerCase();
    if (!s) return null;

    if (s[0] === '#') {
      s = s.slice(1);
      if (s.length === 3) {
        s = s.split('').map((c) => c + c).join('');
      }
      if (s.length !== 6 || !/^[0-9a-f]{6}$/.test(s)) return null;
      return {
        r: parseInt(s.slice(0, 2), 16),
        g: parseInt(s.slice(2, 4), 16),
        b: parseInt(s.slice(4, 6), 16),
      };
    }

    let m = s.match(/^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)/);
    if (m) {
      return { r: clamp255(+m[1]), g: clamp255(+m[2]), b: clamp255(+m[3]) };
    }

    m = s.match(/^hsla?\(\s*([\d.]+)\s*(?:deg)?\s*[, ]\s*([\d.]+)%?\s*[, ]\s*([\d.]+)%?/);
    if (m) {
      return hslToRgb(+m[1], +m[2] / 100, +m[3] / 100);
    }
    return null;
  }

  function normalizeHex(input) {
    const c = parseColor(input);
    if (!c) return null;
    return rgbToHex(c.r, c.g, c.b);
  }

  function rgbToHex(r, g, b) {
    const h = (n) => clamp255(n).toString(16).padStart(2, '0');
    return '#' + h(r) + h(g) + h(b);
  }

  function hexToRgb(hex) {
    const c = parseColor(hex);
    return c || { r: 0, g: 0, b: 0 };
  }

  function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360 / 360;
    let r, g, b;
    if (s === 0) { r = g = b = l; }
    else {
      const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
      };
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    return { r: clamp255(r * 255), g: clamp255(g * 255), b: clamp255(b * 255) };
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = (g - b) / d + (g < b ? 6 : 0); break;
        case g: h = (b - r) / d + 2; break;
        case b: h = (r - g) / d + 4; break;
      }
      h /= 6;
    }
    return { h: h * 360, s: s, l: l };
  }

  // ---------- WCAG 对比度 ----------
  function relLuminance(rgb) {
    const ch = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(rgb.r) + 0.7152 * ch(rgb.g) + 0.0722 * ch(rgb.b);
  }

  function contrastRatio(a, b) {
    const ca = typeof a === 'string' ? parseColor(a) : a;
    const cb = typeof b === 'string' ? parseColor(b) : b;
    if (!ca || !cb) return 0;
    const la = relLuminance(ca), lb = relLuminance(cb);
    const hi = Math.max(la, lb), lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }

  function passSummary(ratio) {
    return {
      aaa: ratio >= 7,
      aa: ratio >= 4.5,
      large: ratio >= 3,
      ui: ratio >= 3,
    };
  }

  // ---------- 修正与生成 ----------
  // 在保持色相的前提下，让前景色向黑/白方向移动，刚好越过目标对比度。
  // 返回 { candidates: [hex,...] }，按「改动最小」优先取第一档。
  function nudgeToTarget(fg, bg, need) {
    const c = parseColor(fg);
    if (!c) return null;
    if (contrastRatio(c, bg) >= need) return null;

    const hsl = rgbToHsl(c.r, c.g, c.b);
    const bgLum = relLuminance(parseColor(bg));
    // 判断「调亮更有效」还是「调暗更有效」：看背景亮度
    const lightenBetter = bgLum < 0.5;

    const out = [];
    // 在 L 轴上二分，寻找临界值；两侧都试，取改动更小的
    function solve(dir) {
      // dir = +1 调亮, -1 调暗；搜寻 L 的临界点
      let lo = hsl.l, hi = dir > 0 ? 1 : 0;
      if (contrastRatio(hslToRgb(hsl.h, hsl.s, hi), bg) < need) return null;
      for (let i = 0; i < 22; i++) {
        const mid = (lo + hi) / 2;
        const test = hslToRgb(hsl.h, hsl.s, mid);
        if (contrastRatio(test, bg) >= need) hi = mid; else lo = mid;
      }
      return { L: hi, prev: lo };
    }

    const up = solve(1);
    const dn = solve(-1);
    const picks = [];
    if (up) picks.push(up);
    if (dn) picks.push(dn);
    picks.sort((x, y) => Math.abs(x.L - hsl.l) - Math.abs(y.L - hsl.l));

    for (const p of picks) {
      // 恰好刚好过线的那一档
      const just = hslToRgb(hsl.h, hsl.s, p.L);
      out.push(rgbToHex(just.r, just.g, just.b));
      // 稍微再退一步（留足余量）
      const safeL = p.L + (p.L > hsl.l ? 0.04 : -0.04);
      if (safeL >= 0 && safeL <= 1) {
        const safe = hslToRgb(hsl.h, hsl.s, safeL);
        const hx = rgbToHex(safe.r, safe.g, safe.b);
        if (!out.includes(hx)) out.push(hx);
      }
    }
    return { candidates: out.slice(0, 4) };
  }

  // 给定背景，返回对比度更高的黑白文字色
  function bestText(bg) {
    const bgc = parseColor(bg);
    if (!bgc) return '#000000';
    const black = contrastRatio({ r: 0, g: 0, b: 0 }, bgc);
    const white = contrastRatio({ r: 255, g: 255, b: 255 }, bgc);
    return black >= white ? '#000000' : '#ffffff';
  }

  // 从 fg 到 bg 之间插值出 n 档灰度（保持色相，只改明度），用于看边界
  function grayLadder(fg, bg, n) {
    const a = parseColor(fg), b = parseColor(bg);
    if (!a || !b) return [];
    const ha = rgbToHsl(a.r, a.g, a.b);
    const hb = rgbToHsl(b.r, b.g, b.b);
    const steps = Math.max(2, n || 7);
    const arr = [];
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const L = ha.l + (hb.l - ha.l) * t;
      const H = ha.h + (hb.h - ha.h) * t;
      const S = ha.s + (hb.s - ha.s) * t;
      const c = hslToRgb(H, S, L);
      arr.push(rgbToHex(c.r, c.g, c.b));
    }
    return arr;
  }

  function randomHex() {
    return rgbToHex(Math.random() * 255, Math.random() * 255, Math.random() * 255);
  }

  return {
    parseColor,
    normalizeHex,
    rgbToHex,
    hexToRgb,
    hslToRgb,
    rgbToHsl,
    relLuminance,
    contrastRatio,
    passSummary,
    nudgeToTarget,
    bestText,
    grayLadder,
    randomHex,
  };
});
