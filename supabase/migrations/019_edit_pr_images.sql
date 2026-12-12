-- 019: Sửa PR đã thu hồi giữ / xoá / đổi dòng ảnh cũ
-- p_keep = danh sách ảnh cũ giữ lại [{id, line}] (line = số dòng vật tư mới, null = ảnh chung).
-- Ảnh cũ (không phải ảnh nhận hàng) không có trong p_keep thì bị gỡ khỏi PR.
-- p_keep = null (app cũ) → giữ nguyên mọi ảnh như trước.

drop function if exists public.update_pr(text, date, jsonb, text, text, text, jsonb, text, text);
drop function if exists app.update_pr(uuid, text, date, jsonb, text, text, text, jsonb, text, text);

create or replace function app.update_pr(p_user uuid, p_pr text, p_need_date date, p_items jsonb, p_title text, p_note text, p_delivery_place text,
                                         p_attachments jsonb, p_receiver_name text default null, p_receiver_phone text default null, p_keep jsonb default null)
returns jsonb language plpgsql set search_path = public, extensions, app
as $$
declare v_id uuid; v record; v_role text; v_base text; v_rev int; v_no text; v_out jsonb; v_files int; v_site_code text; k jsonb; v_removed int := 0;
begin
  v_id := app.find_pr(p_pr);
  select * into v from public.purchase_requests where id = v_id for update;
  select role into v_role from public.profiles where id = p_user and active;
  if v_role is null then raise exception 'Bạn chưa đăng nhập'; end if;
  if not (v.requested_by = p_user or v_role in ('manager', 'admin')) then
    raise exception 'Chỉ người đặt hàng hoặc quản lý mới sửa được PR';
  end if;
  if v.status in ('cho_duyet', 'tu_choi') then perform app.recall_pr(p_user, v.pr_no, 'sửa PR');
  elsif v.status <> 'thu_hoi' then raise exception 'Hãy thu hồi PR trước khi sửa';
  end if;
  if p_need_date is null then raise exception 'Thiếu ngày cần có hàng'; end if;
  if p_need_date < app.today() then raise exception 'Ngày cần có hàng % đã qua', to_char(p_need_date, 'DD/MM/YYYY'); end if;

  delete from public.pr_items where pr_id = v.id;
  v_out := app.insert_items(p_user, v.id, p_items, 'html');

  -- Ảnh cũ: gỡ ảnh không giữ, gắn lại ảnh giữ vào đúng dòng mới
  if p_keep is not null and jsonb_typeof(p_keep) = 'array' then
    delete from public.pr_attachments a
     where a.pr_id = v.id and a.delivery_id is null
       and a.id not in (select (x ->> 'id')::uuid from jsonb_array_elements(p_keep) x where nullif(x ->> 'id', '') is not null);
    get diagnostics v_removed = row_count;
    for k in select value from jsonb_array_elements(p_keep) loop
      if nullif(k ->> 'id', '') is null then continue; end if;
      update public.pr_attachments
         set item_id = case when nullif(k ->> 'line', '') is null then null
                            else (select id from public.pr_items where pr_id = v.id and line_no = (k ->> 'line')::int) end
       where id = (k ->> 'id')::uuid and pr_id = v.id and delivery_id is null;
    end loop;
  end if;

  v_base := coalesce(v.base_no, regexp_replace(v.pr_no, '\.R[0-9]+$', ''));
  v_rev := coalesce(v.revision, 1) + 1;
  v_no := v_base || '.R' || v_rev;
  update public.purchase_requests
     set pr_no = v_no, base_no = v_base, revision = v_rev, need_date = p_need_date,
         title = coalesce(nullif(left(trim(p_title), 200), ''), v_no), note = nullif(trim(p_note), ''),
         delivery_place = nullif(trim(p_delivery_place), ''), receiver_name = nullif(trim(p_receiver_name), ''),
         receiver_phone = nullif(trim(p_receiver_phone), ''), status = 'cho_duyet', reject_reason = null
   where id = v.id;
  v_files := app.attach(p_user, v.id, p_attachments);
  perform app.log(v.id, null, p_user, 'sua_pr', v.pr_no, v_no);
  if v_removed > 0 then perform app.log(v.id, null, p_user, 'go_anh', null, v_removed::text || ' ảnh'); end if;
  select code into v_site_code from public.sites where id = v.site_id;
  return jsonb_build_object('id', v.id, 'pr_no', v_no, 'title', coalesce(nullif(trim(p_title), ''), v_no), 'site', v_site_code,
                            'need_date', p_need_date, 'status', 'cho_duyet', 'items', v_out,
                            'images', v_files + (select count(*) from public.pr_attachments where pr_id = v.id and delivery_id is null and path not in
                                                  (select x ->> 'path' from jsonb_array_elements(coalesce(p_attachments, '[]'::jsonb)) x)),
                            'removed_images', v_removed);
end $$;
revoke all on function app.update_pr(uuid, text, date, jsonb, text, text, text, jsonb, text, text, jsonb) from public, anon, authenticated;

create or replace function public.update_pr(p_pr text, p_need_date date, p_items jsonb, p_title text default null, p_note text default null,
                                            p_delivery_place text default null, p_attachments jsonb default null,
                                            p_receiver_name text default null, p_receiver_phone text default null, p_keep jsonb default null)
returns jsonb language plpgsql security definer set search_path = public, extensions, app
as $$
begin
  if coalesce(trim(p_delivery_place), '') = '' then raise exception 'Nhập nơi nhận hàng'; end if;
  if coalesce(trim(p_receiver_name), '') = '' or coalesce(trim(p_receiver_phone), '') = '' then raise exception 'Nhập tên và số điện thoại người nhận hàng'; end if;
  return app.update_pr(auth.uid(), p_pr, p_need_date, p_items, p_title, p_note, p_delivery_place, p_attachments, p_receiver_name, p_receiver_phone, p_keep);
end $$;
grant execute on function public.update_pr(text, date, jsonb, text, text, text, jsonb, text, text, jsonb) to authenticated;
