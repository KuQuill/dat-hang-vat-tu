// Sheet 1 (Thông tin) và Sheet 2 (Đặt hàng)
import { tr } from './i18n.js';
import { S, ctx, ACT, VIEWS, INPUTS, KEY, LS, IDB, DEMO, CONFIG, hooks, $, $$, esc, norm, uid, todayISO, fmtD, fmtDT, fmtN, parseNum, isNet, debounce,
         toast, modal, confirmBox, ROLE, siteByCode, siteById, siteOptions, groupOptions, matchMaterials, MATCH, khoFree, kindOf, D,
         filesToImages, pickFiles, uploadImages, MAX_IMG_PER_PR, parsePaste, canOrder, allocText, allocSum, allocCode, parseAllocText, imgTag, loadVisibleImages, selfApproves, approvalLevel, runAction, profName } from './core.js';

/* ---------- Nháp ---------- */
const newRow = () => ({ key: uid(), name: '', spec: '', unit: '', qty: '', note: '', group: '', material_id: null, code: null, force_new: false, alloc: [] });
const isWS = () => { const s = siteByCode(S.draft.site_code); return !!(s && s.is_workshop); };
function allocCell(r) {
  const a = r.alloc || []; const q = parseNum(r.qty); const sum = allocSum(a);
  const over = q > 0 && sum > q + 1e-9;
  return `<button class="btn sm ${a.length ? '' : 'ghost'} alloc-btn ${over ? 'danger' : ''}" data-act="alloc" data-key="${r.key}" title="Chia số lượng cho các dự án">${a.length ? esc(allocText(a, q > 0 ? q : null)) : '＋ Chọn dự án'}</button>${over ? '<div class="small late-text">Vượt số lượng đặt</div>' : ''}`;
}
function loadDraft() {
  const d = LS.get(KEY.draft, null);
  S.draft = d && Array.isArray(d.rows) ? d : { title: '', site_code: '', category: '', need_date: '', delivery_place: '', receiver_name: '', receiver_phone: '', note: '', rows: [], editing: null };
  for (const k of ['title', 'category', 'delivery_place', 'receiver_name', 'receiver_phone']) if (S.draft[k] == null) S.draft[k] = '';
  if (S.draft.editing === undefined) S.draft.editing = null;
  S.draft.under_500 = !!S.draft.under_500; if (S.draft.server_id === undefined) S.draft.server_id = null;
  if (!S.draft.rows.length) S.draft.rows = [newRow(), newRow(), newRow()];
}
const saveDraft = debounce(() => LS.set(KEY.draft, S.draft), 300);
const saveDraftImages = () => IDB.set(KEY.draftImgs, S.draftImages.map(({ id, row, name, blob, att_id, path }) => ({ id, row, name, blob, att_id, path })));
const imgURL = im => im.blob ? (im._url || (im._url = URL.createObjectURL(im.blob))) : ((S.urlCache.get(im.path) || {}).url || '');
document.addEventListener('app:init', async () => {
  loadDraft();
  const imgs = await IDB.get(KEY.draftImgs);
  if (Array.isArray(imgs)) S.draftImages = imgs.filter(im => im && (im.blob || im.path));
});
document.addEventListener('app:before-render', () => hideAC());

/* =====================================================================
   SHEET 1 — THÔNG TIN
   ===================================================================== */
VIEWS.info = {
  title: 'Thông tin',
  html() {
    const p = S.profile || {}; const d = S.draft;
    if (!d.site_code && p.site_id) { const s = siteById(p.site_id); if (s) { d.site_code = s.code; saveDraft(); } }
    const s = siteByCode(d.site_code);
    return `<div class="grid cols-2">
      <section class="card">
        <h2>🏗 Dự án / công trường</h2>
        <div class="form">
          <label class="f full"><span class="req">Dự án / công trường</span><select data-h="site_code" ${d.editing ? 'disabled' : ''}>${siteOptions(d.site_code, '— Chọn dự án —')}</select></label>
          ${s ? `<dl class="kv full"><dt>Địa chỉ</dt><dd>${esc(s.address || '—')}</dd><dt>Chỉ huy trưởng</dt><dd>${esc(s.manager || '—')}</dd></dl>` : ''}
          <label class="f full">Ghi chú cho phòng vật tư<textarea data-h="note" rows="2">${esc(d.note)}</textarea></label>
        </div>
        <div class="toolbar mt"><span class="muted small">Tự động lưu nháp trên máy</span><span class="spacer"></span>
          ${canOrder() ? '<button class="btn primary" data-act="tab" data-tab="order">Tiếp tục → Khai báo vật tư</button>' : '<span class="small muted">Quyền Phòng vật tư không lập PR</span>'}</div>
      </section>
      <section class="card">
        <h2>👤 Người đặt hàng</h2>
        <div class="form">
          <label class="f">Họ tên<input id="pf-name" value="${esc(p.full_name)}"></label>
          <label class="f">Email đăng nhập<input value="${esc(p.email || S.user.email)}" readonly></label>
          <label class="f">Quyền<input value="${esc(tr(ROLE[p.role] || ''))}" readonly></label>
          <label class="f full">Dự án / công trường của tôi<select id="pf-site">${siteOptions(p.site_id ? (siteById(p.site_id) || {}).code : '')}</select></label>
        </div>
        <p class="small muted">Người cùng công trường được xác nhận nhận hàng thay cho nhau.</p>
        <div class="toolbar"><span class="spacer"></span><button class="btn" data-act="save-profile">Lưu thông tin cá nhân</button></div>
      </section>
      <section class="card">
        <h2>🔑 Đổi mật khẩu</h2>
        <div class="form">
          <label class="f">Mật khẩu mới<input id="pw1" type="password" autocomplete="new-password" placeholder="Tối thiểu 8 ký tự"></label>
          <label class="f">Nhập lại mật khẩu mới<input id="pw2" type="password" autocomplete="new-password"></label>
        </div>
        <div class="toolbar mt"><span class="muted small">Nên đổi mật khẩu công ty cấp ở lần đăng nhập đầu.</span><span class="spacer"></span><button class="btn" data-act="change-pw">Đổi mật khẩu</button></div>
      </section>
      <section class="card">
        <h2>🔄 Đồng bộ & ứng dụng</h2>
        <dl class="kv">
          <dt>Lần cập nhật cuối</dt><dd>${S.lastSync ? esc(fmtDT(S.lastSync)) : 'Chưa đồng bộ'}</dd>
          <dt>Đơn chờ gửi</dt><dd>${S.outbox.length}</dd>
          <dt>Danh mục</dt><dd>${S.materials.length} mã vật tư · ${S.assets.filter(a => a.active !== false).length} tài sản</dd>
          <dt>Phiên bản</dt><dd>v${esc(CONFIG.APP_VERSION)}${DEMO ? ' (demo)' : ''}</dd>
        </dl>
        <p class="muted small">Bấm <b>⟳ Update</b> để gửi đơn đang chờ và tải dữ liệu mới nhất. Khi mất mạng, đơn (kể cả ảnh) được lưu lại và tự gửi khi có mạng.</p>
        <p class="muted small">📱 Cài lên điện thoại: mở trang bằng Chrome/Safari → menu → <b>Thêm vào màn hình chính</b>.</p>
        ${DEMO ? '<button class="btn sm danger" data-act="demo-reset">Xoá dữ liệu demo, tạo lại từ đầu</button>' : ''}
      </section>
    </div>`;
  },
};

Object.assign(ACT, {
  'save-profile': async () => {
    try {
      await ctx.B.updateProfile({ full_name: $('#pf-name').value, phone: (S.profile || {}).phone || '', site_code: $('#pf-site').value });
      await hooks.pull(); toast('Đã lưu thông tin cá nhân', 'ok'); hooks.render();
    } catch (e) { toast(isNet(e) ? 'Không có kết nối mạng' : e.message, 'err'); }
  },
  'change-pw': async () => {
    const a = $('#pw1').value, b = $('#pw2').value;
    if (a.length < 8) return toast('Mật khẩu tối thiểu 8 ký tự', 'err');
    if (a !== b) return toast('Hai lần nhập mật khẩu không khớp', 'err');
    try { await ctx.B.changePassword(a); $('#pw1').value = $('#pw2').value = ''; toast('Đã đổi mật khẩu', 'ok'); }
    catch (e) { toast(isNet(e) ? 'Không có kết nối mạng' : e.message, 'err'); }
  },
});

