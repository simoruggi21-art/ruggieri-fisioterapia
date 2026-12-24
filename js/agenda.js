import { supabase } from './supabaseClient.js';
import { getState, isManager, isStaff } from './state.js';
import { showInviteResult, hasContact } from './invite.js';
import { qs, el, showToast, formatDateTime, escapeHtml } from './ui.js';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';
import { planWindow, cadenceLabel } from './carePlan.js';

const APPT_STATUS_LABELS = { confermato: 'Confermato', chiuso: 'Chiuso', annullato: 'Annullato', rifiutato: 'Rifiutato', richiesto: 'In attesa di conferma', previsto: 'Previsto' };

const DAY_LABELS = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab'];

// Agenda continua 8:00-19:00 a step di 30 minuti (invece di soli orari in
// punta d'ora), cosi' un paziente puo' prenotare es. le 12:30. La durata di
// un appuntamento resta fissa a 1 ora: l'ultimo orario prenotabile e' quindi
// le 18:00 (finisce esattamente alle 19:00), ma la griglia visiva arriva
// fino alle 19:00 per mostrare per intero anche l'ultimo appuntamento.
const DAY_START_MIN = 8 * 60;
const DAY_END_MIN = 19 * 60;
const SLOT_MIN = 30;
const APPT_DURATION_MIN = 60;
const TOTAL_ROWS = (DAY_END_MIN - DAY_START_MIN) / SLOT_MIN;
const LAST_BOOKABLE_ROW = (DAY_END_MIN - APPT_DURATION_MIN - DAY_START_MIN) / SLOT_MIN; // 0-based, incluso

let weekOffset = 0;
let movingApptId = null;
let activeApptEntry = null;

function mondayOf(date) {
  const d = new Date(date);
  const day = d.getDay();
  const diff = (day === 0 ? -6 : 1) - day;
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function currentWeekMonday() {
  const m = mondayOf(new Date());
  m.setDate(m.getDate() + weekOffset * 7);
  return m;
}

function weekDays(monday) {
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(d.getDate() + i);
    return d;
  });
}

function dateForRow(day, rowIdx) {
  const totalMin = DAY_START_MIN + rowIdx * SLOT_MIN;
  const d = new Date(day);
  d.setHours(Math.floor(totalMin / 60), totalMin % 60, 0, 0);
  return d;
}

function rowIndexFor(dt) {
  const totalMin = dt.getHours() * 60 + dt.getMinutes();
  return Math.round((totalMin - DAY_START_MIN) / SLOT_MIN);
}

function rowTimeLabel(rowIdx) {
  const totalMin = DAY_START_MIN + rowIdx * SLOT_MIN;
  if (totalMin % 60 !== 0) return '';
  const h = Math.floor(totalMin / 60);
  return `${String(h).padStart(2, '0')}:00`;
}

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function fmtDay(d) {
  return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
}

async function fetchAvailability(fromISO, toISO) {
  const { data, error } = await supabase
    .from('appointment_availability')
    .select('*')
    .gte('slot_start', fromISO)
    .lt('slot_start', toISO);
  if (error) { console.error(error); return []; }
  return data;
}

async function fetchDetailed(fromISO, toISO) {
  const { data, error } = await supabase
    .from('appointments')
    .select('id, patient_id, slot_start, slot_end, status, price, profiles(full_name, email, appointment_emails)')
    .gte('slot_start', fromISO)
    .lt('slot_start', toISO)
    // Un appuntamento rifiutato o annullato libera lo slot (non conta più
    // come occupato: l'EXCLUDE del database infatti non lo considera). Non
    // va quindi disegnato in agenda, altrimenti resta visibile per sempre e
    // si sovrappone visivamente a un nuovo appuntamento creato nello stesso
    // orario, dando l'impressione (solo grafica, mai reale nei dati) di uno
    // scontro fra prenotazioni.
    .not('status', 'in', '(rifiutato,annullato)');
  if (error) { console.error(error); return []; }
  return data;
}

// Riepilogo "a colpo d'occhio" per lo staff: prossimo appuntamento confermato
// e numero di richieste in attesa, indipendenti dalla settimana visualizzata
// nella griglia sottostante (che puo' essere passata/futura mentre l'admin
// naviga). Query separate e leggere, non derivate dai dati gia' caricati.
async function renderTodaySummary() {
  const el = qs('#agendaSummary');
  if (!el) return;
  if (!isStaff()) { await renderPatientPlan(el); return; }

  const nowIso = new Date().toISOString();
  const [{ data: nextAppt }, { count: pendingCount }] = await Promise.all([
    supabase.from('appointments').select('slot_start, profiles(full_name)')
      .eq('status', 'confermato').gte('slot_start', nowIso).order('slot_start').limit(1).maybeSingle(),
    supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'richiesto'),
  ]);

  el.className = 'agenda-summary';
  el.innerHTML = `
    <div class="stat-card">
      <div class="stat-label">Prossimo appuntamento confermato</div>
      <div class="stat-value">${nextAppt ? `${escapeHtml(nextAppt.profiles?.full_name || 'Paziente')} <span class="stat-sub">— ${formatDateTime(nextAppt.slot_start)}</span>` : '<span class="stat-sub">Nessuno in programma</span>'}</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">Richieste in attesa di conferma</div>
      <div class="stat-value">${pendingCount || 0}</div>
    </div>
  `;
}

