/**
 * Verification script for HandelsregisterProcessor.
 * Tests imports, instantiation, and state management without making live portal requests.
 */
import { HandelsregisterProcessor, searchHandelsregister, fetchCompanyDetails, processCompany } from './processors/handelsregister.js';
import type { Company } from './utils/types.js';
import { companySlug } from './utils/slugify.js';
import fs from 'fs';

console.log('=== HandelsregisterProcessor Verification ===\n');

// Test 1: Instantiation
const proc = new HandelsregisterProcessor({ dataDir: 'data/enrichment-test' });
console.log('1. Instantiation: PASS');

// Test 2: State management (no file -> fresh state)
const state = proc.loadState();
console.log(`2. loadState() returns fresh state: phase=${state.phase}, total=${state.stats.total}`);
console.log(`   Expected phase=6, total=79: ${state.phase === 6 && state.stats.total === 79 ? 'PASS' : 'FAIL'}`);

// Test 3: Save and reload state
state.last_processed = 'test-company-gmbh';
state.stats.completed = 5;
proc.saveState(state);
const reloaded = proc.loadState();
console.log(`3. saveState/loadState round-trip: last_processed="${reloaded.last_processed}"`);
console.log(`   Expected "test-company-gmbh": ${reloaded.last_processed === 'test-company-gmbh' ? 'PASS' : 'FAIL'}`);

// Test 4: Idempotency check (create a fake existing profile)
const testSlug = 'feder-consulting-gmbh';
const testDir = `data/enrichment-test/${testSlug}`;
const testFile = `${testDir}/handelsregister.json`;
fs.mkdirSync(testDir, { recursive: true });
const fakeProfile = {
  company_name: 'feder consulting GmbH',
  slug: testSlug,
  enriched_at: '2026-02-20T14:00:00Z',
  enrichment_phase: 6,
  sources: {
    handelsregister: {
      status: 'found',
      queried_at: '2026-02-20T14:00:00Z',
      data: {
        hr_status: 'found',
        hr_number: 'HRB 123456',
        hr_court: 'Amtsgericht Hamburg',
        hr_founding_date: '1994-06-15',
        hr_managing_directors: ['Kai Schimmelfeder'],
        hr_legal_form: 'GmbH',
        hr_address: 'Beispielstr. 1, 20095 Hamburg',
        hr_share_capital_eur: 25000,
        hr_last_entry_date: '2023-11-20',
        hr_register_type: 'HRB',
      },
      raw_response_path: null,
    },
  },
  data_gaps: [],
  notes: null,
};
fs.writeFileSync(testFile, JSON.stringify(fakeProfile, null, 2));

const testCompany: Company = {
  company_name: 'feder consulting GmbH',
  website: 'https://federconsulting.de',
  city: 'Hamburg',
  state: 'Hamburg',
  legal_form: 'GmbH',
  team_size: '5-10',
  specialization: 'Foerdermittel',
  accreditations: '',
  founder_owner: '',
  email: '',
  phone: '',
  linkedin_company: '',
  relevance_score: 5,
  relevance_note: 'Perfect fit',
};

const result = await proc.processCompany(testCompany);
console.log(`4. Idempotency (skip existing profile): status="${result.sources.handelsregister.status}"`);
console.log(`   Expected "found" (from pre-existing file): ${result.sources.handelsregister.status === 'found' ? 'PASS' : 'FAIL'}`);

// Test 5: Named exports exist
console.log('\n5. Named function exports:');
console.log(`   searchHandelsregister: ${typeof searchHandelsregister === 'function' ? 'PASS' : 'FAIL'}`);
console.log(`   fetchCompanyDetails: ${typeof fetchCompanyDetails === 'function' ? 'PASS' : 'FAIL'}`);
console.log(`   processCompany: ${typeof processCompany === 'function' ? 'PASS' : 'FAIL'}`);

// Test 6: companySlug still works
const slug = companySlug('feder consulting GmbH');
console.log(`6. companySlug: "${slug}"`);
console.log(`   Expected "feder-consulting-gmbh": ${slug === 'feder-consulting-gmbh' ? 'PASS' : 'FAIL'}`);

// Cleanup test files
fs.rmSync('data/enrichment-test', { recursive: true, force: true });

await proc.closeBrowser();

console.log('\n=== All structural tests complete ===');
console.log('Note: Live portal search test requires --no-rate-limit flag and real network access.');
console.log('Run with: npx tsx scripts/enrichment/test-handelsregister.ts');
