/**
 * Test: Find all links on portal homepage related to Normal search.
 */
import puppeteer from 'puppeteer';

async function testSessionNav2(): Promise<void> {
  console.log('=== Finding Normal Search navigation links ===');

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.setDefaultNavigationTimeout(30000);
  await page.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
  );

  try {
    console.log('1. Loading welcome page...');
    await page.goto('https://www.handelsregister.de/rp_web/welcome.xhtml', { waitUntil: 'networkidle0' });

    // Accept cookies
    try {
      const cookieBtn = await page.$('a.cookie-btn');
      if (cookieBtn) {
        console.log('2. Accepting cookies...');
        await cookieBtn.click();
        await new Promise(r => setTimeout(r, 800));
      }
    } catch { /* ignore */ }

    // Find ALL links and their visibility
    const links = await page.evaluate(() => {
      const allLinks = Array.from(document.querySelectorAll('a'));
      return allLinks
        .filter(a => a.textContent?.toLowerCase().includes('normal') || a.id?.toLowerCase().includes('normale') || a.title?.toLowerCase().includes('normal'))
        .map(a => {
          const rect = a.getBoundingClientRect();
          return {
            id: a.id,
            text: a.textContent?.trim().substring(0, 50),
            title: a.title,
            href: a.href,
            onclick: a.getAttribute('onclick')?.substring(0, 100),
            visible: rect.width > 0 && rect.height > 0,
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
          };
        });
    });

    console.log('\nNormal search related links:');
    for (const link of links) {
      console.log(JSON.stringify(link, null, 2));
    }

    // Try JavaScript click approach
    console.log('\n3. Trying JavaScript eval click...');
    const result = await page.evaluate(() => {
      // Find visible Normal search link
      const links = Array.from(document.querySelectorAll('a'));
      for (const link of links) {
        const text = link.textContent?.toLowerCase() ?? '';
        const title = link.title?.toLowerCase() ?? '';
        if ((text.includes('normal search') || title.includes('normal search')) && link.id) {
          const rect = link.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            (link as HTMLElement).click();
            return `Clicked visible link: id=${link.id}`;
          }
        }
      }
      // Try any onclick with normaleSucheLink
      const allLinks = Array.from(document.querySelectorAll('[onclick*="normaleSucheLink"]'));
      for (const el of allLinks) {
        const rect = el.getBoundingClientRect();
        console.log(`Found normaleSucheLink element: visible=${rect.width > 0}`);
        (el as HTMLElement).click();
        return `JS clicked element with normaleSucheLink onclick`;
      }
      // Try PrimeFaces submit
      const naviForm = document.getElementById('naviForm');
      if (naviForm) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = 'naviForm:normaleSucheLink';
        input.value = 'naviForm:normaleSucheLink';
        naviForm.appendChild(input);
        const targetInput = document.createElement('input');
        targetInput.type = 'hidden';
        targetInput.name = 'target';
        targetInput.value = 'normaleSucheLink';
        naviForm.appendChild(targetInput);
        (naviForm as HTMLFormElement).submit();
        return 'Submitted naviForm directly';
      }
      return 'No clickable link found';
    });
    console.log('Result:', result);

    await new Promise(r => setTimeout(r, 3000));

    const newUrl = page.url();
    const newTitle = await page.title();
    console.log('\n4. After click:');
    console.log('   URL:', newUrl);
    console.log('   Title:', newTitle);

    const inputs = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('input')).map(el => ({
        id: el.id,
        name: el.name,
        type: el.type,
      })).filter(el => el.id || el.name);
    });
    console.log('\n5. Form inputs:');
    for (const inp of inputs) {
      console.log(`   id="${inp.id}" name="${inp.name}" type="${inp.type}"`);
    }

    // Save final HTML
    const { default: fs } = await import('fs');
    const html = await page.content();
    fs.writeFileSync('/tmp/portal-after-nav.html', html);
    console.log('\nSaved to /tmp/portal-after-nav.html');

  } finally {
    await browser.close();
  }
}

testSessionNav2().catch(err => {
  console.error(err);
  process.exit(1);
});
