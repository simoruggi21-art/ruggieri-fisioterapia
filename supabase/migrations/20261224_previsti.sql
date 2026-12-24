-- Appuntamenti "previsti": orari messi in agenda dallo studio e da confermare dopo l'ok del paziente.
-- Il paziente non li vede e non riceve email né promemoria, ma l'orario resta occupato.

alter table public.appointments drop constraint appointments_status_check;
alter table public.appointments add constraint appointments_status_check
  check (status in ('richiesto','previsto','confermato','rifiutato','chiuso','annullato'));

-- Se 20261213_studi.sql è già applicata, vincoli e vista tengono già conto dei previsti, studio per
-- studio: riscriverli qui mescolerebbe le agende di studi diversi.
do $migra$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'appointments' and column_name = 'studio_id') then
    return;
  end if;

  alter table public.appointments drop constraint appointments_no_overlap;
  alter table public.appointments add constraint appointments_no_overlap
    exclude using gist (tstzrange(slot_start, slot_end) with &&)
    where (status in ('richiesto','previsto','confermato','chiuso'));

  drop index public.appointments_active_slot_idx;
  create unique index appointments_active_slot_idx on public.appointments (slot_start)
    where status in ('richiesto','previsto','confermato','chiuso');

  -- Nella vista un previsto compare come un orario occupato qualsiasi.
  create or replace view public.appointment_availability as
    select slot_start, slot_end, case when status = 'previsto' then 'confermato' else status end as status
    from public.appointments
    where status in ('richiesto','previsto','confermato','chiuso');
end $migra$;

-- La vista è leggibile da tutti, è semplice e di proprietà di postgres: senza questo revoke chiunque
-- avrebbe potuto modificare o cancellare appuntamenti passando da qui, scavalcando le regole RLS.
revoke insert, update, delete, truncate, references, trigger on public.appointment_availability from public, anon, authenticated;

alter policy appointments_select on public.appointments using (
  (patient_id = auth.uid() and status <> 'previsto')
  or public.is_staff_for(patient_id)
  or public."current_role"() = any (array['admin','technician'])
);

-- Periodi bloccati, apertura di ore chiuse ed email: stessa funzione di prima, più il nuovo stato.
-- Le funzioni che lo contengono già restano come sono; una versione sconosciuta ferma tutto.
do $migra$
declare d text; prima text;
begin
  d := pg_get_functiondef('public.appointments_check_blocked()'::regprocedure);
  if position($n$('richiesto','previsto','confermato')$n$ in d) = 0 then
    prima := d;
    d := replace(d, $a$('richiesto','confermato')$a$, $b$('richiesto','previsto','confermato')$b$);
    if d = prima then raise exception 'appointments_check_blocked non riconosciuta'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.book_over_closed(uuid,timestamptz,timestamptz,numeric)'::regprocedure);
  if position($n$a.status in ('richiesto', 'previsto', 'confermato')$n$ in d) = 0 then
    prima := d;
    d := replace(d, $a$a.status in ('richiesto', 'confermato')$a$, $b$a.status in ('richiesto', 'previsto', 'confermato')$b$);
    if d = prima then raise exception 'book_over_closed non riconosciuta'; end if;
    execute d;
  end if;

  -- Un previsto tolto o rifiutato non era mai stato comunicato: nessuna email di annullamento.
  d := pg_get_functiondef('public.notify_appointment_status_change()'::regprocedure);
  if position($n$OLD.status = 'previsto'$n$ in d) = 0 then
    prima := d;
    d := replace(d, $a$if NEW.patient_id is null then return NEW; end if;$a$, $b$if NEW.patient_id is null then return NEW; end if;
  if TG_OP = 'UPDATE' then
    if OLD.status = 'previsto' and NEW.status <> 'confermato' then return NEW; end if;
  end if;$b$);
    if d = prima then raise exception 'notify_appointment_status_change non riconosciuta'; end if;
    execute d;
  end if;
end $migra$;
