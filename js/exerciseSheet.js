// Scheda degli esercizi in un unico PDF: grande, con i disegni, pensata per essere stampata
// o salvata come PDF dalla finestra di stampa (Mac, Windows, iPhone, Android).
// Nessuna libreria: si disegna la scheda in un livello a tutto schermo e si stampa quello.
import { figureHtmlForName } from './exerciseFigures.js';
import { escapeHtml, showToast } from './ui.js';
import { phaseLabel } from './exerciseLibrary.js';
import { isReserve, daysLabel } from './schedule.js';

const MARK = { fisio: 'Da fare con il fisioterapista', no: 'Non ancora: per ora non farlo' };
const LABEL = { ok: 'Puoi farlo', fisio: 'Con il fisioterapista', no: 'Non ancora' };
const ICON = {
  ok: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#1a7f43"/><path d="M10 21l7 7 13-15" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  fisio: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#b85c00"/><circle cx="14" cy="15" r="5" fill="#fff"/><circle cx="27" cy="15" r="5" fill="#fff"/><path d="M5 31c0-6 4-9 9-9s9 3 9 9zM22 23c1.5-.7 3-1 5-1 5 0 8 3 8 9H25c0-3.500-1-6-3-8z" fill="#fff"/></svg>',
  no: '<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#c81e1e"/><path d="M12 12l16 16M28 12L12 28" stroke="#fff" stroke-width="5.500" stroke-linecap="round"/></svg>',
};
export const DEFAULT_NOTE = 'Fai gli esercizi almeno una volta al giorno, tutti i giorni.\nIl momento migliore è vicino a quando ti alzi, così prepari il corpo al carico degli sforzi della giornata.\nSe vuoi ripeterli, un altro momento ideale è il primo pomeriggio.';
export const DEFAULT_WARNING = 'Fermati se un esercizio aumenta molto il dolore, e parlane con il fisioterapista.';

// Lo stato sta nelle note dell'esercizio, così lo vede anche il paziente nell'app.
export function sheetStatus(ex) {
  const n = (ex.notes || '').trim().toLowerCase();
  if (n.startsWith('non ancora')) return 'no';
  if (n.startsWith('da fare con il fisioterapista')) return 'fisio';
  return 'ok';
}

// "8 per lato" + 2 serie + "tenuta 5 s" -> parole semplici
export function sheetDose(ex) {
  const reps = String(ex.reps || '').trim();
  const main = /^\d+(\s+per\s+\S+)?$/.test(reps) ? reps.replace(/^(\d+)/, '$1 volte') : reps;
  const load = String(ex.load || '').trim();
  const hold = load.match(/^tenuta\s+(\d+)\s*s$/i);
  const extra = [
    Number(ex.sets) > 1 ? `${ex.sets} serie` : '',
    hold ? `tieni ${hold[1]} secondi` : (load && !/^(nessuno|peso del corpo|peso della gamba)$/i.test(load) ? load : ''),
  ].filter(Boolean).join(' · ');
  return { main, extra };
}

function card(ex, n, status, showFrequency) {
  const figure = figureHtmlForName(ex.name);
  const { main, extra } = sheetDose(ex);
  const when = showFrequency ? [ex.frequency, ex.days?.length ? daysLabel(ex.days) : ''].filter(Boolean).join(' · ') : '';
  return `<article class="sx sx-${status}">
    <header><span class="sx-num">${n}</span><h3>${escapeHtml(ex.name)}</h3><span class="sx-state">${ICON[status]}<b>${LABEL[status]}</b></span></header>
    <div class="sx-row${figure ? '' : ' sx-nofig'}">
      ${figure ? `<div class="sx-pic">${figure}${status === 'no' ? '<svg class="sx-cross" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="M8 4L92 36M92 4L8 36" stroke="#c81e1e" stroke-width="5" vector-effect="non-scaling-stroke" opacity=".75"/></svg>' : ''}</div>` : ''}
      <div class="sx-txt">
        ${status === 'no' ? '<p class="sx-dose">Per ora non farlo</p>' : (main || extra) ? `<p class="sx-dose"><strong>${escapeHtml(main)}</strong>${extra ? ` · ${escapeHtml(extra)}` : ''}</p>` : ''}
        ${when && status !== 'no' ? `<p class="sx-when">${escapeHtml(when)}</p>` : ''}
        ${ex.description ? `<p>${escapeHtml(ex.description)}</p>` : ''}
      </div>
    </div>
  </article>`;
}

const paragraphs = (text) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => `<p>${escapeHtml(l)}</p>`).join('');

export function sheetHtml({ patientName, items, note, warning, showFrequency }) {
  const today = new Date().toLocaleDateString('it-IT', { day: 'numeric', month: 'long', year: 'numeric' });
  const used = new Set(items.map((i) => i.status));
  return `<div class="sx-top"><h1>Scheda esercizi di ${escapeHtml(patientName || '')}</h1><p>Preparata dal fisioterapista Simone Ruggieri · ${today}</p></div>
    <div class="sx-legend">${['ok', 'fisio', 'no'].filter((s) => used.has(s)).map((s) => `<span>${ICON[s]}${LABEL[s]}</span>`).join('')}</div>
    ${items.map((i, idx) => card(i.ex, idx + 1, i.status, showFrequency)).join('')}
    ${note?.trim() ? `<div class="sx-note"><h2>Note</h2>${paragraphs(note)}</div>` : ''}
    ${warning?.trim() ? `<div class="sx-warn">${paragraphs(warning)}</div>` : ''}`;
}

