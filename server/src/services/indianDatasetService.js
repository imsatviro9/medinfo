import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'csv-parse/sync';
import Fuse from 'fuse.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');
const CSV_PATH = path.join(DATA_DIR, 'indian_medicines.csv');
const JSON_PATH = path.join(DATA_DIR, 'indian_medicines.json');

let datasetRecords = [];
let fuseIndex = null;
let looseFuseIndex = null;
let datasetFormat = 'none';

/**
 * Clean composition string like "Rosuvastatin (5mg)" -> { generic: "Rosuvastatin", strength: "5mg" }
 */
function parseComposition(comp1 = '', comp2 = '') {
  const parts = [comp1, comp2]
    .map((c) => (typeof c === 'string' ? c.trim() : ''))
    .filter(Boolean);

  if (parts.length === 0) {
    return { generic: null, activeIngredients: [], strength: null };
  }

  const generics = [];
  const strengths = [];

  for (const part of parts) {
    const parenMatch = part.match(/^(.+?)\s*\(([^)]+)\)\s*$/);
    if (parenMatch) {
      generics.push(parenMatch[1].trim());
      strengths.push(parenMatch[2].trim());
    } else {
      generics.push(part);
    }
  }

  return {
    generic: generics.join(' + '),
    activeIngredients: parts,
    strength: strengths.length > 0 ? strengths.join(' / ') : null,
  };
}

/**
 * Normalize a raw CSV or JSON row into a standard local medicine record.
 */
function normalizeRow(raw) {
  if (!raw || typeof raw !== 'object') return null;

  // Skip discontinued items from Kaggle dataset
  if (
    typeof raw.Is_discontinued === 'string' &&
    raw.Is_discontinued.trim().toUpperCase() === 'TRUE'
  ) {
    return null;
  }

  const brand = (raw.brand || raw.name || raw.medicine_name || '').trim();
  if (!brand) return null;

  const compParsed = parseComposition(
    raw.short_composition1 || raw.salt_composition || '',
    raw.short_composition2 || ''
  );

  const generic =
    (raw.generic || compParsed.generic || '').trim() || null;

  const activeIngredients = Array.isArray(raw.activeIngredients)
    ? raw.activeIngredients.filter(Boolean)
    : compParsed.activeIngredients;

  const strength =
    (raw.strength || compParsed.strength || '').trim() || null;

  const manufacturer =
    (raw.manufacturer || raw.manufacturer_name || '').trim() || null;

  return {
    brand,
    generic,
    activeIngredients,
    strength,
    category: (raw.category || raw.type || '').trim() || null,
    manufacturer,
    packSize: (raw.packSize || raw.pack_size_label || '').trim() || null,
    price: raw['price(₹)'] || raw.price || null,
    uses: (raw.uses || raw.medicine_desc || '').trim() || null,
    dosage: (raw.dosage || '').trim() || null,
    sideEffects: (raw.sideEffects || raw.side_effects || '').trim() || null,
    warnings: (raw.warnings || '').trim() || null,
    contraindications: (raw.contraindications || '').trim() || null,
    drugInteractions:
      (raw.drugInteractions || raw.interactions || raw.drug_interactions || '')
        .trim() || null,
    pregnancyBreastfeeding:
      (raw.pregnancyBreastfeeding || raw.pregnancy || '').trim() || null,
    storage: (raw.storage || '').trim() || null,
  };
}

/**
 * Build Fuse.js indexes once at startup.
 */
function buildFuseIndexes(records) {
  fuseIndex = new Fuse(records, {
    keys: [
      { name: 'brand', weight: 0.7 },
      { name: 'generic', weight: 0.3 },
    ],
    threshold: 0.3,
    includeScore: true,
    ignoreLocation: true,
    minMatchCharLength: 2,
  });

  looseFuseIndex = new Fuse(records, {
    keys: [
      { name: 'brand', weight: 0.7 },
      { name: 'generic', weight: 0.3 },
    ],
    threshold: 0.45,
    includeScore: true,
    ignoreLocation: true,
    minMatchCharLength: 3,
  });
}

/**
 * Load Indian medicines from CSV (preferred) or JSON fallback at startup.
 */
export function initIndianDataset() {
  try {
    if (fs.existsSync(CSV_PATH)) {
      const csvContent = fs.readFileSync(CSV_PATH, 'utf8');
      const rawRows = parse(csvContent, {
        columns: true,
        skip_empty_lines: true,
        trim: true,
        bom: true,
        relax_quotes: true,
        relax_column_count: true,
      });

      datasetRecords = rawRows.map(normalizeRow).filter(Boolean);
      datasetFormat = 'csv';
      buildFuseIndexes(datasetRecords);
      console.log(
        `[Medinfo Dataset] Loaded ${datasetRecords.length} records from indian_medicines.csv`
      );
      return;
    }

    if (fs.existsSync(JSON_PATH)) {
      const jsonContent = fs.readFileSync(JSON_PATH, 'utf8');
      const rawRows = JSON.parse(jsonContent);
      datasetRecords = Array.isArray(rawRows)
        ? rawRows.map(normalizeRow).filter(Boolean)
        : [];
      datasetFormat = 'json';
      buildFuseIndexes(datasetRecords);
      console.log(
        `[Medinfo Dataset] indian_medicines.csv not found; loaded ${datasetRecords.length} records from indian_medicines.json`
      );
      return;
    }

    datasetRecords = [];
    datasetFormat = 'none';
    console.warn(
      '[Medinfo Dataset] Neither indian_medicines.csv nor indian_medicines.json found in server/data. Layer 1 skipped.'
    );
  } catch (error) {
    datasetRecords = [];
    datasetFormat = 'error';
    console.error(
      `[Medinfo Dataset] Failed to load Indian medicines dataset: ${error.message}`
    );
  }
}

