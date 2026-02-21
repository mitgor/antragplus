/**
 * Handelsregister Portal Processor
 *
 * Searches handelsregister.de for each company, extracts structured registry
 * data (HRB number, court, founding date, managing directors), and saves
 * per-company JSON profiles.
 *
 * Rate limit: 60 requests/hour (61s minTime via Bottleneck).
 * Output: data/enrichment/[slug]/handelsregister.json
 *
 * Architecture:
 * - Browser instance is reused across companies (one launch, not 79)
 * - Each portal request goes through limiter.schedule()
 * - Idempotent: already-enriched companies are skipped on re-run
 * - GmbH & Co. KG handled as dual entities (HRA + HRB)
 * - Bayern/Hamburg fallback: HTML parsing when SI XML unavailable
 */

import puppeteer from 'puppeteer';
import type { Browser, Page } from 'puppeteer';
import * as cheerio from 'cheerio';
import type { AnyNode } from 'domhandler';
import { XMLParser } from 'fast-xml-parser';
import fs from 'fs';
import path from 'path';
import { limiter } from '../utils/rate-limiter.js';
import { logger } from '../utils/logger.js';
import { companySlug } from '../utils/slugify.js';
import { matchCompanyInResults, LEGAL_FORM_PATTERNS } from '../utils/name-matcher.js';
import type { SearchResult } from '../utils/name-matcher.js';
import {
  handelsregisterDataSchema,
  companyProfileSchema,
} from '../utils/types.js';
import type {
  Company,
  HandelsregisterData,
  CompanyProfile,
  ProcessingState,
} from '../utils/types.js';

// ── Constants ─────────────────────────────────────────────────────────────────

const PORTAL_BASE_URL = 'https://www.handelsregister.de';
const PORTAL_WELCOME_URL = 'https://www.handelsregister.de/rp_web/welcome.xhtml';
const PORTAL_SEARCH_URL = 'https://www.handelsregister.de/rp_web/normalesuche.xhtml';
const SEARCH_TIMEOUT = 30_000; // 30 seconds

// ── Helpers ───────────────────────────────────────────────────────────────────

function normalizeGermanDate(dateStr: string | undefined | null): string | null {
  if (!dateStr) return null;
  const match = dateStr.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (match) {
    return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }
  // If already ISO or unknown, return as-is
  return dateStr.trim() || null;
}

function detectLegalForm(companyName: string): string | null {
  for (const { pattern, form } of LEGAL_FORM_PATTERNS) {
    if (pattern.test(companyName)) {
      pattern.lastIndex = 0;
      return form;
    }
  }
  for (const { pattern } of LEGAL_FORM_PATTERNS) {
    pattern.lastIndex = 0;
  }
  return null;
}

function getRegisterTypeForLegalForm(legalForm: string | null): 'HRB' | 'HRA' | 'PR' | null {
  if (!legalForm) return null;
  if (legalForm === 'GmbH & Co. KG') return 'HRA'; // KG entity in HRA
  if (['GmbH', 'AG', 'UG'].includes(legalForm)) return 'HRB';
  if (legalForm === 'Partnerschaft') return 'PR';
  return null;
}

// ── HandelsregisterProcessor ─────────────────────────────────────────────────

export class HandelsregisterProcessor {
  private dataDir: string;
  private stateFile: string;
  private browser: Browser | null = null;

  constructor(options: { dataDir?: string; stateFile?: string } = {}) {
    this.dataDir = options.dataDir ?? 'data/enrichment';
    this.stateFile = options.stateFile ?? path.join(this.dataDir, '_state.json');
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  // ── Browser Management ───────────────────────────────────────────────────

  private async getBrowser(): Promise<Browser> {
    if (this.browser && this.browser.connected) return this.browser;
    logger.info('Launching Puppeteer browser');
    this.browser = await puppeteer.launch({
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-blink-features=AutomationControlled',
      ],
    });
    return this.browser;
  }

  async closeBrowser(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }

  private async restartBrowser(): Promise<Browser> {
    logger.warn('Restarting browser after crash');
    try {
      await this.closeBrowser();
    } catch {
      // Ignore close errors
    }
    return this.getBrowser();
  }

