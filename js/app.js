import * as auth from './auth.js';
import { hasFullAccess, isManager, isStaff } from './state.js';
import { qs, showToast } from './ui.js';
import * as agenda from './agenda.js';
import * as chat from './chat.js';
import * as patients from './patients.js';
import * as operators from './operators.js';
import * as profileAdmin from './profileAdmin.js';
import * as finance from './finance.js';
import * as notifications from './notifications.js';
import * as checkin from './checkin.js';
import * as blog from './blog.js';
import * as aiAssistant from './aiAssistant.js';
import * as shiftSync from './shiftSync.js';
import { wireCalendarSync } from './calendarSync.js';
import * as contactRequests from './contactRequests.js';
import { initCookieBanner, reopenCookieBanner } from './cookieConsent.js';
import { initTheme, wireThemeTrigger, promptThemeIfUnset } from './theme.js';
import * as preferences from './preferences.js';
import * as home from './home.js';
import { askPrivacyAck } from './privacyAck.js';
import { supabase } from './supabaseClient.js';

const ROLE_LABELS = { admin: 'Amministratore', technician: 'Tecnico', operator: 'Operatore', patient: 'Paziente' };

async function safeRun(label, fn) {
  try {
    await fn();
  } catch (err) {
    console.error(`Errore nella sezione "${label}":`, err);
  }
}

async function boot(state) {
  const body = document.body;
  body.classList.toggle('authed', !!state.session);
  body.classList.remove('role-admin', 'role-technician', 'role-operator', 'role-patient');
  if (state.profile) body.classList.add('role-' + state.profile.role);
  // Tecnico con accesso completo: stessa interfaccia dell'amministratore (tranne l'eliminazione dei pazienti).
  body.classList.toggle('full-access', hasFullAccess());
  if (hasFullAccess()) body.classList.add('role-admin');
  // "Impostazioni" esiste solo per l'admin: per chiunque altro (logout,
  // login di un paziente/operatore sullo stesso browser) non deve restare
  // agganciata da una sessione precedente.
  if (!isManager()) body.classList.remove('showing-settings');

  renderNavUser(state);

  try {
    if (state.session && state.profile) {
      askPrivacyAck(state.profile);
      // Ogni sezione e' isolata dalle altre: un errore in una (es. agenda)
      // non deve mai impedire il funzionamento delle altre (es. chat) — prima
      // di questo isolamento, un errore imprevisto in una singola sezione
      // interrompeva silenziosamente il caricamento di tutte quelle successive.
      await safeRun('notifiche', async () => {
        await notifications.refresh();
        notifications.startPolling();
      });
      await safeRun('agenda', () => agenda.render());
      await safeRun('home', () => home.render());
      await safeRun('chat', () => chat.render());
      if (isStaff()) await safeRun('pazienti', () => patients.render());
      if (isStaff()) await safeRun('richieste', () => contactRequests.render());
      if (isStaff()) await safeRun('assistente ai', () => aiAssistant.render());
      if (!isStaff()) {
        await safeRun('preferenze', async () => preferences.render());
        await safeRun('il mio percorso', () => patients.renderOwnProtocol());
        await safeRun('i miei esercizi', () => patients.renderOwnExercises());
      }
      if (isManager()) {
        await safeRun('impostazioni', () => profileAdmin.render());
        await safeRun('blog', () => blog.renderAdmin());
      }
      if (hasFullAccess()) {
        await safeRun('operatori', () => operators.render());
        await safeRun('gestionale', () => finance.render());
      }
      if (!isStaff()) await safeRun('check-in', () => checkin.maybeShowPopup());
    }
  } catch (err) {
    console.error('Errore durante il caricamento della pagina:', err);
    showToast('Problema di connessione: alcuni contenuti potrebbero non essere aggiornati.', 'error');
  }
}

