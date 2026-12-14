-- Deletes have to reach the other side of sync. Sync pulls rows changed since a cursor, so a hard
-- delete would be invisible. Every delete (including FK cascades) leaves a tombstone here that clients
-- pull with the same cursor pattern. Hard deletes keep the unique constraints simple, so a deleted
-- word can be added again later.

create table public.deletions (
  -- No FK to auth.users: deleting a user cascades deletes whose tombstones would point at that user.
  user_id uuid not null default auth.uid(),
  table_name text not null check (table_name in ('decks', 'cards', 'reviews')),
  row_id uuid not null,
  deleted_at timestamptz not null default now(),
  primary key (table_name, row_id)
);

create index deletions_user_deleted_idx on public.deletions (user_id, deleted_at);

-- security definer: clients can't write tombstones themselves, only the trigger can.
create function public.record_deletion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.deletions (user_id, table_name, row_id)
  values (old.user_id, tg_table_name, old.id)
  on conflict (table_name, row_id) do update set deleted_at = now();
  return old;
end;
$$;

revoke execute on function public.record_deletion() from public, anon, authenticated;

create trigger decks_record_deletion after delete on public.decks
  for each row execute function public.record_deletion();
create trigger cards_record_deletion after delete on public.cards
  for each row execute function public.record_deletion();
create trigger reviews_record_deletion after delete on public.reviews
  for each row execute function public.record_deletion();

alter table public.deletions enable row level security;

create policy "read own deletions" on public.deletions for select to authenticated
  using ((select auth.uid()) = user_id);

revoke all on public.deletions from anon, authenticated;
grant select on public.deletions to authenticated;
grant all on public.deletions to service_role;

-- Reviews stay append-only except for undo of a mis-swipe: the owner may delete their own review.
create policy "delete own reviews" on public.reviews for delete to authenticated
  using ((select auth.uid()) = user_id);
grant delete on public.reviews to authenticated;
