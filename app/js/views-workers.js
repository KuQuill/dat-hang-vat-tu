// Danh sách công nhân (thay Google Sheet MKC_DanhSachCongNhan):
// công trường thêm / sửa công nhân + đề xuất mức lương → quản lý duyệt (in phiếu phê duyệt) · tài khoản nhận tiền + QR → quản lý duyệt
// · xuất CSV đúng cột cũ cho công cụ chấm công · quản trị nhập 1 lần từ Google Sheet / Excel.
import { S, ctx, ACT, VIEWS, INPUTS, hooks, $, $$, esc, norm, debounce, modal, confirmBox, toast, isNet, isMgr, isAdmin, canOrder,
         siteById, profName, fmtD, fmtDT, todayISO, downloadText, compressImage, pickFiles } from './core.js';
import { readWorkbook } from './xlsx-read.js';

const BASE_DIVISIONS = ['Civil', 'MEP', 'Fur', 'Inox', 'Warehouse'];
const divisions = () => [...new Set([...BASE_DIVISIONS, ...W.list.map(w => w.division).filter(Boolean)])];
const POSITIONS = ['Đội trưởng', 'Tổ trưởng', 'Thợ', 'Phụ', 'Thợ điện nước', 'Tài xế', 'Bảo vệ'];
const CURRENCIES = ['USD', 'KHR', 'VND'];
const BANKS = ['ABA BANK', 'ACLEDA BANK', 'WING BANK', 'CANADIA BANK', 'PRINCE BANK', 'VATTANAC BANK', 'SATHAPANA BANK', 'CHIP MONG BANK'];
// Tiêu đề cột giống sheet CongNhan — công cụ chấm công đọc đúng các cột này
const CSV_HEAD = ['Code', 'Full name', 'Division', 'Position', 'Team leader', 'Daily rate', 'Currency', 'Approval date', 'Status',
  'Payment method', 'Bank name', 'Account no', 'Account holder', 'QR link', 'Face photo link', 'ID photo link', 'Projects'];

const W = { list: [], priv: new Map(), loaded: false, loading: false, err: '', urls: new Map(),
  f: { q: '', div: '', proj: '', status: 'Active', rate: '', photo: '' } };

const fmtRate = (n, c) => n == null || n === '' ? '' : `${Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${c || ''}`.trim();
const mdy = iso => { if (!iso) return ''; const [y, m, d] = iso.slice(0, 10).split('-'); return `${+m}/${+d}/${y}`; };
const pendingRates = () => W.list.filter(w => w.rate_status === 'pending');
const pendingBanks = () => [...W.priv.values()].filter(p => p.bank_status === 'pending');
const mySiteCode = () => { const s = S.profile && siteById(S.profile.site_id); return s ? s.code : ''; };
const projectCodes = () => [...new Set([...S.sites.filter(s => s.active !== false).map(s => s.code), ...W.list.flatMap(w => w.projects || [])])].sort();

async function loadWorkers(force = false) {
  if (W.loading || (W.loaded && !force)) return;
  W.loading = true; W.err = '';
  try {
    const [list, priv] = await Promise.all([ctx.B.listWorkers(), isMgr() ? ctx.B.listWorkerPrivate() : Promise.resolve([])]);
    W.list = list; W.priv = new Map(priv.map(p => [p.worker_id, p])); W.loaded = true;
  } catch (e) { W.err = isNet(e) ? 'Không có kết nối mạng — chưa tải được danh sách công nhân.' : e.message; }
  W.loading = false;
}

async function act(fn, okMsg) {
  try { const r = await fn(); await loadWorkers(true); if (okMsg) toast(okMsg, 'ok'); renderAll(); return r ?? true; }
  catch (e) { toast(isNet(e) ? 'Không có kết nối mạng, thử lại sau' : e.message, 'err'); return null; }
}

