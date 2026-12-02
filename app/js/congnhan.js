// Trang riêng /congnhan: danh sách công nhân. Dùng chung phiên đăng nhập, thư viện và giao diện với web vật tư,
// nhưng chỉ tải dữ liệu cần thiết (dự án + tài khoản) thay vì toàn bộ PR / kho.
import { CONFIG, DEMO, S, ctx, ACT, VIEWS, INPUTS, hooks, $, esc, toast, confirmBox, isNet, ROLE, canOrder } from './core.js';
import { SupaBackend } from './backend-supabase.js';
import { DemoBackend } from './backend-demo.js';
import './views-workers.js';

const HOME = './';   // <base href="../"> → gốc web vật tư

function chrome() {
  $('#company').textContent = CONFIG.COMPANY + ' · v' + CONFIG.APP_VERSION;
  $('#user-chip').innerHTML = S.user ? `<span class="badge b-blue">${esc(ROLE[(S.profile || {}).role] || '…')}</span>
      <span class="nowrap uname">${esc((S.profile && S.profile.full_name) || S.user.email)}</span>
      <a class="btn sm" href="chamcong/" title="Chấm công & bảng lương công nhân">⏱ Chấm công</a>
      <a class="btn sm ghost" href="${HOME}">← Web vật tư</a>
      <button class="btn sm ghost" data-act="logout" title="Đăng xuất">Đăng xuất</button>` : '';
  const ban = DEMO ? '<div class="demo">⚠ <b>Chế độ demo</b> — dữ liệu mẫu chỉ lưu trên máy này.</div>' : '';
  $('#banner').innerHTML = ban; $('#banner').style.display = ban ? '' : 'none';
}

function gate(html) { chrome(); $('#view').innerHTML = `<section class="card login wk-gate">${html}</section>`; }

function render() {
  chrome();
  if (!S.user) {
    return gate(`<h2>Cần đăng nhập</h2><p class="muted">Đăng nhập web vật tư bằng email công ty, rồi quay lại trang này.</p>
      <a class="btn primary" href="${HOME}?next=congnhan">Đến trang đăng nhập</a>`);
  }
  if (!canOrder()) {
    return gate(`<h2>Không có quyền</h2><p class="muted">Trang danh sách công nhân dành cho tài khoản <b>Công trường</b>, <b>Quản lý</b> và <b>Quản trị</b>.</p>
      <a class="btn primary" href="${HOME}">← Về web vật tư</a>`);
  }
  const v = VIEWS.workers;
  $('#view').innerHTML = v.html();
  v.after();
}
hooks.render = render;
hooks.renderChrome = chrome;
hooks.refresh = () => VIEWS.workers.refresh();
hooks.pull = async () => {};   // trang này tự tải lại danh sách công nhân sau mỗi thao tác

async function loadBasics() {
  const d = await ctx.B.basics();
  S.sites = d.sites || []; S.profiles = d.profiles || [];
  S.profile = S.profiles.find(p => p.id === S.user.id) || null;
  if (!S.profile || S.profile.active === false) {
    toast('Tài khoản đã bị khoá hoặc chưa được cấp quyền. Liên hệ quản trị.', 'err');
    await ctx.B.signOut().catch(() => {}); S.user = null;
  }
}

Object.assign(ACT, {
  logout: async () => {
    if (!(await confirmBox('Đăng xuất?', '<p>Bạn có chắc muốn đăng xuất?</p>', 'Đăng xuất'))) return;
    await ctx.B.signOut().catch(() => {}); S.user = null; S.profile = null; render();
  },
});

document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b && ACT[b.dataset.act]) ACT[b.dataset.act](b, e);
});
const handleField = e => { for (const h of INPUTS) if (h(e)) return; };
document.addEventListener('input', handleField);
document.addEventListener('change', e => { if (e.target.matches('select,input[type=checkbox],input[type=radio],input[type=date]')) handleField(e); });

(async function init() {
  try { ctx.B = DEMO ? DemoBackend() : SupaBackend(); }
  catch (e) { chrome(); $('#view').innerHTML = `<div class="card empty">${esc(e.message)}</div>`; return; }
  try { S.user = await ctx.B.session(); } catch { S.user = null; }
  if (S.user) {
    try { await loadBasics(); }
    catch (e) { chrome(); $('#view').innerHTML = `<div class="card empty late-text">${esc(isNet(e) ? 'Không có kết nối mạng.' : e.message)}</div>`; return; }
  }
  render();
})();
