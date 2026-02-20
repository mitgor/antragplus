/**
 * Test: Inspect search results HTML structure.
 */
import puppeteer from 'puppeteer';
import fs from 'fs';

async function testSearchResults(): Promise<void> {
  console.log('=== Inspecting search results page ===');

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.setDefaultNavigationTimeout(30000);
  await page.setDefaultTimeout(30000);
  await page.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  );

  try {
    // Navigate to welcome page
    console.log('1. Loading welcome page...');
    await page.goto('https://www.handelsregister.de/rp_web/welcome.xhtml', { waitUntil: 'networkidle0' });

    // Accept cookies
    await page.evaluate(() => {
      const btn = document.querySelector<HTMLElement>('a.cookie-btn');
      if (btn) btn.click();
    });
    await new Promise(r => setTimeout(r, 500));

    // Click Normal search
    console.log('2. Clicking Normal search...');
    await page.evaluate(() => {
      const link = document.querySelector<HTMLElement>('#naviForm\\:normaleSucheLink');
      if (link) link.click();
    });

    // Wait for search form
    await page.waitForFunction(
      () => !!document.querySelector('textarea[id*="schlagwoerter"]'),
      { timeout: 15000 }
    );
    console.log('3. Search form loaded');

    // Fill in company name
    const textarea = await page.$('#form\\:schlagwoerter');
    if (textarea) {
      await textarea.click({ clickCount: 3 });
      await textarea.type('feder consulting GmbH');
      console.log('4. Filled company name');
    } else {
      console.log('4. ERROR: textarea not found');
    }

    // Click search button
    const btn = await page.$('#form\\:btnSuche');
    if (btn) {
      console.log('5. Clicking search button...');
      await btn.click();
    } else {
      console.log('5. ERROR: search button not found');
    }

    // Wait a bit and then dump the page
    await new Promise(r => setTimeout(r, 10000));

    const url = page.url();
    const title = await page.title();
    console.log('6. After search:');
    console.log('   URL:', url);
    console.log('   Title:', title);

    const bodyText = await page.evaluate(() => document.body.innerText.substring(0, 1000));
    console.log('   Body:', bodyText.replace(/\n/g, ' | '));

    // Check for result table selectors
    const selectors = [
      '.RegPortErg_list',
      'table[class*="RegPortErg"]',
      '.noResult',
      '[class*="noResult"]',
      '[id*="noResult"]',
      '#form\\:dataTableResult',
      'table[id*="result"]',
      '.result-table',
      '#resultPanel',
      '[id*="result"]',
      '.ergebnis',
    ];

    console.log('\n7. Checking selectors:');
    for (const sel of selectors) {
      const exists = await page.$(sel);
      if (exists) {
        const text = await page.evaluate((s) => document.querySelector(s)?.textContent?.substring(0, 100) ?? '', sel);
        console.log(`   FOUND: ${sel} -> "${text.replace(/\s+/g, ' ').trim()}"`);
      }
    }

    // Save the results HTML
    const html = await page.content();
    fs.writeFileSync('/tmp/portal-results.html', html);
    console.log('\nSaved results page to /tmp/portal-results.html');

  } finally {
    await browser.close();
  }
}

testSearchResults().catch(err => {
  console.error(err);
  process.exit(1);
});
