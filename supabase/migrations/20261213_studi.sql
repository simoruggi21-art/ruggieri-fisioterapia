-- Separazione dei dati tra studi. Le regole di accesso esistenti restano; ad esse si aggiunge
-- una regola "restrittiva" per tabella: si vede e si tocca solo ciò che è del proprio studio.
create extension if not exists btree_gist;

create table public.studios (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);
insert into public.studios(id, name) values ('00000000-0000-0000-0000-000000000001', 'Ruggieri Fisio');
alter table public.studios enable row level security;

do $$ declare t text;
begin
  foreach t in array array['profiles','appointments','blocked_periods','contact_requests','monthly_revenue','calendar_feeds','calendar_skips','calendar_export','services','site_content','blog_posts'] loop
    execute format('alter table public.%I add column studio_id uuid not null default %L references public.studios(id)', t, '00000000-0000-0000-0000-000000000001');
  end loop;
end $$;

create or replace function public.current_studio() returns uuid
language sql stable security definer set search_path to 'public' as $f$
  select studio_id from public.profiles where id = auth.uid();
$f$;

-- i nuovi record prendono lo studio di chi scrive
do $$ declare t text;
begin
  foreach t in array array['profiles','appointments','blocked_periods','contact_requests','monthly_revenue','calendar_feeds','calendar_skips','calendar_export','services','site_content','blog_posts'] loop
    execute format('alter table public.%I alter column studio_id set default coalesce(public.current_studio(), %L::uuid)', t, '00000000-0000-0000-0000-000000000001');
  end loop;
end $$;

create policy studios_own on public.studios for select to authenticated using (id = public.current_studio());

create or replace function public.same_studio(patient uuid) returns boolean
language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from public.profiles p where p.id = patient and p.studio_id = public.current_studio());
$f$;

-- L'appuntamento di un paziente appartiene sempre allo studio del paziente.
create or replace function public.appointments_set_studio() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  if new.patient_id is not null then
    select studio_id into new.studio_id from public.profiles where id = new.patient_id;
  end if;
  return new;
end $f$;
create trigger appointments_studio before insert or update of patient_id on public.appointments
  for each row execute function public.appointments_set_studio();

alter table public.appointments drop constraint appointments_no_overlap;
alter table public.appointments add constraint appointments_no_overlap
  exclude using gist (studio_id with =, tstzrange(slot_start, slot_end) with &&)
  where (status in ('richiesto','previsto','confermato','chiuso'));

drop index public.appointments_active_slot_idx;
create unique index appointments_active_slot_idx on public.appointments (studio_id, slot_start)
  where status in ('richiesto','previsto','confermato','chiuso');

alter table public.calendar_skips drop constraint calendar_skips_pkey;
alter table public.calendar_skips add primary key (studio_id, closure_uid);
create or replace function public.calendar_remember_reopened() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  if old.closure_uid is not null and auth.uid() is not null and coalesce(current_setting('app.booking', true), '') <> '1' then
    insert into public.calendar_skips(studio_id, closure_uid) values (old.studio_id, old.closure_uid) on conflict do nothing;
  end if;
  return old;
end $f$;

alter table public.monthly_revenue drop constraint monthly_revenue_pkey;
alter table public.monthly_revenue add primary key (studio_id, month);

create policy profiles_studio on public.profiles as restrictive for all to authenticated
  using (id = auth.uid() or studio_id = public.current_studio())
  with check (id = auth.uid() or studio_id = public.current_studio());

