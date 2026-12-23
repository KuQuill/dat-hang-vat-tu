// Xuất PDF phiếu đề nghị cấp vật tư (A4, có ô ký) để ký và gửi lên nhóm
import { S, ctx, CONFIG, D, ACT, esc, fmtD, fmtDT, fmtN, siteById, profName, prRequester, prEnteredBy, PR_ST, toast, vnDate, allocText, allocCode, linkify } from './core.js';

let lib = null;
const loadLib = () => lib || (lib = new Promise((res, rej) => {
  if (window.html2pdf) return res();
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js';
  s.onload = res; s.onerror = () => { lib = null; rej(new Error('Không tải được thư viện PDF (kiểm tra mạng)')); };
  document.head.appendChild(s);
}));

const cell = 'border:1px solid #444;padding:5px 6px;vertical-align:top;color:#000;background:#fff;text-align:left;font-size:12.5px;';
const head = cell + 'background:#e9ecdd;font-weight:700;';
const LINK = 'color:#0645ad;text-decoration:underline;word-break:break-all';
const lk = t => linkify(t, { style: LINK, max: 60 });
export function docHTML(pr, imgs = []) {
  const dd = D(); const site = siteById(pr.site_id) || {};
  const wc = (S.workCats || []).find(w => w.code === pr.category);
  const its = S.items.filter(i => i.pr_id === pr.id).sort((a, b) => a.line_no - b.line_no);
  const requester = prRequester(pr); const entered = prEnteredBy(pr);
  const info = [
    ['Dự án / công trường', `${esc(site.code || '')} — ${esc(site.name || '')}`],
    ['Hạng mục thi công', wc ? `${esc(wc.code)} — ${esc(wc.name)}` : esc(pr.category || '')],
    ['Người đề nghị', esc(requester)],
    ...(entered ? [['Người nhập liệu', `${esc(entered)} <i>(lập hộ)</i>`]] : []),
    ['Ngày cần có hàng', `<b>${esc(fmtD(pr.need_date))}</b>`],
    ['Nơi nhận hàng', esc(pr.delivery_place || '')],
    ['Người nhận hàng', `${esc(pr.receiver_name || '')}${pr.receiver_phone ? ' — SĐT: ' + esc(pr.receiver_phone) : ''}`],
  ];
  const hasAlloc = its.some(i => i.alloc && i.alloc.length);
  if (hasAlloc) {
    const by = new Map(); for (const i of its) for (const a of (i.alloc || [])) by.set(allocCode(a), (by.get(allocCode(a)) || 0) + 1);
    info.push(['Dùng cho các dự án', [...by].sort().map(([c, n]) => `<b>${esc(c)}</b> (${n} dòng)`).join(', ')]);
  }
  if (pr.title && pr.title !== pr.pr_no) info.push(['Diễn giải', lk(pr.title)]);
  if (pr.note) info.push(['Ghi chú', lk(pr.note)]);
  const sig = (t, name) => `<td style="width:50%;text-align:center;vertical-align:top;padding:4px">
      <div style="font-weight:700">${t}</div><div style="font-style:italic;font-size:11px">(Ký, ghi rõ họ tên)</div>
      <div style="height:78px"></div><div style="font-weight:600">${esc(name || '')}</div></td>`;
  return `<div style="font-family:'Times New Roman',Times,serif;font-size:13px;color:#000;background:#fff;width:190mm;padding:2mm">
    <table style="width:100%;border-collapse:collapse"><tr>
      <td style="vertical-align:top;width:62px"><img src="${new URL('icons/logo-1024.png', location.href).href}" alt="" style="width:54px;height:54px;display:block"></td>
      <td style="vertical-align:top"><div style="font-weight:700;font-size:15px;color:#44502a">${esc(CONFIG.COMPANY)}</div>
        <div style="font-size:12px">Dự án: ${esc(site.name || site.code || '')}</div></td>
      <td style="vertical-align:top;text-align:right;font-size:12px">Số: <b style="font-size:14px">${esc(pr.pr_no)}</b><br>Ngày lập: ${esc(fmtD(vnDate(pr.created_at)))}
        ${(pr.revision || 1) > 1 ? `<br>Lần sửa: R${pr.revision}` : ''}</td></tr></table>
    <div style="text-align:center;margin:14px 0 4px;font-size:18px;font-weight:700">PHIẾU ĐỀ NGHỊ CẤP VẬT TƯ${site.is_workshop ? ' – XƯỞNG' : ''}</div>
    <div style="text-align:center;font-style:italic;margin-bottom:12px">(Purchase Request)</div>
    <table style="width:100%;border-collapse:collapse;margin-bottom:10px">${info.map(([k, v]) => `<tr><td style="width:34%;padding:3px 0;color:#222">${k}:</td><td style="padding:3px 0">${v}</td></tr>`).join('')}</table>
    <table style="width:100%;border-collapse:collapse;font-size:12.5px">
      <thead><tr style="background:#e9ecdd">
        <th style="${head}width:6%">STT</th><th style="${head}width:14%">Mã vật tư</th><th style="${head}">Tên vật tư</th><th style="${head}width:16%">Quy cách</th>
        <th style="${head}width:8%">ĐVT</th><th style="${head}width:10%;text-align:right">Số lượng</th>${hasAlloc ? `<th style="${head}width:20%">Dùng cho dự án</th>` : ''}<th style="${head}width:${hasAlloc ? 12 : 16}%">Ghi chú</th></tr></thead>
      <tbody>${its.map(i => { const m = dd.mat.get(i.material_id) || {}; return `<tr style="page-break-inside:avoid">
        <td style="${cell}text-align:center">${i.line_no}</td><td style="${cell}">${esc(m.code || '')}</td><td style="${cell}">${esc(m.name || '')}</td>
        <td style="${cell}">${esc(m.spec || '')}</td><td style="${cell}">${esc(i.unit)}</td><td style="${cell}text-align:right">${fmtN(i.qty)}</td>${hasAlloc ? `<td style="${cell}">${esc(allocText(i.alloc, i.qty))}</td>` : ''}<td style="${cell}word-break:break-word">${lk(i.note || '')}</td></tr>`; }).join('')}
      </tbody></table>
    <div style="margin-top:6px;font-size:12px">Tổng số: <b>${its.length}</b> dòng vật tư · Trạng thái trên hệ thống: ${esc((PR_ST[pr.status] || [pr.status])[0])}</div>
    <table style="width:100%;border-collapse:collapse;margin-top:22px;page-break-inside:avoid"><tr>
      ${sig('Người đặt hàng', requester)}${sig('Chỉ huy trưởng', site.manager)}</tr></table>
    <div style="margin-top:16px;font-size:10.5px;color:#555;text-align:right">In từ hệ thống đặt hàng vật tư lúc ${esc(fmtDT(new Date().toISOString()))}${imgs.length ? ` · kèm ${imgs.length} ảnh ở trang sau` : ''}</div>
    ${imgsHTML(pr, imgs)}
  </div>`;
}

