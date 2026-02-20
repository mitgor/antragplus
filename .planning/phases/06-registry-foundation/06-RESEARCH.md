# Phase 6: Registry Foundation - Research

**Researched:** 2026-02-20
**Domain:** German Handelsregister (Commercial Register) data extraction for 78 M&A target firms
**Confidence:** MEDIUM-HIGH

## Summary

Phase 6 requires extracting Handelsregister data (HRB number, registration court, founding date, managing directors) for all 78 firms in the acquisition target list. This is the foundational enrichment step that confirms each firm's legal existence and provides baseline company facts needed by downstream phases.

The German Handelsregister is a public registry maintained across 130+ local courts (Amtsgerichte). Since August 2022, all register content is free to access without registration on handelsregister.de. The portal offers multiple document types including the SI (Strukturierter Registerinhalt) -- an XML file containing structured, machine-readable data that includes company name, legal form, registered address, share capital, managing directors (Geschaeftsfuehrung), and founding date. This is the ideal data source for automated extraction.

The official portal enforces a **60 requests per hour** limit. For 78 companies, this means the search phase alone requires at minimum ~2 hours (search + document retrieval per company). Three access strategies are viable: (1) manual lookup using the portal UI (~15-20 minutes per company, ~20 hours total), (2) automated scraping using Puppeteer/mechanize against handelsregister.de with strict rate limiting, or (3) using a third-party API (handelsregister.ai or Apify Handelsregister actor). The OffeneRegister.de open data project also provides a bulk dataset with company and officer data, but its currency may lag behind the official portal.

**Primary recommendation:** Use a **hybrid approach** -- first cross-reference the 78 firms against the OffeneRegister.de dataset for quick bulk matching, then use the official handelsregister.de portal (automated with Puppeteer, rate-limited to 60 req/hr) to retrieve SI XML documents for detailed structured data and to fill gaps. Reserve manual lookup for companies that fail automated matching. Budget ~3-4 hours total processing time.

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|-----------------|
| REG-01 | Each firm has Handelsregister data extracted (HRB number, registration court, founding date, legal status) | SI XML documents from handelsregister.de contain all these fields in structured form. OffeneRegister.de provides bulk pre-matching. The bundesAPI/handelsregister Python CLI demonstrates search parameter patterns. 60 req/hr rate limit dictates ~2hr minimum processing time. |
| REG-02 | Each firm has current Geschaeftsfuehrung (managing director) names identified from registry | SI XML includes managing director names with appointment dates. OffeneRegister.de includes officers table with name, position, start/end dates. Handelsregister temporal mismatch pitfall means cross-validation against company websites (Impressum) is recommended. |
</phase_requirements>

## Standard Stack

### Core

| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Puppeteer | ^22.0.0 | Headless Chrome for handelsregister.de navigation | Portal requires JavaScript rendering, form submission, and multi-step navigation; Puppeteer handles this natively |
| Cheerio | ^1.0.0 | HTML parsing for search results | Fast parsing of search result pages without full browser overhead |
| fast-xml-parser | ^4.3.0 | Parse SI XML documents | Parse structured register content XML into JSON; fast and well-maintained |
| csv-parser | ^3.0.0 | Read existing acquisition_targets.csv | Stream-based CSV parsing for reading the 78-firm master list |
| csv-writer | ^1.6.0 | Write enriched CSV | Generate updated CSV with new HR columns |
| slugify | ^1.6.6 | Generate URL-safe company identifiers | Convert German company names (with umlauts) to folder-safe slugs |

