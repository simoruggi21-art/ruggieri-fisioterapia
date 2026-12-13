import { createClient } from 'jsr:@supabase/supabase-js@2';

const SITE = 'https://ruggierifisio.it';
// Chi si registra col solo telefono ha un indirizzo tecnico, non recapitabile (dominio riservato .invalid):
// serve solo perche' l'account richiede un'email. Nel profilo l'email resta vuota.
const NO_EMAIL = '@senza-email.invalid';

function esc(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Invito: il paziente riceve un link per scegliere la propria password.
// Il link viene generato lato server e spedito con Resend (chiave nel Vault,
// letta solo dalla funzione di database send_account_email).
// Il link punta al sito (/app?invite=...) e il codice si usa solo quando la persona
// preme "Continua": cosi' i controlli automatici della posta non lo consumano.
async function sendInvite(admin: any, email: string, fullName: string) {
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: { redirectTo: `${SITE}/app` },
  });
  const hashed = data?.properties?.hashed_token as string | undefined;
  const fallback = data?.properties?.action_link as string | undefined;
  if (error || (!hashed && !fallback)) return { sent: false, link: null };
  const link = hashed ? `${SITE}/app?invite=${encodeURIComponent(hashed)}` : (fallback as string);
  const name = fullName || '';
  const html = `<p>Ciao ${esc(name)},</p>\n<p>Simone Ruggieri ha creato il tuo profilo personale: lì trovi i tuoi appuntamenti, gli esercizi che ti assegna e la chat per scrivergli.</p>\n<p>Per attivarlo scegli la tua password:</p>\n<p><a href="${esc(link)}" style="display:inline-block;padding:12px 22px;background:#B08A55;color:#14161A;text-decoration:none;border-radius:4px;font-weight:600">Scegli la tua password</a></p>\n<p>Se il link è scaduto, vai su <a href="${SITE}/app">${SITE.replace('https://', '')}/app</a>, tocca «Primo accesso o password dimenticata» e inserisci questa stessa email: ti arriva un nuovo link.</p>\n<p>A presto,<br>Simone Ruggieri</p>`;
  const text = `Ciao ${name},\n\nSimone Ruggieri ha creato il tuo profilo personale: lì trovi i tuoi appuntamenti, gli esercizi che ti assegna e la chat per scrivergli.\n\nPer attivarlo scegli la tua password da questo link:\n${link}\n\nSe il link è scaduto, vai su ${SITE}/app, tocca «Primo accesso o password dimenticata» e inserisci questa stessa email: ti arriva un nuovo link.\n\nA presto,\nSimone Ruggieri`;
  const { error: mailErr } = await admin.rpc('send_account_email', {
    to_email: email,
    email_subject: 'Il tuo profilo è pronto: scegli la password',
    email_html: html,
    email_text: text,
  });
  return { sent: !mailErr, link };
}

Deno.serve(async (req) => {
  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
  };
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const reply = (status: number, payload: unknown) => new Response(JSON.stringify(payload), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return reply(401, { error: 'Non autenticato' });

    const supabaseUser = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: userData, error: userErr } = await supabaseUser.auth.getUser();
    if (userErr || !userData?.user) return reply(401, { error: 'Non autenticato' });

    // '*' perché studio_id esiste solo dopo la separazione tra studi.
    const { data: profile } = await supabaseUser.from('profiles').select('*').eq('id', userData.user.id).single();
    if (!profile || (profile.role !== 'admin' && profile.role !== 'technician')) {
      return reply(403, { error: 'Solo amministratore e tecnici possono creare pazienti' });
    }

    const body = await req.json();
    const email = (body.email || '').trim().toLowerCase();
    const send_invite = body.send_invite !== false;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: 'Email non valida' });
    if (email.endsWith(NO_EMAIL)) return reply(400, { error: 'Email non valida' });

    const supabaseAdmin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Aggiunta dell'email a un paziente registrato col solo telefono. Vale esclusivamente per
    // quegli account: un'email gia' presente non si puo' sostituire da qui.
    if (body.patient_id) {
      if (!email) return reply(400, { error: 'Email obbligatoria' });
      const { data: target } = await supabaseAdmin.from('profiles').select('*').eq('id', body.patient_id).single();
      const { data: account } = await supabaseAdmin.auth.admin.getUserById(body.patient_id);
      const current = account?.user?.email || '';
      // Se un tentativo precedente si è fermato a metà (account aggiornato, profilo no) si può ripetere.
      const resume = !target?.email && current === email;
      if (!target || target.role !== 'patient' || target.studio_id !== profile.studio_id || !(current.endsWith(NO_EMAIL) || resume)) {
        return reply(400, { error: 'L\'email si può aggiungere solo a un paziente che non ne ha' });
      }
      const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(body.patient_id, { email, email_confirm: true });
      if (updErr) return reply(400, { error: updErr.message });
      const { error: profErr } = await supabaseAdmin.from('profiles').update({ email, appointment_emails: true }).eq('id', body.patient_id);
      if (profErr) return reply(500, { error: profErr.message });
      let invite = { sent: false, link: null as string | null };
      if (send_invite) invite = await sendInvite(supabaseAdmin, email, target.full_name || '');
      return reply(200, { id: body.patient_id, invite_sent: invite.sent, invite_link: invite.link });
    }

    const full_name = (body.full_name || '').trim();
    const phone = (body.phone || '').trim() || null;
    const gender = body.gender || null;
    const birth_date = body.birth_date || null;
    const phoneDigits = (phone || '').replace(/\D/g, '');

    if (!full_name || (!email && phoneDigits.length < 8)) {
      return reply(400, { error: 'Servono il nome e almeno uno tra email e telefono' });
    }

    if (!email) {
      // Senza email non c'e' un vincolo di unicita': si evita il doppione stesso nome e stesso numero.
      let query = supabaseAdmin.from('profiles').select('phone').eq('role', 'patient').ilike('full_name', full_name.replace(/[\\%_]/g, (c: string) => '\\' + c));
      if (profile.studio_id) query = query.eq('studio_id', profile.studio_id);
      const { data: same } = await query;
      if ((same || []).some((r: any) => (r.phone || '').replace(/\D/g, '').slice(-9) === phoneDigits.slice(-9))) {
        return reply(400, { error: 'Esiste già un paziente con questo nome e questo numero' });
      }
    }

    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: email || `p-${crypto.randomUUID()}${NO_EMAIL}`,
      password: crypto.randomUUID(),
      email_confirm: true,
      user_metadata: { full_name },
    });
    if (createErr) return reply(400, { error: createErr.message });

    const newId = created.user.id;
    const patch: Record<string, unknown> = { phone, gender, birth_date };
    // Il profilo nasce nello studio predefinito: va spostato in quello di chi lo crea.
    if (profile.studio_id) patch.studio_id = profile.studio_id;
    // Email vuota nel profilo: tutti gli invii automatici la saltano.
    if (!email) { patch.email = null; patch.appointment_emails = false; }
    const { error: patchErr } = await supabaseAdmin.from('profiles').update(patch).eq('id', newId);
    if (patchErr) {
      await supabaseAdmin.auth.admin.deleteUser(newId);
      return reply(500, { error: patchErr.message });
    }

    let invite = { sent: false, link: null as string | null };
    if (email && send_invite) invite = await sendInvite(supabaseAdmin, email, full_name);

    return reply(200, { id: newId, invite_sent: invite.sent, invite_link: invite.link });
  } catch (e) {
    return reply(500, { error: String(e) });
  }
});
