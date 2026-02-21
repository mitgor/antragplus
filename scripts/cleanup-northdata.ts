#!/usr/bin/env npx tsx
/**
 * Post-process NorthData results — clean up Geschäftsführer names and regenerate CSV.
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'fs';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';

const RESULTS_DIR = 'data/northdata';

function cleanGF(raw: string | null): string {
  if (!raw) return '';

  // First, split "NameGF Name" concatenations — the DOM link text runs into the "GF" prefix
  // e.g. "Kai SchimmelfederGF Kai Schimmelfeder" → "Kai Schimmelfeder; Kai Schimmelfeder"
  let normalized = raw.replace(/([a-zäöüßA-ZÄÖÜ])GF\s+/g, '$1; ');

  // Split by semicolons and commas (multiple GFs)
  const parts = normalized.split(/[;,]/).map(p => p.trim());
  const cleaned: string[] = [];

  for (let part of parts) {
    // Remove "GF " prefix (for entries that start with it)
    part = part.replace(/^GF\s+/i, '');
    // Remove everything after " · " (extra link text)
    part = part.replace(/\s*·\s*.*/g, '');
    // Remove "(N Person)" patterns
    part = part.replace(/\(\d+\s+Person\)/g, '').trim();
    // Skip if empty or looks like metadata
    if (!part || part.includes('Kapital') || part.includes('Anschrift') ||
        part.includes('Gesellschaft') || part.includes('Eintragung') ||
        part.includes('Vertretung') || part.includes('Unternehmens') ||
        part.includes('Rechtsform') || part.includes('Firma')) continue;
    // Skip duplicates (case-insensitive comparison)
    if (!cleaned.some(c => c.toLowerCase() === part.toLowerCase()) && part.length > 1) {
      cleaned.push(part);
    }
  }

  return cleaned.join('; ');
}

// Process all JSON files
const files = readdirSync(RESULTS_DIR).filter(f => f.endsWith('.json') && f !== '_state.json' && f !== 'all-results.json');
let fixedCount = 0;

for (const file of files) {
  const path = `${RESULTS_DIR}/${file}`;
  const data = JSON.parse(readFileSync(path, 'utf-8'));

  const cleanedGF = cleanGF(data.geschaeftsfuehrer);
  if (cleanedGF !== data.geschaeftsfuehrer) {
    data.geschaeftsfuehrer = cleanedGF;
    writeFileSync(path, JSON.stringify(data, null, 2));
    fixedCount++;
  }

  // Also fix years that show "2027" (obviously wrong — NorthData chart axis issue)
  if (data.gewinn_latest_year === '2027' || data.gewinn_latest_year === '2026') {
    // These are axis labels, not actual data years — null them out if no actual value
    if (!data.gewinn_latest_eur) {
      data.gewinn_latest_year = null;
      writeFileSync(path, JSON.stringify(data, null, 2));
    }
  }
}

console.log(`Fixed GF names in ${fixedCount} files`);

// Regenerate CSV
const csvPath = 'research/acquisition_targets.csv';
const csvContent = readFileSync(csvPath, 'utf-8');
const records = parse(csvContent, { columns: true, delimiter: ';', relax_quotes: true });

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const updated = records.map((rec: any) => {
  const slug = slugify(rec['Company Name']);
  const ndPath = `${RESULTS_DIR}/${slug}.json`;
  if (existsSync(ndPath)) {
    const nd = JSON.parse(readFileSync(ndPath, 'utf-8'));
    rec['nd_geschaeftsfuehrer'] = nd.geschaeftsfuehrer || '';
    rec['nd_gewinn_year'] = nd.gewinn_latest_year || '';
    rec['nd_gewinn_eur'] = nd.gewinn_latest_eur?.toString() || '';
    rec['nd_bilanzsumme_eur'] = nd.bilanzsumme_latest_eur?.toString() || '';
    rec['nd_founding_date'] = nd.founding_date || '';
    rec['nd_kapital_eur'] = nd.kapital_eur || '';
    rec['nd_address'] = nd.address || '';

    // Also backfill Phase 6 gaps if we have better data
    if (nd.geschaeftsfuehrer && !rec['hr_managing_directors']) {
      rec['hr_managing_directors'] = nd.geschaeftsfuehrer;
    }
    if (nd.founding_date && !rec['hr_founding_date']) {
      rec['hr_founding_date'] = nd.founding_date;
    }
  }
  return rec;
});

const updatedCsv = stringify(updated, { header: true, delimiter: ';', quoted_string: true });
writeFileSync(csvPath, updatedCsv);
console.log(`CSV updated with cleaned data and backfilled Phase 6 gaps`);

// Print summary stats
let withGewinn = 0, withGF = 0, withFounding = 0;
for (const rec of updated) {
  if (rec['nd_gewinn_eur']) withGewinn++;
  if (rec['nd_geschaeftsfuehrer']) withGF++;
  if (rec['nd_founding_date']) withFounding++;
}
console.log(`\nCoverage: Gewinn=${withGewinn}/79, GF=${withGF}/79, Founding=${withFounding}/79`);