  /**
   * Navigates a page to the Normal Search form.
   * The portal uses JSF server-side sessions. Directly accessing normalesuche.xhtml
   * returns a "Sitzungshinweis" (session expired) error when the session is invalid.
   * Fix: navigate to welcome.xhtml first, then JS-click the "Normal search" nav link.
   */
  private async navigateToSearchForm(page: Page): Promise<boolean> {
    try {
      // Navigate to the portal welcome page to establish a JSF session.
      //
      // waitUntil: 'networkidle2' — allows up to 2 open connections, typically resolving
      // within a few seconds even for portals with analytics/tracking XHR. Avoids the
      // 5-9 minute hang of 'networkidle0' while still waiting for PrimeFaces to initialize.
      logger.debug('Navigating to portal homepage to establish session...');
      await page.goto(PORTAL_WELCOME_URL, { waitUntil: 'networkidle2', timeout: SEARCH_TIMEOUT });

      // Check if we landed on an error/session page
      let welcomeText = '';
      try {
        welcomeText = await page.evaluate(() => document.body?.innerText ?? '');
      } catch {
        // Page still transitioning - continue anyway
      }
      if (welcomeText.includes('Sitzungshinweis') || welcomeText.includes('session has expired')) {
        // Try the base URL as fallback
        logger.debug('Welcome page shows session error, trying base URL...');
        await page.goto(PORTAL_BASE_URL, { waitUntil: 'networkidle2', timeout: SEARCH_TIMEOUT });
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }

      // Accept cookies if the banner is present
      try {
        const accepted = await page.evaluate(() => {
          const cookieBtn = document.querySelector<HTMLElement>('a.cookie-btn');
          if (cookieBtn) { cookieBtn.click(); return true; }
          return false;
        });
        if (accepted) {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      } catch {
        // Cookie acceptance is optional
      }

      // Use JavaScript evaluation to click the "Normal search" nav link.
      // Direct Puppeteer click fails because the link is in a hidden sidebar overlay.
      // JS eval clicks work regardless of element visibility in the DOM.
      //
      // The nav click triggers a PrimeFaces form submission (full page navigation).
      // We use Promise.all to start waitForNavigation before the click, ensuring we
      // don't miss the navigation event.
      let navClicked: string | null = null;

      try {
        [, navClicked] = await Promise.all([
          page.waitForNavigation({ waitUntil: 'networkidle2', timeout: SEARCH_TIMEOUT }),
          page.evaluate(() => {
            // Try the sidebar nav link first (it has the PrimeFaces submit logic)
            const navLink = document.querySelector<HTMLElement>('#naviForm\\:normaleSucheLink');
            if (navLink) {
              navLink.click();
              return 'naviForm:normaleSucheLink';
            }
            // Fallback: any link with normaleSucheLink in onclick
            const allLinks = Array.from(document.querySelectorAll<HTMLElement>('[onclick*="normaleSucheLink"]'));
            for (const link of allLinks) {
              link.click();
              return 'onclick:normaleSucheLink';
            }
            return null;
          }),
        ]);
      } catch (navErr) {
        logger.warn(`Navigation after nav click failed: ${navErr instanceof Error ? navErr.message : String(navErr)}`);
      }

      if (navClicked) {
        logger.debug(`Clicked Normal search nav via JS: ${navClicked}`);
        // Check if textarea is present after navigation
        const hasForm = await page.evaluate(() => {
          const textarea = document.querySelector('textarea[id*="schlagwoerter"], textarea[name*="schlagwoerter"]');
          return textarea !== null;
        }).catch(() => false);
        if (hasForm) return true;
        logger.warn('Search form did not load after nav click');
      }

      // Final fallback: try direct URL navigation using session from URL
      const currentUrl = page.url();
      const sessionMatch = currentUrl.match(/jsessionid=([A-Z0-9.]+)/i);
      if (sessionMatch) {
        const sessionId = sessionMatch[1];
        const searchUrl = `https://www.handelsregister.de/rp_web/normalesuche/welcome.xhtml;jsessionid=${sessionId}`;
        logger.debug(`Direct session URL navigation: ${searchUrl}`);
        await page.goto(searchUrl, { waitUntil: 'networkidle2', timeout: SEARCH_TIMEOUT });
        let checkText = '';
        try {
          checkText = await page.evaluate(() => document.body?.innerText ?? '');
        } catch {
          // Continue even if innerText fails
        }
        if (!checkText.includes('Sitzungshinweis') && !checkText.includes('session has expired')) {
          return true;
        }
      }

      logger.warn('Could not navigate to Normal search form via any method');
      return false;
    } catch (err) {
      logger.warn(`navigateToSearchForm error: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  // ── Portal Search ────────────────────────────────────────────────────────

  /**
   * Searches the Handelsregister portal for a company by name and optional city.
   * Uses nationwide search (alle Registergerichte) to avoid Amtsgericht mismatch.
   * All portal requests go through the rate limiter.
   */
  async searchPortal(companyName: string, city?: string): Promise<SearchResult[]> {
    return limiter.schedule(async () => {
      logger.info(`Searching portal: "${companyName}"${city ? ` (${city})` : ''}`);

      let page: Page | null = null;
      try {
        const browser = await this.getBrowser();
        page = await browser.newPage();
        await page.setDefaultNavigationTimeout(SEARCH_TIMEOUT);
        await page.setDefaultTimeout(SEARCH_TIMEOUT);

        // Set a realistic user agent
        await page.setUserAgent(
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        );

        // Navigate via homepage to establish JSF session, then click to search form
        const navSuccess = await this.navigateToSearchForm(page);
        if (!navSuccess) {
          logger.warn(`Could not navigate to search form for "${companyName}"`);
          await page.close();
          return [];
        }

        // Check for CAPTCHA on the search form page (guard against null body during transition)
        try {
          const pageText = await page.evaluate(() => document.body?.innerText ?? '');
          if (
            pageText.toLowerCase().includes('captcha') ||
            pageText.toLowerCase().includes('sicherheitsabfrage')
          ) {
            logger.warn(`CAPTCHA detected during search for "${companyName}". Marking as error.`);
            await page.close();
            return [];
          }
        } catch {
          // Body not ready yet - continue; CAPTCHA check is not critical
        }

        // Fill the keywords field (Schlagwoerter)
        // The field is a <textarea> on the current portal version.
        // Try multiple selector variants for resilience.
        const keywordSelectors = [
          '#form\\:schlagwoerter',
          'textarea[name="form:schlagwoerter"]',
          'textarea[id*="schlagwoerter"]',
          'input[name="form:schlagwoerter"]',
          'input[id*="schlagwoerter"]',
        ];

        let keywordFilled = false;
        for (const sel of keywordSelectors) {
          try {
            await page.waitForSelector(sel, { timeout: 5000 });
            // Set value via JS (avoids page.type() which sends individual key events
            // and can hang for minutes if the portal's JS is slow to process them).
            // Dispatch 'input' and 'change' events so PrimeFaces validators are notified.
            const filled = await page.evaluate((selector, value) => {
              const el = document.querySelector(selector) as HTMLTextAreaElement | HTMLInputElement | null;
              if (!el) return false;
              el.value = value;
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return true;
            }, sel, companyName);
            if (filled) {
              keywordFilled = true;
              break;
            }
          } catch {
            // Try next selector
          }
        }

        if (!keywordFilled) {
          logger.warn(`Could not find keyword input field for "${companyName}"`);
          await page.close();
          return [];
        }

        // Fill city/location field if provided
        // Current portal uses form:NiederlassungSitz (was form:postleitzahl_ort in old version)
        if (city) {
          const citySelectors = [
            '#form\\:NiederlassungSitz',
            'input[name="form:NiederlassungSitz"]',
            '#form\\:postleitzahl_ort',
            'input[name="form:postleitzahl_ort"]',
            'input[id*="Sitz"]',
            'input[id*="sitz"]',
            'input[id*="postleitzahl"]',
          ];
          for (const sel of citySelectors) {
            try {
              await page.waitForSelector(sel, { timeout: 3000 });
              // Use JS value setting (not page.type) to avoid CDP timeout on portal JS handlers
              const filled = await page.evaluate((selector, value) => {
                const el = document.querySelector(selector) as HTMLInputElement | null;
                if (!el) return false;
                el.value = value;
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
                return true;
              }, sel, city);
              if (filled) break;
            } catch {
              // Try next selector
            }
          }
        }

        // Ensure nationwide search is selected (alle Registergerichte)
        // The portal defaults to nationwide but we verify
        try {
          const radioSelectors = [
            'input[id*="registerArt"][value=""]',
            'input[name*="registerGericht"][value=""]',
          ];
          for (const sel of radioSelectors) {
            const el = await page.$(sel);
            if (el) {
              await page.evaluate((el) => (el as HTMLInputElement).click(), el);
              break;
            }
          }
        } catch {
          // Nationwide search is default; not critical if this fails
        }

        // Click search button (portal now uses <button> not <input type="submit">)
        const searchButtonSelectors = [
          '#form\\:btnSuche',
          'button[id*="btnSuche"]',
          'button[name*="btnSuche"]',
          'button[type="submit"].searchButton',
          'input[id*="btnSuche"]',
          'input[type="submit"][value*="Suche"]',
          'button[type="submit"]',
        ];

        // Use page.evaluate to click the search button (not page.click) to avoid
        // CDP protocol timeout when the portal's JS is slow to process click events.
        const searchClicked = await page.evaluate((selectors) => {
          for (const sel of selectors) {
            const el = document.querySelector<HTMLElement>(sel);
            if (el) {
              el.click();
              return sel;
            }
          }
          return null;
        }, searchButtonSelectors);

        if (!searchClicked) {
          logger.warn(`Could not find search button for "${companyName}"`);
          await page.close();
          return [];
        }

        // Wait for results page (portal navigates to sucheErgebnisse/welcome.xhtml on submit)
        // Accept both old-style selectors and new portal's ergebnissForm table
        try {
          await page.waitForFunction(
            () => {
              // New portal 2025: PrimeFaces datatable in ergebnissForm
              const newTable = document.querySelector('#ergebnissForm\\:selectedSuchErgebnisFormTable, .ui-datatable-data');
              // New portal no-results: messages div with text
              const messages = document.querySelector('#ergebnissForm\\:messages');
              if (messages && messages.textContent && messages.textContent.trim().length > 0) return true;
              // Old-style selectors kept for resilience
              const noResult = document.querySelector('.noResult, [class*="noResult"], [id*="noResult"]');
              const oldTable = document.querySelector('table[class*="RegPortErg"], .RegPortErg_list, table.result-table');
              // Also accept URL change to results page
              const onResultsPage = window.location.href.includes('sucheErgebnisse');
              return newTable !== null || noResult !== null || oldTable !== null || onResultsPage;
            },
            { timeout: SEARCH_TIMEOUT }
          );
        } catch {
          // Timeout waiting for results - return empty
          logger.warn(`Timeout waiting for search results for "${companyName}"`);
          await page.close();
          return [];
        }

        // Check for CAPTCHA again after search
        try {
          const afterSearchText = await page.evaluate(() => document.body?.innerText ?? '');
          if (
            afterSearchText.toLowerCase().includes('captcha') ||
            afterSearchText.toLowerCase().includes('sicherheitsabfrage')
          ) {
            logger.warn(`CAPTCHA detected after search for "${companyName}". Manual lookup required.`);
            await page.close();
            return [];
          }
        } catch {
          // Body not ready - continue
        }

        // Parse results from page HTML using Cheerio
        const html = await page.content();
        const results = this.parseSearchResultsHtml(html, companyName);

        await page.close();
        return results;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`Search portal error for "${companyName}": ${msg}`);
        if (page) {
          try { await page.close(); } catch { /* ignore */ }
        }
        return [];
      }
    });
  }

  /**
   * Parses search results HTML using Cheerio.
   * Handles multiple table/class naming conventions used by the portal.
   */
  private parseSearchResultsHtml(html: string, companyName: string): SearchResult[] {
    const $ = cheerio.load(html);
    const results: SearchResult[] = [];

    // ── New portal (2025): ergebnissForm PrimeFaces datatable ─────────────────
    // Structure per result:
    //   <tbody id="...selectedSuchErgebnisFormTable_data" class="ui-datatable-data">
    //     <tr> (outer container row per result)
    //       <td colspan="9">
    //         <table id="...:0:j_idt213" class="ui-panelgrid">
    //           <tr> Hamburg <b> District court Hamburg HRB 113360 </b> </tr>
    //           <tr> <span class="marginLeft20">feder consulting GmbH</span>
    //                <span class="sitzSuchErgebnisse">Hamburg</span>
    //                <span class="verticalText">currently registered</span>
    //           </tr>
    //         </table>
    //       </td>
    //     </tr>
    //   </tbody>

    const newResultTable = $('#ergebnissForm\\:selectedSuchErgebnisFormTable tbody.ui-datatable-data');
    if (newResultTable.length > 0) {
      // Each outer row is one company result
      newResultTable.children('tr').each((_, outerRow) => {
        // Find the inner panelgrid table for this result
        const innerTable = $(outerRow).find('table.ui-panelgrid').first();
        if (!innerTable.length) return;

        // Row 1: "State  District court Court  HRB/HRA XXXXXX"
        const headerRow = innerTable.find('tr').first();
        const headerText = headerRow.text().trim();

        // Extract court and register number from header text
        // e.g. "Hamburg  District court Hamburg HRB 113360"
        const regMatch = headerText.match(/\b(HRB|HRA|PR)\s+(\d+[A-Z]?)\b/i);
        if (!regMatch) return;

        const registerType = regMatch[1].toUpperCase();
        const registerNumber = `${registerType} ${regMatch[2]}`;

        // Extract court name (text before the register number pattern)
        const courtMatch = headerText.match(/(?:Amtsgericht|District court|Registergericht)\s+([^H]+?)(?:\s+(?:HRB|HRA|PR)\s+\d)/i);
        const court = courtMatch
          ? courtMatch[1].trim()
          : headerText.replace(/\s+/g, ' ').trim().replace(/\s*(HRB|HRA|PR)\s+\d.*$/, '').trim();

        // Row 2 (direct child of the outer panelgrid): company name + city + status
        // Skip history rows (class="RegPortErg_HistorieZn") and history section header
        // The current-name row has class "paddingBottom20Px" or contains .marginLeft20
        const rows = innerTable.find('> tbody > tr');
        let companyNameInResult = '';
        let city = '';
        let status = '';

        rows.each((i, row) => {
          if (i === 0) return; // Skip header row (register info)
          // Skip history rows
          const rowClass = $(row).attr('class') ?? '';
          if (rowClass.includes('RegPortErg_HistorieZn')) return;
          // Skip row 3+ that contain nested tables (history section)
          if ($(row).find('table').length > 0 && i > 1) return;

          // Current name row: has .paddingBottom20Px or .marginLeft20 span
          const nameEl = $(row).find('td.paddingBottom20Px span, span.marginLeft20').first();
          if (nameEl.length && nameEl.text().trim() && !companyNameInResult) {
            const nameText = nameEl.text().trim();
            // Filter out history entries (they start with "1.)" or "2.)")
            if (!nameText.match(/^\d+\.\)/)) {
              companyNameInResult = nameText;
            }
          }

          const cityEl = $(row).find('.sitzSuchErgebnisse span, [class*="SitzStatus"] span, [class*="sitz"] span').first();
          if (cityEl.length && !city) {
            city = cityEl.text().trim();
          }

          const statusEl = $(row).find('span.verticalText').first();
          if (statusEl.length && !status) {
            status = statusEl.text().trim();
          }
        });

        if (companyNameInResult || registerNumber) {
          results.push({
            name: companyNameInResult || companyName,
            court: court,
            registerNumber,
            registerType,
            status: status || 'unknown',
            city: city || undefined,
          });
        }
      });

      if (results.length > 0) {
        logger.debug(`Parsed ${results.length} results (new portal) for "${companyName}"`);
        return results;
      }
    }

    // ── Old portal fallback (pre-2025) ────────────────────────────────────────
    const tableSelectors = [
      'table.RegPortErg_list',
      '.RegPortErg_list table',
      'table[class*="RegPortErg"]',
      '.result-table',
      'table.resulttable',
      '#form\\:dataTableResult',
      'table[id*="result"]',
    ];

    let rows: cheerio.Cheerio<AnyNode> | null = null;
    for (const sel of tableSelectors) {
      const table = $(sel);
      if (table.length > 0) {
        rows = table.find('tbody tr');
        if (rows.length > 0) break;
      }
    }

    // Generic fallback: any table row with HRB/HRA content
    if (!rows || rows.length === 0) {
      $('table tbody tr').each((_, row) => {
        const rowText = $(row).text();
        if (rowText.includes('HRB') || rowText.includes('HRA') || rowText.includes('Amtsgericht')) {
          if (!rows) rows = $(row).parent().children('tr') as cheerio.Cheerio<AnyNode>;
        }
      });
    }

    if (!rows || rows.length === 0) {
      logger.debug(`No result rows found in HTML for "${companyName}"`);
      return results;
    }

    rows.each((_, row) => {
      const cells = $(row).find('td');
      if (cells.length < 2) return;

      const nameEl = $(row).find('.RegPortErg_FirmaKopf, [class*="FirmaKopf"], [class*="firma"]').first();
      const name = nameEl.length > 0 ? nameEl.text().trim() : $(cells[0]).text().trim();

      const courtEl = $(row).find('.RegPortErg_Gericht, [class*="Gericht"]').first();
      const court = courtEl.length > 0 ? courtEl.text().trim() : $(cells[2]).text().trim();

      const regEl = $(row).find('.RegPortErg_RegNr, [class*="RegNr"], [class*="register"]').first();
      const regText = regEl.length > 0 ? regEl.text().trim() : $(cells[1]).text().trim();

      const statusEl = $(row).find('.RegPortErg_Status, [class*="Status"]').first();
      const status = statusEl.length > 0 ? statusEl.text().trim() : $(cells[3] ?? cells[cells.length - 1]).text().trim();

      const cityEl = $(row).find('.RegPortErg_Sitz, [class*="Sitz"]').first();
      const city = cityEl.length > 0 ? cityEl.text().trim() : '';

      const regMatch = regText.match(/\b(HRB|HRA|PR)\b\s*(\d+)/i);
      const registerType = regMatch ? regMatch[1].toUpperCase() : '';
      const registerNumber = regMatch ? `${registerType} ${regMatch[2]}` : regText;

      if (name && (registerType || court)) {
        results.push({ name, court, registerNumber, registerType, status, city: city || undefined });
      }
    });

    logger.debug(`Parsed ${results.length} results for "${companyName}"`);
    return results;
  }

  // ── Company Detail Fetching ──────────────────────────────────────────────

  /**
   * Fetches detailed company data from the Handelsregister portal.
   * Tries SI XML first (structured data), falls back to HTML parsing
   * for Bayern/Hamburg firms where SI is unavailable.
   *
   * All requests go through the rate limiter.
   */
  async fetchCompanyDetails(
    registerNumber: string,
    court: string,
    companyName: string
  ): Promise<HandelsregisterData> {
    return limiter.schedule(async () => {
      logger.info(`Fetching details for ${registerNumber} at ${court}`);

      let page: Page | null = null;
      try {
        const browser = await this.getBrowser();
        page = await browser.newPage();
        await page.setDefaultNavigationTimeout(SEARCH_TIMEOUT);
        await page.setDefaultTimeout(SEARCH_TIMEOUT);
        await page.setUserAgent(
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        );

        // Navigate to portal via homepage to establish JSF session, then search form
        const navSuccess = await this.navigateToSearchForm(page);
        if (!navSuccess) {
          logger.warn(`Could not navigate to search form for detail fetch ${registerNumber}`);
          await page.close();
          return this.buildNotFoundData(`Navigation to search form failed`);
        }

        // Check for CAPTCHA (guard against null body during page transition)
        try {
          const pageText = await page.evaluate(() => document.body?.innerText ?? '');
          if (
            pageText.toLowerCase().includes('captcha') ||
            pageText.toLowerCase().includes('sicherheitsabfrage')
          ) {
            logger.warn(`CAPTCHA detected when fetching details for ${registerNumber}`);
            await page.close();
            return this.buildNotFoundData(`CAPTCHA detected - manual lookup required`);
          }
        } catch {
          // Body not ready yet - continue
        }

        // Search by company name for precise match (register number used in result matching)
        const regNum = registerNumber.replace(/^(HRB|HRA|PR)\s*/i, '');
        void regNum; // Used below in SI document click; kept for reference
        const keywordSelectors = [
          '#form\\:schlagwoerter',
          'textarea[name="form:schlagwoerter"]',
          'textarea[id*="schlagwoerter"]',
          'input[name="form:schlagwoerter"]',
          'input[id*="schlagwoerter"]',
        ];

        for (const sel of keywordSelectors) {
          try {
            await page.waitForSelector(sel, { timeout: 5000 });
            // Use JS value setting (not page.type) to avoid CDP timeout on portal JS handlers
            const filled = await page.evaluate((selector, value) => {
              const el = document.querySelector(selector) as HTMLTextAreaElement | HTMLInputElement | null;
              if (!el) return false;
              el.value = value;
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
              return true;
            }, sel, companyName);
            if (filled) break;
          } catch {
            // Try next
          }
        }

        // Search and wait for results
        const searchButtonSelectorsDetail = [
          '#form\\:btnSuche',
          'button[id*="btnSuche"]',
          'button[name*="btnSuche"]',
          'button[type="submit"].searchButton',
          'button[type="submit"]',
        ];

        // Use page.evaluate to click the search button (not page.click) to avoid
        // CDP protocol timeout when the portal's JS is slow to process click events.
        await page.evaluate((selectors) => {
          for (const sel of selectors) {
            const el = document.querySelector<HTMLElement>(sel);
            if (el) { el.click(); return sel; }
          }
          return null;
        }, searchButtonSelectorsDetail);

        await page.waitForFunction(
          () => {
            // New portal
            const newTable = document.querySelector('#ergebnissForm\\:selectedSuchErgebnisFormTable, .ui-datatable-data');
            const onResultsPage = window.location.href.includes('sucheErgebnisse');
            // Old portal
            const noResult = document.querySelector('.noResult, [class*="noResult"]');
            const oldTable = document.querySelector('table[class*="RegPortErg"], .RegPortErg_list');
            return newTable !== null || onResultsPage || noResult !== null || oldTable !== null;
          },
          { timeout: SEARCH_TIMEOUT }
        ).catch(() => null);

        // Try to find and click SI document link
        const siLinkFound = await this.tryClickSIDocument(page, registerNumber);

        if (siLinkFound) {
          // Wait for SI XML or a new page/download
          await new Promise((resolve) => setTimeout(resolve, 2000));

          // Check if we got an XML page
          const contentType = await page.evaluate(() => document.contentType);
          if (contentType?.includes('xml')) {
            const xmlContent = await page.evaluate(() => document.body.innerText || document.body.innerHTML);
            await page.close();
            return this.parseSIXml(xmlContent, registerNumber, court, companyName);
          }

          // Parse the current page as HTML detail
          const html = await page.content();
          const data = this.parseDetailPageHtml(html, registerNumber, court, companyName);
          await page.close();
          return data;
        } else {
          // SI not available - parse search results detail as best we can
          logger.info(`SI document not available for ${registerNumber}, parsing result page HTML`);
          const html = await page.content();
          const data = this.parseDetailPageHtml(html, registerNumber, court, companyName);
          await page.close();
          return data;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`fetchCompanyDetails error for ${registerNumber}: ${msg}`);
        if (page) {
          try { await page.close(); } catch { /* ignore */ }
        }
        return this.buildErrorData(msg);
      }
    });
  }

  /**
   * Attempts to click the SI (Strukturierter Registerinhalt) document link.
   * Returns true if link was found and clicked, false otherwise.
   */
  private async tryClickSIDocument(page: Page, registerNumber: string): Promise<boolean> {
    try {
      // New portal 2025: SI is a link with property="Global.Dokumentart.SI"
      // Old portal: a[title*="SI"] or a[href*="SI"]
      const clicked = await page.evaluate((regNum: string) => {
        // New portal: find SI link in result row matching register number
        const allLinks = Array.from(document.querySelectorAll<HTMLElement>('a'));
        for (const link of allLinks) {
          const onclick = link.getAttribute('onclick') ?? '';
          // New portal SI link has property=Global.Dokumentart.SI in onclick
          if (onclick.includes('Global.Dokumentart.SI')) {
            // Prefer the SI link in a row that contains our register number
            const row = link.closest('table, tr, td, div');
            const rowText = row?.textContent ?? '';
            if (regNum && rowText.includes(regNum)) {
              link.click();
              return 'new-portal-si-in-row';
            }
          }
        }
        // Fallback: click ANY SI link found (single result page)
        for (const link of allLinks) {
          const onclick = link.getAttribute('onclick') ?? '';
          if (onclick.includes('Global.Dokumentart.SI')) {
            link.click();
            return 'new-portal-si-any';
          }
        }

        // Old portal selectors
        const oldSelectors = ['a[title*="SI"]', 'a[id*="SI"]', 'a[href*="SI"]', '[title*="Strukturierter Registerinhalt"]', 'a[id*="siDocumentLink"]'];
        for (const sel of oldSelectors) {
          const el = document.querySelector<HTMLElement>(sel);
          if (el) {
            el.click();
            return `old-portal: ${sel}`;
          }
        }
        return null;
      }, registerNumber.replace(/^(HRB|HRA|PR)\s*/i, ''));

      if (clicked) {
        logger.debug(`SI link clicked via: ${clicked}`);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Parses SI XML document into HandelsregisterData.
   */
  private parseSIXml(
    xmlContent: string,
    registerNumber: string,
    court: string,
    companyName: string
  ): HandelsregisterData {
    try {
      const parser = new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: '@_',
        textNodeName: '#text',
        isArray: (name) => ['person', 'geschaeftsfuehrer', 'gesellschafter'].includes(name),
      });
      const doc = parser.parse(xmlContent);

      // Extract directors - try multiple XML paths used by different court systems
      const directors: string[] = [];
      const possibleDirectorPaths = [
        doc?.tns_register?.vertretung?.person,
        doc?.register?.vertretung?.person,
        doc?.dokument?.registerinhalt?.vertretung?.person,
        doc?.si?.vertretung?.person,
      ];

      for (const personList of possibleDirectorPaths) {
        if (Array.isArray(personList) && personList.length > 0) {
          for (const person of personList) {
            const vorname = person?.vorname ?? person?.['#text'] ?? '';
            const nachname = person?.nachname ?? '';
            const fullName = [vorname, nachname].filter(Boolean).join(' ').trim();
            if (fullName) directors.push(fullName);
          }
          break;
        }
      }

      // Extract fields from multiple possible XML structures
      const extractField = (paths: (string | undefined | null)[]): string | null => {
        for (const p of paths) {
          if (p && typeof p === 'string' && p.trim()) return p.trim();
        }
        return null;
      };

      const hrNumber = extractField([
        doc?.tns_register?.registernummer,
        doc?.register?.registernummer,
        registerNumber,
      ]);

      const hrCourt = extractField([
        doc?.tns_register?.gericht,
        doc?.register?.gericht,
        court,
      ]);

      const foundingDateRaw = extractField([
        doc?.tns_register?.eintragungsdatum,
        doc?.register?.eintragungsdatum,
        doc?.tns_register?.gruendungsdatum,
      ]);

      const lastEntryRaw = extractField([
        doc?.tns_register?.letzte_aenderung,
        doc?.register?.letzte_aenderung,
        doc?.tns_register?.datum,
      ]);

      const legalForm = extractField([
        doc?.tns_register?.rechtsform,
        doc?.register?.rechtsform,
        detectLegalForm(companyName),
      ]);

      const addressRaw =
        doc?.tns_register?.anschrift ?? doc?.register?.anschrift ?? null;
      const address =
        typeof addressRaw === 'string'
          ? addressRaw.trim()
          : addressRaw
          ? JSON.stringify(addressRaw)
          : null;

      const capitalRaw =
        doc?.tns_register?.stammkapital ?? doc?.register?.stammkapital;
      const shareCapital =
        capitalRaw !== undefined && capitalRaw !== null
          ? parseFloat(String(capitalRaw).replace(/[,.]/g, '').replace(',', '.'))
          : null;

      // Determine register type from register number
      const regTypeMatch = registerNumber.match(/^(HRB|HRA|PR)/i);
      const registerType =
        regTypeMatch
          ? (regTypeMatch[1].toUpperCase() as 'HRB' | 'HRA' | 'PR')
          : null;

      const data: HandelsregisterData = {
        hr_status: 'found',
        hr_number: hrNumber,
        hr_court: hrCourt,
        hr_founding_date: normalizeGermanDate(foundingDateRaw),
        hr_managing_directors: directors,
        hr_legal_form: legalForm,
        hr_address: address,
        hr_share_capital_eur: isNaN(shareCapital ?? NaN) ? null : (shareCapital ?? null),
        hr_last_entry_date: normalizeGermanDate(lastEntryRaw),
        hr_register_type: registerType,
      };

      return handelsregisterDataSchema.parse(data);
    } catch (err) {
      logger.warn(`SI XML parse error for ${registerNumber}: ${err instanceof Error ? err.message : String(err)}`);
      // Fall back to basic data from what we know
      const regTypeMatch = registerNumber.match(/^(HRB|HRA|PR)/i);
      return {
        hr_status: 'found',
        hr_number: registerNumber,
        hr_court: court,
        hr_founding_date: null,
        hr_managing_directors: [],
        hr_legal_form: detectLegalForm(companyName),
        hr_address: null,
        hr_share_capital_eur: null,
        hr_last_entry_date: null,
        hr_register_type: regTypeMatch ? (regTypeMatch[1].toUpperCase() as 'HRB' | 'HRA' | 'PR') : null,
      };
    }
  }

  /**
   * Parses the HTML detail page (fallback for Bayern/Hamburg where SI XML is unavailable).
   * Extracts company name, register number, court, status, and managing directors
   * from the Vertretung section.
   */
  private parseDetailPageHtml(
    html: string,
    registerNumber: string,
    court: string,
    companyName: string
  ): HandelsregisterData {
    const $ = cheerio.load(html);
    const directors: string[] = [];

    // Extract managing directors from Vertretung section
    const vertretungSection = $('*:contains("Vertretung"), *:contains("Geschäftsführ")').last();
    vertretungSection.find('td, p, li, span').each((_, el) => {
      const text = $(el).text().trim();
      // Match German name patterns (FirstName LastName or Dr. FirstName LastName)
      const nameMatch = text.match(/\b(Dr\.?|Prof\.?|Dipl\.?[-\w]*)?\s+([A-ZÄÖÜ][a-zäöü]+(?:-[A-ZÄÖÜ][a-zäöü]+)?\s+[A-ZÄÖÜ][a-zäöü]+(?:-[A-ZÄÖÜ][a-zäöü]+)?)/);
      if (nameMatch && nameMatch[0].length > 5) {
        const name = nameMatch[0].trim();
        if (!directors.includes(name)) directors.push(name);
      }
    });

    // Extract founding date if present
    let foundingDate: string | null = null;
    $('*').each((_, el) => {
      const text = $(el).text();
      const dateMatch = text.match(/(?:Gründung|Eintragung|gegründet)\s*:?\s*(\d{1,2}\.\d{1,2}\.\d{4})/i);
      if (dateMatch && !foundingDate) {
        foundingDate = normalizeGermanDate(dateMatch[1]);
      }
    });

    // Extract last entry date
    let lastEntryDate: string | null = null;
    $('*').each((_, el) => {
      const text = $(el).text();
      const dateMatch = text.match(/(?:letzte?\s+Änderung|zuletzt\s+geändert)\s*:?\s*(\d{1,2}\.\d{1,2}\.\d{4})/i);
      if (dateMatch && !lastEntryDate) {
        lastEntryDate = normalizeGermanDate(dateMatch[1]);
      }
    });

    const regTypeMatch = registerNumber.match(/^(HRB|HRA|PR)/i);

    return {
      hr_status: 'found',
      hr_number: registerNumber,
      hr_court: court,
      hr_founding_date: foundingDate,
      hr_managing_directors: directors,
      hr_legal_form: detectLegalForm(companyName),
      hr_address: null,
      hr_share_capital_eur: null,
      hr_last_entry_date: lastEntryDate,
      hr_register_type: regTypeMatch ? (regTypeMatch[1].toUpperCase() as 'HRB' | 'HRA' | 'PR') : null,
    };
  }

  private buildNotFoundData(note?: string): HandelsregisterData {
    void note;
    return {
      hr_status: 'not_found',
      hr_number: null,
      hr_court: null,
      hr_founding_date: null,
      hr_managing_directors: [],
      hr_legal_form: null,
      hr_address: null,
      hr_share_capital_eur: null,
      hr_last_entry_date: null,
      hr_register_type: null,
    };
  }

  private buildErrorData(message: string): HandelsregisterData {
    void message;
    return {
      hr_status: 'error',
      hr_number: null,
      hr_court: null,
      hr_founding_date: null,
      hr_managing_directors: [],
      hr_legal_form: null,
      hr_address: null,
      hr_share_capital_eur: null,
      hr_last_entry_date: null,
      hr_register_type: null,
    };
  }

  // ── Per-Company Processing ───────────────────────────────────────────────

  /**
   * Processes a single company:
   * 1. Check if already enriched (idempotent)
   * 2. Determine search strategy based on legal form
   * 3. Search portal, match result, fetch details
   * 4. Save JSON profile to data/enrichment/[slug]/handelsregister.json
   */
  async processCompany(company: Company): Promise<CompanyProfile> {
    const slug = companySlug(company.company_name);
    const companyDir = path.join(this.dataDir, slug);
    const outputFile = path.join(companyDir, 'handelsregister.json');

    // Idempotency check
    if (fs.existsSync(outputFile)) {
      logger.info(`Skipping ${slug} (already enriched)`);
      const existing = JSON.parse(fs.readFileSync(outputFile, 'utf-8')) as CompanyProfile;
      return existing;
    }

    logger.info(`Processing: ${company.company_name} (${slug})`);
    fs.mkdirSync(companyDir, { recursive: true });

    const now = new Date().toISOString();
    let hrData: HandelsregisterData | null = null;
    let rawResponsePath: string | null = null;
    const dataGaps: string[] = [];
    let notes: string | null = null;

    try {
      const legalForm = detectLegalForm(company.legal_form || company.company_name);

      // GbR: may not be registered at all
      if (legalForm === 'GbR') {
        logger.info(`${slug}: GbR legal form - attempting search but may not be registered`);
      }

      // Strategy: search by company name + city
      let searchResults = await this.searchPortal(company.company_name, company.city);
      let match = matchCompanyInResults(company.company_name, company.city, searchResults);

      // Fallback 1: search without city
      if (!match && searchResults.length === 0) {
        logger.info(`${slug}: No results with city, retrying without city`);
        searchResults = await this.searchPortal(company.company_name);
        match = matchCompanyInResults(company.company_name, company.city, searchResults);
      }

      // Fallback 2: search with first 2-3 words of name
      if (!match) {
        const words = company.company_name.split(/\s+/);
        if (words.length > 2) {
          const partialName = words.slice(0, Math.min(3, words.length - 1)).join(' ');
          logger.info(`${slug}: No match, retrying with partial name: "${partialName}"`);
          searchResults = await this.searchPortal(partialName, company.city);
          match = matchCompanyInResults(company.company_name, company.city, searchResults);
        }
      }

      // GmbH & Co. KG: also search for the GmbH entity (HRB)
      let gmbhMatch: SearchResult | null = null;
      if (legalForm === 'GmbH & Co. KG') {
        // Search for the GmbH Komplementär (different entity name, often similar)
        const gmbhName = company.company_name
          .replace(/\s*GmbH\s*&\s*Co\.?\s*KG\s*/gi, ' GmbH')
          .trim();
        logger.info(`${slug}: GmbH & Co. KG - also searching for GmbH entity: "${gmbhName}"`);
        const gmbhResults = await this.searchPortal(gmbhName, company.city);
        gmbhMatch = matchCompanyInResults(gmbhName, company.city, gmbhResults);
        if (gmbhMatch) {
          notes = `GmbH entity found: ${gmbhMatch.registerNumber} at ${gmbhMatch.court}`;
        }
      }

      if (match) {
        // Fetch full details
        let retried = false;
        while (true) {
          try {
            hrData = await this.fetchCompanyDetails(
              match.registerNumber,
              match.court,
              company.company_name
            );
            break;
          } catch (detailErr) {
            if (!retried) {
              logger.warn(`${slug}: Detail fetch failed, restarting browser and retrying once`);
              await this.restartBrowser();
              retried = true;
            } else {
              logger.error(`${slug}: Detail fetch failed after retry`);
              hrData = this.buildErrorData(
                detailErr instanceof Error ? detailErr.message : String(detailErr)
              );
              break;
            }
          }
        }

        // Check data gaps
        if (!hrData.hr_founding_date) dataGaps.push('hr_founding_date');
        if (hrData.hr_managing_directors.length === 0) dataGaps.push('hr_managing_directors');
        if (!hrData.hr_share_capital_eur) dataGaps.push('hr_share_capital_eur');
      } else {
        // Not found
        if (legalForm === 'GbR') {
          logger.info(`${slug}: GbR not found in register (may be unregistered, normal for GbR)`);
          hrData = {
            hr_status: 'not_registered',
            hr_number: null,
            hr_court: null,
            hr_founding_date: null,
            hr_managing_directors: [],
            hr_legal_form: 'GbR',
            hr_address: null,
            hr_share_capital_eur: null,
            hr_last_entry_date: null,
            hr_register_type: null,
          };
        } else {
          logger.warn(`${slug}: Company not found in Handelsregister`);
          hrData = this.buildNotFoundData();
          dataGaps.push('hr_number', 'hr_court', 'hr_founding_date', 'hr_managing_directors');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error(`${slug}: Processing error: ${msg}`);
      hrData = this.buildErrorData(msg);
    }

    // Build and save profile
    const profile: CompanyProfile = {
      company_name: company.company_name,
      slug,
      enriched_at: now,
      enrichment_phase: 6,
      sources: {
        handelsregister: {
          status: hrData?.hr_status ?? 'error',
          queried_at: now,
          data: hrData,
          raw_response_path: rawResponsePath,
        },
      },
      data_gaps: dataGaps,
      notes,
    };

    // Validate with Zod before saving
    const validated = companyProfileSchema.parse(profile);

    fs.writeFileSync(outputFile, JSON.stringify(validated, null, 2), 'utf-8');
    logger.info(`${slug}: Saved profile to ${outputFile}`);

    return validated;
  }

  // ── State Management ─────────────────────────────────────────────────────

  /**
   * Loads processing state from _state.json.
   * Returns a fresh state object if file does not exist.
   */
  loadState(): ProcessingState {
    if (fs.existsSync(this.stateFile)) {
      try {
        return JSON.parse(fs.readFileSync(this.stateFile, 'utf-8')) as ProcessingState;
      } catch {
        logger.warn('Could not read state file, starting fresh');
      }
    }
    return {
      phase: 6,
      started_at: new Date().toISOString(),
      last_processed: null,
      stats: { total: 79, completed: 0, not_found: 0, errors: 0, remaining: 79 },
    };
  }

  /**
   * Saves processing state to _state.json.
   */
  saveState(state: ProcessingState): void {
    fs.writeFileSync(this.stateFile, JSON.stringify(state, null, 2), 'utf-8');
  }
}

// ── Named Function Exports ────────────────────────────────────────────────────

/**
 * Searches handelsregister.de portal for a company.
 * Convenience wrapper around HandelsregisterProcessor.searchPortal().
 */
export async function searchHandelsregister(
  companyName: string,
  city?: string
): Promise<SearchResult[]> {
  const proc = new HandelsregisterProcessor();
  try {
    return await proc.searchPortal(companyName, city);
  } finally {
    await proc.closeBrowser();
  }
}

/**
 * Fetches full company details from Handelsregister portal.
 * Convenience wrapper around HandelsregisterProcessor.fetchCompanyDetails().
 */
export async function fetchCompanyDetails(
  registerNumber: string,
  court: string,
  companyName: string = ''
): Promise<HandelsregisterData> {
  const proc = new HandelsregisterProcessor();
  try {
    return await proc.fetchCompanyDetails(registerNumber, court, companyName);
  } finally {
    await proc.closeBrowser();
  }
}

/**
 * Processes a single company end-to-end.
 * Convenience wrapper around HandelsregisterProcessor.processCompany().
 */
export async function processCompany(
  company: Company,
  options: { dataDir?: string; stateFile?: string } = {}
): Promise<CompanyProfile> {
  const proc = new HandelsregisterProcessor(options);
  try {
    return await proc.processCompany(company);
  } finally {
    await proc.closeBrowser();
  }
}
