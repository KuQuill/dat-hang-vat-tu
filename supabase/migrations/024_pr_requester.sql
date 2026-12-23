-- v3.17: PR lập hộ — ghi người yêu cầu (người đặt hàng) riêng với tài khoản nhập liệu.
--   requested_by       = tài khoản thao tác / người nhập liệu (vd tài khoản bot)
--   requested_for      = người yêu cầu có tài khoản trên web
--   requested_for_name = họ tên người yêu cầu chưa có tài khoản
-- PR lập hộ (người gửi không phải người yêu cầu) không tự duyệt: luôn ở Chờ duyệt.
-- Tài khoản đánh dấu is_bot (tài khoản thao tác của bot) không bao giờ tự duyệt PR nó gửi.

alter table public.purchase_requests
  add column if not exists requested_for uuid references public.profiles(id) on delete set null,
  add column if not exists requested_for_name text;
alter table public.profiles add column if not exists is_bot boolean not null default false;

-- Ghi người yêu cầu cho PR; trả về true nếu là PR lập hộ (người đang gửi không phải người yêu cầu)
create or replace function app.apply_requester(p_user uuid, p_pr uuid, p_for uuid, p_name text)
returns boolean
language plpgsql
set search_path = public, extensions, app
as $$
declare v record; v_for uuid := p_for; v_name text := nullif(left(trim(coalesce(p_name, '')), 120), '');
        v_old text; v_new text;
begin
  select * into v from public.purchase_requests where id = p_pr for update;
  if v_for is not null then
    if not exists (select 1 from public.profiles where id = v_for) then raise exception 'Người đặt hàng không có trong danh sách tài khoản'; end if;
    v_name := null;
    if v_for = v.requested_by then v_for := null; end if;      -- chính người nhập liệu
  end if;
  if v.requested_for is distinct from v_for or v.requested_for_name is distinct from v_name then
    v_old := coalesce((select full_name from public.profiles where id = coalesce(v.requested_for, v.requested_by)), '');
    if v.requested_for_name is not null then v_old := v.requested_for_name; end if;
    v_new := coalesce(v_name, (select full_name from public.profiles where id = coalesce(v_for, v.requested_by)), '');
    update public.purchase_requests set requested_for = v_for, requested_for_name = v_name where id = p_pr;
    perform app.log(p_pr, null, p_user, 'nguoi_yeu_cau', v_old, v_new);
  end if;
  return v_name is not null or (v_for is not null and v_for <> p_user)
      or coalesce((select is_bot from public.profiles where id = p_user), false);
end $$;

-- PR đang là lập hộ đối với người đang gửi?
create or replace function app.on_behalf(p_user uuid, p_pr uuid)
returns boolean language sql stable set search_path = public, extensions, app as $$
  select requested_for_name is not null or (requested_for is not null and requested_for <> p_user)
      or coalesce((select is_bot from public.profiles where id = p_user), false)
    from public.purchase_requests where id = p_pr
$$;

drop function if exists public.create_pr(text, text, date, jsonb, text, text, text, jsonb, text, text, integer, boolean);
create or replace function public.create_pr(p_site_code text, p_category text, p_need_date date, p_items jsonb, p_title text default null,
  p_note text default null, p_delivery_place text default null, p_attachments jsonb default null, p_receiver_name text default null,
  p_receiver_phone text default null, p_seq integer default null, p_under_500 boolean default false,
  p_requested_for uuid default null, p_requested_for_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, app
as $$
declare v jsonb; v_id uuid; v_ob boolean;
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
  v_ob := app.apply_requester(auth.uid(), v_id, p_requested_for, p_requested_for_name);
  return v || jsonb_build_object('under_500', coalesce(p_under_500, false), 'on_behalf', v_ob,
                                 'status', case when v_ob then 'cho_duyet' else app.auto_approve(auth.uid(), v_id) end);
end $$;
grant execute on function public.create_pr(text, text, date, jsonb, text, text, text, jsonb, text, text, integer, boolean, uuid, text) to authenticated;

drop function if exists public.update_pr(text, date, jsonb, text, text, text, jsonb, text, text, jsonb, boolean);
create or replace function public.update_pr(p_pr text, p_need_date date, p_items jsonb, p_title text default null, p_note text default null,
  p_delivery_place text default null, p_attachments jsonb default null, p_receiver_name text default null, p_receiver_phone text default null,
  p_keep jsonb default null, p_under_500 boolean default null,
  p_set_requester boolean default false, p_requested_for uuid default null, p_requested_for_name text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, app
as $$
declare v jsonb; v_id uuid; v_old boolean; v_ob boolean;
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
  if coalesce(p_set_requester, false) then v_ob := app.apply_requester(auth.uid(), v_id, p_requested_for, p_requested_for_name);
  else v_ob := app.on_behalf(auth.uid(), v_id); end if;
  return v || jsonb_build_object('under_500', (select under_500 from public.purchase_requests where id = v_id), 'on_behalf', v_ob,
                                 'status', case when v_ob then 'cho_duyet' else app.auto_approve(auth.uid(), v_id) end);
end $$;
grant execute on function public.update_pr(text, date, jsonb, text, text, text, jsonb, text, text, jsonb, boolean, boolean, uuid, text) to authenticated;

-- Người yêu cầu có tài khoản được thao tác như người tạo PR (thu hồi, sửa, huỷ, xoá, thêm ảnh, xác nhận nhận hàng);
-- thông báo duyệt / tra cứu PR ghi tên người yêu cầu
do $$
declare
  fixes text[][] := array[
    array['app.recall_pr(uuid,text,text)', 'v.requested_by = p_user or', 'v.requested_by = p_user or v.requested_for = p_user or'],
    array['app.update_pr(uuid,text,date,jsonb,text,text,text,jsonb,text,text,jsonb)', 'v.requested_by = p_user or', 'v.requested_by = p_user or v.requested_for = p_user or'],
    array['app.delete_pr(uuid,text)', 'v.requested_by = p_user or', 'v.requested_by = p_user or v.requested_for = p_user or'],
    array['app.cancel_pr(uuid,text,text)', 'select status, requested_by, pr_no into', 'select status, coalesce(case when requested_for = p_user then requested_for end, requested_by), pr_no into'],
    array['app.confirm_receipt(uuid,uuid,numeric,text[],text,date,text)', 'v_pr.requested_by = p_user or', 'v_pr.requested_by = p_user or v_pr.requested_for = p_user or'],
    array['public.add_attachments(text,jsonb)', 'select requested_by, site_id into', 'select coalesce(case when requested_for = auth.uid() then requested_for end, requested_by), site_id into'],
    array['app.approve_pr(uuid,text,boolean,text,text)', 'p.id = r2.requested_by', 'p.id = coalesce(r2.requested_for, r2.requested_by)'],
    array['public.track_pr(text)', '''requested_by'', p.full_name', '''requested_by'', coalesce(r.requested_for_name, p.full_name), ''entered_by'', (select full_name from public.profiles where id = r.requested_by)'],
    array['public.track_pr(text)', 'p.id = r.requested_by', 'p.id = coalesce(r.requested_for, r.requested_by)']
  ];
  i int; d text;
begin
  for i in 1 .. array_length(fixes, 1) loop
    d := pg_get_functiondef(fixes[i][1]::regprocedure);
    if position(fixes[i][3] in d) > 0 then continue; end if;
    if position(fixes[i][2] in d) = 0 then raise exception 'Không tìm thấy đoạn cần sửa trong %', fixes[i][1]; end if;
    execute replace(d, fixes[i][2], fixes[i][3]);
  end loop;
end $$;
