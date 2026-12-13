// Nhận hàng — màn hình gọn cho người ở công trường (dùng trên điện thoại)
// Liệt kê các đợt hàng đang giao tới, mỗi đợt 1 thẻ: bấm "✔ Nhận đủ" là xong (1 bước xác nhận, chụp ảnh tuỳ chọn);
// thiếu / thừa / sai / hỏng thì bấm "⚠ Có vấn đề" (hộp thoại đầy đủ như ở Theo dõi). Nhận đủ cả phiếu bằng 1 nút.
import { S, ACT, VIEWS, INPUTS, ctx, $, esc, fmtD, fmtN, todayISO, toast, modal, runAction, OPEN_ST, isStaff, isMgr, siteOptions,
         pickFiles, filesToImages, uploadImages, hooks } from './core.js';
import { enrich, receiveDialog } from './views-track.js';

const BLOCKED = ['cho_duyet', 'tu_choi', 'huy'];
const wide = () => isStaff() || isMgr();
const canConf = p => p.requested_by === S.user.id || wide() || (S.profile.site_id && S.profile.site_id === p.site_id);

/** Các đợt người dùng có thể xác nhận: now = đang giao tới, later = chưa báo giao (hàng tới sớm vẫn nhận được) */
export function receivable(siteCode) {
  const out = [];
  if (!S.user || !S.profile) return out;
  for (const p of enrich()) {
    if (BLOCKED.includes(p.status) || !canConf(p)) continue;
    if (siteCode && p.site_code !== siteCode) continue;
    const now = [], later = [];
    for (const it of p.its) for (const b of it.batches) {
      if (!b.id || !OPEN_ST.includes(b.status)) continue;
      const row = { it, b, serial: it.kind === 'tung_cai' && b.source === 'mua' };
      (b.status === 'dang_giao' ? now : later).push(row);
    }
    if (now.length || later.length) out.push({ p, now, later });
  }
  return out.sort((a, b) => (b.now.length ? 1 : 0) - (a.now.length ? 1 : 0) || (a.p.need_date || '9').localeCompare(b.p.need_date || '9'));
}
export const toReceiveCount = () => receivable(wide() ? S.rcvSite : '').reduce((n, g) => n + g.now.length, 0);

const srcText = b => b.source === 'kho' ? '🏬 Kho tổng' : '🛒 Mua mới';
function rowHtml({ it, b, serial }, now) {
  const late = b.eta && b.eta < todayISO();
  return `<div class="rcv-row">
    <div class="rcv-info">
      <div class="rcv-name">${esc(it.name)}${it.spec ? ` <span class="small muted">${esc(it.spec)}</span>` : ''}</div>
      <div class="small muted"><span class="mono">${esc(it.code)}</span> · dòng ${it.line_no}${it.batches.length > 1 ? ` · đợt ${b.batch_no}` : ''} · ${srcText(b)}${b.eta ? ` · về ${late ? '<span class="late-text">' : ''}${esc(fmtD(b.eta))}${late ? '</span>' : ''}` : ''}</div>
    </div>
    <div class="rcv-qty"><b>${fmtN(b.qty)}</b> <span>${esc(it.unit)}</span></div>
    <div class="rcv-btns">
      ${serial ? `<button class="btn ok big" data-act="receive" data-id="${b.id}">✔ Nhận (ghi biển số / seri)</button>`
               : `<button class="btn ok big" data-act="rcv-one" data-id="${b.id}">✔ Nhận đủ</button>`}
      <button class="btn big" data-act="receive" data-id="${b.id}" title="Thiếu, thừa, sai chủng loại, hư hỏng…">⚠ Có vấn đề</button>
    </div>
  </div>`;
}
function groupHtml(g, rows, now) {
  const p = g.p; const quick = rows.filter(r => !r.serial);
  return `<section class="card rcv-pr">
    <div class="rcv-head">
      <div class="rcv-title"><b class="mono">${esc(p.pr_no)}</b> <span class="badge b-gray">${esc(p.site_code)}</span>
        ${p.title && p.title !== p.pr_no ? `<div>${esc(p.title)}</div>` : ''}
        <div class="small muted">${p.need_date ? `Cần ngày ${esc(fmtD(p.need_date))} · ` : ''}${esc(p.requester)}${p.delivery_place ? ` · 📍 ${esc(p.delivery_place)}` : ''}</div></div>
      ${quick.length > 1 ? `<button class="btn primary" data-act="rcv-all" data-pr="${p.id}" data-now="${now ? 1 : 0}">✔ Nhận đủ cả ${quick.length} món</button>` : ''}
    </div>
    ${rows.map(r => rowHtml(r, now)).join('')}
  </section>`;
}

