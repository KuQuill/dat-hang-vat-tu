// Kho → Danh mục mã vật tư (phòng vật tư / quản trị): sửa tên, gộp mã trùng — luôn giữ tên / mã cũ để tra cứu
import { S, ctx, ACT, INPUTS, $, esc, norm, fmtD, fmtN, round6, debounce, modal, runAction, toast, D, groupName, kindOf,
         matchMaterials, prepQuery, scoreMat, isStaff } from './core.js';

if (!S.cfilters) S.cfilters = { q: '', dups: false, old: false };
const LIMIT = 300;

// Khoá so trùng: tên + quy cách bỏ dấu, bỏ khoảng trắng / ký tự đặc biệt
const dupKey = m => norm(`${m.name} ${m.spec || ''}`).replace(/[^a-z0-9]/g, '');
function stats() {
  const dd = D(); const use = new Map(), qty = new Map(), al = new Map(), grp = new Map();
  for (const i of S.items) use.set(i.material_id, (use.get(i.material_id) || 0) + 1);
  for (const s of S.stock) qty.set(s.material_id, round6((qty.get(s.material_id) || 0) + Number(s.qty)));
  for (const a of S.assets) if (a.active !== false) qty.set(a.material_id, (qty.get(a.material_id) || 0) + 1);
  for (const a of (S.aliases || [])) { if (!al.has(a.material_id)) al.set(a.material_id, []); al.get(a.material_id).push(a); }
  for (const m of S.materials) if (m.active !== false) { const k = dupKey(m); if (!grp.has(k)) grp.set(k, []); grp.get(k).push(m); }
  const dupOf = new Map(); for (const arr of grp.values()) if (arr.length > 1) for (const m of arr) dupOf.set(m.id, arr);
  return { dd, use, qty, al, dupOf };
}
const aliasText = a => `${a.code && a.kind === 'gop' ? `<span class="mono">${esc(a.code)}</span> ` : ''}${esc(a.name)}${a.spec ? ` · ${esc(a.spec)}` : ''}${a.unit ? ` (${esc(a.unit)})` : ''}`;

