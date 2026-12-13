// Prove del motore dei suggerimenti: node strumenti/test_progressioni.mjs
import assert from 'node:assert/strict';
import { suggest, whyExercise, nextDose, currentPhase } from '../js/progressionEngine.js';
import { progressionLibrary } from '../js/progressionLibrary.js';
import { exerciseLibrary } from '../js/exerciseLibrary.js';
import { studies } from '../js/studies.js';

const now = new Date('2026-12-13T12:00:00Z');
const ago = (d) => new Date(now - d * 86400000).toISOString();
const protocolId = 'spalla-conflitto';
const names = (phase, n) => progressionLibrary[protocolId].find((p) => p.phase === phase).exercises.slice(0, n)
  .map((id, i) => ({ id: `${phase}-${i}`, name: exerciseLibrary.find((e) => e.id === id).name, phase, sets: '3', reps: '10', load: '', created_at: ago(20), days: null }));
const check = (d, pain, extra = {}) => ({ kind: 'giornaliero', created_at: ago(d), answers: { dolore_oggi: pain, esercizi_svolti: 'Sì', rispetto_ieri: 'Meglio', ...extra } });
const kinds = (r) => r.suggestions.map((s) => s.kind);
let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log('ok', name); };

test('fase corrente = la più avanzata non in riserva', () => {
  const ex = [...names('acuta', 2), ...names('subacuta', 2), { ...names('rinforzo', 1)[0], days: [] }];
  assert.equal(currentPhase(ex, now).phase, 'subacuta');
});
test('dolore basso e tempo sufficiente: propone la fase successiva', () => {
  const r = suggest({ protocolId, exercises: names('subacuta', 4), checkins: [check(1, 10), check(2, 20), check(4, 20)] }, now);
  const a = r.suggestions.find((s) => s.kind === 'avanza');
  assert.ok(a && a.action.phase === 'rinforzo' && a.action.libraryIds.length > 0);
});
test('troppo presto: non avanza', () => {
  const ex = names('subacuta', 3).map((e) => ({ ...e, created_at: ago(3) }));
  assert.ok(!kinds(suggest({ protocolId, exercises: ex, checkins: [check(1, 0), check(2, 0), check(3, 0)] }, now)).includes('avanza'));
});
test('dolore alto: frena e non propone aumenti', () => {
  const ex = names('subacuta', 3);
  const r = suggest({ protocolId, exercises: ex, checkins: [check(0, 80), check(1, 70)],
    efforts: [{ patient_exercise_id: ex[0].id, effort: 1, pain: 0, created_at: ago(1) }, { patient_exercise_id: ex[0].id, effort: 1, pain: 0, created_at: ago(2) }] }, now);
  assert.ok(kinds(r).includes('attenzione') && !kinds(r).includes('avanza') && !kinds(r).includes('aumenta'));
});
test('facile due volte: aumenta la dose di un gradino', () => {
  const ex = names('subacuta', 3);
  const r = suggest({ protocolId, exercises: ex, efforts: [1, 2].map((d) => ({ patient_exercise_id: ex[1].id, effort: 1, pain: 1, created_at: ago(d) })) }, now);
  const a = r.suggestions.find((s) => s.kind === 'aumenta');
  assert.equal(a.action.value, '12'); assert.equal(a.action.field, 'reps');
});
test('esercizio doloroso: propone un\'alternativa non già assegnata', () => {
  const ex = names('subacuta', 3);
  const r = suggest({ protocolId, exercises: ex, efforts: [{ patient_exercise_id: ex[0].id, effort: 3, pain: 7, created_at: ago(1) }] }, now);
  const s = r.suggestions.find((x) => x.kind === 'sostituisci');
  assert.ok(s);
  if (s.action.type === 'swap') assert.ok(!ex.some((e) => e.name === exerciseLibrary.find((l) => l.id === s.action.libraryId).name));
});
test('con un esercizio doloroso non propone la fase successiva', () => {
  const ex = names('subacuta', 3);
  const r = suggest({ protocolId, exercises: ex, checkins: [check(1, 10), check(2, 10), check(4, 10)], efforts: [{ patient_exercise_id: ex[0].id, effort: 3, pain: 7, created_at: ago(1) }] }, now);
  assert.ok(kinds(r).includes('sostituisci') && !kinds(r).includes('avanza'));
});
test('esercizi saltati: semplifica tenendone 4', () => {
  const ex = names('subacuta', 6);
  const r = suggest({ protocolId, exercises: ex, checkins: [check(1, 20, { esercizi_svolti: 'No' }), check(2, 20, { esercizi_svolti: 'No' })] }, now);
  const s = r.suggestions.find((x) => x.kind === 'semplifica');
  assert.equal(s.action.keep.length, 4); assert.equal(s.action.reserve.length, ex.length - 4);
});
test('il fisioterapista dice di progredire: propone anche se presto', () => {
  const ex = names('acuta', 3).map((e) => ({ ...e, created_at: ago(2) }));
  const r = suggest({ protocolId, exercises: ex, sessions: [{ created_at: ago(0), pain: 2, decision: 'progredire' }] }, now);
  assert.ok(kinds(r).includes('avanza'));
});
test('un suggerimento ignorato non ricompare', () => {
  const input = { protocolId, exercises: names('subacuta', 4), checkins: [check(1, 10), check(2, 20), check(4, 20)] };
  const key = suggest(input, now).suggestions[0].key;
  assert.ok(!suggest({ ...input, dismissed: [{ key, until: null }] }, now).suggestions.some((s) => s.key === key));
});
test('dose in kg: un solo numero, +5% arrotondato', () => {
  assert.equal(nextDose({ load: '10 kg' }).value, '10,5 kg');
});
test('ogni studio citato dal motore esiste', () => {
  for (const id of Object.keys(progressionLibrary)) {
    for (const phase of ['acuta', 'subacuta', 'rinforzo', 'ritorno']) {
      const step = progressionLibrary[id].find((p) => p.phase === phase);
      if (!step) continue;
      const ex = step.exercises.slice(0, 2).map((e, i) => ({ id: `${i}`, name: exerciseLibrary.find((l) => l.id === e)?.name, phase, sets: '3', reps: '10', created_at: ago(60), days: null }));
      for (const s of suggest({ protocolId: id, exercises: ex, checkins: [check(1, 10), check(2, 10), check(3, 10)] }, now).suggestions) {
        s.studies.forEach((k) => assert.ok(studies[k], `${id}: studio mancante ${k}`));
      }
    }
  }
});
test('perché: ogni esercizio dei percorsi ha obiettivo e la gran parte almeno uno studio', () => {
  const used = [...new Set(Object.values(progressionLibrary).flatMap((p) => p.flatMap((s) => s.exercises)))].filter((id) => exerciseLibrary.some((e) => e.id === id));
  const with0 = used.filter((id) => !whyExercise(id).studies.length);
  console.log(`   esercizi nei percorsi: ${used.length}, senza studi collegati: ${with0.length}`);
  assert.ok(used.every((id) => whyExercise(id).goal));
  assert.ok(with0.length / used.length < 0.35);
});
console.log(`${n} prove superate`);

// sintomi: le risposte vuote non fermano, «Non riesco…» sì
{
  const { isSymptom } = await import('../js/progressionEngine.js');
  const { strict: check } = await import('node:assert');
  for (const t of ['no', 'No, niente di nuovo', 'non ho nulla di particolare', 'nessuno', 'tutto bene, grazie', 'nessuna novità', 'a posto per ora']) check.equal(isSymptom(t), false, t);
  for (const t of ['Non riesco ad appoggiare il piede', 'non sto bene', 'non bene', 'Notte insonne per il dolore', 'formicolio alla mano', 'nessuna forza nel braccio', 'Ho nuovi sintomi', 'Ho problemi']) check.equal(isSymptom(t), true, t);
  console.log('sintomi: prove superate');
}
