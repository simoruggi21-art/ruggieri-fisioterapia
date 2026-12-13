// Promemoria SMS 24 ore prima della seduta, inviato dal server (non serve più il Mac acceso).
// Fornitore: Smshosting (italiano). Le chiavi stanno solo nei "secrets" della funzione:
//   SMSHOSTING_AUTH_KEY, SMSHOSTING_AUTH_SECRET, SMS_SENDER (facoltativo)
// Con {"dryRun": true} mostra cosa partirebbe senza inviare.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { HOURS_MAX, HOURS_MIN, inSendingHours, isDue, normalizePhone, smsText } from './message.js';

const SIGNATURE = 'Simone Ruggieri, fisioterapia.';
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
  const { data } = await db.auth.getUser((req.headers.get('authorization') || '').replace(/^Bearer /i, ''));
  if (!data?.user) return false;
  const { data: profile } = await db.from('profiles').select('role').eq('id', data.user.id).single();
  return profile?.role === 'admin';
}

// 'sent' partito, 'failed' rifiutato (si riprova), 'unknown' nessuna risposta (non si riprova: niente doppioni).
async function send(to: string, text: string) {
  const body = new URLSearchParams({ to: to.replace('+', ''), text });
  const sender = Deno.env.get('SMS_SENDER');
  if (sender) body.set('from', sender);
  const auth = btoa(`${Deno.env.get('SMSHOSTING_AUTH_KEY')}:${Deno.env.get('SMSHOSTING_AUTH_SECRET')}`);
  try {
    const res = await fetch('https://api.smshosting.it/rest/api/sms/send', {
      method: 'POST',
      headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && Number(data.smsInserted ?? 1) > 0) return 'sent';
    console.error('smshosting', res.status, data.errorCode || data.errorMsg || '');
    return res.status >= 500 ? 'unknown' : 'failed';
  } catch (e) {
    console.error('smshosting', e instanceof Error ? e.message : e);
    return 'unknown';
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST' || !(await allowed(req))) return json({ error: 'non autorizzato' }, 401);
  const dryRun = (await req.json().catch(() => ({})))?.dryRun === true;
  const configured = !!(Deno.env.get('SMSHOSTING_AUTH_KEY') && Deno.env.get('SMSHOSTING_AUTH_SECRET'));
  if (!configured && !dryRun) return json({ configured, sent: 0 });

  const now = Date.now();
  const { data: appts, error } = await db.from('appointments')
    .select('id, patient_id, slot_start, slot_end, profiles(full_name, phone, sms_reminders, sms_formal)')
    .eq('status', 'confermato')
    .gte('slot_start', new Date(now + HOURS_MIN * 3600000).toISOString())
    .lte('slot_start', new Date(now + HOURS_MAX * 3600000).toISOString());
  if (error) { console.error(error); return json({ error: 'lettura non riuscita' }, 500); }

  const out = { configured, sent: 0, failed: 0, noPhone: 0, preview: [] as string[] };
  if (!dryRun && !inSendingHours(now)) return json(out);
  for (const a of appts || []) {
    const p = a.profiles as any;
    const start = Date.parse(a.slot_start);
    if (!p || p.sms_reminders === false || !isDue(start, now)) continue;
    const phone = normalizePhone(p.phone);
    if (!phone) { out.noPhone++; continue; }
    const text = smsText({ name: p.full_name, formal: p.sms_formal, start, end: Date.parse(a.slot_end), now, signature: SIGNATURE });
    if (dryRun) {
      const { data: done } = await db.from('sms_log').select('status').eq('appointment_id', a.id).eq('slot_start', a.slot_start).maybeSingle();
      if (!done) out.preview.push(text);
      continue;
    }
    // Si prenota la riga prima di inviare: due esecuzioni insieme non mandano due SMS.
    const claim = await db.from('sms_log').insert({ appointment_id: a.id, slot_start: a.slot_start, status: 'unknown' });
    if (claim.error) continue;
    const result = await send(phone, text);
    const row = () => ({ appointment_id: a.id, slot_start: a.slot_start });
    if (result === 'failed') { out.failed++; await db.from('sms_log').delete().match(row()); }
    else { if (result === 'sent') out.sent++; await db.from('sms_log').update({ status: result }).match(row()); }
  }
  return json(out);
});
