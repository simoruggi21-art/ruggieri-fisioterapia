// Agenda dello studio per lo staff: calendario a tutta larghezza con gli altri calendari,
// creazione al clic o dalla barra dei comandi, spostamento trascinando, «Annulla» dopo ogni
// azione. I pazienti continuano a usare la griglia di agenda.js.
import { supabase } from './supabaseClient.js';
import { isManager } from './state.js';
import { qs, el, showToast, escapeHtml } from './ui.js';
import { openApptDetail, openNewApptModal, closeApptDetail, render as renderAgenda } from './agenda.js';
import {
  addDays, mondayOf, startOfDay, sameDay, minutesOf, atMinutes, snap, hhmm,
  layoutDay, findConflicts, parseCommand,
} from './agendaLogic.js';

const LAYERS = [
  ['seduta', 'Sedute'], ['forse', 'In forse'], ['chiuso', 'Orari chiusi'],
  ['fisioroute', 'Fisioroute'], ['fijlkam', 'FIJLKAM'], ['cooperativa', 'Cooperativa'],
  ['sport', 'Sport'], ['personale', 'Personale'],
];
const PX = 0.9;               // pixel per minuto
const PHONE = 760;

let anchor = startOfDay(new Date());
let view = 'week';
let events = [];
let patients = [];
let externalReady = true;
let pending = 0;
let range = { start: 7 * 60, end: 22 * 60 };
let drawn = 0;                // numero dell'ultimo caricamento: quelli superati si scartano
let wired = false;
let scrolled = false;
let lastPointer = 'mouse';
let armed = '';               // comando in attesa del secondo Invio perché avvisa il paziente

const hidden = new Set((() => { try { return JSON.parse(localStorage.getItem('agendaHidden') || '[]'); } catch { return []; } })());
const isPhone = () => window.innerWidth < PHONE;
const mode = () => (isPhone() ? 'day' : view);
const days = () => (mode() === 'day' ? [startOfDay(anchor)] : Array.from({ length: 7 }, (_, i) => addDays(mondayOf(anchor), i)));
const dateInput = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromInputs = (date, time) => {
  if (!date || !time) return null;
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi);
};
const long = (d) => d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
const shortName = (name) => {
  const [first, ...rest] = String(name || 'Paziente').trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first;
};
// Il database manda le email di conferma e annullamento a chi ha un indirizzo e non le ha spente.
const willEmail = (p) => !!p?.email && p.appointment_emails !== false;
const isClash = (e) => e?.code === '23505' || e?.code === '23P01';
const smsHref = (phone, start) => {
  const text = `Studio Ruggieri: appuntamento ${long(start)} alle ${hhmm(start)}. Simone`;
  return `sms:${String(phone).replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(text)}`;
};

export function step(delta) {
  anchor = addDays(anchor, delta * (mode() === 'day' ? 1 : 7));
  renderAgenda();
}

export function today() {
  anchor = startOfDay(new Date());
  scrolled = false;
  renderAgenda();
}

/* ---------- dati ---------- */

async function load() {
  const list = days();
  const from = list[0];
  const to = addDays(list[list.length - 1], 1);
  const [avail, detail, external, blocked, people, waiting] = await Promise.all([
    supabase.from('appointment_availability').select('*').gte('slot_start', from.toISOString()).lt('slot_start', to.toISOString()),
    supabase.from('appointments')
      .select('id, patient_id, slot_start, slot_end, status, price, closure_uid, reminder_24h_sent, reminder_6h_sent, profiles(full_name, phone, email, appointment_emails)')
      .gte('slot_start', from.toISOString()).lt('slot_start', to.toISOString())
      .not('status', 'in', '(rifiutato,annullato)'),
    supabase.from('agenda_events').select('*').lt('starts_at', to.toISOString()).gt('ends_at', from.toISOString()),
    supabase.from('blocked_periods').select('*').lte('starts_on', dateInput(addDays(to, -1))).gte('ends_on', dateInput(from)),
    supabase.from('profiles').select('id, full_name, email, phone, appointment_emails').eq('role', 'patient').order('full_name'),
    supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('status', 'richiesto').gte('slot_start', new Date().toISOString()),
  ]);

  // Senza queste due letture l'agenda mentirebbe mostrando ore libere: meglio dirlo.
  if (detail.error) throw detail.error;

  const rows = new Map();
  (avail.data || []).forEach((r) => rows.set(+new Date(r.slot_start), { ...r, detailed: false }));
  (detail.data || []).forEach((r) => rows.set(+new Date(r.slot_start), { ...r, detailed: true }));

  const out = [];
  for (const r of rows.values()) {
    const kind = r.status === 'chiuso' ? 'chiuso' : r.status === 'richiesto' ? 'forse' : 'seduta';
    out.push({
      id: r.id, kind, start: new Date(r.slot_start), end: new Date(r.slot_end), row: r,
      title: kind === 'chiuso' ? 'Chiuso' : r.detailed ? shortName(r.profiles?.full_name) : 'Occupato',
    });
  }
  for (const r of external.data || []) {
    out.push({ id: r.id, kind: r.calendar, title: r.title, start: new Date(r.starts_at), end: new Date(r.ends_at), allDay: r.all_day, external: true });
  }
  for (const r of blocked.data || []) {
    const start = fromInputs(r.starts_on, '00:00');
    out.push({ id: `blocco-${r.id}`, kind: 'chiuso', title: r.reason || 'Chiuso', start, end: addDays(fromInputs(r.ends_on, '00:00'), 1), allDay: true, blocked: true });
  }

  return {
    events: mergeClosures(out),
    patients: people.data || [],
    externalReady: !external.error,
    pending: waiting.count || 0,
  };
}