// Trang ảnh đính kèm: 3 ảnh mỗi hàng, chú thích theo dòng vật tư
function imgsHTML(pr, imgs) {
  if (!imgs.length) return '';
  const rows = []; for (let k = 0; k < imgs.length; k += 3) rows.push(imgs.slice(k, k + 3));
  return `<div style="page-break-before:always;padding-top:2mm">
    <div style="font-size:15px;font-weight:700;margin-bottom:2px">HÌNH ẢNH ĐÍNH KÈM — ${esc(pr.pr_no)}</div>
    <div style="font-size:11.5px;color:#444;margin-bottom:8px">${imgs.length} ảnh do người đề nghị gửi kèm PR</div>
    <table style="width:100%;border-collapse:collapse;table-layout:fixed">${rows.map(r => `<tr style="page-break-inside:avoid">${[0, 1, 2].map(c => { const im = r[c];
      return `<td style="width:33.33%;padding:3px;vertical-align:top">${im ? `<div style="border:1px solid #bbb;padding:3px;text-align:center;background:#fff">
        <img src="${im.src}" alt="" style="max-width:100%;max-height:58mm;display:block;margin:0 auto">
        <div style="font-size:10.5px;margin-top:3px;text-align:left;line-height:1.25">${esc(im.cap)}</div></div>` : ''}</td>`; }).join('')}</tr>`).join('')}
    </table></div>`;
}
// Ảnh của PR (không gồm ảnh nhận hàng) → data URL đã thu nhỏ, để nhúng vào PDF
async function prImages(pr) {
  const dd = D();
  const atts = S.atts.filter(a => a.pr_id === pr.id && !a.delivery_id);
  if (!atts.length) return [];
  let urls = {};
  try { urls = await ctx.B.imageUrls([...new Set(atts.map(a => a.path))]); } catch { return []; }
  const lineOf = new Map(S.items.filter(i => i.pr_id === pr.id).map(i => [i.id, i]));
  const shrink = src => new Promise(res => {
    fetch(src).then(r => r.blob()).then(b => { const u = URL.createObjectURL(b); const im = new Image();
      im.onload = () => { const k = Math.min(1, 900 / Math.max(im.width, im.height)); const c = document.createElement('canvas');
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u); res(c.toDataURL('image/jpeg', 0.82)); };
      im.onerror = () => { URL.revokeObjectURL(u); res(null); }; im.src = u; }).catch(() => res(null));
  });
  const out = [];
  for (const a of atts.sort((x, y) => ((lineOf.get(x.item_id) || {}).line_no || 999) - ((lineOf.get(y.item_id) || {}).line_no || 999) || String(x.created_at).localeCompare(String(y.created_at)))) {
    const src = urls[a.path] && await shrink(urls[a.path]); if (!src) continue;
    const it = lineOf.get(a.item_id); const m = it ? dd.mat.get(it.material_id) || {} : null;
    out.push({ src, cap: it ? `Dòng ${it.line_no} · ${m.code || ''} ${m.name || ''}`.trim() : 'Ảnh chung' });
  }
  return out;
}

