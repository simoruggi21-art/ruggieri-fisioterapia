// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: teal; icon-glyph: calendar-check;
//
// Ruggieri Fisio · widget e azioni rapide per iPhone (Scriptable).
//
// Cosa fa
//   Widget: appuntamenti di oggi, richieste da confermare, messaggi da leggere,
//           pazienti a cui mancano sedute questa settimana.
//   Toccando il widget (o lanciando lo script): confermi/rifiuti le richieste,
//   chiudi un orario in agenda, apri il sito.
//
// Come parla col sito
//   Direttamente col database del sito (Supabase), con il TUO account di staff.
//   Valgono gli stessi permessi del sito: niente chiavi di servizio, niente Mac.
//   La password la scrivi solo qui sul telefono la prima volta e NON viene salvata:
//   resta nel Portachiavi dell'iPhone solo il token di accesso rinnovabile.
//
// Cosa NON fa, di proposito
//   Non annulla sedute (parte un'email al paziente), non mostra note cliniche né finanze.
//
// Questo file vive nel repository del sito: strumenti/iphone/Ruggieri Fisio.js

// ---------- impostazioni ----------
const SUPABASE_URL = "https://gtwusdalznsugvamdysy.supabase.co";
// Chiave pubblica ("publishable"): è la stessa che il sito carica nel browser, non è un segreto.
const SUPABASE_ANON_KEY = "sb_publishable_Cgx-e4KlTxM62QUtfag9FQ_cpybZ_KN";
const SITO = "https://ruggierifisio.it";
// true = nomi per intero nel widget; false = "Paola O." (più discreto sulla Home e a telefono bloccato)
const NOMI_COMPLETI = false;
const ORA_APERTURA = 9;
const ORA_CHIUSURA = 19;
const AGGIORNA_WIDGET_MIN = 15;

const K_REFRESH = "rf.refresh";
const K_ACCESS = "rf.access";
const K_EXP = "rf.exp";
const K_EMAIL = "rf.email";

// ---------- colori ----------
const C = {
  bg: Color.dynamic(new Color("#f4f5f3"), new Color("#14161a")),
  ink: Color.dynamic(new Color("#0e1a20"), new Color("#ece9e4")),
  muted: Color.dynamic(new Color("#5d6a70"), new Color("#928e88")),
  accent: Color.dynamic(new Color("#7a5a2c"), new Color("#b08a55")),
  warn: Color.dynamic(new Color("#b3521e"), new Color("#e39a62")),
  ok: Color.dynamic(new Color("#2e6b43"), new Color("#7a9b76")),
};

// ---------- utilità pure ----------
const pad = (n) => String(n).padStart(2, "0");
const hhmm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const giorno = (d) => d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function nomeBreve(full) {
  const parti = String(full || "").trim().split(/\s+/).filter(Boolean);
  if (!parti.length) return "—";
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
  if (NOMI_COMPLETI) return parti.map(cap).join(" ");
  if (parti.length === 1) return cap(parti[0]);
  return `${cap(parti[0])} ${parti[parti.length - 1].charAt(0).toUpperCase()}.`;
}

function mondayOf(date) {
  const m = new Date(date);
  m.setHours(0, 0, 0, 0);
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}

// Stessa logica di js/carePlan.js del sito
function planWindow(p, now = new Date()) {
  const interval = Math.max(1, p.weeks_between_sessions || 1);
  const monday = mondayOf(now);
  const start = new Date(monday);
  start.setDate(start.getDate() - (interval - 1) * 7);
  const end = new Date(monday);
  end.setDate(end.getDate() + 7);
  const overridden = p.week_target_week === dayKey(monday) && p.week_target_override != null;
  const target = overridden ? p.week_target_override : (p.sessions_per_week || 0);
  return { start, end, target };
}

function headerValue(headers, name) {
  const k = Object.keys(headers || {}).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? headers[k] : null;
}

// "0-0/5" -> 5, "*/0" -> 0
function totaleDaRange(range) {
  const m = String(range || "").match(/\/(\d+)$/);
  return m ? parseInt(m[1], 10) : 0;
}