VIEWS.workers = {
  title: 'Công nhân',
  show: () => canOrder(),
  html() {
    return `<section class="card mb">
      <div class="toolbar"><div><h3>👷 Danh sách công nhân</h3>
        <div class="small muted">Mỗi công nhân 1 mã số duy nhất, dùng chung mọi dự án. Công trường thêm công nhân và <b>đề xuất mức lương</b>; quản lý duyệt rồi mức lương mới có hiệu lực.
        Công nhân nghỉ việc chọn <b>Resigned</b>, không xoá.</div></div>
        <span class="spacer"></span>
        <button class="btn primary" data-act="wk-new">＋ Thêm công nhân</button></div>
      <div id="wk-alerts" class="mt"></div>
      <div class="toolbar mt wk-filters">
        <input data-wkf="q" value="${esc(W.f.q)}" placeholder="🔍 Mã, tên, tổ trưởng…" class="w240">
        <select data-wkf="div"><option value="">Mọi mảng</option>${divisions().map(d => `<option ${W.f.div === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>
        <select data-wkf="proj" id="wk-proj"></select>
        <select data-wkf="status"><option value="Active" ${W.f.status === 'Active' ? 'selected' : ''}>Đang làm</option><option value="Resigned" ${W.f.status === 'Resigned' ? 'selected' : ''}>Đã nghỉ</option><option value="" ${!W.f.status ? 'selected' : ''}>Tất cả</option></select>
        <select data-wkf="rate"><option value="">Mọi mức lương</option><option value="pending" ${W.f.rate === 'pending' ? 'selected' : ''}>⏳ Chờ duyệt</option><option value="none" ${W.f.rate === 'none' ? 'selected' : ''}>Chưa có lương</option></select>
        <select data-wkf="photo"><option value="">Mọi tình trạng ảnh</option><option value="missing" ${W.f.photo === 'missing' ? 'selected' : ''}>Thiếu ảnh</option><option value="face" ${W.f.photo === 'face' ? 'selected' : ''}>Thiếu chân dung</option><option value="id" ${W.f.photo === 'id' ? 'selected' : ''}>Thiếu căn cước</option><option value="qr" ${W.f.photo === 'qr' ? 'selected' : ''}>Nhận qua NH mà thiếu QR</option></select>
        <span class="spacer"></span>
        <button class="btn" data-act="wk-print" title="In danh sách đề xuất để trình ký, hoặc in lại phiếu đã duyệt">🖨 Phiếu phê duyệt</button>
        <button class="btn" data-act="wk-csv" title="Xuất đúng cột cũ của Google Sheet để nạp vào công cụ chấm công">⬇ CSV chấm công</button>
        ${isAdmin() ? '<button class="btn" data-act="wk-import" title="Nhập từ Google Sheet MKC_DanhSachCongNhan (tải về .xlsx) hoặc CSV">📥 Nhập từ Sheet / Excel</button>' : ''}
      </div></section>
      <div id="wk-table"><div class="card empty">Đang tải danh sách công nhân…</div></div>`;
  },
  async after() {
    if (!W.loaded && !W.f._init) { W.f._init = true; W.f.proj = mySiteCode(); }
    renderAll();
    await loadWorkers();
    renderAll();
  },
  refresh() { if ($('#wk-table')) renderAll(); else hooks.render(); },
};

function renderAll() {
  if (!$('#wk-table')) return;
  const projSel = $('#wk-proj');
  if (projSel) projSel.innerHTML = `<option value="">Mọi dự án</option>${projectCodes().map(c => `<option ${W.f.proj === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="__none" ${W.f.proj === '__none' ? 'selected' : ''}>Chưa gán dự án</option>`;
  const al = $('#wk-alerts');
  if (al) {
    const pr = pendingRates().length, pb = pendingBanks().length;
    al.innerHTML = isMgr() ? [
      pr ? `<button class="btn warn" data-act="wk-review-rates">⏳ ${pr} đề xuất mức lương chờ duyệt</button>` : '',
      pb ? `<button class="btn warn" data-act="wk-review-banks">💳 ${pb} tài khoản nhận tiền chờ duyệt</button>` : '',
    ].join(' ') : (pr ? `<span class="small muted">⏳ ${pr} đề xuất mức lương đang chờ quản lý duyệt.</span>` : '');
  }
  renderTable();
}

function filtered() {
  const q = norm(W.f.q);
  return W.list.filter(w =>
    (!W.f.status || w.status === W.f.status) && (!W.f.div || w.division === W.f.div)
    && (!W.f.proj || (W.f.proj === '__none' ? !(w.projects || []).length : (w.projects || []).includes(W.f.proj)))
    && (!W.f.rate || (W.f.rate === 'pending' ? w.rate_status === 'pending' : w.daily_rate == null))
    && (!W.f.photo || missingPhotos(w).includes(W.f.photo) || (W.f.photo === 'missing' && missingPhotos(w).length))
    && (!q || norm([w.code, w.full_name, w.team_leader, w.position].join(' ')).includes(q)));
}

function renderTable() {
  const el = $('#wk-table'); if (!el) return;
  if (W.err) { el.innerHTML = `<div class="card empty late-text">${esc(W.err)}</div>`; return; }
  if (!W.loaded) { el.innerHTML = '<div class="card empty">Đang tải danh sách công nhân…</div>'; return; }
  const rows = filtered();
  if (!rows.length) { el.innerHTML = `<div class="card empty">${W.list.length ? 'Không có công nhân nào khớp bộ lọc.' : 'Chưa có công nhân nào. Bấm ＋ Thêm công nhân' + (isAdmin() ? ' hoặc 📥 Nhập từ Sheet / Excel.' : '.')}</div>`; return; }
  const mgr = isMgr();
  el.innerHTML = `<div class="small muted mb">${rows.length} công nhân${rows.length !== W.list.length ? ` / ${W.list.length}` : ''}</div>
  <div class="table-wrap"><table class="wk-table">
    <thead><tr><th>Mã số</th><th>Họ tên</th><th>Mảng</th><th>Chức vụ</th><th>Tổ trưởng</th><th class="right">Lương / ngày</th><th>Dự án</th><th>Nhận tiền</th><th title="Chân dung · Căn cước · QR nhận tiền">Ảnh</th><th>Trạng thái</th><th></th></tr></thead>
    <tbody>${rows.map(w => {
      const p = W.priv.get(w.id);
      const rate = w.rate_status === 'pending'
        ? `${w.daily_rate != null ? `<s class="muted">${esc(fmtRate(w.daily_rate, w.currency))}</s><br>` : ''}<span class="badge b-amber" title="Đề xuất bởi ${esc(profName(w.proposed_by))}">⏳ ${esc(fmtRate(w.proposed_rate, w.proposed_currency))}</span>${w.proposal_code ? `<div class="small muted">${esc(w.proposal_code)}</div>` : ''}`
        : w.rate_status === 'rejected' ? `${esc(fmtRate(w.daily_rate, w.currency)) || '—'}<br><span class="badge b-red" title="${esc(w.review_note || '')}">✖ Đề xuất bị từ chối</span>`
        : (w.daily_rate != null ? `<b>${esc(fmtRate(w.daily_rate, w.currency))}</b>${w.approval_date ? `<div class="small muted">duyệt ${esc(fmtD(w.approval_date))}</div>` : ''}` : '<span class="muted">—</span>');
      const pay = w.payment_method === 'Bank'
        ? `🏦 Bank${mgr && p && p.account_no ? `<div class="small mono">${esc(p.bank_name || '')} ${esc(p.account_no)}</div>` : ''}`
        : '💵 Cash';
      const bankBadge = p && p.bank_status === 'pending' ? ' <span class="badge b-amber">TK chờ duyệt</span>' : p && p.bank_status === 'rejected' ? ' <span class="badge b-red">TK bị từ chối</span>' : '';
      return `<tr class="${w.status === 'Resigned' ? 'muted-row' : ''}">
        <td class="mono"><b>${esc(w.code)}</b></td>
        <td>${esc(w.full_name)}</td>
        <td>${esc(w.division || '')}</td><td>${esc(w.position || '')}</td><td>${esc(w.team_leader || '')}</td>
        <td class="right nowrap">${rate}</td>
        <td class="small">${(w.projects || []).map(c => `<span class="badge b-gray">${esc(c)}</span>`).join(' ')}</td>
        <td class="small nowrap">${pay}${bankBadge}</td>
        <td class="nowrap">${photoIcons(w)}</td>
        <td>${w.status === 'Resigned' ? '<span class="badge b-gray">Đã nghỉ</span>' : '<span class="badge b-green">Đang làm</span>'}</td>
        <td class="nowrap"><button class="btn sm" data-act="wk-edit" data-id="${w.id}">✏ Sửa</button> <button class="btn sm" data-act="wk-bank" data-id="${w.id}" title="Tài khoản nhận tiền, QR, ảnh CCCD">💳</button></td></tr>`;
    }).join('')}</tbody></table></div>`;
}

const onF = debounce(renderTable, 200);
INPUTS.push(e => {
  const k = e.target.dataset && e.target.dataset.wkf; if (!k) return false;
  W.f[k] = e.target.value; if (k === 'q') onF(); else renderTable(); return true;
});

/* ---------- Ảnh (kho riêng) ---------- */
async function pickPhoto(folder) {
  const [f] = await pickFiles(false, true); if (!f) return null;
  if (!/^image\//.test(f.type)) { toast('Chọn file ảnh', 'err'); return null; }
  const blob = await compressImage(f, 1200, 0.8);
  return { blob, path: await ctx.B.uploadWorkerFile(blob, folder), url: URL.createObjectURL(blob) };
}
async function signedUrl(path) {
  if (!path) return '';
  const c = W.urls.get(path); if (c && c.exp > Date.now()) return c.url;
  try { const m = await ctx.B.workerFileUrls([path]); if (m[path]) { W.urls.set(path, { url: m[path], exp: Date.now() + 50 * 60e3 }); return m[path]; } } catch { /* không có quyền / mạng */ }
  return '';
}
// 3 ảnh của 1 công nhân: chân dung (ai cũng xem), căn cước + QR (chỉ quản lý xem; công trường chỉ thấy đã có / chưa có)
const hasFace = w => !!(w.face_path || w.face_link);
const needsQr = w => w.payment_method === 'Bank' || w.has_qr || w.qr_pending;
function missingPhotos(w) {
  const m = [];
  if (!hasFace(w)) m.push('face');
  if (!w.has_id_photo) m.push('id');
  if (w.payment_method === 'Bank' && !w.has_qr && !w.qr_pending) m.push('qr');
  return m;
}
function photoIcons(w) {
  const ic = (ok, label, title) => `<span class="wk-ph ${ok === true ? 'ok' : ok === 'wait' ? 'wait' : 'no'}" title="${esc(title)}">${label}</span>`;
  const face = ic(hasFace(w), '👤', hasFace(w) ? 'Xem ảnh chân dung' : 'Thiếu ảnh chân dung');
  const faceA = w.face_path ? `<a href="#" class="wk-ph-a" data-photo="${esc(w.face_path)}" data-title="${esc(`Chân dung — ${w.code} ${w.full_name}`)}">${face}</a>`
    : w.face_link ? `<a class="wk-ph-a" href="${esc(driveHref(w.face_link))}" target="_blank" rel="noopener">${face}</a>` : face;
  return faceA
    + ic(w.has_id_photo, '🪪', w.has_id_photo ? 'Có ảnh căn cước' : 'Thiếu ảnh căn cước')
    + (needsQr(w) ? ic(w.has_qr ? true : w.qr_pending ? 'wait' : false, 'QR', w.has_qr ? 'Có QR nhận tiền' : w.qr_pending ? 'QR đang chờ quản lý duyệt' : 'Nhận qua ngân hàng nhưng thiếu QR') : '');
}
// Link Drive cũ: có URL thì mở thẳng; chỉ có tên file (vd C201_2026-11-14.jpg) thì mở tìm kiếm trong Drive
const driveHref = v => !v ? '' : /^https?:\/\//.test(v) ? v : 'https://drive.google.com/drive/search?q=' + encodeURIComponent(v);
const photoLink = (path, link, label, title = '') => path ? `<a href="#" data-photo="${esc(path)}" data-title="${esc(title)}">${label}</a>` : link ? `<a href="${esc(driveHref(link))}" target="_blank" rel="noopener">${label} (Drive) ↗</a>` : '<span class="muted">chưa có</span>';
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('a[data-photo]'); if (!a) return;
  e.preventDefault();
  const path = a.dataset.photo;
  modal({ title: a.dataset.title || 'Ảnh công nhân', wide: true, body: '<div class="wk-viewer muted">Đang tải ảnh…</div>',
    actions: [{ label: 'Đóng', value: null }],
    onOpen: async ov => {
      const url = await signedUrl(path); const box = ov.querySelector('.wk-viewer');
      box.classList.remove('muted');
      box.innerHTML = url ? `<img class="viewer" src="${esc(url)}" alt=""><p class="small" style="text-align:center"><a href="${esc(url)}" target="_blank" rel="noopener">Mở ảnh gốc</a></p>`
        : '<p class="late-text">Bạn không có quyền xem ảnh này hoặc ảnh không còn.</p>';
    } });
});

/* ---------- Thêm / sửa công nhân ---------- */
async function workerDialog(w) {
  const mgr = isMgr();
  const code = w ? w.code : await ctx.B.nextWorkerCode('Civil').catch(() => '');
  let facePath = '', idPath = '', qr = null;
  const priv = (w && W.priv.get(w.id)) || {};
  const slot = (key, title, icon, current, note) => `<div class="wk-slot" data-slot="${key}">
      <div class="wk-slot-h">${icon} <b>${title}</b></div>
      <div class="wk-slot-cur small">${current}</div>
      <div class="wk-slot-new small" id="wk-${key}-st"></div>
      <button type="button" class="btn sm" id="wk-${key}">📷 Chụp / chọn ảnh</button>
      ${note ? `<div class="small muted">${note}</div>` : ''}</div>`;
  const cur = (path, link, flag, privOnly, title = '') => (path || link)
    ? photoLink(path, link, 'Xem ảnh hiện tại', title)
    : privOnly && flag ? '✅ Đã có (chỉ quản lý xem được)' : '<span class="late-text">Chưa có</span>';
  const opts = (list, sel, first) => (first ? `<option value="">${first}</option>` : '') + list.map(x => `<option ${x === sel ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const projList = projectCodes();
  const { action, data } = await modal({
    title: w ? `Sửa công nhân ${w.code}` : 'Thêm công nhân',
    wide: true,
    body: `<div class="form">
      <label class="f"><span class="req">Mã số</span><input id="wk-code" value="${esc(code)}" class="upper" maxlength="12" ${w ? 'readonly title="Mã số không đổi"' : ''}></label>
      <label class="f full"><span class="req">Họ tên</span><input id="wk-name" value="${esc(w ? w.full_name : '')}" placeholder="Họ tên như trên CCCD"></label>
      <label class="f"><span class="req">Mảng</span><select id="wk-div">${opts(divisions(), w ? w.division : 'Civil')}</select></label>
      <label class="f">Chức vụ<input id="wk-pos" list="wk-pos-list" value="${esc(w ? w.position || '' : '')}"><datalist id="wk-pos-list">${POSITIONS.map(p => `<option>${esc(p)}</option>`).join('')}</datalist></label>
      <label class="f">Tổ trưởng<input id="wk-lead" list="wk-lead-list" value="${esc(w ? w.team_leader || '' : '')}"><datalist id="wk-lead-list">${[...new Set(W.list.map(x => x.team_leader).filter(Boolean))].sort().map(x => `<option>${esc(x)}</option>`).join('')}</datalist></label>
      <label class="f"><span>Trạng thái</span><select id="wk-status"><option value="Active" ${!w || w.status === 'Active' ? 'selected' : ''}>Đang làm (Active)</option><option value="Resigned" ${w && w.status === 'Resigned' ? 'selected' : ''}>Đã nghỉ (Resigned)</option></select></label>
      <label class="f"><span>Nhận lương</span><select id="wk-pay"><option value="Cash" ${!w || w.payment_method !== 'Bank' ? 'selected' : ''}>💵 Tiền mặt (Cash)</option><option value="Bank" ${w && w.payment_method === 'Bank' ? 'selected' : ''}>🏦 Chuyển khoản (Bank)</option></select></label>
      <div class="f full"><span>Dự án đang làm</span><div class="wk-proj-pick">${projList.map(c => `<label class="chk"><input type="checkbox" data-wkp value="${esc(c)}" ${(w ? w.projects || [] : [mySiteCode()]).includes(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}</div></div>
      <fieldset class="f full wk-rate"><legend>Mức lương / ngày ${mgr ? '' : '<span class="small muted">(gửi quản lý duyệt)</span>'}</legend>
        ${w && w.daily_rate != null ? `<div class="small muted">Đang hiệu lực: <b>${esc(fmtRate(w.daily_rate, w.currency))}</b>${w.approval_date ? ` — duyệt ${esc(fmtD(w.approval_date))}` : ''}${w.approval_ref ? ` (${esc(w.approval_ref)})` : ''}</div>` : ''}
        ${w && w.rate_status === 'pending' ? `<div class="small"><span class="badge b-amber">⏳ Đang chờ duyệt ${esc(fmtRate(w.proposed_rate, w.proposed_currency))}</span></div>` : ''}
        <div class="row2"><label>${mgr ? 'Mức lương' : 'Mức đề xuất'}<input id="wk-rate" inputmode="decimal" value="${w && w.rate_status === 'pending' ? w.proposed_rate ?? '' : w ? w.daily_rate ?? '' : ''}" placeholder="vd 15 hoặc 80000"></label>
          <label>Tiền tệ<select id="wk-cur">${opts(CURRENCIES, w ? (w.rate_status === 'pending' ? w.proposed_currency : w.currency) || 'USD' : 'USD')}</select></label></div>
        <label>Ghi chú cho người duyệt<input id="wk-rnote" placeholder="vd thợ hàn có chứng chỉ, tăng lương sau 3 tháng…"></label>
      </fieldset>
      <div class="f full"><span>Ảnh công nhân</span><div class="wk-slots">
        ${slot('face', 'Chân dung', '👤', w ? cur(w.face_path, w.face_link, false, false, `Chân dung — ${w.code} ${w.full_name}`) : '<span class="late-text">Chưa có</span>', 'Rõ mặt, nhìn thẳng')}
        ${slot('id', 'Căn cước / ID', '🪪', w ? cur(priv.id_photo_path, priv.id_photo_link, w.has_id_photo, true, `Căn cước — ${w.code} ${w.full_name}`) : '<span class="late-text">Chưa có</span>', 'Chỉ quản lý / quản trị xem được')}
        ${slot('qr', 'QR nhận tiền', '🔳', w ? (w.qr_pending ? `⏳ QR mới đang chờ quản lý duyệt${mgr ? ' (nút 💳 tài khoản chờ duyệt)' : ''}` + (w.has_qr ? '<br>' + cur(priv.qr_path, priv.qr_link, true, true) : '') : w.has_qr ? cur(priv.qr_path, priv.qr_link, true, true) : needsQr(w) ? '<span class="late-text">Chưa có (nhận qua ngân hàng)</span>' : '<span class="muted">Không bắt buộc</span>') : '<span class="muted">Không bắt buộc</span>', 'Nếu nhận lương qua ngân hàng' + (mgr ? '' : ' · gửi quản lý duyệt'))}
      </div></div>
      <label class="f full">Ghi chú<input id="wk-note" value="${esc(w ? w.note || '' : '')}"></label>
      </div>
      <p class="small muted" id="wk-pay-hint"></p>`,
    onOpen: ov => {
      const payUI = () => {
        const bank = $('#wk-pay', ov).value === 'Bank';
        $('.wk-slot[data-slot="qr"]', ov).style.display = bank ? '' : 'none';
        $('#wk-pay-hint', ov).innerHTML = bank
          ? '🏦 Chuyển khoản: chụp QR nhận tiền ở trên, hoặc lưu xong bấm nút 💳 ở dòng công nhân để nhập số tài khoản' + (mgr ? '.' : ' (gửi quản lý duyệt).')
          : '💵 Nhận tiền mặt: không cần số tài khoản / QR.';
      };
      $('#wk-pay', ov).addEventListener('change', payUI); payUI();
      $('#wk-div', ov).addEventListener('change', async e => { if (!w) { try { $('#wk-code', ov).value = await ctx.B.nextWorkerCode(e.target.value); } catch { /* giữ mã cũ */ } } });
      $('#wk-face', ov).addEventListener('click', async () => {
        try { const r = await pickPhoto('faces'); if (r) { facePath = r.path; $('#wk-face-st', ov).innerHTML = `✅ ảnh mới <img src="${r.url}" alt="" class="wk-thumb">`; } }
        catch (e) { toast(e.message, 'err'); }
      });
      $('#wk-id', ov).addEventListener('click', async () => {
        try { const r = await pickPhoto('private'); if (r) { idPath = r.path; $('#wk-id-st', ov).innerHTML = `✅ ảnh mới <img src="${r.url}" alt="" class="wk-thumb">`; } }
        catch (e) { toast(e.message, 'err'); }
      });
      $('#wk-qr', ov).addEventListener('click', async () => {
        try {
          const r = await pickPhoto('private'); if (!r) return;
          const payload = await decodeQR(r.blob).catch(() => '');
          const name = payload ? emvTags(payload)['59'] || '' : '';
          const who = { full_name: $('#wk-name', ov).value || (w ? w.full_name : '') };
          qr = { path: r.path, payload, warnings: qrWarnings(payload, who, '') };
          $('#wk-qr-st', ov).innerHTML = `✅ ảnh mới <img src="${r.url}" alt="" class="wk-thumb">${payload ? ' đọc được QR' + (name ? ` — tên: <b>${esc(name)}</b>` : '') : ''}`
            + qr.warnings.map(x => `<div class="late-text">⚠ ${esc(x)}</div>`).join('');
        } catch (e) { toast(e.message, 'err'); }
      });
    },
    actions: [...(w && mgr ? [{ label: '🗑 Xoá công nhân', value: 'delete', danger: true }] : []),
      { label: 'Huỷ', value: null }, { label: w ? 'Lưu' : 'Thêm công nhân', value: 'ok', primary: true,
      validate: v => !v.full_name.trim() ? 'Nhập họ tên' : !/^[A-Z0-9-]{2,12}$/.test(v.code) ? 'Mã số gồm 2–12 chữ in hoa / số / gạch ngang'
        : v.daily_rate !== '' && !(Number(v.daily_rate) > 0) ? 'Mức lương phải là số lớn hơn 0' : null }],
    read: ov => ({ id: w ? w.id : null, code: $('#wk-code', ov).value.replace(/\s/g, '').toUpperCase(), full_name: $('#wk-name', ov).value,
      division: $('#wk-div', ov).value, position: $('#wk-pos', ov).value, team_leader: $('#wk-lead', ov).value, status: $('#wk-status', ov).value,
      projects: $$('input[data-wkp]:checked', ov).map(x => x.value), daily_rate: $('#wk-rate', ov).value.replace(/[,\s]/g, ''),
      currency: $('#wk-cur', ov).value, payment_method: $('#wk-pay', ov).value, rate_note: $('#wk-rnote', ov).value, note: $('#wk-note', ov).value, face_path: facePath || null }),
  });
  if (action === 'delete') return deleteWorker(w);
  if (action !== 'ok') return;
  if (data.payment_method !== 'Bank') qr = null;
  const changedRate = data.daily_rate !== '' && (!w || Number(data.daily_rate) !== Number(w.daily_rate) || data.currency !== w.currency);
  const waits = [changedRate && !mgr ? 'mức lương' : '', qr && !mgr ? 'QR nhận tiền' : ''].filter(Boolean);
  await act(async () => {
    const id = await ctx.B.saveWorker(data);
    if (idPath || qr) await ctx.B.submitWorkerBank(id, { id_photo_path: idPath || null, qr_path: qr ? qr.path : null,
      qr_payload: qr ? qr.payload : null, warnings: qr ? qr.warnings : null });
  }, (w ? `Đã lưu ${data.code}` : `Đã thêm công nhân ${data.code}`) + (waits.length ? ` — ${waits.join(', ')} đang chờ quản lý duyệt` : ''));
}

// Xoá hẳn công nhân (nhập nhầm / trùng / thử nghiệm). Nghỉ việc thì đổi Trạng thái → Đã nghỉ.
async function deleteWorker(w) {
  const ok = await confirmBox(`Xoá công nhân ${w.code}?`,
    `<p>Xoá hẳn <b>${esc(w.code)} — ${esc(w.full_name)}</b> khỏi danh sách: thông tin, mức lương, tài khoản nhận tiền và cả 3 ảnh (chân dung, căn cước, QR).</p>
     <p class="late-text"><b>Không khôi phục được.</b></p>
     <p class="small muted">Công nhân <b>nghỉ việc</b> thì không xoá — bấm Sửa và đổi Trạng thái thành <b>Đã nghỉ (Resigned)</b> để giữ lịch sử lương.
     Phiếu duyệt lương đã in trước đây không thể in lại cho người này.</p>`, '🗑 Xoá hẳn', true);
  if (!ok) return;
  await act(() => ctx.B.deleteWorker(w.id), `Đã xoá công nhân ${w.code}`);
}

/* ---------- Tài khoản nhận tiền / QR / CCCD ---------- */
// Đọc QR thanh toán (KHQR / EMVCo): lấy tên chủ TK (tag 59) để so với tên công nhân
const loadJsQR = () => window.jsQR ? Promise.resolve() : new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js'; s.onload = res; s.onerror = () => rej(new Error('Không tải được thư viện đọc QR')); document.head.appendChild(s);
});
async function decodeQR(blob) {
  await loadJsQR();
  const img = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const r = window.jsQR(d.data, d.width, d.height);
  return r ? r.data : '';
}
function emvTags(s) {
  const out = {}; let i = 0;
  while (i + 4 <= s.length) { const t = s.slice(i, i + 2), n = +s.slice(i + 2, i + 4); if (Number.isNaN(n)) break; out[t] = s.slice(i + 4, i + 4 + n); i += 4 + n; }
  return out;
}
const nameKey = s => norm(s).replace(/[^a-z]/g, '');
function qrWarnings(payload, worker, holder) {
  const warn = [];
  if (!payload) return ['Không đọc được nội dung QR từ ảnh — quản lý kiểm tra bằng mắt'];
  const name = emvTags(payload)['59'] || '';
  if (name && nameKey(name) !== nameKey(worker.full_name) && nameKey(name).split('').sort().join('') !== nameKey(worker.full_name).split('').sort().join(''))
    warn.push(`Tên trong QR khác tên công nhân (${worker.full_name}) – xác minh đây đúng là TK của công nhân`);
  if (name && holder && nameKey(name) !== nameKey(holder)) warn.push(`Tên trong QR (${name}) khác Chủ tài khoản đã nhập`);
  return warn;
}

async function bankDialog(w) {
  const mgr = isMgr();
  const p = W.priv.get(w.id) || {};
  let qr = null, idPath = '';
  const cur = mgr && p.account_no ? `<div class="small">Đang dùng: <b>${esc(p.bank_name || '')}</b> · <span class="mono">${esc(p.account_no)}</span> · ${esc(p.account_holder || '')}
      ${p.qr_path || p.qr_link ? ' · ' + photoLink(p.qr_path, p.qr_link, 'QR') : ''}</div>` : '';
  const { action, data } = await modal({
    title: `Tài khoản nhận tiền — ${w.code} ${w.full_name}`,
    wide: true,
    body: `${cur}${p.bank_status === 'pending' ? '<p><span class="badge b-amber">Đang có tài khoản chờ quản lý duyệt</span></p>' : ''}
      ${!mgr ? '<p class="small muted">Vì bảo mật, công trường không xem được số tài khoản / CCCD đã lưu. Tài khoản gửi lên sẽ <b>chờ quản lý duyệt</b>.</p>' : ''}
      <div class="form">
        <label class="f"><span>Ngân hàng</span><input id="bk-bank" list="bk-banks" value="${esc(mgr ? p.bank_name || '' : '')}" class="upper"><datalist id="bk-banks">${BANKS.map(b => `<option>${b}</option>`).join('')}</datalist></label>
        <label class="f">Số tài khoản<input id="bk-acc" inputmode="numeric" value="${esc(mgr ? p.account_no || '' : '')}"></label>
        <label class="f full">Chủ tài khoản<input id="bk-holder" class="upper" value="${esc(mgr ? p.account_holder || '' : '')}" placeholder="Tên in trên thẻ / app ngân hàng"></label>
        <div class="f full"><span>Ảnh QR nhận tiền (KHQR)</span><div><button type="button" class="btn sm" id="bk-qr">📷 Chọn ảnh QR</button> <span id="bk-qr-st" class="small"></span></div></div>
        <div class="f full"><span>Ảnh CCCD / ID</span><div>${mgr ? photoLink(p.id_photo_path, p.id_photo_link, 'Xem CCCD') : ''} <button type="button" class="btn sm" id="bk-id">🪪 ${mgr && (p.id_photo_path || p.id_photo_link) ? 'Thay ảnh' : 'Chụp / chọn ảnh'}</button> <span id="bk-id-st" class="small muted"></span></div></div>
      </div>`,
    onOpen: ov => {
      $('#bk-qr', ov).addEventListener('click', async () => {
        try {
          const r = await pickPhoto('private'); if (!r) return;
          const payload = await decodeQR(r.blob).catch(() => '');
          const tags = payload ? emvTags(payload) : {};
          qr = { path: r.path, payload };
          if (tags['59'] && !$('#bk-holder', ov).value) $('#bk-holder', ov).value = tags['59'].toUpperCase();
          const warns = qrWarnings(payload, w, $('#bk-holder', ov).value);
          qr.warnings = warns;
          $('#bk-qr-st', ov).innerHTML = `<img src="${r.url}" alt="" class="wk-thumb"> ${payload ? '✅ đọc được QR' + (tags['59'] ? ` — tên: <b>${esc(tags['59'])}</b>` : '') : ''}${warns.map(x => `<div class="late-text">⚠ ${esc(x)}</div>`).join('')}`;
        } catch (e) { toast(e.message, 'err'); }
      });
      $('#bk-id', ov).addEventListener('click', async () => {
        try { const r = await pickPhoto('private'); if (r) { idPath = r.path; $('#bk-id-st', ov).innerHTML = `✅ đã tải <img src="${r.url}" alt="" class="wk-thumb">`; } }
        catch (e) { toast(e.message, 'err'); }
      });
    },
    actions: [{ label: 'Huỷ', value: null }, { label: mgr ? 'Lưu' : 'Gửi quản lý duyệt', value: 'ok', primary: true,
      validate: v => !v.account_no && !v.qr_path && !v.id_photo_path ? 'Nhập số tài khoản, chọn ảnh QR hoặc ảnh CCCD' : null }],
    read: ov => ({ bank_name: $('#bk-bank', ov).value.trim().toUpperCase(), account_no: $('#bk-acc', ov).value.replace(/\s/g, ''),
      account_holder: $('#bk-holder', ov).value.trim(), qr_path: qr ? qr.path : '', qr_payload: qr ? qr.payload : '',
      warnings: qr ? qr.warnings : qrWarnings('', w, ''), id_photo_path: idPath }),
  });
  if (action !== 'ok') return;
  const bankGiven = data.account_no || data.qr_path;
  if (!bankGiven) { delete data.bank_name; delete data.account_holder; delete data.warnings; }
  if (bankGiven && !data.qr_path) data.warnings = [];
  await act(() => ctx.B.submitWorkerBank(w.id, data), mgr ? `Đã lưu tài khoản của ${w.code}` : bankGiven ? `Đã gửi tài khoản của ${w.code} — chờ quản lý duyệt` : `Đã lưu ảnh CCCD của ${w.code}`);
}

/* ---------- Quản lý duyệt mức lương + in phiếu phê duyệt ---------- */
async function reviewRates() {
  const list = pendingRates(); if (!list.length) return toast('Không có đề xuất nào chờ duyệt');
  const { action, data } = await modal({
    title: `Duyệt mức lương công nhân (${list.length})`, wide: true,
    body: `<div class="table-wrap"><table class="wk-table"><thead><tr><th><input type="checkbox" id="rv-all" checked></th><th>Mã</th><th>Họ tên</th><th>Mảng / chức vụ</th><th class="right">Hiện tại</th><th class="right">Đề xuất</th><th>Người đề xuất</th><th>Ghi chú</th></tr></thead>
      <tbody>${list.map(w => `<tr><td><input type="checkbox" data-rv value="${w.id}" checked></td><td class="mono">${esc(w.code)}</td><td>${esc(w.full_name)}</td>
        <td class="small">${esc(w.division)} · ${esc(w.position || '')}</td><td class="right">${esc(fmtRate(w.daily_rate, w.currency)) || '—'}</td>
        <td class="right"><b>${esc(fmtRate(w.proposed_rate, w.proposed_currency))}</b></td><td class="small">${esc(profName(w.proposed_by))}<br>${esc(fmtDT(w.proposed_at))}${w.proposal_code ? `<br><b>${esc(w.proposal_code)}</b>` : ''}</td>
        <td class="small">${esc(w.proposal_note || '')}</td></tr>`).join('')}</tbody></table></div>
      <label class="f full mt">Ghi chú duyệt / lý do từ chối<input id="rv-note"></label>`,
    onOpen: ov => $('#rv-all', ov).addEventListener('change', e => $$('input[data-rv]', ov).forEach(x => { x.checked = e.target.checked; })),
    actions: [{ label: 'Đóng', value: null }, { label: '✖ Từ chối mục đã chọn', value: 'no', danger: true, validate: v => !v.ids.length ? 'Chưa chọn dòng nào' : !v.note.trim() ? 'Nhập lý do từ chối' : null },
      { label: '✔ Duyệt mục đã chọn', value: 'ok', primary: true, validate: v => !v.ids.length ? 'Chưa chọn dòng nào' : null }],
    read: ov => ({ ids: $$('input[data-rv]:checked', ov).map(x => x.value), note: $('#rv-note', ov).value }),
  });
  if (!action) return;
  const chosen = list.filter(w => data.ids.includes(w.id));
  const ref = await act(() => ctx.B.reviewWorkerRates(data.ids, action === 'ok', data.note), action === 'ok' ? `Đã duyệt ${data.ids.length} mức lương` : `Đã từ chối ${data.ids.length} đề xuất`);
  if (action === 'ok' && ref && typeof ref === 'string') {
    if (await confirmBox('In phiếu phê duyệt', `<p>Đã duyệt theo phiếu <b>${esc(ref)}</b>. In phiếu phê duyệt mức lương để ký?</p>`, '🖨 In phiếu'))
      printApproval(ref, chosen.map(w => ({ ...w, daily_rate: w.proposed_rate, currency: w.proposed_currency })), data.note);
  }
}

async function printDialog() {
  const pend = pendingRates();
  const refs = [...W.list.reduce((m, w) => { if (w.approval_ref) { const x = m.get(w.approval_ref) || { ref: w.approval_ref, date: w.approval_date, n: 0 }; x.n++; m.set(w.approval_ref, x); } return m; }, new Map()).values()]
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.ref.localeCompare(a.ref, 'en', { numeric: true }));
  const days = [...W.list.filter(w => w.daily_rate != null && w.approval_date).reduce((m, w) => { const x = m.get(w.approval_date) || { date: w.approval_date, n: 0, refs: new Set() }; x.n++; if (w.approval_ref) x.refs.add(w.approval_ref); m.set(w.approval_date, x); return m; }, new Map()).values()]
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!pend.length && !refs.length && !days.length) return toast('Chưa có mức lương nào để in phiếu', 'err');
  const { action, data } = await modal({
    title: 'In phiếu phê duyệt mức lương',
    body: `<div class="form">
      ${pend.length ? `<label class="f full chk"><input type="radio" name="pr-kind" value="pending" checked> <span><b>Đề xuất đang chờ duyệt (${pend.length} người)</b> — chọn công nhân đưa vào phiếu</span></label>
      <div class="f full pr-pick">
        <div class="small"><label class="chk"><input type="checkbox" id="pr-all" checked> Chọn tất cả</label> · đã chọn <b id="pr-n">${pend.length}</b>/${pend.length}</div>
        <div class="pr-pick-list" style="max-height:38vh;overflow:auto;border:1px solid var(--line,#ddd);border-radius:6px;padding:4px 8px">
        ${pend.map(w => `<label class="chk" style="display:flex;gap:6px;padding:3px 0"><input type="checkbox" data-pw="${esc(w.id)}" checked>
          <span><b>${esc(w.code)}</b> ${esc(w.full_name)} · ${esc(w.division || '')}${w.position ? ' · ' + esc(w.position) : ''} — ⏳ <b>${esc(fmtRate(w.proposed_rate, w.proposed_currency))}</b>${w.proposal_code ? ` <span class="small muted">(${esc(w.proposal_code)})</span>` : ''}</span></label>`).join('')}
        </div></div>` : ''}
      ${refs.length ? `<label class="f full chk"><input type="radio" name="pr-kind" value="ref" ${pend.length ? '' : 'checked'}> <span><b>In lại phiếu đã duyệt</b></span></label>
      <label class="f full"><select id="pr-ref">${refs.map(r => `<option value="${esc(r.ref)}">${esc(r.ref)} · ${esc(fmtD(r.date))} · ${r.n} người</option>`).join('')}</select></label>` : ''}
      ${days.length ? `<label class="f full chk"><input type="radio" name="pr-kind" value="day" ${pend.length || refs.length ? '' : 'checked'}> <span><b>Theo ngày duyệt</b> — gồm cả mức lương quản lý nhập thẳng</span></label>
      <label class="f full"><select id="pr-day">${days.slice(0, 60).map(d => `<option value="${esc(d.date)}">${esc(fmtD(d.date))} · ${d.n} người${d.refs.size ? ' · ' + esc([...d.refs].join(', ')) : ''}</option>`).join('')}</select></label>` : ''}
      </div><p class="small muted">Phiếu tạo trên Google Sheet trước đây (đến số WR.37) không có trên web.</p>`,
    onOpen: ov => {
      const boxes = $$('input[data-pw]', ov); if (!boxes.length) return;
      const sync = () => { const n = boxes.filter(b => b.checked).length; $('#pr-n', ov).textContent = n; $('#pr-all', ov).checked = n === boxes.length; $('#pr-all', ov).indeterminate = n > 0 && n < boxes.length; };
      $('#pr-all', ov).addEventListener('change', e => { boxes.forEach(b => { b.checked = e.target.checked; }); sync(); });
      boxes.forEach(b => b.addEventListener('change', () => { sync(); const r = ov.querySelector('input[name=pr-kind][value=pending]'); if (r) r.checked = true; }));
    },
    actions: [{ label: 'Huỷ', value: null }, { label: '🖨 In', value: 'ok', primary: true,
      validate: v => v.kind === 'pending' && !v.ids.length ? 'Chọn ít nhất 1 công nhân để in phiếu đề xuất' : null }],
    read: ov => ({ kind: (ov.querySelector('input[name=pr-kind]:checked') || {}).value, ref: ($('#pr-ref', ov) || {}).value, day: ($('#pr-day', ov) || {}).value,
      ids: $$('input[data-pw]:checked', ov).map(b => b.dataset.pw) }),
  });
  if (action !== 'ok') return;
  if (data.kind === 'pending') {
    const sel = pend.filter(w => data.ids.includes(w.id));
    const code = ctx.B.tagRateProposal(sel.map(w => w.id));
    printApproval('', sel.map(w => ({ ...w, daily_rate: w.proposed_rate, currency: w.proposed_currency })), '', true, null, code);
    code.then(c => { sel.forEach(w => { w.proposal_code = c; }); renderTable(); }, e => toast(e.message, 'err'));
  }
  else if (data.kind === 'day') {
    const rows = W.list.filter(w => w.daily_rate != null && w.approval_date === data.day).sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
    const refsOf = [...new Set(rows.map(w => w.approval_ref).filter(Boolean))];
    printApproval(refsOf.length === 1 && rows.every(w => w.approval_ref === refsOf[0]) ? refsOf[0] : '', rows, '', false, data.day);
  } else { const rows = W.list.filter(w => w.approval_ref === data.ref); printApproval(data.ref, rows, rows[0] && rows[0].review_note, false, rows[0] && rows[0].approval_date); }
}

