/* cron-grader · 纯逻辑，无 DOM 依赖，可在 Node 中直接 require 测试 */

const SYNONYMS = {
  '@yearly':   '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly':  '0 0 1 * *',
  '@weekly':   '0 0 * * 0',
  '@daily':    '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly':   '0 * * * *',
};

const MONTH_NAMES = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };
const DOW_NAMES   = { sun:0, mon:1, tue:2, wed:3, thu:4, fri:5, sat:6 };

const FIELDS = [
  { key:'minute', label:'分', min:0, max:59 },
  { key:'hour',   label:'时', min:0, max:23 },
  { key:'dom',    label:'日', min:1, max:31 },
  { key:'month',  label:'月', min:1, max:12, names:MONTH_NAMES },
  { key:'dow',    label:'星期', min:0, max:7, names:DOW_NAMES },
];

function isNum(s){ return /^\d+$/.test(String(s)); }

function mapName(tok, names){
  if (!names) return tok;
  const low = String(tok).toLowerCase();
  if (names[low] !== undefined) return String(names[low]);
  return tok;
}

/* 解析单个字段 → { key,label,raw,any,values:Set,hasStep,errors:[] } */
function parseField(raw, spec){
  const out = { key:spec.key, label:spec.label, raw:String(raw), any:false, values:new Set(), hasStep:false, errors:[] };
  const s = String(raw).trim();
  if (s === '') { out.errors.push(`${spec.label} 字段为空`); return out; }
  if (s === '*') { out.any = true; return out; }

  for (const partRaw of s.split(',')) {
    const part = partRaw.trim();
    if (part === '') { out.errors.push(`${spec.label} 字段有多余的逗号`); continue; }

    let rangePart = part, stepPart = null;
    const slash = part.indexOf('/');
    if (slash !== -1) {
      rangePart = part.slice(0, slash).trim();
      stepPart = part.slice(slash + 1).trim();
      out.hasStep = true;
    }

    let step = 1;
    if (stepPart !== null) {
      if (!isNum(stepPart) || parseInt(stepPart, 10) <= 0) {
        out.errors.push(`${spec.label} 字段步长必须是正整数：「${stepPart || '(空)'}」`);
        continue;
      }
      step = parseInt(stepPart, 10);
    }

    let lo, hi;
    if (rangePart === '*') {
      lo = spec.min; hi = spec.key === 'dow' ? 6 : spec.max;
    } else if (rangePart.indexOf('-') !== -1) {
      const seg = rangePart.split('-');
      let a = mapName(seg[0], spec.names), b = mapName(seg[1], spec.names);
      if (!isNum(a) || !isNum(b)) { out.errors.push(`${spec.label} 字段范围端点不是数字：「${rangePart}」`); continue; }
      lo = parseInt(a, 10); hi = parseInt(b, 10);
      if (spec.key === 'dow') { if (lo === 7) lo = 0; if (hi === 7) hi = 0; }
      if (lo > hi) { out.errors.push(`${spec.label} 字段范围起点大于终点：「${rangePart}」`); continue; }
      if (lo < spec.min || hi > spec.max) { out.errors.push(`${spec.label} 字段范围越界 ${lo}-${hi}（允许 ${spec.min}-${spec.max}）`); continue; }
    } else {
      const single = mapName(rangePart, spec.names);
      if (!isNum(single)) { out.errors.push(`${spec.label} 字段不是数字：「${rangePart}」`); continue; }
      const n0 = parseInt(single, 10);
      if (stepPart !== null) {
        lo = n0;
        hi = spec.key === 'dow' ? 6 : spec.max;
        if (lo < spec.min || lo > spec.max) { out.errors.push(`${spec.label} 字段起点越界：${lo}`); continue; }
      } else {
        if (n0 < spec.min || n0 > spec.max) { out.errors.push(`${spec.label} 字段超范围：${n0}（允许 ${spec.min}-${spec.max}）`); continue; }
        out.values.add(spec.key === 'dow' && n0 === 7 ? 0 : n0);
        continue;
      }
    }

    for (let v = lo; v <= hi; v += step) out.values.add(spec.key === 'dow' && v === 7 ? 0 : v);
  }
  return out;
}

function expand(f){ return [...f.values].sort((a,b)=>a-b); }

