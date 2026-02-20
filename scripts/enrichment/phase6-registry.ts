/**
 * Phase 6 Orchestrator: Registry Foundation
 *
 * Runs all 79 firms through the Handelsregister pipeline:
 * 1. Reads acquisition_targets.csv
 * 2. Processes each company via HandelsregisterProcessor
 * 3. Writes enriched CSV with 5 new HR columns
 * 4. Generates a completion report
 *
 * Resume-safe: already-processed companies are skipped (idempotent).
 * Rate limit: 60 req/hr (~80 minutes total for 79 firms at 2 req/company).
 *
 * Usage:
 *   npx tsx scripts/enrichment/phase6-registry.ts
 */

import fs from 'fs';
import path from 'path';
import { readTargetsCsv, writeEnrichedCsv } from './utils/csv-io.js';
import { HandelsregisterProcessor } from './processors/handelsregister.js';
import { companySlug } from './utils/slugify.js';
import { logger } from './utils/logger.js';
import type { Company, EnrichedCsvRow, ProcessingState } from './utils/types.js';

// ── Constants ─────────────────────────────────────────────────────────────────

const CSV_PATH = 'data/acquisition_targets.csv';
const CSV_BACKUP_PATH = 'data/acquisition_targets_v1.0_backup.csv';
const DATA_DIR = 'data/enrichment';
const STATE_FILE = path.join(DATA_DIR, '_state.json');
const INDEX_FILE = path.join(DATA_DIR, '_index.json');
const REPORT_FILE = path.join(DATA_DIR, 'phase6-report.txt');

// ── Index helpers ─────────────────────────────────────────────────────────────

function writeIndex(companies: Company[]): void {
  const index: Record<string, string> = {};
  for (const company of companies) {
    const slug = companySlug(company.company_name);
    index[slug] = company.company_name;
  }
  fs.writeFileSync(INDEX_FILE, JSON.stringify(index, null, 2), 'utf-8');
  logger.info(`_index.json written with ${Object.keys(index).length} entries`);
}

// ── State helpers ─────────────────────────────────────────────────────────────

function loadOrchestratorState(total: number): ProcessingState {
  if (fs.existsSync(STATE_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(STATE_FILE, 'utf-8')) as ProcessingState;
    } catch {
      logger.warn('Could not read _state.json, starting fresh');
    }
  }
  return {
    phase: 6,
    started_at: new Date().toISOString(),
    last_processed: null,
    stats: { total, completed: 0, not_found: 0, errors: 0, remaining: total },
  };
}

function saveOrchestratorState(state: ProcessingState): void {
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

// ── Report generation ─────────────────────────────────────────────────────────

interface ReportData {
  total: number;
  found: number;
  not_found: number;
  dissolved: number;
  errors: number;
  not_registered: number;
  manual_review: Array<{ name: string; reason: string }>;
  dual_entities: Array<{ name: string; hraNumber: string; hrbNumber: string }>;
  bayernHamburgCount: number;
  staleDataCount: number;
}

function generateReport(data: ReportData): string {
  const foundPct = data.total > 0 ? Math.round((data.found / data.total) * 100) : 0;
  const notFoundPct = data.total > 0 ? Math.round((data.not_found / data.total) * 100) : 0;

  const lines: string[] = [
    '=== Phase 6: Registry Foundation - Completion Report ===',
    `Processed: ${data.total} firms`,
    `Found: ${data.found} (${foundPct}%)`,
    `Not found: ${data.not_found} (${notFoundPct}%)`,
    `Dissolved: ${data.dissolved}`,
    `Errors: ${data.errors}`,
    `Not registered (GbR/unclear): ${data.not_registered}`,
    '',
    '=== Companies needing manual review ===',
  ];

  if (data.manual_review.length === 0) {
    lines.push('None');
  } else {
    for (const { name, reason } of data.manual_review) {
      lines.push(`- ${name} - ${reason}`);
    }
  }

  lines.push('');
  lines.push('=== GmbH & Co. KG dual entities ===');

  if (data.dual_entities.length === 0) {
    lines.push('None detected');
  } else {
    for (const { name, hraNumber, hrbNumber } of data.dual_entities) {
      lines.push(`- ${name} - HRA: ${hraNumber}, HRB: ${hrbNumber}`);
    }
  }

  lines.push('');
  lines.push('=== Data quality notes ===');
  lines.push(`- Bayern/Hamburg firms (${data.bayernHamburgCount}): Used HTML parsing (no SI XML)`);
  lines.push(`- Firms with stale data (last entry > 24 months): ${data.staleDataCount}`);
  lines.push('');
  lines.push(`Report generated: ${new Date().toISOString()}`);

  return lines.join('\n');
}

// ── Enrichment helpers ────────────────────────────────────────────────────────

interface HrProfile {
  hr_status: string;
  hr_number: string | null;
  hr_court: string | null;
  hr_founding_date: string | null;
  hr_managing_directors: string[];
  hr_last_entry_date?: string | null;
  notes?: string | null;
}

function loadCompanyProfile(slug: string): HrProfile | null {
  const profilePath = path.join(DATA_DIR, slug, 'handelsregister.json');
  if (!fs.existsSync(profilePath)) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = JSON.parse(fs.readFileSync(profilePath, 'utf-8')) as any;
    const data = raw?.sources?.handelsregister?.data;
    if (!data) return null;
    return {
      hr_status: data.hr_status ?? 'error',
      hr_number: data.hr_number ?? null,
      hr_court: data.hr_court ?? null,
      hr_founding_date: data.hr_founding_date ?? null,
      hr_managing_directors: Array.isArray(data.hr_managing_directors) ? data.hr_managing_directors : [],
      hr_last_entry_date: data.hr_last_entry_date ?? null,
      notes: raw.notes ?? null,
    };
  } catch {
    return null;
  }
}

