-- 016: Xoá công nhân (nhập nhầm, trùng, thử nghiệm). Chỉ Quản lý / Quản trị.
-- Công nhân nghỉ việc thì đổi Trạng thái → Đã nghỉ (Resigned), không xoá.
-- Xoá cả dữ liệu riêng (CCCD, tài khoản) và trả về đường dẫn ảnh để web xoá file trong kho worker-files.
-- Nhật ký hoạt động (trigger zz_audit) vẫn ghi lại bản ghi đã xoá.

drop policy if exists worker_files_xoa on storage.objects;
create policy worker_files_xoa on storage.objects for delete to authenticated
  using (bucket_id = 'worker-files' and coalesce(public.my_role() = any (array['manager', 'admin']), false));

create or replace function public.delete_worker(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, extensions, app
as $$
declare w public.workers; p public.worker_private; v_paths text[];
begin
  perform app.require_role(auth.uid(), array['manager', 'admin']);
  select * into w from public.workers where id = p_id for update;
  if not found then raise exception 'Không tìm thấy công nhân'; end if;
  select * into p from public.worker_private where worker_id = p_id;
  v_paths := array_remove(array[w.face_path, p.id_photo_path, p.qr_path, p.pending ->> 'qr_path', p.pending ->> 'id_photo_path'], null);
  delete from public.workers where id = p_id;
  return jsonb_build_object('code', w.code, 'full_name', w.full_name,
                            'paths', coalesce((select jsonb_agg(distinct x) from unnest(v_paths) x where x like 'faces/%' or x like 'private/%'), '[]'::jsonb));
end $$;

revoke all on function public.delete_worker(uuid) from public, anon;
grant execute on function public.delete_worker(uuid) to authenticated;