// Le chiusure arrivano a pezzi di mezz'ora o un'ora: attaccate diventano un blocco solo.
function mergeClosures(list) {
  const closed = list.filter((e) => e.kind === 'chiuso' && !e.allDay).sort((a, b) => a.start - b.start);
  const merged = [];
  for (const c of closed) {
    const last = merged[merged.length - 1];
    if (last && sameDay(last.start, c.start) && +c.start <= +last.end) {
      if (c.end > last.end) last.end = c.end;
      last.rows.push(c.row);
    } else merged.push({ ...c, rows: [c.row] });
  }
  return [...list.filter((e) => !(e.kind === 'chiuso' && !e.allDay)), ...merged];
}

/* ---------- disegno ---------- */

export async function render() {
  const root = qs('#agendaPro');
  if (!root) return;
  wire();
  const mine = ++drawn;
  let data;
  try {
    data = await load();
  } catch (err) {
    console.error(err);
    showToast('Non riesco a leggere l\'agenda: quello che vedi potrebbe non essere aggiornato.', 'error');
    return;
  }
  if (mine !== drawn) return;
  ({ events, patients, externalReady, pending } = data);
  draw();
}

function visible() {
  return events.filter((e) => !hidden.has(e.kind));
}

function draw() {
  const list = days();
  const shown = visible();
  const conflicts = findConflicts(shown.filter((e) => list.some((d) => sameDay(e.start, d))));
  const clashing = new Set(conflicts.filter((c) => c.type === 'lavoro').flatMap((c) => [c.a, c.b]));

  const timed = shown.filter((e) => !e.allDay);
  range = {
    start: Math.min(7 * 60, ...timed.map((e) => Math.floor(minutesOf(e.start) / 60) * 60)),
    end: Math.max(22 * 60, ...timed.map((e) => (sameDay(e.start, e.end) ? Math.ceil(minutesOf(e.end) / 60) * 60 : 24 * 60))),
  };

  qs('#agTitle').textContent = anchor.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
  const label = qs('#weekLabel');
  if (label) {
    label.textContent = mode() === 'day'
      ? anchor.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })
      : `${list[0].getDate()} ${list[0].toLocaleDateString('it-IT', { month: 'short' })} – ${list[6].getDate()} ${list[6].toLocaleDateString('it-IT', { month: 'short' })}`;
  }
  document.querySelectorAll('[data-ag-view]').forEach((b) => b.classList.toggle('on', b.dataset.agView === mode()));

  drawHead(list, shown);
  drawGrid(list, shown, clashing);
  drawSide(list, conflicts);

  const scroller = qs('#agScroll');
  if (!scrolled && scroller.clientHeight) {
    scroller.scrollTop = (8 * 60 - range.start) * PX - 8;
    scrolled = true;
  }
}

function drawHead(list, shown) {
  const head = qs('#agHead');
  head.innerHTML = '';
  head.style.setProperty('--days', list.length);

  const strip = qs('#agStrip');
  strip.innerHTML = '';
  if (mode() === 'day') {
    const monday = mondayOf(anchor);
    for (let i = 0; i < 7; i++) {
      const d = addDays(monday, i);
      const b = el('button', `ag-chip${sameDay(d, anchor) ? ' on' : ''}${sameDay(d, new Date()) ? ' today' : ''}`);
      b.type = 'button';
      b.innerHTML = `<span>${d.toLocaleDateString('it-IT', { weekday: 'short' })}</span><b>${d.getDate()}</b>`;
      b.onclick = () => { anchor = d; renderAgenda(); };
      strip.appendChild(b);
    }
  }

  head.appendChild(el('div', 'ag-gutter'));
  for (const d of list) {
    const cell = el('button', `ag-day${sameDay(d, new Date()) ? ' today' : ''}`);
    cell.type = 'button';
    cell.innerHTML = `<span>${d.toLocaleDateString('it-IT', { weekday: 'short' })}</span><b>${d.getDate()}</b>`;
    cell.onclick = () => { anchor = d; view = view === 'day' ? 'week' : 'day'; renderAgenda(); };
    head.appendChild(cell);
  }
  head.appendChild(el('div', 'ag-gutter'));
  for (const d of list) {
    const cell = el('div', 'ag-allday');
    const next = addDays(d, 1);
    shown.filter((e) => e.allDay && e.start < next && e.end > d).forEach((e) => {
      const chip = el('div', `ag-pill k-${e.kind}`, e.title);
      chip.title = e.title;
      cell.appendChild(chip);
    });
    head.appendChild(cell);
  }
}