// Tratti liberi di [start,end) dati gli intervalli già occupati (ordinati per inizio)
function buchi(start, end, occupati) {
  const out = [];
  let cur = new Date(start);
  for (const o of occupati) {
    const s = new Date(o.slot_start);
    const e = new Date(o.slot_end);
    if (s > cur) out.push([new Date(cur), new Date(Math.min(s.getTime(), end.getTime()))]);
    if (e > cur) cur = e;
    if (cur >= end) break;
  }
  if (cur < end) out.push([new Date(cur), new Date(end)]);
  return out.filter(([a, b]) => b > a);
}

// ---------- accesso ----------
async function richiestaToken(grant, body) {
  const req = new Request(`${SUPABASE_URL}/auth/v1/token?grant_type=${grant}`);
  req.method = "POST";
  req.headers = { apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" };
  req.body = JSON.stringify(body);
  const text = await req.loadString();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* risposta non JSON */ }
  const status = req.response.statusCode;
  const ok = status >= 200 && status < 300 && !!(data && data.access_token);
  return { ok, status, data };
}

function salvaSessione(d) {
  Keychain.set(K_ACCESS, d.access_token);
  Keychain.set(K_REFRESH, d.refresh_token);
  Keychain.set(K_EXP, String(Date.now() + (d.expires_in || 3600) * 1000));
}

function dimenticaSessione() {
  [K_ACCESS, K_REFRESH, K_EXP].forEach((k) => { if (Keychain.contains(k)) Keychain.remove(k); });
}

async function accedi() {
  const a = new Alert();
  a.title = "Accedi a Ruggieri Fisio";
  a.message = "Stesso account dell'area riservata. La password non viene salvata.";
  a.addTextField("Email", Keychain.contains(K_EMAIL) ? Keychain.get(K_EMAIL) : "");
  a.addSecureTextField("Password", "");
  a.addAction("Accedi");
  a.addCancelAction("Annulla");
  if ((await a.presentAlert()) !== 0) return false;
  const email = a.textFieldValue(0).trim();
  const password = a.textFieldValue(1);
  if (!email || !password) return false;
  const r = await richiestaToken("password", { email, password });
  if (!r.ok) {
    const e = new Alert();
    e.title = "Accesso non riuscito";
    e.message = "Controlla email e password.";
    e.addAction("OK");
    await e.presentAlert();
    return false;
  }
  Keychain.set(K_EMAIL, email);
  salvaSessione(r.data);
  return true;
}

// Un solo rinnovo alla volta: il widget fa più richieste in parallelo e il token di
// rinnovo si usa una volta sola, quindi tutte devono aspettare la stessa promessa.
let tokenInCorso = null;
async function accessToken(interattivo) {
  if (!tokenInCorso) tokenInCorso = leggiToken(interattivo);
  const t = await tokenInCorso;
  if (!t) tokenInCorso = null;
  return t;
}

// Restituisce un token valido, rinnovandolo se serve. Dal widget non chiede mai nulla.
async function leggiToken(interattivo) {
  if (Keychain.contains(K_ACCESS) && Keychain.contains(K_EXP) && Number(Keychain.get(K_EXP)) > Date.now() + 60000) {
    return Keychain.get(K_ACCESS);
  }
  if (Keychain.contains(K_REFRESH)) {
    const r = await richiestaToken("refresh_token", { refresh_token: Keychain.get(K_REFRESH) });
    if (r.ok) { salvaSessione(r.data); return r.data.access_token; }
    // Si dimentica l'accesso solo se il sito dice che il rinnovo non è più valido,
    // non per un errore passeggero (rete, server).
    if (r.status === 400 || r.status === 401 || r.status === 403) dimenticaSessione();
    else throw new Error("RETE");
  }
  if (interattivo && (await accedi())) return Keychain.get(K_ACCESS);
  return null;
}

// ---------- accesso ai dati ----------
let INTERATTIVO = false;

async function api(path, opts = {}, secondoTentativo = false) {
  const token = await accessToken(INTERATTIVO);
  if (!token) throw new Error("NO_AUTH");
  const req = new Request(`${SUPABASE_URL}/rest/v1/${path}`);
  req.method = opts.method || "GET";
  req.headers = Object.assign({
    apikey: SUPABASE_ANON_KEY,
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  }, opts.prefer ? { Prefer: opts.prefer } : {});
  if (opts.body !== undefined) req.body = JSON.stringify(opts.body);
  const text = await req.loadString();
  const status = req.response.statusCode;
  if (status === 401 && !secondoTentativo) {
    // Token scaduto durante una sessione lunga nell'app: lo si rinnova e si riprova una volta.
    tokenInCorso = null;
    if (Keychain.contains(K_EXP)) Keychain.set(K_EXP, "0");
    return api(path, opts, true);
  }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  return { status, data, headers: req.response.headers || {} };
}

