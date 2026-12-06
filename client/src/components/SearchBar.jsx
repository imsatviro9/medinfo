import React, { useEffect, useRef, useState } from 'react';
import { useDebounce } from '../hooks/useDebounce';
import { fetchMedicineSuggestions } from '../services/medicineClient';

/**
 * Search bar with 400ms debounced live autocomplete suggestions
 * and keyboard navigation support.
 */
export default function SearchBar({ value, onChange, onSearch, isLoading }) {
  const [suggestions, setSuggestions] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const skipNextFetchRef = useRef(false);
  const containerRef = useRef(null);

  const debouncedValue = useDebounce(value, 400);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Fetch autocomplete suggestions after 400ms debounce
  useEffect(() => {
    const trimmed = debouncedValue.trim();

    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    if (trimmed.length < 2) {
      setSuggestions([]);
      setIsOpen(false);
      setLoadingSuggestions(false);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setLoadingSuggestions(true);

    fetchMedicineSuggestions(trimmed, controller.signal)
      .then((items) => {
        if (!active) return;
        setSuggestions(items);
        setIsOpen(items.length > 0);
        setActiveIndex(-1);
      })
      .catch(() => {
        if (!active) return;
        setSuggestions([]);
        setIsOpen(false);
      })
      .finally(() => {
        if (active) setLoadingSuggestions(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [debouncedValue]);

  const handleSelectSuggestion = (item) => {
    skipNextFetchRef.current = true;
    onChange(item);
    setSuggestions([]);
    setIsOpen(false);
    setActiveIndex(-1);
    onSearch(item);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (activeIndex >= 0 && suggestions[activeIndex]) {
      handleSelectSuggestion(suggestions[activeIndex]);
      return;
    }
    const trimmed = value.trim();
    if (!trimmed) return;
    skipNextFetchRef.current = true;
    setIsOpen(false);
    onSearch(trimmed);
  };

  const handleKeyDown = (e) => {
    if (!isOpen || suggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev <= 0 ? suggestions.length - 1 : prev - 1
      );
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const handleClear = () => {
    skipNextFetchRef.current = false;
    onChange('');
    setSuggestions([]);
    setIsOpen(false);
    setActiveIndex(-1);
  };

  return (
    <div className="search-wrapper" ref={containerRef}>
      <form
        className="search-form"
        onSubmit={handleSubmit}
        role="search"
        aria-label="Search medicines"
      >
        <div className="search-input-box">
          <span className="search-icon" aria-hidden="true">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
          </span>

          <input
            type="text"
            className="search-input"
            value={value}
            onChange={(e) => {
              skipNextFetchRef.current = false;
              onChange(e.target.value);
            }}
            onFocus={() => {
              if (suggestions.length > 0) setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search any medicine (e.g., Paracetamol, Ibuprofen, Aspirin, Crocin)..."
            aria-label="Medicine name"
            aria-autocomplete="list"
            aria-expanded={isOpen}
            autoComplete="off"
          />

          {loadingSuggestions && (
            <span
              className="input-mini-spinner"
              aria-label="Loading suggestions"
            />
          )}

          {value && (
            <button
              type="button"
              className="clear-btn"
              onClick={handleClear}
              aria-label="Clear search"
              title="Clear"
            >
              ×
            </button>
          )}
        </div>

        <button
          type="submit"
          className="search-submit-btn"
          disabled={isLoading || value.trim().length < 2}
        >
          {isLoading ? 'Searching...' : 'Search'}
        </button>
      </form>

      {isOpen && suggestions.length > 0 && (
        <ul className="suggestions-dropdown" role="listbox">
          {suggestions.map((item, idx) => (
            <li
              key={`${item}-${idx}`}
              role="option"
              aria-selected={idx === activeIndex}
              className={`suggestion-item ${idx === activeIndex ? 'active' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                handleSelectSuggestion(item);
              }}
              onMouseEnter={() => setActiveIndex(idx)}
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path d="M10.5 20.5 3.5 13.5a4.95 4.95 0 1 1 7-7l7 7a4.95 4.95 0 1 1-7 7Z" />
                <line x1="8.5" y1="8.5" x2="15.5" y2="15.5" />
              </svg>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
