// Calendari e agenda, nei due versi: le ore occupate nei calendari (Google, Apple, Outlook)
// si chiudono da sole, e le sedute si vedono nei calendari con l'indirizzo iCal del sito.
import { supabase } from './supabaseClient.js';
import { SUPABASE_URL } from './config.js';
import { qs, escapeHtml, showToast } from './ui.js';
import { render as renderAgenda } from './agenda.js';

let overlay = null;

function build() {
  overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.style.display = 'none';
  overlay.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-label="Calendario automatico">
    <button type="button" class="modal-close" aria-label="Chiudi">✕</button>
    <p class="label">chiusure automatiche</p>
    <h3 class="heading-lg" style="font-size:21px;">Calendari collegati</h3>
    <p class="text-dim" style="font-size:13px; line-height:1.6; margin:8px 0 14px;">Quello che è occupato nel calendario diventa chiuso in agenda, ogni 30 minuti, per i prossimi 60 giorni. Le prenotazioni non si toccano. Se riapri un'ora a mano, resta aperta.</p>
    <div id="calFeeds"></div>
    <details style="margin-top:14px;">
      <summary style="cursor:pointer;">Collega un calendario</summary>
      <p class="text-dim" style="font-size:12.5px; line-height:1.6; margin:8px 0;">Google Calendar dal computer: Impostazioni, scegli il calendario, «Integra calendario», copia <strong>Indirizzo segreto in formato iCal</strong>. Chi ha quell'indirizzo può leggere il calendario: incollalo solo qui.</p>
      <input type="text" id="calLabel" placeholder="Nome (es. Turni)" maxlength="40" style="width:100%; margin-bottom:8px;">
      <input type="password" id="calUrl" placeholder="https://calendar.google.com/calendar/ical/…" autocomplete="off" style="width:100%; margin-bottom:8px;">
      <label style="display:flex; gap:8px; font-size:13px; margin-bottom:10px;"><input type="checkbox" id="calAllDay"> Chiudi anche gli eventi di un giorno intero senza «mattina» o «pomeriggio» (ferie)</label>
      <button type="button" class="btn btn-primary btn-small" id="calAdd">Collega</button>
    </details>
    <button type="button" class="btn btn-ghost btn-small" id="calNow" style="margin-top:14px;">Aggiorna ora</button>
    <p id="calStatus" role="status" class="text-dim" style="font-size:13px; margin-top:10px;"></p>
    <h3 class="heading-lg" style="font-size:18px; margin-top:22px;">Le sedute nei tuoi calendari</h3>
    <p class="text-dim" style="font-size:13px; line-height:1.6; margin:8px 0 12px;">Apple Calendar, Google Calendar e Notion Calendar mostrano le sedute del sito con nome e iniziale del cognome. Chi ha l'indirizzo le può leggere: non condividerlo.</p>
    <div id="calExport"></div>
  </div>`;
  overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('.modal-close')) overlay.style.display = 'none'; });
  document.body.appendChild(overlay);
  overlay.querySelector('#calAdd').onclick = add;
  overlay.querySelector('#calNow').onclick = sync;
}

async function list() {
  const box = qs('#calFeeds');
  const { data, error } = await supabase.from('calendar_feeds').select('id, label, last_sync, last_error').order('created_at');
  if (error) { box.innerHTML = '<p class="text-dim">Non riesco a leggere i calendari.</p>'; return; }
  box.innerHTML = data.length ? data.map((f) => `<div style="display:flex; justify-content:space-between; gap:10px; align-items:center; padding:8px 0; border-bottom:1px solid var(--line);">
      <div><strong>${escapeHtml(f.label)}</strong><div class="text-dim" style="font-size:12px;">${f.last_error ? `Errore: ${escapeHtml(f.last_error)}` : f.last_sync ? `Aggiornato ${new Date(f.last_sync).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Non ancora letto'}</div></div>
      <button type="button" class="btn btn-ghost btn-small" data-cal-remove="${f.id}">Scollega</button></div>`).join('')
    : '<p class="text-dim">Nessun calendario collegato.</p>';
  box.querySelectorAll('[data-cal-remove]').forEach((b) => {
    b.onclick = async () => {
      if (!window.confirm('Scollegare questo calendario? Le ore chiuse da lui verranno riaperte.')) return;
      const { error: err } = await supabase.from('calendar_feeds').delete().eq('id', b.dataset.calRemove);
      if (err) { showToast('Non riesco a scollegarlo.', 'error'); return; }
      await sync();
    };
  });
}

