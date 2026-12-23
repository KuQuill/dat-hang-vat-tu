// Kết nối Supabase (dữ liệu thật)
import { CONFIG, NS, S, uid } from './core.js';

export function SupaBackend() {
  if (!window.supabase) throw Object.assign(new Error('Không tải được thư viện Supabase (kiểm tra mạng)'), { network: true });
  const sb = window.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: NS + 'auth' },
  });
  const BUCKET = 'pr-images';
  const toErr = e => Object.assign(new Error(e.message || String(e)), { network: /fetch|network/i.test(e.message || '') });
  async function rpc(fn, args) { const { data, error } = await sb.rpc(fn, args); if (error) throw toErr(error); return data; }
  const PAGE = 1000;
  async function all(table, select, build, pages = 1) {
    const page = async from => { let q = sb.from(table).select(select); if (build) q = build(q);
      const { data, error } = await q.range(from, from + PAGE - 1); if (error) throw toErr(error); return data || []; };
    // tải trước `pages` trang cùng lúc; trang cuối còn đầy thì tải tiếp
    const first = await Promise.all(Array.from({ length: pages }, (_, k) => page(k * PAGE)));
    let out = [].concat(...first), from = pages * PAGE;
    if (first[first.length - 1].length < PAGE) return out;
    for (;;) { const d = await page(from); out = out.concat(d); if (d.length < PAGE) return out; from += PAGE; }
  }
  return {
    async session() { const { data } = await sb.auth.getSession(); return data.session ? data.session.user : null; },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw toErr(error);
      sb.rpc('log_login').then(() => {}, () => {}); // ghi nhật ký đăng nhập, lỗi cũng không chặn
      return data.user;
    },
    async signOut() { await sb.auth.signOut(); },
    async changePassword(pw) { const { error } = await sb.auth.updateUser({ password: pw }); if (error) throw toErr(error); },

    async pull(since) {
      // Mọi truy vấn không phụ thuộc nhau chạy song song trong 1 lượt (giảm số lần chờ mạng)
      const [sites, groups, subgroups, workCats, materials, aliases, profiles, stock, assets, proposals, lines, links, prs, items, atts, prIdRows, fullDeliveries] = await Promise.all([
        all('sites', '*', q => q.order('code')),
        all('material_groups', '*', q => q.order('priority')),
        all('material_subgroups', '*', q => q.order('name')),
        all('work_categories', '*', q => q.order('sort')),
        all('materials', 'id,code,name,spec,unit,group_code,subgroup_id,image_path,is_new,active,name_en,spec_en,thickness,kind,coat_code,merged_into', q => q.order('code'), 2),
        all('material_aliases', '*', q => q.order('changed_at')),
        all('profiles', 'id,email,full_name,phone,role,site_id,active,approval_level,is_bot', q => q.order('full_name')),
        all('stock', '*', q => q.order('id'), 2),
        all('assets', '*', q => q.order('asset_code')),
        all('purchase_proposals', '*', q => q.order('created_at', { ascending: false })),
        all('proposal_lines', '*', q => q.order('line_no')),
        all('proposal_line_batches', '*'),
        all('purchase_requests', '*', q => (since.pr ? q.gte('updated_at', since.pr) : q).order('updated_at')),
        all('pr_items', '*', q => (since.item ? q.gte('updated_at', since.item) : q).order('updated_at')),
        all('pr_attachments', '*', q => (since.att ? q.gte('created_at', since.att) : q).order('created_at')),
        // Tải tăng dần không thấy PR đã bị xoá → lấy danh sách id hiện có để bỏ PR đã xoá khỏi bộ nhớ máy
        since.pr ? all('purchase_requests', 'id') : null,
        since.item ? null : all('pr_deliveries', '*', q => q.order('batch_no')),
      ]);
      let deliveries = fullDeliveries || [], changedItems = null, changedPrs = null, prIds = prIdRows ? prIdRows.map(r => r.id) : null;
      if (since.pr) {
        // PR có thay đổi → tải lại toàn bộ dòng hàng của PR đó (để bỏ các dòng đã xoá khi sửa PR)
        changedPrs = prs.map(p => p.id);
        const have = new Set(items.map(i => i.id));
        for (let k = 0; k < changedPrs.length; k += 100) {
          const chunk = changedPrs.slice(k, k + 100);
          for (const it of await all('pr_items', '*', q => q.in('pr_id', chunk))) if (!have.has(it.id)) { items.push(it); have.add(it.id); }
        }
      }
      if (since.item) {
        changedItems = items.map(i => i.id);
        for (let k = 0; k < changedItems.length; k += 100) {
          const chunk = changedItems.slice(k, k + 100);
          deliveries = deliveries.concat(await all('pr_deliveries', '*', q => q.in('item_id', chunk)));
        }
      }
      return { sites, groups, subgroups, workCats, materials, aliases, profiles, stock, assets, proposals, lines, links, prs, items, atts, deliveries, changedItems, changedPrs, prIds, full: !since.pr };
    },
    async assetHistory(id) {
      const { data, error } = await sb.from('asset_history').select('*').eq('asset_id', id).order('created_at', { ascending: false }).limit(200);
      if (error) throw toErr(error); return data;
    },
    async auditLog(f) {
      let q = sb.from('audit_log').select('*').order('id', { ascending: false }).limit(f.limit || 200);
      if (f.action) q = q.eq('action', f.action);
      if (f.tbls) q = q.in('tbl', f.tbls);
      if (f.actor) q = q.eq('actor', f.actor);
      if (f.from) q = q.gte('at', f.from);
      if (f.to) q = q.lte('at', f.to);
      if (f.before) q = q.lt('id', f.before);
      if (f.q) q = q.ilike('ref', `%${f.q.replace(/[%_,()]/g, ' ')}%`);
      const { data, error } = await q; if (error) throw toErr(error); return data;
    },
    async uploadImage(blob) {
      const path = `${S.user.id}/${uid()}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (error) throw toErr(error);
      return path;
    },
    async imageUrls(paths) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
      if (error) throw toErr(error);
      return Object.fromEntries((data || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]));
    },

    createPR: p => rpc('create_pr', { p_site_code: p.site_code, p_category: p.category, p_need_date: p.need_date, p_items: p.items, p_title: p.title || null,
                                      p_note: p.note || null, p_delivery_place: p.delivery_place || null, p_attachments: p.attachments || null,
                                      p_receiver_name: p.receiver_name || null, p_receiver_phone: p.receiver_phone || null, p_seq: p.pr_seq || null, p_under_500: !!p.under_500,
                                      p_requested_for: p.requested_for || null, p_requested_for_name: p.requested_for_name || null }),
    prNextSeq: (site, cat) => rpc('pr_next_seq', { p_site_code: site, p_category: cat }),
    updatePR: (pr, p) => rpc('update_pr', { p_pr: pr, p_need_date: p.need_date, p_items: p.items, p_title: p.title || null,
                                      p_note: p.note || null, p_delivery_place: p.delivery_place || null, p_attachments: p.attachments || null,
                                      p_receiver_name: p.receiver_name || null, p_receiver_phone: p.receiver_phone || null, p_keep: p.keep || null, p_under_500: !!p.under_500,
                                      p_set_requester: true, p_requested_for: p.requested_for || null, p_requested_for_name: p.requested_for_name || null }),
    upsertWorkCategory: w => rpc('upsert_work_category', { p_code: w.code, p_name: w.name, p_sort: w.sort ?? 100, p_active: w.active !== false }),
    recallPR: (pr, reason) => rpc('recall_pr', { p_pr: pr, p_reason: reason || null }),
    setTranslations: (items, force = false) => rpc('set_translations', { p_items: items, p_force: force }),
    deleteSite: id => rpc('delete_site', { p_id: id }),
    deleteWorkCategory: code => rpc('delete_work_category', { p_code: code }),
    upsertSite: s => rpc('upsert_site', { p_id: s.id || null, p_code: s.code, p_name: s.name, p_address: s.address || null, p_manager: s.manager || null, p_active: s.active !== false, p_is_workshop: !!s.is_workshop }),
    addAttachments: (pr, files) => rpc('add_attachments', { p_pr: pr, p_files: files }),
    approvePR: (pr, ok, reason) => rpc('approve_pr', { p_pr: pr, p_ok: ok, p_reason: reason || null }),
    cancelPR: (pr, reason) => rpc('cancel_pr', { p_pr: pr, p_reason: reason || null }),
    startEarly: pr => rpc('start_early', { p_pr: pr }),
    async deletePR(pr) {
      const r = await rpc('delete_pr', { p_pr: pr });
      if (r && r.paths && r.paths.length) await sb.storage.from(BUCKET).remove(r.paths).catch(() => {});  // ảnh mồ côi không chặn việc xoá
      return r;
    },
    setApprovalLevel: (id, level) => rpc('set_approval_level', { p_id: id, p_level: level }),
    renameMaterial: (id, f) => rpc('rename_material', { p_id: id, p_name: f.name, p_spec: f.spec || null, p_unit: f.unit }),
    mergeMaterial: (from, into) => rpc('merge_material', { p_from: from, p_into: into }),
    async listDrafts() {
      const { data, error } = await sb.from('pr_drafts').select('*').order('updated_at', { ascending: false });
      if (error) throw toErr(error); return data || [];
    },
    async saveDraft(d) {
      const row = { title: d.title || null, site_code: d.site_code || null, data: d.data, updated_at: new Date().toISOString() };
      if (d.id) {   // bản đã bị xoá ở máy khác → lưu thành bản mới
        const { data, error } = await sb.from('pr_drafts').update(row).eq('id', d.id).select().maybeSingle();
        if (error) throw toErr(error); if (data) return data;
      }
      const { data, error } = await sb.from('pr_drafts').insert(row).select().single(); if (error) throw toErr(error); return data;
    },
    async deleteDraft(id, paths) {
      const { error } = await sb.from('pr_drafts').delete().eq('id', id); if (error) throw toErr(error);
      if (paths && paths.length) await sb.storage.from(BUCKET).remove(paths).catch(() => {});
    },
    saveDeliveries: (item, batches) => rpc('save_deliveries', { p_item: item, p_batches: batches }),
    updateItems: (pr, line, f) => rpc('update_items', { p_pr: pr, p_line: line, p_status: f.status || null, p_eta: f.eta || null, p_supplier: f.supplier || null, p_po: f.po || null }),
    confirmReceipt: (id, f) => rpc('confirm_receipt', { p_delivery: id, p_qty: f.qty, p_issues: f.issues || [], p_note: f.note || null, p_date: f.date || null, p_serials: f.serials || null }),
    resolveIssue: (id, action, note, eta) => rpc('resolve_issue', { p_delivery: id, p_action: action, p_note: note, p_eta: eta || null }),

    setStock: (rows, mode, reason) => rpc('set_stock', { p_rows: rows, p_mode: mode, p_reason: reason || null }),
    updateMaterialAttrs: (id, fields) => rpc('update_material_attrs', { p_id: id, p_fields: fields }),
    updateStock: (id, fields) => rpc('update_stock', { p_id: id, p_fields: fields }),
    moveStock: (id, f) => rpc('move_stock', { p_id: id, p_qty: f.qty, p_to_site: f.site || '', p_to_condition: f.condition || null, p_location: f.location || null, p_note: f.note || null }),
    saveAsset: p => rpc('save_asset', { p }),
    moveAsset: (id, f) => rpc('move_asset', { p_id: id, p_to_site: f.site ?? '', p_to_condition: f.condition || null, p_location: f.location || null, p_note: f.note || null }),
    upsertGroup: g => rpc('upsert_group', { p_code: g.code, p_name: g.name, p_kind: g.kind, p_track_site: !!g.track_site, p_keywords: g.keywords || '', p_priority: g.priority ?? 100 }),
    upsertSubgroup: (group, name) => rpc('upsert_subgroup', { p_group: group, p_name: name }),

    createProposal: (title, note, batches, manual, defaults) => rpc('create_proposal', { p_title: title, p_note: note || null, p_batches: batches, p_manual: manual || [], p_defaults: defaults || {} }),
    updateProposalAll: (pp, fields) => rpc('update_proposal_all', { p_pp: pp, p_fields: fields }),
    updateProposal: (pp, status, note) => rpc('update_proposal', { p_pp: pp, p_status: status, p_note: note || null }),
    updateProposalLine: (id, fields) => rpc('update_proposal_line', { p_line: id, p_fields: fields }),

    // Công nhân (012_workers): worker_private chỉ trả dữ liệu cho quản lý / quản trị (RLS)
    // Trang /congnhan: chỉ cần dự án + tài khoản (không tải PR / kho)
    async basics() {
      const [sites, profiles] = await Promise.all([all('sites', '*', q => q.order('code')),
        all('profiles', 'id,email,full_name,phone,role,site_id,active,approval_level,is_bot', q => q.order('full_name'))]);
      return { sites, profiles };
    },
    listWorkers: () => all('workers', '*', q => q.order('code')),
    listWorkerPrivate: () => all('worker_private', '*'),
    nextWorkerCode: division => rpc('next_worker_code', { p_division: division || 'Civil' }),
    saveWorker: p => rpc('save_worker', { p }),
    async deleteWorker(id) {
      const r = await rpc('delete_worker', { p_id: id });
      if (r && r.paths && r.paths.length) await sb.storage.from('worker-files').remove(r.paths).catch(() => {});  // ảnh mồ côi không chặn việc xoá
      return r;
    },
    tagRateProposal: ids => rpc('tag_rate_proposal', { p_ids: ids }),
    reviewWorkerRates: (ids, ok, note) => rpc('review_worker_rates', { p_ids: ids, p_ok: ok, p_note: note || null }),
    submitWorkerBank: (id, p) => rpc('submit_worker_bank', { p_worker: id, p }),
    reviewWorkerBank: (id, ok, note) => rpc('review_worker_bank', { p_worker: id, p_ok: ok, p_note: note || null }),
    importWorkers: rows => rpc('import_workers', { p_rows: rows }),
    async uploadWorkerFile(blob, folder) {
      const path = `${folder}/${S.user.id}/${uid()}.jpg`;
      const { error } = await sb.storage.from('worker-files').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
      if (error) throw toErr(error);
      return path;
    },
    async workerFileUrls(paths) {
      if (!paths.length) return {};
      const { data, error } = await sb.storage.from('worker-files').createSignedUrls(paths, 3600);
      if (error) throw toErr(error);
      return Object.fromEntries((data || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]));
    },

    updateProfile: p => rpc('update_my_profile', { p_full_name: p.full_name, p_phone: p.phone, p_site_code: p.site_code }),
    async adminUsers(body) {
      const { data, error } = await sb.functions.invoke('admin-users', { body });
      if (error) {
        let msg = error.message;
        try { const j = await error.context.json(); msg = j.error || msg; } catch {}
        if (/not found|404/i.test(msg)) msg = 'Chưa triển khai Edge Function "admin-users" (xem README)';
        throw Object.assign(new Error(msg), { network: /fetch|network/i.test(msg) });
      }
      if (data && data.error) throw new Error(data.error);
      return data;
    },
  };
}
