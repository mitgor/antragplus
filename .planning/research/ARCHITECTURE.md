# Architecture Research: Company Data Enrichment Pipeline

**Domain:** M&A Target Research — Company Data Enrichment
**Researched:** 2026-02-20
**Confidence:** MEDIUM

*Note: This architecture is based on domain expertise in data enrichment pipelines, ETL patterns, and M&A research workflows. Web search tools were unavailable, so recommendations are marked MEDIUM confidence and should be validated against current best practices for German company data sources.*

## Standard Architecture

### System Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                     ORCHESTRATION LAYER                          │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐           │
│  │  Enrichment  │  │  Progress    │  │    Error     │           │
│  │  Scheduler   │  │  Tracker     │  │   Handler    │           │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘           │
│         │                 │                 │                    │
├─────────┴─────────────────┴─────────────────┴────────────────────┤
│                    ENRICHMENT PROCESSORS                          │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐         │
│  │Handels-  │  │Bundes-   │  │LinkedIn  │  │ Website  │         │
│  │register  │  │anzeiger  │  │ Scraper  │  │ Revisit  │         │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘  └────┬─────┘         │
│       │             │             │             │                │
├───────┴─────────────┴─────────────┴─────────────┴────────────────┤
│                      DATA INTEGRATION                             │
│  ┌─────────────────────────────────────────────────────────┐     │
│  │              Enrichment Aggregator                       │     │
│  │   (Merge, validate, handle gaps, score updates)         │     │
│  └──────────────────────────┬──────────────────────────────┘     │
│                             │                                    │
├─────────────────────────────┴──────────────────────────────────┤
│                         DATA LAYER                              │
│  ┌──────────────┐  ┌─────────────┐  ┌─────────────┐            │
│  │acquisition_  │  │ enrichment/ │  │   outputs/  │            │
│  │targets.csv   │  │ [company]/  │  │outreach.csv │            │
│  │(master list) │  │(per-company)│  │(prioritized)│            │
│  └──────────────┘  └─────────────┘  └─────────────┘            │
└────────────────────────────────────────────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility | Typical Implementation |
|-----------|----------------|------------------------|
| Enrichment Scheduler | Orchestrate enrichment sequence, rate limiting, retry logic | Script with queue/batch processing |
| Progress Tracker | Track which companies enriched, which sources succeeded/failed | JSON state file or SQLite |
| Error Handler | Log failures, classify errors (transient vs permanent), retry strategy | Error log + retry queue |
| Handelsregister Processor | Fetch company registration data, confirm existence, extract legal info | Web scraper or API client |
| Bundesanzeiger Processor | Fetch financial filings, extract revenue/balance sheet when available | PDF parser + data extractor |
| LinkedIn Scraper | Find company page, extract employee count, find founder profiles | Rate-limited scraper with session management |
| Website Revisit | Re-scrape for succession signals (founder age, retirement mentions) | Targeted scraper with pattern matching |
| Enrichment Aggregator | Merge data from all sources, validate consistency, handle conflicts | Data transformation pipeline |

## Recommended Project Structure

```
antragplus/
├── data/
│   ├── acquisition_targets.csv          # Master list (source of truth for 78 firms)
│   ├── acquisition_targets_enriched.csv # Extended version with new columns
│   └── enrichment/                      # Per-company detailed profiles
│       ├── [company-slug]/              # One folder per company
│       │   ├── profile.json             # Structured enrichment data
│       │   ├── handelsregister.json     # Raw Handelsregister response
│       │   ├── bundesanzeiger.json      # Raw financial filing data
│       │   ├── linkedin.json            # LinkedIn extraction
│       │   ├── website.json             # Website revisit findings
│       │   └── notes.md                 # Human observations, edge cases
│       └── _index.json                  # Company slug → name mapping
├── scripts/
│   ├── enrichment/
│   │   ├── orchestrator.js              # Main enrichment pipeline
│   │   ├── processors/
│   │   │   ├── handelsregister.js       # Handelsregister scraper
│   │   │   ├── bundesanzeiger.js        # Bundesanzeiger extractor
│   │   │   ├── linkedin.js              # LinkedIn enrichment
│   │   │   └── website.js               # Website revisit logic
│   │   ├── aggregator.js                # Merge enrichment data into master CSV
│   │   └── utils/
│   │       ├── rate-limiter.js          # Rate limiting for scraping
│   │       ├── retry.js                 # Retry logic with backoff
│   │       └── validators.js            # Data validation helpers
│   └── generate_outreach_list.js        # Create prioritized outreach CSV
├── outputs/
│   ├── outreach_list_v1.1.csv           # Outreach-ready target list
│   ├── outreach_list_v1.1.html          # HTML version with enrichment highlights
│   └── enrichment_summary.md            # Overview of enrichment coverage
└── .planning/
    └── research/
        └── ARCHITECTURE.md              # This file
```

