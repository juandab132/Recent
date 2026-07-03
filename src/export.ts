// ─────────────────────────────────────────────────────────────────────────────
//  Exporta los leads y jobs RECIENTES de AccuLynx (últimas 2 semanas por defecto)
//  con TODOS sus campos, a JSON (completo) y CSV (para Excel, con Milestone).
//
//  Uso:  npm run export   (antes: npm run login)
// ─────────────────────────────────────────────────────────────────────────────

import { chromium, type Page } from 'playwright';
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { CONFIG } from './config.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function apiFetch<T>(page: Page, path: string): Promise<T | null> {
  for (let attempt = 1; attempt <= CONFIG.maxRetries; attempt++) {
    try {
      const result = await page.evaluate(
        async ({ path, tz }) => {
          const res = await fetch(path, {
            method: 'GET',
            headers: {
              accept: 'application/json, text/plain, */*',
              'x-device-time-zone': tz,
            },
            credentials: 'include',
          });
          const text = await res.text();
          return { ok: res.ok, status: res.status, text };
        },
        { path, tz: CONFIG.deviceTimeZone },
      );
      if (!result.ok) {
        if (result.status === 401 || result.status === 403) {
          throw new Error(`AUTH ${result.status} — corre "npm run login".`);
        }
        return null;
      }
      return JSON.parse(result.text) as T;
    } catch (e) {
      if ((e as Error).message.startsWith('AUTH')) throw e;
      await sleep(600 * attempt);
    }
  }
  return null;
}

// Convierte un valor a celda CSV segura.
function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

async function main() {
  mkdirSync(CONFIG.outDir, { recursive: true });
  mkdirSync(dirname(CONFIG.storageStatePath), { recursive: true });

  if (!existsSync(CONFIG.storageStatePath)) {
    console.error('\n❌ No hay sesión. Corre:  npm run login\n');
    process.exit(1);
  }

  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({
    storageState: CONFIG.storageStatePath,
    userAgent:
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36',
    viewport: { width: 1360, height: 900 },
  });
  const page = await context.newPage();
  await page.goto(`${CONFIG.baseUrl}/jobs`, { waitUntil: 'domcontentloaded' });
  await sleep(2000);
  if (/login|signin/i.test(page.url())) {
    console.error('\n❌ Sesión caducada. Corre "npm run login".\n');
    await browser.close();
    process.exit(1);
  }

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - CONFIG.daysBack);

  console.log(
    `\n📋 Trayendo leads/jobs de los últimos ${CONFIG.daysBack} días ` +
      `(por ${CONFIG.dateField})…`,
  );

  // Traemos TODO en una sola petición (loadAll=true) y filtramos por fecha.
  const qs =
    `loadAll=true&onlyBalanceDue=false&onlyWatchList=false` +
    `&page=1&query=&sort=milestoneStart%7Cdesc&type=2`;
  const data = await apiFetch<{ TotalRecords: number; results: any[] }>(
    page,
    `/api/joblist?${qs}`,
  );

  if (!data || !Array.isArray(data.results)) {
    console.error('❌ No se pudo traer la lista.');
    await browser.close();
    process.exit(1);
  }

  const all = data.results;

  // DEBUG: mostramos los campos del primer registro para ver cómo se llaman
  // las fechas realmente (CreatedDate, DateCreated, etc.).
  if (all.length > 0) {
    console.log('\n🔎 Campos disponibles en el primer registro:');
    const first = all[0];
    for (const k of Object.keys(first)) {
      const v = first[k];
      const preview =
        v === null || typeof v !== 'object' ? String(v).slice(0, 40) : '{...}';
      console.log(`   ${k} = ${preview}`);
    }
    console.log('');
  }

  const picked = all.filter((it) => {
    // Tipo: en este joblist no hay campo Type explícito; usamos CurrentMilestone
    // ("Lead" indica lead; cualquier otro milestone = job). Ajustable abajo.
    const isLead =
      (it.CurrentMilestone ?? '').toString().toLowerCase() === 'lead';
    if (isLead && !CONFIG.includeLeads) return false;
    if (!isLead && !CONFIG.includeJobs) return false;

    // Este joblist NO trae fecha de creación, solo LastTouched. Filtramos por eso.
    const dateStr = it.LastTouchedUTC ?? it.LastTouched;
    const d = dateStr ? new Date(dateStr) : null;
    return d ? d >= cutoff : false;
  });

  console.log(
    `✅ ${picked.length} leads/jobs en la ventana (de ${all.length} totales).`,
  );

  // JSON completo (todos los campos tal cual, incluidos los objetos anidados).
  writeFileSync(CONFIG.jsonFile, JSON.stringify(picked, null, 2));

  // CSV con columnas útiles y legibles (aplanando lo importante).
  const pick = (it: any) => {
    const pc = it.PrimaryContact ?? {};
    const cats = it.JobCategories?.map?.((c: any) => c.Name ?? c).join('; ');
    const trades = it.Trades?.map?.((c: any) => c.Name ?? c).join('; ');
    const work = it.WorkTypes?.map?.((c: any) => c.Name ?? c).join('; ');
    return {
      Id: it.Id ?? '',
      Name: it.Name ?? '',
      CurrentMilestone: it.CurrentMilestone ?? '',
      FullAddress: it.FullAddress ?? '',
      SalesPerson: it.SalesPerson ?? '',
      ContactName: pc.Name ?? pc.FullName ?? '',
      ContactPhone: pc.Phone ?? pc.PhoneNumber ?? pc.PrimaryPhone ?? '',
      ContactEmail: pc.Email ?? '',
      JobCategories: cats ?? '',
      Trades: trades ?? '',
      WorkTypes: work ?? '',
      LastTouched: it.LastTouched ?? it.LastTouchedUTC ?? '',
    };
  };

  const flat = picked.map(pick);
  const cols = flat.length > 0 ? Object.keys(flat[0]) : [];
  const header = cols.join(',');
  const rows = flat.map((it: any) => cols.map((c) => csvCell(it[c])).join(','));
  writeFileSync(CONFIG.csvFile, [header, ...rows].join('\n'));

  console.log(`\n   JSON completo → ${CONFIG.jsonFile}`);
  console.log(`   CSV (Excel)   → ${CONFIG.csvFile}`);
  console.log(`   Columnas en el CSV: ${cols.length}\n`);

  await browser.close();
}

main().catch((e) => {
  console.error('Error fatal:', e);
  process.exit(1);
});