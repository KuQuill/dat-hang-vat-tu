-- 012: Danh sách công nhân (thay Google Sheet MKC_DanhSachCongNhan)
-- • workers: thông tin chung + mức lương ngày đã duyệt + đề xuất mức lương chờ duyệt (thay sheet PheDuyet)
-- • worker_private: CCCD, tài khoản ngân hàng, QR — CHỈ quản lý / quản trị xem được (thay sheet QR_ChoDuyet)
-- • Mọi thay đổi ghi audit_log qua trigger zz_audit (thay sheet NhatKy)
-- • Ghi dữ liệu chỉ qua hàm security definer (kiểm quyền bên trong); không ai ghi thẳng bảng qua API

create table if not exists public.workers (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique,                       -- Mã số, vd C201 / M007 — duy nhất, không đổi
  full_name         text not null,
  division          text not null default 'Civil',             -- Civil / MEP / Furniture / …
  position          text,                                       -- Tổ trưởng / Thợ / Phụ …
  team_leader       text,
  daily_rate        numeric(14,2),                              -- mức lương / ngày ĐÃ DUYỆT (đang hiệu lực)
  currency          text check (currency in ('USD', 'VND', 'KHR')),
  approval_date     date,
  approval_ref      text,                                       -- số phiếu phê duyệt, vd 261201.MKC.WR.38
  status            text not null default 'Active' check (status in ('Active', 'Resigned')),
  payment_method    text not null default 'Cash' check (payment_method in ('Cash', 'Bank')),
  projects          text[] not null default '{}',               -- mã dự án đang làm
  face_path         text,                                       -- ảnh khuôn mặt (kho worker-files) …
  face_link         text,                                       -- … hoặc link cũ trên Google Drive
  note              text,
  -- đề xuất mức lương chờ quản lý duyệt
  rate_status       text not null default 'approved' check (rate_status in ('approved', 'pending', 'rejected')),
  proposed_rate     numeric(14,2),
  proposed_currency text check (proposed_currency in ('USD', 'VND', 'KHR')),
  proposed_by       uuid references public.profiles(id) on delete set null,
  proposed_at       timestamptz,
  proposal_note     text,
  reviewed_by       uuid references public.profiles(id) on delete set null,
  reviewed_at       timestamptz,
  review_note       text,
  created_by        uuid references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists workers_status_idx on public.workers (status, division);

create table if not exists public.worker_private (
  worker_id       uuid primary key references public.workers(id) on delete cascade,
  bank_name       text,
  account_no      text,
  account_holder  text,
  qr_path         text,       -- ảnh QR (kho worker-files, thư mục private/)
  qr_link         text,       -- link QR cũ trên Drive
  qr_payload      text,       -- nội dung QR (EMVCo) đọc được
  id_photo_path   text,       -- ảnh CCCD (private/)
  id_photo_link   text,       -- link CCCD cũ trên Drive
  bank_status     text not null default 'none' check (bank_status in ('none', 'pending', 'approved', 'rejected')),
  pending         jsonb,      -- tài khoản mới chờ duyệt: {bank_name, account_no, account_holder, qr_path, qr_payload, warnings[]}
  submitted_by    uuid references public.profiles(id) on delete set null,
  submitted_at    timestamptz,
  reviewed_by     uuid references public.profiles(id) on delete set null,
  reviewed_at     timestamptz,
  review_note     text,
  updated_at      timestamptz not null default now()
);

alter table public.workers enable row level security;
alter table public.worker_private enable row level security;
drop policy if exists "doc_khi_dang_nhap" on public.workers;
create policy "doc_khi_dang_nhap" on public.workers for select to authenticated using (public.is_active());
drop policy if exists "quan_ly_doc" on public.worker_private;
create policy "quan_ly_doc" on public.worker_private for select to authenticated
  using (coalesce(public.my_role() in ('manager', 'admin'), false));
revoke insert, update, delete, truncate on public.workers, public.worker_private from anon, authenticated;

drop trigger if exists workers_touch on public.workers;
create trigger workers_touch before update on public.workers for each row execute function app.trg_touch();
drop trigger if exists worker_private_touch on public.worker_private;
create trigger worker_private_touch before update on public.worker_private for each row execute function app.trg_touch();
drop trigger if exists zz_audit on public.workers;
create trigger zz_audit after insert or update or delete on public.workers for each row execute function app.audit_trg();
drop trigger if exists zz_audit on public.worker_private;
create trigger zz_audit after insert or update or delete on public.worker_private for each row execute function app.audit_trg();

-- Kho ảnh riêng: faces/<uid>/… (mọi người đang hoạt động xem được) · private/<uid>/… (CCCD, QR: chỉ quản lý / quản trị)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('worker-files', 'worker-files', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
drop policy if exists "worker_files_tai" on storage.objects;
drop policy if exists "worker_files_doc_mat" on storage.objects;
drop policy if exists "worker_files_doc_rieng" on storage.objects;
create policy "worker_files_tai" on storage.objects for insert to authenticated
  with check (bucket_id = 'worker-files' and public.is_active()
              and (storage.foldername(name))[1] in ('faces', 'private')
              and (storage.foldername(name))[2] = auth.uid()::text);
create policy "worker_files_doc_mat" on storage.objects for select to authenticated
  using (bucket_id = 'worker-files' and (storage.foldername(name))[1] = 'faces' and public.is_active());
create policy "worker_files_doc_rieng" on storage.objects for select to authenticated
  using (bucket_id = 'worker-files' and (storage.foldername(name))[1] = 'private'
         and coalesce(public.my_role() in ('manager', 'admin'), false));

-- ---------------------------------------------------------------------
-- Hàm ghi
-- ---------------------------------------------------------------------
create or replace function app.worker_prefix(p_division text) returns text
language sql immutable set search_path = public as $$
  select case upper(left(coalesce(p_division, ''), 1)) when 'M' then 'M' when 'F' then 'F' when 'I' then 'F' when 'W' then 'W' else 'C' end
$$;

-- Mã số tiếp theo theo mảng: Civil → C001…, MEP → M001…, Furniture → F001…
create or replace function public.next_worker_code(p_division text) returns text
language plpgsql stable security definer set search_path = public, app
as $$
declare p text := app.worker_prefix(p_division); n int;
begin
  perform app.require_role(auth.uid(), array['site', 'manager', 'admin']);
  select coalesce(max(substring(code from '^' || p || '(\d+)$')::int), 0) + 1 into n
  from public.workers where code ~ ('^' || p || '\d+$');
  return p || lpad(n::text, 3, '0');
end $$;

-- Thêm / sửa công nhân. p: {id?, code?, full_name, division, position, team_leader, projects[], status, payment_method,
--   face_path?, note?, daily_rate?, currency?, rate_note?}
-- Quản lý / quản trị: mức lương có hiệu lực ngay (ghi ngày + người duyệt). Công trường: mức lương thành ĐỀ XUẤT chờ duyệt.
create or replace function public.save_worker(p jsonb) returns uuid
language plpgsql security definer set search_path = public, extensions, app
as $$
declare
  v_role text := app.require_role(auth.uid(), array['site', 'manager', 'admin']);
  v_mgr boolean := v_role in ('manager', 'admin');
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  w public.workers;
  v_rate numeric := nullif(p ->> 'daily_rate', '')::numeric;
  v_cur text := nullif(upper(p ->> 'currency'), '');
  v_code text := upper(nullif(trim(p ->> 'code'), ''));
  v_name text := nullif(trim(p ->> 'full_name'), '');
  v_projects text[] := coalesce(array(select upper(trim(x)) from jsonb_array_elements_text(coalesce(p -> 'projects', '[]')) x where trim(x) <> ''), '{}');
begin
  if v_name is null then raise exception 'Nhập họ tên công nhân'; end if;
  if v_rate is not null and v_rate <= 0 then raise exception 'Mức lương / ngày phải lớn hơn 0'; end if;
  if v_rate is not null and v_cur is null then raise exception 'Chọn tiền tệ (USD / VND / KHR)'; end if;

  if v_id is null then
    v_code := coalesce(v_code, public.next_worker_code(p ->> 'division'));
    if v_code !~ '^[A-Z0-9-]{2,12}$' then raise exception 'Mã số chỉ gồm chữ, số, gạch ngang (2–12 ký tự)'; end if;
    if exists (select 1 from public.workers where code = v_code) then raise exception 'Mã số % đã có', v_code; end if;
    insert into public.workers (code, full_name, division, position, team_leader, projects, status, payment_method, face_path, note, created_by)
    values (v_code, v_name, coalesce(nullif(trim(p ->> 'division'), ''), 'Civil'), nullif(trim(p ->> 'position'), ''),
            nullif(trim(p ->> 'team_leader'), ''), v_projects, coalesce(nullif(p ->> 'status', ''), 'Active'),
            coalesce(nullif(p ->> 'payment_method', ''), 'Cash'), nullif(p ->> 'face_path', ''), nullif(p ->> 'note', ''), auth.uid())
    returning * into w;
  else
    select * into w from public.workers where id = v_id for update;
    if not found then raise exception 'Không tìm thấy công nhân'; end if;
    update public.workers set
      full_name = v_name,
      division = coalesce(nullif(trim(p ->> 'division'), ''), division),
      position = nullif(trim(p ->> 'position'), ''),
      team_leader = nullif(trim(p ->> 'team_leader'), ''),
      projects = v_projects,
      status = coalesce(nullif(p ->> 'status', ''), status),
      payment_method = coalesce(nullif(p ->> 'payment_method', ''), payment_method),
      face_path = coalesce(nullif(p ->> 'face_path', ''), face_path),
      note = nullif(p ->> 'note', '')
    where id = v_id returning * into w;
  end if;

  if v_rate is not null and (w.daily_rate is distinct from v_rate or w.currency is distinct from v_cur) then
    if v_mgr then
      update public.workers set daily_rate = v_rate, currency = v_cur, approval_date = app.today(), rate_status = 'approved',
             proposed_rate = null, proposed_currency = null, reviewed_by = auth.uid(), reviewed_at = now(),
             review_note = nullif(p ->> 'rate_note', '')
      where id = w.id;
    else
      update public.workers set rate_status = 'pending', proposed_rate = v_rate, proposed_currency = v_cur,
             proposed_by = auth.uid(), proposed_at = now(), proposal_note = nullif(p ->> 'rate_note', '')
      where id = w.id;
    end if;
  end if;
  return w.id;
end $$;

-- Quản lý duyệt / từ chối các đề xuất mức lương. Trả về số phiếu phê duyệt (yyMMdd.MKC.WR.<n>) để in phiếu.
create or replace function public.review_worker_rates(p_ids uuid[], p_ok boolean, p_note text default null) returns text
language plpgsql security definer set search_path = public, extensions, app
as $$
declare v_ref text; n int; d date := app.today();
begin
  perform app.require_role(auth.uid(), array['manager', 'admin']);
  if coalesce(array_length(p_ids, 1), 0) = 0 then raise exception 'Chưa chọn công nhân nào'; end if;
  if p_ok then
    insert into public.doc_counters (kind, year, seq) values ('WR', extract(year from d)::int, 1)
    on conflict (kind, year) do update set seq = public.doc_counters.seq + 1 returning seq into n;
    v_ref := to_char(d, 'YYMMDD') || '.MKC.WR.' || n;
    update public.workers set daily_rate = proposed_rate, currency = proposed_currency, approval_date = d, approval_ref = v_ref,
           rate_status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note,
           proposed_rate = null, proposed_currency = null
    where id = any (p_ids) and rate_status = 'pending';
  else
    if nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Nhập lý do từ chối'; end if;
    update public.workers set rate_status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
    where id = any (p_ids) and rate_status = 'pending';
  end if;
  return v_ref;
end $$;

-- Gửi / cập nhật tài khoản nhận tiền + QR + ảnh CCCD. Công trường: tài khoản chờ duyệt. Quản lý / quản trị: có hiệu lực ngay.
-- p: {bank_name, account_no, account_holder, qr_path?, qr_payload?, warnings[]?, id_photo_path?}
create or replace function public.submit_worker_bank(p_worker uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, extensions, app
as $$
declare
  v_role text := app.require_role(auth.uid(), array['site', 'manager', 'admin']);
  v_bank jsonb := jsonb_strip_nulls(jsonb_build_object(
    'bank_name', nullif(trim(p ->> 'bank_name'), ''), 'account_no', nullif(regexp_replace(coalesce(p ->> 'account_no', ''), '\s', '', 'g'), ''),
    'account_holder', nullif(upper(trim(p ->> 'account_holder')), ''), 'qr_path', nullif(p ->> 'qr_path', ''),
    'qr_payload', nullif(p ->> 'qr_payload', ''), 'warnings', p -> 'warnings'));
begin
  if not exists (select 1 from public.workers where id = p_worker) then raise exception 'Không tìm thấy công nhân'; end if;
  insert into public.worker_private (worker_id) values (p_worker) on conflict (worker_id) do nothing;
  if nullif(p ->> 'id_photo_path', '') is not null then
    update public.worker_private set id_photo_path = p ->> 'id_photo_path' where worker_id = p_worker;
  end if;
  if v_bank ?| array['bank_name', 'account_no', 'qr_path'] then
    if v_bank ->> 'account_no' is null and v_bank ->> 'qr_path' is null then raise exception 'Nhập số tài khoản hoặc tải ảnh QR'; end if;
    if v_role in ('manager', 'admin') then
      update public.worker_private set bank_name = v_bank ->> 'bank_name', account_no = v_bank ->> 'account_no',
             account_holder = v_bank ->> 'account_holder', qr_path = coalesce(v_bank ->> 'qr_path', qr_path),
             qr_payload = coalesce(v_bank ->> 'qr_payload', qr_payload), bank_status = 'approved', pending = null,
             reviewed_by = auth.uid(), reviewed_at = now()
      where worker_id = p_worker;
      update public.workers set payment_method = 'Bank' where id = p_worker;
    else
      update public.worker_private set pending = v_bank, bank_status = 'pending', submitted_by = auth.uid(), submitted_at = now()
      where worker_id = p_worker;
    end if;
  end if;
end $$;

create or replace function public.review_worker_bank(p_worker uuid, p_ok boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public, extensions, app
as $$
declare r public.worker_private;
begin
  perform app.require_role(auth.uid(), array['manager', 'admin']);
  select * into r from public.worker_private where worker_id = p_worker for update;
  if not found or r.bank_status <> 'pending' or r.pending is null then raise exception 'Không có tài khoản nào đang chờ duyệt'; end if;
  if p_ok then
    update public.worker_private set bank_name = r.pending ->> 'bank_name', account_no = r.pending ->> 'account_no',
           account_holder = r.pending ->> 'account_holder', qr_path = coalesce(r.pending ->> 'qr_path', qr_path),
           qr_payload = coalesce(r.pending ->> 'qr_payload', qr_payload), bank_status = 'approved', pending = null,
           reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
    where worker_id = p_worker;
    update public.workers set payment_method = 'Bank' where id = p_worker;
  else
    if nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Nhập lý do từ chối'; end if;
    update public.worker_private set bank_status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
    where worker_id = p_worker;
  end if;
end $$;

-- Nhập hàng loạt (chuyển từ Google Sheet) — chỉ quản trị. Ghép theo Mã số: có rồi thì cập nhật, chưa có thì thêm.
-- Mỗi dòng: {code, full_name, division, position, team_leader, daily_rate, currency, approval_date (yyyy-mm-dd), status,
--   payment_method, bank_name, account_no, account_holder, qr_link, face_link, id_photo_link, projects[]}
create or replace function public.import_workers(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, app
as $$
declare r jsonb; v_id uuid; v_new int := 0; v_upd int := 0; v_code text;
begin
  perform app.require_role(auth.uid(), array['admin']);
  for r in select * from jsonb_array_elements(p_rows) loop
    v_code := upper(nullif(trim(r ->> 'code'), ''));
    if v_code is null or nullif(trim(r ->> 'full_name'), '') is null then continue; end if;
    select id into v_id from public.workers where code = v_code;
    if v_id is null then
      insert into public.workers (code, full_name, created_by) values (v_code, trim(r ->> 'full_name'), auth.uid()) returning id into v_id;
      v_new := v_new + 1;
    else v_upd := v_upd + 1; end if;
    update public.workers set
      full_name = trim(r ->> 'full_name'),
      division = coalesce(nullif(trim(r ->> 'division'), ''), 'Civil'),
      position = nullif(trim(r ->> 'position'), ''),
      team_leader = nullif(trim(r ->> 'team_leader'), ''),
      daily_rate = nullif(r ->> 'daily_rate', '')::numeric,
      currency = nullif(upper(r ->> 'currency'), ''),
      approval_date = nullif(r ->> 'approval_date', '')::date,
      status = case when lower(coalesce(r ->> 'status', '')) like 'resign%' then 'Resigned' else 'Active' end,
      payment_method = case when lower(coalesce(r ->> 'payment_method', '')) = 'bank' then 'Bank' else 'Cash' end,
      face_link = nullif(trim(r ->> 'face_link'), ''),
      projects = coalesce(array(select upper(trim(x)) from jsonb_array_elements_text(coalesce(r -> 'projects', '[]')) x where trim(x) <> ''), '{}'),
      rate_status = 'approved'
    where id = v_id;
    insert into public.worker_private (worker_id) values (v_id) on conflict (worker_id) do nothing;
    update public.worker_private set
      bank_name = nullif(trim(r ->> 'bank_name'), ''), account_no = nullif(trim(r ->> 'account_no'), ''),
      account_holder = nullif(trim(r ->> 'account_holder'), ''), qr_link = nullif(trim(r ->> 'qr_link'), ''),
      id_photo_link = nullif(trim(r ->> 'id_photo_link'), ''),
      bank_status = case when nullif(trim(r ->> 'account_no'), '') is not null or nullif(trim(r ->> 'qr_link'), '') is not null then 'approved' else 'none' end
    where worker_id = v_id;
  end loop;
  return jsonb_build_object('added', v_new, 'updated', v_upd);
end $$;

revoke all on function public.save_worker(jsonb), public.review_worker_rates(uuid[], boolean, text),
  public.submit_worker_bank(uuid, jsonb), public.review_worker_bank(uuid, boolean, text), public.import_workers(jsonb),
  public.next_worker_code(text) from public, anon;
grant execute on function public.save_worker(jsonb), public.review_worker_rates(uuid[], boolean, text),
  public.submit_worker_bank(uuid, jsonb), public.review_worker_bank(uuid, boolean, text), public.import_workers(jsonb),
  public.next_worker_code(text) to authenticated;

-- Phiếu phê duyệt trên Google Sheet đã tới số 261130.MKC.WR.37 → số tiếp theo là 38
insert into public.doc_counters (kind, year, seq) values ('WR', 2026, 37)
on conflict (kind, year) do update set seq = greatest(public.doc_counters.seq, 37);
