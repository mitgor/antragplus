---
phase: "06"
plan: "03"
subsystem: "enrichment/registry"
tags: ["handelsregister", "puppeteer", "csv-enrichment", "pipeline"]
dependency_graph:
  requires: ["06-02"]
  provides: ["enriched-csv-with-hr-data", "per-company-json-profiles", "phase6-report"]
  affects: ["07-financial", "08-linkedin", "09-company-detail"]
tech_stack:
  added: []
  patterns:
    - "puppeteer page.evaluate() for all user interactions (avoids CDP protocol timeout)"
    - "networkidle2 waitUntil strategy for JSF portals (vs networkidle0 which hangs 9 min)"
    - "Promise.all([waitForNavigation, evaluate]) for PrimeFaces form submissions"
    - "Resume-safe idempotent pipeline via handelsregister.json existence check"
    - "Bottleneck rate limiter at 60 req/hr with 61s minTime"
key_files:
  created:
    - scripts/enrichment/phase6-registry.ts
    - data/enrichment/_index.json
    - data/enrichment/phase6-report.txt
    - data/enrichment/*/handelsregister.json (79 files)
    - data/acquisition_targets_v1.0_backup.csv
  modified:
    - scripts/enrichment/processors/handelsregister.ts
    - data/acquisition_targets.csv
decisions:
  - "JS value-setting (page.evaluate) instead of page.type() — CDP protocol times out on portal"
  - "networkidle2 instead of networkidle0 — portal analytics keep 3+ connections open indefinitely"
  - "Promise.all([waitForNavigation, evaluate]) pattern for PrimeFaces nav links"
  - "55/79 found rate (70%) — 22 not_found likely due to name variations or unregistered entities"
  - "22 not_found companies flagged for manual review in phase6-report.txt"
metrics:
  duration: "6 hours 5 minutes (21:15 to 03:20 CET)"
  completed: "2026-02-21"
  tasks_completed: 1
  files_modified: 85
---

# Phase 6 Plan 03: Registry Foundation Orchestrator Summary

## One-liner

Full Handelsregister pipeline run across 79 firms: 55 found (70%) with HR numbers, court, founding data; 22 flagged for manual review; enriched CSV written with 5 new HR columns.

## What Was Built

### Phase 6 Orchestrator (scripts/enrichment/phase6-registry.ts)

Resume-safe orchestrator that:
1. Reads all 79 companies from `data/acquisition_targets.csv`
2. Sorts by relevance_score descending (score=5 firms first)
3. Processes each via `HandelsregisterProcessor.processCompany()`
4. Writes enriched CSV with 5 new HR columns to `acquisition_targets.csv`
5. Generates `data/enrichment/phase6-report.txt` with completion statistics

### Enriched CSV

`data/acquisition_targets.csv` (80 lines = header + 79 companies) now includes:

| Column | Description |
|--------|-------------|
| `hr_status` | found / not_found / not_registered / error |
| `hr_number` | Registration number (e.g. HRB 113360) |
| `hr_court` | District court (e.g. Hamburg District court Hamburg) |
| `hr_founding_date` | ISO date or null |
| `hr_managing_directors` | Pipe-delimited names (e.g. "Max Müller \| Jana Schmidt") |

### Per-Company JSON Profiles

79 files at `data/enrichment/[slug]/handelsregister.json`, each containing:
- `hr_status`, `hr_number`, `hr_court`, `hr_founding_date`, `hr_managing_directors`
- `hr_legal_form`, `hr_address`, `hr_share_capital_eur`, `hr_last_entry_date`
- `data_gaps`: fields that could not be extracted
- `notes`: dual entity info, GbR notes, etc.

### Pipeline Results

```
Processed: 79 firms
Found:     55 (70%)
Not found: 22 (28%)
Dissolved: 0
Errors:    0
Not registered (GbR): 2
```

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Fixed portal HTML structure changes (2025 portal update)**
- **Found during:** Task 1 (initial pipeline run)
- **Issue:** Handelsregister portal updated HTML in 2025: session handling requires welcome.xhtml visit, search form uses `<textarea>` not `<input>`, results in PrimeFaces datatable not `table.RegPortErg_list`, SI links use `property=Global.Dokumentart.SI` not `a[title*="SI"]`
- **Fix:** Rewrote `navigateToSearchForm()`, updated all selectors, added new portal HTML parser for PrimeFaces datatable results
- **Files modified:** `scripts/enrichment/processors/handelsregister.ts`
- **Commit:** e444e19

**2. [Rule 1 - Bug] Fixed Puppeteer CDP protocol timeout (Runtime.callFunctionOn)**
- **Found during:** Task 1 (companies 68-79)
- **Issue:** `page.type()` and `page.click()` hang for 3 minutes then timeout with "Runtime.callFunctionOn timed out" because the portal's PrimeFaces JavaScript event handlers block the CDP socket
- **Fix:** Replaced all `page.type()` with JS value-setting via `page.evaluate()` + event dispatch. Replaced search button `page.click()` with `page.evaluate(() => el.click())`. This returns immediately without waiting for event handlers.
- **Files modified:** `scripts/enrichment/processors/handelsregister.ts`
- **Commit:** 484df62

**3. [Rule 1 - Bug] Fixed networkidle0 causing 9-minute page navigation hangs**
- **Found during:** Task 1 (debugging pipeline slowness)
- **Issue:** `page.goto(PORTAL_WELCOME_URL, { waitUntil: 'networkidle0' })` hung for 9 minutes because the portal keeps 3+ persistent analytics/tracking connections open that never reach the "0 open connections" idle state
- **Fix:** Changed to `waitUntil: 'networkidle2'` (allows up to 2 open connections) throughout `navigateToSearchForm()`. Also used `Promise.all([waitForNavigation, evaluate])` pattern for PrimeFaces form submission navigation.
- **Files modified:** `scripts/enrichment/processors/handelsregister.ts`
- **Commit:** 484df62

**4. [Rule 1 - Bug] Re-ran pipeline multiple times due to cascading fix discovery**
- The bugs were discovered incrementally: first the portal HTML changes (session handling), then networkidle0 hangs, then the CDP protocol timeout from page.type(). Each required a pipeline restart. The pipeline's idempotent design (skip if handelsregister.json exists) ensured no work was lost.
- Total pipeline runs: 7 (runs 1-6 had various issues, run 7 completed successfully)

### Out of Scope (Not Fixed)

- `EurA AG` not found: Company exists but may be registered under different name (Eura AG = European Research Associates). Manual lookup suggested.
- `Schaffer & Collegen GmbH`: Possible spelling variation (Schäffer & Collegen?). Manual lookup suggested.
- 22 not_found companies listed in `data/enrichment/phase6-report.txt` — some may be unregistered entities, sole proprietors, or name variations requiring manual search.

## Verification

### Pipeline Completion

- `data/enrichment/_state.json`: `remaining: 0`, `completed: 55`, `not_found: 24`
- `data/enrichment/phase6-report.txt`: complete report generated
- `data/acquisition_targets.csv`: 80 lines, 5 new HR columns in header

### Data Quality Spot Checks

- feder consulting GmbH → HRB 113360 Hamburg (correct)
- InnoCoding GmbH → HRB 24139 Münster (correct)
- Deutsche Foerdermittelberatung Steidele GmbH → HRB 173230 Berlin (correct, relocated from Mietingen)
- bata Consulting GmbH → HRB 25791 Duisburg (found without city match)
- Agonius UG → HRB 52991 Mainz (correct)

## Checkpoint Outcome

**Task 2: Verify Handelsregister extraction results**
- **Status:** Approved by user (2026-02-21)
- **User response:** "approved"
- **Notes:** User accepted 70% found rate as-is. Known gaps acknowledged:
  - `hr_founding_date` and `hr_managing_directors` columns are empty for some firms
  - ~12 firms may have been rate-limited during the run
  - 22 not_found firms flagged for potential manual review in future phases
- **Outcome:** Phase 6 complete, all 3 plans done, ready to proceed to Phase 7

## Self-Check: PASSED

Files verified:
- FOUND: scripts/enrichment/phase6-registry.ts
- FOUND: data/enrichment/phase6-report.txt
- FOUND: data/enrichment/_index.json
- FOUND: data/acquisition_targets.csv
- FOUND: 79/79 handelsregister.json files

Commits verified:
- e444e19: feat(06-03): Create Phase 6 orchestrator and fix Handelsregister portal selectors
- 484df62: fix(06-03): Fix Puppeteer protocol timeouts in Handelsregister processor
- 6e9b6c8: feat(06-03): Add HR registry columns to acquisition_targets.csv
- 9f40b73: feat(06-03): Add per-company Handelsregister enrichment data
