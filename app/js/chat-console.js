// Trang chat quản lý (chat.html): chỉ admin / giám đốc. Chọn agent để ra lệnh trực tiếp, hoặc ra lệnh cho
// Assistant để điều phối nhiều agent. Lịch sử hội thoại theo từng agent, kéo thả file, nạp hồ sơ dự án,
// phát hành biểu mẫu, nhật ký chat nhân viên (admin).
import { ApiError, ENABLED, api, autoHide, esc, filesHtml, hasSession, md, notStaffHtml } from './chatbot-core.js';

const ICON_CLIP = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l8-8"/></svg>';
const ICON_SEND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>';
const ICON_MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';

const DOC_TYPES = [['drawing', 'Bản vẽ'], ['contract', 'Hợp đồng'], ['boq', 'BoQ gốc'], ['material_list', 'Danh mục vật liệu duyệt'], ['spec', 'Chỉ dẫn kỹ thuật']];
const DOC_STATUS = [['approved', 'Approved (dùng làm căn cứ)'], ['draft', 'Draft (bản nháp)'], ['superseded', 'Superseded (hết hiệu lực)']];
const FORM_CATS = [['procurement', 'Vật tư'], ['qc', 'QC'], ['qs', 'QS'], ['report', 'Báo cáo'], ['contract', 'Hợp đồng']];
const ICON_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

// Danh mục dự phòng khi API /api/agents chưa có (bot cũ): chỉ Assistant.
const FALLBACK_AGENTS = [{ key: 'assistant', name: 'Assistant', role: 'Điều phối', icon: '🧭', needs_project: false,
  desc: 'Hiểu yêu cầu tự nhiên, tự giao cho đúng agent rồi gộp kết quả.', samples: ['Tổng hợp báo cáo công trường hôm nay của các dự án'] }];

const st = { me: null, agents: [], agent: 'assistant', convs: [], conv: null, msgs: [], files: [], busy: false, projects: null,
  project: '' };
