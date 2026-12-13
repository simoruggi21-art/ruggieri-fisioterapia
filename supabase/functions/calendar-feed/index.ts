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
  const { data: feed } = await db.from('calendar_export').select('*').eq('token', token).maybeSingle();
  if (!feed) return notFound();

  let query = db.from('appointments')
    .select('id, patient_id, slot_start, slot_end, status, price, profiles(full_name)')
    .or('status.in.(confermato,richiesto),and(status.eq.chiuso,price.not.is.null)')
    .gte('slot_start', new Date(Date.now() - 30 * DAY).toISOString())
    .lte('slot_start', new Date(Date.now() + 180 * DAY).toISOString())
    .order('slot_start');
  if (feed.studio_id) query = query.eq('studio_id', feed.studio_id);
  const { data, error } = await query.limit(1000);
  if (error) { console.error(error); return new Response('Errore', { status: 500 }); }
  return new Response(buildIcs(data || []), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300' },
  });
});