function place(node, start, end) {
  const top = (minutesOf(start) - range.start) * PX;
  const minutes = Math.max(20, (end - start) / 60000);
  node.style.top = `${top}px`;
  node.style.height = `${minutes * PX - 2}px`;
}

function drawGrid(list, shown, clashing) {
  const grid = qs('#agGrid');
  grid.innerHTML = '';
  grid.style.setProperty('--days', list.length);
  grid.style.setProperty('--hour', `${60 * PX}px`);
  const height = (range.end - range.start) * PX;

  const gutter = el('div', 'ag-gutter');
  gutter.style.height = `${height}px`;
  for (let m = range.start; m < range.end; m += 60) {
    const t = el('span', 'ag-hour', `${m / 60}:00`);
    t.style.top = `${(m - range.start) * PX}px`;
    gutter.appendChild(t);
  }
  grid.appendChild(gutter);

  for (const d of list) {
    const col = el('div', `ag-col${sameDay(d, new Date()) ? ' today' : ''}`);
    col.style.height = `${height}px`;
    col.dataset.day = d.getTime();
    const next = addDays(d, 1);
    if (shown.some((e) => e.blocked && e.start < next && e.end > d)) col.classList.add('blocked');

    const ofDay = shown.filter((e) => !e.allDay && sameDay(e.start, d));
    for (const e of ofDay.filter((x) => x.kind === 'chiuso')) {
      const block = el('div', 'ag-closed');
      place(block, e.start, e.end);
      block.appendChild(el('span', '', 'Chiuso'));
      block.dataset.id = e.id;
      col.appendChild(block);
    }
    for (const { event, lane, lanes } of layoutDay(ofDay.filter((x) => x.kind !== 'chiuso'))) {
      const node = el('div', `ag-ev k-${event.kind}${clashing.has(event) ? ' clash' : ''}${event.end < new Date() ? ' past' : ''}`);
      place(node, event.start, event.end);
      node.style.left = `calc(${(lane / lanes) * 100}% + 1px)`;
      node.style.width = `calc(${100 / lanes}% - 3px)`;
      node.dataset.id = event.id;
      node.tabIndex = 0;
      node.title = `${event.title} · ${hhmm(event.start)}–${hhmm(event.end)}`;
      node.appendChild(el('b', '', event.title));
      node.appendChild(el('span', '', `${hhmm(event.start)}–${hhmm(event.end)}`));
      if (canDrag(event)) node.appendChild(el('i', 'ag-resize'));
      node.onkeydown = (k) => { if (k.key === 'Enter') openEvent(event, node); };
      col.appendChild(node);
    }
    if (sameDay(d, new Date())) {
      const now = minutesOf(new Date());
      if (now > range.start && now < range.end) {
        const line = el('div', 'ag-now');
        line.style.top = `${(now - range.start) * PX}px`;
        col.appendChild(line);
      }
    }
    grid.appendChild(col);
  }
}

