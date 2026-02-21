---
phase: 06-registry-foundation
verified: 2026-02-21T10:00:00Z
status: gaps_found
score: 6/8 must-haves verified
re_verification: false
gaps:
  - truth: "Each firm has current Geschaeftsfuehrung names identified from official registry"
    status: failed
    reason: "hr_managing_directors is empty for ALL 55 found companies. The SI XML detail parsing did not extract managing director names. hr_managing_directors is [] in every handelsregister.json and every CSV cell is blank."
    artifacts:
      - path: "data/acquisition_targets.csv"
        issue: "hr_managing_directors column: 0/79 rows have values"
      - path: "data/enrichment/*/handelsregister.json"
        issue: "hr_managing_directors: [] in all 79 JSON profiles, including all 55 found companies"
    missing:
      - "SI XML or HTML detail page parsing must successfully extract Vertretung/Geschaeftsfuehrung section names"
      - "Re-run detail fetch for found companies to populate managing directors"

  - truth: "Each firm has HRB registration number, court, and founding date extracted from Handelsregister"
    status: partial
    reason: "HRB number and court ARE extracted for 55/79 firms (70%). Founding date (hr_founding_date) is null for ALL 55 found companies. The detail parsing code exists in handelsregister.ts but did not extract any founding dates during the actual run."
    artifacts:
      - path: "data/acquisition_targets.csv"
        issue: "hr_founding_date column: 0/79 rows have values (all blank)"
      - path: "data/enrichment/*/handelsregister.json"
        issue: "hr_founding_date: null for all 79 JSON profiles"
    missing:
      - "SI XML founding date extraction (Gruendungsdatum) needs to work correctly"
      - "Re-run detail fetch for found companies to populate hr_founding_date"

human_verification:
  - test: "Spot-check a found company detail page on handelsregister.de manually"
    expected: "Confirm whether SI XML is actually available for a found company and whether it contains founding date and managing director data"
    why_human: "Cannot determine programmatically whether SI XML was unavailable or whether parsing logic has a bug without re-running against the live portal"
---

# Phase 6: Registry Foundation Verification Report

**Phase Goal:** All 78 firms have validated Handelsregister data for existence confirmation and baseline company facts
**Verified:** 2026-02-21
**Status:** gaps_found
**Re-verification:** No — initial verification

**Note on firm count:** The pipeline processed 79 firms (the source CSV had 79 data rows, not 78 as documented in the phase goal). This is accounted for throughout this report.

## Goal Achievement

### Observable Truths

| #  | Truth                                                                                               | Status      | Evidence                                                                           |
|----|-----------------------------------------------------------------------------------------------------|-------------|------------------------------------------------------------------------------------|
| 1  | Each firm has HRB registration number and court extracted from Handelsregister                      | PARTIAL     | 55/79 found (70%); hr_number and hr_court populated for all found companies        |
| 2  | Each firm has founding date extracted from Handelsregister                                          | FAILED      | hr_founding_date is null for 100% of companies (0/79 in CSV, 0/79 in JSON)        |
| 3  | Each firm has current Geschaeftsfuehrung names identified from official registry                    | FAILED      | hr_managing_directors is empty for 100% of companies (0/79 in CSV, 0/79 in JSON)  |
| 4  | CSV has new columns: hr_status, hr_number, hr_court, hr_founding_date, hr_managing_directors        | VERIFIED    | Header confirmed: all 5 columns present (19 total columns = 14 original + 5 new)  |
| 5  | Per-company JSON files created in data/enrichment/[company-slug]/                                   | VERIFIED    | 79/79 company directories exist; all have handelsregister.json                     |
| 6  | All firms have a non-empty hr_status value                                                          | VERIFIED    | 79/79 CSV rows have hr_status; distribution: found=55, not_found=22, not_registered=2 |
| 7  | Pipeline is idempotent with resume support                                                          | VERIFIED    | _state.json exists; remaining=0; idempotency check confirmed in processor code    |
| 8  | User has verified and approved the extraction results (checkpoint gate)                             | VERIFIED    | User approved 2026-02-21 per 06-03-SUMMARY.md checkpoint outcome                  |

**Score:** 6/8 truths verified (partial score for truth 1: hr_number/court work, founding date does not)

### Required Artifacts

