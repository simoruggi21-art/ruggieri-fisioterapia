// Suggerimenti di avanzamento nella scheda paziente, feedback rapido dopo la seduta e
// finestra "Perché questo esercizio". La logica sta in progressionEngine.js.
import { supabase } from './supabaseClient.js';
import { getState } from './state.js';
import { escapeHtml, showToast } from './ui.js';
import { exerciseLibrary, exerciseDose, bumpDose, phaseLabel } from './exerciseLibrary.js';
import { figureHtmlForName } from './exerciseFigures.js';
import { suggest, whyExercise, currentPhase } from './progressionEngine.js';
import { studies, studyUrl } from './studies.js';
import { isReserve } from './schedule.js';

const byId = new Map(exerciseLibrary.map((e) => [e.id, e]));
const since = (d) => new Date(Date.now() - d * 86400000).toISOString();

function ensureStyles() {
  if (document.getElementById('advisorCss')) return;
  const link = document.createElement('link');
  link.id = 'advisorCss'; link.rel = 'stylesheet'; link.href = 'css/advisor.css';
  document.head.appendChild(link);
}
// Subito: i pulsanti "Perché" compaiono anche dove il blocco dei suggerimenti non c'è.
if (typeof document !== 'undefined') ensureStyles();

// Dati che servono al motore, per uno o più pazienti (le regole di accesso del database
// restituiscono solo i pazienti che l'operatore può vedere).
export async function loadSignals(patientIds) {
  if (!patientIds.length) return new Map();
  const q = (table, cols) => supabase.from(table).select(cols).in('patient_id', patientIds);
  const [ex, ck, ef, se, di, pr] = await Promise.all([
    q('patient_exercises', '*').order('sort_order'),
    q('patient_checkins', 'patient_id, kind, answers, created_at').gte('created_at', since(21)),
    q('exercise_effort', 'patient_id, patient_exercise_id, effort, pain, created_at').gte('created_at', since(30)),
    q('session_feedback', '*').gte('created_at', since(30)),
    q('progression_dismissed', 'patient_id, key, until'),
    q('patient_protocol', 'patient_id, protocol_library_id'),
  ]);
  const failed = [ex, ck, ef, se, di, pr].find((r) => r.error);
  if (failed) throw failed.error;
  const of = (res, id) => (res.data || []).filter((r) => r.patient_id === id);
  return new Map(patientIds.map((id) => [id, {
    exercises: of(ex, id), checkins: of(ck, id), efforts: of(ef, id), sessions: of(se, id), dismissed: of(di, id),
    protocolId: of(pr, id)[0]?.protocol_library_id || null,
  }]));
}

export function studiesHtml(ids) {
  const list = ids.map((i) => (typeof i === 'string' ? studies[i] : i)).filter(Boolean);
  if (!list.length) return '<p class="text-dim">Regola di buon senso clinico: nessuno studio specifico collegato.</p>';
  return `<ul class="adv-studies">${list.map((s) => `<li>
    <a href="${studyUrl(s)}" target="_blank" rel="noopener">${escapeHtml(s.title)}</a>
    <span class="text-dim">${escapeHtml(s.journal || '')}, ${s.year} · PubMed ${s.pmid}</span>
    <p>${escapeHtml(s.note || '')}${s.limit ? ` <span class="text-dim">Limite: ${escapeHtml(s.limit)}</span>` : ''}</p>
  </li>`).join('')}</ul>`;
}

// ---------- finestra "Perché questo esercizio" ----------
export function openWhy(name, protocolId = null, { forPatient = false } = {}) {
  ensureStyles();
  const why = whyExercise(name, protocolId);
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.style.display = 'flex';
  const body = !why
    ? '<p>Esercizio personalizzato dal fisioterapista: è pensato sul tuo caso e non ha studi collegati in libreria.</p>'
    : `${figureHtmlForName(why.exercise.name)}
       <p>${escapeHtml(why.exercise.description)}</p>
       ${why.goal ? `<p class="adv-k">A cosa serve adesso${why.phase ? ` · ${escapeHtml(phaseLabel(why.phase) || '')}` : ''}</p><p>${escapeHtml(why.goal)}</p>` : ''}
       ${why.criterion && !forPatient ? `<p class="adv-k">Quando passare oltre</p><p>${escapeHtml(why.criterion)}</p>` : ''}
       <p class="adv-k">Gli studi</p>
       ${why.studies.length ? studiesHtml(why.studies) : '<p class="text-dim">Nessuno studio specifico collegato: è scelto per l\'obiettivo di questa fase.</p>'}
       <p class="text-dim adv-small">Gli studi valutano il tipo di programma, non il singolo esercizio: la scelta per te la fa il fisioterapista.</p>`;
  overlay.innerHTML = `<div class="modal-box adv-modal" role="dialog" aria-modal="true" aria-label="Perché questo esercizio">
    <button type="button" class="modal-close" aria-label="Chiudi">✕</button>
    <p class="label">perché questo esercizio</p>
    <h3 class="heading-lg" style="font-size:21px;">${escapeHtml(why?.exercise.name || name)}</h3>
    ${body}</div>`;
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target.closest('.modal-close')) close(); });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
  overlay.querySelector('.modal-close').focus();
}

