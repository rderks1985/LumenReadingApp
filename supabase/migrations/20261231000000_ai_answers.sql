-- Saved AI answers, so they can be read back later (one row per answer).
-- Replaces the unused ai_threads / ai_messages history (left in place).
create table if not exists public.ai_answers (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id    uuid not null references public.books(id) on delete cascade,
  title      text not null,
  mode       text,
  question   text,
  selection  text,
  status     text not null default 'answer',
  answer     text not null,
  citations  jsonb,
  cutoff     jsonb,              -- { spine_index, offset, cfi, label, chapter_start }
  created_at timestamptz not null default now()
);
create index if not exists ai_answers_book on public.ai_answers(owner, book_id, created_at desc);

alter table public.ai_answers enable row level security;
drop policy if exists owner_all on public.ai_answers;
create policy owner_all on public.ai_answers for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());