/* ---------- Người đặt hàng (PR lập hộ) ---------- */
const isBot = () => !!(S.profile && S.profile.is_bot);
const reqProfiles = () => S.profiles.filter(p => p.active !== false && !p.is_bot && p.full_name);
const reqLabel = p => reqProfiles().filter(x => norm(x.full_name) === norm(p.full_name)).length > 1 ? `${p.full_name} (${p.email})` : p.full_name;
// '' → chính người đang đăng nhập; trùng tên tài khoản → {id}; còn lại → {name}
function resolveReq(txt) {
  const t = String(txt || '').trim(); if (!t) return { self: true };
  const n = norm(t); const list = reqProfiles();
  const hit = list.filter(p => norm(reqLabel(p)) === n || norm(p.email || '') === n);
  const byName = hit.length ? hit : list.filter(p => norm(p.full_name) === n);
  if (byName.length === 1) return byName[0].id === S.user.id ? { self: true } : { id: byName[0].id, name: byName[0].full_name };
  if (byName.length > 1) return { ambiguous: true, name: t };
  return { name: t, noAccount: true };
}
const onBehalfDraft = d => { const r = resolveReq(d.req_name); return isBot() || !r.self; };
function reqHint(d) {
  const r = resolveReq(d.req_name);
  if (r.self) return isBot() ? '<span class="late-text">Tài khoản bot phải chọn người đặt hàng (người yêu cầu).</span>'
    : `<span class="muted">Để trống = chính bạn (${esc(profName(S.user.id))}).</span>`;
  if (r.ambiguous) return '<span class="late-text">Có nhiều tài khoản cùng tên — chọn trong danh sách gợi ý (kèm email).</span>';
  return `${r.id ? `<span class="ok-text">✓ Có tài khoản trên web</span>` : '<span class="warn-text">Chưa có tài khoản — ghi theo họ tên</span>'} · <b>PR lập hộ</b>: bạn là người nhập liệu, PR luôn <b>chờ duyệt</b>.`;
}

/* =====================================================================
   SHEET 2 — ĐẶT HÀNG
   ===================================================================== */
function availText(r) {
  const q = parseNum(r.qty);
  if (r.material_id) {
    const m = D().mat.get(r.material_id); const free = khoFree(r.material_id); const unit = m ? m.unit : '';
    const tc = kindOf(r.material_id) === 'tung_cai';
    if (!(q > 0)) return `<span class="muted">Kho tổng còn trống: <b>${fmtN(free)}</b> ${esc(unit)}${tc ? ' (tài sản)' : ''}</span>`;
    if (q <= free) return `<span class="ok-text">✓ Kho tổng đủ (còn trống ${fmtN(free)} ${esc(unit)})</span>`;
    return `<span class="warn-text">⚠ Kho tổng còn ${fmtN(free)} → <b>cần mua mới ${fmtN(q - free)} ${esc(unit)}</b></span>`;
  }
  return r.name.trim() ? `<span class="warn-text">🛒 Chưa có trong kho → cần mua mới</span>` : '';
}
function rowStatus(r) {
  if (r.material_id) {
    const m = D().mat.get(r.material_id);
    return `<span class="badge b-green">✓ ${esc(m ? m.code : r.code)}</span><div class="small" data-av>${availText(r)}</div>`;
  }
  if (!r.name.trim()) return '';
  if (!r.force_new) {
    const best = matchMaterials(r.name + ' ' + r.spec, 1, MATCH)[0];
    if (best) return `<span class="badge b-amber">≈ Gần giống</span> <button class="linkbtn" data-act="pick-best" data-key="${r.key}" data-id="${best.m.id}">${esc(best.m.code)} ${esc(best.m.name)}</button>
      <div class="small muted">hoặc <button class="linkbtn" data-act="force-new" data-key="${r.key}">tạo mã mới</button></div>`;
  }
  const g = r.group || guessGroup(r.name + ' ' + r.spec); const gg = S.groups.find(x => x.code === g);
  return `<span class="badge b-blue">🆕 Mã mới tự động</span>
    <div class="grp"><select data-f="group" aria-label="Nhóm vật tư">${groupOptions(r.group, `Tự đoán: ${g}${gg ? ' — ' + gg.name : ''}`)}</select></div><div class="small" data-av>${availText(r)}</div>`;
}
function rowHTML(r, i) {
  const locked = !!r.material_id;
  const nImg = S.draftImages.filter(im => im.row === r.key).length;
  return `<tr data-row="${r.key}">
    <td class="c-idx">${i + 1}</td>
    <td class="c-code mono" data-code="${r.key}">${codeCell(r)}</td>
    <td class="c-name"><span class="mlabel">Tên vật tư</span><input data-f="name" value="${esc(r.name)}" placeholder="Gõ tên hoặc mã vật tư…" autocomplete="off"></td>
    <td class="c-spec"><span class="mlabel">Quy cách</span><input data-f="spec" value="${esc(r.spec)}" ${locked ? 'readonly' : ''}></td>
    <td class="c-unit"><span class="mlabel">ĐVT</span><input data-f="unit" value="${esc(r.unit)}" ${locked ? 'readonly' : ''}></td>
    <td class="c-qty"><span class="mlabel">Số lượng</span><input data-f="qty" value="${esc(r.qty)}" inputmode="decimal" class="right"></td>
    ${isWS() ? `<td class="c-alloc" data-alloc="${r.key}"><span class="mlabel">Dùng cho dự án</span>${allocCell(r)}</td>` : ''}
    <td class="c-note"><span class="mlabel">Ghi chú / link sản phẩm</span><input data-f="note" value="${esc(r.note)}" placeholder="Ghi chú / link sản phẩm" title="Dán link sản phẩm (https://…) để phòng vật tư mở được, link cũng bấm được trong file PDF"></td>
    <td class="c-st rowstat" data-st>${rowStatus(r)}</td>
    <td class="nowrap"><button class="btn sm ghost" data-act="ins-row" data-key="${r.key}" title="Chèn 1 dòng mới vào phía trên dòng này" aria-label="Chèn dòng phía trên">＋</button>
      <button class="btn sm ghost" data-act="add-img" data-key="${r.key}" title="Ảnh cho dòng này">📷${nImg ? `<span class="imgcount">${nImg}</span>` : ''}</button>
      <button class="btn sm ghost danger" data-act="del-row" data-key="${r.key}" title="Xoá dòng">✕</button></td>
  </tr>`;
}
function draftThumbsHTML() {
  if (!S.draftImages.length) return '<div class="muted small mt">Chưa có ảnh. Có thể chụp ảnh mẫu vật tư, bản vẽ, hiện trạng… để phòng vật tư dễ xử lý.</div>';
  const idx = new Map(S.draft.rows.map((r, i) => [r.key, i + 1]));
  const rowOpts = sel => `<option value="">Ảnh chung</option>${S.draft.rows.map((r, i) => r.name.trim() || r.material_id ? `<option value="${r.key}" ${r.key === sel ? 'selected' : ''}>Dòng ${i + 1}${r.name ? ' · ' + esc(r.name.slice(0, 22)) : ''}</option>` : '').join('')}`;
  const old = S.draftImages.filter(im => im.att_id).length;
  return `${old ? `<div class="small muted mt">${old} ảnh đã gửi trước — bấm ✕ để gỡ, đổi dòng ở ô chọn dưới ảnh. Ảnh gỡ sẽ bị xoá khỏi PR khi bấm <b>Gửi lại PR đã sửa</b>.</div>` : ''}
    <div class="thumbs">${S.draftImages.map(im => `<figure class="thumb${im.att_id ? ' old' : ''}">${im.blob
        ? `<img src="${imgURL(im)}" alt="${esc(im.name)}" data-act="view-local" data-id="${im.id}">`
        : imgTag(im.path, im.name || '')}
      <figcaption><select data-imgrow="${im.id}" aria-label="Ảnh thuộc dòng">${rowOpts(im.row)}</select>${im.att_id ? ' <span class="badge b-gray">đã gửi</span>' : ''}</figcaption>
      <button class="x" data-act="del-img" data-id="${im.id}" title="Bỏ ảnh">✕</button></figure>`).join('')}</div>`;
}
VIEWS.order = {
  title: 'Đặt hàng',
  show: () => canOrder(),
  after() { if (S.draftImages.some(im => !im.blob && im.path)) loadVisibleImages(); if (!S.draft.editing && S.serverDrafts == null) loadServerDrafts(); },
  html() {
    const d = S.draft; const s = siteByCode(d.site_code);
    const ed = d.editing;
    return `${ed ? '' : serverDraftsHTML()}<section class="card mb">
        ${d.server_id ? `<div class="edit-banner">💾 Đang mở bản <b>lưu tạm</b>${d.server_saved ? ` (lưu lúc ${esc(fmtDT(d.server_saved))})` : ''} — bấm <b>Lưu tạm</b> để cập nhật bản này, hoặc gửi PR khi xong. <button class="btn sm" data-act="draft-detach">Tách thành bản mới</button></div>` : ''}
        ${ed ? `<div class="edit-banner">✏ Đang sửa <b class="mono">${esc(ed.pr_no)}</b> — gửi lại sẽ thành <b class="mono">${esc(ed.base_no)}.R${ed.revision + 1}</b> và chờ duyệt lại.
          <button class="btn sm" data-act="cancel-edit">Huỷ sửa</button></div>` : ''}
        <div class="form">
          <label class="f"><span class="req">Hạng mục thi công</span><select data-h="category" ${ed ? 'disabled' : ''}>${catOptions(d.category)}</select></label>
          <label class="f"><span class="req">Ngày cần có hàng</span><input type="date" data-h="need_date" min="${todayISO()}" value="${esc(d.need_date)}"></label>
          <label class="f full"><span class="req">Nơi nhận hàng</span><input data-h="delivery_place" value="${esc(d.delivery_place)}" placeholder="vd: Kho tạm cổng số 2, dự án SSD"></label>
          <label class="f"><span class="req">Người nhận hàng</span><input data-h="receiver_name" value="${esc(d.receiver_name)}" placeholder="Họ tên người nhận"></label>
          <label class="f"><span class="req">SĐT người nhận</span><input data-h="receiver_phone" value="${esc(d.receiver_phone)}" inputmode="tel" placeholder="vd: 0901 234 567"></label>
          <label class="f full"><span class="${isBot() ? 'req' : ''}">Người đặt hàng (người yêu cầu)</span><input data-h="req_name" list="dl-req" value="${esc(d.req_name || '')}" autocomplete="off" placeholder="${isBot() ? 'Chọn người yêu cầu hoặc gõ họ tên' : 'Để trống nếu bạn tự đặt; lập hộ thì chọn / gõ tên người yêu cầu'}">
            <datalist id="dl-req">${reqProfiles().map(p => `<option value="${esc(reqLabel(p))}"></option>`).join('')}</datalist><span class="small" id="req-hint">${reqHint(d)}</span></label>
          <label class="f full">Diễn giải (không bắt buộc)<input data-h="title" value="${esc(d.title)}" maxlength="200" placeholder="vd: Ống cấp nước tầng 3"></label>
          <label class="f full chk u500"><input type="checkbox" data-h="under_500" ${d.under_500 ? 'checked' : ''}> <span><b>Giá trị dưới 500 USD</b> (tạm tính) — PR có tick: trưởng phòng được duyệt; không tick: cần PM dự án / ban giám đốc duyệt.${selfApproves(d.under_500) && !onBehalfDraft(d) ? ' <span class="badge b-blue">⚡ Bạn có quyền duyệt PR này — gửi là tự duyệt</span>' : ''}</span></label>
        </div>
        <div class="prcode mt" id="pr-code">${prCodeHTML()}</div>
        ${isWS() ? `<div class="ws-note mt">🏭 <b>Đặt hàng cho xưởng</b> — mỗi dòng bấm <b>＋ Chọn dự án</b> để chia số lượng cho các dự án sẽ dùng (có thể nhiều dự án). Phần chưa chia được tính là <i>dự phòng xưởng</i>.${allocSummaryHTML()}</div>` : ''}
        <div class="toolbar mt">
          <div class="small">Dự án: <b>${s ? esc(s.code + ' — ' + s.name) : '<span class="late-text">chưa chọn</span>'}</b>
            &nbsp;<button class="linkbtn" data-act="tab" data-tab="info">Đổi dự án</button></div>
          <span class="spacer"></span><span class="small muted">✓ có trong kho · ≈ gần giống · 🆕 mã mới · 🛒 cần mua mới</span>
        </div>
      </section>
      <div class="table-wrap"><table class="order-table">
        <thead><tr><th>#</th><th>Mã vật tư</th><th>Tên vật tư <span class="req"></span></th><th>Quy cách</th><th>ĐVT</th><th class="right">Số lượng <span class="req"></span></th>${isWS() ? '<th>Dùng cho dự án</th>' : ''}<th>Ghi chú</th><th>Mã / tồn kho tổng</th><th></th></tr></thead>
        <tbody id="rows">${d.rows.map(rowHTML).join('')}</tbody>
      </table></div>
      <div class="toolbar mt">
        <button class="btn" data-act="add-row">＋ Thêm dòng</button>
        <button class="btn" data-act="paste">📋 Dán từ Excel</button>
        <button class="btn danger" data-act="clear-rows">Xoá hết</button>
      </div>
      <section class="card mt">
        <div class="toolbar"><h3>📷 Hình ảnh đính kèm</h3><span class="muted small">Tối đa ${MAX_IMG_PER_PR} ảnh, tự động nén. Ảnh theo từng dòng: bấm 📷 ở cuối dòng.</span>
          <span class="spacer"></span><button class="btn" data-act="add-img">＋ Thêm ảnh chung</button></div>
        <div id="draft-thumbs">${draftThumbsHTML()}</div>
      </section>
      <div class="toolbar mt">
        <span class="small muted">Nháp (kể cả ảnh) tự lưu trên máy này. Bấm <b>💾 Lưu tạm</b> để lưu lên hệ thống, mở lại được trên máy khác. Phần kho tổng không đủ sẽ được phòng vật tư lập đề xuất mua.</span><span class="spacer"></span>
        ${d.editing ? '' : '<button class="btn" data-act="draft-save" id="btn-draft">💾 Lưu tạm</button>'}
        <button class="btn primary" data-act="submit" id="btn-submit">${d.editing ? 'Gửi lại PR đã sửa' : 'Gửi đơn hàng (PR)'}</button>
      </div>`;
  },
};
function refreshRow(key) {
  const r = S.draft.rows.find(x => x.key === key); const tr = $(`tr[data-row="${key}"]`);
  if (!r || !tr) return;
  const tmp = document.createElement('tbody'); tmp.innerHTML = rowHTML(r, S.draft.rows.indexOf(r));
  tr.replaceWith(tmp.firstElementChild);
}
function refreshRowStatus(key) { const r = S.draft.rows.find(x => x.key === key); const td = $(`tr[data-row="${key}"] [data-st]`); if (r && td) td.innerHTML = rowStatus(r); }
function refreshAvail(key) { const r = S.draft.rows.find(x => x.key === key); const el = $(`tr[data-row="${key}"] [data-av]`); if (r && el) el.innerHTML = availText(r); }
const refreshDraftThumbs = () => { const el = $('#draft-thumbs'); if (el) { el.innerHTML = draftThumbsHTML(); loadVisibleImages(); } };
function pickMaterial(key, id) {
  const r = S.draft.rows.find(x => x.key === key); const m = D().mat.get(id);
  if (!r || !m) return;
  Object.assign(r, { material_id: m.id, code: m.code, name: m.name, spec: m.spec || '', unit: m.unit, force_new: false, group: '' });
  saveDraft(); refreshRow(key); refreshCodes();
  const q = $(`tr[data-row="${key}"] [data-f="qty"]`); if (q) q.focus();
}