const agentOf = k => st.agents.find(a => a.key === k) || st.agents[0] || FALLBACK_AGENTS[0];
const cur = () => agentOf(st.agent);
const LS = { get(k) { try { return localStorage.getItem('mkcbot.' + k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem('mkcbot.' + k, v); } catch { /* chế độ riêng tư */ } } };
const $ = s => document.querySelector(s);
const app = $('#app');

// ------------------------------------------------------------------ màn hình chặn (chưa đăng nhập / không đủ quyền)

function gate(html) { app.innerHTML = `<div class="mkc-gate"><div class="card">${html}</div></div>`; }

async function boot() {
  if (!ENABLED) return gate('<p>Chưa cấu hình địa chỉ bot (<code>CHATBOT_API</code> trong <code>js/config.js</code>).</p>');
  if (!hasSession()) {
    return gate(`<h3 style="margin-top:0">Cần đăng nhập</h3><p>Hãy đăng nhập web vật tư bằng tài khoản quản lý, rồi mở lại trang này.</p>
      <a class="btn primary" href="./">Đến trang đăng nhập</a>`);
  }
  gate('<div class="mkb-typing">Đang kết nối bot</div>');
  try {
    st.me = await api('/api/me', { onSlow: () => gate('<div class="mkb-typing">Bot đang khởi động, có thể mất tới 1 phút</div>') });
  } catch (e) {
    return gate(`<p class="late-text">${esc(e.message)}</p><button class="btn" onclick="location.reload()">Thử lại</button>`);
  }
  if (!st.me.linked) return gate(notStaffHtml(st.me) + '<p><a class="btn" href="./">Về web vật tư</a></p>');
  if (!st.me.is_manager) {
    return gate(`<h3 style="margin-top:0">Không có quyền</h3><p>Trang này dành cho admin / giám đốc. Bạn vẫn chat được với bot qua nút 💬 trên web vật tư.</p>
      <a class="btn primary" href="./">Về web vật tư</a>`);
  }
  try { st.agents = (await api('/api/agents')).items; } catch { st.agents = FALLBACK_AGENTS; }
  try { st.projects = (await api('/api/admin/projects')).items; } catch { st.projects = []; }
  st.agent = agentOf(LS.get('agent')).key;
  st.project = LS.get('project');
  shell();
  await selectAgent(st.agent);
}

// ------------------------------------------------------------------ khung trang

function shell() {
  app.onclick = null;
  app.innerHTML = `
  <div class="mkc">
    <aside class="mkc-side" aria-label="Agent và hội thoại">
      <div class="mkc-brand"><img src="icons/logo.png" alt=""><div><b>Trung tâm điều hành</b><span>Bot MekoCons · ${st.agents.length} agent</span></div></div>
      <div class="mkc-side-scroll">
        <div class="mkc-sec">Điều phối</div>
        <nav id="agents-lead"></nav>
        <div class="mkc-sec">Agent chuyên môn <span class="muted">· ra lệnh trực tiếp</span></div>
        <nav id="agents"></nav>
        ${st.me.role === 'admin' ? '<div class="mkc-sec">Quản trị</div><button class="mkc-tool mkc-logs-btn" data-a="logs">🕵️ Nhật ký chat nhân viên</button>' : ''}
      </div>
      <div class="mkc-side-foot">
        <span class="muted">${esc(st.me.full_name || st.me.email)} · ${esc(st.me.role)}</span>
        <a href="./">← Về web vật tư</a>
      </div>
    </aside>
    <section class="mkc-main">
      <header class="mkc-top">
        <button class="mkb-icon-btn mkc-menu" data-a="menu" aria-label="Danh sách agent">${ICON_MENU}</button>
        <div class="mkc-agent-head" id="agent-head"></div>
        <label class="mkc-proj" id="proj-wrap"><span>Dự án</span><select id="proj" aria-label="Dự án"></select></label>
        <button class="btn sm" data-a="history" id="btn-history" aria-expanded="false">🕘 Lịch sử</button>
        <button class="btn sm primary" data-a="new" aria-label="Hội thoại mới">${ICON_PLUS}<span>Mới</span></button>
      </header>
      <div class="mkc-body">
        <div class="mkc-scroll" id="scroll"><div class="mkc-thread" id="thread" aria-live="polite"></div></div>
        <aside class="mkc-history" id="history" hidden aria-label="Lịch sử hội thoại">
          <div class="mkc-history-head"><b id="history-title">Lịch sử</b><button class="mkb-icon-btn" data-a="history" aria-label="Đóng">×</button></div>
          <nav class="mkc-list" id="convs"></nav>
        </aside>
      </div>
      <div class="mkc-compose-wrap" id="compose-wrap">
        <div class="mkc-compose">
          <div class="mkb-chips" id="chips"></div>
          <div class="mkc-actions" id="file-actions" hidden>
            <span class="mkb-hint">Với file đính kèm:</span>
            <button class="btn sm" data-a="doc">📁 Nạp hồ sơ dự án</button>
            <button class="btn sm" data-a="form">📄 Phát hành biểu mẫu</button>
            <button class="btn sm" data-a="staff" id="btn-staff" hidden>👥 Nạp danh sách nhân sự</button>
            <span class="mkb-hint">hoặc bấm Gửi để agent đọc file.</span>
          </div>
          <div class="mkb-composer">
            <button class="mkb-icon-btn" data-a="attach" aria-label="Đính kèm file" title="Đính kèm file">${ICON_CLIP}</button>
            <textarea id="input" rows="1" aria-label="Tin nhắn"></textarea>
            <button class="mkb-icon-btn send" data-a="send" id="send" aria-label="Gửi">${ICON_SEND}</button>
          </div>
          <div class="mkb-hint" id="compose-hint"></div>
          <input type="file" id="file" multiple hidden>
        </div>
      </div>
    </section>
  </div>`;
  const input = $('#input');
  input.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 220) + 'px'; });
  $('#file').addEventListener('change', e => { addFiles(e.target.files); e.target.value = ''; });
  $('#proj').addEventListener('change', e => { st.project = e.target.value; LS.set('project', st.project); renderComposeHint(); });
  app.addEventListener('click', onClick);
  setupDrop();
}

