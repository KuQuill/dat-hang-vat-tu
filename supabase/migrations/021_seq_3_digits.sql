-- 021: Số thứ tự PR (và mã tài sản, số DXL) từ 100 trở lên giữ đủ chữ số.
-- Trước đây lpad(n, 2) cắt 123 → "12" (PR123 thành PR12, có thể trùng PR cũ).
-- Dưới 100 vẫn giữ 2 chữ số (PR05) cho khớp các số đã phát hành.
create or replace function app.pad_seq(n int, w int default 2) returns text
language sql immutable as $$ select case when length(n::text) >= w then n::text else lpad(n::text, w, '0') end $$;

do $$
declare f record; def text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('app', 'public') and p.proname <> 'pad_seq' and p.prosrc ~ 'lpad\(\s*\w+::text\s*,\s*2\s*,\s*''0''\s*\)' loop
    def := pg_get_functiondef(f.oid);
    def := regexp_replace(def, 'lpad\(\s*(\w+)::text\s*,\s*2\s*,\s*''0''\s*\)', 'app.pad_seq(\1)', 'g');
    execute def;
  end loop;
end $$;