export async function exportPRPdf(prId) {
  const pr = S.prs.find(p => p.id === prId || p.pr_no === prId);
  if (!pr) return toast('Không tìm thấy PR', 'err');
  toast('Đang tạo file PDF…', '');
  let imgs = [];
  try {
    await loadLib();
    imgs = await prImages(pr);
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;left:-10000px;top:0;background:#fff';
    wrap.innerHTML = docHTML(pr, imgs);
    document.body.appendChild(wrap);
    // html2canvas chụp lệch theo vị trí cuộn trang → mất dòng / trang trắng. Cuộn về đầu khi chụp rồi trả lại.
    const sx = window.scrollX, sy = window.scrollY;
    window.scrollTo(0, 0);
    try {
      await window.html2pdf().set({
        margin: [10, 10, 12, 10], filename: `${pr.pr_no}.pdf`,
        image: { type: 'jpeg', quality: 0.95 },
        html2canvas: { scale: imgs.length > 18 ? 1.5 : 2, backgroundColor: '#ffffff', useCORS: true, scrollX: 0, scrollY: 0 },
        enableLinks: true,   // link sản phẩm trong ghi chú bấm được trong PDF
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css', 'legacy'] },
      }).from(wrap.firstElementChild).save();
    } finally { wrap.remove(); window.scrollTo(sx, sy); }
    toast(`Đã xuất ${pr.pr_no}.pdf`, 'ok');
  } catch (e) {
    // Dự phòng: mở bản in để chọn "Lưu thành PDF"
    const w = window.open('', '_blank');
    if (!w) return toast(e.message, 'err');
    w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(pr.pr_no)}</title><style>@page{size:A4;margin:10mm}body{margin:0}</style></head><body>${docHTML(pr, imgs)}<script>print()<\/script></body></html>`);
    w.document.close();
  }
}
ACT['pr-pdf'] = b => exportPRPdf(b.dataset.id);