function isStale(lastEntryDate: string | null | undefined): boolean {
  if (!lastEntryDate) return false;
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 24);
  try {
    return new Date(lastEntryDate) < cutoff;
  } catch {
    return false;
  }
}

// ── Main orchestrator ─────────────────────────────────────────────────────────

export async function runPhase6(): Promise<void> {
  logger.info('=== Phase 6: Registry Foundation - Starting ===');

  // Ensure data directory exists
  fs.mkdirSync(DATA_DIR, { recursive: true });

  // 1. Read all companies
  logger.info(`Reading companies from ${CSV_PATH}`);
  const companies = await readTargetsCsv(CSV_PATH);
  logger.info(`Loaded ${companies.length} companies`);

  // 2. Write _index.json
  writeIndex(companies);

  // 3. Sort by relevance_score descending (score=5 firms first)
  const sorted = [...companies].sort((a, b) => b.relevance_score - a.relevance_score);

  // 4. Load or initialize state
  const state = loadOrchestratorState(companies.length);

  // 5. Process each company
  const processor = new HandelsregisterProcessor({ dataDir: DATA_DIR, stateFile: STATE_FILE });

  let processed = 0;
  let found = 0;
  let notFound = 0;
  let dissolved = 0;
  let errors = 0;
  let notRegistered = 0;

  for (const company of sorted) {
    const slug = companySlug(company.company_name);
    const n = sorted.indexOf(company) + 1;

    // Check if already processed (idempotent)
    const existingProfile = loadCompanyProfile(slug);
    if (existingProfile) {
      logger.info(`Skipping ${company.company_name} (${n}/${companies.length}) - already processed`);
      processed++;
      // Count toward stats for state update
      const status = existingProfile.hr_status;
      if (status === 'found') found++;
      else if (status === 'not_found') notFound++;
      else if (status === 'dissolved') dissolved++;
      else if (status === 'not_registered') notRegistered++;
      else if (status === 'error') errors++;
      continue;
    }

    logger.info(`Processing ${company.company_name} (${n}/${companies.length}) - score ${company.relevance_score}`);

    try {
      const profile = await processor.processCompany(company);
      const status = profile.sources.handelsregister.data?.hr_status ?? 'error';

      if (status === 'found') {
        found++;
        const data = profile.sources.handelsregister.data!;
        logger.info(
          `  -> Found: ${data.hr_number} at ${data.hr_court}` +
          (data.hr_managing_directors.length > 0
            ? ` | Directors: ${data.hr_managing_directors.join(', ')}`
            : '')
        );
      } else if (status === 'not_found') {
        notFound++;
        logger.info(`  -> Not found in register`);
      } else if (status === 'dissolved') {
        dissolved++;
        logger.info(`  -> Dissolved`);
      } else if (status === 'not_registered') {
        notRegistered++;
        logger.info(`  -> Not registered (GbR or unregistered)`);
      } else {
        errors++;
        logger.warn(`  -> Error during processing`);
      }

      processed++;

      // Update state
      state.last_processed = slug;
      state.stats.completed = found + dissolved;
      state.stats.not_found = notFound + notRegistered;
      state.stats.errors = errors;
      state.stats.remaining = companies.length - processed;
      saveOrchestratorState(state);

    } catch (err) {
      errors++;
      processed++;
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`  -> Processing failed for ${company.company_name}: ${msg}`);
      state.stats.errors = errors;
      state.stats.remaining = companies.length - processed;
      saveOrchestratorState(state);
    }
  }

  await processor.closeBrowser();

  logger.info('=== All companies processed. Building enriched CSV... ===');

  // 6. Backup original CSV before overwriting
  if (fs.existsSync(CSV_PATH) && !fs.existsSync(CSV_BACKUP_PATH)) {
    fs.copyFileSync(CSV_PATH, CSV_BACKUP_PATH);
    logger.info(`Backed up original CSV to ${CSV_BACKUP_PATH}`);
  }

  // 7. Merge HR data into enriched rows
  const enrichedRows: EnrichedCsvRow[] = companies.map((company) => {
    const slug = companySlug(company.company_name);
    const profile = loadCompanyProfile(slug);

    if (!profile) {
      return {
        ...company,
        hr_status: 'error',
        hr_number: '',
        hr_court: '',
        hr_founding_date: '',
        hr_managing_directors: '',
      };
    }

    return {
      ...company,
      hr_status: profile.hr_status,
      hr_number: profile.hr_number ?? '',
      hr_court: profile.hr_court ?? '',
      hr_founding_date: profile.hr_founding_date ?? '',
      // Semicolons in director names would break CSV; join with " | " instead
      hr_managing_directors: profile.hr_managing_directors.join(' | '),
    };
  });

  // 8. Write enriched CSV
  await writeEnrichedCsv(CSV_PATH, enrichedRows);
  logger.info(`Enriched CSV written to ${CSV_PATH}`);

  // 9. Build report data
  const manualReview: Array<{ name: string; reason: string }> = [];
  const dualEntities: Array<{ name: string; hraNumber: string; hrbNumber: string }> = [];
  let bayernHamburgCount = 0;
  let staleDataCount = 0;

  for (const company of companies) {
    const slug = companySlug(company.company_name);
    const profile = loadCompanyProfile(slug);
    if (!profile) continue;

    const status = profile.hr_status;

    // Manual review: not_found, error, or no directors found for GmbH
    if (status === 'not_found') {
      manualReview.push({ name: company.company_name, reason: 'not_found' });
    } else if (status === 'error') {
      manualReview.push({ name: company.company_name, reason: 'error' });
    }

    // Dual entity detection (GmbH & Co. KG with notes containing both HRA and HRB)
    if (
      profile.notes &&
      profile.notes.includes('HRA') &&
      profile.hr_number &&
      profile.hr_number.startsWith('HRA')
    ) {
      const hrbMatch = profile.notes.match(/HRB[:\s]*([\w\s]+)/i);
      if (hrbMatch) {
        dualEntities.push({
          name: company.company_name,
          hraNumber: profile.hr_number,
          hrbNumber: hrbMatch[1].trim(),
        });
      }
    }

    // Bayern/Hamburg: no SI XML available (these use HTML fallback)
    if (company.state === 'Bayern' || company.state === 'Hamburg') {
      bayernHamburgCount++;
    }

    // Stale data check
    if (isStale(profile.hr_last_entry_date)) {
      staleDataCount++;
    }
  }

  const reportData: ReportData = {
    total: companies.length,
    found,
    not_found: notFound,
    dissolved,
    errors,
    not_registered: notRegistered,
    manual_review: manualReview,
    dual_entities: dualEntities,
    bayernHamburgCount,
    staleDataCount,
  };

  const reportText = generateReport(reportData);

  // 10. Save report
  fs.writeFileSync(REPORT_FILE, reportText, 'utf-8');
  logger.info(`Completion report saved to ${REPORT_FILE}`);

  // 11. Print report to console
  console.log('\n' + reportText);

  // 12. Final state update
  state.stats.completed = found + dissolved;
  state.stats.not_found = notFound + notRegistered;
  state.stats.errors = errors;
  state.stats.remaining = 0;
  saveOrchestratorState(state);

  logger.info('=== Phase 6: Registry Foundation - Complete ===');
}

// ── CLI Entry Point ──────────────────────────────────────────────────────────

if (import.meta.url === `file://${process.argv[1]}`) {
  runPhase6().catch((err: unknown) => {
    logger.error('Phase 6 failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