### Structure Rationale

- **data/enrichment/[company-slug]/:** Individual folders isolate company data, prevent CSV bloat, allow incremental enrichment, preserve raw source data for validation
- **profile.json per company:** Structured JSON for complex nested data (financials, team members, succession signals) that don't fit cleanly in CSV columns
- **acquisition_targets_enriched.csv:** Keep CSV as master index with high-level metrics; reference enrichment/ for details
- **scripts/enrichment/processors/:** One module per data source enables independent development, testing, and failure isolation
- **outputs/outreach_list_v1.1.csv:** Separate outreach artifact from master data prevents accidental edits to source of truth

## Architectural Patterns

### Pattern 1: Sequential Enrichment with Early Exit

**What:** Process companies in dependency order (Handelsregister → Bundesanzeiger → LinkedIn → Website), exit early if critical data unavailable

**When to use:** When data sources have dependencies (need company registration number from Handelsregister before querying Bundesanzeiger)

**Trade-offs:**
- **Pros:** Efficient (don't waste API calls on non-existent companies), clear failure points
- **Cons:** Slower than parallel (can't fetch all sources simultaneously)

**Example:**
```javascript
async function enrichCompany(companyName, website) {
  const profile = { name: companyName, website, sources: {} };

  // Step 1: Confirm existence via Handelsregister
  const hrData = await fetchHandelsregister(companyName);
  if (!hrData.found) {
    profile.status = 'not_found_in_register';
    profile.confidence = 'low';
    return profile; // Early exit
  }
  profile.sources.handelsregister = hrData;
  profile.registrationNumber = hrData.registerNumber;

  // Step 2: Financial data (requires registration number)
  const baData = await fetchBundesanzeiger(hrData.registerNumber);
  profile.sources.bundesanzeiger = baData;

  // Step 3: LinkedIn (independent, can run in parallel with website)
  const [linkedinData, websiteData] = await Promise.all([
    fetchLinkedIn(companyName, website),
    revisitWebsite(website)
  ]);

  profile.sources.linkedin = linkedinData;
  profile.sources.website = websiteData;

  return profile;
}
```

### Pattern 2: Hybrid Data Storage (CSV Index + JSON Details)

**What:** Maintain CSV as master index with summary metrics, store detailed enrichment in per-company JSON files

**When to use:** When enrichment data is complex (nested objects, arrays) but you need CSV compatibility for Excel/tools

**Trade-offs:**
- **Pros:** CSV remains human-readable, Excel-compatible; JSON handles complex nested data; easy to extend schema without breaking CSV
- **Cons:** Two sources of truth (mitigate: CSV is index, JSON is detail); requires aggregation step

**Example:**
```javascript
// acquisition_targets_enriched.csv (summary view)
// name;website;city;score;hr_status;ba_revenue_2024;linkedin_employees;succession_score;profile_path
// InnoWert GmbH;https://innowert.de;München;5;confirmed;€2.3M;12;high;data/enrichment/innowert-gmbh/

// data/enrichment/innowert-gmbh/profile.json (detailed view)
{
  "name": "InnoWert GmbH",
  "enriched_at": "2026-02-20T14:30:00Z",
  "sources": {
    "handelsregister": {
      "registration_number": "HRB 234567",
      "court": "Amtsgericht München",
      "legal_form": "GmbH",
      "founding_date": "2015-03-12",
      "managing_directors": [
        { "name": "Dr. Hans Müller", "appointed": "2015-03-12" }
      ]
    },
    "bundesanzeiger": {
      "filings": [
        {
          "year": 2024,
          "revenue": 2300000,
          "profit": 180000,
          "filing_date": "2025-11-15"
        }
      ]
    },
    "linkedin": {
      "company_url": "https://linkedin.com/company/innowert",
      "employee_count": 12,
      "founders": [
        {
          "name": "Hans Müller",
          "profile_url": "https://linkedin.com/in/hans-mueller-innowert",
          "estimated_age": 58
        }
      ]
    },
    "website": {
      "succession_signals": {
        "found": true,
        "signals": [
          "Founder mentioned 'next generation' in 2025 blog post",
          "Team page shows new Managing Director hired 2024"
        ]
      }
    }
  },
  "derived_metrics": {
    "succession_score": "high",
    "data_completeness": 0.95
  }
}
```

### Pattern 3: Graceful Degradation for Missing Data

**What:** Classify missing data by reason (not found, access denied, temporarily unavailable), continue enrichment pipeline, flag gaps in output

**When to use:** When data sources are unreliable (Bundesanzeiger filings often delayed 12-18 months) or rate-limited

**Trade-offs:**
- **Pros:** Partial enrichment better than no enrichment; clear visibility into data quality
- **Cons:** Requires careful handling of missing data in scoring/analysis

**Example:**
```javascript
const DATA_AVAILABILITY = {
  FOUND: 'found',
  NOT_FOUND: 'not_found',           // Company doesn't exist in source
  NOT_PUBLISHED: 'not_published',   // Exempt from filing requirement
  ACCESS_DENIED: 'access_denied',   // Rate limited or paywall
  ERROR: 'error'                    // Transient error, retry later
};

async function fetchBundesanzeiger(registrationNumber) {
  try {
    const filings = await scrapeFinancials(registrationNumber);
    if (filings.length === 0) {
      return {
        status: DATA_AVAILABILITY.NOT_PUBLISHED,
        note: 'Micro-company may be exempt from Bundesanzeiger filing'
      };
    }
    return { status: DATA_AVAILABILITY.FOUND, filings };
  } catch (err) {
    if (err.code === 'RATE_LIMIT') {
      return { status: DATA_AVAILABILITY.ACCESS_DENIED, retry_after: err.retryAfter };
    }
    return { status: DATA_AVAILABILITY.ERROR, error: err.message };
  }
}

// In aggregation step, handle missing data gracefully
function calculateSuccessionScore(profile) {
  if (profile.sources.linkedin?.status !== DATA_AVAILABILITY.FOUND) {
    return { score: null, confidence: 'low', reason: 'LinkedIn data unavailable' };
  }
  // ... calculate score with available data
}
```

## Data Flow

### Enrichment Pipeline Flow

```
1. Load acquisition_targets.csv (78 companies)
    ↓
2. For each company (sequential with rate limiting):
    ↓
    a. Handelsregister lookup (confirm existence, get registration number)
       ├─ NOT FOUND → Mark status, skip remaining sources
       └─ FOUND → Continue
    ↓
    b. Bundesanzeiger lookup (get financials)
       ├─ Use registration number from step 2a
       └─ Handle NOT_PUBLISHED gracefully
    ↓
    c. LinkedIn enrichment (parallel with step 2d)
       ├─ Search company page by name + website
       ├─ Extract employee count
       └─ Find founder LinkedIn profiles
    ↓
    d. Website revisit (parallel with step 2c)
       ├─ Scrape for succession signals
       └─ Extract founder age indicators
    ↓
    e. Save to data/enrichment/[company-slug]/
       ├─ profile.json (aggregated structured data)
       └─ [source].json (raw responses)
    ↓
3. Aggregation step:
    ↓
    a. Read all profile.json files
    ↓
    b. Calculate derived metrics (succession_score, data_completeness)
    ↓
    c. Extend acquisition_targets.csv with new columns
       → Save as acquisition_targets_enriched.csv
    ↓
4. Generate outreach list:
    ↓
    a. Filter: score >= 3, handelsregister confirmed, succession_score high/medium
    ↓
    b. Sort: succession_score DESC, score DESC, revenue DESC
    ↓
    c. Output: outreach_list_v1.1.csv (name, website, contact hints, talking points)
```

### Data Merge Strategy

```
Master CSV (source of truth for 78 companies)
    ↓
Enrichment Pipeline (adds new data)
    ↓
Profile JSONs (detailed per-company data)
    ↓
Aggregator (calculates summaries)
    ↓
Extended CSV (master + enrichment columns)
    ↓
Outreach List (filtered, sorted, contact-ready)
```

### Key Data Flows

1. **New firm discovery integration:** When new firms found during enrichment (e.g., via LinkedIn "Similar Companies"), add to acquisition_targets.csv with `source: "discovery_v1.1"`, assign preliminary score based on similarity to existing scored firms, run through enrichment pipeline
2. **Score updates:** If enrichment reveals data contradicting original score (e.g., scored 5 but Handelsregister shows 50+ employees), flag for manual review in enrichment_summary.md, don't auto-update scores (preserve human judgment)
3. **Gap handling:** Track missing data in profile.json → `data_gaps` field, summarize in enrichment_summary.md, prioritize manual research for score=5 companies with gaps

## Scaling Considerations

| Scale | Architecture Adjustments |
|-------|--------------------------|
| 78 companies | Sequential processing fine, single script, rate limit to 1 req/sec per source, JSON files sufficient |
| 200-500 companies | Batch processing with queue, SQLite for state management, parallel workers (3-5) with distributed rate limiting |
| 1000+ companies | Need database (PostgreSQL), job queue (BullMQ/Redis), separate workers per source type, monitoring/observability |

### Scaling Priorities

1. **First bottleneck:** Rate limits from Handelsregister/Bundesanzeiger/LinkedIn — **Fix:** Implement exponential backoff, distribute across IP addresses if allowed, consider paid APIs
2. **Second bottleneck:** Processing time (78 companies × 4 sources × 30 sec/source = ~2.5 hours) — **Fix:** Parallelize independent sources (LinkedIn + Website can run concurrently), cache Handelsregister lookups, resume on failure

**For this project (78 companies):** Sequential processing with rate limiting is sufficient. Don't over-engineer.

## Anti-Patterns

### Anti-Pattern 1: Storing Everything in CSV

**What people do:** Add 20+ columns to CSV for all enrichment data (Handelsregister fields, multiple years of financials, LinkedIn URLs, succession signals)

**Why it's wrong:**
- CSV becomes unwieldy (100+ columns)
- Hard to version control (merge conflicts on every enrichment)
- Loses data structure (can't represent arrays or nested objects)
- Excel chokes on complex data

**Do this instead:**
- CSV for summary metrics only (12-15 columns: name, website, city, score, hr_status, ba_latest_revenue, linkedin_employees, succession_score, profile_path)
- JSON files for detailed structured data
- Keep CSV human-readable and Excel-compatible

### Anti-Pattern 2: Synchronous Enrichment Without Resume

**What people do:** Run enrichment script from start to finish, if it crashes halfway through (rate limit, network error), start over from company 1

**Why it's wrong:**
- Wastes API quota on already-enriched companies
- Increases chance of rate limiting
- Frustrating when enriching 78 companies takes hours

**Do this instead:**
- Check if `data/enrichment/[company-slug]/profile.json` exists before enriching
- Allow `--resume` flag to skip already-enriched companies
- Track progress in `data/enrichment/_state.json`:
  ```json
  {
    "last_enriched": "innowert-gmbh",
    "completed": 45,
    "failed": 3,
    "skipped": 2
  }
  ```

### Anti-Pattern 3: Treating Missing Data as Zero/False

**What people do:** When Bundesanzeiger returns no filings, set revenue = 0; when LinkedIn not found, set employee_count = 0

**Why it's wrong:**
- Missing data ≠ zero (company might have €1M revenue but not file publicly)
- Distorts analysis (0 employees makes company look dead when it's just not on LinkedIn)
- Loses information about data quality

**Do this instead:**
- Use `null` or explicit status flags (`"not_published"`, `"not_found"`, `"access_denied"`)
- Track data completeness score per company
- In outreach list, filter on data availability, not assumed zeros

### Anti-Pattern 4: Hard-Coding Source URLs/Selectors

**What people do:**
```javascript
const url = `https://handelsregister.de/search?name=${company}`;
const selector = 'div.result-item > span.register-number';
```

**Why it's wrong:**
- Websites change structure frequently
- Breaks entire pipeline when one source changes
- Hard to test without hitting live sites

**Do this instead:**
- Config file for selectors/URLs:
  ```javascript
  // config/sources.json
  {
    "handelsregister": {
      "base_url": "https://handelsregister.de",
      "selectors": {
        "registration_number": "div.result-item > span.register-number",
        "legal_form": "div.legal-form"
      }
    }
  }
  ```
- Version config with pipeline (if selector changes, update config)
- Mock responses for testing

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Handelsregister | Web scraping (no official API) | Rate limit: ~1 req/sec, CAPTCHA possible after 50-100 requests, consider using official Unternehmensregister.de |
| Bundesanzeiger | Web scraping or PDF download | Financial data in PDF format, OCR may be needed for older filings, exempt companies won't appear |
| LinkedIn | Unofficial scraping (no public API for company pages) | Aggressive rate limiting, requires session cookies, consider proxies, employee counts often inaccurate |
| Company websites | Direct HTTP requests | Vary wildly in structure, focus on about/team pages for succession signals, respect robots.txt |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| CSV ↔ Enrichment JSONs | CSV references JSON via `profile_path` column | CSV is index, JSON is detail store; aggregator syncs summary metrics back to CSV |
| Enrichment processors ↔ Orchestrator | Return standardized response object: `{ status, data, errors }` | Allows orchestrator to handle errors uniformly, retry transient failures |
| Enrichment data ↔ Outreach list | Outreach generator reads enriched CSV + JSONs | Filters on data completeness, succession score, produces contact-ready output with talking points |

## Recommended Sequence for 78 Companies

Based on dependencies and efficiency:

### Phase 1: Foundational Data (Week 1)
**Order:** Handelsregister first (confirms existence, provides registration number)

- **Why first:** Eliminates non-existent/misidentified companies early, provides registration number needed for Bundesanzeiger
- **Expected coverage:** 90-95% (some companies may use different legal names)
- **Output:** `hr_status` column (confirmed/not_found/uncertain), `registration_number` column

### Phase 2: Financial Enrichment (Week 1-2)
**Order:** Bundesanzeiger second (depends on registration number from Phase 1)

- **Why second:** Requires registration number from Handelsregister, helps validate company size claims
- **Expected coverage:** 40-60% (many micro-companies exempt, filings delayed)
- **Output:** `ba_latest_revenue`, `ba_latest_profit`, `ba_filing_year` columns

### Phase 3: People Data (Week 2)
**Order:** LinkedIn third (independent, can run in parallel with website revisit)

- **Why third:** Independent of registry data, helps validate team size, find decision-makers
- **Expected coverage:** 60-70% (not all firms have LinkedIn presence)
- **Output:** `linkedin_url`, `linkedin_employees`, `founder_linkedin_url` columns

### Phase 4: Succession Signals (Week 2)
**Order:** Website revisit fourth (independent, can run in parallel with LinkedIn)

- **Why fourth:** Builds on existing website data from v1.0, focused scraping for specific signals
- **Expected coverage:** 80-90% (most firms have websites, but not all mention succession)
- **Output:** `succession_score` (high/medium/low/unknown), `succession_signals` (text summary)

### Parallel Processing Opportunity
Phases 3 and 4 can run in parallel since they're independent. Sequential within each phase, parallel between phases 3-4.

## Data Structures Specification

### Extended CSV Schema (acquisition_targets_enriched.csv)

```
Existing columns (from v1.0):
- name (text)
- website (URL)
- city (text)
- state (text)
- legal_form (text)
- team_size_estimate (integer)
- specialization (text)
- score (1-5)
- source (text)
- notes (text)

New enrichment columns (v1.1):
- enriched_at (ISO 8601 date)
- enrichment_completeness (0.0-1.0)
- profile_path (relative path to JSON)

Handelsregister columns:
- hr_status (confirmed|not_found|uncertain|error)
- hr_registration_number (text, e.g., "HRB 234567")
- hr_court (text, e.g., "Amtsgericht München")
- hr_founding_date (YYYY-MM-DD)
- hr_managing_directors (semicolon-separated names)

Bundesanzeiger columns:
- ba_status (found|not_published|access_denied|error)
- ba_latest_year (integer, e.g., 2024)
- ba_latest_revenue_eur (integer, null if unavailable)
- ba_latest_profit_eur (integer, null if unavailable)
- ba_employee_count (integer from filing, often more accurate than estimate)

LinkedIn columns:
- li_status (found|not_found|access_denied|error)
- li_company_url (URL)
- li_employee_count (integer, note: often overstated)
- li_founder_profile_url (URL, primary founder only)
- li_founder_estimated_age (integer, null if unavailable)

Website columns:
- ws_revisited_at (ISO 8601 date)
- ws_succession_signals_found (boolean)
- ws_succession_score (high|medium|low|unknown)

Derived columns:
- fit_score_updated (1-5, potentially revised based on enrichment)
- outreach_priority (1-100, composite score for outreach ordering)
- data_quality (high|medium|low)
```

### Per-Company Profile JSON Schema

```json
{
  "$schema": "company-enrichment-profile-v1.1",
  "company_name": "string",
  "slug": "string (URL-safe identifier)",
  "original_score": 1-5,
  "enriched_at": "ISO 8601 timestamp",
  "enrichment_version": "1.1",

  "sources": {
    "handelsregister": {
      "status": "found|not_found|error",
      "queried_at": "ISO 8601 timestamp",
      "data": {
        "registration_number": "string",
        "court": "string",
        "legal_form": "string",
        "founding_date": "YYYY-MM-DD",
        "managing_directors": [
          {
            "name": "string",
            "appointed_date": "YYYY-MM-DD",
            "current": boolean
          }
        ],
        "registered_address": "string",
        "share_capital_eur": integer
      },
      "raw_response_path": "handelsregister.json"
    },

    "bundesanzeiger": {
      "status": "found|not_published|access_denied|error",
      "queried_at": "ISO 8601 timestamp",
      "filings": [
        {
          "year": integer,
          "filing_date": "YYYY-MM-DD",
          "revenue_eur": integer,
          "profit_eur": integer,
          "balance_sheet_total_eur": integer,
          "employee_count": integer,
          "notes": "string (e.g., 'micro-company exemption')"
        }
      ],
      "raw_response_path": "bundesanzeiger.json"
    },

    "linkedin": {
      "status": "found|not_found|access_denied|error",
      "queried_at": "ISO 8601 timestamp",
      "data": {
        "company_url": "URL",
        "employee_count": integer,
        "employee_count_note": "string (e.g., 'includes alumni')",
        "founded_year": integer,
        "specialties": ["string"],
        "founders": [
          {
            "name": "string",
            "profile_url": "URL",
            "current_title": "string",
            "estimated_age": integer,
            "profile_data": {
              "headline": "string",
              "location": "string",
              "experience_years": integer
            }
          }
        ]
      },
      "raw_response_path": "linkedin.json"
    },

    "website": {
      "status": "found|not_found|error",
      "revisited_at": "ISO 8601 timestamp",
      "data": {
        "succession_signals": {
          "found": boolean,
          "signals": [
            {
              "type": "retirement_mention|next_generation|new_leadership|age_indicator",
              "text": "string (excerpt from page)",
              "url": "URL of page where found",
              "confidence": "high|medium|low"
            }
          ]
        },
        "team_updates": {
          "new_hires_mentioned": boolean,
          "leadership_changes": ["string"]
        }
      },
      "raw_response_path": "website.json"
    }
  },

  "derived_metrics": {
    "data_completeness": 0.0-1.0,
    "succession_score": "high|medium|low|unknown",
    "succession_rationale": "string (why this score)",
    "size_validation": {
      "sources_agree": boolean,
      "estimated_size": "string (1-5|6-15|16-30|30+)",
      "confidence": "high|medium|low"
    },
    "fit_score_updated": 1-5,
    "fit_score_change_reason": "string (if changed from original)"
  },

  "data_gaps": [
    {
      "source": "string",
      "field": "string",
      "reason": "not_published|not_found|access_denied|error"
    }
  ],

  "manual_notes": "string (human observations, edge cases)"
}
```

## Handling Sparse/Unavailable Data

### Classification System

| Scenario | Status Code | Action | Impact on Outreach Priority |
|----------|-------------|--------|------------------------------|
| Company not in Handelsregister | `hr_status: not_found` | Flag for manual verification (wrong name?), if confirmed missing, deprioritize | Score × 0.5 |
| Bundesanzeiger exempt | `ba_status: not_published` | Expected for small firms, no penalty | No impact |
| LinkedIn not found | `li_status: not_found` | Common for small B2B firms, no penalty | No impact if score ≥4 |
| Website down/inaccessible | `ws_status: error` | Retry once, then flag for manual check | Score × 0.8 |
| Rate limited | `status: access_denied` | Retry with exponential backoff, may need to slow down | Queue for retry |

### Data Completeness Thresholds

```javascript
function calculateDataCompleteness(profile) {
  const weights = {
    handelsregister: 0.4,  // Most critical (confirms existence)
    bundesanzeiger: 0.2,   // Nice to have (many exemptions)
    linkedin: 0.2,         // Helpful but not critical
    website: 0.2           // Succession signals valuable
  };

  let score = 0;
  if (profile.sources.handelsregister.status === 'found') score += weights.handelsregister;
  if (profile.sources.bundesanzeiger.status === 'found') score += weights.bundesanzeiger;
  if (profile.sources.linkedin.status === 'found') score += weights.linkedin;
  if (profile.sources.website.data.succession_signals.found) score += weights.website;

  return score; // 0.0 to 1.0
}
```

### Minimum Viable Enrichment

For a company to be **outreach-ready**:
- **MUST have:** `hr_status: confirmed` (Handelsregister confirms existence)
- **SHOULD have (2 of 3):**
  - Financial data from Bundesanzeiger OR team size validation
  - LinkedIn company page OR founder profile
  - Website succession signals OR managing director info from Handelsregister

Companies below minimum viable enrichment → flag for manual research if score ≥4, otherwise defer to later outreach wave

## Outreach-Ready Deliverable Structure

### Primary Output: outreach_list_v1.1.csv

**Purpose:** Prioritized list of companies ready for outreach, sorted by opportunity score

**Columns:**
```
- rank (1-N, based on outreach_priority)
- company_name
- website
- city
- score (original 1-5 fit score)
- outreach_priority (1-100 composite score)
- contact_hint (managing director name from Handelsregister)
- linkedin_founder_url (if found)
- succession_score (high|medium|low)
- key_talking_points (semicolon-separated)
- data_quality (high|medium|low)
- profile_path (link to detailed JSON)
```

**Generation Logic:**
```javascript
// Filters
- hr_status === 'confirmed'
- score >= 3
- data_completeness >= 0.4

// Sorting
ORDER BY
  succession_score DESC (high > medium > low),
  score DESC (5 > 4 > 3),
  ba_latest_revenue_eur DESC (larger = more established),
  data_quality DESC

// Talking points generation
if (succession_score === 'high') → "Potential succession opportunity identified"
if (ba_latest_revenue_eur > 1000000) → "Established firm with €{revenue}M revenue"
if (li_employee_count > 10) → "Team of {count} professionals"
if (specialization matches Antrag+ focus) → "Specializes in {specialization}"
```

### Secondary Output: enrichment_summary.md

**Purpose:** Overview of enrichment process, data quality, gaps, and recommendations

**Sections:**
1. **Enrichment Coverage**
   - Total companies enriched: 78
   - Data completeness by source (% found/not found/error)
   - Average data completeness score

2. **Key Findings**
   - High succession score companies (count)
   - Financial data insights (revenue distribution)
   - Size validation (how many companies' size estimates changed)

3. **Data Gaps**
   - Companies with low data completeness (list)
   - Common gaps (e.g., "45% of firms have no Bundesanzeiger filings")
   - Recommended manual research (score 5 companies with gaps)

4. **New Firm Discoveries**
   - If any new firms found during enrichment
   - Preliminary assessment
   - Integration status

5. **Score Updates**
   - Companies whose scores should be reconsidered based on enrichment
   - Rationale for each

### Tertiary Output: outreach_list_v1.1.html

**Purpose:** HTML version with richer formatting, filterable/sortable table, clickable links

**Features:**
- Filterable by state, score, succession_score
- Sortable by any column
- Clickable links to website, LinkedIn, profile JSON
- Color-coded succession scores (green/yellow/gray)
- Expandable "talking points" with full detail

## New Firm Discovery Integration

### Discovery Trigger Points

| Source | Discovery Opportunity | Action |
|--------|----------------------|--------|
| LinkedIn | "Similar companies" or "People also viewed" | Extract company name + URL, preliminary score based on similarity to parent |
| Handelsregister | Other firms at same address (shared office) | Extract if legal form = GmbH, team size indicators |
| Bundesanzeiger | Subsidiary mentions in filings | Extract parent/subsidiary relationships |
| Website | Partner/network page mentions | Extract if Foerdermittelberatung keywords present |

### Integration Workflow

```
1. Discovery during enrichment of Company X
   ↓
2. Extract: company_name, website, source, discovered_via
   ↓
3. Check if already in acquisition_targets.csv
   ├─ YES → Skip
   └─ NO → Continue
   ↓
4. Preliminary scoring:
   - If discovered via LinkedIn "Similar to score-5 company" → assign score 4
   - If discovered via Handelsregister same address → assign score 3
   - If discovered via website partner page → assign score 3
   ↓
5. Add row to acquisition_targets.csv:
   - source: "discovery_v1.1_via_{source}"
   - notes: "Discovered during enrichment of {Company X}"
   - score: preliminary score
   ↓
6. Run through enrichment pipeline
   ↓
7. Flag in enrichment_summary.md → "New Discoveries" section
   ↓
8. Manual review of preliminary scores (may adjust based on enrichment data)
```

### Discovery Tracking

Add to profile.json:
```json
{
  "discovery": {
    "discovered_during_enrichment": boolean,
    "discovered_via": "linkedin|handelsregister|bundesanzeiger|website",
    "parent_company": "string (company being enriched when discovery happened)",
    "preliminary_score": 1-5,
    "preliminary_score_rationale": "string"
  }
}
```

## Sources

*Web search tools were unavailable during this research. Recommendations are based on:*

- **Data pipeline patterns:** ETL/ELT architectures, incremental processing, idempotent operations (training data, MEDIUM confidence)
- **Web scraping architecture:** Rate limiting, retry logic, graceful degradation (training data, MEDIUM confidence)
- **CRM enrichment systems:** Multi-source data merge, conflict resolution, data quality scoring (training data, MEDIUM confidence)
- **German company data sources:** Handelsregister, Bundesanzeiger, filing requirements for GmbH (training data + domain knowledge, MEDIUM confidence)
- **M&A research workflows:** Target enrichment, outreach prioritization, data validation (domain expertise, MEDIUM confidence)

**Validation needed:**
- Current Handelsregister/Bundesanzeiger access methods and rate limits (2026)
- LinkedIn scraping feasibility and compliance (policies change frequently)
- Optimal data structure for German company research (check current practitioner recommendations)

---
*Architecture research for: M&A Target Enrichment Pipeline*
*Researched: 2026-02-20*
*Confidence: MEDIUM (web search unavailable, based on domain patterns and training data)*