const okStatus = (s) => s >= 200 && s < 300;

async function conta(path) {
  const r = await api(`${path}&limit=1`, { prefer: "count=exact" });
  return okStatus(r.status) ? totaleDaRange(headerValue(r.headers, "content-range")) : 0;
}

async function carica() {
  const inizio = new Date(); inizio.setHours(0, 0, 0, 0);
  const fine = new Date(inizio); fine.setDate(fine.getDate() + 1);
  const ora = new Date().toISOString();

  const [oggi, richieste, messaggi, contatti, pazienti] = await Promise.all([
    api(`appointments?select=id,slot_start,slot_end,status,profiles(full_name),appointment_notes(treatment_text)&status=in.(confermato,richiesto,chiuso)&slot_start=gte.${inizio.toISOString()}&slot_start=lt.${fine.toISOString()}&order=slot_start.asc`),
    api(`appointments?select=id,slot_start,slot_end,profiles(full_name,appointment_emails)&status=eq.richiesto&slot_start=gte.${ora}&order=slot_start.asc&limit=20`),
    conta("messages?select=id&read_by_staff=eq.false"),
    conta("contact_requests?select=id&status=neq.contattata"),
    api("profiles?select=id,full_name,sessions_per_week,sessions_total,week_target_override,week_target_week,weeks_between_sessions&role=eq.patient&care_status=eq.in_trattamento"),
  ]);

  const nota = (x) => { const n = Array.isArray(x.appointment_notes) ? x.appointment_notes[0] : x.appointment_notes; return n && n.treatment_text ? n.treatment_text : null; };
  const listaOggi = (okStatus(oggi.status) ? oggi.data : [])
    .map((a) => ({
      id: a.id,
      start: new Date(a.slot_start),
      end: new Date(a.slot_end),
      stato: a.status,
      nome: a.status === "chiuso" ? (nota(a) ? nomeBreve(nota(a)) : null) : nomeBreve(a.profiles && a.profiles.full_name),
    }))
    .filter((a) => a.nome); // le chiusure senza nota non sono sedute

  const listaRichieste = (okStatus(richieste.status) ? richieste.data : []).map((a) => ({
    id: a.id,
    start: new Date(a.slot_start),
    end: new Date(a.slot_end),
    nome: nomeBreve(a.profiles && a.profiles.full_name),
    email: !!(a.profiles && a.profiles.appointment_emails),
  }));

  let mancanti = [];
  const elenco = (okStatus(pazienti.status) ? pazienti.data : []).filter((p) => p.sessions_per_week || p.sessions_total);
  if (elenco.length) {
    const ids = elenco.map((p) => p.id).join(",");
    const ap = await api(`appointments?select=patient_id,slot_start,slot_end,status&patient_id=in.(${ids})&status=in.(richiesto,confermato)`);
    const tutte = okStatus(ap.status) ? ap.data : [];
    mancanti = elenco.map((p) => {
      const w = planWindow(p);
      const prenotate = tutte.filter((a) => a.patient_id === p.id && new Date(a.slot_start) >= w.start && new Date(a.slot_start) < w.end).length;
      return { nome: nomeBreve(p.full_name), mancano: w.target ? Math.max(0, w.target - prenotate) : 0 };
    }).filter((p) => p.mancano > 0).sort((a, b) => b.mancano - a.mancano || a.nome.localeCompare(b.nome));
  }

  return { oggi: listaOggi, richieste: listaRichieste, messaggi, contatti, mancanti };
}

// ---------- widget ----------
function testo(parent, s, size, colore, bold) {
  const t = parent.addText(String(s));
  t.font = bold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = colore || C.ink;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;
  return t;
}

function riga(parent, quando, nome, size, colore) {
  const r = parent.addStack();
  r.layoutHorizontally();
  r.centerAlignContent();
  const t = testo(r, quando, size, C.accent, true);
  t.lineLimit = 1;
  r.addSpacer(6);
  testo(r, nome, size, colore || C.ink, false);
  r.addSpacer();
  return r;
}