// ---------- applicare un suggerimento ----------
function rowFor(patientId, item, phase, sortOrder) {
  const dose = exerciseDose(item);
  return {
    patient_id: patientId, name: item.name, description: item.description, phase,
    sets: dose.sets || null, reps: dose.reps || null, load: dose.load || null, frequency: dose.frequency || null,
    sort_order: sortOrder, updated_by: getState().session.user.id,
  };
}

async function applyAction(patientId, action, exercises) {
  const table = () => supabase.from('patient_exercises');
  const next = exercises.reduce((m, e) => Math.max(m, e.sort_order || 0), 0) + 1;
  const reserve = (ids) => table().update({ days: [] }).in('id', ids);
  if (action.type === 'dose') return table().update({ [action.field]: action.value }).eq('id', action.exerciseId);
  if (action.type === 'pause') return reserve([action.exerciseId]);
  if (action.type === 'simplify') return reserve(action.reserve);
  if (action.type === 'swap') {
    const ins = await table().insert(rowFor(patientId, byId.get(action.libraryId), action.phase, next));
    return ins.error ? ins : reserve([action.exerciseId]);
  }
  if (action.type === 'phase') {
    return table().insert(action.libraryIds.map((id, i) => rowFor(patientId, byId.get(id), action.phase, next + i)));
  }
  if (action.type === 'reduce') {
    const { phase } = currentPhase(exercises);
    const heavy = exercises.filter((e) => !isReserve(e) && e.phase === phase && /^\d+$/.test(String(e.sets || '')) && Number(e.sets) > 1);
    for (const e of heavy) {
      const res = await table().update({ sets: bumpDose(e.sets, -1) }).eq('id', e.id);
      if (res.error) return res;
    }
    return { error: null, changed: heavy.length };
  }
  return { error: null };
}

const APPLY_LABEL = { dose: 'Aumenta', swap: 'Sostituisci', pause: 'Metti in pausa', simplify: 'Semplifica', phase: 'Aggiungi alla scheda', reduce: 'Togli una serie' };
const APPLY_DONE = { dose: 'Dose aggiornata.', swap: 'Esercizio sostituito: l\'originale resta in riserva.', pause: 'Esercizio messo in riserva.', simplify: 'Programma semplificato: gli altri restano in riserva.', phase: 'Esercizi aggiunti alla scheda.', reduce: 'Tolta una serie agli esercizi della fase.' };

function feedbackForm() {
  const chips = (name, options) => `<div class="adv-chips" data-field="${name}">${options.map(([v, l]) => `<button type="button" class="adv-chip" data-value="${v}">${l}</button>`).join('')}</div>`;
  return `<details class="library-toggle adv-feedback">
    <summary>Com'è andata la seduta</summary>
    <div class="library-toggle-body">
      <p class="adv-k">Dolore</p>${chips('pain', [[0, '0'], [2, '2'], [3, '3'], [5, '5'], [7, '7'], [9, '9']])}
      <p class="adv-k">Esecuzione</p>${chips('quality', [['buona', 'Buona'], ['da_correggere', 'Da correggere']])}
      <p class="adv-k">Gonfiore</p>${chips('swelling', [['no', 'No'], ['si', 'Sì']])}
      <p class="adv-k">La prossima volta</p>${chips('decision', [['progredire', 'Progredire'], ['mantenere', 'Mantenere'], ['ridurre', 'Ridurre']])}
      <input type="text" class="adv-note" maxlength="300" placeholder="Nota (facoltativa)">
      <button type="button" class="btn btn-primary btn-small adv-save">Salva il riscontro</button>
    </div>
  </details>`;
}

function wireFeedback(container, patientId, onSaved) {
  const values = {};
  container.querySelectorAll('.adv-chips').forEach((group) => {
    group.querySelectorAll('.adv-chip').forEach((b) => {
      b.onclick = () => {
        const field = group.dataset.field;
        const same = values[field] === b.dataset.value;
        group.querySelectorAll('.adv-chip').forEach((x) => x.classList.remove('on'));
        if (same) delete values[field]; else { values[field] = b.dataset.value; b.classList.add('on'); }
      };
    });
  });
  const save = container.querySelector('.adv-save');
  if (!save) return;
  save.onclick = async () => {
    const note = container.querySelector('.adv-note').value.trim();
    if (!Object.keys(values).length && !note) { showToast('Tocca almeno una voce.', 'error'); return; }
    save.disabled = true;
    const { error } = await supabase.from('session_feedback').insert({
      patient_id: patientId,
      pain: values.pain === undefined ? null : Number(values.pain),
      quality: values.quality || null,
      swelling: values.swelling === 'si',
      decision: values.decision || null,
      note: note || null,
      created_by: getState().session.user.id,
    });
    save.disabled = false;
    if (error) { showToast('Errore nel salvataggio del riscontro.', 'error'); return; }
    showToast('Riscontro salvato.', 'ok');
    onSaved();
  };
}

