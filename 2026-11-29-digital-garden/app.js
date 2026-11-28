/* 数字花园 · 前端 */
(function () {
  'use strict';
  var G = window.Garden;
  var KEY = 'digital-garden-v1';
  var STAGE_COLOR = ['#5b6b62', '#7f9a86', '#8fc98f', '#7bd88f', '#6fd47c', '#63c46a', '#7ec86b', '#e8c46a'];
  var notes = [];
  var garden = null, pos = {}, selected = null, hovered = null;
  var cv, ctx, W = 0, H = 0, dpr = 1, needLayout = true;
  var cam = { x: 0, y: 0 };  // 已应用的平移偏移（仅用于拖拽手感）
  var drag = null, pan = null;

  var $ = function (id) { return document.getElementById(id); };

  /* ---------- 存储 ---------- */
  function uid() { return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) { var d = JSON.parse(raw); notes = (d.notes || []); return; }
    } catch (e) { /* 忽略损坏数据 */ }
    notes = demoNotes();
    save();
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ notes: notes })); } catch (e) { toast('保存失败：存储空间已满'); }
  }
  function demoNotes() {
    var now = Date.now();
    var d = function (i) { return now - i * 86400000; };
    return [
      { id: 'd1', created: d(9), content: '花园入口\n欢迎来到我的数字花园。这里没有时间线，只有想法慢慢生长。\n先从 [[什么是数字花园]] 和 [[如何做笔记]] 开始看。\n#入门' },
      { id: 'd2', created: d(8), content: '什么是数字花园\n像一个真花园：想法是种子，写作是浇水，链接是根系。\n和博客不同，它不按时间排序，而是按关联生长。\n相关： [[花园入口]]  [[常青笔记]]\n#理念' },
      { id: 'd3', created: d(7), content: '如何做笔记\n写作即思考。先把东西写下来，再慢慢重构。\n每条笔记应该讲清一件事，标题就是它的论点。\n用 [[常青笔记]] 的方法让笔记活得更久。\n#方法' },
      { id: 'd4', created: d(6), content: '常青笔记\n笔记的价值在于它的连接，而不是数量。\n写成可以独立阅读的完整想法，随时准备被复用。\n相关： [[如何做笔记]]  [[我的阅读清单]]\n#方法' },
      { id: 'd5', created: d(5), content: '我的阅读清单\n正在读的几本书和读后随想。\n关于链接的想法来自 [[常青笔记]]。\n#清单' },
      { id: 'd6', created: d(4), content: '周末去爬山\n天很蓝，风很大。山顶看到整个城市。\n没有链接，这颗种子还没发芽。#随笔' },
      { id: 'd7', created: d(2), content: '待整理的想法\n很多零散念头，下次再来浇水。' }
    ];
  }

  /* ---------- 交互与渲染 ---------- */
  function rebuild(keepSelection) {
    garden = G.buildGarden(notes);
    if (!keepSelection || (selected && !garden.byId[selected])) selected = garden.nodes.length ? garden.nodes[0].id : null;
    needLayout = true;
    renderStats(); renderList(); renderDetail(); renderTips();
  }

  function renderStats() {
    var s = garden.stats;
    $('sNotes').textContent = s.notes;
    $('sWords').textContent = s.words;
    $('sLinks').textContent = s.links;
    $('sClusters').textContent = s.clusters;
  }

  function renderList() {
    var q = ($('q').value || '').trim().toLowerCase();
    var el = $('list');
    var items = garden.nodes.slice();
    if (q) {
      items = items.filter(function (n) {
        return n.title.toLowerCase().indexOf(q) >= 0 ||
          n.content.toLowerCase().indexOf(q) >= 0 ||
          n.tags.some(function (t) { return t.toLowerCase().indexOf(q) >= 0; });
      });
    }
    items.sort(function (a, b) { return b.stage - a.stage || b.words - a.words; });
    if (!items.length) { el.innerHTML = '<div class="item" style="color:var(--dim);cursor:default">没有匹配的笔记</div>'; return; }
    el.innerHTML = items.map(function (n) {
      var orphan = garden.orphans.indexOf(n.id) >= 0;
      return '<div class="item' + (n.id === selected ? ' active' : '') + '" data-id="' + n.id + '">' +
        '<div class="t"><span class="dot" style="background:' + STAGE_COLOR[n.stage] + '"></span>' + esc(n.title) + '</div>' +
        '<div class="m"><span>' + G.stageName(n.stage) + '</span><span>' + n.words + ' 字</span>' +
        (orphan ? '<span style="color:var(--rose)">孤岛</span>' : '') + '</div></div>';
    }).join('');
  }

  function renderTips() {
    $('tips').innerHTML = G.suggest(garden).map(function (t) { return '<div>' + esc(t) + '</div>'; }).join('');
  }

  function renderDetail() {
    var el = $('detail');
    if (!selected) {
      el.innerHTML = '<div class="empty"><div class="big">🌱</div><div>还没有种子<br>点左边「+ 播种」写下第一条笔记</div></div>';
      return;
    }
    var n = garden.byId[selected];
    var nextLimit = [30, 80, 180, 350, 600, 1000, 1600, Infinity][n.stage];
    var prevLimit = [0, 0, 30, 80, 180, 350, 600, 1000][n.stage];
    var pct = n.stage >= 7 ? 100 : Math.round((n.words + garden.degree[n.id] * 25 - prevLimit) / (nextLimit - prevLimit) * 100);
    var outLinks = n.linkIds.map(function (id) { return garden.byId[id]; });
    var back = (n.backlinks || []).map(function (id) { return garden.byId[id]; });

    var html = '<div class="head">' +
      '<input class="titleIn" id="dTitle" type="text" value="' + esc(n.title) + '">' +
      '<div class="tagline"><span class="chip" style="color:' + STAGE_COLOR[n.stage] + ';border-color:' + STAGE_COLOR[n.stage] + '">' +
      G.stageName(n.stage) + '</span>' +
      n.tags.map(function (t) { return '<span class="chip tag" data-tag="' + esc(t) + '">#' + esc(t) + '</span>'; }).join('') +
      (garden.orphans.indexOf(n.id) >= 0 ? '<span class="chip" style="color:var(--rose);border-color:var(--rose)">孤岛</span>' : '') +
      '</div>' +
      '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
      '<div class="kb"><span>' + n.words + ' 字</span><span>' + (n.stage >= 7 ? '已是古树 🌳' : '距离下一阶 ' + Math.max(0, nextLimit - (n.words + garden.degree[n.id] * 25)) + ' 点') + '</span></div>' +
      '</div>' +
      '<div class="body">' +
      '<div class="sec">笔记</div>' +
      '<textarea class="editor" id="dText" spellcheck="false">' + esc(n.content) + '</textarea>' +
      '<div class="sec">出链 · ' + outLinks.length + '</div><div class="links">' +
      (outLinks.length ? outLinks.map(function (o) { return '<span class="lk" data-go="' + o.id + '">→ ' + esc(o.title) + '</span>'; }).join('') : '<span style="color:var(--dim);font-size:12px">用 [[标题]] 链接到别的笔记</span>') +
      '</div>' +
      '<div class="sec">反向链接 · ' + back.length + '</div><div class="links">' +
      (back.length ? back.map(function (o) { return '<span class="lk" data-go="' + o.id + '">← ' + esc(o.title) + '</span>'; }).join('') : '<span style="color:var(--dim);font-size:12px">还没有别的笔记提到它</span>') +
      '</div>' +
      '<div style="margin-top:18px;display:flex;gap:8px">' +
      '<button class="btn mini" id="dNew">新建关联笔记</button>' +
      '<button class="btn mini" id="dDel" style="color:var(--rose)">拔掉</button>' +
      '</div></div>';
    el.innerHTML = html;

    $('dTitle').addEventListener('input', function () {
      var cur = garden.byId[selected].content;
      var lines = cur.split('\n');
      lines[0] = this.value;
      garden.byId[selected].content = lines.join('\n');
      syncFromDOM(selected);
    });
    $('dText').addEventListener('input', function () {
      syncFromDOM(selected);
      var cur = garden.byId[selected];
      // 保留标题输入框内容
      cur.content = ($('dTitle') ? $('dTitle').value : '') + '\n' + this.value.replace(/^[^\n]*\n?/, '');
    });
    el.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { select(b.dataset.go); }; });
    el.querySelectorAll('[data-tag]').forEach(function (b) { b.onclick = function () { $('q').value = '#' + b.dataset.tag; $('q').value = b.dataset.tag; renderList(); }; });
    $('dNew').onclick = function () { createNote('接着 [[ ' + n.title + ' ]] 写点什么\n\n'); };
    $('dDel').onclick = function () {
      if (confirm('拔掉「' + n.title + '」？这会永久删除这条笔记。')) {
        notes = notes.filter(function (x) { return x.id !== selected; });
        selected = null; save(); rebuild(false); toast('已拔掉');
      }
    };
  }

  // 从编辑器双输入框同步回 notes
  function syncFromDOM(id) {
    var n = notes.filter(function (x) { return x.id === id; })[0];
    if (!n) return;
    var t = $('dTitle') ? $('dTitle').value : null;
    var body = $('dText') ? $('dText').value : '';
    var lines = body.split('\n');
    // 第一行是原标题，替换为新的标题
    var rest = lines.slice(1).join('\n');
    n.content = (t === null ? lines[0] : t) + (rest || body.indexOf('\n') >= 0 ? '\n' + rest : '');
    garden = G.buildGarden(notes);           // 重新计算阶段/链接
    needLayout = true;
    renderStats(); renderTips(); renderList();
    var cur = garden.byId[id];
    if (cur) {
      // 更新进度条
      var nextLimit = [30, 80, 180, 350, 600, 1000, 1600, Infinity][cur.stage];
      var prevLimit = [0, 0, 30, 80, 180, 350, 600, 1000][cur.stage];
      var pct = cur.stage >= 7 ? 100 : Math.round((cur.words + garden.degree[cur.id] * 25 - prevLimit) / (nextLimit - prevLimit) * 100);
      var bar = document.querySelector('.detail .bar i');
      var kb = document.querySelector('.detail .kb');
      var chip = document.querySelector('.detail .chip');
      if (bar) bar.style.width = Math.max(0, Math.min(100, pct)) + '%';
      if (kb) kb.innerHTML = '<span>' + cur.words + ' 字</span><span>' + (cur.stage >= 7 ? '已是古树 🌳' : '距离下一阶 ' + Math.max(0, nextLimit - (cur.words + garden.degree[cur.id] * 25)) + ' 点') + '</span>';
      if (chip) { chip.textContent = G.stageName(cur.stage); chip.style.color = STAGE_COLOR[cur.stage]; chip.style.borderColor = STAGE_COLOR[cur.stage]; }
    }
  }

  function select(id) {
    if (!garden.byId[id]) return;
    selected = id;
    renderList(); renderDetail();
  }

  function createNote(text) {
    var n = { id: uid(), created: Date.now(), content: text || '新笔记\n' };
    notes.push(n); save(); rebuild(true);
    selected = n.id; renderList(); renderDetail();
    var t = $('dText'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function toast(msg) {
    var t = $('toast'); t.textContent = msg; t.className = 'on';
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = ''; }, 1800);
  }

  /* ---------- 画布 ---------- */
  function resize() {
    dpr = window.devicePixelRatio || 1;
    var r = cv.getBoundingClientRect();
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    needLayout = true;
  }

  function ensureLayout() {
    if (!needLayout) return;
    pos = G.layout(garden, W, H, 260);
    needLayout = false;
  }

  function draw() {
    ensureLayout();
    ctx.clearRect(0, 0, W, H);
    // 地面光晕
    var g0 = ctx.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, Math.max(W, H) * 0.6);
    g0.addColorStop(0, 'rgba(63,164,92,.07)');
    g0.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g0; ctx.fillRect(0, 0, W, H);

    // 根系
    garden.edges.forEach(function (e) {
      var a = pos[e[0]], b = pos[e[1]];
      if (!a || !b) return;
      var hi = selected && (e[0] === selected || e[1] === selected);
      ctx.strokeStyle = hi ? 'rgba(123,216,143,.75)' : 'rgba(123,216,143,.20)';
      ctx.lineWidth = hi ? 2 : 1;
      ctx.beginPath();
      var mx = (a.x + b.x) / 2 + (a.y - b.y) * 0.08, my = (a.y + b.y) / 2 + (b.x - a.x) * 0.08;
      ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(mx, my, b.x, b.y);
      ctx.stroke();
    });

    // 植物
    garden.nodes.forEach(function (n) {
      var p = pos[n.id]; if (!p) return;
      var isOrphan = garden.orphans.indexOf(n.id) >= 0;
      var isSel = n.id === selected, isHov = n.id === hovered;
      var color = isOrphan ? '#6b7a72' : STAGE_COLOR[n.stage];
      var rad = 4 + n.stage * 1.6;
      var t = performance.now() / 1000;
      var sway = Math.sin(t * 0.9 + G.hashStr(n.id) % 100) * (n.stage > 2 ? Math.min(n.stage, 6) * 0.9 : 0);
      var hgt = 6 + n.stage * 9;

      // 茎
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.2, rad * 0.22); ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.quadraticCurveTo(p.x + sway * 0.4, p.y - hgt * 0.6, p.x + sway, p.y - hgt);
      ctx.stroke();
      // 叶/冠
      ctx.globalAlpha = 1;
      var crown = { x: p.x + sway, y: p.y - hgt };
      if (n.stage === 0) {
        // 种子：小土堆
        ctx.fillStyle = '#3b463f';
        ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 7, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      } else if (n.stage <= 2) {
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.ellipse(crown.x - 3, crown.y, 3.5, 2.2, -0.6, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(crown.x + 3, crown.y - 2, 3.5, 2.2, 0.6, 0, Math.PI * 2); ctx.fill();
      } else {
        var leaves = Math.min(3 + n.stage, 9);
        for (var i = 0; i < leaves; i++) {
          var ang = (i / leaves) * Math.PI * 2 + t * 0.06;
          var rr = rad * (0.75 + 0.3 * Math.sin(i * 2.1));
          ctx.fillStyle = color; ctx.globalAlpha = 0.55 + 0.4 * ((i % 3) / 2);
          ctx.beginPath(); ctx.arc(crown.x + Math.cos(ang) * rr * 0.8, crown.y + Math.sin(ang) * rr * 0.6, rr * 0.7, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
        if (n.stage === 7) { // 古树：金色果实
          for (var k = 0; k < 3; k++) {
            ctx.fillStyle = 'rgba(232,196,106,' + (0.5 + 0.4 * Math.sin(t * 2 + k)) + ')';
            ctx.beginPath(); ctx.arc(crown.x + Math.cos(k * 2.1 + t * 0.3) * rad * 0.7, crown.y + Math.sin(k * 2.1 + t * 0.3) * rad * 0.55, 2.2, 0, Math.PI * 2); ctx.fill();
          }
        }
      }

      if (isSel || isHov) {
        ctx.strokeStyle = isSel ? 'rgba(123,216,143,.9)' : 'rgba(220,235,225,.35)';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(p.x, p.y - hgt / 2, rad + 10, 0, Math.PI * 2); ctx.stroke();
      }
      // 标签：选中/悬浮/大树
      if (isSel || isHov || n.stage >= 4) {
        ctx.font = (isSel ? '600 ' : '') + '12px -apple-system,"PingFang SC",sans-serif';
        ctx.fillStyle = isSel ? '#c8f0d3' : 'rgba(220,235,225,.7)';
        ctx.textAlign = 'center';
        var label = n.title.length > 14 ? n.title.slice(0, 14) + '…' : n.title;
        ctx.fillText(label, p.x, crown.y - rad - 8);
      }
    });
  }

  function loop() { draw(); requestAnimationFrame(loop); }

  function pick(mx, my) {
    var best = null, bd = 1e9;
    garden.nodes.forEach(function (n) {
      var p = pos[n.id]; if (!p) return;
      var d = Math.hypot(mx - p.x, my - (p.y - 10));
      if (d < bd) { bd = d; best = n.id; }
    });
    return bd < 26 ? best : null;
  }

  function canvasPos(e) {
    var r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function initCanvas() {
    cv = $('cv'); ctx = cv.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    cv.addEventListener('mousedown', function (e) {
      var p = canvasPos(e);
      var id = pick(p.x, p.y);
      if (id) {
        drag = { id: id, dx: pos[id].x - p.x, dy: pos[id].y - p.y, moved: false };
        cv.classList.add('drag');
      } else {
        pan = { x: p.x, y: p.y };
      }
    });
    window.addEventListener('mousemove', function (e) {
      var p = canvasPos(e);
      if (drag) {
        var np = pos[drag.id];
        var bob = Math.hypot(p.x + drag.dx - np.x, p.y + drag.dy - np.y);
        if (bob > 3) drag.moved = true;
        np.x = Math.max(30, Math.min(W - 30, p.x + drag.dx));
        np.y = Math.max(30, Math.min(H - 30, p.y + drag.dy));
        needLayout = false;
      } else if (pan) {
        // 平移整个视图不方便（力导向坐标），这里只做提示
      } else {
        var h = pick(p.x, p.y);
        if (h !== hovered) { hovered = h; cv.style.cursor = h ? 'pointer' : 'grab'; }
      }
    });
    window.addEventListener('mouseup', function () {
      if (drag && !drag.moved) { select(drag.id); }
      drag = null; pan = null;
      cv.classList.remove('drag');
    });
    cv.addEventListener('dblclick', function (e) {
      var p = canvasPos(e);
      var id = pick(p.x, p.y);
      if (!id) {
        var n = { id: uid(), created: Date.now(), content: '新笔记\n' };
        notes.push(n); save(); rebuild(true);
        var g2 = G.layout(garden, W, H, 260);
        pos = g2;
        if (pos[n.id]) { pos[n.id].x = p.x; pos[n.id].y = p.y; }
        needLayout = false;
        select(n.id); toast('在空白处种下一颗种子');
      }
    });
    requestAnimationFrame(loop);
  }

  /* ---------- 导出 ---------- */
  function exportAll() {
    var lines = ['# 我的数字花园', '', '> 生成于 ' + new Date().toLocaleString('zh-CN'), ''];
    lines.push('植物 ' + garden.stats.notes + ' 棵 · 字数 ' + garden.stats.words + ' · 根系 ' + garden.stats.links + ' 条 · ' + garden.stats.clusters + ' 片区域');
    lines.push('');
    garden.nodes.slice().sort(function (a, b) { return a.title.localeCompare(b.title, 'zh'); }).forEach(function (n) {
      lines.push('## ' + n.title + '  <sub>' + G.stageName(n.stage) + ' · ' + n.words + ' 字</sub>');
      lines.push('');
      lines.push(n.content.split('\n').slice(1).join('\n'));
      lines.push('');
      if (n.linkIds.length) lines.push('出链：' + n.linkIds.map(function (i) { return '[[ ' + garden.byId[i].title + ' ]]'; }).join(' '));
      lines.push('---');
      lines.push('');
    });
    var blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'digital-garden-' + new Date().toISOString().slice(0, 10) + '.md';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    toast('已导出 Markdown');
  }

  /* ---------- 启动 ---------- */
  load();
  rebuild(true);
  initCanvas();
  $('newBtn').onclick = function () { createNote(); };
  $('exportBtn').onclick = exportAll;
  $('q').addEventListener('input', renderList);
  $('list').addEventListener('click', function (e) {
    var it = e.target.closest('.item'); if (it && it.dataset.id) select(it.dataset.id);
  });
  window.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); toast('已保存到本地'); }
  });
})();
