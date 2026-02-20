/**
 * German company name normalization and fuzzy matching utility.
 *
 * Used to match acquisition target company names against search results
 * returned by the handelsregister.de portal. Handles German umlauts,
 * legal form suffixes, and abbreviation differences.
 */

// ── Types ─────────────────────────────────────────────────────────────────────

export interface SearchResult {
  name: string;
  court: string;
  registerNumber: string;
  registerType: string; // HRB, HRA, PR
  status: string;
  city?: string;
}

// ── Constants ─────────────────────────────────────────────────────────────────

/**
 * Regex patterns for identifying legal forms in company name strings.
 * Listed from most-specific to least-specific (GmbH & Co. KG before GmbH).
 */
export const LEGAL_FORM_PATTERNS: Array<{ pattern: RegExp; form: string }> = [
  { pattern: /gmbh\s*&\s*co\.?\s*kommanditgesellschaft/gi, form: 'GmbH & Co. KG' },
  { pattern: /gmbh\s*&\s*co\.?\s*kg/gi, form: 'GmbH & Co. KG' },
  { pattern: /gmbh/gi, form: 'GmbH' },
  { pattern: /\bag\b/gi, form: 'AG' },
  { pattern: /ug\s*\(haftungsbeschr[aä]nkt\)/gi, form: 'UG' },
  { pattern: /\bug\b/gi, form: 'UG' },
  { pattern: /partnerschaft(?:sgesellschaft)?/gi, form: 'Partnerschaft' },
  { pattern: /\bgbr\b/gi, form: 'GbR' },
  { pattern: /e\.?\s*k\.?/gi, form: 'e.K.' },
  { pattern: /e\.?\s*v\.?/gi, form: 'e.V.' },
];

// Legal form suffix removal patterns (ordered most-specific to least-specific)
const LEGAL_FORM_REMOVAL_PATTERNS: RegExp[] = [
  /gmbh\s*&\s*co\.?\s*kommanditgesellschaft/gi,
  /gmbh\s*&\s*co\.?\s*kg/gi,
  /gesellschaft\s*mit\s*beschr[äa]nkter\s*haftung/gi,
  /gmbh/gi,
  /\bag\b/gi,
  /ug\s*\(haftungsbeschr[äa]nkt\)/gi,
  /\bug\b/gi,
  /partnerschaftsgesellschaft/gi,
  /partnerschaft/gi,
  /\bgbr\b/gi,
  /kommanditgesellschaft/gi,
  /\bkg\b/gi,
  /gesellschaft\s*b[üu]rgerlichen\s*rechts/gi,
  /e\.?\s*k\.?(?:\s|$)/gi,
  /e\.?\s*v\.?(?:\s|$)/gi,
];

// ── Name Normalization ─────────────────────────────────────────────────────────

/**
 * Normalizes a German company name for comparison purposes.
 *
 * Steps:
 * 1. Strip legal form suffixes
 * 2. Convert actual umlauts to ASCII equivalents (ä->ae, ö->oe, ü->ue, ß->ss)
 * 3. Convert to lowercase
 * 4. Strip punctuation and extra whitespace
 * 5. Trim
 *
 * Both "foerderbar" (ASCII input) and "förderbar" (umlaut input) normalize
 * to the same canonical form "foerderbar" via this strategy:
 * - Actual umlauts are converted to ae/oe/ue
 * - ASCII ae/oe/ue are kept as-is
 * This means both forms produce "foerderbar" after normalization.
 */
export function normalizeCompanyName(name: string): string {
  let normalized = name;

  // Step 1: Strip legal form suffixes (most-specific first)
  for (const pattern of LEGAL_FORM_REMOVAL_PATTERNS) {
    normalized = normalized.replace(pattern, ' ');
  }

  // Step 2: Replace actual German umlauts/eszett with ASCII equivalents
  // This makes "förderbar" -> "foerderbar" (same as ASCII "foerderbar")
  normalized = normalized
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/Ä/g, 'ae')
    .replace(/Ö/g, 'oe')
    .replace(/Ü/g, 'ue');

  // Step 3: Convert to lowercase
  normalized = normalized.toLowerCase();

  // Step 4: Strip punctuation and normalize whitespace
  // Keep letters, digits, spaces
  normalized = normalized.replace(/[^a-z0-9\s]/g, ' ');
  normalized = normalized.replace(/\s+/g, ' ');

  // Step 5: Trim
  return normalized.trim();
}