function agentBtn(a) {
  const active = a.key === st.agent && !st.logsMode;
  return `<button class="mkc-agent ${active ? 'active' : ''} ${a.key === 'assistant' ? 'lead' : ''}" data-a="agent" data-key="${esc(a.key)}"
    aria-current="${active ? 'true' : 'false'}" title="${esc(a.desc)}">
    <span class="ic" aria-hidden="true">${esc(a.icon)}</span>
    <span class="tx"><b>${esc(a.name)}</b><small>${esc(a.role)}</small></span>
    ${a.needs_project ? '<span class="tag" title="Cần chọn dự án">DA</span>' : ''}
  </button>`;
}

function renderAgents() {
  $('#agents-lead').innerHTML = st.agents.filter(a => a.key === 'assistant').map(agentBtn).join('');
  $('#agents').innerHTML = st.agents.filter(a => a.key !== 'assistant').map(agentBtn).join('');
}

function renderHead() {
  const a = cur();
  $('#agent-head').innerHTML = `<span class="ic" aria-hidden="true">${esc(a.icon)}</span>
    <div class="tx"><h2 id="title">${esc(st.conv ? (st.convs.find(c => c.id === st.conv)?.title || a.name) : a.name)}</h2>
    <small>${a.key === 'assistant' ? 'Điều phối các agent' : 'Ra lệnh trực tiếp · ' + esc(a.role)}</small></div>`;
  const sel = $('#proj');
  const need = a.needs_project;
  sel.innerHTML = (need ? '<option value="">— Chọn dự án —</option>' : '<option value="">Tất cả / tự nhận</option>') +
    (st.projects || []).map(p => `<option value="${esc(p.code)}" ${p.code === st.project ? 'selected' : ''}>${esc(p.code)} — ${esc(p.name)}</option>`).join('');
  $('#proj-wrap').classList.toggle('need', need && !st.project);
  $('#history-title').textContent = 'Lịch sử · ' + a.name;
  renderComposeHint();
}

function renderComposeHint() {
  const a = cur();
  const input = $('#input');
  input.placeholder = a.key === 'assistant'
    ? 'Ra lệnh cho Assistant — sẽ tự giao cho đúng agent…'
    : `Ra lệnh trực tiếp cho ${a.name}${st.project ? ' · dự án ' + st.project : ''}…`;
  $('#proj-wrap').classList.toggle('need', a.needs_project && !st.project);
  $('#compose-hint').innerHTML = (a.needs_project && !st.project)
    ? '<span class="late-text">Agent này cần chọn dự án ở góc trên trước khi gửi.</span>'
    : 'Enter để gửi · Shift+Enter xuống dòng · kéo thả file vào trang';
}

async function selectAgent(key) {
  exitLogs();
  st.agent = agentOf(key).key;
  LS.set('agent', st.agent);
  renderAgents();
  await loadConvs();
  newChat();
}

function onClick(e) {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const a = b.dataset.a;
  if (a === 'new') { newChat(); closeNav(); }
  else if (a === 'agent') { selectAgent(b.dataset.key); closeNav(); }
  else if (a === 'history') toggleHistory();
  else if (a === 'goto-agent') selectAgent(b.dataset.key);
  else if (a === 'open') { openConv(b.dataset.id); closeNav(); }
  else if (a === 'del') delConv(b.dataset.id);
  else if (a === 'menu') $('.mkc').classList.toggle('nav-open');
  else if (a === 'attach') $('#file').click();
  else if (a === 'send') send();
  else if (a === 'unfile') { st.files.splice(+b.dataset.i, 1); renderChips(); }
  else if (a === 'suggest') { const i = $('#input'); i.value = b.dataset.text; i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  else if (a === 'doc') docModal();
  else if (a === 'form') formModal();
  else if (a === 'staff') staffImport();
  else if (a === 'logs') { showLogs(); closeNav(); }
  else if (a === 'logs-more') loadLogs(true);
  else if (a === 'log-toggle') b.closest('.mkc-log').classList.toggle('open');
}
function closeNav() { $('.mkc')?.classList.remove('nav-open'); }
function toggleHistory(force) {
  const h = $('#history');
  const open = force === undefined ? h.hidden : force;
  h.hidden = !open;
  $('#btn-history').setAttribute('aria-expanded', String(open));
}

function setupDrop() {
  const drop = $('#drop');
  let depth = 0;
  window.addEventListener('dragenter', e => { if ([...e.dataTransfer.types].includes('Files')) { depth++; drop.hidden = false; } });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.hidden = true; });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => { e.preventDefault(); depth = 0; drop.hidden = true; if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
}

