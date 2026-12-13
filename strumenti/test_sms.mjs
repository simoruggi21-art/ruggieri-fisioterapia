// Prove del promemoria SMS: node strumenti/test_sms.mjs
import assert from 'node:assert/strict';
import { normalizePhone, inSendingHours, isDue, smsText } from '../supabase/functions/sms-reminders/message.js';

const at = (s) => Date.parse(s);
assert.equal(normalizePhone('333 123 4567'), '+393331234567');
assert.equal(normalizePhone('0039 3331234567'), '+393331234567');
assert.equal(normalizePhone('06 1234'), null);
assert.equal(inSendingHours(at('2026-12-14T07:00:00+01:00')), false);
assert.equal(inSendingHours(at('2026-12-14T08:00:00+01:00')), true);
assert.equal(isDue(at('2026-12-15T10:00:00+01:00'), at('2026-12-14T11:00:00+01:00')), true);
assert.equal(isDue(at('2026-12-14T12:00:00+01:00'), at('2026-12-14T11:00:00+01:00')), false);
const base = { start: at('2026-12-15T10:00:00+01:00'), end: at('2026-12-15T11:00:00+01:00'), now: at('2026-12-14T11:00:00+01:00'), signature: 'Studio.' };
assert.equal(smsText({ ...base, name: 'mario rossi' }), "Ciao Mario, ti ricordo il tuo appuntamento domani alle 10:00 (durata un'ora). Se hai bisogno di spostarlo scrivimi pure. Studio.");
assert.match(smsText({ ...base, name: 'Mario Rossi', formal: true }), /^Gentile Mario Rossi, le ricordo il suo appuntamento domani alle 10:00/);
console.log('promemoria SMS: prove superate');