| Artifact                                            | Provides                                        | Status     | Details                                                    |
|-----------------------------------------------------|-------------------------------------------------|------------|------------------------------------------------------------|
| `package.json`                                      | Node.js ESM project with all dependencies       | VERIFIED   | Exists; includes puppeteer, csv-parser, bottleneck, etc.   |
| `tsconfig.json`                                     | TypeScript ES2022/NodeNext config               | VERIFIED   | Exists with correct settings                               |
| `data/acquisition_targets.csv`                      | Enriched CSV with 5 HR columns                  | PARTIAL    | 80 lines (header+79), 5 HR columns present; founding_date and managing_directors empty |
| `scripts/enrichment/utils/types.ts`                 | Shared TypeScript types + Zod schemas           | VERIFIED   | Exports Company, HandelsregisterData, CompanyProfile + schemas |
| `scripts/enrichment/utils/csv-io.ts`                | CSV reader/writer with semicolon delimiter      | VERIFIED   | Exports readTargetsCsv, writeEnrichedCsv; separator=';' confirmed |
| `scripts/enrichment/utils/slugify.ts`               | German company name to slug                     | VERIFIED   | Exports companySlug with umlaut normalization              |
| `scripts/enrichment/utils/rate-limiter.ts`          | Bottleneck at 60 req/hr                         | VERIFIED   | minTime=61000ms, reservoir=60, maxConcurrent=1             |
| `scripts/enrichment/utils/logger.ts`                | Winston dual-transport logger                   | VERIFIED   | Exports logger; writes console + enrichment.log            |
| `scripts/enrichment/utils/name-matcher.ts`          | German name normalization and fuzzy matching    | VERIFIED   | 249 lines; exports normalizeCompanyName, matchCompanyInResults, LEGAL_FORM_PATTERNS |
| `scripts/enrichment/processors/handelsregister.ts`  | Handelsregister portal scraper                  | VERIFIED   | 1309 lines; exports HandelsregisterProcessor class + named functions |
| `scripts/enrichment/phase6-registry.ts`             | Phase 6 pipeline orchestrator                   | VERIFIED   | 402 lines; exports runPhase6(); wired to processor and csv-io |
| `data/enrichment/_index.json`                       | Slug-to-name mapping for all 79 firms           | VERIFIED   | 79 entries confirmed                                        |
| `data/enrichment/_state.json`                       | Pipeline state for resume support               | VERIFIED   | total=79, completed=55, not_found=24, remaining=0          |
| `data/enrichment/phase6-report.txt`                 | Completion report with statistics               | VERIFIED   | Exists; shows 55 found (70%), 22 not_found, 2 not_registered |
| `data/acquisition_targets_v1.0_backup.csv`          | Original CSV backup                             | VERIFIED   | Exists (21258 bytes)                                        |
| `data/enrichment/*/handelsregister.json` (79 files) | Per-company registry data profiles              | PARTIAL    | All 79 exist; hr_founding_date=null and hr_managing_directors=[] for all |

### Key Link Verification

| From                                        | To                                                | Via                                             | Status   | Details                                                                        |
|---------------------------------------------|---------------------------------------------------|-------------------------------------------------|----------|--------------------------------------------------------------------------------|
| `phase6-registry.ts`                        | `processors/handelsregister.ts`                   | HandelsregisterProcessor.processCompany()       | WIRED    | Import at line 20; processor.processCompany() called at line 227               |
| `phase6-registry.ts`                        | `utils/csv-io.ts`                                 | readTargetsCsv + writeEnrichedCsv               | WIRED    | Import at line 19; both functions called at lines 183 and 312                  |
| `phase6-registry.ts`                        | `data/enrichment/`                                | JSON writes + _state.json during processing     | WIRED    | DATA_DIR='data/enrichment' at line 29; used throughout                         |
| `processors/handelsregister.ts`             | `https://www.handelsregister.de`                  | Puppeteer navigates portal                      | WIRED    | PORTAL_WELCOME_URL defined at line 45; limiter.schedule() at lines 250, 652    |
| `processors/handelsregister.ts`             | `utils/rate-limiter.ts`                           | limiter.schedule() for every request            | WIRED    | Import at line 26; limiter.schedule() at lines 250 and 652                     |
| `processors/handelsregister.ts`             | `data/enrichment/[slug]/handelsregister.json`     | writeFile saves parsed HandelsregisterData      | WIRED    | outputFile set at line 1082; file written in processCompany()                   |
| `utils/name-matcher.ts`                     | `processors/handelsregister.ts`                   | matchCompanyInResults picks best search match   | WIRED    | Import at line 29; matchCompanyInResults called at lines 1110, 1116, 1126, 1139 |
| `utils/csv-io.ts`                           | `data/acquisition_targets.csv`                    | csv-parser reads semicolon-delimited CSV        | WIRED    | separator=';' at line 16                                                       |

### Requirements Coverage

