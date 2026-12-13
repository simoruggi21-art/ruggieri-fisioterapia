// Da pubblicare insieme alla migrazione 20261213_studi.sql: senza la colonna studio_id non funziona.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
};
const reply = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return reply(401, { error: 'Non autenticato' });
    const supabaseUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userErr } = await supabaseUser.auth.getUser();
    if (userErr || !userData?.user) return reply(401, { error: 'Non autenticato' });
    const { data: profile } = await supabaseUser.from('profiles').select('role, studio_id').eq('id', userData.user.id).single();
    if (!profile || profile.role !== 'admin') return reply(403, { error: 'Solo l\'amministratore puo\' eliminare pazienti' });

    const { patient_id: patientId } = await req.json();
    if (!patientId) return reply(400, { error: 'patient_id mancante' });
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: target } = await admin.from('profiles').select('role, studio_id').eq('id', patientId).single();
    if (!target || target.role !== 'patient' || target.studio_id !== profile.studio_id) {
      return reply(400, { error: 'Il profilo indicato non e\' un paziente del tuo studio' });
    }
    const { error } = await admin.auth.admin.deleteUser(patientId);
    if (error) return reply(400, { error: error.message });
    return reply(200, { ok: true });
  } catch (e) {
    console.error(e);
    return reply(500, { error: 'Eliminazione non riuscita' });
  }
});
