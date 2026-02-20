# Research Summary: Company Data Enrichment Pipeline

**Domain:** M&A Target Research — Data Enrichment for German Foerdermittelberatung Firms
**Researched:** 2026-02-20
**Overall confidence:** MEDIUM

*Note: Web search tools were unavailable. Recommendations based on data pipeline patterns, German company data domain knowledge, and M&A research workflows from training data.*

## Executive Summary

This research addresses how to efficiently enrich 78 German grant consulting firms with deep company data (financials, people, succession signals) while integrating seamlessly with existing M&A research artifacts.

**Key architectural decision:** Hybrid data storage — maintain CSV as master index with summary metrics, store detailed enrichment in per-company JSON files. This preserves Excel compatibility while handling complex nested data (financial filings, founder profiles, succession signals).

**Processing approach:** Sequential enrichment with dependency ordering (Handelsregister → Bundesanzeiger → LinkedIn/Website in parallel). Early exit when critical data unavailable. Graceful degradation for missing data (common in German SMB landscape where many firms exempt from public filings).

**Integration strategy:** Extend existing `acquisition_targets.csv` with 15-20 new summary columns, reference detailed `data/enrichment/[company-slug]/profile.json` files. Outreach list generated as filtered/sorted view of enriched data with talking points extracted from detailed profiles.

## Key Findings

**Architecture:** Hybrid CSV (index) + JSON (detail) with sequential enrichment pipeline, graceful degradation for sparse data, resume capability for long-running processes.

**Data structure:** CSV remains source of truth for 78 companies with ~30 total columns (14 existing + 16 enrichment columns). Per-company JSON profiles store complex nested data (multi-year financials, founder LinkedIn profiles, succession signal details). Separation prevents CSV bloat while maintaining Excel compatibility.

**Processing order:** Handelsregister first (confirms existence, provides registration number), Bundesanzeiger second (requires registration number), LinkedIn + Website parallel third (independent sources). Early exit if Handelsregister fails (company not found = likely data quality issue).

**Critical insight:** German SMB data is inherently sparse. Bundesanzeiger filings often delayed 12-18 months, micro-companies exempt, LinkedIn coverage ~60-70% for B2B consultancies. Architecture must treat missing data as "not available" not "zero/false" to avoid distorting analysis.

## Implications for Roadmap

Based on research, suggested phase structure:

### Phase 1: Foundational Data (Week 1)
**Focus:** Handelsregister enrichment for all 78 companies
- **Why first:** Confirms company existence, validates legal form, provides registration number for Bundesanzeiger, extracts managing director names for contact hints
- **Addresses:** Data quality validation, contact hint extraction
- **Avoids:** Wasting API calls on misidentified/non-existent companies
- **Expected output:** `hr_status`, `hr_registration_number`, `hr_managing_directors` columns in CSV + detailed JSONs

### Phase 2: Financial Enrichment (Week 1-2)
**Focus:** Bundesanzeiger financial data extraction
- **Why second:** Depends on registration numbers from Phase 1, validates company size, identifies financially strong targets
- **Addresses:** Revenue validation, team size confirmation via employee count in filings
- **Avoids:** Querying Bundesanzeiger without registration number (inefficient searches)
- **Expected output:** `ba_latest_revenue_eur`, `ba_latest_profit_eur`, `ba_employee_count` columns, likely 40-60% coverage due to exemptions

### Phase 3: People Data (Week 2)
**Focus:** LinkedIn enrichment (parallel with Phase 4)
- **Why third:** Independent of registry data, can run in parallel with website revisit
- **Addresses:** Founder identification, team size validation, estimated age for succession analysis
- **Avoids:** Rate limiting issues (can slow down if hit limits)
- **Expected output:** `li_company_url`, `li_founder_profile_url`, `li_founder_estimated_age` columns

### Phase 4: Succession Signals (Week 2)
**Focus:** Website revisit for succession indicators (parallel with Phase 3)
- **Why fourth:** Can run in parallel with LinkedIn, focused scraping of existing website data
- **Addresses:** Succession opportunity identification (core value driver for outreach)
- **Avoids:** Generic scraping (target specific pages: about, team, blog for retirement/next-generation mentions)
- **Expected output:** `ws_succession_score`, succession signal details in JSONs

