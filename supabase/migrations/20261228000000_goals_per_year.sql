-- Goals per year: year 0 is the default for any year; a row with a real
-- year (e.g. 2027) overrides it for that year, so next year's targets can be
-- set ahead of time without changing this year's.
alter table public.goals add column if not exists year integer not null default 0;
alter table public.goals drop constraint if exists goals_pkey;
alter table public.goals add primary key (owner, period, metric, year);
