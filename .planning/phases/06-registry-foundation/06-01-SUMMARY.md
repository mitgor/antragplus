---
phase: 06-registry-foundation
plan: 01
subsystem: infra
tags: [typescript, nodejs, esm, puppeteer, csv-parser, csv-writer, slugify, bottleneck, winston, zod, handelsregister]

# Dependency graph
requires: []
provides:
  - "Node.js ESM project with TypeScript (ES2022/NodeNext) configured via tsconfig.json"
  - "79-firm acquisition_targets.csv in data/ as master enrichment source"
  - "scripts/enrichment/utils/types.ts: Company, HandelsregisterData, CompanyProfile, ProcessingState, EnrichedCsvRow interfaces + Zod schemas"
  - "scripts/enrichment/utils/csv-io.ts: readTargetsCsv() and writeEnrichedCsv() with semicolon delimiter"
  - "scripts/enrichment/utils/slugify.ts: companySlug() with German umlaut normalization"
  - "scripts/enrichment/utils/rate-limiter.ts: Bottleneck limiter at 60 req/hr with 61s minTime"
  - "scripts/enrichment/utils/logger.ts: Winston logger to console and data/enrichment/enrichment.log"
affects:
  - 06-registry-foundation (plans 02 and 03 depend on all utilities)
  - 07-financial-data
  - 08-linkedin-enrichment
  - 09-website-scraping
  - 10-data-consolidation

# Tech tracking
tech-stack:
  added:
    - "puppeteer ^24.37.5 (headless Chrome for handelsregister.de navigation)"
    - "cheerio ^1.2.0 (HTML parsing for search results)"
    - "fast-xml-parser ^5.3.7 (SI XML document parsing)"
    - "csv-parser ^3.2.0 (stream-based semicolon-delimited CSV reading)"
    - "csv-writer ^1.6.0 (semicolon-delimited CSV writing)"
    - "slugify ^1.6.6 (German company name to folder-safe slug)"
    - "bottleneck ^2.19.5 (rate limiting for 60 req/hr portal limit)"
    - "date-fns ^4.1.0 (German DD.MM.YYYY date parsing)"
    - "winston ^3.19.0 (structured logging to console + file)"
    - "zod ^4.3.6 (runtime validation of extracted HR data)"
    - "typescript ^5.9.3, tsx ^4.21.0, @types/node ^25.3.0 (dev)"
  patterns:
    - "ESM-first (type:module in package.json, NodeNext module resolution)"
    - "Semicolon-delimited CSV convention (German CSV standard)"
    - "Bottleneck reservoir pattern for rate-limited external APIs"
    - "Per-company slug as stable folder-safe identifier"

key-files:
  created:
    - "package.json (ESM Node.js project with all 11 core + 3 dev dependencies)"
    - "tsconfig.json (ES2022, NodeNext, strict mode)"
    - "data/acquisition_targets.csv (79 firms, master enrichment source)"
    - ".gitignore (node_modules, dist, state file)"
    - "scripts/enrichment/utils/types.ts (all shared TypeScript types + Zod schemas)"
    - "scripts/enrichment/utils/csv-io.ts (readTargetsCsv, writeEnrichedCsv)"
    - "scripts/enrichment/utils/slugify.ts (companySlug with German chars)"
    - "scripts/enrichment/utils/rate-limiter.ts (limiter + createLimiter factory)"
    - "scripts/enrichment/utils/logger.ts (Winston dual-transport logger)"
    - "scripts/enrichment/smoke-test.ts (verification script)"
  modified: []

key-decisions:
  - "CSV has 79 data rows (not 78 as plan stated) - all 79 firms loaded and slugged without collision"
  - "tsx -e with top-level await fails in non-module inline mode - created smoke-test.ts script file instead"
  - "German umlaut normalization order: replace actual umlauts (ä->ae) BEFORE slugify, not after"
  - "Log directory created at module load time (not lazily) to ensure file transport works immediately"

patterns-established:
  - "Import paths use .js extension in TypeScript source for NodeNext resolution compatibility"
  - "All CSV reading/writing via named exports from csv-io.ts - no direct csv-parser/csv-writer usage in processors"
  - "Slugs are stable identifiers: company slug must match across all enrichment phases"
  - "Rate limiter singleton (limiter) for production, createLimiter() factory for testing"

requirements-completed:
  - REG-01
  - REG-02

# Metrics
duration: 65min
completed: 2026-02-20
---

# Phase 6 Plan 01: Registry Foundation Summary

**ESM TypeScript project with 11 dependencies bootstrapped; 5 enrichment utility modules (types, CSV I/O, slugify, rate limiter, logger) smoke-tested across 79 German acquisition target firms**

## Performance

- **Duration:** ~65 min
- **Started:** 2026-02-20T19:45:17Z
- **Completed:** 2026-02-20T20:50:00Z
- **Tasks:** 3 completed
- **Files modified:** 10 created

