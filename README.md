# Medinfo

**Medinfo** is a full-stack medicine information web application built with **React + Vite** and **Node.js + Express**. It queries the free **openFDA Drug Label API** and **NIH RxNorm API** through a caching, rate-limited Express proxy to deliver complete, accessible drug information without exposing API keys or encountering CORS issues.

---

## Features

- **3-Layer Cascading Search Pipeline**:
  1. **Layer 1 (Local Indian Dataset)**: Loads `server/data/indian_medicines.csv` (Kaggle "A-Z Indian Medicines") or falls back to `server/data/indian_medicines.json` using a `Fuse.js` fuzzy index (`threshold: 0.3`).
  2. **Layer 2 (Public Drug APIs)**: Queries **openFDA**, **NIH RxNorm**, and **NLM DailyMed** using the original query, normalized drug stem, international aliases (`paracetamol → acetaminophen`, `salbutamol → albuterol`), and generic name.
  3. **Layer 3 (Google Gemini AI Fallback)**: Uses `@google/genai` with `responseMimeType: "application/json"` and 24-hour caching when Layers 1 & 2 return nothing or minimal data (gracefully skipped if `GEMINI_API_KEY` is not set).
- **Live Autocomplete (400ms Debounced)**: Local Indian dataset suggestions first (`"Rosave 5 (Rosuvastatin)"`), followed by RxNorm and openFDA.
- **Complete Drug Monograph**:
  - Brand & generic names, active ingredient(s), strength, and manufacturer
  - Collapsible accordion sections for Uses/Indications, Dosage & Administration, Side Effects, Warnings & Precautions, Contraindications, Drug Interactions, Pregnancy & Breastfeeding, and Storage
  - Graceful `"Information not available"` fallback for missing label fields
- **Alternative Medicines**: Optional *"Show Alternatives"* section displaying clickable brand and generic formulations sharing the same active ingredient (automatically hidden if none are found).
- **Smart Error Handling**: Friendly *"Medicine not found"*, *"Network error, please try again"*, and clickable *"Did you mean...?"* spelling suggestions.
- **Recent Searches & Dark Mode**: Persists the last 5 searches in `localStorage` as quick chips and includes a Light/Dark theme toggle.
- **Pluggable Service Architecture**: All external API calls live in [`server/src/services/medicineApiService.js`](server/src/services/medicineApiService.js), making it straightforward to swap or add another provider (such as a regional or Indian medicine database) by editing only that service file and `.env`.

---

## Project Structure

```text
medinfo/
├── package.json              # Root scripts (runs server + client with concurrently)
├── README.md
├── client/                   # React + Vite frontend
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx
│       ├── main.jsx
│       ├── components/
│       │   ├── Accordion.jsx
│       │   ├── AlternativesList.jsx
│       │   ├── ErrorMessage.jsx
│       │   ├── Footer.jsx
│       │   ├── Header.jsx
│       │   ├── Loader.jsx
│       │   ├── MedicineCard.jsx
│       │   ├── RecentSearches.jsx
│       │   └── SearchBar.jsx
│       ├── hooks/
│       │   ├── useDebounce.js
│       │   └── useRecentSearches.js
│       ├── services/
│       │   └── medicineClient.js
│       └── styles/
│           └── index.css
└── server/                   # Node.js + Express API proxy
    ├── .env.example
    ├── .env
    ├── package.json
    └── src/
        ├── index.js
        ├── config/
        │   └── env.js
        ├── routes/
        │   └── medicineRoutes.js
        ├── services/
        │   └── medicineApiService.js
        └── utils/
            ├── cache.js
            └── sanitize.js
```

---

## Environment Variables

Copy `server/.env.example` to `server/.env` (already preconfigured for local development):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `5000` | Express server port |
| `NODE_ENV` | `development` | Node environment |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed CORS origin(s), comma-separated |
| `OPENFDA_API_BASE_URL` | `https://api.fda.gov/drug/label.json` | openFDA Drug Label API base URL |
| `RXNORM_API_BASE_URL` | `https://rxnav.nlm.nih.gov/REST` | NIH RxNorm REST API base URL |
| `DAILYMED_API_BASE_URL` | `https://dailymed.nlm.nih.gov/dailymed/services/v2` | NLM DailyMed REST API base URL |
| `API_KEY` | *(empty)* | Optional openFDA API key (raises daily limit from 1,000 to 120,000 requests) |
| `GEMINI_API_KEY` | `your_key_here` | Free-tier Google Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) for Layer 3 fallback |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Gemini model ID used for Layer 3 JSON generation |
| `CACHE_TTL_MS` | `600000` | In-memory cache duration in ms (10 minutes) |
| `AI_CACHE_TTL_MS` | `86400000` | In-memory cache duration for Layer 3 AI results (24 hours) |
| `RATE_LIMIT_WINDOW_MS` | `900000` | Rate limit window in ms (15 minutes) |
| `RATE_LIMIT_MAX` | `120` | Max API requests per IP per window |

Optional frontend variable in `client/.env.example`:
- `VITE_API_BASE_URL`: Leave blank in local development to use the Vite `/api` proxy, or set to your deployed backend URL.

---

## Backend API Endpoints

- `GET /api/search?q=NAME` — Returns normalized medicine details (`400` on invalid input, `404` with spelling suggestions if not found, `500`/`502` on errors).
- `GET /api/suggestions?q=NAME` — Returns autocomplete suggestions for partial queries.
- `GET /api/alternatives?name=NAME` — Returns brand and generic alternatives sharing the same active ingredient.
- `GET /api/health` — Returns service health status.

---

## Setup & Run Commands

1. **Install dependencies** (root, server, and client):
   ```bash
   npm install
   npm run install:all
   ```

2. **Run both backend and frontend together**:
   ```bash
   npm run dev
   ```
   - Backend runs at `http://localhost:5000`
   - Frontend runs at `http://localhost:5173`

*(Note: On Windows PowerShell if script execution policy blocks `npm.ps1`, use `npm.cmd install`, `npm.cmd run install:all`, and `npm.cmd run dev`.)*

---

## Disclaimer

Medinfo provides information for educational purposes only and is not a substitute for professional medical advice. Always consult a doctor or pharmacist.
