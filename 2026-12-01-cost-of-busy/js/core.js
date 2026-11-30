/* 忙碌换算器 core：把「开了几个会 / 被中断几次」换算成可感的代价。
   纯函数，无 DOM 依赖，Node 与浏览器共用。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BusyCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 参考常数（可在 UI 暴露为「可调」，默认值来自常见的研究结论取整）
  const DEFAULTS = {
    switchCostMin: 23,      // 一次深度工作中断后回到原状态 ≈ 23 分钟（Mark et al. 2008）
    usableHoursPerDay: 6,   // 每天真正可用于深度工作的小时数（保守估计）
    hourlyValue: 300,       // 一小时专注的价值（元），用于折算 ¥
    meetingTailMin: 10,     // 每场会议后的「余震」：收尾 + 重新聚焦
  };

  function clampNum(v, lo, hi, dflt) {
    const n = Number(v);
    if (!isFinite(n)) return dflt;
    return Math.min(hi, Math.max(lo, n));
  }

  /**
   * 核心换算。
   * @param {object} raw { meetings, avgMin, interruptions, deepHours, ... }
   * @param {object} opts 覆盖 DEFAULTS
   */
  function analyze(raw, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const meetings = Math.round(clampNum(raw.meetings, 0, 30, 0));
    const avgMin = clampNum(raw.avgMin, 0, 480, 30);
    const interruptions = Math.round(clampNum(raw.interruptions, 0, 100, 0));
    const deepHours = clampNum(raw.deepHours, 0, 16, 3);

    const meetingMin = meetings * avgMin;
    const meetingLoss = meetings * (avgMin + o.meetingTailMin); // 会议本身 + 会后余震
    const interruptLoss = interruptions * o.switchCostMin;

    // 可用专注分钟：deepHours 是「原本打算/已经花在会议上的时段前后剩下的可用时间」，
    // 我们直接用 usableHoursPerDay 与 deepHours 中的最小值作为「有效工作池」，
    // 但会议时间要从池子里扣：有效池 = usableHours*60 - meetingMin（不小于 0）
    const poolMin = Math.max(0, o.usableHoursPerDay * 60 - meetingMin);
    const spentMin = Math.min(poolMin, meetingLoss - meetingMin + interruptLoss + deepHours * 60);
    const wastedMin = meetingLoss - meetingMin + interruptLoss; // 除会议本身之外的隐性损失

    const rawFocusMin = poolMin;
    const realFocusMin = Math.max(0, rawFocusMin - wastedMin);

    // 深度块：把剩余专注时间切成连续块。每场会议 + 每次中断都会把时间切碎，
    // 用「理想 90 分钟一块」估算平均块长。
    const fragments = Math.max(1, meetings + interruptions + 1);
    const blockMin = realFocusMin / fragments;
    const idealBlock = 90;
    const deepWorkRatio = clampNum(blockMin / idealBlock, 0, 1, 0);

    // 「找回一块完整时间」= 至少要连续 90 分钟不被打断。
    const lostMoney = (wastedMin / 60) * o.hourlyValue;

    // 一天的专注比例（相对每天可用池）
    const focusRate = poolMin > 0 ? realFocusMin / poolMin : 0;

    return {
      meetings, avgMin, interruptions, deepHours,
      meetingMin,
      meetingTailMin: o.meetingTailMin * meetings,
      interruptLossMin: interruptLoss,
      wastedMin,
      rawFocusMin,
      realFocusMin,
      fragments,
      blockMin,
      deepWorkRatio,
      focusRate,
      lostMoney,
      focusHours: realFocusMin / 60,
      wasteHours: wastedMin / 60,
      switchCostMin: o.switchCostMin,
    };
  }

  /** 可感的类比：把省下的分钟换算成人话 */
  function metaphors(mins) {
    const m = Math.max(0, mins);
    return [
      { unit: '连看', label: '集一集 40 分钟的剧', count: +(m / 40).toFixed(1) },
      { unit: '泡', label: '一壶茶慢慢喝完（15 分钟）', count: +(m / 15).toFixed(1) },
      { unit: '跑', label: '公里（按 6 分配速，1 公里 ≈ 6 分钟）', count: +(m / 6).toFixed(1) },
      { unit: '写', label: '首短诗（≈ 6 分钟一首）', count: +(m / 6).toFixed(1) },
    ];
  }

  /** 把 scattered 的碎片建议成提法：给出 3 条最有效的「止血」动作 */
  function advice(r) {
    const out = [];
    if (r.meetings > 3) out.push({ icon: '📅', text: `今天 ${r.meetings} 场会，试着把其中 1 场改成异步文字同步，能省下约 ${r.avgMin + r.meetingTailMin} 分钟。` });
    if (r.interruptions > 4) out.push({ icon: '🔕', text: `${r.interruptions} 次中断，每次 ${r.switchCostMin} 分钟才回得来。设一个 90 分钟的「免打扰」窗口，哪怕只有一次。` });
    if (r.blockMin < 45) out.push({ icon: '🧱', text: `平均块长只有 ${Math.round(r.blockMin)} 分钟，太碎了。把会议集中到下午连续开完，上午留一整个板块。` });
    if (!out.length) out.push({ icon: '🌿', text: '今天节奏还不错，记得把最需要脑子的活放进去，别让它被顺手的事吃掉。' });
    return out.slice(0, 3);
  }

  return { DEFAULTS, analyze, metaphors, advice };
});
