// Prove della lettura calendario: node strumenti/test_calendario.mjs
import assert from 'node:assert/strict';
import { busyIntervals, romeToUtc, plan, uidFor } from '../supabase/functions/sync-calendar/calendar.js';

const cal = (...events) => ['BEGIN:VCALENDAR', ...events.flatMap((e) => ['BEGIN:VEVENT', ...e, 'END:VEVENT']), 'END:VCALENDAR'].join('\r\n');
const from = romeToUtc(2026, 12, 14);
const to = romeToUtc(2027, 1, 10);
const local = (t) => new Date(t).toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }).slice(5, 16);
const run = (text, opts) => busyIntervals(text, { from, to, ...opts }).map(([a, b]) => `${local(a)} ${local(b).slice(6)}`);
let n = 0;
const test = (name, fn) => { fn(); n += 1; console.log('ok', name); };

test('turno di pomeriggio come giornata intera', () => {
  const t = cal(['UID:a', 'DTSTART;VALUE=DATE:20261216', 'DTEND;VALUE=DATE:20261217', 'SUMMARY:Turno FIJLKAM (pomeriggio\\, sostituzione)', 'TRANSP:TRANSPARENT']);
  assert.deepEqual(run(t), ['12-16 15:00 19:00']);
});
test('compleanno di tutto il giorno ignorato, salvo scelta', () => {
  const t = cal(['UID:b', 'DTSTART;VALUE=DATE:20261216', 'SUMMARY:Compleanno', 'TRANSP:TRANSPARENT']);
  assert.deepEqual(run(t), []);
  assert.deepEqual(run(t, { closeAllDay: true }), ['12-16 08:00 19:00']);
});
test('settimanale con eccezione e spostamento', () => {
  const t = cal(
    ['UID:c', 'DTSTART;TZID=Europe/Rome:20261201T090000', 'DTEND;TZID=Europe/Rome:20261201T150000', 'RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20261231T225959Z', 'EXDATE;TZID=Europe/Rome:20261217T090000', 'SUMMARY:Fisioroute'],
    ['UID:c', 'RECURRENCE-ID;TZID=Europe/Rome:20261222T090000', 'DTSTART;TZID=Europe/Rome:20261222T100000', 'DTEND;TZID=Europe/Rome:20261222T120000', 'SUMMARY:Fisioroute'],
  );
  assert.deepEqual(run(t).sort(), ['12-15 09:00 15:00', '12-22 10:00 12:00', '12-24 09:00 15:00', '12-29 09:00 15:00', '12-31 09:00 15:00']);
});
test('orari in UTC e ora legale', () => {
  assert.deepEqual(run(cal(['UID:d', 'DTSTART:20261215T180000Z', 'DTEND:20261215T190000Z'])), ['12-15 19:00 20:00']);
  assert.equal(new Date(romeToUtc(2026, 7, 1, 9)).toISOString(), '2026-07-01T07:00:00.000Z');
});
test('annullati e liberi non chiudono', () => {
  assert.deepEqual(run(cal(['UID:e', 'DTSTART:20261215T090000', 'DTEND:20261215T100000', 'STATUS:CANCELLED'], ['UID:f', 'DTSTART:20261215T110000', 'DTEND:20261215T120000', 'TRANSP:TRANSPARENT'])), []);
});
test('non tocca le prenotazioni, spezza a ore, riapre gli eventi tolti', () => {
  const at = (h, m = 0) => romeToUtc(2026, 12, 14, h, m);
  const old = { id: 'x', closure_uid: uidFor([at(16), at(17)]) };
  const r = plan({ busy: [[at(9), at(13)]], occupied: [[at(11, 45), at(12, 45)]], existing: [old], skipped: new Set([uidFor([at(9), at(10)])]), from });
  assert.deepEqual(r.remove, ['x']);
  assert.deepEqual(r.add.map((a) => `${local(Date.parse(a.slot_start)).slice(6)}-${local(Date.parse(a.slot_end)).slice(6)}`), ['10:00-11:00', '11:00-11:45', '12:45-13:00']);
});
test('rieseguito non cambia nulla', () => {
  const at = (h) => romeToUtc(2026, 12, 14, h);
  const first = plan({ busy: [[at(9), at(11)]], occupied: [], existing: [], skipped: new Set(), from });
  const again = plan({ busy: [[at(9), at(11)]], occupied: [], existing: first.add.map((a, i) => ({ id: i, closure_uid: a.closure_uid })), skipped: new Set(), from });
  assert.deepEqual([again.add.length, again.remove.length], [0, 0]);
});
console.log(`${n} prove superate`);

// BYSETPOS: «ultimo giorno lavorativo del mese» chiude un solo giorno
{
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x\r\nDTSTART:20261130T090000\r\nDTEND:20261130T100000\r\nRRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const found = busyIntervals(ics, { from: Date.parse('2026-12-01T00:00:00Z'), to: Date.parse('2027-01-01T00:00:00Z') });
  const { strict: check } = await import('node:assert');
  check.equal(found.length, 1);
  check.equal(new Date(found[0][0]).toISOString(), '2026-12-31T08:00:00.000Z');
  console.log('calendario: BYSETPOS superata');
}

// «primo lunedì» con BYSETPOS, e ritagli sotto i 15 minuti lasciati da una prenotazione
{
  const { strict: check } = await import('node:assert');
  const ics = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:y\r\nDTSTART:20261207T090000\r\nDTEND:20261207T100000\r\nRRULE:FREQ=MONTHLY;BYDAY=1MO;BYSETPOS=1\r\nEND:VEVENT\r\nEND:VCALENDAR';
  const found = busyIntervals(ics, { from: Date.parse('2027-01-01T00:00:00Z'), to: Date.parse('2027-02-01T00:00:00Z') });
  check.equal(found.length, 1);
  check.equal(new Date(found[0][0]).toISOString(), '2027-01-04T08:00:00.000Z');
  const at = (h, m = 0) => romeToUtc(2026, 12, 14, h, m);
  const rest = { id: 'r', closure_uid: uidFor([at(15, 50), at(16)]), slot_start: new Date(at(15, 50)).toISOString(), slot_end: new Date(at(16)).toISOString() };
  const input = { occupied: [[at(14, 50), at(15, 50)]], existing: [rest], skipped: new Set(), from: at(8) };
  check.deepEqual(plan({ ...input, busy: [[at(15), at(16)]] }).remove, []);
  check.deepEqual(plan({ ...input, busy: [] }).remove, ['r']);
  console.log('calendario: ordinali e ritagli superate');
}
