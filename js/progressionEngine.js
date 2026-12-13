// Motore dei suggerimenti di avanzamento. Funzioni pure (niente DOM, niente database):
// ricevono quello che si sa del paziente e restituiscono proposte con il perché e gli
// studi. Non applica nulla da solo: decide sempre il fisioterapista.
import { exerciseLibrary, bumpDose } from './exerciseLibrary.js';
import { progressionLibrary } from './progressionLibrary.js';
import { evidenceByRegion, regionByProtocol } from './evidenceLibrary.js';
import { studies } from './studies.js';

const DAY = 86400000;
export const CLINICAL_PHASES = ['acuta', 'subacuta', 'rinforzo', 'ritorno'];
const PHASE_NAME = { acuta: 'acuta', subacuta: 'subacuta', rinforzo: 'di rinforzo', ritorno: 'di ritorno all\'attività' };
// Giorni minimi prima di proporre il passaggio: soglie orientative per non correre,
// non vengono da un singolo studio. Contano di più dolore e risposta al carico.
export const MIN_DAYS = { acuta: 5, subacuta: 14, rinforzo: 28 };

const byName = new Map(exerciseLibrary.map((e) => [e.name, e]));
const byId = new Map(exerciseLibrary.map((e) => [e.id, e]));
const isReserve = (ex) => Array.isArray(ex.days) && ex.days.length === 0;
const age = (now, iso) => (now - new Date(iso)) / DAY;
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const fmt = (n) => String(Math.round(n * 10) / 10).replace('.', ',');

export function currentPhase(exercises, now = new Date()) {
  const active = exercises.filter((ex) => !isReserve(ex) && CLINICAL_PHASES.includes(ex.phase));
  if (!active.length) return { phase: null, days: null };
  const phase = CLINICAL_PHASES[Math.max(...active.map((ex) => CLINICAL_PHASES.indexOf(ex.phase)))];
  const since = Math.min(...active.filter((ex) => ex.phase === phase).map((ex) => new Date(ex.created_at || now).getTime()));
  return { phase, days: Math.max(0, Math.floor((now - since) / DAY)) };
}

// Riassume i segnali recenti di paziente e fisioterapista.
// «No», «niente di nuovo», «tutto bene» non sono sintomi. Si scarta solo una risposta fatta
// tutta di queste parole e che nega o rassicura: nel dubbio è un sintomo («Ho problemi»).
const EMPTY_WORDS = new Set('no non ho ci sono c è niente nulla nessun nessuno nessuna nuovo nuovi nuove novità di sintomo sintomi problema problemi particolare particolari da segnalare tutto ok bene grazie a posto per ora'.split(' '));
const REASSURING = new Set('no non niente nulla nessun nessuno nessuna tutto ok bene posto grazie'.split(' '));
export function isSymptom(text) {
  const t = String(text || '').trim().toLowerCase();
  if (t.length <= 3) return false;
  if (/\bnon (tutto |molto )?(bene|ok|a posto)/.test(t)) return true;
  const words = t.split(/[^a-zàèéìòù]+/).filter(Boolean);
  return !(words.every((w) => EMPTY_WORDS.has(w)) && words.some((w) => REASSURING.has(w)));
}

export function readSignals({ checkins = [], efforts = [], sessions = [] }, now = new Date()) {
  const daily = checkins.filter((c) => c.kind === 'giornaliero' && age(now, c.created_at) <= 14)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const pains = daily.map((c) => c.answers?.dolore_oggi).filter((v) => v !== undefined && v !== null).map((v) => Number(v) / 10);
  const exPains = efforts.filter((e) => e.pain != null && age(now, e.created_at) <= 7).map((e) => Number(e.pain));
  const last3 = daily.slice(0, 3);
  const symptom = daily.filter((c) => age(now, c.created_at) <= 7)
    .map((c) => String(c.answers?.nuovi_sintomi || '').trim())
    .find(isSymptom) || null;
  const session = sessions.filter((s) => age(now, s.created_at) <= 21)
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0] || null;
  const recentPains = daily.filter((c) => age(now, c.created_at) <= 7).map((c) => Number(c.answers?.dolore_oggi) / 10).filter((v) => !Number.isNaN(v));
  if (session && session.pain != null && age(now, session.created_at) <= 7) recentPains.push(Number(session.pain));
  return {
    painNow: pains.length ? pains[0] : null,
    painLast3: avg(pains.slice(0, 3)),
    painBefore3: avg(pains.slice(3, 6)),
    painWeek: avg([...recentPains, ...exPains]),
    worse: last3.filter((c) => c.answers?.rispetto_ieri === 'Peggio').length,
    better: last3.filter((c) => c.answers?.rispetto_ieri === 'Meglio').length,
    skipped: daily.slice(0, 5).filter((c) => c.answers?.esercizi_svolti === 'No').length,
    symptom,
    session,
    dataPoints: daily.length + efforts.filter((e) => age(now, e.created_at) <= 14).length + (session ? 2 : 0),
  };
}

