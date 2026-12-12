/* shadow-copy · 影子对账 core（零依赖，浏览器 & Node 通用） */
(function (root) {
  'use strict';

  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/^\uFEFF/, '')
      .replace(/^[\s\u3000]+|[\s\u3000]+$/g, '')
      .replace(/^["']+|["']+$/g, '');
  }

  // 解析单行，支持 "a,b" / 'a,b' 引号包裹
  function splitLine(line, sep) {
    var q = line[0];
    if ((q === '"' || q === "'") && line[line.length - 1] === q) {
      return line.slice(1, -1).split(sep);
    }
    return line.split(sep);
  }

  /**
   * 解析列表文本 -> { items:[{raw, line, key, amount}], errors, stats }
   * 约定：每行一条记录；默认用逗号分隔；「最后一个能解析成数字的字段」视为金额，之前的都算名称
   */
  function parseList(text, opts) {
    opts = opts || {};
    var sep = opts.sep || ',';
    var items = [];
    var errors = [];
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      if (!raw || !norm(raw)) continue;
      var lineNo = i + 1;
      var cleaned = norm(raw).replace(/[\u3000]/g, ' ');
      var fields = splitLine(cleaned, sep).map(function (f) {
        return f.replace(/^[ \t]+|[ \t]+$/g, '');
      });
      if (fields.length === 1) {
        errors.push({ line: lineNo, reason: '这一行没有分隔符「' + sep + '」，拆不出金额', raw: raw });
        continue;
      }
      var amount = null, amountIdx = -1;
      for (var j = fields.length - 1; j >= 1; j--) {
        var val = parseAmount(fields[j]);
        if (val !== null) { amount = val; amountIdx = j; break; }
      }
      if (amount === null) {
        errors.push({ line: lineNo, reason: '末尾字段不是数字（' + JSON.stringify(fields[fields.length - 1]) + '）', raw: raw });
        continue;
      }
      var key = fields.slice(0, amountIdx).map(norm).filter(Boolean).join(sep);
      if (!key) {
        errors.push({ line: lineNo, reason: '名称为空', raw: raw });
        continue;
      }
      items.push({ line: lineNo, raw: raw, key: key, amount: round2(amount) });
    }
    var sum = 0;
    for (var k = 0; k < items.length; k++) sum += items[k].amount;
    return { items: items, errors: errors, stats: { count: items.length, sum: round2(sum) } };
  }

  function parseAmount(s) {
    var t = norm(s).replace(/[,，\s\u3000]/g, '').replace(/^[¥$￥€£]/, '').replace(/元$/, '');
    if (t === '' || !/^[-+]?\d+(\.\d+)?$/.test(t)) return null;
    var v = parseFloat(t);
    return isFinite(v) ? v : null;
  }

  function round2(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  // 按「字符」切双字组，中文也不会被劈成半个字
  function bigrams(s) {
    var chars = Array.from(norm(s).replace(/[\s\-_·.()（）\[\]【】]/g, ''));
    if (chars.length <= 1) return chars.slice();
    var out = [];
    for (var i = 0; i < chars.length - 1; i++) out.push(chars[i] + chars[i + 1]);
    return out;
  }

  function sim(a, b) {
    if (a === b) return 1;
    var A = bigrams(a), B = bigrams(b);
    if (!A.length || !B.length) return 0;
    var setB = {};
    B.forEach(function (x) { setB[x] = 1; });
    var inter = A.filter(function (x) { return setB[x]; }).length;
    return (2 * inter) / (A.length + B.length);
  }

  /**
   * 对账：leftText 理论账（你有 / 订单），rightText 实际账（他给你 / 流水）
   * 同名直接配对，否则相似度 >= threshold 视作同一对象
   */
  function reconcile(leftText, rightText, opts) {
    var o = opts || {};
    var limit = typeof o.threshold === 'number' ? o.threshold : 0.6;
    var L = parseList(leftText, o);
    var R = parseList(rightText, o);
    var via = {};          // line -> 配对的对面行
    var pairs = [];

    // 第一轮：完全同名
    for (var i = 0; i < L.items.length; i++) {
      var left = L.items[i];
      for (var jj = 0; jj < R.items.length; jj++) {
        var right = R.items[jj];
        if (via['r' + right.line]) continue;
        if (left.key === right.key) {
          via['l' + left.line] = right;
          via['r' + right.line] = left;
          pairs.push({ left: left, right: right, exact: true, sim: 1 });
          break;
        }
      }
    }
    // 第二轮：相似名字，按分数从高到低
    var cand = [];
    for (var a1 = 0; a1 < L.items.length; a1++) {
      if (via['l' + L.items[a1].line]) continue;
      for (var b1 = 0; b1 < R.items.length; b1++) {
        if (via['r' + R.items[b1].line]) continue;
        var score = sim(L.items[a1].key, R.items[b1].key);
        if (score >= limit) cand.push({ l: L.items[a1], r: R.items[b1], score: score });
      }
    }
    cand.sort(function (x, y) { return y.score - x.score; });
    for (var c = 0; c < cand.length; c++) {
      var pair = cand[c];
      if (via['l' + pair.l.line] || via['r' + pair.r.line]) continue;
      via['l' + pair.l.line] = pair.r;
      via['r' + pair.r.line] = pair.l;
      pairs.push({ left: pair.l, right: pair.r, exact: false, sim: pair.score });
    }

    var diffs = pairs.filter(function (p) { return p.left.amount !== p.right.amount; });
    var missing = L.items.filter(function (it) { return !via['l' + it.line]; });
    var extra = R.items.filter(function (it) { return !via['r' + it.line]; });

    var leftSum = L.stats.sum, rightSum = R.stats.sum;
    var gap = round2(rightSum - leftSum);
    var issueCount = diffs.length + missing.length + extra.length;
    var verdict;
    if (issueCount === 0) {
      verdict = { level: 'clean', text: '完全对上，一点差额都没有', pct: 0 };
    } else if (gap === 0) {
      verdict = { level: 'good', text: '合计恰好抵平，但明细有 ' + issueCount + ' 处问题', pct: 0 };
    } else {
      var base = Math.max(leftSum, rightSum);
      var pct = base > 0 ? Math.abs(gap) / base * 100 : 100;
      var word = pct < 0.01 ? '几乎完美' : pct < 1 ? '小口子' : pct < 5 ? '明显缺口' : '对不上账';
      verdict = {
        level: pct < 1 ? 'good' : pct < 5 ? 'warn' : 'bad',
        text: word + '：差额占大数 ' + pct.toFixed(2) + '%',
        pct: pct
      };
    }

    return {
      threshold: limit,
      pairs: pairs,
      diffPairs: diffs,
      missing: missing,
      extra: extra,
      dupLeft: findDuplicates(L.items),
      dupRight: findDuplicates(R.items),
      errors: L.errors.concat(R.errors.map(function (e) {
        return { line: e.line, reason: e.reason + '（右表）', side: 'right' };
      })),
      leftStats: { count: L.stats.count, sum: leftSum },
      rightStats: { count: R.stats.count, sum: rightSum },
      gap: gap,
      verdict: verdict,
      partners: partnersOf(pairs)
    };
  }

  function findDuplicates(items) {
    var seen = {}, out = [];
    items.forEach(function (it) {
      if (!seen[it.key]) seen[it.key] = { key: it.key, lines: [], total: 0 };
      seen[it.key].lines.push(it.line);
      seen[it.key].total = round2(seen[it.key].total + it.amount);
    });
    Object.keys(seen).forEach(function (k) {
      if (seen[k].lines.length > 1) out.push(seen[k]);
    });
    return out;
  }

  // 差额互助会：谁的 + 谁的 = 0，也就是「他多给了、他少给了，一凑就平」
  // 规则：至少两人组成；组内最大单笔缺口 < 组内缺口绝对值之和的一半（防止「全部人加起来刚好」的伪组合）
  function partnersOf(pairs) {
    var delta = [];
    for (var i = 0; i < pairs.length; i++) {
      var dd = round2(pairs[i].right.amount - pairs[i].left.amount);
      if (Math.abs(dd) >= 0.005) delta.push({ key: pairs[i].right.key, d: dd });
    }
    var m = delta.length;
    if (m < 2 || m > 14) return [];

    var found = [];
    var seen = {};
    for (var mask = 1; mask < (1 << m); mask++) {
      var size = 0, sum = 0, absSum = 0, maxAbs = 0, members = [];
      for (var k = 0; k < m; k++) {
        if (!(mask & (1 << k))) continue;
        var dk = delta[k].d;
        size++;
        sum += dk;
        absSum += Math.abs(dk);
        if (Math.abs(dk) > maxAbs) maxAbs = Math.abs(dk);
        members.push(delta[k]);
      }
      if (size < 2 || size > 4) continue;
      if (Math.abs(round2(sum)) >= 0.005) continue;
      if (!(maxAbs <= absSum / 2)) continue;
      var names = members.map(function (x) { return x.key; }).sort().join('|');
      if (seen[names]) continue;
      seen[names] = 1;
      found.push({ size: size, members: members });
    }
    found.sort(function (x, y) { return x.size - y.size; });
    return found.slice(0, 5).map(function (g) { return g.members; });
  }

  function report(res, opts) {
    var o = opts || {};
    var out = [];
    out.push('== ' + (o.title || '对账结果') + ' ==');
    out.push('理论账：' + res.leftStats.count + ' 条，合计 ' + money(res.leftStats.sum));
    out.push('实际账：' + res.rightStats.count + ' 条，合计 ' + money(res.rightStats.sum));
    out.push('差额（实际 - 理论）：' + signed(res.gap) + '  → ' + res.verdict.text);
    out.push('');
    if (res.diffPairs.length) {
      out.push('【金额不符 ' + res.diffPairs.length + ' 条】');
      res.diffPairs.forEach(function (p) {
        out.push('  ' + p.right.key + '：理论 ' + money(p.left.amount) + ' / 实际 ' + money(p.right.amount) + '，差 ' + signed(round2(p.right.amount - p.left.amount)));
      });
      out.push('');
    }
    if (res.missing.length) {
      out.push('【对方少给 ' + res.missing.length + ' 条】');
      res.missing.forEach(function (m) { out.push('  ' + m.key + '  ' + money(m.amount)); });
      out.push('');
    }
    if (res.extra.length) {
      out.push('【对方多出 / 莫名到账 ' + res.extra.length + ' 条】');
      res.extra.forEach(function (e) { out.push('  ' + e.key + '  ' + money(e.amount)); });
      out.push('');
    }
    if (res.partners.length) {
      out.push('【差额互助会：这几个人的差额加起来正好抵平】');
      res.partners.forEach(function (grp) {
        out.push('  ' + grp.map(function (x) { return x.key + ' ' + signed(x.d); }).join('  +  ') + '  =  0');
      });
      out.push('');
    }
    if (res.dupLeft.length || res.dupRight.length) {
      out.push('【表内重名】');
      res.dupLeft.forEach(function (d) { out.push('  左表「' + d.key + '」出现 ' + d.lines.length + ' 次（行 ' + d.lines.join(',') + '），合计 ' + money(d.total)); });
      res.dupRight.forEach(function (d) { out.push('  右表「' + d.key + '」出现 ' + d.lines.length + ' 次（行 ' + d.lines.join(',') + '），合计 ' + money(d.total)); });
      out.push('');
    }
    if (res.errors.length) {
      out.push('【格式问题 ' + res.errors.length + ' 条】');
      res.errors.forEach(function (e) { out.push('  行 ' + e.line + '：' + e.reason); });
    }
    return out.join('\n');
  }

  function money(n) {
    var s = Math.abs(round2(n)).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (n < 0 ? '-' : '') + s;
  }

  function signed(n) {
    var v = round2(n);
    return (v > 0 ? '+' : '') + money(v);
  }

  var api = { parseList: parseList, parseAmount: parseAmount, reconcile: reconcile, sim: sim, report: report, money: money, money0: money, signed: signed, round2: round2 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ShadowCopy = api;
})(typeof self !== 'undefined' ? self : this);
