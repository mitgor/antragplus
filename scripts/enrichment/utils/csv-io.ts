import fs from 'fs';
import path from 'path';
import csvParser from 'csv-parser';
import { createObjectCsvWriter } from 'csv-writer';
import type { Company, EnrichedCsvRow } from './types.js';

/**
 * Reads the acquisition_targets.csv file (semicolon-delimited) and returns
 * an array of Company objects with properly typed fields.
 */
export function readTargetsCsv(filePath: string): Promise<Company[]> {
  return new Promise((resolve, reject) => {
    const companies: Company[] = [];

    fs.createReadStream(path.resolve(filePath))
      .pipe(csvParser({ separator: ';' }))
      .on('data', (row: Record<string, string>) => {
        const company: Company = {
          company_name: row['Company Name']?.trim() ?? '',
          website: row['Website']?.trim() ?? '',
          city: row['City']?.trim() ?? '',
          state: row['State']?.trim() ?? '',
          legal_form: row['Legal Form']?.trim() ?? '',
          team_size: row['Team Size']?.trim() ?? '',
          specialization: row['Specialization']?.trim() ?? '',
          accreditations: row['Accreditations']?.trim() ?? '',
          founder_owner: row['Founder/Owner']?.trim() ?? '',
          email: row['Email']?.trim() ?? '',
          phone: row['Phone']?.trim() ?? '',
          linkedin_company: row['LinkedIn Company']?.trim() ?? '',
          relevance_score: Number(row['Relevance Score']?.trim() ?? 0),
          relevance_note: row['Relevance Note']?.trim() ?? '',
        };
        companies.push(company);
      })
      .on('end', () => resolve(companies))
      .on('error', reject);
  });
}

/**
 * Writes enriched company data to a semicolon-delimited CSV file.
 * Preserves the original 14 columns and appends 5 new HR columns.
 */
export async function writeEnrichedCsv(
  filePath: string,
  rows: EnrichedCsvRow[]
): Promise<void> {
  const writer = createObjectCsvWriter({
    path: path.resolve(filePath),
    fieldDelimiter: ';',
    header: [
      // Original 14 columns
      { id: 'company_name', title: 'Company Name' },
      { id: 'website', title: 'Website' },
      { id: 'city', title: 'City' },
      { id: 'state', title: 'State' },
      { id: 'legal_form', title: 'Legal Form' },
      { id: 'team_size', title: 'Team Size' },
      { id: 'specialization', title: 'Specialization' },
      { id: 'accreditations', title: 'Accreditations' },
      { id: 'founder_owner', title: 'Founder/Owner' },
      { id: 'email', title: 'Email' },
      { id: 'phone', title: 'Phone' },
      { id: 'linkedin_company', title: 'LinkedIn Company' },
      { id: 'relevance_score', title: 'Relevance Score' },
      { id: 'relevance_note', title: 'Relevance Note' },
      // 5 new HR columns
      { id: 'hr_status', title: 'hr_status' },
      { id: 'hr_number', title: 'hr_number' },
      { id: 'hr_court', title: 'hr_court' },
      { id: 'hr_founding_date', title: 'hr_founding_date' },
      { id: 'hr_managing_directors', title: 'hr_managing_directors' },
    ],
  });

  await writer.writeRecords(rows);
}
