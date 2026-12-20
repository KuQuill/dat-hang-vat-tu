-- 022 — v3.15
--   1. Cấp duyệt theo tài khoản + tick "Giá trị dưới 500 USD" (tạm tính) khi tạo PR
--        none          : không duyệt
--        truong_phong  : duyệt PR có tick dưới 500 USD; PR tick dưới 500 do chính mình tạo → tự duyệt
--        pm            : PM dự án — duyệt mọi PR; PR mình tạo → tự duyệt
--        bgd           : Ban giám đốc — duyệt mọi PR; PR mình tạo → tự duyệt
--      Quản trị (role admin) vẫn duyệt tay được mọi PR (không tự duyệt PR của mình nếu không có cấp duyệt).
--   2. Phòng vật tư xử lý trước PR đang chờ duyệt (chia đợt, xuất kho, lập đề xuất mua).
--      Nếu PR bị từ chối: các đợt chưa nhận chuyển Huỷ.
--   3. Xoá hẳn PR chưa đặt mua (không có đợt đã đặt / đang giao / đã nhận, không nằm trong đề xuất mua).
--   4. Lưu tạm PR (nháp trên máy chủ, mỗi người chỉ thấy nháp của mình).
--   5. Đổi tên vật tư, gộp mã trùng; giữ tên / mã cũ để tra cứu và tránh tạo lại mã trùng.

/* ---------- 1. Cấp duyệt ---------- */
alter table public.profiles add column if not exists approval_level text not null default 'none';
do $$ begin
  alter table public.profiles add constraint profiles_approval_level_chk check (approval_level in ('none', 'truong_phong', 'pm', 'bgd'));
exception when duplicate_object then null; end $$;
-- Quản lý hiện có giữ nguyên quyền duyệt mọi PR (cấp PM dự án); quản trị chỉnh lại từng người ở màn hình Tài khoản
update public.profiles set approval_level = 'pm' where role = 'manager' and approval_level = 'none';

alter table public.purchase_requests add column if not exists under_500 boolean not null default false;
alter table public.purchase_requests add column if not exists early_by uuid references public.profiles(id);
alter table public.purchase_requests add column if not exists early_at timestamptz;
alter table public.purchase_requests drop constraint if exists purchase_requests_approved_via_check;
alter table public.purchase_requests add constraint purchase_requests_approved_via_check
  check (approved_via is null or approved_via in ('web', 'bot', 'auto'));

-- null = được duyệt; ngược lại là lý do không được duyệt
create or replace function app.approve_block(p_user uuid, p_pr uuid, p_auto boolean default false)
returns text language plpgsql stable set search_path = public, extensions, app as $$
declare v_role text; v_lvl text; v_u500 boolean;
begin
  select role, approval_level into v_role, v_lvl from public.profiles where id = p_user and active;
  if v_role is null then return 'Tài khoản không tồn tại hoặc đã bị khoá'; end if;
  select under_500 into v_u500 from public.purchase_requests where id = p_pr;
  if v_lvl in ('pm', 'bgd') then return null; end if;
  if v_lvl = 'truong_phong' then
    if v_u500 then return null; end if;
    if p_auto then return 'auto'; end if;
    return 'PR không tick "Giá trị dưới 500 USD" — cần PM dự án hoặc ban giám đốc duyệt';
  end if;
  if v_role = 'admin' and not p_auto then return null; end if;
  return 'Bạn không có quyền duyệt PR';
end $$;

