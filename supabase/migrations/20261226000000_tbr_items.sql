-- To-read lists imported from Goodreads shelf pages.
create table if not exists public.tbr_items (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  list       text not null,                 -- e.g. "to-read-2027"
  gr_id      text not null,                 -- Goodreads book id, used to merge re-imports
  position   integer not null default 0,
  title      text not null,
  series     text,
  author     text,
  pages      integer check (pages is null or pages >= 0),
  cover      text,                          -- small data URL or image URL
  done_on    date,                          -- crossed off by hand (finishing in Lumen also crosses off)
  added_at   timestamptz not null default now()
);
create unique index if not exists tbr_items_owner_list_gr on public.tbr_items (owner, list, gr_id);

alter table public.tbr_items enable row level security;
drop policy if exists owner_all on public.tbr_items;
create policy owner_all on public.tbr_items for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
