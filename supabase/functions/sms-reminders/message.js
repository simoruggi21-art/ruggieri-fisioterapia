// Testo, numero e finestre del promemoria SMS. Funzioni pure: node strumenti/test_sms.mjs
const TZ = 'Europe/Rome';
export const HOURS_MAX = 24;
export const HOURS_MIN = 3;

const parts = (ms) => Object.fromEntries(new Intl.DateTimeFormat('it-IT', { timeZone: TZ, hourCycle: 'h23', weekday: 'long', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  .formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
const dayNumber = (p) => Date.UTC(+p.year, +p.month - 1, +p.day) / 86400000;
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : '');

export function normalizePhone(tel) {
  let c = String(tel || '').replace(/[^\d+]/g, '');
  if (c.startsWith('00')) c = '+' + c.slice(2);
  if (!c.startsWith('+')) {
    if (c.startsWith('39') && c.length >= 11) c = '+' + c;
    else if (/^3\d{8,9}$/.test(c)) c = '+39' + c;
    else return null;
  }
  return /^\+\d{8,15}$/.test(c) ? c : null;
}

// Si scrive solo tra le 07:30 e le 21:30 italiane.
export function inSendingHours(now) {
  const p = parts(now);
  const minutes = +p.hour * 60 + +p.minute;
  return minutes >= 7 * 60 + 30 && minutes <= 21 * 60 + 30;
}

export function isDue(start, now) {
  const hours = (start - now) / 3600000;
  return hours >= HOURS_MIN && hours <= HOURS_MAX;
}

function when(start, now) {
  const s = parts(start);
  const days = dayNumber(s) - dayNumber(parts(now));
  const time = `${s.hour}:${s.minute}`;
  if (days === 0) return `oggi alle ${time}`;
  if (days === 1) return `domani alle ${time}`;
  return `${s.weekday} ${s.day} ${MONTHS[+s.month - 1]} alle ${time}`;
}

export function smsText({ name, formal, start, end, now, signature }) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  const first = cap(words[0] || '');
  const minutes = Math.round((end - start) / 60000);
  const duration = minutes === 60 ? "un'ora" : `${minutes} minuti`;
  const at = when(start, now);
  if (formal) {
    // Nome e cognome: forma di cortesia che non richiede "sig." o "sig.ra".
    return `Gentile ${words.map(cap).join(' ')}, le ricordo il suo appuntamento ${at} (durata ${duration}). Se ha bisogno di spostarlo mi scriva pure. ${signature}`;
  }
  return `Ciao ${first}, ti ricordo il tuo appuntamento ${at} (durata ${duration}). Se hai bisogno di spostarlo scrivimi pure. ${signature}`;
}