function addFiles(list) { st.files.push(...list); renderChips(); $('#input').focus(); }

function renderChips() {
  $('#chips').innerHTML = st.files.map((f, i) =>
    `<span class="mkb-chip">📎 <span>${esc(f.name)}</span><button data-a="unfile" data-i="${i}" aria-label="Bỏ file">×</button></span>`).join('');
  $('#file-actions').hidden = st.files.length !== 1;
  const isCsv = st.files.length === 1 && /\.csv$/i.test(st.files[0].name);
  $('#btn-staff').hidden = !(isCsv && st.me.role === 'admin');
}

// ------------------------------------------------------------------ hội thoại

async function loadConvs() {
  try { st.convs = (await api('/api/conversations?channel=console&agent=' + encodeURIComponent(st.agent))).items; } catch { st.convs = []; }
  renderConvs();
}

function renderConvs() {
  const el = $('#convs');
  if (!st.convs.length) { el.innerHTML = `<p class="muted small" style="padding:8px 10px">Chưa có hội thoại nào với ${esc(cur().name)}.</p>`; return; }
  el.innerHTML = st.convs.map(c => `
    <div class="mkc-item ${c.id === st.conv ? 'active' : ''}">
      <button class="open" data-a="open" data-id="${esc(c.id)}"><span>${esc(c.title)}</span><small>${esc(new Date(c.updated_at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }))}</small></button>
      <button class="del" data-a="del" data-id="${esc(c.id)}" aria-label="Xoá hội thoại" title="Xoá">🗑</button>
    </div>`).join('');
}

function viaHtml(m) {
  if (m.role === 'user' || m.error) return '';
  const via = (m.via || []).map(agentOf).filter(a => a.key !== 'assistant');
  if (st.agent !== 'assistant') {
    const a = cur();
    return `<div class="mkc-via"><span class="ic">${esc(a.icon)}</span>${esc(a.name)}</div>`;
  }
  if (!via.length) return '<div class="mkc-via"><span class="ic">🧭</span>Assistant</div>';
  return `<div class="mkc-via"><span class="ic">🧭</span>Assistant giao cho ${via.map(a =>
    `<button class="mkc-via-chip" data-a="goto-agent" data-key="${esc(a.key)}" title="Mở ${esc(a.name)} để ra lệnh trực tiếp">${esc(a.icon)} ${esc(a.name)}</button>`).join('')}</div>`;
}

function msgHtml(m) {
  const cls = m.role === 'user' ? 'user' : m.error ? 'bot err' : 'bot';
  return `<div class="mkb-msg ${cls}">${viaHtml(m)}${m.text ? `<div class="mkb-bubble">${md(m.text)}</div>` : ''}${filesHtml(m.files)}</div>`;
}

function renderThread() {
  const t = $('#thread');
  if (!st.msgs.length) {
    const a = cur();
    const samples = (a.samples || []).map(q => `<button data-a="suggest" data-text="${esc(q)}"><span>${esc(q)}</span></button>`).join('');
    const team = a.key === 'assistant' ? `<div class="mkc-team"><p class="mkb-hint">Hoặc ra lệnh thẳng cho một agent:</p><div class="mkc-team-grid">${
      st.agents.filter(x => x.key !== 'assistant').map(x => `<button data-a="goto-agent" data-key="${esc(x.key)}">
        <span class="ic">${esc(x.icon)}</span><b>${esc(x.name)}</b><small>${esc(x.desc)}</small></button>`).join('')}</div></div>` : '';
    t.innerHTML = `<div class="mkc-welcome"><div class="mkc-welcome-ic" aria-hidden="true">${esc(a.icon)}</div>
      <h3>${a.key === 'assistant' ? `Chào ${esc(st.me.full_name || 'anh/chị')} 👋` : esc(a.name)}</h3>
      <p>${esc(a.desc)}</p>
      ${samples ? `<div class="mkc-suggest">${samples}</div>` : ''}${team}</div>`;
    $('#scroll').scrollTop = 0;
    return;
  } else {
    t.innerHTML = st.msgs.map(msgHtml).join('');
    st.msgs.forEach((m, i) => {
      if (m.hide_after) { autoHide(t.children[i], m.hide_after); m.hide_after = 0; m.text = '🔒 Đã ẩn mật khẩu. Hỏi lại bot nếu cần xem lại.'; }
    });
  }
  scrollEnd();
}
function scrollEnd() { const s = $('#scroll'); s.scrollTop = s.scrollHeight; }

