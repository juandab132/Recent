// ─────────────────────────────────────────────────────────────────────────────
//  Configuración: exporta leads y jobs RECIENTES de AccuLynx (últimas semanas)
//  con TODOS sus campos, para comparar qué falta (por Milestone, etc.).
// ─────────────────────────────────────────────────────────────────────────────

export const CONFIG = {
  baseUrl: 'https://my.acculynx.com',
  storageStatePath: './session/storageState.json',

  // ── Filtro por fecha ────────────────────────────────────────────────────────
  // Cuántos días hacia atrás. 14 = últimas 2 semanas. 30 = último mes.
  daysBack: 14,
  // Qué fecha usar:
  //  'created'     → leads/jobs CREADOS en la ventana (lo nuevo).
  //  'lastTouched' → con actividad reciente (creados antes pero movidos).
  dateField: 'created' as 'created' | 'lastTouched',

  // Incluir Leads además de Jobs.
  includeLeads: true,
  // Incluir Jobs.
  includeJobs: true,

  deviceTimeZone: 'America/Bogota',
  maxRetries: 3,

  // ── Salida ────────────────────────────────────────────────────────────────
  outDir: './out',
  // JSON completo (todos los campos, tal cual los devuelve AccuLynx).
  jsonFile: './out/recent-jobs-leads.json',
  // CSV para abrir en Excel (campos principales + milestone).
  csvFile: './out/recent-jobs-leads.csv',
};
