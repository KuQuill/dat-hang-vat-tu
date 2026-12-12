-- 020: Tăng tốc đọc dữ liệu — quy tắc RLS gọi is_active() / is_admin() / my_role() MỘT lần mỗi truy vấn
-- (bọc trong (select …) để Postgres tính một lần — "initplan"), thay vì gọi lại cho từng dòng.
-- Kết quả đo trước khi sửa: đọc 1.473 vật tư mất ~110 ms, 1.040 dòng tồn ~78 ms chỉ vì các lời gọi hàm lặp lại.
do $$
declare p record; q text; c text; stmt text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies
           where schemaname = 'public'
             and (coalesce(qual, '') ~ '\m(is_active|is_admin|my_role)\(\)' or coalesce(with_check, '') ~ '\m(is_active|is_admin|my_role)\(\)') loop
    q := p.qual; c := p.with_check;
    -- bỏ qua phần đã bọc sẵn, rồi bọc các lời gọi còn trần
    if q is not null then
      q := regexp_replace(q, '\(\s*SELECT\s+(is_active|is_admin|my_role)\(\)\s+AS\s+\w+\s*\)', '__WRAP_\1__', 'gi');
      q := regexp_replace(q, '\m(is_active|is_admin|my_role)\(\)', '(select \1())', 'g');
      q := regexp_replace(q, '__WRAP_(\w+)__', '(select \1())', 'g');
    end if;
    if c is not null then
      c := regexp_replace(c, '\(\s*SELECT\s+(is_active|is_admin|my_role)\(\)\s+AS\s+\w+\s*\)', '__WRAP_\1__', 'gi');
      c := regexp_replace(c, '\m(is_active|is_admin|my_role)\(\)', '(select \1())', 'g');
      c := regexp_replace(c, '__WRAP_(\w+)__', '(select \1())', 'g');
    end if;
    stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename)
         || case when q is not null then format(' using (%s)', q) else '' end
         || case when c is not null then format(' with check (%s)', c) else '' end;
    execute stmt;
  end loop;
end $$;
