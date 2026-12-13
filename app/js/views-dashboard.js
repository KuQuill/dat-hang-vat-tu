// Tab Tổng quan (Dashboard): toàn cảnh đơn hàng ngay khi đăng nhập; bấm số liệu / PR / dự án để đi tới chi tiết.
// Mọi phép tính dùng lại enrich() của màn hình Theo dõi để hai màn hình không lệch số.
import { S, ACT, VIEWS, INPUTS, LS, NS, hooks, $, esc, todayISO, addDays, vnDate, fmtD, fmtN, PR_ST, badge, siteById, isStaff, isMgr } from './core.js';
import { enrich } from './views-track.js';

const KEY_PERIOD = NS + 'dash-period';
const OPEN = ['cho_duyet', 'da_duyet', 'da_dat', 'dang_giao', 'co_van_de', 'thu_hoi'];
const PERIODS = [['7', '7 ngày'], ['30', '30 ngày'], ['90', '90 ngày'], ['month', 'Tháng này'], ['all', 'Toàn bộ']];
const DS = { period: (() => { try { return LS.get(KEY_PERIOD, '30'); } catch { return '30'; } })(), drill: null, group: 'site', sort: 'open', dir: -1, showAllAtt: false };
const MAXLIST = 20;

/* ---------- Phạm vi theo vai trò ---------- */
const companyWide = () => isStaff() || isMgr();
function scope() {
  if (companyWide()) return { all: true, label: 'Toàn công ty' };
  const sid = S.profile && S.profile.site_id; const s = sid && siteById(sid);
  return s ? { all: false, sid, label: `Dự án ${s.code} — ${s.name}` } : { all: false, sid: null, label: 'Chưa gắn dự án' };
}
const inScope = (p, sc) => sc.all || (sc.sid && (p.site_id === sc.sid || p.allocIds.has(sc.sid)));

/* ---------- Kỳ báo cáo ---------- */
function periodStart() {
  const t = todayISO();
  if (DS.period === 'all') return null;
  if (DS.period === 'month') return t.slice(0, 8) + '01';
  return addDays(t, -Number(DS.period));
}
// Ngày PR "xong" (nhận đủ / huỷ): ngày nhận muộn nhất, không có thì ngày cập nhật
function doneDate(p) {
  let d = null;
  for (const i of p.its) { for (const b of i.batches) if (b.received_date && (!d || b.received_date > d)) d = b.received_date; if (i.received_date && (!d || i.received_date > d)) d = i.received_date; }
  return d || vnDate(p.updated_at);
}
function dataset() {
  const sc = scope(); const from = periodStart();
  const all = enrich().filter(p => inScope(p, sc));
  const list = all.filter(p => OPEN.includes(p.status) || !from || doneDate(p) >= from);
  return { sc, from, all, list };
}

/* ---------- Thẻ số liệu (khối A) ---------- */
const t3 = () => addDays(todayISO(), 3);
const CARDS = [
  ['cho_duyet', 'Chờ duyệt', p => p.status === 'cho_duyet'],
  ['da_duyet', 'Đã duyệt — chờ xử lý', p => p.status === 'da_duyet'],
  ['da_dat', 'Đang mua', p => p.status === 'da_dat'],
  ['giao', 'Đang giao — chờ nhận', p => p.toReceive > 0],   // cùng định nghĩa ô "Đang giao — chờ nhận hàng" ở Theo dõi
  ['co_van_de', 'Có vấn đề nhận hàng', p => p.status === 'co_van_de', 'bad'],
  ['late', 'Trễ hạn', p => p.late && OPEN.includes(p.status), 'bad'],
  ['da_ve', 'Nhận đủ trong kỳ', p => p.status === 'da_ve'],
];
// Việc cần chú ý: mức gấp 0 (cao nhất) → 3
function attention(list) {
  const t = todayISO(), out = [];
  for (const p of list) {
    if (!OPEN.includes(p.status)) continue;
    const why = [];
    if (p.status === 'co_van_de') why.push([0, 'Có vấn đề nhận hàng']);
    if (p.late) why.push([1, p.need_date && p.need_date < t ? `Trễ — cần từ ${fmtD(p.need_date)}` : 'Đợt giao quá ngày về']);
    if (!p.late && p.need_date && p.need_date <= t3() && p.done < p.total && p.status !== 'cho_duyet') why.push([2, `Cần hàng ${p.need_date === t ? 'hôm nay' : fmtD(p.need_date)}, chưa giao đủ`]);
    if (p.status === 'cho_duyet' && vnDate(p.created_at) <= addDays(t, -2)) why.push([3, `Chờ duyệt ${Math.round((Date.parse(t) - Date.parse(vnDate(p.created_at))) / 864e5)} ngày`]);
    if (why.length) { why.sort((a, b) => a[0] - b[0]); out.push({ p, lvl: why[0][0], why: why.map(w => w[1]).join(' · ') }); }
  }
  return out.sort((a, b) => a.lvl - b.lvl || String(a.p.need_date || '9').localeCompare(String(b.p.need_date || '9')));
}