/* Gợi ý vật tư khi gõ */
const AC = { input: null, key: null, list: [], idx: -1 };
function showAC(input, key) {
  const q = input.value.trim(); const el = $('#ac');
  if (q.length < 2) return hideAC();
  AC.list = matchMaterials(q, 8, 0.25); AC.input = input; AC.key = key; AC.idx = -1;
  if (!AC.list.length) return hideAC();
  el.innerHTML = AC.list.map(({ m }, i) => `<div class="ac-item" data-i="${i}" role="option"><b class="mono">${esc(m.code)}</b> ${esc(m.name)}
      <div class="meta">${esc(m.spec || '')}${m.spec ? ' · ' : ''}${esc(m.unit)} · Kho tổng trống: <b>${fmtN(khoFree(m.id))}</b></div></div>`).join('');
  const r = input.getBoundingClientRect();
  el.style.left = (r.left + window.scrollX) + 'px'; el.style.top = (r.bottom + window.scrollY + 2) + 'px';
  el.style.width = Math.max(r.width, 340) + 'px'; el.style.display = 'block';
}
function hideAC() { const el = $('#ac'); if (el) el.style.display = 'none'; AC.input = null; AC.list = []; AC.idx = -1; }
function moveAC(d) {
  if (!AC.list.length) return;
  AC.idx = (AC.idx + d + AC.list.length) % AC.list.length;
  $$('#ac .ac-item').forEach((x, i) => x.classList.toggle('sel', i === AC.idx));
  const sel = $('#ac .ac-item.sel'); if (sel) sel.scrollIntoView({ block: 'nearest' });
}
document.addEventListener('mousedown', e => {
  const it = e.target.closest('.ac-item');
  if (it) { e.preventDefault(); const x = AC.list[+it.dataset.i]; if (x) pickMaterial(AC.key, x.m.id); hideAC(); }
});
document.addEventListener('keydown', e => {
  if (e.target.dataset && e.target.dataset.f === 'name' && $('#ac').style.display === 'block') {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveAC(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveAC(-1); }
    else if (e.key === 'Enter' && AC.idx >= 0) { e.preventDefault(); pickMaterial(AC.key, AC.list[AC.idx].m.id); hideAC(); }
    else if (e.key === 'Escape') hideAC();
  }
});
document.addEventListener('focusout', e => { if (e.target.dataset && e.target.dataset.f === 'name') setTimeout(() => { if (document.activeElement !== AC.input) hideAC(); }, 120); });
window.addEventListener('resize', hideAC);