function phaseExercises(protocolId, phase) {
  const ph = (progressionLibrary[protocolId] || []).find((p) => p.phase === phase);
  return ph ? { ...ph, items: ph.exercises.map((id) => byId.get(id)).filter(Boolean) } : null;
}

// Alternativa più tollerabile: stessa zona, fase precedente del percorso, non già assegnata.
export function findAlternative(protocolId, ex, assigned) {
  const lib = byName.get(ex.name);
  if (!lib) return null;
  const taken = new Set(assigned.map((a) => a.name));
  const from = CLINICAL_PHASES.indexOf(ex.phase || lib.phase);
  for (let i = from - 1; i >= 0; i--) {
    const found = (phaseExercises(protocolId, CLINICAL_PHASES[i])?.items || []).find((c) => c.category === lib.category && !taken.has(c.name));
    if (found) return found;
  }
  // Nessuna nel percorso: un isometrico o un esercizio di una fase precedente della stessa zona.
  const earlier = exerciseLibrary.filter((c) => c.category === lib.category && c.id !== lib.id && !taken.has(c.name)
    && CLINICAL_PHASES.indexOf(c.phase) >= 0 && CLINICAL_PHASES.indexOf(c.phase) <= Math.max(0, from));
  return earlier.find((c) => /isometri/i.test(c.name)) || earlier.sort((a, b) => CLINICAL_PHASES.indexOf(a.phase) - CLINICAL_PHASES.indexOf(b.phase))[0] || null;
}

const isTendon = (protocolId, name) => /tendin|achill|rotule|epicondil|epitrocle|cuffia/i.test(`${protocolId || ''} ${name || ''}`);
const isAcl = (protocolId) => /lca|crociato/i.test(protocolId || '');

function clinicalStudies(protocolId) {
  const id = protocolId || '';
  if (isAcl(id)) return ['grindem2016', 'kyritsis2016'];
  if (/caviglia|distors/i.test(id)) return ['vuurberg2018'];
  if (/lomb|schiena|sciat/i.test(id)) return ['foster2018'];
  if (/capsulite|rigida|congelata/i.test(id)) return ['kelley2013'];
  if (/achill/i.test(id)) return ['silbernagel2007', 'beyer2015'];
  if (isTendon(id, '')) return ['silbernagel2007'];
  return [];
}

// Passo successivo di dose: prima le ripetizioni, poi le serie, poi il carico in kg.
export function nextDose(ex) {
  const kg = String(ex.load || '').match(/(\d+(?:[.,]\d+)?)\s*kg/i);
  if (kg) {
    const v = Number(kg[1].replace(',', '.'));
    const up = Math.max(v + 0.5, Math.round(v * 1.05 * 2) / 2);
    return { field: 'load', value: String(ex.load).replace(kg[1], fmt(up)), text: `carico da ${fmt(v)} a ${fmt(up)} kg` };
  }
  const reps = String(ex.reps || '').trim();
  const top = reps.match(/(\d+)\s*$/);
  if (top && Number(top[1]) < 15) {
    const value = bumpDose(reps, 2);
    if (value !== reps) return { field: 'reps', value, text: `ripetizioni da ${reps} a ${value}` };
  }
  const sets = String(ex.sets || '').trim();
  if (sets && /^\d+$/.test(sets) && Number(sets) < 5) return { field: 'sets', value: bumpDose(sets, 1), text: `serie da ${sets} a ${bumpDose(sets, 1)}` };
  return null;
}

/**
 * @returns {{phase: string|null, days: number|null, headline: string, suggestions: Array}}
 * Ogni suggerimento: { key, kind, title, text, studies: [id], action: {type, ...} | null }
 */