// ── Levenshtein Similarity ────────────────────────────────────────────────────

/**
 * Computes Levenshtein edit distance between two strings.
 * Uses dynamic programming with O(n*m) time and O(n) space.
 */
function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,       // deletion
        curr[j - 1] + 1,   // insertion
        prev[j - 1] + cost // substitution
      );
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }

  return prev[b.length];
}

/**
 * Computes similarity score between two strings based on Levenshtein distance.
 * Returns a value in [0, 1] where 1.0 = identical.
 */
function stringSimilarity(a: string, b: string): number {
  if (a === b) return 1.0;
  if (a.length === 0 || b.length === 0) return 0.0;
  const maxLen = Math.max(a.length, b.length);
  const dist = levenshteinDistance(a, b);
  return 1 - dist / maxLen;
}

// ── Match Company in Results ──────────────────────────────────────────────────

/**
 * Picks the best matching SearchResult for a target company name + city.
 *
 * Scoring:
 * - Base similarity: Levenshtein similarity of normalized company names (0..1)
 * - City match bonus: +0.2 if result city contains target city (or vice versa)
 * - Exact normalized match: score = 1.0
 *
 * Returns the best match if score >= 0.6, otherwise null.
 * If multiple results score >= 0.9, prefers the one whose register type
 * matches the expected type for the legal form (GmbH -> HRB).
 *
 * @param targetName - The company name from our acquisition target list
 * @param targetCity - The company city from our acquisition target list
 * @param results - Search results from handelsregister.de
 */
export function matchCompanyInResults(
  targetName: string,
  targetCity: string,
  results: SearchResult[]
): SearchResult | null {
  if (results.length === 0) return null;

  const normalizedTarget = normalizeCompanyName(targetName);
  const normalizedCity = targetCity.toLowerCase().trim();

  // Determine expected register type from legal form in target name
  let expectedRegisterType: string | null = null;
  for (const { pattern, form } of LEGAL_FORM_PATTERNS) {
    if (pattern.test(targetName)) {
      // Reset lastIndex for global patterns
      pattern.lastIndex = 0;
      if (form === 'GmbH & Co. KG') {
        expectedRegisterType = 'HRA'; // KG entity
      } else if (form === 'GmbH' || form === 'AG' || form === 'UG') {
        expectedRegisterType = 'HRB';
      } else if (form === 'Partnerschaft') {
        expectedRegisterType = 'PR';
      }
      break;
    }
  }
  // Reset lastIndex for all patterns after use
  for (const { pattern } of LEGAL_FORM_PATTERNS) {
    pattern.lastIndex = 0;
  }

  interface ScoredResult {
    result: SearchResult;
    score: number;
  }

  const scored: ScoredResult[] = results.map((result) => {
    const normalizedResult = normalizeCompanyName(result.name);

    // Exact normalized match
    if (normalizedTarget === normalizedResult) {
      return { result, score: 1.0 };
    }

    // Levenshtein-based similarity
    let score = stringSimilarity(normalizedTarget, normalizedResult);

    // City match bonus
    if (result.city) {
      const resultCity = result.city.toLowerCase().trim();
      if (resultCity.includes(normalizedCity) || normalizedCity.includes(resultCity)) {
        score = Math.min(1.0, score + 0.2);
      }
    }

    return { result, score };
  });

  // Filter to candidates with score >= 0.6
  const candidates = scored.filter((s) => s.score >= 0.6);
  if (candidates.length === 0) return null;

  // Sort descending by score
  candidates.sort((a, b) => b.score - a.score);

  const topScore = candidates[0].score;

  // If multiple results score >= 0.9, prefer register type match
  if (expectedRegisterType !== null) {
    const highConfidenceCandidates = candidates.filter((s) => s.score >= 0.9);
    if (highConfidenceCandidates.length > 1) {
      const registerTypeMatch = highConfidenceCandidates.find(
        (s) => s.result.registerType === expectedRegisterType
      );
      if (registerTypeMatch) return registerTypeMatch.result;
    }
  }

  // Return highest-scoring result
  return candidates[0].result;
}