INPUTS.push(e => {
  const t = e.target;
  if (t.dataset && t.dataset.imgrow) {
    const im = S.draftImages.find(x => x.id === t.dataset.imgrow); if (!im) return true;
    const prev = im.row; im.row = t.value || null; saveDraftImages();
    if (e.type === 'change') { refreshDraftThumbs(); for (const k of [prev, im.row]) if (k) refreshRow(k); }
    return true;
  }
  const tr = t.closest('tr[data-row]');
  if (tr && t.dataset.f) {
    const r = S.draft.rows.find(x => x.key === tr.dataset.row); if (!r) return true;
    const f = t.dataset.f;
    if (f === 'name') {
      r.name = t.value;
      if (r.material_id && e.type === 'input') { r.material_id = null; r.code = null; $$('[data-f="spec"],[data-f="unit"]', tr).forEach(x => x.readOnly = false); }
      r.force_new = false;
      if (e.type === 'input') showAC(t, r.key);
    } else r[f] = t.value;
    saveDraft();
    if (f === 'name' || f === 'spec' || f === 'group') { if (f !== 'group') refreshRowStatus(r.key); refreshCodes(); }
    if (f === 'qty') { refreshAvail(r.key); const ac = $(`[data-alloc="${r.key}"]`); if (ac) ac.innerHTML = allocCell(r); }
    return true;
  }
  if (t.dataset.h) {
    S.draft[t.dataset.h] = t.type === 'checkbox' ? t.checked : t.value; saveDraft();
    if (t.dataset.h === 'under_500') { const b = t.closest('label').querySelector('.badge'); const on = selfApproves(t.checked) && !onBehalfDraft(S.draft); if (on && !b) t.nextElementSibling.insertAdjacentHTML('beforeend', ' <span class="badge b-blue">⚡ Bạn có quyền duyệt PR này — gửi là tự duyệt</span>'); else if (!on && b) b.remove(); }
    if (t.dataset.h === 'req_name') {
      const h = $('#req-hint'); if (h) h.innerHTML = reqHint(S.draft);
      const cb = $('[data-h="under_500"]'); if (cb) { const b = cb.closest('label').querySelector('.badge'); const on = selfApproves(cb.checked) && !onBehalfDraft(S.draft);
        if (on && !b) cb.nextElementSibling.insertAdjacentHTML('beforeend', ' <span class="badge b-blue">⚡ Bạn có quyền duyệt PR này — gửi là tự duyệt</span>'); else if (!on && b) b.remove(); }
    }
    if (t.dataset.h === 'site_code' && e.type === 'change') hooks.render();
    if (t.dataset.h === 'category') { S.draft.pr_seq = ''; saveDraft(); refreshPrCode(); }
    if (t.dataset.h === 'pr_seq') { const h = $('#pr-seq-hint'); if (h) h.innerHTML = prSeqHint(); }
    return true;
  }
  return false;
});

async function addDraftImages(rowKey) {
  const room = MAX_IMG_PER_PR - S.draftImages.length;
  if (room <= 0) return toast(`Tối đa ${MAX_IMG_PER_PR} ảnh cho một PR`, 'err');
  let files = await pickFiles(true);
  if (files.length > room) { toast(`Chỉ thêm được ${room} ảnh nữa`, 'err'); files = files.slice(0, room); }
  const imgs = await filesToImages(files, { row: rowKey || null });
  if (!imgs.length) return;
  S.draftImages.push(...imgs); saveDraftImages();
  refreshDraftThumbs(); if (rowKey) refreshRow(rowKey);
}

async function pasteFromExcel() {
  const { action, data } = await modal({
    title: 'Dán danh sách vật tư từ Excel',
    body: `<p class="muted small">Copy các cột theo thứ tự: <b>Tên vật tư (hoặc mã) · Quy cách · ĐVT · Số lượng · Ghi chú${isWS() ? ' · Dùng cho dự án' : ''}</b> rồi dán vào ô dưới.${isWS() ? ' Cột dự án ghi dạng <span class="mono">SSD:60; TTN:40</span>.' : ''}</p>
           <textarea id="paste-box" rows="10" placeholder="Thép thanh vằn D16\tCB400\ttấn\t5"></textarea>`,
    actions: [{ label: 'Huỷ', value: null }, { label: 'Thêm vào đơn', value: 'ok', primary: true }],
    read: ov => $('#paste-box', ov).value,
  });
  if (action !== 'ok' || !data.trim()) return;
  const rows = parsePaste(data);
  S.draft.rows = S.draft.rows.filter(r => r.name.trim() || String(r.qty).trim());
  for (const c of rows) {
    const r = newRow(); Object.assign(r, { name: c[0] || '', spec: c[1] || '', unit: c[2] || '', qty: c[3] || '', note: c[4] || '' });
    if (isWS() && c[5]) { const pa = parseAllocText(c[5]); r.alloc = pa.alloc.filter(a => { const s = siteByCode(a.site); return s && !s.is_workshop && s.active !== false; }); }
    const exact = S.materials.find(m => m.code.toLowerCase() === r.name.toLowerCase());
    if (exact) Object.assign(r, { material_id: exact.id, code: exact.code, name: exact.name, spec: exact.spec || '', unit: r.unit || exact.unit });
    S.draft.rows.push(r);
  }
  saveDraft(); hooks.render(); toast(`Đã thêm ${rows.length} dòng`, 'ok');
}

