import axios from 'axios';
import { config } from '../config/env.js';
import { MemoryCache } from '../utils/cache.js';
import { escapeOpenFdaTerm } from '../utils/sanitize.js';
import {
  getIndianSameGenericAlternatives,
  getIndianSpellingSuggestions,
  getIndianSuggestions,
  searchIndianDataset,
} from './indianDatasetService.js';
import { searchDailyMed } from './dailymedService.js';
import { queryGeminiMedicine } from './geminiService.js';

/**
 * Medicine API Service Layer
 * ---------------------------------------------------------------------------
 * 3-Layer Cascading Search Pipeline:
 *   Layer 1: Local Indian medicines dataset (CSV/JSON + Fuse.js fuzzy index)
 *   Layer 2: Public drug APIs (openFDA, NIH RxNorm, NLM DailyMed)
 *   Layer 3: Google Gemini API fallback (24-hour cache, graceful key check)
 */

const cache = new MemoryCache(config.cacheTtlMs);

const openFdaClient = axios.create({
  baseURL: config.openFdaBaseUrl,
  timeout: 10000,
});

const rxNormClient = axios.create({
  baseURL: config.rxNormBaseUrl,
  timeout: 10000,
});

/**
 * International-to-US generic/spelling alias map.
 */
const INTERNATIONAL_ALIAS_MAP = {
  paracetamol: 'acetaminophen',
  salbutamol: 'albuterol',
  adrenaline: 'epinephrine',
  noradrenaline: 'norepinephrine',
  lignocaine: 'lidocaine',
  frusemide: 'furosemide',
  pethidine: 'meperidine',
  glibenclamide: 'glyburide',
  amoxycillin: 'amoxicillin',
  isoprenaline: 'isoproterenol',
  cholecalciferol: 'vitamin d3',
  crocin: 'acetaminophen',
  dolo: 'acetaminophen',
  calpol: 'acetaminophen',
};

const DOSAGE_STRIP_REGEX =
  /\b(?:\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|%|iu|meq)?|tablets?|tabs?|capsules?|caps?|syrups?|drops?|gels?|creams?|ointments?|injections?|inj|suspensions?|solutions?|sr|xr|er|dr|mr|cr|ds|duo|plus|forte|max|extra)\b/gi;

/**
 * Clean user input, extracting parenthetical generic hint if user selected
 * an autocomplete label like "Rosave 5 (Rosuvastatin)".
 */
function parseSearchInput(rawInput) {
  const trimmed = rawInput.trim();
  const parenMatch = trimmed.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    return {
      primary: parenMatch[1].trim(),
      genericHint: parenMatch[2].trim(),
    };
  }
  return {
    primary: trimmed,
    genericHint: null,
  };
}

/**
 * Strip strength numbers and dosage-form words to produce a clean drug stem.
 * E.g. "dolo 650" -> "dolo", "pan 40" -> "pan", "rosave 5" -> "rosave"
 */
