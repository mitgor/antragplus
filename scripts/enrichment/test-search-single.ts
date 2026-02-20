/**
 * Test: Single company search to verify the session navigation + form filling works.
 * Run: npx tsx scripts/enrichment/test-search-single.ts
 */
import { HandelsregisterProcessor } from './processors/handelsregister.js';
import type { Company } from './utils/types.js';

async function testSingleSearch(): Promise<void> {
  console.log('=== Testing single company search ===');

  const testCompany: Company = {
    company_name: 'feder consulting GmbH',
    website: 'https://www.federconsulting.com',
    city: 'Hamburg',
    state: 'Hamburg',
    legal_form: 'GmbH',
    team_size: '11-24',
    specialization: 'grant advisory',
    accreditations: 'TOP CONSULTANT 2020',
    founder_owner: 'Kai Schimmelfeder',
    email: '',
    phone: '',
    linkedin_company: '',
    relevance_score: 5,
    relevance_note: 'test',
  };

  const proc = new HandelsregisterProcessor({ dataDir: '/tmp/test-enrichment' });
  try {
    console.log(`Searching for: ${testCompany.company_name} (${testCompany.city})`);
    const results = await proc.searchPortal(testCompany.company_name, testCompany.city);
    console.log(`Results found: ${results.length}`);
    for (const r of results) {
      console.log(`  - ${r.name} | ${r.registerNumber} | ${r.court} | ${r.status}`);
    }
    if (results.length === 0) {
      console.log('No results - trying without city...');
      const results2 = await proc.searchPortal(testCompany.company_name);
      console.log(`Results without city: ${results2.length}`);
      for (const r of results2) {
        console.log(`  - ${r.name} | ${r.registerNumber} | ${r.court}`);
      }
    }
  } finally {
    await proc.closeBrowser();
  }
  console.log('\nDone.');
}

testSingleSearch().catch(err => {
  console.error(err);
  process.exit(1);
});
