import React from 'react';

/**
 * Friendly error display with "Medicine not found", network retry,
 * and clickable "Did you mean...?" spelling suggestions.
 */
export default function ErrorMessage({
  error,
  onSelectSuggestion,
  onRetry,
}) {
  if (!error) return null;

  const isNotFound = error.type === 'not_found';
  const isNetwork = error.type === 'network';
  const suggestions = Array.isArray(error.suggestions) ? error.suggestions : [];

  return (
    <section className="error-card" role="alert">
      <div className="error-icon" aria-hidden="true">
        {isNotFound ? (
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
            <line x1="8" y1="11" x2="14" y2="11" />
          </svg>
        ) : (
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
            <line x1="12" y1="9" x2="12" y2="13" />
            <line x1="12" y1="17" x2="12.01" y2="17" />
          </svg>
        )}
      </div>

      <div className="error-content">
        <h2 className="error-title">
          {isNotFound
            ? 'Medicine not found'
            : isNetwork
            ? 'Network error, please try again'
            : 'Unable to complete search'}
        </h2>
        <p className="error-text">{error.message}</p>

        {suggestions.length > 0 && (
          <div className="did-you-mean">
            <span className="did-you-mean-label">Did you mean:</span>
            <div className="suggestion-chips">
              {suggestions.map((item) => (
                <button
                  key={item}
                  type="button"
                  className="suggestion-chip"
                  onClick={() => onSelectSuggestion?.(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
        )}

        {isNetwork && onRetry && (
          <button type="button" className="retry-btn" onClick={onRetry}>
            Try Again
          </button>
        )}
      </div>
    </section>
  );
}
