import { z } from 'zod';

// ── Company (CSV row) ─────────────────────────────────────────────────────────

export interface Company {
  company_name: string;
  website: string;
  city: string;
  state: string;
  legal_form: string;
  team_size: string;
  specialization: string;
  accreditations: string;
  founder_owner: string;
  email: string;
  phone: string;
  linkedin_company: string;
  relevance_score: number;
  relevance_note: string;
}

// ── HandelsregisterData ───────────────────────────────────────────────────────

export interface HandelsregisterData {
  hr_status: 'found' | 'not_found' | 'dissolved' | 'error' | 'not_registered';
  hr_number: string | null;
  hr_court: string | null;
  hr_founding_date: string | null;
  hr_managing_directors: string[];
  hr_legal_form: string | null;
  hr_address: string | null;
  hr_share_capital_eur: number | null;
  hr_last_entry_date: string | null;
  hr_register_type: 'HRB' | 'HRA' | 'PR' | null;
}

// ── CompanyProfile ────────────────────────────────────────────────────────────

export interface CompanyProfile {
  company_name: string;
  slug: string;
  enriched_at: string;
  enrichment_phase: number;
  sources: {
    handelsregister: {
      status: string;
      queried_at: string;
      data: HandelsregisterData | null;
      raw_response_path: string | null;
    };
  };
  data_gaps: string[];
  notes: string | null;
}

// ── ProcessingState ───────────────────────────────────────────────────────────

export interface ProcessingState {
  phase: number;
  started_at: string;
  last_processed: string | null;
  stats: {
    total: number;
    completed: number;
    not_found: number;
    errors: number;
    remaining: number;
  };
}

// ── EnrichedCsvRow ────────────────────────────────────────────────────────────

export interface EnrichedCsvRow extends Company {
  hr_status: string;
  hr_number: string;
  hr_court: string;
  hr_founding_date: string;
  hr_managing_directors: string; // semicolon-joined names
}

// ── Zod Schemas ───────────────────────────────────────────────────────────────

export const handelsregisterDataSchema = z.object({
  hr_status: z.enum(['found', 'not_found', 'dissolved', 'error', 'not_registered']),
  hr_number: z.string().nullable(),
  hr_court: z.string().nullable(),
  hr_founding_date: z.string().nullable(),
  hr_managing_directors: z.array(z.string()),
  hr_legal_form: z.string().nullable(),
  hr_address: z.string().nullable(),
  hr_share_capital_eur: z.number().nullable(),
  hr_last_entry_date: z.string().nullable(),
  hr_register_type: z.enum(['HRB', 'HRA', 'PR']).nullable(),
});

export const companyProfileSchema = z.object({
  company_name: z.string(),
  slug: z.string(),
  enriched_at: z.string(),
  enrichment_phase: z.number(),
  sources: z.object({
    handelsregister: z.object({
      status: z.string(),
      queried_at: z.string(),
      data: handelsregisterDataSchema.nullable(),
      raw_response_path: z.string().nullable(),
    }),
  }),
  data_gaps: z.array(z.string()),
  notes: z.string().nullable(),
});
