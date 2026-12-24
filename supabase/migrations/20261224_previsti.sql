-- Appuntamenti "previsti": orari messi in agenda dallo studio e da confermare dopo l'ok del paziente.
-- Il paziente non li vede e non riceve email né promemoria, ma l'orario resta occupato.

alter table public.appointments drop constraint appointments_status_check;
alter table public.appointments add constraint appointments_status_check
  check (status in ('richiesto','previsto','confermato','rifiutato','chiuso','annullato'));

alter table public.appointments drop constraint appointments_no_overlap;
alter table public.appointments add constraint appointments_no_overlap
  exclude using gist (tstzrange(slot_start, slot_end) with &&)
  where (status in ('richiesto','previsto','confermato','chiuso'));

drop index public.appointments_active_slot_idx;
create unique index appointments_active_slot_idx on public.appointments (slot_start)
  where status in ('richiesto','previsto','confermato','chiuso');

-- La vista degli orari occupati è leggibile da tutti: un previsto ci compare come un orario occupato
-- qualsiasi. E' una vista semplice di proprietà di postgres, quindi senza questo revoke chiunque
-- avrebbe potuto modificare o cancellare appuntamenti passando da qui, scavalcando le regole RLS.
create or replace view public.appointment_availability as
  select slot_start, slot_end, case when status = 'previsto' then 'confermato' else status end as status
  from public.appointments
  where status in ('richiesto','previsto','confermato','chiuso');
revoke insert, update, delete, truncate, references, trigger on public.appointment_availability from public, anon, authenticated;

alter policy appointments_select on public.appointments using (
  (patient_id = auth.uid() and status <> 'previsto')
  or public.is_staff_for(patient_id)
  or public."current_role"() = any (array['admin','technician'])
);

-- Periodi bloccati, apertura di ore chiuse ed email: stessa funzione di prima, più il nuovo stato.
do $migra$
declare d text; prima text;
begin
  d := pg_get_functiondef('public.appointments_check_blocked()'::regprocedure);
  prima := d;
  d := replace(d, $a$('richiesto','confermato')$a$, $b$('richiesto','previsto','confermato')$b$);
  if d = prima then raise exception 'appointments_check_blocked non riconosciuta'; end if;
  execute d;

  d := pg_get_functiondef('public.book_over_closed(uuid,timestamptz,timestamptz,numeric)'::regprocedure);
  prima := d;
  d := replace(d, $a$a.status in ('richiesto', 'confermato')$a$, $b$a.status in ('richiesto', 'previsto', 'confermato')$b$);
  if d = prima then raise exception 'book_over_closed non riconosciuta'; end if;
  execute d;

  -- Un previsto tolto o rifiutato non era mai stato comunicato: nessuna email di annullamento.
  d := pg_get_functiondef('public.notify_appointment_status_change()'::regprocedure);
  prima := d;
  d := replace(d, $a$if NEW.patient_id is null then return NEW; end if;$a$, $b$if NEW.patient_id is null then return NEW; end if;
  if TG_OP = 'UPDATE' then
    if OLD.status = 'previsto' and NEW.status <> 'confermato' then return NEW; end if;
  end if;$b$);
  if d = prima then raise exception 'notify_appointment_status_change non riconosciuta'; end if;
  execute d;
end $migra$;
