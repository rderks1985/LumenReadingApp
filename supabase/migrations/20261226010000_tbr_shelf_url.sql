-- Link from a to-read list back to the shelf on Goodreads.
alter table public.tbr_items add column if not exists shelf_url text;
