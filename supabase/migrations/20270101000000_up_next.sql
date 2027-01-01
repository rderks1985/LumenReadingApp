-- "Up next": books you plan to read next. null = not in the list; the number
-- sets the order (lower comes first).
alter table public.books add column if not exists up_next double precision;
