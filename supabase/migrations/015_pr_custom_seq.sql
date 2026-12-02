-- 015: Người lập PR chọn được số thứ tự PR (vd dự án đã đặt tới PR05 trước khi dùng web → PR mới là PR06).
-- Định dạng giữ nguyên <DỰ ÁN>.<HẠNG MỤC>.PRnn.R1 (bot Telegram nhận số PR theo định dạng này).
-- Bỏ trống số → tự cấp số tiếp theo như cũ. Số đã có → báo lỗi. Bộ đếm luôn ≥ số lớn nhất đã dùng.

drop function if exists public.create_pr(text, text, date, jsonb, text, text, text, jsonb, text, text);
drop function if exists app.create_pr(uuid, text, date, jsonb, text, text, text, text, jsonb, bigint, bigint, text, text, text);
drop function if exists app.next_pr_base(uuid, text);

create function app.next_pr_base(p_site uuid, p_cat text, p_seq int default null) returns text
language plpgsql set search_path = public, extensions, app
as $$
declare v_code text; k text; n int; v_base text;
begin
  select code into v_code from public.sites where id = p_site;
  k := 'PR:' || v_code || '.' || p_cat;
  if p_seq is not null then
    if p_seq < 1 or p_seq > 999 then raise exception 'Số thứ tự PR phải từ 1 đến 999'; end if;
    v_base := v_code || '.' || p_cat || '.PR' || lpad(p_seq::text, 2, '0');
    if exists (select 1 from public.purchase_requests where upper(base_no) = upper(v_base)) then
      raise exception 'Số PR % đã có — chọn số khác', v_base;
    end if;
    insert into public.doc_counters (kind, year, seq) values (k, 0, p_seq)
    on conflict (kind, year) do update set seq = greatest(public.doc_counters.seq, p_seq);
    return v_base;
  end if;
  loop
    insert into public.doc_counters (kind, year, seq) values (k, 0, 1)
    on conflict (kind, year) do update set seq = public.doc_counters.seq + 1
    returning seq into n;
    v_base := v_code || '.' || p_cat || '.PR' || lpad(n::text, 2, '0');
    exit when not exists (select 1 from public.purchase_requests where upper(base_no) = upper(v_base));
  end loop;
  return v_base;
end $$;

-- Số thứ tự tự động kế tiếp (để form đặt hàng hiển thị đúng)
create or replace function public.pr_next_seq(p_site_code text, p_category text) returns int
language plpgsql stable security definer set search_path = public, extensions, app
as $$
declare v_site uuid; v_code text; v_cat text; n int;
begin
  perform app.require_role(auth.uid(), array['site', 'procurement', 'manager', 'admin']);
  select id, code into v_site, v_code from public.sites where upper(code) = upper(trim(p_site_code));
  v_cat := app.resolve_work_category(p_category);
  if v_site is null or v_cat is null then return null; end if;
  select coalesce(max(seq), 0) + 1 into n from public.doc_counters where kind = 'PR:' || v_code || '.' || v_cat;
  while exists (select 1 from public.purchase_requests where upper(base_no) = upper(v_code || '.' || v_cat || '.PR' || lpad(n::text, 2, '0'))) loop
    n := n + 1;
  end loop;
  return n;
end $$;

create function app.create_pr(p_user uuid, p_site_code text, p_need_date date, p_items jsonb, p_title text, p_note text, p_delivery_place text,
                              p_source text, p_attachments jsonb default null, p_chat_id bigint default null, p_message_id bigint default null,
                              p_category text default null, p_receiver_name text default null, p_receiver_phone text default null,
                              p_seq int default null) returns jsonb
language plpgsql set search_path = public, extensions, app
as $$
declare v_site uuid; v_site_code text; v_pr uuid; v_base text; v_no text; v_cat text; v_out jsonb; v_files int;
begin
  perform app.require_role(p_user, array['site', 'manager', 'admin']);
  select id, code into v_site, v_site_code from public.sites where upper(code) = upper(trim(p_site_code)) and active;
  if v_site is null then raise exception 'Không tìm thấy dự án / công trường "%"', p_site_code; end if;
  v_cat := app.resolve_work_category(p_category);
  if v_cat is null then
    if coalesce(trim(p_category), '') <> '' then raise exception 'Hạng mục thi công "%" không tồn tại', p_category; end if;
    v_cat := 'K';
  end if;
  if p_need_date is null then raise exception 'Thiếu ngày cần có hàng'; end if;
  if p_need_date < app.today() then raise exception 'Ngày cần có hàng % đã qua', to_char(p_need_date, 'DD/MM/YYYY'); end if;

  v_base := app.next_pr_base(v_site, v_cat, p_seq);
  v_no := v_base || '.R1';
  insert into public.purchase_requests (pr_no, base_no, revision, category, title, site_id, requested_by, need_date, note, delivery_place,
                                        receiver_name, receiver_phone, source, tg_chat_id, tg_message_id)
  values (v_no, v_base, 1, v_cat, coalesce(nullif(left(trim(p_title), 200), ''), v_no), v_site, p_user, p_need_date,
          nullif(trim(p_note), ''), nullif(trim(p_delivery_place), ''), nullif(trim(p_receiver_name), ''), nullif(trim(p_receiver_phone), ''),
          p_source, p_chat_id, p_message_id)
  returning id into v_pr;

  v_out := app.insert_items(p_user, v_pr, p_items, p_source);
  v_files := app.attach(p_user, v_pr, p_attachments);
  perform app.log(v_pr, null, p_user, 'tao_pr', null, p_source);
  return jsonb_build_object('id', v_pr, 'pr_no', v_no, 'title', coalesce(nullif(trim(p_title), ''), v_no), 'site', v_site_code,
                            'need_date', p_need_date, 'status', 'cho_duyet', 'items', v_out, 'images', v_files);
end $$;

create function public.create_pr(p_site_code text, p_category text, p_need_date date, p_items jsonb, p_title text default null,
                                 p_note text default null, p_delivery_place text default null, p_attachments jsonb default null,
                                 p_receiver_name text default null, p_receiver_phone text default null, p_seq int default null) returns jsonb
language plpgsql security definer set search_path = public, extensions, app
as $$
begin
  if app.resolve_work_category(p_category) is null then raise exception 'Chọn hạng mục thi công cho PR'; end if;
  if coalesce(trim(p_delivery_place), '') = '' then raise exception 'Nhập nơi nhận hàng'; end if;
  if coalesce(trim(p_receiver_name), '') = '' or coalesce(trim(p_receiver_phone), '') = '' then raise exception 'Nhập tên và số điện thoại người nhận hàng'; end if;
  return app.create_pr(auth.uid(), p_site_code, p_need_date, p_items, p_title, p_note, p_delivery_place, 'html', p_attachments, null, null,
                       p_category, p_receiver_name, p_receiver_phone, p_seq);
end $$;

revoke all on function public.create_pr(text, text, date, jsonb, text, text, text, jsonb, text, text, int), public.pr_next_seq(text, text) from public, anon;
grant execute on function public.create_pr(text, text, date, jsonb, text, text, text, jsonb, text, text, int), public.pr_next_seq(text, text) to authenticated;