do $$ declare t text;
begin
  foreach t in array array['messages','patient_checkins','patient_exercises','patient_private_notes','patient_protocol','patient_prevention','patient_rates','exercise_effort','prevention_progressions','recurring_requests','session_feedback','progression_dismissed'] loop
    execute format('create policy %I on public.%I as restrictive for all to public using (public.same_studio(patient_id)) with check (public.same_studio(patient_id))', t || '_studio', t);
  end loop;
  foreach t in array array['appointments','blocked_periods','monthly_revenue','calendar_feeds','calendar_export'] loop
    execute format('create policy %I on public.%I as restrictive for all to public using (studio_id = public.current_studio()) with check (studio_id = public.current_studio())', t || '_studio', t);
  end loop;
  -- contenuti del sito: lettura libera, scrittura solo del proprio studio
  foreach t in array array['services','site_content','blog_posts'] loop
    execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (studio_id = public.current_studio())', t || '_studio_ins', t);
    execute format('create policy %I on public.%I as restrictive for update to authenticated using (studio_id = public.current_studio()) with check (studio_id = public.current_studio())', t || '_studio_upd', t);
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using (studio_id = public.current_studio())', t || '_studio_del', t);
  end loop;
end $$;

create policy appointment_notes_studio on public.appointment_notes as restrictive for all to public
  using (exists (select 1 from public.appointments a where a.id = appointment_id and a.studio_id = public.current_studio()))
  with check (exists (select 1 from public.appointments a where a.id = appointment_id and a.studio_id = public.current_studio()));
create policy sms_log_studio on public.sms_log as restrictive for select to public
  using (exists (select 1 from public.appointments a where a.id = appointment_id and a.studio_id = public.current_studio()));
create policy contact_requests_studio_sel on public.contact_requests as restrictive for select to authenticated using (studio_id = public.current_studio());
create policy contact_requests_studio_upd on public.contact_requests as restrictive for update to authenticated using (studio_id = public.current_studio()) with check (studio_id = public.current_studio());
create policy contact_requests_studio_del on public.contact_requests as restrictive for delete to authenticated using (studio_id = public.current_studio());
-- Funzioni che saltano le regole di accesso: il controllo dello studio va dentro.
create or replace function public.is_staff_for(patient uuid) returns boolean
language sql stable security definer set search_path to 'public' as $f$
  -- paziente nullo: ore segnate senza paziente, lo studio lo controlla la regola sull'appuntamento
  select (patient is null or public.same_studio(patient)) and (
    public.has_full_access()
    or (public.current_role() = 'technician'
        and exists (select 1 from public.profiles p where p.id = patient and p.role = 'patient'))
    or exists (select 1 from public.profiles p where p.id = patient and p.operator_id = auth.uid()));
$f$;

create or replace view public.appointment_availability as
  select slot_start, slot_end, case when status = 'previsto' then 'confermato' else status end as status from public.appointments
  where status in ('richiesto','previsto','confermato','chiuso')
    and studio_id = coalesce(public.current_studio(), '00000000-0000-0000-0000-000000000001'::uuid);

create or replace function public.appointments_check_blocked() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
declare toccato boolean;
begin
  if new.status not in ('richiesto','previsto','confermato') then return new; end if;
  if tg_op = 'INSERT' then
    toccato := true;
  else
    toccato := old.status not in ('richiesto','previsto','confermato')
      or new.slot_start is distinct from old.slot_start
      or new.slot_end is distinct from old.slot_end;
  end if;
  if toccato and exists (
    select 1 from public.blocked_periods b
    where b.studio_id = new.studio_id
      and (new.slot_start at time zone 'Europe/Rome')::date <= b.ends_on
      and ((new.slot_end - interval '1 second') at time zone 'Europe/Rome')::date >= b.starts_on
  ) then
    raise exception 'Periodo chiuso: in quei giorni non si possono inserire appuntamenti.'
      using errcode = 'exclusion_violation';
  end if;
  return new;
end $f$;

create or replace function public.book_over_closed(p_patient uuid, p_start timestamptz, p_end timestamptz, p_price numeric default null)
returns uuid language plpgsql security definer set search_path to 'public' as $f$
declare
  r text;
  s uuid;
  c record;
  new_id uuid;