async function submitOrder() {
  const d = S.draft; const errs = [];
  if (!siteByCode(d.site_code)) errs.push('Chưa chọn dự án / công trường (Sheet 1)');
  if (!d.category) errs.push('Chưa chọn hạng mục thi công');
  if (!d.delivery_place.trim()) errs.push('Chưa nhập nơi nhận hàng');
  if (!d.receiver_name.trim()) errs.push('Chưa nhập tên người nhận hàng');
  if (!d.receiver_phone.trim()) errs.push('Chưa nhập số điện thoại người nhận');
  else if (!/^[0-9 +().-]{8,20}$/.test(d.receiver_phone.trim())) errs.push('Số điện thoại người nhận không hợp lệ');
  if (!d.need_date) errs.push('Chưa chọn ngày cần có hàng');
  else if (d.need_date < todayISO()) errs.push('Ngày cần có hàng đã qua');
  const rows = d.rows.filter(r => r.name.trim() || String(r.qty).trim());
  if (!rows.length) errs.push('Chưa có dòng vật tư nào');
  rows.forEach((r, i) => {
    const q = parseNum(r.qty);
    if (!r.name.trim()) errs.push(`Dòng ${i + 1}: thiếu tên vật tư`);
    if (q == null || Number.isNaN(q) || q <= 0) errs.push(`Dòng ${i + 1}: số lượng không hợp lệ`);
    if (r.material_id && kindOf(r.material_id) === 'tung_cai' && q > 0 && !Number.isInteger(q)) errs.push(`Dòng ${i + 1}: tài sản/thiết bị phải đặt số nguyên`);
    if (isWS() && q > 0 && allocSum(r.alloc) > q + 1e-9) errs.push(`Dòng ${i + 1}: tổng chia cho các dự án (${fmtN(allocSum(r.alloc))}) vượt số lượng đặt (${fmtN(q)})`);
  });
  const showErrs = async list => {
    await modal({ title: 'Đơn hàng chưa đủ thông tin', body: `<ul>${list.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`, actions: [{ label: 'Đã hiểu', value: 'ok', primary: true }] });
    if (list.some(e => e.includes('Sheet 1'))) { S.tab = 'info'; hooks.render(); }
  };
  const rq = resolveReq(d.req_name);
  if (rq.self && isBot()) errs.push('Tài khoản bot phải ghi Người đặt hàng (người yêu cầu) — chọn tài khoản hoặc gõ họ tên');
  if (rq.ambiguous) errs.push(`Người đặt hàng “${rq.name}”: có nhiều tài khoản cùng tên — chọn trong danh sách gợi ý (kèm email)`);
  if (errs.length) return showErrs(errs);

  const seqTxt = String(d.pr_seq || '').trim();
  if (!d.editing && seqTxt && !(/^\d{1,3}$/.test(seqTxt) && +seqTxt >= 1)) return showErrs(['Số thứ tự PR chỉ gồm chữ số từ 1 đến 999']);
  const noUnit = rows.map((r, i) => (!r.material_id && !r.unit.trim()) ? `Dòng ${i + 1}: vật tư mới “${r.name.trim()}” cần có đơn vị tính` : null).filter(Boolean);
  if (noUnit.length) return showErrs(noUnit);

  // Kiểm tra lại cả PR trước khi gửi. Dòng gần giống vật tư trong kho: người đặt tự chọn — không chọn sẵn mã khác tên
  const exactOf = r => { const n = norm(r.name), sp = norm(r.spec || ''); return S.materials.find(m => m.active !== false && norm(m.name) === n && norm(m.spec || '') === sp); };
  const rv = rows.map(r => {
    const list = r.material_id || r.force_new ? [] : matchMaterials(r.name + ' ' + r.spec, 5, MATCH).map(x => x.m);
    const ex = list.length ? exactOf(r) : null; if (ex && !list.includes(ex)) list.unshift(ex);
    return { r, list, pre: ex ? ex.id : '' };
  });
  const qtyTxt = r => `${fmtN(parseNum(r.qty))} ${esc(r.unit || '')}`;
  const rvLine = ({ r, list, pre }, i) => {
    const m = r.material_id && D().mat.get(r.material_id);
    if (m) return `<div class="rv-line"><span class="rv-no">${i + 1}</span><span class="rv-main"><b class="mono">${esc(m.code)}</b> ${esc(m.name)}${m.spec ? ` <span class="muted">${esc(m.spec)}</span>` : ''}</span><span class="rv-qty">${qtyTxt(r)}</span></div>`;
    if (!list.length) return `<div class="rv-line"><span class="rv-no">${i + 1}</span><span class="rv-main"><span class="badge b-blue">🆕 Mã mới</span> ${esc(r.name)}${r.spec ? ` <span class="muted">${esc(r.spec)}</span>` : ''}</span><span class="rv-qty">${qtyTxt(r)}</span></div>`;
    return `<div class="resolve rv-pick"><div class="rv-line"><span class="rv-no">${i + 1}</span><span class="rv-main">Bạn gõ: <b>“${esc(r.name)}${r.spec ? ' ' + esc(r.spec) : ''}”</b> — giống vật tư đã có trong kho, chọn đúng loại:</span><span class="rv-qty">${qtyTxt(r)}</span></div>
      <label><input type="radio" name="rs-${r.key}" value="__new"><span>🆕 <b>Giữ đúng tên tôi gõ</b> — tạo mã mới</span></label>
      ${list.map(x => `<label><input type="radio" name="rs-${r.key}" value="${x.id}" ${x.id === pre ? 'checked' : ''}>
        <span><b class="mono">${esc(x.code)}</b> ${esc(x.name)} <span class="muted">${esc(x.spec || '')} · ${esc(x.unit)} · kho trống ${fmtN(khoFree(x.id))}</span></span></label>`).join('')}</div>`;
  };
  const picks = rv.filter(x => x.list.length);
  const { action: rvAct, data: rvData } = await modal({
    title: d.editing ? `Kiểm tra trước khi gửi lại ${d.editing.pr_no}` : 'Kiểm tra PR trước khi gửi',
    wide: true,
    body: `<p class="small">👤 Người đặt hàng: <b>${esc(rq.self ? profName(S.user.id) : rq.name)}</b>${rq.self ? '' : ` <span class="muted">(lập hộ — người nhập liệu: ${esc(profName(S.user.id))}; PR sẽ chờ duyệt)</span>`}<br>Dự án <b>${esc(d.site_code)}</b> · cần ngày <b>${esc(fmtD(d.need_date))}</b> · ${rows.length} dòng${S.draftImages.length ? ` · ${S.draftImages.length} ảnh` : ''}${d.under_500 ? ' · <span class="badge b-green">≤ 500 USD</span>' : ''}</p>
      ${picks.length ? `<p class="warn-text small">⚠ ${picks.length} dòng giống vật tư đã có trong kho — chọn mã đúng, hoặc <b>Giữ đúng tên tôi gõ</b> nếu là vật tư khác.</p>` : ''}
      <div class="rv-list">${rv.map(rvLine).join('')}</div>
      <p class="small muted mt">Cần sửa tên, số lượng, thêm / bớt dòng: bấm <b>← Quay lại sửa</b>, nội dung đang nhập được giữ nguyên.</p>`,
    actions: [{ label: '← Quay lại sửa', value: null }, { label: d.editing ? 'Gửi lại PR' : 'Gửi PR', value: 'ok', primary: true,
      validate: v => { const miss = picks.filter(x => !v[x.r.key]).map(x => rows.indexOf(x.r) + 1); return miss.length ? `Dòng ${miss.join(', ')}: chưa chọn mã vật tư (hoặc “Giữ đúng tên tôi gõ”)` : null; } }],
    read: ov => Object.fromEntries(picks.map(({ r }) => [r.key, ($(`input[name="rs-${r.key}"]:checked`, ov) || {}).value])),
  });
  if (rvAct !== 'ok') return;
  for (const { r } of picks) {
    const v = rvData[r.key];
    if (v === '__new') r.force_new = true;
    else if (v) { const m = D().mat.get(v); Object.assign(r, { material_id: m.id, code: m.code, name: m.name, spec: m.spec || '', unit: r.unit || m.unit, force_new: false }); }
  }
  if (picks.length) { saveDraft(); $$('#rows tr[data-row]').forEach(tr => refreshRow(tr.dataset.row)); }
  const payload = {
    pr_seq: !d.editing && seqTxt ? +seqTxt : null,
    under_500: !!d.under_500,
    // tự đặt → gửi chính mình (máy chủ bỏ qua nếu trùng người nhập liệu; người yêu cầu sửa PR lập hộ vẫn giữ tên mình)
    requested_for: rq.self ? S.user.id : (rq.id || null), requested_for_name: !rq.self && !rq.id ? rq.name : null,
    title: d.title.trim(), site_code: d.site_code, category: d.category, need_date: d.need_date, note: d.note, delivery_place: d.delivery_place.trim(), receiver_name: d.receiver_name.trim(), receiver_phone: d.receiver_phone.trim(),
    items: rows.map(r => Object.assign(r.material_id
      ? { material_id: r.material_id, qty: parseNum(r.qty), unit: r.unit.trim() || null, note: r.note.trim() || null }
      : { name: r.name.trim(), spec: r.spec.trim() || null, unit: r.unit.trim(), group: r.group || null, qty: parseNum(r.qty), note: r.note.trim() || null, force_new: true },   // đã kiểm tra ở bước trên → máy chủ không tự đổi sang mã gần giống
      isWS() && (r.alloc || []).length ? { alloc: r.alloc.map(a => ({ site: a.site, qty: a.qty })) } : {})),
  };
  const wasEdit = !!d.editing;
  const lineOf = im => (im.row ? (rows.findIndex(r => r.key === im.row) + 1) || null : null);
  const all = S.draftImages.map(im => (im.row && !rows.some(r => r.key === im.row) ? { ...im, row: null } : im));
  const imgs = all.filter(im => im.blob);
  const saved = all.filter(im => !im.blob && !im.att_id && im.path);   // ảnh đã tải lên khi Lưu tạm
  const draftId = d.server_id;
  if (d.editing) payload.keep = all.filter(im => im.att_id).map(im => ({ id: im.att_id, line: lineOf(im) }));
  const btn = $('#btn-submit'); if (btn) { btn.disabled = true; btn.textContent = imgs.length ? 'Đang tải ảnh và gửi…' : 'Đang gửi…'; }
  try {
    payload.attachments = (await uploadImages(imgs, im => ({ line: lineOf(im) }))).concat(saved.map(im => ({ path: im.path, name: im.name, line: lineOf(im) })));
    const res = d.editing ? await ctx.B.updatePR(d.editing.pr_no, payload) : await ctx.B.createPR(payload);
    await clearDraftAfterSend();
    if (draftId) { await ctx.B.deleteDraft(draftId).catch(() => {}); S.serverDrafts = null; }
    await hooks.pull().catch(() => {});
    hooks.render();
    const { action } = await modal({
      title: `✅ Đã ${wasEdit ? 'gửi lại' : 'tạo'} ${res.pr_no} — ${res.status && res.status !== 'cho_duyet' ? 'Đã tự duyệt' : 'Chờ duyệt'}`,
      body: `${res.status && res.status !== 'cho_duyet' ? '<p class="ok-text">⚡ Bạn có quyền duyệt PR này nên PR đã được duyệt ngay — phòng vật tư xử lý luôn.</p>' : ''}${res.on_behalf && !rq.self ? `<p class="small">👤 Lập hộ cho <b>${esc(rq.name)}</b> — PR chờ người yêu cầu kiểm phiếu và cấp có thẩm quyền duyệt.</p>` : ''}<p>${res.title && res.title !== res.pr_no ? `<b>${esc(res.title)}</b><br>` : ''}Dự án <b>${esc(res.site)}</b> · cần ngày <b>${esc(fmtD(res.need_date))}</b>${res.images ? ` · ${res.images} ảnh` : ''}</p>
        <div class="table-wrap"><table><thead><tr><th>#</th><th>Mã</th><th>Vật tư</th><th class="right">SL</th><th>ĐVT</th><th>Kho tổng</th></tr></thead><tbody>
        ${res.items.map(it => { const free = khoFree(it.id); return `<tr><td>${it.line}</td><td class="mono nowrap">${it.created ? '🆕 ' : ''}${esc(it.code)}</td>
          <td>${esc(it.name)}${it.input_name && norm(it.input_name) !== norm(it.name) && !it.created ? `<div class="small muted">bạn gõ: “${esc(it.input_name)}”</div>` : ''}</td>
          <td class="right">${fmtN(it.qty)}</td><td>${esc(it.unit)}</td>
          <td class="small">${free >= it.qty ? '<span class="ok-text">Đủ</span>' : `<span class="warn-text">Cần mua ${fmtN(it.qty - free)}</span>`}</td></tr>`; }).join('')}
        </tbody></table></div>`,
      actions: [{ label: 'Đặt đơn khác', value: 'new' }, { label: '✏ Sửa lại PR này', value: 'edit' }, { label: '⬇ Xuất PDF để ký', value: 'pdf' }, { label: 'Xem ở Theo dõi', value: 'track', primary: true }],
    });
    if (action === 'edit') {
      if (!(await confirmBox(`Sửa lại ${res.pr_no}?`, `<p>PR được thu hồi và mở lại để sửa. Sửa xong bấm <b>Gửi lại PR đã sửa</b> — PR thành bản <b>R</b> tiếp theo và chờ duyệt lại (hoặc tự duyệt nếu bạn có quyền).</p>`, 'Thu hồi & sửa'))) return;
      const ok = await runAction(() => ctx.B.recallPR(res.pr_no, 'Sửa ngay sau khi lập'), `Đã thu hồi ${res.pr_no}`);
      if (ok) loadPRForEdit(res.id);
      return;
    }
    if (action === 'pdf' && ACT['pr-pdf']) ACT['pr-pdf']({ dataset: { id: res.id } });
    if (action === 'track') { S.tab = 'track'; S.filters = { ...S.filters, q: res.pr_no, status: '', kpi: '' }; LS.set(KEY.tab, S.tab); hooks.render(); }
  } catch (e) {
    if (isNet(e) && !d.editing) {
      const id = uid();
      await IDB.set(KEY.obImgs(id), imgs.map(im => ({ blob: im.blob, name: im.name, line: lineOf(im) })));
      delete payload.attachments;
      S.outbox.push({ id, created_at: new Date().toISOString(), payload, error: null, label: `${payload.title} · ${d.site_code} · ${rows.length} dòng${imgs.length ? ` · ${imgs.length} ảnh` : ''}` });
      LS.set(KEY.outbox, S.outbox); await clearDraftAfterSend(); hooks.render();
      toast('Mất kết nối — đơn đã được lưu, sẽ tự gửi khi có mạng / bấm Update', 'ok');
    } else {
      toast('Không gửi được: ' + e.message, 'err');
      if (btn) { btn.disabled = false; btn.textContent = 'Gửi đơn hàng (PR)'; }
    }
  }
}
// Tổng hợp phần chia của cả đơn theo dự án (số dòng)
function allocSummaryHTML() {
  const by = new Map();
  for (const r of S.draft.rows) for (const a of (r.alloc || [])) by.set(a.site, (by.get(a.site) || 0) + 1);
  return by.size ? `<div class="small mt-s">Đang chia cho: ${[...by].map(([c, n]) => `<b>${esc(c)}</b> (${n} dòng)`).join(' · ')}</div>` : '';
}
async function allocDialog(key) {
  const r = S.draft.rows.find(x => x.key === key); if (!r) return;
  const q = parseNum(r.qty); const cur = new Map((r.alloc || []).map(a => [a.site, a.qty]));
  const sites = S.sites.filter(s => s.active !== false && !s.is_workshop).sort((a, b) => a.code.localeCompare(b.code));
  if (!sites.length) return toast('Chưa có dự án nào để chia — khai báo ở màn hình Dự án', 'err');
  const { action, data } = await modal({
    title: `Dùng cho dự án — ${r.name || 'dòng ' + (S.draft.rows.indexOf(r) + 1)}`,
    body: `<p class="small muted">Số lượng đặt: <b>${q > 0 ? fmtN(q) : '(chưa nhập)'}</b> ${esc(r.unit || '')}. Nhập số lượng cho từng dự án; phần còn lại là dự phòng của xưởng.</p>
      <div class="table-wrap"><table class="alloc-table"><thead><tr><th>Dự án</th><th class="right">Số lượng</th></tr></thead><tbody>
      ${sites.map(s => `<tr><td><b class="mono">${esc(s.code)}</b> ${esc(s.name)}</td><td class="right"><input class="right w90" inputmode="decimal" data-as="${esc(s.code)}" value="${cur.has(s.code) ? esc(String(cur.get(s.code))) : ''}"></td></tr>`).join('')}
      </tbody></table></div><div class="small mt" id="as-sum"></div>`,
    actions: [{ label: 'Huỷ', value: null }, { label: 'Bỏ chia', value: 'clear' }, { label: 'Lưu', value: 'ok', primary: true,
      validate: v => v.bad ? `Số lượng "${v.bad}" không hợp lệ` : (q > 0 && v.sum > q + 1e-9) ? `Tổng chia ${fmtN(v.sum)} vượt số lượng đặt ${fmtN(q)}` : null }],
    read: ov => { const out = []; let bad = null;
      $$('[data-as]', ov).forEach(i => { const t = i.value.trim(); if (!t) return; const n = parseNum(t); if (!(n > 0)) bad = t; else out.push({ site: i.dataset.as, qty: n }); });
      return { alloc: out, sum: allocSum(out), bad }; },
    onOpen: ov => { const upd = () => { const s = $$('[data-as]', ov).reduce((n, i) => n + (parseNum(i.value) || 0), 0);
      $('#as-sum', ov).innerHTML = `Đã chia: <b>${fmtN(s)}</b>${q > 0 ? ` / ${fmtN(q)} · ${s > q ? '<span class="late-text">vượt ' + fmtN(s - q) + '</span>' : 'dự phòng xưởng ' + fmtN(Math.round((q - s) * 1e6) / 1e6)}` : ''}`; };
      ov.addEventListener('input', upd); upd(); const f = $('[data-as]', ov); if (f) f.focus(); },
  });
  if (action === 'clear') r.alloc = [];
  else if (action === 'ok') r.alloc = data.alloc;
  else return;
  saveDraft(); refreshRow(key);
  const n = $('.ws-note'); if (n) { const old = $('.ws-note .mt-s'); if (old) old.remove(); n.insertAdjacentHTML('beforeend', allocSummaryHTML()); }
}
async function clearDraftAfterSend() {
  S.draft.rows = [newRow(), newRow(), newRow()]; S.draft.note = ''; S.draft.title = ''; S.draft.pr_seq = ''; nextSeq = { key: '', n: null }; S.draft.editing = null; S.draft.under_500 = false; S.draft.req_name = ''; S.draft.server_id = null; S.draft.server_saved = null; LS.set(KEY.draft, S.draft);
  S.draftImages.forEach(im => im._url && URL.revokeObjectURL(im._url)); S.draftImages = []; await IDB.del(KEY.draftImgs);
}

