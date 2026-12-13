// Lettura di un calendario iCalendar (.ics) e calcolo delle ore da chiudere in agenda.
// Funzioni pure, provate con: node strumenti/test_calendario.mjs
const TZ = 'Europe/Rome';
const HOUR = 3600000;
const DAY = 86400000;
const WD = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

const fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
function localParts(ms) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
// Ora locale italiana -> istante (gestisce ora legale).
export function romeToUtc(y, m, d, h = 0, mi = 0) {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off = (t) => { const p = localParts(t); return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s) - t; };
  let t = guess - off(guess);
  t = guess - off(t);
  return t;
}

// Una data dell'ics come "ora di calendario": { day: giorni dal 1970, h, mi, allDay, utc }
function parseDate(value, params) {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?/);
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (h === undefined || params.includes('VALUE=DATE') && !value.includes('T')) {
    return { day: Date.UTC(+y, +mo - 1, +d) / DAY, h: 0, mi: 0, allDay: true };
  }
  if (z) {
    const p = localParts(Date.UTC(+y, +mo - 1, +d, +h, +mi));
    return { day: Date.UTC(p.y, p.m - 1, p.d) / DAY, h: p.h, mi: p.mi, allDay: false };
  }
  // Senza Z si assume l'ora italiana (e' il fuso dei calendari dello studio).
  return { day: Date.UTC(+y, +mo - 1, +d) / DAY, h: +h, mi: +mi, allDay: false };
}

const instant = (day, h, mi) => {
  const d = new Date(day * DAY);
  return romeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), h, mi);
};
const keyOf = (dt) => `${dt.day}:${dt.allDay ? '' : dt.h * 60 + dt.mi}`;

export function parseIcs(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events = [];
  let ev = null;
  let depth = 0;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { ev = { exdates: new Set() }; depth = 0; continue; }
    if (!ev) continue;
    if (line.startsWith('BEGIN:')) { depth += 1; continue; }
    if (line === 'END:VEVENT') { if (ev.start) events.push(ev); ev = null; continue; }
    if (line.startsWith('END:')) { depth -= 1; continue; }
    if (depth) continue;
    const at = line.indexOf(':');
    if (at < 0) continue;
    const [name, ...params] = line.slice(0, at).split(';');
    const value = line.slice(at + 1);
    const p = params.join(';');
    if (name === 'DTSTART') ev.start = parseDate(value, p);
    else if (name === 'DTEND') ev.end = parseDate(value, p);
    else if (name === 'DURATION') ev.duration = value;
    else if (name === 'UID') ev.uid = value;
    else if (name === 'SUMMARY') ev.summary = value.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ');
    else if (name === 'RRULE') ev.rrule = Object.fromEntries(value.split(';').map((kv) => kv.split('=')));
    else if (name === 'EXDATE') value.split(',').forEach((v) => { const d = parseDate(v, p); if (d) ev.exdates.add(keyOf(d)); });
    else if (name === 'RECURRENCE-ID') ev.recurrenceId = parseDate(value, p);
    else if (name === 'STATUS') ev.status = value;
    else if (name === 'TRANSP') ev.transp = value;
  }
  return events;
}

// Giorni (numero dal 1970) in cui cade una ricorrenza, fino a "last".
function occurrenceDays(ev, last) {
  const r = ev.rrule;
  const first = ev.start.day;
  if (!r) return [first];
  const interval = Number(r.INTERVAL || 1);
  const count = r.COUNT ? Number(r.COUNT) : Infinity;
  const until = r.UNTIL ? parseDate(r.UNTIL, '').day : Infinity;
  const end = Math.min(last, until);
  const byday = r.BYDAY ? r.BYDAY.split(',') : null;
  const out = [];
  const weekday = (day) => (day + 4) % 7; // 1/1/1970 era giovedi'
  const d0 = new Date(first * DAY);
  // BYDAY nel mese: «MO» è ogni lunedì, «1MO» il primo, «-1FR» l'ultimo venerdì.
  const onByday = (day) => {
    const d = new Date(day * DAY);
    const nth = Math.ceil(d.getUTCDate() / 7);
    const fromEnd = -Math.ceil((new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate() - d.getUTCDate() + 1) / 7);
    return byday.some((b) => { const m = b.match(/^([+-]?\d)?(\w\w)$/); return m && m[2] === WD[weekday(day)] && (!m[1] || +m[1] === nth || +m[1] === fromEnd); });
  };
  for (let day = first; day <= end && out.length < count; day += 1) {
    const d = new Date(day * DAY);
    let hit = false;
    if (r.FREQ === 'DAILY') hit = (day - first) % interval === 0 && (!byday || byday.includes(WD[weekday(day)]));
    else if (r.FREQ === 'WEEKLY') {
      const week = Math.floor((day + 3) / 7) - Math.floor((first + 3) / 7); // settimane da lunedi'
      hit = week % interval === 0 && (byday ? byday.includes(WD[weekday(day)]) : weekday(day) === weekday(first));
    } else if (r.FREQ === 'MONTHLY' && r.BYSETPOS && byday) {
      // es. «ultimo giorno lavorativo»: tra i giorni ammessi del mese si prendono solo le posizioni chieste
      const months = (d.getUTCFullYear() - d0.getUTCFullYear()) * 12 + d.getUTCMonth() - d0.getUTCMonth();
      if (months % interval === 0) {
        const set = [];
        const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
        for (let n = 1; n <= last; n += 1) {
          const x = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), n) / DAY;
          if (onByday(x)) set.push(x);
        }
        hit = r.BYSETPOS.split(',').some((p) => set[+p > 0 ? +p - 1 : set.length + +p] === day);
      }
    } else if (r.FREQ === 'MONTHLY') {
      const months = (d.getUTCFullYear() - d0.getUTCFullYear()) * 12 + d.getUTCMonth() - d0.getUTCMonth();
      if (months % interval === 0) {
        if (byday) hit = onByday(day);
        else hit = d.getUTCDate() === Number(r.BYMONTHDAY || d0.getUTCDate());
      }
    } else if (r.FREQ === 'YEARLY') {
      hit = d.getUTCMonth() === d0.getUTCMonth() && d.getUTCDate() === d0.getUTCDate() && (d.getUTCFullYear() - d0.getUTCFullYear()) % interval === 0;
    }
    if (hit) out.push(day);
  }
  return out;
}