function drawSide(list, conflicts) {
  const mini = qs('#agMini');
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const gridStart = mondayOf(first);
  mini.innerHTML = '<div class="ag-mini-head"><button type="button" data-m="-1" aria-label="Mese precedente">‹</button>'
    + `<b>${first.toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })}</b>`
    + '<button type="button" data-m="1" aria-label="Mese successivo">›</button></div><div class="ag-mini-grid"></div>';
  const cells = mini.querySelector('.ag-mini-grid');
  'LMMGVSD'.split('').forEach((c) => cells.appendChild(el('span', 'ag-mini-dow', c)));
  for (let i = 0; i < 42; i++) {
    const d = addDays(gridStart, i);
    const b = el('button', [
      d.getMonth() === first.getMonth() ? '' : 'out',
      list.some((x) => sameDay(x, d)) ? 'sel' : '',
      sameDay(d, new Date()) ? 'today' : '',
    ].join(' ').trim(), String(d.getDate()));
    b.type = 'button';
    b.onclick = () => { anchor = d; renderAgenda(); };
    cells.appendChild(b);
  }
  mini.querySelectorAll('[data-m]').forEach((b) => {
    b.onclick = () => { anchor = new Date(anchor.getFullYear(), anchor.getMonth() + Number(b.dataset.m), 1); renderAgenda(); };
  });

  const layers = qs('#agLayers');
  layers.innerHTML = '';
  for (const [kind, name] of LAYERS) {
    const row = el('label', `ag-layer k-${kind}`);
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = !hidden.has(kind);
    box.onchange = () => {
      if (box.checked) hidden.delete(kind); else hidden.add(kind);
      localStorage.setItem('agendaHidden', JSON.stringify([...hidden]));
      draw();
    };
    row.append(box, el('span', '', name));
    layers.appendChild(row);
  }
  if (!externalReady) layers.appendChild(el('p', 'ag-note', 'Gli altri calendari non sono ancora collegati.'));

  const sessions = events.filter((e) => e.kind === 'seduta' && e.row?.detailed && list.some((d) => sameDay(e.start, d)));
  const maybe = events.filter((e) => e.kind === 'forse' && list.some((d) => sameDay(e.start, d))).length;
  const money = sessions.reduce((sum, e) => sum + Number(e.row.price || 0), 0);
  qs('#agSummary').innerHTML = `<div class="ag-sum"><b>${sessions.length}</b> ${sessions.length === 1 ? 'seduta' : 'sedute'}${maybe ? ` · ${maybe} in forse` : ''}`
    + (isManager() && money ? `<br><span>${money.toLocaleString('it-IT')} € previsti</span>` : '') + '</div>'
    + (pending ? `<div class="ag-sum warn"><b>${pending}</b> ${pending === 1 ? 'richiesta' : 'richieste'} da confermare</div>` : '');

  const box = qs('#agConflicts');
  box.innerHTML = '';
  if (!conflicts.length) return;
  box.appendChild(el('p', 'ag-conf-title', conflicts.length === 1 ? '1 sovrapposizione' : `${conflicts.length} sovrapposizioni`));
  for (const c of conflicts) {
    const b = el('button', `ag-conf ${c.type}`);
    b.type = 'button';
    const later = c.a.start > c.b.start ? c.a.start : c.b.start;
    b.innerHTML = `<b>${escapeHtml(long(c.a.start))} ${hhmm(later)}</b><span>${escapeHtml(c.a.title)} · ${escapeHtml(c.b.title)}</span>`;
    b.onclick = () => { qs('#agScroll').scrollTo({ top: (minutesOf(later) - range.start) * PX - 80, behavior: 'smooth' }); };
    box.appendChild(b);
  }
}

/* ---------- azioni ---------- */

function toast(message, { undo, sms } = {}) {
  document.querySelectorAll('.ag-toast').forEach((t) => t.remove());
  const t = el('div', 'ag-toast');
  t.setAttribute('role', 'status');
  t.appendChild(el('span', '', message));
  if (sms) {
    const a = el('a', '', 'Avvisa con SMS');
    a.href = sms;
    t.appendChild(a);
  }
  if (undo) {
    const b = el('button', '', 'Annulla');
    b.type = 'button';
    b.onclick = async () => { t.remove(); await undo(); renderAgenda(); };
    t.appendChild(b);
  }
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 9000);
}

async function create({ patient, start, end, forse }) {
  const row = { patient_id: patient.id, slot_start: start.toISOString(), slot_end: end.toISOString(), status: forse ? 'richiesto' : 'confermato' };
  const notified = !forse && willEmail(patient);
  let overClosed = false;
  let { data, error } = await supabase.from('appointments').insert(row).select('id').single();
  if (error && isClash(error) && isManager() && !forse) {
    if (!window.confirm(`Il ${long(start)} alle ${hhmm(start)} c'è un orario chiuso. Lo apro solo per questa seduta?`)) return false;
    ({ data, error } = await supabase.rpc('book_over_closed', { p_patient: patient.id, p_start: row.slot_start, p_end: row.slot_end, p_price: null }));
    overClosed = true;
    if (!error) data = { id: data };
  }
  if (error) {
    showToast(isClash(error) ? 'Lì c\'è già una seduta o un orario chiuso.' : `Non riesco a crearla: ${error.message}`, 'error');
    return false;
  }
  toast(`${shortName(patient.full_name)} · ${long(start)} ${hhmm(start)}${notified ? ' · email inviata' : ''}`, {
    // Dopo aver aperto una chiusura non si può tornare indietro in modo fedele: niente «Annulla».
    undo: overClosed ? null : async () => {
      const del = await supabase.from('appointments').delete().eq('id', data.id);
      if (del.error) showToast('Non riesco ad annullare.', 'error');
    },
    sms: patient.phone ? smsHref(patient.phone, start) : null,
  });
  renderAgenda();
  return true;
}

