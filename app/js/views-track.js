// Sheet 3 — Theo dõi đơn hàng & nhận hàng
import { isMgr, allocText, allocCode, S, ctx, ACT, VIEWS, INPUTS, hooks, $, $$, esc, norm, todayISO, addDays, vnDate, fmtD, fmtDT, fmtN, numInput, parseNum, round6, debounce,
         toast, modal, runAction, PR_ST, IT_ST, COND, ISSUES, RESOLUTION, PP_ST, OPEN_ST, ACTIVE_PR, badge, siteById, siteOptions, profName,
         isStaff, procOpen, canApprove, approveBlock, approvalLevel, D, kindOf, khoFree, stockFree, assetBusy, loadVisibleImages, imgTag, pickFiles, filesToImages, uploadImages, exportRows, exportBook, linkify, prRequester, prEnteredBy, prRequesterKey, isPrOwner } from './core.js';

const CLOSED = ['da_ve', 'co_van_de', 'huy'];
const canConfirm = pr => !!S.profile && (isPrOwner(pr) || isStaff() || isMgr() || (S.profile.site_id && S.profile.site_id === pr.site_id));

/* ---------- Gộp dữ liệu PR ---------- */
export function enrich() {
  const t = todayISO(); const dd = D();
  const itemsBy = new Map(), attBy = new Map();
  for (const i of S.items) { if (!itemsBy.has(i.pr_id)) itemsBy.set(i.pr_id, []); itemsBy.get(i.pr_id).push(i); }
  for (const a of S.atts) { if (!attBy.has(a.pr_id)) attBy.set(a.pr_id, []); attBy.get(a.pr_id).push(a); }
  S._items = new Map();
  return S.prs.map(pr => {
    const active = ACTIVE_PR.includes(pr.status);
    const its = (itemsBy.get(pr.id) || []).sort((a, b) => a.line_no - b.line_no).map(i => {
      const m = dd.mat.get(i.material_id) || {};
      const batches = dd.delByItem.get(i.id) || [];
      const isLate = (st, eta) => active && OPEN_ST.includes(st) && ((eta && eta < t) || (!eta && pr.need_date && pr.need_date < t));
      const late = batches.length ? batches.some(b => isLate(b.status, b.eta)) : (active && i.status !== 'huy' && pr.need_date && pr.need_date < t);
      // tín hiệu mua mới
      let buyOpen = 0; const props = new Map();
      for (const b of batches) if (b.source === 'mua' && OPEN_ST.includes(b.status)) {
        const lid = dd.link.get(b.id);
        if (!lid) buyOpen += Number(b.qty);
        else { const ln = dd.line.get(lid); const pp = ln && dd.prop.get(ln.proposal_id); if (pp) props.set(pp.id, pp); }
      }
      const estimate = !batches.length && pr.status === 'cho_duyet' ? Math.max(0, round6(Number(i.qty) - khoFree(i.material_id))) : 0;
      const x = { ...i, code: m.code || '?', name: m.name || '(vật tư đã xoá)', spec: m.spec || '', batches, late, pr, kind: kindOf(i.material_id),
                  buyOpen: round6(buyOpen), props: [...props.values()], estimate };
      S._items.set(i.id, x);
      return x;
    });
    const live = its.filter(i => i.status !== 'huy');
    const etas = [];
    for (const i of live) { if (i.batches.length) i.batches.forEach(b => { if (OPEN_ST.includes(b.status) && b.eta) etas.push(b.eta); }); else if (i.eta) etas.push(i.eta); }
    etas.sort();
    const site = siteById(pr.site_id) || {};
    const allocIds = new Set(); for (const i of its) for (const a of (i.alloc || [])) allocIds.add(a.site_id);
    const allocCodes = [...allocIds].map(id => (siteById(id) || {}).code || '?').sort();
    return { ...pr, its, allocIds, allocCodes, workshop: !!site.is_workshop, atts: attBy.get(pr.id) || [], site_code: site.code || '?', site_name: site.name || '', requester: prRequester(pr), entered_by: prEnteredBy(pr), req_key: prRequesterKey(pr),
             done: live.filter(i => i.status === 'da_ve').length, total: live.length,
             issues: its.filter(i => i.status === 'co_van_de').length,
             toReceive: its.reduce((n, i) => n + i.batches.filter(b => b.status === 'dang_giao').length, 0),
             buy: its.reduce((n, i) => n + (i.buyOpen > 0 || i.estimate > 0 ? 1 : 0), 0),
             eta_min: etas[0] || null, eta_max: etas[etas.length - 1] || null, late: its.some(i => i.late), created_date: vnDate(pr.created_at) };
  }).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
}
function applyFilters(list) {
  const f = S.filters, q = norm(f.q), d30 = addDays(todayISO(), -30);
  return list.filter(p => {
    if (f.site && p.site_code !== f.site && !p.allocCodes.includes(f.site)) return false;
    if (f.status && p.status !== f.status) return false;
    if (f.from && p.created_date < f.from) return false;
    if (f.to && p.created_date > f.to) return false;
    if (f.mine && !isPrOwner(p) && !(S.profile.site_id && (p.site_id === S.profile.site_id || p.allocIds.has(S.profile.site_id)))) return false;
    if (f.late && !p.late) return false;
    if (f.cat && p.category !== f.cat) return false;
    if (f.req && p.req_key !== f.req) return false;
    if (f.buy && !p.buy) return false;
    if (f.bot && p.approved_via !== 'bot') return false;
    if (f.kpi === 'pending' && p.status !== 'cho_duyet') return false;
    if (f.kpi === 'receive' && !p.toReceive) return false;
    if (f.kpi === 'issue' && p.status !== 'co_van_de') return false;
    if (f.kpi === 'late' && !p.late) return false;
    if (f.kpi === 'done' && !(p.status === 'da_ve' && vnDate(p.updated_at) >= d30)) return false;
    if (q) {
      const hay = norm([p.pr_no, p.title, p.site_code, p.site_name, p.requester, p.note, ...p.its.map(i => i.code + ' ' + i.name + ' ' + (i.supplier || '') + ' ' + (i.po_no || ''))].join(' '));
      if (!q.split(' ').every(w => hay.includes(w))) return false;
    }
    return true;
  });
}

/* ---------- Excel phân việc (phòng vật tư) ---------- */
const WORK = { van_de: 'Xử lý vấn đề nhận hàng', chia_dot: 'Chia đợt / chọn nguồn', xuat_kho: 'Xuất kho, chuyển Đang giao', de_xuat: 'Lập đề xuất mua',
  thu_mua: 'Theo dõi thu mua', giao_hang: 'Giao hàng về công trường (chuyển Đang giao)', cho_nhan: 'Nhắc công trường nhận hàng' };
