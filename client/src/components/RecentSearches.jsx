import React from 'react';

/**
 * Displays the last 5 recent searches stored in localStorage as clickable chips.
 */
export default function RecentSearches({ searches, onSelect, onClear }) {
  if (!Array.isArray(searches) || searches.length === 0) return null;

  return (
    <div className="recent-searches" aria-label="Recent searches">
      <span className="recent-label">Recent:</span>
      <div className="recent-chips">
        {searches.map((term) => (
          <button
            key={term}
            type="button"
            className="recent-chip"
            onClick={() => onSelect(term)}
          >
            {term}
          </button>
        ))}
        <button
          type="button"
          className="recent-clear"
          onClick={onClear}
          title="Clear recent searches"
        >
          Clear
        </button>
      </div>
    </div>
  );
}