async function closeHours(start, end) {
  const { data, error } = await supabase.from('appointments')
    .insert({ patient_id: null, slot_start: start.toISOString(), slot_end: end.toISOString(), status: 'chiuso' }).select('id').single();
  if (error) {
    showToast(isClash(error) ? 'In quell\'orario c\'è già qualcosa.' : `Non riesco a chiudere: ${error.message}`, 'error');
    return false;
  }
  toast(`Chiuso ${long(start)} ${hhmm(start)}–${hhmm(end)}`, { undo: () => supabase.from('appointments').delete().eq('id', data.id) });
  renderAgenda();
  return true;
}

async function reopen(event) {
  const ids = event.rows.map((r) => r.id).filter(Boolean);
  const { error } = await supabase.from('appointments').delete().in('id', ids).eq('status', 'chiuso');
  if (error) { showToast('Non riesco a riaprire.', 'error'); return; }
  toast(`Riaperto ${long(event.start)} ${hhmm(event.start)}–${hhmm(event.end)}`, {
    undo: () => supabase.from('appointments').insert(event.rows.map((r) => ({ patient_id: null, slot_start: r.slot_start, slot_end: r.slot_end, status: 'chiuso' }))),
  });
  renderAgenda();
}

async function move(row, start, end) {
  const before = {
    slot_start: row.slot_start, slot_end: row.slot_end,
    reminder_24h_sent: row.reminder_24h_sent, reminder_6h_sent: row.reminder_6h_sent,
  };
  const changes = { slot_start: start.toISOString(), slot_end: end.toISOString(), updated_at: new Date().toISOString() };
  // Il promemoria si rimanda solo se cambia l'inizio, e solo a chi riceve le email.
  if (+start !== +new Date(row.slot_start) && row.profiles?.appointment_emails !== false) {
    changes.reminder_24h_sent = false;
    changes.reminder_6h_sent = false;
  }
  const { data, error } = await supabase.from('appointments').update(changes).eq('id', row.id).select('id');
  if (error || !data?.length) {
    showToast(isClash(error) ? 'Lì c\'è già una seduta o un orario chiuso.' : 'Non riesco a spostarla.', 'error');
    renderAgenda();
    return false;
  }
  const moved = +start !== +new Date(row.slot_start);
  toast(`${shortName(row.profiles?.full_name)} ${moved ? `spostato a ${long(start)} ${hhmm(start)}` : `ora ${hhmm(start)}–${hhmm(end)}`}`, {
    undo: async () => {
      const back = await supabase.from('appointments').update(before).eq('id', row.id);
      if (back.error) showToast('Non riesco a rimetterla com\'era.', 'error');
    },
    sms: moved && row.profiles?.phone ? smsHref(row.profiles.phone, start) : null,
  });
  renderAgenda();
  return true;
}

async function setStatus(row, status, message) {
  const { error } = await supabase.from('appointments').update({ status, updated_at: new Date().toISOString() }).eq('id', row.id);
  if (error) { showToast('Non riesco ad aggiornare l\'appuntamento.', 'error'); return false; }
  toast(message, {
    undo: async () => {
      const back = await supabase.from('appointments').update({ status: row.status }).eq('id', row.id);
      if (back.error) showToast('Non riesco a ripristinarla.', 'error');
    },
  });
  renderAgenda();
  return true;
}

export async function cancel(row) {
  const email = willEmail(row.profiles);
  if (email && !window.confirm(`Annullo la seduta di ${row.profiles.full_name}?\nRiceverà un'email di annullamento.`)) return false;
  return setStatus(row, 'annullato', `Seduta annullata${email ? ' · email inviata' : ''}`);
}

/* ---------- riquadro rapido (nuovo, chiusura, altri calendari) ---------- */

function closePop() {
  document.querySelectorAll('.ag-pop').forEach((p) => p.remove());
  document.querySelectorAll('.ag-select').forEach((s) => s.remove());
}