// "Impostazioni" si apre come schermata a se stante (vedi CSS
// body.showing-settings) invece che con il normale scroll: la tendina la
// apre, un click su un qualsiasi altro link della nav la richiude.
// Il menu viene spostato come figlio diretto di <body> e posizionato con
// position:fixed calcolato dal trigger, invece di restare dentro
// .nav-inner: sotto gli 860px quel contenitore diventa scorrevole
// (overflow-x:auto, che per spec CSS clippa anche in verticale) e
// taglierebbe via il menu, rendendolo invisibile.
function wireSettingsDropdown() {
  const trigger = qs('#settingsDropdownTrigger');
  const menu = qs('#settingsMenu');
  const settingsLink = qs('#settingsNavLink');
  if (!trigger || !menu || !settingsLink) return;

  document.body.appendChild(menu);

  function positionMenu() {
    const r = trigger.getBoundingClientRect();
    menu.style.top = `${r.bottom + 8}px`;
    menu.style.left = `${r.left}px`;
  }

  trigger.onclick = (e) => {
    e.stopPropagation();
    const opening = !menu.classList.contains('open');
    if (opening) positionMenu();
    menu.classList.toggle('open');
  };
  document.addEventListener('click', () => menu.classList.remove('open'));
  menu.addEventListener('click', (e) => e.stopPropagation());
  window.addEventListener('resize', () => { if (menu.classList.contains('open')) positionMenu(); });

  settingsLink.onclick = () => {
    document.body.classList.add('showing-settings');
    menu.classList.remove('open');
  };
  // Gli altri link della tendina portano a una sezione normale: chiudono il menu
  // e, se era aperta la schermata Impostazioni, la richiudono.
  menu.querySelectorAll('a').forEach((a) => {
    if (a.id === 'settingsNavLink') return;
    a.addEventListener('click', () => {
      document.body.classList.remove('showing-settings');
      menu.classList.remove('open');
    });
  });
  qs('#navLinks').querySelectorAll('a').forEach((a) => {
    if (a.id !== 'settingsNavLink') a.addEventListener('click', () => document.body.classList.remove('showing-settings'));
  });
}

function renderNavUser(state) {
  const area = qs('#navUserArea');
  if (!area) return;
  if (state.session && state.profile) {
    area.innerHTML = `
      <span class="role-tag">${ROLE_LABELS[state.profile.role] || ''}</span>
      <span>${state.profile.full_name || state.profile.email || ''}</span>
      <button class="btn btn-ghost btn-small" id="logoutBtn">Esci</button>
    `;
    qs('#logoutBtn').onclick = () => auth.signOut();
  } else {
    area.innerHTML = `<a href="#accesso" class="btn btn-ghost btn-small">Accedi / Registrati</a>`;
  }
}

// Link ricevuti per email. Due casi:
// - "#error_code=otp_expired" (link scaduto o gia' usato, spesso aperto in anticipo da un
//   antivirus o dall'app di posta): spiega cosa e' successo e apre il modulo per riceverne uno nuovo;
// - "?invite=<codice>": il link di invito/reimpostazione. Il codice si usa solo quando la
//   persona preme "Continua", cosi' un controllo automatico del link non lo consuma.
function showExpiredLinkHelp(info) {
  const loginForm = qs('#loginForm');
  const forgotForm = qs('#forgotForm');
  if (loginForm && forgotForm) { loginForm.style.display = 'none'; forgotForm.style.display = 'flex'; }
  qs('#authInfo').textContent = '';
  qs('#authError').textContent = info || 'Il link che hai aperto è scaduto o è già stato usato. Scrivi qui sotto la tua email: ti mandiamo subito un link nuovo.';
  qs('#accesso')?.scrollIntoView();
}

