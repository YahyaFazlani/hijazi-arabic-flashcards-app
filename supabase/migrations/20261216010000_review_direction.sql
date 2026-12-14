-- Each word is practised in two directions, each with its own FSRS schedule: ar_en shows the Arabic
-- and asks for the English meaning, en_ar the reverse. Every review records which one it was.
-- Existing reviews (and older app builds that don't send it) are Arabic → English.
alter table public.reviews
  add column direction text not null default 'ar_en' check (direction in ('ar_en', 'en_ar'));