begin
  select role, studio_id into r, s from public.profiles where id = auth.uid();
  if coalesce(r, '') not in ('admin', 'technician') or not public.same_studio(p_patient) then
    raise exception 'Non autorizzato';
  end if;
  if p_end <= p_start then
    raise exception 'Intervallo non valido';
  end if;
  -- appuntamenti veri (e chiusure con prezzo o note) non si toccano
  if exists (
    select 1 from public.appointments a
    where a.studio_id = s and tstzrange(a.slot_start, a.slot_end) && tstzrange(p_start, p_end)
      and (a.status in ('richiesto', 'previsto', 'confermato') or (a.status = 'chiuso' and (a.price is not null or exists (select 1 from public.appointment_notes n where n.appointment_id = a.id))))
  ) then
    raise exception 'Orario già occupato' using errcode = '23P01';
  end if;
  perform set_config('app.booking', '1', true);
  for c in
    select * from public.appointments a
    where a.studio_id = s and a.status = 'chiuso' and tstzrange(a.slot_start, a.slot_end) && tstzrange(p_start, p_end)
    order by a.slot_start
  loop
    delete from public.appointments where id = c.id;
    if c.slot_start < p_start then
      insert into public.appointments(studio_id, patient_id, slot_start, slot_end, status, closure_uid)
        values (s, null, c.slot_start, p_start, 'chiuso', case when c.closure_uid is not null then public.calendar_uid(c.slot_start, p_start) end);
    end if;
    if c.slot_end > p_end then
      insert into public.appointments(studio_id, patient_id, slot_start, slot_end, status, closure_uid)
        values (s, null, p_end, c.slot_end, 'chiuso', case when c.closure_uid is not null then public.calendar_uid(p_end, c.slot_end) end);
    end if;
  end loop;
  perform set_config('app.booking', '', true);
  insert into public.appointments(patient_id, slot_start, slot_end, status, price)
  values (p_patient, p_start, p_end, 'confermato', p_price)
  returning id into new_id;
  return new_id;
end $f$;

-- Lo studio di un account non si cambia dall'app; il paziente non cambia nemmeno il proprio piano.
create or replace function public.prevent_role_escalation() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  -- funzioni del server (nessun utente collegato): le regole di accesso le applicano loro
  if auth.uid() is null then return new; end if;
  if new.studio_id is distinct from old.studio_id then
    raise exception 'Lo studio di un account non si può cambiare';
  end if;
  if public.current_role() <> 'admin' then
    if new.full_access is distinct from old.full_access then
      raise exception 'Solo l''amministratore puo'' cambiare l''accesso completo';
    end if;
    if new.role = 'admin' and old.role is distinct from 'admin' then
      raise exception 'Non autorizzato a promuovere ad amministratore';
    end if;
  end if;
  if not public.has_full_access() then
    if new.role is distinct from old.role or new.operator_id is distinct from old.operator_id then
      raise exception 'Non autorizzato a modificare ruolo o operatore assegnato';
    end if;
  end if;
  if auth.uid() is not null and coalesce(public.current_role(), '') not in ('admin','technician') then
    if new.care_status is distinct from old.care_status
       or new.sessions_per_week is distinct from old.sessions_per_week
       or new.sessions_total is distinct from old.sessions_total
       or new.weeks_between_sessions is distinct from old.weeks_between_sessions
       or new.sms_formal is distinct from old.sms_formal
       or new.care_started_at is distinct from old.care_started_at
       or new.care_ended_at is distinct from old.care_ended_at
       or new.review_requested_at is distinct from old.review_requested_at then
      raise exception 'Non autorizzato a modificare il piano di cura';
    end if;
  end if;
  return new;
end $f$;

-- Funzioni che non devono essere richiamabili da chi non ha fatto accesso.
revoke execute on function public.mark_exercise_done(uuid) from public, anon;
grant execute on function public.mark_exercise_done(uuid) to authenticated;
revoke execute on function public.mark_messages_read(uuid) from public, anon;
grant execute on function public.mark_messages_read(uuid) to authenticated;
revoke execute on function public.appointments_apply_email_flag() from public, anon, authenticated;
revoke execute on function public.appointments_set_studio() from public, anon, authenticated;