function newChat() {
  exitLogs();
  st.conv = null; st.msgs = [];
  renderHead(); renderConvs(); renderThread();
  $('#input').focus();
}

async function openConv(id) {
  exitLogs();
  st.conv = id;
  renderConvs();
  renderHead();
  if (window.matchMedia('(max-width:1100px)').matches) toggleHistory(false);
  $('#thread').innerHTML = '<div class="mkb-typing">Đang tải</div>';
  try { st.msgs = (await api('/api/conversations/' + encodeURIComponent(id))).messages; }
  catch (e) { st.msgs = [{ role: 'bot', error: true, text: e.message }]; }
  renderThread();
}

async function delConv(id) {
  const c = st.convs.find(x => x.id === id);
  if (!window.confirm(`Xoá hội thoại "${c ? c.title : ''}"? Không khôi phục được.`)) return;
  try {
    await api('/api/conversations/' + encodeURIComponent(id), { method: 'DELETE' });
    st.convs = st.convs.filter(x => x.id !== id);
    if (st.conv === id) newChat(); else renderConvs();
  } catch (e) { alertMsg(e.message); }
}

function alertMsg(text) { st.msgs.push({ role: 'bot', error: true, text }); renderThread(); }

function setBusy(on) { st.busy = on; $('#send').disabled = on; $('#input').disabled = on; }

function afterReply(convId, firstText) {
  if (!st.conv) {
    st.conv = convId;
    const title = (firstText || 'Hội thoại mới').replace(/\s+/g, ' ').slice(0, 60);
    const h = $('#title');
    if (h) h.textContent = title;
  }
  loadConvs();
}

async function send() {
  if (st.busy) return;
  const input = $('#input');
  const text = input.value.trim();
  if (!text && !st.files.length) return;
  if (cur().needs_project && !st.project) { renderComposeHint(); $('#proj').focus(); return; }
  const files = st.files.splice(0);
  renderChips();
  input.value = ''; input.style.height = 'auto';
  st.msgs.push({ role: 'user', text, files: files.map(f => ({ name: f.name })) });
  renderThread();
  $('#thread').insertAdjacentHTML('beforeend', `<div class="mkb-typing" id="wait">${esc(cur().name)} đang xử lý</div>`);
  scrollEnd();
  setBusy(true);
  const fd = new FormData();
  fd.append('text', text);
  fd.append('channel', 'console');
  fd.append('agent', st.agent);
  if (st.project) fd.append('project_code', st.project);
  if (st.conv) fd.append('conversation_id', st.conv);
  files.forEach(f => fd.append('files', f, f.name));
  try {
    const r = await api('/api/chat', { method: 'POST', body: fd, onSlow: () => { const w = $('#wait'); if (w) w.textContent = 'Bot đang khởi động hoặc xử lý file lớn, vui lòng chờ'; } });
    st.msgs.push({ role: 'bot', text: r.text, files: r.files, via: r.via || [], hide_after: r.hide_after || 0 });
    afterReply(r.conversation_id, text || files[0]?.name);
  } catch (e) {
    st.msgs.push({ role: 'bot', error: true, text: e.message });
    if (e instanceof ApiError && e.status === 401) st.msgs.push({ role: 'bot', error: true, text: 'Hãy tải lại trang hoặc đăng nhập lại web vật tư.' });
  } finally {
    setBusy(false);
    renderThread();
    input.focus();
  }
}

// ------------------------------------------------------------------ hộp thoại nạp hồ sơ / phát hành biểu mẫu

