// Logica dell'agenda dello studio, senza DOM né database (prove: node strumenti/test_agenda.mjs).

export const DAY_MS = 86400000;

export function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function mondayOf(date) {
  const d = startOfDay(date);
  return addDays(d, -((d.getDay() + 6) % 7));
}

export function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();

export function atMinutes(day, minutes) {
  const d = startOfDay(day);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d;
}

export const snap = (minutes, step = 15) => Math.round(minutes / step) * step;

export const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

// Gli eventi che si accavallano si dividono la larghezza della colonna.
// Riceve eventi con start/end (Date) di un solo giorno e restituisce {event, lane, lanes}.
export function layoutDay(events) {
  const sorted = [...events].sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  let group = [];
  let groupEnd = 0;
  const flush = () => {
    const lanes = [];
    const placed = group.map((event) => {
      let lane = lanes.findIndex((end) => end <= +event.start);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = +event.end;
      return { event, lane };
    });
    placed.forEach((p) => out.push({ ...p, lanes: lanes.length }));
    group = [];
  };
  for (const event of sorted) {
    if (group.length && +event.start >= groupEnd) flush();
    group.push(event);
    groupEnd = group.length === 1 ? +event.end : Math.max(groupEnd, +event.end);
  }
  if (group.length) flush();
  return out;
}

const WORK = new Set(['seduta', 'forse', 'fisioroute', 'fijlkam', 'cooperativa']);

// Due lavori nello stesso momento sono un problema ('lavoro'); un allenamento sopra un
// lavoro si sposta ('sport'). Chiusure e impegni di giornata intera non contano.
export function findConflicts(events) {
  const timed = events.filter((e) => !e.allDay && (WORK.has(e.kind) || e.kind === 'sport')).sort((a, b) => a.start - b.start);
  const out = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length && timed[j].start < timed[i].end; j++) {
      const a = timed[i];
      const b = timed[j];
      if (a.kind === 'sport' && b.kind === 'sport') continue;
      out.push({ a, b, type: a.kind === 'sport' || b.kind === 'sport' ? 'sport' : 'lavoro' });
    }
  }
  return out;
}

const plain = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const WEEKDAYS = [
  ['lun', 'lunedi'], ['mar', 'martedi'], ['mer', 'mercoledi'], ['gio', 'giovedi'],
  ['ven', 'venerdi'], ['sab', 'sabato'], ['dom', 'domenica'],
];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const FILLER = new Set(['alle', 'ore', 'il', 'per', 'con', 'dalle', 'di', 'e', 'seduta', 'appuntamento']);

const monthIndex = (word) => (word.length >= 3 ? MONTHS.findIndex((m) => m === word || m.slice(0, 3) === word) : -1);

function yearFor(day, month, now) {
  const year = now.getFullYear();
  const d = new Date(year, month, day);
  // Senza anno si intende la prossima ricorrenza, con due mesi di tolleranza all'indietro.
  return d < addDays(now, -60) ? year + 1 : year;
}

function validDate(y, m, d) {
  const out = new Date(y, m, d);
  return out.getMonth() === m && out.getDate() === d ? out : null;
}

// «paola mer 13», «damiano domani 15.30», «sergio 26/12 10:30-11:30 forse», «chiudi ven 14-16».
// weekStart è il lunedì della settimana che si sta guardando: «mer» è il mercoledì di quella
// settimana; se invece è la settimana in corso ed è già passato, è il mercoledì dopo.
export function parseCommand(text, { now = new Date(), weekStart = mondayOf(new Date()), patients = [] } = {}) {
  let tokens = plain(text).replace(/(\d)\s*[-–]\s*(\d)/g, '$1-$2').split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;

  const type = tokens[0] === 'chiudi' ? 'close' : 'appt';
  if (type === 'close') tokens = tokens.slice(1);

  let forse = false;
  let day = null;
  let from = null;
  let to = null;
  let duration = null;
  const names = [];
  const today = startOfDay(now);

  const toMin = (h, m) => {
    const hours = Number(h);
    const mins = Number(m || 0);
    return hours >= 6 && hours <= 23 && mins < 60 ? hours * 60 + mins : null;
  };

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i].replace(/[,;]+$/, '');
    let m;
    if (t === 'forse' || t === '?') { forse = true; continue; }
    if (t === 'oggi') { day = today; continue; }
    if (t === 'domani') { day = addDays(today, 1); continue; }
    if (t === 'dopodomani') { day = addDays(today, 2); continue; }

    const weekday = WEEKDAYS.findIndex((w) => w.includes(t));
    if (weekday >= 0) {
      day = addDays(weekStart, weekday);
      if (+weekStart === +mondayOf(now) && day < today) day = addDays(day, 7);
      continue;
    }

    if ((m = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) {
      const d = Number(m[1]);
      const mo = Number(m[2]) - 1;
      const y = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : yearFor(d, mo, now);
      day = validDate(y, mo, d);
      if (!day) return { type, error: `La data ${t} non esiste.` };
      continue;
    }

    // «23 dicembre»
    if (/^\d{1,2}$/.test(t) && tokens[i + 1] && monthIndex(tokens[i + 1]) >= 0) {
      const d = Number(t);
      const mo = monthIndex(tokens[i + 1]);
      day = validDate(yearFor(d, mo, now), mo, d);
      if (!day) return { type, error: `La data ${t} ${tokens[i + 1]} non esiste.` };
      i += 1;
      continue;
    }

    if ((m = t.match(/^(\d{1,2})(?:[:.](\d{2}))?-(\d{1,2})(?:[:.](\d{2}))?$/))) {
      from = toMin(m[1], m[2]);
      to = toMin(m[3], m[4]);
      if (from === null || to === null || to <= from) return { type, error: `Orario «${t}» non valido.` };
      continue;
    }

    if ((m = t.match(/^(\d{1,2})[:.](\d{2})$/)) || (m = t.match(/^(\d{1,2})$/))) {
      const value = toMin(m[1], m[2]);
      if (value === null) return { type, error: `Orario «${t}» non valido.` };
      from = value;
      continue;
    }

    if ((m = t.match(/^(\d{2,3})(?:m|min)$/))) { duration = Number(m[1]); continue; }
    if ((m = t.match(/^(\d)h(\d{2})?$/))) { duration = Number(m[1]) * 60 + Number(m[2] || 0); continue; }

    if (!FILLER.has(t)) names.push(t);
  }

  if (from === null) return { type, error: 'Manca l\'orario (es. 15.30).' };
  if (!day) return { type, error: 'Manca il giorno (es. mer, domani, 23/12).' };

  const start = atMinutes(day, from);
  const end = atMinutes(day, to ?? from + (duration ?? 60));
  const result = { type, start, end, forse };

  if (type === 'close') return result;
  if (!names.length) return { ...result, error: 'Manca il nome del paziente.' };

  const candidates = patients.filter((p) => {
    const words = plain(p.full_name).split(/\s+/);
    return names.every((n) => words.some((w) => w.startsWith(n)));
  });
  // A parità, vince chi ha il nome o il cognome scritto per intero.
  const exact = candidates.filter((p) => names.every((n) => plain(p.full_name).split(/\s+/).includes(n)));
  const chosen = exact.length === 1 ? exact : candidates;
  if (!chosen.length) return { ...result, error: `Nessun paziente «${names.join(' ')}». Usa «+ Nuovo» per registrarlo.` };
  if (chosen.length > 1) return { ...result, candidates: chosen, error: `Più pazienti: ${chosen.slice(0, 4).map((p) => p.full_name).join(', ')}. Scrivi anche il cognome.` };
  return { ...result, patient: chosen[0] };
}