function pop(x, y) {
  document.querySelectorAll('.ag-pop').forEach((p) => p.remove());
  const box = el('div', 'ag-pop');
  box.setAttribute('role', 'dialog');
  document.body.appendChild(box);
  requestAnimationFrame(() => {
    if (isPhone()) return;
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(x + 12, window.innerWidth - width - 8))}px`;
    box.style.top = `${Math.max(8, Math.min(y - 20, window.innerHeight - height - 8))}px`;
  });
  return box;
}

function popCreate(start, end, x, y) {
  const box = pop(x, y);
  box.innerHTML = `
    <form>
      <input type="text" name="who" placeholder="Nome del paziente" list="agPatients" autocomplete="off" aria-label="Paziente">
      <datalist id="agPatients">${patients.map((p) => `<option value="${escapeHtml(p.full_name || p.email)}"></option>`).join('')}</datalist>
      <div class="ag-when">
        <input type="date" name="date" value="${dateInput(start)}" aria-label="Giorno">
        <input type="time" name="from" value="${hhmm(start)}" step="900" aria-label="Dalle">
        <input type="time" name="to" value="${hhmm(end)}" step="900" aria-label="Alle">
      </div>
      <label class="ag-check"><input type="checkbox" name="forse"> In forse (nessun avviso)</label>
      <p class="ag-note" data-note></p>
      <div class="ag-actions">
        <button type="submit" class="ag-btn main">Crea</button>
        <button type="button" class="ag-btn" data-close-hours>Chiudi orario</button>
        <button type="button" class="ag-btn link" data-full>Nuovo paziente</button>
      </div>
    </form>`;
  const form = box.querySelector('form');
  const { who, date, from, to, forse } = form.elements;
  const patient = () => patients.find((p) => (p.full_name || p.email) === who.value.trim())
    || parseCommand(`${who.value} oggi 9`, { patients })?.patient;
  const when = () => [fromInputs(date.value, from.value), fromInputs(date.value, to.value)];
  const refresh = () => {
    const p = patient();
    const notify = p && !forse.checked && willEmail(p);
    box.querySelector('[data-note]').textContent = notify ? `Parte l'email di conferma a ${p.full_name}.` : '';
    form.querySelector('.main').textContent = notify ? 'Crea e avvisa' : 'Crea';
  };
  form.oninput = refresh;
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const p = patient();
    const [s, e] = when();
    if (!p) { showToast('Scegli il paziente dall\'elenco.', 'error'); return; }
    if (!s || !e || e <= s) { showToast('Controlla giorno e orario.', 'error'); return; }
    form.querySelector('.main').disabled = true;
    if (await create({ patient: p, start: s, end: e, forse: forse.checked })) closePop();
    else form.querySelector('.main').disabled = false;
  };
  box.querySelector('[data-close-hours]').onclick = async () => {
    const [s, e] = when();
    if (!s || !e || e <= s) { showToast('Controlla giorno e orario.', 'error'); return; }
    if (await closeHours(s, e)) closePop();
  };
  box.querySelector('[data-full]').onclick = () => { const [s] = when(); closePop(); openNewApptModal(s || start); };
  setTimeout(() => who.focus(), 0);
}

function openEvent(event, node) {
  const r = node.getBoundingClientRect();
  if (event.external) {
    const box = pop(r.right, r.top);
    box.innerHTML = `<p class="ag-pop-title">${escapeHtml(event.title)}</p><p class="ag-note">${escapeHtml(long(event.start))} · ${hhmm(event.start)}–${hhmm(event.end)}<br>Arriva da un altro calendario.</p>`;
    return;
  }
  if (event.kind === 'chiuso') {
    const box = pop(r.left, r.top + 30);
    box.innerHTML = `<p class="ag-pop-title">Orario chiuso</p><p class="ag-note">${escapeHtml(long(event.start))} · ${hhmm(event.start)}–${hhmm(event.end)}</p>`
      + (isManager() ? '<div class="ag-actions"><button type="button" class="ag-btn main" data-open>Riapri</button></div>' : '');
    box.querySelector('[data-open]')?.addEventListener('click', () => { closePop(); reopen(event); });
    return;
  }
  if (event.row?.detailed && isManager()) openApptDetail(event.row);
}