function modal(title, bodyHtml, submitLabel, onSubmit) {
  const bg = document.createElement('div');
  bg.className = 'mkc-modal-bg';
  bg.innerHTML = `<form class="mkc-modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <header>${esc(title)}</header><div class="body">${bodyHtml}<div class="err" id="m-err"></div></div>
    <footer><button type="button" class="btn" data-m="cancel">Huỷ</button><button class="btn primary" id="m-ok">${esc(submitLabel)}</button></footer></form>`;
  document.body.appendChild(bg);
  const form = bg.querySelector('form');
  const close = () => bg.remove();
  let dirty = false, downOut = false;
  const markDirty = e => { if (e.target.matches('input,textarea,select')) dirty = true; };
  bg.addEventListener('input', markDirty); bg.addEventListener('change', markDirty);
  bg.addEventListener('mousedown', e => { downOut = e.target === bg; });
  const dismiss = () => { if (!dirty || confirm('Bỏ các thông tin đang nhập dở?')) close(); };
  bg.addEventListener('click', e => {
    if (e.target.dataset.m === 'cancel') close();
    else if (e.target === bg && downOut) dismiss();
  });
  bg.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); dismiss(); } });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const ok = form.querySelector('#m-ok');
    ok.disabled = true; ok.textContent = 'Đang tải lên…';
    try { await onSubmit(new FormData(form)); close(); }
    catch (err) { form.querySelector('#m-err').textContent = err.message; ok.disabled = false; ok.textContent = submitLabel; }
  });
  setTimeout(() => form.querySelector('input,select')?.focus(), 30);
  return form;
}

