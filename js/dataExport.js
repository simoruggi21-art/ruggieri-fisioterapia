// Copia dei dati di un paziente (diritto di accesso e portabilità, artt. 15 e 20 GDPR).
// Legge solo ciò che le regole di accesso già consentono a chi preme il pulsante.
import { supabase } from './supabaseClient.js';
import { showToast } from './ui.js';

const TABLES = [
  'appointments', 'messages', 'patient_checkins', 'patient_exercises', 'patient_private_notes', 'patient_protocol',
  'patient_prevention', 'exercise_effort', 'session_feedback', 'patient_rates', 'recurring_requests',
];

export async function exportPatientData(patient) {
  const data = { esportato_il: new Date().toISOString(), profilo: patient };
  for (const table of TABLES) {
    const { data: rows, error } = await supabase.from(table).select('*').eq('patient_id', patient.id);
    if (error) { console.error(error); showToast(`Esportazione interrotta: non riesco a leggere ${table}.`, 'error'); return; }
    data[table] = rows;
  }
  const ids = data.appointments.map((a) => a.id);
  if (ids.length) {
    const { data: notes, error } = await supabase.from('appointment_notes').select('*').in('appointment_id', ids);
    if (error) { console.error(error); showToast('Esportazione interrotta: non riesco a leggere le note.', 'error'); return; }
    data.appointment_notes = notes;
  }
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `dati-paziente-${patient.id.slice(0, 8)}.json` });
  link.click();
  URL.revokeObjectURL(url);
}
