# Roadmap: Antrag+ M&A Target Research

## Milestones

- ✅ **v1.0 Initial Market Mapping** - Phases 1-5 (shipped 2026-02-20)
- 🚧 **v1.1 Deep Enrichment** - Phases 6-12 (in progress)
- 📋 **v1.2 Advanced Intelligence** - Not yet planned

## Phases

<details>
<summary>✅ v1.0 Initial Market Mapping (Phases 1-5) - SHIPPED 2026-02-20</summary>

**Milestone Goal:** Identify and score acquisition-relevant grant consulting firms in Germany.

**Shipped:**
- Market sizing report (EUR 400-800M market)
- 78 unique firms identified across 8 research vectors
- All firms scored 1-5 on acquisition fit
- Top-20 detailed profiles with strategic analysis
- Market overview synthesis
- CSV acquisition target list
- Ranked targets with outreach wave recommendations

</details>

### 🚧 v1.1 Deep Enrichment (In Progress)

**Milestone Goal:** Enrich all 78 firms with deep company data (registry, financials, people, succession signals) and produce outreach-ready deliverables.

- 🚧 **Phase 6: Registry Foundation** - Extract Handelsregister data for all 78 firms (1/3 plans done)
- [ ] **Phase 7: Financial Intelligence** - Extract Bundesanzeiger financial data and health indicators
- [ ] **Phase 8: LinkedIn Enrichment** - Discover company pages and founder LinkedIn profiles
- [ ] **Phase 9: Contact & Validation** - Validate contact data and cross-check headcounts
- [ ] **Phase 10: Succession Intelligence** - Analyze succession signals and growth trajectories
- [ ] **Phase 11: New Firm Discovery** - Execute additional search passes to find missed targets
- [ ] **Phase 12: Deliverables & Aggregation** - Generate enriched CSV, detailed profiles, and outreach list

## Phase Details

### Phase 6: Registry Foundation
**Goal**: All 78 firms have validated Handelsregister data for existence confirmation and baseline company facts
**Depends on**: Nothing (first phase of v1.1)
**Requirements**: REG-01, REG-02
**Success Criteria** (what must be TRUE):
  1. Each firm has HRB registration number, court, and founding date extracted from Handelsregister
  2. Each firm has current Geschaeftsfuehrung names identified from official registry
  3. CSV has new columns: hr_status, hr_number, hr_court, hr_founding_date, hr_managing_directors
  4. Per-company JSON files created in data/enrichment/[company-slug]/ with detailed registry data
**Plans**: 3 plans
Plans:
- [x] 06-01-PLAN.md -- Project bootstrap, dependencies, shared utilities (CSV I/O, slugify, rate limiter, logger, types)
- [x] 06-02-PLAN.md -- Handelsregister portal processor and company name matching
- [x] 06-03-PLAN.md -- Phase 6 orchestrator, CSV enrichment, and result verification checkpoint (completed 2026-02-21)

### Phase 7: Financial Intelligence
**Goal**: Firms have financial health indicators extracted from Bundesanzeiger where available
**Depends on**: Phase 6 (requires HRB numbers for efficient Bundesanzeiger queries)
**Requirements**: REG-03, INT-02
**Success Criteria** (what must be TRUE):
  1. Each firm has Bundesanzeiger filing status checked (last filing date, exemption status, size classification)
  2. Firms with available filings have financial metrics extracted (revenue, profit, equity ratio from most recent filing)
  3. CSV has new columns: ba_filing_status, ba_last_filing_date, ba_size_class, ba_revenue_eur, ba_profit_eur, ba_equity_ratio
  4. Coverage report shows percentage of firms with financial data available vs exempt/not-found
**Plans**: TBD