| Requirement | Source Plans        | Description                                                                          | Status    | Evidence                                                                                           |
|-------------|---------------------|--------------------------------------------------------------------------------------|-----------|----------------------------------------------------------------------------------------------------|
| REG-01      | 06-01, 06-02, 06-03 | Each firm has Handelsregister data extracted (HRB number, court, founding date, legal status) | PARTIAL   | HRB number + court: 55/79 firms (70%). Founding date: 0/79. Legal status: 79/79. Checkpoint approved. |
| REG-02      | 06-01, 06-02, 06-03 | Each firm has current Geschaeftsfuehrung names identified from registry              | FAILED    | Managing directors extracted: 0/79. Column exists but all values are empty.                         |

**Note:** REQUIREMENTS.md marks both REG-01 and REG-02 as `[x]` complete. REG-02 cannot be confirmed from the actual data — the hr_managing_directors field is empty across all 79 companies. REG-01 is partially satisfied (HRB+court confirmed, founding date unextracted).

### Anti-Patterns Found

| File                                                     | Line | Pattern                           | Severity | Impact                                                              |
|----------------------------------------------------------|------|-----------------------------------|----------|---------------------------------------------------------------------|
| `data/acquisition_targets.csv`                           | all  | hr_founding_date column all empty | Warning  | Success Criterion 1 requires founding date; it is not present       |
| `data/acquisition_targets.csv`                           | all  | hr_managing_directors all empty   | Blocker  | Success Criterion 2 and REG-02 require managing director names; none present |
| `data/enrichment/*/handelsregister.json`                 | all  | hr_managing_directors: [] always  | Blocker  | SI XML or HTML detail parsing did not extract Geschaeftsfuehrung from any of the 55 found companies |

No classic code stubs detected (no placeholder returns, no TODO comments in critical paths). The anti-patterns are data extraction failures, not code structure issues.

### Human Verification Required

#### 1. SI XML Availability Check

**Test:** For one of the 55 found companies (e.g., feder consulting GmbH, HRB 113360, Hamburg), manually visit handelsregister.de, navigate to the company, and check whether the SI (Strukturierter Registerinhalt) XML document is available to download.

**Expected:** If SI XML is available and contains Geschaeftsfuehrung data, the extraction code has a parsing bug. If SI XML is not available (Hamburg restriction), the HTML fallback parsing in `extractDataFromDetailPage()` needs to correctly parse the Vertretung section.

**Why human:** Cannot determine programmatically without live portal access whether SI XML is unavailable (a portal restriction) or whether the parsing code has a logic error. The code path for both SI XML and HTML fallback exists and handles these fields (lines 902-966 for SI, lines 979-1044 for HTML fallback), but produced null for every company.

### Gaps Summary

Two data extraction gaps prevent full goal achievement. Both are user-approved known gaps, but they are documented here because they directly affect two of the four ROADMAP Success Criteria.

**Gap 1 — Founding dates (hr_founding_date):** The Success Criterion "Each firm has HRB registration number, court, and founding date extracted" is partially met. HRB numbers and courts are extracted correctly for 55 firms. Founding dates are null for 100% of companies. The processor code attempts to extract founding dates from both SI XML (lines 902-947) and HTML fallback (lines 1002-1028), but neither path produced data during the actual run. This suggests either: (a) founding date is not present in the portal's standard search result detail view, or (b) the SI XML was not actually retrieved (raw_response_path is null for all profiles, suggesting SI retrieval was not attempted or failed silently).

**Gap 2 — Managing directors (hr_managing_directors):** The Success Criterion "Each firm has current Geschaeftsfuehrung names identified from official registry" and REG-02 are not met. The hr_managing_directors field is an empty array for all 55 found companies and all 22 not_found companies. The Vertretung parsing code (lines 990-1029) targets HTML selectors for Geschaeftsfuehrung sections, but produced no results. This is the most significant gap: REG-02 is marked complete in REQUIREMENTS.md but the actual data does not support this.

**User-approved context:** The user reviewed and approved these results at the 06-03 checkpoint (2026-02-21), accepting the 70% found rate and acknowledging that hr_founding_date and hr_managing_directors are empty. The infrastructure is sound (pipeline ran, 79 JSON profiles created, CSV enriched) and the gap is in detail data extraction depth, not in pipeline architecture.

**What works correctly:**
- 55/79 firms (70%) have hr_status=found with valid HRB number and court
- 22/79 firms are marked not_found (flagged for manual review)
- 2/79 firms correctly identified as not_registered (GbR entities)
- All 79 per-company JSON profiles exist with correct structure
- CSV has all 5 new HR columns with correct semicolon delimiter
- Pipeline is fully idempotent and resume-safe

---

_Verified: 2026-02-21_
_Verifier: Claude (gsd-verifier)_