export function suggest(input, now = new Date()) {
  const { protocolId = null, exercises = [], dismissed = [] } = input;
  const progression = progressionLibrary[protocolId] || null;
  const clinical = !!progression && progression.some((p) => CLINICAL_PHASES.includes(p.phase));
  const active = exercises.filter((ex) => !isReserve(ex));
  const { phase, days } = currentPhase(exercises, now);
  const s = readSignals(input, now);
  const out = [];
  // 1. Sicurezza: se qualcosa non va, niente avanzamenti.
  const reasons = [];
  const painHigh = (s.painNow != null && s.painNow >= 7) || (s.painLast3 != null && s.painLast3 >= 6)
    || (s.painLast3 != null && s.painBefore3 != null && s.painLast3 - s.painBefore3 >= 2);
  if (s.painNow != null && s.painNow >= 7) reasons.push(`l'ultimo dolore riferito è ${fmt(s.painNow)}/10`);
  else if (s.painLast3 != null && s.painLast3 >= 6) reasons.push(`il dolore degli ultimi giorni è in media ${fmt(s.painLast3)}/10`);
  else if (s.painLast3 != null && s.painBefore3 != null && s.painLast3 - s.painBefore3 >= 2) reasons.push(`il dolore è salito da ${fmt(s.painBefore3)} a ${fmt(s.painLast3)} su 10`);
  if (s.worse >= 2) reasons.push('si sente peggio di prima da più giorni');
  if (s.symptom) reasons.push(`segnala un sintomo nuovo: «${s.symptom.slice(0, 80)}»`);
  if (s.session?.swelling) reasons.push('nell\'ultima seduta c\'era gonfiore');
  if (s.session?.decision === 'ridurre') reasons.push('hai indicato di ridurre il carico');
  const stop = reasons.length > 0;
  // Un motivo nuovo cambia la chiave, così la proposta torna anche se era stata chiusa.
  const why = [painHigh ? 'dolore' : '', s.worse >= 2 ? 'peggio' : '',
    s.symptom ? s.symptom.slice(0, 40) : '', s.session?.swelling ? 'gonfiore' : ''].filter(Boolean).join('|');
  if (stop) {
    out.push({
      key: `stop:${s.session?.created_at || ''}:${why}`, kind: 'attenzione',
      title: 'Rallentiamo un momento',
      text: `Meglio non aumentare: ${reasons.join(', ')}. Proporrei di togliere una serie dagli esercizi più pesanti e risentirlo tra qualche giorno${s.symptom ? ', dopo averlo rivalutato' : ''}.`,
      studies: ['silbernagel2007', ...(phase === 'acuta' ? ['dubois2020'] : []), 'soligard2016'],
      action: { type: 'reduce' },
    });
  }

  // 2. Esercizi che fanno male: alternativa.
  for (const ex of active) {
    const last = (input.efforts || []).filter((e) => e.patient_exercise_id === ex.id && e.pain != null && age(now, e.created_at) <= 21)
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 3);
    if (!last.length) continue;
    const painful = Number(last[0].pain) >= 6 || last.filter((e) => Number(e.pain) >= 4).length >= 2;
    if (!painful) continue;
    const alt = findAlternative(protocolId, ex, exercises);
    out.push({
      key: `swap:${ex.id}:${last[0].created_at}`, kind: 'sostituisci',
      title: `«${ex.name}» dà fastidio`,
      text: alt
        ? `Dolore ${fmt(Number(last[0].pain))}/10 l'ultima volta. Proverei «${alt.name}», più tollerabile, e riproverei l'originale più avanti.`
        : `Dolore ${fmt(Number(last[0].pain))}/10 l'ultima volta. Riduci ampiezza o carico, oppure mettilo in pausa.`,
      studies: ['silbernagel2007', 'jack2010', ...(isTendon(protocolId, ex.name) ? ['rio2015'] : [])],
      action: alt ? { type: 'swap', exerciseId: ex.id, libraryId: alt.id, phase: ex.phase } : { type: 'pause', exerciseId: ex.id },
    });
  }

  // 3. Aderenza.
  if (s.skipped >= 2 && active.length > 4) {
    const order = [...active].sort((a, b) => CLINICAL_PHASES.indexOf(b.phase) - CLINICAL_PHASES.indexOf(a.phase));
    out.push({
      key: 'simplify', kind: 'semplifica',
      title: 'Semplifichiamo il programma',
      text: `Negli ultimi check-in ha saltato gli esercizi ${s.skipped} volte e ne ha ${active.length} in programma. Ne terrei 4, i più utili adesso, e gli altri in riserva. Chiedigli anche cosa lo blocca.`,
      studies: ['jack2010'],
      action: { type: 'simplify', keep: order.slice(0, 4).map((e) => e.id), reserve: order.slice(4).map((e) => e.id) },
    });
  }

  // 4. Dose: facile due volte di fila e senza dolore = si sale; impegnativo due volte = si consolida.
  if (!stop) {
    for (const ex of active) {
      const last = (input.efforts || []).filter((e) => e.patient_exercise_id === ex.id && e.effort != null && age(now, e.created_at) <= 21)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 2);
      if (last.length < 2) continue;
      const calm = last.every((e) => e.pain == null || Number(e.pain) <= 3);
      if (last.every((e) => e.effort === 1) && calm) {
        const dose = nextDose(ex);
        if (dose) {
          out.push({
            key: `dose:${ex.id}:${last[0].created_at}`, kind: 'aumenta',
            title: `«${ex.name}» è diventato facile`,
            text: `Due volte di fila «facile» e senza dolore: si può salire un gradino, ${dose.text}.`,
            studies: ['acsm2009', 'zourdos2016'],
            action: { type: 'dose', exerciseId: ex.id, field: dose.field, value: dose.value },
          });
        }
      } else if (last.every((e) => e.effort === 3)) {
        out.push({
          key: `hold:${ex.id}:${last[0].created_at}`, kind: 'mantieni',
          title: `«${ex.name}» è ancora impegnativo`,
          text: 'Terrei la stessa dose finché diventa «giusto»; controlla l\'esecuzione alla prossima seduta.',
          studies: ['zourdos2016'],
          action: null,
        });
      }
    }
  }

  // 5. Passaggio di fase.
  if (clinical && phase && !stop) {
    const next = CLINICAL_PHASES.slice(CLINICAL_PHASES.indexOf(phase) + 1).find((p) => phaseExercises(protocolId, p));
    const current = phaseExercises(protocolId, phase);
    const therapistGo = s.session?.decision === 'progredire';
    const timeOk = days >= (MIN_DAYS[phase] ?? 0);
    const quiet = s.painWeek != null && s.painWeek <= 3 && s.worse === 0 && s.skipped < 2 && s.dataPoints >= 3;
    // Con un esercizio che fa male si sistema prima quello, a meno che decida il fisioterapista.
    const hurting = out.some((x) => x.kind === 'sostituisci');
    if (next && (therapistGo || (timeOk && quiet && !hurting))) {
      const taken = new Set(exercises.map((a) => a.name));
      const items = phaseExercises(protocolId, next).items.filter((e) => !taken.has(e.name)).slice(0, 6);
      const why = therapistGo
        ? `In seduta hai indicato che si può progredire${timeOk ? '' : ` (è nella fase ${PHASE_NAME[phase]} da ${days} giorni: vai per gradi)`}.`
        : `È nella fase ${PHASE_NAME[phase]} da ${days} giorni, il dolore della settimana è ${fmt(s.painWeek)}/10${s.better >= 2 ? ' e si sente meglio' : ''}.`;
      if (items.length) {
        out.push({
          key: `phase:${phase}:${next}`, kind: 'avanza',
          title: `Pronto per la fase ${PHASE_NAME[next]}?`,
          text: `${why} Prima verifica: ${current?.criterion || 'esecuzione corretta e senza dolore il giorno dopo'}`,
          studies: [...clinicalStudies(protocolId), 'acsm2009', ...(next === 'ritorno' ? ['ardern2016'] : [])],
          action: { type: 'phase', phase: next, libraryIds: items.map((e) => e.id) },
        });
      }
    } else if (next && timeOk && s.dataPoints < 3) {
      out.push({
        key: `data:${phase}`, kind: 'dati',
        title: 'Mi serve un tuo riscontro',
        text: `È nella fase ${PHASE_NAME[phase]} da ${days} giorni ma ho pochi dati recenti. Dopo la prossima seduta tocca «Com'è andata» (bastano tre tocchi), o chiedigli di segnare gli esercizi.`,
        studies: [],
        action: null,
      });
    }
    if (phase === 'ritorno') {
      out.push({
        key: 'rts', kind: 'mantieni',
        title: 'Criteri per il ritorno allo sport',
        text: isAcl(protocolId)
          ? 'Dopo il crociato: meglio non prima di 9 mesi dall\'intervento, con forza del quadricipite e test di salto almeno al 90% dell\'altro lato, niente gonfiore e fiducia nel ginocchio.'
          : 'Forza e controllo vicini al lato sano, gesto dello sport senza dolore né il giorno dopo, carico risalito gradualmente e persona convinta di rientrare. Decidete insieme.',
        studies: isAcl(protocolId) ? ['grindem2016', 'kyritsis2016', 'ardern2016'] : ['ardern2016', 'soligard2016'],
        action: null,
      });
    }
  }

  // 6. Protocollo scelto ma nessun esercizio: da dove partire.
  if (clinical && !phase) {
    const first = phaseExercises(protocolId, 'acuta') || phaseExercises(protocolId, progression[0].phase);
    if (first) {
      out.push({
        key: `start:${protocolId}`, kind: 'avanza',
        title: 'Da dove partire',
        text: `Obiettivo iniziale: ${first.goal} Ti propongo i primi esercizi del percorso; se il quadro è già oltre la fase acuta, scegli la fase nel percorso guidato qui sotto.`,
        studies: clinicalStudies(protocolId),
        action: { type: 'phase', phase: first.phase, libraryIds: first.items.slice(0, 5).map((e) => e.id) },
      });
    }
  }

  const hidden = new Set(dismissed.filter((d) => !d.until || new Date(d.until) > now).map((d) => d.key));
  const suggestions = out.filter((x) => !hidden.has(x.key));
  const headline = stop ? 'C\'è qualcosa da ricontrollare.'
    : !phase ? (clinical ? 'Il percorso deve ancora partire.' : 'Scegli un quadro clinico o assegna gli esercizi per ricevere suggerimenti.')
    : s.painWeek == null ? `Fase ${PHASE_NAME[phase]} da ${days} giorni. Ancora nessun riscontro recente.`
    : `Fase ${PHASE_NAME[phase]} da ${days} giorni, dolore della settimana ${fmt(s.painWeek)}/10${s.better >= 2 ? ', in miglioramento' : ''}.`;
  return { phase, days, headline, suggestions, signals: s };
}