/* ---------- Theo dự án / hạng mục (khối B) ---------- */
function groups(list) {
  const map = new Map();
  for (const p of list) {
    const keys = DS.group === 'site' ? [p.site_id] : [p.category || '—'];
    for (const k of keys) {
      if (!map.has(k)) map.set(k, { k, prs: [], openPr: 0, openLines: 0, lines: 0, doneLines: 0, late: 0, nextNeed: null });
      const g = map.get(k); g.prs.push(p);
      const live = p.its.filter(i => i.status !== 'huy');
      g.lines += live.length; g.doneLines += live.filter(i => i.status === 'da_ve').length;
      if (OPEN.includes(p.status)) {
        g.openPr++; g.openLines += live.filter(i => i.status !== 'da_ve').length;
        if (p.late) g.late++;
        if (p.need_date && p.done < p.total && (!g.nextNeed || p.need_date < g.nextNeed.d)) g.nextNeed = { d: p.need_date, p };
      }
    }
  }
  const val = g => ({ open: g.openPr, lines: g.openLines, pct: g.lines ? g.doneLines / g.lines : 0, late: g.late, need: g.nextNeed ? g.nextNeed.d : '9999', name: gName(g.k) })[DS.sort];
  return [...map.values()].sort((a, b) => { const x = val(a), y = val(b); return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'vi')) * DS.dir || b.openPr - a.openPr; });
}
function gName(k) {
  if (DS.group === 'site') { const s = siteById(k) || {}; return `${s.code || '?'}${s.name ? ' — ' + s.name : ''}`; }
  const w = (S.workCats || []).find(x => x.code === k); return w ? `${w.code} — ${w.name}` : k;
}

