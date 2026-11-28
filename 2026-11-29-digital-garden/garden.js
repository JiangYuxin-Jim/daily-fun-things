/* 花园引擎 · 零依赖纯函数
 * 笔记 = 一颗种子，笔记得越长越充实，长成的植物越高。
 * 双向链接把草茎连起来，形成花园的网络。
 */
(function (root) {
  'use strict';

  var GROWTH_STAGES = ['种子', '发芽', '幼苗', '草', '灌木', '小树', '大树', '古树'];

  function hashStr(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // 简单确定性伪随机（mulberry32）
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function countWords(text) {
    if (!text) return 0;
    var cn = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
    var en = (text.replace(/[\u4e00-\u9fa5]/g, ' ')
      .match(/[A-Za-z0-9_]+/g) || []).length;
    return cn + en;
  }

  // 成长值 = 字数 + 链接数加成；阶段 0..7
  function stageOf(words, linkCount) {
    var score = words + (linkCount || 0) * 25;
    var limits = [0, 30, 80, 180, 350, 600, 1000, 1600];
    var st = 0;
    for (var i = 0; i < limits.length; i++) if (score >= limits[i]) st = i;
    return st;
  }

  function stageName(st) { return GROWTH_STAGES[Math.max(0, Math.min(7, st))]; }

  // 从笔记里抽 [[双链]]
  function extractLinks(text) {
    var out = [];
    var re = /\[\[([^\[\]\n]{1,80})\]\]/g, m;
    while ((m = re.exec(text || '')) !== null) {
      var t = m[1].trim();
      if (t && out.indexOf(t) === -1) out.push(t);
    }
    return out;
  }

  function extractTags(text) {
    var out = [];
    var re = /(^|[\s，。！？、,.(（])#([\u4e00-\u9fa5A-Za-z0-9_\-]{1,20})/g, m;
    while ((m = re.exec(text || '')) !== null) {
      var t = m[2];
      if (out.indexOf(t) === -1) out.push(t);
    }
    return out;
  }

  function titleOf(note) {
    var first = (note.content || '').split('\n')[0].trim();
    return first ? first.slice(0, 40) : '未命名';
  }

  /* 构建花园：
   * notes: [{id, content, created}]
   * 返回 { nodes, edges, degree, orphans, stats }
   */
  function buildGarden(notes) {
    var titleMap = {};       // 标题(小写) -> note id
    var byId = {};
    var list = [];
    var i, j;

    for (i = 0; i < notes.length; i++) {
      var n = notes[i];
      var title = titleOf(n);
      var words = countWords(n.content);
      var links = extractLinks(n.content);
      var tags = extractTags(n.content);
      var node = {
        id: n.id,
        title: title,
        content: n.content,
        created: n.created || 0,
        words: words,
        tags: tags,
        rawLinks: links,
        linkIds: [],
        stage: 0
      };
      list.push(node);
      byId[n.id] = node;
      var key = title.toLowerCase();
      if (!titleMap[key]) titleMap[key] = n.id;
    }

    // 解析链接 -> id
    for (i = 0; i < list.length; i++) {
      var ln = list[i];
      for (j = 0; j < ln.rawLinks.length; j++) {
        var tid = titleMap[ln.rawLinks[j].toLowerCase()];
        if (tid && tid !== ln.id && ln.linkIds.indexOf(tid) === -1) ln.linkIds.push(tid);
      }
    }

    // 反向链接
    var backlinks = {};
    for (i = 0; i < list.length; i++) backlinks[list[i].id] = [];
    for (i = 0; i < list.length; i++) {
      for (j = 0; j < list[i].linkIds.length; j++) {
        backlinks[list[i].linkIds[j]].push(list[i].id);
      }
    }

    // 边（去重：a<b）
    var edgeSet = {}, edges = [];
    for (i = 0; i < list.length; i++) {
      var a = list[i].id;
      for (j = 0; j < list[i].linkIds.length; j++) {
        var b = list[i].linkIds[j];
        var k = a < b ? a + '|' + b : b + '|' + a;
        if (!edgeSet[k]) { edgeSet[k] = 1; edges.push([a, b]); }
      }
    }

    var degree = {};
    for (i = 0; i < list.length; i++) {
      degree[list[i].id] = list[i].linkIds.length + backlinks[list[i].id].length;
    }
    for (i = 0; i < list.length; i++) {
      list[i].stage = stageOf(list[i].words, degree[list[i].id]);
      list[i].backlinks = backlinks[list[i].id];
    }

    var orphans = list.filter(function (x) { return degree[x.id] === 0; }).map(function (x) { return x.id; });

    // 连通分量
    var comp = {}, compId = 0, sizes = [];
    for (i = 0; i < list.length; i++) {
      var sid = list[i].id;
      if (comp[sid] !== undefined) continue;
      var stack = [sid]; comp[sid] = compId; var size = 0;
      while (stack.length) {
        var cur = stack.pop(); size++;
        var nb = byId[cur].linkIds.concat(backlinks[cur]);
        for (j = 0; j < nb.length; j++) {
          if (comp[nb[j]] === undefined) { comp[nb[j]] = compId; stack.push(nb[j]); }
        }
      }
      sizes.push(size); compId++;
    }

    var totalWords = 0;
    for (i = 0; i < list.length; i++) totalWords += list[i].words;

    return {
      nodes: list,
      byId: byId,
      edges: edges,
      degree: degree,
      orphans: orphans,
      stats: {
        notes: list.length,
        words: totalWords,
        links: edges.length,
        orphanCount: orphans.length,
        clusters: compId,
        biggestCluster: sizes.length ? Math.max.apply(null, sizes) : 0,
        maxStage: list.reduce(function (m, x) { return Math.max(m, x.stage); }, 0)
      }
    };
  }

  /* 布局：环 + 力导向（确定性种子），返回 id -> {x,y} */
  function layout(garden, width, height, iterations) {
    var nodes = garden.nodes;
    var pos = {};
    if (!nodes.length) return pos;
    var r0 = Math.min(width, height) * 0.34;
    nodes.forEach(function (n, i) {
      var ang = (i / nodes.length) * Math.PI * 2;
      var r = r0 * (0.55 + 0.45 * rng(hashStr(n.id))());
      pos[n.id] = { x: width / 2 + Math.cos(ang) * r, y: height / 2 + Math.sin(ang) * r };
    });
    var iters = iterations || 240;
    var k = Math.sqrt((width * height) / nodes.length) * 0.55;
    var t = width / 10;
    for (var it = 0; it < iters; it++) {
      var disp = {};
      nodes.forEach(function (n) { disp[n.id] = { x: 0, y: 0 }; });
      // 斥力
      for (var i = 0; i < nodes.length; i++) {
        for (var j = i + 1; j < nodes.length; j++) {
          var a = nodes[i].id, b = nodes[j].id;
          var dx = pos[a].x - pos[b].x, dy = pos[a].y - pos[b].y;
          var d2 = dx * dx + dy * dy;
          if (d2 < 1) { d2 = 1; dx = (rng(hashStr(a + b))() - 0.5); dy = (rng(hashStr(b + a))() - 0.5); }
          var d = Math.sqrt(d2);
          var f = (k * k) / d;
          var ux = dx / d, uy = dy / d;
          disp[a].x += ux * f; disp[a].y += uy * f;
          disp[b].x -= ux * f; disp[b].y -= uy * f;
        }
      }
      // 引力（边）
      for (var e = 0; e < garden.edges.length; e++) {
        var p = garden.edges[e][0], q = garden.edges[e][1];
        var ex = pos[p].x - pos[q].x, ey = pos[p].y - pos[q].y;
        var ed = Math.sqrt(ex * ex + ey * ey) || 1;
        var ef = (ed * ed) / k;
        var vx = (ex / ed) * ef, vy = (ey / ed) * ef;
        disp[p].x -= vx; disp[p].y -= vy;
        disp[q].x += vx; disp[q].y += vy;
      }
      // 向心力 + 位移
      nodes.forEach(function (n) {
        var d = disp[n.id];
        var dl = Math.sqrt(d.x * d.x + d.y * d.y) || 1;
        var step = Math.min(dl, t);
        pos[n.id].x += (d.x / dl) * step + (width / 2 - pos[n.id].x) * 0.015;
        pos[n.id].y += (d.y / dl) * step + (height / 2 - pos[n.id].y) * 0.015;
        var pad = 40;
        pos[n.id].x = Math.max(pad, Math.min(width - pad, pos[n.id].x));
        pos[n.id].y = Math.max(pad, Math.min(height - pad, pos[n.id].y));
      });
      t *= 0.965;
    }
    return pos;
  }

  /* 建议：孤儿笔记提示 + 低阶笔记浇水建议 */
  function suggest(garden) {
    var out = [];
    if (garden.orphans.length) {
      out.push('有 ' + garden.orphans.length + ' 颗种子还是孤岛，可以加 [[双链]] 把它们连进花园。');
    }
    var small = garden.nodes.filter(function (n) { return n.words < 30; }).length;
    if (small) out.push(small + ' 篇还很短，继续写几行就能长大一阶。');
    if (garden.stats.clusters > 3) out.push('花园分成 ' + garden.stats.clusters + ' 片彼此独立的区域，试试让它们互链。');
    if (garden.stats.links === 0 && garden.nodes.length > 1) out.push('还没有任何链接，用 [[标题]] 把两篇笔记牵起来吧。');
    if (!out.length) out.push('花园状态很健康，继续写就好 🌱');
    return out;
  }

  var api = {
    GROWTH_STAGES: GROWTH_STAGES,
    hashStr: hashStr,
    rng: rng,
    countWords: countWords,
    stageOf: stageOf,
    stageName: stageName,
    extractLinks: extractLinks,
    extractTags: extractTags,
    titleOf: titleOf,
    buildGarden: buildGarden,
    layout: layout,
    suggest: suggest
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Garden = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
