-- Optional extras on a word. The cue (mnemonic, shared root, association) shows under the answer.
-- The picture shows with the question; the card holds only its file name, so word sync stays light.
alter table public.cards
  add column memory_cue text not null default '',
  add column image_file text not null default '';

-- Pictures live at <user id>/<image_file>. Private: read through a signed link.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('card-images', 'card-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

-- Each user reaches only their own folder. No update policy: a file never changes, a new picture is a new file.
create policy "read own card images" on storage.objects for select to authenticated
  using (bucket_id = 'card-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "add own card images" on storage.objects for insert to authenticated
  with check (bucket_id = 'card-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "delete own card images" on storage.objects for delete to authenticated
  using (bucket_id = 'card-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
