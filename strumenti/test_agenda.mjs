// Prove della logica dell'agenda: node strumenti/test_agenda.mjs
import assert from 'node:assert/strict';
import { layoutDay, findConflicts, parseCommand, mondayOf, hhmm } from '../js/agendaLogic.js';

let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log('ok', name); };

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m);
const ev = (id, kind, d, from, to) => ({ id, kind, start: at(d, ...from), end: at(d, ...to) });

const patients = [
  { id: 'p', full_name: 'Paola Bianchi' },
  { id: 'd', full_name: 'Damiano Verdi' },
  { id: 'l', full_name: 'Luca Rossi' },
  { id: 'm', full_name: 'Margherita Rossi' },
  { id: 'ma', full_name: 'Maria Neri' },
];
const now = at(14, 10); // lunedì 14 dicembre 2026
const ctx = { now, weekStart: mondayOf(now), patients };
const show = (r) => r && [r.patient?.id, `${r.start.getFullYear()}-${r.start.getMonth() + 1}-${r.start.getDate()}`, hhmm(r.start), hhmm(r.end), r.forse];
const parse = (t, c = ctx) => parseCommand(t, c);

test('giorno della settimana e ora secca', () => {
  assert.deepEqual(show(parse('paola mer 13')), ['p', '2026-12-16', '13:00', '14:00', false]);
});
test('domani con minuti', () => {
  assert.deepEqual(show(parse('damiano domani alle 15.30')), ['d', '2026-12-15', '15:30', '16:30', false]);
});
test('data, intervallo e forse', () => {
  assert.deepEqual(show(parse('paola 26/12 10:30 - 11:30 forse')), ['p', '2026-12-26', '10:30', '11:30', true]);
});
test('mese a parole e anno successivo', () => {
  assert.deepEqual(show(parse('damiano 5 gennaio 9')), ['d', '2027-1-5', '09:00', '10:00', false]);
});
test('durata in minuti', () => {
  assert.deepEqual(show(parse('paola ven 9 45m')), ['p', '2026-12-18', '09:00', '09:45', false]);
});
test('il giorno già passato della settimana in corso va alla successiva', () => {
  const wed = { ...ctx, now: at(16, 10), weekStart: mondayOf(at(16, 10)) };
  assert.equal(parse('paola lun 9', wed).start.getDate(), 21);
});
test('guardando un\'altra settimana il giorno è di quella', () => {
  assert.equal(parse('paola mer 9', { ...ctx, weekStart: at(28, 0) }).start.getDate(), 30);
});
test('chiusura', () => {
  const r = parse('chiudi ven 14-16');
  assert.equal(r.type, 'close');
  assert.deepEqual([r.start.getDate(), hhmm(r.start), hhmm(r.end), r.error], [18, '14:00', '16:00', undefined]);
});
test('cognome condiviso: chiede quale', () => {
  const r = parse('rossi mer 9');
  assert.equal(r.patient, undefined);
  assert.match(r.error, /Più pazienti/);
  assert.equal(parse('marg rossi mer 9').patient.id, 'm');
});
test('prefisso ambiguo e nome intero', () => {
  assert.match(parse('mar mer 9').error, /Manca|Più|Nessun/);
  assert.equal(parse('maria mer 9').patient.id, 'ma');
});
test('cose mancanti o impossibili', () => {
  assert.match(parse('paola mer').error, /orario/i);
  assert.match(parse('paola 9').error, /giorno/i);
  assert.match(parse('mer 9').error, /nome/i);
  assert.match(parse('paola 31/11 9').error, /non esiste/);
  assert.match(parse('paola mer 16-15').error, /non valido/);
  assert.match(parse('zeno mer 9').error, /Nessun paziente/);
  assert.equal(parse('   '), null);
});

test('corsie per eventi accavallati', () => {
  const out = layoutDay([ev('a', 'seduta', 15, [9], [15]), ev('b', 'fijlkam', 15, [9], [13]), ev('c', 'seduta', 15, [13], [14]), ev('d', 'seduta', 15, [16], [17])]);
  const by = Object.fromEntries(out.map((o) => [o.event.id, [o.lane, o.lanes]]));
  assert.deepEqual(by, { a: [0, 2], b: [1, 2], c: [1, 2], d: [0, 1] });
});
test('sovrapposizioni: lavoro, sport, chiusure ignorate', () => {
  const out = findConflicts([
    ev('fr', 'fisioroute', 15, [9], [15]), ev('fj', 'fijlkam', 15, [9], [13]),
    ev('gym', 'sport', 15, [14, 30], [15, 30]), ev('ch', 'chiuso', 15, [9], [19]),
    ev('s', 'seduta', 15, [15], [16]),
  ]);
  assert.deepEqual(out.map((c) => `${c.a.id}+${c.b.id}:${c.type}`), ['fr+fj:lavoro', 'fr+gym:sport', 'gym+s:sport']);
});

console.log(`${n} prove superate`);