### Phase 5: Aggregation & Outreach List (Week 2-3)
**Focus:** Merge enrichment data, generate outreach-ready deliverable
- **Why last:** Requires all enrichment sources complete
- **Addresses:** Outreach prioritization, talking points generation, data gap identification
- **Avoids:** Premature outreach with incomplete data
- **Expected output:** `outreach_list_v1.1.csv`, `enrichment_summary.md`, HTML version

## Phase Ordering Rationale

**Sequential within sources (Handelsregister → Bundesanzeiger):** Bundesanzeiger queries more efficient with registration number from Handelsregister. Early exit if company not found prevents wasting API calls.

**Parallel between sources (LinkedIn + Website):** Independent data sources, no dependencies, can run concurrently to reduce total processing time from ~3 hours to ~2 hours.

**Aggregation at end:** Needs complete dataset to calculate composite scores (succession_score, outreach_priority), identify patterns across all 78 companies, generate prioritized outreach list.

**Why not fully parallel:** Rate limiting concerns. Sequential processing with rate limiting (1 req/sec per source) safer for 78 companies than parallel workers risking IP bans.

## Research Flags for Phases

**Phase 1 (Handelsregister):**
- Likely needs deeper research: Current access methods (2026), scraping vs API availability, CAPTCHA handling after bulk queries
- Standard patterns unlikely: Web scraping German registries is common, well-documented

**Phase 2 (Bundesanzeiger):**
- Likely needs deeper research: PDF extraction strategies, exemption classification, delayed filing handling
- Data availability expectations: Confirm 40-60% coverage estimate

**Phase 3 (LinkedIn):**
- Likely needs deeper research: Scraping compliance, rate limit thresholds, session management, proxy requirements
- Risk: LinkedIn actively blocks scrapers, may need manual fallback for score=5 companies

**Phase 4 (Website):**
- Standard patterns: Targeted scraping well-established, succession signal keywords straightforward
- Unlikely to need deep research

**Phase 5 (Aggregation):**
- Standard patterns: Data merging, scoring algorithms, CSV generation
- Unlikely to need deep research

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Architecture | MEDIUM | Hybrid CSV+JSON pattern well-established for enrichment pipelines, but German-specific sources not verified |
| Data structures | MEDIUM | Schema design based on M&A research domain patterns, but specific German company data fields not confirmed |
| Processing order | HIGH | Dependency logic (Handelsregister before Bundesanzeiger) sound, parallel processing safe for independent sources |
| Integration | HIGH | Clear integration points with existing CSV, backward compatible (doesn't break v1.0 artifacts) |
| Gap handling | MEDIUM | Sparse data expectations based on German SMB filing requirements, but 40-60% Bundesanzeiger coverage estimate needs validation |

## Gaps to Address

**German company data sources (2026):**
- Current Handelsregister access methods (Unternehmensregister.de API? Scraping feasibility?)
- Bundesanzeiger access patterns (bulk download? Per-company scraping?)
- Rate limits and authentication requirements
- Legal/GDPR considerations for scraping

**LinkedIn scraping (2026):**
- Current anti-scraping measures
- Viable approaches (official API limitations, unofficial scraping tools, manual fallback)
- Rate limits and detection patterns

**Data availability estimates:**
- Validate 40-60% Bundesanzeiger coverage for GmbH firms
- Validate 60-70% LinkedIn coverage for B2B consultancies
- Validate 90-95% Handelsregister coverage

**Tooling:**
- PDF extraction libraries (Bundesanzeiger filings often PDF)
- Web scraping frameworks (Puppeteer, Playwright, Cheerio)
- Rate limiting libraries (Bottleneck.js, p-queue)

**Phase-specific research needed:**
- Phase 1: Handelsregister scraping implementation guide
- Phase 2: Bundesanzeiger PDF parsing strategies
- Phase 3: LinkedIn scraping compliance and implementation
- Phase 5: Scoring algorithm validation (outreach_priority calculation)