function handleLinkParams() {
  const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
  if (hash.get('error_code') || hash.get('error') === 'access_denied') {
    history.replaceState(null, '', location.pathname);
    showExpiredLinkHelp();
    return;
  }
  const token = new URLSearchParams(location.search).get('invite');
  if (!token) return;
  const overlay = qs('#inviteContinueOverlay');
  overlay.style.display = 'flex';
  qs('#inviteContinueBtn').onclick = async () => {
    const btn = qs('#inviteContinueBtn');
    btn.disabled = true;
    const { error } = await supabase.auth.verifyOtp({ token_hash: token, type: 'recovery' });
    btn.disabled = false;
    if (error) {
      overlay.style.display = 'none';
      history.replaceState(null, '', location.pathname);
      showExpiredLinkHelp();
      return;
    }
    history.replaceState(null, '', location.pathname);
    overlay.style.display = 'none';
    qs('#passwordRecoveryOverlay').style.display = 'flex';
  };
}

function wirePasswordRecovery() {
  qs('#passwordRecoveryForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = qs('#newPassword').value;
    const p2 = qs('#newPassword2').value;
    const err = qs('#passwordRecoveryError');
    err.textContent = '';
    if (p1.length < 8) { err.textContent = 'La password deve avere almeno 8 caratteri.'; return; }
    if (p1 !== p2) { err.textContent = 'Le due password non coincidono.'; return; }
    const { error } = await auth.setNewPassword(p1);
    if (error) { err.textContent = 'Non sono riuscito a salvare la password: ' + error.message; return; }
    qs('#passwordRecoveryOverlay').style.display = 'none';
    qs('#newPassword').value = ''; qs('#newPassword2').value = '';
    showToast('Password salvata. Ora sei dentro.', 'ok');
  });
}

function wireAuthForms() {
  const tabLogin = qs('#authTabLogin');
  const tabSignup = qs('#authTabSignup');
  const loginForm = qs('#loginForm');
  const signupForm = qs('#signupForm');

  tabLogin.onclick = () => {
    tabLogin.classList.add('active'); tabSignup.classList.remove('active');
    loginForm.style.display = 'flex'; signupForm.style.display = 'none';
  };
  tabSignup.onclick = () => {
    tabSignup.classList.add('active'); tabLogin.classList.remove('active');
    signupForm.style.display = 'flex'; loginForm.style.display = 'none';
  };

  // Primo accesso / password dimenticata: l'utente inserisce l'email e riceve il link.
  const forgotForm = qs('#forgotForm');
  qs('#forgotLink').onclick = () => {
    loginForm.style.display = 'none'; forgotForm.style.display = 'flex';
    qs('#forgotEmail').value = qs('#loginEmail').value;
    qs('#authError').textContent = ''; qs('#authInfo').textContent = '';
  };
  qs('#forgotBackLink').onclick = () => {
    forgotForm.style.display = 'none'; loginForm.style.display = 'flex';
  };
  forgotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    await auth.requestPasswordReset(qs('#forgotEmail').value.trim());
    qs('#authError').textContent = '';
    qs('#authInfo').textContent = 'Se l\'indirizzo \u00e8 registrato, ti abbiamo mandato un\'email con il link per scegliere la password. Controlla anche la cartella spam.';
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = qs('#authError'); errEl.textContent = '';
    const { error } = await auth.signIn({
      email: qs('#loginEmail').value.trim(),
      password: qs('#loginPassword').value,
      remember: qs('#rememberMeCheckbox').checked,
    });
    if (error) errEl.textContent = 'Accesso non riuscito: ' + error.message;
  });

  signupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = qs('#authError'); const infoEl = qs('#authInfo');
    errEl.textContent = ''; infoEl.textContent = '';
    const { error, data } = await auth.signUp({
      email: qs('#signupEmail').value.trim(),
      password: qs('#signupPassword').value,
      fullName: qs('#signupFullName').value.trim(),
      phone: qs('#signupPhone').value.trim(),
      gender: qs('#signupGender').value,
      birthDate: qs('#signupBirthDate').value || null,
      reminders: qs('#remindersCheckbox').checked,
    });
    if (error) { errEl.textContent = 'Registrazione non riuscita: ' + error.message; return; }
    if (data?.session) {
      infoEl.textContent = 'Registrazione completata.';
    } else {
      signupForm.reset();
      qs('#signupSuccessOverlay').style.display = 'flex';
    }
  });

  const closeSignupSuccess = () => {
    qs('#signupSuccessOverlay').style.display = 'none';
    tabLogin.click();
  };
  qs('#signupSuccessCloseBtn').onclick = closeSignupSuccess;
  qs('#signupSuccessOkBtn').onclick = closeSignupSuccess;
}

