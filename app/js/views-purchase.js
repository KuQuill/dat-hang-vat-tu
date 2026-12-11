// Sheet 5 — Đề xuất mua: Phòng vật tư gom phần "cần mua" → gửi Thu mua → Thu mua cập nhật NCC / giá / ngày về
import { S, ctx, ACT, VIEWS, INPUTS, hooks, $, $$, esc, todayISO, fmtD, fmtDT, fmtN, numInput, parseNum, round6,
         toast, modal, runAction, PP_ST, PR_ST, OPEN_ST, APPROVED_PR, badge, siteById, profName, isStaff, isPurch, D, khoFree, exportRows, parsePaste } from './core.js';

const money = v => v == null || v === '' ? '' : Number(v).toLocaleString('vi-VN') + ' ₫';

function buyCandidates() {
  const dd = D(); const out = [];
  for (const d of S.deliveries) {
    if (d.source !== 'mua' || !OPEN_ST.includes(d.status) || dd.link.has(d.id)) continue;
    const it = dd.item.get(d.item_id); if (!it) continue;
    const pr = dd.pr.get(it.pr_id); if (!pr || !APPROVED_PR.includes(pr.status)) continue;
    out.push({ d, it, pr, m: dd.mat.get(it.material_id) });
  }
  return out.sort((a, b) => a.m.code.localeCompare(b.m.code) || String(a.pr.need_date).localeCompare(String(b.pr.need_date)));
}