export function normalizeDrugName(name) {
  if (!name || typeof name !== 'string') return '';
  return name
    .replace(DOSAGE_STRIP_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function uniqueStrings(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const result = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    const key = trimmed.toLowerCase();
    if (trimmed && !seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }
  return result;
}

function cleanLabelText(rawField, prefixesToStrip = []) {
  if (!Array.isArray(rawField) || rawField.length === 0) return null;

  const joined = rawField
    .filter((item) => typeof item === 'string' && item.trim().length > 0)
    .join('\n\n')
    .trim();

  if (!joined) return null;

  let cleaned = joined
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  for (const prefix of prefixesToStrip) {
    const regex = new RegExp(`^${prefix}\\s*[:\\-]?\\s*`, 'i');
    cleaned = cleaned.replace(regex, '').trim();
  }

  cleaned = cleaned.replace(/^[,;:\s]+/, '').trim();
  return cleaned || null;
}

function selectBestLabelRecord(results = [], preferredTerm = '') {
  if (!Array.isArray(results) || results.length === 0) return null;

  const prefLower = preferredTerm.trim().toLowerCase();

  const scoreRecord = (rec) => {
    let score = 0;
    const openfda = rec.openfda || {};
    const brand0 = (openfda.brand_name?.[0] || '').toLowerCase();
    const generic0 = (openfda.generic_name?.[0] || '').toLowerCase();
    const subs = openfda.substance_name || [];

    // Strongly prefer single-ingredient / exact-name matches when user searched a single drug
    if (prefLower) {
      if (generic0 === prefLower || brand0 === prefLower) {
        score += 15;
      } else if (
        generic0.startsWith(prefLower) &&
        !generic0.includes(' and ')
      ) {
        score += 8;
      }
      if (subs.length === 1 && subs[0].toLowerCase() === prefLower) {
        score += 10;
      }
      if (
        !prefLower.includes(' ') &&
        (generic0.includes(' and ') || subs.length > 1)
      ) {
        score -= 8;
      }
    }

    if (openfda.brand_name?.length) score += 3;
    if (openfda.generic_name?.length) score += 3;
    if (openfda.manufacturer_name?.length) score += 2;
    if (openfda.substance_name?.length) score += 2;
    if (rec.indications_and_usage?.length) score += 3;
    if (rec.dosage_and_administration?.length) score += 3;
    if (rec.adverse_reactions?.length) score += 2;
    if (rec.warnings?.length || rec.warnings_and_cautions?.length) score += 2;
    if (rec.contraindications?.length) score += 1;
    if (rec.drug_interactions?.length) score += 1;
    if (rec.pregnancy?.length || rec.pregnancy_or_breast_feeding?.length) {
      score += 1;
    }
    if (rec.storage_and_handling?.length) score += 1;
    return score;
  };

  return [...results].sort((a, b) => scoreRecord(b) - scoreRecord(a))[0];
}

function extractStrength(record, rxStrengths = []) {
  const candidates = [
    cleanLabelText(record.dosage_forms_and_strengths, [
      'dosage\\s+forms\\s+and\\s+strengths',
    ]),
    cleanLabelText(record.active_ingredient, ['active\\s+ingredient(?:s)?']),
    Array.isArray(record.spl_product_data_elements)
      ? record.spl_product_data_elements.join(' ')
      : '',
  ].filter(Boolean);

  for (const text of candidates) {
    const matches = text.match(
      /\b\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*(?:mg|mcg|g|ml|%|iu|meq)(?:\s*\/\s*\d*(?:\.\d+)?\s*(?:ml|g|tablet|capsule|hr))?/gi
    );
    if (matches && matches.length > 0) {
      return uniqueStrings(matches).slice(0, 4).join(', ');
    }
  }

  if (rxStrengths.length > 0) {
    return rxStrengths.slice(0, 4).join(', ');
  }

  return null;
}

async function queryOpenFdaLabel(searchExpression, limit = 5) {
  const params = { search: searchExpression, limit };
  if (config.apiKey) {
    params.api_key = config.apiKey;
  }

  try {
    const response = await openFdaClient.get('', { params });
    const results = response.data?.results;
    return Array.isArray(results) && results.length > 0 ? results : [];
  } catch (error) {
    if (error.response?.status === 404) {
      return [];
    }
    throw error;
  }
}

async function resolveRxNormMetadata(name) {
  if (!name) return { rxcui: null, ingredientName: null, strengths: [] };

  try {
    const [drugsRes, rxcuiRes] = await Promise.allSettled([
      rxNormClient.get('/drugs.json', { params: { name } }),
      rxNormClient.get('/rxcui.json', { params: { name, search: 2 } }),
    ]);

    let rxcui = null;
    const strengths = [];
    let ingredientName = null;

    if (rxcuiRes.status === 'fulfilled') {
      const ids = rxcuiRes.value.data?.idGroup?.rxnormId;
      if (Array.isArray(ids) && ids.length > 0) {
        rxcui = ids[0];
      }
    }

    if (drugsRes.status === 'fulfilled') {
      const groups = drugsRes.value.data?.drugGroup?.conceptGroup || [];
      for (const group of groups) {
        const props = group.conceptProperties || [];
        for (const prop of props) {
          if (!rxcui && prop.rxcui) {
            rxcui = prop.rxcui;
          }
          if (prop.name) {
            const strengthMatch = prop.name.match(
              /\b\d+(?:\.\d+)?\s*(?:MG|MCG|G|ML|%)(?:\s*\/\s*\d*(?:\.\d+)?\s*(?:ML|G))?/gi
            );
            if (strengthMatch) {
              strengths.push(...strengthMatch);
            }
          }
        }
      }
    }

    if (rxcui) {
      try {
        const relatedRes = await rxNormClient.get(
          `/rxcui/${rxcui}/related.json?tty=IN+PIN`
        );
        const relGroups =
          relatedRes.data?.relatedGroup?.conceptGroup || [];
        for (const grp of relGroups) {
          const firstProp = grp.conceptProperties?.[0];
          if (firstProp?.name) {
            ingredientName = firstProp.name;
            break;
          }
        }
      } catch {
        // Best-effort ingredient lookup
      }
    }

    return {
      rxcui,
      ingredientName,
      strengths: uniqueStrings(strengths),
    };
  } catch {
    return { rxcui: null, ingredientName: null, strengths: [] };
  }
}

async function fetchRxNormSpellingSuggestions(query) {
  try {
    const response = await rxNormClient.get('/spellingsuggestions.json', {
      params: { name: query },
    });
    const list = response.data?.suggestionGroup?.suggestionList?.suggestion;
    return Array.isArray(list) ? uniqueStrings(list) : [];
  } catch {
    return [];
  }
}

/**
 * Query openFDA across candidate terms (original, normalized, alias, generic).
 */
async function searchOpenFdaLayer(candidateTerms) {
  let matchedResults = [];
  let matchedTerm = null;

  for (const term of candidateTerms) {
    const escaped = escapeOpenFdaTerm(term);
    if (!escaped || escaped.length < 2) continue;

    let hits = await queryOpenFdaLabel(
      `openfda.brand_name:"${escaped}" openfda.generic_name:"${escaped}"`,
      10
    );

    if (hits.length === 0) {
      hits = await queryOpenFdaLabel(
        `openfda.substance_name:"${escaped}" active_ingredient:"${escaped}"`,
        10
      );
    }

    if (hits.length > 0) {
      const candidateBest = selectBestLabelRecord(hits, term);
      const hasStandardMetadata = Boolean(
        candidateBest?.openfda?.generic_name?.length &&
          candidateBest?.openfda?.manufacturer_name?.length
      );

      if (matchedResults.length === 0 || hasStandardMetadata) {
        matchedResults = hits;
        matchedTerm = term;
      }

      if (hasStandardMetadata) {
        break;
      }
    }
  }

  if (matchedResults.length === 0) return null;

  const record = selectBestLabelRecord(matchedResults, matchedTerm || '');
  const openfda = record?.openfda || {};
  const brandNames = uniqueStrings(openfda.brand_name);
  const genericNames = uniqueStrings(openfda.generic_name);
  const substanceNames = uniqueStrings(openfda.substance_name);
  const manufacturers = uniqueStrings(openfda.manufacturer_name);
  const pharmClasses = uniqueStrings(openfda.pharm_class_epc);

  const warnings =
    cleanLabelText(record.warnings, ['warnings(?:\\s+and\\s+precautions)?']) ||
    cleanLabelText(record.warnings_and_cautions, [
      'warnings\\s+and\\s+precautions',
    ]) ||
    cleanLabelText(record.precautions, ['precautions']) ||
    cleanLabelText(record.boxed_warning, ['boxed\\s+warning']);

  const pregnancyParts = [
    cleanLabelText(record.pregnancy, ['pregnancy']),
    cleanLabelText(record.pregnancy_or_breast_feeding, [
      'pregnancy\\s+or\\s+breast-?feeding',
    ]),
    cleanLabelText(record.nursing_mothers, ['nursing\\s+mothers']),
    cleanLabelText(record.lactation, ['lactation']),
  ].filter(Boolean);

  return {
    source: 'openFDA',
    matchedTerm,
    brand: brandNames[0] || null,
    allBrands: brandNames.slice(0, 5),
    generic: genericNames[0] || substanceNames[0] || null,
    activeIngredients:
      substanceNames.length > 0 ? substanceNames : genericNames,
    strength: extractStrength(record),
    category: pharmClasses[0] || null,
    uses:
      cleanLabelText(record.indications_and_usage, [
        'indications\\s+and\\s+usage',
        'uses',
      ]) || cleanLabelText(record.purpose, ['purpose']),
    dosage: cleanLabelText(record.dosage_and_administration, [
      'dosage\\s+and\\s+administration',
      'directions',
    ]),
    sideEffects: cleanLabelText(record.adverse_reactions, [
      'adverse\\s+reactions',
    ]),
    warnings,
    contraindications: cleanLabelText(record.contraindications, [
      'contraindications',
    ]),
    drugInteractions: cleanLabelText(record.drug_interactions, [
      'drug\\s+interactions',
    ]),
    pregnancyBreastfeeding:
      pregnancyParts.length > 0
        ? uniqueStrings(pregnancyParts).join('\n\n')
        : null,
    storage: cleanLabelText(record.storage_and_handling, [
      'storage\\s+and\\s+handling',
    ]),
    manufacturer: manufacturers.length > 0 ? manufacturers.join(', ') : null,
    rxcui: openfda.rxcui?.[0] || null,
  };
}

/**
 * Query DailyMed across candidate terms (original, normalized, generic).
 */
async function searchDailyMedLayer(candidateTerms) {
  for (const term of candidateTerms) {
    if (!term || term.length < 2) continue;
    const result = await searchDailyMed(term);
    if (result) {
      return result;
    }
  }
  return null;
}

/**
 * Count how many clinical monograph sections have meaningful content.
 */
function countClinicalSections(obj) {
  if (!obj) return 0;
  const keys = [
    'uses',
    'dosage',
    'sideEffects',
    'warnings',
    'contraindications',
    'drugInteractions',
    'pregnancyBreastfeeding',
    'storage',
  ];
  return keys.filter((k) => typeof obj[k] === 'string' && obj[k].trim().length > 10)
    .length;
}

/**
 * Pick the first non-empty string across ordered layers.
 */
function pickFirst(layers, key) {
  for (const layer of layers) {
    if (!layer) continue;
    const val = layer[key];
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  }
  return null;
}

/**
 * Merge records from Layer 1, Layer 2 (openFDA & DailyMed), and Layer 3 (Gemini)
 * into a single normalized Medinfo response.
 */
function mergeMedicineLayers({
  rawQuery,
  primaryQuery,
  localHit,
  openFdaData,
  dailyMedData,
  geminiData,
  rxMeta,
}) {
  const localData = localHit?.record || null;
  const isLocalBrandMatch = Boolean(
    localData &&
      localHit.matchType !== 'exact-generic' &&
      localData.generic?.toLowerCase() !== primaryQuery.toLowerCase()
  );

  // Order metadata priority: local brand identity wins for brand queries (e.g. Dolo 650, Rosave 5);
  // public drug APIs lead for international generic queries (e.g. Ibuprofen, Metformin).
  const identityOrder = isLocalBrandMatch
    ? [localData, openFdaData, dailyMedData, geminiData]
    : [openFdaData, dailyMedData, localData, geminiData];

  // Clinical monograph priority: curated local -> openFDA -> DailyMed -> Gemini AI
  const clinicalOrder = [localData, openFdaData, dailyMedData, geminiData];

  const contributingSources = [];
  if (localData) contributingSources.push('local-india');
  if (openFdaData) contributingSources.push('openFDA');
  if (dailyMedData) contributingSources.push('dailymed');
  if (geminiData) contributingSources.push('ai-generated');

  let source = 'none';
  if (contributingSources.length === 1) {
    source = contributingSources[0];
  } else if (contributingSources.length > 1) {
    source = 'merged';
  }

  const brandName = pickFirst(identityOrder, 'brand');
  const genericName = pickFirst(identityOrder, 'generic') || rxMeta?.ingredientName || null;
  const displayName =
    (isLocalBrandMatch ? localData?.brand : null) ||
    brandName ||
    genericName ||
    primaryQuery;

  const activeIngredients = uniqueStrings([
    ...(localData?.activeIngredients || []),
    ...(openFdaData?.activeIngredients || []),
    ...(dailyMedData?.activeIngredients || []),
    ...(geminiData?.activeIngredients || []),
  ]);

  if (activeIngredients.length === 0 && genericName) {
    activeIngredients.push(genericName);
  }

  const strength =
    pickFirst(identityOrder, 'strength') ||
    (rxMeta?.strengths?.length ? rxMeta.strengths.slice(0, 4).join(', ') : null);

  return {
    query: rawQuery,
    name: {
      brand: brandName,
      generic: genericName,
      display: displayName,
      allBrands: openFdaData?.allBrands || (brandName ? [brandName] : []),
    },
    activeIngredients,
    strength,
    category: pickFirst(identityOrder, 'category'),
    uses: pickFirst(clinicalOrder, 'uses'),
    dosage: pickFirst(clinicalOrder, 'dosage'),
    sideEffects: pickFirst(clinicalOrder, 'sideEffects'),
    warnings: pickFirst(clinicalOrder, 'warnings'),
    contraindications: pickFirst(clinicalOrder, 'contraindications'),
    drugInteractions: pickFirst(clinicalOrder, 'drugInteractions'),
    pregnancyBreastfeeding: pickFirst(clinicalOrder, 'pregnancyBreastfeeding'),
    storage: pickFirst(clinicalOrder, 'storage'),
    manufacturer: pickFirst(identityOrder, 'manufacturer'),
    rxcui: rxMeta?.rxcui || openFdaData?.rxcui || null,
    resolvedFrom:
      openFdaData?.matchedTerm &&
      openFdaData.matchedTerm.toLowerCase() !== primaryQuery.toLowerCase()
        ? openFdaData.matchedTerm
        : null,
    source,
    sourceDetails: contributingSources,
    aiAssisted: contributingSources.includes('ai-generated'),
    aiAlternatives: geminiData?.alternatives || [],
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * 3-Layer Cascading Medicine Search Pipeline.
 */
export async function searchMedicine(rawQuery) {
  const { primary: primaryQuery, genericHint } = parseSearchInput(rawQuery);
  const cacheKey = `search:${primaryQuery.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const strippedQuery = normalizeDrugName(primaryQuery);
  const lowerPrimary = primaryQuery.toLowerCase();
  const lowerStripped = strippedQuery.toLowerCase();

  // ---------------- LAYER 1: Local Indian Dataset ----------------
  let localHit = searchIndianDataset(primaryQuery);
  if (!localHit && strippedQuery && strippedQuery.length >= 2) {
    localHit = searchIndianDataset(strippedQuery);
  }

  const localGeneric = localHit?.record?.generic || genericHint || null;
  const localGenericBase = localGeneric
    ? localGeneric.split(/[+(]/)[0].trim()
    : null;

  // Build candidate terms for Layer 2
  const aliasPrimary = INTERNATIONAL_ALIAS_MAP[lowerPrimary] || null;
  const aliasStripped = INTERNATIONAL_ALIAS_MAP[lowerStripped] || null;
  const aliasLocalGeneric = localGenericBase
    ? INTERNATIONAL_ALIAS_MAP[localGenericBase.toLowerCase()] || null
    : null;

  const rxLookupTerm =
    aliasLocalGeneric ||
    localGenericBase ||
    aliasPrimary ||
    aliasStripped ||
    strippedQuery ||
    primaryQuery;

  const rxMeta = await resolveRxNormMetadata(rxLookupTerm);

  const layer2Candidates = uniqueStrings([
    primaryQuery,
    strippedQuery,
    aliasPrimary,
    aliasStripped,
    localGenericBase,
    aliasLocalGeneric,
    rxMeta.ingredientName,
  ]).filter((t) => t && t.length >= 2);

  // ---------------- LAYER 2: Public Drug APIs (openFDA + DailyMed) ----------------
  let openFdaData = null;
  try {
    openFdaData = await searchOpenFdaLayer(layer2Candidates);
  } catch (err) {
    console.warn(`[Medinfo Layer 2] openFDA error: ${err.message}`);
  }

  // Query DailyMed if openFDA found nothing or is missing key clinical sections
  let dailyMedData = null;
  const openFdaSections = countClinicalSections(openFdaData);
  if (!openFdaData || openFdaSections < 4) {
    dailyMedData = await searchDailyMedLayer(layer2Candidates.slice(0, 4));
  }

  // Check if Layers 1 + 2 together already have sufficient data
  const preliminaryMerged = mergeMedicineLayers({
    rawQuery,
    primaryQuery,
    localHit,
    openFdaData,
    dailyMedData,
    geminiData: null,
    rxMeta,
  });

  const preliminaryHasEntity = Boolean(localHit || openFdaData || dailyMedData);
  const preliminaryClinicalCount = countClinicalSections(preliminaryMerged);

  // ---------------- LAYER 3: Google Gemini AI Fallback ----------------
  // Only run Layer 3 when Layers 1 and 2 returned nothing OR very little clinical data (< 2 sections)
  let geminiData = null;
  let geminiExplicitNotFound = false;

  if (!preliminaryHasEntity || preliminaryClinicalCount < 2) {
    const aiTarget =
      localHit?.record?.brand && localHit.record.generic
        ? `${localHit.record.brand} (${localHit.record.generic})`
        : primaryQuery;

    const geminiResult = await queryGeminiMedicine(aiTarget);
    if (geminiResult.available) {
      if (geminiResult.found === false) {
        geminiExplicitNotFound = true;
      } else if (geminiResult.found && geminiResult.data) {
        geminiData = geminiResult.data;
      }
    }
  }

  const finalHasEntity = Boolean(
    localHit || openFdaData || dailyMedData || geminiData
  );

  if (!finalHasEntity || (geminiExplicitNotFound && !preliminaryHasEntity)) {
    const [rxSpelling, localSpelling] = await Promise.all([
      fetchRxNormSpellingSuggestions(primaryQuery),
      Promise.resolve(getIndianSpellingSuggestions(primaryQuery, 4)),
    ]);

    return {
      found: false,
      suggestions: uniqueStrings([...localSpelling, ...rxSpelling]).slice(0, 6),
    };
  }

  const merged = mergeMedicineLayers({
    rawQuery,
    primaryQuery,
    localHit,
    openFdaData,
    dailyMedData,
    geminiData,
    rxMeta,
  });

  // Pre-build merged alternatives (local same-generic + RxNorm + AI)
  const mergedAlternatives = await getAlternatives(
    merged.name.display,
    merged.name.generic,
    merged.aiAlternatives
  );
  merged.alternatives = mergedAlternatives.alternatives;

  const payload = {
    found: true,
    medicine: merged,
  };

  // Cache merged results (24h if AI-generated/assisted, 10 min otherwise)
  const ttl = merged.aiAssisted ? config.aiCacheTtlMs : config.cacheTtlMs;
  cache.set(cacheKey, payload, ttl);

  return { ...payload, cached: false };
}

/**
 * Autocomplete suggestions: Local Indian dataset first ("Brand (Generic)"),
 * followed by RxNorm and openFDA prefix fallback.
 */
export async function getSuggestions(rawQuery) {
  const cacheKey = `suggestions:${rawQuery.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const lowerQuery = rawQuery.toLowerCase();

  // 1. Local Indian dataset first ("Rosave 5 (Rosuvastatin)")
  const localSuggestions = getIndianSuggestions(rawQuery, 5);
  const collected = [...localSuggestions];

  // Include international alias match
  for (const [alias] of Object.entries(INTERNATIONAL_ALIAS_MAP)) {
    if (alias.startsWith(lowerQuery)) {
      collected.push(alias.charAt(0).toUpperCase() + alias.slice(1));
    }
  }

  // 2. RxNorm spelling + approximate term suggestions
  const [spellingRes, approxRes] = await Promise.allSettled([
    rxNormClient.get('/spellingsuggestions.json', { params: { name: rawQuery } }),
    rxNormClient.get('/approximateTerm.json', {
      params: { term: rawQuery, maxEntries: 6 },
    }),
  ]);

  if (spellingRes.status === 'fulfilled') {
    const suggestions =
      spellingRes.value.data?.suggestionGroup?.suggestionList?.suggestion;
    if (Array.isArray(suggestions)) {
      collected.push(...suggestions);
    }
  }

  if (approxRes.status === 'fulfilled') {
    const candidates =
      approxRes.value.data?.approximateGroup?.candidate || [];
    for (const candidate of candidates) {
      if (candidate?.name) {
        const cleanName = candidate.name.split(/\s+\d/)[0]?.trim();
        if (cleanName && cleanName.length <= 45) {
          collected.push(cleanName);
        }
      }
    }
  }

  // 3. openFDA prefix fallback when direct matches are sparse
  const directMatches = uniqueStrings(collected).filter((item) =>
    item.toLowerCase().includes(lowerQuery)
  ).length;

  if (directMatches < 4 && rawQuery.length >= 3) {
    const escaped = escapeOpenFdaTerm(rawQuery);
    try {
      const fdaHits = await queryOpenFdaLabel(
        `openfda.brand_name:${escaped}* openfda.generic_name:${escaped}*`,
        6
      );
      for (const rec of fdaHits) {
        const brand = rec.openfda?.brand_name?.[0];
        const generic = rec.openfda?.generic_name?.[0];
        if (brand && brand.toLowerCase().includes(lowerQuery)) {
          collected.push(brand);
        }
        if (generic && generic.toLowerCase().includes(lowerQuery)) {
          collected.push(generic);
        }
      }
    } catch {
      // Ignore autocomplete fallback failures
    }
  }

  const formatted = uniqueStrings(collected).map((item) =>
    item === item.toUpperCase() || item === item.toLowerCase()
      ? item.toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase())
      : item
  );

  // Keep local "Brand (Generic)" suggestions first, then sort external matches by prefix
  const localSet = new Set(localSuggestions.map((s) => s.toLowerCase()));
  const sorted = uniqueStrings(formatted).sort((a, b) => {
    const aLocal = localSet.has(a.toLowerCase()) ? 0 : 1;
    const bLocal = localSet.has(b.toLowerCase()) ? 0 : 1;
    if (aLocal !== bLocal) return aLocal - bLocal;

    const al = a.toLowerCase();
    const bl = b.toLowerCase();
    const aStarts = al.startsWith(lowerQuery) ? 0 : al.includes(lowerQuery) ? 1 : 2;
    const bStarts = bl.startsWith(lowerQuery) ? 0 : bl.includes(lowerQuery) ? 1 : 2;
    return aStarts - bStarts;
  });

  const result = {
    query: rawQuery,
    suggestions: sorted.slice(0, 8),
  };

  cache.set(cacheKey, result);
  return result;
}

/**
 * Fetch RxNorm related brand & generic alternatives.
 */
async function getRxNormAlternatives(lookupName) {
  try {
    const aliasTerm =
      INTERNATIONAL_ALIAS_MAP[lookupName.toLowerCase()] || lookupName;

    let primaryRxcui = null;
    let ingredientRxcui = null;

    const [rxcuiRes, drugsRes] = await Promise.allSettled([
      rxNormClient.get('/rxcui.json', { params: { name: aliasTerm, search: 2 } }),
      rxNormClient.get('/drugs.json', { params: { name: aliasTerm } }),
    ]);

    if (rxcuiRes.status === 'fulfilled') {
      primaryRxcui = rxcuiRes.value.data?.idGroup?.rxnormId?.[0] || null;
    }

    if (!primaryRxcui && drugsRes.status === 'fulfilled') {
      const groups = drugsRes.value.data?.drugGroup?.conceptGroup || [];
      for (const grp of groups) {
        const props = grp.conceptProperties || [];
        const singleProp =
          props.find((p) => p?.name && !p.name.includes(' / ')) || props[0];
        if (singleProp?.rxcui) {
          primaryRxcui = singleProp.rxcui;
          if (grp.tty === 'IN') {
            ingredientRxcui = singleProp.rxcui;
          }
          break;
        }
      }
    }

    if (!primaryRxcui) return { rxcui: null, alternatives: [] };

    if (!ingredientRxcui) {
      try {
        const inRes = await rxNormClient.get(
          `/rxcui/${primaryRxcui}/related.json?tty=IN`
        );
        const inGroups = inRes.data?.relatedGroup?.conceptGroup || [];
        for (const grp of inGroups) {
          const props = grp.conceptProperties || [];
          const matchingProp =
            props.find((p) => p?.name?.toLowerCase() === aliasTerm.toLowerCase()) ||
            props[0];
          if (matchingProp?.rxcui) {
            ingredientRxcui = matchingProp.rxcui;
            break;
          }
        }
      } catch {
        // Continue with primaryRxcui
      }
    }

    const targetRxcui = ingredientRxcui || primaryRxcui;
    const relatedRes = await rxNormClient.get(
      `/rxcui/${targetRxcui}/related.json?tty=SBD+SCD+BN+IN`
    );

    const conceptGroups = relatedRes.data?.relatedGroup?.conceptGroup || [];
    const lowerInput = lookupName.toLowerCase();
    const lowerAlias = aliasTerm.toLowerCase();
    const seenNames = new Set([lowerInput, lowerAlias]);

    const singleBrands = [];
    const singleGenerics = [];
    const otherAlts = [];

    const orderedGroups = [...conceptGroups].sort((a, b) => {
      const order = { SBD: 1, SCD: 2, BN: 3, IN: 4 };
      return (order[a.tty] || 9) - (order[b.tty] || 9);
    });

    for (const grp of orderedGroups) {
      const tty = grp.tty;
      for (const prop of grp.conceptProperties || []) {
        if (!prop?.name || !prop?.rxcui) continue;
        const isCombination = prop.name.includes(' / ');
        const bracketMatch = prop.name.match(/\[([^\]]+)\]/);
        const cleanName =
          tty === 'SBD' && bracketMatch
            ? bracketMatch[1].trim()
            : prop.name.trim();

        const key = cleanName.toLowerCase();
        if (seenNames.has(key)) continue;
        if (prop.name.length > 75 && tty !== 'SBD') continue;

        seenNames.add(key);

        const item = {
          rxcui: prop.rxcui,
          name: cleanName,
          fullName: prop.name.trim(),
          tty,
          typeLabel:
            tty === 'BN'
              ? 'Brand Name'
              : tty === 'SBD'
              ? 'Branded Drug'
              : tty === 'SCD'
              ? 'Generic Formulation'
              : 'Alternative',
          source: 'rxnorm',
        };

        if (!isCombination && tty === 'SBD') {
          singleBrands.push(item);
        } else if (!isCombination && tty === 'SCD') {
          singleGenerics.push(item);
        } else if (tty === 'BN' || !isCombination) {
          otherAlts.push(item);
        }
      }
    }

    return {
      rxcui: targetRxcui,
      alternatives: [
        ...singleBrands.slice(0, 6),
        ...singleGenerics.slice(0, 3),
        ...otherAlts.slice(0, 3),
      ],
    };
  } catch {
    return { rxcui: null, alternatives: [] };
  }
}

/**
 * Combined Alternatives:
 * Same-generic brands from local Indian dataset + RxNorm related brands + AI alternatives, deduplicated.
 */
export async function getAlternatives(
  rawName,
  explicitGeneric = null,
  aiAlternatives = []
) {
  const { primary } = parseSearchInput(rawName);
  const cacheKey = `alternatives:${primary.toLowerCase()}:${(explicitGeneric || '').toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && (!aiAlternatives || aiAlternatives.length === 0)) {
    return cached;
  }

  // Resolve generic from local dataset if not supplied
  let genericName = explicitGeneric;
  if (!genericName) {
    const localHit =
      searchIndianDataset(primary) ||
      searchIndianDataset(normalizeDrugName(primary));
    genericName = localHit?.record?.generic || null;
  }

  const localAlts = genericName
    ? getIndianSameGenericAlternatives(genericName, primary, 8)
    : [];

  const rxLookupRaw = genericName
    ? normalizeDrugName(genericName.split(/[+(]/)[0].trim()) ||
      genericName.split(/[+(]/)[0].trim()
    : normalizeDrugName(primary) || primary;
  const rxLookup = rxLookupRaw
    .replace(
      /\b(?:hydrochloride|sodium|trihydrate|maleate|tartrate|potassium|calcium|succinate|fumarate|mesylate|besylate)\b/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();

  const rxRes = await getRxNormAlternatives(rxLookup);

  // Merge and deduplicate across Local Indian -> RxNorm -> AI
  const seen = new Set([primary.toLowerCase()]);
  const merged = [];

  for (const item of [
    ...localAlts,
    ...(rxRes.alternatives || []),
    ...(Array.isArray(aiAlternatives) ? aiAlternatives : []),
  ]) {
    if (!item?.name) continue;
    const key = item.name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= 14) break;
  }

  const result = {
    name: primary,
    rxcui: rxRes.rxcui,
    alternatives: merged,
  };

  cache.set(cacheKey, result);
  return result;
}
