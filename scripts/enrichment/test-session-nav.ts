/**
 * Test: Session navigation to search form.
 * Verifies that navigateToSearchForm() (via a wrapper) successfully reaches
 * the search form input field.
 *
 * Run: npx tsx scripts/enrichment/test-session-nav.ts
 */
import puppeteer from 'puppeteer';

const PORTAL_BASE_URL = 'https://www.handelsregister.de';
const PORTAL_WELCOME_URL = 'https://www.handelsregister.de/rp_web/welcome.xhtml';

async function testSessionNav(): Promise<void> {
  console.log('=== Testing Portal Session Navigation ===');

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const page = await browser.newPage();
  await page.setDefaultNavigationTimeout(30000);
  await page.setDefaultTimeout(30000);
  await page.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  );

  try {
    // Step 1: Load welcome page
    console.log('1. Loading welcome page...');
    await page.goto(PORTAL_WELCOME_URL, { waitUntil: 'networkidle0' });
    const welcomeTitle = await page.title();
    console.log('   Title:', welcomeTitle);
    console.log('   URL:', page.url());

    const welcomeText = await page.evaluate(() => document.body.innerText.substring(0, 200));
    console.log('   Body excerpt:', welcomeText.replace(/\n/g, ' '));

    if (welcomeText.includes('Sitzungshinweis') || welcomeText.includes('session has expired')) {
      // Try base URL
      console.log('2. Welcome page shows session error, trying base URL...');
      await page.goto(PORTAL_BASE_URL, { waitUntil: 'networkidle0' });
      console.log('   URL:', page.url());
    }

    // Accept cookies
    try {
      const cookieBtn = await page.$('a.cookie-btn, #cookieForm a.cookie-btn');
      if (cookieBtn) {
        console.log('2. Accepting cookies...');
        await cookieBtn.click();
        await new Promise(r => setTimeout(r, 500));
      }
    } catch { /* ignore */ }

    // Click Normal search nav link
    console.log('3. Clicking Normal search link...');
    const navSelectors = [
      '#naviForm\\:normaleSucheLink',
      'a[title="Normal search"]',
      'a[id*="normaleSucheLink"]',
    ];

    let clicked = false;
    for (const sel of navSelectors) {
      const el = await page.$(sel);
      if (el) {
        console.log('   Found nav link:', sel);
        await el.click();
        try {
          await page.waitForFunction(
            () => {
              const inputs = document.querySelectorAll('input[id*="schlagwoerter"], input[name*="schlagwoerter"]');
              return inputs.length > 0;
            },
            { timeout: 15000 }
          );
          clicked = true;
          console.log('   Search form loaded!');
        } catch {
          console.log('   waitForFunction timed out');
        }
        break;
      }
    }

    if (!clicked) {
      console.log('   No Normal search nav link found');
    }

    // Check what form fields exist now
    const inputs = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('input')).map(el => ({
        id: el.id,
        name: el.name,
        type: el.type,
      }));
    });
    console.log('\n4. Current input fields:');
    for (const inp of inputs) {
      if (inp.id || inp.name) {
        console.log(`   id="${inp.id}" name="${inp.name}" type="${inp.type}"`);
      }
    }

    const finalUrl = page.url();
    const finalTitle = await page.title();
    console.log('\n5. Final URL:', finalUrl);
    console.log('   Final title:', finalTitle);

  } finally {
    await browser.close();
    console.log('\nDone.');
  }
}

testSessionNav().catch(err => {
  console.error(err);
  process.exit(1);
});