// "Perché questo esercizio": obiettivo della fase del percorso e studi collegati.
export function whyExercise(nameOrId, protocolId = null) {
  const lib = byId.get(nameOrId) || byName.get(nameOrId);
  if (!lib) return null;
  const inProtocols = Object.keys(progressionLibrary).filter((k) => progressionLibrary[k].some((p) => p.exercises.includes(lib.id)));
  const main = inProtocols.includes(protocolId) ? protocolId : inProtocols[0] || null;
  const step = main ? progressionLibrary[main].find((p) => p.exercises.includes(lib.id)) : null;

  // Studi del quadro clinico (libreria delle evidenze), poi quelli sul tipo di lavoro.
  const scope = inProtocols.includes(protocolId) ? [protocolId] : inProtocols;
  const seen = new Set();
  const list = [];
  const add = (st) => { if (st && !seen.has(st.pmid) && list.length < 5) { seen.add(st.pmid); list.push(st); } };
  // Voci specifiche del quadro, poi quelle che valgono per tutta la zona.
  const regions = [...new Set((main ? [main] : scope).map((p) => regionByProtocol[p]).filter(Boolean))];
  const refs = regions.flatMap((r) => evidenceByRegion[r] || []);
  [...refs.filter((e) => e.for?.some((p) => scope.includes(p))), ...refs.filter((e) => !e.for)].slice(0, 3).forEach(add);
  const text = `${lib.name} ${lib.description}`;
  if (/nordic/i.test(text)) add(studies.vandyk2019);
  if (/isometri/i.test(text) && isTendon(main, text)) add(studies.rio2015);
  if (/eccentric|lento e pesante|HSR/i.test(text) && isTendon(main, text)) add(studies.beyer2015);
  if (/equilibrio|propriocez|monopodal/i.test(text)) add(studies.lauersen2014);
  clinicalStudies(main).forEach((id) => add(studies[id]));
  if (/rinforzo|squat|affondo|elastico|manubr|carico/i.test(text) || lib.phase === 'rinforzo') add(studies.acsm2009);

  return {
    exercise: lib,
    goal: step?.goal || null,
    phase: step?.phase || lib.phase || null,
    criterion: step?.criterion || null,
    studies: list,
  };
}
