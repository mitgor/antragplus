# Requirements: Antrag+ M&A Target Research

**Defined:** 2026-02-20
**Core Value:** Build an outreach-ready, deeply researched acquisition target list

## v1.1 Requirements

Requirements for Deep Enrichment milestone. Each maps to roadmap phases.

### Registry (REG)

- [x] **REG-01**: Each firm has Handelsregister data extracted (HRB number, registration court, founding date, legal status)
- [x] **REG-02**: Each firm has current Geschaeftsfuehrung (managing director) names identified from registry
- [ ] **REG-03**: Each firm has Bundesanzeiger filing status checked (last filing date, size classification micro/small/medium, exemption flag)

### People (PPL)

- [ ] **PPL-01**: Each firm has LinkedIn company page URL discovered and validated
- [ ] **PPL-02**: Each firm has founder/Geschaeftsfuehrung LinkedIn profile URLs identified
- [ ] **PPL-03**: Each firm has validated contact data (email, phone, physical address from Impressum)
- [ ] **PPL-04**: Each firm has employee headcount cross-validated (LinkedIn vs Bundesanzeiger vs website vs claimed)

### Intelligence (INT)

- [ ] **INT-01**: Each firm has succession signal analysis (founder estimated age bracket, retirement hints, "Nachfolge" mentions, generation handoff indicators)
- [ ] **INT-02**: Each firm has financial health indicators extracted where available (revenue, profit, equity ratio from Bundesanzeiger filings)
- [ ] **INT-03**: Each firm has growth trajectory assessed (employee trend, expansion signals, new office openings)

### Deliverables (DEL)

- [ ] **DEL-01**: Enriched CSV exported with ~30 columns (14 existing + ~16 enrichment columns) preserving backward compatibility with v1.0 format
- [ ] **DEL-02**: Per-company detailed profiles generated for all 78 firms (not just top 20) with structured sections (fundamentals, decision-makers, company profile, acquisition intelligence, outreach strategy)
- [ ] **DEL-03**: Prioritized outreach-ready contact list generated with talking points, personalization hooks, and recommended approach per firm
- [ ] **DEL-04**: Additional firm discovery completed via new search passes to find targets missed in v1.0's 8 research vectors

## v1.2 Requirements

Deferred to future release. Tracked but not in current roadmap.

### Deeper Intelligence

- **DINT-01**: Technology adoption signals analysis (website quality, CRM/ERP mentions, digital marketing presence)
- **DINT-02**: Client segment focus identification (NGO/nonprofit vs corporate clients from case studies, testimonials)
- **DINT-03**: Key personnel mapping beyond founder (senior consultants, Prokurist, potential successors)
- **DINT-04**: Competitive positioning analysis (self-described USPs, market position claims)
- **DINT-05**: Inbound acquisition interest research (previous M&A activity, "Wir suchen Nachfolger" signals)

## Out of Scope

| Feature | Reason |
|---------|--------|
| Automated valuation models | German consulting valuations depend on founder relationships, client retention, billable hours — not captured in public data; false precision |
| Complete financial statements | Micro-companies exempt (HGB §267); small companies publish limited data; 12-18 month delay; use directional indicators instead |
| Social media follower counts | German B2B consultancies rarely active on social; follower counts don't correlate with revenue/quality in this market |
| Full employee directory | GDPR issues with compiling employee lists; unnecessary pre-approach; identify Geschaeftsfuehrung + key seniors only |
| Deep tech stack analysis | Grant consulting firms rarely disclose internal systems publicly; no pre-outreach value |
| Direct outreach or contact | Research only — no approaching target firms |
| International targets | Germany only |
| Paid database access | Public registry and web research only (no Creditreform, Bisnode, D&B) |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| REG-01 | Phase 6 | Complete |
| REG-02 | Phase 6 | Complete |
| REG-03 | Phase 7 | Pending |
| PPL-01 | Phase 8 | Pending |
| PPL-02 | Phase 8 | Pending |
| PPL-03 | Phase 9 | Pending |
| PPL-04 | Phase 9 | Pending |
| INT-01 | Phase 10 | Pending |
| INT-02 | Phase 7 | Pending |
| INT-03 | Phase 10 | Pending |
| DEL-01 | Phase 12 | Pending |
| DEL-02 | Phase 12 | Pending |
| DEL-03 | Phase 12 | Pending |
| DEL-04 | Phase 11 | Pending |

**Coverage:**
- v1.1 requirements: 14 total
- Mapped to phases: 14
- Unmapped: 0

**Validation:** ✓ 100% coverage — all v1.1 requirements mapped to exactly one phase

---
*Requirements defined: 2026-02-20*
*Last updated: 2026-02-20 after roadmap creation*