/**
 * Search the local Indian dataset using exact match first, then Fuse.js (threshold 0.3).
 */
export function searchIndianDataset(query) {
  if (!fuseIndex || datasetRecords.length === 0 || !query) return null;

  const cleaned = query.trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  // 1. Exact brand match or exact generic match
  const exactBrand = datasetRecords.find(
    (r) => r.brand.toLowerCase() === lower
  );
  if (exactBrand) {
    return { record: exactBrand, score: 0, matchType: 'exact-brand' };
  }

  const exactGeneric = datasetRecords.find(
    (r) => r.generic && r.generic.toLowerCase() === lower
  );
  if (exactGeneric) {
    return { record: exactGeneric, score: 0.01, matchType: 'exact-generic' };
  }

  // 2. Fuse.js fuzzy search (threshold 0.3)
  const hits = fuseIndex.search(cleaned, { limit: 5 });
  if (hits.length === 0) return null;

  // Prefer the best score, breaking ties by richer clinical description
  const best = hits.sort((a, b) => {
    const scoreDiff = (a.score ?? 1) - (b.score ?? 1);
    if (Math.abs(scoreDiff) > 0.05) return scoreDiff;
    const aRich = a.item.uses ? 1 : 0;
    const bRich = b.item.uses ? 1 : 0;
    return bRich - aRich;
  })[0];

  return {
    record: best.item,
    score: best.score ?? 0.3,
    matchType: 'fuzzy',
  };
}

/**
 * Autocomplete suggestions formatted as "Brand (Generic)" from local dataset.
 */
export function getIndianSuggestions(query, limit = 5) {
  if (!fuseIndex || datasetRecords.length === 0 || !query) return [];

  const hits = fuseIndex.search(query.trim(), { limit: limit * 2 });
  const seen = new Set();
  const formatted = [];

  for (const hit of hits) {
    const { brand, generic } = hit.item;
    const label = generic ? `${brand} (${generic})` : brand;
    const key = label.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      formatted.push(label);
    }
    if (formatted.length >= limit) break;
  }

  return formatted;
}

/**
 * Looser spelling suggestions ("Did you mean...?") from local dataset.
 */
export function getIndianSpellingSuggestions(query, limit = 4) {
  if (!looseFuseIndex || datasetRecords.length === 0 || !query) return [];

  const hits = looseFuseIndex.search(query.trim(), { limit: limit * 2 });
  const seen = new Set();
  const suggestions = [];

  for (const hit of hits) {
    const name = hit.item.brand;
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      suggestions.push(name);
    }
    if (suggestions.length >= limit) break;
  }

  return suggestions;
}

const SYNONYM_EQUIVALENTS = {
  acetaminophen: ['paracetamol'],
  paracetamol: ['acetaminophen'],
  albuterol: ['salbutamol'],
  salbutamol: ['albuterol'],
  epinephrine: ['adrenaline'],
  adrenaline: ['epinephrine'],
  furosemide: ['frusemide'],
  frusemide: ['furosemide'],
  lidocaine: ['lignocaine'],
  lignocaine: ['lidocaine'],
};

/**
 * Find same-generic brands in the local Indian dataset for Alternatives.
 */
export function getIndianSameGenericAlternatives(
  genericName,
  excludeBrand = '',
  limit = 8
) {
  if (!genericName || datasetRecords.length === 0) return [];

  // Extract base generic (e.g. "Paracetamol (Acetaminophen)" or "METFORMIN ER 500 MG" -> "metformin")
  const baseGeneric = genericName
    .split(/[+(]/)[0]
    .replace(
      /\b(?:\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|%|iu)?|hydrochloride|hcl|sodium|trihydrate|maleate|tartrate|potassium|er|sr|xr|dr)\b/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!baseGeneric || baseGeneric.length < 3) return [];

  const searchTerms = [
    baseGeneric,
    ...(SYNONYM_EQUIVALENTS[baseGeneric] || []),
  ];

  const excludeLower = excludeBrand.trim().toLowerCase();
  const seen = new Set([excludeLower]);
  const results = [];

  for (const rec of datasetRecords) {
    if (!rec.generic) continue;
    const recBase = rec.generic.split(/[+(]/)[0].trim().toLowerCase();
    const recGenericLower = rec.generic.toLowerCase();
    const recIngText = (rec.activeIngredients || []).join(' ').toLowerCase();

    const matches = searchTerms.some(
      (term) =>
        recBase === term ||
        recGenericLower.includes(term) ||
        recIngText.includes(term)
    );
    if (!matches) continue;

    const brandKey = rec.brand.toLowerCase();
    if (seen.has(brandKey)) continue;
    seen.add(brandKey);

    results.push({
      name: rec.brand,
      fullName: `${rec.brand}${rec.generic ? ` (${rec.generic})` : ''}`,
      typeLabel: 'Indian Brand',
      source: 'local-india',
    });

    if (results.length >= limit) break;
  }

  return results;
}

export function getIndianDatasetStatus() {
  return {
    format: datasetFormat,
    count: datasetRecords.length,
  };
}