create or replace function app.approve_pr(p_user uuid, p_pr text, p_ok boolean, p_reason text, p_via text default 'web')
returns jsonb language plpgsql set search_path = public, extensions, app as $$
declare v_pr uuid; v_st text; v_new text; v_via text := coalesce(nullif(trim(p_via), ''), 'web'); v_err text; r record; v_n int;
begin
  if v_via not in ('web', 'bot', 'auto') then raise exception 'Kênh duyệt không hợp lệ: %', v_via; end if;
  v_pr := app.find_pr(p_pr);
  select status into v_st from public.purchase_requests where id = v_pr for update;
  if v_st <> 'cho_duyet' then raise exception 'Phiếu không ở trạng thái chờ duyệt'; end if;
  v_err := app.approve_block(p_user, v_pr, v_via = 'auto');
  if v_err is not null then raise exception '%', v_err; end if;
  if not p_ok and coalesce(trim(p_reason), '') = '' then raise exception 'Cần ghi lý do từ chối'; end if;
  v_new := case when p_ok then 'da_duyet' else 'tu_choi' end;
  update public.purchase_requests
     set status = v_new, approved_by = p_user, approved_at = now(), approved_via = v_via,
         reject_reason = case when p_ok then null else trim(p_reason) end
   where id = v_pr;
  perform app.log(v_pr, null, p_user, 'status', v_st, v_new);
  if p_ok then
    perform app.plan_deliveries(v_pr);
    perform app.recalc_pr_status(v_pr, p_user);   -- PR đã được xử lý trước có thể lên thẳng Đã đặt hàng
  else
    -- PR đã được phòng vật tư xử lý trước: huỷ các đợt chưa nhận, gỡ khỏi đề xuất mua
    delete from public.proposal_line_batches where delivery_id in
      (select d.id from public.pr_deliveries d join public.pr_items i on i.id = d.item_id
        where i.pr_id = v_pr and d.status in ('cho_xu_ly', 'da_dat', 'dang_giao'));
    update public.pr_deliveries set status = 'huy'
     where item_id in (select id from public.pr_items where pr_id = v_pr) and status in ('cho_xu_ly', 'da_dat', 'dang_giao');
    get diagnostics v_n = row_count;
    if v_n > 0 then
      for r in select distinct item_id from public.pr_deliveries where item_id in (select id from public.pr_items where pr_id = v_pr) loop
        perform app.recalc_item(r.item_id);
      end loop;
      perform app.log(v_pr, null, p_user, 'huy_dot_xu_ly_truoc', null, v_n::text);
    end if;
  end if;
  if v_via in ('bot', 'auto') then perform app.log(v_pr, null, p_user, 'approved_via', null, v_via); end if;
  return (select jsonb_build_object('pr_no', r2.pr_no, 'title', r2.title, 'status', r2.status, 'reject_reason', r2.reject_reason,
                                    'approved_by', (select full_name from public.profiles where id = p_user), 'approved_via', r2.approved_via,
                                    'requester_tg', p.telegram_id, 'tg_chat_id', r2.tg_chat_id, 'tg_message_id', r2.tg_message_id)
          from public.purchase_requests r2 left join public.profiles p on p.id = r2.requested_by where r2.id = v_pr);
end $$;

-- Người tạo có quyền duyệt PR đó → duyệt luôn. Trả về trạng thái sau cùng.
create or replace function app.auto_approve(p_user uuid, p_pr uuid)
returns text language plpgsql set search_path = public, extensions, app as $$
begin
  if app.approve_block(p_user, p_pr, true) is null then
    perform app.approve_pr(p_user, (select pr_no from public.purchase_requests where id = p_pr), true, null, 'auto');
  end if;
  return (select status from public.purchase_requests where id = p_pr);
end $$;

drop function if exists public.create_pr(text, text, date, jsonb, text, text, text, jsonb, text, text, integer);
create or replace function public.create_pr(p_site_code text, p_category text, p_need_date date, p_items jsonb, p_title text default null,
  p_note text default null, p_delivery_place text default null, p_attachments jsonb default null, p_receiver_name text default null,
  p_receiver_phone text default null, p_seq integer default null, p_under_500 boolean default false)
