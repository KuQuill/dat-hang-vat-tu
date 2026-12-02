-- 014: Số đề xuất lương (DXL-yyMMdd-nn) in trên phiếu trình duyệt → duyệt qua Telegram.
-- Công trường in phiếu "Đề xuất đang chờ duyệt" → các mức lương chờ duyệt được gắn 1 số đề xuất.
-- Gửi phiếu lên nhóm, tag người duyệt + @QuillMKC_bot → người duyệt reply Approve → bot (tài khoản Quản lý grokbot@)
-- gọi approve_rate_proposal(số) để duyệt đúng các dòng của đề xuất đó.

alter table public.workers add column if not exists proposal_code text;
create index if not exists workers_proposal_code_idx on public.workers (proposal_code) where proposal_code is not null;

-- Gắn số đề xuất cho các mức lương đang chờ duyệt (in lại → số mới, số cũ hết hiệu lực)
create or replace function public.tag_rate_proposal(p_ids uuid[]) returns text
language plpgsql security definer set search_path = public, extensions, app
as $$
declare n int; d date := app.today(); v_code text;
begin
  perform app.require_role(auth.uid(), array['site', 'manager', 'admin']);
  if not exists (select 1 from public.workers where id = any (p_ids) and rate_status = 'pending') then
    raise exception 'Không có mức lương nào đang chờ duyệt';
  end if;
  insert into public.doc_counters (kind, year, seq) values ('DXL', extract(year from d)::int, 1)
  on conflict (kind, year) do update set seq = public.doc_counters.seq + 1 returning seq into n;
  v_code := 'DXL-' || to_char(d, 'YYMMDD') || '-' || lpad(n::text, 2, '0');
  update public.workers set proposal_code = v_code where id = any (p_ids) and rate_status = 'pending';
  return v_code;
end $$;

-- Duyệt toàn bộ mức lương đang chờ của 1 số đề xuất (bot gọi sau khi người duyệt reply Approve trên Telegram)
create or replace function public.approve_rate_proposal(p_code text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, app
as $$
declare v_ids uuid[]; v_rows jsonb; v_ref text;
begin
  perform app.require_role(auth.uid(), array['manager', 'admin']);
  select array_agg(id order by code), jsonb_agg(jsonb_build_object('code', code, 'full_name', full_name,
           'rate', proposed_rate, 'currency', proposed_currency) order by code)
    into v_ids, v_rows
  from public.workers where proposal_code = upper(trim(p_code)) and rate_status = 'pending';
  if v_ids is null then return jsonb_build_object('count', 0); end if;
  v_ref := public.review_worker_rates(v_ids, true, p_note);
  return jsonb_build_object('count', array_length(v_ids, 1), 'ref', v_ref, 'workers', v_rows);
end $$;

revoke all on function public.tag_rate_proposal(uuid[]), public.approve_rate_proposal(text, text) from public, anon;
grant execute on function public.tag_rate_proposal(uuid[]), public.approve_rate_proposal(text, text) to authenticated;