// Phiếu phê duyệt mức lương — cùng giao diện với "In phiếu phê duyệt lương" của công cụ chấm công (/chamcong)
const POS_EN = { 'Tổ trưởng': 'Team leader', 'Đội trưởng': 'Team leader', 'Thợ': 'Skilled worker', 'Phụ': 'Unskilled worker', 'Thợ sắt': 'Ironworker',
  'Thợ điện nước': 'Electrician/Plumber', 'Thợ điện': 'Electrician', 'Thợ mộc': 'Carpenter', 'Thợ sơn': 'Painter', 'Thợ hàn': 'Welder',
  'Đầu bếp': 'Cook', 'Vệ sinh': 'Cleaner', 'Tài xế': 'Driver', 'Bảo vệ': 'Security guard', 'Khác': 'Other' };
const posEn = p => { const k = Object.keys(POS_EN).find(x => norm(x) === norm(p)); return k ? POS_EN[k] : ''; };
function fmtCur(c, v) {
  const n = Number(v); if (v == null || v === '' || !n) return '-';
  if (c === 'USD') return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (c === 'KHR') return n.toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' Riel';
  if (c === 'VND') return n.toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ₫';
  return n.toLocaleString('en-US') + (c ? ' ' + c : '');
}
const driveThumb = u => { const m = String(u || '').match(/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=|thumbnail\?id=)([\w-]{10,})/); return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w200` : ''; };

async function printApproval(ref, rows, note, pending = false, date = null, proposalCode = null) {
  // Mở cửa sổ NGAY trong cú bấm (sau đó mới tải ảnh) để trình duyệt không chặn pop-up
  const win = window.open('', '_blank'); if (!win) return toast('Trình duyệt chặn cửa sổ in — cho phép pop-up rồi thử lại', 'err');
  win.document.write('<!doctype html><meta charset="utf-8"><title>Đang chuẩn bị phiếu…</title><p style="font:14px Arial;padding:20px">Đang chuẩn bị phiếu phê duyệt…</p>');
  const mgr = isMgr();
  let dxl = '';
  if (proposalCode) { try { dxl = await proposalCode; } catch (e) { win.close(); return; } }
  const paths = [...new Set(rows.map(w => w.face_path).filter(Boolean))];
  let urls = {};
  try { for (let i = 0; i < paths.length; i += 100) Object.assign(urls, await ctx.B.workerFileUrls(paths.slice(i, i + 100))); } catch { /* in không ảnh */ }
  const face = w => { const u = w.face_path ? urls[w.face_path] : driveThumb(w.face_link);
    return u ? `<img class="wface" src="${esc(u)}" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<span class=&quot;wface n&quot;>–</span>'">` : '<span class="wface n">–</span>'; };
  const projs = [...new Set(rows.flatMap(w => w.projects || []))];
  const site = W.f.proj && W.f.proj !== '__none' ? S.sites.find(s => s.code === W.f.proj) : (projs.length === 1 ? S.sites.find(s => s.code === projs[0]) : null);
  const projTxt = site ? site.name.toUpperCase() : projs.join(', ') || 'MEKOCONS';
  const d = fmtD(date || todayISO());
  const logo = new URL('icons/logo.png', document.baseURI).href;
  const title = (ref || dxl || (pending ? 'DE_XUAT' : 'DUYET_' + (date || todayISO()))).replace(/[\\/:*?"<>|]/g, '-') + '_PHE_DUYET_LUONG';
  const body = rows.map((w, i) => {
    const cur = W.list.find(x => x.id === w.id) || {};
    const pay = w.payment_method === 'Bank'
      ? `CK / Bank${mgr && W.priv.get(w.id) ? `<small>${esc(W.priv.get(w.id).bank_name || '')} ${esc(W.priv.get(w.id).account_no || '')}</small>` : ''}` : 'Tiền mặt / Cash';
    const was = pending && cur.daily_rate != null ? `<small>hiện tại / now: ${esc(fmtCur(cur.currency, cur.daily_rate))}</small>` : '';
    return `<tr><td class="idx">${i + 1}</td><td>${face(w)}</td><td class="t">${esc(w.code) || '<i>chưa có mã</i>'}</td><td class="t"><b>${esc(w.full_name)}</b></td>
      <td class="t">${esc(w.division || '')}</td><td class="t">${esc(w.position || '')}${posEn(w.position) ? `<small>${posEn(w.position)}</small>` : ''}</td>
      <td class="t">${esc(w.team_leader || '')}</td><td class="n"><b>${esc(fmtCur(w.currency, w.daily_rate))}</b>${was}</td><td class="t">${pay}</td>
      <td class="t">${esc((w.projects || []).join(', '))}</td><td class="t rm">${w.proposal_note ? `<small>${esc(w.proposal_note)}</small>` : ''}</td></tr>`;
  }).join('') || '<tr><td colspan="11" class="empty">Không có công nhân / No workers</td></tr>';
  win.document.open();
  win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Barlow:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{--ink:#22302A;--green:#2F5D46;--green-d:#1F4234;--line:#C9CFC6;--muted:#66736C;--tint:#F1F3EF;
  --head:"Barlow Condensed","Arial Narrow",Arial,sans-serif;--body:Barlow,"Segoe UI",Arial,sans-serif}
*{box-sizing:border-box}body{margin:0;background:#E7EAE4;color:var(--ink);font:14px/1.4 var(--body)}
.sheet{max-width:1500px;margin:18px auto;background:#fff;padding:24px 28px 32px;border-top:6px solid var(--green)}
small{color:var(--muted);font-weight:400}
.head{display:grid;grid-template-columns:130px 1fr 130px;gap:16px;align-items:center;border-bottom:2px solid var(--ink);padding-bottom:12px}
.logo{height:88px;display:flex;align-items:center;justify-content:center}.logo img{max-width:100%;max-height:100%;object-fit:contain}
.title{text-align:center}.title h2{font:700 34px/1 var(--head);margin:0;letter-spacing:1px}
.title .vt{font:600 17px/1.2 var(--head);margin:3px 0 0;color:var(--green-d);letter-spacing:.3px}
.title p{margin:4px 0 0;color:var(--muted)}.co{font:600 15px var(--head);letter-spacing:.5px;color:var(--green-d)}
h3.sec{font:600 18px/1.1 var(--head);margin:22px 0 8px;padding:5px 10px;background:var(--green);color:#fff;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}
h3.sec .vn{font:400 12.5px var(--body);opacity:.85}
.tw{border:1px solid var(--line)}
table{border-collapse:collapse;width:100%;font-size:13px}
th{font:600 12px/1.2 var(--body);background:var(--tint);border:1px solid var(--line);padding:5px 4px;color:var(--green-d);text-align:center;vertical-align:middle;white-space:nowrap}
th small{display:block;font-size:10.5px;font-weight:400}
td{border:1px solid var(--line);padding:0;vertical-align:middle;height:30px}
td.t{padding:3px 6px}td.t small,td.n small{display:block;font-size:10.5px;line-height:1.1}
td.n{text-align:right;padding:3px 6px;white-space:nowrap}td.idx{text-align:center;color:var(--muted);width:30px}
td.rm{width:150px}td.empty{text-align:center;color:var(--muted);padding:12px}
.wface{width:34px;height:34px;object-fit:cover;border-radius:50%;background:#E8ECE6;display:block;margin:2px auto}
.wface.n{display:grid;place-items:center;color:#9AA59F;font-size:10px}
.hint{font-size:12px;color:var(--muted);margin:6px 0 0}
.sigs{display:grid;grid-template-columns:1fr 1fr;gap:22px}
.sig{border:1px solid var(--line);padding:10px 12px;break-inside:avoid}.sig b{font-size:13px;display:block}.sig .r{font-size:12px;color:var(--muted)}
.sig .pad{height:70px;border-bottom:1px solid var(--ink);margin:8px 0}.sig .pv{display:block;text-align:center;margin-top:4px}
tr{break-inside:avoid}thead{display:table-header-group}
@page{size:A4 landscape;margin:8mm}
@media print{body{background:#fff}.sheet{margin:0;max-width:none;padding:0;border-top:4px solid var(--green)}h3.sec,th,.sheet{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body><section class="sheet">
<div class="head"><div class="logo"><img src="${esc(logo)}" alt="MekoCons"></div>
<div class="title"><div class="co">MekoCons E&amp;C Co., LTD</div><h2>WORKER RATE APPROVAL</h2><div class="vt">PHIẾU PHÊ DUYỆT MỨC LƯƠNG CÔNG NHÂN</div>
<p>Project / Dự án: <b>${esc(projTxt)}</b> · ${dxl ? `Số đề xuất / Proposal: <b>${esc(dxl)}</b>` : `Ref: <b>${ref ? esc(ref) : pending ? 'cấp khi duyệt / on approval' : '—'}</b>`} · ${pending ? 'Ngày / Date' : 'Ngày duyệt / Approved'}: <b>${esc(d)}</b></p></div><div></div></div>
<h3 class="sec">Workers <span class="vn">${pending ? 'Công nhân chờ duyệt mức lương' : 'Công nhân đã duyệt mức lương'} – ${rows.length} người</span></h3>
<div class="tw"><table><thead><tr><th>No.</th><th>Ảnh<small>Face</small></th><th>Mã số<small>Code</small></th><th>Họ tên<small>Full name</small></th><th>Mảng<small>Division</small></th>
<th>Chức vụ<small>Position</small></th><th>Tổ trưởng<small>Team leader</small></th><th>${pending ? 'Mức lương đề xuất<small>Proposed daily rate</small>' : 'Mức lương / ngày<small>Daily rate</small>'}</th>
<th>Thanh toán<small>Payment</small></th><th>Dự án<small>Projects</small></th><th style="width:150px">PM ghi chú / sửa<small>PM remark</small></th></tr></thead>
<tbody>${body}</tbody></table></div>
${note ? `<p class="hint">Ghi chú duyệt / Approval note: ${esc(note)}</p>` : ''}
${dxl ? `<p class="hint"><b>Duyệt qua Telegram:</b> gửi phiếu này lên nhóm dự án, ghi số <b>${esc(dxl)}</b>, tag người duyệt (PM / BGĐ / CEO) và <b>@QuillMKC_bot</b>. Người duyệt reply <b>Approve</b> → bot tự duyệt trên web. / Post this sheet to the project group with the proposal number, tag the approver and @QuillMKC_bot; the approver replies Approve.</p>` : ''}
<p class="hint">PM xác nhận mức lương trên. Công nhân chỉ được đưa vào bảng lương sau khi phiếu này được ký; sau khi ký, quản lý bấm Duyệt trên trang Công nhân (web vật tư). / Workers go on payroll only after the PM signs; then a manager approves the rate on the Workers page.</p>
<h3 class="sec">Signatures <span class="vn">Ký xác nhận</span></h3>
<div class="sigs"><div class="sig"><b>Prepared by</b><span class="r">Người lập</span><div class="pad"></div><div class="pv">Họ tên / Name: ..................................................</div><div class="pv">Ngày / Date: ......../......../........</div></div>
<div class="sig"><b>Approved by – Project Manager</b><span class="r">PM phê duyệt</span><div class="pad"></div><div class="pv">Họ tên / Name: ..................................................</div><div class="pv">Ngày / Date: ......../......../........</div></div></div>
</section>
<script>
// Chờ phông chữ + ảnh rồi mới in
Promise.all([document.fonts ? document.fonts.ready : 0, ...[...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))])
  .then(() => setTimeout(() => window.print(), 300));
<\/script></body></html>`);
  win.document.close();
}

/* ---------- Quản lý duyệt tài khoản nhận tiền ---------- */
async function reviewBanks() {
  const list = pendingBanks(); if (!list.length) return toast('Không có tài khoản nào chờ duyệt');
  for (const p of list) {
    const w = W.list.find(x => x.id === p.worker_id); if (!w) continue;
    const b = p.pending || {};
    const qrUrl = b.qr_path ? await signedUrl(b.qr_path) : '';
    const { action, data } = await modal({
      title: `Duyệt tài khoản — ${w.code} ${w.full_name}`, wide: true,
      body: `<div class="wk-bank-review">${qrUrl ? `<img src="${qrUrl}" alt="QR" class="wk-qr">` : '<div class="muted">Không có ảnh QR</div>'}
        <div><p>Ngân hàng: <b>${esc(b.bank_name || '—')}</b><br>Số TK: <b class="mono">${esc(b.account_no || '—')}</b><br>Chủ TK: <b>${esc(b.account_holder || '—')}</b></p>
        <p class="small muted">Gửi bởi ${esc(profName(p.submitted_by))} · ${esc(fmtDT(p.submitted_at))}</p>
        ${(b.warnings || []).map(x => `<p class="late-text">⚠ ${esc(x)}</p>`).join('')}
        ${p.account_no ? `<p class="small">Tài khoản đang dùng: ${esc(p.bank_name || '')} ${esc(p.account_no)} (${esc(p.account_holder || '')})</p>` : ''}</div></div>
        <label class="f full mt">Ghi chú / lý do từ chối<input id="bk-note"></label>`,
      actions: [{ label: 'Để sau', value: 'skip' }, { label: 'Dừng', value: null }, { label: '✖ Từ chối', value: 'no', danger: true, validate: v => !v.note.trim() ? 'Nhập lý do từ chối' : null },
        { label: '✔ Duyệt', value: 'ok', primary: true }],
      read: ov => ({ note: $('#bk-note', ov).value }),
    });
    if (!action) break;
    if (action === 'skip') continue;
    await act(() => ctx.B.reviewWorkerBank(w.id, action === 'ok', data.note), action === 'ok' ? `Đã duyệt tài khoản ${w.code}` : `Đã từ chối tài khoản ${w.code}`);
  }
}

/* ---------- Xuất CSV cho công cụ chấm công ---------- */
function exportCsv() {
  const mgr = isMgr();
  const rows = W.list.filter(w => w.daily_rate != null);   // chưa có mức lương được duyệt → chấm công chưa lấy
  if (!rows.length) return toast('Chưa có công nhân nào có mức lương đã duyệt', 'err');
  const val = w => { const p = (mgr && W.priv.get(w.id)) || {};
    return [w.code, w.full_name, w.division, w.position, w.team_leader, w.daily_rate, w.currency, mdy(w.approval_date), w.status, w.payment_method,
      p.bank_name, p.account_no, p.account_holder, p.qr_link || (p.qr_path ? p.qr_path.split('/').pop() : ''),
      w.face_link || (w.face_path ? w.face_path.split('/').pop() : ''), mgr ? p.id_photo_link || (p.id_photo_path ? p.id_photo_path.split('/').pop() : '') : '',
      (w.projects || []).join(', ')]; };
  const csv = '﻿' + [CSV_HEAD, ...rows.map(val)].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  downloadText(csv, `MKC_DanhSachCongNhan_${todayISO()}.csv`, 'text/csv;charset=utf-8');
  const skipped = W.list.length - rows.length;
  toast(`Đã xuất ${rows.length} công nhân${skipped ? ` (bỏ ${skipped} người chưa có mức lương đã duyệt)` : ''}${mgr ? '' : ' — không kèm tài khoản ngân hàng'}`, 'ok');
}

/* ---------- Nhập 1 lần từ Google Sheet / Excel (quản trị) ---------- */
// "MEKONG DECOR" → MKD: khớp mã dự án, hoặc tên dự án (bỏ dấu, bỏ khoảng trắng) chứa chuỗi đã ghi
function projectCode(v) {
  if (!v) return '';
  const k = norm(v).replace(/[^a-z0-9]/g, '');
  const s = S.sites.find(x => norm(x.code).replace(/[^a-z0-9]/g, '') === k)
    || S.sites.find(x => k.length >= 4 && norm(x.name).replace(/[^a-z0-9]/g, '').includes(k));
  return s ? s.code : v.toUpperCase();
}
const HEAD_MAP = { 'code': 'code', 'full name': 'full_name', 'division': 'division', 'position': 'position', 'team leader': 'team_leader',
  'daily rate': 'daily_rate', 'currency': 'currency', 'approval date': 'approval_date', 'status': 'status', 'payment method': 'payment_method',
  'bank name': 'bank_name', 'account no': 'account_no', 'account holder': 'account_holder', 'qr link': 'qr_link',
  'face photo link': 'face_link', 'id photo link': 'id_photo_link', 'projects': 'projects' };
// Ngày dạng a/b/yyyy: Google Sheet xuất theo ngày/tháng nhưng có ô gõ tháng/ngày → chọn cách hiểu hợp lệ
// gần hôm nay nhất mà không ở tương lai (vd 12/1/2026 xuất ngày 01/12/2026 → 2026-12-01; 03/11/2026 → 2026-11-03).
function toISO(v) {
  const s = String(v ?? '').trim(); if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) {
    const today = todayISO();
    const mk = (d, mo) => { const iso = `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const t = new Date(iso + 'T00:00:00Z'); return t.getUTCMonth() + 1 === mo && t.getUTCDate() === d ? iso : null; };
    const cands = [mk(+m[1], +m[2]), mk(+m[2], +m[1])].filter(Boolean);
    const past = cands.filter(c => c <= today).sort().reverse();
    return past[0] || cands[0] || '';
  }
  if (typeof v === 'number' && v > 20000) return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
  return '';
}
function parseCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.map(r => r.map(c => c.trim()));
}
async function importSheet() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xlsx,.xls,.csv';
  const file = await new Promise(res => { inp.onchange = () => res(inp.files[0]); inp.click(); });
  if (!file) return;
  let table = null;
  try {
    // CSV: đọc thẳng UTF-8 và giữ nguyên chữ (thư viện Excel đọc CSV sai bảng mã và tự đoán ngày kiểu Mỹ)
    const sheets = /\.csv$/i.test(file.name)
      ? [{ name: file.name.replace(/\.csv$/i, ''), rows: parseCsv((await file.text()).replace(/^\ufeff/, '')) }]
      : (await readWorkbook(file)).sheets;
    for (const sh of sheets) {
      const hi = sh.rows.findIndex(r => r.some(c => norm(c) === 'code') && r.some(c => norm(c) === 'full name'));
      if (hi >= 0) { table = { head: sh.rows[hi].map(c => HEAD_MAP[norm(c)] || null), rows: sh.rows.slice(hi + 1), sheet: sh.name }; break; }
    }
  } catch (e) { return toast(e.message, 'err'); }
  if (!table) return toast('Không thấy bảng có cột "Code" và "Full name" (sheet CongNhan)', 'err');
  const rows = table.rows.map(r => {
    const o = {}; table.head.forEach((k, i) => { if (k) o[k] = r[i]; });
    if (!String(o.code || '').trim() || !String(o.full_name || '').trim()) return null;
    o.code = String(o.code).trim().toUpperCase(); o.full_name = String(o.full_name).trim();
    o.daily_rate = o.daily_rate === '' || o.daily_rate == null ? '' : String(o.daily_rate).replace(/[,\s]/g, '');
    o.approval_date = toISO(o.approval_date);
    o.projects = String(o.projects || '').split(/[,;]/).map(x => projectCode(x.trim())).filter(Boolean);
    for (const k of ['division', 'position', 'team_leader', 'currency', 'status', 'payment_method', 'bank_name', 'account_no', 'account_holder', 'qr_link', 'face_link', 'id_photo_link'])
      o[k] = o[k] == null ? '' : String(o[k]).trim();
    return o;
  }).filter(Boolean);
  const dup = rows.map(r => r.code).filter((c, i, a) => a.indexOf(c) !== i);
  if (dup.length) return toast(`Mã số bị trùng trong file: ${[...new Set(dup)].join(', ')}`, 'err');
  const have = new Set(W.list.map(w => w.code));
  const nNew = rows.filter(r => !have.has(r.code)).length;
  if (!await confirmBox('Nhập danh sách công nhân', `<p>Sheet <b>${esc(table.sheet)}</b>: ${rows.length} công nhân — <b>${nNew}</b> thêm mới, <b>${rows.length - nNew}</b> cập nhật theo Mã số.</p>
      <p class="small muted">Mức lương trong file được coi là <b>đã duyệt</b>. Tài khoản ngân hàng và link ảnh / QR được lưu vào phần chỉ quản lý xem được.</p>`, '📥 Nhập')) return;
  let added = 0, updated = 0;
  const ok = await act(async () => {
    for (let i = 0; i < rows.length; i += 100) { const r = await ctx.B.importWorkers(rows.slice(i, i + 100)); added += r.added; updated += r.updated; }
  });
  if (ok) toast(`Đã nhập: ${added} thêm mới, ${updated} cập nhật`, 'ok');
}

Object.assign(ACT, {
  'wk-new': () => workerDialog(null),
  'wk-edit': b => workerDialog(W.list.find(w => w.id === b.dataset.id)),
  'wk-bank': b => bankDialog(W.list.find(w => w.id === b.dataset.id)),
  'wk-review-rates': () => reviewRates(),
  'wk-review-banks': () => reviewBanks(),
  'wk-csv': () => exportCsv(),
  'wk-print': () => printDialog(),
  'wk-import': () => importSheet(),
});
