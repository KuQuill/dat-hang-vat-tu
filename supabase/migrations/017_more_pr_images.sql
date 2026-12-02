-- 017: Tăng giới hạn ảnh: đặt hàng tối đa 40 ảnh (web), tổng mỗi PR kể cả ảnh nhận hàng tối đa 120.
create or replace function app.attach(p_user uuid, p_pr uuid, p_files jsonb) returns integer
language plpgsql set search_path = public, extensions, app
as $$
declare f jsonb; n int := 0; v_item uuid; v_del uuid;
begin
  if p_files is null or jsonb_typeof(p_files) <> 'array' then return 0; end if;
  if (select count(*) from public.pr_attachments where pr_id = p_pr) + jsonb_array_length(p_files) > 120 then
    raise exception 'Tối đa 120 ảnh cho một PR';
  end if;
  for f in select value from jsonb_array_elements(p_files) loop
    if coalesce(f ->> 'path', '') not like p_user::text || '/%' then raise exception 'Đường dẫn ảnh không hợp lệ'; end if;
    v_item := null; v_del := null;
    if nullif(f ->> 'delivery_id', '') is not null then
      select d.id, d.item_id into v_del, v_item from public.pr_deliveries d join public.pr_items i on i.id = d.item_id
       where d.id = (f ->> 'delivery_id')::uuid and i.pr_id = p_pr;
    elsif nullif(f ->> 'line', '') is not null then
      select id into v_item from public.pr_items where pr_id = p_pr and line_no = (f ->> 'line')::int;
    end if;
    insert into public.pr_attachments (pr_id, item_id, delivery_id, path, file_name, uploaded_by)
    values (p_pr, v_item, v_del, f ->> 'path', nullif(f ->> 'name', ''), p_user)
    on conflict (path) do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;