returns jsonb language plpgsql security definer set search_path = public, extensions, app as $$
declare v jsonb; v_id uuid;
begin
  if app.resolve_work_category(p_category) is null then raise exception 'Chọn hạng mục thi công cho PR'; end if;
  if coalesce(trim(p_delivery_place), '') = '' then raise exception 'Nhập nơi nhận hàng'; end if;
  if coalesce(trim(p_receiver_name), '') = '' or coalesce(trim(p_receiver_phone), '') = '' then raise exception 'Nhập tên và số điện thoại người nhận hàng'; end if;
  v := app.create_pr(auth.uid(), p_site_code, p_need_date, p_items, p_title, p_note, p_delivery_place, 'html', p_attachments, null, null,
                     p_category, p_receiver_name, p_receiver_phone, p_seq);
  v_id := (v ->> 'id')::uuid;
  if coalesce(p_under_500, false) then
    update public.purchase_requests set under_500 = true where id = v_id;
    perform app.log(v_id, null, auth.uid(), 'duoi_500', null, 'có');
  end if;
  return v || jsonb_build_object('under_500', coalesce(p_under_500, false), 'status', app.auto_approve(auth.uid(), v_id));
end $$;
grant execute on function public.create_pr(text, text, date, jsonb, text, text, text, jsonb, text, text, integer, boolean) to authenticated;