export function catalogShell() {
  const f = S.cfilters;
  return `<div class="filters f4">
      <input data-cfilter="q" value="${esc(f.q)}" placeholder="🔍 Tìm mã, tên hiện tại hoặc tên cũ…">
      <div class="checks">
        <label><input type="checkbox" data-cfilter="dups" ${f.dups ? 'checked' : ''}> Chỉ mã có thể trùng</label>
        <label><input type="checkbox" data-cfilter="old" ${f.old ? 'checked' : ''}> Hiện cả mã đã gộp / ngừng dùng</label>
      </div>
    </div>
    <p class="small muted mb-s">Một vật tư bị lưu thành nhiều mã (đặt tên khác nhau) → bấm <b>🔀 Gộp</b> để chuyển PR, đề xuất mua, tồn kho, tài sản về một mã giữ lại; mã kia ngừng dùng.
      <b>✏ Sửa tên</b> để chuẩn hoá tên. Tên / mã cũ luôn được giữ và hiện bên dưới, gõ tên cũ khi đặt hàng vẫn ra mã đang dùng.</p>
    <div id="cat-table"></div>`;
}
export function renderCatalog() {
  const el = $('#cat-table'); if (!el) return;
  const f = S.cfilters, q = norm(f.q); const st = stats();
  let list = S.materials.filter(m => (f.old || m.active !== false) && (!f.dups || st.dupOf.has(m.id)));
  if (q) list = list.filter(m => norm(`${m.code} ${m.name} ${m.spec || ''}`).includes(q) || (st.al.get(m.id) || []).some(a => norm(`${a.code || ''} ${a.name} ${a.spec || ''}`).includes(q)));
  // nhóm trùng đứng cạnh nhau
  list.sort((a, b) => f.dups ? dupKey(a).localeCompare(dupKey(b)) || a.code.localeCompare(b.code) : a.code.localeCompare(b.code));
  const nDup = new Set([...st.dupOf.values()]).size;
  const rows = list.slice(0, LIMIT).map(m => {
    const al = st.al.get(m.id) || []; const dup = st.dupOf.get(m.id); const merged = m.merged_into && st.dd.mat.get(m.merged_into);
    return `<tr class="${m.active === false ? 'muted-row' : ''}${dup ? ' dup-row' : ''}">
      <td class="mono nowrap">${esc(m.code)}${m.is_new ? ' <span class="badge b-blue">mới</span>' : ''}</td>
      <td><b>${esc(m.name)}</b>${m.spec ? `<div class="small">${esc(m.spec)}</div>` : ''}
        ${al.length ? `<div class="small muted old-names">Tên cũ: ${al.map(aliasText).join(' · ')}</div>` : ''}
        ${dup ? `<div class="small warn-text">⚠ Có thể trùng với: ${dup.filter(x => x !== m).map(x => `<span class="mono">${esc(x.code)}</span>`).join(', ')}</div>` : ''}
        ${merged ? `<div class="small muted">→ đã gộp vào <span class="mono">${esc(merged.code)}</span> ${esc(merged.name)}</div>` : ''}</td>
      <td>${esc(m.unit)}</td>
      <td class="small">${esc(groupName(m.group_code))}</td>
      <td class="right">${st.use.get(m.id) || 0}</td>
      <td class="right">${fmtN(st.qty.get(m.id) || 0)}</td>
      <td class="nowrap">${m.active !== false ? `<button class="btn sm" data-act="mat-rename" data-id="${m.id}">✏ Sửa tên</button> <button class="btn sm" data-act="mat-merge" data-id="${m.id}">🔀 Gộp…</button>` : ''}</td></tr>`;
  }).join('');
  el.innerHTML = `<div class="small muted mb-s">${list.length} mã${list.length > LIMIT ? ` — hiện ${LIMIT} mã đầu, gõ tìm để thu hẹp` : ''} · <a href="#" data-act="cat-dups">${nDup} nhóm có thể trùng</a></div>
    <div class="table-wrap"><table class="cat-table"><thead><tr><th>Mã</th><th>Tên vật tư · quy cách</th><th>ĐVT</th><th>Nhóm</th><th class="right" title="Số dòng PR dùng mã này">Dòng PR</th><th class="right" title="Tồn kho (mọi nơi)">Tồn</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7" class="muted">Không có mã nào khớp.</td></tr>'}</tbody></table></div>`;
}
const onC = debounce(renderCatalog, 200);
INPUTS.push(e => {
  const t = e.target; const k = t.dataset.cfilter; if (!k) return false;
  S.cfilters[k] = t.type === 'checkbox' ? t.checked : t.value; t.type === 'checkbox' ? renderCatalog() : onC(); return true;
});

// Độ giống nhau giữa hai tên (0–1) — tên mới khác hẳn tên cũ thì cảnh báo
const likeness = (a, b) => Math.max(scoreMat(prepQuery(a), { code: '\u0000', name: b, spec: '' }), scoreMat(prepQuery(b), { code: '\u0000', name: a, spec: '' }));

