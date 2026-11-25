-- =====================================================================
-- 0011 Storage buckets and policies.
-- All buckets are PRIVATE except 'branding' (church logo).
-- File-type and size limits are enforced by the bucket itself.
-- Files are served to members via short-lived signed URLs.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('donation-media',     'donation-media',     false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','application/pdf']),
  ('public-submissions', 'public-submissions', false,  5242880, array['image/jpeg','image/png','image/webp']),
  ('financial-receipts', 'financial-receipts', false, 10485760, array['image/jpeg','image/png','image/webp','application/pdf']),
  ('documents',          'documents',          false, 26214400, array['application/pdf','image/jpeg','image/png','image/webp',
      'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint','application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain','text/csv']),
  ('meeting-files',      'meeting-files',      false, 26214400, array['application/pdf','image/jpeg','image/png','image/webp',
      'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document','text/plain']),
  ('outreach-media',     'outreach-media',     false, 10485760, array['image/jpeg','image/png','image/webp','image/heic','application/pdf']),
  ('wallpapers',         'wallpapers',         false, 12582912, array['image/jpeg','image/png','image/webp']),
  ('reports',            'reports',            false, 26214400, array['application/pdf']),
  ('branding',           'branding',           true,   2097152, array['image/jpeg','image/png','image/webp','image/svg+xml'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- donation-media: members upload & read; leadership can delete.
create policy "donation-media read" on storage.objects for select to authenticated
  using (bucket_id = 'donation-media' and public.is_member());
create policy "donation-media insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'donation-media' and public.is_member());
create policy "donation-media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'donation-media' and public.is_leader());

-- public-submissions: anonymous donors may only UPLOAD (never list/read),
-- only into the folder named by their one-time upload token.
-- RLS on donations hides rows from anon, so the token check runs as definer.
create or replace function public.is_open_upload_token(p_folder text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.donations d
                 where d.public_upload_token::text = p_folder
                   and d.status = 'pending' and d.created_at > now() - interval '2 hours')
$$;
create policy "public-submissions anon insert" on storage.objects for insert to anon
  with check (bucket_id = 'public-submissions'
              and public.is_open_upload_token((storage.foldername(name))[1]));
create policy "public-submissions staff read" on storage.objects for select to authenticated
  using (bucket_id = 'public-submissions' and (public.is_leader() or public.is_finance()));
create policy "public-submissions staff delete" on storage.objects for delete to authenticated
  using (bucket_id = 'public-submissions' and public.is_leader());

-- financial-receipts: Treasurer writes; finance oversight reads. No delete.
create policy "receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'financial-receipts' and public.can_view_finance_detail());
create policy "receipts insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'financial-receipts' and public.is_finance());

-- documents: read follows the documents table row visibility.
create policy "documents read" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and exists (
    select 1 from public.documents d where d.storage_path = name));   -- RLS of documents applies
create policy "documents insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.is_member());
create policy "documents delete" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and public.is_leader());

create policy "meeting-files read" on storage.objects for select to authenticated
  using (bucket_id = 'meeting-files' and public.is_member());
create policy "meeting-files insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'meeting-files' and public.is_leader());
create policy "meeting-files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'meeting-files' and public.is_leader());

create policy "outreach-media read" on storage.objects for select to authenticated
  using (bucket_id = 'outreach-media' and public.is_member());
create policy "outreach-media insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'outreach-media' and public.is_member());
create policy "outreach-media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'outreach-media' and public.is_leader());

create policy "wallpapers read" on storage.objects for select to authenticated
  using (bucket_id = 'wallpapers' and public.is_member());
create policy "wallpapers insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'wallpapers' and public.is_admin());
create policy "wallpapers update" on storage.objects for update to authenticated
  using (bucket_id = 'wallpapers' and public.is_admin());
create policy "wallpapers delete" on storage.objects for delete to authenticated
  using (bucket_id = 'wallpapers' and public.is_admin());

create policy "reports read" on storage.objects for select to authenticated
  using (bucket_id = 'reports' and exists (select 1 from public.report_archives r where r.pdf_path = name));
create policy "reports insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'reports' and (public.is_leader() or public.is_finance()));

create policy "branding read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'branding');
create policy "branding write" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.is_admin());
create policy "branding update" on storage.objects for update to authenticated
  using (bucket_id = 'branding' and public.is_admin());
create policy "branding delete" on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and public.is_admin());
