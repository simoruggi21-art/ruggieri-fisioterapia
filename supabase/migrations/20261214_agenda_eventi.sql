-- Impegni degli altri calendari (Fisioroute, FIJLKAM, sport…) mostrati nell'agenda dello studio.
-- Solo l'amministratore li legge e li scrive. Non chiudono orari e non toccano gli appuntamenti.
-- Senza questa tabella l'agenda funziona: i livelli degli altri calendari restano vuoti.
create table if not exists public.agenda_events (
  id text primary key,
  calendar text not null check (calendar in ('fisioroute','fijlkam','sport','cooperativa','personale')),
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists agenda_events_starts_idx on public.agenda_events (starts_at);
alter table public.agenda_events enable row level security;
drop policy if exists agenda_events_admin on public.agenda_events;
create policy agenda_events_admin on public.agenda_events for all to authenticated
  using (public."current_role"() = 'admin') with check (public."current_role"() = 'admin');
revoke all on public.agenda_events from anon;
