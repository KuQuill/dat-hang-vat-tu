-- 011: Ghi nhận PR được duyệt qua kênh nào (web / bot Meko AI duyệt thay người duyệt)
alter table public.purchase_requests add column if not exists approved_via text
  check (approved_via is null or approved_via in ('web', 'bot'));
comment on column public.purchase_requests.approved_via is
  'Kênh duyệt / từ chối: web = người duyệt bấm trên web; bot = bot Meko AI duyệt thay khi người duyệt gõ Approve trong nhóm';

-- Thêm tham số p_via (mặc định web). Bot gọi app.approve_pr(<id người duyệt>, <số PR>, true, null, 'bot') từ phía máy chủ.
drop function if exists app.approve_pr(uuid, text, boolean, text);
create or replace function app.approve_pr(p_user uuid, p_pr text, p_ok boolean, p_reason text, p_via text default 'web') returns jsonb
language plpgsql set search_path = public, extensions, app
as $$
declare v_pr uuid; v_st text; v_new text; v_via text := coalesce(nullif(trim(p_via), ''), 'web');
begin
  perform app.require_role(p_user, array['manager', 'admin']);
  if v_via not in ('web', 'bot') then raise exception 'Kênh duyệt không hợp lệ: %', v_via; end if;
  v_pr := app.find_pr(p_pr);
  select status into v_st from public.purchase_requests where id = v_pr for update;
  if v_st <> 'cho_duyet' then raise exception 'Phiếu không ở trạng thái chờ duyệt'; end if;
  if not p_ok and coalesce(trim(p_reason), '') = '' then raise exception 'Cần ghi lý do từ chối'; end if;
  v_new := case when p_ok then 'da_duyet' else 'tu_choi' end;
  update public.purchase_requests
     set status = v_new, approved_by = p_user, approved_at = now(), approved_via = v_via,
         reject_reason = case when p_ok then null else trim(p_reason) end
   where id = v_pr;
  if p_ok then perform app.plan_deliveries(v_pr); end if;
  perform app.log(v_pr, null, p_user, 'status', v_st, v_new);
  if v_via = 'bot' then perform app.log(v_pr, null, p_user, 'approved_via', null, 'bot'); end if;
  return (select jsonb_build_object('pr_no', r.pr_no, 'title', r.title, 'status', r.status, 'reject_reason', r.reject_reason,
                                    'approved_by', (select full_name from public.profiles where id = p_user), 'approved_via', r.approved_via,
                                    'requester_tg', p.telegram_id, 'tg_chat_id', r.tg_chat_id, 'tg_message_id', r.tg_message_id)
          from public.purchase_requests r left join public.profiles p on p.id = r.requested_by where r.id = v_pr);
end $$;
revoke all on function app.approve_pr(uuid, text, boolean, text, text) from public, anon, authenticated;

-- Duyệt trên web luôn ghi kênh 'web' (người dùng không tự khai là bot được)
create or replace function public.approve_pr(p_pr text, p_ok boolean, p_reason text default null) returns jsonb
language sql security definer set search_path = public, extensions, app as $$ select app.approve_pr(auth.uid(), p_pr, p_ok, p_reason, 'web') $$;
grant execute on function public.approve_pr(text, boolean, text) to authenticated;
