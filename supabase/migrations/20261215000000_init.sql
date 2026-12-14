-- Kilma schema. Reviews are append-only and are the source of truth;
-- FSRS state is derived from them in app and MCP code (packages/core), never stored here.

create table public.decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  deck_id uuid not null references public.decks (id) on delete cascade,
  arabic text not null check (length(trim(arabic)) > 0),
  arabic_key text not null,
  translit text not null default '',
  english text not null check (length(trim(english)) > 0),
  example_ar text not null default '',
  example_en text not null default '',
  accepted_answers text[] not null default '{}',
  source text not null default 'app' check (source in ('app', 'chatgpt')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, arabic_key)
);

create table public.reviews (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  card_id uuid not null references public.cards (id) on delete cascade,
  grade text not null check (grade in ('forgot', 'got_it')),
  reviewed_at timestamptz not null,
  source text not null default 'app' check (source in ('app', 'chatgpt')),
  synced_at timestamptz not null default now()
);

create index cards_user_updated_idx on public.cards (user_id, updated_at);
create index decks_user_updated_idx on public.decks (user_id, updated_at);
create index reviews_user_synced_idx on public.reviews (user_id, synced_at);
create index reviews_card_idx on public.reviews (card_id, reviewed_at);

-- Server clock decides sync cursors, so a phone with a wrong clock can't hide rows from pulls.
create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function public.touch_synced_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.synced_at := now();
  return new;
end;
$$;

create trigger decks_touch before insert or update on public.decks
  for each row execute function public.touch_updated_at();
create trigger cards_touch before insert or update on public.cards
  for each row execute function public.touch_updated_at();
create trigger reviews_touch before insert on public.reviews
  for each row execute function public.touch_synced_at();

alter table public.decks enable row level security;
alter table public.cards enable row level security;
alter table public.reviews enable row level security;

create policy "own decks" on public.decks for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own cards" on public.cards for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- Reviews are append-only: read and insert, never update or delete.
create policy "read own reviews" on public.reviews for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "insert own reviews" on public.reviews for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- Explicit Data API grants (don't rely on auto-exposure). Anonymous users get nothing.
revoke all on public.decks, public.cards, public.reviews from anon, authenticated;
grant select, insert, update, delete on public.decks, public.cards to authenticated;
grant select, insert on public.reviews to authenticated;
grant all on public.decks, public.cards, public.reviews to service_role;
