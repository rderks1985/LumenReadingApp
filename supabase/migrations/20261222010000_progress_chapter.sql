-- The reader saves the current chapter name with your place (shown on library cards).
alter table public.reading_progress add column if not exists chapter text;