// Sfondo decorativo fisso (vedi .bg-orbits in index.html/styles.css): i
// cerchi restano fermi, i due archi dorati ruotano attorno al centro (210,210
// nel viewBox dell'SVG) in proporzione allo scroll. Usa l'attributo SVG
// "transform" (rotate(angolo cx cy)) invece del transform CSS perche' ruota
// in modo affidabile attorno a un punto arbitrario su ogni browser, senza le
// ambiguita' di transform-origin/transform-box sugli elementi SVG.
function wireOrbitBackground() {
  const arc1 = document.getElementById('orbitArc1');
  const arc2 = document.getElementById('orbitArc2');
  if (!arc1 || !arc2) return;
  let ticking = false;
  function update() {
    const y = window.scrollY;
    arc1.setAttribute('transform', `rotate(${y * 0.12} 210 210)`);
    arc2.setAttribute('transform', `rotate(${-y * 0.18} 210 210)`);
    ticking = false;
  }
  window.addEventListener('scroll', () => {
    if (!ticking) { requestAnimationFrame(update); ticking = true; }
  }, { passive: true });
  update();
}

function wirePasswordToggles() {
  document.querySelectorAll('.password-toggle').forEach((btn) => {
    btn.onclick = () => {
      const input = qs('#' + btn.dataset.target);
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.classList.toggle('is-visible', !showing);
    };
  });
}

// Un solo elemento mancante (es. dopo una futura modifica al markup) non deve
// interrompere il collegamento di tutti gli altri controlli della pagina: un
// singolo "qs(...).onclick = ..." che fallisce silenziosamente bloccherebbe
// anche il bottone di invio della chat, se capitasse prima nella lista.
function wireClick(id, handler) {
  const el = qs('#' + id);
  if (!el) { console.error('Elemento mancante in pagina: #' + id); return; }
  el.onclick = handler;
}

function wireChange(id, handler) {
  const el = qs('#' + id);
  if (!el) { console.error('Elemento mancante in pagina: #' + id); return; }
  el.onchange = handler;
}