async function add() {
  const label = qs('#calLabel').value.trim();
  const url = qs('#calUrl').value.trim().replace(/^webcal:/i, 'https:');
  if (!label || !/^https:\/\/\S+/.test(url)) { showToast('Scrivi un nome e incolla l\'indirizzo iCal.', 'error'); return; }
  const { error } = await supabase.from('calendar_feeds').insert({ label, url, close_all_day: qs('#calAllDay').checked });
  if (error) { showToast('Non riesco a salvare il calendario.', 'error'); return; }
  qs('#calLabel').value = ''; qs('#calUrl').value = '';
  await sync();
}

async function sync() {
  const status = qs('#calStatus');
  const btn = qs('#calNow');
  btn.disabled = true;
  status.textContent = 'Sto leggendo i calendari…';
  const { data, error } = await supabase.functions.invoke('sync-calendar', { body: {} });
  btn.disabled = false;
  if (error) status.textContent = 'Aggiornamento non riuscito, riprova.';
  else status.textContent = data.errors?.length ? `Da controllare: ${data.errors.join('; ')}` : `Fatto: ${data.added} ore chiuse, ${data.removed} riaperte.`;
  await list();
  renderAgenda();
}

// Indirizzo iCal del sito: i due pulsanti aprono direttamente l'iscrizione nel calendario.
async function exportSection() {
  const box = qs('#calExport');
  const { data, error } = await supabase.from('calendar_export').select('token').order('created_at', { ascending: false }).limit(1);
  if (error) { box.innerHTML = '<p class="text-dim">Non riesco a leggere l\'indirizzo.</p>'; return; }
  if (!data.length) {
    box.innerHTML = '<button type="button" class="btn btn-primary btn-small" data-cal-new>Crea l\'indirizzo</button>';
  } else {
    const https = `${SUPABASE_URL}/functions/v1/calendar-feed?t=${data[0].token}`;
    const webcal = https.replace(/^https:/, 'webcal:');
    box.innerHTML = `<div style="display:flex; gap:8px; flex-wrap:wrap;">
      <a class="btn btn-primary btn-small" href="${webcal}">Aggiungi ad Apple Calendar</a>
      <a class="btn btn-primary btn-small" href="https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}" target="_blank" rel="noopener">Aggiungi a Google e Notion</a>
      <button type="button" class="btn btn-ghost btn-small" data-cal-copy>Copia indirizzo</button>
      <button type="button" class="btn btn-ghost btn-small" data-cal-new>Cambia indirizzo</button></div>
      <p class="text-dim" style="font-size:12px; margin-top:8px;">Apple aggiorna ogni 15 minuti circa; Google può impiegare diverse ore.</p>`;
    box.querySelector('[data-cal-copy]').onclick = async () => {
      try { await navigator.clipboard.writeText(https); showToast('Indirizzo copiato.', 'ok'); }
      catch { showToast('Non riesco a copiarlo.', 'error'); }
    };
  }
  box.querySelector('[data-cal-new]').onclick = async () => {
    if (data.length) {
      if (!window.confirm('Cambiare indirizzo? I calendari già collegati smetteranno di aggiornarsi.')) return;
      const { error: delErr } = await supabase.from('calendar_export').delete().not('id', 'is', null);
      if (delErr) { showToast('Non riesco a cambiarlo.', 'error'); return; }
    }
    const { error: insErr } = await supabase.from('calendar_export').insert({});
    if (insErr) showToast('Non riesco a crearlo.', 'error');
    await exportSection();
  };
}

// Il pulsante sta accanto a quello dei turni (visibile solo al titolare).
export function wireCalendarSync() {
  const anchor = qs('#shiftSyncOpenBtn');
  if (!anchor || qs('#calendarSyncBtn')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'calendarSyncBtn';
  button.className = 'btn btn-ghost btn-small admin-only';
  button.textContent = 'Calendario automatico';
  anchor.parentNode.insertBefore(button, anchor);
  button.onclick = () => {
    if (!overlay) build();
    overlay.style.display = 'flex';
    qs('#calStatus').textContent = '';
    list();
    exportSection();
  };
}