const opts = (list, sel) => list.map(([v, l]) => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
const stem = name => name.replace(/\.[^.]+$/, '');

async function docModal() {
  const file = st.files[0];
  if (!file) return;
  if (!st.projects) { try { st.projects = (await api('/api/admin/projects')).items; } catch { st.projects = []; } }
  const projOpts = st.projects.map(p => `<option value="${esc(p.code)}">${esc(p.code)} — ${esc(p.name)}</option>`).join('');
  const form = modal('Nạp hồ sơ dự án', `
    <p class="small muted" style="margin:0">File: <b>${esc(file.name)}</b> → lưu Google Drive và đăng ký vào Master Data của dự án.</p>
    <label>Dự án<select name="project_code" required>${projOpts}<option value="__new">＋ Dự án mới…</option></select></label>
    <div class="row2" id="newproj" hidden>
      <label>Mã dự án mới<input name="new_code" placeholder="VD: FIT-2027" maxlength="32"></label>
      <label>Tên dự án<input name="project_name" placeholder="VD: Văn phòng ABC"></label>
    </div>
    <label>Loại hồ sơ<select name="doc_type">${opts(DOC_TYPES, guessDocType(file.name))}</select></label>
    <label>Tiêu đề<input name="title" value="${esc(stem(file.name))}" required maxlength="255"></label>
    <div class="row2">
      <label>Phiên bản<input name="version" value="v1.0" maxlength="32"></label>
      <label>Trạng thái<select name="status">${opts(DOC_STATUS, 'approved')}</select></label>
    </div>`, 'Nạp hồ sơ', async fd => {
    const isNew = fd.get('project_code') === '__new';
    const send = new FormData();
    send.append('file', file, file.name);
    send.append('project_code', isNew ? String(fd.get('new_code') || '') : fd.get('project_code'));
    send.append('project_name', isNew ? String(fd.get('project_name') || '') : '');
    ['doc_type', 'title', 'version', 'status'].forEach(k => send.append(k, fd.get(k)));
    if (st.conv) send.append('conversation_id', st.conv);
    const r = await api('/api/admin/project-documents', { method: 'POST', body: send });
    st.files = []; renderChips(); st.projects = null;
    pushAction(`📎 Nạp hồ sơ dự án: ${file.name}`, r);
  });
  const sel = form.querySelector('select[name=project_code]');
  const toggleNew = () => { form.querySelector('#newproj').hidden = sel.value !== '__new'; };
  sel.addEventListener('change', toggleNew);
  if (!st.projects.length) sel.value = '__new';
  toggleNew();
}

function guessDocType(name) {
  const n = name.toLowerCase();
  if (/boq|khoi.?luong|khối lượng/.test(n)) return 'boq';
  if (/hop.?dong|hợp đồng|contract|hđ/.test(n)) return 'contract';
  if (/spec|chi.?dan|chỉ dẫn|thong.?so/.test(n)) return 'spec';
  if (/vat.?lieu|vật liệu|material|mal/.test(n)) return 'material_list';
  return 'drawing';
}

function formModal() {
  const file = st.files[0];
  if (!file) return;
  if (!/\.(xlsx|docx|html)$/i.test(file.name)) { alertMsg('Biểu mẫu phải là file .xlsx, .docx hoặc .html.'); return; }
  const code = (stem(file.name).match(/^[A-Za-z]{1,6}-[A-Za-z0-9-]{1,20}/) || [''])[0].toUpperCase();
  const niceName = stem(file.name).slice(code.length).replace(/^[\s_\-–]+/, '') || stem(file.name);
  modal('Phát hành biểu mẫu mới', `
    <p class="small muted" style="margin:0">File: <b>${esc(file.name)}</b>. Ô cần điền ghi dạng <code>{{ten_truong}}</code>, dòng bảng lặp ghi <code>{{row.ten_cot}}</code>. Form .html tương tác không cần ô này: bot gửi nguyên file để mở bằng trình duyệt.</p>
    <div class="row2">
      <label>Mã biểu mẫu<input name="form_code" value="${esc(code)}" placeholder="VD: QC-NT-02" required maxlength="32"></label>
      <label>Phiên bản<input name="version" value="1.0" maxlength="32"></label>
    </div>
    <label>Tên biểu mẫu<input name="name" value="${esc(niceName)}" required maxlength="200"></label>
    <label>Nhóm<select name="category">${opts(FORM_CATS, 'qc')}</select></label>`, 'Phát hành', async fd => {
    const send = new FormData();
    send.append('file', file, file.name);
    ['form_code', 'name', 'category', 'version'].forEach(k => send.append(k, fd.get(k)));
    if (st.conv) send.append('conversation_id', st.conv);
    const r = await api('/api/admin/forms', { method: 'POST', body: send });
    st.files = []; renderChips();
    pushAction(`📎 Phát hành biểu mẫu: ${file.name}`, r);
  });
}

async function staffImport() {
  const file = st.files[0];
  if (!file) return;
  if (!window.confirm(`Nạp danh sách nhân sự từ "${file.name}"?\n\n` +
    '• Cập nhật nhân sự, vai trò, dự án và email đăng nhập web.\n' +
    '• Mật khẩu (nếu có) được mã hoá; không lưu mật khẩu tài khoản quản trị.\n' +
    '• File bị xoá khỏi máy chủ ngay sau khi đọc.')) return;
  const fd = new FormData();
  fd.append('file', file, file.name);
  if (st.conv) fd.append('conversation_id', st.conv);
  st.files = []; renderChips();
  st.msgs.push({ role: 'user', text: `📎 Nạp danh sách nhân sự: ${file.name}` });
  renderThread();
  try {
    const r = await api('/api/admin/staff-import', { method: 'POST', body: fd });
    st.msgs.push({ role: 'bot', text: r.text });
    renderThread();
    afterReply(r.conversation_id, `Nạp danh sách nhân sự: ${file.name}`);
  } catch (e) { alertMsg(e.message); }
}

function pushAction(userText, r) {
  st.msgs.push({ role: 'user', text: userText });
  st.msgs.push({ role: 'bot', text: r.text });
  renderThread();
  afterReply(r.conversation_id, userText);
}

// ------------------------------------------------------------------ nhật ký chat nhân viên (chỉ admin)

const LOG_FLAGS = [['', 'Tất cả'], ['*', 'Chỉ có gắn cờ'], ['ngoai_le', 'Ngoài lề'], ['bi_chan', 'Bị chặn'],
  ['mat_khau', 'Hỏi mật khẩu'], ['ngoai_so', 'Ngoài danh sách']];
const CHANNEL_LABEL = { web: 'Web', telegram_private: 'Telegram riêng', telegram_group: 'Nhóm Telegram' };
const logs = { items: [], total: 0, offset: 0 };

function exitLogs() {
  st.logsMode = false;
  const w = $('#compose-wrap');
  if (w) w.hidden = false;
  if ($('#proj-wrap')) { $('#proj-wrap').hidden = false; $('#btn-history').hidden = false; }
  document.querySelector('.mkc-logs-btn')?.classList.remove('active');
}

async function showLogs() {
  st.logsMode = true; st.conv = null; renderConvs(); renderAgents();
  toggleHistory(false);
  $('#compose-wrap').hidden = true;
  $('#proj-wrap').hidden = true; $('#btn-history').hidden = true;
  $('#agent-head').innerHTML = '<span class="ic" aria-hidden="true">🕵️</span><div class="tx"><h2 id="title"></h2><small>Chỉ admin xem được</small></div>';
  document.querySelector('.mkc-logs-btn')?.classList.add('active');
  $('#title').textContent = 'Nhật ký chat nhân viên';
  $('#thread').innerHTML = `
    <div class="mkc-logs-bar">
      <select id="lg-user" aria-label="Nhân viên"><option value="">Tất cả nhân viên</option></select>
      <select id="lg-flag" aria-label="Lọc cờ">${LOG_FLAGS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
      <select id="lg-days" aria-label="Khoảng thời gian"><option value="7">7 ngày</option><option value="30" selected>30 ngày</option><option value="90">90 ngày</option><option value="180">180 ngày</option></select>
      <input id="lg-q" type="search" placeholder="Tìm trong nội dung…" aria-label="Tìm kiếm">
    </div>
    <p class="mkb-hint">Mật khẩu không bao giờ được lưu. Nhật ký giữ tối đa 180 ngày.</p>
    <div id="lg-list"><div class="mkb-typing">Đang tải</div></div>`;
  try {
    const users = (await api('/api/admin/chat-logs/users?days=180')).items;
    $('#lg-user').insertAdjacentHTML('beforeend', users.map(u =>
      `<option value="${esc(u.telegram_user_id)}">${esc(u.user_name)} · ${u.messages} tin${u.flagged ? ` · ⚠️ ${u.flagged}` : ''}</option>`).join(''));
  } catch { /* vẫn xem được tất cả */ }
  let t;
  ['lg-user', 'lg-flag', 'lg-days'].forEach(id => $('#' + id).addEventListener('change', () => loadLogs()));
  $('#lg-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => loadLogs(), 350); });
  loadLogs();
}

async function loadLogs(more = false) {
  if (!more) { logs.items = []; logs.offset = 0; }
  const flag = $('#lg-flag').value;
  const p = new URLSearchParams({ days: $('#lg-days').value, limit: '50', offset: String(logs.offset) });
  if ($('#lg-user').value) p.set('user_id', $('#lg-user').value);
  if (flag === '*') p.set('flagged_only', 'true'); else if (flag) p.set('flag', flag);
  if ($('#lg-q').value.trim()) p.set('q', $('#lg-q').value.trim());
  try {
    const r = await api('/api/admin/chat-logs?' + p.toString());
    logs.items.push(...r.items); logs.total = r.total; logs.offset = logs.items.length;
    renderLogs();
  } catch (e) { $('#lg-list').innerHTML = `<p class="late-text">${esc(e.message)}</p>`; }
}

function renderLogs() {
  const el = $('#lg-list');
  if (!logs.items.length) { el.innerHTML = '<p class="muted">Không có tin nhắn nào khớp bộ lọc.</p>'; return; }
  const fmt = iso => new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
  el.innerHTML = `<p class="mkb-hint">${logs.total} lượt hỏi–đáp</p>` + logs.items.map(x => `
    <article class="mkc-log ${x.flag ? 'flagged' : ''}">
      <header>
        <b>${esc(x.user_name || x.telegram_user_id)}</b>
        <span class="muted small">${esc(fmt(x.time))} · ${esc(CHANNEL_LABEL[x.channel] || x.channel)}${x.project_code ? ' · ' + esc(x.project_code) : ''}</span>
        ${x.flag ? `<span class="mkc-flag f-${esc(x.flag)}">${esc(x.flag_label)}</span>` : ''}
      </header>
      <div class="q">${md(x.user_text || '(chỉ gửi file)')}${x.attachments ? `<div class="mkb-hint">📎 ${esc(x.attachments)}</div>` : ''}</div>
      <button class="btn sm ghost" data-a="log-toggle">Câu trả lời của bot</button>
      <div class="a">${md(x.bot_text)}<div class="mkb-hint">Xử lý: ${esc(x.handled_by)}</div></div>
    </article>`).join('') +
    (logs.items.length < logs.total ? '<p><button class="btn" data-a="logs-more">Xem thêm</button></p>' : '');
}

boot();