function wireStaticControls() {
  wireClick('sendBtn', () => {
    const input = qs('#chatText');
    chat.sendMessage(input.value);
    input.value = '';
  });
  const chatText = qs('#chatText');
  if (chatText) chatText.addEventListener('keydown', (e) => { if (e.key === 'Enter') qs('#sendBtn')?.click(); });
  wireClick('attachBtn', () => qs('#fileInput')?.click());
  wireChange('fileInput', (e) => { if (e.target.files[0]) chat.sendAttachment(e.target.files[0]); e.target.value = ''; });
  wireClick('deleteChatBtn', () => {
    if (confirm('Eliminare definitivamente questa conversazione? Non si può annullare.')) chat.deleteThread();
  });

  wireClick('aiSendBtn', () => {
    const input = qs('#aiInput');
    aiAssistant.sendMessage(input.value);
    input.value = '';
  });
  const aiInput = qs('#aiInput');
  if (aiInput) aiInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); qs('#aiSendBtn')?.click(); }
  });
  wireClick('aiNewChatBtn', () => aiAssistant.newConversation());

  wireClick('weekPrevBtn', () => agenda.changeWeek(-1));
  wireClick('weekNextBtn', () => agenda.changeWeek(1));
  wireClick('weekTodayBtn', () => agenda.resetWeek());
  wireClick('closeTodayBtn', () => agenda.closeToday());
  wireCalendarSync();
  wireClick('shiftSyncOpenBtn', () => { shiftSync.resetShiftSync(); qs('#shiftSyncOverlay').style.display = 'flex'; });
  wireClick('shiftSyncCloseBtn', () => { qs('#shiftSyncOverlay').style.display = 'none'; });
  wireClick('shiftSyncDoneBtn', () => { qs('#shiftSyncOverlay').style.display = 'none'; });
  wireClick('shiftSyncCancelBtn', () => shiftSync.resetShiftSync());
  wireChange('shiftSyncFileInput', (e) => { if (e.target.files[0]) shiftSync.analyzeShiftScreenshot(e.target.files[0]); });
  wireClick('shiftSyncConfirmBtn', () => shiftSync.applyPendingClosures());

  wireClick('addServiceBtn', () => profileAdmin.addServiceRow());
  wireClick('saveProfileBtn', () => profileAdmin.saveProfile());
  wireClick('uploadPhotoBtn', () => qs('#profilePhotoInput')?.click());
  wireChange('profilePhotoInput', (e) => { if (e.target.files[0]) profileAdmin.uploadPhoto(e.target.files[0]); });
  wireClick('removePhotoBtn', () => profileAdmin.removePhoto());

  wireClick('uploadActionPhotoBtn', () => qs('#actionPhotoInput')?.click());
  wireChange('actionPhotoInput', (e) => { if (e.target.files[0]) profileAdmin.uploadActionPhoto(e.target.files[0]); e.target.value = ''; });
  wireClick('removeActionPhotoBtn', () => profileAdmin.removeActionPhoto());

  wireClick('uploadDetailPhotoBtn', () => qs('#detailPhotoInput')?.click());
  wireChange('detailPhotoInput', (e) => { if (e.target.files[0]) profileAdmin.uploadDetailPhoto(e.target.files[0]); e.target.value = ''; });
  wireClick('removeDetailPhotoBtn', () => profileAdmin.removeDetailPhoto());

  wireClick('uploadStudioPhotoBtn', () => qs('#studioPhotoInput')?.click());
  wireChange('studioPhotoInput', (e) => { if (e.target.files[0]) profileAdmin.uploadStudioPhoto(e.target.files[0]); e.target.value = ''; });
  wireClick('removeStudioPhotoBtn', () => profileAdmin.removeStudioPhoto());

  wireClick('btnForfettario', () => finance.setRegime('forfettario'));
  wireClick('btnOrdinario', () => finance.setRegime('ordinario'));
  ['annualRevenue', 'coeffRedd', 'aliquotaSostitutiva', 'deductExpenses', 'addRegCom', 'inpsRate'].forEach((id) => {
    const node = qs('#' + id);
    if (!node) { console.error('Elemento mancante in pagina: #' + id); return; }
    node.addEventListener('input', () => finance.updateRegimeCalc());
    node.addEventListener('change', () => finance.updateRegimeCalc());
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  wireAuthForms();
  wireStaticControls();
  wirePasswordToggles();
  wireSettingsDropdown();
  wireOrbitBackground();
  initTheme();
  wireThemeTrigger(() => ({ text: 'Scegli l\'aspetto del sito: chiaro o scuro.', dark: 'Scura', light: 'Chiara' }));
  initCookieBanner(() => promptThemeIfUnset(() => ({ text: 'Scegli l\'aspetto del sito: chiaro o scuro.', dark: 'Scura', light: 'Chiara' })));
  qs('#cookiePreferencesLink')?.addEventListener('click', (e) => { e.preventDefault(); reopenCookieBanner(); });
  checkin.wireCheckinModal();
  agenda.wireAppointmentModal();
  patients.wireRegisterPatientModal();
  operators.wireStaffModal();
  preferences.wire();
  wirePasswordRecovery();
  blog.wireAdmin();
  handleLinkParams();
  await auth.init(boot, () => { qs('#passwordRecoveryOverlay').style.display = 'flex'; });
});