// ---------- blocco "Cosa suggerisco adesso" ----------
export async function renderAdvisor(container, patientId, { onChanged } = {}) {
  if (!container) return;
  ensureStyles();
  container.innerHTML = '<p class="text-dim">Sto guardando come sta andando…</p>';
  let data;
  try {
    data = (await loadSignals([patientId])).get(patientId);
  } catch (err) {
    console.error(err);
    container.innerHTML = '<p class="text-dim">Non riesco a leggere i dati per i suggerimenti.</p>';
    return;
  }
  if (!container.isConnected) return;
  const result = suggest(data);
  const redraw = () => (onChanged ? onChanged() : renderAdvisor(container, patientId));

  container.innerHTML = `<p class="adv-headline">${escapeHtml(result.headline)}</p>
    ${result.suggestions.length ? result.suggestions.map((s, i) => `<div class="adv-card adv-${s.kind}">
      <p class="adv-title">${escapeHtml(s.title)}</p>
      <p>${escapeHtml(s.text)}</p>
      <div class="adv-actions">
        ${s.action ? `<button type="button" class="btn btn-primary btn-small" data-apply="${i}">${APPLY_LABEL[s.action.type]}</button>` : ''}
        <button type="button" class="btn btn-ghost btn-small" data-dismiss="${i}">Non ora</button>
      </div>
      ${s.action?.libraryIds ? `<p class="text-dim adv-small">${s.action.libraryIds.map((id) => `<button type="button" class="adv-link" data-why="${id}">${escapeHtml(byId.get(id)?.name || id)}</button>`).join(' · ')}</p>` : ''}
      ${s.action?.libraryId ? `<p class="adv-small"><button type="button" class="adv-link" data-why="${s.action.libraryId}">Perché proprio questo?</button></p>` : ''}
      <details class="adv-why"><summary>Perché lo suggerisco</summary>${studiesHtml(s.studies)}</details>
    </div>`).join('') : '<p class="text-dim">Niente da cambiare adesso: avanti con il programma.</p>'}
    ${feedbackForm()}
    <p class="text-dim adv-small">Sono proposte: non cambia nulla finché non le applichi tu.</p>`;

  container.querySelectorAll('[data-why]').forEach((b) => { b.onclick = () => openWhy(b.dataset.why, data.protocolId); });
  container.querySelectorAll('[data-apply]').forEach((b) => {
    b.onclick = async () => {
      const s = result.suggestions[Number(b.dataset.apply)];
      b.disabled = true;
      const res = await applyAction(patientId, s.action, data.exercises);
      if (res?.error) { b.disabled = false; showToast('Non sono riuscito ad applicare la modifica.', 'error'); return; }
      if (s.action.type === 'reduce' && !res.changed) { b.disabled = false; showToast('Nessuna serie da togliere: riduci tu carico o ripetizioni.', 'error'); return; }
      await supabase.from('progression_dismissed').upsert({ patient_id: patientId, key: s.key, until: new Date(Date.now() + 14 * 86400000).toISOString() });
      showToast(APPLY_DONE[s.action.type], 'ok');
      redraw();
    };
  });
  container.querySelectorAll('[data-dismiss]').forEach((b) => {
    b.onclick = async () => {
      const s = result.suggestions[Number(b.dataset.dismiss)];
      const { error } = await supabase.from('progression_dismissed').upsert({ patient_id: patientId, key: s.key, until: new Date(Date.now() + 7 * 86400000).toISOString() });
      if (error) { showToast('Errore, riprova.', 'error'); return; }
      renderAdvisor(container, patientId, { onChanged });
    };
  });
  wireFeedback(container, patientId, () => renderAdvisor(container, patientId, { onChanged }));
}

// Per la Home dello staff: pazienti con qualcosa da guardare.
const URGENT = { attenzione: 0, sostituisci: 1, avanza: 2, semplifica: 3, aumenta: 4 };
export async function patientsToReview(patients) {
  const all = await loadSignals(patients.map((p) => p.id));
  const out = [];
  for (const p of patients) {
    const data = all.get(p.id);
    if (!data || (!data.exercises.length && !data.protocolId)) continue;
    const top = suggest(data).suggestions.filter((s) => s.kind in URGENT).sort((a, b) => URGENT[a.kind] - URGENT[b.kind]);
    if (top.length) out.push({ patient: p, first: top[0], count: top.length });
  }
  return out.sort((a, b) => URGENT[a.first.kind] - URGENT[b.first.kind]);
}
