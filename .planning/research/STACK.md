# Technology Stack: Company Data Enrichment Pipeline

**Project:** M&A Target Enrichment — German Company Data
**Researched:** 2026-02-20
**Confidence:** MEDIUM

*Note: Web search tools unavailable. Recommendations based on data pipeline patterns, web scraping best practices, and Node.js ecosystem knowledge from training data.*

## Recommended Stack

### Core Runtime
| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Node.js | 20.x LTS | Runtime environment | Mature ecosystem for web scraping, CSV processing, file I/O; async/await for sequential pipeline |
| npm | 10.x | Package management | Standard Node.js package manager |

**Rationale:** Node.js ideal for I/O-heavy tasks (file processing, HTTP requests, CSV manipulation). JavaScript/TypeScript provides good web scraping libraries. Async/await fits sequential enrichment pattern naturally.

### Data Extraction
| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Puppeteer | ^21.0.0 | Headless browser for dynamic content | Handelsregister/Bundesanzeiger likely use JavaScript rendering; Puppeteer handles CAPTCHA-protected sites |
| Cheerio | ^1.0.0 | HTML parsing for static content | Fast parsing when full browser not needed (Impressum extraction, simple scraping) |
| pdf-parse | ^1.1.1 | PDF text extraction | Bundesanzeiger financial filings often published as PDF |
| csv-parser | ^3.0.0 | Read existing acquisition_targets.csv | Stream-based CSV parsing for 78 rows |
| csv-writer | ^1.6.0 | Write enriched CSV output | Type-safe CSV generation for outreach list |

**Rationale:** Puppeteer for complex scraping (Handelsregister requires navigation, form submission), Cheerio for simple HTML parsing (faster, lower overhead), pdf-parse for extracting financials from Bundesanzeiger PDFs.

### Rate Limiting & Queue Management
| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Bottleneck | ^2.19.5 | Rate limiting per source | Prevent IP bans; enforce 1 req/sec for Handelsregister, Bundesanzeiger |
| p-queue | ^7.4.1 | Sequential processing with concurrency control | Run LinkedIn + Website in parallel (concurrency: 2), Handelsregister/Bundesanzeiger sequentially |

**Rationale:** Bottleneck provides distributed rate limiting (tracks limits across multiple sources independently). p-queue handles sequential vs parallel execution cleanly.

### Data Storage
| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| file system (built-in) | Node.js fs/promises | Store per-company JSON profiles | Simple, no database overhead for 78 companies; Git-friendly for version control |
| JSON Schema | draft-07 | Validate profile.json structure | Catch schema drift during enrichment; ensure consistent data structure |

**Rationale:** For 78 companies, file-based storage (JSON files + CSV) is simpler than database. Git tracks changes, no infrastructure setup. JSON Schema prevents structure inconsistencies.

### Data Validation & Transformation
| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| Ajv | ^8.12.0 | JSON schema validation | Validate profile.json against schema; fast, widely used |
| date-fns | ^3.0.0 | Date parsing and normalization | Bundesanzeiger/Handelsregister dates in various formats (DD.MM.YYYY, ISO, etc.) |
| zod | ^3.22.4 | Runtime type validation | Validate scraped data before saving; TypeScript integration |

**Rationale:** Ajv for schema validation (profile.json structure), date-fns for German date formats, zod for runtime validation of scraped data (catches unexpected formats early).

### Error Handling & Logging
| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| winston | ^3.11.0 | Structured logging | Track enrichment progress, log errors with context (company name, source, timestamp) |
| node-retry | ^0.13.1 | Exponential backoff retry logic | Handle transient errors (rate limits, network issues) with backoff |

