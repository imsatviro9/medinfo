import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env even when launched from the monorepo root
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const parsePositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

export const config = {
  port: parsePositiveInt(process.env.PORT, 5000),
  nodeEnv: process.env.NODE_ENV || 'development',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  openFdaBaseUrl: (
    process.env.OPENFDA_API_BASE_URL || 'https://api.fda.gov/drug/label.json'
  ).replace(/\/+$/, ''),
  rxNormBaseUrl: (
    process.env.RXNORM_API_BASE_URL || 'https://rxnav.nlm.nih.gov/REST'
  ).replace(/\/+$/, ''),
  dailyMedBaseUrl: (
    process.env.DAILYMED_API_BASE_URL ||
    'https://dailymed.nlm.nih.gov/dailymed/services/v2'
  ).replace(/\/+$/, ''),
  apiKey: process.env.API_KEY?.trim() || '',
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.8-flash',
  cacheTtlMs: parsePositiveInt(process.env.CACHE_TTL_MS, 10 * 60 * 1000),
  aiCacheTtlMs: parsePositiveInt(
    process.env.AI_CACHE_TTL_MS,
    24 * 60 * 60 * 1000
  ),
  rateLimitWindowMs: parsePositiveInt(
    process.env.RATE_LIMIT_WINDOW_MS,
    15 * 60 * 1000
  ),
  rateLimitMax: parsePositiveInt(process.env.RATE_LIMIT_MAX, 120),
};
