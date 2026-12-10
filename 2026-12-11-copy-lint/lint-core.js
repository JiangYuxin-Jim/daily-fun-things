// lint-core.js — 中文文案体检核心规则引擎（UMD：浏览器 + Node 都能跑）
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CopyLint = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- 词表 ----------
  // 广告法绝对化用语（禁用词）：命中即「红线」
  const ABSOLUTE = [
    '国家级', '最高级', '最佳', '第一', '顶级', '极致', '唯一', '首个', '首创',
    '最先进', '最强', '最好', '最优', '最便宜', '销量第一', '世界第一', '全网第一',
    '国家级产品', '绝无仅有', '史无前例', '独一无二', '全国首家', '领导品牌',
    '王牌', '冠军', '巅峰', '100%有效', '绝对', '秒杀一切', '万能', '根治', '彻底解决'
  ];
  // 医疗 / 承诺式用语（高风险）
  const MEDICAL = ['治愈', '根治', '无副作用', '包治', '特效', '立竿见影', '药到病除', '保证见效'];
  // 空话套话（弱表达，建议改写）
  const FILLER = [
    '赋能', '抓手', '闭环', '打法', '心智', '对齐', '落地', '打通', '颗粒度',
    '护城河', '生态位', '组合拳', '底层逻辑', '顶层设计', '方法论', '链路', '势能',
    '全链路', '破圈', '种草', '种草力', '出圈', '打法上'
  ];
  // 冗余 / 搭配错误
  const REDUNDANT = [
    { pat: '忍不住地', tip: '「忍不住」本身含「地」义，删掉「地」' },
    { pat: '凯旋而归', tip: '凯旋已含「归来」义，改为「凯旋」' },
    { pat: '涉及到', tip: '「涉及」已含「到」，删「到」' },
    { pat: '大约左右', tip: '「大约」与「左右」重复，留一个' },
    { pat: '目前为止', tip: '可与「目前」区分，「目前为止」可简为「目前」' },
    { pat: '免費', tip: '繁体字，改为「免费」' },
    { pat: '通过……使得', tip: '「通过…使得」句式重复，二者留一' },
    { pat: '原因是……因为', tip: '「原因是…因为」重复' },
    { pat: '基本上都', tip: '「基本上」与「都」语义重叠' },
    { pat: '被人们所', tip: '「被…所」句式叠用，删「所」' },
    { pat: '众多许多', tip: '「众多」与「许多」重复' },
    { pat: '一致公认', tip: '「一致」与「公认」重复' }
  ];
  // 中英文混排规范：英文/数字与中文之间加空格
  // 中文语境字符（汉字 + 中文标点/全角符号），引号括号等标点不参与中英空格判断
  const CJK = /[\u4e00-\u9fa5\uff00-\uffef]/;
  const CJK_BRACKET = /[\u3000-\u303f]/;
  const LATIN_DIGIT = /[A-Za-z0-9]/;

  function normNewlines(s) { return String(s == null ? '' : s).replace(/\r\n?/g, '\n'); }

  // 找出所有 ASCII 引号（建议换成中文引号）
  function findStraightQuotes(text) {
    const out = [];
    const re = /["']/g;
    let m;
    while ((m = re.exec(text))) out.push(m.index);
    return out;
  }

  // 中英文空格检查：返回需要加空格的位置列表
  function spacingIssues(text) {
    const issues = [];
    for (let i = 1; i < text.length; i++) {
      const a = text[i - 1], b = text[i];
      if (a === '\n' || b === '\n') continue;
      // 标点/括号紧邻字母属于正常（如「Demo」），跳过
      if (CJK_BRACKET.test(a) || CJK_BRACKET.test(b)) continue;
      const aCjk = CJK.test(a), bCjk = CJK.test(b);
      const aLatin = LATIN_DIGIT.test(a), bLatin = LATIN_DIGIT.test(b);
      if ((aCjk && bLatin) || (aLatin && bCjk)) {
        issues.push(i); // 缺空格
      }
    }
    return issues;
  }

  // 标点问题：半角逗号/句号/问号/感叹号出现在中文语境
  function punctuationIssues(text) {
    const bad = [];
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === ',' && CJK.test(text[i - 1] || '') || c === ',' && CJK.test(text[i + 1] || '')) bad.push({ i, c, fix: '，' });
      else if (c === '?' && CJK.test(text[i - 1] || '')) bad.push({ i, c, fix: '？' });
      else if (c === '!' && CJK.test(text[i - 1] || '')) bad.push({ i, c, fix: '！' });
      else if (c === '.' && CJK.test(text[i - 1] || '') && !/[A-Za-z0-9.]/.test(text[i - 1] || '')) {
        // 避免误伤 3.14 / v1.2 之类，仅中文紧邻半角句点时提示
        if (!/[A-Za-z0-9]/.test(text[i + 1] || '')) bad.push({ i, c, fix: '。' });
      }
    }
    return bad;
  }

  function findAll(text, word) {
    const out = [];
    if (!word) return out;
    let idx = text.indexOf(word);
    while (idx !== -1) { out.push(idx); idx = text.indexOf(word, idx + word.length); }
    return out;
  }

  // 主分析：输入文本 → 问题列表 + 统计
  function analyze(rawInput) {
    const text = normNewlines(rawInput);
    const findings = [];
    let seq = 0;
    const add = (o) => { o.id = ++seq; findings.push(o); };

    // 1) 绝对化用语（广告法红线）
    ABSOLUTE.forEach(function (w) {
      findAll(text, w).forEach(function (i) {
        add({ index: i, len: w.length, word: w, level: 'red', cat: '绝对化用语', tip: '《广告法》禁用绝对化用语，可能涉嫌违规，建议替换为可举证表述' });
      });
    });
    // 2) 医疗承诺
    MEDICAL.forEach(function (w) {
      findAll(text, w).forEach(function (i) {
        add({ index: i, len: w.length, word: w, level: 'red', cat: '医疗/承诺', tip: '医疗或效果承诺用语风险高，普通商品文案勿用' });
      });
    });
    // 3) 空话套话
    FILLER.forEach(function (w) {
      findAll(text, w).forEach(function (i) {
        add({ index: i, len: w.length, word: w, level: 'yellow', cat: '空话套话', tip: '互联网黑话，替换成具体动作或结果更打动人' });
      });
    });
    // 4) 冗余搭配（字符串模式）
    REDUNDANT.forEach(function (r) {
      findAll(text, r.pat).forEach(function (i) {
        add({ index: i, len: r.pat.length, word: r.pat, level: 'yellow', cat: '冗余搭配', tip: r.tip });
      });
    });
    // 5) 中英文空格
    spacingIssues(text).forEach(function (i) {
      add({ index: i - 1, len: 2, word: text.slice(i - 1, i + 1), level: 'blue', cat: '中英空格', tip: '中英文/数字之间建议加一个半角空格，更易读' });
    });
    // 6) 半角标点
    punctuationIssues(text).forEach(function (p) {
      add({ index: p.i, len: 1, word: p.c, level: 'blue', cat: '半角标点', tip: '中文语境建议用全角「' + p.fix + '」' });
    });
    // 7) 直角引号 / 直线引号
    findStraightQuotes(text).forEach(function (i) {
      add({ index: i, len: 1, word: text[i], level: 'blue', cat: '引号', tip: '建议改用中文引号「」或“”' });
    });

    // 去重：相同位置 + 相同类别只留一条
    const seen = {};
    const dedup = [];
    findings.forEach(function (f) {
      const key = f.index + ':' + f.len + ':' + f.cat;
      if (!seen[key]) { seen[key] = 1; dedup.push(f); }
    });
    dedup.sort(function (a, b) { return a.index - b.index; });

    // 统计
    const byLevel = { red: 0, yellow: 0, blue: 0 };
    const byCat = {};
    dedup.forEach(function (f) { byLevel[f.level]++; byCat[f.cat] = (byCat[f.cat] || 0) + 1; });

    // 健康分：满分 100，红线每处 -15（下限 0），黄色 -4，蓝色 -1
    let score = 100 - byLevel.red * 15 - byLevel.yellow * 4 - byLevel.blue * 1;
    if (score < 0) score = 0;

    return {
      findings: dedup,
      stats: { total: dedup.length, red: byLevel.red, yellow: byLevel.yellow, blue: byLevel.blue, byCat: byCat },
      score: score,
      chars: text.replace(/\s/g, '').length
    };
  }

  return { analyze: analyze, ABSOLUTE: ABSOLUTE, MEDICAL: MEDICAL, FILLER: FILLER };
});
