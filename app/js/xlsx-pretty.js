// Xuất Excel "dễ đọc" cho phòng vật tư: định dạng như phiếu PDF — tiêu đề từng PR, ảnh vật tư nhúng trong ô,
// link sản phẩm bấm được, cột rộng hợp lý, cố định dòng tiêu đề, lọc. Dùng ExcelJS (tải khi cần).
import { S, ctx, D, CONFIG, toast, fmtD, fmtDT, fmtN, PR_ST, IT_ST, ISSUES, RESOLUTION, allocText, profName, siteById } from './core.js';

let lib = null;
const loadExcelJS = () => lib || (lib = new Promise((res, rej) => {
  if (window.ExcelJS) return res(window.ExcelJS);
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
  s.onload = () => res(window.ExcelJS); s.onerror = () => { lib = null; rej(new Error('Không tải được thư viện Excel (kiểm tra mạng)')); };
  document.head.appendChild(s);
}));

/* ---------- Ảnh: đường dẫn kho ảnh → JPEG nhỏ (base64) để nhúng ---------- */
const thumbCache = new Map();
async function thumbs(paths, max = 220) {
  const need = [...new Set(paths)].filter(p => p && !thumbCache.has(`${p}|${max}`));
  if (need.length) {
    let urls = {};
    try { for (let k = 0; k < need.length; k += 100) Object.assign(urls, await ctx.B.imageUrls(need.slice(k, k + 100))); } catch { /* mất mạng: bỏ ảnh */ }
    const one = async p => {
      const u = urls[p]; if (!u) return thumbCache.set(`${p}|${max}`, null);
      try {
        const b = await (await fetch(u)).blob(); const ou = URL.createObjectURL(b);
        const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = ou; });
        const k = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(ou);
        thumbCache.set(`${p}|${max}`, { b64: c.toDataURL('image/jpeg', 0.8).split(',')[1], w: c.width, h: c.height });
      } catch { thumbCache.set(`${p}|${max}`, null); }
    };
    for (let k = 0; k < need.length; k += 6) await Promise.all(need.slice(k, k + 6).map(one));
  }
  return p => thumbCache.get(`${p}|${max}`) || null;
}

/* ---------- Link ---------- */
const URL_RE = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/i;
function linkOf(text) {
  const m = String(text || '').match(URL_RE); if (!m) return null;
  let u = m[0].replace(/[.,;:!?)\]}]+$/, ''); if (/^www\./i.test(u)) u = 'https://' + u; return u;
}