VIEWS.receive = {
  title: 'Nhận hàng',
  show: () => !!S.user,
  badge: () => toReceiveCount(),
  html() {
    const groups = receivable(wide() ? S.rcvSite : '');
    const nowG = groups.filter(g => g.now.length), laterG = groups.filter(g => g.later.length);
    const nNow = nowG.reduce((n, g) => n + g.now.length, 0), nLater = laterG.reduce((n, g) => n + g.later.length, 0);
    return `<div class="rcv">
      <h2 class="mb-s">📦 Nhận hàng</h2>
      <p class="small muted mb">Hàng tới nơi: kiểm đếm, đúng và đủ thì bấm <b>✔ Nhận đủ</b>. Thiếu, thừa, sai loại hoặc hư hỏng thì bấm <b>⚠ Có vấn đề</b> để ghi lại cho phòng vật tư xử lý.</p>
      ${wide() ? `<div class="filters mb"><select data-rcv="site" aria-label="Công trường">${siteOptions(S.rcvSite || '', 'Tất cả công trường')}</select></div>` : ''}
      <h3 class="rcv-sec">🚚 Đang giao tới <span class="badge ${nNow ? 'b-teal' : 'b-gray'}">${nNow}</span></h3>
      ${nowG.length ? nowG.map(g => groupHtml(g, g.now, true)).join('') : '<div class="card empty">Không có hàng nào đang giao tới. 👍</div>'}
      ${nLater ? `<div class="mt"><button class="btn wrap" data-act="rcv-later">${S.rcvLater ? '▾' : '▸'} Hàng chưa báo giao (${nLater}) — hàng tới sớm vẫn nhận được</button></div>
        ${S.rcvLater ? laterG.map(g => groupHtml(g, g.later, false)).join('') : ''}` : ''}
    </div>`;
  },
};

/** Hộp xác nhận nhanh: nhận đủ 1 hoặc nhiều đợt, chọn ngày nhận, chụp ảnh tuỳ chọn */
async function quickConfirm(rows, pr) {
  let photos = [];
  const list = rows.map(({ it, b }) => `<li><b>${fmtN(b.qty)} ${esc(it.unit)}</b> — ${esc(it.name)}${it.spec ? ` <span class="small muted">${esc(it.spec)}</span>` : ''}</li>`).join('');
  const { action, data } = await modal({
    title: rows.length > 1 ? `Nhận đủ ${rows.length} món — ${pr.pr_no}` : `Nhận đủ — ${pr.pr_no}`,
    body: `<p class="small muted">Xác nhận đã nhận <b>đủ số lượng, đúng chủng loại, đạt chất lượng</b>:</p><ul class="rcv-list">${list}</ul>
      <label class="f">Ngày nhận<input id="rq-date" type="date" max="${todayISO()}" value="${todayISO()}"></label>
      <div class="toolbar mt"><button class="btn" id="rq-photo" type="button">📷 Chụp ảnh hàng (không bắt buộc)</button><span class="small muted" id="rq-n"></span></div>
      <div class="thumbs" id="rq-thumbs"></div>`,
    actions: [{ label: 'Huỷ', value: null }, { label: '✔ Xác nhận đã nhận đủ', value: 'ok', primary: true,
      validate: v => !v.date ? 'Chọn ngày nhận' : v.date > todayISO() ? 'Ngày nhận không được sau hôm nay' : null }],
    read: ov => ({ date: $('#rq-date', ov).value }),
    onOpen: ov => $('#rq-photo', ov).addEventListener('click', async () => {
      const imgs = await filesToImages(await pickFiles(true, true), {});
      photos = photos.concat(imgs).slice(0, 10);
      $('#rq-thumbs', ov).innerHTML = photos.map(im => `<figure class="thumb"><img src="${URL.createObjectURL(im.blob)}" alt=""></figure>`).join('');
      $('#rq-n', ov).textContent = photos.length ? `${photos.length} ảnh` : '';
    }),
  });
  if (action !== 'ok') return;
  let done = 0;
  const ok = await runAction(async () => {
    for (const { b } of rows) { await ctx.B.confirmReceipt(b.id, { qty: Number(b.qty), issues: [], note: '', date: data.date }); done++; }
  }, rows.length > 1 ? `Đã nhận đủ ${rows.length} món` : 'Đã xác nhận nhận hàng');
  if (!ok && done) toast(`Đã nhận ${done}/${rows.length} món, các món còn lại chưa ghi được — thử lại`, 'err');
  if (done && photos.length) {
    try { const files = await uploadImages(photos, () => ({ delivery_id: rows[0].b.id })); await ctx.B.addAttachments(pr.pr_no, files); await hooks.pull(); hooks.refresh(); toast(`Đã đính kèm ${files.length} ảnh`, 'ok'); }
    catch (e) { toast('Đã xác nhận nhưng chưa tải được ảnh: ' + e.message, 'err'); }
  }
}

const findRow = id => { for (const g of receivable()) for (const r of [...g.now, ...g.later]) if (r.b.id === id) return [r, g.p]; return []; };
Object.assign(ACT, {
  'rcv-one': b => { const [r, p] = findRow(b.dataset.id); if (r) quickConfirm([r], p); },
  'rcv-all': b => {
    const g = receivable().find(x => x.p.id === b.dataset.pr); if (!g) return;
    const rows = (b.dataset.now === '1' ? g.now : g.later).filter(r => !r.serial);
    if (rows.length) quickConfirm(rows, g.p);
  },
  'rcv-later': () => { S.rcvLater = !S.rcvLater; hooks.render(); },
  'goto-receive': () => { S.tab = 'receive'; hooks.render(); window.scrollTo(0, 0); },
});
INPUTS.push(e => {
  const t = e.target;
  if (t.dataset && t.dataset.rcv === 'site') { S.rcvSite = t.value; hooks.render(); hooks.renderChrome(); return true; }
  return false;
});
export { receiveDialog };
