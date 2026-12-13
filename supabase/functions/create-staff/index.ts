import { createClient } from 'jsr:@supabase/supabase-js@2';

const SITE = 'https://ruggierifisio.it';
const ROLE_LABEL: Record<string, string> = { technician: 'tecnico', operator: 'operatore' };

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

Deno.serve(async (req) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Non autenticato' }), { status: 401, headers: cors });
    }
    const supabaseUser = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: userData, error: userErr } = await supabaseUser.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Non autenticato' }), { status: 401, headers: cors });
    }
    // '*' perché studio_id esiste solo dopo la separazione tra studi.
    const { data: profile } = await supabaseUser.from('profiles').select('*').eq('id', userData.user.id).single();
    const allowed = !!profile && (profile.role === 'admin' || (profile.role === 'technician' && profile.full_access === true));
    if (!allowed) {
      return new Response(JSON.stringify({ error: 'Solo l\'amministratore o un tecnico con accesso completo puo\' creare account del team' }), { status: 403, headers: cors });
    }

    const body = await req.json();
    const full_name = (body.full_name || '').trim();
    const email = (body.email || '').trim().toLowerCase();
    const phone = body.phone || null;
    const role = body.role === 'operator' ? 'operator' : 'technician';
    if (!full_name || !email) {
      return new Response(JSON.stringify({ error: 'Nome ed email sono obbligatori' }), { status: 400, headers: cors });
    }

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: crypto.randomUUID(),
      email_confirm: true,
      user_metadata: { full_name },
    });
    if (createErr) {
      return new Response(JSON.stringify({ error: createErr.message }), { status: 400, headers: cors });
    }
    const newId = created.user.id;
    const studio = profile.studio_id ? { studio_id: profile.studio_id } : {};
    const { error: updErr } = await admin.from('profiles').update({ role, full_name, phone, ...studio }).eq('id', newId);
    if (updErr) {
      await admin.auth.admin.deleteUser(newId);
      return new Response(JSON.stringify({ error: 'Impossibile impostare il ruolo: ' + updErr.message }), { status: 500, headers: cors });
    }

    let sent = false;
    const { data: linkData } = await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo: `${SITE}/app` } });
    // Link verso il sito: il codice si usa solo quando la persona preme "Continua",
    // cosi' i controlli automatici della posta non lo consumano.
    const hashed = linkData?.properties?.hashed_token as string | undefined;
    const link = hashed ? `${SITE}/app?invite=${encodeURIComponent(hashed)}` : (linkData?.properties?.action_link as string | undefined);
    if (link) {
      const label = ROLE_LABEL[role];
      const html = `<p>Ciao ${esc(full_name)},</p>
<p>Simone Ruggieri ti ha creato un accesso come <strong>${label}</strong> all'area riservata dello studio.</p>
<p>Per attivarlo scegli la tua password:</p>
<p><a href="${esc(link)}" style="display:inline-block;padding:12px 22px;background:#B08A55;color:#14161A;text-decoration:none;border-radius:4px;font-weight:600">Scegli la tua password</a></p>
<p>Se il link è scaduto, vai su <a href="${SITE}/app">${SITE.replace('https://', '')}/app</a>, tocca «Primo accesso o password dimenticata» e inserisci questa stessa email.</p>`;
      const text = `Ciao ${full_name},\n\nSimone Ruggieri ti ha creato un accesso come ${label} all'area riservata dello studio.\n\nPer attivarlo scegli la tua password da questo link:\n${link}\n\nSe il link è scaduto, vai su ${SITE}/app, tocca «Primo accesso o password dimenticata» e inserisci questa stessa email.`;
      const { error: mailErr } = await admin.rpc('send_account_email', {
        to_email: email,
        email_subject: 'Il tuo accesso allo studio è pronto: scegli la password',
        email_html: html,
        email_text: text,
      });
      sent = !mailErr;
    }

    return new Response(JSON.stringify({ id: newId, role, invite_sent: sent }), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: cors });
  }
});
