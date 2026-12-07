import { GoogleGenAI } from '@google/genai';
import { config } from '../config/env.js';
import { MemoryCache } from '../utils/cache.js';

const aiCache = new MemoryCache(config.aiCacheTtlMs, 300);
let warningLogged = false;

/**
 * Check whether a valid GEMINI_API_KEY is configured.
 * Logs one clear warning if missing or still set to the placeholder.
 */
export function isGeminiConfigured({ logWarning = false } = {}) {
  const key = config.geminiApiKey;
  const missing =
    !key ||
    key === 'your_key_here' ||
    key.toLowerCase().includes('placeholder');

  if (missing && logWarning && !warningLogged) {
    warningLogged = true;
    console.warn(
      '[Medinfo Layer 3] Add GEMINI_API_KEY from https://aistudio.google.com/apikey to server/.env'
    );
  }

  return !missing;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Safely strip markdown code fences and parse JSON returned by Gemini.
 */
function safeParseGeminiJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) return null;

  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(stripped);
  } catch {
    // Attempt extracting the outermost JSON object if extra text surrounded it
    const firstBrace = stripped.indexOf('{');
    const lastBrace = stripped.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(stripped.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function normalizeTextField(val) {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed && trimmed.toLowerCase() !== 'information not available'
      ? trimmed
      : null;
  }
  if (Array.isArray(val)) {
    const items = val
      .filter((v) => typeof v === 'string' && v.trim())
      .map((v) => v.trim());
    return items.length > 0 ? items.join(', ') : null;
  }
  return null;
}

/**
 * Query Google Gemini (Layer 3 AI fallback) for medicine information.
 * Caches every AI result for 24 hours and retries once on HTTP 429 rate limits.
 *
 * @param {string} medicineName
 * @returns {Promise<{ available: boolean, found?: boolean, data?: object }>}
 */
export async function queryGeminiMedicine(medicineName) {
  if (!isGeminiConfigured({ logWarning: true })) {
    return { available: false };
  }

  const cacheKey = `ai:${medicineName.trim().toLowerCase()}`;
  const cached = aiCache.get(cacheKey);
  if (cached) {
    return { available: true, ...cached, cached: true };
  }

  const ai = new GoogleGenAI({ apiKey: config.geminiApiKey });
  const prompt = `You are a pharmacology reference. For the medicine '${medicineName}', return ONLY valid JSON with keys: brand, generic, activeIngredients, strength, category, uses, dosage, sideEffects, warnings, contraindications, interactions, pregnancy, storage, manufacturer, alternatives (array of brand+generic names available in India and worldwide). If unsure or the medicine does not exist, return {"found": false}. Do not invent data.`;

  const callModel = async (modelName = config.geminiModel) =>
    ai.models.generateContent({
      model: modelName,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

  let response;
  try {
    response = await callModel();
  } catch (error) {
    const status = error?.status || error?.statusCode || error?.response?.status;
    const isRateLimit =
      status === 429 ||
      String(error?.message || '').includes('429') ||
      String(error?.message || '').toLowerCase().includes('resource_exhausted');
    const isModelNotFound =
      status === 404 ||
      String(error?.message || '').includes('NOT_FOUND');

    if (isModelNotFound && config.geminiModel !== 'gemini-3.8-flash') {
      try {
        response = await callModel('gemini-3.8-flash');
      } catch (fallbackErr) {
        console.warn(
          `[Medinfo Layer 3] Gemini fallback model failed: ${fallbackErr.message}`
        );
        return { available: false };
      }
    } else if (isRateLimit) {
      await wait(2000);
      try {
        response = await callModel();
      } catch (retryErr) {
        console.warn(
          `[Medinfo Layer 3] Gemini rate limit retry failed: ${retryErr.message}`
        );
        return { available: false };
      }
    } else {
      console.warn(`[Medinfo Layer 3] Gemini request failed: ${error.message}`);
      return { available: false };
    }
  }

  const parsed = safeParseGeminiJson(response?.text || '');
  if (!parsed || typeof parsed !== 'object') {
    return { available: false };
  }

  if (parsed.found === false) {
    const notFoundResult = { found: false };
    aiCache.set(cacheKey, notFoundResult);
    return { available: true, ...notFoundResult };
  }

  const activeIngredients = Array.isArray(parsed.activeIngredients)
    ? parsed.activeIngredients.filter((s) => typeof s === 'string' && s.trim())
    : typeof parsed.activeIngredients === 'string' &&
      parsed.activeIngredients.trim()
    ? parsed.activeIngredients
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

  const alternatives = Array.isArray(parsed.alternatives)
    ? parsed.alternatives
        .map((item) => {
          if (typeof item === 'string' && item.trim()) {
            return {
              name: item.split('(')[0].trim(),
              fullName: item.trim(),
              typeLabel: 'AI Suggested Alternative',
              source: 'ai-generated',
            };
          }
          if (item && typeof item === 'object' && (item.brand || item.name)) {
            const name = (item.brand || item.name).trim();
            const full = item.generic ? `${name} (${item.generic})` : name;
            return {
              name,
              fullName: full,
              typeLabel: 'AI Suggested Alternative',
              source: 'ai-generated',
            };
          }
          return null;
        })
        .filter(Boolean)
    : [];

  const normalized = {
    found: true,
    data: {
      source: 'ai-generated',
      brand: normalizeTextField(parsed.brand),
      generic: normalizeTextField(parsed.generic),
      activeIngredients,
      strength: normalizeTextField(parsed.strength),
      category: normalizeTextField(parsed.category),
      uses: normalizeTextField(parsed.uses),
      dosage: normalizeTextField(parsed.dosage),
      sideEffects: normalizeTextField(parsed.sideEffects),
      warnings: normalizeTextField(parsed.warnings),
      contraindications: normalizeTextField(parsed.contraindications),
      drugInteractions: normalizeTextField(parsed.interactions),
      pregnancyBreastfeeding: normalizeTextField(parsed.pregnancy),
      storage: normalizeTextField(parsed.storage),
      manufacturer: normalizeTextField(parsed.manufacturer),
      alternatives,
    },
  };

  aiCache.set(cacheKey, normalized);
  return { available: true, ...normalized, cached: false };
}
