/* 链接体检 · core.js
 * GitHub 风格锚点 slug + Markdown 链接抽取 + 死链/重复 id/空链接/未闭合 体检。
 * 纯本地、零依赖，Node 与浏览器通用（UMD 风格）。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LinkAudit = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 锚点 slug（GitHub 规则） ---------------- */

  // GitHub: 小写 → 去标点(保留 字母 数字 空格 连字符 _) → 空格变 -；中文保留
  function slugify(text) {
    var s = String(text).trim().toLowerCase();
    s = s.replace(/[*`~]/g, '');                 // 行内强调符号不算标题文字（下划线保留，GitHub 也是）
    s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'); // 链接保留文字
    s = s.replace(/[^\w\u4e00-\u9fff\u3400-\u4dbf\s-]/g, '');
    s = s.replace(/\s/g, '-');
    return s;
  }

  /* ---------------- Markdown 抽取 ---------------- */

  // 提取所有标题（ATX + 首两行 setext）：{ level, text, slug, line }
  function extractHeadings(lines) {
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      var m = ln.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (m) {
        var t = m[2].trim();
        out.push({ level: m[1].length, text: t, slug: slugify(t), line: i + 1 });
        continue;
      }
      // setext：下一行是 === / ---
      if (i + 1 < lines.length && ln.trim() && /^\s{0,3}(=+|-+)\s*$/.test(lines[i + 1]) && !/^\s*\|/.test(ln)) {
        var sep = lines[i + 1].trim();
        // 避免把 --- 分隔线误判成标题
        if (sep.length >= 2 || (sep[0] === '=' && sep.length >= 1)) {
          out.push({ level: sep[0] === '=' ? 1 : 2, text: ln.trim(), slug: slugify(ln.trim()), line: i + 1 });
          i++;
        }
      }
    }
    return out;
  }

  // 跳过代码块（``` / ~~~）内的行：返回布尔数组
  function codeMask(lines) {
    var mask = [], inFence = false, fence = '';
    for (var i = 0; i < lines.length; i++) {
      var t = lines[i].trim();
      var f = t.match(/^(`{3,}|~{3,})/);
      if (f) {
        if (!inFence) { inFence = true; fence = f[1][0]; mask[i] = true; continue; }
        if (f[1][0] === fence && /^(`{3,}|~{3,})\s*$/.test(t)) { inFence = false; mask[i] = true; continue; }
      }
      mask[i] = inFence;
    }
    return mask;
  }

  // 去掉行内代码片段，防止把 `code` 里的东西当链接
  function stripInlineCode(line) {
    return line.replace(/`[^`]*`/g, function (s) { return ' '.repeat(s.length); });
  }

  // 抽取所有链接：行内 [text](url)、引用 [text][id] + 定义、图片 ![alt](src)、尖括号自动链接
  // 返回 { line, col, text, url, kind: 'inline'|'ref'|'image'|'autolink', isExternal }
  function extractLinks(lines, mask) {
    var found = [];
    var defs = {};
    var i, ln, m;

    // 第一遍：引用式定义  [id]: url
    for (i = 0; i < lines.length; i++) {
      if (mask[i]) continue;
      m = lines[i].match(/^\s{0,3}\[([^\]]+)\]:\s*(\S+)/);
      if (m) defs[m[1].trim().toLowerCase()] = m[2].replace(/^<|>$/g, '');
    }

    var reInline = /(!?)\[([^\]]*)\]\(([^)\s]*(?:\s+"[^"]*")?)\)/g;
    for (i = 0; i < lines.length; i++) {
      if (mask[i]) continue;
      ln = stripInlineCode(lines[i]);

      // 跳过引用定义行本身
      if (/^\s{0,3}\[[^\]]+\]:\s*\S+/.test(lines[i])) continue;

      while ((m = reInline.exec(ln))) {
        var url = m[3].split(/\s+/)[0].replace(/^<|>$/g, '');
        found.push({
          line: i + 1,
          col: m.index + 1,
          text: m[2],
          url: url,
          kind: m[1] === '!' ? 'image' : 'inline',
          isExternal: isExternal(url)
        });
      }

      // 引用式 [text][id] 与快捷 [id]
      var reRef = /\[([^\]]+)\](?:\[([^\]]*)\])?/g;
      while ((m = reRef.exec(ln))) {
        var t = m[1], id = (m[2] || t).trim().toLowerCase();
        if (m[2] === '' ) continue;
        if (defs.hasOwnProperty(id)) {
          found.push({
            line: i + 1, col: m.index + 1, text: t, url: defs[id],
            kind: 'ref', isExternal: isExternal(defs[id])
          });
        }
      }

      // 自动链接 <https://...>
      var reAuto = /<((?:https?|mailto):[^>\s]+)>/g;
      while ((m = reAuto.exec(ln))) {
        found.push({ line: i + 1, col: m.index + 1, text: m[1], url: m[1], kind: 'autolink', isExternal: true });
      }
    }
    return { links: found, defs: defs };
  }

  function isExternal(url) {
    return /^(https?:)?\/\//i.test(url) || /^mailto:/i.test(url) || /^tel:/i.test(url);
  }

  /* ---------------- 体检 ---------------- */

  function checkAnchors(link, slugs) {
    // url 形如 #foo 或 file.md#foo
    var parts = link.url.split('#');
    var anchor = parts[1];
    if (!anchor) return null;
    var a = decodeAnchor(anchor);
    if (a === '') return { level: 'warn', code: 'EMPTY_ANCHOR', msg: '只有 # 没有锚点' };
    if (slugs[a] === undefined) {
      // 允许 GitHub 的 user-content- 前缀
      if (slugs['user-content-' + a] !== undefined) return null;
      return { level: 'err', code: 'BROKEN_ANCHOR', msg: '页内锚点 #' + a + ' 找不到对应标题' };
    }
    return null;
  }

  function decodeAnchor(a) {
    try { return decodeURIComponent(a).toLowerCase(); } catch (e) { return String(a).toLowerCase(); }
  }

  function audit(text) {
    var src = String(text);
    var lines = src.split(/\r\n|\r|\n/);
    var mask = codeMask(lines);
    // 先在每一行上抽取，再过滤掉代码块里的标题
    var headings = extractHeadings(lines);
    var realHeadings = [];
    for (var h = 0; h < headings.length; h++) {
      if (!mask[headings[h].line - 1]) realHeadings.push(headings[h]);
    }
    var slugs = {};
    var dupSlugs = [];
    for (var k = 0; k < realHeadings.length; k++) {
      var sl = realHeadings[k].slug;
      if (!sl) continue;
      if (slugs[sl] === undefined) slugs[sl] = 0;
      slugs[sl]++;
      if (slugs[sl] > 1) dupSlugs.push({ slug: sl, line: realHeadings[k].line });
    }
    // GitHub 会为重复 slug 追加 -1 -2，把这些也算作可用锚点
    function hasSlug(a) {
      if (slugs[a] !== undefined) return true;
      var mm = a.match(/^(.*)-(\d+)$/);
      if (mm && slugs[mm[1]] !== undefined && parseInt(mm[2], 10) < slugs[mm[1]]) return true;
      return false;
    }

    var ex = extractLinks(lines, mask);
    var links = ex.links;
    var issues = [];
    var i;

    // 逐个链接体检
    for (i = 0; i < links.length; i++) {
      var L = links[i];
      var base = { line: L.line, col: L.col, text: L.text, url: L.url, kind: L.kind };

      if (L.url === '' || L.url === '#') {
        issues.push(mix('err', 'EMPTY_LINK', '链接地址是空的 / 只有 #', base));
        continue;
      }
      if (/^javascript:/i.test(L.url)) {
        issues.push(mix('warn', 'JS_SCHEME', 'javascript: 链接（一般是别处想插入脚本）', base));
        continue;
      }
      if (!L.isExternal) {
        if (L.url.indexOf('#') !== -1 && L.url.indexOf('#') === 0) {
          var a = decodeAnchor(L.url.slice(1));
          if (a === '') issues.push(mix('warn', 'EMPTY_ANCHOR', '只有 # 没有锚点', base));
          else if (!hasSlug(a)) issues.push(mix('err', 'BROKEN_ANCHOR', '页内锚点 #' + a + ' 没找到对应标题', base));
        } else if (/\.md(#.*)?$/i.test(L.url)) {
          // 指向另一个文件：这里只看锚点，文件是否存在需外部知道
          var fpart = L.url.split('#');
          if (fpart[1] && fpart[1] !== '') {
            // 其他文件的锚点无法单独确认，标 info
            issues.push(mix('info', 'OTHER_FILE', '指向外部文件 ' + fpart[0] + '，请确认文件在', base));
          }
        } else if (/\.(png|jpe?g|gif|svg|webp|bmp|ico)(\?.*)?$/i.test(L.url)) {
          // 本地图片：只能提示
        }
      } else {
        // 外链：只做形态检查
        var u = L.url.replace(/^(https?):\/\//i, '').split('/')[0];
        if (L.url.indexOf('//') !== -1 && !/\./.test(u) && !/^localhost/i.test(u)) {
          issues.push(mix('warn', 'ODD_HOST', '外链主机名看起来不像域名：' + u, base));
        }
        if (/^http:\/\//i.test(L.url) && !/http:\/\/(localhost|127\.0\.0\.1|192\.168\.|10\.|0\.0\.0\.0)/i.test(L.url)) {
          issues.push(mix('info', 'HTTP_PLAIN', '外链仍然用 http://（可用 https:// 更安全）', base));
        }
      }
      if (L.kind === 'image' && L.url && !/^(https?:)?\/\//i.test(L.url) && L.url.charAt(0) !== '/') {
        issues.push(mix('info', 'REL_IMAGE', '相对路径图片 ' + L.url + '：浏览器里预览需确认文件在', base));
      }
      if (L.text && /\n/.test(L.text)) {
        issues.push(mix('warn', 'MULTILINE_TEXT', '链接文字里含换行', base));
      }
    }

    // 重复 slug
    for (i = 0; i < dupSlugs.length; i++) {
      issues.push({
        level: 'warn', code: 'DUP_ANCHOR', line: dupSlugs[i].line, col: 1,
        msg: '标题锚点 #' + dupSlugs[i].slug + ' 重复（GitHub 会自动加 -1/-2，但容易指错）',
        url: '#' + dupSlugs[i].slug, kind: 'heading', text: ''
      });
    }

    // 未闭合的链接 / 图片：出现 [ 但没有对应的 ](...)
    for (i = 0; i < lines.length; i++) {
      if (mask[i]) continue;
      var l = stripInlineCode(lines[i]);
      var open = (l.match(/!?\[[^\]]*\]\(/g) || []).length;
      var close = (l.match(/\]\([^)]*\)/g) || []).length;
      if (open > close) {
        issues.push({ level: 'warn', code: 'UNBALANCED', line: i + 1, col: 1,
          msg: '有以 ]( 开头的链接但没找到闭合的 )', url: '', kind: 'syntax', text: '' });
      }
    }

    var counts = { total: links.length, external: 0, internal: 0, anchor: 0, image: 0 };
    for (i = 0; i < links.length; i++) {
      if (links[i].kind === 'image') counts.image++;
      if (links[i].isExternal) counts.external++;
      else counts.internal++;
      if (links[i].url.charAt(0) === '#') counts.anchor++;
    }
    var errs = 0, warns = 0, infos = 0;
    for (i = 0; i < issues.length; i++) {
      if (issues[i].level === 'err') errs++;
      else if (issues[i].level === 'warn') warns++;
      else infos++;
    }

    return {
      headings: realHeadings,
      slugs: slugs,
      links: links,
      issues: issues,
      counts: counts,
      errors: errs, warns: warns, infos: infos,
      lineCount: lines.length
    };
  }

  function mix(level, code, msg, base) {
    return { level: level, code: code, msg: msg,
      line: base.line, col: base.col, text: base.text, url: base.url, kind: base.kind };
  }

  return {
    slugify: slugify,
    extractHeadings: extractHeadings,
    extractLinks: extractLinks,
    audit: audit,
    isExternal: isExternal,
    codeMask: codeMask
  };
});
