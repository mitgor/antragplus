#!/usr/bin/env npx tsx
/**
 * NorthData scraper — extracts free financial data for all acquisition targets.
 *
 * Data extracted per company:
 * - Gewinn (profit) from SVG bar chart
 * - Bilanzsumme (total assets) from SVG bar chart
 * - Geschäftsführer (managing directors)
 * - Founding date
 * - Share capital (Stammkapital)
 * - Address
 *
 * URL pattern: https://www.northdata.de/{name},{city}/HRB+{number}
 * Rate limit: 3s between requests to be respectful
 */

import puppeteer, { type Browser, type Page } from 'puppeteer';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { parse } from 'csv-parse/sync';
import { stringify } from 'csv-stringify/sync';

const DELAY_MS = 3000;
const RESULTS_DIR = 'data/northdata';
const STATE_FILE = `${RESULTS_DIR}/_state.json`;

interface NorthdataResult {
  company_name: string;
  slug: string;
  url: string;
  status: 'found' | 'not_found' | 'error' | 'no_hrb';
  gewinn_latest_year: string | null;
  gewinn_latest_eur: number | null;
  gewinn_prev_year: string | null;
  gewinn_prev_eur: number | null;
  bilanzsumme_latest_year: string | null;
  bilanzsumme_latest_eur: number | null;
  geschaeftsfuehrer: string | null;
  founding_date: string | null;
  kapital_eur: string | null;
  address: string | null;
  scraped_at: string;
  error?: string;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function buildNorthdataUrl(name: string, city: string, hrNumber: string): string {
  // URL pattern: /name,+city/HRB+number
  const encodedName = encodeURIComponent(`${name}, ${city}`).replace(/%20/g, '+').replace(/%2C/g, ',');
  const registerPart = hrNumber.replace(/\s+/g, '+');
  return `https://www.northdata.de/${encodedName}/${registerPart}`;
}

async function extractCompanyData(page: Page): Promise<Partial<NorthdataResult>> {
  return page.evaluate(() => {
    const data: any = {};
    const h3s = Array.from(document.querySelectorAll('h3'));
    const allLinks = Array.from(document.querySelectorAll('a'));

    // Check if company page loaded (vs search results or 404)
    const h1 = document.querySelector('h1');
    if (!h1 || h1.textContent?.includes('Suchergebnisse')) {
      return { status: 'not_found' };
    }

    data.status = 'found';

    // Extract SVG charts (Gewinn = index 0, Bilanzsumme = index 1)
    const svgs = document.querySelectorAll('svg');
    const chartTypes = ['gewinn', 'bilanzsumme'];

    for (let i = 0; i < 2; i++) {
      const svg = svgs[i];
      if (!svg) continue;

      const texts = Array.from(svg.querySelectorAll('text')).map(t => t.textContent?.trim() || '');
      const rects = Array.from(svg.querySelectorAll('rect')).map(r => ({
        height: parseFloat(r.getAttribute('height') || '0'),
      }));

      // Parse axis max from labels like "500Tsd€" or "1.200Tsd€"
      const axisVals = texts
        .filter(t => t.includes('Tsd€'))
        .map(t => {
          const num = t.replace('Tsd€', '').replace(/\./g, '').trim();
          return parseInt(num) * 1000;
        })
        .filter(v => !isNaN(v));

      const maxVal = Math.max(...axisVals);
      const years = texts.filter(t => /^\d{4}$/.test(t));
      const plotHeight = 205;
      const values = rects.map(r => Math.round(r.height / plotHeight * maxVal));

      const prefix = chartTypes[i];
      if (years.length >= 1 && values.length >= 1) {
        // Latest year is the last one
        const lastIdx = years.length - 1;
        data[`${prefix}_latest_year`] = years[lastIdx];
        data[`${prefix}_latest_eur`] = values[lastIdx];
        if (years.length >= 2) {
          data[`${prefix}_prev_year`] = years[lastIdx - 1];
          data[`${prefix}_prev_eur`] = values[lastIdx - 1];
        }
      }
    }

    // Geschäftsführer — collect ALL GF entries from history
    const gfEntries = allLinks
      .filter(a => a.textContent?.includes('Geschäftsführer'))
      .map(a => {
        const match = a.textContent?.match(/Geschäftsführer[:\s]+(.+)/);
        return match?.[1]?.replace(/^GF\s+/, '').trim();
      })
      .filter(Boolean);
    // Deduplicate
    const uniqueGfs = [...new Set(gfEntries)];
    data.geschaeftsfuehrer = uniqueGfs.join('; ') || null;

    // Founding date from "Eintragung" link
    const eintragung = allLinks.find(a => a.textContent?.includes('Eintragung'));
    data.founding_date = eintragung?.textContent?.match(/(\d{2}\.\d{2}\.\d{4})/)?.[1] || null;

    // Share capital (latest, excluding tiny UG amounts)
    const kapLinks = allLinks.filter(a => a.textContent?.includes('Kapital:'));
    if (kapLinks.length > 0) {
      // Take the most recent (first in list) that's not tiny
      for (const link of kapLinks) {
        const match = link.textContent?.match(/Kapital:\s*([\d.,]+)\s*€/);
        if (match) {
          const val = match[1];
          // Skip UG-level capital (< 1000€)
          const numVal = parseFloat(val.replace(/\./g, '').replace(',', '.'));
          if (numVal >= 1000) {
            data.kapital_eur = val;
            break;
          }
        }
      }
    }

    // Address
    const addrH3 = h3s.find(h => h.textContent?.includes('Adresse'));
    if (addrH3) {
      const addrEl = addrH3.nextElementSibling;
      data.address = addrEl?.textContent?.trim() || null;
    }

    return data;
  });
}

async function main() {
  // Read CSV
  const csvPath = 'research/acquisition_targets.csv';
  const csvContent = readFileSync(csvPath, 'utf-8');
  const records = parse(csvContent, { columns: true, delimiter: ';', relax_quotes: true });

  console.log(`Loaded ${records.length} companies`);

  // Setup results directory
  mkdirSync(RESULTS_DIR, { recursive: true });

  // Load state for resume support
  let state: Record<string, boolean> = {};
  if (existsSync(STATE_FILE)) {
    state = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
  }

  // Launch browser
  const browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

  // Accept cookies on first page
  let cookiesAccepted = false;

  const results: NorthdataResult[] = [];
  let found = 0, notFound = 0, errors = 0, skipped = 0;

  for (let i = 0; i < records.length; i++) {
    const company = records[i];
    const name = company['Company Name'];
    const city = company['City'];
    const hrNumber = company['hr_number'];
    const hrStatus = company['hr_status'];
    const slug = slugify(name);
    const resultPath = `${RESULTS_DIR}/${slug}.json`;

    // Skip if already scraped
    if (state[slug]) {
      console.log(`[${i + 1}/${records.length}] ${name} — skipping (already done)`);
      if (existsSync(resultPath)) {
        results.push(JSON.parse(readFileSync(resultPath, 'utf-8')));
      }
      skipped++;
      continue;
    }

    // Skip if no HRB number — try name-based search instead
    let url: string;
    if (!hrNumber || hrStatus !== 'found') {
      // Try name-only URL
      const encodedName = encodeURIComponent(name).replace(/%20/g, '+');
      url = `https://www.northdata.de/${encodedName}`;
    } else {
      url = buildNorthdataUrl(name, city, hrNumber);
    }

    console.log(`[${i + 1}/${records.length}] ${name}`);

    try {
      await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });

      // Accept cookies on first visit
      if (!cookiesAccepted) {
        try {
          const acceptBtn = await page.$('button[aria-label="Accept all"]');
          if (acceptBtn) {
            await acceptBtn.click();
            await new Promise(r => setTimeout(r, 1000));
            cookiesAccepted = true;
          }
        } catch {}
      }

      // Wait for content to render
      await new Promise(r => setTimeout(r, 1500));

      const extracted = await extractCompanyData(page);

      const result: NorthdataResult = {
        company_name: name,
        slug,
        url,
        status: (extracted.status as any) || 'not_found',
        gewinn_latest_year: extracted.gewinn_latest_year || null,
        gewinn_latest_eur: extracted.gewinn_latest_eur || null,
        gewinn_prev_year: extracted.gewinn_prev_year || null,
        gewinn_prev_eur: extracted.gewinn_prev_eur || null,
        bilanzsumme_latest_year: extracted.bilanzsumme_latest_year || null,
        bilanzsumme_latest_eur: extracted.bilanzsumme_latest_eur || null,
        geschaeftsfuehrer: extracted.geschaeftsfuehrer || null,
        founding_date: extracted.founding_date || null,
        kapital_eur: extracted.kapital_eur || null,
        address: extracted.address || null,
        scraped_at: new Date().toISOString(),
      };

      if (result.status === 'found') {
        found++;
        console.log(`  -> Found: Gewinn ${result.gewinn_latest_year}: ${result.gewinn_latest_eur}€, GF: ${result.geschaeftsfuehrer?.substring(0, 40)}`);
      } else {
        notFound++;
        console.log(`  -> Not found on NorthData`);
      }

      results.push(result);
      writeFileSync(resultPath, JSON.stringify(result, null, 2));
      state[slug] = true;
      writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));

    } catch (err: any) {
      errors++;
      console.log(`  -> Error: ${err.message?.substring(0, 80)}`);
      const result: NorthdataResult = {
        company_name: name, slug, url,
        status: 'error',
        gewinn_latest_year: null, gewinn_latest_eur: null,
        gewinn_prev_year: null, gewinn_prev_eur: null,
        bilanzsumme_latest_year: null, bilanzsumme_latest_eur: null,
        geschaeftsfuehrer: null, founding_date: null,
        kapital_eur: null, address: null,
        scraped_at: new Date().toISOString(),
        error: err.message?.substring(0, 200),
      };
      results.push(result);
      writeFileSync(resultPath, JSON.stringify(result, null, 2));
      state[slug] = true;
      writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    }

    // Rate limit
    await new Promise(r => setTimeout(r, DELAY_MS));
  }

  await browser.close();

  // Write summary report
  console.log(`\n=== NorthData Scrape Complete ===`);
  console.log(`Found: ${found}, Not found: ${notFound}, Errors: ${errors}, Skipped: ${skipped}`);
  console.log(`Total: ${results.length}`);

  // Write combined results
  writeFileSync(`${RESULTS_DIR}/all-results.json`, JSON.stringify(results, null, 2));

  // Update the CSV with new columns
  const updatedRecords = records.map((rec: any) => {
    const slug = slugify(rec['Company Name']);
    const resultPath = `${RESULTS_DIR}/${slug}.json`;
    let nd: NorthdataResult | null = null;
    if (existsSync(resultPath)) {
      nd = JSON.parse(readFileSync(resultPath, 'utf-8'));
    }
    return {
      ...rec,
      nd_status: nd?.status || '',
      nd_gewinn_year: nd?.gewinn_latest_year || '',
      nd_gewinn_eur: nd?.gewinn_latest_eur?.toString() || '',
      nd_bilanzsumme_eur: nd?.bilanzsumme_latest_eur?.toString() || '',
      nd_geschaeftsfuehrer: nd?.geschaeftsfuehrer || '',
      nd_founding_date: nd?.founding_date || '',
      nd_kapital_eur: nd?.kapital_eur || '',
      nd_address: nd?.address || '',
    };
  });

  const updatedCsv = stringify(updatedRecords, {
    header: true,
    delimiter: ';',
    quoted_string: true,
  });
  writeFileSync(csvPath, updatedCsv);
  console.log(`Updated ${csvPath} with NorthData columns`);
}

main().catch(err => {
  console.error('Fatal:', err);
  process.exit(1);
});