// Đoán nhóm vật tư theo từ khoá (giống máy chủ) → dùng để hiện mã mới dự kiến
function guessGroup(q) {
  const n = ' ' + norm(q) + ' ';
  for (const g of [...S.groups].filter(g => g.active !== false).sort((a, b) => a.priority - b.priority))
    if ((g.keywords || []).some(k => n.includes(' ' + k + ' '))) return g.code;
  return 'K';
}
// Mã mới dự kiến cho các dòng vật tư chưa có trong kho (đánh số tiếp theo trong nhóm)
function predictedCodes() {
  const out = new Map(); const next = new Map();
  for (const r of S.draft.rows) {
    if (r.material_id || !r.name.trim()) continue;
    if (!r.force_new && matchMaterials(r.name + ' ' + r.spec, 1, MATCH).length) continue;
    const g = r.group || guessGroup(r.name + ' ' + r.spec);
    if (!next.has(g)) {
      let mx = Number((S.groups.find(x => x.code === g) || {}).seq) || 0;
      for (const m of S.materials) if (m.code.startsWith(g + '-')) mx = Math.max(mx, parseInt(m.code.slice(g.length + 1), 10) || 0);
      next.set(g, mx);
    }
    next.set(g, next.get(g) + 1);
    out.set(r.key, `${g}-${String(next.get(g)).padStart(4, '0')}`);
  }
  return out;
}
function codeCell(r, pc) {
  if (r.material_id) { const m = D().mat.get(r.material_id); return `<b>${esc(m ? m.code : r.code || '')}</b>`; }
  const c = (pc || predictedCodes()).get(r.key);
  return c ? `<span class="new-code" title="Mã tự động cấp khi gửi PR">🆕 ${esc(c)}</span><div class="small muted">dự kiến</div>` : '<span class="muted">—</span>';
}
function refreshCodes() { const pc = predictedCodes(); for (const r of S.draft.rows) { const el = $(`[data-code="${r.key}"]`); if (el) el.innerHTML = codeCell(r, pc); } }