drop function if exists public.update_pr(text, date, jsonb, text, text, text, jsonb, text, text, jsonb);
create or replace function public.update_pr(p_pr text, p_need_date date, p_items jsonb, p_title text default null, p_note text default null,
  p_delivery_place text default null, p_attachments jsonb default null, p_receiver_name text default null, p_receiver_phone text default null,
  p_keep jsonb default null, p_under_500 boolean default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, app as $$
declare v jsonb; v_id uuid; v_old boolean;
begin
  if coalesce(trim(p_delivery_place), '') = '' then raise exception 'Nhập nơi nhận hàng'; end if;
  if coalesce(trim(p_receiver_name), '') = '' or coalesce(trim(p_receiver_phone), '') = '' then raise exception 'Nhập tên và số điện thoại người nhận hàng'; end if;
  v := app.update_pr(auth.uid(), p_pr, p_need_date, p_items, p_title, p_note, p_delivery_place, p_attachments, p_receiver_name, p_receiver_phone, p_keep);
  v_id := (v ->> 'id')::uuid;
  if p_under_500 is not null then
    select under_500 into v_old from public.purchase_requests where id = v_id;
    if v_old is distinct from p_under_500 then
      update public.purchase_requests set under_500 = p_under_500 where id = v_id;
      perform app.log(v_id, null, auth.uid(), 'duoi_500', case when v_old then 'có' else 'không' end, case when p_under_500 then 'có' else 'không' end);
    end if;
  end if;
  return v || jsonb_build_object('under_500', (select under_500 from public.purchase_requests where id = v_id), 'status', app.auto_approve(auth.uid(), v_id));
end $$;
grant execute on function public.update_pr(text, date, jsonb, text, text, text, jsonb, text, text, jsonb, boolean) to authenticated;

-- Quản trị đặt cấp duyệt cho từng tài khoản
create or replace function app.set_approval_level(p_user uuid, p_id uuid, p_level text)
returns void language plpgsql set search_path = public, extensions, app as $$
declare v_old text;
begin
  perform app.require_role(p_user, array['admin']);
  if p_level not in ('none', 'truong_phong', 'pm', 'bgd') then raise exception 'Cấp duyệt không hợp lệ'; end if;
  select approval_level into v_old from public.profiles where id = p_id;
  if v_old is null then raise exception 'Không tìm thấy tài khoản'; end if;
  update public.profiles set approval_level = p_level where id = p_id;
end $$;
create or replace function public.set_approval_level(p_id uuid, p_level text)
returns void language sql security definer set search_path = public, extensions, app as $$ select app.set_approval_level(auth.uid(), p_id, p_level) $$;
grant execute on function public.set_approval_level(uuid, text) to authenticated;

/* ---------- 2. Phòng vật tư xử lý trước PR đang chờ duyệt ---------- */
create or replace function app.start_early(p_user uuid, p_pr text)
returns jsonb language plpgsql set search_path = public, extensions, app as $$
declare v_pr uuid; v record;
begin
  perform app.require_role(p_user, array['procurement', 'admin']);
  v_pr := app.find_pr(p_pr);
  select * into v from public.purchase_requests where id = v_pr for update;
  if v.status <> 'cho_duyet' then raise exception 'Chỉ dùng cho PR đang chờ duyệt — PR % đang ở trạng thái khác', v.pr_no; end if;
  perform app.plan_deliveries(v_pr);
  update public.purchase_requests set early_by = coalesce(early_by, p_user), early_at = coalesce(early_at, now()) where id = v_pr;
  perform app.log(v_pr, null, p_user, 'xu_ly_truoc_duyet', null, null);
  return public.track_pr(v.pr_no);
end $$;
create or replace function public.start_early(p_pr text)
returns jsonb language sql security definer set search_path = public, extensions, app as $$ select app.start_early(auth.uid(), p_pr) $$;
grant execute on function public.start_early(text) to authenticated;

-- Mở khoá chia đợt / cập nhật nhanh / lập đề xuất mua cho PR đang chờ duyệt (sửa đúng 1 đoạn trong hàm hiện có)
do $$
declare d text;
  fixes text[][] := array[
    array['app.save_deliveries(uuid,uuid,jsonb)',
          'if v_pr.status in (''cho_duyet'', ''tu_choi'', ''huy'') then raise exception ''Phiếu chưa được duyệt hoặc đã đóng''; end if;',
          'if v_pr.status in (''tu_choi'', ''huy'', ''thu_hoi'') then raise exception ''Phiếu đã bị từ chối, đang thu hồi hoặc đã đóng''; end if;'],
    array['app.update_items(uuid,text,integer,text,date,text,text)',
          'if v_st in (''cho_duyet'', ''tu_choi'', ''huy'') then raise exception ''Phiếu chưa được duyệt hoặc đã đóng''; end if;',
          'if v_st in (''tu_choi'', ''huy'', ''thu_hoi'') then raise exception ''Phiếu đã bị từ chối, đang thu hồi hoặc đã đóng''; end if;'],
    array['app.create_proposal(uuid,text,text,uuid[],jsonb,jsonb)',
          'and pr.status in (''da_duyet'', ''da_dat'', ''dang_giao'', ''co_van_de'')',
          'and pr.status in (''cho_duyet'', ''da_duyet'', ''da_dat'', ''dang_giao'', ''co_van_de'')'],
    -- vật tư đã gộp: mã cũ / id cũ tự chuyển sang mã mới
    array['app.insert_items(uuid,uuid,jsonb,text)',
          'from public.materials where id = (it ->> ''material_id'')::uuid;',
          'from public.materials where id = (select coalesce(merged_into, id) from public.materials where id = (it ->> ''material_id'')::uuid);'],
    array['app.insert_items(uuid,uuid,jsonb,text)',
          'from public.materials where upper(code) = upper(trim(it ->> ''code''));',
          'from public.materials where id = (select coalesce(merged_into, id) from public.materials where upper(code) = upper(trim(it ->> ''code'')));'],
    array['app.material_by_code(uuid,text,text,text,text,text)',
          'select id, code, name into m from public.materials where upper(code) = v_code;',
          'select id, code, name into m from public.materials where id = (select coalesce(merged_into, id) from public.materials where upper(code) = v_code);']
  ];
  i int;
begin
  for i in 1 .. array_length(fixes, 1) loop
    d := pg_get_functiondef(fixes[i][1]::regprocedure);
    if position(fixes[i][3] in d) > 0 then continue; end if;          -- đã sửa rồi
    if position(fixes[i][2] in d) = 0 then raise exception 'Không tìm thấy đoạn cần sửa trong %', fixes[i][1]; end if;
    execute replace(d, fixes[i][2], fixes[i][3]);
  end loop;
end $$;

/* ---------- 3. Xoá PR chưa đặt mua ---------- */
create or replace function app.delete_pr(p_user uuid, p_pr text)
returns jsonb language plpgsql set search_path = public, extensions, app as $$
declare v record; v_role text; v_paths jsonb; v_pp text;
begin
  v_role := app.require_role(p_user, array['site', 'manager', 'procurement', 'admin']);
  select * into v from public.purchase_requests where id = app.find_pr(p_pr) for update;
  if not (v.requested_by = p_user or v_role in ('manager', 'procurement', 'admin')) then
    raise exception 'Chỉ người tạo PR, phòng vật tư hoặc quản lý mới xoá được PR';
  end if;
  if exists (select 1 from public.pr_deliveries d join public.pr_items i on i.id = d.item_id
             where i.pr_id = v.id and d.status in ('da_dat', 'dang_giao', 'da_ve', 'co_van_de')) then
    raise exception 'PR % đã đặt mua, đang giao hoặc đã nhận hàng — không xoá được. Dùng Huỷ phiếu nếu không cần nữa', v.pr_no;
  end if;
  select string_agg(distinct pp.pp_no, ', ') into v_pp
    from public.proposal_line_batches l join public.pr_deliveries d on d.id = l.delivery_id
    join public.pr_items i on i.id = d.item_id join public.proposal_lines pl on pl.id = l.line_id
    join public.purchase_proposals pp on pp.id = pl.proposal_id
   where i.pr_id = v.id;
  if v_pp is not null then raise exception 'PR % đang nằm trong đề xuất mua % — gỡ khỏi đề xuất trước khi xoá', v.pr_no, v_pp; end if;
  select coalesce(jsonb_agg(path), '[]'::jsonb) into v_paths from public.pr_attachments where pr_id = v.id;
  delete from public.purchase_requests where id = v.id;   -- dòng hàng, đợt giao, lịch sử, ảnh: xoá theo (cascade); bảng audit vẫn giữ bản ghi
  return jsonb_build_object('pr_no', v.pr_no, 'paths', v_paths);
end $$;
create or replace function public.delete_pr(p_pr text)
returns jsonb language sql security definer set search_path = public, extensions, app as $$ select app.delete_pr(auth.uid(), p_pr) $$;
grant execute on function public.delete_pr(text) to authenticated;

/* ---------- 4. Lưu tạm PR ---------- */
create table if not exists public.pr_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title text,
  site_code text,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pr_drafts_user on public.pr_drafts (user_id, updated_at desc);
alter table public.pr_drafts enable row level security;
drop policy if exists nhap_cua_toi on public.pr_drafts;
create policy nhap_cua_toi on public.pr_drafts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.pr_drafts to authenticated;

/* ---------- 5. Đổi tên / gộp mã vật tư ---------- */
alter table public.materials add column if not exists merged_into uuid references public.materials(id);
create table if not exists public.material_aliases (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.materials(id) on delete cascade,
  code text,
  name text not null,
  spec text,
  unit text,
  name_norm text,
  kind text not null check (kind in ('doi_ten', 'gop')),
  changed_by uuid references public.profiles(id),
  changed_at timestamptz not null default now()
);
create index if not exists material_aliases_mat on public.material_aliases (material_id);
alter table public.material_aliases enable row level security;
drop policy if exists doc_khi_dang_nhap on public.material_aliases;
create policy doc_khi_dang_nhap on public.material_aliases for select to authenticated using ((select public.is_active()));
grant select on public.material_aliases to authenticated;

create or replace function app.rename_material(p_user uuid, p_id uuid, p_name text, p_spec text, p_unit text)
returns jsonb language plpgsql set search_path = public, extensions, app as $$
declare m record;
begin
  perform app.require_role(p_user, array['procurement', 'admin']);
  select * into m from public.materials where id = p_id for update;
  if not found then raise exception 'Vật tư không tồn tại'; end if;
  if m.merged_into is not null then raise exception 'Mã % đã được gộp vào mã khác', m.code; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Nhập tên vật tư'; end if;
  if coalesce(trim(p_unit), '') = '' then raise exception 'Nhập đơn vị tính'; end if;
  if trim(p_name) = m.name and coalesce(nullif(trim(p_spec), ''), '') = coalesce(m.spec, '') and trim(p_unit) = m.unit then
    return jsonb_build_object('changed', false, 'code', m.code);
  end if;
  insert into public.material_aliases (material_id, code, name, spec, unit, name_norm, kind, changed_by)
  values (m.id, m.code, m.name, m.spec, m.unit, app.norm(m.name || ' ' || coalesce(m.spec, '')), 'doi_ten', p_user);
  update public.materials set name = left(trim(p_name), 300), spec = nullif(trim(p_spec), ''), unit = trim(p_unit), is_new = false where id = m.id;
  return jsonb_build_object('changed', true, 'code', m.code);
end $$;
create or replace function public.rename_material(p_id uuid, p_name text, p_spec text, p_unit text)
returns jsonb language sql security definer set search_path = public, extensions, app as $$ select app.rename_material(auth.uid(), p_id, p_name, p_spec, p_unit) $$;
grant execute on function public.rename_material(uuid, text, text, text) to authenticated;

-- Gộp mã p_from vào p_into: chuyển dòng PR, đề xuất mua, tồn kho, tài sản sang mã giữ lại; mã cũ ngừng dùng, tên / mã cũ thành tên cũ của mã giữ lại
create or replace function app.merge_material(p_user uuid, p_from uuid, p_into uuid)
returns jsonb language plpgsql set search_path = public, extensions, app as $$
declare f record; t record; kf text; kt text; s record; ts record;
        n_items int; n_lines int; n_assets int; n_stock int := 0;
begin
  perform app.require_role(p_user, array['procurement', 'admin']);
  if p_from is null or p_into is null or p_from = p_into then raise exception 'Chọn hai mã vật tư khác nhau'; end if;
  select * into f from public.materials where id = p_from for update;
  if not found then raise exception 'Không tìm thấy mã cần gộp'; end if;
  select * into t from public.materials where id = p_into for update;
  if not found then raise exception 'Không tìm thấy mã giữ lại'; end if;
  if f.merged_into is not null then raise exception 'Mã % đã được gộp trước đó', f.code; end if;
  if t.merged_into is not null or not t.active then raise exception 'Mã giữ lại % đã ngừng dùng', t.code; end if;
  select kind into kf from public.material_groups where code = f.group_code;
  select kind into kt from public.material_groups where code = t.group_code;
  if kf is distinct from kt then
    raise exception 'Không gộp được: % là %, % là % — một bên quản lý từng chiếc, một bên theo số lượng',
      f.code, case when kf = 'tung_cai' then 'tài sản từng chiếc' else 'vật tư theo số lượng' end,
      t.code, case when kt = 'tung_cai' then 'tài sản từng chiếc' else 'vật tư theo số lượng' end;
  end if;
  if lower(trim(f.unit)) <> lower(trim(t.unit)) and exists (select 1 from public.stock where material_id = f.id and qty <> 0) then
    raise exception 'Hai mã khác đơn vị tính (% / %) mà mã % còn tồn kho — sửa đơn vị cho giống nhau trước khi gộp', f.unit, t.unit, f.code;
  end if;

  update public.pr_items set material_id = t.id where material_id = f.id;        get diagnostics n_items = row_count;
  update public.proposal_lines set material_id = t.id where material_id = f.id;  get diagnostics n_lines = row_count;
  if exists (select 1 from public.assets a join public.assets b on b.material_id = t.id and b.serial = a.serial
             where a.material_id = f.id and a.serial is not null) then
    raise exception 'Hai mã có tài sản trùng số seri — kiểm tra lại tài sản trước khi gộp';
  end if;
  update public.assets set material_id = t.id where material_id = f.id;          get diagnostics n_assets = row_count;
  for s in select * from public.stock where material_id = f.id loop
    select * into ts from public.stock
     where material_id = t.id and coalesce(site_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(s.site_id, '00000000-0000-0000-0000-000000000000'::uuid)
       and condition = s.condition;
    if found then
      update public.stock set qty = ts.qty + s.qty, min_qty = greatest(ts.min_qty, s.min_qty),
             location_detail = coalesce(ts.location_detail, s.location_detail), updated_by = p_user, updated_at = now()
       where id = ts.id;
      update public.pr_deliveries set stock_id = ts.id where stock_id = s.id;
      update public.stock_log set stock_id = ts.id where stock_id = s.id;
      delete from public.stock where id = s.id;
    else
      update public.stock set material_id = t.id where id = s.id;
    end if;
    n_stock := n_stock + 1;
  end loop;
  update public.stock_log set material_id = t.id where material_id = f.id;
  update public.material_aliases set material_id = t.id where material_id = f.id;
  insert into public.material_aliases (material_id, code, name, spec, unit, name_norm, kind, changed_by)
  values (t.id, f.code, f.name, f.spec, f.unit, app.norm(f.name || ' ' || coalesce(f.spec, '')), 'gop', p_user);
  update public.materials set active = false, merged_into = t.id where id = f.id;
  return jsonb_build_object('from', f.code, 'into', t.code, 'items', n_items, 'lines', n_lines, 'assets', n_assets, 'stock', n_stock);
end $$;
create or replace function public.merge_material(p_from uuid, p_into uuid)
returns jsonb language sql security definer set search_path = public, extensions, app as $$ select app.merge_material(auth.uid(), p_from, p_into) $$;
grant execute on function public.merge_material(uuid, uuid) to authenticated;

-- Tìm vật tư: khớp cả tên cũ / mã cũ (gõ tên cũ vẫn ra mã đang dùng, không tạo lại mã trùng)
create or replace function public.search_materials(q text, lim integer default 8)
returns table(id uuid, code text, name text, spec text, unit text, group_code text, score real)
language sql stable security definer set search_path = public, extensions, app as $$
  with nq as (select app.norm(q) as v),
  cand as (
    select m.id, m.code, m.name, m.spec, m.unit, m.group_code, m.name_norm as hay, m.code as acode from public.materials m where m.active
    union all
    select m.id, m.code, m.name, m.spec, m.unit, m.group_code, a.name_norm, coalesce(a.code, m.code)
      from public.material_aliases a join public.materials m on m.id = a.material_id where m.active and a.name_norm is not null
  ),
  hit as (
    select c.id, c.code, c.name, c.spec, c.unit, c.group_code,
           greatest(similarity(c.hay, nq.v), word_similarity(nq.v, c.hay), app.token_score(q, c.hay),
                    case when upper(c.acode) = upper(trim(q)) then 1 else 0 end)::real as score
    from cand c, nq
    where nq.v <> ''
      and (c.hay % nq.v or nq.v <% c.hay or c.acode ilike trim(q) || '%' or app.token_score(q, c.hay) >= 0.6)
      and (app.numbers_match(nq.v, c.hay) or c.acode ilike trim(q) || '%')
  )
  select h.id, h.code, h.name, h.spec, h.unit, h.group_code, max(h.score)::real
  from hit h group by h.id, h.code, h.name, h.spec, h.unit, h.group_code
  order by 7 desc, 2
  limit greatest(1, least(coalesce(lim, 8), 50))
$$;