async function renameDialog(id) {
  const m = D().mat.get(id); if (!m) return;
  const al = (S.aliases || []).filter(a => a.material_id === id);
  const n = S.items.filter(i => i.material_id === id).length;
  const { action, data } = await modal({
    title: `Sửa tên vật tư ${m.code}`,
    body: `<dl class="kv"><dt>Tên hiện tại</dt><dd><b>${esc(m.name)}</b>${m.spec ? ` · ${esc(m.spec)}` : ''} (${esc(m.unit)})</dd>
        ${al.length ? `<dt>Tên cũ</dt><dd class="small">${al.map(a => `${aliasText(a)} <span class="muted">— ${a.kind === 'gop' ? 'gộp mã' : 'đổi tên'} ${esc(fmtD(a.changed_at))}</span>`).join('<br>')}</dd>` : ''}
        <dt>Đang dùng</dt><dd>${n} dòng PR — các PR này sẽ hiện tên mới</dd></dl>
      <div class="form mt"><label class="f full"><span class="req">Tên mới</span><input id="rn-name" value="${esc(m.name)}" maxlength="300"></label>
        <label class="f">Quy cách<input id="rn-spec" value="${esc(m.spec || '')}"></label>
        <label class="f"><span class="req">Đơn vị tính</span><input id="rn-unit" value="${esc(m.unit)}"></label></div>
      <div id="rn-warn" class="mt-s"></div>
      <p class="small muted">Tên cũ <b>${esc(m.name)}</b> được giữ lại trong lịch sử của mã và vẫn tìm ra mã này khi đặt hàng. Muốn đổi sang <b>vật tư khác</b> thì đừng sửa tên — hãy tạo mã mới.</p>`,
    onOpen: ov => {
      const upd = () => {
        const nn = $('#rn-name', ov).value.trim(); const s = nn ? likeness(nn, m.name) : 1;
        $('#rn-warn', ov).innerHTML = s < 0.35 ? `<label class="late-text small"><input type="checkbox" id="rn-sure"> ⚠ Tên mới <b>khác hẳn</b> tên cũ “${esc(m.name)}”. Tôi chắc chắn đây vẫn là <b>cùng một loại vật tư</b>.</label>` : '';
      };
      ov.addEventListener('input', e => { if (e.target.id === 'rn-name') upd(); }); upd();
    },
    actions: [{ label: 'Huỷ', value: null }, { label: 'Lưu tên mới', value: 'ok', primary: true,
      validate: v => !v.name.trim() ? 'Nhập tên vật tư' : !v.unit.trim() ? 'Nhập đơn vị tính' : v.needSure && !v.sure ? 'Tên mới khác hẳn tên cũ — tick xác nhận cùng loại vật tư' : null }],
    read: ov => ({ name: $('#rn-name', ov).value, spec: $('#rn-spec', ov).value, unit: $('#rn-unit', ov).value, needSure: !!$('#rn-sure', ov), sure: !!($('#rn-sure', ov) || {}).checked }),
  });
  if (action !== 'ok') return;
  runAction(() => ctx.B.renameMaterial(id, data), `Đã đổi tên ${m.code} — tên cũ vẫn được lưu`);
}