/* ---------- Kiểu chung ---------- */
const C = { brand: 'FF44502A', head: 'FFE9ECDD', band: 'FFF4F6EE', line: 'FFBFC4B3', link: 'FF0645AD', late: 'FFC62828', warn: 'FFB26A00' };
const thin = { style: 'thin', color: { argb: C.line } };
const BOX = { top: thin, left: thin, bottom: thin, right: thin };
function styleHeader(row) {
  row.eachCell(c => { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.brand } };
    c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }; c.border = BOX; });
  row.height = 32;
}
function cellLink(cell, text) {
  const u = linkOf(text);
  cell.value = u ? { text: String(text), hyperlink: u } : (text || '');
  if (u) cell.font = { color: { argb: C.link }, underline: true };
}
function title(ws, text, sub, ncol) {
  ws.mergeCells(1, 1, 1, ncol); ws.mergeCells(2, 1, 2, ncol);
  ws.getCell(1, 1).value = text; ws.getCell(1, 1).font = { bold: true, size: 15, color: { argb: C.brand } };
  ws.getCell(2, 1).value = sub; ws.getCell(2, 1).font = { italic: true, size: 10, color: { argb: 'FF555555' } };
  ws.getRow(1).height = 24;
}
async function save(wb, name) {
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = name + '.xlsx'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
function addImage(wb, ws, t, col, row, hPx) {
  if (!t) return false;
  const id = wb.addImage({ base64: t.b64, extension: 'jpeg' });
  const k = Math.min(1, hPx / t.h, 110 / t.w);
  ws.addImage(id, { tl: { col: col - 1 + 0.05, row: row - 1 + 0.05 }, ext: { width: Math.round(t.w * k), height: Math.round(t.h * k) }, editAs: 'oneCell' });
  return true;
}
// Trang ảnh: 3 ảnh mỗi hàng, chú thích dưới ảnh (giống trang ảnh của phiếu PDF)
function imageSheet(wb, list, get) {
  if (!list.length) return;
  const ws = wb.addWorksheet('Hinh anh', { views: [{ showGridLines: false }] });
  ws.columns = [{ width: 34 }, { width: 34 }, { width: 34 }];
  title(ws, 'HÌNH ẢNH ĐÍNH KÈM', `${list.length} ảnh của các PR trong file`, 3);
  let r = 4;
  for (let k = 0; k < list.length; k += 3) {
    ws.getRow(r).height = 150; ws.getRow(r + 1).height = 30;
    list.slice(k, k + 3).forEach((it, c) => {
      const t = get(it.path);
      if (t) { const id = wb.addImage({ base64: t.b64, extension: 'jpeg' }); const s = Math.min(1, 190 / t.h, 230 / t.w);
        ws.addImage(id, { tl: { col: c + 0.05, row: r - 1 + 0.05 }, ext: { width: Math.round(t.w * s), height: Math.round(t.h * s) }, editAs: 'oneCell' }); }
      else ws.getCell(r, c + 1).value = '(không tải được ảnh)';
      const cap = ws.getCell(r + 1, c + 1); cap.value = it.cap; cap.alignment = { wrapText: true, vertical: 'top' }; cap.font = { size: 9.5 };
    });
    r += 2;
  }
}

/* ---------- 1. Theo dõi PR (thay cho file dữ liệu thô) ---------- */
export async function exportTrackPretty(prs) {
  if (!prs.length) return toast('Không có dữ liệu để xuất', 'err');
  toast('Đang tạo file Excel (tải ảnh)…', '');
  const ExcelJS = await loadExcelJS();
  const dd = D();
  const atts = S.atts.filter(a => !a.delivery_id && prs.some(p => p.id === a.pr_id));
  const getS = await thumbs(atts.map(a => a.path), 160);
  const getL = await thumbs(atts.map(a => a.path), 420);
  const wb = new ExcelJS.Workbook(); wb.creator = CONFIG.COMPANY;
  const ws = wb.addWorksheet('Theo doi PR', { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  const cols = [['#', 5], ['Mã VT', 11], ['Vật tư', 30], ['Quy cách', 20], ['ĐVT', 7], ['SL đặt', 8], ['Đợt', 6], ['SL đợt', 8], ['Nguồn', 10],
    ['NCC', 16], ['Số PO', 12], ['Ngày về dự kiến', 12], ['Ngày nhận', 11], ['Trạng thái', 13], ['Ghi chú / link sản phẩm', 34], ['Ảnh', 17]];
  ws.columns = cols.map(([, w]) => ({ width: w }));
  title(ws, 'THEO DÕI ĐƠN ĐẶT VẬT TƯ', `${CONFIG.COMPANY} · ${prs.length} PR · xuất ${fmtDT(new Date().toISOString())} bởi ${profName(S.user && S.user.id) || ''}`, cols.length);
  const hr = ws.getRow(4); hr.values = cols.map(c => c[0]); styleHeader(hr);
  let r = 5; const imgList = [];
  for (const p of prs) {
    // Dải tiêu đề PR (giống phần đầu phiếu PDF)
    ws.mergeCells(r, 1, r, cols.length);
    const h = ws.getCell(r, 1);
    const info = [`${p.pr_no}${p.title && p.title !== p.pr_no ? ' — ' + p.title : ''}`, `Dự án ${p.site_code}`, `Người đặt: ${p.requester}`, `Cần ngày ${fmtD(p.need_date)}`,
      p.delivery_place ? `Nơi nhận: ${p.delivery_place}${p.receiver_name ? ' (' + p.receiver_name + (p.receiver_phone ? ' ' + p.receiver_phone : '') + ')' : ''}` : '',
      (PR_ST[p.status] || [p.status])[0] + (p.late ? ' · TRỄ HẠN' : '')].filter(Boolean).join('   ·   ');
    h.value = info; h.font = { bold: true, size: 11.5, color: { argb: p.late ? C.late : 'FF1F2A10' } };
    h.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.head } }; h.alignment = { vertical: 'middle', wrapText: true }; h.border = BOX;
    ws.getRow(r).height = 30; r++;
    if (p.note) { ws.mergeCells(r, 1, r, cols.length); const n = ws.getCell(r, 1); cellLink(n, 'Ghi chú PR: ' + p.note); n.alignment = { wrapText: true }; ws.getRow(r).height = 20; r++; }
    const general = atts.filter(a => a.pr_id === p.id && !a.item_id);
    for (const a of atts.filter(a => a.pr_id === p.id)) {
      const it = a.item_id && p.its.find(i => i.id === a.item_id);
      imgList.push({ path: a.path, cap: `${p.pr_no} · ${it ? 'Dòng ' + it.line_no + ' · ' + it.code + ' ' + it.name : 'Ảnh chung'}` });
    }
    for (const i of p.its) {
      const bs = i.batches.length ? i.batches : [null];
      const lineImgs = atts.filter(a => a.item_id === i.id);
      bs.forEach((b, k) => {
        const row = ws.getRow(r);
        const st = b ? b.status : i.status;
        row.values = [k ? '' : i.line_no, k ? '' : i.code, k ? '' : i.name, k ? '' : i.spec, i.unit, k ? '' : Number(i.qty),
          b ? b.batch_no : '', b ? Number(b.qty) : '', b ? (b.source === 'kho' ? 'Kho tổng' : 'Mua mới') : '',
          (b ? b.supplier : i.supplier) || '', (b ? b.po_no : i.po_no) || '', fmtD(b ? b.eta : i.eta) || '', fmtD(b ? b.received_date : i.received_date) || '',
          (IT_ST[st] || [''])[0], '', ''];
        const notes = [k ? '' : (i.note || ''), b && b.receipt_issues && b.receipt_issues.length ? '⚠ ' + b.receipt_issues.map(x => ISSUES[x]).join(', ') + (b.receipt_note ? ': ' + b.receipt_note : '') : '',
          b && b.resolution ? '↳ ' + RESOLUTION[b.resolution] + ': ' + (b.resolution_note || '') : '', !k && i.alloc && i.alloc.length ? '🏭 ' + allocText(i.alloc, i.qty) : ''].filter(Boolean).join('\n');
        cellLink(row.getCell(15), notes);
        row.eachCell({ includeEmpty: true }, (c, n) => { if (n <= cols.length) { c.border = BOX; c.alignment = { vertical: 'middle', wrapText: n === 3 || n === 4 || n === 15, horizontal: [6, 8].includes(n) ? 'right' : n === 1 || n === 7 ? 'center' : undefined }; } });
        if (st === 'co_van_de' || (i.late && st !== 'da_ve')) row.getCell(14).font = { bold: true, color: { argb: C.late } };
        let hgt = 22;
        if (!k && lineImgs.length) { if (addImage(wb, ws, getS(lineImgs[0].path), 16, r, 58)) hgt = 50; if (lineImgs.length > 1) row.getCell(16).value = `+${lineImgs.length - 1} ảnh (sheet Hinh anh)`; row.getCell(16).alignment = { vertical: 'bottom', horizontal: 'right' }; row.getCell(16).font = { size: 8, color: { argb: 'FF777777' } }; }
        row.height = Math.max(hgt, notes ? 16 * Math.min(4, notes.split('\n').length + Math.floor(notes.length / 45)) : 0);
        r++;
      });
    }
    if (general.length) { ws.mergeCells(r, 1, r, cols.length); const g = ws.getCell(r, 1); g.value = `📷 ${general.length} ảnh chung của PR — xem sheet "Hinh anh"`; g.font = { italic: true, size: 9.5, color: { argb: 'FF666666' } }; r++; }
    r++; // dòng trống giữa các PR
  }
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols.length } };
  imageSheet(wb, imgList, getL);
  await save(wb, `theo-doi-don-hang-${new Date().toISOString().slice(0, 10)}`);
  toast(`Đã xuất ${prs.length} PR${imgList.length ? ' · ' + imgList.length + ' ảnh' : ''}`, 'ok');
}