function badge(parent, n, etichetta) {
  const s = parent.addStack();
  s.layoutHorizontally();
  s.centerAlignContent();
  testo(s, n, 15, n > 0 ? C.warn : C.muted, true);
  s.addSpacer(4);
  testo(s, etichetta, 11, C.muted, false);
}

function sezione(parent, titolo) {
  const t = testo(parent, titolo.toUpperCase(), 10, C.muted, true);
  t.textOpacity = 0.9;
}

function prossimi(d) {
  const ora = Date.now();
  return d.oggi.filter((a) => a.end.getTime() > ora);
}

function costruisciWidget(d, errore) {
  const w = new ListWidget();
  w.backgroundColor = C.bg;
  w.refreshAfterDate = new Date(Date.now() + AGGIORNA_WIDGET_MIN * 60000);
  w.url = URLScheme.forRunningScript();
  const fam = config.widgetFamily || "medium";

  if (errore) {
    sezione(w, "Ruggieri Fisio");
    w.addSpacer(6);
    testo(w, errore === "NO_AUTH" ? "Tocca per accedere" : "Dati non disponibili", 14, C.ink, true);
    w.addSpacer(2);
    testo(w, errore === "NO_AUTH" ? "Apri lo script e inserisci email e password." : "Riprova tra poco.", 11, C.muted, false);
    return w;
  }

  const prox = prossimi(d);

  if (fam === "accessoryRectangular" || fam === "accessoryInline" || fam === "accessoryCircular") {
    if (fam === "accessoryInline") { w.addText(`Oggi ${d.oggi.length} · ${d.richieste.length} richieste`); return w; }
    if (fam === "accessoryCircular") { const t = w.addText(String(d.richieste.length)); t.font = Font.boldSystemFont(24); return w; }
    const a = w.addText(`Oggi: ${d.oggi.length} sedute`); a.font = Font.boldSystemFont(12);
    const p = prox[0];
    const b = w.addText(p ? `${hhmm(p.start)} ${p.nome}` : "Nessun altro oggi"); b.font = Font.systemFont(12);
    const c = w.addText(`Richieste ${d.richieste.length} · Msg ${d.messaggi}`); c.font = Font.systemFont(11);
    return w;
  }

  if (fam === "small") {
    sezione(w, "Oggi");
    w.addSpacer(2);
    testo(w, d.oggi.length === 1 ? "1 seduta" : `${d.oggi.length} sedute`, 18, C.ink, true);
    w.addSpacer(4);
    const p = prox[0];
    if (p) { testo(w, hhmm(p.start), 20, C.accent, true); testo(w, p.nome, 13, C.ink, false); }
    else testo(w, "Nessun altro oggi", 12, C.muted, false);
    w.addSpacer();
    badge(w, d.richieste.length, d.richieste.length === 1 ? "richiesta" : "richieste");
    badge(w, d.messaggi, d.messaggi === 1 ? "messaggio" : "messaggi");
    return w;
  }

  const colonne = w.addStack();
  colonne.layoutHorizontally();
  const sx = colonne.addStack();
  sx.layoutVertically();
  sezione(sx, `Oggi · ${d.oggi.length}`);
  sx.addSpacer(4);
  const max = fam === "large" ? 7 : 4;
  const mostra = d.oggi.slice(0, max);
  if (!mostra.length) testo(sx, "Nessuna seduta oggi", 13, C.muted, false);
  mostra.forEach((a) => {
    const passata = a.end.getTime() <= Date.now();
    riga(sx, hhmm(a.start), (a.stato === "richiesto" ? "? " : a.stato === "chiuso" ? "• " : "") + a.nome, 13, passata ? C.muted : C.ink);
    sx.addSpacer(2);
  });
  if (d.oggi.length > max) testo(sx, `+${d.oggi.length - max} altre`, 11, C.muted, false);
  sx.addSpacer();

  colonne.addSpacer(10);
  const dx = colonne.addStack();
  dx.layoutVertically();
  sezione(dx, "Da fare");
  dx.addSpacer(4);
  badge(dx, d.richieste.length, d.richieste.length === 1 ? "richiesta" : "richieste");
  dx.addSpacer(3);
  badge(dx, d.messaggi, d.messaggi === 1 ? "messaggio" : "messaggi");
  dx.addSpacer(3);
  badge(dx, d.contatti, d.contatti === 1 ? "contatto" : "contatti");
  dx.addSpacer();

  if (fam === "large") {
    w.addSpacer(8);
    if (d.richieste.length) {
      sezione(w, "Da confermare");
      w.addSpacer(3);
      d.richieste.slice(0, 3).forEach((r) => { riga(w, `${giorno(r.start)} ${hhmm(r.start)}`, r.nome, 12); w.addSpacer(2); });
      w.addSpacer(6);
    }
    if (d.mancanti.length) {
      sezione(w, "Sedute mancanti questa settimana");
      w.addSpacer(3);
      d.mancanti.slice(0, 3).forEach((p) => { riga(w, `−${p.mancano}`, p.nome, 12, C.ink); w.addSpacer(2); });
    }
    w.addSpacer();
  }
  return w;
}

