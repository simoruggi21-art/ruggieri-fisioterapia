-- 1) Prenotare sopra un'ora chiusa dal calendario non deve lasciare chiusure permanenti:
--    i pezzi avanzati restano «del calendario» e l'ora non viene segnata come riaperta a mano.
create or replace function public.calendar_uid(a timestamptz, b timestamptz) returns text
language sql immutable set search_path to 'public' as $f$
  select 'cal:' || to_char(a at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      || '_' || to_char(b at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
$f$;

create or replace function public.calendar_remember_reopened() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  if old.closure_uid is not null and auth.uid() is not null and coalesce(current_setting('app.booking', true), '') <> '1' then
    insert into public.calendar_skips(closure_uid) values (old.closure_uid) on conflict do nothing;
  end if;
  return old;
end $f$;

create or replace function public.book_over_closed(p_patient uuid, p_start timestamptz, p_end timestamptz, p_price numeric default null)
returns uuid language plpgsql security definer set search_path to 'public' as $f$
declare
  r text;
  c record;
  new_id uuid;
begin
  select role into r from public.profiles where id = auth.uid();
  if coalesce(r, '') not in ('admin', 'technician') then
    raise exception 'Non autorizzato';
  end if;
  if p_end <= p_start then
    raise exception 'Intervallo non valido';
  end if;
  -- appuntamenti veri (e chiusure con prezzo o note) non si toccano
  if exists (
    select 1 from public.appointments a
    where tstzrange(a.slot_start, a.slot_end) && tstzrange(p_start, p_end)
      and (a.status in ('richiesto', 'confermato') or (a.status = 'chiuso' and (a.price is not null or exists (select 1 from public.appointment_notes n where n.appointment_id = a.id))))
  ) then
    raise exception 'Orario già occupato' using errcode = '23P01';
  end if;
  perform set_config('app.booking', '1', true);
  for c in
    select * from public.appointments a
    where a.status = 'chiuso' and tstzrange(a.slot_start, a.slot_end) && tstzrange(p_start, p_end)
    order by a.slot_start
  loop
    delete from public.appointments where id = c.id;
    if c.slot_start < p_start then
      insert into public.appointments(patient_id, slot_start, slot_end, status, closure_uid)
        values (null, c.slot_start, p_start, 'chiuso', case when c.closure_uid is not null then public.calendar_uid(c.slot_start, p_start) end);
    end if;
    if c.slot_end > p_end then
      insert into public.appointments(patient_id, slot_start, slot_end, status, closure_uid)
        values (null, p_end, c.slot_end, 'chiuso', case when c.closure_uid is not null then public.calendar_uid(p_end, c.slot_end) end);
    end if;
  end loop;
  perform set_config('app.booking', '', true);
  insert into public.appointments(patient_id, slot_start, slot_end, status, price)
  values (p_patient, p_start, p_end, 'confermato', p_price)
  returning id into new_id;
  return new_id;
end $f$;

-- 2) Indirizzo iCal delle sedute: chi lo conosce legge orari, nome e iniziale del cognome.
--    La chiave è casuale, la vede solo il titolare e si può cambiare.
create table if not exists public.calendar_export (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);
alter table public.calendar_export enable row level security;
revoke all on public.calendar_export from anon;
drop policy if exists calendar_export_admin on public.calendar_export;
create policy calendar_export_admin on public.calendar_export for all to authenticated
  using (public.current_role() = 'admin') with check (public.current_role() = 'admin');
