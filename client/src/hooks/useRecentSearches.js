import { useCallback, useState } from 'react';

const STORAGE_KEY = 'medinfo_recent_searches';
const MAX_RECENT = 5;

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item) => typeof item === 'string').slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

/**
 * Persists the last 5 medicine searches in localStorage.
 */
export function useRecentSearches() {
  const [recentSearches, setRecentSearches] = useState(loadFromStorage);

  const addSearch = useCallback((term) => {
    const cleaned = term?.trim();
    if (!cleaned) return;

    setRecentSearches((prev) => {
      const next = [
        cleaned,
        ...prev.filter((item) => item.toLowerCase() !== cleaned.toLowerCase()),
      ].slice(0, MAX_RECENT);

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  const clearSearches = useCallback(() => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  return { recentSearches, addSearch, clearSearches };
}