function catOptions(sel) {
  return '<option value="">— Chọn hạng mục thi công —</option>' + (S.workCats || []).filter(g => g.active !== false || g.code === sel)
    .map(g => `<option value="${esc(g.code)}" ${g.code === sel ? 'selected' : ''}>${esc(g.code)} — ${esc(g.name)}</option>`).join('');
}
// Số PR: phần PRnn sửa được (dự án đã có PR trước khi dùng web → nhập số tiếp theo của dự án)
let nextSeq = { key: '', n: null };
function prCodeHTML() {
  const d = S.draft;
  if (d.editing) return `Số PR: <b class="mono">${esc(prCodePreview())}</b>`;
  const s = siteByCode(d.site_code);
  if (!s || !d.category) return `Số PR: <span class="muted">${esc(prCodePreview())}</span>`;
  const key = `${s.code}.${d.category}`.toUpperCase();
  if (nextSeq.key !== key) {
    nextSeq = { key, n: null };
    ctx.B.prNextSeq(s.code, d.category).then(n => { if (nextSeq.key === key && n) { nextSeq.n = n; refreshPrCode(); } }).catch(() => {});
  }
  const auto = nextSeq.n || localNextSeq();
  return `Số PR: <b class="mono">${esc(key)}.PR</b><input data-h="pr_seq" id="pr-seq" class="mono" inputmode="numeric" maxlength="3" style="width:4.2em;text-align:center"
      value="${esc(d.pr_seq || String(auto).padStart(2, '0'))}" aria-label="Số thứ tự PR"><b class="mono">.R1</b>
    <div class="small muted" id="pr-seq-hint">${prSeqHint()}</div>`;
}
function prSeqHint() {
  const v = String(S.draft.pr_seq || '').trim();
  if (v && !/^\d{1,3}$/.test(v)) return '<span class="late-text">Số thứ tự PR chỉ gồm chữ số (1–999)</span>';
  return v ? '✏ Số do bạn đặt — web sẽ báo nếu số này đã có.' : 'Tự động là số tiếp theo. Dự án đã lập PR trước khi dùng web (vd đã tới PR05) thì sửa thành số tiếp theo (06).';
}
function localNextSeq() {
  const d = S.draft; const s = siteByCode(d.site_code); if (!s) return 1;
  const prefix = `${s.code}.${d.category}.PR`.toUpperCase(); let n = 0;
  for (const p of S.prs) { const b = (p.base_no || '').toUpperCase(); if (b.startsWith(prefix)) n = Math.max(n, parseInt(b.slice(prefix.length), 10) || 0); }
  return n + 1;
}
function refreshPrCode() { const el = $('#pr-code'); if (el) el.innerHTML = prCodeHTML(); }
function prCodePreview() {
  const d = S.draft;
  if (d.editing) return `${d.editing.base_no}.R${d.editing.revision + 1} (sau khi gửi lại)`;
  const s = siteByCode(d.site_code);
  if (!s || !d.category) return 'chọn dự án và hạng mục thi công để tạo số PR';
  const prefix = `${s.code}.${d.category}.PR`.toUpperCase();
  let n = 0;
  for (const p of S.prs) { const b = (p.base_no || '').toUpperCase(); if (b.startsWith(prefix)) n = Math.max(n, parseInt(b.slice(prefix.length), 10) || 0); }
  return `${s.code}.${d.category}.PR${String(n + 1).padStart(2, '0')}.R1 (dự kiến)`;
}
/* ---------- Lưu tạm trên hệ thống (bảng pr_drafts — mỗi người chỉ thấy bản của mình) ---------- */
async function loadServerDrafts() {
  if (!ctx.B.listDrafts) { S.serverDrafts = []; return; }
  S.serverDrafts = [];   // tránh gọi lặp khi đang tải
  try { S.serverDrafts = await ctx.B.listDrafts(); } catch (e) { S.serverDrafts = []; console.warn(e); return; }
  const el = $('#srv-drafts'); if (el) el.outerHTML = serverDraftsHTML(); else if (S.serverDrafts.length && S.tab === 'order') hooks.render();
}
function serverDraftsHTML() {
  const ds = S.serverDrafts || []; if (!ds.length) return '<div id="srv-drafts"></div>';
  return `<section class="card mb" id="srv-drafts"><div class="toolbar"><h3>💾 PR lưu tạm (${ds.length})</h3><span class="small muted">Bản nháp đã lưu lên hệ thống — chỉ bạn thấy.</span></div>
    <div class="draft-list">${ds.map(x => { const dd = x.data && x.data.draft || {}; const n = (dd.rows || []).filter(r => (r.name || '').trim()).length; const ni = (x.data && x.data.images || []).length;
      return `<div class="draft-item ${S.draft.server_id === x.id ? 'cur' : ''}"><div><b>${esc(x.title || dd.title || '(chưa có diễn giải)')}</b>
        <div class="small muted">${esc(x.site_code || dd.site_code || '—')}${dd.category ? ' · ' + esc(dd.category) : ''} · ${n} dòng${ni ? ` · ${ni} ảnh` : ''}${dd.under_500 ? ' · ≤ 500 USD' : ''} · lưu ${esc(fmtDT(x.updated_at))}</div></div>
        <span class="spacer"></span><button class="btn sm primary" data-act="draft-open" data-id="${x.id}">Mở</button><button class="btn sm danger" data-act="draft-del" data-id="${x.id}">Xoá</button></div>`; }).join('')}</div></section>`;
}
const draftHasContent = () => S.draft.rows.some(r => (r.name || '').trim() || r.material_id) || S.draftImages.length;
async function saveServerDraft() {
  const d = S.draft;
  if (!draftHasContent() && !d.title.trim()) return toast('Nháp đang trống — nhập vật tư trước khi lưu tạm', 'err');
  const btn = $('#btn-draft'); if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu…'; }
  try {
    // ảnh mới chụp → tải lên kho ảnh để mở lại được ở máy khác
    const fresh = S.draftImages.filter(im => im.blob);
    if (fresh.length) {
      const up = await uploadImages(fresh);
      fresh.forEach((im, k) => { im.path = up[k].path; if (im._url) URL.revokeObjectURL(im._url); delete im._url; delete im.blob; });
      saveDraftImages();
    }
    const { editing, server_id, server_saved, ...draft } = d;
    const row = await ctx.B.saveDraft({ id: d.server_id, title: d.title.trim() || null, site_code: d.site_code || null,
      data: { draft, images: S.draftImages.filter(im => im.path && !im.att_id).map(im => ({ row: im.row, name: im.name, path: im.path })) } });
    d.server_id = row.id; d.server_saved = row.updated_at; LS.set(KEY.draft, d);
    S.serverDrafts = null; toast('Đã lưu tạm lên hệ thống — mở lại ở mục “PR lưu tạm”', 'ok'); hooks.render();
  } catch (e) { toast('Không lưu tạm được: ' + e.message, 'err'); if (btn) { btn.disabled = false; btn.textContent = '💾 Lưu tạm'; } }
}
async function openServerDraft(id) {
  const x = (S.serverDrafts || []).find(y => y.id === id); if (!x) return;
  if (S.draft.server_id !== id && draftHasContent() && !(await confirmBox('Mở bản lưu tạm?', '<p>Nháp đang nhập trên máy sẽ được thay bằng bản lưu tạm này. Nếu cần giữ nháp hiện tại, bấm <b>Không</b> rồi <b>💾 Lưu tạm</b> trước.</p>', 'Mở bản lưu tạm'))) return;
  const dd = (x.data && x.data.draft) || {};
  S.draft = Object.assign({ title: '', site_code: '', category: '', need_date: '', delivery_place: '', receiver_name: '', receiver_phone: '', note: '', rows: [], under_500: false }, dd,
    { editing: null, server_id: x.id, server_saved: x.updated_at });
  if (!Array.isArray(S.draft.rows) || !S.draft.rows.length) S.draft.rows = [newRow()];
  if (S.draft.need_date && S.draft.need_date < todayISO()) S.draft.need_date = '';
  S.draftImages.forEach(im => im._url && URL.revokeObjectURL(im._url));
  S.draftImages = ((x.data && x.data.images) || []).map(im => ({ id: uid(), row: im.row || null, name: im.name || 'anh.jpg', path: im.path }));
  nextSeq = { key: '', n: null }; saveDraftImages(); LS.set(KEY.draft, S.draft); hooks.render(); window.scrollTo(0, 0);
  toast('Đã mở bản lưu tạm', 'ok');
}
// Nạp PR (đã thu hồi) vào form để sửa
function loadPRForEdit(prId) {
  const pr = S.prs.find(x => x.id === prId); if (!pr) return toast('Không tìm thấy PR', 'err');
  const site = siteById(pr.site_id) || {};
  const its = S.items.filter(i => i.pr_id === pr.id).sort((a, b) => a.line_no - b.line_no);
  S.draft = { title: pr.title && pr.title !== pr.pr_no ? pr.title : '', site_code: site.code || '', category: pr.category || '', need_date: pr.need_date < todayISO() ? '' : pr.need_date,
    delivery_place: pr.delivery_place || '', receiver_name: pr.receiver_name || '', receiver_phone: pr.receiver_phone || '', note: pr.note || '',
    editing: { id: pr.id, pr_no: pr.pr_no, base_no: pr.base_no || pr.pr_no.replace(/\.R\d+$/, ''), revision: pr.revision || 1 },
    req_name: pr.requested_for ? (() => { const q = S.profiles.find(x => x.id === pr.requested_for); return q ? reqLabel(q) : ''; })() : (pr.requested_for_name || (pr.requested_by !== S.user.id ? profName(pr.requested_by) : '')),
    under_500: !!pr.under_500,
    rows: its.map(i => { const m = D().mat.get(i.material_id) || {}; return Object.assign(newRow(), { material_id: i.material_id, code: m.code, name: m.name || '', spec: m.spec || '', unit: i.unit, qty: String(i.qty), note: i.note || '',
      alloc: (i.alloc || []).map(a => ({ site: allocCode(a), qty: Number(a.qty) })) }); }) };
  if (!S.draft.rows.length) S.draft.rows = [newRow()];
  const keyOfItem = new Map(its.map((i, k) => [i.id, (S.draft.rows[k] || {}).key]));
  S.draftImages = S.atts.filter(a => a.pr_id === pr.id && !a.delivery_id)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
    .map(a => ({ id: uid(), att_id: a.id, path: a.path, name: a.file_name || 'anh.jpg', row: (a.item_id && keyOfItem.get(a.item_id)) || null }));
  saveDraftImages(); LS.set(KEY.draft, S.draft);
  S.tab = 'order'; LS.set(KEY.tab, S.tab); hooks.render(); window.scrollTo(0, 0);
  toast(`Đang sửa ${pr.pr_no} — sửa xong bấm "Gửi lại PR đã sửa"`, '');
}