/* ---------- 2. Excel phân việc: thêm ảnh + link vào bảng việc ---------- */
export async function exportWorkPretty({ head, rows, bySite, byWork, guide, who, file }) {
  toast('Đang tạo file Excel (tải ảnh)…', '');
  const ExcelJS = await loadExcelJS();
  const imgOf = r => { const a = S.atts.find(x => x.item_id === r.i.id && !x.delivery_id); return a ? a.path : null; };
  const getS = await thumbs(rows.map(imgOf).filter(Boolean), 160);
  const wb = new ExcelJS.Workbook(); wb.creator = CONFIG.COMPANY;
  const ws = wb.addWorksheet('Phan viec', { views: [{ state: 'frozen', ySplit: 4, xSplit: 2 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  const H = [...head, 'Ảnh'];
  const W = [5, 34, 10, 20, 8, 8, 16, 11, 6, 11, 28, 20, 7, 8, 6, 10, 16, 12, 13, 13, 8, 18, 12, 22, 34, 28, 17];
  ws.columns = H.map((_, k) => ({ width: W[k] || 12 }));
  title(ws, 'DANH SÁCH VIỆC PHÒNG VẬT TƯ', `xuất ${fmtDT(new Date().toISOString())}${who ? ' bởi ' + who : ''} · điền Người phụ trách / Hạn xử lý để chia việc, lọc ở dòng tiêu đề`, H.length);
  const hr = ws.getRow(4); hr.values = H; styleHeader(hr);
  const PRI = { 'Cao': 'FFFDE2E1', 'Trung bình': 'FFFFF4D6' };
  rows.forEach((r, k) => {
    const row = ws.getRow(5 + k); row.values = [k + 1, ...r.cells, ''];
    const noteCol = head.indexOf('Ghi chú / link của người đặt') + 1;
    cellLink(row.getCell(noteCol), r.cells[noteCol - 2]);
    row.eachCell({ includeEmpty: true }, (c, n) => { if (n <= H.length) { c.border = BOX; c.alignment = { vertical: 'middle', wrapText: [2, 11, 12, noteCol, H.length - 1].includes(n) }; } });
    if (PRI[r.pri]) row.getCell(3).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PRI[r.pri] } };
    ['Người phụ trách', 'Hạn xử lý', 'Ghi chú phân công'].forEach(t => { const c = row.getCell(head.indexOf(t) + 1); c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFDE7' } }; });
    const p = imgOf(r); row.height = p && addImage(wb, ws, getS(p), H.length, 5 + k, 58) ? 50 : 22;
  });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: H.length } };
  const simple = (name, aoa, widths) => {
    const s = wb.addWorksheet(name); s.columns = widths.map(w => ({ width: w }));
    aoa.forEach((v, k) => { const row = s.getRow(k + 1); row.values = v; if (k === 0) styleHeader(row); else row.eachCell(c => { c.border = BOX; }); });
  };
  simple('Theo du an', bySite, [12, 10, 11, 9, ...bySite[0].slice(4, -1).map(() => 16), 8]);
  simple('Theo viec', byWork, [44, 10, 11, 10, 20]);
  const g = wb.addWorksheet('Huong dan'); g.getColumn(1).width = 120; guide.forEach((v, k) => { g.getCell(k + 1, 1).value = v[0]; g.getCell(k + 1, 1).alignment = { wrapText: true }; });
  g.getCell(1, 1).font = { bold: true, size: 14 };
  await save(wb, file);
  toast(`Đã xuất ${rows.length} việc cần làm`, 'ok');
}
