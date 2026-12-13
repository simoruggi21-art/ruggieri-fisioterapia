// Prove del calendario in uscita: node strumenti/test_feed.mjs
import assert from 'node:assert/strict';
import { buildIcs, shortName } from '../supabase/functions/calendar-feed/feed.js';
import { busyIntervals } from '../supabase/functions/sync-calendar/calendar.js';

assert.equal(shortName('mario ROSSI'), 'Mario R.');
assert.equal(shortName('Anna Maria De Luca'), 'Anna L.');
assert.equal(shortName(''), 'paziente');
assert.equal(shortName('Mario \u{20BB7}田'), 'Mario \u{20BB7}.');
const ics = buildIcs([
  { id: 'a', patient_id: 'p', status: 'confermato', slot_start: '2026-12-14T10:45:00+00:00', slot_end: '2026-12-14T11:45:00+00:00', profiles: { full_name: 'Mario Rossi' } },
  { id: 'b', patient_id: 'p', status: 'richiesto', slot_start: '2026-12-15T10:00:00+00:00', slot_end: '2026-12-15T11:00:00+00:00', profiles: { full_name: 'Lia, Bo' } },
], Date.parse('2026-12-13T10:00:00Z'));
assert.match(ics, /DTSTART:20261214T104500Z/);
assert.match(ics, /SUMMARY:Seduta Mario R\./);
assert.match(ics, /STATUS:TENTATIVE/);
assert.ok(!ics.includes('Rossi'), 'il cognome intero non deve uscire');
assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75));
// il parser del sito rilegge lo stesso calendario
assert.equal(busyIntervals(ics, { from: Date.parse('2026-12-13T00:00:00Z'), to: Date.parse('2026-12-20T00:00:00Z') }).length, 2);
console.log('calendario in uscita: prove superate');