// Scheda del paziente: quante sedute a settimana ha indicato il fisioterapista e quante
// ne ha gia' fra richieste e prenotazioni della settimana in corso.
const CARE_LABELS = { in_valutazione: 'In valutazione', in_trattamento: 'In trattamento', in_pausa: 'In pausa', terminato: 'Percorso concluso' };

async function renderPatientPlan(el) {
  const { session, profile } = getState();
  if (!session || !profile) { el.innerHTML = ''; return; }
  const plan = planWindow(profile);
  const perWeek = plan.target;
  if (!profile.sessions_per_week || profile.care_status === 'terminato') {
    el.className = 'agenda-summary';
    el.innerHTML = profile.care_status === 'terminato'
      ? '<div class="stat-card"><div class="stat-label">Il tuo percorso</div><div class="stat-value">Concluso <span class="stat-sub">— grazie per la fiducia</span></div></div>'
      : '';
    return;
  }
  const { data } = await supabase.from('appointments').select('id')
    .eq('patient_id', session.user.id).in('status', ['richiesto', 'confermato'])
    .gte('slot_start', plan.start.toISOString()).lt('slot_start', plan.end.toISOString());
  const booked = (data || []).length;
  const left = Math.max(0, perWeek - booked);
  el.className = 'agenda-summary';
  el.innerHTML = `
    <div class="stat-card plan-card">
      <div class="stat-label">Il tuo piano · ${CARE_LABELS[profile.care_status] || ''}</div>
      <div class="stat-value">${escapeHtml(cadenceLabel(profile.sessions_per_week, plan.interval))}</div>
      <div class="plan-dots" aria-hidden="true">${Array.from({ length: perWeek }, (_, i) => `<span class="${i < booked ? 'on' : ''}"></span>`).join('')}</div>
      <div class="stat-sub" style="margin-top:8px;">${perWeek === 0 ? (plan.interval > 1 ? 'In questo periodo non servono altre sedute.' : 'Questa settimana non servono altre sedute.') : (() => { const when = plan.interval > 1 ? 'In questo periodo' : 'Questa settimana'; return left === 0 ? when + ' sei a posto: ' + booked + ' su ' + perWeek + ' prenotate.' : when + ' ne hai prenotate ' + booked + ' su ' + perWeek + (left === 1 ? ': ne manca 1.' : ': ne mancano ' + left + '.'); })()}</div>
    </div>`;
}

async function renderPatientHistory() {
  const list = qs('#apptHistoryList');
  if (!list) return;
  const { session } = getState();
  if (!session || isStaff()) return;

  const { data, error } = await supabase.from('appointments')
    .select('slot_start, status, price')
    .eq('patient_id', session.user.id)
    .lt('slot_start', new Date().toISOString())
    .order('slot_start', { ascending: false })
    .limit(10);
  if (error || !data || !data.length) {
    list.innerHTML = '<p class="text-dim" style="font-size:13px;">Nessuna seduta passata.</p>';
    return;
  }
  list.innerHTML = data.map((a) => `
    <div class="history-row">
      <span>${formatDateTime(a.slot_start)}</span>
      <span class="text-dim">${APPT_STATUS_LABELS[a.status] || a.status}${a.price != null ? ' · €' + Number(a.price).toLocaleString('it-IT') : ''}</span>
    </div>
  `).join('');
}

// Appuntamenti previsti: l'orario è tenuto, il paziente non vede niente finché non lo si conferma.
// Restano in elenco anche quelli passati da poco, per non dimenticarne uno poi fatto davvero.
async function renderPlanned() {
  const box = qs('#plannedBox');
  if (!box) return;
  if (!isManager()) { box.hidden = true; box.innerHTML = ''; return; }
  const since = new Date(Date.now() - 14 * 86400000).toISOString();
  const { data, error } = await supabase.from('appointments')
    .select('id, patient_id, slot_start, status, profiles(full_name, email, appointment_emails)')
    .eq('status', 'previsto').gte('slot_start', since).order('slot_start');
  if (error) { console.error(error); box.hidden = false; box.innerHTML = '<p class="text-dim">Non riesco a leggere i previsti.</p>'; return; }
  const rows = data || [];
  box.hidden = !rows.length;
  if (!rows.length) { box.innerHTML = ''; return; }
  const now = Date.now();
  const open = box.querySelector('details')?.open ? ' open' : '';   // il ridisegno non lo richiude
  box.innerHTML = `
    <details${open}><summary>Previsti da confermare <span class="planned-count">${rows.length}</span></summary>
    <p class="text-dim">Orari tenuti per te: il paziente non li vede e non riceve niente finché non confermi.</p>
    <ul>${rows.map((a) => `<li>
      <span class="planned-who"><b>${escapeHtml(a.profiles?.full_name || 'Paziente')}</b>
        <span class="text-dim">${formatDateTime(a.slot_start)}${new Date(a.slot_start).getTime() < now ? ' · passato' : ''}</span></span>
      <span class="planned-actions">
        <button type="button" class="btn btn-primary btn-small" data-planned-ok="${a.id}">Conferma</button>
        <button type="button" class="btn btn-ghost btn-small" data-planned-no="${a.id}">Togli</button>
      </span></li>`).join('')}</ul></details>`;
  rows.forEach((a) => {
    box.querySelector(`[data-planned-ok="${a.id}"]`).onclick = () => confirmPlanned(a);
    box.querySelector(`[data-planned-no="${a.id}"]`).onclick = () => removePlanned(a);
  });
}

