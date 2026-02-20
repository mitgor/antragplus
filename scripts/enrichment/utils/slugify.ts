import slugifyLib from 'slugify';

const GERMAN_CHAR_MAP: Record<string, string> = {
  'ä': 'ae',
  'ö': 'oe',
  'ü': 'ue',
  'ß': 'ss',
  'Ä': 'Ae',
  'Ö': 'Oe',
  'Ü': 'Ue',
};

/**
 * Converts a German company name to a folder-safe, URL-safe slug.
 *
 * Handles German special characters (umlauts and eszett) before passing
 * to slugify for general normalization.
 *
 * Examples:
 *   "feder consulting GmbH" -> "feder-consulting-gmbh"
 *   "förderbar GmbH" -> "foerderbar-gmbh"
 *   "IWS Innovations- und Wissensstrategien GmbH" -> "iws-innovations-und-wissensstrategien-gmbh"
 */
export function companySlug(companyName: string): string {
  let normalized = companyName;

  for (const [char, replacement] of Object.entries(GERMAN_CHAR_MAP)) {
    normalized = normalized.replaceAll(char, replacement);
  }

  return slugifyLib(normalized, {
    lower: true,
    strict: true,
    trim: true,
  });
}