**Rationale:** Winston provides structured JSON logs (easier to analyze enrichment failures). node-retry handles transient errors with exponential backoff (don't hammer rate-limited endpoints).

### Development Tools
| Technology | Version | Purpose | Why |
|------------|---------|---------|-----|
| TypeScript | ^5.3.0 | Type safety | Prevent runtime errors in data transformations; document data structures |
| tsx | ^4.7.0 | TypeScript execution | Run .ts files directly without build step (faster iteration) |
| eslint | ^8.56.0 | Code linting | Consistent code style, catch common errors |
| prettier | ^3.2.0 | Code formatting | Automated formatting |

**Rationale:** TypeScript catches data structure errors at compile time (critical for enrichment pipeline). tsx for faster development (no build step). eslint + prettier for code quality.

## Alternatives Considered

| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| Runtime | Node.js 20 | Python 3.11 | Node.js better for async I/O patterns; Puppeteer integration smoother; CSV libraries more mature |
| Browser automation | Puppeteer | Playwright | Puppeteer simpler API, well-documented for scraping use case; Playwright overkill for 78 companies |
| HTML parsing | Cheerio | jsdom | Cheerio faster, lower memory footprint; jsdom full DOM emulation unnecessary for parsing |
| Rate limiting | Bottleneck | p-limit | Bottleneck has distributed rate limiting (per-source limits); p-limit is concurrency-only |
| Data storage | File system (JSON + CSV) | SQLite | SQLite adds complexity; 78 companies don't justify database; files easier to inspect, version control |
| PDF extraction | pdf-parse | pdfjs-dist | pdf-parse simpler API for text extraction; pdfjs-dist is rendering library (overkill) |
| Validation | Ajv + zod | joi | Ajv is JSON Schema standard; zod better TypeScript integration; joi less type-safe |
| Logging | winston | pino | Winston more configurable transports; pino faster but overkill for batch processing |

## Installation

```bash
# Core dependencies
npm install puppeteer cheerio pdf-parse csv-parser csv-writer

# Rate limiting & queue
npm install bottleneck p-queue

# Validation & transformation
npm install ajv date-fns zod

# Error handling & logging
npm install winston node-retry

# Development
npm install -D typescript tsx @types/node eslint prettier
npm install -D @types/csv-parser @types/pdf-parse
```

## Project Structure

```
antragplus/
├── package.json
├── tsconfig.json
├── .eslintrc.json
├── .prettierrc
├── data/
│   ├── acquisition_targets.csv
│   ├── acquisition_targets_enriched.csv
│   └── enrichment/
│       ├── _state.json
│       ├── _index.json
│       └── [company-slug]/
│           ├── profile.json
│           ├── handelsregister.json
│           ├── bundesanzeiger.json
│           ├── linkedin.json
│           └── website.json
├── scripts/
│   ├── enrichment/
│   │   ├── orchestrator.ts              # Main pipeline
│   │   ├── processors/
│   │   │   ├── handelsregister.ts       # Handelsregister scraper
│   │   │   ├── bundesanzeiger.ts        # Bundesanzeiger extractor
│   │   │   ├── linkedin.ts              # LinkedIn enrichment
│   │   │   └── website.ts               # Website revisit
│   │   ├── aggregator.ts                # Merge to CSV
│   │   ├── schemas/
│   │   │   └── profile-schema.json      # JSON Schema for profile.json
│   │   └── utils/
│   │       ├── rate-limiter.ts          # Bottleneck instances
│   │       ├── retry.ts                 # Retry with backoff
│   │       ├── validators.ts            # Zod schemas
│   │       ├── logger.ts                # Winston config
│   │       └── slugify.ts               # Company name → slug
│   ├── generate_outreach_list.ts        # Create outreach CSV
│   └── validate_enrichment.ts           # Data quality checks
├── outputs/
│   ├── outreach_list_v1.1.csv
│   ├── outreach_list_v1.1.html
│   └── enrichment_summary.md
└── logs/
    └── enrichment_YYYYMMDD.log
```

## Configuration

### Rate Limits

```typescript
// scripts/enrichment/utils/rate-limiter.ts
import Bottleneck from 'bottleneck';

export const handelsregisterLimiter = new Bottleneck({
  minTime: 1000,        // 1 req/sec
  maxConcurrent: 1      // Sequential only
});

export const bundesanzeigerLimiter = new Bottleneck({
  minTime: 1000,        // 1 req/sec
  maxConcurrent: 1
});

export const linkedinLimiter = new Bottleneck({
  minTime: 2000,        // 1 req/2sec (conservative)
  maxConcurrent: 1
});

export const websiteLimiter = new Bottleneck({
  minTime: 500,         // 2 req/sec (less aggressive than registries)
  maxConcurrent: 2      // Can run in parallel with LinkedIn
});
```

### Logging Configuration

```typescript
// scripts/enrichment/utils/logger.ts
import winston from 'winston';

export const logger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({
      filename: `logs/enrichment_${new Date().toISOString().split('T')[0]}.log`
    }),
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});
```

### TypeScript Configuration

```json
// tsconfig.json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "node",
    "lib": ["ES2022"],
    "outDir": "./dist",
    "rootDir": "./scripts",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "types": ["node"]
  },
  "include": ["scripts/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

## Environment Variables

```bash
# .env (optional — for future API integrations)
# Currently using web scraping, no API keys needed

# If Handelsregister/Bundesanzeiger offer APIs in future:
# HANDELSREGISTER_API_KEY=xxx
# BUNDESANZEIGER_API_KEY=xxx

# Proxy configuration for IP rotation (if needed for rate limit mitigation)
# PROXY_URL=http://proxy-server:port

# GDPR compliance
DATA_RETENTION_DAYS=365  # Auto-delete personal data after 1 year
```

## Scripts

```json
// package.json scripts section
{
  "scripts": {
    "enrich": "tsx scripts/enrichment/orchestrator.ts",
    "enrich:resume": "tsx scripts/enrichment/orchestrator.ts --resume",
    "aggregate": "tsx scripts/enrichment/aggregator.ts",
    "outreach": "tsx scripts/generate_outreach_list.ts",
    "validate": "tsx scripts/validate_enrichment.ts",
    "lint": "eslint scripts/**/*.ts",
    "format": "prettier --write scripts/**/*.ts"
  }
}
```

## Usage Examples

### Basic Enrichment

```bash
# Run full enrichment pipeline (all 78 companies)
npm run enrich

# Resume interrupted enrichment (skips already-enriched companies)
npm run enrich:resume

# Aggregate enrichment data into CSV
npm run aggregate

# Generate outreach list
npm run outreach

# Validate data quality
npm run validate
```

### Development Workflow

```bash
# 1. Install dependencies
npm install

# 2. Test with single company first
tsx scripts/enrichment/orchestrator.ts --company "InnoWert GmbH"

# 3. Run enrichment for all companies
npm run enrich

# 4. Check logs for errors
tail -f logs/enrichment_$(date +%Y-%m-%d).log

# 5. Validate data quality
npm run validate

# 6. Generate outputs
npm run aggregate && npm run outreach
```

## Alternative Stack for Different Scales

### If Scaling to 200+ Companies

Replace file system with SQLite:

```bash
npm install better-sqlite3
npm install -D @types/better-sqlite3
```

Schema:
```sql
CREATE TABLE companies (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enriched_at TEXT,
  hr_status TEXT,
  -- ... summary fields
);

CREATE TABLE enrichment_sources (
  company_slug TEXT,
  source TEXT,  -- 'handelsregister', 'bundesanzeiger', etc.
  status TEXT,
  data JSON,
  queried_at TEXT,
  FOREIGN KEY (company_slug) REFERENCES companies(slug)
);
```

Benefits: Easier querying, better concurrency, still simple deployment (no server).

### If Building Web UI

Add:
```bash
npm install express ejs
```

Serve enrichment data via API + HTML dashboard. Not needed for v1.1 (CSV/HTML outputs sufficient).

## Sources

*Web search tools unavailable. Recommendations based on:*

- **Node.js ecosystem:** Puppeteer, Cheerio, csv-parser widely used in data scraping (training data, HIGH confidence)
- **Rate limiting patterns:** Bottleneck standard for distributed rate limiting (training data, HIGH confidence)
- **PDF extraction:** pdf-parse common for simple text extraction (training data, MEDIUM confidence — alternatives may exist in 2026)
- **TypeScript + Node.js:** Standard practices for data pipelines (training data, HIGH confidence)
- **File vs database:** For <100 entities, file system simpler than database (domain expertise, HIGH confidence)

**Validation needed:**
- Current Puppeteer version (^21.0.0 assumed, check npm for latest)
- pdf-parse alternatives for Bundesanzeiger PDFs (may have better options in 2026)
- German company data scraping compliance (legal review recommended)

---
*Technology stack for: M&A Target Enrichment Pipeline*
*Researched: 2026-02-20*
*Confidence: MEDIUM (web search unavailable, based on established Node.js patterns)*
