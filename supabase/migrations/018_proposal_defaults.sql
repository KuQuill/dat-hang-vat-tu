-- 018: Nhập NCC / ngày về / PO một lần cho cả đề xuất mua
--  * create_proposal nhận p_defaults {supplier, eta, po_no, unit_price?}: áp cho mọi dòng và truyền xuống các đợt của PR.
--  * Khi không có p_defaults, dòng đề xuất lấy sẵn ngày về sớm nhất / NCC / PO đã nhập ở các đợt PR (không phải gõ lại).
--  * update_proposal_all: áp NCC / ngày về / PO cho tất cả dòng của một đề xuất trong 1 lần gọi.

drop function if exists public.create_proposal(text, text, uuid[], jsonb);
drop function if exists app.create_proposal(uuid, text, text, uuid[], jsonb);

create or replace function app.create_proposal(p_user uuid, p_title text, p_note text, p_batches uuid[], p_manual jsonb, p_defaults jsonb default '{}'::jsonb)
returns jsonb language plpgsql set search_path = public, extensions, app
as $$
declare v_id uuid; v_no text; v_line int := 0; v_lid uuid; r record; m jsonb; v_mid uuid; v_unit text; v_qty numeric; v_bad int;
        d jsonb := coalesce(p_defaults, '{}'::jsonb); v_fields jsonb;
begin
  perform app.require_role(p_user, array['procurement', 'admin']);
  if coalesce(trim(p_title), '') = '' then raise exception 'Nhập tiêu đề đề xuất'; end if;
  if cardinality(coalesce(p_batches, '{}')) = 0 and (p_manual is null or jsonb_array_length(p_manual) = 0) then
    raise exception 'Chưa chọn vật tư nào';
  end if;
  select count(*) into v_bad from unnest(coalesce(p_batches, '{}')) b(id)
   where not exists (select 1 from public.pr_deliveries x join public.pr_items i on i.id = x.item_id
                     join public.purchase_requests pr on pr.id = i.pr_id
                     where x.id = b.id and x.source = 'mua' and x.status in ('cho_xu_ly', 'da_dat', 'dang_giao')
                       and pr.status in ('da_duyet', 'da_dat', 'dang_giao', 'co_van_de'))
      or exists (select 1 from public.proposal_line_batches l where l.delivery_id = b.id);
  if v_bad > 0 then raise exception '% đợt không hợp lệ hoặc đã nằm trong đề xuất khác — bấm Update rồi thử lại', v_bad; end if;

  v_no := app.next_doc_no('DX');
  insert into public.purchase_proposals (pp_no, title, note, created_by)
  values (v_no, trim(p_title), nullif(trim(p_note), ''), p_user) returning id into v_id;

  for r in select i.material_id, i.unit, sum(x.qty) as qty, min(pr.need_date) as need, array_agg(x.id) as ids,
                  min(x.eta) as eta,
                  case when count(distinct x.supplier) = 1 then min(x.supplier) end as supplier,
                  case when count(distinct x.po_no) = 1 then min(x.po_no) end as po_no
           from public.pr_deliveries x join public.pr_items i on i.id = x.item_id join public.purchase_requests pr on pr.id = i.pr_id
           where x.id = any (p_batches)
           group by i.material_id, i.unit order by min(pr.need_date) nulls last loop
    v_line := v_line + 1;
    insert into public.proposal_lines (proposal_id, line_no, material_id, qty, unit, need_date, supplier, eta, po_no)
    values (v_id, v_line, r.material_id, r.qty, r.unit, r.need, r.supplier, r.eta, r.po_no) returning id into v_lid;
    insert into public.proposal_line_batches (delivery_id, line_id) select y, v_lid from unnest(r.ids) y;
  end loop;

  for m in select value from jsonb_array_elements(coalesce(p_manual, '[]'::jsonb)) loop
    v_mid := null;
    if nullif(m ->> 'material_id', '') is not null then v_mid := (m ->> 'material_id')::uuid;
    else select id into v_mid from public.materials where upper(code) = upper(trim(m ->> 'code')); end if;
    select unit into v_unit from public.materials where id = v_mid;
    if v_unit is null then raise exception 'Vật tư "%" không tồn tại', coalesce(m ->> 'code', m ->> 'material_id'); end if;
    v_qty := (m ->> 'qty')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Số lượng mua phải lớn hơn 0'; end if;
    v_line := v_line + 1;
    insert into public.proposal_lines (proposal_id, line_no, material_id, qty, unit, need_date, note)
    values (v_id, v_line, v_mid, v_qty, v_unit, nullif(m ->> 'need_date', '')::date, coalesce(nullif(trim(m ->> 'note'), ''), 'Mua bổ sung kho tổng'));
  end loop;

  -- Giá trị chung nhập một lần (chỉ các ô có giá trị) → mọi dòng + các đợt PR liên kết
  v_fields := (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(d) e(k, v)
               where k in ('supplier', 'eta', 'po_no', 'unit_price') and coalesce(v #>> '{}', '') <> '');
  for r in select id from public.proposal_lines where proposal_id = v_id loop
    -- luôn chạy để đẩy ngày về / NCC đã lấy sẵn xuống các đợt
    perform app.update_proposal_line(p_user, r.id, v_fields);
  end loop;

  return jsonb_build_object('id', v_id, 'pp_no', v_no, 'lines', v_line);
end $$;
revoke all on function app.create_proposal(uuid, text, text, uuid[], jsonb, jsonb) from public, anon, authenticated;

create or replace function public.create_proposal(p_title text, p_note text, p_batches uuid[], p_manual jsonb default '[]'::jsonb, p_defaults jsonb default '{}'::jsonb)
returns jsonb language sql security definer set search_path = public, extensions, app
as $$ select app.create_proposal(auth.uid(), p_title, p_note, p_batches, p_manual, p_defaults) $$;
grant execute on function public.create_proposal(text, text, uuid[], jsonb, jsonb) to authenticated;

create or replace function app.update_proposal_all(p_user uuid, p_pp text, p_fields jsonb)
returns int language plpgsql set search_path = public, extensions, app
as $$
declare p record; r record; n int := 0;
  f jsonb := (select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from jsonb_each(coalesce(p_fields, '{}'::jsonb)) e(k, v)
              where k in ('supplier', 'eta', 'po_no', 'unit_price') and coalesce(v #>> '{}', '') <> '');
begin
  perform app.require_role(p_user, array['procurement', 'admin']);
  if f = '{}'::jsonb then raise exception 'Chưa nhập giá trị nào để áp dụng'; end if;
  select * into p from public.purchase_proposals where pp_no = upper(trim(p_pp));
  if not found then raise exception 'Không tìm thấy đề xuất %', p_pp; end if;
  for r in select id from public.proposal_lines where proposal_id = p.id order by line_no loop
    perform app.update_proposal_line(p_user, r.id, f); n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function app.update_proposal_all(uuid, text, jsonb) from public, anon, authenticated;

create or replace function public.update_proposal_all(p_pp text, p_fields jsonb)
returns int language sql security definer set search_path = public, extensions, app
as $$ select app.update_proposal_all(auth.uid(), p_pp, p_fields) $$;
grant execute on function public.update_proposal_all(text, jsonb) to authenticated;
