/* 忙碌换算器 index.html —— 单文件前端，零依赖，双击即用 */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const C = window.BusyCore;

  const sliders = {
    meetings: { el: $('meetings'), out: $('meetings-v') },
    avgMin: { el: $('avgMin'), out: $('avgMin-v') },
    interruptions: { el: $('interruptions'), out: $('interruptions-v') },
    deepHours: { el: $('deepHours'), out: $('deepHours-v') },
  };

  const FMT = {
    meetings: (v) => v + ' 场',
    avgMin: (v) => v + ' 分钟',
    interruptions: (v) => v + ' 次',
    deepHours: (v) => (+v).toFixed(1) + ' 小时',
  };

  function read() {
    const raw = {};
    for (const k in sliders) {
      raw[k] = Number(sliders[k].el.value);
      sliders[k].out.textContent = FMT[k](raw[k]);
    }
    return raw;
  }

  const numFmt = (n) => Math.round(n).toLocaleString('zh-CN');

  function render(raw) {
    const r = C.analyze(raw);

    $('waste').textContent = (r.wasteHours).toFixed(1) + ' 小时';
    $('waste-sub').textContent = `隐性损失 ${numFmt(r.wastedMin)} 分钟：${r.meetingTailMin} 分钟会后余震 + ${numFmt(r.interruptLossMin)} 分钟中断恢复`;
    $('money').textContent = '¥' + numFmt(r.lostMoney);
    $('focus').textContent = (r.focusRate * 100).toFixed(0) + '%';
    $('block').textContent = Math.round(r.blockMin) + ' 分钟';

    // 条：理想池 vs 实际专注
    const pool = r.rawFocusMin || 1;
    const realPct = Math.max(0, Math.min(100, (r.realFocusMin / pool) * 100));
    $('bar-fill').style.width = realPct + '%';
    $('bar-meet').style.left = realPct + '%';
    $('bar-meet').style.width = Math.max(0, Math.min(100 - realPct, (r.meetingMin / pool) * 100)) + '%';
    $('bar-legend').innerHTML =
      `<span><i style="background:linear-gradient(90deg,#3ee08f,#18b6a0)"></i>真正专注 ${(r.focusHours).toFixed(1)}h</span>` +
      `<span><i style="background:#f0a03c"></i>会议 ${(r.meetingMin / 60).toFixed(1)}h</span>` +
      `<span><i style="background:#6a6275"></i>隐性损失 ${(r.wasteHours).toFixed(1)}h</span>`;

    // 分块可视化：把实际专注时间切成碎片，展示平均块长
    const box = $('blocks');
    box.innerHTML = '';
    const fragCount = Math.min(r.fragments, 48);
    if (r.realFocusMin <= 0) {
      box.innerHTML = '<p class="empty">今天没有完整的专注时间，全被切碎了。</p>';
    } else {
      const total = r.realFocusMin;
      for (let i = 0; i < fragCount; i++) {
        const d = document.createElement('div');
        d.className = 'frag';
        d.style.flex = total / fragCount;
        d.style.opacity = 0.35 + 0.65 * (1 / fragCount * (i + 1));
        box.appendChild(d);
      }
    }

    // 类比
    const meta = C.metaphors(r.wastedMin);
    $('meta-list').innerHTML = meta.map((m) =>
      `<li><b>${numFmt(m.count)}</b> <span>${m.unit}${m.label}</span></li>`
    ).join('');

    // 建议
    $('advice').innerHTML = C.advice(r).map((a) =>
      `<li><em>${a.icon}</em><span>${a.text}</span></li>`
    ).join('');
  }

  for (const k in sliders) sliders[k].el.addEventListener('input', () => render(read()));

  $('copy').addEventListener('click', async () => {
    const raw = read();
    const r = C.analyze(raw);
    const text = `今天 ${r.meetings} 场会 / ${r.interruptions} 次中断 → 隐性损失 ${r.wasteHours.toFixed(1)} 小时（约 ¥${numFmt(r.lostMoney)}），真正专注 ${r.focusHours.toFixed(1)} 小时，平均块长 ${Math.round(r.blockMin)} 分钟。`;
    try {
      await navigator.clipboard.writeText(text);
      $('copy').textContent = '已复制 ✓';
    } catch (e) {
      $('copy').textContent = '复制失败，手动选吧';
    }
    setTimeout(() => ($('copy').textContent = '复制这份账单'), 1400);
  });

  render(read());
})();