Object.assign(ACT, {
  'load-pr-edit': b => loadPRForEdit(b.dataset.id),
  'cancel-edit': async () => {
    if (!(await confirmBox('Huỷ sửa?', '<p>Nội dung đang sửa sẽ bị bỏ. PR vẫn ở trạng thái <b>đã thu hồi</b> — có thể tiếp tục sửa hoặc huỷ phiếu ở màn hình Theo dõi.</p>', 'Huỷ sửa', true))) return;
    S.draft.editing = null; S.draft.rows = [newRow(), newRow(), newRow()]; S.draft.title = ''; LS.set(KEY.draft, S.draft); hooks.render();
  },
  'add-row': () => { const r = newRow(); S.draft.rows.push(r); saveDraft(); const tmp = document.createElement('tbody'); tmp.innerHTML = rowHTML(r, S.draft.rows.length - 1); $('#rows').appendChild(tmp.firstElementChild); $(`tr[data-row="${r.key}"] [data-f="name"]`).focus(); },
  'ins-row': b => {
    const i = S.draft.rows.findIndex(r => r.key === b.dataset.key); if (i < 0) return;
    const r = newRow(); S.draft.rows.splice(i, 0, r); saveDraft(); hideAC(); hooks.render();
    const inp = $(`tr[data-row="${r.key}"] [data-f="name"]`); if (inp) inp.focus();
  },
  'del-row': b => {
    const k = b.dataset.key; S.draft.rows = S.draft.rows.filter(r => r.key !== k); if (!S.draft.rows.length) S.draft.rows.push(newRow());
    if (S.draftImages.some(im => im.row === k)) { for (const im of S.draftImages) if (im.row === k) im.row = null; saveDraftImages(); toast('Ảnh của dòng vừa xoá đã chuyển thành ảnh chung — bấm ✕ trên ảnh nếu muốn bỏ', ''); }
    saveDraft(); hooks.render();
  },
  'clear-rows': async () => {
    if (!(await confirmBox('Xoá hết các dòng?', '<p>Toàn bộ vật tư đang nhập và ảnh đính kèm sẽ bị xoá.</p>', 'Xoá hết', true))) return;
    S.draft.rows = [newRow(), newRow(), newRow()]; S.draftImages = []; saveDraftImages(); saveDraft(); hooks.render();
  },
  paste: () => pasteFromExcel(),
  'add-img': b => addDraftImages(b.dataset.key || null),
  'del-img': b => { const im = S.draftImages.find(x => x.id === b.dataset.id); S.draftImages = S.draftImages.filter(x => x.id !== b.dataset.id); saveDraftImages(); refreshDraftThumbs(); if (im && im.row) refreshRow(im.row); },
  'view-local': b => { const im = S.draftImages.find(x => x.id === b.dataset.id); if (im && imgURL(im)) modal({ title: im.name, wide: true, body: `<img class="viewer" src="${imgURL(im)}" alt="">`, actions: [{ label: 'Đóng', value: null }] }); },
  'pick-best': b => pickMaterial(b.dataset.key, b.dataset.id),
  'force-new': b => { const r = S.draft.rows.find(x => x.key === b.dataset.key); if (r) { r.force_new = true; saveDraft(); refreshRowStatus(r.key); refreshCodes(); } },
  submit: () => submitOrder(),
  'draft-save': () => saveServerDraft(),
  'draft-open': b => openServerDraft(b.dataset.id),
  'draft-detach': () => { S.draft.server_id = null; S.draft.server_saved = null; LS.set(KEY.draft, S.draft); hooks.render(); toast('Nháp này sẽ lưu thành bản mới khi bấm Lưu tạm'); },
  'draft-del': async b => {
    const x = (S.serverDrafts || []).find(y => y.id === b.dataset.id); if (!x) return;
    if (!(await confirmBox('Xoá bản lưu tạm?', `<p>Bản lưu tạm <b>${esc(x.title || (x.data && x.data.draft && x.data.draft.title) || '(chưa có diễn giải)')}</b> sẽ bị xoá vĩnh viễn, không khôi phục được.</p>`, 'Xoá', true))) return;
    try {
      const keep = new Set(S.draft.server_id === x.id ? S.draftImages.map(im => im.path) : []);
      await ctx.B.deleteDraft(x.id, ((x.data && x.data.images) || []).map(im => im.path).filter(p => p && !keep.has(p)));
      if (S.draft.server_id === x.id) { S.draft.server_id = null; S.draft.server_saved = null; LS.set(KEY.draft, S.draft); }
      S.serverDrafts = S.serverDrafts.filter(y => y.id !== x.id); hooks.render(); toast('Đã xoá bản lưu tạm', 'ok');
    } catch (e) { toast('Không xoá được: ' + e.message, 'err'); }
  },
  alloc: b => allocDialog(b.dataset.key),
  'ob-edit': async b => {
    const o = S.outbox.find(x => x.id === b.dataset.id); if (!o) return;
    const p = o.payload;
    S.draft = { title: p.title || '', site_code: p.site_code, category: p.category || '', editing: null, need_date: p.need_date, delivery_place: p.delivery_place || '', receiver_name: p.receiver_name || '', receiver_phone: p.receiver_phone || '', note: p.note || '',
      req_name: p.requested_for ? profName(p.requested_for) : (p.requested_for_name || ''), under_500: !!p.under_500,
      rows: p.items.map(it => { const r = newRow(); const m = it.material_id && D().mat.get(it.material_id);
        return Object.assign(r, m ? { material_id: m.id, code: m.code, name: m.name, spec: m.spec || '', unit: it.unit || m.unit } : { name: it.name || '', spec: it.spec || '', unit: it.unit || '', group: it.group || '', force_new: !!it.force_new },
          { qty: String(it.qty ?? ''), note: it.note || '', alloc: it.alloc || [] }); }) };
    const imgs = (await IDB.get(KEY.obImgs(o.id))) || [];
    S.draftImages = imgs.map(im => ({ id: uid(), row: im.line ? (S.draft.rows[im.line - 1] || {}).key || null : null, name: im.name, blob: im.blob }));
    saveDraftImages(); IDB.del(KEY.obImgs(o.id));
    S.outbox = S.outbox.filter(x => x.id !== o.id); LS.set(KEY.outbox, S.outbox); LS.set(KEY.draft, S.draft);
    S.tab = 'order'; hooks.render(); toast('Đã mở lại đơn — sửa xong bấm Gửi', '');
  },
  'ob-del': async b => {
    if (!(await confirmBox('Xoá đơn chờ gửi?', '<p>Đơn này chưa được gửi lên hệ thống và sẽ bị xoá khỏi máy.</p>', 'Xoá', true))) return;
    S.outbox = S.outbox.filter(o => o.id !== b.dataset.id); LS.set(KEY.outbox, S.outbox); IDB.del(KEY.obImgs(b.dataset.id)); hooks.renderChrome(); hooks.refresh();
  },
});