### Phase 8: LinkedIn Enrichment
**Goal**: Firms have LinkedIn presence mapped (company pages and founder profiles)
**Depends on**: Phase 6 (managing director names needed for founder profile search)
**Requirements**: PPL-01, PPL-02
**Success Criteria** (what must be TRUE):
  1. Each firm has LinkedIn company page URL discovered and validated (or marked "not found")
  2. Each firm has founder/Geschaeftsfuehrung LinkedIn profile URLs identified where available
  3. Founder profiles include estimated age bracket extracted from LinkedIn data (education year, career timeline)
  4. CSV has new columns: li_company_url, li_founder_urls, li_founder_age_brackets
**Plans**: TBD

### Phase 9: Contact & Validation
**Goal**: Firms have validated, outreach-ready contact information and cross-checked headcounts
**Depends on**: Phase 8 (LinkedIn data provides headcount cross-reference)
**Requirements**: PPL-03, PPL-04
**Success Criteria** (what must be TRUE):
  1. Each firm has validated contact data extracted from Impressum (email, phone, physical address)
  2. Each firm has employee headcount cross-validated across 4 sources (LinkedIn, Bundesanzeiger, website claimed, visual team estimate)
  3. Headcount discrepancies flagged where sources differ by more than 30%
  4. CSV has new columns: contact_email, contact_phone, address_validated, headcount_validated, headcount_confidence
**Plans**: TBD

### Phase 10: Succession Intelligence
**Goal**: Firms have succession opportunity signals identified for outreach personalization
**Depends on**: Phase 8 (founder age estimates from LinkedIn), Phase 7 (employee count from financials)
**Requirements**: INT-01, INT-03
**Success Criteria** (what must be TRUE):
  1. Each firm has succession signal analysis (founder estimated age bracket, "Nachfolge" website mentions, retirement hints, generation handoff indicators)
  2. Each firm has growth trajectory assessed (employee trend from multi-source comparison, expansion signals, new office openings)
  3. Succession score calculated (0-10 scale based on founder age, succession mentions, growth stagnation)
  4. CSV has new columns: succession_score, succession_signals_summary, growth_trajectory, expansion_signals
**Plans**: TBD

### Phase 11: New Firm Discovery
**Goal**: Additional acquisition targets found via new search passes to maximize market coverage
**Depends on**: Nothing (independent discovery work, but new firms enter enrichment pipeline)
**Requirements**: DEL-04
**Success Criteria** (what must be TRUE):
  1. At least 3 new search vectors executed (beyond v1.0's 8 vectors) targeting white spots or underserved segments
  2. New firms added to acquisition_targets.csv with initial scoring (1-5)
  3. New firms flagged for enrichment pipeline (will go through Phases 6-10 retroactively)
  4. Discovery report documents new search strategies, yield per strategy, and updated total firm count
**Plans**: TBD

### Phase 12: Deliverables & Aggregation
**Goal**: Final enriched outputs delivered in multiple formats for outreach readiness
**Depends on**: Phases 6-11 (all enrichment must be complete)
**Requirements**: DEL-01, DEL-02, DEL-03
**Success Criteria** (what must be TRUE):
  1. Enriched CSV exported with ~30 columns (14 existing v1.0 + 16 enrichment columns) preserving backward compatibility
  2. Per-company detailed profiles generated for all firms (not just top 20) with structured sections: Fundamentals, Decision-Makers, Company Profile, Acquisition Intelligence, Outreach Strategy
  3. Prioritized outreach-ready contact list generated with talking points, personalization hooks, and recommended approach per firm
  4. Data completeness report showing coverage percentage per enrichment category (registry 95%, financial 40-60%, LinkedIn 60-70%, succession 80%)
**Plans**: TBD

## Progress

**Execution Order:**
Phases execute in numeric order: 6 → 7 → 8 → 9 → 10 → 11 → 12

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 6. Registry Foundation | 3/3 | Complete   | 2026-02-21 |
| 7. Financial Intelligence | 0/? | Not started | - |
| 8. LinkedIn Enrichment | 0/? | Not started | - |
| 9. Contact & Validation | 0/? | Not started | - |
| 10. Succession Intelligence | 0/? | Not started | - |
| 11. New Firm Discovery | 0/? | Not started | - |
| 12. Deliverables & Aggregation | 0/? | Not started | - |
