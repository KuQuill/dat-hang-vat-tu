-- v3.16: không tự gán vật tư sang mã "gần giống" khi tạo PR / nhập tồn / nhập tài sản (bot, nhập file, web bản cũ).
-- Trước đây find_or_create_material lấy mã có điểm giống >= 0,6 (vd "Đá mài" → "Máy mài đá 2 đầu").
-- Nay chỉ dùng mã có sẵn khi tên trùng hẳn (bỏ dấu, hoa/thường, khoảng trắng):
--   1) tên + quy cách trùng một mã đang dùng, hoặc trùng tên cũ (đã đổi tên / đã gộp) của mã đó;
--   2) không ghi quy cách và đúng MỘT mã đang dùng có cùng tên.
-- Còn lại tạo mã mới; mã trùng lỡ tạo ra thì gộp ở Kho & tài sản → Danh mục mã vật tư.

create or replace function app.find_or_create_material(p_user uuid, p_name text, p_spec text, p_unit text, p_group text, p_via text,
                                                       p_force_new boolean default false, p_subgroup text default null)
returns jsonb
language plpgsql
set search_path = public, extensions, app
as $$
declare
  v_q text := trim(coalesce(p_name, '') || ' ' || coalesce(p_spec, ''));
  v_n text := app.norm(v_q);
  r record; v_hit boolean := false; v_group text; v_code text; v_id uuid; v_sub uuid;
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'Thiếu tên vật tư'; end if;
  if not coalesce(p_force_new, false) and v_n <> '' then
    -- 1a) trùng tên + quy cách của mã đang dùng
    select m.id, m.code, m.name, m.spec, m.unit into r
      from public.materials m where m.active and m.name_norm = v_n order by m.code limit 1;
    v_hit := found;
    -- 1b) trùng tên cũ (đổi tên / gộp) → mã đang dùng
    if not v_hit then
      select m.id, m.code, m.name, m.spec, m.unit into r
        from public.material_aliases a join public.materials m on m.id = a.material_id
       where m.active and a.name_norm = v_n order by a.changed_at desc limit 1;
      v_hit := found;
    end if;
    -- 2) không ghi quy cách, đúng một mã cùng tên
    if not v_hit and coalesce(trim(p_spec), '') = '' then
      select m.id, m.code, m.name, m.spec, m.unit into r
        from public.materials m where m.active and app.norm(m.name) = app.norm(p_name)
       order by m.code limit 1;
      v_hit := found and (select count(*) from public.materials m where m.active and app.norm(m.name) = app.norm(p_name)) = 1;
    end if;
  end if;
  if v_hit then
    return jsonb_build_object('id', r.id, 'code', r.code, 'name', r.name, 'spec', r.spec, 'unit', r.unit, 'created', false);
  end if;
  if coalesce(trim(p_unit), '') = '' then raise exception 'Vật tư mới "%" cần có đơn vị tính', p_name; end if;
  v_group := coalesce(app.resolve_group(p_group), app.guess_group(v_q));
  if nullif(trim(p_subgroup), '') is not null then
    select id into v_sub from public.material_subgroups where group_code = v_group and app.norm(name) = app.norm(p_subgroup);
  end if;
  v_code := app.next_material_code(v_group);
  insert into public.materials (code, name, spec, unit, group_code, subgroup_id, is_new, created_by, created_via)
  values (v_code, trim(p_name), nullif(trim(p_spec), ''), trim(p_unit), v_group, v_sub, true, p_user, p_via)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'code', v_code, 'name', trim(p_name), 'spec', nullif(trim(p_spec), ''),
                            'unit', trim(p_unit), 'created', true);
end $$;
