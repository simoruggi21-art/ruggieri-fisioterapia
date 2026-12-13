// Presa visione dell'informativa (artt. 13-14 GDPR): chiesta una volta al paziente che non
// l'ha ancora registrata (i profili creati dallo studio non passano dalla registrazione).
import { supabase } from './supabaseClient.js';

export function askPrivacyAck(profile) {
  if (!profile || profile.role !== 'patient' || profile.terms_accepted_at || document.getElementById('privacyAck')) return;
  const overlay = document.createElement('div');
  overlay.id = 'privacyAck';
  overlay.className = 'modal-overlay';
  overlay.style.display = 'flex';
  overlay.innerHTML = `<div class="modal-box" role="dialog" aria-modal="true" aria-labelledby="privacyAckTitle">
    <p class="label">i tuoi dati</p>
    <h3 class="heading-lg" id="privacyAckTitle" style="font-size:22px;">Informativa privacy</h3>
    <p class="text-dim" style="margin-top:10px; line-height:1.6;">Qui trovi appuntamenti, esercizi e messaggi, compresi dati sulla tua salute. Prima di continuare leggi <a href="privacy.html" target="_blank" rel="noopener" style="color:var(--text); text-decoration:underline;">come vengono trattati</a>.</p>
    <p class="auth-error" role="alert"></p>
    <button type="button" class="btn btn-primary" style="margin-top:16px;">Ho letto l'informativa</button>
  </div>`;
  const button = overlay.querySelector('button');
  button.onclick = async () => {
    button.disabled = true;
    const at = new Date().toISOString();
    const { error } = await supabase.from('profiles').update({ terms_accepted_at: at }).eq('id', profile.id);
    if (error) {
      button.disabled = false;
      overlay.querySelector('.auth-error').textContent = 'Non riesco a salvare, riprova.';
      return;
    }
    profile.terms_accepted_at = at;
    overlay.remove();
  };
  document.body.appendChild(overlay);
}