### Supporting

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| Bottleneck | ^2.19.5 | Rate limiting (60 req/hr for handelsregister.de) | Every request to the official portal must be rate-limited |
| node-retry | ^0.13.1 | Exponential backoff retry | Handle transient network errors and timeouts |
| date-fns | ^3.0.0 | Date parsing and normalization | German dates appear in DD.MM.YYYY format; normalize to ISO 8601 |
| winston | ^3.11.0 | Structured logging | Track enrichment progress per company, log errors with context |
| zod | ^3.22.4 | Runtime validation | Validate extracted data structure before saving |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Puppeteer (scraping portal) | handelsregister.ai API | Paid service (credit-based), but faster and more reliable; no scraping fragility. Consider if budget allows ~EUR 20-50 for 78 queries. |
| Puppeteer (scraping portal) | Apify Handelsregister actor | $0.21-0.31 per company run (~$16-24 for 78 companies); provides structured output directly. Good if scraping proves unreliable. |
| Puppeteer (scraping portal) | OffeneRegister.de bulk download | Free, ~250MB compressed, 5.1M+ companies. Data may lag official portal. Good for initial matching, not sole source. |
| Puppeteer (scraping portal) | bundesAPI/handelsregister Python CLI | Mature Python scraper using mechanize; returns search results but not full SI documents. Good reference implementation. |
| fast-xml-parser | xml2js | fast-xml-parser is faster and has better TypeScript support |
| Puppeteer | Playwright | Playwright is more modern but Puppeteer has better handelsregister.de-specific community examples |

**Installation:**
```bash
# Core
npm install puppeteer cheerio fast-xml-parser csv-parser csv-writer slugify

# Supporting
npm install bottleneck node-retry date-fns winston zod

# Dev
npm install -D typescript tsx @types/node
```

## Architecture Patterns

### Recommended Project Structure
```
data/
├── acquisition_targets.csv              # Master list (78 firms, source of truth)
├── enrichment/
│   ├── _state.json                      # Processing state (resume support)
│   ├── _index.json                      # Company slug -> name mapping
│   └── [company-slug]/                  # One folder per company
│       ├── handelsregister.json         # Structured HR data
│       └── handelsregister_raw.xml      # Raw SI XML (if retrieved)
scripts/
├── enrichment/
│   ├── processors/
│   │   └── handelsregister.ts           # HR scraper/processor
│   ├── utils/
│   │   ├── rate-limiter.ts              # Bottleneck config (60 req/hr)
│   │   ├── slugify.ts                   # German company name → slug
│   │   ├── csv-io.ts                    # CSV read/write helpers
│   │   └── logger.ts                    # Winston config
│   └── phase6-registry.ts              # Phase 6 orchestrator
```

### Pattern 1: Two-Pass Enrichment (Bulk Pre-Match + Portal Detail)

**What:** First pass uses OffeneRegister.de bulk data to quickly match as many companies as possible. Second pass queries handelsregister.de portal for companies needing fresh data or that failed bulk matching.

**When to use:** When you have 50+ companies and want to minimize rate-limited portal queries.

**Example:**
```typescript
async function enrichRegistryData(companies: Company[]): Promise<EnrichedCompany[]> {
  // Pass 1: Bulk match against OffeneRegister.de dataset
  const bulkMatches = await matchAgainstOffeneRegister(companies);
  const matched = bulkMatches.filter(m => m.confidence >= 0.8);
  const unmatched = bulkMatches.filter(m => m.confidence < 0.8);

  logger.info(`Bulk match: ${matched.length} matched, ${unmatched.length} need portal lookup`);

  // Pass 2: Portal lookup for unmatched + validation of bulk matches
  for (const company of [...unmatched, ...matched]) {
    if (hasExistingProfile(company.slug)) {
      logger.info(`Skipping ${company.name} (already enriched)`);
      continue;
    }
    const portalData = await rateLimiter.schedule(() =>
      fetchFromPortal(company.name, company.city)
    );
    await saveProfile(company.slug, mergeData(company, portalData));
    updateState(company.slug, 'completed');
  }
}
```

### Pattern 2: Company Name Fuzzy Matching

**What:** German company names vary across sources (abbreviations, umlauts, legal form suffixes). Use fuzzy matching to handle variations.