// ---------- azioni (app) ----------
async function messaggio(titolo, testoMsg) {
  const a = new Alert();
  a.title = titolo;
  a.message = testoMsg || "";
  a.addAction("OK");
  await a.presentAlert();
}

async function decidiRichiesta(r) {
  const a = new Alert();
  a.title = `${r.nome} · ${giorno(r.start)} ${hhmm(r.start)}`;
  a.message = r.email
    ? "Se confermi o rifiuti, al paziente parte un'email."
    : "Questo paziente non riceve email di conferma.";
  a.addAction("Conferma");
  a.addDestructiveAction("Rifiuta");
  a.addCancelAction("Annulla");
  const scelta = await a.presentAlert();
  if (scelta === -1) return false;
  const stato = scelta === 0 ? "confermato" : "rifiutato";
  const res = await api(`appointments?id=eq.${r.id}&status=eq.richiesto`, {
    method: "PATCH",
    prefer: "return=representation",
    body: { status: stato, updated_at: new Date().toISOString() },
  });
  if (!okStatus(res.status) || !Array.isArray(res.data) || !res.data.length) {
    await messaggio("Non riuscito", "La richiesta non c'è più o è già stata gestita. Aggiorno l'elenco.");
    return true;
  }
  return true;
}

async function chiudiOrario() {
  const g = new DatePicker();
  g.minimumDate = new Date();
  let giornoScelto;
  try { giornoScelto = await g.pickDate(); } catch (e) { return false; }

  const m = new Alert();
  m.title = `Chiudi ${giorno(giornoScelto)}`;
  m.addAction(`Mattina ${ORA_APERTURA}–13`);
  m.addAction("Pomeriggio 15–19");
  m.addAction(`Tutto il giorno ${ORA_APERTURA}–${ORA_CHIUSURA}`);
  m.addAction("Orario personalizzato");
  m.addCancelAction("Annulla");
  const s = await m.presentAlert();
  if (s === -1) return false;

  const alle = (h, min = 0) => { const d = new Date(giornoScelto); d.setHours(h, min, 0, 0); return d; };
  let da, a;
  if (s === 0) { da = alle(ORA_APERTURA); a = alle(13); }
  else if (s === 1) { da = alle(15); a = alle(19); }
  else if (s === 2) { da = alle(ORA_APERTURA); a = alle(ORA_CHIUSURA); }
  else {
    const t = new DatePicker();
    t.initialDate = alle(15);
    let inizioT;
    try { inizioT = await t.pickTime(); } catch (e) { return false; }
    da = alle(inizioT.getHours(), inizioT.getMinutes());
    const dur = new Alert();
    dur.title = `Da ${hhmm(da)}: per quanto?`;
    [1, 2, 3, 4].forEach((h) => dur.addAction(`${h} ${h === 1 ? "ora" : "ore"}`));
    dur.addCancelAction("Annulla");
    const dd = await dur.presentAlert();
    if (dd === -1) return false;
    a = new Date(da.getTime() + (dd + 1) * 3600000);
  }

  const occupati = await api(`appointments?select=slot_start,slot_end&status=neq.annullato&slot_start=lt.${a.toISOString()}&slot_end=gt.${da.toISOString()}&order=slot_start.asc`);
  if (!okStatus(occupati.status)) { await messaggio("Errore", "Non riesco a leggere l'agenda."); return false; }
  const liberi = buchi(da, a, occupati.data || []);
  if (!liberi.length) { await messaggio("Già occupato", "In quell'intervallo non c'è niente da chiudere."); return false; }

  const conferma = new Alert();
  conferma.title = "Chiudo?";
  conferma.message = `${giorno(da)}, ${hhmm(da)}–${hhmm(a)}.\nLe sedute già in agenda non vengono toccate.`;
  conferma.addAction("Chiudi");
  conferma.addCancelAction("Annulla");
  if ((await conferma.presentAlert()) !== 0) return false;

  const res = await api("appointments", {
    method: "POST",
    prefer: "return=minimal",
    body: liberi.map(([x, y]) => ({ patient_id: null, slot_start: x.toISOString(), slot_end: y.toISOString(), status: "chiuso" })),
  });
  if (!okStatus(res.status)) { await messaggio("Non riuscito", "Qualcuno ha occupato l'orario nel frattempo. Riprova."); return false; }
  await messaggio("Fatto", "Orario chiuso.");
  return true;
}

