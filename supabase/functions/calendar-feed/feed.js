// Costruisce il calendario iCal delle sedute. Funzioni pure: node strumenti/test_feed.mjs
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, '\\$&').replace(/\r?\n/g, '\\n');
// Per carattere intero: alcune lettere occupano due unità UTF-16.
const cap = (s) => { const [head, ...tail] = s; return head.toUpperCase() + tail.join('').toLowerCase(); };

// Solo nome e iniziale del cognome: il calendario sta su servizi esterni.
export function shortName(full) {
  const words = String(full || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return 'paziente';
  return words.length === 1 ? cap(words[0]) : `${cap(words[0])} ${[...words[words.length - 1]][0].toUpperCase()}.`;
}

// Le righe più lunghe di 75 byte vanno spezzate (RFC 5545).
function fold(line) {
  const bytes = new TextEncoder();
  let out = '';
  let size = 0;
  for (const ch of line) {
    const n = bytes.encode(ch).length;
    if (size + n > 75) { out += '\r\n '; size = 1; }
    out += ch;
    size += n;
  }
  return out;
}

export function buildIcs(appointments, now = Date.now()) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Ruggieri Fisio//Sedute//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Ruggieri Fisio · sedute', 'X-WR-TIMEZONE:Europe/Rome', 'REFRESH-INTERVAL;VALUE=DURATION:PT15M', 'X-PUBLISHED-TTL:PT15M'];
  for (const a of appointments) {
    const pending = a.status === 'richiesto';
    const planned = a.status === 'previsto';
    const who = a.patient_id ? shortName(a.profiles?.full_name) : 'da registrare';
    lines.push('BEGIN:VEVENT', `UID:${a.id}@ruggierifisio.it`, `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(a.slot_start)}`, `DTEND:${stamp(a.slot_end)}`,
      `SUMMARY:${esc(`Seduta ${who}${pending ? ' (da confermare)' : planned ? ' (previsto)' : ''}`)}`,
      `STATUS:${pending || planned ? 'TENTATIVE' : 'CONFIRMED'}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
