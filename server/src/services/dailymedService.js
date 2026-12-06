import axios from 'axios';
import { config } from '../config/env.js';

const dailyMedClient = axios.create({
  baseURL: config.dailyMedBaseUrl,
  timeout: 9000,
});

const LOINC_CODES = {
  uses: ['34067-9', '55105-1'],
  dosage: ['34068-7'],
  sideEffects: ['34084-4'],
  warnings: ['34071-1', '43685-7', '50569-3', '50568-5', '50566-9'],
  contraindications: ['34070-3', '50570-1'],
  drugInteractions: ['34073-7'],
  pregnancy: ['42228-7', '53414-9', '77290-5', '34080-2'],
  storage: ['44425-7'],
  activeIngredient: ['55106-9'],
};

function decodeXmlEntities(text) {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#160;|&nbsp;/g, ' ');
}

function stripXmlTags(xmlFragment) {
  if (!xmlFragment) return '';
  return decodeXmlEntities(
    xmlFragment
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:paragraph|item|p|tr|title)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extract plain text for the first matching LOINC section code from SPL XML.
 */
function extractSectionByCodes(xml, codes = []) {
  for (const code of codes) {
    const regex = new RegExp(
      `<section[^>]*>[\\s\\S]*?<code[^>]*code="${code}"[^>]*>[\\s\\S]*?(?:<text[^>]*>([\\s\\S]*?)<\\/text>)[\\s\\S]*?<\\/section>`,
      'i'
    );
    const match = xml.match(regex);
    if (match?.[1]) {
      const text = stripXmlTags(match[1]);
      if (text && text.length > 5) {
        return text;
      }
    }
  }
  return null;
}

/**
 * Parse a DailyMed SPL title such as:
 * "ADVIL (IBUPROFEN) TABLET [PFIZER]" -> { brand, generic, manufacturer }
 */
function parseDailyMedTitle(title = '') {
  const mfgMatch = title.match(/\[([^\]]+)\]\s*$/);
  const manufacturer = mfgMatch ? mfgMatch[1].trim() : null;
  const withoutMfg = title.replace(/\[[^\]]+\]\s*$/, '').trim();

  const genericMatch = withoutMfg.match(/\(([^)]+)\)/);
  const generic = genericMatch ? genericMatch[1].trim() : null;

  const brand = withoutMfg.split('(')[0]?.trim() || null;

  return { brand, generic, manufacturer };
}

/**
 * Query DailyMed v2 API for drug SPL metadata and extract label sections.
 * @param {string} drugName
 */
export async function searchDailyMed(drugName) {
  if (!drugName || !drugName.trim()) return null;

  try {
    const listRes = await dailyMedClient.get('/spls.json', {
      params: { drug_name: drugName.trim(), pagesize: 3 },
    });

    const items = listRes.data?.data;
    if (!Array.isArray(items) || items.length === 0) {
      return null;
    }

    const chosen = items[0];
    const titleMeta = parseDailyMedTitle(chosen.title || '');
    let xml = '';

    if (chosen.setid) {
      try {
        const xmlRes = await dailyMedClient.get(`/spls/${chosen.setid}.xml`, {
          responseType: 'text',
        });
        xml = typeof xmlRes.data === 'string' ? xmlRes.data : '';
      } catch {
        // Return title metadata even if full XML download fails
      }
    }

    const ingredients = [];
    if (xml) {
      const ingMatches = [
        ...xml.matchAll(
          /<ingredientSubstance>[\s\S]*?<name>([^<]+)<\/name>/gi
        ),
      ];
      for (const m of ingMatches) {
        const name = decodeXmlEntities(m[1]).trim();
        if (name && !ingredients.some((i) => i.toLowerCase() === name.toLowerCase())) {
          ingredients.push(name);
        }
      }
    }

    const strengthMatch = xml
      ? xml.match(/<numerator[^>]*value="([^"]+)"[^>]*unit="([^"]+)"/i)
      : null;
    const strength = strengthMatch
      ? `${strengthMatch[1]} ${strengthMatch[2]}`
      : null;

    const uses = xml ? extractSectionByCodes(xml, LOINC_CODES.uses) : null;
    const dosage = xml ? extractSectionByCodes(xml, LOINC_CODES.dosage) : null;
    const sideEffects = xml
      ? extractSectionByCodes(xml, LOINC_CODES.sideEffects)
      : null;
    const warnings = xml
      ? extractSectionByCodes(xml, LOINC_CODES.warnings)
      : null;
    const contraindications = xml
      ? extractSectionByCodes(xml, LOINC_CODES.contraindications)
      : null;
    const drugInteractions = xml
      ? extractSectionByCodes(xml, LOINC_CODES.drugInteractions)
      : null;
    const pregnancyBreastfeeding = xml
      ? extractSectionByCodes(xml, LOINC_CODES.pregnancy)
      : null;
    const storage = xml
      ? extractSectionByCodes(xml, LOINC_CODES.storage)
      : null;

    return {
      source: 'dailymed',
      setid: chosen.setid || null,
      brand: titleMeta.brand,
      generic: titleMeta.generic || ingredients[0] || null,
      activeIngredients: ingredients,
      strength,
      manufacturer: titleMeta.manufacturer,
      uses,
      dosage,
      sideEffects,
      warnings,
      contraindications,
      drugInteractions,
      pregnancyBreastfeeding,
      storage,
    };
  } catch {
    return null;
  }
}