/* ---------- Kho & xu hướng (khối C) ---------- */
function stockStats() {
  const kho = S.stock.filter(s => !s.site_id);
  const low = new Set(kho.filter(s => s.min_qty != null && Number(s.qty) < Number(s.min_qty)).map(s => s.material_id)).size;
  const byMat = new Map(); for (const s of kho) byMat.set(s.material_id, (byMat.get(s.material_id) || 0) + Number(s.qty || 0));
  const out = [...byMat.values()].filter(q => q <= 0).length;
  return { low, out, mats: byMat.size };
}
function weekly(all) {
  const t = todayISO(); const day = (new Date(t).getDay() + 6) % 7; const mon = addDays(t, -day);
  const weeks = Array.from({ length: 8 }, (_, k) => addDays(mon, -7 * (7 - k)));
  const idx = d => { if (!d) return -1; for (let k = 7; k >= 0; k--) if (d >= weeks[k]) return d < addDays(weeks[k], 7) ? k : -1; return -1; };
  const made = Array(8).fill(0), done = Array(8).fill(0);
  for (const p of all) { const a = idx(vnDate(p.created_at)); if (a >= 0) made[a]++; if (p.status === 'da_ve') { const b = idx(doneDate(p)); if (b >= 0) done[b]++; } }
  return { weeks, made, done };
}
function avgTimes(list, from) {
  const d = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  const ap = list.filter(p => p.approved_at && p.status !== 'tu_choi' && (!from || vnDate(p.approved_at) >= from)).map(p => d(p.created_at, p.approved_at)).filter(x => x >= 0);
  const rc = list.filter(p => p.status === 'da_ve' && p.approved_at).map(p => d(vnDate(p.approved_at), doneDate(p))).filter(x => x >= 0);
  const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  return { approve: avg(ap), receive: avg(rc), nA: ap.length, nR: rc.length };
}
function barsSVG(w) {
  const W = 560, H = 170, L = 30, B = 24, T = 14, max = Math.max(1, ...w.made, ...w.done);
  const step = (W - L - 8) / 8, bw = step / 3.2, y = v => T + (H - T - B) * (1 - v / max);
  const ticks = [...new Set([0, Math.ceil(max / 2), max])];
  return `<svg viewBox="0 0 ${W} ${H}" class="dash-chart" role="img" aria-label="Số PR tạo mới và nhận đủ theo tuần, 8 tuần gần nhất">
    ${ticks.map(v => `<line x1="${L}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="ax">${v}</text>`).join('')}
    ${w.weeks.map((wk, k) => { const x = L + step * k + step / 2;
      return `<rect x="${x - bw - 1}" y="${y(w.made[k])}" width="${bw}" height="${H - B - y(w.made[k])}" class="b1"><title>Tuần ${fmtD(wk)}: tạo ${w.made[k]} PR</title></rect>
        <rect x="${x + 1}" y="${y(w.done[k])}" width="${bw}" height="${H - B - y(w.done[k])}" class="b2"><title>Tuần ${fmtD(wk)}: nhận đủ ${w.done[k]} PR</title></rect>
        <text x="${x}" y="${H - 7}" text-anchor="middle" class="ax">${wk.slice(8, 10)}/${wk.slice(5, 7)}</text>`; }).join('')}
  </svg><div class="dash-legend small"><span class="sw b1"></span><span>PR tạo mới</span><span class="sw b2"></span><span>PR nhận đủ</span> <span class="muted">· theo tuần (ngày đầu tuần)</span></div>`;
}

/* ---------- Bảng PR thu gọn (danh sách khi đi sâu) ---------- */
function prTable(rows, extra) {
  const show = rows.slice(0, MAXLIST);
  return `<div class="table-wrap"><table class="dash-pr"><thead><tr><th>Số PR</th><th>Dự án</th><th>Người đặt</th><th>Ngày cần</th><th>Tiến độ</th><th>Trạng thái</th>${extra ? '<th>Lý do</th>' : ''}</tr></thead>
    <tbody>${show.map(r => { const p = r.p || r; const pct = p.total ? Math.round(p.done / p.total * 100) : 0;
      return `<tr class="click ${p.late ? 'late' : ''}" data-act="dash-pr" data-id="${p.id}" title="Mở chi tiết ${esc(p.pr_no)}">
        <td class="nowrap"><b class="mono">${esc(p.pr_no)}</b>${p.title && p.title !== p.pr_no ? `<div class="small muted ell">${esc(p.title)}</div>` : ''}</td>
        <td class="nowrap">${esc(p.site_code)}</td><td>${esc(p.requester)}</td>
        <td class="nowrap ${p.late ? 'late-text' : ''}">${esc(fmtD(p.need_date))}</td>
        <td class="nowrap"><div class="small">${p.done}/${p.total}</div><div class="progress"><i style="width:${pct}%"></i></div></td>
        <td>${badge(PR_ST, p.status)}</td>${extra ? `<td class="small ${r.lvl <= 1 ? 'late-text' : ''}">${esc(r.why)}</td>` : ''}</tr>`; }).join('')}</tbody></table></div>
    ${rows.length > MAXLIST ? `<p class="small muted mt-s">Đang hiện ${MAXLIST}/${rows.length} PR.</p>` : ''}`;
}

/* ---------- Giao diện ---------- */
VIEWS.dashboard = {
  title: 'Tổng quan',
  html() {
    return `<div class="toolbar mb dash-top"><div><h2 class="m0">📊 Tổng quan đơn hàng</h2><div class="small muted" id="dash-scope"></div></div><span class="spacer"></span>
        <label class="small">Kỳ <select data-dash="period" aria-label="Kỳ báo cáo">${PERIODS.map(([k, l]) => `<option value="${k}" ${DS.period === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <div id="dash-body"></div>`;
  },
  after() { renderDash(); },
  refresh() { if ($('#dash-body')) renderDash(); else hooks.render(); },
};

function renderDash() {
  const el = $('#dash-body'); if (!el) return;
  const { sc, from, all, list } = dataset();
  $('#dash-scope').textContent = `${sc.label} · ${from ? 'PR đang mở + PR xong từ ' + fmtD(from) : 'toàn bộ PR'} · ${list.length} PR`;
  if (!sc.all && !sc.sid) {
    el.innerHTML = `<div class="card empty">Tài khoản chưa gắn dự án / công trường. Vào <b>Thông tin → Dự án / công trường của tôi</b>, chọn dự án rồi bấm Lưu để xem tổng quan.</div>`;
    return;
  }
  const cnt = Object.fromEntries(CARDS.map(([k, , f]) => [k, list.filter(f).length]));
  const att = attention(list);
  const gs = groups(list);
  const st = stockStats(); const tm = avgTimes(list, from); const wk = weekly(all);
  const drill = drillHTML(list, att, gs);
  const sth = (k, l, cls = '') => `<th class="sortable ${cls}" data-act="dash-sort" data-k="${k}"><span>${l}</span>${DS.sort === k ? `<span>${DS.dir < 0 ? ' ▼' : ' ▲'}</span>` : ''}</th>`;
  const day = v => v == null ? '—' : (v < 1 ? `${Math.round(v * 24)} giờ` : `${v.toFixed(1).replace('.', ',')} ngày`);
  const nRcv = VIEWS.receive && VIEWS.receive.badge ? VIEWS.receive.badge() : 0;
  el.innerHTML = `${nRcv ? `<button class="rcv-banner" data-act="goto-receive">📦 Có <b>${nRcv}</b> đợt hàng đang giao tới — bấm để nhận hàng →</button>` : ''}
    <div class="kpis dash-kpis">${CARDS.map(([k, l, , tone]) => `<button class="kpi ${DS.drill && DS.drill.t === 'card' && DS.drill.k === k ? 'active' : ''} ${tone && cnt[k] ? 'kpi-bad' : ''}" data-act="dash-card" data-k="${k}">
        <div class="v ${tone && cnt[k] ? 'late-text' : ''}">${cnt[k]}</div><div class="l">${l}</div></button>`).join('')}</div>
    <div id="dash-drill">${drill}</div>
    <section class="card mb"><div class="toolbar mb-s"><h3 class="m0">⚠ Việc cần chú ý hôm nay</h3><span class="badge ${att.length ? 'b-red' : 'b-green'}">${att.length}</span><span class="spacer"></span>
        ${att.length > 10 ? `<button class="btn sm" data-act="dash-att-all">${DS.showAllAtt ? 'Thu gọn' : `Xem tất cả ${att.length}`}</button>` : ''}</div>
      ${att.length ? prTable(DS.showAllAtt ? att : att.slice(0, 10), true) : '<p class="muted small">Không có PR nào trễ, có vấn đề, sắp đến hạn chưa giao hay chờ duyệt lâu. 👍</p>'}</section>
    <section class="card mb"><div class="toolbar mb-s"><h3 class="m0">🏗 Theo ${DS.group === 'site' ? 'dự án' : 'hạng mục thi công'}</h3><span class="spacer"></span>
        <div class="seg"><button class="btn sm ${DS.group === 'site' ? 'primary' : ''}" data-act="dash-group" data-k="site">Dự án</button><button class="btn sm ${DS.group === 'cat' ? 'primary' : ''}" data-act="dash-group" data-k="cat">Hạng mục</button></div></div>
      ${gs.length ? `<div class="table-wrap"><table class="dash-grp"><thead><tr>${sth('name', DS.group === 'site' ? 'Dự án' : 'Hạng mục')}${sth('open', 'PR mở', 'right')}${sth('lines', 'Dòng hàng mở', 'right')}${sth('pct', 'Đã nhận đủ')}${sth('late', 'PR trễ', 'right')}${sth('need', 'Cần hàng sớm nhất')}</tr></thead>
        <tbody>${gs.map(g => { const pct = g.lines ? Math.round(g.doneLines / g.lines * 100) : 0;
          return `<tr class="click" data-act="dash-grp" data-k="${esc(g.k)}" title="Xem PR của ${esc(gName(g.k))}">
            <td><b>${esc(gName(g.k))}</b></td><td class="right">${g.openPr}</td><td class="right">${g.openLines}</td>
            <td class="nowrap"><div class="progress w120"><i style="width:${pct}%"></i></div><span class="small"> ${pct}% (${g.doneLines}/${g.lines})</span></td>
            <td class="right ${g.late ? 'late-text' : ''}"><b>${g.late || ''}</b></td>
            <td class="nowrap">${g.nextNeed ? `${esc(fmtD(g.nextNeed.d))} <span class="small muted mono">${esc(g.nextNeed.p.pr_no)}</span>` : '<span class="muted">—</span>'}</td></tr>`; }).join('')}</tbody></table></div>`
        : '<p class="muted small">Không có PR trong kỳ.</p>'}</section>
    <div class="grid cols-2 dash-c">
      <section class="card"><h3 class="m0 mb-s">📦 Kho tổng</h3>
        <div class="kpis dash-mini">
          <button class="kpi ${st.low ? 'kpi-bad' : ''}" data-act="dash-kho" data-k="low"><div class="v ${st.low ? 'late-text' : ''}">${st.low}</div><div class="l">Vật tư dưới tồn tối thiểu</div></button>
          <button class="kpi" data-act="dash-kho" data-k="out"><div class="v">${st.out}</div><div class="l">Vật tư hết hàng</div></button>
          <button class="kpi" data-act="dash-kho" data-k="all"><div class="v">${fmtN(st.mats)}</div><div class="l">Mã vật tư có trong kho</div></button></div>
        <h3 class="m0 mb-s mt">⏱ Thời gian xử lý trung bình <span class="small muted">(trong kỳ)</span></h3>
        <dl class="kv"><dt>Tạo PR → được duyệt</dt><dd><b>${day(tm.approve)}</b> <span class="small muted">${tm.nA} PR</span></dd>
          <dt>Duyệt → nhận đủ</dt><dd><b>${day(tm.receive)}</b> <span class="small muted">${tm.nR} PR</span></dd></dl></section>
      <section class="card"><h3 class="m0 mb-s">📈 Xu hướng 8 tuần</h3>${barsSVG(wk)}</section>
    </div>`;
}

function drillHTML(list, att, gs) {
  const d = DS.drill; if (!d) return '';
  let rows = [], title = '', go = null;
  if (d.t === 'card') { const c = CARDS.find(x => x[0] === d.k); rows = list.filter(c[2]); title = c[1]; go = { kpi: { cho_duyet: 'pending', giao: 'receive', co_van_de: 'issue', late: 'late', da_ve: DS.period === '30' ? 'done' : '' }[d.k] || '', status: ['da_duyet', 'da_dat'].includes(d.k) || (d.k === 'da_ve' && DS.period !== '30') ? d.k : '' }; }
  if (d.t === 'grp') { rows = list.filter(p => (DS.group === 'site' ? p.site_id : (p.category || '—')) === d.k); title = gName(d.k); go = DS.group === 'site' ? { site: (siteById(d.k) || {}).code || '' } : { cat: d.k }; }
  rows = rows.slice().sort((a, b) => (b.late - a.late) || String(a.need_date || '9').localeCompare(String(b.need_date || '9')));
  return `<section class="card mb dash-drill"><div class="toolbar mb-s"><h3 class="m0">${esc(title)} <span class="badge b-blue">${rows.length} PR</span></h3><span class="spacer"></span>
      ${go ? `<button class="btn sm" data-act="dash-open-track" data-go='${esc(JSON.stringify(go))}'>Mở ở Theo dõi →</button>` : ''}
      <button class="btn sm ghost" data-act="dash-close" title="Đóng danh sách">✕</button></div>
    ${rows.length ? prTable(rows) : '<p class="muted small">Không có PR nào.</p>'}
    <p class="small muted mt-s">Bấm một PR để xem chi tiết: dòng hàng, đợt giao, nguồn kho / mua, NCC, ngày về, ảnh và link sản phẩm.</p></section>`;
}

/* ---------- Điều hướng sang màn hình chi tiết ---------- */
const trackDefaults = () => ({ q: '', site: '', status: '', from: '', to: '', mine: false, late: false, kpi: '', cat: '', req: '', buy: false, bot: false, sort: S.filters.sort || 'created', dir: S.filters.dir || -1 });
function goTrack(extra, prId) {
  S.filters = { ...trackDefaults(), ...extra };
  if (prId) S.expanded.add(prId);
  S.tab = 'track'; LS.set(NS + 'tab', S.tab); S.backToDash = true; hooks.render(); window.scrollTo(0, 0);
}
Object.assign(ACT, {
  'dash-card': b => { const k = b.dataset.k; DS.drill = DS.drill && DS.drill.t === 'card' && DS.drill.k === k ? null : { t: 'card', k }; renderDash(); if (DS.drill) $('#dash-drill').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); },
  'dash-grp': b => { const k = b.dataset.k; DS.drill = DS.drill && DS.drill.t === 'grp' && DS.drill.k === k ? null : { t: 'grp', k }; renderDash(); if (DS.drill) $('#dash-drill').scrollIntoView({ block: 'start', behavior: 'smooth' }); },
  'dash-close': () => { DS.drill = null; renderDash(); },
  'dash-group': b => { DS.group = b.dataset.k; DS.drill = null; renderDash(); },
  'dash-sort': b => { const k = b.dataset.k; if (DS.sort === k) DS.dir = -DS.dir; else { DS.sort = k; DS.dir = k === 'name' || k === 'need' ? 1 : -1; } renderDash(); },
  'dash-att-all': () => { DS.showAllAtt = !DS.showAllAtt; renderDash(); },
  'dash-pr': b => { const p = S.prs.find(x => x.id === b.dataset.id); if (p) goTrack({ q: p.pr_no }, p.id); },
  'dash-open-track': b => { try { goTrack(JSON.parse(b.dataset.go)); } catch { goTrack({}); } },
  'dash-kho': b => {
    const k = b.dataset.k;
    Object.assign(S.sfilters, { q: '', group: '', sub: '', thk: '', kind: '', fam: '', loc: '', cond: '', out: k === 'out', low: k === 'low', has: true });
    S.tab = 'kho'; S.khoTab = 'stock'; LS.set(NS + 'tab', S.tab); S.backToDash = true; hooks.render(); window.scrollTo(0, 0);
  },
  'dash-back': () => { S.backToDash = false; S.tab = 'dashboard'; LS.set(NS + 'tab', S.tab); hooks.render(); window.scrollTo(0, 0); },
});
INPUTS.push(e => {
  const t = e.target; if (!t.dataset || t.dataset.dash !== 'period') return false;
  DS.period = t.value; try { LS.set(KEY_PERIOD, DS.period); } catch { /* bỏ qua */ }
  DS.drill = null; renderDash(); return true;
});