VIEWS.purchase = {
  title: 'Đề xuất mua',
  show: () => isPurch(),
  html() {
    return `${isStaff() ? '<section class="card mb" id="buy-box"></section>' : ''}
      <section class="card">
        <div class="toolbar mb"><h3>📑 Danh sách đề xuất mua</h3><span class="spacer"></span>
          <select data-pfilter="status" class="w-auto"><option value="">Tất cả trạng thái</option>${Object.entries(PP_ST).map(([k, [l]]) => `<option value="${k}" ${S.pfilters.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${isStaff() ? '<button class="btn sm" data-act="pp-manual">＋ Đề xuất mua bổ sung kho</button>' : ''}
          <button class="btn sm" data-act="pp-export-all">⬇ Xuất Excel</button></div>
        <div id="pp-list"></div>
      </section>`;
  },
  after() { renderBuy(); renderProposals(); },
  refresh() { if ($('#pp-list')) VIEWS.purchase.after(); else hooks.render(); },
};

function renderBuy() {
  const box = $('#buy-box'); if (!box) return;
  const list = buyCandidates();
  for (const id of [...S.buySel]) if (!list.some(x => x.d.id === id)) S.buySel.delete(id);
  // Gom theo dự án (công trường của PR) → trong mỗi dự án gom theo vật tư
  const bySite = new Map();
  for (const x of list) {
    const sid = x.pr.site_id || '';
    if (!bySite.has(sid)) bySite.set(sid, new Map());
    const g = bySite.get(sid); if (!g.has(x.m.id)) g.set(x.m.id, []); g.get(x.m.id).push(x);
  }
  const siteKey = sid => { const s = siteById(sid) || {}; return s.code || '~'; };
  const sites = [...bySite.keys()].sort((a, b) => siteKey(a).localeCompare(siteKey(b)));
  const chk = arr => arr.every(x => S.buySel.has(x.d.id));
  const sel = list.filter(x => S.buySel.has(x.d.id));
  const selSites = new Set(sel.map(x => x.pr.site_id));
  box.innerHTML = `<div class="toolbar mb"><div><h3>🛒 Vật tư cần mua mới <span class="badge b-amber">${list.length} đợt · ${sites.length} dự án</span></h3>
      <div class="small muted">Phần kho tổng không đủ khi duyệt PR, gom theo dự án. Tích chọn (cả dự án, một vật tư hoặc từng đợt) rồi bấm <b>Lập đề xuất</b> — các đợt cùng vật tư được gộp thành 1 dòng để Thu mua mua một lần.</div></div>
      <span class="spacer"></span><button class="btn primary" data-act="pp-create" ${sel.length ? '' : 'disabled'}>Lập đề xuất mua (${sel.length}${selSites.size > 1 ? ` · ${selSites.size} dự án` : ''})</button></div>
    ${list.length ? `<div class="table-wrap"><table class="buy-table">
      <thead><tr><th><input type="checkbox" data-buyall ${chk(list) ? 'checked' : ''} aria-label="Chọn tất cả"></th><th>Dự án / vật tư</th><th>PR</th><th class="right">SL cần mua</th><th>Ngày cần</th><th>Kho tổng hiện trống</th></tr></thead>
      <tbody>${sites.map(sid => {
        const s = siteById(sid) || {}; const g = bySite.get(sid); const all = [...g.values()].flat();
        const prs = new Set(all.map(x => x.pr.id)); const late = all.some(x => x.pr.need_date && x.pr.need_date < todayISO());
        const head = `<tr class="site-row"><td><input type="checkbox" data-buysite="${esc(sid)}" ${chk(all) ? 'checked' : ''} aria-label="Chọn cả dự án ${esc(s.code || '')}"></td>
          <td colspan="5"><b>🏗 ${esc(s.code || '?')}</b> ${esc(s.name || '')}${s.is_workshop ? ' <span class="badge b-violet">🏭 Xưởng</span>' : ''}
            <span class="small muted"> · ${g.size} vật tư · ${all.length} đợt · ${prs.size} PR</span>${late ? ' <span class="small late-text">· có PR quá ngày cần</span>' : ''}</td></tr>`;
        return head + [...g.values()].sort((a, b) => a[0].m.code.localeCompare(b[0].m.code)).map(arr => {
          const m = arr[0].m; const total = round6(arr.reduce((t, x) => t + Number(x.d.qty), 0)); const free = khoFree(m.id);
          return `<tr class="item-row"><td><input type="checkbox" data-buygrp="${esc(sid)}|${m.id}" ${chk(arr) ? 'checked' : ''} aria-label="Chọn vật tư này"></td>
            <td colspan="2" class="bl"><span class="mono">${esc(m.code)}</span> <b>${esc(m.name)}</b> <span class="small muted">${esc(m.spec || '')}</span></td>
            <td class="right"><b>${fmtN(total)}</b> ${esc(m.unit)}</td><td></td>
            <td class="small">${free > 0 ? `<span class="ok-text">${fmtN(free)} ${esc(m.unit)} — có thể đổi đợt sang “Kho tổng”</span>` : '<span class="muted">0</span>'}</td></tr>` +
            arr.map(x => `<tr class="batch"><td><input type="checkbox" data-buy="${x.d.id}" ${S.buySel.has(x.d.id) ? 'checked' : ''} aria-label="Chọn"></td>
              <td class="bl2">↳ dòng ${x.it.line_no} · đợt ${x.d.batch_no}</td>
              <td><button class="linkbtn mono" data-act="goto-pr" data-id="${x.pr.id}">${esc(x.pr.pr_no)}</button> <span class="small muted">${esc(x.pr.title)}</span></td>
              <td class="right">${fmtN(x.d.qty)} ${esc(x.it.unit)}</td><td class="nowrap ${x.pr.need_date < todayISO() ? 'late-text' : ''}">${esc(fmtD(x.pr.need_date))}</td><td></td></tr>`).join('');
        }).join('');
      }).join('')}
      </tbody></table></div>` : '<div class="empty small">Không có vật tư nào cần mua. 👍</div>'}`;
}

function renderProposals() {
  const el = $('#pp-list'); if (!el) return;
  const dd = D(); const staff = isStaff(), purch = isPurch();
  const list = S.proposals.filter(p => !S.pfilters.status || p.status === S.pfilters.status);
  if (!list.length) { el.innerHTML = '<div class="empty small">Chưa có đề xuất mua nào.</div>'; return; }
  el.innerHTML = `<div class="table-wrap"><table class="pp-table">
    <thead><tr><th></th><th>Số đề xuất</th><th>Tiêu đề</th><th>Ngày lập</th><th>Người lập</th><th class="right">Số dòng</th><th class="right">Giá trị</th><th>Trạng thái</th></tr></thead>
    <tbody>${list.map(p => {
      const lines = S.lines.filter(l => l.proposal_id === p.id).sort((a, b) => a.line_no - b.line_no);
      const total = lines.reduce((s, l) => s + (l.unit_price != null ? Number(l.unit_price) * Number(l.qty) : 0), 0);
      const open = S.pexpanded.has(p.id);
      return `<tr class="pr-row ${open ? 'open' : ''}" data-act="pp-toggle" data-id="${p.id}" data-pp="${p.id}">
        <td><span class="caret">▶</span></td><td class="mono nowrap"><b>${esc(p.pp_no)}</b></td><td>${esc(p.title)}</td>
        <td class="nowrap">${esc(fmtD(p.created_at.slice(0, 10)))}</td><td>${esc(profName(p.created_by))}</td>
        <td class="right">${lines.length}</td><td class="right nowrap">${total ? money(total) : ''}</td><td>${badge(PP_ST, p.status)}</td></tr>
        ${open ? `<tr class="detail"><td colspan="8">${ppDetail(p, lines, staff, purch)}</td></tr>` : ''}`;
    }).join('')}</tbody></table></div>`;
}
function selLabel(ppId, lines) {
  const n = lines.filter(l => S.lineSel.has(l.id)).length;
  return n ? `Áp dụng cho ${n} dòng đã chọn:` : `Áp dụng cho tất cả ${lines.length} dòng:`;
}
function ppDetail(p, lines, staff, purch) {
  const dd = D(); const editable = purch && p.status !== 'huy';
  const stOpts = Object.entries(PP_ST).filter(([k]) => k !== 'huy' || staff).map(([k, [l]]) => `<option value="${k}" ${k === p.status ? 'selected' : ''}>${l}</option>`).join('');
  return `<div class="toolbar mb">
      <div class="small">${p.note ? `📝 ${esc(p.note)}<br>` : ''}${p.handled_by ? `Thu mua phụ trách: <b>${esc(profName(p.handled_by))}</b>` : '<span class="muted">Thu mua chưa nhận</span>'}${p.purchasing_note ? ` · “${esc(p.purchasing_note)}”` : ''} · cập nhật ${esc(fmtDT(p.updated_at))}</div>
      <span class="spacer"></span>
      ${editable ? `<select data-ppst="${p.id}" class="w-auto">${stOpts}</select><input data-ppnote="${p.id}" placeholder="Ghi chú thu mua" class="w180"><button class="btn sm primary" data-act="pp-status" data-id="${p.id}">Cập nhật trạng thái</button>` : ''}
      <button class="btn sm" data-act="pp-export" data-id="${p.id}">⬇ Xuất Excel</button>
    </div>
    ${editable ? `<div class="bulk-bar mb-s" data-ppbulk="${p.id}"><b class="small" data-lsellbl="${p.id}">${selLabel(p.id, lines)}</b>
        <input data-pa="supplier" placeholder="Nhà cung cấp" class="w140"><input type="date" data-pa="eta" title="Ngày về dự kiến" aria-label="Ngày về dự kiến"><input data-pa="po_no" placeholder="Số PO" class="w100">
        <button class="btn sm primary" data-act="pp-all" data-id="${p.id}">Áp dụng</button>
        <span class="small muted">Tích ô đầu dòng để chỉ áp cho các dòng đã chọn.</span>
        <span class="spacer"></span><button class="btn sm" data-act="pp-save-all" data-id="${p.id}" title="Lưu mọi dòng đã sửa trong bảng dưới">💾 Lưu tất cả dòng</button></div>
      <p class="small muted mb-s">Chỉ nhập những ô cần đổi rồi bấm <b>Áp dụng</b>, hoặc sửa từng dòng rồi bấm <b>Lưu tất cả dòng</b>. NCC, ngày về, PO tự cập nhật vào các PR liên quan.</p>` : ''}
    <div class="table-wrap"><table class="items">
      <thead><tr><th class="nowrap">${editable ? `<input type="checkbox" data-lselall="${p.id}" ${lines.length && lines.every(l => S.lineSel.has(l.id)) ? 'checked' : ''} aria-label="Chọn mọi dòng"> ` : ''}#</th><th>Vật tư</th><th class="right">SL</th><th>Cho PR / công trường</th><th>Ngày cần</th><th>NCC</th><th class="right">Đơn giá</th><th>Ngày về dự kiến</th><th>Số PO</th><th>Ghi chú</th>${editable ? '<th></th>' : ''}</tr></thead>
      <tbody>${lines.map(l => { const m = dd.mat.get(l.material_id) || {};
        const prs = S.links.filter(x => x.line_id === l.id).map(x => { const d = S.deliveries.find(y => y.id === x.delivery_id); const it = d && dd.item.get(d.item_id); const pr = it && dd.pr.get(it.pr_id);
          return pr ? `<div class="nowrap"><button class="linkbtn mono" data-act="goto-pr" data-id="${pr.id}">${esc(pr.pr_no)}</button> · ${esc((siteById(pr.site_id) || {}).code || '')} · ${fmtN(d.qty)} <span class="small muted">${esc((PR_ST[pr.status] || [''])[0])}</span></div>` : ''; }).join('') || '<span class="small muted">Bổ sung kho tổng</span>';
        return editable ? `<tr data-line="${l.id}"><td class="nowrap"><input type="checkbox" data-lsel="${l.id}" ${S.lineSel.has(l.id) ? 'checked' : ''} aria-label="Chọn dòng ${l.line_no}"> ${l.line_no}</td><td><span class="mono">${esc(m.code)}</span> ${esc(m.name)}<div class="small muted">${esc(m.spec || '')}</div></td>
          <td class="right nowrap">${fmtN(l.qty)} ${esc(l.unit)}</td><td class="small">${prs}</td><td class="nowrap">${esc(fmtD(l.need_date))}</td>
          <td><input data-lf="supplier" value="${esc(l.supplier || '')}" class="w120"></td><td><input data-lf="unit_price" value="${numInput(l.unit_price)}" inputmode="decimal" class="w100 right"></td>
          <td><input type="date" data-lf="eta" value="${esc(l.eta || '')}"></td><td><input data-lf="po_no" value="${esc(l.po_no || '')}" class="w90"></td>
          <td><input data-lf="note" value="${esc(l.note || '')}" class="w120"></td><td><button class="btn sm" data-act="pp-line-save" data-id="${l.id}">Lưu</button></td></tr>`
        : `<tr><td>${l.line_no}</td><td><span class="mono">${esc(m.code)}</span> ${esc(m.name)}<div class="small muted">${esc(m.spec || '')}</div></td><td class="right nowrap">${fmtN(l.qty)} ${esc(l.unit)}</td>
          <td class="small">${prs}</td><td class="nowrap">${esc(fmtD(l.need_date))}</td><td>${esc(l.supplier || '')}</td><td class="right nowrap">${money(l.unit_price)}</td>
          <td class="nowrap">${esc(fmtD(l.eta))}</td><td class="mono">${esc(l.po_no || '')}</td><td class="small">${esc(l.note || '')}</td></tr>`; }).join('')}
      </tbody></table></div>`;
}
function exportPP(props) {
  const dd = D(); const rows = [];
  for (const p of props) for (const l of S.lines.filter(x => x.proposal_id === p.id).sort((a, b) => a.line_no - b.line_no)) {
    const m = dd.mat.get(l.material_id) || {};
    const prs = S.links.filter(x => x.line_id === l.id).map(x => { const d = S.deliveries.find(y => y.id === x.delivery_id); const it = d && dd.item.get(d.item_id); const pr = it && dd.pr.get(it.pr_id); return pr ? `${pr.pr_no} (${(siteById(pr.site_id) || {}).code}: ${fmtN(d.qty)})` : ''; }).join('; ');
    rows.push({ 'Số đề xuất': p.pp_no, 'Tiêu đề': p.title, 'Trạng thái': PP_ST[p.status][0], 'Dòng': l.line_no, 'Mã VT': m.code, 'Vật tư': m.name, 'Quy cách': m.spec || '',
      'Số lượng': Number(l.qty), 'ĐVT': l.unit, 'Cho PR': prs || 'Bổ sung kho tổng', 'Ngày cần': fmtD(l.need_date), 'NCC': l.supplier || '',
      'Đơn giá': l.unit_price ?? '', 'Thành tiền': l.unit_price != null ? Number(l.unit_price) * Number(l.qty) : '', 'Ngày về dự kiến': fmtD(l.eta), 'Số PO': l.po_no || '', 'Ghi chú': l.note || '' });
  }
  exportRows(rows, props.length === 1 ? props[0].pp_no : `de-xuat-mua-${todayISO()}`, 'Đề xuất mua');
}

INPUTS.push(e => {
  const t = e.target;
  if (t.dataset.buy) { t.checked ? S.buySel.add(t.dataset.buy) : S.buySel.delete(t.dataset.buy); renderBuy(); return true; }
  if (t.dataset.buygrp) { const [sid, mid] = t.dataset.buygrp.split('|'); for (const x of buyCandidates().filter(x => x.m.id === mid && (x.pr.site_id || '') === sid)) t.checked ? S.buySel.add(x.d.id) : S.buySel.delete(x.d.id); renderBuy(); return true; }
  if ('buysite' in t.dataset) { for (const x of buyCandidates().filter(x => (x.pr.site_id || '') === t.dataset.buysite)) t.checked ? S.buySel.add(x.d.id) : S.buySel.delete(x.d.id); renderBuy(); return true; }
  if ('buyall' in t.dataset) { for (const x of buyCandidates()) t.checked ? S.buySel.add(x.d.id) : S.buySel.delete(x.d.id); renderBuy(); return true; }
  if (t.dataset.lsel || t.dataset.lselall) {
    const ppId = t.dataset.lselall || (S.lines.find(l => l.id === t.dataset.lsel) || {}).proposal_id;
    const lines = S.lines.filter(l => l.proposal_id === ppId);
    if (t.dataset.lselall) { for (const l of lines) t.checked ? S.lineSel.add(l.id) : S.lineSel.delete(l.id); for (const c of document.querySelectorAll('[data-lsel]')) if (lines.some(l => l.id === c.dataset.lsel)) c.checked = t.checked; }
    else t.checked ? S.lineSel.add(t.dataset.lsel) : S.lineSel.delete(t.dataset.lsel);
    const lb = document.querySelector(`[data-lsellbl="${ppId}"]`); if (lb) lb.textContent = selLabel(ppId, lines);
    const all = document.querySelector(`[data-lselall="${ppId}"]`); if (all) all.checked = lines.length && lines.every(l => S.lineSel.has(l.id));
    return true;
  }
  if (t.dataset.pfilter) { S.pfilters[t.dataset.pfilter] = t.value; renderProposals(); return true; }
  return false;
});

Object.assign(ACT, {
  'pp-toggle': (b, e) => { if (e.target.closest('button,input,select,a')) return; const id = b.dataset.id; S.pexpanded.has(id) ? S.pexpanded.delete(id) : S.pexpanded.add(id); renderProposals(); },
  'goto-pr': b => { S.tab = 'track'; S.expanded.add(b.dataset.id); const pr = D().pr.get(b.dataset.id); S.filters = { ...S.filters, q: pr ? pr.pr_no : '', status: '', kpi: '' }; hooks.render(); },
  'pp-create': async () => {
    const sel = buyCandidates().filter(x => S.buySel.has(x.d.id)); if (!sel.length) return;
    const mats = new Set(sel.map(x => x.m.id)); const sites = [...new Set(sel.map(x => (siteById(x.pr.site_id) || {}).code))];
    const { action, data } = await modal({
      title: 'Lập đề xuất mua gửi Thu mua',
      body: `<p class="small">${sel.length} đợt · gộp thành <b>${mats.size} dòng</b> vật tư · công trường: ${esc(sites.join(', '))}</p>
        <div class="form"><label class="f full"><span class="req">Tiêu đề</span><input id="pp-title" value="Đề xuất mua vật tư ${fmtD(todayISO())} — ${esc(sites.join(', '))}"></label>
        <label class="f full">Ghi chú cho Thu mua<textarea id="pp-note" rows="2" placeholder="vd: Ưu tiên giao trước ngày 05/12"></textarea></label></div>
        <h4 class="mt mb-s">Nhập một lần cho cả đề xuất <span class="small muted">(không bắt buộc)</span></h4>
        <p class="small muted mb-s">Áp cho mọi dòng và tự ghi vào các PR liên quan — không phải nhập ngày về từng món ở PR nữa. Để trống thì giữ ngày về / NCC đã nhập ở PR (nếu có); sửa riêng từng dòng sau ở danh sách đề xuất.</p>
        <div class="form"><label class="f">Nhà cung cấp<input id="pp-sup" placeholder="vd: Hòa Phát"></label>
          <label class="f">Ngày về dự kiến<input type="date" id="pp-eta" min="${todayISO()}"></label>
          <label class="f">Số PO<input id="pp-po" placeholder="để trống = dùng số đề xuất"></label>
          <label class="f">Trạng thái<select id="pp-st"><option value="da_gui">Đã gửi Thu mua</option><option value="dang_mua">Đang mua</option><option value="da_mua">Đã mua</option></select></label></div>`,
      actions: [{ label: 'Huỷ', value: null }, { label: 'Gửi Thu mua', value: 'ok', primary: true, validate: v => v.title.trim() ? null : 'Nhập tiêu đề' }],
      read: ov => ({ title: $('#pp-title', ov).value, note: $('#pp-note', ov).value, defaults: { supplier: $('#pp-sup', ov).value.trim(), eta: $('#pp-eta', ov).value, po_no: $('#pp-po', ov).value.trim() }, status: $('#pp-st', ov).value }),
    });
    if (action !== 'ok') return;
    let res;
    const ok = await runAction(async () => {
      res = await ctx.B.createProposal(data.title, data.note, sel.map(x => x.d.id), [], data.defaults);
      if (res && data.status !== 'da_gui') await ctx.B.updateProposal(res.pp_no, data.status, null);
    }, null, () => S.buySel.clear());
    if (ok && res) { toast(`Đã gửi ${res.pp_no} cho Thu mua`, 'ok'); S.pexpanded.add(res.id); renderProposals(); }
  },
  'pp-manual': async () => {
    const { action, data } = await modal({
      title: 'Đề xuất mua bổ sung kho tổng',
      body: `<p class="small muted">Mỗi dòng: <b>Mã VT · Số lượng · Ngày cần (tuỳ chọn) · Ghi chú</b>. Ví dụ mua dự trữ cho kho tổng.</p>
        <div class="form"><label class="f full"><span class="req">Tiêu đề</span><input id="pm-title" value="Mua bổ sung kho tổng ${fmtD(todayISO())}"></label></div>
        <textarea id="pm-box" rows="8" placeholder="KC-0005\t300\nDC-0003\t50"></textarea>`,
      actions: [{ label: 'Huỷ', value: null }, { label: 'Gửi Thu mua', value: 'ok', primary: true, validate: v => !v.title.trim() ? 'Nhập tiêu đề' : !parsePaste(v.text).length ? 'Chưa có dòng nào' : null }],
      read: ov => ({ title: $('#pm-title', ov).value, text: $('#pm-box', ov).value }),
    });
    if (action !== 'ok') return;
    const manual = parsePaste(data.text).map(c => ({ code: c[0], qty: parseNum(c[1]), need_date: /^\d{4}-\d{2}-\d{2}$/.test(c[2] || '') ? c[2] : null, note: c[3] || '' }));
    let res;
    const ok = await runAction(async () => { res = await ctx.B.createProposal(data.title, null, [], manual); });
    if (ok && res) { toast(`Đã gửi ${res.pp_no} cho Thu mua`, 'ok'); S.pexpanded.add(res.id); renderProposals(); }
  },
  'pp-status': b => {
    const p = S.proposals.find(x => x.id === b.dataset.id);
    const st = $(`[data-ppst="${b.dataset.id}"]`).value, note = $(`[data-ppnote="${b.dataset.id}"]`).value;
    runAction(() => ctx.B.updateProposal(p.pp_no, st, note), `Đã cập nhật ${p.pp_no}: ${PP_ST[st][0]}`);
  },
  'pp-all': b => {
    const p = S.proposals.find(x => x.id === b.dataset.id); const bar = $(`[data-ppbulk="${b.dataset.id}"]`);
    const f = {}; for (const i of bar.querySelectorAll('[data-pa]')) if (i.value.trim()) f[i.dataset.pa] = i.value.trim();
    if (!Object.keys(f).length) return toast('Nhập ít nhất một ô (NCC, ngày về hoặc PO)', 'err');
    const sel = S.lines.filter(l => l.proposal_id === p.id && S.lineSel.has(l.id));
    if (sel.length) runAction(async () => { for (const l of sel) await ctx.B.updateProposalLine(l.id, f); }, `Đã áp dụng cho ${sel.length} dòng đã chọn của ${p.pp_no} và các PR liên quan`, () => { for (const l of sel) S.lineSel.delete(l.id); });
    else runAction(() => ctx.B.updateProposalAll(p.pp_no, f), `Đã áp dụng cho mọi dòng của ${p.pp_no} và các PR liên quan`);
  },
  'pp-save-all': async b => {
    const p = S.proposals.find(x => x.id === b.dataset.id);
    const trs = [...document.querySelectorAll('tr[data-line]')].filter(tr => S.lines.some(l => l.id === tr.dataset.line && l.proposal_id === p.id));
    const jobs = [];
    for (const tr of trs) {
      const l = S.lines.find(x => x.id === tr.dataset.line); const v = k => tr.querySelector(`[data-lf="${k}"]`).value;
      const price = v('unit_price').trim(); if (price && !(parseNum(price) >= 0)) return toast(`Dòng ${l.line_no}: đơn giá không hợp lệ`, 'err');
      const f = { supplier: v('supplier').trim(), unit_price: price === '' ? '' : parseNum(price), eta: v('eta'), po_no: v('po_no').trim(), note: v('note').trim() };
      const same = (f.supplier || null) === (l.supplier || null) && (f.unit_price === '' ? null : f.unit_price) === (l.unit_price == null ? null : Number(l.unit_price))
        && (f.eta || null) === (l.eta || null) && (f.po_no || null) === (l.po_no || null) && (f.note || null) === (l.note || null);
      if (!same) jobs.push([l.id, f]);
    }
    if (!jobs.length) return toast('Không có dòng nào thay đổi', '');
    runAction(async () => { for (const [id, f] of jobs) await ctx.B.updateProposalLine(id, f); }, `Đã lưu ${jobs.length} dòng — ngày về / NCC đã cập nhật vào các PR liên quan`);
  },
  'pp-line-save': b => {
    const tr = b.closest('tr'); const v = k => $(`[data-lf="${k}"]`, tr).value;
    const price = v('unit_price').trim(); if (price && !(parseNum(price) >= 0)) return toast('Đơn giá không hợp lệ', 'err');
    runAction(() => ctx.B.updateProposalLine(b.dataset.id, { supplier: v('supplier'), unit_price: price === '' ? '' : parseNum(price), eta: v('eta'), po_no: v('po_no'), note: v('note') }), 'Đã lưu — ngày về đã cập nhật vào các PR liên quan');
  },
  'pp-export': b => exportPP(S.proposals.filter(p => p.id === b.dataset.id)),
  'pp-export-all': () => exportPP(S.proposals.filter(p => !S.pfilters.status || p.status === S.pfilters.status)),
});
