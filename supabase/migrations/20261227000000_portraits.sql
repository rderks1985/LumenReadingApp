-- AI character portraits, saved per book for later reference.
create table if not exists public.portraits (
  id           uuid primary key default gen_random_uuid(),
  owner        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id      uuid references public.books(id) on delete cascade,
  name         text not null,              -- name as the book uses it
  query        text,                       -- what the reader asked for
  summary      text,
  appearance   text,
  assumed      text,
  evidence     jsonb not null default '[]'::jsonb,   -- [{ trait, quote }]
  scope        text not null default 'book' check (scope in ('book','cutoff')),
  cutoff_label text,
  image_path   text not null,              -- in the private "portraits" bucket
  model        text,
  created_at   timestamptz not null default now()
);
create index if not exists portraits_book on public.portraits (owner, book_id, created_at desc);

alter table public.portraits enable row level security;
drop policy if exists owner_all on public.portraits;
create policy owner_all on public.portraits for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

insert into storage.buckets (id, name, public)
values ('portraits', 'portraits', false)
on conflict (id) do nothing;

drop policy if exists "portraits owner rw" on storage.objects;
create policy "portraits owner rw" on storage.objects for all to authenticated
  using (bucket_id = 'portraits' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'portraits' and (storage.foldername(name))[1] = auth.uid()::text);
