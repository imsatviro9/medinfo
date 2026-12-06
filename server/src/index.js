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

// Initialize Layer 1 (Indian dataset + Fuse.js index) once at startup
initIndianDataset();

// Validate Layer 3 (Gemini API key) at startup without crashing if missing
const geminiReady = isGeminiConfigured({ logWarning: true });

const app = express();

// Enable CORS for the Medinfo frontend
const allowedOrigins = config.clientOrigin
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Not allowed by CORS'));
    },
    methods: ['GET'],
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

app.listen(config.port, () => {
  console.log(`Medinfo backend running on http://localhost:${config.port}`);
});