const WORK_ORDER = Object.keys(WORK);
function workOf(p, i, b) {
  const dd = D();
  if (!b) return { k: 'chia_dot' };
  if (b.status === 'co_van_de') return { k: 'van_de' };
  if (b.status === 'dang_giao') return { k: 'cho_nhan' };
  if (b.source === 'kho') return { k: 'xuat_kho' };
  const lid = dd.link.get(b.id); const ln = lid && dd.line.get(lid); const pp = ln && dd.prop.get(ln.proposal_id);
  if (!pp) return { k: 'de_xuat' };
  if (pp.status === 'da_mua' || b.status === 'da_dat') return { k: 'giao_hang', pp };
  return { k: 'thu_mua', pp };
}
async function exportWork() {
  const t = todayISO(), in3 = addDays(t, 3), in7 = addDays(t, 7);
  const rows = [];
  for (const p of sortPRs(applyFilters(enrich()))) {
    if (!procOpen(p)) continue;
    for (const i of p.its) {
      if (i.status === 'huy') continue;
      const bs = i.batches.length ? i.batches.filter(b => OPEN_ST.includes(b.status) || b.status === 'co_van_de') : (OPEN_ST.includes(i.status) || !i.status ? [null] : []);
      for (const b of bs) {
        const w = workOf(p, i, b); const eta = b ? b.eta : i.eta;
        const late = i.late || (p.need_date && p.need_date < t);
        const pri = w.k === 'van_de' || late || (p.need_date && p.need_date <= in3) ? 'Cao' : (p.need_date && p.need_date <= in7 ? 'Trung bình' : 'Thường');
        const extra = w.k === 'thu_mua' || w.k === 'giao_hang' ? ` (${w.pp.pp_no})` : '';
        const missEta = b && b.source === 'mua' && !eta && ['thu_mua', 'giao_hang'].includes(w.k) ? ' · thiếu ngày về' : '';
        rows.push({ k: w.k, pri, p, i, b, cells: [
          WORK[w.k] + extra + missEta, pri, p.pr_no, p.site_code, p.category || '', p.requester, fmtD(p.need_date),
          i.line_no, i.code, i.name, i.spec, i.unit, b ? Number(b.qty) : Number(i.qty), b ? b.batch_no : '',
          b ? (b.source === 'kho' ? 'Kho tổng' : 'Mua mới') : '', (b ? b.supplier : i.supplier) || '', (b ? b.po_no : i.po_no) || '', fmtD(eta),
          (IT_ST[b ? b.status : i.status] || [''])[0], late ? 'Trễ' : '', '', '', '', i.note || '',
          b && b.status === 'co_van_de' ? [(b.receipt_issues || []).map(x => ISSUES[x]).join(', '), b.receipt_note || ''].filter(Boolean).join(': ') : '' ] });
      }
    }
  }
  if (!rows.length) return toast('Không có việc nào còn mở theo bộ lọc đang xem', '');
  const PRI = { 'Cao': 0, 'Trung bình': 1, 'Thường': 2 };
  rows.sort((a, b) => PRI[a.pri] - PRI[b.pri] || WORK_ORDER.indexOf(a.k) - WORK_ORDER.indexOf(b.k) || String(a.p.need_date || '9').localeCompare(String(b.p.need_date || '9')) || a.p.pr_no.localeCompare(b.p.pr_no) || a.i.line_no - b.i.line_no);
  const head = ['STT', 'Việc cần làm', 'Ưu tiên', 'Số PR', 'Dự án', 'Hạng mục', 'Người đặt', 'Ngày cần', 'Dòng', 'Mã VT', 'Vật tư', 'Quy cách', 'ĐVT', 'SL', 'Đợt',
    'Nguồn', 'NCC', 'Số PO', 'Ngày về dự kiến', 'Trạng thái', 'Trễ hạn', 'Người phụ trách', 'Hạn xử lý', 'Ghi chú phân công', 'Ghi chú / link của người đặt', 'Vấn đề nhận hàng'];
  const who = profName(S.user && S.user.id) || '';
  const main = [[`DANH SÁCH VIỆC PHÒNG VẬT TƯ — xuất ${fmtDT(new Date().toISOString())}${who ? ' bởi ' + who : ''}`], ['Điền cột Người phụ trách, Hạn xử lý để chia việc; dùng nút lọc ở dòng tiêu đề để xem theo người / dự án / việc.'], head,
    ...rows.map((r, k) => [k + 1, ...r.cells])];
  // Tổng hợp theo dự án × loại việc
  const sites = [...new Set(rows.map(r => r.p.site_code))].sort();
  const bySite = [['Dự án', 'Tổng việc', 'Ưu tiên cao', 'Trễ hạn', ...WORK_ORDER.map(k => WORK[k]), 'Số PR']];
  for (const sc of sites) {
    const rs = rows.filter(r => r.p.site_code === sc);
    bySite.push([sc, rs.length, rs.filter(r => r.pri === 'Cao').length, rs.filter(r => r.cells[19]).length, ...WORK_ORDER.map(k => rs.filter(r => r.k === k).length || ''), new Set(rs.map(r => r.p.pr_no)).size]);
  }
  bySite.push(['Tổng', rows.length, rows.filter(r => r.pri === 'Cao').length, rows.filter(r => r.cells[19]).length, ...WORK_ORDER.map(k => rows.filter(r => r.k === k).length || ''), new Set(rows.map(r => r.p.pr_no)).size]);
  const byWork = [['Việc cần làm', 'Số việc', 'Ưu tiên cao', 'Số dự án', 'Ai làm (điền)']];
  for (const k of WORK_ORDER) { const rs = rows.filter(r => r.k === k); if (rs.length) byWork.push([WORK[k], rs.length, rs.filter(r => r.pri === 'Cao').length, new Set(rs.map(r => r.p.site_code)).size, '']); }
  const guide = [['HƯỚNG DẪN'], [''],
    ['1. Sheet "Phan viec": mỗi dòng là một việc còn mở (một đợt giao, hoặc một dòng vật tư chưa chia đợt) của các PR đã duyệt, theo bộ lọc đang xem trên màn hình Theo dõi.'],
    ['2. Ưu tiên: Cao = có vấn đề nhận hàng, đã trễ, hoặc cần hàng trong 3 ngày; Trung bình = trong 7 ngày; còn lại Thường. Danh sách xếp theo ưu tiên → loại việc → ngày cần.'],
    ['3. Trưởng phòng điền "Người phụ trách" và "Hạn xử lý" rồi gửi file cho nhóm. Mỗi người lọc cột Người phụ trách để xem việc của mình.'],
    ['4. Làm xong cập nhật trên web (Theo dõi / Đề xuất mua). File này là bản chụp tại lúc xuất — xuất lại để có số mới.'],
    [''], ['Các loại việc:'], ...WORK_ORDER.map(k => ['• ' + WORK[k]])];
  try { const x = await import('./xlsx-pretty.js'); return await x.exportWorkPretty({ head, rows, bySite, byWork, guide, who, file: `phan-viec-vat-tu-${t}` }); }
  catch (e) { console.warn('Excel định dạng lỗi, xuất bản thường', e); }
  await exportBook([
    { name: 'Phan viec', aoa: main, cols: [5, 34, 10, 22, 9, 9, 18, 11, 6, 11, 30, 22, 7, 8, 6, 10, 18, 12, 13, 14, 8, 18, 12, 24, 36, 30], merges: [{ s: { r: 0, c: 0 }, e: { r: 0, c: 10 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 14 } }], autofilter: `A3:Z${main.length}` },
    { name: 'Theo du an', aoa: bySite, cols: [12, 10, 11, 9, ...WORK_ORDER.map(() => 16), 8] },
    { name: 'Theo viec', aoa: byWork, cols: [44, 10, 11, 10, 20] },
    { name: 'Huong dan', aoa: guide, cols: [120] },
  ], `phan-viec-vat-tu-${t}`);
  toast(`Đã xuất ${rows.length} việc cần làm`, 'ok');
}

/* ---------- Sắp xếp ---------- */
const PR_SORTS = [['created', 'Ngày tạo'], ['need', 'Ngày cần'], ['eta', 'Ngày về dự kiến'], ['updated', 'Cập nhật gần nhất'], ['pr', 'Số PR'], ['site', 'Công trường'],
  ['req', 'Người đặt'], ['status', 'Trạng thái'], ['progress', 'Tiến độ nhận hàng']];
