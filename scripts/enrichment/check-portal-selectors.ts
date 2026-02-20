/**
 * Diagnostic: Check Handelsregister portal selector structure.
 * Run: npx tsx scripts/enrichment/check-portal-selectors.ts
 */
import puppeteer from 'puppeteer';

const PORTAL_URL = 'https://www.handelsregister.de/rp_web/normalesuche.xhtml';

async function checkPortal(): Promise<void> {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  const page = await browser.newPage();
  await page.setDefaultNavigationTimeout(30000);
  await page.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  );

  try {
    console.log('Loading portal...');
    await page.goto(PORTAL_URL, { waitUntil: 'networkidle0' });

    const title = await page.title();
    console.log('Page title:', title);

    const url = page.url();
    console.log('Final URL:', url);

    // Dump all input/select fields
    const inputs = await page.evaluate(() => {
      const elems = Array.from(document.querySelectorAll('input, select, textarea, button'));
      return elems.map(el => ({
        tag: el.tagName,
        id: el.id,
        name: (el as HTMLInputElement).name,
        type: (el as HTMLInputElement).type,
        className: el.className,
        placeholder: (el as HTMLInputElement).placeholder ?? '',
        value: el.tagName === 'INPUT' ? (el as HTMLInputElement).value : '',
      }));
    });

    console.log('\n=== Form fields ===');
    for (const inp of inputs) {
      console.log(`  <${inp.tag} id="${inp.id}" name="${inp.name}" type="${inp.type}" class="${inp.className.substring(0, 60)}">`);
    }

    // Dump form structure
    const forms = await page.evaluate(() =>
      Array.from(document.querySelectorAll('form')).map(f => ({
        id: f.id,
        action: f.action,
        method: f.method,
      }))
    );
    console.log('\n=== Forms ===');
    console.log(JSON.stringify(forms, null, 2));

    // Body text
    const bodyText = await page.evaluate(() => document.body.innerText.substring(0, 800));
    console.log('\n=== Body text (first 800 chars) ===');
    console.log(bodyText);

    // Save HTML for inspection
    const html = await page.content();
    const { default: fs } = await import('fs');
    fs.writeFileSync('/tmp/portal-page.html', html);
    console.log('\nFull HTML saved to /tmp/portal-page.html');

  } finally {
    await browser.close();
  }
}

checkPortal().catch(err => {
  console.error(err);
  process.exit(1);
});