async function confirmPlanned(a) {
  const p = a.profiles || {};
  const mail = p.email && p.appointment_emails ? 'Gli arriva l\'email di conferma.' : 'Non gli arriva nessuna email.';
  if (!confirm(`Confermare ${p.full_name || 'il paziente'}, ${formatDateTime(a.slot_start)}?\n\n${mail}`)) return false;
  return closePlanned(a.id, { status: 'confermato' });
}

async function removePlanned(a) {
  if (!confirm(`Togliere il previsto di ${a.profiles?.full_name || 'questo paziente'}, ${formatDateTime(a.slot_start)}? Non gli arriva niente.`)) return false;
  return closePlanned(a.id, { status: 'annullato' });
}

// Conferma e "Togli" valgono solo se è ancora previsto: da un altro schermo potrebbe essere già stato gestito.
async function closePlanned(id, changes) {
  const { data, error } = await supabase.from('appointments')
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'previsto').select('id');
  if (error) showToast('Errore aggiornamento appuntamento.', 'error');
  else if (!data.length) showToast('Questo previsto era già stato confermato o tolto.', 'error');
  render();
  return !error;
}

export async function render() {
  const grid = qs('#calGrid');
  if (!grid) return;
  const { session } = getState();
  if (!session) return;

  await Promise.all([renderTodaySummary(), renderPatientHistory(), renderPlanned()]);

  const monday = currentWeekMonday();
  const days = weekDays(monday);
  const rangeFrom = monday.toISOString();
  const rangeToDate = new Date(monday); rangeToDate.setDate(rangeToDate.getDate() + 6);
  const rangeTo = rangeToDate.toISOString();

  const [availability, detailed] = await Promise.all([
    fetchAvailability(rangeFrom, rangeTo),
    fetchDetailed(rangeFrom, rangeTo),
  ]);

  const map = new Map();
  availability.forEach((row) => map.set(new Date(row.slot_start).getTime(), { ...row, detailed: false }));
  detailed.forEach((row) => map.set(new Date(row.slot_start).getTime(), { ...row, detailed: true }));
  const entries = Array.from(map.values());

  const weekLabel = qs('#weekLabel');
  if (weekLabel) {
    const last = days[days.length - 1];
    weekLabel.textContent = `${fmtDay(monday)} — ${fmtDay(last)}`;
  }

  grid.innerHTML = '';
  const corner = el('div', 'cal-corner', '');
  corner.style.gridColumn = '1'; corner.style.gridRow = '1';
  grid.appendChild(corner);

  const now = new Date();
  const myId = session.user.id;
  const today0 = new Date(now); today0.setHours(0, 0, 0, 0);

  for (let r = 0; r < TOTAL_ROWS; r++) {
    const label = rowTimeLabel(r);
    const timeCell = el('div', 'cal-time', label);
    timeCell.style.gridColumn = '1'; timeCell.style.gridRow = String(r + 2);
    grid.appendChild(timeCell);
  }

  days.forEach((day, dayIdx) => {
    const dayEntries = entries.filter((e) => sameDay(new Date(e.slot_start), day));
    const consumedRows = new Set();
    let hasChiusoRow = false;

    dayEntries.forEach((entry) => {
      const start = new Date(entry.slot_start);
      const end = new Date(entry.slot_end);
      const startRow = rowIndexFor(start);
      const spanRows = Math.max(1, Math.round((end - start) / (SLOT_MIN * 60000)));
      for (let r = startRow; r < startRow + spanRows && r < TOTAL_ROWS; r++) consumedRows.add(r);
      if (entry.status === 'chiuso') hasChiusoRow = true;

      const slotEl = document.createElement('div');
      slotEl.style.gridColumn = String(dayIdx + 2);
      slotEl.style.gridRow = `${startRow + 2} / span ${spanRows}`;

      if (entry.status === 'chiuso') {
        slotEl.className = 'slot chiuso';
        // Un orario chiuso passato non ha senso riaprirlo: la riapertura
        // resta possibile solo per chiusure future, cliccando la casella.
        if (isManager() && entry.detailed && !movingApptId && start >= now) {
          slotEl.classList.add('slot-clickable');
          slotEl.onclick = () => reopenSlot(entry);
        }
      } else {
        slotEl.className = 'slot ' + entry.status;
        const dot = el('div', 'slot-dot', '');
        slotEl.appendChild(dot);
        if (entry.detailed) {
          const mine = entry.patient_id === myId;
          const label = mine
            ? (entry.status === 'confermato' ? 'Confermato' : 'In attesa')
            : (entry.profiles?.full_name || 'Paziente');
          const nameEl = el('div', 'slot-name', mine ? label : '');
          if (!mine) {
            // Sul telefono nella casella sta solo il nome: il resto si nasconde via CSS.
            const [first, ...rest] = label.split(' ');
            nameEl.textContent = first;
            if (rest.length) {
              const more = el('span', 'cal-wide', '');
              more.textContent = ` ${rest.join(' ')}`;
              nameEl.appendChild(more);
            }
          }
          slotEl.appendChild(nameEl);
          if (isManager() && entry.status === 'richiesto') {
            const actions = el('div', 'slot-admin-actions', '');
            const acc = el('button', 'accept', '✓');
            acc.onclick = (e) => { e.stopPropagation(); updateStatus(entry.id, 'confermato'); };
            const rej = el('button', 'reject', '✕');
            rej.onclick = (e) => { e.stopPropagation(); updateStatus(entry.id, 'rifiutato'); };
            actions.appendChild(acc); actions.appendChild(rej);
            slotEl.appendChild(actions);
          }
          if (isManager() && ['confermato', 'previsto', 'richiesto'].includes(entry.status) && !movingApptId) {
            slotEl.classList.add('slot-clickable');
            slotEl.onclick = () => openApptDetail(entry);
          }
        } else {
          slotEl.appendChild(el('div', 'slot-name', 'Occupato'));
        }
      }
      grid.appendChild(slotEl);
    });

    const isPastDay = day.getTime() < today0.getTime();
    let hasLibero = false;
    const spanRowsForNew = APPT_DURATION_MIN / SLOT_MIN;

    for (let r = 0; r < TOTAL_ROWS; r++) {
      if (consumedRows.has(r)) continue;
      const dt = dateForRow(day, r);
      const isPast = dt < now;
      // Non basta che la riga cliccata sia libera: l'appuntamento dura
      // APPT_DURATION_MIN, quindi tutte le righe che coprirebbe (es. anche
      // quella successiva, con durata 60 min e slot da 30) devono esserlo,
      // altrimenti si sovrapporrebbe a un appuntamento già esistente.
      let rangeFree = true;
      for (let i = 0; i < spanRowsForNew; i++) {
        if (consumedRows.has(r + i)) { rangeFree = false; break; }
      }
      const canBook = r <= LAST_BOOKABLE_ROW && rangeFree;
      const slotEl = document.createElement('div');
      slotEl.style.gridColumn = String(dayIdx + 2);
      slotEl.style.gridRow = String(r + 2);
      slotEl.className = 'slot';
      if (isPast) {
        // Slot nel passato: mai prenotabile, marcato visivamente come
        // "sbarrato" cosi' non si crede per sbaglio che sia ancora libero
        // (es. la mattina di oggi, o un giorno di settimane precedenti).
        slotEl.classList.add('past');
      } else if (canBook) {
        slotEl.classList.add('libero');
        hasLibero = true;
        if (!isManager()) {
          slotEl.onclick = () => requestSlot(dt);
        } else {
          slotEl.onclick = movingApptId ? () => performMove(dt) : () => openNewApptModal(dt);
        }
      }
      grid.appendChild(slotEl);
    }

    // Un giorno e' "chiuso" quando l'admin ha esplicitamente chiuso tutti gli
    // orari residui (hasChiusoRow) e non resta nessuno slot libero: lo
    // distinguiamo da un giorno solo "pieno" di appuntamenti veri, che non
    // e' una chiusura amministrativa e non va segnalato come tale.
    const isClosedDay = !isPastDay && hasChiusoRow && !hasLibero;
    const head = document.createElement('div');
    head.className = 'cal-day-head' + (isPastDay ? ' day-past' : '') + (isClosedDay ? ' day-closed' : '');
    head.style.gridColumn = String(dayIdx + 2); head.style.gridRow = '1';
    const badge = isClosedDay ? '<span class="cal-day-badge">Chiuso</span>' : '';
    head.innerHTML = `<span class="cal-day-label">${DAY_LABELS[dayIdx]} ${fmtDay(day)}</span>${badge}`;
    grid.appendChild(head);
  });

  // Su schermi stretti la griglia scorre di lato: porta in vista il primo giorno non passato.
  const wrap = grid.parentElement;
  const firstActive = grid.querySelector('.cal-day-head:not(.day-past)');
  if (wrap && firstActive && wrap.scrollWidth > wrap.clientWidth) {
    wrap.scrollLeft = Math.max(0, firstActive.getBoundingClientRect().left - grid.getBoundingClientRect().left - 48);
  }
}