**When to use:** When matching CSV company names against Handelsregister search results.

**Example name variations to handle:**
```
CSV: "feder consulting GmbH"
HR:  "feder consulting Gesellschaft mit beschränkter Haftung"

CSV: "IWS Innovations- und Wissensstrategien GmbH"
HR:  "IWS Innovations-und Wissensstrategien GmbH"  (missing space)

CSV: "foerderbar GmbH Die Foerdermittelmanufaktur"
HR:  "förderbar GmbH Die Fördermittelmanufaktur"  (umlauts)
```

**Strategy:**
```typescript
function normalizeCompanyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/gmbh & co\. kg/gi, '')
    .replace(/gmbh/gi, '')
    .replace(/ag$/gi, '')
    .replace(/ug \(haftungsbeschränkt\)/gi, '')
    .replace(/oe/g, 'ö').replace(/ae/g, 'ä').replace(/ue/g, 'ü')  // reverse umlaut normalization
    .replace(/ö/g, 'o').replace(/ä/g, 'a').replace(/ü/g, 'u').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
```

### Pattern 3: Idempotent Per-Company Processing with Resume

**What:** Each company is processed independently; results saved to `data/enrichment/[slug]/handelsregister.json`. Processing state tracked in `_state.json`. Interrupted runs resume from last incomplete company.

**When to use:** Always. The 2+ hour processing time means interruptions are likely.

**Example state file:**
```json
{
  "phase": 6,
  "started_at": "2026-02-20T14:00:00Z",
  "last_processed": "encadi-gmbh",
  "stats": {
    "total": 78,
    "completed": 45,
    "not_found": 2,
    "errors": 1,
    "remaining": 30
  }
}
```

### Anti-Patterns to Avoid

- **Searching only by company name without city:** Many GmbH names are generic enough to return multiple matches. Always include city/state to narrow results.
- **Assuming handelsregister.de returns JSON:** The portal returns HTML pages. You must parse HTML or retrieve SI XML documents for structured data.
- **Ignoring the 60 req/hr limit:** Exceeding this can result in IP blocking. Use strict rate limiting (minimum 61 seconds between requests).
- **Treating OffeneRegister.de as current:** The bulk dataset is updated via gazette processing but may lag the official portal. Use it for initial matching, verify critical data against the portal.
- **Storing only parsed data without raw source:** Always save the raw XML/HTML alongside parsed JSON for auditability and re-processing.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| German date parsing | Custom regex for DD.MM.YYYY | date-fns `parse()` with format string | Handles edge cases (single-digit days, missing leading zeros) |
| XML parsing | Manual regex on XML strings | fast-xml-parser | Proper XML namespace handling, entity decoding, attribute parsing |
| Company name slug generation | Custom replace chains | slugify with German transliteration config | Handles umlauts (ae/oe/ue), special characters, edge cases |
| Rate limiting | setTimeout/sleep loops | Bottleneck library | Handles concurrent request tracking, reservoir patterns, retry coordination |
| CSV column management | Manual string concatenation | csv-writer with header config | Handles quoting, escaping, semicolon delimiters (German CSV convention) |

**Key insight:** The complexity in this phase is not in the data extraction logic itself, but in handling the variety of German company name formats, the fragmented 130+ court system, and the 60 req/hr rate limit. Libraries handle these edge cases; custom code will miss them.

## Common Pitfalls

### Pitfall 1: Amtsgericht Mismatch
**What goes wrong:** You search Handelsregister at "Amtsgericht Muenchen" for a company headquartered in Augsburg. No results. You conclude the company does not exist. Reality: Augsburg companies register at Amtsgericht Augsburg.
**Why it happens:** Germany has 130+ Amtsgerichte. Registration is by company HQ location, not nearest major city.
**How to avoid:** Use the nationwide search (bundesweite Suche) on handelsregister.de which searches across all courts simultaneously. Do not pre-filter by court.
**Warning signs:** "Not found" results for companies with verified websites and active business.

