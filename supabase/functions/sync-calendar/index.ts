// Chiude in agenda le ore occupate nei calendari dello studio (indirizzi segreti iCal).
// Chiamata dal cron ogni 30 minuti (intestazione x-cron-secret) o dal titolare ("Aggiorna ora").
// Non salva titoli né descrizioni degli eventi: solo gli orari chiusi.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { busyIntervals, plan } from './calendar.js';

const HOSTS = [/^calendar\.google\.com$/, /(^|\.)icloud\.com$/, /^outlook\.(live|office365)\.com$/];
const DAYS_AHEAD = 60;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function allowed(req: Request) {
  const secret = req.headers.get('x-cron-secret');
  if (secret) return (await db.rpc('calendar_cron_ok', { secret })).data === true;
  const token = (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
  const { data } = await db.auth.getUser(token);
  if (!data?.user) return false;
  const { data: profile } = await db.from('profiles').select('role').eq('id', data.user.id).single();
  return profile?.role === 'admin';
}

async function readFeed(url: string) {
  const u = new URL(url.replace(/^webcal:/i, 'https:'));
  if (u.protocol !== 'https:' || !HOSTS.some((h) => h.test(u.hostname))) throw new Error('indirizzo non ammesso');
  const res = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`il calendario ha risposto ${res.status}`);
  const text = await res.text();
  if (text.length > 5_000_000 || !text.includes('BEGIN:VCALENDAR')) throw new Error('non è un calendario iCal');
  return text;
}

async function all<T>(q: PromiseLike<{ data: T[] | null; error: unknown }>) {
  const { data, error } = await q;
  if (error) throw error;
  return data || [];
}

// Tutte le righe, a pagine: il server ne restituisce al massimo 1000 per richiesta.
async function paged(query: () => any) {
  const rows: any[] = [];
  for (let page = 0; ; page += 1) {
    const part = await all<any>(query().order('id').range(page * 1000, page * 1000 + 999));
    rows.push(...part);
    if (part.length < 1000) return rows;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST' || !(await allowed(req))) return json({ error: 'non autorizzato' }, 401);
  try {
    const feeds = await all<any>(db.from('calendar_feeds').select('*').eq('enabled', true));
    const now = Date.now();
    const to = now + DAYS_AHEAD * 86400000;
    const from = Math.ceil(now / 3600000) * 3600000;
    const iso = (t: number) => new Date(t).toISOString();
    const errors: string[] = [];
    let added = 0;
    let removed = 0;
    // Ogni studio ha i suoi calendari e la sua agenda (senza la colonna studio_id c'è un solo gruppo).
    // Contano anche gli studi con ore chiuse da un calendario ormai scollegato: vanno riaperte.
    const closed = await paged(() => db.from('appointments').select('*').not('closure_uid', 'is', null).gt('slot_end', iso(from)));
    const studios = [...new Set([...feeds, ...closed].map((f) => f.studio_id))];
    if (!studios.length) studios.push(undefined);
    // Le riaperture a mano valgono al massimo per i 60 giorni letti: le vecchie si cancellano.
    await db.from('calendar_skips').delete().lt('created_at', iso(now - 90 * 86400000));
    const skips = await all<any>(db.from('calendar_skips').select('*'));
    for (const studio of studios) {
      const busy: number[][] = [];
      let failed = false;
      for (const feed of feeds.filter((f) => f.studio_id === studio)) {
        let error: string | null = null;
        try {
          busy.push(...busyIntervals(await readFeed(feed.url), { from, to, closeAllDay: feed.close_all_day }));
        } catch (e) {
          error = e instanceof Error ? e.message : 'errore';
          errors.push(`${feed.label}: ${error}`);
          failed = true;
        }
        await db.from('calendar_feeds').update({ last_sync: new Date().toISOString(), last_error: error }).eq('id', feed.id);
      }
      const rows = await paged(() => {
        const query = db.from('appointments').select('id, slot_start, slot_end, closure_uid')
          .in('status', ['richiesto', 'previsto', 'confermato', 'chiuso']).gt('slot_end', iso(from)).lt('slot_start', iso(to));
        return studio ? query.eq('studio_id', studio) : query;
      });
      const skipped = new Set(skips.filter((r) => r.studio_id === studio).map((r) => r.closure_uid));
      const changes = plan({
        busy,
        occupied: rows.filter((r) => !r.closure_uid).map((r) => [Date.parse(r.slot_start), Date.parse(r.slot_end)]),
        existing: rows.filter((r) => r.closure_uid && Date.parse(r.slot_start) >= from),
        skipped,
        from,
      });
      // Se un calendario non si legge non si riapre nulla: meglio un'ora chiusa in più.
      if (!failed && changes.remove.length) {
        const { error } = await db.from('appointments').delete().in('id', changes.remove).eq('status', 'chiuso');
        if (error) throw error;
        removed += changes.remove.length;
      }
      for (const row of changes.add) {
        const { error } = await db.from('appointments').insert(studio ? { ...row, studio_id: studio } : row);
        if (!error) added++; // sovrapposizioni e periodi bloccati: l'ora è già non prenotabile
      }
    }
    return json({ feeds: feeds.length, added, removed, errors });
  } catch (e) {
    console.error(e);
    return json({ error: 'sincronizzazione non riuscita' }, 500);
  }
});