// 23505 = violazione indice univoco (legacy), 23P01 = violazione vincolo
// EXCLUDE su intervalli sovrapposti (il caso normale ora che gli orari sono liberi).
function isSlotConflictError(error) {
  return error?.code === '23505' || error?.code === '23P01';
}

function addApptDuration(dt) {
  const end = new Date(dt);
  end.setMinutes(end.getMinutes() + APPT_DURATION_MIN);
  return end;
}

async function requestSlot(dt) {
  const { session } = getState();
  if (!session) return;
  const confirmed = confirm(`Confermi la richiesta di appuntamento per ${formatDateTime(dt.toISOString())}?`);
  if (!confirmed) return;
  const slotEnd = addApptDuration(dt);
  const { error } = await supabase.from('appointments').insert({
    patient_id: session.user.id,
    slot_start: dt.toISOString(),
    slot_end: slotEnd.toISOString(),
    status: 'richiesto',
  });
  if (error) {
    showToast(
      isSlotConflictError(error) ? 'Questo orario è appena stato occupato, scegline un altro.' : 'Errore nella richiesta.',
      'error'
    );
  } else {
    showToast('Richiesta inviata. Riceverai conferma a breve.', 'ok');
  }
  render();
}

async function updateStatus(id, status) {
  const { error } = await supabase.from('appointments').update({ status, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) showToast('Errore aggiornamento appuntamento.', 'error');
  render();
  return !error;
}

// Chiude un singolo orario (1 ora, come la durata di un appuntamento) a
// partire da data/ora scelte nel modale "nuova prenotazione": stesso modale
// del click su una casella libera, con un bottone in più per chiudere invece
// di prenotare. Da' cosi' allo staff il controllo diretto di aperture e
// chiusure orario per orario, non solo "chiudi tutta la giornata di oggi".
async function closeSlot() {
  const dt = currentNewApptDt();
  if (!dt) { showToast('Seleziona data e ora da chiudere.', 'error'); return; }
  const confirmed = confirm(`Chiudere l'orario delle ${formatDateTime(dt.toISOString())} (1 ora)?`);
  if (!confirmed) return;
  const slotEnd = addApptDuration(dt);
  const { error } = await supabase.from('appointments').insert({
    patient_id: null,
    slot_start: dt.toISOString(),
    slot_end: slotEnd.toISOString(),
    status: 'chiuso',
  });
  if (error) {
    showToast(isSlotConflictError(error) ? 'Questo orario è già occupato o chiuso.' : 'Errore nella chiusura dell\'orario.', 'error');
    return;
  }
  showToast('Orario chiuso.', 'ok');
  closeNewApptModal();
  render();
}

async function reopenSlot(entry) {
  const confirmed = confirm(`Riaprire l'orario delle ${formatDateTime(entry.slot_start)}?`);
  if (!confirmed) return;
  const { error } = await supabase.from('appointments').delete().eq('id', entry.id);
  if (error) { showToast('Errore nella riapertura dell\'orario.', 'error'); return; }
  showToast('Orario riaperto.', 'ok');
  render();
}

export async function closeToday() {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  for (let r = 0; r < TOTAL_ROWS; r++) {
    const dt = dateForRow(today, r);
    if (dt < new Date()) continue;
    const slotEnd = new Date(dt); slotEnd.setMinutes(slotEnd.getMinutes() + SLOT_MIN);
    await supabase.from('appointments').insert({
      patient_id: null,
      slot_start: dt.toISOString(),
      slot_end: slotEnd.toISOString(),
      status: 'chiuso',
    }); // eventuali conflitti (slot gia' occupato) vengono ignorati dal vincolo di sovrapposizione
  }
  showToast('Giornata odierna chiusa per i nuovi orari liberi.', 'ok');
  render();
}

export function changeWeek(delta) {
  weekOffset += delta;
  render();
}

export function resetWeek() {
  weekOffset = 0;
  render();
}

async function fetchTreatmentNote(appointmentId) {
  const { data } = await supabase.from('appointment_notes').select('*').eq('appointment_id', appointmentId).maybeSingle();
  return data;
}

async function openApptDetail(entry) {
  activeApptEntry = entry;
  movingApptId = null;
  qs('#moveBanner').style.display = 'none';
  qs('#apptDetailTitle').textContent = entry.profiles?.full_name || 'Paziente';
  const planned = entry.status === 'previsto';
  qs('#apptDetailMeta').textContent = formatDateTime(entry.slot_start) + (planned ? ' · previsto, da confermare' : '');
  qs('#apptConfirmBtn').hidden = !planned;
  qs('#apptCancelBtn').textContent = planned ? 'Togli il previsto' : 'Annulla prenotazione';
  const note = await fetchTreatmentNote(entry.id);
  if (activeApptEntry !== entry) return;                     // nel frattempo è stato aperto un altro appuntamento
  qs('#apptTreatmentText').value = note?.treatment_text || '';
  qs('#apptPriceInput').value = entry.price != null ? entry.price : '';
  qs('#apptDetailOverlay').style.display = 'flex';
  renderApptRecap(entry);
}

// Riepilogo del paziente dentro l'appuntamento: poche righe da leggere dal telefono
// prima della seduta (com'è andata l'ultima volta, il piano, gli esercizi). Il resto
// resta nella scheda completa.
const short = (t, n) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

async function renderApptRecap(entry) {
  const box = qs('#apptRecap');
  if (!box || activeApptEntry !== entry) return;
  const pid = entry.patient_id;
  if (!pid) { box.innerHTML = ''; return; }
  box.innerHTML = '<p class="text-dim ar-loading">Carico la scheda…</p>';
  const before = ['confermato', 'chiuso'];
  const [prof, proto, notes, ex, last, done] = await Promise.all([
    supabase.from('profiles').select('care_status, sessions_total').eq('id', pid).maybeSingle(),
    supabase.from('patient_protocol').select('protocol_text').eq('patient_id', pid).maybeSingle(),
    supabase.from('patient_private_notes').select('notes_text').eq('patient_id', pid).maybeSingle(),
    supabase.from('patient_exercises').select('name, sets, reps, load').eq('patient_id', pid).order('sort_order'),
    supabase.from('appointments').select('id, slot_start').eq('patient_id', pid).lt('slot_start', entry.slot_start)
      .in('status', before).order('slot_start', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('patient_id', pid).lt('slot_start', entry.slot_start).in('status', before),
  ]);
  if (activeApptEntry !== entry) return;                     // nel frattempo è stato aperto un altro appuntamento
  const lastNote = last.data ? await fetchTreatmentNote(last.data.id) : null;
  if (activeApptEntry !== entry) return;

  // Una lettura fallita non va spacciata per "nessun dato": il numero della seduta
  // compare solo se il conteggio è riuscito, e in caso di errore lo si dice.
  const failed = [prof, proto, notes, ex, last, done].some((r) => r.error);
  const p = prof.data || {};
  const n = !done.error && done.count != null ? done.count + 1 : null;
  const status = CARE_LABELS[p.care_status] || '';
  const exercises = ex.data || [];
  const rows = [];
  const seduta = n != null ? `seduta n. ${n}${p.sessions_total ? ` di ${p.sessions_total}` : ''}` : (p.sessions_total ? `piano di ${p.sessions_total} sedute` : '');
  rows.push(`<div class="ar-head">${[status ? `<b>${escapeHtml(status)}</b>` : '', seduta].filter(Boolean).join(' · ')}</div>`);
  if (lastNote?.treatment_text) rows.push(`<div class="ar-row"><span class="ar-k">Ultima volta · ${escapeHtml(new Date(last.data.slot_start).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }))}</span>${escapeHtml(short(lastNote.treatment_text, 200))}</div>`);
  if (proto.data?.protocol_text) rows.push(`<div class="ar-row"><span class="ar-k">Piano</span>${escapeHtml(short(proto.data.protocol_text, 160))}</div>`);
  if (exercises.length) rows.push(`<details class="ar-more"><summary>Esercizi a casa · ${exercises.length}</summary><ul>${exercises.map((e) => {
    const dose = [e.sets && e.reps ? `${e.sets}×${e.reps}` : (e.sets || e.reps || ''), e.load || ''].filter(Boolean).join(' · ');
    return `<li>${escapeHtml(e.name)}${dose ? ` <span class="text-dim">${escapeHtml(dose)}</span>` : ''}</li>`;
  }).join('')}</ul></details>`);
  if (notes.data?.notes_text) rows.push(`<details class="ar-more"><summary>Note private</summary><p>${escapeHtml(short(notes.data.notes_text, 600))}</p></details>`);
  if (failed) rows.push('<div class="ar-row text-dim">Alcuni dati non si sono caricati: aprili dalla scheda completa.</div>');
  else if (rows.length === 1) rows.push('<div class="ar-row text-dim">Nessuna scheda ancora: aprila per scrivere piano ed esercizi.</div>');
  rows.push('<button type="button" class="btn btn-ghost btn-small" id="apptOpenPatientBtn">Apri scheda completa</button>');
  box.innerHTML = rows.join('');
  qs('#apptOpenPatientBtn').onclick = async () => {
    closeApptDetail();
    const { openPatient } = await import('./patients.js');
    openPatient(pid);
  };
}

function closeApptDetail() {
  qs('#apptDetailOverlay').style.display = 'none';
  activeApptEntry = null;
  movingApptId = null;
}

async function performMove(dt) {
  if (!movingApptId) return;
  const slotEnd = addApptDuration(dt);
  const { error } = await supabase.from('appointments').update({
    slot_start: dt.toISOString(),
    slot_end: slotEnd.toISOString(),
    reminder_24h_sent: false,
    reminder_6h_sent: false,
    updated_at: new Date().toISOString(),
  }).eq('id', movingApptId);
  if (error) {
    showToast(isSlotConflictError(error) ? 'Quell\'orario è già occupato, scegline un altro.' : 'Errore nello spostamento.', 'error');
  } else {
    showToast('Appuntamento spostato.', 'ok');
  }
  movingApptId = null;
  qs('#moveBanner').style.display = 'none';
  render();
}

let newPatientMode = false;

async function fetchAllPatients() {
  const { data, error } = await supabase.from('profiles').select('id, full_name, email').eq('role', 'patient').order('full_name');
  if (error) { console.error(error); return []; }
  return data;
}

function pad2(n) { return String(n).padStart(2, '0'); }
function formatDateInput(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function formatTimeInput(d) { return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }

// Data/ora del modale "nuova prenotazione" sono sempre lette dai due campi
// (data + ora), sia quando il modale si apre da un click su uno slot libero
// in griglia (che li pre-compila) sia dal bottone "+ Nuovo appuntamento" (che
// pre-compila un default modificabile): un'unica fonte di verita' letta al
// momento della conferma, non un valore congelato all'apertura.
function currentNewApptDt() {
  const dateVal = qs('#newApptDateInput').value;
  const timeVal = qs('#newApptTimeInput').value;
  if (!dateVal || !timeVal) return null;
  const [y, mo, d] = dateVal.split('-').map(Number);
  const [h, mi] = timeVal.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi, 0, 0);
}

function updateNewApptMetaPreview() {
  const dt = currentNewApptDt();
  qs('#newApptMeta').textContent = dt
    ? `Appuntamento: ${formatDateTime(dt.toISOString())} · durata 1 ora${isManager() ? ' · se l\'orario è chiuso ti chiedo se aprirlo' : ''}`
    : 'Seleziona data e ora.';
}

async function openNewApptModal(dt) {
  const patients = await fetchAllPatients();
  const select = qs('#newApptPatientSelect');
  if (patients.length === 0) {
    select.innerHTML = '<option value="">Nessun paziente registrato</option>';
  } else {
    select.innerHTML = patients.map((p) => `<option value="${p.id}">${escapeHtml(p.full_name || p.email)}</option>`).join('');
  }
  const target = dt || (() => { const t = new Date(); t.setHours(9, 0, 0, 0); return t; })();
  qs('#newApptDateInput').value = formatDateInput(target);
  qs('#newApptTimeInput').value = formatTimeInput(target);
  updateNewApptMetaPreview();
  qs('#newApptPrice').value = '';
  qs('#newApptPlanned').checked = false;
  setNewPatientMode(false);
  qs('#newApptOverlay').style.display = 'flex';
}

function setNewPatientMode(on) {
  newPatientMode = on;
  qs('#newPatientFields').style.display = on ? 'flex' : 'none';
  qs('#newApptPatientSelect').style.display = on ? 'none' : '';
  qs('#newPatientToggleBtn').textContent = on ? '← Scegli un paziente già registrato' : '+ Il paziente non è ancora registrato';
  if (!on) {
    ['newPatientName', 'newPatientEmail', 'newPatientPhone', 'newPatientBirthDate'].forEach((id) => { qs('#' + id).value = ''; });
    qs('#newPatientGender').value = '';
  }
}

function closeNewApptModal() {
  qs('#newApptOverlay').style.display = 'none';
}

// Con un previsto non parte l'invito: il paziente non deve ricevere niente prima della conferma.
async function createPatientProfile({ invite = true } = {}) {
  const { session } = getState();
  const full_name = qs('#newPatientName').value.trim();
  const email = qs('#newPatientEmail').value.trim();
  const phone = qs('#newPatientPhone').value.trim() || null;
  const gender = qs('#newPatientGender').value || null;
  const birth_date = qs('#newPatientBirthDate').value || null;
  if (!full_name || !hasContact(email, phone)) {
    showToast('Per creare il paziente servono il nome e almeno uno tra email e telefono.', 'error');
    return null;
  }
  const res = await fetch(`${SUPABASE_URL}/functions/v1/create-patient`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${session.access_token}`,
      'apikey': SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ full_name, email, phone, gender, birth_date, send_invite: invite && !!email }),
  });
  const data = await res.json();
  if (!res.ok) {
    showToast(data.error || 'Errore nella creazione del paziente.', 'error');
    return null;
  }
  if (invite && email) showInviteResult({ name: full_name, phone, invite_sent: data.invite_sent, invite_link: data.invite_link });
  return data.id;
}

async function createManualAppointment() {
  const dt = currentNewApptDt();
  if (!dt) { showToast('Seleziona data e ora dell\'appuntamento.', 'error'); return; }
  let patientId = qs('#newApptPatientSelect').value;
  const planned = qs('#newApptPlanned').checked;
  const notInvited = planned && newPatientMode && !!qs('#newPatientEmail').value.trim();
  if (newPatientMode) {
    patientId = await createPatientProfile({ invite: !planned });
    if (!patientId) return;
  }
  if (!patientId) { showToast('Seleziona o crea un paziente.', 'error'); return; }
  const slotEnd = addApptDuration(dt);
  const priceRaw = qs('#newApptPrice').value.trim();
  const price = priceRaw === '' ? null : Number(priceRaw);
  let { error } = await supabase.from('appointments').insert({
    patient_id: patientId,
    slot_start: dt.toISOString(),
    slot_end: slotEnd.toISOString(),
    status: planned ? 'previsto' : 'confermato',
    price,
  });
  // L'orario e' chiuso (turno, giorno libero...): lo staff puo' aprirlo solo per questa seduta.
  // L'apertura e' parziale: le parti vicine restano chiuse (es. 13:30-14:30 dentro 13:00-15:00).
  // Un previsto non apre le ore chiuse: l'apertura crea una seduta già confermata, con email.
  if (error && isSlotConflictError(error) && isManager() && !planned) {
    const ok = confirm(`L'orario ${formatDateTime(dt.toISOString())} è chiuso o occupato in parte da una chiusura.\n\nVuoi aprirlo solo per questa seduta? Il resto del periodo chiuso resta chiuso.`);
    if (!ok) return;
    const res = await supabase.rpc('book_over_closed', {
      p_patient: patientId,
      p_start: dt.toISOString(),
      p_end: slotEnd.toISOString(),
      p_price: price,
    });
    error = res.error;
    if (error) {
      showToast(isSlotConflictError(error) ? 'Qui c\'è già un appuntamento o una seduta segnata: scegli un altro orario.' : 'Errore nell\'apertura dell\'orario.', 'error');
      return;
    }
  }
  if (error) {
    showToast(isSlotConflictError(error) ? 'Questo orario è già occupato.' : 'Errore nella creazione della prenotazione.', 'error');
    return;
  }
  const saved = 'Previsto salvato: confermalo quando hai l\'ok.';
  showToast(!planned ? 'Prenotazione creata e confermata.'
    : notInvited ? `${saved} Nessun invito spedito: per entrare userà «Primo accesso».` : saved, 'ok');
  closeNewApptModal();
  render();
}

export function wireAppointmentModal() {
  qs('#newApptBtn')?.addEventListener('click', () => openNewApptModal());
  qs('#newApptDateInput').addEventListener('change', updateNewApptMetaPreview);
  qs('#newApptTimeInput').addEventListener('change', updateNewApptMetaPreview);
  qs('#newApptCloseBtn').onclick = closeNewApptModal;
  qs('#newApptConfirmBtn').onclick = createManualAppointment;
  qs('#newApptCloseSlotBtn').onclick = closeSlot;
  qs('#newPatientToggleBtn').onclick = () => setNewPatientMode(!newPatientMode);
  qs('#apptDetailCloseBtn').onclick = closeApptDetail;
  qs('#apptMoveBtn').onclick = () => {
    if (!activeApptEntry) return;
    movingApptId = activeApptEntry.id;
    qs('#apptDetailOverlay').style.display = 'none';
    qs('#moveBanner').style.display = 'flex';
    render();
  };
  qs('#moveCancelBtn').onclick = () => {
    movingApptId = null;
    qs('#moveBanner').style.display = 'none';
    render();
  };
  qs('#apptCancelBtn').onclick = async () => {
    if (!activeApptEntry) return;
    const entry = activeApptEntry;
    if (entry.status === 'previsto') { if (await removePlanned(entry)) closeApptDetail(); return; }
    await updateStatus(entry.id, 'annullato');
    closeApptDetail();
  };
  qs('#apptConfirmBtn').onclick = async () => {
    if (activeApptEntry && await confirmPlanned(activeApptEntry)) closeApptDetail();
  };
  qs('#apptSaveTreatmentBtn').onclick = async () => {
    if (!activeApptEntry) return;
    const { session } = getState();
    const treatmentText = qs('#apptTreatmentText').value;
    const priceRaw = qs('#apptPriceInput').value.trim();
    const price = priceRaw === '' ? null : Number(priceRaw);
    const [r1, r2] = await Promise.all([
      supabase.from('appointment_notes').upsert({
        appointment_id: activeApptEntry.id,
        treatment_text: treatmentText,
        updated_at: new Date().toISOString(),
        updated_by: session.user.id,
      }),
      supabase.from('appointments').update({ price }).eq('id', activeApptEntry.id),
    ]);
    if (r1.error || r2.error) { showToast('Errore nel salvataggio.', 'error'); return; }
    showToast('Scheda di trattamento salvata.', 'ok');
    closeApptDetail();
    render();
  };
}