### Pitfall 2: GmbH & Co. KG Dual-Entity Search
**What goes wrong:** You search for "CMP Financial Engineers GmbH & Co. KG" and find only one entity. Reality: GmbH & Co. KG consists of TWO registered entities -- the KG (partnership) and the GmbH (general partner). They have separate HRB/HRA numbers.
**Why it happens:** The KG registers in HRA (partnerships), the GmbH in HRB (corporations). Different register divisions.
**How to avoid:** For each GmbH & Co. KG in the target list, search for both entities. Flag the legal form complexity in output. The CSV already identifies 6 firms as GmbH & Co. KG: avalia, CMP Financial Engineers, GEWI, WertPlus-Consulting, SBK Unternehmensberatung, Alphanauten.
**Warning signs:** Finding only one Handelsregister entry for a GmbH & Co. KG company.

### Pitfall 3: Company Name Mismatch Due to Rebranding
**What goes wrong:** A company rebranded from "Schmidt Foerdermittelberatung GmbH" to "Schmidt Innovation Partners GmbH." Your search under the current name finds no historical data.
**Why it happens:** Handelsregister records name changes in the chronological printout, but searches return results under the current name. The CSV may use a marketing name that differs from the legal registered name.
**How to avoid:** If initial search fails, try partial name matching (use wildcard `*` in handelsregister.de search). Check the company website for legal name (usually in Impressum or footer). Cross-reference with OffeneRegister.de which may have historical names.
**Warning signs:** Company website is active but Handelsregister search returns zero results.

### Pitfall 4: Handelsregister Data Staleness
**What goes wrong:** Handelsregister shows "Dr. Hans Mueller" as Geschaeftsfuehrer, but he retired 18 months ago. The current managing director is "Lisa Schmidt" who took over.
**Why it happens:** Handelsregister updates require notarization and court processing. Small GmbHs are slow to file changes. Lag times of 6-24 months are common.
**How to avoid:** Cross-validate managing director names against the company website Impressum (legally required to be current). Phase 6 should flag the Handelsregister date of last entry and note potential staleness.
**Warning signs:** Handelsregister "last entry" date is over 24 months ago.

### Pitfall 5: Umlaut and Special Character Search Failures
**What goes wrong:** Searching for "foerderbar" (ASCII) fails to match "foerderbar" in the register. Or searching for "Steidele" fails because the register has "Steidele" with a different encoding.
**Why it happens:** The Handelsregister portal has inconsistent handling of umlauts and special characters across different state implementations.
**How to avoid:** Search both with and without umlauts. Use the phonetic similarity search option (Ähnlichkeitsuche) available on the portal. Normalize search terms before querying.
**Warning signs:** Known companies return zero search results.

### Pitfall 6: Non-GmbH Legal Forms in Target List
**What goes wrong:** Several firms in the CSV have unclear or non-standard legal forms: "GrantPerfect" (GbR i.G.), "Foerdermittel Wegbereiter" (UG), "Agonius" (UG), "Das Foerdercafe" (AG), "Foerderlotse" (Partnerschaft). Searching these in the HRB section of Handelsregister returns nothing.
**Why it happens:** UGs register in HRB, AGs in HRB, GbRs in PR (Partnerschaftsregister) or not at all, Partnerschaften in PR.
**How to avoid:** Parse the legal form from the CSV first. Map each to the correct register type: GmbH/UG/AG -> HRB, GbR -> may not be registered, Partnerschaft -> PR. Flag firms with unclear legal form for manual investigation.
**Warning signs:** Search returns zero results for a company known to be active.

## Code Examples

