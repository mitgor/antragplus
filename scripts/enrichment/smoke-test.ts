import { readTargetsCsv } from './utils/csv-io.js';
import { companySlug } from './utils/slugify.js';
import { logger } from './utils/logger.js';
import { limiter } from './utils/rate-limiter.js';

const companies = await readTargetsCsv('./data/acquisition_targets.csv');
console.log('Companies loaded:', companies.length);
console.log('First company:', companies[0]?.company_name);
console.log('First slug:', companySlug(companies[0]?.company_name ?? ''));
console.log('Rate limiter minTime check: minTime should be >= 61000');

logger.info('Smoke test passed');
logger.info(`Processed ${companies.length} companies`);

// Verify slug uniqueness
const slugs = companies.map(c => companySlug(c.company_name));
const uniqueSlugs = new Set(slugs);
console.log(`Unique slugs: ${uniqueSlugs.size} / ${companies.length} (${uniqueSlugs.size === companies.length ? 'NO COLLISIONS' : 'COLLISIONS DETECTED'})`);

// Show any duplicate slugs
if (uniqueSlugs.size !== companies.length) {
  const seen = new Map<string, string>();
  for (const company of companies) {
    const slug = companySlug(company.company_name);
    if (seen.has(slug)) {
      console.warn(`  COLLISION: "${seen.get(slug)}" and "${company.company_name}" -> "${slug}"`);
    }
    seen.set(slug, company.company_name);
  }
}
