import React, { useCallback, useEffect, useRef, useState } from 'react';
import Header from './components/Header';
import SearchBar from './components/SearchBar';
import RecentSearches from './components/RecentSearches';
import Loader from './components/Loader';
import ErrorMessage from './components/ErrorMessage';
import MedicineCard from './components/MedicineCard';
import AlternativesList from './components/AlternativesList';
import Footer from './components/Footer';
import { useRecentSearches } from './hooks/useRecentSearches';
import {
  fetchMedicineAlternatives,
  fetchMedicineDetails,
} from './services/medicineClient';

const QUICK_EXAMPLES = [
  'Rosave 5',
  'Dolo 650',
  'Pan 40',
  'Ibuprofen',
  'Metformin',
];

export default function App() {
  const [query, setQuery] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [medicine, setMedicine] = useState(null);
  const [alternatives, setAlternatives] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem('medinfo_dark_mode') === 'true';
    } catch {
      return false;
    }
  });

  const { recentSearches, addSearch, clearSearches } = useRecentSearches();
  const latestRequestIdRef = useRef(0);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-theme',
      darkMode ? 'dark' : 'light'
    );
    try {
      localStorage.setItem('medinfo_dark_mode', String(darkMode));
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  const handleSearch = useCallback(
    async (rawTerm) => {
      const term = rawTerm?.trim();
      if (!term || term.length < 2) return;

      const requestId = ++latestRequestIdRef.current;

      setQuery(term);
      setActiveQuery(term);
      setLoading(true);
      setError(null);
      setMedicine(null);
      setAlternatives([]);

      try {
        const medResult = await fetchMedicineDetails(term);
        if (requestId !== latestRequestIdRef.current) return;

        let resolvedAlternatives = Array.isArray(medResult?.alternatives)
          ? medResult.alternatives
          : [];

        if (resolvedAlternatives.length === 0) {
          resolvedAlternatives = await fetchMedicineAlternatives(term);
          if (requestId !== latestRequestIdRef.current) return;
        }

        setMedicine(medResult);
        setAlternatives(resolvedAlternatives);
        addSearch(medResult?.name?.display || term);
      } catch (err) {
        if (requestId !== latestRequestIdRef.current) return;
        setError({
          type: err.type || 'server',
          message: err.message || 'Unable to fetch medicine information.',
          suggestions: err.suggestions || [],
        });
      } finally {
        if (requestId === latestRequestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [addSearch]
  );

  const handleResetHome = () => {
    latestRequestIdRef.current += 1;
    setQuery('');
    setActiveQuery('');
    setMedicine(null);
    setAlternatives([]);
    setError(null);
    setLoading(false);
  };

  const handleSelectAlternative = (altName) => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
    handleSearch(altName);
  };

  const hasResultsView = Boolean(loading || error || medicine);

  return (
    <div className="app-shell" id="top">
      <Header
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        onResetHome={handleResetHome}
      />

      <main className="main-content">
        <section className={`hero-section ${hasResultsView ? 'hero-compact' : ''}`}>
          <div className="container hero-inner">
            <div className="hero-pill">
              <span className="hero-dot" aria-hidden="true" />
              Trusted Drug Reference • openFDA &amp; NIH RxNorm
            </div>

            <h1 className="hero-title">Medinfo</h1>
            <p className="hero-tagline">
              Search any medicine. Get complete information.
            </p>

            <SearchBar
              value={query}
              onChange={setQuery}
              onSearch={handleSearch}
              isLoading={loading}
            />

            <RecentSearches
              searches={recentSearches}
              onSelect={handleSearch}
              onClear={clearSearches}
            />

            {!hasResultsView && (
              <div className="quick-examples">
                <span className="quick-label">Try searching:</span>
                <div className="quick-chips">
                  {QUICK_EXAMPLES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className="quick-chip"
                      onClick={() => handleSearch(item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="results-section">
          <div className="container">
            {loading && <Loader query={activeQuery} />}

            {!loading && error && (
              <ErrorMessage
                error={error}
                onSelectSuggestion={handleSearch}
                onRetry={() => handleSearch(activeQuery)}
              />
            )}

            {!loading && !error && medicine && (
              <div className="results-stack">
                <MedicineCard medicine={medicine} />
                <AlternativesList
                  key={medicine.name?.display || activeQuery}
                  alternatives={alternatives}
                  currentMedicineName={medicine.name?.display || activeQuery}
                  onSelectAlternative={handleSelectAlternative}
                />
              </div>
            )}
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
