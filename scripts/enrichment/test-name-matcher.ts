import { normalizeCompanyName, matchCompanyInResults, LEGAL_FORM_PATTERNS } from './utils/name-matcher.js';
import type { SearchResult } from './utils/name-matcher.js';

// Test normalization
console.log('=== Normalization Tests ===');
const norm1 = normalizeCompanyName('feder consulting GmbH');
console.log(`"feder consulting GmbH" -> "${norm1}"`);
console.log(`  Expected: "feder consulting" -> ${norm1 === 'feder consulting' ? 'PASS' : 'FAIL'}`);

const norm2 = normalizeCompanyName('foerderbar GmbH Die Foerdermittelmanufaktur');
console.log(`"foerderbar GmbH Die Foerdermittelmanufaktur" -> "${norm2}"`);
console.log(`  Expected: no "gmbh" -> ${!norm2.includes('gmbh') ? 'PASS' : 'FAIL'}`);

const norm3 = normalizeCompanyName('CMP Financial Engineers GmbH & Co. KG');
console.log(`"CMP Financial Engineers GmbH & Co. KG" -> "${norm3}"`);
console.log(`  Expected: stripped "gmbh & co. kg" -> ${!norm3.includes('gmbh') && !norm3.includes('co') ? 'PASS' : 'FAIL'}`);

// Test umlaut normalization (both forms should produce same output)
const norm4a = normalizeCompanyName('förderbar GmbH');
const norm4b = normalizeCompanyName('foerderbar GmbH');
console.log(`"förderbar GmbH" -> "${norm4a}"`);
console.log(`"foerderbar GmbH" -> "${norm4b}"`);
console.log(`  Umlaut equivalence -> ${norm4a === norm4b ? 'PASS' : 'FAIL'}`);

// Test all 6 legal form patterns
console.log('\n=== Legal Form Pattern Tests ===');
const testNames = [
  { name: 'Test GmbH & Co. KG', expectedForm: 'GmbH & Co. KG' },
  { name: 'Test GmbH', expectedForm: 'GmbH' },
  { name: 'Test AG', expectedForm: 'AG' },
  { name: 'Test UG (haftungsbeschraenkt)', expectedForm: 'UG' },
  { name: 'Test Partnerschaft', expectedForm: 'Partnerschaft' },
  { name: 'Test GbR', expectedForm: 'GbR' },
];
for (const { name, expectedForm } of testNames) {
  const found = LEGAL_FORM_PATTERNS.find(({ pattern }) => {
    const result = pattern.test(name);
    pattern.lastIndex = 0;
    return result;
  });
  console.log(`"${name}" legal form: ${found?.form ?? 'none'} -> ${found?.form === expectedForm ? 'PASS' : 'FAIL'}`);
}

// Test matching
console.log('\n=== Matching Tests ===');
const results: SearchResult[] = [
  { name: 'feder consulting GmbH', court: 'Hamburg', registerNumber: 'HRB 123456', registerType: 'HRB', status: 'aktiv', city: 'Hamburg' },
  { name: 'Feder GmbH', court: 'Berlin', registerNumber: 'HRB 999999', registerType: 'HRB', status: 'aktiv', city: 'Berlin' }
];
const match = matchCompanyInResults('feder consulting GmbH', 'Hamburg', results);
console.log(`Match for "feder consulting GmbH" in Hamburg: ${match?.name ?? 'null'}`);
console.log(`  Expected "feder consulting GmbH" -> ${match?.name === 'feder consulting GmbH' ? 'PASS' : 'FAIL'}`);

// Test no match case
const noMatch = matchCompanyInResults('Totally Different Company', 'Munich', results);
console.log(`No match for "Totally Different Company": ${noMatch === null ? 'PASS (null)' : 'FAIL (got match)'}`);

// Test with UG pattern (haftungsbeschränkt with umlaut)
const norm5 = normalizeCompanyName('Agonius UG (haftungsbeschränkt)');
console.log(`\n"Agonius UG (haftungsbeschränkt)" -> "${norm5}"`);
console.log(`  Expected "agonius" -> ${norm5 === 'agonius' ? 'PASS' : 'FAIL'}`);

console.log('\n=== All Tests Complete ===');
