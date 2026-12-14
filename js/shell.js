// La cornice dell'area riservata: un menu semplice e una sola schermata alla volta,
// come su iPhone. Le sezioni della pagina restano quelle di prima: qui si sceglie quale si vede.
import { getState, isStaff, isAdmin, isManager, hasFullAccess } from './state.js';
import * as auth from './auth.js';
import { qs, el } from './ui.js';

// App privata dello studio: si apre solo con l'account del titolare.
const SECONDO_CERVELLO = 'https://secondo-cervello-simoruggi21-5594.vercel.app';

const ICONS = {
  calendario: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  protocollo: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4V3h6v1M9 11h6M9 15h4"/>',
  esercizi: '<circle cx="14" cy="4.5" r="1.8"/><path d="m7 21 3.5-5 3 2v4M10.500 16l1-6-4 2-1 3M11.500 10l3 3 4 1"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  oggi: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  pazienti: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.8-4 3.4-6 6.500-6s5.700 2 6.500 6M16 5.500a3 3 0 0 1 0 5.800M18 14.500c2 .8 3.2 2.6 3.500 5.500"/>',
  richieste: '<path d="M4 13 6.500 5h11L20 13v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>',
  cervello: '<path d="M12 4a3.500 3.500 0 0 0-6 2.500A3.500 3.500 0 0 0 4.500 12 3.500 3.500 0 0 0 7 17.500 3 3 0 0 0 12 19zM12 4a3.500 3.500 0 0 1 6 2.500 3.500 3.500 0 0 1 1.500 5.500 3.500 3.500 0 0 1-2.500 5.500 3 3 0 0 1-5 1.500z"/>',
  soldi: '<rect x="3" y="6" width="18" height="12" rx="2.500"/><circle cx="12" cy="12" r="2.800"/>',
  grafico: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  impostazioni: '<circle cx="12" cy="12" r="3"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M18.700 5.300l-2.100 2.100M7.400 16.600l-2.100 2.100"/>',
};
const icon = (name) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const PATIENT = [
  { view: 'home', label: 'I miei appuntamenti', icon: 'calendario' },
  { view: 'mio-percorso', label: 'Il mio protocollo', icon: 'protocollo' },
  { view: 'miei-esercizi', label: 'I miei esercizi', icon: 'esercizi' },
  { view: 'messaggi', label: 'Chat con il fisio', icon: 'chat', badge: 'messagesBadge' },
];
const staffItems = () => [
  { view: 'home', label: 'Oggi', icon: 'oggi' },
  { view: 'agenda', label: 'Agenda', icon: 'calendario', badge: 'agendaBadge' },
  { view: 'pazienti', label: 'Pazienti', icon: 'pazienti' },
  { view: 'messaggi', label: 'Messaggi', icon: 'chat', badge: 'messagesBadge' },
  { view: 'richieste', label: 'Richieste', icon: 'richieste', badge: 'requestsBadge' },
  isAdmin() && { href: SECONDO_CERVELLO, label: 'Secondo cervello', icon: 'cervello' },
].filter(Boolean);
const moreItems = () => (isStaff() ? [
  hasFullAccess() && { view: 'gestionale', label: 'Gestionale', icon: 'soldi' },
  hasFullAccess() && { view: 'situazione-annuale', label: 'Situazione annuale', icon: 'grafico' },
  isManager() && { view: 'profilo', label: 'Impostazioni', icon: 'impostazioni' },
].filter(Boolean) : []);

const ALIAS = { preferenze: 'privacy-account' };
const counts = {};

function views() {
  const items = isStaff() ? [...staffItems(), ...moreItems()] : PATIENT;
  // "agenda" serve anche al paziente: e' dove prenota.
  return [...items.map((i) => i.view).filter(Boolean), 'agenda', 'privacy-account'];
}

function titleOf(view) {
  if (view === 'privacy-account') return 'Privacy e account';
  if (view === 'agenda' && !isStaff()) return 'Prenota';
  return [...(isStaff() ? [...staffItems(), ...moreItems()] : PATIENT)].find((i) => i.view === view)?.label || '';
}