const ST_ORDER = Object.keys(PR_ST);
const natCmp = (a, b) => String(a).localeCompare(String(b), 'vi', { numeric: true, sensitivity: 'base' });
function prSortVal(p, k) {
  switch (k) {
    case 'created': return p.created_at || '';
    case 'need': return p.need_date || null;
    case 'eta': return p.eta_min || null;
    case 'updated': return p.updated_at || '';
    case 'pr': return p.pr_no || '';
    case 'site': return p.site_code || '';
    case 'req': return p.requester || '';
    case 'status': return ST_ORDER.indexOf(p.status);
    case 'progress': return p.total ? p.done / p.total : 0;
  }
  return '';
}
function sortPRs(list) {
  const k = S.filters.sort || 'created', dir = S.filters.dir || -1;
  return list.slice().sort((a, b) => {
    const x = prSortVal(a, k), y = prSortVal(b, k);
    if (x == null && y == null) return 0;
    if (x == null) return 1; if (y == null) return -1;   // ô trống luôn xuống cuối
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : natCmp(x, y);
    return (c * dir) || (b.created_at || '').localeCompare(a.created_at || '');
  });
}
function requesterOptions(sel) {
  const m = new Map(); for (const p of S.prs) { const k = prRequesterKey(p); if (k && !m.has(k)) m.set(k, prRequester(p)); }
  const opts = [...m].sort((a, b) => natCmp(a[1], b[1]));
  return `<option value="">Tất cả người đặt</option>${opts.map(([id, n]) => `<option value="${esc(id)}" ${sel === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}`;
}
function catFilterOptions(sel) {
  return `<option value="">Tất cả hạng mục</option>${(S.workCats || []).map(g => `<option value="${esc(g.code)}" ${sel === g.code ? 'selected' : ''}>${esc(g.code)} — ${esc(g.name)}</option>`).join('')}`;
}

VIEWS.track = {
  title: 'Theo dõi & nhận hàng',
  html() {
    const f = S.filters;
    const nf = ['site', 'status', 'from', 'to', 'cat', 'req', 'mine', 'late', 'buy', 'bot'].filter(k => f[k]).length;
    return `<div id="kpis"></div>
      <div class="tr-filters ${S.filtOpen ? 'open' : ''}">
      <div class="filters">
        <input data-filter="q" value="${esc(f.q)}" placeholder="🔍 Tìm số PR, tên PR, vật tư, người đặt, NCC, PO…">
        <button class="btn only-m" data-act="filt-toggle">${S.filtOpen ? '▴ Thu gọn bộ lọc' : `⚙ Bộ lọc & sắp xếp${nf ? ` (${nf})` : ''}`}</button>
        <select class="fm" data-filter="site">${siteOptions(f.site, 'Tất cả công trường')}</select>
        <select class="fm" data-filter="status"><option value="">Tất cả trạng thái</option>${Object.entries(PR_ST).map(([k, [l]]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <input class="fm" type="date" data-filter="from" value="${esc(f.from)}" title="Tạo từ ngày" aria-label="Tạo từ ngày">
        <input class="fm" type="date" data-filter="to" value="${esc(f.to)}" title="Đến ngày" aria-label="Đến ngày">
      </div>
      <div class="filters f2row fm">
        <select data-filter="cat" aria-label="Hạng mục thi công">${catFilterOptions(f.cat)}</select>
        <select data-filter="req" aria-label="Người đặt">${requesterOptions(f.req)}</select>
        <span class="small muted">Xếp theo</span>
        <select data-filter="sort" aria-label="Xếp theo">${PR_SORTS.map(([k, l]) => `<option value="${k}" ${f.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn sm" data-act="track-dir" title="Đổi chiều sắp xếp">${(f.dir || -1) < 0 ? '▼ Giảm dần' : '▲ Tăng dần'}</button>
      </div>
      <div class="filters fm">
        <div class="checks">
          <label><input type="checkbox" data-filter="mine" ${f.mine ? 'checked' : ''}> Đơn của tôi / công trường tôi</label>
          <label><input type="checkbox" data-filter="late" ${f.late ? 'checked' : ''}> Chỉ đơn trễ hạn</label>
          ${isStaff() ? `<label><input type="checkbox" data-filter="buy" ${f.buy ? 'checked' : ''}> Có dòng cần mua</label>` : ''}
          <label><input type="checkbox" data-filter="bot" ${f.bot ? 'checked' : ''}> Bot Meko AI duyệt thay</label>
          <span class="spacer"></span>
          <button class="btn sm" data-act="clear-filters">Bỏ lọc</button>
          <button class="btn sm" data-act="export-track">⬇ Xuất Excel</button>
          ${isStaff() ? '<button class="btn sm" data-act="isel-noeta" title="Tích chọn mọi vật tư còn mở chưa có ngày về trong danh sách đang lọc, rồi nhập ngày về 1 lượt ở thanh dưới">☑ Chọn vật tư chưa có ngày về</button>' : ''}
          ${isStaff() ? '<button class="btn sm" data-act="export-work" title="Danh sách việc còn mở của phòng vật tư theo bộ lọc đang xem, có cột Người phụ trách / Hạn xử lý để chia việc">⬇ Excel phân việc</button>' : ''}
        </div>
      </div>
      </div>
      <div id="outbox"></div>
      <div id="track-table"></div>
      <div id="isel-bar"></div>`;
  },
  after() { renderParts(); },
  refresh() { if ($('#kpis')) renderParts(); else hooks.render(); },
};

function renderParts() {
  const all = enrich(); const d30 = addDays(todayISO(), -30);
  const k = {
    pending: all.filter(p => p.status === 'cho_duyet').length,
    receive: all.filter(p => p.toReceive).length,
    issue: all.filter(p => p.status === 'co_van_de').length,
    late: all.filter(p => p.late).length,
    done: all.filter(p => p.status === 'da_ve' && vnDate(p.updated_at) >= d30).length,
  };
  const kp = (id, v, l, cls) => `<button class="kpi ${S.filters.kpi === id ? 'active' : ''}" data-act="kpi" data-kpi="${id}"><div class="v ${v && cls ? cls : ''}">${v}</div><div class="l">${l}</div></button>`;
  $('#kpis').innerHTML = `<div class="kpis">${kp('pending', k.pending, 'Chờ duyệt')}${kp('receive', k.receive, 'Đang giao — chờ nhận hàng')}${kp('issue', k.issue, 'Có vấn đề nhận hàng', 'late-text')}${kp('late', k.late, 'Trễ hạn', 'late-text')}${kp('done', k.done, 'Nhận đủ trong 30 ngày')}</div>`;

  $('#outbox').innerHTML = S.outbox.length ? `<section class="card mb"><h3>⏳ Đơn chờ gửi (${S.outbox.length})</h3>
      ${S.outbox.map(o => `<div class="toolbar ob-row"><span>${esc(o.label || '')} <span class="muted small">· lưu lúc ${esc(fmtDT(o.created_at))}</span></span>
        ${o.error ? `<span class="badge b-red" title="${esc(o.error)}">Lỗi: ${esc(o.error)}</span>` : ''}<span class="spacer"></span>
        <button class="btn sm" data-act="ob-edit" data-id="${o.id}">Mở lại để sửa</button><button class="btn sm danger" data-act="ob-del" data-id="${o.id}">Xoá</button></div>`).join('')}
      <p class="small muted">Tự gửi khi có mạng, hoặc bấm ⟳ Update.</p></section>` : '';

  const list = sortPRs(applyFilters(all)); const MAX = 300;
  if (!list.length) { $('#track-table').innerHTML = `<div class="card empty">${all.length ? 'Không có đơn nào khớp bộ lọc.' : 'Chưa có đơn hàng nào. Bấm ⟳ Update để tải dữ liệu.'}</div>`; return; }
  $('#track-table').innerHTML = `<div class="small muted mb-s">${list.length} phiếu${list.length > MAX ? ` (hiển thị ${MAX} phiếu mới nhất — hãy lọc thêm)` : ''} · bấm vào dòng để xem chi tiết, nhận hàng, ảnh</div>
    <div class="table-wrap"><table class="pr-table">
      <thead><tr><th></th>${sth('pr', 'Số PR / Tên PR')}${sth('created', 'Ngày tạo')}${sth('site', 'Công trường')}${sth('req', 'Người đặt')}${sth('need', 'Ngày cần')}${sth('progress', 'Tiến độ')}${sth('eta', 'Ngày về dự kiến')}${sth('status', 'Trạng thái')}</tr></thead>
      <tbody>${list.slice(0, MAX).map(prRowHTML).join('')}</tbody></table></div>`;
  loadVisibleImages();
  renderISelBar();
}

/* ---------- Tích chọn nhiều vật tư → nhập ngày về / NCC / PO / trạng thái 1 lượt (phòng vật tư) ---------- */
const iselOK = i => isStaff() && i && i.pr && procOpen(i.pr) && i.status !== 'huy'
  && (i.batches.length ? i.batches.some(b => OPEN_ST.includes(b.status)) : OPEN_ST.includes(i.status || 'cho_xu_ly'));
function iselItems() {
  const out = [];
  for (const id of [...S.itemSel]) { const i = S._items && S._items.get(id); if (iselOK(i)) out.push(i); else S.itemSel.delete(id); }
  return out;
}
function renderISelBar() {
  const el = $('#isel-bar'); if (!el) return;
  const its = isStaff() ? iselItems() : [];
  if (!its.length) { el.innerHTML = ''; return; }
  const prs = new Set(its.map(i => i.pr.id));
  const keep = id => { const x = $('#is-' + id); return x ? x.value : ''; };
  const v = { eta: keep('eta'), supplier: keep('sup'), po: keep('po'), status: keep('st') };
  el.innerHTML = `<div class="isel-bar"><b>Đã chọn ${its.length} vật tư · ${prs.size} PR</b>
      <label class="small">Ngày về <input type="date" id="is-eta" value="${esc(v.eta)}"></label>
      <input id="is-sup" placeholder="Nhà cung cấp" value="${esc(v.supplier)}" class="w140">
      <input id="is-po" placeholder="Số PO" value="${esc(v.po)}" class="w100">
      <select id="is-st" aria-label="Trạng thái"><option value="">Trạng thái: giữ nguyên</option>${OPEN_ST.map(k => `<option value="${k}" ${v.status === k ? 'selected' : ''}>${IT_ST[k][0]}</option>`).join('')}</select>
      <button class="btn sm primary" data-act="isel-apply">Áp dụng cho ${its.length} vật tư</button>
      <button class="btn sm ghost" data-act="isel-clear">Bỏ chọn</button></div>`;
}
async function iselApply() {
  const its = iselItems(); if (!its.length) return;
  const f = { eta: $('#is-eta').value, supplier: $('#is-sup').value.trim(), po: $('#is-po').value.trim(), status: $('#is-st').value };
  if (!f.eta && !f.supplier && !f.po && !f.status) return toast('Nhập ít nhất ngày về, NCC, PO hoặc trạng thái', 'err');
  const n = its.length;
  const ok = await runAction(async () => {
    for (const i of its.slice().sort((a, b) => a.pr.pr_no.localeCompare(b.pr.pr_no) || a.line_no - b.line_no)) await ctx.B.updateItems(i.pr.pr_no, i.line_no, f);
  }, `Đã cập nhật ${n} vật tư`, () => { for (const i of its) S.batchEdits.delete(i.id); S.itemSel.clear(); });
  if (ok) renderISelBar();
}
const sth = (k, t) => `<th class="sortable" data-act="track-sort" data-k="${k}" title="Bấm để sắp xếp">${t}${S.filters.sort === k ? ((S.filters.dir || -1) < 0 ? ' ▼' : ' ▲') : ''}</th>`;
function prRowHTML(p) {
  const open = S.expanded.has(p.id);
  const pct = p.total ? Math.round(p.done / p.total * 100) : 0;
  const eta = p.eta_min ? (p.eta_min === p.eta_max ? fmtD(p.eta_min) : `${fmtD(p.eta_min)} → ${fmtD(p.eta_max)}`) : (p.status === 'da_ve' ? '—' : '<span class="muted">chưa có</span>');
  const flags = [p.allocCodes.length ? `<span class="badge b-violet" title="PR của xưởng, chia cho các dự án">🏭 Cho ${esc(p.allocCodes.join(', '))}</span>` : '', p.toReceive && canConfirm(p) ? `<span class="badge b-teal">${p.toReceive} đợt chờ nhận</span>` : '', p.buy && isStaff() ? `<span class="badge b-amber">🛒 ${p.buy} dòng cần mua</span>` : '', isStaff() && p.its.some(i => S.itemSel.has(i.id)) ? `<span class="badge b-blue">☑ ${p.its.filter(i => S.itemSel.has(i.id)).length} dòng đã chọn</span>` : ''].join(' ');
  return `<tr class="pr-row ${open ? 'open' : ''} ${p.late ? 'late' : ''}" data-act="toggle" data-id="${p.id}">
      <td><span class="caret">▶</span></td>
      <td><div class="mono nowrap"><b>${esc(p.pr_no)}</b>${p.atts.length ? ` <span class="muted small" title="Có ảnh">📷${p.atts.length}</span>` : ''}</div>${p.title && p.title !== p.pr_no ? `<div class="pr-title" title="${esc(p.title)}">${esc(p.title)}</div>` : ''}${flags ? `<div>${flags}</div>` : ''}</td>
      <td class="nowrap">${esc(fmtD(p.created_date))}</td>
      <td class="nowrap" title="${esc(p.site_name)}">${esc(p.site_code)}</td>
      <td>${esc(p.requester)}${p.entered_by ? `<div class="small muted" title="Người nhập liệu">✍ ${esc(p.entered_by)}</div>` : ''}</td>
      <td class="nowrap ${p.late && p.need_date < todayISO() ? 'late-text' : ''}">${esc(fmtD(p.need_date))}</td>
      <td class="nowrap"><div class="small">${p.done}/${p.total} dòng nhận đủ${p.issues ? ` · <span class="late-text">${p.issues} có vấn đề</span>` : ''}</div><div class="progress"><i style="width:${pct}%"></i></div></td>
      <td class="nowrap ${p.late ? 'late-text' : ''}">${eta}${p.late ? ' ⚠' : ''}</td>
      <td>${badge(PR_ST, p.status)}</td>
    </tr>${open ? `<tr class="detail"><td colspan="9">${prDetailHTML(p)}</td></tr>` : ''}`;
}

/* ---------- Đợt giao (bản sửa tạm của phòng vật tư) ---------- */
function batchesFor(it) {
  if (S.batchEdits.has(it.id)) return S.batchEdits.get(it.id);
  return it.batches;
}
function editBatches(itemId) {
  if (!S.batchEdits.has(itemId)) {
    const it = S._items.get(itemId);
    const src = it.batches.length ? it.batches : [{ id: null, qty: it.qty, source: 'mua', status: 'cho_xu_ly' }];
    S.batchEdits.set(itemId, src.map(b => ({ ...b, qty: String(b.qty ?? ''), supplier: b.supplier || '', po_no: b.po_no || '', eta: b.eta || '' })));
  }
  return S.batchEdits.get(itemId);
}
const sumOf = bs => round6(bs.filter(b => b.status !== 'huy').reduce((s, b) => s + (parseNum(b.qty) || 0), 0));
function sumHTML(it) {
  const bs = batchesFor(it); if (!bs.length) return '';
  const sum = sumOf(bs), okk = sum === round6(Number(it.qty));
  return bs.length > 1 || !okk ? `<div class="small ${okk ? 'muted' : 'late-text'}">Tổng các đợt: ${fmtN(sum)}/${fmtN(it.qty)}${okk ? '' : ' ⚠'}</div>` : '';
}

// Đề xuất mua chứa đợt này (nếu có)
function ppOf(b) {
  if (!b || !b.id) return null;
  const dd = D(); const lid = dd.link.get(b.id); const ln = lid && dd.line.get(lid);
  return (ln && dd.prop.get(ln.proposal_id)) || null;
}
function sourceLabel(b, it) {
  const dd = D();
  if (b.source === 'kho') {
    if (b.asset_id) { const a = dd.assetById.get(b.asset_id); return `🏬 Kho tổng · <span class="mono">${esc(a ? a.asset_code : '?')}</span>${a && a.serial ? ` (${esc(a.serial)})` : ''}`; }
    const s = dd.stockById.get(b.stock_id);
    return `🏬 Kho tổng${s ? ` · ${esc(COND[s.condition][0])}${s.location_detail ? ' · ' + esc(s.location_detail) : ''}` : ''}`;
  }
  const lid = dd.link.get(b.id); const ln = lid && dd.line.get(lid); const pp = ln && dd.prop.get(ln.proposal_id);
  return `🛒 Mua mới${pp ? ` · <button class="linkbtn" data-act="goto-pp" data-id="${pp.id}">${esc(pp.pp_no)}</button> ${badge(PP_ST, pp.status)}` : (OPEN_ST.includes(b.status) ? ' · <span class="warn-text">chưa đề xuất</span>' : '')}`;
}
function sourceEditor(b, it, k) {
  const dd = D();
  let sel = '';
  if (b.source === 'kho') {
    if (it.kind === 'tung_cai') {
      const opts = S.assets.filter(a => a.material_id === it.material_id && !a.site_id && a.active !== false && (!assetBusy(a.id, b.id) || a.id === b.asset_id));
      sel = `<select data-b="asset_id"><option value="">— Chọn tài sản —</option>${opts.map(a => `<option value="${a.id}" ${a.id === b.asset_id ? 'selected' : ''}>${esc(a.asset_code)}${a.serial ? ' · ' + esc(a.serial) : ''} · ${esc(COND[a.condition][0])}</option>`).join('')}</select>`;
    } else {
      const opts = S.stock.filter(s => s.material_id === it.material_id && !s.site_id);
      sel = `<select data-b="stock_id"><option value="">— Chọn dòng tồn —</option>${opts.map(s => `<option value="${s.id}" ${s.id === b.stock_id ? 'selected' : ''}>${esc(COND[s.condition][0])} · trống ${fmtN(stockFree(s.id, b.id))} ${esc(it.unit)}${s.location_detail ? ' · ' + esc(s.location_detail) : ''}</option>`).join('')}</select>`;
    }
  }
  const lid = b.id && dd.link.get(b.id); const ln = lid && dd.line.get(lid); const pp = ln && dd.prop.get(ln.proposal_id);
  return `<select data-b="source"><option value="kho" ${b.source === 'kho' ? 'selected' : ''}>🏬 Kho tổng</option><option value="mua" ${b.source !== 'kho' ? 'selected' : ''}>🛒 Mua mới</option></select>${sel}
    ${pp ? `<div class="small"><button class="linkbtn" data-act="goto-pp" data-id="${pp.id}">${esc(pp.pp_no)}</button> ${badge(PP_ST, pp.status)}</div>` : ''}`;
}
function receiptHTML(b, it) {
  if (!b.confirmed_at && !b.resolution) return '';
  const parts = [];
  if (b.confirmed_at) {
    const iss = (b.receipt_issues || []).map(x => ISSUES[x] || x);
    parts.push(`${iss.length ? '⚠' : '✔'} Nhận <b>${fmtN(b.qty_actual)}</b>/${fmtN(b.resolution === 'giao_bu' ? b.qty_actual : b.qty)} ${esc(it.unit)} ngày ${esc(fmtD(b.received_date))} · ${esc(profName(b.confirmed_by))}
      ${iss.length ? ` — <span class="late-text">${esc(iss.join(', '))}</span>` : ''}${b.receipt_note ? `: “${esc(b.receipt_note)}”` : ''}${b.serials ? ` · Biển số/seri: ${esc(b.serials)}` : ''}`);
  }
  if (b.resolution) parts.push(`↳ Phòng vật tư xử lý: <b>${esc(RESOLUTION[b.resolution])}</b> — “${esc(b.resolution_note || '')}” · ${esc(profName(b.resolved_by))} ${esc(fmtDT(b.resolved_at))}`);
  return `<div class="receipt ${b.status === 'co_van_de' ? 'issue' : ''}">${parts.join('<br>')}</div>`;
}

function prDetailHTML(p) {
  const staff = isStaff(), mgr = isMgr();
  // PR chờ duyệt mà phòng vật tư đã bấm "Xử lý trước khi duyệt" → mở khoá chia đợt / đặt hàng như PR đã duyệt
  const early = p.status === 'cho_duyet' && !!p.early_at;
  const editable = staff && (['da_duyet', 'da_dat', 'dang_giao', 'co_van_de', 'da_ve'].includes(p.status) || early);
  const owner = isPrOwner(p);
  const started = p.its.some(i => i.batches.some(b => ['da_dat', 'dang_giao', 'da_ve', 'co_van_de'].includes(b.status)));
  const inProposal = p.its.some(i => i.batches.some(b => D().link.has(b.id)));
  const canDelete = (owner || staff || isMgr()) && p.status !== 'da_ve' && !started && !inProposal;
  const block = p.status === 'cho_duyet' ? approveBlock(p) : null;
  const canCancel = (owner && ['cho_duyet', 'thu_hoi', 'tu_choi'].includes(p.status)) || (S.profile.role === 'manager' && ['cho_duyet', 'thu_hoi', 'tu_choi', 'da_duyet', 'da_dat'].includes(p.status))
    || (S.profile.role === 'admin' && !['da_ve', 'huy'].includes(p.status));
  const canRecall = (owner || mgr) && ['cho_duyet', 'tu_choi', 'da_duyet', 'da_dat'].includes(p.status)
    && !p.its.some(i => i.batches.some(b => ['dang_giao', 'da_ve', 'co_van_de'].includes(b.status)));
  const canAddImg = isPrOwner(p) || staff || mgr || (S.profile.site_id && S.profile.site_id === p.site_id);
  const conf = canConfirm(p) && !['cho_duyet', 'tu_choi', 'huy'].includes(p.status);
  const bOpts = sel => OPEN_ST.map(k => `<option value="${k}" ${k === sel ? 'selected' : ''}>${IT_ST[k][0]}</option>`).join('');
  const lineOfItem = new Map(p.its.map(i => [i.id, i.line_no]));
  const delNo = new Map(p.its.flatMap(i => i.batches.map(b => [b.id, `${i.line_no}.${b.batch_no}`])));
  const cols = editable ? 10 : 9;

  const rows = p.its.map(it => {
    const bs = batchesFor(it); const dirty = S.batchEdits.has(it.id);
    const buy = it.estimate > 0 ? `<span class="badge b-amber" title="Ước tính theo tồn kho hiện tại">🛒 Dự kiến cần mua ${fmtN(it.estimate)}</span>`
      : it.buyOpen > 0 ? `<span class="badge b-amber">🛒 Cần mua ${fmtN(it.buyOpen)} — chưa đề xuất</span>`
      : it.props.map(pp => `<button class="linkbtn small" data-act="goto-pp" data-id="${pp.id}">🛒 ${esc(pp.pp_no)}</button> ${badge(PP_ST, pp.status)}`).join(' ');
    const itemRow = `<tr class="item-row">
      <td class="nowrap">${iselOK(it) ? `<input type="checkbox" data-isel="${it.id}" ${S.itemSel.has(it.id) ? 'checked' : ''} aria-label="Chọn dòng ${it.line_no}" title="Tích để nhập ngày về / NCC / PO nhiều dòng một lượt"> ` : ''}${it.line_no}</td>
      <td><span class="mono">${esc(it.code)}</span> ${esc(it.name)}<div class="small muted">${esc(it.spec)}${it.note ? ' · ' + linkify(it.note) : ''}</div>${it.alloc && it.alloc.length ? `<div class="small alloc-line">🏭 ${esc(allocText(it.alloc, it.qty))}</div>` : ''}</td>
      <td class="nowrap"><b>${fmtN(it.qty)}</b> ${esc(it.unit)}${Number(it.qty_received) > 0 && it.status !== 'da_ve' ? `<div class="small muted">đã nhận ${fmtN(it.qty_received)}</div>` : ''}<div id="sum-${it.id}">${sumHTML(it)}</div></td>
      <td class="small">${buy || (it.batches.length ? '' : `<span class="muted">Kho tổng trống ${fmtN(khoFree(it.material_id))}</span>`)}</td>
      <td class="small">${esc(it.supplier || '')}</td><td class="mono small">${esc(it.po_no || '')}</td>
      <td class="nowrap ${it.late ? 'late-text' : ''}">${esc(fmtD(it.eta)) || '<span class="muted">—</span>'}${it.late ? ' ⚠' : ''}</td>
      <td class="nowrap">${esc(fmtD(it.received_date))}</td>
      <td>${badge(IT_ST, it.status)}${bs.length > 1 ? `<div class="small muted">${bs.length} đợt</div>` : ''}</td>
      ${editable ? `<td class="nowrap">${it.status !== 'huy' ? `<button class="btn sm" data-act="split" data-item="${it.id}">＋ Chia đợt</button>
        <button class="btn sm ${dirty ? 'primary' : ''}" id="save-${it.id}" data-act="save-batches" data-item="${it.id}">${dirty ? 'Lưu*' : 'Lưu'}</button>` : ''}</td>` : ''}
    </tr>`;
    return itemRow + bs.map((b, k) => {
      const open = OPEN_ST.includes(b.status) || !b.status;
      const confirmBtn = conf && b.id && open && !S.batchEdits.has(it.id) ? `<button class="btn sm ok" data-act="receive" data-id="${b.id}">✔ Nhận hàng</button>` : '';
      const resolveBtn = staff && b.status === 'co_van_de' ? `<button class="btn sm danger" data-act="resolve" data-id="${b.id}">Xử lý</button>` : '';
      const main = editable && open ? `<tr class="batch" data-item="${it.id}" data-idx="${k}">
          <td></td><td class="bl">↳ Đợt ${k + 1}</td>
          <td class="nowrap"><input data-b="qty" value="${esc(b.qty)}" inputmode="decimal" class="right w80"> ${esc(it.unit)}</td>
          <td class="src">${sourceEditor(b, it, k)}</td>
          ${(() => { const pp = b.source === 'mua' ? ppOf(b) : null;
            return pp ? `<td class="small">${esc(b.supplier || '') || '<span class="muted">—</span>'}</td><td class="mono small">${esc(b.po_no || '')}</td>
              <td class="small nowrap">${esc(fmtD(b.eta)) || '<span class="muted">chưa có</span>'}<div><button class="linkbtn small" data-act="goto-pp" data-id="${pp.id}" title="NCC, PO, ngày về của đợt này nhập ở đề xuất mua — tự cập nhật về PR">✏ sửa ở ${esc(pp.pp_no)}</button></div></td>`
            : b.source === 'kho'
            ? `<td class="small muted" title="Hàng lấy từ kho tổng — không có NCC / PO">—</td><td class="small muted">—</td>
              <td><input type="date" data-b="eta" value="${esc(b.eta || '')}" title="Ngày giao dự kiến (không bắt buộc)"></td>`
            : `<td><input data-b="supplier" value="${esc(b.supplier || '')}" placeholder="NCC" class="w120"></td>
              <td><input data-b="po_no" value="${esc(b.po_no || '')}" placeholder="PO" class="w90"></td>
              <td><input type="date" data-b="eta" value="${esc(b.eta || '')}"></td>`; })()}
          <td class="small muted">chờ người nhận xác nhận</td>
          <td><select data-b="status">${bOpts(b.status || 'cho_xu_ly')}</select></td>
          <td class="nowrap">${confirmBtn}${bs.filter(x => OPEN_ST.includes(x.status) || !x.status).length > 1 ? `<button class="btn sm ghost danger" data-act="del-batch" data-item="${it.id}" data-idx="${k}" title="Gộp đợt này vào đợt khác">✕</button>` : ''}</td>
        </tr>`
        : `<tr class="batch ${b.status === 'huy' ? 'cancelled' : ''}">
          <td></td><td class="bl">↳ Đợt ${k + 1}${b.note ? `<div class="small muted">${esc(b.note)}</div>` : ''}</td><td class="nowrap">${fmtN(b.qty)} ${esc(it.unit)}</td>
          <td class="small">${sourceLabel(b, it)}</td><td class="small">${esc(b.supplier || '')}</td><td class="mono small">${esc(b.po_no || '')}</td>
          <td class="nowrap ${OPEN_ST.includes(b.status) && b.eta && b.eta < todayISO() ? 'late-text' : ''}">${esc(fmtD(b.eta)) || '<span class="muted">—</span>'}</td>
          <td class="nowrap">${esc(fmtD(b.received_date))}</td><td>${badge(IT_ST, b.status)}</td>
          ${editable ? `<td class="nowrap">${resolveBtn}</td>` : `<td class="nowrap">${confirmBtn}${resolveBtn}</td>`}
        </tr>`;
      const rc = receiptHTML(b, it);
      return main + (rc ? `<tr class="batch receipt-row"><td></td><td colspan="${cols - 1}">${rc}</td></tr>` : '');
    }).join('');
  }).join('');

  return `<div class="toolbar mb">
      <div><b class="mono">${esc(p.pr_no)}</b>${p.title && p.title !== p.pr_no ? ` — <b>${esc(p.title)}</b>` : ''}<div class="small muted">${p.delivery_place ? `📍 Nơi nhận: ${esc(p.delivery_place)}${p.receiver_name ? ` — ${esc(p.receiver_name)}${p.receiver_phone ? ' ' + esc(p.receiver_phone) : ''}` : ''} · ` : ''}${p.note ? `📝 ${linkify(p.note)} · ` : ''}👤 Người đặt hàng: ${esc(p.requester)}${p.entered_by ? ` (lập hộ, người nhập liệu: ${esc(p.entered_by)})` : ''} · Nguồn: ${p.source === 'bot' ? 'Bot Telegram' : 'Web app'}
        ${p.under_500 ? ' · <span class="badge b-green" title="Người lập PR tick: giá trị tạm tính dưới 500 USD — trưởng phòng được duyệt">≤ 500 USD</span>' : ''}
        ${early ? ` · <span class="badge b-amber" title="Phòng vật tư đã bắt đầu đặt hàng khi PR chưa duyệt">🛒 Xử lý trước duyệt — ${esc(profName(p.early_by))} ${esc(fmtDT(p.early_at))}</span>` : ''}
        ${p.approved_by && p.approved_via === 'auto' ? ` · <span class="badge b-blue" title="Người lập PR có quyền duyệt PR này nên PR được duyệt ngay khi gửi">⚡ Tự duyệt</span> bởi ${esc(profName(p.approved_by))} lúc ${esc(fmtDT(p.approved_at))}`
        : p.approved_by ? (p.approved_via === 'bot'
          ? ` · <span class="badge b-blue" title="Người duyệt gõ Approve trong nhóm nội bộ, bot Meko AI duyệt trên web thay">🤖 Bot Meko AI ${p.status === 'tu_choi' ? 'từ chối' : 'duyệt'} thay ${esc(profName(p.approved_by))}</span> lúc ${esc(fmtDT(p.approved_at))}`
          : ` · ${p.status === 'tu_choi' ? 'Từ chối' : 'Duyệt'} bởi ${esc(profName(p.approved_by))} lúc ${esc(fmtDT(p.approved_at))}`) : ''}
        ${p.reject_reason ? ` · <span class="late-text">Lý do: ${esc(p.reject_reason)}</span>` : ''}</div></div>
      <span class="spacer"></span>
      ${canApprove(p) ? `<button class="btn sm ok" data-act="approve" data-pr="${esc(p.pr_no)}" title="Duyệt và tự lập kế hoạch giao: lấy kho tổng trước, phần thiếu → cần mua">✅ Duyệt</button><button class="btn sm danger" data-act="reject" data-pr="${esc(p.pr_no)}">❌ Từ chối</button>` : ''}
      ${p.status === 'cho_duyet' && block && approvalLevel() !== 'none' ? `<span class="small muted" title="${esc(block)}">🔒 Cần PM dự án / ban giám đốc duyệt</span>` : ''}
      ${staff && p.status === 'cho_duyet' && !early ? `<button class="btn sm" data-act="start-early" data-pr="${esc(p.pr_no)}" title="Mua / xuất kho ngay khi PR chưa được duyệt">🛒 Xử lý trước khi duyệt</button>` : ''}
      ${editable && p.status !== 'da_ve' ? `<button class="btn sm" data-act="bulk" data-pr="${esc(p.pr_no)}">Cập nhật nhanh cả phiếu…</button>` : ''}
      ${canRecall ? `<button class="btn sm" data-act="recall" data-pr="${esc(p.pr_no)}" data-id="${p.id}" title="Thu hồi để sửa khi đặt nhầm">↩ Thu hồi & sửa</button>` : ''}
      ${p.status === 'thu_hoi' && (owner || mgr) ? `<button class="btn sm primary" data-act="load-pr-edit" data-id="${p.id}">✏ Tiếp tục sửa</button>` : ''}
      <button class="btn sm" data-act="pr-pdf" data-id="${p.id}" title="Xuất phiếu đề nghị PDF để ký">⬇ Xuất PDF</button>
      ${canAddImg ? `<button class="btn sm" data-act="pr-add-img" data-pr="${esc(p.pr_no)}">📷 Thêm ảnh</button>` : ''}
      ${canCancel ? `<button class="btn sm danger" data-act="cancel" data-pr="${esc(p.pr_no)}">Huỷ phiếu</button>` : ''}
      ${canDelete ? `<button class="btn sm danger" data-act="delete-pr" data-pr="${esc(p.pr_no)}" title="Xoá hẳn PR chưa đặt hàng (không khôi phục được)">🗑 Xoá PR</button>` : ''}
    </div>
    ${p.atts.length ? `<div class="thumbs mb">${p.atts.map(a => `<figure class="thumb">${imgTag(a.path, a.file_name || '')}
        <figcaption>${a.delivery_id ? 'Nhận hàng ' + (delNo.get(a.delivery_id) || '') : a.item_id ? 'Dòng ' + (lineOfItem.get(a.item_id) || '?') : 'Ảnh chung'} · ${esc(profName(a.uploaded_by))}</figcaption></figure>`).join('')}</div>` : ''}
    ${early && staff ? '<p class="small mb-s late-text">⚠ PR <b>chưa được duyệt</b> — phòng vật tư đang xử lý trước. Nếu PR bị từ chối, các đợt chưa nhận tự chuyển Huỷ (hàng đã mua cần xử lý riêng).</p>' : ''}
    ${editable ? '<p class="small muted mb-s">Phòng vật tư: chọn nguồn (kho tổng / mua mới) rồi bấm <b>Lưu</b>. Hàng <b>mua mới</b>: không cần nhập ngày về ở đây — gom sang <b>Đề xuất mua</b> và nhập NCC / ngày về / PO một lần ở đó, PR tự cập nhật. Chuyển <b>Đang giao</b> khi đã xuất hàng (nút <b>Cập nhật nhanh cả phiếu…</b> đổi cả phiếu một lần) — người đặt sẽ bấm <b>Nhận hàng</b>.</p>' : ''}
    ${conf && !editable ? '<p class="small muted mb-s">Khi hàng tới công trường, bấm <b>✔ Nhận hàng</b> ở từng đợt: nhập số lượng thực nhận, đánh dấu nếu thiếu / sai chủng loại / kém chất lượng và chụp ảnh.</p>' : ''}
    <div class="table-wrap"><table class="items">
      <thead><tr><th class="nowrap">${editable && p.its.some(iselOK) ? `<input type="checkbox" data-iselpr="${p.id}" ${p.its.filter(iselOK).every(i => S.itemSel.has(i.id)) ? 'checked' : ''} aria-label="Chọn mọi dòng của phiếu" title="Chọn mọi dòng còn mở của phiếu"> ` : ''}#</th><th>Vật tư / đợt giao</th><th>Số lượng</th><th>Nguồn hàng</th><th>NCC</th><th>Số PO</th><th>Ngày về dự kiến</th><th>Ngày nhận</th><th>Trạng thái</th>${editable ? '<th></th>' : '<th></th>'}</tr></thead>
      <tbody>${rows}</tbody></table></div>`;
}

/* ---------- Thao tác ---------- */
function saveBatches(itemId) {
  const it = S._items.get(itemId); if (!it) return;
  const bs = batchesFor(it);
  const rows = bs.map(b => CLOSED.includes(b.status) ? { id: b.id } : {
    id: b.id || null, qty: parseNum(b.qty), source: b.source || 'mua', stock_id: b.source === 'kho' ? b.stock_id || null : null,
    asset_id: b.source === 'kho' ? b.asset_id || null : null, supplier: b.supplier || null, po_no: b.po_no || null, eta: b.eta || null, status: b.status || 'cho_xu_ly' });
  for (const r of rows) if ('qty' in r && !(r.qty > 0)) return toast('Số lượng mỗi đợt phải lớn hơn 0', 'err');
  const sum = sumOf(bs);
  if (sum !== round6(Number(it.qty))) return toast(`Tổng các đợt (${fmtN(sum)}) phải bằng số lượng đặt (${fmtN(it.qty)} ${it.unit})`, 'err');
  return runAction(() => ctx.B.saveDeliveries(itemId, rows), `Đã lưu dòng ${it.line_no} — ${it.pr.pr_no}`, () => S.batchEdits.delete(itemId));
}

INPUTS.push(e => {
  const t = e.target;
  if (t.dataset.b) {
    const tr = t.closest('tr[data-item][data-idx]'); if (!tr) return true;
    const id = tr.dataset.item, idx = +tr.dataset.idx; const bs = editBatches(id); const b = bs[idx]; if (!b) return true;
    b[t.dataset.b] = t.value;
    if (t.dataset.b === 'source' || t.dataset.b === 'stock_id' || t.dataset.b === 'asset_id') {
      if (t.dataset.b === 'source' && t.value === 'kho') {
        const it = S._items.get(id);
        if (it.kind === 'tung_cai') { b.qty = '1'; const a = S.assets.find(a => a.material_id === it.material_id && !a.site_id && a.active !== false && !assetBusy(a.id, b.id)); b.asset_id = a ? a.id : ''; }
        else { const s = S.stock.filter(s => s.material_id === it.material_id && !s.site_id).sort((x, y) => stockFree(y.id, b.id) - stockFree(x.id, b.id))[0]; b.stock_id = s ? s.id : ''; }
      }
      renderParts(); return true;
    }
    const it = S._items.get(id); const el = $('#sum-' + CSS.escape(id)); if (it && el) el.innerHTML = sumHTML(it);
    const sv = $('#save-' + CSS.escape(id)); if (sv) { sv.classList.add('primary'); sv.textContent = 'Lưu*'; }
    return true;
  }
  if (t.dataset.isel) { t.checked ? S.itemSel.add(t.dataset.isel) : S.itemSel.delete(t.dataset.isel); renderParts(); return true; }
  if (t.dataset.iselpr) { const p = enrich().find(x => x.id === t.dataset.iselpr); if (p) for (const i of p.its.filter(iselOK)) t.checked ? S.itemSel.add(i.id) : S.itemSel.delete(i.id); renderParts(); return true; }
  if (t.closest && t.closest('#isel-bar')) return true;
  if (t.dataset.filter) { S.filters[t.dataset.filter] = t.type === 'checkbox' ? t.checked : t.value; onFilter(); return true; }
  return false;
});
const onFilter = debounce(() => renderParts(), 200);

export async function receiveDialog(id) {
  const d = S.deliveries.find(x => x.id === id); if (!d) return;
  const it = S._items.get(d.item_id); const pr = it.pr;
  const needSerial = it.kind === 'tung_cai' && d.source === 'mua';
  let photos = [];
  const { action, data } = await modal({
    title: `Nhận hàng — ${pr.pr_no} · dòng ${it.line_no} · đợt ${d.batch_no}`,
    body: `<p><b>${esc(it.code)} ${esc(it.name)}</b> ${esc(it.spec)}<br><span class="small muted">Số lượng đợt này: <b>${fmtN(d.qty)} ${esc(it.unit)}</b> · ${sourceLabel(d, it)}</span></p>
      <div class="form">
        <label class="f"><span class="req">Số lượng thực nhận (${esc(it.unit)})</span><input id="rc-qty" inputmode="decimal" value="${numInput(d.qty)}"></label>
        <label class="f"><span class="req">Ngày nhận</span><input id="rc-date" type="date" max="${todayISO()}" value="${todayISO()}"></label>
        ${needSerial ? `<label class="f full">Biển số / số seri (mỗi chiếc cách nhau dấu phẩy)<input id="rc-serial" placeholder="vd: 51C-123.45, 51C-678.90"></label>` : ''}
      </div>
      <fieldset class="issues"><legend>Kiểm tra số lượng & chất lượng</legend>
        <label><input type="radio" name="rc-ok" value="ok" checked> ✔ Đủ số lượng, đúng chủng loại, đạt chất lượng</label>
        <label><input type="radio" name="rc-ok" value="issue"> ⚠ Có vấn đề:</label>
        <div class="issue-list">${Object.entries(ISSUES).map(([k, l]) => `<label><input type="checkbox" name="rc-issue" value="${k}"> ${l}</label>`).join('')}</div>
      </fieldset>
      <label class="f full mt"><span id="rc-note-lbl">Ghi chú</span><textarea id="rc-note" rows="3" placeholder="vd: Giao nhầm dây CV 4.0 thay vì CV 2.5 / Thiếu 2 cuộn / Thép bị gỉ nhiều…"></textarea></label>
      <div class="toolbar mt"><button class="btn sm" id="rc-photo" type="button">📷 Chụp / chọn ảnh hàng nhận</button><span class="small muted" id="rc-photo-n"></span></div>
      <div class="thumbs" id="rc-thumbs"></div>`,
    actions: [{ label: 'Huỷ', value: null }, { label: 'Xác nhận nhận hàng', value: 'ok', primary: true, validate: v => {
      const q = parseNum(v.qty);
      if (q == null || Number.isNaN(q) || q < 0) return 'Số lượng thực nhận không hợp lệ';
      if (v.date > todayISO()) return 'Ngày nhận không được sau hôm nay';
      if (v.mode === 'issue' && !v.issues.length && q === Number(d.qty)) return 'Chọn loại vấn đề';
      if ((v.issues.length || q !== Number(d.qty)) && !v.note.trim()) return 'Ghi chú vấn đề về số lượng / chất lượng';
      return null;
    } }],
    read: ov => ({ qty: $('#rc-qty', ov).value, date: $('#rc-date', ov).value, serials: needSerial ? $('#rc-serial', ov).value : null,
                   mode: ($('input[name=rc-ok]:checked', ov) || {}).value, note: $('#rc-note', ov).value,
                   issues: $('input[name=rc-ok]:checked', ov).value === 'issue' ? $$('input[name=rc-issue]:checked', ov).map(x => x.value) : [] }),
    onOpen: ov => {
      const qtyEl = $('#rc-qty', ov);
      const sync = () => {
        const q = parseNum(qtyEl.value); const short = q != null && q < Number(d.qty), over = q != null && q > Number(d.qty);
        if (short || over) { $('input[name=rc-ok][value=issue]', ov).checked = true; }
        $('input[name=rc-issue][value=thieu]', ov).checked = short || ($('input[name=rc-issue][value=thieu]', ov).checked && !over && q !== Number(d.qty));
        $('input[name=rc-issue][value=thua]', ov).checked = over;
        const issue = $('input[name=rc-ok]:checked', ov).value === 'issue';
        $('.issue-list', ov).classList.toggle('disabled', !issue);
        $('#rc-note-lbl', ov).className = issue ? 'req' : '';
      };
      qtyEl.addEventListener('input', sync);
      ov.addEventListener('change', e => { if (e.target.name === 'rc-issue' && e.target.checked) $('input[name=rc-ok][value=issue]', ov).checked = true; if (e.target.name === 'rc-ok' && e.target.value === 'ok') { $$('input[name=rc-issue]', ov).forEach(x => x.checked = false); qtyEl.value = numInput(d.qty); } sync(); });
      $('#rc-photo', ov).addEventListener('click', async () => {
        const imgs = await filesToImages(await pickFiles(true, true), {});
        photos = photos.concat(imgs).slice(0, 10);
        $('#rc-thumbs', ov).innerHTML = photos.map(im => `<figure class="thumb"><img src="${URL.createObjectURL(im.blob)}" alt=""></figure>`).join('');
        $('#rc-photo-n', ov).textContent = photos.length ? `${photos.length} ảnh` : '';
      });
      sync();
    },
  });
  if (action !== 'ok') return;
  const ok = await runAction(() => ctx.B.confirmReceipt(id, { qty: parseNum(data.qty), issues: data.issues, note: data.note, date: data.date, serials: data.serials }),
    data.issues.length || parseNum(data.qty) !== Number(d.qty) ? 'Đã ghi nhận — phòng vật tư sẽ xử lý vấn đề' : 'Đã xác nhận nhận hàng');
  if (ok && photos.length) {
    try { const files = await uploadImages(photos, () => ({ delivery_id: id })); await ctx.B.addAttachments(pr.pr_no, files); await hooks.pull(); hooks.refresh(); toast(`Đã đính kèm ${files.length} ảnh`, 'ok'); }
    catch (e) { toast('Đã xác nhận nhưng chưa tải được ảnh: ' + e.message, 'err'); }
  }
}

async function resolveDialog(id) {
  const d = S.deliveries.find(x => x.id === id); if (!d) return;
  const it = S._items.get(d.item_id);
  const partial = Number(d.qty_actual) > 0 && Number(d.qty_actual) < Number(d.qty);
  const iss = (d.receipt_issues || []).map(x => ISSUES[x] || x).join(', ');
  const { action, data } = await modal({
    title: `Xử lý vấn đề — ${it.pr.pr_no} · dòng ${it.line_no} · đợt ${d.batch_no}`,
    body: `<p><b>${esc(it.code)} ${esc(it.name)}</b><br>Đợt giao ${fmtN(d.qty)} ${esc(it.unit)} · thực nhận <b>${fmtN(d.qty_actual)}</b>
        <br><span class="late-text">${esc(iss)}</span>${d.receipt_note ? ` — “${esc(d.receipt_note)}”` : ''}<br><span class="small muted">Báo bởi ${esc(profName(d.confirmed_by))} ngày ${esc(fmtD(d.received_date))}</span></p>
      <fieldset class="issues"><legend>Cách xử lý</legend>
        <label><input type="radio" name="rs-act" value="chap_nhan" checked> <b>Chấp nhận</b> — ghi nhận như đã nhận ${fmtN(d.qty_actual)} ${esc(it.unit)}, đóng vấn đề</label>
        <label class="${partial ? '' : 'disabled'}"><input type="radio" name="rs-act" value="giao_bu" ${partial ? '' : 'disabled'}> <b>Giao bù phần thiếu</b> — chốt ${fmtN(d.qty_actual)}, tạo đợt mới ${partial ? fmtN(round6(d.qty - d.qty_actual)) : ''} ${esc(it.unit)}</label>
        <label class="${d.stock_moved ? 'disabled' : ''}"><input type="radio" name="rs-act" value="giao_lai" ${d.stock_moved ? 'disabled' : ''}> <b>Trả lại, giao lại</b> — huỷ đợt này (sai hàng / kém chất lượng), tạo đợt mới ${fmtN(d.qty)} ${esc(it.unit)}</label>
      </fieldset>
      <div class="form mt">
        <label class="f full"><span class="req">Ghi chú xử lý</span><textarea id="rs-note" rows="2" placeholder="vd: Đã liên hệ kho đổi sang dây CV 2.5, giao lại ngày mai"></textarea></label>
        <label class="f">Ngày về dự kiến đợt mới<input type="date" id="rs-eta" min="${todayISO()}"></label>
      </div>`,
    actions: [{ label: 'Huỷ', value: null }, { label: 'Xác nhận xử lý', value: 'ok', primary: true, validate: v => v.note.trim() ? null : 'Ghi chú cách xử lý' }],
    read: ov => ({ act: $('input[name=rs-act]:checked', ov).value, note: $('#rs-note', ov).value, eta: $('#rs-eta', ov).value }),
  });
  if (action === 'ok') runAction(() => ctx.B.resolveIssue(id, data.act, data.note, data.eta), 'Đã xử lý vấn đề');
}

Object.assign(ACT, {
  toggle: (b, e) => { if (e.target.closest('button,input,select,a,label')) return; const id = b.dataset.id; S.expanded.has(id) ? S.expanded.delete(id) : S.expanded.add(id); renderParts(); },
  kpi: b => { S.filters.kpi = S.filters.kpi === b.dataset.kpi ? '' : b.dataset.kpi; renderParts(); },
  'clear-filters': () => { S.filters = { q: '', site: '', status: '', from: '', to: '', mine: false, late: false, kpi: '', cat: '', req: '', buy: false, bot: false, sort: S.filters.sort || 'created', dir: S.filters.dir || -1 }; hooks.render(); },
  'track-dir': () => { S.filters.dir = -(S.filters.dir || -1); hooks.render(); },
  'track-sort': b => { const f = S.filters, k = b.dataset.k; if (f.sort === k) f.dir = -(f.dir || -1); else { f.sort = k; f.dir = ['created', 'updated', 'progress'].includes(k) ? -1 : 1; } hooks.render(); },
  approve: b => runAction(() => ctx.B.approvePR(b.dataset.pr, true), `Đã duyệt ${b.dataset.pr} — đã lập kế hoạch giao`),
  'start-early': async b => {
    const { action } = await modal({ title: `Xử lý trước ${b.dataset.pr}?`,
      body: `<p>PR này <b>chưa được duyệt</b>. Hệ thống lập kế hoạch giao (lấy kho tổng trước, phần thiếu → cần mua) để phòng vật tư chia đợt, xuất kho, lập đề xuất mua và đặt hàng ngay.</p>
        <p class="small muted">PR vẫn ở trạng thái <b>Chờ duyệt</b> cho tới khi người có quyền duyệt. Nếu PR bị từ chối, các đợt chưa nhận tự chuyển Huỷ.</p>`,
      actions: [{ label: 'Không', value: null }, { label: '🛒 Xử lý trước', value: 'ok', primary: true }] });
    if (action === 'ok') { const pr = S.prs.find(x => x.pr_no === b.dataset.pr); if (pr) S.expanded.add(pr.id); runAction(() => ctx.B.startEarly(b.dataset.pr), `Đã mở xử lý trước duyệt cho ${b.dataset.pr}`); }
  },
  'delete-pr': async b => {
    const { action } = await modal({ title: `Xoá hẳn ${b.dataset.pr}?`,
      body: `<p>PR <b>${esc(b.dataset.pr)}</b> cùng mọi dòng hàng, kế hoạch giao và ảnh đính kèm sẽ bị <b>xoá vĩnh viễn, không khôi phục được</b>.</p>
        <p class="small muted">Chỉ xoá được PR chưa đặt mua / chưa giao. PR đã đặt hàng thì dùng <b>Huỷ phiếu</b> để giữ lịch sử.</p>
        <label class="f"><span>Gõ <b>XOA</b> để xác nhận</span><input id="del-ok" autocomplete="off"></label>`,
      actions: [{ label: 'Không', value: null }, { label: '🗑 Xoá vĩnh viễn', value: 'ok', danger: true, validate: v => v.trim().toUpperCase() === 'XOA' ? null : 'Gõ XOA để xác nhận' }],
      read: ov => $('#del-ok', ov).value });
    if (action === 'ok') runAction(() => ctx.B.deletePR(b.dataset.pr), `Đã xoá ${b.dataset.pr}`);
  },
  reject: async b => {
    const pr0 = S.prs.find(x => x.pr_no === b.dataset.pr);
    const warn = pr0 && pr0.early_at ? '<p class="late-text small">⚠ Phòng vật tư đã xử lý trước PR này — các đợt chưa nhận sẽ chuyển Huỷ.</p>' : '';
    const { action, data } = await modal({ title: `Từ chối ${b.dataset.pr}`, body: warn + '<label class="f">Lý do từ chối<textarea id="rj" rows="3"></textarea></label>',
      actions: [{ label: 'Huỷ', value: null }, { label: 'Từ chối', value: 'ok', danger: true, validate: v => v.trim() ? null : 'Cần ghi lý do từ chối' }], read: ov => $('#rj', ov).value });
    if (action === 'ok') runAction(() => ctx.B.approvePR(b.dataset.pr, false, data), `Đã từ chối ${b.dataset.pr}`);
  },
  cancel: async b => {
    const { action, data } = await modal({ title: `Huỷ ${b.dataset.pr}?`, body: '<p>Các đợt chưa nhận sẽ chuyển sang Huỷ, hàng đang giữ ở kho tổng được nhả ra.</p><label class="f">Lý do (không bắt buộc)<input id="cc"></label>',
      actions: [{ label: 'Không', value: null }, { label: 'Huỷ phiếu', value: 'ok', danger: true }], read: ov => $('#cc', ov).value });
    if (action === 'ok') runAction(() => ctx.B.cancelPR(b.dataset.pr, data), `Đã huỷ ${b.dataset.pr}`);
  },
  'pr-add-img': async b => {
    const imgs = await filesToImages(await pickFiles(true), {}); if (!imgs.length) return;
    runAction(async () => { const files = await uploadImages(imgs); await ctx.B.addAttachments(b.dataset.pr, files); }, `Đã thêm ${imgs.length} ảnh vào ${b.dataset.pr}`);
  },
  recall: async b => {
    const { action, data } = await modal({ title: `Thu hồi ${b.dataset.pr} để sửa?`,
      body: `<p>PR sẽ chuyển sang <b>Đã thu hồi – đang sửa</b>. Kế hoạch giao và hàng đang giữ ở kho tổng được nhả ra. Sau khi sửa và gửi lại, PR thành bản <b>R</b> tiếp theo và chờ duyệt lại.</p>
        <label class="f">Lý do (không bắt buộc)<input id="rc-reason" placeholder="vd: Đặt nhầm số lượng / nhầm quy cách"></label>`,
      actions: [{ label: 'Không', value: null }, { label: 'Thu hồi & sửa', value: 'ok', primary: true }], read: ov => $('#rc-reason', ov).value });
    if (action !== 'ok') return;
    const ok = await runAction(() => ctx.B.recallPR(b.dataset.pr, data), `Đã thu hồi ${b.dataset.pr}`);
    if (ok && ACT['load-pr-edit']) ACT['load-pr-edit']({ dataset: { id: b.dataset.id } });
  },
  receive: b => receiveDialog(b.dataset.id),
  resolve: b => resolveDialog(b.dataset.id),
  split: async b => {
    const id = b.dataset.item; const it = S._items.get(id); if (!it) return;
    const had = S.batchEdits.has(id); const bs = editBatches(id);
    const idx = bs.map((x, i) => i).reverse().find(i => OPEN_ST.includes(bs[i].status || 'cho_xu_ly') && (parseNum(bs[i].qty) || 0) > (it.kind === 'tung_cai' ? 1 : 0));
    if (idx == null) { if (!had) S.batchEdits.delete(id); return toast('Không còn đợt nào chưa nhận để chia', 'err'); }
    const src = bs[idx]; const srcQty = parseNum(src.qty);
    const { action, data } = await modal({
      title: `Chia đợt giao — dòng ${it.line_no}: ${it.name}`,
      body: `<p class="small">Tổng đặt <b>${fmtN(it.qty)} ${esc(it.unit)}</b>. Tách từ <b>Đợt ${idx + 1}</b> (hiện ${fmtN(srcQty)} ${esc(it.unit)}) sang một đợt mới.</p>
        <div class="form"><label class="f"><span class="req">Số lượng đợt mới (${esc(it.unit)})</span><input id="sp-qty" inputmode="decimal" value="${it.kind === 'tung_cai' ? Math.floor(srcQty / 2) || 1 : round6(srcQty / 2)}"></label>
        <label class="f">Nguồn đợt mới<select id="sp-src"><option value="mua">🛒 Mua mới</option><option value="kho" ${src.source === 'kho' ? 'selected' : ''}>🏬 Kho tổng</option></select></label>
        <label class="f">Ngày về dự kiến đợt mới<input type="date" id="sp-eta"></label></div>`,
      actions: [{ label: 'Huỷ', value: null }, { label: 'Chia', value: 'ok', primary: true,
        validate: v => { const q = parseNum(v.qty); return !(q > 0) ? 'Số lượng phải lớn hơn 0' : q >= srcQty ? `Phải nhỏ hơn ${fmtN(srcQty)}` : (it.kind === 'tung_cai' && !Number.isInteger(q)) ? 'Tài sản chia theo số nguyên' : null; } }],
      read: ov => ({ qty: $('#sp-qty', ov).value, eta: $('#sp-eta', ov).value, src: $('#sp-src', ov).value }),
    });
    if (action !== 'ok') { if (!had) S.batchEdits.delete(id); return; }
    const q = parseNum(data.qty);
    src.qty = String(round6(srcQty - q));
    const nb = { id: null, qty: String(q), source: data.src, stock_id: data.src === 'kho' && src.source === 'kho' ? src.stock_id : null, asset_id: null,
                 supplier: src.supplier, po_no: src.po_no, eta: data.eta || '', status: 'cho_xu_ly' };
    if (data.src === 'kho' && !nb.stock_id && it.kind !== 'tung_cai') { const s = S.stock.filter(s => s.material_id === it.material_id && !s.site_id).sort((x, y) => stockFree(y.id) - stockFree(x.id))[0]; nb.stock_id = s ? s.id : null; }
    bs.splice(idx + 1, 0, nb);
    renderParts(); toast('Đã chia — kiểm tra nguồn hàng rồi bấm Lưu', '');
  },
  'del-batch': b => {
    const id = b.dataset.item, idx = +b.dataset.idx; const bs = editBatches(id);
    const [rm] = bs.splice(idx, 1);
    const target = bs.find((x, i) => i >= Math.max(0, idx - 1) && OPEN_ST.includes(x.status || 'cho_xu_ly')) || bs.find(x => OPEN_ST.includes(x.status || 'cho_xu_ly'));
    if (target) target.qty = String(round6((parseNum(target.qty) || 0) + (parseNum(rm.qty) || 0)));
    renderParts(); toast('Đã gộp số lượng vào đợt khác — bấm Lưu để ghi lại', '');
  },
  'save-batches': b => saveBatches(b.dataset.item),
  bulk: async b => {
    const { action, data } = await modal({
      title: `Cập nhật nhanh cả phiếu — ${b.dataset.pr}`,
      body: `<p class="muted small">Áp dụng cho mọi đợt <b>chưa nhận</b> của tất cả các dòng. Chỉ những ô có nhập mới được áp dụng.</p><div class="form">
        <label class="f">Nhà cung cấp<input id="bk-sup"></label><label class="f">Số PO<input id="bk-po"></label>
        <label class="f">Ngày về dự kiến<input type="date" id="bk-eta"></label>
        <label class="f">Trạng thái<select id="bk-st"><option value="">(giữ nguyên)</option>${OPEN_ST.map(k => `<option value="${k}">${IT_ST[k][0]}</option>`).join('')}</select></label></div>`,
      actions: [{ label: 'Huỷ', value: null }, { label: 'Áp dụng', value: 'ok', primary: true }],
      read: ov => ({ supplier: $('#bk-sup', ov).value, po: $('#bk-po', ov).value, eta: $('#bk-eta', ov).value, status: $('#bk-st', ov).value }),
    });
    if (action === 'ok') runAction(() => ctx.B.updateItems(b.dataset.pr, null, data), `Đã cập nhật ${b.dataset.pr}`, () => { for (const [k, v] of S._items) if (v.pr.pr_no === b.dataset.pr) S.batchEdits.delete(k); });
  },
  'goto-pp': b => { S.tab = 'purchase'; S.pexpanded.add(b.dataset.id); hooks.render(); setTimeout(() => { const el = $(`[data-pp="${b.dataset.id}"]`); if (el) el.scrollIntoView({ block: 'center' }); }, 50); },
  'export-work': () => exportWork(),
  'isel-apply': () => iselApply(),
  'isel-clear': () => { S.itemSel.clear(); renderParts(); },
  'isel-noeta': () => {
    const list = applyFilters(enrich()); let n = 0;
    for (const p of list) for (const i of p.its) {
      if (!iselOK(i)) continue;
      const open = i.batches.length ? i.batches.filter(b => OPEN_ST.includes(b.status)) : [i];
      if (open.some(b => !b.eta)) { if (!S.itemSel.has(i.id)) n++; S.itemSel.add(i.id); }
    }
    renderParts();
    toast(n ? `Đã chọn thêm ${n} vật tư chưa có ngày về — nhập ngày về ở thanh dưới màn hình` : 'Không còn vật tư nào chưa có ngày về trong danh sách đang lọc', n ? 'ok' : '');
  },
  'export-track': async () => {
    const list = sortPRs(applyFilters(enrich()));
    try { const x = await import('./xlsx-pretty.js'); return await x.exportTrackPretty(list); }
    catch (e) { console.warn('Excel định dạng lỗi, xuất bản thường', e); toast('Không tạo được file có ảnh — xuất bản dữ liệu thường', ''); }
    const rows = [];
    for (const p of sortPRs(applyFilters(enrich()))) for (const i of p.its) {
      const bs = i.batches.length ? i.batches : [null];
      bs.forEach(b => rows.push({
        'Số PR': p.pr_no, 'Tên PR': p.title, 'Ngày tạo': fmtD(p.created_date), 'Công trường': p.site_code, 'Người đặt': p.requester, 'Người nhập liệu': p.entered_by || '', 'Ngày cần': fmtD(p.need_date),
        'Trạng thái PR': (PR_ST[p.status] || [p.status])[0], 'Dòng': i.line_no, 'Mã VT': i.code, 'Vật tư': i.name, 'Quy cách': i.spec, 'SL đặt': Number(i.qty), 'ĐVT': i.unit, 'Dùng cho dự án': allocText(i.alloc, i.qty),
        'Đợt': b ? b.batch_no : '', 'SL đợt': b ? Number(b.qty) : '', 'Nguồn': b ? (b.source === 'kho' ? 'Kho tổng' : 'Mua mới') : '',
        'NCC': (b ? b.supplier : i.supplier) || '', 'Số PO': (b ? b.po_no : i.po_no) || '', 'Ngày về dự kiến': fmtD(b ? b.eta : i.eta),
        'Ngày nhận': fmtD(b ? b.received_date : i.received_date), 'SL thực nhận': b && b.qty_actual != null ? Number(b.qty_actual) : '',
        'Vấn đề': b ? (b.receipt_issues || []).map(x => ISSUES[x]).join(', ') : '', 'Ghi chú nhận hàng': b ? b.receipt_note || '' : '',
        'Xử lý': b && b.resolution ? RESOLUTION[b.resolution] + ': ' + (b.resolution_note || '') : '',
        'Trạng thái': (IT_ST[b ? b.status : i.status] || [''])[0], 'Trễ hạn': i.late ? 'Có' : '',
      }));
    }
    exportRows(rows, `theo-doi-don-hang-${todayISO()}`, 'Theo dõi');
  },
});