// Parte alta della scheda dell'appuntamento: orario, conferma, telefono.
function quickPanel(row) {
  const box = qs('#apptQuick');
  if (!box) return;
  const start = new Date(row.slot_start);
  const end = new Date(row.slot_end);
  const p = row.profiles || {};
  const email = willEmail(p);
  box.innerHTML = `
    <div class="ag-when">
      <input type="date" id="qDate" value="${dateInput(start)}" aria-label="Giorno">
      <input type="time" id="qFrom" value="${hhmm(start)}" step="900" aria-label="Dalle">
      <input type="time" id="qTo" value="${hhmm(end)}" step="900" aria-label="Alle">
    </div>
    <div class="ag-actions">
      <button type="button" class="ag-btn main" id="qMove" hidden>Salva nuovo orario</button>
      ${row.status === 'richiesto' ? `<button type="button" class="ag-btn main" id="qYes">Conferma${email ? ' e avvisa' : ''}</button><button type="button" class="ag-btn" id="qNo">Rifiuta${email ? ' e avvisa' : ''}</button>` : ''}
      ${p.phone ? `<a class="ag-btn" href="tel:${escapeHtml(String(p.phone).replace(/[^\d+]/g, ''))}">Chiama</a><a class="ag-btn" href="${escapeHtml(smsHref(p.phone, start))}">SMS</a>` : ''}
    </div>`;
  const values = () => [fromInputs(qs('#qDate').value, qs('#qFrom').value), fromInputs(qs('#qDate').value, qs('#qTo').value)];
  box.oninput = () => { qs('#qMove').hidden = false; };
  qs('#qMove').onclick = async () => {
    const [s, e] = values();
    if (!s || !e || e <= s) { showToast('Controlla giorno e orario.', 'error'); return; }
    closeApptDetail();
    await move(row, s, e);
  };
  qs('#qYes')?.addEventListener('click', async () => { closeApptDetail(); await setStatus(row, 'confermato', `Richiesta confermata${email ? ' · email inviata' : ''}`); });
  qs('#qNo')?.addEventListener('click', async () => { closeApptDetail(); await setStatus(row, 'rifiutato', `Richiesta rifiutata${email ? ' · email inviata' : ''}`); });
}

/* ---------- mouse, tocco e tastiera ---------- */

const canDrag = (e) => isManager() && !!e.row?.detailed && (e.kind === 'seduta' || e.kind === 'forse');
const findEvent = (id) => events.find((e) => String(e.id) === id);
const columnAt = (x) => [...document.querySelectorAll('.ag-col')].find((c) => {
  const r = c.getBoundingClientRect();
  return x >= r.left && x < r.right;
});
const minutesAt = (col, y) => range.start + (y - col.getBoundingClientRect().top) / PX;

function dragEvent(event, node, down) {
  const resize = down.target.classList.contains('ag-resize');
  const length = (event.end - event.start) / 60000;
  const offset = minutesAt(node.parentElement, down.clientY) - minutesOf(event.start);
  let target = null;
  const onMove = (m) => {
    if (!target && Math.hypot(m.clientX - down.clientX, m.clientY - down.clientY) < 5) return;
    node.classList.add('dragging');
    const col = resize ? node.parentElement : columnAt(m.clientX) || node.parentElement;
    const day = new Date(Number(col.dataset.day));
    let start = minutesOf(event.start);
    let end = start + length;
    if (resize) end = Math.min(range.end, Math.max(start + 15, snap(minutesAt(col, m.clientY))));
    else {
      start = Math.max(range.start, Math.min(range.end - length, snap(minutesAt(col, m.clientY) - offset)));
      end = start + length;
      if (node.parentElement !== col) col.appendChild(node);
      node.style.left = '1px';
      node.style.width = 'calc(100% - 3px)';
    }
    target = { start: atMinutes(day, start), end: atMinutes(day, end) };
    place(node, target.start, target.end);
    node.querySelector('span').textContent = `${hhmm(target.start)}–${hhmm(target.end)}`;
  };
  const stop = (up) => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', stop);
    document.removeEventListener('pointercancel', stop);
    if (!target) { if (up.type === 'pointerup') openEvent(event, node); return; }
    node.classList.remove('dragging');
    if (up.type === 'pointerup' && (+target.start !== +event.start || +target.end !== +event.end)) move(event.row, target.start, target.end);
    else draw();
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', stop);
  document.addEventListener('pointercancel', stop);
}

function dragSelect(col, down) {
  const day = new Date(Number(col.dataset.day));
  const first = Math.floor(minutesAt(col, down.clientY) / 15) * 15;
  const box = el('div', 'ag-select');
  let start = first;
  let end = first + 60;
  let dragged = false;
  const paint = () => {
    place(box, atMinutes(day, start), atMinutes(day, end));
    box.textContent = `${hhmm(atMinutes(day, start))}–${hhmm(atMinutes(day, end))}`;
  };
  col.appendChild(box);
  paint();
  const onMove = (m) => {
    if (Math.abs(m.clientY - down.clientY) < 6 && !dragged) return;
    dragged = true;
    const at = snap(minutesAt(col, m.clientY));
    start = Math.min(first, at);
    end = Math.max(first + 15, at);
    paint();
  };
  const stop = (up) => {
    document.removeEventListener('pointermove', onMove);
    document.removeEventListener('pointerup', stop);
    document.removeEventListener('pointercancel', stop);
    if (up.type !== 'pointerup') { box.remove(); return; }
    popCreate(atMinutes(day, start), atMinutes(day, end), up.clientX, up.clientY);
  };
  document.addEventListener('pointermove', onMove);
  document.addEventListener('pointerup', stop);
  document.addEventListener('pointercancel', stop);
}

