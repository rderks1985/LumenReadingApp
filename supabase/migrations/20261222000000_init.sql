-- Lumen — initial schema (single user, prefix-answering MVP).
-- Every table is owner-scoped with row-level security so the anon key is safe
-- in the client. Edge Functions use the service role.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- books
create table if not exists public.books (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title           text not null,
  author          text,
  cover           text,                  -- data URL thumbnail
  epub_path       text,                  -- path inside the private "epubs" bucket
  file_hash       text,                  -- sha-256 of the file, for duplicate detection
  status          text not null default 'ready' check (status in ('uploading','processing','ready','failed')),
  total_locations integer,
  total_chars     integer,
  chapters        jsonb,                 -- [{title, href, spine_index}]
  added_at        timestamptz not null default now()
);
create unique index if not exists books_owner_hash on public.books(owner, file_hash);

-- Plain text per spine section, extracted once on import.
-- The answer function reads this up to the cutoff (prefix MVP).
create table if not exists public.book_text (
  book_id     uuid not null references public.books(id) on delete cascade,
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  spine_index integer not null,
  href        text,
  title       text,
  text        text not null,
  start_pos   integer not null,          -- character offset of this section in the whole book
  primary key (book_id, spine_index)
);

-- ---------------------------------------------------------------- reading
create table if not exists public.reading_progress (
  book_id    uuid primary key references public.books(id) on delete cascade,
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  location   text,                       -- CFI
  percent    numeric,
  updated_at timestamptz not null default now()
);

create table if not exists public.bookmarks (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id    uuid not null references public.books(id) on delete cascade,
  location   text not null,
  note       text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- AI
create table if not exists public.ai_threads (
  id              uuid primary key default gen_random_uuid(),
  owner           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id         uuid not null references public.books(id) on delete cascade,
  cutoff_location text,
  created_at      timestamptz not null default now()
);

create table if not exists public.ai_messages (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  thread_id  uuid not null references public.ai_threads(id) on delete cascade,
  role       text not null check (role in ('user','assistant')),
  text       text not null,
  citations  jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- stats
create table if not exists public.finished_books (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id     uuid references public.books(id) on delete set null,
  title       text not null,              -- kept so history survives deleting the EPUB
  author      text,
  finished_on date not null default current_date,
  is_reread   boolean not null default false,
  rating      numeric(3,2) check (rating is null or (rating between 0.25 and 5 and mod(rating * 100, 25) = 0)),
  source      text not null default 'epub' -- 'epub' | 'manual'
);

create table if not exists public.reading_sessions (
  id             uuid primary key default gen_random_uuid(),
  owner          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id        uuid references public.books(id) on delete set null,
  started_at     timestamptz not null default now(),
  ended_at       timestamptz,
  locations_read integer not null default 0,
  chars_read     integer not null default 0
);

create table if not exists public.goals (
  owner  uuid not null default auth.uid() references auth.users(id) on delete cascade,
  period text not null check (period in ('month','year')),
  metric text not null check (metric in ('books','pages')),
  target integer not null check (target > 0),
  primary key (owner, period, metric)
);

create table if not exists public.vocab (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  word        text not null,
  translation text,
  lang_from   text not null default 'en',
  lang_to     text not null default 'nl',
  book_id     uuid references public.books(id) on delete set null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- RLS
do $$
declare t text;
begin
  foreach t in array array['books','book_text','reading_progress','bookmarks','ai_threads',
                           'ai_messages','finished_books','reading_sessions','goals','vocab']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated
                    using (owner = auth.uid()) with check (owner = auth.uid())', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- Storage
insert into storage.buckets (id, name, public)
values ('epubs', 'epubs', false)
on conflict (id) do nothing;

-- Files live under "<user id>/<file>" so the owner check is a path check.
drop policy if exists "epubs owner rw" on storage.objects;
create policy "epubs owner rw" on storage.objects for all to authenticated
  using (bucket_id = 'epubs' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'epubs' and (storage.foldername(name))[1] = auth.uid()::text);
