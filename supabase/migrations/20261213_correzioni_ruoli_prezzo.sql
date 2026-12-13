-- Già applicata al database il 13/12/2026.
-- 1) Le funzioni del server (create-staff) devono poter assegnare il ruolo: senza utente
--    collegato le regole di accesso le applicano loro. Il resto resta identico.
create or replace function public.prevent_role_escalation() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  if auth.uid() is null and coalesce(auth.role(), '') <> 'anon' then return new; end if;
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
       or new.care_started_at is distinct from old.care_started_at
       or new.care_ended_at is distinct from old.care_ended_at
       or new.review_requested_at is distinct from old.review_requested_at then
      raise exception 'Non autorizzato a modificare il piano di cura';
    end if;
  end if;
  return new;
end $f$;

-- 2) Il prezzo di una seduta lo decide lo studio: quello inviato da un paziente viene scartato.
--    Il nome del trigger viene prima di appointments_patient_rate, che poi mette la sua tariffa.
create or replace function public.appointments_guard_patient_price() returns trigger
language plpgsql security definer set search_path to 'public' as $f$
begin
  if auth.uid() is not null and coalesce(public.current_role(), '') not in ('admin','technician') then
    new.price := null;
  end if;
  return new;
end $f$;
revoke execute on function public.appointments_guard_patient_price() from public, anon, authenticated;
drop trigger if exists appointments_patient_price_guard on public.appointments;
create trigger appointments_patient_price_guard before insert on public.appointments
  for each row execute function public.appointments_guard_patient_price();