function command(input) {
  const parsed = parseCommand(input.value, { weekStart: mondayOf(anchor), patients });
  const hint = qs('#agCmdHint');
  if (!parsed) { hint.hidden = true; return null; }
  hint.hidden = false;
  hint.classList.toggle('error', !!parsed.error);
  if (parsed.error) { hint.textContent = parsed.error; return parsed; }
  const when = `${long(parsed.start)} ${hhmm(parsed.start)}–${hhmm(parsed.end)}`;
  if (parsed.type === 'close') hint.textContent = `Chiudo ${when} · Invio`;
  else {
    const notify = !parsed.forse && willEmail(parsed.patient);
    const what = `${parsed.patient.full_name} · ${when}${parsed.forse ? ' · in forse' : ''}`;
    hint.textContent = armed === input.value ? `${what} · Invio di nuovo: crea e manda l'email` : `${what}${notify ? ' · riceverà un\'email' : ''} · Invio`;
  }
  return parsed;
}

function wire() {
  if (wired) return;
  wired = true;
  const grid = qs('#agGrid');

  grid.addEventListener('pointerdown', (down) => {
    lastPointer = down.pointerType;
    closePop();
    if (down.pointerType !== 'mouse' || down.button !== 0) return;      // col dito si scorre: vale il tocco
    const node = down.target.closest('.ag-ev');
    const col = down.target.closest('.ag-col');
    if (node) {
      const event = findEvent(node.dataset.id);
      if (!event) return;
      down.preventDefault();
      if (canDrag(event)) dragEvent(event, node, down);
      else document.addEventListener('pointerup', () => openEvent(event, node), { once: true });
      return;
    }
    const closed = down.target.closest('.ag-closed');
    if (closed) {
      const event = findEvent(closed.dataset.id);
      if (event) document.addEventListener('pointerup', () => openEvent(event, closed), { once: true });
      return;
    }
    if (col && isManager()) { down.preventDefault(); dragSelect(col, down); }
  });

  grid.addEventListener('click', (click) => {
    if (lastPointer === 'mouse') return;
    const node = click.target.closest('.ag-ev, .ag-closed');
    if (node) {
      const event = findEvent(node.dataset.id);
      if (event) openEvent(event, node);
      return;
    }
    const col = click.target.closest('.ag-col');
    if (!col || !isManager()) return;
    const day = new Date(Number(col.dataset.day));
    const start = Math.floor(minutesAt(col, click.clientY) / 30) * 30;
    popCreate(atMinutes(day, start), atMinutes(day, start + 60), click.clientX, click.clientY);
  });

  document.querySelectorAll('[data-ag-view]').forEach((b) => {
    b.onclick = () => { view = b.dataset.agView; renderAgenda(); };
  });

  const input = qs('#agCmd');
  input.oninput = () => { armed = ''; command(input); };
  input.onkeydown = async (k) => {
    if (k.key === 'Escape') { input.value = ''; armed = ''; command(input); input.blur(); return; }
    if (k.key !== 'Enter') return;
    k.preventDefault();
    const parsed = command(input);
    if (!parsed || parsed.error) return;
    if (parsed.type === 'appt' && !parsed.forse && willEmail(parsed.patient) && armed !== input.value) {
      armed = input.value;
      command(input);
      return;
    }
    const done = parsed.type === 'close' ? await closeHours(parsed.start, parsed.end) : await create(parsed);
    if (!done) return;
    input.value = '';
    armed = '';
    command(input);
    anchor = startOfDay(parsed.start);
    renderAgenda();
  };

  document.addEventListener('keydown', (k) => {
    if (k.key === 'Escape') {
      closePop();
      // Mentre si scrive nella scheda, Esc non la chiude: si perderebbe il testo.
      if (!(k.target.closest('#apptDetailOverlay') && /^(INPUT|TEXTAREA)$/.test(k.target.tagName))) closeApptDetail();
      return;
    }
    if (k.metaKey || k.ctrlKey || k.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test(k.target.tagName)) return;
    const box = qs('#agenda').getBoundingClientRect();
    if (box.top > window.innerHeight / 2 || box.bottom < window.innerHeight / 2) return;   // non si sta guardando l'agenda
    if (k.key === 'ArrowLeft') step(-1);
    else if (k.key === 'ArrowRight') step(1);
    else if (k.key === 't') today();
    else if (k.key === 'n' && isManager()) { k.preventDefault(); input.focus(); }
  });

  document.addEventListener('pointerdown', (down) => {
    if (!down.target.closest('.ag-pop, #agGrid')) closePop();
  });

  document.addEventListener('appt:open', (e) => quickPanel(e.detail));

  let width = isPhone();
  window.addEventListener('resize', () => {
    if (isPhone() === width) return;
    width = isPhone();
    renderAgenda();
  });
}