/* 主解析 */
function parseCron(expr){
  const result = { ok:false, macro:null, errors:[], warnings:[], fields:[], expr:String(expr == null ? '' : expr).trim() };
  let s = result.expr;
  if (!s) { result.errors.push('表达式为空'); return result; }

  if (s[0] === '@') {
    const key = s.toLowerCase();
    if (SYNONYMS[key]) {
      result.macro = key;
      s = SYNONYMS[key];
      result.warnings.push(`昵称 ${key} 等价于「${s}」`);
    } else {
      result.errors.push(`未知昵称「${s}」（支持 @yearly @monthly @weekly @daily @hourly）`);
      return result;
    }
  }

  const parts = s.split(/\s+/);
  if (parts.length === 6) {
    result.errors.push('检测到 6 个字段：本工具按标准 5 字段（分 时 日 月 星期）解析，第 6 个常见于 Quartz（秒/年），请去掉');
    return result;
  }
  if (parts.length !== 5) {
    result.errors.push(`字段数量应为 5（分 时 日 月 星期），当前 ${parts.length} 个：${parts.join(' ')}`);
    return result;
  }

  const fields = FIELDS.map((spec, i) => parseField(parts[i], spec));
  result.fields = fields;

  let bad = 0;
  for (const f of fields) if (f.errors.length) { bad++; result.errors.push(...f.errors); }
  if (bad) return result;

  const dom = fields[2], mo = fields[3], dow = fields[4];
  if (!dom.any && !dow.any) {
    result.warnings.push('「日」和「星期」都写了具体值：标准 cron 是「满足其一即触发」（或），不是「同时满足」');
  }

  // 永不触发检测：同日号 + 选定月份里没有这一天
  if (!dom.any) {
    const doms = expand(dom);
    const maxDays = [0,31,29,31,30,31,30,31,31,30,31,30,31];
    const months = mo.any ? [1,2,3,4,5,6,7,8,9,10,11,12] : expand(mo);
    const alive = doms.some(d => months.some(m => d <= maxDays[m]));
    if (!alive) result.warnings.push('所选日期在所有命中月份里都不存在 → 这条规则永不触发');
    if (!mo.any && doms.some(d=>d===31) && !months.some(m=>[1,3,5,7,8,10,12].includes(m))) {
      result.warnings.push('包含 31 号，但所选月份都是小月 → 永不触发');
    }
  }

  result.ok = true;
  return result;
}

/* ---- 语义描述 ---- */
function pad(n){ return n < 10 ? '0'+n : ''+n; }

function compressList(vals){
  if (vals.length <= 1) return vals.join(',');
  const out = [];
  let start = vals[0], prev = vals[0];
  for (let i = 1; i <= vals.length; i++) {
    const v = vals[i];
    if (v !== prev + 1) {
      if (prev >= start + 2) out.push(`${start}-${prev}`);
      else if (prev === start + 1) out.push(`${start},${prev}`);
      else out.push(String(start));
      start = v;
    }
    prev = v;
  }
  return out.join(',');
}

const DOW_CN = ['周日','周一','周二','周三','周四','周五','周六'];
function describeDow(vals){
  const set = new Set(vals);
  if (vals.length === 7) return '每天';
  if (vals.length === 5 && [1,2,3,4,5].every(v=>set.has(v))) return '工作日';
  if (vals.length === 2 && set.has(0) && set.has(6)) return '周末';
  if (vals.length === 1) return `每${DOW_CN[vals[0]]}`;
  return vals.map(v=>DOW_CN[v]).join('、');
}

function describe(parsed){
  if (!parsed.ok) return '';
  const [mi, hr, dom, mo, dow] = parsed.fields;
  const mins = expand(mi), hrs = expand(hr);

  let timePart;
  if (mi.any && hr.any) timePart = '每分钟';
  else if (hr.any) timePart = mins.length === 1 ? `每小时第 ${mins[0]} 分` : `每小时的第 ${compressList(mins)} 分`;
  else if (mi.any) timePart = hrs.length === 1 ? `${pad(hrs[0])} 点整一小时内每分钟` : `${compressList(hrs)} 点这几小时内每分钟`;
  else if (mins.length === 1) timePart = hrs.length === 1 ? `${pad(hrs[0])}:${pad(mins[0])}` : `${compressList(hrs)} 点的 ${pad(mins[0])} 分`;
  else timePart = hrs.length === 1 ? `${pad(hrs[0])} 点的 ${compressList(mins)} 分` : `${compressList(hrs)} 点的 ${compressList(mins)} 分`;

  const dayParts = [];
  if (!dom.any) dayParts.push(`${compressList(expand(dom))} 号`);
  if (!dow.any) dayParts.push(describeDow(expand(dow)));
  const monthPart = mo.any ? '' : `${compressList(expand(mo))} 月`;

  let when;
  if (dayParts.length === 0) when = monthPart ? `每年 ${monthPart}` : '每天';
  else if (dayParts.length === 2) when = `${monthPart ? '每年 ' + monthPart + ' ' : ''}${dayParts[0]} 或 ${dayParts[1]}（「或」关系）`;
  else when = `${monthPart ? '每年 ' + monthPart + ' ' : ''}${dayParts[0]}`;

  if (timePart === '每分钟') return `${when}的每分钟`;
  return `${when} ${timePart}`;
}