## Accomplishments

- Node.js ESM project initialized with TypeScript (ES2022/NodeNext) and all 11 production + 3 dev dependencies installed
- Complete TypeScript type system created: Company, HandelsregisterData, CompanyProfile, ProcessingState, EnrichedCsvRow interfaces plus Zod v4 validation schemas
- Four utility modules created and verified: csv-io (semicolon-delimited CSV I/O for 79 firms), slugify (German umlaut normalization with zero slug collisions), rate-limiter (Bottleneck at 60 req/hr, 61s minTime), logger (Winston to console and enrichment.log)

## Task Commits

Each task was committed atomically:

1. **Task 1: Initialize Node.js project and install dependencies** - `0281647` (chore)
2. **Task 2: Create TypeScript types and Zod schemas** - `33dd2bc` (feat)
3. **Task 3: Create shared utility modules** - `0c825ac` (feat)

**Plan metadata:** (docs commit - see below)

## Files Created/Modified

- `package.json` - ESM Node.js project, type:module, 11 core + 3 dev deps
- `tsconfig.json` - ES2022 target, NodeNext module/resolution, strict mode
- `.gitignore` - Excludes node_modules, dist, data/enrichment/_state.json
- `data/acquisition_targets.csv` - 79 German grant consulting firms (master source)
- `scripts/enrichment/utils/types.ts` - All shared interfaces + Zod schemas
- `scripts/enrichment/utils/csv-io.ts` - readTargetsCsv() and writeEnrichedCsv() with ; delimiter
- `scripts/enrichment/utils/slugify.ts` - companySlug() with German character normalization
- `scripts/enrichment/utils/rate-limiter.ts` - Bottleneck limiter (60 req/hr) + createLimiter factory
- `scripts/enrichment/utils/logger.ts` - Winston dual-transport logger
- `scripts/enrichment/smoke-test.ts` - End-to-end verification script

## Decisions Made

- **79 firms, not 78:** The source CSV has 79 data rows. Plan stated 78 but the actual file has 79. All slugs are unique with no collisions across 79 firms.
- **Smoke test as file, not inline:** `npx tsx -e` with top-level `await` fails in CJS mode even with type:module. Created `smoke-test.ts` script file for reliable ESM execution.
- **German umlaut order:** Normalize umlauts (ä->ae, ö->oe, ü->ue, ß->ss) BEFORE slugify call to ensure correct folder-safe output. Slugify alone does not handle German umlauts correctly.
- **Log directory eager creation:** `data/enrichment/` directory created at module load time in logger.ts so the file transport works immediately without requiring a separate setup step.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] tsx inline -e evaluation incompatible with top-level await**
- **Found during:** Task 3 (smoke test verification)
- **Issue:** Plan's verification used `npx tsx -e "... const companies = await readTargetsCsv(...)"` but tsx -e runs in CJS mode where top-level await is not supported, even with type:module set
- **Fix:** Created `scripts/enrichment/smoke-test.ts` as a proper .ts file that tsx executes in ESM mode correctly
- **Files modified:** scripts/enrichment/smoke-test.ts (created)
- **Verification:** `npx tsx scripts/enrichment/smoke-test.ts` runs successfully
- **Committed in:** `0c825ac` (Task 3 commit)

---

**Total deviations:** 1 auto-fixed (Rule 1 - bug in plan's verification command)
**Impact on plan:** Smoke test approach changed from inline to script file; all functionality verified equivalently.

## Issues Encountered

- CSV has 79 firms (not 78 as documented in plan/context). Downstream plans that reference "78 firms" will need to process 79. No code change required; smoke test confirms all 79 load and produce unique slugs.

## User Setup Required

None - no external service configuration required for this plan.

## Next Phase Readiness

- All shared utilities are ready for 06-02 (OffeneRegister bulk pre-match processor)
- All utilities are ready for 06-03 (Handelsregister portal scraper)
- Rate limiter singleton (limiter) exported from rate-limiter.ts is the shared instance all processors should use
- Log file at data/enrichment/enrichment.log will accumulate entries across all enrichment phases
- Slug stability is guaranteed: companySlug() is deterministic and produces no collisions across the 79-firm dataset

---
*Phase: 06-registry-foundation*
*Completed: 2026-02-20*

## Self-Check: PASSED

- FOUND: package.json
- FOUND: tsconfig.json
- FOUND: .gitignore
- FOUND: data/acquisition_targets.csv
- FOUND: scripts/enrichment/utils/types.ts
- FOUND: scripts/enrichment/utils/csv-io.ts
- FOUND: scripts/enrichment/utils/slugify.ts
- FOUND: scripts/enrichment/utils/rate-limiter.ts
- FOUND: scripts/enrichment/utils/logger.ts
- FOUND commit: 0281647 (chore: project init)
- FOUND commit: 33dd2bc (feat: types + schemas)
- FOUND commit: 0c825ac (feat: utility modules)
