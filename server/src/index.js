import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { config } from './config/env.js';
import medicineRoutes from './routes/medicineRoutes.js';
import {
  getIndianDatasetStatus,
  initIndianDataset,
} from './services/indianDatasetService.js';
import { isGeminiConfigured } from './services/geminiService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const clientDistPath = path.resolve(__dirname, '../../client/dist');
const clientIndexPath = path.join(clientDistPath, 'index.html');

// Initialize Layer 1 (Indian dataset + Fuse.js index) once at startup
initIndianDataset();

// Validate Layer 3 (Gemini API key) at startup without crashing if missing
const geminiReady = isGeminiConfigured({ logWarning: true });

const app = express();

// Trust Render / reverse proxy headers for accurate rate-limiting
app.set('trust proxy', 1);

// Enable CORS for local dev origins, configured origins, and same-host single-service requests
const allowedOrigins = config.clientOrigin
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

if (process.env.RENDER_EXTERNAL_URL) {
  allowedOrigins.push(process.env.RENDER_EXTERNAL_URL.trim());
}

app.use(
  cors((req, callback) => {
    const origin = req.header('Origin');
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, { origin: true, methods: ['GET', 'OPTIONS'] });
    }

    try {
      const originHost = new URL(origin).host;
      const requestHost = req.get('host');
      if (originHost && requestHost && originHost === requestHost) {
        return callback(null, { origin: true, methods: ['GET', 'OPTIONS'] });
      }
    } catch {
      // Invalid Origin header; fall through to rejection
    }

    return callback(new Error('Not allowed by CORS'));
  })
);

app.use(express.json({ limit: '100kb' }));

const apiLimiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.rateLimitMax,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests. Please wait a moment and try again.',
  },
});

app.use('/api', apiLimiter);

app.get('/api/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'Medinfo API',
    dataset: getIndianDatasetStatus(),
    geminiEnabled: geminiReady,
    timestamp: new Date().toISOString(),
  });
});

app.use('/api', medicineRoutes);

app.use('/api/*', (_req, res) => {
  res.status(404).json({
    error: 'API endpoint not found.',
  });
});

// Serve the built React frontend (client/dist) in single-service production mode
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      return next();
    }
    return res.sendFile(clientIndexPath);
  });
}

app.use((err, _req, res, _next) => {
  const isUpstreamError = Boolean(err.isAxiosError);
  const status =
    err.status ||
    err.statusCode ||
    (err.message === 'Not allowed by CORS' ? 403 : isUpstreamError ? 502 : 500);

  const message =
    status === 502
      ? 'Unable to reach medicine database right now. Please try again shortly.'
      : err.message || 'Internal server error.';

  if (config.nodeEnv !== 'test') {
    console.error(`[Medinfo Server Error] ${status}: ${err.message}`);
  }

  res.status(status).json({ error: message });
});

const PORT = Number(process.env.PORT) || config.port || 5000;

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Medinfo server listening on http://0.0.0.0:${PORT}`);
});