/* ---- 下次运行时间 ---- */
function nextRuns(parsed, fromDate, count){
  if (!parsed.ok) return [];
  const [mi, hr, dom, mo, dow] = parsed.fields;
  const minSet = new Set(mi.any ? Array.from({length:60},(_,i)=>i) : expand(mi));
  const hourSet = new Set(hr.any ? Array.from({length:24},(_,i)=>i) : expand(hr));
  const monthSet = new Set(mo.any ? Array.from({length:12},(_,i)=>i+1) : expand(mo));
  const doms = expand(dom), dows = expand(dow);
  const res = [];

  const cur = new Date(fromDate.getTime());
  cur.setSeconds(0, 0);
  cur.setMinutes(cur.getMinutes() + 1);

  const daysLimit = 366 * 5;
  for (let d = 0; d < daysLimit && res.length < count; d++) {
    let dayOk = monthSet.has(cur.getMonth() + 1);
    if (dayOk && (!dom.any || !dow.any)) {
      const domMatch = dom.any ? true : doms.includes(cur.getDate());
      const dowMatch = dow.any ? true : dows.includes(cur.getDay());
      dayOk = (!dom.any && !dow.any) ? (domMatch || dowMatch) : (domMatch && dowMatch);
    }
    if (!dayOk) { cur.setDate(cur.getDate() + 1); cur.setHours(0,0,0,0); continue; }

    let foundToday = null;
    for (let h = cur.getHours(); h < 24 && !foundToday; h++) {
      if (!hourSet.has(h)) continue;
      for (let m = (h === cur.getHours() ? cur.getMinutes() : 0); m < 60; m++) {
        if (!minSet.has(m)) continue;
        const t = new Date(cur);
        t.setHours(h, m, 0, 0);
        foundToday = t;
        break;
      }
    }
    if (foundToday) {
      res.push(foundToday);
      cur.setTime(foundToday.getTime() + 60000);
    } else {
      cur.setDate(cur.getDate() + 1);
      cur.setHours(0,0,0,0);
    }
  }
  return res;
}

/* ---- 风险体检 ---- */
function lint(parsed){
  if (!parsed.ok) return [];
  const [mi, hr, dom, mo, dow] = parsed.fields;
  const mins = expand(mi), hrs = expand(hr);
  const out = [];

  if (mi.any && hr.any) out.push({ level:'danger', text:'「* * * * *」每分钟跑一次，一天 1440 次，确认真的需要' });
  else if (mi.any) out.push({ level:'warn', text:'只限定了小时而分钟是 *：命中的每个小时会连续跑 60 次' });
  else if (hr.any && hrs.length) out.push({ level:'info', text:'每小时执行：24 小时均匀分布，注意别和日志轮转（logrotate）撞车' });

  if (!hr.any && hrs.length && mins.length === 1 && mins[0] === 0 && hrs.some(h => h === 0 || h === 12 || h === 3)) {
    out.push({ level:'info', text:'整点 0 分是热门撞车点（备份/轮转都爱用），换个分钟数（如 7、23）能避拥堵' });
  }

  if (!dom.any && !dow.any) out.push({ level:'warn', text:'「日」与「星期」同时指定 = 或关系，不是且关系' });

  if (!dom.any && expand(dom).includes(31)) out.push({ level:'info', text:'写了 31 号：小月（4/6/9/11）会自动跳过，2 月也不会有' });

  const dur = biggestStep(mi);
  if (mi.hasStep && mi.raw.split('/')[1] && hr.any && !mi.any) {
    out.push({ level:'info', text:`每 ${mi.raw.split('/')[1]} 分钟执行一次；若任务耗时超过这个间隔，会出现重叠` });
  }

  if (hrs.length > 12 && mins.length > 6) out.push({ level:'warn', text:`一天内执行点数 ≈ ${hrs.length * mins.length} 个，密度偏高` });

  if (out.length === 0) out.push({ level:'ok', text:'没发现明显的坑' });
  return out;
}

function biggestStep(f){
  if (!f.hasStep) return 0;
  const parts = f.raw.split(',').map(p => p.split('/')[1]).filter(Boolean);
  return parts.length ? Math.min(...parts.map(Number)) : 0;
}

const TZ_NOTES = [
  '服务器 cron 常按系统时区跑，容器默认多为 UTC（比北京时间慢 8 小时）',
  'crontab 星期字段：0 和 7 都算周日',
  '漏跑不补：机器关机/宕机期间错过的那次不会自动补上',
  '国内无夏令时，DST 那条坑可以不管（但用 UTC 的服务器要留意）',
];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseCron, describe, nextRuns, lint, expand, compressList, parseField, TZ_NOTES, SYNONYMS };
}
