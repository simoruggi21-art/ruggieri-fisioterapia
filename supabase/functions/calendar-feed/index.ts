// Calendario iCal delle sedute, da sottoscrivere in Apple Calendar o Google Calendar
// (Notion Calendar mostra i calendari Google). L'accesso è la chiave nell'indirizzo.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildIcs } from './feed.js';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const DAY = 86400000;
const notFound = () => new Response('Non trovato', { status: 404 });

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return notFound();
  const token = new URL(req.url).searchParams.get('t') || '';
  if (!/^[0-9a-f]{64}$/.test(token)) return notFound();
  const fail = (e: unknown) => { console.error(e); return new Response('Errore', { status: 500 }); };
  const { data: feed, error: feedError } = await db.from('calendar_export').select('*').eq('token', token).maybeSingle();
  if (feedError) return fail(feedError);
  if (!feed) return notFound();

  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const until = new Date(Date.now() + 180 * DAY).toISOString();
  const rows: any[] = [];
  // A pagine: il server restituisce al massimo 1000 righe per richiesta.
  for (let page = 0; ; page += 1) {
    let query = db.from('appointments')
      .select('id, patient_id, slot_start, slot_end, status, price, profiles(full_name)')
      .or('status.in.(confermato,previsto,richiesto),and(status.eq.chiuso,price.not.is.null)')
      .gte('slot_start', since).lte('slot_start', until)
      .order('slot_start').order('id');
    if (feed.studio_id) query = query.eq('studio_id', feed.studio_id);
    const { data, error } = await query.range(page * 1000, page * 1000 + 999);
    if (error) return fail(error);
    rows.push(...(data || []));
    if ((data || []).length < 1000) break;
  }
  return new Response(buildIcs(rows), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300' },
  });
});