function layer(inner) {
  closeLayer();
  const box = document.createElement('div');
  box.className = 'sheet-layer';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.innerHTML = inner;
  document.body.appendChild(box);
  document.body.classList.add('sheet-open');
  // con il tasto indietro cambia schermata: la scheda non deve restarci sopra
  window.addEventListener('hashchange', closeLayer, { once: true });
  return box;
}

function closeLayer() {
  document.querySelector('.sheet-layer')?.remove();
  document.body.classList.remove('sheet-open');
}

export function showSheet(options) {
  if (!options.items.length) { showToast('Scegli almeno un esercizio.', 'error'); return; }
  const box = layer(`<div class="sheet-tools">
      <button type="button" class="sx-btn sx-main" data-sx-print>Stampa o salva PDF</button>
      <button type="button" class="sx-btn" data-sx-close>Chiudi</button>
      <p>Per avere il file: nella finestra di stampa scegli <b>Salva come PDF</b>. Su iPhone tocca poi il tasto Condividi.</p>
    </div>
    <div class="sheet-page">${sheetHtml(options)}</div>`);
  box.querySelector('[data-sx-close]').onclick = closeLayer;
  box.querySelector('[data-sx-print]').onclick = () => {
    // il nome del file proposto dalla finestra di stampa è il titolo della pagina
    const title = document.title;
    document.title = `Scheda esercizi - ${options.patientName || ''}`;
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  };
}

// Per il paziente: la scheda con quello che ha in programma, senza passaggi.
export function openOwnSheet(patientName, exercises) {
  const list = exercises.filter((ex) => !isReserve(ex));
  showSheet({
    patientName,
    items: list.map((ex) => ({ ex, status: sheetStatus(ex) })),
    note: list.some((ex) => ex.days?.length) ? '' : DEFAULT_NOTE,
    warning: DEFAULT_WARNING,
    showFrequency: list.some((ex) => ex.days?.length),
  });
}

// Per il fisioterapista: sceglie fasi, stato di ogni esercizio e note prima di creare il PDF.
// onStatus(ex, note) salva lo stato scelto nelle note dell'esercizio (se sono libere).
export function openSheetBuilder(patientName, exercises, onStatus) {
  const phases = [...new Set(exercises.map((ex) => ex.phase || ''))];
  const hasPlan = exercises.some((ex) => ex.days?.length);
  const box = layer(`<form class="sheet-form">
    <h2>Scheda PDF · ${escapeHtml(patientName || '')}</h2>
    <fieldset><legend>Fasi da mettere</legend>${phases.map((p) => `<label class="sx-check"><input type="checkbox" data-sx-phase="${escapeHtml(p)}" checked> ${escapeHtml(phaseLabel(p) || 'Senza fase')}</label>`).join('')}</fieldset>
    <fieldset><legend>Esercizi</legend>${exercises.map((ex, i) => `<label class="sx-pick" data-sx-row="${escapeHtml(ex.phase || '')}"><span>${escapeHtml(ex.name)}</span>
      <select data-sx-status="${i}">${[['ok', 'Puoi farlo'], ['fisio', 'Con il fisioterapista'], ['no', 'Non ancora'], ['skip', 'Non mettere']].map(([v, l]) => `<option value="${v}"${v === sheetStatus(ex) ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`).join('')}</fieldset>
    <label class="sx-check"><input type="checkbox" data-sx-freq${hasPlan ? ' checked' : ''}> Scrivi la frequenza e i giorni di ogni esercizio</label>
    <label class="sx-area">Note in fondo<textarea data-sx-note rows="5">${escapeHtml(DEFAULT_NOTE)}</textarea></label>
    <label class="sx-area">Quando fermarsi<textarea data-sx-warning rows="3">${escapeHtml(DEFAULT_WARNING)}</textarea></label>
    <div class="sx-actions"><button type="submit" class="sx-btn sx-main">Crea la scheda</button><button type="button" class="sx-btn" data-sx-close>Chiudi</button></div>
  </form>`);
  const form = box.querySelector('form');
  form.querySelector('[data-sx-close]').onclick = closeLayer;
  form.querySelectorAll('[data-sx-phase]').forEach((c) => {
    c.onchange = () => form.querySelectorAll('[data-sx-row]').forEach((row) => { if (row.dataset.sxRow === c.dataset.sxPhase) row.hidden = !c.checked; });
  });
  form.onsubmit = (e) => {
    e.preventDefault();
    const items = [];
    exercises.forEach((ex, i) => {
      const select = form.querySelector(`[data-sx-status="${i}"]`);
      const status = select.value;
      if (select.closest('[data-sx-row]').hidden || status === 'skip') return;
      items.push({ ex, status });
      const free = !ex.notes || Object.values(MARK).includes(ex.notes.trim());
      if (onStatus && free && status !== sheetStatus(ex)) onStatus(ex, MARK[status] || null);
    });
    showSheet({
      patientName,
      items,
      note: form.querySelector('[data-sx-note]').value,
      warning: form.querySelector('[data-sx-warning]').value,
      showFrequency: form.querySelector('[data-sx-freq]').checked,
    });
  };
}