### Example 1: Rate-Limited Handelsregister Portal Search
```typescript
// Source: Based on bundesAPI/handelsregister patterns + Puppeteer
import Bottleneck from 'bottleneck';
import puppeteer from 'puppeteer';

// 60 requests per hour = 1 per minute minimum
const limiter = new Bottleneck({
  reservoir: 60,
  reservoirRefreshAmount: 60,
  reservoirRefreshInterval: 60 * 60 * 1000, // 1 hour
  minTime: 61_000, // 61 seconds between requests (safety margin)
  maxConcurrent: 1,
});

async function searchHandelsregister(
  companyName: string,
  city?: string
): Promise<SearchResult[]> {
  return limiter.schedule(async () => {
    const browser = await puppeteer.launch({ headless: true });
    const page = await browser.newPage();

    await page.goto('https://www.handelsregister.de/rp_web/normalesuche.xhtml');

    // Fill search form
    await page.type('#form\\:schlagwoerter', companyName);
    if (city) {
      await page.type('#form\\:postleitzahl_ort', city);
    }

    // Submit search
    await page.click('#form\\:btnSuche');
    await page.waitForSelector('.RegPortErg_list, .noResult', { timeout: 30000 });

    const results = await page.evaluate(() => {
      // Parse search result table
      const rows = document.querySelectorAll('.RegPortErg_list tbody tr');
      return Array.from(rows).map(row => ({
        name: row.querySelector('.RegPortErg_FirmaKopf')?.textContent?.trim(),
        court: row.querySelector('.RegPortErg_Gericht')?.textContent?.trim(),
        registerNumber: row.querySelector('.RegPortErg_RegNr')?.textContent?.trim(),
        status: row.querySelector('.RegPortErg_Status')?.textContent?.trim(),
      }));
    });

    await browser.close();
    return results;
  });
}
```

### Example 2: SI XML Document Parsing
```typescript
// Source: Based on handelsregister.de SI document structure
import { XMLParser } from 'fast-xml-parser';

interface HandelsregisterData {
  hr_status: 'found' | 'not_found' | 'dissolved' | 'error';
  hr_number: string | null;          // e.g., "HRB 234567"
  hr_court: string | null;           // e.g., "Amtsgericht München"
  hr_founding_date: string | null;   // ISO 8601: "2015-03-12"
  hr_managing_directors: string[];   // ["Dr. Hans Müller", "Lisa Schmidt"]
  hr_legal_form: string | null;
  hr_address: string | null;
  hr_share_capital_eur: number | null;
  hr_last_entry_date: string | null; // Date of most recent register change
  hr_raw_data: Record<string, unknown>;
}

function parseSIDocument(xmlContent: string): HandelsregisterData {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
  });
  const doc = parser.parse(xmlContent);

  // Extract managing directors from structured content
  const directors: string[] = [];
  const vertretung = doc?.tns_register?.vertretung?.person;
  if (Array.isArray(vertretung)) {
    for (const person of vertretung) {
      const name = [person.vorname, person.nachname].filter(Boolean).join(' ');
      if (name) directors.push(name);
    }
  }

  return {
    hr_status: 'found',
    hr_number: doc?.tns_register?.registernummer || null,
    hr_court: doc?.tns_register?.gericht || null,
    hr_founding_date: normalizeGermanDate(doc?.tns_register?.eintragungsdatum),
    hr_managing_directors: directors,
    hr_legal_form: doc?.tns_register?.rechtsform || null,
    hr_address: extractAddress(doc?.tns_register?.anschrift),
    hr_share_capital_eur: parseCapital(doc?.tns_register?.stammkapital),
    hr_last_entry_date: normalizeGermanDate(doc?.tns_register?.letzte_aenderung),
    hr_raw_data: doc,
  };
}

function normalizeGermanDate(dateStr: string | undefined): string | null {
  if (!dateStr) return null;
  // Handle DD.MM.YYYY -> YYYY-MM-DD
  const match = dateStr.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (match) {
    return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }
  return dateStr; // Already ISO or unknown format
}
```