export function show(wanted) {
  const { session, profile } = getState();
  if (!session || !profile) return;
  const asked = ALIAS[wanted] || wanted;
  const view = views().includes(asked) ? asked : 'home';
  const changed = document.body.dataset.view !== view;
  document.body.dataset.view = view;
  const selected = view === 'agenda' && !isStaff() ? 'home' : view;
  document.querySelectorAll('#appMenu [data-view]').forEach((b) => {
    const on = b.dataset.view === selected;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  const title = qs('#viewTitle');
  if (title) title.textContent = titleOf(view);
  if (changed) requestAnimationFrame(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
    const chat = qs('#chatMessages');
    if (view === 'messaggi' && chat) chat.scrollTop = chat.scrollHeight;
  });
}

function go(view) {
  if (location.hash.slice(1) === view) show(view); else location.hash = view;
}

function item(entry) {
  const node = document.createElement(entry.href ? 'a' : 'button');
  node.className = 'app-item';
  if (entry.href) { node.href = entry.href; node.rel = 'noopener'; } else { node.type = 'button'; node.dataset.view = entry.view; node.onclick = () => go(entry.view); }
  node.innerHTML = `${icon(entry.icon)}<span></span><em class="app-count" data-count="${entry.view || ''}" data-badge="${entry.badge || ''}" style="display:none;"></em>`;
  node.querySelector('span').textContent = entry.label;
  return node;
}

// I numeri nel menu seguono quelli che l'app gia' calcola nella barra di prima.
function syncBadges() {
  document.querySelectorAll('#appMenu .app-count').forEach((node) => {
    const source = node.dataset.badge && qs('#' + node.dataset.badge);
    const mine = counts[node.dataset.count];
    const visible = source ? source.style.display !== 'none' : !!mine;
    node.style.display = visible ? '' : 'none';
    node.textContent = source ? source.textContent : (mine || '');
  });
}

export function setCount(view, value) {
  counts[view] = value;
  syncBadges();
}

export function render() {
  const { session, profile } = getState();
  const menu = qs('#appMenu');
  if (!menu) return;
  menu.innerHTML = '';
  if (!session || !profile) { delete document.body.dataset.view; return; }

  const first = (profile.full_name || '').trim().split(/\s+/)[0];
  menu.appendChild(el('p', 'app-hello', `Ciao${first ? ', ' + first : ''}`));
  const list = el('div', 'app-items');
  (isStaff() ? staffItems() : PATIENT).forEach((entry) => list.appendChild(item(entry)));
  menu.appendChild(list);

  const extra = moreItems();
  if (extra.length) {
    const more = el('details', 'app-more');
    more.appendChild(el('summary', '', 'Altro'));
    extra.forEach((entry) => more.appendChild(item(entry)));
    menu.appendChild(more);
  }

  const foot = el('div', 'app-foot');
  const privacy = el('button', '', 'Privacy e account');
  privacy.type = 'button';
  privacy.onclick = () => go('privacy-account');
  const site = el('a', '', 'Sito pubblico');
  site.href = 'index.html';
  const out = el('button', 'out', 'Esci');
  out.type = 'button';
  out.onclick = () => auth.signOut();
  foot.append(privacy, site, out);
  menu.appendChild(foot);

  syncBadges();
  show(location.hash.slice(1));
}

export function wire() {
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  qs('#viewBack')?.addEventListener('click', () => go('home'));
  qs('#privacyCookieBtn')?.addEventListener('click', () => qs('#cookiePreferencesLink')?.click());
  qs('#privacyThemeBtn')?.addEventListener('click', () => qs('#themeToggleBtn')?.click());
  qs('#privacyLogoutBtn')?.addEventListener('click', () => auth.signOut());
  const source = qs('#navLinks');
  if (source) new MutationObserver(syncBadges).observe(source, { subtree: true, childList: true, attributes: true, characterData: true });
}
