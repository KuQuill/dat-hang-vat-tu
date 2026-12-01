-- 013: Mỗi công nhân có 3 ảnh: chân dung (workers.face_*), căn cước + QR nhận tiền (worker_private, chỉ quản lý xem).
-- Cờ has_id_photo / has_qr / qr_pending trên workers để công trường biết ai còn thiếu ảnh mà KHÔNG xem được ảnh.

alter table public.workers add column if not exists has_id_photo boolean not null default false;
alter table public.workers add column if not exists has_qr boolean not null default false;
alter table public.workers add column if not exists qr_pending boolean not null default false;

create or replace function app.trg_worker_photo_flags() returns trigger
language plpgsql security definer set search_path = public
as $$
declare r public.worker_private := coalesce(NEW, OLD);
begin
  update public.workers set
    has_id_photo = TG_OP <> 'DELETE' and (r.id_photo_path is not null or r.id_photo_link is not null),
    has_qr = TG_OP <> 'DELETE' and (r.qr_path is not null or r.qr_link is not null),
    qr_pending = TG_OP <> 'DELETE' and r.bank_status = 'pending' and coalesce(r.pending ->> 'qr_path', '') <> ''
  where id = r.worker_id
    and (has_id_photo, has_qr, qr_pending) is distinct from (
      TG_OP <> 'DELETE' and (r.id_photo_path is not null or r.id_photo_link is not null),
      TG_OP <> 'DELETE' and (r.qr_path is not null or r.qr_link is not null),
      TG_OP <> 'DELETE' and r.bank_status = 'pending' and coalesce(r.pending ->> 'qr_path', '') <> '');
  return null;
end $$;
revoke all on function app.trg_worker_photo_flags() from public, anon, authenticated;

drop trigger if exists worker_photo_flags on public.worker_private;
create trigger worker_photo_flags after insert or update or delete on public.worker_private
for each row execute function app.trg_worker_photo_flags();

-- Điền cờ cho dữ liệu đã nhập (tạm tắt nhật ký để không ghi 200+ dòng thay đổi kỹ thuật)
alter table public.workers disable trigger zz_audit;
update public.workers w set
  has_id_photo = (p.id_photo_path is not null or p.id_photo_link is not null),
  has_qr = (p.qr_path is not null or p.qr_link is not null),
  qr_pending = (p.bank_status = 'pending' and coalesce(p.pending ->> 'qr_path', '') <> '')
from public.worker_private p where p.worker_id = w.id;
alter table public.workers enable trigger zz_audit;

-- Gửi riêng ảnh QR (không kèm số TK) không được xoá tài khoản đang có: chỉ cập nhật trường có gửi lên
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
    if v_role in ('manager', 'admin') then
      update public.worker_private set bank_name = coalesce(v_bank ->> 'bank_name', bank_name),
             account_no = coalesce(v_bank ->> 'account_no', account_no), account_holder = coalesce(v_bank ->> 'account_holder', account_holder),
             qr_path = coalesce(v_bank ->> 'qr_path', qr_path), qr_payload = coalesce(v_bank ->> 'qr_payload', qr_payload),
             bank_status = 'approved', pending = null, reviewed_by = auth.uid(), reviewed_at = now()
      where worker_id = p_worker;
      update public.workers set payment_method = 'Bank' where id = p_worker;
    else
      update public.worker_private set pending = coalesce(case when bank_status = 'pending' then pending end, '{}'::jsonb) || v_bank,
             bank_status = 'pending', submitted_by = auth.uid(), submitted_at = now()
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
    update public.worker_private set bank_name = coalesce(r.pending ->> 'bank_name', bank_name),
           account_no = coalesce(r.pending ->> 'account_no', account_no), account_holder = coalesce(r.pending ->> 'account_holder', account_holder),
           qr_path = coalesce(r.pending ->> 'qr_path', qr_path), qr_payload = coalesce(r.pending ->> 'qr_payload', qr_payload),
           bank_status = 'approved', pending = null, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
    where worker_id = p_worker;
    update public.workers set payment_method = 'Bank' where id = p_worker;
  else
    if nullif(trim(coalesce(p_note, '')), '') is null then raise exception 'Nhập lý do từ chối'; end if;
    update public.worker_private set bank_status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note
    where worker_id = p_worker;
  end if;
end $$;