### Example 3: Company Slug Generation
```typescript
// Source: Standard German text normalization
import slugifyLib from 'slugify';

const GERMAN_CHAR_MAP: Record<string, string> = {
  'ä': 'ae', 'ö': 'oe', 'ü': 'ue', 'ß': 'ss',
  'Ä': 'ae', 'Ö': 'oe', 'Ü': 'ue',
};

function companySlug(companyName: string): string {
  // Replace German characters before slugifying
  let normalized = companyName;
  for (const [char, replacement] of Object.entries(GERMAN_CHAR_MAP)) {
    normalized = normalized.replaceAll(char, replacement);
  }

  return slugifyLib(normalized, {
    lower: true,
    strict: true,  // Remove special characters
    trim: true,
  });
}

// Examples:
// "feder consulting GmbH" -> "feder-consulting-gmbh"
// "förderbar GmbH" -> "foerderbar-gmbh"
// "IWS Innovations- und Wissensstrategien GmbH" -> "iws-innovations-und-wissensstrategien-gmbh"
```

### Example 4: Per-Company JSON Profile (Phase 6 Output)
```json
{
  "company_name": "feder consulting GmbH",
  "slug": "feder-consulting-gmbh",
  "enriched_at": "2026-02-20T14:30:00Z",
  "enrichment_phase": 6,
  "sources": {
    "handelsregister": {
      "status": "found",
      "queried_at": "2026-02-20T14:30:00Z",
      "data": {
        "registration_number": "HRB 123456",
        "court": "Amtsgericht Hamburg",
        "legal_form": "GmbH",
        "founding_date": "1994-06-15",
        "share_capital_eur": 25000,
        "registered_address": "Beispielstr. 1, 20095 Hamburg",
        "managing_directors": [
          {
            "name": "Kai Schimmelfeder",
            "appointed_date": "1994-06-15",
            "current": true
          }
        ],
        "last_entry_date": "2023-11-20",
        "register_type": "HRB"
      },
      "raw_response_path": "handelsregister_raw.xml"
    }
  },
  "data_gaps": [],
  "notes": null
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| Pay per document retrieval | Free access to all register content | August 1, 2022 | All 78 companies can be looked up at zero cost |
| Manual court-by-court search | Nationwide search (bundesweite Suche) via portal | Pre-existing but now primary | No need to map companies to specific Amtsgerichte |
| PDF-only register extracts | SI XML structured register content available | Varies by state | Machine-readable data extraction possible for most states |
| No API access | Third-party APIs emerged (handelsregister.ai, Apify) | 2023-2025 | Paid but reliable alternative to scraping |
| OffeneRegister.de initial scrape (2017-2018) | Ongoing updates via gazette processing | Continuous since 2019 | Bulk data available as open dataset for pre-matching |

**Deprecated/outdated:**
- **Paid document access:** Since August 2022, standard register documents (AD, CD, SI) are free. Only certified copies still cost EUR 4.50-12.50.
- **pudo-attic/handelsregister scraper:** Archived GitHub project, superseded by bundesAPI/handelsregister.
- **Court-specific searches:** The nationwide search function makes individual court targeting unnecessary (though it still works for precision).

**Known limitations (as of 2025-2026):**
- SI documents are NOT available for Bavaria and Hamburg due to technical defects in those state portals. Firms in these states (14 in Bayern, 3 in Hamburg = 17 of 78) will need AD/CD document parsing instead, which is less structured.
- No official API exists. All automated access relies on scraping or third-party services.

## Data Access Strategy for 78 Companies

### Recommended Three-Tier Approach

**Tier 1: OffeneRegister.de Bulk Pre-Match (FREE, ~30 minutes)**
- Download the dataset (~250MB compressed) or query via db.offeneregister.de SQL API
- Match 78 company names against the dataset using fuzzy matching
- Extract: company_id, registration_number, court, officers, registered_address
- Expected match rate: 70-85% (some firms too new or name variations)
- Confidence: MEDIUM (data may be 6-18 months behind official portal)

**Tier 2: handelsregister.de Portal Lookup (FREE, ~2-3 hours)**
- Automated search for all 78 companies (even those matched in Tier 1, for validation)
- Retrieve SI XML where available, fall back to AD/CD for Bayern/Hamburg
- Rate: 60 requests/hour, budget 2 requests per company (search + document)
- Expected success rate: 90-95%
- Confidence: HIGH (official source)

**Tier 3: Manual Lookup (FREE, ~30 min for stragglers)**
- Companies that failed automated matching (name mismatches, dissolved entities, non-standard legal forms)
- Use portal's phonetic search (Aehnlichkeitsuche)
- Manually verify and record findings
- Expected: 5-10 companies need this

### Companies Requiring Special Handling

From the CSV analysis, these firms need extra attention:

**Non-GmbH legal forms (may not be in HRB):**
- Foerderlotse (Partnerschaft) -- search Partnerschaftsregister (PR)
- GrantPerfect (GbR i.G.) -- may not be registered at all
- Das Foerdercafe / Dr. Kakuschke & Partner AG -- search HRB (AGs register in HRB)
- CONCILIUS AG -- HRB
- Deutsche Investitions- und Foerderberatung AG -- HRB
- EurA AG -- HRB (but out of scope, score=1)

**GmbH & Co. KG (dual entities):**
- avalia GmbH & Co. KG -- search HRA (KG) and HRB (GmbH)
- CMP Financial Engineers GmbH & Co. KG
- GEWI GmbH & Co. KG
- WertPlus-Consulting GmbH & Co. KG
- SBK Unternehmensberatung GmbH & Co. KG
- Alphanauten GmbH & Co. KG

**Unclear legal form:**
- Foerdermittel-Vergleich.de -- "unclear" in CSV
- Foerder-Kompass -- "unclear" in CSV
- WABECO Foerdermittelberatung -- "unclear" in CSV
- Foerderung.Digital -- "unclear" in CSV

**Bayern/Hamburg (no SI XML available):**
- Bayern (14 firms): EureCons, CMP Financial Engineers, Subventa, Hentschel, Simpact, Schaffer & Collegen, Haberland Beratungs, SBK Unternehmensberatung, Busuttil & Company, CONCILIUS AG, Euronautik, Foerderlotse, EE-Experten (Stuttgart, not Bayern)
- Hamburg (3 firms): feder consulting, IWS, Consedo Consulting, Next Strategy AI, Heldenrat

## CSV Column Additions

Phase 6 adds these columns to acquisition_targets.csv:

| Column | Type | Example | Notes |
|--------|------|---------|-------|
| hr_status | enum | found / not_found / dissolved / error / not_registered | Overall registry lookup result |
| hr_number | text | HRB 234567 | Registration number (HRB for GmbH, HRA for KG) |
| hr_court | text | Amtsgericht Hamburg | Registration court |
| hr_founding_date | date | 2015-03-12 | ISO 8601 date from register |
| hr_managing_directors | text | Kai Schimmelfeder; Dr. Michael Schmidt | Semicolon-separated names |

CSV delimiter: semicolon (`;`) per existing v1.0 convention.

## Open Questions

1. **OffeneRegister.de data currency**
   - What we know: Dataset was initially scraped 2017-2018 and is updated via gazette processing.
   - What's unclear: How recent are the officer records? Are managing director changes from 2024-2025 reflected?
   - Recommendation: Use for bulk pre-matching only. Always validate against official portal for final data.

2. **SI XML availability across all states**
   - What we know: SI documents not available for Bavaria and Hamburg due to technical defects (as of 2025 research).
   - What's unclear: Has this been fixed in 2026? What percentage of our 78 firms are affected?
   - Recommendation: Build fallback to AD document HTML parsing. Test SI availability for a Bayern firm early in implementation.

3. **CAPTCHA / anti-bot measures on handelsregister.de**
   - What we know: The portal enforces 60 req/hr. Community reports suggest CAPTCHA can appear after bulk queries.
   - What's unclear: Exact trigger threshold for CAPTCHA. Whether headless Chrome is detected.
   - Recommendation: Use realistic browser fingerprinting in Puppeteer. If CAPTCHA appears, fall back to manual lookup for remaining companies.

4. **Handling score=1 firms (too large for acquisition)**
   - What we know: 5 firms scored 1 (EurA AG, EPSA, Ayming, aconium, PNO Innovation). Project says "monitor but don't research deeply."
   - What's unclear: Should Phase 6 include these or skip them?
   - Recommendation: Include them in registry lookup (it's free and quick) but mark as "monitor only" in output. The HR data confirms their status.

5. **UG (haftungsbeschraenkt) firms**
   - What we know: 2 firms are UGs (Foerdermittel Wegbereiter UG, Agonius UG). UGs register in HRB like GmbHs.
   - What's unclear: Nothing -- standard HRB lookup applies.
   - Recommendation: Process identically to GmbH. Flag UG status as it indicates "mini-GmbH" / lifestyle business.

## Sources

### Primary (HIGH confidence)
- [handelsregister.de official portal](https://www.handelsregister.de/) -- Free access to register documents since Aug 2022, 60 req/hr limit, SI XML structured data
- [Kyckr German Business Register 2025 Guide](https://www.kyckr.com/blog/german-business-register-2025-update) -- Comprehensive overview of register system, document types, limitations, and costs
- [bundesAPI/handelsregister GitHub](https://github.com/bundesAPI/handelsregister) -- Python CLI reference implementation, search parameters, data fields extracted
- [OffeneRegister.de](https://offeneregister.de/daten/) -- Open dataset of 5.1M+ German companies with officers, downloadable as JSON/SQLite

### Secondary (MEDIUM confidence)
- [Apify Handelsregister API actor](https://apify.com/radeance/handelsregister-api) -- $0.21-0.31/run, structured output with managing directors, addresses, HRB data
- [handelsregister.ai](https://handelsregister.ai/en) -- Third-party API with credit-based pricing; structured JSON output
- [Cross Channel Lawyers: How to Read a German Commercial Register Extract](https://www.crosschannellawyers.co.uk/how-to-read-a-german-commercial-register-extract/) -- Field explanations for register documents
- [GIJN: Gathering Data on 5M German Companies](https://gijn.org/stories/how-they-did-it-gathering-data-on-over-5-million-german-companies/) -- Methodology for bulk data extraction from German registers

### Tertiary (LOW confidence)
- SI XML document structure details -- based on field names from handelsregister.ai glossary and search results; exact XML schema not verified against actual SI document
- CAPTCHA trigger thresholds -- community reports only, no official documentation
- OffeneRegister.de data freshness -- claimed "kept up to date" but exact refresh lag not verified

## Metadata

**Confidence breakdown:**
- Standard stack: MEDIUM-HIGH -- Puppeteer/Cheerio/XML parsing are well-established patterns; specific portal selectors need validation during implementation
- Architecture: HIGH -- two-pass enrichment (bulk + portal) is sound; per-company JSON storage is established project pattern
- Data access methods: HIGH -- free access since 2022 confirmed by multiple sources; 60 req/hr limit confirmed; SI XML availability confirmed with known exceptions
- Pitfalls: HIGH -- Amtsgericht mismatch, GmbH & Co. KG dual entities, name variations, and data staleness are well-documented German-specific issues
- SI XML parsing: LOW -- exact XML element names not verified against actual document; code examples are illustrative, need validation against real SI output

**Research date:** 2026-02-20
**Valid until:** 2026-04-20 (60 days -- Handelsregister access methods change slowly; third-party API pricing may shift)