// ---------- schermata nell'app ----------
async function mostraApp() {
  INTERATTIVO = true;
  let dati;
  try { dati = await carica(); }
  catch (e) {
    if (e.message === "NO_AUTH") return;
    await messaggio("Errore", String(e.message || e));
    return;
  }

  const table = new UITable();
  table.showSeparators = true;

  const intestazione = (t) => { const r = new UITableRow(); r.isHeader = true; r.addText(t); table.addRow(r); };
  const voce = (titolo, sotto, onSelect) => {
    const r = new UITableRow();
    r.height = 52;
    r.addText(titolo, sotto || undefined);
    if (onSelect) { r.dismissOnSelect = false; r.onSelect = onSelect; }
    table.addRow(r);
  };

  async function ricarica() {
    dati = await carica();
    disegna();
    table.reload();
  }

  function disegna() {
    table.removeAllRows();
    intestazione(`Da confermare · ${dati.richieste.length}`);
    if (!dati.richieste.length) voce("Nessuna richiesta in attesa");
    dati.richieste.forEach((r) => voce(`${r.nome}`, `${giorno(r.start)}, ${hhmm(r.start)}–${hhmm(r.end)}`, async () => { if (await decidiRichiesta(r)) await ricarica(); }));

    intestazione(`Oggi · ${dati.oggi.length}`);
    if (!dati.oggi.length) voce("Nessuna seduta oggi");
    dati.oggi.forEach((a) => voce(`${hhmm(a.start)}–${hhmm(a.end)}  ${a.nome}`, a.stato === "richiesto" ? "da confermare" : a.stato === "chiuso" ? "scheda in attesa del paziente" : "confermata"));

    if (dati.mancanti.length) {
      intestazione("Sedute mancanti questa settimana");
      dati.mancanti.forEach((p) => voce(p.nome, `mancano ${p.mancano}`));
    }

    intestazione("Azioni");
    voce("Chiudi un orario", "mattina, pomeriggio, giornata o orario a scelta", async () => { if (await chiudiOrario()) await ricarica(); });
    voce(`Messaggi da leggere · ${dati.messaggi}`, "apre il sito", () => Safari.open(`${SITO}/app#messaggi`));
    voce(`Contatti da richiamare · ${dati.contatti}`, "apre il sito", () => Safari.open(`${SITO}/app#richieste`));
    voce("Apri l'agenda sul sito", null, () => Safari.open(`${SITO}/app#agenda`));
    voce("Esci da questo telefono", "dimentica l'accesso", async () => { dimenticaSessione(); await messaggio("Fatto", "Accesso rimosso da questo iPhone."); });
  }

  disegna();
  await table.present(false);
}

// ---------- avvio ----------
async function main() {
  if (config.runsInWidget || config.runsInAccessoryWidget) {
    let widget;
    try { widget = costruisciWidget(await carica(), null); }
    catch (e) { widget = costruisciWidget(null, e.message === "NO_AUTH" ? "NO_AUTH" : "ERRORE"); }
    Script.setWidget(widget);
  } else {
    await mostraApp();
  }
  Script.complete();
}

await main();