/**
 * Intervalli da chiudere [inizio, fine] in millisecondi, tra "from" e "to".
 * closeAllDay: chiude 8-19 anche gli eventi di tutto il giorno senza "mattina"/"pomeriggio".
 */
export function busyIntervals(text, { from, to, closeAllDay = false }) {
  const events = parseIcs(text);
  const overridden = new Set(events.filter((e) => e.recurrenceId).map((e) => `${e.uid}|${keyOf(e.recurrenceId)}`));
  const lastDay = Math.ceil(to / DAY);
  const out = [];
  for (const ev of events) {
    if (ev.status === 'CANCELLED') continue;
    const allDay = ev.start.allDay;
    const title = (ev.summary || '').toLowerCase();
    const morning = /mattin/.test(title);
    const afternoon = /pomeri/.test(title);
    // Gli eventi "libero" non chiudono, salvo i turni scritti come giornata intera.
    if (ev.transp === 'TRANSPARENT' && !(allDay && (morning || afternoon || closeAllDay))) continue;
    if (allDay && !morning && !afternoon && !closeAllDay) continue;
    const spanDays = allDay ? Math.max(1, (ev.end ? ev.end.day : ev.start.day + 1) - ev.start.day) : 1;
    let length = 0;
    if (!allDay) {
      if (ev.end) length = instant(ev.end.day, ev.end.h, ev.end.mi) - instant(ev.start.day, ev.start.h, ev.start.mi);
      else {
        const m = String(ev.duration || 'PT1H').match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/);
        length = (+(m?.[1] || 0)) * DAY + (+(m?.[2] || 0)) * HOUR + (+(m?.[3] || 0)) * 60000;
      }
    }
    for (const day of occurrenceDays(ev, lastDay)) {
      const k = keyOf({ ...ev.start, day });
      if (!ev.recurrenceId && (ev.exdates.has(k) || overridden.has(`${ev.uid}|${k}`))) continue;
      if (allDay) {
        for (let i = 0; i < spanDays; i += 1) {
          if (morning && !afternoon) out.push([instant(day + i, 9, 0), instant(day + i, 13, 0)]);
          else if (afternoon && !morning) out.push([instant(day + i, 15, 0), instant(day + i, 19, 0)]);
          else out.push([instant(day + i, 8, 0), instant(day + i, 19, 0)]);
        }
      } else {
        const start = instant(day, ev.start.h, ev.start.mi);
        out.push([start, start + length]);
      }
    }
  }
  return out.filter(([a, b]) => b > from && a < to && b > a);
}

export function merge(intervals) {
  const out = [];
  for (const [a, b] of [...intervals].sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b); else out.push([a, b]);
  }
  return out;
}

export function subtract(intervals, occupied) {
  let out = merge(intervals);
  for (const [a, b] of merge(occupied)) {
    out = out.flatMap(([s, e]) => {
      if (b <= s || a >= e) return [[s, e]];
      return [[s, Math.min(a, e)], [Math.max(b, s), e]].filter(([x, y]) => y > x);
    });
  }
  return out;
}

// Spezza in caselle di un'ora (come le chiusure fatte a mano). Ritagli sotto i 15 minuti ignorati.
export function hourly(intervals) {
  const out = [];
  for (const [a, b] of intervals) {
    let t = a;
    while (t < b) {
      const next = Math.min(b, (Math.floor(t / HOUR) + 1) * HOUR);
      if (next - t >= 15 * 60000) out.push([t, next]);
      t = next;
    }
  }
  return out;
}

export const uidFor = ([a, b]) => `cal:${new Date(a).toISOString()}_${new Date(b).toISOString()}`;

// Cosa cambiare in agenda: occupied = righe non nate dal calendario, existing = quelle nate dal calendario.
export function plan({ busy, occupied, existing, skipped, from }) {
  const free = subtract(busy, occupied);
  const wanted = hourly(free).filter(([a]) => a >= from);
  // Un ritaglio sotto i 15 minuti lasciato da una prenotazione resta finché il calendario è occupato.
  const shortAndBusy = (e) => {
    const a = Date.parse(e.slot_start);
    const b = Date.parse(e.slot_end);
    return b - a < 15 * 60000 && free.some(([s, t]) => s <= a && t >= b);
  };
  const wantedIds = new Set(wanted.map(uidFor));
  const have = new Set(existing.map((e) => e.closure_uid));
  return {
    remove: existing.filter((e) => !wantedIds.has(e.closure_uid) && !shortAndBusy(e)).map((e) => e.id),
    add: wanted.filter((w) => !have.has(uidFor(w)) && !skipped.has(uidFor(w)))
      .map((w) => ({ patient_id: null, status: 'chiuso', slot_start: new Date(w[0]).toISOString(), slot_end: new Date(w[1]).toISOString(), closure_uid: uidFor(w) })),
  };
}