async function mergeDialog(id) {
  const m = D().mat.get(id); if (!m) return;
  const st = stats(); const kind = kindOf(id);
  const ok = x => x && x.id !== id && x.active !== false && !x.merged_into && kindOf(x.id) === kind;
  const sugg = () => { const seen = new Set(); const out = [];
    for (const x of (st.dupOf.get(id) || [])) if (ok(x) && !seen.has(x.id)) { seen.add(x.id); out.push(x); }
    // cùng tên + quy cách, rồi cùng tên bỏ các con số (vd PCB30 / PCB40) — người dùng tự xem lại trước khi gộp
    for (const qq of [`${m.name} ${m.spec || ''}`, m.name.replace(/\d+(?:[.,]\d+)?/g, ' ')])
      for (const { m: x } of matchMaterials(qq, 12, 0.35)) if (ok(x) && !seen.has(x.id)) { seen.add(x.id); out.push(x); }
    return out.slice(0, 10); };
  const card = x => `<b class="mono">${esc(x.code)}</b> ${esc(x.name)}${x.spec ? ` · ${esc(x.spec)}` : ''} (${esc(x.unit)})<div class="small muted">${esc(groupName(x.group_code))} · ${st.use.get(x.id) || 0} dòng PR · tồn ${fmtN(st.qty.get(x.id) || 0)}</div>`;
  const opt = x => `<label class="merge-opt"><input type="radio" name="mg-to" value="${x.id}"> <span>${card(x)}</span></label>`;
  let picked = null;
  const { action } = await modal({
    title: `Gộp mã ${m.code} vào mã khác`, wide: true,
    body: `<div class="merge-from"><div class="small muted">Mã sẽ <b>ngừng dùng</b>:</div>${card(m)}</div>
      <p class="small mt">Chọn <b>mã giữ lại</b> (cùng loại vật tư). Mọi dòng PR, đề xuất mua, tồn kho, tài sản của <span class="mono">${esc(m.code)}</span> chuyển sang mã giữ lại; tên “${esc(m.name)}” thành tên cũ của mã đó.</p>
      <input id="mg-q" placeholder="🔍 Tìm mã giữ lại theo mã / tên…" class="mt-s">
      <div id="mg-list" class="merge-list mt-s">${sugg().map(opt).join('') || '<p class="small muted">Không thấy mã gần giống — gõ tìm ở trên.</p>'}</div>
      <div id="mg-sum" class="mt-s"></div>`,
    onOpen: ov => {
      const show = () => {
        const x = picked && D().mat.get(picked);
        $('#mg-sum', ov).innerHTML = x ? `<div class="merge-sum">${x.unit.trim().toLowerCase() !== m.unit.trim().toLowerCase() ? `<p class="late-text small">⚠ Khác đơn vị tính: ${esc(m.unit)} → ${esc(x.unit)}. Số lượng cũ giữ nguyên con số — chỉ gộp khi hai đơn vị thật sự như nhau.</p>` : ''}
          <p><span class="mono">${esc(m.code)}</span> ➜ <b class="mono">${esc(x.code)}</b> ${esc(x.name)}</p>
          <label><input type="checkbox" id="mg-sure"> Tôi đã kiểm tra: hai mã là <b>cùng một vật tư</b>. Gộp xong không tách lại được.</label></div>` : '';
      };
      ov.addEventListener('change', e => { if (e.target.name === 'mg-to') { picked = e.target.value; show(); } });
      $('#mg-q', ov).addEventListener('input', debounce(e => {
        const v = e.target.value.trim();
        const list = v ? matchMaterials(v, 15, 0.3).map(r => r.m).filter(ok) : sugg();
        $('#mg-list', ov).innerHTML = list.map(opt).join('') || '<p class="small muted">Không tìm thấy mã phù hợp (chỉ gộp được vào mã cùng loại, đang dùng).</p>';
        picked = null; show();
      }, 200));
    },
    actions: [{ label: 'Huỷ', value: null }, { label: '🔀 Gộp mã', value: 'ok', danger: true,
      validate: v => !v.to ? 'Chọn mã giữ lại' : !v.sure ? 'Tick xác nhận hai mã là cùng một vật tư' : null }],
    read: ov => ({ to: ($('input[name=mg-to]:checked', ov) || {}).value, sure: !!($('#mg-sure', ov) || {}).checked }),
  });
  if (action !== 'ok' || !picked) return;
  const into = D().mat.get(picked);
  runAction(async () => {
    const r = await ctx.B.mergeMaterial(id, picked);
    if (r) toast(`Đã chuyển ${r.items || 0} dòng PR, ${r.lines || 0} dòng đề xuất, ${r.stock || 0} dòng tồn kho, ${r.assets || 0} tài sản`, 'ok');
  }, `Đã gộp ${m.code} vào ${into ? into.code : ''}`);
}

Object.assign(ACT, {
  'mat-rename': b => { if (isStaff()) renameDialog(b.dataset.id); },
  'mat-merge': b => { if (isStaff()) mergeDialog(b.dataset.id); },
  'cat-dups': (b, e) => { e.preventDefault(); S.cfilters.dups = true; const c = $('[data-cfilter="dups"]'); if (c) c.checked = true; renderCatalog(); },
});
